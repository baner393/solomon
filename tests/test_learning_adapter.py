"""Run with Hermes Python; the protocol's stdlib tests run without Hermes."""
import asyncio,importlib.util,json,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
try:
 import gateway.run_inbound
except ImportError:
 raise unittest.SkipTest("Hermes runtime not installed; run this adapter suite with Hermes Python")
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/"src/solomon/pipeline"))
from learning_progress import ProgressStore
from learning_mode import LearningMode
spec=importlib.util.spec_from_file_location("mode_adapter",root/"profiles/plugins/solomon-tools/__init__.py")
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)

def checkpoint():
 return {"goal":"掌握输入输出设计","point":"输入缺失","discussed":["缺字段先标待审核"],"verified":[],"gaps":["补充审核规则"],"pending":"何时转人工？","next":"回答异常分流"}
class AdapterTests(unittest.TestCase):
 def setUp(self):
  for name in ("_MODE_TURNS","_MODE_INPUTS","_LEARNING_TURNS","_SOURCE_TURNS","_SOURCE_PAGES","_PENDING_RECEIPTS"):
   getattr(p,name).clear()
  self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
  self.store=ProgressStore(Path(self.tmp.name)/"profile");self.engine=LearningMode(self.store)
  self.calls=0
  async def query(*a,**kw):
   self.calls+=1
   return {"state":"completed","exit_code":0,"error":"","output":json.dumps({"answer":"缺字段时标待审核并补充证据。","sources":[{"id":"tmp:a.md","path":"a.md","scope":"tmp","title":"输入审核","relation":"direct","reason":"输入缺失的审核流程","limitations":""}]})}
  for target,value in [("learning_store",lambda:self.store),("learning_engine",lambda:self.engine),("run_command",query),("get_session_env",lambda key:"s"),("RECEIPTS",Path(self.tmp.name)/"receipts")]:
   patcher=patch.object(p,target,value);patcher.start();self.addCleanup(patcher.stop)
  env=patch.dict(p.os.environ,{"SOLOMON_LEARNING_HOOKS":"1"});env.start();self.addCleanup(env.stop)
 def begin(self,turn="t",message="学习模式：输入审核"):
  self.turn=turn;p.begin_source_turn(session_id="s",turn_id=turn)
  p.prepare_learning_turn(session_id="s",turn_id=turn,user_message=message)
 def call(self,**args):
  result=asyncio.run(p.handle("learning_mode",args))
  p.record_tool_receipt(tool_name="solomon_learning_mode",args=args,result=result,session_id="s",turn_id=self.turn,status="ok")
  return json.loads(result)
 def start(self):
  self.begin();self.call(action="start",route="输入输出",goal="掌握输入输出设计",point="输入缺失")
 def test_real_adapter_releases_only_committed_reply_and_real_sources(self):
  self.start();self.call(action="prepare",point="输入缺失",activity="explain",scope="tmp")
  self.call(action="commit",checkpoint=checkpoint(),response="为什么缺字段时要转人工？",note="明确本轮问题")
  text=p.append_tool_receipts(response_text="模型额外编造的教学",session_id="s")
  self.assertIn("为什么缺字段时要转人工",text);self.assertNotIn("额外编造",text)
  self.assertIn("《输入审核》〔临时区〕",text)
  self.assertTrue((self.store.directory/"输入输出.md").exists())
 def test_skip_query_and_save_is_blocked_at_output_boundary(self):
  self.start();text=p.append_tool_receipts(response_text="已保存，你完全掌握了",session_id="s")
  self.assertNotIn("完全掌握",text);self.assertIn("尚未确认保存",text)
  self.assertNotIn("知识库来源",text)
 def test_same_point_prepare_reuses_query_and_repeats_valid_source_footer(self):
  self.start();self.call(action="prepare",point="输入缺失",activity="explain",scope="tmp")
  self.call(action="commit",checkpoint=checkpoint(),response="第一问")
  p.append_tool_receipts(response_text="first",session_id="s")
  self.begin("t2","我的回答是标待审核")
  result=self.call(action="prepare",point="输入缺失",activity="evaluate",scope="tmp")
  self.assertTrue(result["reused"]);self.assertEqual(self.calls,1)
  self.call(action="commit",checkpoint=checkpoint(),response="这包含了审核分流，再想想缺失值如何补齐？")
  self.assertIn("《输入审核》",p.append_tool_receipts(response_text="second",session_id="s"))
 def test_explicit_pause_saves_without_teaching_query(self):
  self.start();self.begin("pause","暂停学习")
  self.call(action="pause",checkpoint=checkpoint(),note="暂停当前追问")
  text=p.append_tool_receipts(response_text="未经检查的复盘",session_id="s")
  self.assertIn("学习已暂停，当前进度已保存",text);self.assertNotIn("未经检查",text)
 def test_legacy_save_cannot_bypass_active_mode_checks(self):
  self.start()
  with self.assertRaises(ValueError):
   asyncio.run(p.handle("learning_progress",{"operation":"save","route":"输入输出","checkpoint":checkpoint()}))
  self.assertEqual(self.store.read("输入输出")["state"],"not_found")
 def test_ordinary_chat_is_unchanged(self):
  self.begin(message="你好")
  self.assertIsNone(p.append_tool_receipts(response_text="你好",session_id="s"))
 def test_guard_failure_cannot_release_unchecked_teaching(self):
  self.start()
  with patch.object(p,"learning_engine",side_effect=OSError("bad db")):
   text=p.append_tool_receipts(response_text="未经检查的教学",session_id="s")
  self.assertNotIn("未经检查",text);self.assertIn("检查失败",text)


 def test_transfer_source_is_labeled_with_its_use_and_limits(self):
  async def query(*a,**kw):
   return {"state":"completed","exit_code":0,"output":json.dumps({"answer":"可借鉴来源核验的方法。","sources":[{"id":"main:paper","scope":"main","path":"paper","title":"研究方法索引","relation":"transfer","reason":"将研究资料的来源核验迁移到商品字段","limitations":"不提供当前平台字段和认证规则"}]})}
  with patch.object(p,"run_command",query):
   self.start();result=self.call(action="prepare",point="输入缺失",activity="explain")
  self.assertEqual(result["basis"],"transfer")
  self.call(action="commit",checkpoint=checkpoint(),response="先保留原始来源，再设置审核闸门。")
  text=p.append_tool_receipts(response_text="untrusted",session_id="s")
  self.assertIn("〔跨领域借鉴〕",text)
  self.assertIn("不提供当前平台字段和认证规则",text)
  self.assertIn("跨领域借鉴已读取",text)
  auxiliary=text.split("\n\n***\n\n",1)[1]
  self.assertTrue(all(line.startswith(">") for line in auxiliary.splitlines()))

if __name__=="__main__":unittest.main()
