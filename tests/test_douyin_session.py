"""Douyin session adapter regression tests; no network or real credentials."""
import importlib.util
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src/solomon/pipeline"))
from types import SimpleNamespace
import unittest
from unittest.mock import patch

PLUGIN = Path(__file__).resolve().parents[1] / 'src/solomon/pipeline/ytdlp_plugins/solomon/yt_dlp_plugins/extractor/solomon_douyin.py'

class DouyinSessionTests(unittest.TestCase):
    def setUp(self):
        spec = importlib.util.spec_from_file_location('solomon_douyin', PLUGIN)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.module = module
        self.ie = module.SolomonDouyinIE()
        self.ie._get_cookies = lambda _: {'UIFID': SimpleNamespace(value='test-session')}
        self.ie._parse_aweme_video_app = lambda d: {'id': d['aweme_id']}

    def test_real_extract_supplies_session_query(self):
        captured = {}
        def download(url, video_id, **kw):
            captured.update(kw)
            return {'aweme_detail': {'aweme_id': video_id}}
        self.ie._download_json = download
        with patch.object(self.module.time, 'time', return_value=1700000000):
            result = self.ie._real_extract('https://www.douyin.com/video/7506112650645081404')
        q = captured['query']
        self.assertEqual(q['uifid'], 'test-session')
        self.assertEqual(q['aweme_id'], result['id'])
        self.assertEqual(q['timestamp'], '1700000000')
        self.assertEqual(len(q['x-secsdk-web-signature']), 32)
        self.assertEqual(result['http_headers']['Referer'], 'https://www.douyin.com/')

    def test_missing_session_fails_without_network(self):
        self.ie._get_cookies = lambda _: {}
        self.ie._download_json = lambda *a, **kw: self.fail('should not call API')
        with self.assertRaisesRegex(Exception, 'UIFID'):
            self.ie._real_extract('https://www.douyin.com/video/7506112650645081404')

    def test_wrong_video_is_rejected(self):
        self.ie._download_json = lambda *a, **kw: {'aweme_detail': {'aweme_id': '999'}}
        with self.assertRaisesRegex(Exception, 'ID'):
            self.ie._real_extract('https://www.douyin.com/video/7506112650645081404')

    def test_temp_cookie_supported(self):
        self.ie._get_cookies = lambda _: {'UIFID_TEMP': SimpleNamespace(value='temporary')}
        self.ie._download_json = lambda *a, **kw: {'aweme_detail': {'aweme_id': a[1]}}
        self.assertEqual(self.ie._real_extract('https://www.douyin.com/video/7506112650645081404')['id'], '7506112650645081404')


class IngestRoutingTests(unittest.TestCase):
    def setUp(self):
        import ast
        import os
        ingest_file = PLUGIN.parents[4] / 'ingest.py'
        tree = ast.parse(ingest_file.read_text())
        tree.body = [n for n in tree.body if isinstance(n, ast.FunctionDef)
                     and n.name in ('_douyin_ytdlp_args', '_run_ytdlp')]
        self.calls = []
        self.ns = {'os': os, '__file__': str(ingest_file),
                   'run': lambda args, **kw: (self.calls.append(args) or (0, 'ok'))}
        exec(compile(tree, str(ingest_file), 'exec'), self.ns)

    def test_shared_metadata_download_and_subtitle_path(self):
        import os
        with patch.dict(os.environ, {'DOUYIN_COOKIES_FILE': str(PLUGIN)}, clear=True):
            for cmd in (['yt-dlp', '--dump-single-json'], ['yt-dlp', '-f', 'best'], ['yt-dlp', '--write-subs']):
                self.ns['_run_ytdlp'](cmd, 'https://www.douyin.com/video/123', 1)
        for args in self.calls:
            self.assertIn('--plugin-dirs', args)
            self.assertIn('--cookies', args)
            self.assertEqual(args[-1], 'https://www.douyin.com/video/123')

    def test_other_platforms_and_fake_domains_unchanged(self):
        for url in ('https://www.bilibili.com/video/BV1', 'https://douyin.com.evil.example/video/123'):
            self.ns['_run_ytdlp'](['yt-dlp'], url, 1)
        self.assertTrue(all(len(c) == 2 for c in self.calls))

    def test_invalid_explicit_cookie_fails_early(self):
        import os
        with patch.dict(os.environ, {'DOUYIN_COOKIES_FILE': '/nonexistent/solomon-cookie'}, clear=True):
            with self.assertRaisesRegex(RuntimeError, 'Cookie'):
                self.ns['_run_ytdlp'](['yt-dlp'], 'https://www.douyin.com/video/123', 1)
        self.assertEqual(self.calls, [])

    def test_saved_session_is_available_without_gateway_restart(self):
        import os
        import tempfile
        with tempfile.TemporaryDirectory() as temp:
            saved = Path(temp) / 'solomon-private/douyin.cookies.txt'
            saved.parent.mkdir()
            saved.write_text('# Netscape HTTP Cookie File')
            with patch.dict(os.environ, {'XDG_CACHE_HOME': temp}, clear=True):
                self.ns['_run_ytdlp'](['yt-dlp'], 'https://www.douyin.com/video/123', 1)
            self.assertIn(str(saved), self.calls[0])



