import os,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"src/solomon/pipeline"))
import hermes_codex_worker as worker
class RuntimePathTests(unittest.TestCase):
 def test_custom_hermes_root_is_used_for_inference(self):
  with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{"HERMES_HOME":tmp},clear=True):
   self.assertEqual(worker.inference_home(),Path(tmp)/"profiles/solomon")
 def test_active_profile_does_not_double_append_profiles(self):
  with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{"HERMES_HOME":str(Path(tmp)/"profiles/coordinator")},clear=True):
   self.assertEqual(worker.inference_home(),Path(tmp)/"profiles/solomon")
 def test_explicit_inference_profile_is_independent_of_progress_test_home(self):
  with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{"SOLOMON_PROFILE_HOME":"/isolated/progress","SOLOMON_LLM_PROFILE_HOME":str(Path(tmp)/"custom")},clear=True):
   self.assertEqual(worker.inference_home(),Path(tmp)/"custom")
if __name__=="__main__":unittest.main()
