import argparse
import gc
import os
from pathlib import Path
from transcript_quality import assess, atomic_json, fingerprint, VERSION
from language_detect import detect_language
from transcription_router import engine_order


def load_whisper(device='auto', threads=2):
    from faster_whisper import WhisperModel
    if device == 'auto':
        import ctranslate2
        device = 'cuda' if ctranslate2.get_cuda_device_count() else 'cpu'
    name = os.environ.get('SOLOMON_WHISPER_MODEL', 'small')
    try:
        return WhisperModel(name, device=device, compute_type='int8', cpu_threads=threads)
    except Exception:
        return WhisperModel(name, device='cpu', compute_type='int8', cpu_threads=threads)


def decode(model, audio, lang, chunks, progress, checkpoint=None, key=None):
    import json, wave, math
    cached = {}
    if checkpoint and Path(checkpoint).exists():
        data = json.loads(Path(checkpoint).read_text())
        if data.get("key") == key:
            cached = data.get("parts", {})
    result = []
    for index, (offset, sample) in enumerate(chunks(audio), 1):
        with wave.open(sample, "rb") as wav:
            length = wav.getnframes() / wav.getframerate()
        if str(index) in cached:
            part = cached[str(index)]
        else:
            segments, _ = model.transcribe(sample, language=lang, beam_size=5, vad_filter=True)
            part = []
            for item in segments:
                if not all(map(math.isfinite, (item.start,item.end))):
                    raise ValueError("ASR时间戳非有限数值")
                start = max(0, min(length, item.start))
                end = max(start, min(length, item.end))
                if item.text.strip() and end > start:
                    part.append({"start":round(start+offset,3),"end":round(end+offset,3),"text":item.text.strip()})
            cached[str(index)] = part
            if checkpoint:
                atomic_json(checkpoint,{"key":key,"parts":cached})
        result.extend(part)
        progress(index, len(result))
    return sorted(result,key=lambda x:(x["start"],x["end"]))

def main():
    import transcribe_cli as engines
    parser = argparse.ArgumentParser()
    parser.add_argument('audio'); parser.add_argument('out')
    parser.add_argument('--lang', default='auto')
    parser.add_argument('--engine', default='auto', choices=['auto','sherpa','whisper','batched'])
    parser.add_argument('--device', default='auto', choices=['auto','cpu','cuda'])
    parser.add_argument('--threads', type=int, default=2)
    args = parser.parse_args()
    duration = engines._probe_duration(args.audio)
    record = Path(args.out).with_name('transcription.json')
    attempt = record.with_name('transcription-attempt.json')
    base = {'quality_version':VERSION, 'audio_sha256':fingerprint(args.audio), 'duration':duration,
            'requested_language':args.lang, 'requested_engine':args.engine,
            'model':os.environ.get('SOLOMON_WHISPER_MODEL','small')}
    atomic_json(attempt, {**base,'state':'running'})
    language = None if args.lang == 'auto' else args.lang
    model = None
    try:
        if duration <= 0:
            raise RuntimeError('无法确定音频时长')
        detection = {'explicit':language is not None}
        if language is None:
            model = load_whisper(args.device,args.threads)
            try:
                language,detection = detect_language(model,args.audio,duration)
            except Exception:
                del model; gc.collect()
                model = load_whisper('cpu',args.threads)
                language,detection = detect_language(model,args.audio,duration)
        order = engine_order(language,args.engine)
        print(f'[transcribe] language={language or "mixed/unknown"}; engines={order}',flush=True)
        errors = []
        for engine in order:
            try:
                def progress(i,n):
                    atomic_json(attempt,{**base,'state':'running','language':language,'engine':engine,'chunks':i,'segments':n})
                    print(f'[transcribe] {engine} chunk={i} segments={n}',flush=True)
                if engine == 'sherpa':
                    if model is not None:
                        del model; model=None; gc.collect()
                    recognizer = engines.load_sherpa(num_threads=args.threads)
                    try:
                        segments = engines.sherpa_transcribe(recognizer,args.audio,progress)
                    finally:
                        del recognizer; gc.collect()
                elif engine == 'batched':
                    if model is not None:
                        del model; model=None; gc.collect()
                    batched = engines.load_batched('cuda' if args.device=='auto' else args.device)
                    try:
                        segments = engines.fw_transcribe(batched,args.audio,language,progress)
                    finally:
                        del batched; gc.collect()
                else:
                    if model is None:
                        model=load_whisper(args.device,args.threads)
                    try:
                        segments=decode(model,args.audio,language,engines._iter_chunks,progress, args.out+".chunks.json", base["audio_sha256"]+str(language)+base["model"])
                    except Exception:
                        del model; gc.collect()
                        model=load_whisper('cpu',args.threads)
                        segments=decode(model,args.audio,language,engines._iter_chunks,progress)
                report=assess(segments,duration,language)
                if not report['ok']:
                    atomic_json(str(args.out)+'.rejected.json',{'segments':segments,'quality':report})
                    raise RuntimeError('; '.join(report['errors']))
                atomic_json(args.out,segments)
                atomic_json(record,{**base,'state':'valid','language':language,'detection':detection,'engine':engine,'quality':report})
                atomic_json(attempt,{**base,'state':'completed'})
                print(f'[transcribe] quality accepted: {language}/{engine}, {len(segments)} segments',flush=True)
                return 0
            except Exception as exc:
                errors.append(f'{engine}: {exc}')
                print(errors[-1],flush=True)
        raise RuntimeError(' | '.join(errors))
    except Exception as exc:
        atomic_json(attempt,{**base,'state':'failed','error':str(exc)})
        print(f'[transcribe] FAILED: {exc}',flush=True)
        return 1
