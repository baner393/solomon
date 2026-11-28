"""Cross-process ASR admission using live Linux resources and PID-owned leases.

The admitted helper execs the model in place, so its PID/start time stays valid
through model loading, caller death, completion, or timeout. No daemon required.
"""
import argparse
import datetime
import fcntl
import json
import math
import os
from pathlib import Path
import sys
import time
import uuid

MIB = 1024 * 1024


def process_identity(pid):
    try:
        fields = Path(f'/proc/{pid}/stat').read_text().rsplit(')', 1)[1].split()
        if fields[0] == 'Z':
            return None
        return {'pid': pid, 'start_ticks': fields[19],
                'boot_id': Path('/proc/sys/kernel/random/boot_id').read_text().strip()}
    except (OSError, IndexError):
        return None


def process_rss_mb(pid):
    pending, seen, rss = [pid], set(), 0
    while pending:
        current = pending.pop()
        if current in seen:
            continue
        seen.add(current)
        try:
            for line in Path(f'/proc/{current}/status').read_text().splitlines():
                if line.startswith('VmRSS:'):
                    rss += int(line.split()[1]) * 1024
            children = Path(f'/proc/{current}/task/{current}/children').read_text()
            pending.extend(map(int, children.split()))
        except (OSError, ValueError):
            pass
    return rss / MIB


def resource_snapshot(proc=Path('/proc'), cgroup_root=Path('/sys/fs/cgroup')):
    mem = {}
    for line in (proc / 'meminfo').read_text().splitlines():
        key, value = line.split(':', 1)
        mem[key] = int(value.split()[0]) * 1024
    total, available = mem['MemTotal'], mem['MemAvailable']
    cpus = float(len(os.sched_getaffinity(0)))
    # Respect cgroup-v2 quotas of the current unit and every parent container.
    unified = next((line[3:] for line in (proc / 'self/cgroup').read_text().splitlines()
                    if line.startswith('0::')), None)
    if unified is not None:
        root = cgroup_root.resolve()
        current = (root / unified.lstrip('/')).resolve()
        if not current.is_relative_to(root):
            raise RuntimeError('Invalid cgroup path')
        while True:
            limit_path = current / 'memory.max'
            if limit_path.exists():
                limit = limit_path.read_text().strip()
                if limit != 'max':
                    limit = int(limit)
                    used = int((current / 'memory.current').read_text())
                    total = min(total, limit)
                    available = min(available, max(0, limit - used))
            cpu_path = current / 'cpu.max'
            if cpu_path.exists():
                quota, period = cpu_path.read_text().split()
                if quota != 'max':
                    cpus = min(cpus, int(quota) / int(period))
            if current == root:
                break
            current = current.parent
    return {'total_mb': total / MIB, 'available_mb': available / MIB,
            'cpus': max(0.01, cpus), 'load': os.getloadavg()[0]}


