import ast,unittest,pathlib
from unittest.mock import patch
from plugins.web.ddgs import provider as p
class SearchTests(unittest.TestCase):
 def test_transport_retries_once(self):
  with patch.object(p,'_run_ddgs_search_bounded',side_effect=[RuntimeError('ConnectError'),['hit']]) as call,patch.object(p.time,'sleep'):
   self.assertEqual(p._search_with_transient_retry('q',2),['hit']);self.assertEqual(call.call_count,2)
 def test_empty_results_not_retried(self):
  with patch.object(p,'_run_ddgs_search_bounded',side_effect=RuntimeError('No results found')) as call:
   with self.assertRaises(RuntimeError):p._search_with_transient_retry('q',2)
   self.assertEqual(call.call_count,1)
 def test_interrupt_not_retried(self):
  with patch.object(p,'_run_ddgs_search_bounded',side_effect=p._SearchInterrupted()) as call:
   with self.assertRaises(p._SearchInterrupted):p._search_with_transient_retry('q',2)
   self.assertEqual(call.call_count,1)
 def test_second_failure_propagates_for_fallback(self):
  with patch.object(p,'_run_ddgs_search_bounded',side_effect=TimeoutError()) as call,patch.object(p.time,'sleep'):
   with self.assertRaises(TimeoutError):p._search_with_transient_retry('q',2)
   self.assertEqual(call.call_count,2)
class PeekTests(unittest.TestCase):
 def test_domains_and_files(self):
  import re
  import os
  path=pathlib.Path(os.environ.get('SOLOMON_TOOLS_PLUGIN_PATH',str(pathlib.Path.home()/'.hermes/infra/plugins/solomon-tools/__init__.py')))
  if not path.exists():self.skipTest('Set SOLOMON_TOOLS_PLUGIN_PATH to the installed plugin')
  tree=ast.parse(path.read_text());tree.body=[x for x in tree.body if isinstance(x,ast.FunctionDef) and x.name=='validate_peek_input'];ns={'re':re};exec(compile(tree,str(path),'exec'),ns)
  for url in ['https://seller.ozon.com/selleruniversity/','https://douyin.com.evil.example/video/1','/tmp/a.md']:
   with self.assertRaises(ValueError):ns['validate_peek_input'](url)
  for url in ['https://www.douyin.com/video/123','https://www.youtube.com/watch?v=123','Ozon教程视频']:
   ns['validate_peek_input'](url)
class MCPTests(unittest.TestCase):
 def test_standard_and_escaped_sse(self):
  import json
  from plugins.web.keyless_mcp import _parse_mcp_body
  body=json.dumps({'result':{'content':[{'type':'text','text':'你好\nworld'}]}})
  for sep in ['\n',chr(92)+'n']:
   self.assertEqual(_parse_mcp_body('event: message'+sep+'data: '+body+sep+sep),'你好\nworld')
 def test_transport_failure_switches_vendor(self):
  from plugins.web import keyless_mcp as k
  with patch.object(k,'_ring_order',return_value=['exa','parallel']),patch.dict(k._KEYLESS_SEARCHERS,{'exa':lambda *a:{'success':False,'error':'request failed: TLS error'},'parallel':lambda *a:{'success':True,'data':{'web':[]}}}):
   self.assertTrue(k.search_with_failover('exa','q')['success'])
 def test_invalid_query_does_not_switch_vendor(self):
  from plugins.web import keyless_mcp as k
  with patch.object(k,'_ring_order',return_value=['exa','parallel']),patch.dict(k._KEYLESS_SEARCHERS,{'exa':lambda *a:{'success':False,'error':'HTTP 400 invalid query'},'parallel':lambda *a:(_ for _ in ()).throw(AssertionError('should not retry'))}):
   self.assertFalse(k.search_with_failover('exa','q')['success'])

if __name__=='__main__':unittest.main()
