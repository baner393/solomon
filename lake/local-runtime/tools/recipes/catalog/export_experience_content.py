"""Export registered pages, their evidenced reading versions and referenced local images."""
from __future__ import annotations

import argparse
import hashlib
import json
import posixpath
import re
from urllib.parse import unquote
import sys
from pathlib import Path, PurePosixPath
from tempfile import NamedTemporaryFile
import os

sys.dont_write_bytecode = True
from export_catalog import vault_digest
from reading_assets import MARKDOWN, ReadingAssets, within_vault


# The caller selects a compatible Solomon core before opening a vault.
# Lazy imports also allow --help without requiring a particular checkout.
def _metadata(*args, **kwargs):
    from solomon.topics import _metadata as impl
    return impl(*args, **kwargs)


def _resolver(*args, **kwargs):
    from solomon.topics import _resolver as impl
    return impl(*args, **kwargs)


def _without_managed(*args, **kwargs):
    from solomon.topics import _without_managed as impl
    return impl(*args, **kwargs)


RELATED_SECTIONS = {
    "相关页面", "关联页面", "相关资料", "关联资料", "相关链接", "相关知识", "知识关联",
    "参见", "另见", "延伸阅读", "related", "related pages", "see also", "further reading",
}
WIKILINK = re.compile(r"(?<![!\\])\[\[([^\[\]\n]+)\]\]")
MARKDOWN_LINK = re.compile(r"(?<![!\\])\[[^\[\]\n]+\]\((?:<([^>\n]+)>|([^()\s]+))\)")


def related_targets(text):
    meta, body = _metadata(text)
    related = meta.get("related", [])
    for value in related if isinstance(related, list) else [related]:
        # An unquoted YAML sequence item '- [[page]]' parses as [['page']].
        if (isinstance(value, list) and len(value) == 1 and isinstance(value[0], list)
                and len(value[0]) == 1):
            value = value[0][0]
        if isinstance(value, str):
            yield "related-field", "wiki", value

    # Remove managed navigation, fenced examples and inline examples before
    # reading headings. Preserve line boundaries so code cannot create links.
    lines = []
    fence = None
    for line in _without_managed(body).splitlines():
        delimiter = re.match(r"^ {0,3}(`{3,}|~{3,})(.*)$", line)
        if fence:
            if (delimiter and delimiter[1][0] == fence[0]
                    and len(delimiter[1]) >= len(fence) and not delimiter[2].strip()):
                fence = None
        elif delimiter:
            fence = delimiter[1]
        else:
            lines.append(line)
    prose = re.sub(r"<!--.*?(?:-->|\Z)", "", "\n".join(lines), flags=re.S)
    prose = re.sub(r"<(pre|code|script|style)\b[^>]*>.*?(?:</\1\s*>|\Z)", "", prose, flags=re.S | re.I)
    prose = re.sub(r"%%.*?(?:%%|\Z)", "", prose, flags=re.S)
    prose = re.sub(r"(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)", "", prose, flags=re.S)
    in_related = False
    navigation_level = 0
    for line in prose.splitlines():
        if line.startswith(("    ", "\t", ">")):
            continue
        heading = re.match(r"^ {0,3}(#{1,6})\s+(.+)$", line)
        if heading:
            level = len(heading[1])
            label = heading[2].strip().strip("#").strip().casefold()
            if navigation_level and level <= navigation_level:
                navigation_level = 0
            if label in {"目录", "索引", "导航", "contents", "table of contents", "navigation", "index"}:
                navigation_level = navigation_level or level
            in_related = not navigation_level and label in RELATED_SECTIONS
        elif in_related:
            for match in WIKILINK.finditer(line):
                yield "related-section", "wiki", match[1]
            for match in MARKDOWN_LINK.finditer(line):
                yield "related-section", "markdown", match[1] or match[2]


