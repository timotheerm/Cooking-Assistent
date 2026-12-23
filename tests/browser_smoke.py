"""Optional Chromium integration smoke test with synthetic devices and no model downloads.

Run from the root with 'python tests/browser_smoke.py' after installing
Playwright and Chromium. Set MISE_CHROME to use an existing Chrome executable.
"""

import base64
import importlib
import os
import sys
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
app = importlib.import_module("app")


class Stub:
    ip = "127.0.0.1"
    status = "Ready"

    @staticmethod
    def stream(data):
        result = Stub.call("ask", data)
        yield {"delta": result["text"]}
        yield {"done": True, "model_ms": 11, "tokens_s": 50}

    @staticmethod
    def call(op, payload=None):
        if op == "ping":
            return {"ok": True}
        image = payload["image"]
        assert image.startswith("data:image/jpeg;base64,")
        assert base64.b64decode(image.split(",", 1)[1]).startswith(b"\xff\xd8")
        return {"text": "Frame received.", "model_ms": 11, "tokens_s": 50}


def test_ui():
    with (
        ThreadingHTTPServer((app.LOCAL, 0), app.Kitchen) as server,
        sync_playwright() as pw,
    ):
        server.speech = server.link = Stub()
        server.solo = False
        server.model_status = ""
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv("MISE_CHROME"),
            args=[
                "--use-fake-device-for-media-stream",
                "--use-fake-ui-for-media-stream",
            ],
        )
        try:
            page = browser.new_page(viewport={"width": 1366, "height": 768})
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.set_default_timeout(10000)
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            page.click("#sound")
            page.wait_for_selector("#connect.active")
            page.click("#camera")
            page.wait_for_selector("#live.active")
            page.click("#look")
            page.locator("#messages").get_by_text(
                "Frame received.", exact=False
            ).wait_for()
            page.click("#next")
            page.fill("#ask", "Set a timer for 1.5 minutes.")
            page.click("#question button")
            assert page.locator(".clock").count() == 0
            page.fill("#ask", "Set a timer for five minutes.")
            page.click("#question button")
            assert page.locator(".clock").count() == 1
            page.reload()
            assert "2 of 4" in page.text_content("#step")
            assert page.locator(".clock").count() == 1
            page.click("#clocks button")
            page.click("#sound")
            server.link = None
            page.click("#add")
            page.fill("#mins", "0")
            page.fill("#secs", "1")
            page.fill("#label", "Test")
            page.click("#newTimer button")
            page.wait_for_selector(".expired")
            page.click("#clocks button")
            page.set_viewport_size({"width": 390, "height": 844})
            assert page.evaluate("document.body.scrollWidth <= window.innerWidth")
            assert not errors, errors
            print(
                "PASS: preview, JPEG, answer, voice-command parser, persistence, offline alarm, mobile fit"
            )
        finally:
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    test_ui()
