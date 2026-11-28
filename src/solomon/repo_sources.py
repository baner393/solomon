"""Load the project registry and read only its configured Markdown sources."""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

from solomon.pipeline._paths import KB_INDEX_SKIP_DIRS, KB_INDEX_SKIP_FILES

_MAX_DOC_BYTES = 1_048_576
_MAX_PROJECT_BYTES = 4 * _MAX_DOC_BYTES
_MAX_DOCS = 32
_GIT_TIMEOUT = 30
_MARKDOWN_SUFFIXES = {".md", ".markdown"}
_PRIVATE_DIRS = {".git", ".ssh", ".aws", ".azure", ".kube", ".gnupg", ".codex", ".agents"}
_PRIVATE_STEMS = {"secret", "secrets", "credential", "credentials", "private-key", "token", "tokens"}
_GITHUB_PATH = r"[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_.-]+"
_GITHUB_URL = re.compile(
    rf"(?:https://github\.com/|ssh://git@github\.com/|git@github\.com:)({_GITHUB_PATH})"
)
_OBJECT_ID = re.compile(rb"[0-9a-f]{40}(?:[0-9a-f]{24})?")


@dataclass(frozen=True)
class RepoProject:
    name: str
    page: str
    repo: str
    branch: str | None
    docs: tuple[str, ...]


@dataclass(frozen=True)
class SourceDoc:
    text: str
    version: str
    revision: str | None = None


def projects_path(vault: Path) -> Path:
    override = os.environ.get("SOLOMON_PROJECTS_FILE")
    return Path(override).expanduser() if override else vault / ".kb" / "repo-projects.json"


def _nonempty_string(value, label: str) -> str:
    if not isinstance(value, str) or not value.strip() or any(
        ord(char) < 32 or ord(char) == 127 for char in value
    ):
        raise ValueError(f"{label}必须是无控制字符的非空字符串")
    return value


def _check_markdown_path(path: Path, label: str) -> None:
    if path.suffix.lower() not in _MARKDOWN_SUFFIXES:
        raise ValueError(f"{label}必须是 Markdown 文件")
    if (
        any(part.lower() in _PRIVATE_DIRS for part in path.parts)
        or path.name.lower().startswith((".env", ".git"))
        or path.stem.lower() in _PRIVATE_STEMS
    ):
        raise ValueError(f"{label}指向受限制的文件或目录")


def _relative_parts(value: str, label: str) -> list[str]:
    parts = value.split("/")
    if "\\" in value or ":" in value or any(part in {"", ".", ".."} for part in parts):
        raise ValueError(f"{label}必须是规范的相对路径（使用 /）")
    return parts


def _validate_page(value) -> str:
    page = _nonempty_string(value, "知识页路径")
    parts = _relative_parts(page, "知识页路径")
    if len(parts) < 2 or parts[0] not in {"concepts", "entities"} or not page.endswith(".md"):
        raise ValueError("知识页必须是 concepts/ 或 entities/ 下的 Markdown 文件")
    _check_markdown_path(Path(page), "知识页")
    if parts[-1] in KB_INDEX_SKIP_FILES or any(part in KB_INDEX_SKIP_DIRS for part in parts[:-1]):
        raise ValueError("知识页必须位于 Solomon 会建立索引的目录和文件名范围内")
    return page


def _is_remote(repo: str) -> bool:
    match = _GITHUB_URL.fullmatch(repo)
    if match:
        repo_name = match.group(1).split("/", 1)[1].removesuffix(".git")
        if repo_name not in {"", ".", ".."}:
            return True
    if Path(repo).is_absolute() and not repo.startswith(("//", "\\\\")):
        return False
    raise ValueError("仓库必须是本地绝对目录或不含凭证的 GitHub HTTPS/SSH 地址")


