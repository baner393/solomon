"""Keep the lake catalog small; open only selected material and referenced images."""
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
from threading import Lock, Thread
import time
from uuid import uuid4

from export_catalog import build_catalog, vault_digest
from export_experience_content import (MARKDOWN, _metadata, declared_sources,
                                       enrich_reading, explicit_page_relations)
from reading_assets import ReadingAssets
from runtime_directory_cache import DirectoryCache


class Generation:
    def __init__(self, revision, catalog, vault, fingerprints):
        self.revision, self.catalog, self.vault = revision, catalog, vault
        self.fingerprints = fingerprints
        self.pages, self.images = {}, {}
        for page in catalog["pages"]:
            self.pages.setdefault(page["materialId"], []).append(page)
        self.lock = Lock()
        self.cache = OrderedDict()
        self.reading_cache = OrderedDict()
        self.media_lock = Lock()
        self.image_cache = OrderedDict()
        self.image_index = None
        self.link_lock = Lock()
        self.links = None

    def records(self, pages):
        out = []
        for page in pages:
            path = (self.vault / page["path"]).resolve(strict=True)
            if not path.is_relative_to(self.vault) or path.suffix.lower() != ".md":
                raise ValueError("Unsafe reading path")
            raw = path.read_bytes()
            digest = hashlib.sha256(raw).hexdigest()
            if self.fingerprints.get(page["path"]) != digest:
                raise RuntimeError("Material changed; refresh the directory")
            out.append({"id": page["id"], "path": page["path"], "text": raw.decode("utf-8-sig"),
                        "sha256": digest})
        return out

    def material(self, key):
        with self.lock:
            if key not in self.pages:
                raise KeyError(key)
            if key in self.cache:
                body = self.cache[key]
                self.cache.move_to_end(key)
                return body
            pages = self.pages[key]
            records = self.records(pages)
            body = {"version": 1, "snapshot": self.catalog["snapshot"], "pages": records}
            assets = ReadingAssets(self.vault)
            enrich_reading(body, {"pages": pages}, self.vault, assets)
            if self.records(pages) != records_without_enrichment(records):
                raise RuntimeError("Material changed while reading")
            self.images.update({name: path for path, name in assets.names.items() if name})
            self.cache[key] = body
            while len(self.cache) > 6:
                self.cache.popitem(last=False)
            return body

    def reading(self, key, page_id=None):
        with self.lock:
            body = self.reading_cache.get(key)
            if body is not None:
                self.reading_cache.move_to_end(key)
        if body is None:
            if key not in self.pages:
                raise KeyError(key)
            pages = self.pages[key]
            records = self.records(pages)
            body = {"version": 1, "snapshot": self.catalog["snapshot"], "pages": records}
            # Keep the existing version discovery and verification, without resolving any image.
            enrich_reading(body, {"pages": pages}, self.vault, None)
            if self.records(pages) != records_without_enrichment(records):
                raise RuntimeError("Material changed while reading")
            with self.lock:
                self.reading_cache[key] = body
                while len(self.reading_cache) > 6:
                    self.reading_cache.popitem(last=False)
        records = body["pages"] + body["sourcePages"]
        if not records:
            raise KeyError(key)
        if page_id is None:
            rank = {"distilled": 0, "notes": 1, "raw": 2, "page": 3}
            primary = min(records, key=lambda p: (rank.get(p.get("role"), 3), p["path"], p["id"]))
        else:
            primary = next((p for p in records if p["id"] == page_id), None)
            if primary is None:
                raise KeyError(page_id)
        versions = []
        catalog_pages = {page["id"]: page for page in self.pages[key]}
        for p in records:
            meta = catalog_pages.get(p["id"], p)
            versions.append({**{k: p[k] for k in ("id", "path", "role")},
                             "title": meta.get("title", p["path"]),
                             "kind": meta.get("kind")})
        return {"snapshot": body["snapshot"], "versions": versions, "page": primary}

    def reading_images(self, key, page_id, digest):
        if not page_id or not digest:
            raise KeyError("Missing page or source version")
        page = self.reading(key, page_id)["page"]
        if page["sha256"] != digest:
            raise RuntimeError("Reading version changed")
        cache_key = (key, page_id, digest)
        with self.media_lock:
            if cache_key in self.image_cache:
                self.image_cache.move_to_end(cache_key)
                return self.image_cache[cache_key]
            assets = ReadingAssets(self.vault)
            # Keep the expensive fallback name index in memory for this verified generation.
            assets.by_name = self.image_index
            metadata, text = _metadata(page["text"])
            reading = dict(page)
            assets.attach(reading, MARKDOWN.parse(text), declared_sources(metadata))
            self.image_index = assets.by_name
            with self.lock:
                self.images.update({name: path for path, name in assets.names.items() if name})
            result = {"pageId": page_id, "sha256": digest, "images": reading.get("images", {})}
            self.image_cache[cache_key] = result
            while len(self.image_cache) > 18:
                self.image_cache.popitem(last=False)
            return result

    def asset(self, name):
        with self.lock:
            path = self.images.get(name)
        if path is None:
            return None
        resolved = path.resolve(strict=True)
        if not resolved.is_relative_to(self.vault):
            return None
        data = resolved.read_bytes()
        return data if hashlib.sha256(data).hexdigest() == name.split(".")[0] else None

    def relations(self):
        with self.link_lock:
            if self.links is None:
                def markdown_paths():
                    paths = []
                    for directory, _, files in os.walk(self.vault):
                        base = Path(directory).relative_to(self.vault)
                        paths.extend((base / name).as_posix() for name in files if name.endswith(".md"))
                    return paths

                # Different I/O streams: read and verify the registered bodies
                # while collecting every filename for ambiguity checks.
                with ThreadPoolExecutor(max_workers=1, thread_name_prefix="lake-relations") as pool:
                    checked = pool.submit(self.records, self.catalog["pages"])
                    paths = markdown_paths()
                    records = checked.result()
                self.links = explicit_page_relations(self.catalog["pages"], records, paths)
            return self.links


