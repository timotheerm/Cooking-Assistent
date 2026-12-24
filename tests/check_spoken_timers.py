"""Real local speech round-trip with the desktop down. Synthetic input only."""

import base64
import os
import statistics
import sys
import threading
from pathlib import Path

import numpy as np
from check_speech import noise
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app


class Unreachable:
    ip = "127.0.0.1"

    def call(self, op, data=None):
        raise ConnectionError("desktop offline")


def measure(page, server):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"http://{app.LOCAL}:{server.server_port}/")
    page.wait_for_selector("#mic:enabled")
    page.click("#stop")
    rng = np.random.default_rng(42)
    times = []
    clips = [
        server.speech.speak(phrase)
        for phrase in (
            "Set a three minute timer for carrots",
            "Check the carrots timer",
            "Add one minute to the carrots timer",
            "Cancel the carrots timer",
        )
    ]
    for noisy in (False, True):
        for i, clip in enumerate(clips):
            if noisy:
                clip = noise(clip, rng)
            page.evaluate(
                """async b64 => {
                const bytes=Uint8Array.from(atob(b64), c=>c.charCodeAt(0))
                await recognise(new Blob([bytes],{type:"audio/wav"}),micEpoch)
            }""",
                base64.b64encode(clip).decode(),
            )
            print(
                "Noisy" if noisy else "Clean",
                page.locator("#messages p").nth(-2).inner_text(),
                page.locator("#messages p").last.inner_text(),
            )
            assert page.evaluate(
                "!modelOnline && measurement?.kind==='Local command' && !!measurement.stt"
            )
            if i == 0:
                assert page.evaluate(
                    "state.timers.length===1 && state.timers[0].name==='carrots' && remaining(state.timers[0])===180"
                )
                end = page.evaluate("state.timers[0].end")
            elif i < 3:
                assert "left" in page.locator("#messages p").last.inner_text()
                assert page.evaluate("state.timers[0].end") == end + (
                    60000 if i == 2 else 0
                )
            else:
                assert page.evaluate("!state.timers.length")
            page.locator("#perf", has_text="First audio").wait_for()
            print(page.inner_text("#perf"))
            times.append(float(page.evaluate("measurement.voice")[:-1]))
            page.click("#stop")
            page.wait_for_timeout(500)
    assert not errors, errors
    print("Median clip submission to first audio", statistics.median(times), "s")


if __name__ == "__main__":
    with (
        app.ThreadingHTTPServer((app.LOCAL, 0), app.Kitchen) as server,
        sync_playwright() as pw,
    ):
        server.solo = False
        server.model_status = ""
        server.link = Unreachable()
        server.speech = app.Speech()
        server.speech.load()
        if server.speech.status != "Ready":
            raise RuntimeError(server.speech.status)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv("MISE_CHROME"),
            args=[
                "--use-fake-device-for-media-stream",
                "--autoplay-policy=no-user-gesture-required",
            ],
        )
        try:
            measure(browser.new_page(), server)
        finally:
            browser.close()
            server.shutdown()