class AdmissionPool:
    def __init__(self, directory, *, probe=resource_snapshot, clock=time.monotonic,
                 rss=process_rss_mb, max_parallel=2, job_mb=700, reserve_mb=None, stagger=5):
        if (max_parallel < 1 or not math.isfinite(job_mb) or job_mb <= 0
                or not math.isfinite(stagger) or stagger < 0
                or (reserve_mb is not None and (not math.isfinite(reserve_mb) or reserve_mb < 0))):
            raise ValueError('Invalid ASR resource settings')
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, mode=0o700, exist_ok=True)
        self.state_path = self.directory / 'asr-admission.json'
        self.probe, self.clock, self.rss = probe, clock, rss
        self.max_parallel, self.job_mb = max_parallel, job_mb
        self.reserve_mb, self.stagger = reserve_mb, stagger

    def _save(self, leases):
        temp = self.state_path.with_name(f'.asr-admission-{os.getpid()}-{uuid.uuid4().hex}.tmp')
        try:
            temp.write_text(json.dumps({'version': 1, 'leases': leases}))
            temp.chmod(0o600)
            os.replace(temp, self.state_path)
        finally:
            temp.unlink(missing_ok=True)

    def try_acquire(self, pid=None, cpu_cost=2):
        pid = os.getpid() if pid is None else pid
        owner = process_identity(pid)
        if not owner:
            raise RuntimeError('ASR owner process is not alive')
        with (self.directory / 'asr-admission.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if self.state_path.exists():
                try:
                    state = json.loads(self.state_path.read_text())
                    if not isinstance(state, dict) or state.get('version') != 1 or not isinstance(state['leases'], list):
                        raise ValueError('unknown state')
                    leases = state['leases']
                    for item in leases:
                        if not all(k in item for k in ('pid', 'start_ticks', 'boot_id', 'memory_mb', 'cpu_cost', 'started')):
                            raise ValueError('invalid lease')
                        if (not isinstance(item['pid'], int) or item['pid'] <= 0
                                or any(not isinstance(item[k], (int, float))
                                       or not math.isfinite(item[k]) or item[k] < 0
                                       for k in ('memory_mb', 'cpu_cost', 'started'))):
                            raise ValueError('invalid lease resource values')
                except (ValueError, KeyError, TypeError) as exc:
                    raise RuntimeError('转写调度状态损坏，已停止放行，请检查缓存状态文件') from exc
            else:
                leases = []
            leases = [item for item in leases if process_identity(item['pid']) ==
                      {k: item[k] for k in ('pid', 'start_ticks', 'boot_id')}]
            self._save(leases)
            if any(item['pid'] == pid for item in leases):
                return True, '已有执行名额'
            resources = self.probe()
            if not all(math.isfinite(resources[k]) and resources[k] > 0
                       for k in ('total_mb', 'cpus')) or not math.isfinite(resources['available_mb']):
                raise RuntimeError('无法确认可用资源，未启动转写')
            reserve = self.reserve_mb if self.reserve_mb is not None else max(768, resources['total_mb'] * 0.2)
            uncommitted = sum(max(0, item['memory_mb'] - self.rss(item['pid'])) for item in leases)
            budget = resources['available_mb'] - reserve - uncommitted
            cpu_cost = min(max(1, cpu_cost), resources['cpus'])
            reason = None
            legacy = self.directory / 'transcription.lock'
            if legacy.exists():
                with legacy.open('a') as old:
                    try:
                        fcntl.flock(old, fcntl.LOCK_EX | fcntl.LOCK_NB)
                        fcntl.flock(old, fcntl.LOCK_UN)
                    except BlockingIOError:
                        reason = '等待旧版转写任务结束'
            if len(leases) >= self.max_parallel:
                reason = '已达到转写并发上限'
            elif budget < self.job_mb:
                reason = f'内存预算不足：余量{max(0, budget):.0f}MiB，需要{self.job_mb:.0f}MiB'
            elif sum(item['cpu_cost'] for item in leases) + cpu_cost > resources['cpus'] + 0.001:
                reason = 'CPU配额不足'
            elif leases and resources['load'] > resources['cpus'] * 1.2:
                reason = 'CPU负载较高，暂缓增加任务'
            elif leases and self.clock() - max(item['started'] for item in leases) < self.stagger:
                reason = '等待先启动的模型完成加载缓冲'
            if reason:
                return False, reason
            leases.append({**owner, 'memory_mb': self.job_mb, 'cpu_cost': cpu_cost, 'started': self.clock()})
            self._save(leases)
            return True, f'转写已放行：并发{len(leases)}/{self.max_parallel}，可用内存{resources["available_mb"]:.0f}MiB'

    def release(self, pid=None):
        pid = os.getpid() if pid is None else pid
        with (self.directory / 'asr-admission.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if self.state_path.exists():
                state = json.loads(self.state_path.read_text())
                self._save([item for item in state['leases'] if item['pid'] != pid])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--wait-timeout', type=float, default=1800)
    parser.add_argument('--cpu-cost', type=float, default=2)
    parser.add_argument('--memory-mb', type=float, default=None)
    parser.add_argument('--progress-file')
    parser.add_argument('command', nargs=argparse.REMAINDER)
    args = parser.parse_args()
    cmd = args.command[1:] if args.command[:1] == ['--'] else args.command
    if not cmd:
        parser.error('model command required')
    cache = Path(os.environ.get('XDG_CACHE_HOME', str(Path.home() / '.cache'))) / 'solomon'
    reserve = os.environ.get('SOLOMON_ASR_RESERVE_MB', '').strip()
    pool = AdmissionPool(cache, max_parallel=int(os.environ.get('SOLOMON_ASR_MAX_PARALLEL', '2')),
                         job_mb=max(float(os.environ.get('SOLOMON_ASR_JOB_MEMORY_MB', '700')), args.memory_mb or 0),
                         reserve_mb=float(reserve) if reserve else None,
                         stagger=float(os.environ.get('SOLOMON_ASR_START_INTERVAL', '5')))
    started = time.monotonic()
    next_notice = 0
    def notify(message):
        print(f'[asr-scheduler] {message}', flush=True)
        if args.progress_file:
            try:
                with open(args.progress_file, 'a', encoding='utf-8') as progress:
                    progress.write(f'[{datetime.datetime.now():%H:%M:%S}] [转写调度] {message}\n')
            except OSError:
                pass
    while True:
        admitted, reason = pool.try_acquire(cpu_cost=args.cpu_cost)
        if admitted:
            notify(reason)
            try:
                # Keep the lease owner PID through exec. Orphaned models stay counted.
                os.execvpe(cmd[0], cmd, dict(os.environ))
            except BaseException:
                pool.release()
                raise
        now = time.monotonic()
        if now - started >= args.wait_timeout:
            notify(f'等待超时，未启动模型：{reason}')
            return 75
        if now >= next_notice:
            notify(f'排队：{reason}')
            next_notice = now + 30
        time.sleep(0.5)


if __name__ == '__main__':
    raise SystemExit(main())
