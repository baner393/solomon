"""Portable YouTube downloader/runtime selection; no machine-specific paths."""
import os
import importlib.util
from pathlib import Path
import re
import shutil
import subprocess
import sys
from urllib.parse import urlsplit


def is_youtube(url):
    host = (urlsplit(url).hostname or '').lower()
    return url.startswith(('ytsearch:', 'ytsearch1:')) or any(host == x or host.endswith('.' + x) for x in ('youtube.com','youtu.be'))


def downloader_prefix():
    configured = os.environ.get('SOLOMON_YTDLP_PYTHON', '').strip()
    root = Path(os.environ.get('XDG_DATA_HOME', str(Path.home()/'.local/share'))) / 'solomon/ytdlp'
    saved = root / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
    if configured:
        python = Path(configured).expanduser()
        if not python.is_file():
            raise RuntimeError('SOLOMON_YTDLP_PYTHON 指向的解释器不存在')
        return [str(python), '-m', 'yt_dlp']
    if saved.is_file():
        return [str(saved), '-m', 'yt_dlp']
    if importlib.util.find_spec('yt_dlp') and importlib.util.find_spec('yt_dlp_ejs'):
        return [sys.executable, '-m', 'yt_dlp']
    return ['yt-dlp']


def javascript_runtime():
    configured = os.environ.get('SOLOMON_YTDLP_JS_RUNTIME', '').strip()
    candidates = [configured] if configured else ['deno', 'node']
    for candidate in candidates:
        name, _, explicit_path = candidate.partition(':')
        if name not in ('deno', 'node'):
            raise RuntimeError('JavaScript运行时支持deno或node，可用名称:路径配置')
        binary = explicit_path or shutil.which(name)
        if not binary:
            continue
        try:
            p = subprocess.run([binary, '--version'], capture_output=True, text=True, timeout=10)
            match = re.search(r'(\d+)\.(\d+)\.(\d+)', p.stdout)
            version = tuple(map(int, match.groups())) if match else (0,0,0)
            minimum = (2,3,0) if name == 'deno' else (22,0,0)
            if p.returncode == 0 and version >= minimum:
                return name + ':' + binary
        except (OSError, subprocess.TimeoutExpired):
            pass
    raise RuntimeError('YouTube需要Deno>=2.3或Node>=22及yt-dlp[default]配套EJS；请检查运行时与SOLOMON_YTDLP_JS_RUNTIME配置')


def youtube_command(cmd):
    prefix = downloader_prefix()
    runtime = javascript_runtime()
    if len(prefix) > 1:
        env = dict(os.environ, PYTHONPATH='', PYTHONNOUSERSITE='1')
        probe = subprocess.run([prefix[0], '-c', 'import yt_dlp,yt_dlp_ejs'], capture_output=True, timeout=15, env=env)
        if probe.returncode:
            raise RuntimeError('YouTube下载环境缺少yt-dlp或配套EJS；请用该解释器安装/更新 yt-dlp[default]')
    return prefix + list(cmd[1:]) + ['--js-runtimes', runtime]
