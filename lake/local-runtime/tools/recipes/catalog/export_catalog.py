"""Read Solomon's existing classification without modifying the knowledge vault.

Example (run with Solomon's Python environment):
  python export_catalog.py --vault /path/to/vault --source /path/to/solomon/src
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import tempfile
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

sys.dont_write_bytecode = True


def stable_id(kind, path, identities, relocations):
    key = f"{kind}:{path}"
    if key not in identities:
        previous = sorted(f"{kind}:{old}" for old, new in relocations.items()
                          if new == path and f"{kind}:{old}" in identities)
        identities[key] = (identities[previous[0]] if previous else
                           f"{kind}-" + hashlib.sha256(key.encode()).hexdigest()[:20])
    return identities[key]


def build_catalog(scan, identities=None):
    """Adapt the backend DTO. No new classification or inferred membership."""
    identities = dict(identities or {})
    moves = scan.get("relocations", {})
    uid = lambda kind, path: stable_id(kind, path, identities, moves)
    topics = {n["path"]: n for n in scan["topics"]}
    pages = {n["path"]: n for n in scan["pages"]}
    topic_ids = {path: uid("directory", path) for path in topics}
    page_ids = {path: uid("page", path) for path in pages}
    material_ids = {p["material_id"]: uid("material", p["material_id"])
                    for p in pages.values()}
    if len(topics) != len(scan["topics"]) or len(pages) != len(scan["pages"]):
        raise ValueError("Duplicate directory/page identities in source catalog")
    for p in pages.values():
        if any(t not in topics for t in p["topics"]):
            raise ValueError(f"Unknown membership in {p['path']}")

    def record(n):
        members = sorted(set(n["members"]))
        if any(p not in pages for p in members):
            raise ValueError(f"Missing member in {n['path']}")
        materials = sorted({material_ids[pages[p]["material_id"]] for p in members})
        if len(materials) != n["material_count"]:
            raise ValueError(f"Material count mismatch in {n['path']}")
        return {"id": topic_ids[n["path"]], "path": n["path"], "title": n["title"],
                "role": n["role"], "description": n.get("description", ""),
                "parentIds": [topic_ids[p] for p in n["parents"]],
                "pageIds": [page_ids[p] for p in members], "pageCount": len(members),
                "materialIds": materials, "materialCount": len(materials)}

    directories = [record(n) for n in sorted(topics.values(), key=lambda n: n["path"])]
    output_pages = []
    for p in sorted(pages.values(), key=lambda n: n["path"]):
        output_pages.append({"id": page_ids[p["path"]], "path": p["path"], "title": p["title"],
                             "materialId": material_ids[p["material_id"]], "kind": p["kind"],
                             "topicIds": [topic_ids[t] for t in p["topics"]],
                             "domainIds": [topic_ids[t] for t in p["domains"]],
                             "subjectIds": [topic_ids[t] for t in p["subjects"]],
                             "membershipEvidence": {topic_ids[t]: {k: v for k, v in e.items()
                                if k in {"kind", "source", "body_line"}}
                                for t, e in p.get("evidence", {}).items()}})
    domains = [n for n in directories if n["role"] == "domain"]
    subjects = [n for n in directories if n["role"] == "subject"]
    no_subject = [p for p in output_pages if not p["subjectIds"]]
    solitary = defaultdict(list)
    for p in no_subject:
        solitary[p["materialId"]].append(p)
    solitary_records = []
    for material, variants in sorted(solitary.items()):
        paths = sorted(variants, key=lambda p: p["path"])
        solitary_records.append({"id": "solitary-" + material.removeprefix("material-"),
            "materialId": material, "title": paths[0]["title"], "path": paths[0]["path"],
            "pageIds": [p["id"] for p in paths], "pageCount": len(paths), "materialCount": 1,
            "domainIds": sorted({d for p in paths for d in p["domainIds"]}),
            "classification": "domain-only" if any(p["domainIds"] for p in paths) else "unclassified"})
    result = {"version": 1, "hierarchy": scan["hierarchy"], "directories": directories,
        "domains": domains, "subjects": subjects, "pages": output_pages,
        "solitary": solitary_records,
        "totals": {"domains": len(domains), "subjects": len(subjects), "pages": len(pages),
            "materials": len(material_ids), "solitaryFish": len(solitary_records),
            "withoutSubjectPages": len(no_subject),
            "unclassifiedPages": sum(not p["domainIds"] for p in no_subject),
            "domainOnlyPages": sum(bool(p["domainIds"]) for p in no_subject),
            "fish": len(subjects) + len(solitary_records)},
        "warnings": scan.get("warnings", []),
        "mapping": {"domain": "school", "subject": "fish", "page": "knowledge-node",
                    "solitary": "one-fish-per-unassigned-material", "sizeBy": "unique-materials"}}
    if result["totals"]["materials"] != scan["material_count"]:
        raise ValueError("Global material count mismatch")
    return result, identities


def vault_digest(vault):
    files = {vault / "topics.json", vault / ".obsidian/graph.json", vault / ".kb/topics-catalog.json"}
    for folder in ("concepts", "entities", "comparisons", "queries"):
        files.update((vault / folder).rglob("*.md"))
    return {f.relative_to(vault).as_posix(): hashlib.sha256(f.read_bytes()).hexdigest()
            for f in sorted(files) if f.is_file()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vault", required=True, type=Path)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--python-deps", type=Path)
    parser.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[3]/'data')
    args = parser.parse_args()
    if args.out.resolve().is_relative_to(args.vault.resolve()):
        raise ValueError("Export directory must be outside the knowledge vault")
    if args.python_deps:
        sys.path.insert(0, str(args.python_deps))
    sys.path.insert(0, str(args.source))
    from solomon.topics import scan
    before = vault_digest(args.vault)
    source = scan(args.vault)
    if source["hierarchy"].get("status") != "active":
        raise ValueError("The formal topic hierarchy must be active before exporting the lake")
    registry = args.out / "identities.json"
    identities = json.loads(registry.read_text(encoding="utf-8")) if registry.exists() else {}
    catalog, identities = build_catalog(source, identities)
    after = vault_digest(args.vault)
    if before != after:
        raise RuntimeError("Vault changed while scanning; snapshot was not published. Retry after writes finish.")
    try:
        captured_at = datetime.now(ZoneInfo("Asia/Shanghai")).isoformat(timespec="seconds")
    except Exception:
        from datetime import timezone, timedelta
        captured_at = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")
    catalog["snapshot"] = {"capturedAt": captured_at, "refresh": "read-only-export",
                            "source": "solomon.topics.scan", "revision": source["hierarchy"].get("revision")}
    payload = json.dumps(catalog, ensure_ascii=False, indent=2) + "\n"
    args.out.mkdir(parents=True, exist_ok=True)
    def publish(name, content):
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=args.out, delete=False) as file:
            file.write(content)
            temporary = file.name
        try:
            os.replace(temporary, args.out / name)
        finally:
            Path(temporary).unlink(missing_ok=True)
    publish("catalog.json", payload)
    publish("catalog.js", "globalThis.LakeKnowledgeCatalog=" +
        json.dumps(catalog, ensure_ascii=False).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029") + ";\n")
    publish("identities.json", json.dumps(identities, ensure_ascii=False, indent=2) + "\n")
    publish("export-verification.json", json.dumps({"vaultUnchanged": True,
        "checkedFiles": len(before), "inputDigest": hashlib.sha256(json.dumps(before, sort_keys=True).encode()).hexdigest(),
        "catalogDigest": hashlib.sha256(payload.encode()).hexdigest(), "totals": catalog["totals"]}, indent=2) + "\n")
    print(json.dumps({"vaultUnchanged": True, "checkedFiles": len(before), "totals": catalog["totals"]}))


if __name__ == "__main__":
    main()
