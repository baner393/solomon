"""Update a registered project in the vault from its Markdown sources."""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import subprocess
import tempfile
from contextlib import contextmanager
from datetime import date
from pathlib import Path

from solomon import config
from solomon.repo_sources import RepoProject, SourceDoc, read_sources

_BEGIN = "<!-- SOLOMON:REPO-UPDATE:BEGIN -->"
_END = "<!-- SOLOMON:REPO-UPDATE:END -->"
_BLOCK = re.compile(
    rf"(?ms)^{re.escape(_BEGIN)}\r?\n.*?^{re.escape(_END)}(?=\r?$)"
)


def _digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _json(data: dict) -> str:
    return json.dumps(data, ensure_ascii=False, sort_keys=True)


def _read_json(path: Path) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


def _read_text(path: Path) -> str:
    return path.read_bytes().decode("utf-8")


def _write(path: Path, text: str, *, expected: str | None = None) -> None:
    """Replace one file atomically, after writing the full contents beside it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        temp_path = Path(tmp.name)
        try:
            tmp.write(text.encode("utf-8"))
            tmp.flush()
        except BaseException:
            tmp.close()
            temp_path.unlink(missing_ok=True)
            raise
    try:
        if path.exists():
            temp_path.chmod(path.stat().st_mode & 0o777)
        if expected is not None and _read_text(path) != expected:
            raise ValueError("项目主页在更新时又被编辑，请重试")
        temp_path.replace(path)
    finally:
        temp_path.unlink(missing_ok=True)


def _under(vault: Path, relative: str) -> Path:
    path = vault / relative
    actual = path.resolve()
    if not actual.is_relative_to(vault):
        raise ValueError("项目更新路径超出知识库目录")
    if actual != path:
        raise ValueError("项目更新路径不能经过符号链接")
    return path


@contextmanager
def _locked(state_root: Path):
    # The same vault and lock are used by the chat command and future cron callers.
    state_root.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(state_root / "writer.lock", timeout=1)
    try:
        try:
            conn.execute("BEGIN IMMEDIATE")
        except sqlite3.OperationalError as exc:
            if "locked" in str(exc).lower():
                raise RuntimeError("有仓库更新正在运行，请稍后重试") from exc
            raise
        yield
    finally:
        conn.close()


def _managed(text: str) -> str | None:
    if _BEGIN not in text and _END not in text:
        return None
    match = _BLOCK.search(text)
    if not match or text.count(_BEGIN) != 1 or text.count(_END) != 1:
        raise ValueError("主页的仓库同步区标记不完整或重复，请先核对该区")
    return match.group()


def _insert_block(text: str, block: str) -> str:
    """Put current facts near the top while preserving the original authored text."""
    offset = 0
    frontmatter = re.match(r"^\ufeff?---\r?\n.*?\r?\n---[ \t]*(?:\r?\n|$)", text, re.S)
    if frontmatter:
        offset = frontmatter.end()
    heading = re.match(r"^\ufeff?\s*# [^\r\n]+(?:\r?\n|$)", text[offset:])
    if heading:
        offset += heading.end()
    if offset == 0 and text.startswith("\ufeff"):
        offset = 1
    newline = "\r\n" if "\r\n" in text else "\n"
    prefix = newline * 2 if text[:offset].strip("\ufeff") else ""
    return text[:offset] + prefix + block + newline * 2 + text[offset:]


def _slug(text: str, limit: int) -> str:
    return re.sub(r"[^\w-]+", "-", text, flags=re.UNICODE).strip("-_")[:limit] or "project"


def _event_pages(project: RepoProject, events: list[dict], docs: dict[str, SourceDoc],
                 run_id: str) -> dict[str, str]:
    pages = {}
    today = date.today().isoformat()
    project_id = _digest(project.name)[:10]
    folder = f"entities/projects/{_slug(project.name, 24)}-{project_id}/history"
    for idx, event in enumerate(events, 1):
        event_date = event["date"] or today
        title = f"{_slug(project.name, 24)} - {event_date} - {_slug(event['title'], 28)}"
        path = f"{folder}/{title} - {run_id}-{idx}.md"
        when = "发生日期" if event["date"] else "记录日期（发生日期未注明）"
        sources = "\n".join(
            f"- {name}（{docs[name].revision or docs[name].version}）"
            for name in event["sources"]
        )
        # Current replies generate Obsidian links from the indexed title.
        heading = Path(path).stem
        pages[path] = (
            f"# {heading}\n\n"
            f"- 项目：{project.name}\n- {when}：{event_date}\n- 状态：{event['status']}\n"
            f"- 项目主页：[[{Path(project.page).as_posix()[:-3]}]]\n\n"
            f"## {event['title']}\n\n{event['body'].strip()}\n\n## 来源\n\n{sources}\n"
        )
    return pages


def _render_block(current: dict[str, str], paths: list[str], original: str) -> str:
    lines = [_BEGIN]
    if current:
        lines.extend(["## 当前说明（仓库同步）", ""])
        for area, value in sorted(current.items()):
            lines.extend([f"### {area}", "", value.strip(), ""])
    if paths:
        lines.extend(["## 项目历程", ""])
        for path in reversed(paths):
            lines.append(f"- [[{path[:-3]}|{Path(path).stem}]]")
    lines.append(_END)
    return ("\r\n" if "\r\n" in original else "\n").join(lines)


def _check_index(vault: Path, paths: list[str]) -> None:
    script = Path(__file__).resolve().parent / "pipeline" / "kb_index.py"
    env = config.to_env()
    env["SOLOMON_VAULT"] = str(vault)
    if vault != config.VAULT.resolve():
        # Library callers can use a separate vault without touching the configured index.
        env["SOLOMON_FTS_DB"] = str(vault / ".kb")
    for path in paths:
        ret = subprocess.run(
            [config.PYTHON, str(script), "update", "--file", str(_under(vault, path))],
            env=env, capture_output=True, timeout=60,
        )
        if ret.returncode:
            raise RuntimeError(f"索引刷新失败：{path}。重试会继续本次更新")
    db_dir = Path(env["SOLOMON_FTS_DB"])
    with sqlite3.connect(db_dir / "kb_fts.db") as conn:
        for path in paths:
            indexed = conn.execute(
                "SELECT 1 FROM kb_pages WHERE path = ?", (str(Path(path)),),
            ).fetchone()
            if not indexed:
                raise RuntimeError(f"索引中找不到页面：{path}。请核对文件名和索引目录")
    (db_dir / "query_cache.json").unlink(missing_ok=True)


def _apply(vault: Path, project: RepoProject, journal: dict, directory: Path) -> str:
    if journal["page"] != project.page:
        raise ValueError("本次更新尚未完成，项目主页路径已更改，请恢复原配置后重试")
    page = _under(vault, project.page)
    text = _read_text(page)
    block = _managed(text)
    new_block = journal["after"]
    old_block = journal["before"]
    if block != old_block and block != new_block:
        raise ValueError("主页同步区已被编辑。请先核对同步区，再重试本次更新")
    for relative, body in journal["pages"].items():
        dest = _under(vault, relative)
        if dest.exists():
            if _read_text(dest) != body:
                raise ValueError(f"历程文件已被编辑，请先核对：{relative}")
        else:
            _write(dest, body)
    if block != new_block:
        latest = _read_text(page)
        if _managed(latest) != old_block:
            raise ValueError("主页同步区刚刚被编辑，请先核对该区")
        before_write = latest
        old_match = _BLOCK.search(latest)
        if old_match:
            latest = latest[:old_match.start()] + new_block + latest[old_match.end():]
        else:
            latest = _insert_block(latest, new_block)
        _write(page, latest, expected=before_write)
    _check_index(vault, [*journal["pages"], project.page])
    _write(directory / "state.json", _json(journal["state"]))
    (directory / "pending.json").unlink(missing_ok=True)
    areas = journal["areas"]
    suffix = "，更新主页：" + "、".join(areas) if areas else ""
    return f"【{project.name}】新增 {len(journal['pages'])} 条项目历程{suffix}，已刷新检索。"


def update_project(vault: Path, project: RepoProject) -> str:
    from solomon.repo_digest import summarize

    vault = vault.resolve()
    if not vault.is_dir():
        raise ValueError("Solomon 知识库目录不存在")
    state_root = _under(vault, ".kb/repo-updates")
    directory = _under(vault, f".kb/repo-updates/{_digest(project.name)}")
    with _locked(state_root):
        pending = _read_json(directory / "pending.json")
        resumed = _apply(vault, project, pending, directory) if pending else ""
        previous = _read_json(directory / "state.json")
        page = _read_text(_under(vault, project.page))
        managed = _managed(page)
        current = previous.get("current", {})
        paths = previous.get("paths", [])
        if managed != previous.get("managed"):
            raise ValueError("项目主页同步区与上次记录不一致，请先核对该区")

        docs = read_sources(project, directory / "sources")
        old_sources = previous.get("sources", {})
        snapshots = {name: {"text": doc.text, "version": doc.version} for name, doc in docs.items()}
        if snapshots == old_sources:
            return resumed or f"【{project.name}】登记文档与上次处理的版本一致。"

        recent = previous.get("titles", [])[-100:]
        overview = _BLOCK.sub("", page)
        if current:
            overview += "\n\n## 上次同步的当前说明\n" + _json(current)
        digest = summarize(
            project.name, overview, {name: doc["text"] for name, doc in old_sources.items()},
            {name: doc.text for name, doc in docs.items()}, recent,
        )
        run_id = _digest(_json({
            "previous": {name: doc["version"] for name, doc in old_sources.items()},
            "next": {name: doc.version for name, doc in docs.items()},
            "history_count": len(paths),
        }))[:12]
        events = digest["events"]
        pages = _event_pages(project, events, docs, run_id)
        changes = {area: value for area, value in digest["current"].items() if current.get(area) != value}
        current = {**current, **changes}
        paths = [*paths, *pages]
        state = {
            "sources": snapshots, "current": current, "paths": paths,
            "titles": [*recent, *(event["title"] for event in events)][-100:],
            "managed": managed,
        }
        if not pages and not changes:
            _write(directory / "state.json", _json(state))
            return resumed or f"【{project.name}】已检查新文档，没有需要写入的项目进展。"

        block = _render_block(current, paths, page)
        if _managed(block) != block:
            raise ValueError("生成的主页内容与同步区标记冲突，请重试")
        state["managed"] = block
        journal = {
            "page": project.page, "before": managed, "after": block,
            "pages": pages, "areas": list(changes), "state": state,
        }
        _write(directory / "pending.json", _json(journal))
        applied = _apply(vault, project, journal, directory)
        return "\n".join(filter(None, (resumed, applied)))
