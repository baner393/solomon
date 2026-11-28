import os,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'src/solomon/pipeline'))
import ytdlp_runtime as r
class RuntimeTests(unittest.TestCase):
 def test_host_boundaries(self):
  self.assertTrue(r.is_youtube('https://www.youtube.com/watch?v=1'))
  self.assertFalse(r.is_youtube('https://youtube.com.evil.example/'))
  self.assertFalse(r.is_youtube('https://www.douyin.com/video/1'))
 def test_no_saved_env_uses_path_command(self):
  with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{'XDG_DATA_HOME':tmp,'SOLOMON_YTDLP_PYTHON':''}),patch.object(r.importlib.util,'find_spec',return_value=None):
   self.assertEqual(r.downloader_prefix(),['yt-dlp'])
 def test_current_complete_environment_preferred_over_path(self):
  with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{'XDG_DATA_HOME':tmp,'SOLOMON_YTDLP_PYTHON':''}),patch.object(r.importlib.util,'find_spec',return_value=object()):
   self.assertEqual(r.downloader_prefix(),[sys.executable,'-m','yt_dlp'])
 def test_invalid_explicit_interpreter(self):
  with patch.dict(os.environ,{'SOLOMON_YTDLP_PYTHON':'/nonexistent/python'}):
   with self.assertRaisesRegex(RuntimeError,'解释器'):r.downloader_prefix()
 def test_runtime_autodetection(self):
  response=type('R',(),{'stdout':'v22.22.1','returncode':0})()
  with patch.dict(os.environ,{'SOLOMON_YTDLP_JS_RUNTIME':''}),patch.object(r.shutil,'which',side_effect=lambda n:'/custom/node' if n=='node' else None),patch.object(r.subprocess,'run',return_value=response):
   self.assertEqual(r.javascript_runtime(),'node:/custom/node')
 def test_old_node_is_rejected(self):
  response=type('R',(),{'stdout':'v18.1.0','returncode':0})()
  with patch.dict(os.environ,{'SOLOMON_YTDLP_JS_RUNTIME':'node'}),patch.object(r.shutil,'which',return_value='/custom/node'),patch.object(r.subprocess,'run',return_value=response):
   with self.assertRaises(RuntimeError):r.javascript_runtime()
 def test_configured_windows_path_is_preserved(self):
  response=type('R',(),{'stdout':'v22.1.0','returncode':0})()
  with patch.dict(os.environ,{'SOLOMON_YTDLP_JS_RUNTIME':'node:C:/Portable/node.exe'}),patch.object(r.subprocess,'run',return_value=response):
   self.assertEqual(r.javascript_runtime(),'node:C:/Portable/node.exe')
 def test_command_preserves_arguments(self):
  with patch.object(r,'downloader_prefix',return_value=['yt-dlp']),patch.object(r,'javascript_runtime',return_value='node:/custom/node'):
   self.assertEqual(r.youtube_command(['yt-dlp','--skip-download']),['yt-dlp','--skip-download','--js-runtimes','node:/custom/node'])
if __name__=='__main__':unittest.main()
