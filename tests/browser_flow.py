"""Two local servers and a real browser. Synthetic camera and speech fixtures only."""

import os
import sys
import tempfile
import threading
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app
from link import LOCAL, Desktop, Link


class Harness:
    status = "Ready"

    def __init__(self):
        self.payloads = []
        self.cancelled = threading.Event()
        self.block = threading.Event()

    def stream(self, data):
        self.payloads.append(data)
        if data.get("watch"):
            yield {"delta": "SILENT"}
        elif data.get("question") == "slow reply":
            yield {"delta": "Checking…"}
            self.block.wait(2)
            yield {"delta": "stale output"}
        else:
            yield {"delta": "Photo" if data.get("image") else "Text"}
            yield {"delta": " answer."}
        yield {"done": True, "model_ms": 25, "tokens_s": 80}

    def cancel(self, job):
        self.cancelled.set()
        self.block.set()

    def transcribe(self, wave_bytes):
        assert wave_bytes[:4] == b"RIFF"
        return "Switch to duck"


def exercise(page, base, fixture, code, store):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base)
    assert page.evaluate('sentenceEnd("Add 1.2 kg and 0.5 litres")') == 0
    assert (
        page.evaluate(
            'sentenceEnd("Keep the pan over a very gentle heat for a few minutes, then add butter.")'
        )
        > 42
    )
    page.click("#sound")
    page.click("#connect")
    page.fill("#code", "LAN    " + code)
    page.click("#pair button")
    page.wait_for_selector("#connect.active", state="attached")
    assert store.read_text() == code
    page.click("#test")
    page.locator("#networkStatus", has_text="Mbps").wait_for()
    page.keyboard.press("Escape")
    page.click("#camera")
    page.wait_for_selector("#live.active")

    def ask(q):
        page.fill("#ask", q)
        page.click("#question button")
        page.get_by_role("button", name="Ask", exact=True).wait_for()
        return page.locator("#messages p").last.inner_text()

    for phrase in (
        "Are my potatoes thin enough?",
        "How thick are the potato slices?",
        "Is this cut too thick?",
    ):
        assert "ruler" in ask(phrase)
    assert "thermometer" in ask("Is this safe to eat?")
    assert "74" in ask("Is my duck still raw inside?")
    assert not fixture.payloads
    assert "Text answer" in ask("How do I peel a potato?")
    assert "Photo answer" in ask("Can you see these potatoes?")
    assert "Photo answer" in ask("How many potatoes are visible?")
    page.click("#settings")
    page.select_option("#frameMode", "manual")
    page.select_option("#listenMode", "button")
    page.keyboard.press("Escape")
    assert "Text answer" in ask("Do these slices look even?")
    page.click("#look")
    page.get_by_role("button", name="Ask", exact=True).wait_for()
    assert fixture.payloads[-1]["image"]
    assert len(fixture.payloads[-1]["history"]) == 6

    page.fill("#ask", "slow reply")
    page.click("#question button")
    page.locator("#messages", has_text="Checking…").wait_for()
    page.keyboard.press("Escape")
    assert fixture.cancelled.wait(3)
    assert "Text answer" in ask("How hot is a simmer?")
    assert "stale output" not in page.inner_text("#messages")

    page.once("dialog", lambda dialog: dialog.accept())
    page.click("#watch")
    assert page.evaluate("sceneChanged()")
    page.evaluate("ask('',true)")
    assert fixture.payloads[-1]["watch"] and fixture.payloads[-1]["image"]
    assert "SILENT" not in page.inner_text("#messages")
    page.click("#watch")
    page.click("#camera")
    assert page.evaluate("view===null && !watch")

    page.click("#connect")
    page.click("#forget")
    page.locator("#networkStatus", has_text="cleared").wait_for()
    assert not store.exists()
    page.keyboard.press("Escape")
    count = len(fixture.payloads)
    assert "350 ml" in ask("How much cream for the gratin?")
    assert "170" in ask("What temperature for gratin?")
    assert "foil" in ask("How do I stop the gratin from drying out?")
    assert "cold butter" in ask("Ingredients for beurre blanc")
    assert "74" in ask("Is the duck safe to eat?")
    assert "Start" not in ask("Switch to duck")
    assert page.text_content("#dish") == "Duck breast"
    ask("Go to gratin")
    ask("Finish step")
    ask("Next step")
    page.click("#suggest")
    assert page.locator(".clock").count() == 1
    assert "wine reduction" in ask("What can I do while I wait?")
    ask("Start the suggested timer")
    assert page.locator(".clock").count() == 1
    ask("Cancel the gratin timer")
    assert not page.locator(".clock").count()
    for q, seconds in [
        ("Set a timer for 1 minute and 30 seconds for carrots", 90),
        ("Start a forty-five second timer for duck", 45),
        ("Set a leek timer for ten minutes", 600),
        ("Set a timer for an hour", 3600),
    ]:
        result = ask(q)
        assert "started" in result, (q, result)
        assert abs(page.evaluate("remaining(state.timers.at(-1))") - seconds) < 3
    assert "Several" in ask("Cancel the timer")
    assert "carrots" in ask("Check the carrots timer")
    assert "cleared" in ask("Cancel carrots timer")
    for q in [
        "I don’t want a timer for 5 minutes",
        "Should I set a timer for 2 minutes?",
        "Do not set a timer for 2 minutes",
        "Set a timer for 1.5 minutes",
        "Set a timer for 13 hours",
        "Start a timer for zero seconds",
        "Set a timer for -3 seconds",
        "Set a timer for 2 minutes for 5 minutes",
    ]:
        ask(q)
    assert page.locator(".clock").count() == 3
    assert count == len(fixture.payloads)
    page.reload()
    page.wait_for_selector("#arm")
    assert page.locator(".clock").count() == 3
    page.click("#arm")
    page.wait_for_selector("#arm", state="hidden")
    page.once("dialog", lambda dialog: dialog.accept())
    page.click("#reset")
    assert not page.locator(".clock").count()
    page.click("#sound")
    page.click("#mic")
    page.wait_for_selector("#mic.active")
    page.focus("#messages")
    page.keyboard.down("Space")
    page.wait_for_timeout(800)
    page.keyboard.up("Space")
    page.locator("#dish", has_text="Duck breast").wait_for()
    page.click("#mic")
    assert page.evaluate("mic===null && !handsFree")
    page.click("#help")
    page.get_by_text("Session performance", exact=True).click()
    report = page.inner_text("#sessionStats")
    assert "Local command" in report and "duck" not in report.lower(), repr(report)
    page.click("#large")
    page.keyboard.press("Escape")
    for width in [320, 390, 696, 768, 1024, 1366, 1920]:
        page.set_viewport_size({"width": width, "height": 768})
        assert page.evaluate("document.body.scrollWidth <= window.innerWidth"), width
    # Exercise every 500 ms UI tick across a synthetic five-hour shift.
    result = page.evaluate("""()=>{
        const real=Date.now, base=real()
        let offset=0
        Date.now=()=>base+offset
        try{
            startTimer(60,"one");startTimer(60,"two")
            startTimer(3600,"hour");startTimer(5*3600,"end")
            const checkpoints=[]
            for(let i=1;i<=36000;i++){
                offset=i*500
                tick()
                if([119,120,7199,7200,35999,36000].includes(i))
                   checkpoints.push(document.querySelectorAll(".expired").length)
            }
            return checkpoints
        }finally{Date.now=real}
    }""")
    assert result == [0, 2, 2, 3, 3, 4], result
    page.evaluate("localStorage.setItem(store,'broken')")
    page.reload()
    assert page.locator("#list button").count() == 8
    assert not errors, errors