def records_without_enrichment(records):
    return [{k: item[k] for k in ("id", "path", "text", "sha256")} for item in records]


class LazySnapshot:
    def __init__(self, vault, scan, directory_cache=None):
        self.vault = vault.resolve(strict=True)
        self.scan, self.lock = scan, Lock()
        self.identities, self.current, self.previous = {}, None, None
        self.check_lock = Lock()
        self.checking, self.last_checked, self.last_status = False, float("-inf"), "unavailable"
        self.disk = DirectoryCache(directory_cache, self.vault) if directory_cache is not None else None
        if self.disk and (saved := self.disk.load()):
            revision, catalog, fingerprints, self.identities = saved
            self.current = Generation(revision, catalog, self.vault, fingerprints)

    def refresh(self, *, force=False):
        with self.lock:
            # Avoid duplicate cold scans when two tabs arrive at the same time.
            if not force and self.current and time.monotonic() - self.last_checked <= 2:
                return self.last_status, self.current
            state, generation = self._refresh(force)
            with self.check_lock:
                self.last_checked, self.last_status = time.monotonic(), state
            return state, generation

    def _refresh(self, force):
        try:
            before = vault_digest(self.vault)
            cache_path = self.vault / ".kb/topics-catalog.json"
            if cache_path.is_file():
                cache = json.loads(cache_path.read_bytes())
                if not isinstance(cache, dict) or cache.get("status") in ("processing", "failed"):
                    raise ValueError("Topic catalog unavailable")
            source = self.scan(self.vault)
            if source["hierarchy"]["status"] != "active" or before != vault_digest(self.vault):
                raise ValueError("Topic catalog unavailable or changed while reading")
            catalog, identities = build_catalog(source, self.identities)
            if not force and self.current and before == self.current.fingerprints:
                self.identities = identities
                return "ready", self.current
            revision = uuid4().hex
            catalog["snapshot"] = {"revision": revision, "refresh": "local-runtime-lazy"}
            self.previous, self.current = self.current, Generation(revision, catalog, self.vault, before)
            self.identities = identities
            if self.disk:
                self.disk.save(self.current, identities)
            return "ready", self.current
        except (OSError, ValueError, KeyError, RuntimeError, TypeError):
            return ("stale", self.current) if self.current is not None else ("unavailable", None)


    def start(self, *, fresh=False):
        """Cold starts wait; warm starts return immediately and coalesce checks."""
        if fresh or self.current is None:
            return self.refresh(force=fresh)
        with self.check_lock:
            if not self.checking and time.monotonic() - self.last_checked > 2:
                self.checking = True
                Thread(target=self._check, daemon=True, name="lake-directory-check").start()
            return ("checking" if self.checking else self.last_status), self.current

    def _check(self):
        try:
            self.refresh()
        finally:
            with self.check_lock:
                self.checking = False

    def status(self, token):
        with self.check_lock:
            if self.checking:
                return "checking"
            if self.last_status != "ready":
                return self.last_status
            return "ready" if self.current and self.current.revision == token else "new"

    def generation(self, token):
        # Reuse an already published immutable directory without blocking on rescans.
        return next((g for g in (self.current, self.previous) if g and g.revision == token), None)

    def asset(self, name):
        for g in (self.current, self.previous):
            if g is not None and (data := g.asset(name)) is not None:
                return data
        return None
