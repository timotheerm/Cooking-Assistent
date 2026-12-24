"""Contract tests for the realtime path, using local services and synthetic data."""

import http.client
import json
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from cryptography.fernet import Fernet

import chef
from link import LOCAL, Desktop, Link


class ModelServer(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        packet = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.requests.append(packet)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        self.server.ready.set()
        try:
            self.server.wait.wait(3)
            for s in ["Lower", " the heat.", " Add butter."]:
                obj = {"choices": [{"delta": {"content": s}}]}
                self.wfile.write(b"data: " + json.dumps(obj).encode() + b"\n\n")
                self.wfile.flush()
                if s == "Lower":
                    self.server.finish.wait(3)
            self.wfile.write(
                b'data: {"choices":[],"timings":{"predicted_per_second":14.1}}\n\ndata: [DONE]\n\n'
            )
        except OSError:
            pass


class Stream(unittest.TestCase):
    def start(self, s):
        threading.Thread(
            target=s.serve_forever, daemon=True, kwargs={"poll_interval": 0.01}
        ).start()
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)

    def setUp(self):
        self.model = ThreadingHTTPServer((LOCAL, 0), ModelServer)
        self.model.requests = []
        for key in ["ready", "wait", "finish"]:
            e = threading.Event()
            setattr(self.model, key, e)
            self.addCleanup(e.set)
        self.start(self.model)
        key = Fernet.generate_key()
        self.desktop = Desktop(
            (LOCAL, 0),
            key,
            None,
            stream=lambda data: chef.stream_model(
                data, self.model.server_port, "example"
            ),
            cancel=chef.cancel_model,
        )
        self.start(self.desktop)
        self.client = Link(LOCAL + "/" + key.decode(), self.desktop.server_port)
        self.payload = {
            "context": "poached vegetables",
            "question": "How hot?",
            "job": "testjob",
        }

    def test_heartbeat_keeps_slow_model_alive_without_reaching_chat(self):
        from unittest.mock import patch

        self.client.call("ping")
        self.assertTrue(self.client.heartbeat)
        self.model.finish.set()
        release = threading.Timer(0.65, self.model.wait.set)
        release.start()
        self.addCleanup(release.cancel)
        with patch("link.HEARTBEAT_SECONDS", 0.05), patch("link.STALL_SECONDS", 0.30):
            events = list(self.client.stream(self.payload))
        self.assertEqual(len(events), 4)
        self.assertEqual(events[0], {"delta": "Lower"})
        self.assertTrue(events[-1]["done"])

    def test_stalled_relay_releases_client(self):
        from unittest.mock import patch

        self.client.call("ping")
        with (
            patch("link.HEARTBEAT_SECONDS", 2),
            patch("link.STALL_SECONDS", 0.25),
            self.assertRaises(TimeoutError),
        ):
            list(self.client.stream(self.payload))
        self.model.finish.set()
        self.model.wait.set()
        self.assertTrue(
            list(self.client.stream(dict(self.payload, job="recovered")))[-1]["done"]
        )

    def test_relay_cancels_orphan_on_heartbeat_disconnect(self):
        from types import SimpleNamespace
        from unittest.mock import patch

        import link

        cancel = threading.Event()

        def produce(data):
            cancel.wait(2)
            yield {"done": True}

        server = SimpleNamespace(stream=produce, cancel=lambda job: cancel.set())
        with patch("link.HEARTBEAT_SECONDS", 0.01):
            stream = link.with_heartbeats(server, self.payload)
            self.assertEqual(next(stream), {"heartbeat": True})
            stream.close()
        self.assertTrue(cancel.wait(0.5))

    def test_partial_text_precedes_final(self):
        self.model.wait.set()
        events = self.client.stream(self.payload)
        start = time.monotonic()
        self.assertEqual(next(events), {"delta": "Lower"})
        self.assertLess(time.monotonic() - start, 2.5)
        self.model.finish.set()
        rest = list(events)
        self.assertTrue(rest[-1]["done"])
        self.assertEqual(rest[-1]["tokens_s"], 14.1)
        self.assertEqual(
            "".join(r["delta"] for r in rest[:-1]), " the heat. Add butter."
        )
        self.assertTrue(self.model.requests[0]["stream"])

    def test_cancel_releases_model_and_next_request_works(self):
        def read():
            try:
                list(self.client.stream(self.payload))
            except (OSError, http.client.HTTPException):
                pass

        t = threading.Thread(target=read, daemon=True)
        t.start()
        self.assertTrue(self.model.ready.wait(2))
        self.client.call("cancel", {"job": "testjob"})
        t.join(1.5)
        self.assertFalse(t.is_alive())
        self.model.wait.set()
        self.model.finish.set()
        self.assertTrue(
            list(self.client.stream(dict(self.payload, job="next")))[-1]["done"]
        )

    def test_question_preempts_background_photo(self):
        def watch():
            try:
                list(self.client.stream(dict(self.payload, watch=True, job="watch")))
            except (OSError, http.client.HTTPException):
                pass

        thread = threading.Thread(target=watch, daemon=True)
        thread.start()
        self.assertTrue(self.model.ready.wait(2))
        # Wait until the cancellation handle exists, independent of server scheduling.
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            with chef.jobs_lock:
                if chef.active.get("watch", (None, None, None))[2] is not None:
                    break
            time.sleep(0.005)
        self.model.finish.set()

        # A regular question must get a slot before the background call can finish.
        def release_second():
            while time.monotonic() < deadline:
                if len(self.model.requests) == 2:
                    self.model.wait.set()
                    return
                time.sleep(0.005)

        release = threading.Thread(target=release_second, daemon=True)
        release.start()
        events = list(self.client.stream(self.payload))
        thread.join(1)
        release.join(1)
        self.assertTrue(self.model.wait.is_set())
        self.assertFalse(thread.is_alive())
        self.assertTrue(events[-1]["done"])

    def test_standard_and_lite_model_settings(self):
        from unittest.mock import patch

        import assets

        for light, context in [(False, "8192"), (True, "4096")]:
            with (
                patch.dict(assets.os.environ, MISE_LLAMA="test-runner"),
                patch.object(assets, "fetch", side_effect=lambda name: name),
                patch.object(assets.subprocess, "Popen") as start,
            ):
                assets.launch_model(1234, "example", light)
                argv = start.call_args.args[0]
                self.assertEqual(argv[argv.index("-c") + 1], context)
                self.assertEqual(argv[argv.index("--host") + 1], LOCAL)
                self.assertIn(assets.MODEL, argv)
                self.assertIn(assets.VISION, argv)
                self.assertEqual("-ub" in argv, light)

    def test_truncation_detected(self):
        with self.assertRaises(ConnectionError):
            list(chef.tokens([b'data: {"choices":[]}\n']))
        with self.assertRaises(ConnectionError):
            list(chef.tokens([b'data: {"error":"bad"}\n']))

    def test_length_limit_announced(self):
        parts = list(
            chef.tokens(
                [
                    b"event: data\n",
                    b'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n',
                    b"data: [DONE]\n",
                ]
            )
        )
        self.assertTrue(parts[-1]["truncated"])

    def test_vision_first_and_history_bounded(self):
        context = dict(
            self.payload,
            image="data:image/jpeg;base64,abc",
            history=[{"role": "user", "content": "x" * 800}] * 8,
        )
        out = chef.prompt(context)
        self.assertEqual(len(out), 2)
        self.assertNotIn(context["context"], out[-1]["content"][-1]["text"])
        out = chef.prompt(dict(context, coach=True))
        self.assertIn(context["context"], out[-1]["content"][-1]["text"])
        self.assertEqual(len(out), 8)
        self.assertEqual(len(out[1]["content"]), 500)
        self.assertEqual(out[-1]["content"][0]["type"], "image_url")
        self.assertTrue(out[-1]["content"][-1]["text"].endswith("How hot?"))

    def test_oversized_snapshot(self):
        with self.assertRaises(ValueError):
            chef.prompt(
                dict(self.payload, image="data:image/jpeg;base64," + "a" * 1500001)
            )

    def test_invalid_key_or_ip(self):
        for code in ["wrong", "localhost/key", "172.32.0.4/wrong", "127.0.0.1/short"]:
            with self.assertRaises(ValueError):
                Link(code)
