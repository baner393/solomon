"""Bound ASR input and serialize model jobs to protect the chat gateway."""
import importlib.util
import pathlib
import tempfile
import unittest
from unittest.mock import patch

SOURCE = pathlib.Path(__file__).resolve().parents[1] / 'src/solomon/pipeline/transcribe_cli.py'
spec = importlib.util.spec_from_file_location('transcribe_resources', SOURCE)
asr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(asr)

class ChunkMemoryTests(unittest.TestCase):
    def fake_ffmpeg(self, cmd, **kw):
        pathlib.Path(cmd[-1]).write_bytes(b'0' * 2048)
        return type('Result', (), {'returncode': 0})()

    def test_default_model_input_is_at_most_30_seconds(self):
        with patch.object(asr, '_probe_duration', return_value=491.6), patch.object(asr.subprocess, 'run', side_effect=self.fake_ffmpeg) as ff:
            chunks = list(asr._iter_chunks('original.wav'))
        self.assertGreaterEqual(len(chunks), 17)
        self.assertTrue(all(float(c.args[0][c.args[0].index('-t') + 1]) <= 30 for c in ff.call_args_list))
        self.assertTrue(all(p != 'original.wav' for _, p in chunks))
        self.assertGreaterEqual(chunks[-1][0], 480)

    def test_shortcut_does_not_accept_one_and_half_chunks(self):
        with patch.object(asr, '_probe_duration', return_value=40), patch.object(asr.subprocess, 'run', side_effect=self.fake_ffmpeg):
            chunks = list(asr._iter_chunks('original.wav', chunk_sec=30))
        self.assertEqual(len(chunks), 2)

    def test_unknown_duration_is_rejected(self):
        with patch.object(asr, '_probe_duration', return_value=0):
            with self.assertRaisesRegex(RuntimeError, '时长'):
                list(asr._iter_chunks('original.wav'))

    def test_failed_chunk_extraction_is_not_silently_skipped(self):
        bad = type('Result', (), {'returncode': 1})()
        with patch.object(asr, '_probe_duration', return_value=491.6), patch.object(asr.subprocess, 'run', return_value=bad):
            with self.assertRaisesRegex(RuntimeError, '分块'):
                list(asr._iter_chunks('original.wav'))

    def test_chunks_removed_when_consumer_stops(self):
        with patch.object(asr, '_probe_duration', return_value=491.6), patch.object(asr.subprocess, 'run', side_effect=self.fake_ffmpeg):
            stream = asr._iter_chunks('original.wav')
            _, first = next(stream)
            parent = pathlib.Path(first).parent
            self.assertTrue(parent.exists())
            stream.close()
            self.assertFalse(parent.exists())


class TranscriptionQueueTests(unittest.TestCase):
    def test_primary_and_fallback_use_adaptive_admission_and_keep_commands(self):
        import ast
        import os
        import sys
        ingest_file = SOURCE.with_name('ingest.py')
        tree = ast.parse(ingest_file.read_text())
        tree.body = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == '_run_transcriber']
        calls = []
        ns = {'os': os, 'sys': sys, '__file__': str(ingest_file), '_PROGRESS_FILE': '/tmp/progress',
              'run': lambda cmd, **kw: (calls.append(cmd) or (0, 'ok')), 'log': lambda _: None}
        exec(compile(tree, str(ingest_file), 'exec'), ns)
        for name, expected_cpu in [('transcribe_cli.py', '2'), ('whisper_cli.py', '4')]:
            command = [sys.executable, name, 'input.wav', 'output.json']
            ns['_run_transcriber'](command, timeout=30)
            wrapped = calls[-1]
            self.assertEqual(pathlib.Path(wrapped[1]).name, 'asr_scheduler.py')
            self.assertEqual(wrapped[wrapped.index('--') + 1:], command)
            self.assertEqual(wrapped[wrapped.index('--cpu-cost') + 1], expected_cpu)
            self.assertIn('/tmp/progress', wrapped)


if __name__ == '__main__':
    unittest.main()
