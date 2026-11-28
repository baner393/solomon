"""Shared validation and provenance for platform subtitles and ASR caches."""
from pathlib import Path
import collections
import hashlib
import json
import math
import os
import uuid

VERSION = 1


def assess(segments, duration=0, language=None):
    errors, warnings = [], []
    if not isinstance(segments, list) or not segments:
        return {'ok': False, 'errors': ['字幕为空或格式错误'], 'warnings': []}
    usable, letters, scripts, previous = 0, 0, 0, -1
    texts = []
    for segment in segments:
        try:
            start, end = float(segment['start']), float(segment['end'])
            text = segment['text']
            if not isinstance(text, str) or not all(map(math.isfinite, (start, end))) or start < 0 or end < start or start < previous:
                raise ValueError()
            previous = start
            if duration and end > duration + 2:
                raise ValueError()
            count = sum(c.isalnum() for c in text)
            usable += bool(count)
            letters += count
            scripts += sum('Ѐ' <= c <= 'ԯ' for c in text)
            if count:
                texts.append(text.strip())
        except (KeyError, ValueError, TypeError):
            errors.append('字幕字段或时间戳无效')
            break
    if not usable:
        errors.append('没有有效文字：仅含标点或空白')
    if duration > 120 and letters < 20:
        errors.append('长音频有效文字异常少，无法生成可靠笔记')
    if len(texts) >= 20 and collections.Counter(texts).most_common(1)[0][1] / len(texts) > 0.9:
        errors.append('字幕高度重复，疑似识别异常')
    if language == 'ru' and letters and scripts / letters < 0.3:
        errors.append('俄语音频输出与预期文字脚本不符')
    if duration > 120 and letters < duration * 0.2:
        warnings.append('文字密度偏低，请结合静音比例人工复核')
    return {'ok': not errors, 'errors': errors, 'warnings': warnings, 'segments': len(segments), 'meaningful_segments': usable, 'characters': letters}


def fingerprint(audio):
    digest = hashlib.sha256()
    with open(audio, 'rb') as handle:
        for part in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(part)
    return digest.hexdigest()


def atomic_json(path, data):
    path = Path(path)
    temp = path.with_name('.' + path.name + '.' + uuid.uuid4().hex + '.tmp')
    try:
        temp.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def check_file(path, duration=0):
    path = Path(path)
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
        record_path = path.with_name('transcription.json')
        record = json.loads(record_path.read_text()) if record_path.exists() else None
        language = record.get('language') if record else None
        report = assess(data, duration, language)
        if record:
            if record.get('model') and record['model'] != os.environ.get('SOLOMON_WHISPER_MODEL', 'small'):
                report['ok'] = False; report['errors'].append('模型配置已变化')
            requested = os.environ.get('SOLOMON_ASR_LANGUAGE', 'auto')
            if requested != 'auto' and language != requested:
                report['ok'] = False; report['errors'].append('语言配置已变化')
            audio = path.with_name('audio.wav')
            if record.get('quality_version') != VERSION or record.get('state') != 'valid':
                report['ok'] = False; report['errors'].append('转写验收版本或状态已失效')
            if audio.exists() and record.get('audio_sha256') != fingerprint(audio):
                report['ok'] = False; report['errors'].append('音频已变化，旧字幕不可复用')
        return report
    except (OSError, ValueError, TypeError, AttributeError):
        return {'ok': False, 'errors': ['无法读取有效字幕或处理记录'], 'warnings': []}
