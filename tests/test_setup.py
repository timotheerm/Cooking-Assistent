"""Windows layout and offline checks using a temporary local cache."""

import hashlib
import socket
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import assets
import check_setup


class SetupTests(unittest.TestCase):
    def setUp(self):
        cache = tempfile.TemporaryDirectory(prefix="Mise [test] ")
        self.addCleanup(cache.cleanup)
        self.home = Path(cache.name)
        self.runner = self.home / "b13671" / "llama-server.exe"

    def test_role_specific_missing_and_corrupt_files(self):
        files = {
            k: ("unused", hashlib.sha256(k.encode()).hexdigest()) for k in assets.FILES
        }
        with patch.object(check_setup, "FILES", files):

            def check(role):
                return list(check_setup.cache_problems(role, self.home, self.runner))

            self.assertEqual(len(check("desktop")), 3)
            for name in files:
                if name.endswith(".zip"):
                    continue
                path = self.home / name
                path.parent.mkdir(exist_ok=True)
                path.write_bytes(name.encode())
            self.assertEqual(check("kitchen"), [])
            self.runner.parent.mkdir()
            self.runner.touch()
            self.assertIn(
                "Incomplete", next(check_setup.cache_problems("solo", self.home))
            )
            (self.runner.parent / "ready").touch()
            self.assertEqual(list(check_setup.cache_problems("solo", self.home)), [])
            self.assertEqual(check("solo"), [])
            voice = self.home / assets.PIPER
            voice.write_bytes(b"partial")
            self.assertEqual(check("desktop"), [])
            self.assertIn("Checksum failed", check("solo")[0])
            self.assertEqual(voice.read_bytes(), b"partial")

    def test_busy_port(self):
        with (
            patch.object(socket.socket, "bind", side_effect=OSError),
            patch.object(check_setup, "cache_problems", return_value=[]),
        ):
            self.assertIn("8791", next(check_setup.problems("desktop")))

    def test_runner_repair_without_network(self):
        self.runner.parent.mkdir()
        (self.runner.parent / "ready").touch()
        with zipfile.ZipFile(self.home / "vulkan-b13671.zip", "w") as archive:
            archive.writestr("llama-server.exe", b"fixture")
        for name in (assets.MODEL, assets.VISION):
            (self.home / name).touch()
        with (
            patch.object(assets, "HOME", self.home),
            patch.dict(assets.os.environ, {"MISE_LLAMA": ""}),
            patch("assets.subprocess.Popen") as launch,
            patch("assets.subprocess.run", side_effect=AssertionError("download")),
        ):
            assets.launch_model(12345, "fixture")
            self.assertEqual(self.runner.read_bytes(), b"fixture")
            self.assertEqual(launch.call_args.args[0][0], str(self.runner))
