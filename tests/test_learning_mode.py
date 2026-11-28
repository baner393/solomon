import sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"src/solomon/pipeline"))
from learning_progress import ProgressStore
from learning_mode import LearningMode

def checkpoint():
 return {"goal":"学习可控Agent工作流","point":"冲突数据处理","discussed":["冲突值保留来源并转人工审核"],"verified":[],"gaps":["需明确阻止发布的门槛"],"pending":"冲突信息如何阻止上架？","next":"回答审核规则"}
def evidence(sources=True):
 return {"state":"completed","exit_code":0,"output":"记录冲突值及来源，不自动发布。","sources":[{"id":"main:concepts/a.md","scope":"main","path":"concepts/a.md","title":"流程审核","relation":"direct","reason":"流程审核规则直接支持本知识点","limitations":""}] if sources else []}

class ModeTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
  self.store=ProgressStore(self.tmp.name);self.engine=LearningMode(self.store)
 def start(self,user="把冲突值标待审核，交给人工确认",session="s",turn="t"):
  self.engine.begin(session,turn,user,"start")
  self.engine.start(session,turn,"运营","学习可控Agent工作流","冲突数据处理")
 def prepare(self,result=None,session="s",turn="t",point="冲突数据处理",activity="evaluate"):
  request=self.engine.evidence_request(session,turn,point,activity)
  return self.engine.prepare(session,turn,request,result or evidence())
 def test_unknown_topic_asks_for_goal_without_inventing_teaching(self):
  self.engine.begin("s","t","学习模式","start")
  result=self.engine.final("s","t")
  self.assertIn("你想学习哪个主题",result["response"])
  self.assertFalse(result["saved"])
 def test_missing_evidence_blocks_teaching_and_save_claim(self):
  self.start()
  with self.assertRaises(ValueError):self.engine.commit("s","t",checkpoint(),"你答对了")
  final=self.engine.final("s","t")
  self.assertFalse(final["saved"]);self.assertNotIn("你答对了",final["response"])
  self.assertEqual(self.store.read("运营")["state"],"not_found")
 def test_query_failure_is_not_treated_as_no_hit(self):
  self.start()
  with self.assertRaises(ValueError):self.prepare({"state":"failed","error":"connection failed","sources":[]})
  with self.assertRaises(ValueError):self.engine.commit("s","t",checkpoint(),"随意教学")
 def test_empty_success_allows_labeled_general_teaching(self):
  self.start();self.prepare(evidence(False));self.engine.commit("s","t",checkpoint(),"可以先标待审核")
  result=self.engine.final("s","t")
  self.assertTrue(result["saved"]);self.assertIn("通用知识补充",result["response"]);self.assertEqual(result["sources"],[])
 def test_commit_persists_snapshot_before_releasing_response(self):
  self.start();self.prepare();self.engine.commit("s","t",checkpoint(),"你考虑了审核门槛。为什么不能直接发布？")
  self.assertTrue(self.store.read("运营")["snapshot"])
  self.assertEqual(self.engine.final("s","t")["sources"][0]["title"],"流程审核")
  self.assertEqual(LearningMode(self.store).status("s")["mode"],"active")
 def test_save_failure_never_releases_claimed_saved_reply(self):
  self.start();self.prepare()
  with patch.object(self.store,"save",side_effect=OSError("disk full")):
   with self.assertRaises(OSError):self.engine.commit("s","t",checkpoint(),"已保存，你已掌握")
  final=self.engine.final("s","t")
  self.assertFalse(final["saved"]);self.assertNotIn("你已掌握",final["response"])
 def test_same_point_reuses_evidence_but_new_point_and_scope_do_not(self):
  self.start();self.prepare();self.engine.commit("s","t",checkpoint(),"下一问")
  self.engine.begin("s","t2","继续回答")
  self.assertIsNotNone(self.engine.evidence_request("s","t2","冲突数据处理","correct")["cached"])
  self.assertIsNone(self.engine.evidence_request("s","t2","利润计算","explain")["cached"])
  self.assertIsNone(self.engine.evidence_request("s","t2","冲突数据处理","correct","tmp")["cached"])
  self.assertIsNone(self.engine.evidence_request("s","t2","冲突数据处理","correct",refresh=True)["cached"])
 def test_reused_preparation_is_required_each_turn(self):
  self.start();self.prepare();self.engine.commit("s","t",checkpoint(),"第一问")
  self.engine.begin("s","t2","继续")
  with self.assertRaises(ValueError):self.engine.commit("s","t2",checkpoint(),"第二问")
 def test_mode_and_evidence_do_not_leak_between_sessions(self):
  self.start();self.prepare()
  self.assertIsNone(self.engine.begin("other","u","普通闲聊"))
  self.assertEqual(self.engine.status("other")["mode"],"off")
  self.start(session="other",turn="u")
  self.assertIsNone(self.engine.evidence_request("other","u","冲突数据处理","explain")["cached"])
 def test_pause_saves_and_resume_restores_in_new_session(self):
  self.start();self.prepare();self.engine.commit("s","t",checkpoint(),"第一问")
  self.engine.begin("s","t2","暂停","pause")
  self.engine.commit("s","t2",checkpoint(),finish="paused")
  self.assertEqual(self.engine.status("s")["mode"],"paused")
  self.engine.begin("new","x","恢复学习","resume")
  restored=self.engine.start("new","x","运营",resume=True)
  self.assertIn("冲突信息",restored["snapshot"])
  self.assertEqual(restored["point"],"冲突数据处理")
 def test_exit_requires_save_and_records_closed_mode(self):
  self.start();self.engine.begin("s","end","退出学习模式","stop")
  with self.assertRaises(ValueError):self.engine.commit("s","end",checkpoint(),finish="paused")
  self.engine.commit("s","end",checkpoint(),finish="closed")
  self.assertEqual(self.engine.status("s")["mode"],"closed")
 def test_cannot_promote_discussion_to_mastery_without_real_answer_proof(self):
  self.start();self.prepare();data=checkpoint();data["verified"]=["冲突数据需人工审核"]
  with self.assertRaises(ValueError):self.engine.commit("s","t",data,"答对了")
  with self.assertRaises(ValueError):self.engine.commit("s","t",data,"答对了",verification={"user_answer":"不存在的回答","criterion":"能识别风险","result":"passed"})
  self.engine.commit("s","t",data,"这次回答覆盖了人工审核",verification={"user_answer":"把冲突值标待审核","criterion":"识别冲突并阻止直接发布","result":"passed"})
  self.assertEqual(self.store.read("运营")["data"]["verified"],data["verified"])
 def test_snapshot_point_must_match_prepared_point(self):
  self.start();self.prepare();data=checkpoint();data["point"]="其他知识"
  with self.assertRaises(ValueError):self.engine.commit("s","t",data,"随意切换")
 def test_stale_turn_cannot_commit_or_release_another_turn(self):
  self.start();self.prepare();self.engine.begin("s","new","新回答")
  with self.assertRaises(ValueError):self.engine.commit("s","t",checkpoint(),"旧评价")
  self.assertIn("过期",self.engine.final("s","t")["response"])
 def test_late_nightly_update_is_not_overwritten(self):
  self.start();self.prepare();self.store.save("运营",checkpoint(),"夜间补记")
  with self.assertRaises(ValueError):self.engine.commit("s","t",checkpoint(),"旧状态")
 def test_expired_cache_requires_query(self):
  self.start();self.prepare();self.engine.ttl=0
  self.assertIsNone(self.engine.evidence_request("s","t","冲突数据处理","explain")["cached"])
 def test_read_only_status_cannot_release_arbitrary_teaching(self):
  self.start();self.engine.report("s","t")
  self.assertIn("学习模式：active",self.engine.final("s","t")["response"])
  self.assertFalse(self.engine.final("s","t")["saved"])
 def test_committed_turn_cannot_be_reopened_or_falsely_paused(self):
  self.start();self.prepare();self.engine.commit("s","t",checkpoint(),"原始已保存回复")
  with self.assertRaises(ValueError):self.engine.evidence_request("s","t","新知识","explain")
  with self.assertRaises(ValueError):self.engine.start("s","t","新路线","新目标","新知识")
  with self.assertRaises(ValueError):self.engine.commit("s","t",checkpoint(),finish="paused")
  self.assertEqual(self.engine.status("s")["mode"],"active")
  self.assertEqual(self.engine.final("s","t")["response"],"原始已保存回复")
 def test_failed_new_preparation_revokes_old_evidence_for_turn(self):
  self.start();self.prepare()
  request=self.engine.evidence_request("s","t","利润计算","explain")
  with self.assertRaises(ValueError):self.engine.prepare("s","t",request,{"state":"failed"})
  with self.assertRaises(ValueError):self.engine.commit("s","t",checkpoint(),"把旧依据当新依据")
 def test_late_evidence_result_cannot_replace_newer_request(self):
  self.start()
  old=self.engine.evidence_request("s","t","旧知识","explain")
  new=self.engine.evidence_request("s","t","新知识","explain")
  with self.assertRaises(ValueError):self.engine.prepare("s","t",old,evidence())
  self.engine.prepare("s","t",new,evidence())
  self.assertEqual(self.engine.status("s")["point"],"新知识")
 def test_retry_commit_does_not_duplicate_history(self):
  self.start();self.prepare();self.engine.commit("s","t",checkpoint(),"问题")
  self.assertTrue(self.engine.commit("s","t",checkpoint(),"另一个文字")["duplicate"])
  self.assertEqual(len(self.store.history("运营")),1)


 def test_legacy_untyped_evidence_is_not_silently_treated_as_direct(self):
  self.start();old=evidence();old["sources"][0].pop("relation")
  result=self.prepare(old)
  self.assertEqual(result["basis"],"unclassified")
  self.assertIsNone(self.engine.evidence_request("s","t","冲突数据处理","evaluate")["cached"])
 def test_transfer_keeps_explanation_and_can_be_committed(self):
  self.start();item=evidence();item["sources"][0].update(relation="transfer",reason="借鉴其他领域的证据核验",limitations="不能代替当前平台规则")
  result=self.prepare(item);self.assertEqual(result["basis"],"transfer")
  self.engine.commit("s","t",checkpoint(),"将方法迁移为待审核闸门。")
  source=self.engine.final("s","t")["sources"][0]
  self.assertEqual(source["relation"],"transfer")
  self.assertIn("不能代替",source["limitations"])
 def test_changed_learning_goal_invalidates_domain_evidence_cache(self):
  self.start();self.prepare();data=checkpoint();data["goal"]="另一个平台的运营与Agent工作流"
  self.engine.commit("s","t",data,"先保存新目标，下轮重查资料。")
  self.engine.begin("s","next","继续学习")
  request=self.engine.evidence_request("s","next","冲突数据处理","evaluate")
  self.assertIn("另一个平台",request["context"])
  self.assertIsNone(request["cached"])
 def test_cache_from_unclassified_protocol_is_not_reused(self):
  import hashlib,json,time
  self.start()
  key=hashlib.sha256(json.dumps(["s","运营","冲突数据处理","all"],ensure_ascii=False).encode()).hexdigest()
  with self.store.connect() as db:
   db.execute("INSERT INTO learning_evidence VALUES(?,?,?)",(key,json.dumps(evidence()),time.time()))
  self.assertIsNone(self.engine.evidence_request("s","t","冲突数据处理","evaluate")["cached"])

if __name__=="__main__":unittest.main()
