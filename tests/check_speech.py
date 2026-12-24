"""Optional speech benchmark. Uses synthetic English speech, never a microphone."""

import io
import re
import statistics
import sys
import time
import wave
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from chef import Speech

SAMPLES = [
    ("Set a timer for five minutes", r"timer.*(5|five) minutes"),
    ("Set a timer for forty five seconds", r"timer.*(45|forty.five) seconds"),
    ("How much cream for the gratin?", r"cream.*gratin"),
    ("Switch to duck", r"switch to duck"),
    ("Read the current step", r"read the current step"),
    ("How do I fix a split butter sauce?", r"split butter sauce"),
    ("What should I do next?", r"what (shall|should) i do next"),
    ("Set a timer for ten minutes for carrots", r"timer.*(10|ten) minutes.*carrots"),
    ("Check this", r"check this"),
    ("Say that again", r"say that again"),
    (
        "Add two minutes to the carrots timer",
        r"add (two|2) minutes to the carrots timer",
    ),
    ("Stop listening", r"stop listening"),
]


def wav(samples, rate=16000):
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1)
        w.setframerate(rate)
        w.setsampwidth(2)
        w.writeframes(np.clip(samples, -32767, 32767).astype("<i2").tobytes())
    return b.getvalue()


def noise(audio, rng):
    with wave.open(io.BytesIO(audio), "rb") as w:
        rate = w.getframerate()
        data = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(
            "float32"
        )
        noisy = (
            data
            + rng.normal(0, 320, len(data))
            + np.sin(2 * np.pi * 90 * np.arange(len(data)) / rate) * 460
        )
        return wav(noisy, rate)


def main():
    s = Speech()
    s.load()
    if s.status != "Ready":
        raise RuntimeError(s.status)
    rng = np.random.default_rng(42)
    times = []
    clips = []
    for phrase, pattern in SAMPLES:
        clip = s.speak(phrase)
        clips.extend([(clip, pattern), (noise(clip, rng), pattern)])
    matches = []
    for i, (clip, pattern) in enumerate(clips):
        t = time.perf_counter()
        text = s.transcribe(clip)
        times.append(round(1000 * (time.perf_counter() - t)))
        matches.append(bool(re.search(pattern, text.lower())))
        print(
            "Noisy" if i % 2 else "Clean",
            times[-1],
            "ms",
            "hit" if matches[-1] else "miss",
            text,
        )
    print(
        f"Phrase matches {sum(matches)}/{len(matches)}, median transcription {statistics.median(times)} ms"
    )
    # These are controls for false positives, not a model of real kitchen acoustics.
    for name, data in [
        ("silence", wav(np.zeros(48000))),
        ("steady hum", wav(900 * np.sin(np.arange(48000) * 2 * np.pi * 90 / 16000))),
        ("white noise", wav(rng.normal(0, 650, 48000))),
        ("speech", s.speak("The windows are open and I can hear birds.")),
    ]:
        text = s.transcribe(data)
        print(name, repr(text))
        if "timer" in text.lower() or "switch to" in text.lower():
            raise AssertionError("Unexpected command in control clip")


if __name__ == "__main__":
    main()
