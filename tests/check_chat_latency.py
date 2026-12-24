"""Measure three real Solo answers, first cold prompt then two with prefix reuse."""

import os
import statistics
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app

QUESTIONS = [
    "What would fresh thyme add to the gratin? Give two very short sentences.",
    "How can I make the gratin creamier?",
    "How should I prepare the garlic?",
]


def measure(page, url):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(120000)
    page.goto(url)
    page.wait_for_selector("#connect.active")
    page.click("#stop")
    results = []
    for question in QUESTIONS:
        page.evaluate("historyLog=[]")
        page.fill("#ask", question)
        page.press("#ask", "Enter")
        page.locator("#perf", has_text="First audio").wait_for()
        page.get_by_role("button", name="Ask", exact=True).wait_for()
        stats = page.evaluate("measurement")
        assert stats["kind"] == "Text" and stats["total"], stats
        print(
            question,
            page.locator("#messages p").last.inner_text(),
            page.inner_text("#perf"),
        )
        results.append(float(stats["voice"].rstrip("s")))
        page.click("#stop")
        page.wait_for_timeout(800)
    assert not errors, errors
    print("Median first audio", statistics.median(results), "s")


def main():
    with (
        app.ThreadingHTTPServer((app.LOCAL, 0), app.Kitchen) as server,
        sync_playwright() as pw,
    ):
        server.solo = True
        server.model_status = "Starting"
        server.speech = app.Speech()
        server.link = None
        stop = threading.Event()
        worker = threading.Thread(target=app.run_local, args=(server, stop, False))
        worker.start()
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            server.speech.load()
            if server.speech.status != "Ready":
                raise RuntimeError(server.speech.status)
            browser = pw.chromium.launch(
                executable_path=os.getenv("MISE_CHROME"),
                args=[
                    "--use-fake-device-for-media-stream",
                    "--autoplay-policy=no-user-gesture-required",
                ],
            )
            try:
                measure(browser.new_page(), f"http://{app.LOCAL}:{server.server_port}/")
            finally:
                browser.close()
        finally:
            stop.set()
            server.shutdown()
            worker.join(10)


if __name__ == "__main__":
    main()
