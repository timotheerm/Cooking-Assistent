"""Check playback order, cancellation and reset using silent WAV buffers."""

import io
import os
import sys
import threading
import wave
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app


class SilentVoice:
    status = "Ready"

    def __init__(self):
        self.calls = []
        self.started = threading.Event()
        self.release = threading.Event()

    def speak(self, text):
        self.calls.append(text)
        if text == "Wait for me.":
            self.started.set()
            self.release.wait(5)
        out = io.BytesIO()
        with wave.open(out, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(16000)
            w.writeframes(bytes(3200))
        return out.getvalue()


def exercise(page, url, voice):
    errors = []
    page.on("pageerror", lambda x: errors.append(str(x)))
    page.goto(url)
    page.wait_for_selector("#mic:enabled")
    page.click("#stop")
    # Capture start events without sampling a microphone or audible signal.
    page.evaluate("""() => {
      window.startCount=0
      const start=AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start=function(...args){
        startCount++
        return start.apply(this,args)
      }
    }""")

    def drain():
        for _ in range(200):
            if page.evaluate("!speaking"):
                return
            page.wait_for_timeout(25)
        raise AssertionError("Playback queue did not drain")

    for _ in range(2):
        page.click("#read")
        drain()
    assert len(voice.calls) == 3, voice.calls
    assert voice.calls[0].startswith("Heat the oven") and voice.calls[-1].endswith(
        "1.2 kg potatoes."
    )
    assert page.evaluate("startCount") == 6
    page.evaluate('say("Wait for me. This sentence must never play.")')
    assert voice.started.wait(2)
    page.keyboard.press("Escape")
    voice.release.set()
    page.click("#read")
    drain()
    assert page.evaluate("startCount") == 9
    assert len(voice.calls) == 4, voice.calls
    page.click("#sound")
    page.click("#read")
    assert page.evaluate("!speaking && startCount===9")
    page.click("#sound")
    page.once("dialog", lambda d: d.accept())
    page.click("#reset")
    assert page.evaluate("guideBytes===0 && guideAudio.size===0")
    page.click("#read")
    drain()
    assert len(voice.calls) == 7
    # A model answer must never be placed in the recipe cache.
    page.evaluate('speakPart("An AI answer.", generation, null)')
    drain()
    assert not page.evaluate('guideAudio.has("An AI answer.")')
    assert not errors, errors
    print("PASS: spoken order, decimals, cached recipe, Stop, mute and Reset")


def main():
    with (
        app.ThreadingHTTPServer((app.LOCAL, 0), app.Kitchen) as server,
        sync_playwright() as pw,
    ):
        server.solo = False
        server.model_status = ""
        server.speech = SilentVoice()
        server.link = None
        threading.Thread(target=server.serve_forever, daemon=True).start()
        b = pw.chromium.launch(executable_path=os.getenv("MISE_CHROME"))
        try:
            exercise(
                b.new_page(), f"http://{app.LOCAL}:{server.server_port}/", server.speech
            )
        finally:
            server.speech.release.set()
            b.close()
            server.shutdown()


if __name__ == "__main__":
    main()
