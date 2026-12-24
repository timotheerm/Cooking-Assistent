"""Saved desktop outage, late speech and keyboard alarm tests. No media capture."""

import os
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app


class Fixture:
    ip = "127.0.0.1"
    status = "Ready"
    online = True
    transcript = ""

    def __init__(self):
        self.sent = []
        self.stall = threading.Event()
        self.pending = threading.Event()
        self.release = threading.Event()

    def call(self, op, data=None):
        if not self.online:
            raise ConnectionError
        return {"ok": True}

    def stream(self, data):
        self.sent.append(data["question"])
        yield {"delta": "A partial answer"}
        if data["question"] == "Wait for relay":
            self.stall.wait(8)
        if not self.online:
            raise OSError("network unreachable")
        yield {"delta": " is complete."}
        yield {"done": True}

    def transcribe(self, audio):
        assert audio == b"fixture"
        if self.transcript == "Cancel the timer":
            self.pending.set()
            assert self.release.wait(5)
        return self.transcript


def exercise(p, server, fixture):
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(6000)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_selector("#connect.active")
    p.click("#sound")
    for text, end in [
        ("Use 1.", 0),
        ("Use 1.2 kg", 0),
        ("Use 1 tsp.", 0),
        ("Rub the dish.", 13),
        ("Rub the dish. Start again.", 13),
    ]:
        assert p.evaluate("s => sentenceEnd(s)", text) == end, text

    def until(condition):
        for _ in range(120):
            if p.evaluate(condition):
                return
            p.wait_for_timeout(25)
        raise AssertionError(condition)

    fixture.online = False
    p.evaluate("ask('Describe thyme')")
    assert "interrupted" in p.inner_text("#messages")
    assert not p.evaluate("busy")
    p.evaluate("ask('Describe basil')")
    assert fixture.sent == ["Describe thyme"], fixture.sent

    def voice(text):
        fixture.transcript = text
        p.evaluate("recognise(new Blob(['fixture']),micEpoch)")
        return p.locator("#messages p").last.inner_text()

    assert "started" in voice("Hey Chef, set a 3-minute timer for carrots.")
    deadline = p.evaluate("state.timers[0].end")
    assert "left" in voice("How long is left on the carrots timer?")
    assert "left" in voice("Add 30 seconds to the carrots timer.")
    assert p.evaluate("state.timers[0].end") == deadline + 30000
    assert "left" in voice("Time left on my carrots timer?")
    assert "left" in voice("Check the timer for carrots.")
    for text in [
        "Don't cancel the carrots timer",
        "Cancel all timers",
        "Start a timer for 2.5 minutes",
    ]:
        voice(text)
        assert (
            p.evaluate("state.timers.length===1 && state.timers[0].end")
            == deadline + 30000
        )

    fixture.transcript = "Cancel the timer"
    p.evaluate("() => {window.late = recognise(new Blob(['fixture']),micEpoch)}")
    assert fixture.pending.wait(2)
    p.evaluate("ask('Add a minute to the carrots timer')")
    fixture.release.set()
    p.evaluate("window.late")
    assert (
        p.evaluate("!processing && state.timers.length===1 && state.timers[0].end")
        == deadline + 90000
    )
    assert p.evaluate("!watch && $('watch').disabled")
    p.click("#help")
    p.evaluate("state.timers[0].end=Date.now()-1;tick()")
    alert = p.locator("dialog[open]").get_by_role("alert")
    assert "carrots" in alert.inner_text()
    p.keyboard.press("Escape")
    assert "carrots" in p.inner_text("#overdue")
    p.get_by_role("button", name="Dismiss carrots timer").press("Enter")
    assert p.evaluate("document.activeElement===$('add') && !state.timers.length")
    assert "started" in voice("Start a timer for twenty-five seconds for duck.")
    assert "cleared" in voice("Cancel the timer for duck.")
    assert fixture.sent == ["Describe thyme"], fixture.sent
    fixture.online = True
    p.evaluate("ping()")
    p.wait_for_selector("#connect.active")
    assert fixture.sent == ["Describe thyme"]
    p.evaluate("ask('Describe sage')")
    assert fixture.sent == ["Describe thyme", "Describe sage"]
    assert "is complete" in p.inner_text("#messages")
    p.evaluate("() => {window.stalled=ask('Wait for relay')}")
    until("busy && !!measurement.first")
    fixture.online = False
    p.evaluate("ping()")
    assert p.evaluate("!modelOnline && !busy && !job")
    fixture.stall.set()
    p.evaluate("window.stalled")
    assert "interrupted" in p.locator("#messages p").last.inner_text()
    assert "started" in voice("Set a timer for five minutes")
    assert p.evaluate("state.timers.length===1")
    fixture.online = True
    p.evaluate("ping()")
    p.wait_for_selector("#connect.active")
    fixture.stall.clear()
    p.evaluate("() => {window.stalled=ask('Wait for relay')}")
    until("busy && !!measurement.first")
    p.evaluate("state.timers[0].end=Date.now()-1;tick()")
    assert p.evaluate("!busy && !job && state.timers[0].rang")
    fixture.stall.set()
    p.evaluate("window.stalled")
    assert "Timer finished" in p.locator("#messages p").last.inner_text()
    # Simulate a browser permission dialog returning after the user muted.
    p.evaluate("""() => {
      navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{
        window.permit=()=>resolve({getTracks:()=>[{stop(){window.released=true}}]})
      })
    }""")
    p.click("#mic")
    until("!!window.permit")
    p.evaluate("() => {micOff(); window.permit()}")
    until("window.released && !$('mic').disabled")
    assert p.evaluate("!handsFree && !mic")
    assert not errors, errors
    print(
        "PASS: failed stream, offline voice, late cancel, modal alarm, focus, recovery without replay"
    )


if __name__ == "__main__":
    with (
        app.ThreadingHTTPServer((app.LOCAL, 0), app.Kitchen) as server,
        sync_playwright() as pw,
    ):
        server.link = server.speech = fixture = Fixture()
        server.solo = False
        server.model_status = ""
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv("MISE_CHROME"),
            args=["--use-fake-device-for-media-stream"],
        )
        try:
            exercise(browser.new_page(), server, fixture)
        finally:
            fixture.stall.set()
            fixture.release.set()
            browser.close()
            server.shutdown()
