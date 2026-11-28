import sys,tempfile,json,unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"src/solomon/query"))
from query_sources import evidence_pages,validated_sources,decode_answer,evidence_key
class SourceTests(unittest.TestCase):
 def test_only_selected_real_sources_are_returned(self):
  pages=[{"id":"main:a.md","title":"真实标题","scope":"main","path":"a.md","body":"正文"},{"id":"tmp:b.md","title":"未使用","scope":"tmp","path":"b.md","body":"其他"}]
  result=decode_answer(json.dumps({"answer":"答案","used_source_ids":["main:a.md","invented","main:a.md"]}),pages)
  self.assertEqual([s["title"] for s in result["sources"]],["真实标题"])
 def test_empty_used_ids_remain_empty(self):
  self.assertEqual(validated_sources([],[]),[])
 def test_bad_payload_fails(self):
  for raw in ["not json",json.dumps({"answer":"x"}),json.dumps({"answer":"","used_source_ids":[]})]:
   with self.assertRaises(ValueError):decode_answer(raw,[])
 def test_evidence_must_exist_and_stay_inside_root(self):
  with tempfile.TemporaryDirectory() as temp:
   root=Path(temp)/"kb";root.mkdir();(root/"a.md").write_text("actual");(Path(temp)/"outside.md").write_text("secret")
   hits=[("a.md","concept","A","",0,"main"),("missing.md","concept","M","",0,"main"),("../outside.md","concept","O","",0,"main")]
   pages=evidence_pages(hits,lambda *a:"actual",{"main":str(root)})
   self.assertEqual([p["title"] for p in pages],["A"])
 def test_budget_excludes_pages_not_shown_to_model(self):
  with tempfile.TemporaryDirectory() as temp:
   root=Path(temp);(root/"a").touch();(root/"b").touch()
   hits=[(p,"concept",p,"",0,"main") for p in ["a","b"]]
   pages=evidence_pages(hits,lambda *a:"x"*15000,{"main":temp})
   self.assertEqual(len(pages),1)
 def test_cache_key_changes_with_evidence(self):
  self.assertNotEqual(evidence_key("q",[{"body":"old"}]),evidence_key("q",[{"body":"new"}]))
 def test_structured_cache_keeps_sources_and_does_not_recall_model(self):
  import query_kb as q
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);(root/"a.md").write_text("cost evidence")
   hits=[("a.md","concept","真实标题","",0,"tmp")]
   store={} 
   with patch.object(q,"TEMP_ROOT",tmp),patch.object(q,"_cache_get",side_effect=lambda key,scope:store.get(key)),patch.object(q,"_cache_put",side_effect=lambda key,value,scope:store.update({key:value})),patch.object(q,"_collect_page_images",return_value=[]),patch.object(q,"llm_chat",return_value=json.dumps({"answer":"cost answer","used_source_ids":["tmp:a.md"],"source_usage":[{"id":"tmp:a.md","relation":"direct","reason":"cost evidence","limitations":""}]})) as model:
    first=q.answer_structured("cost",hits,"tmp");second=q.answer_structured("cost",hits,"tmp")
   self.assertEqual(first["sources"],second["sources"]);self.assertTrue(second["cached"]);self.assertEqual(model.call_count,1)


 def test_no_readable_hits_do_not_call_model_or_publish_sources(self):
  import query_kb as q
  with patch.object(q,"llm_chat") as model:
   answer=q.answer_structured("unanswerable",[],"tmp")
  self.assertEqual(answer["sources"],[]);model.assert_not_called()


if __name__=="__main__":unittest.main()