def test_flow():
    fixture = Harness()
    key = Fernet.generate_key()
    with (
        tempfile.TemporaryDirectory() as root,
        Desktop(
            (LOCAL, 0), key, None, stream=fixture.stream, cancel=fixture.cancel
        ) as desktop,
        app.ThreadingHTTPServer((LOCAL, 0), app.Kitchen) as kitchen,
        sync_playwright() as pw,
    ):
        kitchen.link = None
        kitchen.model_status = ""
        kitchen.solo = False
        kitchen.speech = fixture
        for srv in [desktop, kitchen]:
            threading.Thread(
                target=srv.serve_forever, daemon=True, kwargs={"poll_interval": 0.03}
            ).start()
        store = Path(root) / "pair.txt"
        with (
            patch.object(app, "PAIR", store),
            patch.object(app, "Link", lambda code: Link(code, desktop.server_port)),
        ):
            browser = pw.chromium.launch(
                executable_path=os.getenv("MISE_CHROME"),
                args=[
                    "--use-fake-device-for-media-stream",
                    "--use-fake-ui-for-media-stream",
                ],
            )
            page = browser.new_page()
            page.set_default_timeout(10000)
            try:
                exercise(
                    page,
                    f"http://127.0.0.1:{kitchen.server_port}/",
                    fixture,
                    LOCAL + "/" + key.decode(),
                    store,
                )
                print(
                    "PASS: pairing, routing, cancellation, Watch, offline dinner, timers, push to talk, layout"
                )
            finally:
                browser.close()
                for srv in [kitchen, desktop]:
                    srv.shutdown()


if __name__ == "__main__":
    test_flow()
