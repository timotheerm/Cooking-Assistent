"""Optional Chromium time-to-first-audio benchmark with real local Piper."""

import os
import statistics
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app
from chef import Speech

CASES = (
    "Read the current step",
    "Ingredients for the gratin",
    "How do I fix a split butter sauce?",
    "Ingredients for duck",
    "Ingredients for beurre blanc",
    "What temperature for gratin?",
)


def measure(page, url):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    page.wait_for_selector("#mic:enabled")
    page.click("#stop")
    for run in range(3):
        values = []
        for text in CASES:
            page.fill("#ask", text)
            page.press("#ask", "Enter")
            page.locator("#perf", has_text="First audio").wait_for()
            stats = page.evaluate("measurement")
            assert stats["kind"] == "Local command", stats
            values.append(round(1000 * float(stats["voice"].rstrip("s"))))
            page.click("#stop")
            page.wait_for_timeout(500)
        label = "First pass" if not run else f"Repeat {run}"
        print(label, values, "median", statistics.median(values), "ms")
    assert not errors, errors


def main():
    voice = Speech()
    voice.load()
    if voice.status != "Ready":
        raise RuntimeError(voice.status)
    with (
        app.ThreadingHTTPServer((app.LOCAL, 0), app.Kitchen) as server,
        sync_playwright() as pw,
    ):
        server.solo = False
        server.model_status = ""
        server.speech = voice
        server.link = None
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv("MISE_CHROME"),
            args=["--autoplay-policy=no-user-gesture-required"],
        )
        try:
            measure(browser.new_page(), f"http://{app.LOCAL}:{server.server_port}/")
        finally:
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    main()
