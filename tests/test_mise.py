"""Standard-library tests. Only desktop.txt is required."""

import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer

from cryptography.fernet import Fernet

from app import Kitchen
from chef import prompt
from link import LOCAL, Desktop, Link, post


class TestPair(unittest.TestCase):
    def setUp(self):
        self.key = Fernet.generate_key()
        self.s = Desktop((LOCAL, 0), self.key, lambda data: {"text": data["question"]})
        threading.Thread(
            target=self.s.serve_forever, daemon=True, kwargs={"poll_interval": 0.02}
        ).start()
        self.addCleanup(self.s.server_close)
        self.addCleanup(self.s.shutdown)
        self.link = Link(LOCAL + "/" + self.key.decode(), self.s.server_port)

    def test_roundtrip(self):
        self.assertEqual(
            self.link.call("ask", {"question": "leeks?"}), {"text": "leeks?"}
        )
        self.assertGreater(self.link.benchmark()["mbps"], 0)

    def test_wrong_key(self):
        bad = Link(LOCAL + "/" + Fernet.generate_key().decode(), self.s.server_port)
        with self.assertRaises(ConnectionError):
            bad.call("ping")

    def test_replay(self):
        packet = self.s.box.encrypt(json.dumps({"id": "same", "op": "ping"}).encode())
        post(LOCAL, self.s.server_port, "/rpc", packet, 3)
        with self.assertRaises(ConnectionError):
            post(LOCAL, self.s.server_port, "/rpc", packet, 3)

    def test_reject_public_address(self):
        with self.assertRaises(ValueError):
            Link("8.8.8.8/" + self.key.decode())

    def test_web_boundary(self):
        with ThreadingHTTPServer((LOCAL, 0), Kitchen) as app:
            app.link = None
            threading.Thread(
                target=app.serve_forever, daemon=True, kwargs={"poll_interval": 0.02}
            ).start()
            try:
                for origin, expected in [
                    ("https://example.com", 403),
                    ("http://127.0.0.1:" + str(app.server_port), 200),
                ]:
                    c = http.client.HTTPConnection(LOCAL, app.server_port)
                    c.request("POST", "/ask", b"{}", {"Origin": origin, "X-Mise": "1"})
                    r = c.getresponse()
                    self.assertEqual(r.status, expected)
                    if expected == 200:
                        self.assertIn(b"offline", r.read())
                    c.close()
            finally:
                app.shutdown()


class TestContext(unittest.TestCase):
    def test_prompt(self):
        data = {
            "question": "How thin?",
            "context": "gratin",
            "history": [{"role": "system", "content": "stray"}],
        }
        messages = prompt(data)
        self.assertEqual(len(messages), 2)
        self.assertIn("No image", messages[-1]["content"][0]["text"])
        data["image"] = "data:image/jpeg;base64,abc"
        self.assertEqual(
            prompt(data)[-1]["content"][0]["image_url"]["url"], data["image"]
        )
        data["image"] = "http://example.org"
        with self.assertRaises(ValueError):
            prompt(data)

    def test_watch(self):
        messages = prompt({"watch": True, "context": "duck"})
        self.assertIn("SILENT", messages[-1]["content"][0]["text"])


class TestSpeech(unittest.TestCase):
    def test_spoken_units(self):
        from chef import spoken_units

        self.assertEqual(
            spoken_units("170°C, 2–3 mm, 1.2 kg, 350 ml, 20 g."),
            "170 degrees Celsius, 2 to 3 millimetres, 1.2 kilograms, 350 millilitres, 20 grams.",
        )

    def test_windows_assets_pinned(self):
        from assets import FILES, MODEL, PIPER, VISION

        for path in [
            MODEL,
            VISION,
            PIPER,
            PIPER + ".json",
            "stt/model.bin",
            "vulkan-b13671.zip",
        ]:
            url, digest = FILES[path]
            self.assertTrue(url.startswith("https://"))
            self.assertRegex(digest, "^[0-9a-f]{64}$")