def _project_from_record(name: str, record: dict) -> RepoProject:
    _nonempty_string(name, "项目名")
    if name != name.strip():
        raise ValueError("项目名首尾不能包含空白字符")
    if not isinstance(record, dict):
        raise ValueError(f"项目「{name}」的配置必须是对象")
    page = _validate_page(record.get("page"))
    repo = _nonempty_string(record.get("repo"), "仓库")
    remote = _is_remote(repo)
    branch = record.get("branch")
    if remote or branch is not None:
        branch = _nonempty_string(branch, "分支")
        if (
            branch.startswith("-")
            or any(part in {"", ".", ".."} or part.startswith(".") for part in branch.split("/"))
            or any(part.endswith(".lock") for part in branch.split("/"))
            or branch.endswith(".")
            or ".." in branch
            or "@{" in branch
            or any(char in " ~^:?*[\\" for char in branch)
        ):
            raise ValueError("无效的 Git 分支名")
    values = record.get("docs")
    if not isinstance(values, (list, tuple)) or not 1 <= len(values) <= _MAX_DOCS:
        raise ValueError(f"docs 必须包含 1 至 {_MAX_DOCS} 个 Markdown 文件")
    docs = []
    for value in values:
        value = _nonempty_string(value, "来源路径")
        path = Path(value)
        if path.is_absolute() and not remote:
            if ".." in path.parts:
                raise ValueError("来源路径不能包含 ..")
        else:
            _relative_parts(value, "来源路径")
        _check_markdown_path(path, "来源")
        if value in docs:
            raise ValueError("项目配置包含重复的来源路径")
        docs.append(value)
    return RepoProject(name=name, page=page, repo=repo, branch=branch, docs=tuple(docs))


def _unique_json_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("项目配置包含重复的 JSON 键")
        result[key] = value
    return result


def load_projects(vault: Path) -> dict[str, RepoProject]:
    path = projects_path(vault)
    try:
        content = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return {}
    try:
        config = json.loads(content, object_pairs_hook=_unique_json_keys)
    except json.JSONDecodeError as exc:
        raise ValueError(f"项目配置不是有效的 JSON（第 {exc.lineno} 行）") from exc
    if not isinstance(config, dict) or not isinstance(config.get("projects"), dict):
        raise ValueError("项目配置必须包含 projects 对象")
    projects = {
        name: _project_from_record(name, record) for name, record in config["projects"].items()
    }
    pages = {project.page for project in projects.values()}
    if len(pages) != len(projects):
        raise ValueError("不同项目不能登记到同一知识页")
    return projects


def _relative_file(root: Path, relative: str, label: str) -> Path:
    path = (root / relative).resolve(strict=True)
    if not path.is_relative_to(root):
        raise ValueError(f"{label}不能指向所在目录之外")
    return path


def _local_source(repo: Path, name: str) -> Path:
    path = Path(name)
    if path.is_absolute():
        path = path.resolve(strict=True)
    else:
        path = _relative_file(repo, name, "来源路径")
    _check_markdown_path(path, "来源")
    if not path.is_file():
        raise ValueError("来源必须是普通 Markdown 文件")
    return path


def _local_repo(project: RepoProject) -> Path:
    path = Path(project.repo).resolve(strict=True)
    if not path.is_dir():
        raise ValueError("本地仓库路径不是目录")
    return path


def _as_record(project: RepoProject) -> dict:
    record = {"page": project.page, "repo": project.repo, "docs": list(project.docs)}
    if project.branch is not None:
        record["branch"] = project.branch
    return record


