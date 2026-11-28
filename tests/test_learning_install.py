import importlib.util,json,os,shutil,subprocess,sys,tempfile,unittest
from pathlib import Path
root=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("learning_installer",root/"scripts/install-learning-support.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class InstallTests(unittest.TestCase):
 def test_dry_run_does_not_change_files(self):
  with tempfile.TemporaryDirectory() as tmp:
   target=Path(tmp)/"new"
   self.assertEqual(m.install(target,root,True)["state"],"preview")
   self.assertFalse(target.exists())
 def test_repeatable_install_keeps_configuration_and_backups(self):
  with tempfile.TemporaryDirectory() as tmp:
   target=Path(tmp)/"Hermes root's"
   target.mkdir();config=target/"config.yaml";config.write_text("unchanged")
   m.install(target,root)
   previous=target/"infra/plugins/solomon-tools/__init__.py"
   previous.write_text("previous plugin")
   result=m.install(target,root)
   self.assertEqual((Path(result["backup"])/"infra/plugins/solomon-tools/__init__.py").read_text(),"previous plugin")
   self.assertEqual(config.read_text(),"unchanged")
   self.assertFalse((target/"cron/jobs.json").exists())
   for home in (target,target/"profiles/solomon",target/"profiles/coordinator"):
    self.assertTrue((home/"plugins/solomon-tools/plugin.yaml").exists())
 def test_wrapper_handles_spaces_and_missing_db_exits_nonzero(self):
  if not shutil.which("bash"):self.skipTest("Bash wrapper only applies to Linux/WSL")
  with tempfile.TemporaryDirectory() as tmp:
   target=Path(tmp)/"Hermes root's"
   m.install(target,root)
   env=dict(os.environ,PYTHON_BIN=sys.executable,SOLOMON_PROFILE_HOME=str(target/"missing profile"))
   result=subprocess.run(["bash",str(target/"profiles/coordinator/scripts/roadmap_sync.sh")],env=env,capture_output=True,text=True)
   self.assertNotEqual(result.returncode,0)
   self.assertEqual(json.loads(result.stderr)["state"],"failed")
   self.assertIn("会话库不存在",result.stderr)
if __name__=="__main__":unittest.main()
