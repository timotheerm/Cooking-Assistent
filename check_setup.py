"""Read-only rehearsal check. No downloads, model startup, device or LAN access."""

import argparse
import hashlib
import importlib
import os
import socket
from pathlib import Path

from assets import FILES, HOME, MODEL, PIPER, VISION


def cache_problems(role, home, runner=None):
    names = []
    if role != "desktop":
        names.extend(name for name in FILES if name.startswith(("stt/", PIPER)))
    if role != "kitchen":
        names.extend([MODEL, VISION])
        if runner is None:
            runner = home / "b13671" / "llama-server.exe"
            if runner.is_file() and not (runner.parent / "ready").is_file():
                yield "Incomplete model runner setup. Start Solo or Desktop to finish extraction."
        if not runner.is_file():
            yield "Missing model runner. Start Solo or Desktop to complete setup."
    for name in names:
        try:
            with (home / name).open("rb") as f:
                actual = hashlib.file_digest(f, "sha256").hexdigest()
        except FileNotFoundError:
            yield f"Missing {name}. Relaunch while online to finish the download."
        except OSError:
            yield f"Cannot read {name}. Check file permissions."
        else:
            if actual != FILES[name][1]:
                yield f"Checksum failed for {name}. Move only that file out of the cache and relaunch online."


def problems(role):
    modules = ["cryptography.fernet"]
    if role != "desktop":
        modules.extend(["av", "faster_whisper", "piper_tts"])
    for module in modules:
        try:
            importlib.import_module(module)
        except (ImportError, OSError, RuntimeError, ValueError) as exc:
            yield f"Cannot load {module} ({type(exc).__name__}). Check the launcher environment and Visual C++ x64 runtime."
    port = 8791 if role == "desktop" else 8790
    with socket.socket() as sock:
        try:
            if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            sock.bind(("127.0.0.1", port))
        except OSError:
            yield f"Port {port} unavailable. Close any running Mise instance and retry."
    custom = os.environ.get("MISE_LLAMA")
    yield from cache_problems(role, HOME, Path(custom) if custom else None)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", choices=["desktop", "kitchen", "solo"])
    role = parser.parse_args().role
    print(
        f"Checking {role} imports, local port and model checksums. This can take a minute."
    )
    failures = list(problems(role))
    for failure in failures:
        print("-", failure)
    if failures:
        raise SystemExit(1)
    print("Checks passed. Launch Mise and run Setup & tests to verify inference.")
