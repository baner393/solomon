import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import sys
import time
import tempfile
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"src/solomon/pipeline"))
import learning_progress as lp
import roadmap_sync as sync

def checkpoint():
    return {"goal":"跨境运营与Agent工作流面试","discussed":["先人工跑通，再自动化重复环节"],"verified":[],"gaps":["需补输入输出和异常分流"],"pending":"第一个Agent接收什么、产出什么、何时转人工？","next":"回答当前追问"}

class LearningTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.home=Path(self.tmp.name);self.store=lp.ProgressStore(self.home)
    def db(self):
        c=sqlite3.connect(self.home/"state.db");c.execute("CREATE TABLE messages(id INTEGER PRIMARY KEY,role TEXT,content TEXT,session_id TEXT DEFAULT 's',timestamp REAL DEFAULT 0)")
        c.executemany("INSERT INTO messages(role,content) VALUES(?,?)",[("user","学习SKU"),("assistant","已讨论变体")]);c.execute("UPDATE messages SET timestamp=?",(time.time()+10,));c.commit();c.close();self.store.watch("s")
    def test_compact_snapshot_and_separate_history(self):
        a=self.store.save("运营",checkpoint(),"完成前置筛选","one","s")
        data=checkpoint();data["pending"]="新的追问"
        self.store.save("运营",data,"进入自动化设计","two","s")
        text=Path(a["path"]).read_text()
        self.assertLessEqual(len(text),1200);self.assertIn("新的追问",text)
        self.assertNotIn("完成前置筛选",text)
        self.assertEqual(len(self.store.history("运营")),2)
        self.assertNotIn("checkpoint",self.store.history("运营")[0])
        self.assertIn("checkpoint",self.store.history("运营",detail=True)[0])
        self.assertEqual(self.store.active("s")["route"],"运营")
        self.assertEqual(self.store.active("other")["state"],"not_found")
    def test_oversize_rejected_without_overwrite(self):
        self.store.save("运营",checkpoint());before=self.store.read("运营")
        data=checkpoint();data["goal"]="字"*121
        with self.assertRaises(ValueError):self.store.save("运营",data)
        self.assertEqual(self.store.read("运营"),before)
    def test_nightly_stale_result_cannot_replace_new_checkpoint(self):
        self.store.save("运营",checkpoint())
        revision=self.store.read("运营")["snapshot"].splitlines()[1]
        old=revision.removeprefix("更新：")
        fresh=checkpoint();fresh["pending"]="即时保存的新问题"
        self.store.save("运营",fresh)
        with self.assertRaises(ValueError):
            self.store.save("运营",checkpoint(),expected_updated=old)
        self.assertIn("即时保存的新问题",self.store.read("运营")["snapshot"])
    def test_forged_path_rejected(self):
        for name in ("../escape","a/b","/root"):
            with self.assertRaises(ValueError):self.store.save(name,checkpoint())
    def test_retry_does_not_duplicate_history(self):
        self.store.save("运营",checkpoint(),"one","turn")
        self.assertTrue(self.store.save("运营",checkpoint(),"one","turn")["duplicate"])
        self.assertEqual(len(self.store.history("运营")),1)
    def test_profile_home_never_double_appends(self):
        with patch.dict(os.environ,{"HERMES_HOME":str(self.home/"profiles/solomon")},clear=True):
            self.assertEqual(lp.profile_home(),self.home/"profiles/solomon")
        with patch.dict(os.environ,{"HERMES_HOME":str(self.home)},clear=True):
            self.assertEqual(lp.profile_home(),self.home/"profiles/solomon")
        with patch.dict(os.environ,{"SOLOMON_HERMES_ROOT":str(self.home)},clear=True):
            self.assertEqual(lp.profile_home(),self.home/"profiles/solomon")
    def test_missing_database_is_failure(self):
        with self.assertRaises(FileNotFoundError):sync.sync(self.home)
    def test_nightly_excludes_untracked_internal_sessions(self):
        self.db()
        with sqlite3.connect(self.home/"state.db") as db:
            db.execute("INSERT INTO messages(role,content,session_id) VALUES(?,?,?)",("user","测试学习资料，不属于真实教学","internal"))
        rows=sync.fetch_messages(self.home/"state.db",0,self.store.watched())
        self.assertEqual([r[0] for r in rows],[1,2])
    def test_nightly_noop_advances_only_processed_messages(self):
        self.db()
        with patch.object(sync,"llm_chat",return_value='{"updates":[]}'):
            result=sync.sync(self.home)
        self.assertEqual(result["messages"],2)
        self.assertEqual((self.home/"memories/.learning_watermark").read_text(),"2")
    def test_bad_model_output_keeps_cursor_and_valid_snapshot(self):
        self.db();self.store.save("运营",checkpoint())
        before=self.store.read("运营")
        with patch.object(sync,"llm_chat",return_value='not json'):
            with self.assertRaises(ValueError):sync.sync(self.home)
        self.assertFalse((self.home/"memories/.learning_watermark").exists())
        self.assertEqual(self.store.read("运营"),before)
    def test_nightly_skips_messages_already_covered_by_immediate_save(self):
        self.db()
        with sqlite3.connect(self.home/"state.db") as db:db.execute("UPDATE messages SET timestamp=0")
        self.store.save("运营",checkpoint(),session="s")
        with patch.object(sync,"llm_chat",side_effect=AssertionError("旧消息不应再交给模型")):
            result=sync.sync(self.home)
        self.assertEqual(result["messages"],0)
    def test_nightly_preserves_point_and_cannot_invent_verified_mastery(self):
        self.db();old=checkpoint();old["point"]="输入缺失处理"
        self.store.save("运营",old)
        proposed=checkpoint();proposed["verified"]=["未经验证的掌握"]
        with patch.object(sync,"llm_chat",return_value=json.dumps({"updates":[{"route":"运营","checkpoint":proposed}]})):
            sync.sync(self.home)
        current=self.store.read("运营")["data"]
        self.assertEqual(current["point"],"输入缺失处理")
        self.assertEqual(current["verified"],[])
    def test_nightly_merges_with_full_compact_state(self):
        self.db();self.store.save("运营",checkpoint())
        data={"updates":[{"route":"运营","checkpoint":checkpoint(),"note":"补记"}]}
        with patch.object(sync,"llm_chat",return_value=json.dumps(data)) as model:
            sync.sync(self.home)
        self.assertIn("先人工跑通",model.call_args.args[1])
        self.assertEqual(len(self.store.history("运营")),2)
    def test_dry_run_does_not_write_cursor_or_checkpoint(self):
        self.db()
        data={"updates":[{"route":"运营","checkpoint":checkpoint()}]}
        with patch.object(sync,"llm_chat",return_value=json.dumps(data)):
            self.assertEqual(sync.sync(self.home,True)["state"],"preview")
        self.assertEqual(self.store.list(),[])
        self.assertFalse((self.home/"memories/.learning_watermark").exists())
    def test_digest_budget_keeps_unprocessed_rows_for_next_run(self):
        self.db()
        with patch.object(sync,"MAX_DIGEST",7):
            rows=sync.fetch_messages(self.home/"state.db",0)
        self.assertEqual([r[0] for r in rows],[1])

if __name__=="__main__":unittest.main()
