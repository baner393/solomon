import json,re,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"src/solomon/pipeline"))
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"src/solomon/query"))
from kb_index import build_match_expr
from query_sources import decode_answer

QUESTION="Ozon 商品资料冲突、字段来源追溯、认证/合规状态不确定时，Agent 与程序如何设置待审核状态、阻止发布并保留证据？请结合知识库中的选品、SKU审核和信息来源建议。"

class RelevanceTests(unittest.TestCase):
 def test_long_learning_query_keeps_platform_and_technical_names(self):
  expr=build_match_expr(QUESTION)
  for term in ("ozon","agent","sku"):self.assertIn(term,expr.lower())
 def test_punctuation_does_not_become_part_of_chinese_search_terms(self):
  terms=re.findall(r'"([^"]+)"',build_match_expr(QUESTION))
  self.assertFalse(any(re.search(r"[、，。/？]",term) for term in terms),terms)
 def test_explicit_cross_domain_use_is_not_lost(self):
  pages=[{"id":"main:a.md","title":"毕业论文参考文献应用索引","scope":"main","path":"a.md","body":"文创设计中应区分来源记录、权利核验和证据边界。"}]
  raw=json.dumps({"answer":"可以借鉴来源记录的方法，但不是Ozon规则。","used_source_ids":["main:a.md"],"source_usage":[{"id":"main:a.md","relation":"transfer","reason":"借鉴来源记录与证据边界的方法","limitations":"不提供Ozon字段、认证或上架规则"}]})
  data=decode_answer(raw,pages)
  self.assertEqual(data["sources"][0].get("relation"),"transfer")

 def test_standalone_query_import_does_not_force_hermes_backend(self):
  import os,subprocess
  env=dict(os.environ);env.pop("INGEST_LLM_BACKEND",None);env["LLM_BASE_URL"]="https://api.example.test/v1"
  root=str(Path(__file__).resolve().parents[1]/"src/solomon/query")
  code="import os,sys;sys.path.insert(0,"+repr(root)+");import query_kb;assert 'INGEST_LLM_BACKEND' not in os.environ"
  subprocess.run([sys.executable,"-c",code],env=env,check=True,capture_output=True)
 def test_unicode_words_are_preserved_when_punctuation_is_removed(self):
  self.assertIn("Озон",build_match_expr("Озон，资料核查"))
 def test_domain_context_prevents_author_name_from_becoming_target_domain(self):
  from query_sources import domain_terms
  self.assertEqual(domain_terms("借鉴Hevner的方法处理Ozon资料", "目标：Ozon跨境运营与Agent工作流"),["Ozon"])
 def test_misclaimed_direct_source_is_downgraded_to_transfer(self):
  pages=[{"id":"main:a.md","title":"文创研究方法","scope":"main","path":"a.md","body":"记录素材来源，区分证据和推断。"}]
  raw=json.dumps({"answer":"借鉴证据核验。","used_source_ids":["main:a.md"],"source_usage":[{"id":"main:a.md","relation":"direct","reason":"借鉴来源核验方法","limitations":""}]})
  data=decode_answer(raw,pages,"Ozon审核","目标Ozon运营")
  self.assertEqual(data["basis"],"transfer")
  self.assertIn("仅作方法迁移",data["sources"][0]["limitations"])
 def test_missing_transfer_explanation_is_not_a_verified_basis(self):
  pages=[{"id":"main:a.md","title":"其他领域","scope":"main","path":"a.md","body":"证据"}]
  raw=json.dumps({"answer":"说明","used_source_ids":["main:a.md"],"source_usage":[{"id":"main:a.md","relation":"transfer"}]})
  self.assertEqual(decode_answer(raw,pages)["basis"],"unclassified")
 def test_mixed_evidence_keeps_both_roles(self):
  pages=[{"id":"main:a","title":"Ozon审核","scope":"main","path":"a","body":"Ozon审核流程"},{"id":"tmp:b","title":"设计研究","scope":"tmp","path":"b","body":"资料核查方法"}]
  raw=json.dumps({"answer":"直接材料与方法借鉴。","used_source_ids":["main:a","tmp:b"],"source_usage":[{"id":"main:a","relation":"direct","reason":"审核流程","limitations":""},{"id":"tmp:b","relation":"transfer","reason":"借鉴资料核查","limitations":"不提供平台字段规则"}]})
  data=decode_answer(raw,pages,"Ozon审核")
  self.assertEqual(data["basis"],"mixed")
  self.assertEqual([s["relation"] for s in data["sources"]],["direct","transfer"])
 def test_domain_recall_prioritizes_platform_material(self):
  import query_kb as q
  from unittest.mock import patch
  paper=("paper","concept","文创研究方法","来源核查",-100)
  docs=[("a","concept","Ozon上架","Ozon审核",-1),("b","concept","Ozon运营","Ozon资料",-0.5)]
  def search(query,**kw):return docs if query=="Ozon" else [paper]
  with patch.object(q,"search",side_effect=search),patch.object(q,"_TMP_KB",""),patch.object(q,"read_page_content",return_value=""):
   hits=q.gather_evidence(QUESTION,top_n=2,context="Ozon运营")
  self.assertEqual(hits[0][0],"a")
  self.assertIn("paper",[h[0] for h in hits])  # broad methodology remains available, not automatically cited
 def test_explicit_transfer_request_retains_a_cross_domain_candidate(self):
  import query_kb as q
  from unittest.mock import patch
  paper=("paper","concept","文创研究方法","来源核查",-100)
  docs=[("a","concept","Ozon上架","Ozon审核",-1),("b","concept","Ozon运营","Ozon资料",-0.5)]
  def search(query,**kw):return docs if query=="Ozon" else [paper]
  with patch.object(q,"search",side_effect=search),patch.object(q,"_TMP_KB",""),patch.object(q,"read_page_content",return_value=""):
   hits=q.gather_evidence("借鉴文创研究方法处理Ozon审核",top_n=2,context="Ozon运营")
  self.assertEqual({h[0] for h in hits},{"a","paper"})

if __name__=="__main__":unittest.main()
