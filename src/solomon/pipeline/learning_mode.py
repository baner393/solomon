"""Executable learning protocol, backed by the existing progress database.

The tutor chooses pedagogy; this module checks mode, evidence and durable commit.
No model calls or device-specific paths live here.
"""
from __future__ import annotations
import hashlib
import json
import time
import uuid
try:
    from .learning_progress import ProgressStore, clean, route_name, render, validate
except ImportError:
    from learning_progress import ProgressStore, clean, route_name, render, validate

EVIDENCE_CHARS = 4000

class LearningMode:
    def __init__(self, store=None, ttl=1800):
        self.store = store or ProgressStore()
        self.ttl = max(0, min(float(ttl), 86400))

    def connect(self):
        db=self.store.connect()
        db.execute("CREATE TABLE IF NOT EXISTS learning_modes(session TEXT PRIMARY KEY,data TEXT NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS learning_turns(session TEXT,turn_id TEXT,data TEXT NOT NULL,PRIMARY KEY(session,turn_id))")
        db.execute("CREATE TABLE IF NOT EXISTS learning_evidence(cache_key TEXT PRIMARY KEY,data TEXT NOT NULL,created REAL NOT NULL)")
        return db

    def _get(self,db,table,session,turn=None):
        if turn is None:
            row=db.execute("SELECT data FROM "+table+" WHERE session=?",(session,)).fetchone()
        else:
            row=db.execute("SELECT data FROM "+table+" WHERE session=? AND turn_id=?",(session,turn)).fetchone()
        return json.loads(row[0]) if row else None

    def _put(self,db,table,session,data,turn=None):
        raw=json.dumps(data,ensure_ascii=False)
        if turn is None:
            db.execute("INSERT INTO "+table+" VALUES(?,?) ON CONFLICT(session) DO UPDATE SET data=excluded.data",(session,raw))
        else:
            db.execute("INSERT INTO "+table+" VALUES(?,?,?) ON CONFLICT(session,turn_id) DO UPDATE SET data=excluded.data",(session,turn,raw))

    def _current(self,db,session,turn):
        mode=self._get(db,"learning_modes",session)
        state=self._get(db,"learning_turns",session,turn)
        if not mode or not state or mode.get("turn")!=turn:
            raise ValueError("学习轮次已过期，请在当前会话重试")
        return mode,state

    def _snapshot(self,db,route):
        row=db.execute("SELECT data,updated FROM snapshots WHERE route=?",(route,)).fetchone()
        return (json.loads(row[0]),row[1]) if row else (None,"")

    def begin(self,session,turn,user,intent=""):
        if not session or not turn:raise ValueError("缺少会话或轮次标识")
        # Ordinary chat does not create learning turns or inject history.
        if not intent and not self.store.db_path.exists():return None
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            mode=self._get(db,"learning_modes",session)
            if not mode and not intent:return None
            prior=self._get(db,"learning_turns",session,turn) if mode else None
            if prior and prior.get("committed"):
                data,revision=self._snapshot(db,mode.get("route",""))
                return {"mode":mode,"snapshot":render(mode["route"],data,revision) if data else ""}
            if not mode:mode={"status":"requested","route":"","point":""}
            if intent in ("start","resume") and mode["status"] in ("paused","closed"):
                mode["status"]="requested"
            if not mode.get("route"):
                bound=db.execute("SELECT route FROM bindings WHERE session=?",(session,)).fetchone()
                if bound:
                    saved,_=self._snapshot(db,bound[0])
                    mode.update(route=bound[0],point=(saved or {}).get("point",""),goal=(saved or {}).get("goal",""))
            mode["turn"]=turn
            self._put(db,"learning_modes",session,mode)
            prior=self._get(db,"learning_turns",session,turn)
            if not prior:
                prior={"user":str(user)[:6000],"prepared":False,"committed":False,"intent":intent}
                self._put(db,"learning_turns",session,prior,turn)
            data,revision=self._snapshot(db,mode.get("route",""))
            return {"mode":mode,"snapshot":render(mode["route"],data,revision) if data else ""}

    def start(self,session,turn,route="",goal="",point="",resume=False):
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            mode,state=self._current(db,session,turn)
            bound=db.execute("SELECT route FROM bindings WHERE session=?",(session,)).fetchone()
            if state.get("committed"):raise ValueError("本轮已提交，下一轮再切换学习状态")
            route=route_name(route or mode.get("route", "") or (bound[0] if bound else ""))
            snapshot,revision=self._snapshot(db,route)
            if resume and not snapshot:raise ValueError("该路线尚无已保存进度，请先明确目标开启学习")
            goal=clean(goal or (snapshot or {}).get("goal",""),120,"目标")
            point=clean(point or (snapshot or {}).get("point","") or mode.get("point", ""),100,"当前知识点")
            if not goal or not point:raise ValueError("开启学习需要目标和当前知识点")
            mode.update(status="active",route=route,goal=goal,point=point)
            state.update(prepared=False,committed=False,request_id="",notice="已恢复学习模式。" if resume else "已开启学习模式。")
            self._put(db,"learning_modes",session,mode)
            self._put(db,"learning_turns",session,state,turn)
            db.execute("INSERT OR IGNORE INTO watched_sessions VALUES(?)",(session,))
            return {"state":"completed","mode":"active","route":route,"point":point,
                    "snapshot":render(route,snapshot,revision) if snapshot else "尚无进度快照；教学提交时保存。"}

    def evidence_request(self,session,turn,point,activity,scope="all",refresh=False):
        point=clean(point,100,"当前知识点")
        if not point:raise ValueError("当前知识点不能为空")
        if activity not in ("explain","evaluate","correct","question"):raise ValueError("未知教学活动")
        if scope not in ("all","main","tmp"):raise ValueError("未知知识库范围")
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            mode,state=self._current(db,session,turn)
            if state.get("committed"):raise ValueError("本轮教学已提交，下一轮再准备资料")
            if mode["status"]!="active":raise ValueError("请先开启或恢复学习模式")
            if state.get("intent") in ("pause","stop"):raise ValueError("本轮请求结束学习，请先保存并暂停/退出")
            context="学习路线："+mode["route"]+"；学习目标："+mode.get("goal","")+"；当前知识点："+point
            key=hashlib.sha256(json.dumps(["classified-evidence-v2",session,context,scope],ensure_ascii=False).encode()).hexdigest()
            row=db.execute("SELECT data,created FROM learning_evidence WHERE cache_key=?",(key,)).fetchone()
            cached=json.loads(row[0]) if row and not refresh and time.time()-row[1]<self.ttl else None
            if cached and (cached.get("classification_version")!=2 or cached.get("basis")=="unclassified"):
                cached=None
            request_id=uuid.uuid4().hex
            state.update(prepared=False,request_id=request_id)
            state.pop("evidence",None);state.pop("report",None)
            self._put(db,"learning_turns",session,state,turn)
        return {"request_id":request_id,"key":key,"point":point,"activity":activity,"scope":scope,"context":context,"cached":cached}

    def prepare(self,session,turn,request,result):
        # A completed empty result is not a transport failure. Failed requests never unlock teaching.
        if result.get("state")!="completed" or result.get("error") or result.get("exit_code",0)!=0:
            raise ValueError("知识查询失败，尚未取得教学依据；请重试，不按无命中处理")
        if not isinstance(result.get("output"),str):raise ValueError("知识查询结果格式无效")
        candidates=result.get("sources",[])
        if not isinstance(candidates,list):raise ValueError("知识来源格式无效")
        sources=[]
        for source in candidates:
            if not isinstance(source,dict):raise ValueError("来源格式无效")
            scope,path=source.get("scope"),source.get("path")
            if scope not in ("main","tmp") or not isinstance(path,str) or source.get("id")!=scope+":"+path or not isinstance(source.get("title"),str):
                raise ValueError("来源标识无效")
            relation=source.get("relation","unclassified")
            if relation not in ("direct","transfer","unclassified"):raise ValueError("来源关系无效")
            reason=clean(source.get("reason",""),240,"迁移说明")
            limitations=clean(source.get("limitations",""),240,"适用边界")
            if relation=="transfer" and (not reason or not limitations):relation="unclassified"
            checked={k:source[k] for k in ("id","title","scope","path")}
            checked.update(relation=relation,reason=reason,limitations=limitations)
            if checked not in sources:sources.append(checked)
        relations={s["relation"] for s in sources}
        basis=("general" if not relations else "unclassified" if "unclassified" in relations else "kb" if relations=={"direct"} else "transfer" if relations=={"transfer"} else "mixed")
        evidence={"state":"completed","output":result["output"][:EVIDENCE_CHARS],"sources":sources,
                  "basis":basis,"classification_version":2}
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            mode,state=self._current(db,session,turn)
            if mode["status"]!="active":raise ValueError("学习模式未激活")
            if state.get("committed") or state.get("request_id")!=request.get("request_id"):
                raise ValueError("资料请求已过期，本轮未接受该结果")
            _,revision=self._snapshot(db,mode["route"])
            mode["point"]=request["point"]
            state.update(prepared=True,committed=False,evidence=evidence,revision=revision,point=request["point"],activity=request["activity"])
            self._put(db,"learning_modes",session,mode)
            self._put(db,"learning_turns",session,state,turn)
            if request["cached"] is None and basis!="unclassified":
                db.execute("INSERT INTO learning_evidence VALUES(?,?,?) ON CONFLICT(cache_key) DO UPDATE SET data=excluded.data,created=excluded.created",
                           (request["key"],json.dumps(evidence,ensure_ascii=False),time.time()))
        return {"state":"completed","point":request["point"],"basis":evidence["basis"],
                "output":evidence["output"],"sources":sources,"reused":request["cached"] is not None}

    def commit(self,session,turn,checkpoint,response="",note="",verification=None,supplement="",finish=""):
        if finish not in ("","paused","closed"):raise ValueError("未知结束状态")
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            mode,state=self._current(db,session,turn)
            if state.get("committed"):
                if finish and mode["status"]!=finish:raise ValueError("本轮已提交，下一轮再暂停或退出")
                return {"state":"completed","mode":mode["status"],"saved":True,"duplicate":True,"receipt":state["receipt"]}
            if mode["status"]!="active":raise ValueError("学习模式未激活")
            if state.get("intent") in ("pause","stop") and finish != {"pause":"paused","stop":"closed"}[state["intent"]]:
                raise ValueError("请按本轮用户请求完成暂停或退出，并先保存进度")
            if not finish and not state.get("prepared"):raise ValueError("本轮尚未准备当前知识点的知识库依据")
            if state.get("intent") in ("pause","stop") and not finish:raise ValueError("本轮请求暂停/退出，请保存并完成对应状态转换")
            checkpoint=validate(checkpoint)
            point=state.get("point") or mode["point"]
            if checkpoint.get("point")!=point:raise ValueError("进度中的当前知识点须与本轮准备的知识点一致")
            before,revision=self._snapshot(db,mode["route"])
            additions=set(checkpoint["verified"])-set((before or {}).get("verified",[]))
            if additions:
                proof=verification or {}
                answer=clean(proof.get("user_answer",""),1000,"验证回答")
                if not answer or answer not in " ".join(state["user"].split()) or not proof.get("criterion") or proof.get("result")!="passed":
                    raise ValueError("新增已验证掌握需记录本轮真实回答、判定标准及passed结果；讨论不能直接升级为掌握")
                state["verification"]={"question":(before or {}).get("pending","") or point,"user_answer":answer,"criterion":clean(proof["criterion"],240,"验证标准"),"result":"passed"}
            if finish:
                approved="学习已暂停，当前进度已保存。" if finish=="paused" else "已退出学习模式，当前进度已保存。"
            else:
                if not isinstance(response,str) or not response.strip() or len(response)>6000:raise ValueError("教学回复须为1–6000字符")
                if not isinstance(supplement,str) or len(supplement)>2000:raise ValueError("通用补充最多2000字符")
                approved=response.strip()
                if state["evidence"]["basis"]=="unclassified":approved="🧩 通用知识补充（来源适用范围尚未核验）\n"+approved
                if state["evidence"]["basis"]=="general":approved="🧩 通用知识补充（本知识点知识库无可用依据）\n"+approved
                if supplement.strip():approved+="\n\n🧩 通用知识补充\n"+supplement.strip()
            expected=state.get("revision",revision)
            receipt=self.store.save(mode["route"],checkpoint,note,"mode:"+session+":"+turn,session,expected_updated=expected,connection=db)
            state.update(committed=True,response=approved,receipt=uuid.uuid4().hex[:16],save=receipt)
            mode.update(status=finish or "active",point=point,goal=checkpoint["goal"])
            self._put(db,"learning_modes",session,mode)
            self._put(db,"learning_turns",session,state,turn)
            return {"state":"completed","mode":mode["status"],"saved":True,"receipt":state["receipt"],"chars":receipt["chars"]}

    def status(self,session):
        if not self.store.db_path.exists():return {"state":"completed","mode":"off"}
        with self.connect() as db:
            mode=self._get(db,"learning_modes",session)
            if not mode:return {"state":"completed","mode":"off"}
            data,revision=self._snapshot(db,mode.get("route",""))
            return {"state":"completed","mode":mode["status"],"route":mode.get("route",""),"point":mode.get("point",""),
                    "snapshot":render(mode["route"],data,revision) if data else ""}

    def report(self,session,turn):
        status=self.status(session)
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            mode,state=self._current(db,session,turn)
            state["report"]="学习模式："+status["mode"]+"\n"+status.get("snapshot","")
            self._put(db,"learning_turns",session,state,turn)
        return status

    def final(self,session,turn=None):
        if not self.store.db_path.exists():return None
        with self.connect() as db:
            mode=self._get(db,"learning_modes",session)
            if not mode:return None
            turn=turn or mode.get("turn")
            state=self._get(db,"learning_turns",session,turn)
            if mode.get("turn")!=turn:
                return {"response":"学习轮次已过期，本轮教学未放行。","sources":[],"saved":False}
            if state and state.get("committed"):
                return {"response":state["response"],"sources":state.get("evidence",{}).get("sources",[]),"saved":True}
            if state and state.get("report"):
                return {"response":state["report"],"sources":[],"saved":False}
            if mode["status"]=="requested" and not mode.get("route"):
                return {"response":"进入学习准备阶段。你想学习哪个主题，目标是什么？如果接续旧路线，也可以告诉我路线名。","sources":[],"saved":False}
            if mode["status"] in ("active","requested"):
                notice=(state or {}).get("notice","")
                return {"response":notice+"本轮学习流程尚未完成：需要先准备知识依据，再提交教学回复及精简进度；尚未确认保存新的学习节点。","sources":[],"saved":False}
            return None
