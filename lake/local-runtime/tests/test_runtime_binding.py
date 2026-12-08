"""End-to-end local runtime test using the real short-document ingest path."""
import json
import jieba
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener

ROOT = Path(__file__).resolve().parents[1]
CORE = Path(os.environ.get("SOLOMON_TEST_SOURCE", ROOT.parents[1] / "src")).resolve()
sys.path[:0] = [str(ROOT / "tools"), str(CORE)]
from serve_runtime import make_server
from solomon.topics import scan


class RuntimeBindingTests(unittest.TestCase):
    def test_actual_ingest_becomes_readable_and_keeps_identity(self):
        with tempfile.TemporaryDirectory(prefix="solomon-lake-") as temp:
            root = Path(temp).resolve()
            vault = root / "vault"
            vault.mkdir()
            fts = root / "fts"
            (root / "home").mkdir()
            (root / "fixture.env").touch()
            title, marker = "LakeRuntimeCanary", "synthetic bridge marker 67be91"
            # Explicit empty assignment lets the short-text path avoid classification/model calls.
            topics_file = vault / "topics.json"
            topics_file.write_text(json.dumps({
                "version": 1,
                "hierarchy": {"status": "active", "revision": "isolated-smoke"},
                "overrides": {"concepts/LakeRuntimeCanary.md": []},
            }), encoding="utf-8")
            env = {
                "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
                "LANG": "C.UTF-8", "HOME": str(root / "home"),
                "PYTHONPATH": os.pathsep.join([str(CORE), str(Path(jieba.__file__).resolve().parents[1])]), "PYTHONDONTWRITEBYTECODE": "1",
                "SOLOMON_ENV_FILE": str(root / "fixture.env"),
                "SOLOMON_DATA_ROOT": str(root), "SOLOMON_VAULT": str(vault),
                "WORK_ROOT": str(root / "work"), "SOLOMON_FTS_DB": str(fts),
                "SOLOMON_TEMP": str(root / "temp"), "TMPDIR": str(root),
                "INGEST_LLM_BACKEND": "http", "LLM_BASE_URL": "http://127.0.0.1:0/v1",
                "LLM_TIMEOUT": "1",
            }
            fixture = root / "input.md"
            fixture.write_text("# Fixture\n\n" + marker + "\n\n" +
                               "A synthetic calibration record for local verification. " * 11, encoding="utf-8")
            with make_server(vault, scan, lazy=False) as server:
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                base = f"http://127.0.0.1:{server.server_port}"
                opener = build_opener(ProxyHandler({}))
                def req(path, **kwargs):
                    with opener.open(Request(base+path, **kwargs), timeout=10) as r:
                        self.assertEqual(r.headers["Cache-Control"], "no-store")
                        return r.read().decode()
                def snapshot():
                    data = req("/__lake/runtime.js")
                    def obj(name):
                        return json.JSONDecoder().raw_decode(data.split(f"globalThis.{name}=", 1)[1])[0]
                    return data, obj("LakeKnowledgeCatalog"), obj("LakeExperienceContent")
                try:
                    start, old, _ = snapshot()
                    self.assertIn('LakeRuntimeState="ready"', start)
                    self.assertFalse(old["pages"])
                    self.assertNotIn(marker, start)
                    result = subprocess.run(
                        [sys.executable, "-B", "-m", "solomon.cli", "ingest", str(fixture),
                         "--title", title, "--skip-preflight"],
                        cwd=root, env=env, capture_output=True, text=True, timeout=35,
                    )
                    self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                    self.assertTrue((fts / "kb_fts.db").is_file(), result.stdout)
                    body, catalog, reading = snapshot()
                    self.assertIn('LakeRuntimeState="ready"', body)
                    self.assertEqual(catalog["totals"]["materials"], 1)
                    page, = catalog["pages"]
                    identity = page["materialId"]
                    self.assertTrue(reading["pages"])
                    self.assertIn(marker, reading["pages"][0]["text"])
                    raw, = reading["sourcePages"]
                    self.assertEqual(raw["role"], "raw")
                    self.assertIn(marker, raw["text"])
                    self.assertEqual(reading["materialSources"], [{"materialId": identity, "pageId": raw["id"]}])
                    self.assertEqual(snapshot()[1]["pages"][0]["materialId"], identity)
                    # Evaluate the payload with the exact JS adapter used by the Lake.
                    if shutil.which("node"):
                        adapter = ROOT / "app/runtime/real-experience-data.js"
                        node = subprocess.run(
                            ["node", "-e", """
const assert=require('node:assert/strict'),fs=require('node:fs');
const v=JSON.parse(fs.readFileSync(0,'utf8'));
const data=require(process.argv[1]).create(v.catalog,v.reading);
assert.equal(data.contentStatus,'ready');
assert.equal(data.materials.length,1);
assert.equal(data.materials[0].id,v.identity);
assert.equal(data.materials[0].representations.length,2);
assert(data.materials[0].representations.every(x=>x.available&&x.text.includes(v.marker)));
""", str(adapter)], input=json.dumps(dict(catalog=catalog, reading=reading, identity=identity, marker=marker)),
                            text=True, capture_output=True, timeout=10,
                        )
                        self.assertEqual(node.returncode, 0, node.stdout + node.stderr)
                    browser_node = os.environ.get("SOLOMON_RUNTIME_BROWSER_NODE")
                    if browser_node:
                        script = ROOT / "tests/runtime-binding-browser.cjs"
                        winpath = subprocess.check_output(["wslpath", "-w", str(script)], text=True).strip()
                        browser = subprocess.run([browser_node, winpath, base, identity], text=True,
                                                 capture_output=True, timeout=50)
                        self.assertEqual(browser.returncode, 0, browser.stdout + browser.stderr)
                        print(browser.stdout.strip())
                    cache = vault / ".kb/topics-catalog.json"
                    cache.write_text('{"status":"processing"}', encoding="utf-8")
                    self.assertIn('LakeRuntimeState="stale"', req("/__lake/runtime.js"))
                    cache.write_text("[]", encoding="utf-8")
                    self.assertIn('LakeRuntimeState="stale"', req("/__lake/runtime.js"))
                    cache.unlink()
                    topics_file.write_text("{}", encoding="utf-8")
                    fallback = req("/__lake/runtime.js")
                    self.assertIn('LakeRuntimeState="stale"', fallback)
                    self.assertIn(marker, fallback)
                    index = req("/app/index.html?prototype=experience&data=real&variant=B")
                    self.assertIn('/__lake/runtime.js', index)
                    for path, args, code in [
                        ("/demo/catalog.js", {}, 404),
                        ("/data/experience-content.js", {}, 404),
                        ("/app/../AGENTS.md", {}, 404),
                        ("/__lake/runtime.js", {"headers": {"Host": "untrusted.test"}}, 403),
                        ("/__lake/runtime.js", {"headers": {"Sec-Fetch-Site": "cross-site"}}, 403),
                        ("/__lake/runtime.js", {"method": "POST"}, 405),
                    ]:
                        with self.assertRaises(HTTPError) as error:
                            req(path, **args)
                        try:
                            self.assertEqual(error.exception.code, code)
                        finally:
                            error.exception.close()
                finally:
                    server.shutdown()
                    thread.join(timeout=5)


    def test_restart_restores_only_verified_metadata_then_revalidates(self):
        from runtime_lazy import LazySnapshot
        with tempfile.TemporaryDirectory(prefix="lake-restart-") as tmp:
            base = Path(tmp)
            vault, folder = base / "vault", base / "cache"
            (vault / "concepts").mkdir(parents=True)
            (vault / "topics.json").write_text(json.dumps({
                "version": 1, "hierarchy": {"status": "active", "revision": "fixture"}
            }), encoding="utf-8")
            file = vault / "concepts/a.md"
            file.write_text("# First\n\nDO-NOT-PERSIST-THIS-BODY\n", encoding="utf-8")
            first = LazySnapshot(vault, scan, folder)
            state, old = first.start()
            self.assertEqual(state, "ready")
            material = old.catalog["pages"][0]["materialId"]
            self.assertEqual(folder.stat().st_mode & 0o777, 0o700)
            entry, = folder.glob("*.json")
            self.assertEqual(entry.stat().st_mode & 0o777, 0o600)
            self.assertNotIn("DO-NOT-PERSIST-THIS-BODY", entry.read_text())
            self.assertNotIn("sourcePages", entry.read_text())
            with self.assertRaises(ValueError):
                LazySnapshot(vault, scan, vault / "never-cache-here")
            # Deterministically hold refresh; the restored catalog stays readable.
            from threading import Event
            release, started = Event(), Event()
            def gated(vault):
                started.set()
                if not release.wait(8):
                    raise RuntimeError("test gate")
                return scan(vault)
            restarted = LazySnapshot(vault, gated, folder)
            try:
                state, restored = restarted.start()
                self.assertEqual(state, "checking")
                self.assertTrue(started.wait(2))
                self.assertEqual(restored.revision, old.revision)
                self.assertIn("DO-NOT-PERSIST-THIS-BODY", restored.material(material)["pages"][0]["text"])
                file.write_text("# First\n\nUPDATED-AT-RESTART\n", encoding="utf-8")
            finally:
                release.set()
            for _ in range(80):
                if restarted.status(restored.revision) != "checking":
                    break
                time.sleep(0.025)
            # The file changed mid-verification; keep the last directory but do not publish it as current.
            self.assertEqual(restarted.status(restored.revision), "stale")
            another = LazySnapshot(vault, scan, folder)
            with self.assertRaises(RuntimeError):
                another.current.material(material)
            state, current = another.start(fresh=True)
            self.assertEqual(state, "ready")
            self.assertNotEqual(current.revision, old.revision)
            self.assertEqual(current.catalog["pages"][0]["materialId"], material)
            self.assertIn("UPDATED-AT-RESTART", current.material(material)["pages"][0]["text"])
            reloaded = LazySnapshot(vault, scan, folder)
            self.assertEqual(reloaded.current.revision, current.revision)
            # Invalid cache is ignored. Another vault never gets this vault's catalog.
            entry.write_text("broken-cache", encoding="utf-8")
            self.assertIsNone(LazySnapshot(vault, scan, folder).current)
            entry.unlink()
            entry.symlink_to(file)
            self.assertIsNone(LazySnapshot(vault, scan, folder).current)
            other = base / "another"
            other.mkdir()
            self.assertIsNone(LazySnapshot(other, scan, folder).current)

    def test_lazy_catalog_omits_bodies_and_reads_only_the_requested_material(self):
        with tempfile.TemporaryDirectory(prefix="lake-lazy-") as tmp:
            vault = Path(tmp) / "vault"
            directory = vault / "concepts"
            directory.mkdir(parents=True)
            (vault / "topics.json").write_text(json.dumps({
                "version": 1, "hierarchy": {"status": "active", "revision": "fixture"}
            }), encoding="utf-8")
            a = directory / "a.md"
            raw = vault / "raw/articles/a_raw.md"
            raw.parent.mkdir(parents=True)
            raw.write_text("# Source\n\nsource-initial-content\n", encoding="utf-8")
            from base64 import b64decode
            (directory / "pixel.gif").write_bytes(b64decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"))
            a.write_text("---\nsources: [raw/articles/a_raw.md]\nrepresentation: distilled\n---\n# First\n\nonly-first-demo\n\n![fixture pixel](pixel.gif)\n", encoding="utf-8")
            (directory / "b.md").write_text("# Second\n\nonly-second-demo\n", encoding="utf-8")
            with make_server(vault, scan) as server:
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                origin = f"http://127.0.0.1:{server.server_port}"
                opener = build_opener(ProxyHandler({}))
                def get(path):
                    with opener.open(origin+path, timeout=10) as response:
                        return response.read().decode()
                def current(fresh=False):
                    script = get("/__lake/runtime.js"+("?fresh=1" if fresh else ""))
                    extract = lambda key: json.JSONDecoder().raw_decode(script.split(f"globalThis.{key}=", 1)[1])[0]
                    self.assertNotIn("LakeExperienceContent=", script)
                    self.assertNotIn("only-first-demo", script)
                    self.assertNotIn("only-second-demo", script)
                    return extract("LakeRuntimeRevision"), extract("LakeKnowledgeCatalog")
                try:
                    token, catalog = current()
                    first = next(p for p in catalog["pages"] if p["path"] == "concepts/a.md")
                    reading = "/__lake/"+token+"/"+first["materialId"]
                    from unittest.mock import patch
                    with patch("runtime_lazy.ReadingAssets.attach", side_effect=AssertionError("text must not scan images")):
                        first_text = json.loads(get(reading+"?stage=text"))
                        self.assertIn("only-first-demo", first_text["page"]["text"])
                        self.assertNotIn("source-initial-content", str(first_text))
                        other_page = next(item for item in first_text["versions"] if item["role"] == "raw")
                        source = json.loads(get(reading+"?stage=text&page="+other_page["id"]))
                        self.assertIn("source-initial-content", source["page"]["text"])
                    with self.assertRaises(HTTPError) as invalid:
                        get(reading+"?stage=images&page="+first["id"]+"&sha="+"0"*64)
                    self.assertEqual(invalid.exception.code, 409)
                    invalid.exception.close()
                    images = json.loads(get(reading+"?stage=images&page="+first["id"]+"&sha="+first_text["page"]["sha256"]))
                    self.assertIn("pixel.gif", images["images"])
                    with opener.open(origin+"/data/experience-content.assets/"+images["images"]["pixel.gif"], timeout=10) as response:
                        self.assertEqual(response.read(), (directory/"pixel.gif").read_bytes())

                    browser_node = os.environ.get("SOLOMON_RUNTIME_BROWSER_NODE")
                    if browser_node:
                        script = ROOT / "tests/runtime-binding-browser.cjs"
                        winpath = subprocess.check_output(["wslpath", "-w", str(script)], text=True).strip()
                        browser = subprocess.run([browser_node, winpath, origin, "--read-first", first["materialId"]], text=True,
                                                 capture_output=True, timeout=100)
                        self.assertEqual(browser.returncode, 0, browser.stdout + browser.stderr)
                        print(browser.stdout.strip())

                    path = "/__lake/"+token+"/"+first["materialId"]
                    body = json.loads(get(path))
                    self.assertEqual(len(body["pages"]), 1)
                    self.assertIn("only-first-demo", body["pages"][0]["text"])
                    self.assertNotIn("only-second-demo", str(body))
                    raw.write_text("# Source\n\nupdated-fixture-content\n", encoding="utf-8")
                    fresh, new = current(True)
                    self.assertNotEqual(fresh, token)
                    self.assertEqual(first["materialId"], next(p for p in new["pages"] if p["path"] == first["path"])["materialId"])
                    self.assertIn("source-initial-content", get(path))  # last valid version for an old tab
                    self.assertIn("updated-fixture-content", get("/__lake/"+fresh+"/"+first["materialId"]))
                    with self.assertRaises(HTTPError) as e:
                        get("/__lake/"+fresh+"/material-"+"a"*20)
                    self.assertEqual(e.exception.code,404)
                    e.exception.close()
                finally:
                    server.shutdown()
                    thread.join(timeout=5)


    def test_warm_open_returns_old_directory_while_coalescing_check(self):
        with tempfile.TemporaryDirectory(prefix="lake-warm-") as tmp:
            root = Path(tmp)
            vault = root / "vault"
            pages = vault / "concepts"
            pages.mkdir(parents=True)
            topics = vault / "topics.json"
            topics.write_text(json.dumps({"version": 1, "hierarchy": {"status": "active", "revision": "fixture"}}))
            (pages / "a.md").write_text("# First\n\noriginal fixture\n")
            entered, release = threading.Event(), threading.Event()
            scans = 0

            def instrumented_scan(v):
                nonlocal scans
                scans += 1
                if scans == 2:
                    entered.set()
                    if not release.wait(10):
                        raise RuntimeError("test latch did not release")
                return scan(v)

            with make_server(vault, instrumented_scan) as server:
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                base = f"http://127.0.0.1:{server.server_port}"
                opener = build_opener(ProxyHandler({}))

                def get(route):
                    with opener.open(base + route, timeout=3) as r:
                        return r.read().decode()

                def boot(fresh=False):
                    script = get("/__lake/runtime.js" + ("?fresh=1" if fresh else ""))
                    read = lambda k: json.JSONDecoder().raw_decode(script.split(f"globalThis.{k}=", 1)[1])[0]
                    return read("LakeRuntimeState"), read("LakeRuntimeRevision"), read("LakeKnowledgeCatalog")

                def status(key):
                    return json.loads(get("/__lake/" + key + "/status"))["state"]

                try:
                    state, token, earlier = boot()
                    self.assertEqual(state, "ready")
                    self.assertEqual(earlier["totals"]["pages"], 1)
                    (pages / "b.md").write_text("# Second\n\nnew fixture\n")
                    time.sleep(2.1)
                    start = time.monotonic()
                    state, was, cached = boot()
                    self.assertLess(time.monotonic() - start, 1)
                    self.assertEqual((state, was, cached), ("checking", token, earlier))
                    self.assertTrue(entered.wait(3))
                    self.assertEqual(boot()[1], token)
                    self.assertEqual(status(token), "checking")
                    self.assertEqual(scans, 2)
                    release.set()
                    for _ in range(50):
                        if status(token) == "new":
                            break
                        time.sleep(.05)
                    self.assertEqual(status(token), "new")
                    _, now, replacement = boot()
                    self.assertNotEqual(now, token)
                    self.assertEqual(replacement["totals"]["pages"], 2)
                    self.assertEqual(earlier["pages"][0]["materialId"], replacement["pages"][0]["materialId"])
                    # A broken scan must retain the last valid catalog.
                    topics.write_text("{}")
                    state, key, retained = boot(True)
                    self.assertEqual((state, key, retained), ("stale", now, replacement))
                finally:
                    release.set()
                    server.shutdown()
                    thread.join(timeout=5)


if __name__ == "__main__":
    unittest.main()
