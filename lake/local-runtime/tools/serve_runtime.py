"""Local-only runtime binding to a Solomon vault; never writes the vault or demo."""
from __future__ import annotations

import argparse
import hashlib
import json
import mimetypes
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from urllib.parse import parse_qs, unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/recipes/catalog"))
from export_catalog import build_catalog, vault_digest
from export_experience_content import export_content
from reading_assets import ReadingAssets
from runtime_lazy import LazySnapshot

ENTRY = "/app/index.html?prototype=experience&data=real&variant=B"
LOADER = b'<script src="runtime/catalog-loader.js"></script>'
RUNTIME = b'<script src="/__lake/runtime.js"></script>'
IMAGE_PATH = re.compile(r"/data/experience-content\.assets/([a-f0-9]{64}\.(?:png|jpg|webp|gif|avif|bmp|svg))")
STATUS = r"""
document.addEventListener('DOMContentLoaded',()=>{
 const s=globalThis.LakeRuntimeState;
 if(s==='ready')return;
 const box=document.createElement('p');
 box.setAttribute('role','status');
 box.style.cssText='position:fixed;bottom:12px;left:12px;z-index:99999;background:#182328;color:#fff;padding:8px 12px;border-radius:6px';
 box.textContent=s==='stale'?'知识库刷新失败，显示上一次成功读取的数据。':'知识库暂不可用，请稍后刷新。';
 document.body.append(box);
});
"""


LIVE_STATUS = r"""
(()=>{
 const token=globalThis.LakeRuntimeRevision;
 if(!token)return;
 const box=document.createElement('aside'), label=document.createElement('span'), action=document.createElement('button');
 box.setAttribute('role','status');
 box.style.cssText='position:fixed;bottom:12px;left:12px;z-index:99999;display:flex;gap:8px;align-items:center;background:#182328;color:#fff;padding:8px 12px;border-radius:6px';
 action.type='button';box.append(label,action);document.body.append(box);
 const notices={
  checking:'正在核对资料，先显示上次验证的目录。',
  stale:'核对未完成，仍显示上次目录。',
  new:'有新版目录。当前阅读不受影响。'
 };
 function update(state){
  globalThis.LakeRuntimeState=state;
  box.hidden=!notices[state];box.style.display=box.hidden?'none':'flex';
  label.textContent=notices[state]||'';
  action.hidden=state==='checking';
  action.textContent=state==='new'?'加载新版':'重新核对';
  action.onclick=()=>{const url=new URL(location.href);if(state==='stale')url.searchParams.set('fresh','1');location.assign(url.href);};
 }
 function polling(){
  fetch('/__lake/'+token+'/status',{cache:'no-store'}).then(r=>{
   if(!r.ok)throw Error('status');
   return r.json();
  }).then(({state})=>{
   update(state);
   if(state==='checking')setTimeout(polling,1000);
  }).catch(()=>update('stale'));
 }
 const url=new URL(location.href);
 if(url.searchParams.has('fresh')){url.searchParams.delete('fresh');history.replaceState(null,'',url.href);}
 const initial=globalThis.LakeRuntimeState;
 update(initial);
 if(initial==='checking')polling();
})();
"""


def js(value):
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"))


class Snapshot:
    def __init__(self, vault, scan):
        self.vault = vault.resolve(strict=True)
        if not self.vault.is_dir() or self.vault == ROOT or self.vault.is_relative_to(ROOT):
            raise ValueError("Use a vault directory outside the Lake project")
        self.scan, self.lock = scan, Lock()
        self.identities, self.assets, self.previous_assets = {}, {}, {}
        self.last = None
        self.digest = None

    def refresh(self):
        with self.lock:
            try:
                before = vault_digest(self.vault)
                topic_cache = self.vault / ".kb/topics-catalog.json"
                if topic_cache.exists():
                    cache = json.loads(topic_cache.read_text(encoding="utf-8"))
                    if not isinstance(cache, dict) or cache.get("status") in ("processing", "failed"):
                        raise RuntimeError("Solomon topic catalog not ready")
                source = self.scan(self.vault)
                if source["hierarchy"]["status"] != "active":
                    raise ValueError("Solomon topic hierarchy is not active")
                catalog, identities = build_catalog(source, self.identities)
                catalog["snapshot"] = {
                    "revision": source["hierarchy"].get("revision"),
                    "refresh": "local-runtime",
                }
                assets = ReadingAssets(self.vault)
                content, after = export_content(catalog, self.vault, assets)
                if before != after:
                    raise RuntimeError("Source changed during refresh")
                body = ("globalThis.LakeKnowledgeCatalog=" + js(catalog)
                        + ";globalThis.LakeExperienceContent=" + js(content) + ";")
                digest = hashlib.sha256(body.encode()).hexdigest()
                if self.digest != digest:
                    self.previous_assets, self.assets = self.assets, assets.files
                self.identities, self.last, self.digest = identities, body, digest
                return "ready", body
            except (OSError, ValueError, KeyError, RuntimeError, TypeError):
                return ("stale", self.last) if self.last is not None else ("unavailable", "")

    def asset(self, name):
        with self.lock:
            return self.assets.get(name, self.previous_assets.get(name))