class DownloadSelectionTests(unittest.TestCase):
    def test_cover_cannot_replace_completed_video(self):
        import ast
        import os
        import tempfile
        ingest_file = PLUGIN.parents[4] / 'ingest.py'
        tree = ast.parse(ingest_file.read_text())
        tree.body = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'download_video']
        with tempfile.TemporaryDirectory() as temp:
            video = Path(temp) / 'video.mp4'
            cover = Path(temp) / 'video.webp'
            def download(*a, **kw):
                cover.write_bytes(b'RIFF-cover')
                video.write_bytes(b'video' + b'0' * (1024 * 1024))
                return 0, 'download completed'
            original_listdir = os.listdir
            def ordered(path):
                names = original_listdir(path)
                return sorted(names, key=lambda n: (n != 'video.webp', n))
            ns = {'os': os, 're': __import__('re'), 'PROXY': '', '_is_bilibili_url': lambda _: False,
                  '_run_ytdlp': download, 'log': lambda _: None,
                  'has_video_stream': lambda p: Path(p).read_bytes().startswith(b'video')}
            exec(compile(tree, str(ingest_file), 'exec'), ns)
            with patch.object(os, 'listdir', ordered):
                path, _ = ns['download_video']('https://www.douyin.com/video/123', temp)
            self.assertEqual(path, str(video))
            self.assertTrue(video.read_bytes().startswith(b'video'))



class AudioExtractionTests(unittest.TestCase):
    def test_new_transcriber_receives_extracted_audio(self):
        import ast
        import os
        import tempfile
        ingest_file = PLUGIN.parents[4] / 'ingest.py'
        tree = ast.parse(ingest_file.read_text())
        tree.body = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'get_subtitles']
        with tempfile.TemporaryDirectory() as temp:
            def run(cmd, **kw):
                if cmd[0] == 'ffmpeg':
                    (Path(temp) / 'audio.wav').write_bytes(b'RIFF' + b'0' * 80)
                    return 0, ''
                if 'transcribe_cli.py' in str(cmd[1]):
                    self.assertTrue(Path(cmd[2]).is_file(), 'primary transcriber called before audio extraction')
                    Path(cmd[3]).write_text('[{"start":0,"end":1,"text":"hello"}]')
                    return 0, ''
                return 0, '491'
            ns = {'os': os, '__file__': str(ingest_file), 'PROXY': '', 'PYTHON': 'python3',
                  'SKILL_ASSETS': temp, 'run': run, '_run_transcriber': run, 'log': lambda _: None,
                  '_is_bilibili_url': lambda _: False, '_run_ytdlp': lambda *a, **kw: (0, '')}
            exec(compile(tree, str(ingest_file), 'exec'), ns)
            subs = ns['get_subtitles']('https://www.douyin.com/video/123', temp, str(Path(temp) / 'video.mp4'))
            self.assertTrue(Path(subs).is_file())


if __name__ == '__main__':
    unittest.main()
