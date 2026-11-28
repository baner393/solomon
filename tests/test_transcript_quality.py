import sys,json,tempfile,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'src/solomon/pipeline'))
from transcript_quality import assess,check_file,atomic_json,fingerprint,VERSION
from transcription_router import engine_order
class QualityTests(unittest.TestCase):
 def test_punctuation_is_failure(self):
  self.assertFalse(assess([{'start':i*30,'end':i*30+.3,'text':'.'} for i in range(129)],3940)['ok'])
 def test_russian_routes_to_whisper(self):
  self.assertEqual(engine_order('ru'),['whisper'])
 def test_unknown_uses_multilingual(self):
  self.assertEqual(engine_order(None),['whisper'])
 def test_sherpa_rejects_russian(self):
  with self.assertRaises(ValueError):engine_order('ru','sherpa')
 def test_supported_has_fallback(self):
  self.assertEqual(engine_order('zh'),['sherpa','whisper'])
 def test_script_mismatch_rejected(self):
  self.assertFalse(assess([{'start':0,'end':1,'text':'这是错误语言'}],10,'ru')['ok'])
 def test_valid_russian(self):
  self.assertTrue(assess([{'start':0,'end':2,'text':'Здравствуйте, сегодня поговорим о торговле.'}],10,'ru')['ok'])
 def test_invalid_timestamps(self):
  self.assertFalse(assess([{'start':3,'end':1,'text':'hello'}])['ok'])
 def test_audio_change_invalidates_cache(self):
  with tempfile.TemporaryDirectory() as tmp:
   d=Path(tmp);audio=d/'audio.wav';audio.write_bytes(b'old');out=d/'subtitles.json';atomic_json(out,[{'start':0,'end':1,'text':'hello'}]);atomic_json(d/'transcription.json',{'quality_version':VERSION,'state':'valid','audio_sha256':fingerprint(audio),'language':'en'})
   self.assertTrue(check_file(out)['ok']);audio.write_bytes(b'new');self.assertFalse(check_file(out)['ok'])
class LanguageTests(unittest.TestCase):
 def test_low_confidence_does_not_force_supported_language(self):
  from unittest.mock import Mock,patch
  from types import SimpleNamespace as S
  from language_detect import detect_language
  m=Mock();m.transcribe.side_effect=lambda *a,**kw:(iter([S(text="speech")]),S(language="ru",language_probability=.3))
  with patch("language_detect.subprocess.run"):
   lang,info=detect_language(m,"audio.wav",300)
  self.assertIsNone(lang)
 def test_mixed_languages_use_multilingual(self):
  from unittest.mock import Mock,patch
  from types import SimpleNamespace as S
  from language_detect import detect_language
  m=Mock();m.transcribe.side_effect=[(iter([S(text="speech")]),S(language=x,language_probability=.99)) for x in ["ru","en","ru"]]
  with patch("language_detect.subprocess.run"):
   lang,info=detect_language(m,"audio.wav",300)
  self.assertIsNone(lang)
 def test_bad_attempt_does_not_replace_existing_output(self):
  from unittest.mock import patch,Mock
  from types import SimpleNamespace as S
  import transcribe_cli,transcription_runner as runner
  with tempfile.TemporaryDirectory() as tmp:
   d=Path(tmp);audio=d/"audio.wav";audio.write_bytes(b"wave");out=d/"subtitles.json";out.write_text("previous-valid-output")
   m=Mock();m.transcribe.return_value=(iter([S(start=0,end=1,text=".")]),None)
   with patch.object(sys,"argv",["transcribe",str(audio),str(out),"--lang","ru"]),patch.object(transcribe_cli,"_probe_duration",return_value=30),patch.object(transcribe_cli,"_iter_chunks",return_value=iter([(0,str(audio))])),patch.object(runner,"load_whisper",return_value=m):
    self.assertEqual(runner.main(),1)
   self.assertEqual(out.read_text(),"previous-valid-output")


 def test_chunk_timestamps_are_bounded_and_checkpoint_is_reused(self):
  import wave
  from unittest.mock import Mock
  from types import SimpleNamespace as S
  from transcription_runner import decode
  with tempfile.TemporaryDirectory() as tmp:
   audio=Path(tmp)/"audio.wav"
   with wave.open(str(audio),"wb") as wav:
    wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(16000);wav.writeframes(b"\0\0"*16000)
   m=Mock();m.transcribe.side_effect=lambda *a,**kw:(iter([S(start=.2,end=1.4,text="Привет")]),None)
   chunks=lambda a:iter([(0,a)])
   checkpoint=str(Path(tmp)/"chunks.json")
   segments=decode(m,str(audio),"ru",chunks,lambda *a:None,checkpoint,"source1")
   self.assertEqual(segments[0]["end"],1.0)
   decode(m,str(audio),"ru",chunks,lambda *a:None,checkpoint,"source1")
   self.assertEqual(m.transcribe.call_count,1)
   decode(m,str(audio),"ru",chunks,lambda *a:None,checkpoint,"source2")
   self.assertEqual(m.transcribe.call_count,2)


class IngestGateTests(unittest.TestCase):
 def test_invalid_cached_subtitles_backup_derivatives_and_never_generate_notes(self):
  import ingest
  from unittest.mock import Mock,patch
  with tempfile.TemporaryDirectory() as tmp:
   work=Path(tmp);video=work/"video.mp4";video.write_bytes(b"0"*(1048576+1))
   subs=work/"subtitles.json";atomic_json(subs,[{"start":0,"end":1,"text":"."}])
   (work/"ru_notes.md").write_text("old wrong notes")
   note_writer=Mock()
   def bad_asr(*args):
    atomic_json(subs,[{"start":0,"end":1,"text":"."}]);return str(subs)
   with patch.multiple(ingest,detect_video_type=lambda _:None,resolve_template=lambda *a:("test",None),has_video_stream=lambda _:True,get_subtitles=bad_asr,llm_generate_notes=note_writer):
    with self.assertRaisesRegex(RuntimeError,"有效字幕"):
     ingest._ingest_video_single("https://www.youtube.com/watch?v=test","ru",str(work),duration=60)
   note_writer.assert_not_called()
   self.assertTrue(video.exists())
   self.assertEqual(len(list(work.glob("transcription-invalid-*/ru_notes.md"))),1)


if __name__=='__main__':unittest.main()
