"""Detached worker. Durable exit status survives the agent turn and gateway restarts."""
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

path = Path(sys.argv[1])
state = path / "job.json"
record = json.loads(state.read_text(encoding="utf-8"))

def save():
    temporary = state.with_suffix(".tmp")
    temporary.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
    os.replace(temporary, state)

record.update(state="running", started_at=time.time(), worker_pid=os.getpid())
save()
try:
    with (path / "output.log").open("w", encoding="utf-8") as output:
        proc = subprocess.Popen(record["command"], stdout=output, stderr=subprocess.STDOUT)
        record["pid"] = proc.pid
        save()
        code = proc.wait()
    record.update(state="completed" if code == 0 else "failed", exit_code=code)
except Exception as exc:
    record.update(state="failed", error=str(exc))
record["finished_at"] = time.time()
save()

if record.get("notify_target"):
    home = Path(os.environ.get("SOLOMON_HERMES_ROOT") or Path(os.environ.get("HERMES_HOME", "~/.hermes")).expanduser())
    if home.parent.name == "profiles":home=home.parent.parent
    env = dict(os.environ, HERMES_HOME=str(home/"profiles/coordinator"))
    body = record["label"] + ("已完成" if record["state"] == "completed" else "失败")
    body += "\n" + (path / "output.log").read_text(encoding="utf-8", errors="replace")[-5000:]
    try:
        sent = subprocess.run(
            [os.environ.get("HERMES_BIN") or shutil.which("hermes") or str(Path(sys.executable).with_name("hermes")),
             "send", "--to", record["notify_target"]],
            input=body, text=True, env=env, capture_output=True, timeout=60,
        )
        record["notification_delivered"] = sent.returncode == 0
    except Exception as exc:
        record["notification_delivered"] = False
        record["notification_error"] = str(exc)
    save()
