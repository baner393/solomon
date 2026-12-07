"""Compile the public Solomon history into the lake's ordinary fish/reader model."""
import argparse
import hashlib
import json
import re
from pathlib import Path

ROLE = {"distilled": ("distilled", "提炼版"), "notes": ("notes", "笔记"), "original": ("raw", "原文")}
MEDIA = re.compile(r"^assets/demo/[a-zA-Z0-9_.-]+\.(?:jpg|jpeg|png|svg|webp)$")


def compile_catalog(library):
    domains, subjects, pages, directories, materials = [], [], [], [], []
    identifiers, articles = set(), {}
    links = set()

    def identify(record):
        key = record["id"]
        if not isinstance(key, str) or not re.fullmatch(r"[\w.-]+", key) or key in identifiers:
            raise ValueError(f"Duplicate or invalid identifier: {key}")
        if not str(record["title"]).strip():
            raise ValueError(f"Missing title for {key}")
        identifiers.add(key)
        return key, record["title"]

    for domain in library["domains"]:
        domain_id, title = identify(domain)
        d = {"id": domain_id, "title": title, "materialCount": 0, "pageCount": 0}
        domains.append(d)
        directories.append({"id": domain_id, "role": "domain", "title": title, "parentIds": []})
        for topic in domain["topics"]:
            topic_id, title = identify(topic)
            subject = {"id": topic_id, "title": title, "parentIds": [domain_id], "path": f"专题/{topic_id}.md",
                       "pageIds": [], "materialIds": []}
            subjects.append(subject)
            directories.append({"id": topic_id, "role": "subject", "title": title, "parentIds": [domain_id]})
            for doc in topic["docs"]:
                key, title = identify(doc)
                articles[key] = doc
                if not doc["distilled"].strip():
                    raise ValueError(f"Missing distilled article: {key}")
                versions = []
                m = {"id": key, "title": title, "subjectId": topic_id, "subjectIds": [topic_id], "representations": versions}
                materials.append(m)
                subject["materialIds"].append(key)
                for field, (role, label) in ROLE.items():
                    if not doc.get(field):
                        continue
                    pid = f"{key}/{role}"
                    path = key + ("" if role == "distilled" else "." + role) + ".md"
                    versions.append({"id": pid, "role": role, "title": title if role == "distilled" else title+" · "+label,
                                     "label": label, "path": path, "text": doc[field], "available": True})
                    pages.append({"id": pid, "materialId": key, "title": title, "kind": "knowledge",
                                  "path": path, "subjectIds": [topic_id], "topicIds": [topic_id], "domainIds": [domain_id]})
                    subject["pageIds"].append(pid)
            subject["pageCount"] = len(subject["pageIds"])
            subject["materialCount"] = len(subject["materialIds"])
            if not subject["materialCount"]:
                raise ValueError(f"Empty topic: {topic_id}")
            for count in ("pageCount", "materialCount"):
                d[count] += subject[count]
    for material in materials:
        key = material["id"]
        refs = list(dict.fromkeys(articles[key].get("related", [])))
        for target in refs:
            if target not in articles or target == key:
                raise ValueError(f"Invalid reference: {key} -> {target}")
            links.add(tuple(sorted((key, target))))
        text = material["representations"][0]["text"]
        missing = [target for target in refs if "[[" + articles[target]["title"] + "]]" not in text
                   and f"]({target}.md)" not in text]
        if missing:
            material["representations"][0]["text"] += "\n\n### 参见\n\n" + "\n".join(
                f"- [{articles[target]['title']}]({target}.md)" for target in missing)
    revision = hashlib.sha256(json.dumps(library, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:16]
    totals = {"domains": len(domains), "subjects": len(subjects), "pages": len(pages), "materials": len(materials),
              "solitaryFish": 0, "fish": len(subjects)}
    catalog = {"version": 1, "hierarchy": {"status": "active", "revision": revision}, "snapshot": {"revision": revision},
               "domains": domains, "subjects": subjects, "pages": pages, "directories": directories,
               "totals": totals, "solitary": [], "warnings": []}
    return {"catalog": catalog, "materials": materials, "relations": [{"from": a, "to": b, "kind": "related"} for a,b in sorted(links)]}


def main():
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--content", type=Path, default=root / "content/knowledge.json")
    parser.add_argument("--output", type=Path, default=root / "demo/catalog.js")
    args = parser.parse_args()
    library = json.loads(args.content.read_text(encoding="utf-8"))
    result = compile_catalog(library)
    media = set()
    for material in result["materials"]:
        for v in material["representations"]:
            for url in re.findall(r"!\[[^\]]*\]\(([^ )]+)", v["text"]):
                if not MEDIA.fullmatch(url):
                    raise ValueError(f"Use a local public image under assets/demo/: {url}")
                if not (args.output.resolve().parents[1] / url).is_file():
                    raise ValueError(f"Missing image: {url}")
                media.add(url)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text("globalThis.LakeExperienceDemo=" + json.dumps(result, ensure_ascii=False, separators=(",",":"))
        + ";\nconst publicImages=new Set("+json.dumps(sorted(media))+");\n"
        + "LakeExperienceDemo.imageUrl=(_page,raw)=>publicImages.has(raw)?'../'+raw:null;\n"
        + "globalThis.LakeKnowledgeCatalog=LakeExperienceDemo.catalog;\n", encoding="utf-8")
    print(f"{result['catalog']['totals']}, {len(result['relations'])} cited pairs, {len(media)} images")


if __name__ == "__main__":
    main()

