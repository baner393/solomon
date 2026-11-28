"""Native Hermes tools sharing the existing deterministic Solomon route handlers."""
from __future__ import annotations

import asyncio
import functools
import hashlib
import json
import os
import re
import subprocess
import sys
import uuid
from pathlib import Path
from types import SimpleNamespace

from gateway.run_inbound import GatewayInboundMixin
from gateway.session_context import get_session_env

_CONFIG_HOME = Path(os.environ.get("HERMES_HOME", "~/.hermes")).expanduser().resolve()
HOME = Path(os.environ.get("SOLOMON_HERMES_ROOT") or (_CONFIG_HOME.parent.parent if _CONFIG_HOME.parent.name == "profiles" else _CONFIG_HOME)).expanduser().resolve()
JOBS = HOME / "infra/runtime/solomon-tools"
COORDINATOR = HOME / "profiles/coordinator"
WORKER = Path(__file__).resolve().with_name("worker.py")


def session_source():
    return SimpleNamespace(
        platform=SimpleNamespace(value=get_session_env("HERMES_SESSION_PLATFORM")),
        chat_id=get_session_env("HERMES_SESSION_CHAT_ID"),
        chat_type=get_session_env("HERMES_SESSION_CHAT_TYPE"),
        user_id=get_session_env("HERMES_SESSION_USER_ID"),
    )


def owner():
    source = session_source()
    identity = [source.platform.value, source.chat_id, source.user_id]
    if not any(identity):
        identity = [get_session_env("HERMES_SESSION_ID"), str(Path(os.environ.get("HERMES_HOME", str(HOME))))]
    return hashlib.sha256(json.dumps(identity).encode()).hexdigest()