def register_project(vault: Path, project: RepoProject) -> None:
    """Add a registry entry without replacing an existing name or page."""
    project = _project_from_record(project.name, _as_record(project))
    root = vault.resolve(strict=True)
    page = _relative_file(root, project.page, "知识页路径")
    if page != root / project.page or not page.is_file():
        raise ValueError("知识页必须是已存在的普通文件，路径不能经过链接")
    if not _is_remote(project.repo):
        repo = _local_repo(project)
        for name in project.docs:
            _local_source(repo, name)

    path = projects_path(vault)
    path.parent.mkdir(parents=True, exist_ok=True)
    lock = path.with_name(f"{path.name}.lock")
    try:
        fd = os.open(lock, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError as exc:
        raise ValueError("项目登记文件正在被其他进程更新") from exc
    os.close(fd)
    try:
        projects = load_projects(vault)
        if project.name in projects:
            raise ValueError(f"项目「{project.name}」已登记")
        if any(existing.page == project.page for existing in projects.values()):
            raise ValueError("该知识页已登记给另一个项目")
        projects[project.name] = project
        records = {name: _as_record(item) for name, item in projects.items()}
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(
                mode="w", dir=path.parent, encoding="utf-8", prefix=".repo-projects-", delete=False
            ) as handle:
                temporary = Path(handle.name)
                json.dump({"projects": records}, handle, ensure_ascii=False, indent=2)
                handle.write("\n")
                handle.flush()
                os.fsync(handle.fileno())
            temporary.replace(path)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
    finally:
        lock.unlink()


def _source_doc(data: bytes, name: str, revision: str | None = None) -> SourceDoc:
    if len(data) > _MAX_DOC_BYTES:
        raise ValueError(f"来源超过 {_MAX_DOC_BYTES // 1024} KiB：{name}")
    try:
        content = data.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ValueError(f"来源不是有效的 UTF-8 Markdown：{name}") from exc
    version = "sha256:" + hashlib.sha256(content.encode("utf-8")).hexdigest()
    return SourceDoc(text=content, version=version, revision=revision)


def _git(args: list[str], action: str) -> bytes:
    env = {
        key: value
        for key, value in os.environ.items()
        if key not in {
            "GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_NAMESPACE", "GIT_INDEX_FILE",
            "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_CONFIG_COUNT",
            "GIT_CONFIG_PARAMETERS", "GIT_TEMPLATE_DIR", "GIT_SSH", "GIT_ASKPASS",
        }
    }
    env.update(
        GIT_ALLOW_PROTOCOL="https:ssh",
        GIT_TERMINAL_PROMPT="0",
        GCM_INTERACTIVE="Never",
        SSH_ASKPASS_REQUIRE="never",
        GIT_SSH_COMMAND="ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10",
    )
    try:
        result = subprocess.run(
            ["git", "-c", f"core.hooksPath={os.devnull}", *args],
            capture_output=True,
            stdin=subprocess.DEVNULL,
            env=env,
            timeout=_GIT_TIMEOUT,
            check=True,
        )
    except FileNotFoundError:
        raise OSError("读取远程来源需要安装 Git") from None
    except subprocess.TimeoutExpired:
        raise OSError(f"{action}超时（{_GIT_TIMEOUT} 秒）") from None
    except subprocess.CalledProcessError:
        raise OSError(f"{action}失败，请检查分支、网络和 Git 访问权限") from None
    return result.stdout


def _remote_sources(project: RepoProject, cache_dir: Path) -> dict[str, SourceDoc]:
    cache_dir.mkdir(parents=True, exist_ok=True)
    docs = {}
    total = 0
    with tempfile.TemporaryDirectory(prefix="repo-source-", dir=cache_dir) as temp:
        repo = str(Path(temp) / "snapshot.git")
        _git(
            [
                "clone", "--bare", "--filter=blob:none", "--depth=1",
                "--single-branch", "--no-tags", "--branch", project.branch, "--", project.repo, repo,
            ],
            "获取 GitHub 仓库快照",
        )
        command = ["--git-dir", repo]
        revision = _git(
            [*command, "rev-parse", "--verify", f"refs/heads/{project.branch}^{{commit}}"],
            "解析来源分支",
        ).strip()
        if not _OBJECT_ID.fullmatch(revision):
            raise OSError("Git 未返回有效的来源提交标识")
        revision = revision.decode("ascii")
        for name in project.docs:
            entries = _git(
                [*command, "--literal-pathspecs", "ls-tree", "-z", revision, "--", name],
                "定位远程 Markdown",
            )
            metadata, _, filename = entries.removesuffix(b"\0").partition(b"\t")
            fields = metadata.split()
            if (
                filename != name.encode("utf-8")
                or len(fields) != 3
                or fields[0] not in {b"100644", b"100755"}
                or fields[1] != b"blob"
                or not _OBJECT_ID.fullmatch(fields[2])
            ):
                raise ValueError(f"远程来源不存在或不是普通 Markdown 文件：{name}")
            oid = fields[2].decode("ascii")
            size = int(_git([*command, "cat-file", "-s", oid], "检查远程 Markdown 大小"))
            if size > _MAX_DOC_BYTES:
                raise ValueError(f"来源超过 {_MAX_DOC_BYTES // 1024} KiB：{name}")
            total += size
            if total > _MAX_PROJECT_BYTES:
                raise ValueError("项目来源总大小超过 4 MiB")
            blob = _git([*command, "cat-file", "blob", oid], "读取远程 Markdown")
            docs[name] = _source_doc(blob, name, revision)
    return docs


def read_sources(project: RepoProject, cache_dir: Path) -> dict[str, SourceDoc]:
    """Read a project's configured documents from its working tree or branch."""
    project = _project_from_record(project.name, _as_record(project))
    if _is_remote(project.repo):
        return _remote_sources(project, cache_dir)
    repo = _local_repo(project)
    docs = {}
    total = 0
    for name in project.docs:
        path = _local_source(repo, name)
        with path.open("rb") as handle:
            data = handle.read(_MAX_DOC_BYTES + 1)
        total += len(data)
        if total > _MAX_PROJECT_BYTES:
            raise ValueError("项目来源总大小超过 4 MiB")
        docs[name] = _source_doc(data, name)
    return docs
