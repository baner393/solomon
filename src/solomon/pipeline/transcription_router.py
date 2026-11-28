"""Engine capability routing. Unknown/mixed languages require multilingual ASR."""
SENSEVOICE_LANGUAGES = frozenset({'zh', 'en', 'ja', 'ko', 'yue'})


def engine_order(language, requested='auto'):
    if requested == 'sherpa':
        if language not in SENSEVOICE_LANGUAGES:
            raise ValueError('SenseVoice不支持该语言或语言尚未确认，请使用auto/whisper')
        return ['sherpa', 'whisper']
    if requested == 'batched':
        return ['batched', 'whisper']
    if requested == 'whisper':
        return ['whisper']
    return ['sherpa', 'whisper'] if language in SENSEVOICE_LANGUAGES else ['whisper']
