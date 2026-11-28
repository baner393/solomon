#!/usr/bin/env python3
"""Refresh stale learning instructions without deleting conversation messages.

Run with Hermes Python, while the affected profile is idle.
"""
from contextlib import closing
import argparse
from datetime import datetime
import hashlib
import json
from pathlib import Path
import sqlite3
import time

MARKER = "solomon_learning_mode"


def bound_sessions(home):
    path = Path(home) / "memories/learning-progress.db"
    if not path.exists():
        return []
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        rows = db.execute("SELECT session FROM bindings").fetchall()
    return [row[0] for row in rows]


def message_stats(path, session):
    with closing(sqlite3.connect(path.as_uri()+"?mode=ro",uri=True)) as db:
        return db.execute("SELECT count(*),max(id),sum(length(coalesce(content,''))) FROM messages WHERE session_id=?",(session,)).fetchone()


def refresh(home, sessions, backup_dir, dry_run=False):
    from hermes_state import SessionDB
    home = Path(home).expanduser().resolve()
    path = home / "state.db"
    if not path.exists():
        raise FileNotFoundError("会话库不存在：" + str(path))
    db = SessionDB(path)
    try:
        # Never rebuild instruction caches underneath an active teaching turn.
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as check:
            busy = check.execute(
                "SELECT count(*) FROM session_turn_leases WHERE expires_at>?", (time.time(),)
            ).fetchone()[0]
        if busy:
            raise RuntimeError("profile仍有进行中的会话，请在空闲时刷新")
        changed = []
        for session in dict.fromkeys(sessions):
            row = db.get_session(session)
            prompt = (row or {}).get("system_prompt")
            if not prompt or MARKER in prompt:
                continue
            messages_before = message_stats(path,session)
            if not dry_run:
                target = Path(backup_dir).expanduser().resolve()
                target.mkdir(parents=True, exist_ok=True, mode=0o700)
                name = hashlib.sha256(session.encode()).hexdigest()[:20] + ".json"
                with (target / name).open("x", encoding="utf-8") as stream:
                    json.dump({"session": session, "system_prompt": prompt,
                               "tool_names": row.get("tool_names"),
                               "message_stats": messages_before},
                              stream, ensure_ascii=False)
                # Public Hermes APIs only change cached prompt/tool-order metadata.
                db.update_system_prompt(session, None)
                db.update_session_tool_names(session, None)
                if message_stats(path,session) != messages_before:
                    raise RuntimeError("并发消息发生变化，请核对；本操作未写入消息表")
            changed.append(session)
        return {"state": "preview" if dry_run else "completed", "refreshed": changed,
                "note": "仅刷新旧指令缓存；消息与学习进度保留，下轮重建提示词时会有一次缓存未命中。"}
    finally:
        db.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--profile-home", required=True)
    ap.add_argument("--session", action="append")
    ap.add_argument("--backup-dir")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    home = Path(args.profile_home).expanduser().resolve()
    backup = args.backup_dir or home / "memories/prompt-backups" / datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    print(json.dumps(refresh(home, args.session or bound_sessions(home), backup, args.dry_run), ensure_ascii=False))
