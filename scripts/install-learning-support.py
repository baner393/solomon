#!/usr/bin/env python3
"""Install the learning integration without editing credentials or creating cron jobs."""
import argparse
from datetime import datetime
import json
import os
from pathlib import Path
import shlex
import shutil


def install(root,source,dry_run=False):
    root=Path(root).expanduser().resolve();source=Path(source).expanduser().resolve()
    plugin=source/"profiles/plugins/solomon-tools"
    canonical=root/"infra/plugins/solomon-tools"
    plugin_files=("__init__.py","worker.py","plugin.yaml")
    pairs=[(plugin/name,canonical/name) for name in plugin_files]
    # All configured profiles need a discoverable package. Existing aliases to the
    # canonical directory are reused; fresh installs work without symlink privileges.
    for home in (root,root/"profiles/solomon",root/"profiles/coordinator"):
        discovery=home/"plugins/solomon-tools"
        if discovery.is_symlink():
            if discovery.resolve()!=canonical.resolve():raise ValueError("现有插件链接指向其他位置，请先核对："+str(discovery))
            continue
        for name in plugin_files:
            pairs.append((plugin/name,discovery/name))
    pairs.append((source/"profiles/solomon/skills/learning/socratic-grill/SKILL.md",root/"profiles/solomon/skills/learning/socratic-grill/SKILL.md"))
    if not all(p.is_file() for p,_ in pairs):raise FileNotFoundError("集成源文件不完整")
    backup=root/"infra/runtime"/("learning-install-"+datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
    if not dry_run:
        for src,dest in pairs:
            if dest.exists():
                old=backup/dest.relative_to(root);old.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(dest,old)
            dest.parent.mkdir(parents=True,exist_ok=True)
            temporary=dest.with_suffix(dest.suffix+".tmp");shutil.copy2(src,temporary);temporary.replace(dest)
        if os.name!="nt":
            wrapper=root/"profiles/coordinator/scripts/roadmap_sync.sh"
            if wrapper.exists():
                old=backup/wrapper.relative_to(root);old.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(wrapper,old)
            import sys
            body='#!/bin/bash\nset -euo pipefail\nunset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE\n'
            body+='default_profile='+shlex.quote(str(root/"profiles/solomon"))+'\n'
            body+='default_python='+shlex.quote(sys.executable)+'\n'
            body+='script='+shlex.quote(str(source/"src/solomon/pipeline/roadmap_sync.py"))+'\n'
            body+='export SOLOMON_PROFILE_HOME="${SOLOMON_PROFILE_HOME:-$default_profile}"\n'
            body+='export INGEST_LLM_BACKEND="${INGEST_LLM_BACKEND:-hermes-codex}"\n'
            body+='exec "${PYTHON_BIN:-$default_python}" "${SOLOMON_ROADMAP_SCRIPT:-$script}" --profile-home "$SOLOMON_PROFILE_HOME"\n'
            wrapper.parent.mkdir(parents=True,exist_ok=True);wrapper.write_text(body,encoding="utf-8");wrapper.chmod(0o700)
    return {"state":"preview" if dry_run else "completed","files":[str(p) for _,p in pairs],"backup":str(backup),"note":"沿用现有solomon_tools插件配置与23:00任务；未创建任务、未改凭据、未重启服务。原生Windows调度器可直接运行roadmap_sync.py。"}

if __name__=="__main__":
    ap=argparse.ArgumentParser();ap.add_argument("--hermes-root",default=os.environ.get("SOLOMON_HERMES_ROOT",str(Path.home()/".hermes")));ap.add_argument("--source",default=str(Path(__file__).resolve().parents[1]));ap.add_argument("--dry-run",action="store_true");a=ap.parse_args()
    print(json.dumps(install(a.hermes_root,a.source,a.dry_run),ensure_ascii=False))
