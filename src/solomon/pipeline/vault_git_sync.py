#!/usr/bin/env python3
"""Back up the Solomon vault's new and modified files to its Git origin.

Workspace deletions are left for explicit review. Once committed deliberately,
they are included when the branch is pushed.
"""

import fcntl
import os
from pathlib import Path
import shlex
import subprocess
import sys

from _paths import default_vault

LOCK = "/tmp/solomon_vault_git_sync.lock"


class SyncError(RuntimeError):
    pass


def _git(vault, *args, check=True):
    env = dict(os.environ)
    for key in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"):
        env.pop(key, None)
    env.update(GIT_TERMINAL_PROMPT="0", GCM_INTERACTIVE="never")
    command = ["git", "-C", str(vault)]
    ssh_key = env.get("SOLOMON_VAULT_GIT_SSH_KEY")
    if ssh_key and args[0] in {"ls-remote", "push"}:
        if not Path(ssh_key).is_file():
            raise SyncError("找不到知识库的 SSH 部署密钥")
        command.extend(["-c", "url.git@github.com:.insteadOf=https://github.com/"])
        env["GIT_SSH_COMMAND"] = shlex.join([
            "ssh", "-i", ssh_key, "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes",
            "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=15",
        ])
    return subprocess.run(
        [*command, *args], capture_output=True, text=True, encoding="utf-8",
        errors="replace", timeout=45 if args[0] == "ls-remote" else 300,
        env=env, check=check,
    )


def _remote_head(vault, ref):
    result = _git(vault, "ls-remote", "--refs", "origin", ref)
    lines = result.stdout.splitlines()
    if not lines:
        return ""
    sha, actual_ref = lines[0].split("\t", 1)
    if actual_ref != ref or len(lines) != 1:
        raise SyncError("无法确定远端分支版本")
    return sha


def _local_head(vault):
    result = _git(vault, "rev-parse", "--verify", "HEAD", check=False)
    return result.stdout.strip() if result.returncode == 0 else ""


def _staged_paths(vault):
    return _git(vault, "diff", "--cached", "--name-only", "-z", "--").stdout.rstrip("\0")


def sync_vault():
    """Verify origin, commit current additions/edits, and push any pending commits."""
    location = os.environ.get("SOLOMON_VAULT") or default_vault()
    if not location:
        raise SyncError("未配置 SOLOMON_VAULT")
    vault = Path(location).resolve()
    if not (vault / ".git").exists():
        raise SyncError("配置的知识库目录不是 Git 仓库")

    with open(LOCK, "a", encoding="utf-8") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise SyncError("另一轮知识库备份正在运行，本轮未确认同步") from exc

        if "origin" not in _git(vault, "remote").stdout.split():
            raise SyncError("知识库仓库没有配置 origin")
        branch = _git(vault, "symbolic-ref", "--quiet", "--short", "HEAD", check=False).stdout.strip()
        if not branch:
            raise SyncError("知识库仓库没有检出本地分支")

        ref = f"refs/heads/{branch}"
        remote_head = _remote_head(vault, ref)
        local_head = _local_head(vault)
        if remote_head and remote_head != local_head:
            is_ancestor = _git(
                vault, "merge-base", "--is-ancestor", remote_head, local_head, check=False,
            ).returncode == 0
            if not is_ancestor:
                raise SyncError("远端已有本地未包含的提交，请先同步分支再备份")

        if _staged_paths(vault):
            raise SyncError("知识库暂存区已有改动，请先提交或取消暂存后再备份")
        _git(vault, "add", "--ignore-removal", "--", ".")
        staged = _staged_paths(vault)
        if staged:
            count = len(staged.split("\0"))
            _git(vault, "commit", "-q", "-m", f"vault 自动同步：{count} 个文件变更")

        head = _local_head(vault)
        if not head or head == remote_head:
            return False

        _git(vault, "push", "--quiet", "origin", f"HEAD:{ref}")
        if _remote_head(vault, ref) != head:
            raise SyncError("推送后未能核实远端版本，请查看远端分支")
        print(f"[vault-sync] 推送成功：origin/{branch} 已到达 {head[:7]}")
        return True


def _explain_error(exc):
    if isinstance(exc, subprocess.TimeoutExpired):
        return "Git 执行超时，下次会重试未推送的提交"
    if isinstance(exc, subprocess.CalledProcessError):
        error = (exc.stderr or "").casefold()
        if any(s in error for s in ("could not read username", "authentication failed",
                                    "invalid username", "permission denied (publickey)",
                                    "repository not found", "403")):
            return "GitHub 认证或授权失败，请检查定时任务使用的登录"
        if any(s in error for s in ("non-fast-forward", "fetch first", "rejected")):
            return "远端拒绝推送，请检查分支是否落后或有保护规则"
        if any(s in error for s in ("could not resolve", "failed to connect", "timed out")):
            return "GitHub 网络连接失败，下次会重试未推送的提交"
        return f"Git 执行失败（退出码 {exc.returncode}）"
    return str(exc) if isinstance(exc, SyncError) else "无法访问知识库或 Git 程序"


def auto_sync():
    """Compatibility wrapper for callers that only need a success boolean."""
    try:
        return sync_vault()
    except (SyncError, subprocess.SubprocessError, OSError) as exc:
        print(f"[vault-sync] 同步失败：{_explain_error(exc)}", file=sys.stderr)
        return False


def spawn_async():
    """Start an independent backup without blocking ingestion."""
    try:
        subprocess.Popen(
            [sys.executable, os.path.abspath(__file__)],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
    except OSError:
        pass


def main():
    try:
        sync_vault()
        return 0
    except (SyncError, subprocess.SubprocessError, OSError) as exc:
        print(f"[vault-sync] 同步失败：{_explain_error(exc)}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
