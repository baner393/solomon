"""Admission tests use controlled resources and real process identities/locks."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SOURCE = Path(__file__).resolve().parents[1] / 'src/solomon/pipeline/asr_scheduler.py'

class AdmissionTests(unittest.TestCase):
    def setUp(self):
        spec = importlib.util.spec_from_file_location('asr_scheduler', SOURCE)
        self.mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.mod)
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.children = []
        self.addCleanup(self.stop_children)
        self.now = 100.0
        self.resources = {'total_mb': 8192, 'available_mb': 6000, 'cpus': 8.0, 'load': 0.0}
        self.pool = self.mod.AdmissionPool(Path(self.temp.name), probe=lambda: dict(self.resources), clock=lambda: self.now, rss=lambda pid: 0, max_parallel=2, job_mb=700, reserve_mb=800, stagger=5)

    def stop_children(self):
        for p in self.children:
            if p.poll() is None:
                p.terminate()
            p.wait(timeout=5)

    def owner(self):
        p = subprocess.Popen([sys.executable, '-c', 'import time;time.sleep(30)'])
        self.children.append(p)
        return p

    def acquire(self, p):
        return self.pool.try_acquire(pid=p.pid, cpu_cost=2)

    def test_large_machine_allows_two_after_stagger_but_never_three(self):
        one, two, three = self.owner(), self.owner(), self.owner()
        self.assertTrue(self.acquire(one)[0])
        self.assertFalse(self.acquire(two)[0])
        self.now += 5
        self.assertTrue(self.acquire(two)[0])
        self.now += 5
        self.assertFalse(self.acquire(three)[0])

    def test_small_machine_runs_one_then_next_after_exit(self):
        self.resources.update(total_mb=4096, available_mb=1700)
        one, two = self.owner(), self.owner()
        self.assertTrue(self.acquire(one)[0])
        self.now += 5
        self.assertFalse(self.acquire(two)[0])
        one.terminate(); one.wait(timeout=5)
        self.assertTrue(self.acquire(two)[0])

    def test_reservation_prevents_double_spending_before_model_load(self):
        self.resources['available_mb'] = 2100
        one, two = self.owner(), self.owner()
        self.assertTrue(self.acquire(one)[0])
        self.now += 5
        self.assertFalse(self.acquire(two)[0])

    def test_actual_rss_not_subtracted_twice(self):
        self.resources['available_mb'] = 1800
        one, two = self.owner(), self.owner()
        self.assertTrue(self.acquire(one)[0])
        self.now += 5
        self.resources['available_mb'] = 2300
        self.pool.rss = lambda pid: 500
        self.assertTrue(self.acquire(two)[0])

    def test_cpu_quota_limits_parallelism(self):
        self.resources['cpus'] = 2.0
        one, two = self.owner(), self.owner()
        self.assertTrue(self.acquire(one)[0])
        self.now += 5
        self.assertFalse(self.acquire(two)[0])

    def test_memory_pressure_waits_even_when_no_task_is_running(self):
        self.resources['available_mb'] = 1000
        self.assertFalse(self.acquire(self.owner())[0])

    def test_pid_reuse_does_not_keep_dead_lease(self):
        one, two = self.owner(), self.owner()
        self.assertTrue(self.acquire(one)[0])
        state = json.loads(self.pool.state_path.read_text())
        state['leases'][0]['start_ticks'] = 'different-start-time'
        self.pool.state_path.write_text(json.dumps(state))
        self.resources['available_mb'] = 1700
        self.now += 5
        self.assertTrue(self.acquire(two)[0])

    def test_corrupt_state_is_not_overwritten_or_ignored(self):
        self.pool.state_path.write_text('{broken')
        with self.assertRaises(RuntimeError):
            self.acquire(self.owner())
        self.assertEqual(self.pool.state_path.read_text(), '{broken')

    def test_invalid_numeric_settings_are_rejected(self):
        with self.assertRaises(ValueError):
            self.mod.AdmissionPool(Path(self.temp.name), job_mb=float('nan'))

    def test_invalid_lease_budget_is_not_treated_as_free_memory(self):
        one = self.owner()
        self.assertTrue(self.acquire(one)[0])
        state = json.loads(self.pool.state_path.read_text())
        state['leases'][0]['memory_mb'] = -700
        self.pool.state_path.write_text(json.dumps(state))
        with self.assertRaises(RuntimeError):
            self.acquire(self.owner())

    def test_real_process_race_respects_ceiling(self):
        import multiprocessing
        ctx = multiprocessing.get_context('fork')
        gate = ctx.Event(); out = ctx.Queue()
        def contend():
            gate.wait()
            pool = self.mod.AdmissionPool(Path(self.temp.name), probe=lambda: dict(self.resources), max_parallel=2, job_mb=700, reserve_mb=800, stagger=0)
            admitted, _ = pool.try_acquire()
            out.put(admitted)
            import time; time.sleep(1)
        procs = [ctx.Process(target=contend) for _ in range(5)]
        for p in procs: p.start()
        gate.set()
        verdicts = [out.get(timeout=5) for _ in procs]
        for p in procs: p.join(timeout=5)
        self.assertEqual(sum(verdicts), 2)


    def test_host_and_ancestor_cgroup_limits_are_both_respected(self):
        from unittest.mock import patch
        root = Path(self.temp.name)
        proc = root / 'proc'; cg = root / 'cgroup'
        (proc / 'self').mkdir(parents=True)
        (proc / 'meminfo').write_text('MemTotal: 8388608 kB\nMemAvailable: 6291456 kB\n')
        (proc / 'self/cgroup').write_text('0::/parent/child\n')
        (cg / 'parent/child').mkdir(parents=True)
        for where, limit, used, cpu in [(cg, 'max', 0, 'max 100000'), (cg / 'parent', 1536 * 1048576, 1024 * 1048576, '200000 100000'), (cg / 'parent/child', 2048 * 1048576, 1000 * 1048576, 'max 100000')]:
            (where / 'memory.max').write_text(str(limit))
            (where / 'memory.current').write_text(str(used))
            (where / 'cpu.max').write_text(cpu)
        with patch.object(os, 'sched_getaffinity', return_value=set(range(8))):
            snapshot = self.mod.resource_snapshot(proc, cg)
        self.assertEqual(snapshot['total_mb'], 1536)
        self.assertEqual(snapshot['available_mb'], 512)
        self.assertEqual(snapshot['cpus'], 2)

    def test_pressure_defers_new_task_without_revoking_existing_lease(self):
        one, two = self.owner(), self.owner()
        self.assertTrue(self.acquire(one)[0])
        self.now += 5
        self.resources.update(available_mb=1000)
        self.assertFalse(self.acquire(two)[0])
        self.assertIsNone(one.poll())
        self.assertEqual(len(json.loads(self.pool.state_path.read_text())['leases']), 1)

    def test_legacy_serial_task_is_respected_during_transition(self):
        import fcntl
        with (self.pool.directory / 'transcription.lock').open('a') as old:
            fcntl.flock(old, fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.assertFalse(self.acquire(self.owner())[0])


class ExecLeaseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.env = dict(os.environ, XDG_CACHE_HOME=self.temp.name,
                        SOLOMON_ASR_JOB_MEMORY_MB='16', SOLOMON_ASR_RESERVE_MB='0',
                        SOLOMON_ASR_MAX_PARALLEL='1', SOLOMON_ASR_START_INTERVAL='0')

    def test_model_keeps_lease_pid_and_dead_owner_is_reclaimed(self):
        command = [sys.executable, str(SOURCE), '--wait-timeout', '2', '--', sys.executable,
                   '-c', 'import os,time;print("MODEL_PID="+str(os.getpid()),flush=True);time.sleep(30)']
        p = subprocess.Popen(command, env=self.env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            line = p.stdout.readline()
            self.assertIn('放行', line)
            self.assertEqual(p.stdout.readline().strip(), 'MODEL_PID=' + str(p.pid))
            state_path = Path(self.temp.name) / 'solomon/asr-admission.json'
            self.assertEqual(json.loads(state_path.read_text())['leases'][0]['pid'], p.pid)
        finally:
            p.terminate(); p.wait(timeout=5)
            p.stdout.close(); p.stderr.close()
        q = subprocess.run([sys.executable, str(SOURCE), '--wait-timeout', '2', '--', sys.executable, '-c', 'print("NEXT_MODEL")'], env=self.env, capture_output=True, text=True, timeout=5)
        self.assertEqual(q.returncode, 0, q.stderr)
        self.assertIn('NEXT_MODEL', q.stdout)

    def test_queue_timeout_never_starts_model(self):
        marker = Path(self.temp.name) / 'should-not-exist'
        self.env['SOLOMON_ASR_RESERVE_MB'] = '1000000'
        q = subprocess.run([sys.executable, str(SOURCE), '--wait-timeout', '0', '--', sys.executable, '-c', 'from pathlib import Path;Path('+repr(str(marker))+').touch()'], env=self.env, capture_output=True, text=True, timeout=5)
        self.assertEqual(q.returncode, 75)
        self.assertFalse(marker.exists())

    def test_failed_exec_releases_admission(self):
        q = subprocess.run([sys.executable, str(SOURCE), '--wait-timeout', '2', '--', '/nonexistent/asr-model'], env=self.env, capture_output=True, text=True, timeout=5)
        self.assertNotEqual(q.returncode, 0)
        state = json.loads((Path(self.temp.name) / 'solomon/asr-admission.json').read_text())
        self.assertEqual(state['leases'], [])


if __name__ == '__main__':
    unittest.main()