def explicit_page_relations(pages, records, markdown_paths):
    # Other vault filenames participate in ambiguity checks, but only
    # registered source/target pages can produce an edge.
    catalog_by_path = {p["path"]: p for p in pages}
    names = {p: {"title": p, "aliases": [], "moc": False} for p in markdown_paths}
    resolve = _resolver(names, {})
    edges = set()
    for record in records:
        source = catalog_by_path[record["path"]]
        for kind, syntax, value in related_targets(record["text"]):
            value = value.strip().removeprefix("[[").removesuffix("]]")
            value = unquote(value.split("|", 1)[0].split("#", 1)[0]).strip()
            if not value or re.match(r"^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|//)", value):
                continue
            if syntax == "markdown":
                if not value.lower().endswith(".md"):
                    continue
                value = posixpath.normpath(posixpath.join(posixpath.dirname(record["path"]), value)).lstrip("/")
                dest = catalog_by_path.get(value)
            else:
                if value.startswith(("./", "../")):
                    value = posixpath.normpath(posixpath.join(posixpath.dirname(record["path"]), value))
                dest = catalog_by_path.get(resolve(value.removesuffix(".md")))
            if dest and source["materialId"] != dest["materialId"]:
                edges.add((record["id"], dest["id"], kind))
    return [{"fromPage": a, "toPage": b, "kind": kind} for a, b, kind in sorted(edges)]


def declared_sources(metadata):
    sources = metadata.get("sources", [])
    for item in sources if isinstance(sources, list) else [sources]:
        if isinstance(item, dict):
            item = item.get("path") or item.get("url")
        if isinstance(item, str):
            value = item.strip().removeprefix("[[").removesuffix("]]").split("|", 1)[0]
            path = PurePosixPath(value)
            if (path.parts[:2] in {("raw", "articles"), ("raw", "notes"), ("raw", "papers")}
                    and ".." not in path.parts and path.suffix.lower() == ".md"):
                yield path.as_posix()


def reading_role(path, metadata, tokens):
    kind = str(metadata.get("type", "")).lower()
    explicit = str(metadata.get("representation", "")).lower()
    if explicit in {"distilled", "notes", "raw"}:
        return explicit
    name = PurePosixPath(path)
    if path.startswith("raw/"):
        if kind in {"notes", "note"} or name.stem.endswith("_notes") or name.parts[1] == "notes":
            return "notes"
        return "raw"
    if kind in {"notes", "note"}:
        return "notes"
    if re.search(r"[-_·（(]五层(?:知识)?提炼[）)]?$", name.stem):
        return "distilled"
    # The Solomon template has five numbered headings. Fenced examples and prose
    # about the method do not identify a distilled representation.
    levels = set()
    for i, token in enumerate(tokens[:-1]):
        if token.type == "heading_open":
            match = re.match(r"^L([1-5])\s*[-｜|:：·（(\s]*\s*(?:事实|信息|操作|原理|概念|方法|决策|体系)", tokens[i+1].content, re.I)
            if match:
                levels.add(match[1])
    return "distilled" if len(levels) == 5 else "page"


def source_variants(path):
    yield path
    # Solomon's ingest pipeline writes a pair under this exact shared basename.
    for ending, other in [("_raw.md", "_notes.md"), ("_notes.md", "_raw.md")]:
        if path.endswith(ending):
            yield path[:-len(ending)] + other


def enrich_reading(content, catalog, vault, assets):
    pages = {p["id"]: p for p in catalog["pages"]}
    sources, links, reads = {}, set(), {}
    for record in content["pages"]:
        metadata, body = _metadata(record["text"])
        tokens = MARKDOWN.parse(body)
        record["role"] = reading_role(record["path"], metadata, tokens)
        declared = list(declared_sources(metadata))
        if assets is not None:
            assets.attach(record, tokens, declared)
        material = pages[record["id"]]["materialId"]
        pending = declared
        seen = set()
        while pending:
            declared = pending.pop()
            for relative in source_variants(declared):
                if relative in seen:
                    continue
                seen.add(relative)
                file = within_vault(vault, vault, relative)
                if not file or not file.is_relative_to(vault.joinpath(*PurePosixPath(relative).parts[:2])):
                    continue
                if relative not in sources:
                    raw = file.read_bytes()
                    source_id = "source-" + hashlib.sha256(relative.encode()).hexdigest()[:20]
                    text = raw.decode("utf-8-sig")
                    smeta, sbody = _metadata(text)
                    stokens = MARKDOWN.parse(sbody)
                    source = {"id": source_id, "path": relative, "title": str(smeta.get("title") or file.stem),
                              "text": text, "sha256": hashlib.sha256(raw).hexdigest(),
                              "role": reading_role(relative, smeta, stokens)}
                    upstream = tuple(declared_sources(smeta))
                    if assets is not None:
                        assets.attach(source, stokens, upstream)
                    sources[relative] = source, upstream
                    reads[file] = source["sha256"]
                source, upstream = sources[relative]
                links.add((material, source["id"]))
                if source["role"] == "notes":
                    pending.extend(upstream)
    content["sourcePages"] = [sources[k][0] for k in sorted(sources)]
    content["materialSources"] = [{"materialId": a, "pageId": b} for a, b in sorted(links)]
    if assets is not None:
        reads.update({path: name.split(".")[0] for path, name in assets.names.items() if name})
    if any(hashlib.sha256(path.read_bytes()).hexdigest() != digest for path, digest in reads.items()):
        raise RuntimeError("A source version or referenced image changed during export")


