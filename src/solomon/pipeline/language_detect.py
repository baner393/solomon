"""Detect language from bounded audio samples using a multilingual model."""
import collections
import os
import subprocess
import tempfile
from pathlib import Path


def detect_language(model, audio, duration):
    votes = []
    with tempfile.TemporaryDirectory(prefix='solomon-lang-') as directory:
        for index, offset in enumerate(sorted(set([0, max(0, duration * 0.5 - 10), max(0, duration - 30)]))):
            sample = str(Path(directory) / f'{index}.wav')
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(offset), '-i', audio,
                            '-t', '20', '-ar', '16000', '-ac', '1', sample], check=True, capture_output=True, timeout=120)
            segments, info = model.transcribe(sample, language=None, beam_size=1, vad_filter=True)
            # Consume the short sample so a silent clip is not treated as language evidence.
            speech = ''.join(s.text for s in segments)
            if any(c.isalnum() for c in speech) and info.language_probability >= 0.65:
                votes.append(info.language)
    counts = collections.Counter(votes)
    language = counts.most_common(1)[0][0] if votes and len(counts) == 1 else None
    return language, {'samples': votes, 'certain': language is not None}
