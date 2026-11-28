import importlib.util,json,sqlite3,tempfile,time,unittest
from pathlib import Path
try:
 from hermes_state import SessionDB
except ImportError:
 raise unittest.SkipTest("Run this maintenance suite with Hermes Python")
spec=importlib.util.spec_from_file_location("learning_refresh",Path(__file__).resolve().parents[1]/"scripts/refresh-learning-prompts.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class RefreshTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
  self.home=Path(self.tmp.name);self.db=SessionDB(self.home/"state.db");self.addCleanup(self.db.close)
  self.db.create_session("old","cli",system_prompt="旧终端查询规则",model="test")
  self.db.append_message("old","user","我们学到哪了？")
  self.db.append_message("old","assistant","停在输入缺失的审核问题。")
 def test_refresh_preserves_messages_and_progress_and_unrelated_prompts(self):
  before=self.db.get_messages("old")
  self.db.create_session("current","cli",system_prompt="已使用solomon_learning_mode",model="test")
  self.db.create_session("other","cli",system_prompt="另一个旧会话",model="test")
  progress=self.home/"current.md";progress.write_text("保持原进度")
  result=m.refresh(self.home,["old","current"],self.home/"backup")
  self.assertEqual(result["refreshed"],["old"])
  self.assertEqual(self.db.get_messages("old"),before)
  self.assertIsNone(self.db.get_session("old")["system_prompt"])
  self.assertIn("solomon_learning_mode",self.db.get_session("current")["system_prompt"])
  self.assertEqual(self.db.get_session("other")["system_prompt"],"另一个旧会话")
  self.assertEqual(progress.read_text(),"保持原进度")
  backup=json.loads(next((self.home/"backup").glob("*.json")).read_text())
  self.assertEqual(backup["system_prompt"],"旧终端查询规则")
 def test_preview_does_not_clear_cache(self):
  result=m.refresh(self.home,["old"],self.home/"backup",True)
  self.assertEqual(result["state"],"preview")
  self.assertEqual(self.db.get_session("old")["system_prompt"],"旧终端查询规则")
  self.assertFalse((self.home/"backup").exists())
 def test_busy_profile_is_not_modified(self):
  with sqlite3.connect(self.home/"state.db") as db:
   db.execute("INSERT INTO session_turn_leases VALUES(?,?,?,?)",("old","holder",time.time(),time.time()+120))
  with self.assertRaises(RuntimeError):m.refresh(self.home,["old"],self.home/"backup")
  self.assertEqual(self.db.get_session("old")["system_prompt"],"旧终端查询规则")
if __name__=="__main__":unittest.main()