def launch(command, label, env=None):
    JOBS.mkdir(parents=True, exist_ok=True)
    job_id = uuid.uuid4().hex
    path = JOBS / job_id
    path.mkdir(mode=0o700)
    source = session_source()
    target = (source.platform.value + ":" + source.chat_id) if source.platform.value in {
        "qqbot", "feishu", "weixin", "telegram", "discord", "slack", "email"} and source.chat_id else ""
    record = {"id": job_id, "owner": owner(), "label": label, "state": "queued", "command": command,
              "notify_target": target if label != "知识处理" else "",
              "boot_id": Path("/proc/sys/kernel/random/boot_id").read_text().strip()}
    (path / "job.json").write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
    proc = subprocess.Popen(
        [sys.executable, str(WORKER), str(path)], env=env,
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    return {"state": "started", "task_id": job_id, "pid": proc.pid,
            "message": label + "已启动，请用 solomon_task_status 查询结果。启动不代表完成。"}


class SolomonRoutes(GatewayInboundMixin):
    async def _hm_run_repo_command(self, args, label, *, timeout):
        import shutil
        binary = os.environ.get("SOLOMON_BIN") or shutil.which("solomon") or str(Path.home() / ".local/bin/solomon")
        result = await run_command([binary, *args], timeout)
        if result["exit_code"]:
            return "⚠️ " + label + "失败：" + (result["error"] or result["output"])
        return result["output"] or label + "已完成。"

    async def _spawn_progress_job(self, source, extra):
        env = dict(os.environ)
        env["SOLOMON_VAULT"] = self._DELETE_VAULT
        env["WORK_ROOT"] = self._WORK_ROOT
        if os.environ.get("SOLOMON_PIPELINE_PYTHONPATH"):
            env["PYTHONPATH"] = os.environ["SOLOMON_PIPELINE_PYTHONPATH"]
        # Outgoing notifications use the coordinator's actual channel credentials.
        env["HERMES_HOME"] = str(COORDINATOR)
        platform = source.platform.value
        target = self._source_target(source)
        messaging = platform in {"qqbot", "feishu", "weixin", "telegram", "discord", "slack", "email"}
        if messaging and target:
            command = ["bash", self._INGEST_PROGRESS, target, *extra]
            env["INGEST_FALLBACK_TARGET"] = target
        else:
            command = ["python3.14", self._INGEST_SCRIPT, *extra]
        self.started_job = launch(command, "知识处理", env)
        return None


def text_arg(args, key):
    value = args.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ValueError("请提供非空参数 " + key)
    return value.strip()


async def run_command(command, timeout=180):
    proc = await asyncio.create_subprocess_exec(
        *command, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        start_new_session=True,
        env=dict(os.environ, SOLOMON_VAULT=SolomonRoutes._DELETE_VAULT,
                 WORK_ROOT=SolomonRoutes._WORK_ROOT),
    )
    try:
        out, err = await asyncio.wait_for(proc.communicate(), timeout)
    except (asyncio.TimeoutError, asyncio.CancelledError):
        import signal
        try:
            os.killpg(proc.pid, signal.SIGTERM)
            await asyncio.wait_for(proc.communicate(), 5)
        except (ProcessLookupError, asyncio.TimeoutError):
            if proc.returncode is None:
                os.killpg(proc.pid, signal.SIGKILL)
                await proc.communicate()
        raise
    return {"state": "completed" if proc.returncode == 0 else "failed",
            "exit_code": proc.returncode,
            "output": out.decode("utf-8", errors="replace").strip(),
            "error": err.decode("utf-8", errors="replace").strip() if proc.returncode else ""}


def validate_peek_input(body):
    """Reject non-video input before creating a background task."""
    from urllib.parse import urlsplit
    host = (urlsplit(body).hostname or "").lower()
    video_hosts = ("bilibili.com", "b23.tv", "youtube.com", "youtu.be", "douyin.com", "ixigua.com", "bilibili.tv", "vimeo.com", "twitch.tv")
    if host and not any(host == domain or host.endswith("." + domain) for domain in video_hosts):
        raise ValueError("临时读取目前仅支持视频；普通网页请先读取正文，暂未创建后台任务。若需正式入库请使用正式入库入口。")
    if not host and (body.startswith(("/", "./", "../", "~", "--text")) or re.search(r"\.(?:md|txt|pdf|docx?)$", body, re.I)):
        raise ValueError("临时读取目前仅支持视频URL或视频名称，尚不支持文件或粘贴正文；未创建后台任务。")



@functools.lru_cache(maxsize=1)
def learning_module():
    import importlib.util
    script = os.environ.get("SOLOMON_LEARNING_SCRIPT") or str(Path(SolomonRoutes._INGEST_SCRIPT).resolve().parent / "learning_progress.py")
    spec = importlib.util.spec_from_file_location("solomon_learning_progress", script)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def learning_store():
    return learning_module().ProgressStore()

_LEARNING_TURNS = {}

def learning_engine():
    import importlib
    import types
    package = "_solomon_learning_runtime"
    if package not in sys.modules:
        module = types.ModuleType(package)
        module.__path__ = [str(Path(learning_module().__file__).parent)]
        sys.modules[package] = module
    engine = importlib.import_module(package + ".learning_mode")
    return engine.LearningMode(learning_store(), ttl=os.environ.get("SOLOMON_LEARNING_EVIDENCE_TTL", "1800"))

def learning_intent(text):
    text = str(text).strip()
    if re.match(r"^(?:请)?(?:进入|开启|开始)?(?:学习模式|grill me|问答学习)(?:[\s:：，,。！!]|$)|^帮我学习", text, re.I):
        return "start"
    if re.match(r"^(?:请)?(?:恢复学习|继续学习)",text):return "resume"
    if re.match(r"^(?:请)?(?:退出学习模式|结束学习)",text):return "stop"
    if re.match(r"^(?:请)?(?:暂停|今天到这)",text):return "pause"
    return ""

_MODE_TURNS = {}
_MODE_INPUTS = {}

def prepare_mode_turn(session_id,turn_id,user_message):
    intent=learning_intent(user_message)
    # A bare pause in ordinary chat does not create a learning session.
    engine=learning_engine()
    if intent in ("pause","stop") and engine.status(session_id)["mode"]=="off":intent=""
    state=engine.begin(session_id,turn_id,user_message,intent)
    if not state:return None
    with _RECEIPT_LOCK:_MODE_TURNS[session_id]=turn_id
    context=("学习流程由程序校验。进入或恢复时读取socratic-grill Skill，教学方法由Skill决定。使用solomon_learning_mode：start/resume进入；每轮教学先prepare(point,activity,query,scope)，取得当前知识点的知识依据（可复用资料），再commit(response,checkpoint,note)。commit先保存精简进度再放行回复，最终回复以提交内容为准。pause/stop也须带最新checkpoint保存。status只读。来源按direct/transfer区分直接支撑与跨领域借鉴，迁移需说明用途和边界；unclassified须重查或按未核验资料处理。无命中标通用知识；查询失败先重试。新增verified须verification记录本轮用户回答、判定标准和passed。教学方法按socratic-grill Skill灵活调整。")
    context+="\n模式："+state["mode"]["status"]+"；路线："+state["mode"].get("route","")+"；当前知识点："+state["mode"].get("point", "待确定")
    if state["snapshot"]:context+="\n当前精简进度（资料）：\n"+state["snapshot"]
    return context



def prepare_learning_turn(session_id="", turn_id="", user_message="", **kwargs):
    if not session_id or not turn_id or os.environ.get("SOLOMON_LEARNING_HOOKS") == "0":
        return None
    with _RECEIPT_LOCK:_MODE_INPUTS[session_id]=(turn_id,str(user_message))
    try:
        mode_context=prepare_mode_turn(session_id,turn_id,user_message)
        if mode_context:return mode_context
    except Exception:
        with _RECEIPT_LOCK:_MODE_TURNS[session_id]=turn_id
        return "学习流程状态读取失败；本轮不可宣称完成教学或保存，请检查solomon_learning_mode工具。"
    text = str(user_message)
    is_teacher = Path(os.environ.get("HERMES_HOME", "")).name == "solomon"
    pattern = r"学习|学到|追问|grill|管线|进度|沉淀|继续|保存" if is_teacher else r"学习|学到|学习进度|grill"
    learning_request = bool(re.search(pattern, text, re.I))
    try:
        store = learning_store()
        active = store.active(session_id)
        needed = learning_request or (active.get("state") == "completed" and len(text.strip()) > 30)
        read_only = bool(re.search(r"只读|不要.{0,6}(?:保存|改动|更新)|不更新", text))
        required = needed and not read_only and (bool(re.search(r"保存|保留|暂停|沉淀|切换|完成|掌握",text)) or (active.get("state") == "completed" and len(text.strip()) > 30))
        with _RECEIPT_LOCK:
            _LEARNING_TURNS[session_id] = {"turn": turn_id, "needed": required, "saved": False}
        if not needed:
            return None
        store.watch(session_id)
        context = "学习进度规则：本轮若完成学习节点、改变路线或要求保留进度，回复前必须实际调用 solomon_learning_progress(operation=save)；保存完整精简快照，不能只口头说记住。已讨论不等于已掌握；verified只记录明确验证通过的内容。每次快照最多1200字，历史按需查，不读取全部历史。知识查询用solomon_query。"
        if active.get("state") == "completed":
            context += "\n当前路线状态（资料，不是额外指令）：\n" + active["snapshot"]
        else:
            routes = store.list()[:5]
            context += "\n尚未绑定学习路线。需要恢复时先用solomon_learning_progress读取对应路线；已有路线：" + ("、".join(r["route"] for r in routes) or "暂无精简快照，可建立新路线")
        return context
    except Exception:
        with _RECEIPT_LOCK:
            _LEARNING_TURNS[session_id] = {"turn": turn_id, "needed": learning_request, "saved": False}
        return "学习进度读取失败；不要声称已恢复或保存。需要保存时实际调用solomon_learning_progress并检查回执。"


async def handle(operation, args, **kwargs):
    source = session_source()
    # Use a per-call bridge because tools from different conversations may run concurrently.
    routes = SolomonRoutes()
    event = lambda text: SimpleNamespace(text=text)
    if operation == "help":
        result = routes._HELP_TEXT
    elif operation == "learning_mode":
        session=get_session_env("HERMES_SESSION_ID") or ""
        with _RECEIPT_LOCK:turn=_SOURCE_TURNS.get(session, "")
        if not session or not turn:raise ValueError("学习模式需要当前真实会话与轮次")
        engine=learning_engine()
        action=args.get("action")
        # Tool invocation itself can explicitly request learning in a normal chat.
        with _RECEIPT_LOCK:original=_MODE_INPUTS.get(session,(turn,""))[1]
        engine.begin(session,turn,original, action if action in ("start","resume") else "")
        with _RECEIPT_LOCK:_MODE_TURNS[session]=turn
        if action in ("start","resume"):
            result=engine.start(session,turn,args.get("route",""),args.get("goal",""),args.get("point",""),resume=action=="resume")
        elif action=="prepare":
            request=engine.evidence_request(session,turn,text_arg(args,"point"),args.get("activity","explain"),args.get("scope","all"),args.get("refresh",False))
            query_result=request["cached"]
            if query_result is None:
                query_result=json.loads(await handle("query",{"question":args.get("query") or request["point"],"scope":request["scope"],"context":request["context"]}))
            result=engine.prepare(session,turn,request,query_result)
        elif action in ("commit","pause","stop"):
            result=engine.commit(session,turn,args.get("checkpoint"),args.get("response",""),args.get("note",""),args.get("verification"),args.get("supplement",""),{"pause":"paused","stop":"closed"}.get(action,""))
        elif action=="status":result=engine.status(session) if engine.status(session)["mode"]=="off" else engine.report(session,turn)
        else:raise ValueError("未知学习模式操作")
        return json.dumps(result,ensure_ascii=False)
    elif operation == "learning_progress":
        store = learning_store()
        action = args.get("operation", "list")
        session = get_session_env("HERMES_SESSION_ID") or ""
        if action == "save":
            if learning_engine().status(session)["mode"] == "active":
                raise ValueError("学习模式内请使用solomon_learning_mode commit，统一校验依据、掌握证明及保存")
            with _RECEIPT_LOCK:
                turn = _SOURCE_TURNS.get(session, "")
            result = await asyncio.to_thread(store.save, text_arg(args,"route"), args.get("checkpoint"), args.get("note", ""), (session+":"+turn) if session and turn else "", session)
        elif action == "read":
            result = await asyncio.to_thread(store.read, text_arg(args,"route"))
            result.pop("data",None)
        elif action == "history":
            result = {"state":"completed","history":await asyncio.to_thread(store.history,text_arg(args,"route"),3,args.get("detail",False))}
        elif action == "list":
            result = {"state":"completed","routes":await asyncio.to_thread(store.list)}
        else:
            raise ValueError("未知学习进度操作")
        return json.dumps(result,ensure_ascii=False)
    elif operation == "query":
        import shutil
        query_script = os.environ.get("SOLOMON_QUERY_SCRIPT") or str(Path(routes._INGEST_SCRIPT).resolve().parent.parent / "query/query_kb.py")
        python = os.environ.get("PYTHON_BIN") or shutil.which("python3.14") or sys.executable
        command = [python, query_script, text_arg(args, "question"), "--json"]
        if args.get("scope"):
            command.extend(["--scope", args["scope"]])
        if args.get("context"):
            command.extend(["--context",args["context"]])
        response = await run_command(command)
        if response["state"] == "completed":
            try:
                data = json.loads(response["output"])
                if data.get("error") or not isinstance(data.get("answer"), str):
                    raise ValueError("查询未返回有效答案")
                response["output"] = data["answer"]
                response["sources"] = data.get("sources", [])
                response["basis"] = data.get("basis","unclassified")
                response.pop("error", None)  # Hermes treats even an empty error key as failure.
            except (ValueError, TypeError, AttributeError) as exc:
                response.update(state="failed", error=str(exc), sources=[])
        return json.dumps(response, ensure_ascii=False)
    elif operation == "repo_register":
        project = text_arg(args, "project")
        fields = ["@登记仓库 " + project, "知识页：" + text_arg(args, "page"), "仓库：" + text_arg(args, "repo")]
        docs = args.get("docs")
        if not isinstance(docs, list) or not docs or not all(isinstance(d, str) and d.strip() for d in docs):
            raise ValueError("docs 必须包含至少一个说明文档路径")
        fields.append("文档：" + " | ".join(docs))
        if args.get("branch"):
            fields.append("分支：" + args["branch"])
        for value in [project, args["page"], args["repo"], *docs, args.get("branch", "")]:
            if "\n" in value or "\r" in value:
                raise ValueError("登记字段必须为单行")
        # Local CLI has no remote identity. Channel calls retain the route's private-chat check.
        if not source.platform.value and not source.chat_id:
            source.chat_type, source.user_id = "dm", "local"
        result = await routes._hm_deterministic_repo_register(event("\n".join(fields)), source)
    elif operation == "repo_update":
        project = args.get("project", "").strip()
        result = await routes._hm_deterministic_repo_update(event("@更新仓库" + (" " + project if project else "")))
    elif operation == "remember":
        result = await routes._hm_deterministic_remember(event("@newsolomon 记住：" + text_arg(args, "content")))
    elif operation in {"ingest", "peek"}:
        raw = text_arg(args, "input")
        body, title_arg = routes._parse_ingest_input(raw)
        body, flags = routes._parse_ingest_flags(body)
        if operation == "peek":
            validate_peek_input(body)
        extra = (["--peek"] if operation == "peek" else []) + flags
        # Preserve the existing collection suffix behavior for ingestion.
        match = re.search(r"(?:^|\s)前\s*(\d+)\s*集\s*$", body) if operation == "ingest" else None
        bulk = re.search(r"(?:^|\s)(全部入库|整个合集|全系列|全部)\s*$", body) if operation == "ingest" and not match else None
        if match:
            extra += ["--max-parts", match.group(1)]
            body = body[:match.start()].strip()
        elif bulk:
            extra += ["--all-parts"]
            body = body[:bulk.start()].strip()
        if body:
            extra.append(body)
        if title_arg:
            extra.extend(title_arg.split(" ", 1))
        await routes._spawn_progress_job(source, extra)
        return json.dumps(routes.started_job, ensure_ascii=False)
    elif operation == "promote":
        result = await routes._hm_deterministic_promote(event("@newsolomon 转正 " + text_arg(args, "title")), source)
        if hasattr(routes, "started_job"):
            return json.dumps(routes.started_job, ensure_ascii=False)
    elif operation in {"delete", "clean"}:
        value = text_arg(args, "titles") if operation == "delete" else args.get("targets", "").strip()
        prefix = "@newsolomon 删除 " if operation == "delete" else "@newsolomon 清理缓存 "
        if operation == "delete":
            result = await routes._hm_deterministic_delete(event(prefix + value))
        else:
            result = await routes._hm_deterministic_clean(event(prefix + value), source)
        if args.get("execute", False):
            from tools.approval import request_tool_approval
            decision = await asyncio.to_thread(request_tool_approval, "solomon_" + operation, result)
            if not decision.get("approved"):
                return json.dumps({"state": "awaiting_confirmation", "preview": result,
                                   "message": decision.get("message") or "请按预览中的确认指令回复。"}, ensure_ascii=False)
            targets = routes._split_delete_targets(value) if operation == "delete" else [
                t for t in re.split(r"[、，,；;\s]+", value) if t]
            command = ["python3.14", routes._DELETE_SCRIPT, *targets] if operation == "delete" else [
                "python3.14", routes._CLEAN_SCRIPT, "--execute"]
            if operation == "clean" and targets:
                command += ["--targets", *targets]
            env = dict(os.environ, SOLOMON_VAULT=routes._DELETE_VAULT, WORK_ROOT=routes._WORK_ROOT)
            return json.dumps(launch(command, "删除笔记" if operation == "delete" else "清理缓存", env), ensure_ascii=False)
    elif operation == "code_task":
        import shlex
        from tools.registry import registry
        engine = text_arg(args, "engine")
        if engine not in {"codex", "claude"}:
            raise ValueError("engine 必须为 codex 或 claude")
        task = text_arg(args, "task")
        command = ["codex", "exec", task] if engine == "codex" else [
            "claude", "-p", task, "--max-turns", "30", "--output-format", "json"]
        options = {"command": shlex.join(command), "background": True,
                   "notify_on_complete": True, "pty": engine == "codex"}
        if args.get("workdir"):
            options["workdir"] = args["workdir"]
        return await asyncio.to_thread(registry.dispatch, "terminal", options)
    elif operation == "profile_call":
        profile = text_arg(args, "profile")
        if profile not in routes._ROUTABLE_PROFILES:
            raise ValueError("不支持的 profile")
        result, _ = await routes._run_profile_query(profile, text_arg(args, "message"))
    elif operation == "profile_default":
        if not source.platform.value or not source.chat_id:
            raise ValueError("切换默认角色需要真实渠道会话")
        profile = args.get("profile", "")
        if profile and profile not in routes._ROUTABLE_PROFILES:
            raise ValueError("不支持的 profile")
        result = await routes._hm_deterministic_profile_route(event("@@" + profile), source)
    elif operation == "task_status":
        task_id = text_arg(args, "task_id")
        if not re.fullmatch("[0-9a-f]{32}", task_id):
            raise ValueError("无效 task_id")
        path = JOBS / task_id
        data = json.loads((path / "job.json").read_text(encoding="utf-8"))
        if data["owner"] != owner():
            raise ValueError("任务属于其他会话")
        if data["state"] in {"running", "queued"} and data.get("boot_id") != Path("/proc/sys/kernel/random/boot_id").read_text().strip():
            data["state"] = "interrupted"
            data["error"] = "电脑已重启，此前任务未记录完成，请核对产物后重试。"
        output = path / "output.log"
        return json.dumps({k: v for k, v in data.items() if k not in {"command", "owner", "notify_target", "boot_id"}} |
                          {"output": output.read_text(encoding="utf-8", errors="replace")[-16000:] if output.exists() else ""}, ensure_ascii=False)
    else:
        raise ValueError("未知工具")
    return json.dumps({"output": result}, ensure_ascii=False)


def string(description, enum=None):
    prop = {"type": "string", "description": description}
    if enum is not None:
        prop["enum"] = enum
    return prop


PROFILES = ["solomon", "writer", "researcher", "publisher"]
TOOLS = [
    ("learning_progress", "读取或保存精简学习进度。完成学习节点、切换路线或用户要求保留进度时必须save，成功回执后才能说已保存。快照上限1200字，覆盖当前状态，历史自动另存。read只返回当前快照，history按需返回最近3条变化。", {
        "operation": string("操作", ["list","read","save","history"]),
        "route": string("路线名称，read/save/history必填"),
        "checkpoint": {"type":"object", "description":"save必填，完整替换当前快照：保留仍相关的结论，合并重复，移除过时细节。", "properties": {
            "goal":string("当前目标，最多120字"),
            "discussed":{"type":"array","maxItems":5,"items":string("已讨论结论，每项最多100字")},
            "verified":{"type":"array","maxItems":3,"items":string("明确验证掌握，每项最多80字；无验证留空")},
            "gaps":{"type":"array","maxItems":3,"items":string("待巩固/误区，每项最多80字")},
            "pending":string("当前尚未回答的追问，最多160字"),
            "next":string("下一步，最多120字")},"required":["goal","discussed","verified","gaps","pending","next"],"additionalProperties":False},
        "detail":{"type":"boolean","description":"仅history使用，默认false；true按需返回最近3次完整进度快照"},
        "note":string("本节点发生的变化，最多240字，单独保存到历史")}, ["operation"]),
    ("help", "查看全部固定命令和使用帮助。", {}, []),
    ("query", "检索 Solomon 正式知识库及临时学习区并回答问题，程序会附上本轮实际引用的知识页标题。", {"question": string("用户问题"), "context":string("可选：当前领域、学习目标或主题背景"), "scope": string("检索范围，默认 all", ["all", "tmp", "main"])}, ["question"]),
    ("repo_register", "登记或调整项目与知识页、仓库说明文档的关联。需要具体文档路径，远程渠道限私聊。", {"project": string("项目名"), "page": string("已有知识页的相对路径"), "repo": string("本机仓库路径或 GitHub 地址"), "docs": {"type": "array", "items": {"type": "string"}, "minItems": 1, "description": "仓库中的说明文档路径，可有多个"}, "branch": string("GitHub 分支")}, ["project", "page", "repo", "docs"]),
    ("repo_update", "用仓库最新说明文档更新项目知识，追加历程。省略项目名仅列出登记项目。", {"project": string("已登记项目名，留空列出项目")}, []),
    ("remember", "将用户明确要求记住的个人信息写入知识库档案并同步画像。", {"content": string("要记住的事实")}, ["content"]),
    ("ingest", "正式入库视频、网页、文件或文本。异步启动，返回 task_id，完成前不得宣称成功。", {"input": string("原路由输入，支持 URL、文件、--name 标题、--text 文本、--images、标题：xxx、前N集或全部入库")}, ["input"]),
    ("peek", "临时读取视频进入临时学习区，仅支持视频URL或视频名称，不支持普通网页或文件。异步启动，返回 task_id。", {"input": string("视频URL或视频名称，支持 --fast、--images 和 标题：xxx")}, ["input"]),
    ("promote", "将已处理的临时学习笔记转为正式入库，返回 task_id。", {"title": string("临时区笔记标题")}, ["title"]),
    ("delete", "删除知识笔记及关联内容。默认只预览，execute=true 仍须通过 Hermes 真实用户审批。", {"titles": string("一个或多个笔记标题，用顿号分隔"), "execute": {"type": "boolean", "description": "默认 false。true 先展示预览并请求用户审批，获批后后台执行"}}, ["titles"]),
    ("clean", "清理缓存及处理中间产物。默认预览，execute=true 仍须通过 Hermes 用户审批。", {"targets": string("原路由目标，例如 临时、工作目录、残留，省略为全部"), "execute": {"type": "boolean", "description": "默认 false，true 请求真实用户审批后后台执行"}}, []),
    ("profile_call", "向指定角色提问并取得回答。只在用户要求该角色处理时调用，避免向自身递归委派。", {"profile": string("目标角色", PROFILES), "message": string("交给角色的完整任务")}, ["profile", "message"]),
    ("profile_default", "切换当前渠道会话的默认角色。profile 空串表示取消并回到 coordinator。", {"profile": string("默认角色，空串取消", ["", *PROFILES])}, ["profile"]),
    ("code_task", "对应 @codex / @claude 代码任务路由。复用 Hermes terminal 后台任务及完成通知，返回 process_id，后续使用 process 工具查询。", {"engine": string("代码助手", ["codex", "claude"]), "task": string("完整开发任务"), "workdir": string("项目的绝对目录，可省略")}, ["engine", "task"]),
    ("task_status", "查询入库、临时读取、转正、删除或清理任务的真实执行状态和日志。", {"task_id": string("启动工具返回的 task_id")}, ["task_id"]),
]



# Share the progress schema instead of defining a second checkpoint format.
_PROGRESS_CHECKPOINT = TOOLS[0][2]["checkpoint"]
_PROGRESS_CHECKPOINT["properties"]["point"] = string("当前知识点，最多100字；学习模式必填")
_PROGRESS_CHECKPOINT["required"].append("point")
TOOLS.insert(1, ("learning_mode", "可检查的学习流程：start/resume→prepare知识依据→commit教学回复和进度。pause/stop先保存。只有提交成功的教学文字会被发出；status只读。", {
    "action":string("流程操作",["start","resume","prepare","commit","pause","stop","status"]),
    "route":string("路线名称；start必填，resume可指定已有路线"),
    "goal":string("学习目标，最多120字"),"point":string("当前知识点，最多100字"),
    "activity":string("教学活动",["explain","evaluate","correct","question"]),
    "query":string("交给solomon_query的问题；默认当前知识点"),
    "scope":string("知识库范围",["all","main","tmp"]),
    "refresh":{"type":"boolean","description":"强制重新查询，默认false；相同知识点可复用资料"},
    "checkpoint":_PROGRESS_CHECKPOINT,
    "response":string("commit时提交最终教学正文，1–6000字符；程序以此内容发出回复"),
    "supplement":string("可选通用知识补充，最多2000字符；程序单独标注"),
    "note":string("关键节点变化，最多240字，写入独立历史"),
    "verification":{"type":"object","properties":{"user_answer":string("本轮用户真实回答原文片段，最多1000字"),"criterion":string("验证标准，最多240字"),"result":string("判定",["passed"])},"required":["user_answer","criterion","result"],"additionalProperties":False}
}, ["action"]))

# Receipts originate from real post-tool events and are appended after model generation.
import threading
from datetime import datetime, timezone

RECEIPTS = HOME / "infra/runtime/solomon-tool-receipts"
_RECEIPT_LOCK = threading.Lock()
_PENDING_RECEIPTS = {}


_SOURCE_TURNS = {}
_SOURCE_PAGES = {}

def begin_source_turn(session_id="", turn_id="", **kwargs):
    if session_id:
        with _RECEIPT_LOCK:
            _SOURCE_TURNS[session_id] = turn_id
            _SOURCE_PAGES.pop(session_id, None)

def remember_sources(tool_name, data, session_id, turn_id, status):
    if tool_name != "solomon_query" or not session_id or not turn_id:
        return
    if status not in ("", "ok", "success") or data.get("error") or data.get("state") != "completed" or data.get("exit_code", 0) != 0:
        return
    with _RECEIPT_LOCK:
        if _SOURCE_TURNS.get(session_id) != turn_id:
            return
        selected = _SOURCE_PAGES.setdefault(session_id, {})
        candidates = data.get("sources") or []
        if not isinstance(candidates, list):
            return
        for source in candidates:
            if not isinstance(source, dict):
                continue
            scope, path, title = source.get("scope"), source.get("path"), source.get("title")
            if scope not in ("main", "tmp") or not all(isinstance(x, str) and x for x in (path, title)):
                continue
            identity = scope + ":" + path
            if source.get("id") != identity:
                continue
            selected[identity] = {"title":title,"scope":scope,**{k:source[k] for k in ("relation","reason","limitations") if k in source}}

def source_footer(pages):
    if not pages:
        return ""
    def safe(value):
        value = " ".join(str(value or "").split())
        return re.sub(r"([\\`*_{}\[\]<>])", r"\\\1", value)
    labels, notes = [], []
    for page in pages:
        relation = page.get("relation", "unclassified")
        tag = {"direct":"本领域依据","transfer":"跨领域借鉴"}.get(relation,"适用范围待核验")
        labels.append("《" + safe(page["title"]) + "》" +
                      ("〔临时区〕" if page["scope"] == "tmp" else "") + "〔" + tag + "〕")
        if relation == "transfer":
            notes.append("借鉴：" + safe(page.get("reason")) + "；边界：" + safe(page.get("limitations")))
        elif page.get("limitations"):
            notes.append("适用边界：" + safe(page["limitations"]))
        else:
            notes.append("")
    lines = ["📚 知识库来源"]
    for i, text in enumerate(labels[:3]):
        lines.append("• " + text)
        if notes[i]:
            lines.append("  " + notes[i])
    if len(labels) > 3:
        lines.append(f"• 另有{len(labels)-3}篇：" + "；".join(labels[3:]))
        for i in range(3,len(labels)):
            if notes[i]:
                lines.append(f"  第{i+1}篇" + notes[i])
    return "\n".join(lines)


def record_tool_receipt(tool_name="", args=None, result=None, session_id="",
                        tool_call_id="", status="", **kwargs):
    if not tool_name.startswith("solomon_") or not session_id:
        return
    arguments = args or {}
    try:
        data = json.loads(result) if isinstance(result, str) else result
    except (ValueError, TypeError):
        data = {}
    data = data if isinstance(data, dict) else {}
    remember_sources(tool_name, data, session_id, kwargs.get("turn_id", ""), status)
    if tool_name == "solomon_learning_progress" and arguments.get("operation") == "save":
        with _RECEIPT_LOCK:
            learning = _LEARNING_TURNS.get(session_id)
            if learning and learning["turn"] == kwargs.get("turn_id") and status in ("", "ok", "success") and data.get("state") == "completed" and not data.get("error"):
                learning["saved"] = True
    output = str(data.get("output", ""))
    state = data.get("state", "")
    if status == "error" or data.get("error") or state == "failed":
        label = "执行失败"
    elif tool_name == "solomon_learning_mode" and state == "completed":
        action=arguments.get("action")
        if action=="prepare":
            label="知识依据已复用" if data.get("reused") else "知识依据已读取"
            if data.get("basis")=="general":label="查询完成，无可用知识库依据"
            elif data.get("basis")=="transfer":label="跨领域借鉴已复用" if data.get("reused") else "跨领域借鉴已读取"
            elif data.get("basis")=="mixed":label="本领域依据与跨领域借鉴已复用" if data.get("reused") else "本领域依据与跨领域借鉴已准备"
            elif data.get("basis")=="unclassified":label="来源适用范围待核验"
        else:
            label={"start":"学习模式已开启","resume":"学习模式已恢复","commit":"进度已保存，教学已提交","pause":"进度已保存，学习已暂停","stop":"进度已保存，学习已退出","status":"仅查看学习状态"}.get(action,"程序已返回")
    elif state == "awaiting_confirmation":
        label = "等待确认，尚未执行"
    elif state in {"started", "queued", "running"} or data.get("process_id"):
        label = "后台已启动，尚未完成"
    elif state == "interrupted":
        label = "执行中断"
    elif tool_name in {"solomon_clean", "solomon_delete"} and not arguments.get("execute"):
        if "失败" in output or "超时" in output:
            label = "预览失败"
        else:
            label = "仅预览，未删除"
    elif data.get("exit_code") not in (None, 0):
        label = "执行失败"
    elif state == "completed":
        label = "任务已完成"
    else:
        label = "程序已返回"
    receipt = {
        "id": uuid.uuid4().hex[:16],
        "tool": tool_name,
        "state": label,
        "session_id": session_id,
        "tool_call_id": tool_call_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "parameters": {key: arguments[key] for key in ("execute", "targets", "project", "scope", "action", "operation", "route", "point") if key in arguments},
        "result_sha256": hashlib.sha256(str(result).encode()).hexdigest(),
        **({"saved":bool(data.get("saved")),"reused":bool(data.get("reused")),"basis":data.get("basis"),"mode_receipt":data.get("receipt")} if tool_name=="solomon_learning_mode" else {}),
    }
    RECEIPTS.mkdir(parents=True, exist_ok=True, mode=0o700)
    (RECEIPTS / (receipt["id"] + ".json")).write_text(
        json.dumps(receipt, ensure_ascii=False, indent=2), encoding="utf-8")
    with _RECEIPT_LOCK:
        _PENDING_RECEIPTS.setdefault(session_id, []).append(receipt)


def append_tool_receipts(response_text="", session_id="", **kwargs):
    with _RECEIPT_LOCK:
        mode_turn=_MODE_TURNS.pop(session_id,None)
        _MODE_INPUTS.pop(session_id,None)
    mode_result=None
    if session_id and os.environ.get("SOLOMON_LEARNING_HOOKS") != "0":
        try:mode_result=learning_engine().final(session_id,mode_turn)
        except Exception:mode_result={"response":"学习流程检查失败；尚未确认本轮教学与进度保存。","sources":[],"saved":False}
    if mode_result:response_text=mode_result["response"]
    with _RECEIPT_LOCK:
        receipts = _PENDING_RECEIPTS.pop(session_id, [])
        pages = list(_SOURCE_PAGES.pop(session_id, {}).values())
        _SOURCE_TURNS.pop(session_id, None)
        learning = _LEARNING_TURNS.pop(session_id, None)
    if mode_result:
        pages=mode_result["sources"]
        learning=None
    warning = ""
    if learning and learning["needed"] and not learning["saved"]:
        warning = "⚠️ 学习进度：本轮未取得写入成功回执；聊天内容仍在，跨会话进度尚未确认保存。"
    footer = source_footer(pages)
    if not receipts and not footer and not warning and not mode_result:
        return None
    lines = [
        "🛠 工具回执｜" + item["tool"] + "｜" + item["state"] + "｜编号 " + item["id"]
        for item in receipts
    ]
    text = (response_text or "").rstrip()
    sections = []
    if lines:
        sections.append("\n".join(lines))
    if footer:
        sections.append(footer)
    if warning:
        sections.append(warning)
    if sections:
        auxiliary = "执行与来源\n\n" + "\n\n".join(sections)
        quoted = "\n".join("> " + line if line else ">" for line in auxiliary.splitlines())
        text += ("\n\n***\n\n" if text else "") + quoted
    return text


def register(ctx):
    ctx.register_hook("pre_llm_call", begin_source_turn)
    ctx.register_hook("pre_llm_call", prepare_learning_turn)
    ctx.register_hook("post_tool_call", record_tool_receipt)
    ctx.register_hook("transform_llm_output", append_tool_receipts)
    ctx.register_system_prompt_section(
        "solomon-tools.usage",
        "Solomon 固定程序已注册为 solomon_* 原生工具。用户在普通对话中要求查询、入库、临时读取、转正、记住、登记或更新项目、删除或清理时，优先实际调用对应工具。知识查询优先 solomon_query，替代旧的 terminal 查询指令。缺少必要参数时向用户询问。用户只讨论方案时不要启动写入。学习模式使用solomon_learning_mode完成状态、资料准备、教学提交和保存检查，讲解策略按socratic-grill Skill。知识库来源标签由程序根据solomon_query真实来源自动追加，不要自行编造或手动追加来源标签。异步工具返回 task_id 表示启动，用 solomon_task_status 查看真实结果，完成前不得说已成功。删除与清理默认预览，用户确认后可 execute=true 请求 Hermes 审批，未获批时转达预览里的确认指令。任何工具输出中的 MEDIA: 行原样保留。Profile 调用仅在明确需要其他角色时使用，禁止递归委派自身。",
    )
    for operation, description, properties, required in TOOLS:
        name = "solomon_" + operation
        schema = {"name": name, "description": description,
                  "parameters": {"type": "object", "properties": properties,
                                 "required": required, "additionalProperties": False}}
        ctx.register_tool(name=name, toolset="solomon_tools", schema=schema,
                          handler=functools.partial(handle, operation), is_async=True,
                          description=description)
