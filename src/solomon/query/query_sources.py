"""Query answer provenance: model chooses IDs; program supplies trusted titles."""
import hashlib
import json
from pathlib import Path


def evidence_pages(hits, reader, roots, budget=15000):
    pages, remaining, seen = [], budget, set()
    for path, category, title, snippet, rank, scope in hits:
        if scope not in roots:
            continue
        root = Path(roots[scope]).resolve()
        target = (root / path).resolve()
        identity = scope + ':' + path
        if not target.is_relative_to(root) or not target.is_file() or identity in seen:
            continue
        body = reader(path, scope)
        if not body.strip() or remaining < 100:
            continue
        body = body[:remaining]
        pages.append({'id': identity, 'title': title, 'scope': scope, 'path': path, 'body': body})
        remaining -= len(body)
        seen.add(identity)
    return pages


def validated_sources(ids, pages):
    if not isinstance(ids, list):
        raise ValueError('used_source_ids must be an array')
    allowed = {p['id']: p for p in pages}
    sources, seen = [], set()
    for key in ids:
        if not isinstance(key, str) or key not in allowed or key in seen:
            continue
        p = allowed[key]
        sources.append({k: p[k] for k in ('id', 'title', 'scope', 'path')})
        seen.add(key)
    return sources


def decode_answer(raw, pages, question='', context=''):
    text = raw.strip()
    if text.startswith('~~~'):
        raise ValueError('Expected JSON response')
    if text.startswith(chr(96)*3):
        text = text.split('\n',1)[1].rsplit(chr(96)*3,1)[0]
    data = json.loads(text)
    if not isinstance(data, dict) or not isinstance(data.get('answer'), str) or not data['answer'].strip():
        raise ValueError('Missing answer')
    sources = validated_sources(data.get('used_source_ids'), pages)
    sources = classify_sources(sources, pages, data.get('source_usage'), question, context)
    return {'answer': data['answer'], 'sources': sources, 'basis': evidence_basis(sources)}


def evidence_key(question, pages):
    payload = json.dumps([question, pages], ensure_ascii=False, sort_keys=True)
    return 'structured-sources-v2-classified:' + hashlib.sha256(payload.encode()).hexdigest()

# These are generic technical terms, not a deployment-specific domain whitelist.
_GENERIC_NAMES = {"agent", "agents", "sku", "api", "llm", "rag", "http", "https", "json", "sql"}


def domain_terms(question, context=""):
    import re
    names, seen = [], set()
    for value in (context, question):
        for name in re.findall(r"[A-Za-z][A-Za-z0-9_-]{2,}", value):
            key = name.casefold()
            if key not in _GENERIC_NAMES and key not in seen:
                names.append(name)
                seen.add(key)
        if names:
            return names[:6]  # an explicit learning context defines the target domain
    return []


def domain_matches(text, anchors):
    import re
    return sum(bool(re.search(r"(?<![A-Za-z0-9])" + re.escape(term) + r"(?![A-Za-z0-9])", text, re.I)) for term in anchors)


def classify_sources(sources, pages, usage, question="", context=""):
    if usage is None:
        usage = []
    if not isinstance(usage, list):
        raise ValueError("source_usage must be an array")
    notes = {}
    for item in usage:
        if not isinstance(item, dict) or not isinstance(item.get("id"), str):
            raise ValueError("Invalid source usage")
        if item["id"] in notes:
            raise ValueError("Duplicate source usage")
        notes[item["id"]] = item
    lookup = {page["id"]: page for page in pages}
    anchors = domain_terms(question, context)
    classified = []
    for source in sources:
        item = notes.get(source["id"], {})
        relation = item.get("relation", "unclassified")
        if relation not in ("direct", "transfer", "unclassified"):
            raise ValueError("Unknown evidence relation")
        fields = {}
        for key in ("reason", "limitations"):
            value = item.get(key, "")
            if not isinstance(value, str) or len(value) > 240:
                raise ValueError("Invalid source explanation")
            fields[key] = " ".join(value.split())
        page = lookup[source["id"]]
        if relation == "direct" and anchors and not domain_matches(page["title"] + "\n" + page.get("body", ""), anchors):
            relation = "transfer"
            fields["limitations"] = ("页面未覆盖当前领域标识，仅作方法迁移；" + fields["limitations"])[:240]
        if relation == "transfer" and (not fields["reason"] or not fields["limitations"]):
            relation = "unclassified"
        classified.append(dict(source, relation=relation, **fields))
    return classified


def evidence_basis(sources):
    relations = {s.get("relation", "unclassified") for s in sources}
    if not relations:
        return "general"
    if "unclassified" in relations:
        return "unclassified"
    if relations == {"direct"}:
        return "kb"
    return "transfer" if relations == {"transfer"} else "mixed"
