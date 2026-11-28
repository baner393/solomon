"""Bounded learning checkpoints; SQLite history is never injected automatically."""
from __future__ import annotations
from contextlib import nullcontext
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import tempfile
from datetime import datetime, timezone

MAX_SNAPSHOT = 1200

class ClosingConnection(sqlite3.Connection):
    def __exit__(self, *args):
        try:
            return super().__exit__(*args)
        finally:
            self.close()

def profile_home():
    explicit = os.environ.get("SOLOMON_PROFILE_HOME")
    if explicit:
        return Path(explicit).expanduser().resolve()
    home = Path(os.environ.get("SOLOMON_HERMES_ROOT") or os.environ.get("HERMES_HOME", "~/.hermes")).expanduser().resolve()
    return home.parent / "solomon" if home.parent.name == "profiles" else home / "profiles/solomon"

def clean(value, limit, label):
    if not isinstance(value, str):
        raise ValueError(label + "必须是文本")
    value = " ".join(value.split())
    if len(value) > limit:
        raise ValueError(f"{label}最多{limit}字，请概括后重试；尚未保存")
    return value

def validate(data):
    if not isinstance(data, dict):
        raise ValueError("进度必须为对象")
    result = {}
    for key, limit in (("goal",120),("point",100),("pending",160),("next",120)):
        result[key] = clean(data.get(key, ""), limit, key)
    if not result["goal"] or not result["next"]:
        raise ValueError("目标和下一步不能为空")
    for key, count, limit in (("discussed",5,100),("verified",3,80),("gaps",3,80)):
        values = data.get(key, [])
        if not isinstance(values,list) or len(values)>count:
            raise ValueError(f"{key}最多{count}项")
        result[key] = list(dict.fromkeys(clean(v,limit,key) for v in values if v))
    if len(render("路线",result,"")) > MAX_SNAPSHOT - 80:
        raise ValueError("当前进度总长过大，请合并重复项；尚未保存")
    return result

def route_name(value):
    value = clean(value,40,"路线名")
    if not re.fullmatch(r"[\w\u4e00-\u9fff·（）() -]{1,40}",value):
        raise ValueError("路线名含非法字符")
    return value

def render(route, data, updated):
    lines = [f"# 当前学习：{route}", f"更新：{updated}" if updated else "", "目标："+data["goal"],"当前知识点："+(data.get("point") or "待确定")]
    for key,label in (("discussed","已讨论"),("verified","已验证掌握"),("gaps","待巩固")):
        lines.append(label+"："+("；".join(data[key]) or "暂无记录"))
    lines += ["待回答："+(data["pending"] or "无"),"下一步："+data["next"]]
    return "\n".join(x for x in lines if x)+"\n"