def export_content(catalog, vault, assets=None):
    vault = vault.resolve(strict=True)
    before = vault_digest(vault)
    records, seen = [], set()
    for page in catalog["pages"]:
        relative = PurePosixPath(page["path"])
        if relative.is_absolute() or ".." in relative.parts or "\\" in page["path"]:
            raise ValueError("Invalid catalog page path")
        source = (vault / relative).resolve(strict=True)
        if not source.is_relative_to(vault) or source.suffix.lower() != ".md":
            raise ValueError("Catalog page escapes the vault or is not Markdown")
        if page["id"] in seen:
            raise ValueError("Duplicate catalog page identity")
        seen.add(page["id"])
        raw = source.read_bytes()
        records.append({"id": page["id"], "path": page["path"],
                        "text": raw.decode("utf-8-sig"),
                        "sha256": hashlib.sha256(raw).hexdigest()})
    md_paths = [p.relative_to(vault).as_posix() for p in vault.rglob("*.md") if p.is_file()]
    links = explicit_page_relations(catalog["pages"], records, md_paths)
    content = {"version": 1, "snapshot": dict(catalog["snapshot"]), "pages": records, "pageRelations": links}
    enrich_reading(content, catalog, vault, assets if assets is not None else ReadingAssets(vault))
    if before != vault_digest(vault):
        raise RuntimeError("Vault changed while reading; retry from a fresh catalog")
    return content, before


def publish(path, data):
    with NamedTemporaryFile(dir=path.parent, delete=False) as file:
        name = file.name
        try:
            file.write(data)
        except BaseException:
            file.close()
            Path(name).unlink(missing_ok=True)
            raise
    try:
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vault", required=True, type=Path)
    parser.add_argument("--catalog", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    if args.out.resolve().is_relative_to(args.vault.resolve()):
        raise ValueError("Output must remain outside the source knowledge vault")
    catalog = json.loads(args.catalog.read_text(encoding="utf-8"))
    assets = ReadingAssets(args.vault.resolve(strict=True))
    content, before = export_content(catalog, args.vault, assets)
    digest = hashlib.sha256(json.dumps(before, sort_keys=True).encode()).hexdigest()
    verification_path = args.catalog.parent / "export-verification.json"
    if verification_path.exists():
        verified = json.loads(verification_path.read_text(encoding="utf-8"))
        if verified["inputDigest"] != digest:
            raise RuntimeError("Catalog and reading snapshot do not describe the same source state")
    args.out.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(content, ensure_ascii=False)
    if assets.files:
        asset_dir = args.out / "experience-content.assets"
        asset_dir.mkdir(exist_ok=True)
        for filename, data in assets.files.items():
            publish(asset_dir / filename, data)
    publish(args.out / "experience-content.json", (payload + "\n").encode())
    publish(args.out / "experience-content.js", (
        "globalThis.LakeExperienceContent=" + payload.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029") + ";\n").encode())
    record = {"vaultUnchanged": True, "catalogRevision": catalog["snapshot"]["revision"],
              "pages": len(content["pages"]), "inputDigest": digest,
              "sourcePages": len(content["sourcePages"]), "images": len(assets.files),
              "contentDigest": hashlib.sha256(payload.encode()).hexdigest(),
              "sourceBytes": sum(len(p["text"].encode()) for p in content["pages"])}
    publish(args.out / "content-verification.json", (json.dumps(record, indent=2) + "\n").encode())
    print(json.dumps(record))


if __name__ == "__main__":
    main()