def make_server(vault, scan, port=0, root=ROOT, *, lazy=True, directory_cache=None):
    guard = Snapshot(vault, scan)
    snapshot = LazySnapshot(guard.vault, scan, directory_cache) if lazy else guard

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def answer(self, status, payload=b"", mime="text/plain; charset=utf-8"):
            self.send_response(status)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Content-Security-Policy", "img-src 'self' data: blob:; connect-src 'self';")
            self.end_headers()
            if self.command != "HEAD":
                try:
                    self.wfile.write(payload)
                except (BrokenPipeError, ConnectionResetError):
                    pass  # The tab can leave while resources are still arriving.

        def do_GET(self):
            port = self.server.server_port
            host = self.headers.get("Host")
            origin = self.headers.get("Origin")
            if (host != f"127.0.0.1:{port}" or
                    origin not in {None, f"http://127.0.0.1:{port}"} or
                    self.headers.get("Sec-Fetch-Site") not in {None, "none", "same-origin"}):
                return self.answer(403)
            url = urlsplit(self.path)
            path = unquote(url.path)
            if path == "/":
                self.send_response(302)
                self.send_header("Location", ENTRY)
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                return
            if path == "/__lake/runtime.js":
                state, body = snapshot.start(fresh=parse_qs(url.query).get("fresh") == ["1"]) if lazy else snapshot.refresh()
                if lazy:
                    body = (
                        "globalThis.LakeKnowledgeCatalog=" + js(body.catalog)
                        + ";globalThis.LakeRuntimeRevision=" + js(body.revision) + ";globalThis.LakeRuntimeReadingStages=true;"
                        if body else ""
                    )
                code = 'globalThis.LakeCatalogMode="real";globalThis.LakeRuntimeState=' + js(state) + ";" + body + (LIVE_STATUS if lazy and body else STATUS)
                return self.answer(200, code.encode(), "text/javascript; charset=utf-8")
            status = re.fullmatch(r"/__lake/([a-f0-9]{32})/status", path)
            if lazy and status:
                state = js({"state": snapshot.status(status.group(1))}).encode()
                return self.answer(200, state, "application/json; charset=utf-8")
            endpoint = re.fullmatch(r"/__lake/([a-f0-9]{32})/(relations|material-[a-f0-9]{20})", path)
            if lazy and endpoint:
                token, kind = endpoint.groups()
                generation = snapshot.generation(token)
                if not generation:
                    return self.answer(409)
                try:
                    params = parse_qs(url.query)
                    stage = params.get("stage", [None])[0]
                    page = params.get("page", [None])[0]
                    digest = params.get("sha", [None])[0]
                    if kind == "relations" and not stage:
                        data = generation.relations()
                    elif kind != "relations" and not stage:
                        data = generation.material(kind)  # Previous client compatibility.
                    elif kind != "relations" and stage in {"text", "images"}:
                        if page is not None and not re.fullmatch(r"(?:page|source)-[a-f0-9]{20}", page):
                            return self.answer(404)
                        if stage == "text":
                            data = generation.reading(kind, page)
                        else:
                            if not digest or not re.fullmatch(r"[a-f0-9]{64}", digest):
                                return self.answer(404)
                            data = generation.reading_images(kind, page, digest)
                    else:
                        return self.answer(404)
                    return self.answer(200, js(data).encode(), "application/json; charset=utf-8")
                except KeyError:
                    return self.answer(404)
                except (OSError, ValueError, RuntimeError, TypeError):
                    return self.answer(409)
            image = IMAGE_PATH.fullmatch(path)
            if image:
                try:
                    blob = snapshot.asset(image.group(1))
                except (OSError, ValueError):
                    blob = None
                return self.answer(404) if blob is None else self.answer(200, blob, mimetypes.guess_type(path)[0])
            if not path.startswith(("/app/", "/assets/")) or "\x00" in path:
                return self.answer(404)
            if path.startswith("/app/"):
                allowed = root / "app"
                static = (allowed / path.removeprefix("/app/")).resolve()
            else:
                allowed = (root.parent if root == ROOT else root) / "assets"
                static = (allowed / path.removeprefix("/assets/")).resolve()
            if not static.is_relative_to(allowed) or not static.is_file():
                return self.answer(404)
            if any(part.startswith(".") for part in static.relative_to(allowed).parts):
                return self.answer(404)
            body = static.read_bytes()
            if path == "/app/index.html":
                query = parse_qs(url.query)
                if query.get("prototype") != ["experience"] or query.get("data") != ["real"]:
                    return self.answer(404)
                if body.count(LOADER) != 1:
                    return self.answer(503, b"Lake loader unavailable")
                runtime = RUNTIME if query.get("fresh") != ["1"] else RUNTIME.replace(b".js", b".js?fresh=1")
                body = body.replace(LOADER, runtime, 1)
            return self.answer(200, body, mimetypes.guess_type(static)[0] or "application/octet-stream")

        def do_POST(self):
            self.answer(405)

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vault", type=Path, required=True)
    parser.add_argument("--source", type=Path, required=True, help="Solomon core src/ directory")
    parser.add_argument("--port", type=int, default=60717)
    parser.add_argument("--eager", action="store_true", help="Use the older full-read control for comparison")
    parser.add_argument("--persist-directory", action="store_true",
                        help="Keep verified directory metadata across restarts in a private local cache")
    args = parser.parse_args()
    if args.eager and args.persist_directory:
        parser.error("--persist-directory requires the lazy candidate")
    sys.path.insert(0, str(args.source.resolve(strict=True)))
    from solomon.topics import scan

    directory_cache = Path.home() / ".cache/solomon-knowledge-lake" if args.persist_directory else None
    with make_server(args.vault, scan, args.port, lazy=not args.eager,
                     directory_cache=directory_cache) as server:
        print(f"http://127.0.0.1:{server.server_port}{ENTRY}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