class ProgressStore:
    def __init__(self, home=None):
        self.home = Path(home).expanduser().resolve() if home else profile_home()
        self.directory = self.home / "memories/learning-current"
        self.db_path = self.home / "memories/learning-progress.db"

    def connect(self):
        self.directory.mkdir(parents=True,exist_ok=True)
        db = sqlite3.connect(self.db_path,timeout=15,factory=ClosingConnection)
        db.execute("CREATE TABLE IF NOT EXISTS watched_sessions(session TEXT PRIMARY KEY)")
        db.execute("CREATE TABLE IF NOT EXISTS session_coverage(session TEXT PRIMARY KEY,updated TEXT NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS bindings(session TEXT PRIMARY KEY,route TEXT NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS snapshots(route TEXT PRIMARY KEY,data TEXT NOT NULL,updated TEXT NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,route TEXT NOT NULL,event_key TEXT UNIQUE,data TEXT NOT NULL,note TEXT NOT NULL,updated TEXT NOT NULL)")
        return db

    def save(self,route,data,note="",event_key="",session="",expected_updated=None,connection=None):
        route=route_name(route); data=validate(data); note=clean(note,240,"历史变化")
        updated=datetime.now(timezone.utc).isoformat(timespec="microseconds")
        text=render(route,data,updated)
        if len(text)>MAX_SNAPSHOT:
            raise ValueError("当前进度超过1200字；尚未保存")
        event_key=(hashlib.sha256((route+":"+event_key).encode()).hexdigest() if event_key else None)
        target=self.directory/(route+".md")
        with (nullcontext(connection) if connection is not None else self.connect()) as db:
            if connection is None:
                db.execute("BEGIN IMMEDIATE")
            duplicate=db.execute("SELECT id FROM events WHERE event_key=?",(event_key,)).fetchone() if event_key else None
            if not duplicate:
                existing=db.execute("SELECT updated FROM snapshots WHERE route=?",(route,)).fetchone()
                if expected_updated is not None and (existing[0] if existing else "") != expected_updated:
                    raise ValueError("路线已被新的即时保存更新，本次补记不覆盖；下次重试")
                payload=json.dumps(data,ensure_ascii=False)
                db.execute("INSERT INTO events(route,event_key,data,note,updated) VALUES(?,?,?,?,?)",(route,event_key,payload,note,updated))
                db.execute("INSERT INTO snapshots VALUES(?,?,?) ON CONFLICT(route) DO UPDATE SET data=excluded.data,updated=excluded.updated",(route,payload,updated))
            if session:
                if not duplicate:
                    db.execute("INSERT INTO session_coverage VALUES(?,?) ON CONFLICT(session) DO UPDATE SET updated=excluded.updated",(session,updated))
                db.execute("INSERT OR IGNORE INTO watched_sessions VALUES(?)",(session,))
                db.execute("INSERT INTO bindings VALUES(?,?) ON CONFLICT(session) DO UPDATE SET route=excluded.route",(session,route))
            row=db.execute("SELECT data,updated FROM snapshots WHERE route=?",(route,)).fetchone()
            text=render(route,json.loads(row[0]),row[1])
            fd,tmp=tempfile.mkstemp(dir=self.directory,suffix=".tmp")
            try:
                with os.fdopen(fd,"w",encoding="utf-8") as f:f.write(text)
                os.replace(tmp,target)
            finally:
                if os.path.exists(tmp):os.unlink(tmp)
        return {"state":"completed","route":route,"path":str(target),"chars":len(text),"duplicate":bool(duplicate)}

    def read(self,route):
        route=route_name(route)
        if not self.db_path.exists():return {"state":"not_found","route":route}
        with self.connect() as db:row=db.execute("SELECT data,updated FROM snapshots WHERE route=?",(route,)).fetchone()
        return {"state":"completed","route":route,"snapshot":render(route,json.loads(row[0]),row[1]),"data":json.loads(row[0])} if row else {"state":"not_found","route":route}

    def list(self):
        if not self.db_path.exists():return []
        with self.connect() as db:rows=db.execute("SELECT route,updated FROM snapshots ORDER BY updated DESC LIMIT 20").fetchall()
        return [{"route":r,"updated":u} for r,u in rows]

    def watch(self,session):
        if session:
            with self.connect() as db:db.execute("INSERT OR IGNORE INTO watched_sessions VALUES(?)",(session,))

    def coverage(self):
        if not self.db_path.exists():return {}
        with self.connect() as db:rows=db.execute("SELECT session,updated FROM session_coverage").fetchall()
        return {s:datetime.fromisoformat(u).timestamp() for s,u in rows}

    def watched(self):
        if not self.db_path.exists():return []
        with self.connect() as db:rows=db.execute("SELECT session FROM watched_sessions").fetchall()
        return [r[0] for r in rows]

    def active(self,session):
        if not session or not self.db_path.exists():return {"state":"not_found"}
        with self.connect() as db:row=db.execute("SELECT route FROM bindings WHERE session=?",(session,)).fetchone()
        return self.read(row[0]) if row else {"state":"not_found"}

    def history(self,route,limit=3,detail=False):
        route=route_name(route)
        if not self.db_path.exists():return []
        with self.connect() as db:rows=db.execute("SELECT note,updated,data FROM events WHERE route=? ORDER BY id DESC LIMIT ?",(route,min(max(limit,1),10))).fetchall()
        return [{"note":n,"updated":u,**({"checkpoint":json.loads(data)} if detail else {})} for n,u,data in rows]

def main():
    ap=argparse.ArgumentParser(); ap.add_argument("operation",choices=["save","read","list","history","active"]); ap.add_argument("--route",default=""); ap.add_argument("--payload"); ap.add_argument("--session",default=""); ap.add_argument("--profile-home"); args=ap.parse_args()
    store=ProgressStore(args.profile_home)
    try:
        if args.operation=="save":
            data=json.loads(args.payload or sys.stdin.read()); result=store.save(args.route,data["checkpoint"],data.get("note",""),data.get("event_key",""),args.session)
        elif args.operation=="read":
            result=store.read(args.route); result.pop("data",None)
        elif args.operation=="active":
            result=store.active(args.session); result.pop("data",None)
        elif args.operation=="list":result={"routes":store.list()}
        else:result={"history":store.history(args.route)}
        print(json.dumps(result,ensure_ascii=False));return 0
    except Exception as exc:
        print(json.dumps({"state":"failed","error":str(exc)},ensure_ascii=False));return 1

if __name__=="__main__":sys.exit(main())
