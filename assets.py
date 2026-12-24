"""One-time downloads for local inference. No model hub calls during cooking."""

import hashlib
import os
import subprocess
import zipfile
from pathlib import Path

HOME = Path(os.environ.get("MISE_HOME", Path.home() / ".mise-kitchen"))
QWEN = "https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/resolve/1cd86afb9a95c410a6038ab3b40d8b578c892266/"
WHISPER = "https://huggingface.co/Systran/faster-whisper-base.en/resolve/main/"
VOICE = "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/low/"
MODEL = "Qwen3VL-4B-Instruct-Q4_K_M.gguf"
VISION = "mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf"
PIPER = "en_US-lessac-low.onnx"
FILES = {
    MODEL: (
        QWEN + MODEL,
        "66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a",
    ),
    VISION: (
        QWEN + VISION,
        "30ba2c7dd3127a4561b6cba9d13d0f711c91bdb38742e2f56d73c8cb596bd06d",
    ),
    "vulkan-b13671.zip": (
        "https://github.com/ggml-org/llama.cpp/releases/download/b13671/llama-b13671-bin-win-vulkan-x64.zip",
        "eccb5a3a79b043fbb96bbc23e26c53ea5fd13a1348499b7796ebbf9df1264724",
    ),
    PIPER: (
        VOICE + PIPER,
        "f7d01dde371555732c4c314111ac79672b1a5ce2fc19266ab42178fd8df7f375",
    ),
    PIPER + ".json": (
        VOICE + PIPER + ".json",
        "45754dfdebb3b8661c3fc564713772deec6e064feeb5b4e9594857dc7305193a",
    ),
}
for name, digest in [
    ("config.json", "f3bc3821e9fc76a27bae538e11ae5b677dcdd352b4600429ce7951d398569aeb"),
    ("model.bin", "2a166925539a16005f14ff328359f9b9adb9dc4fb631bb3b227526862e93e2ef"),
    (
        "tokenizer.json",
        "929c5252409436dce1b38a75d1abbcb5e132d170d8e324e4e04ed915fa2d22df",
    ),
    (
        "vocabulary.txt",
        "ff77588746d3a2595d32ab5b69ffd7b95ce2441ac57533cb66fc3eb575a115cf",
    ),
]:
    FILES["stt/" + name] = (WHISPER + name, digest)


def fetch(name):
    url, digest = FILES[name]
    target = HOME / name
    if target.is_file():
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.with_suffix(target.suffix + ".part")
    print("Downloading", name)
    curl = (
        str(Path(os.environ["SystemRoot"]) / "System32/curl.exe")
        if os.name == "nt"
        else "curl"
    )
    cmd = [
        curl,
        "-q",
        "-fL",
        "--retry",
        "2",
        "--connect-timeout",
        "20",
        "--progress-bar",
        "-o",
        str(part),
    ]
    if not part.exists() or subprocess.call(cmd + ["-C", "-", url]):
        subprocess.run(cmd + [url], check=True)
    with part.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != digest:
            part.unlink()
            raise ValueError(f"{name} checksum failed. Please relaunch to retry.")
    part.replace(target)
    return target


def launch_model(port, key, light=False):
    exe = os.environ.get("MISE_LLAMA")
    if not exe:
        folder = HOME / "b13671"
        exe = folder / "llama-server.exe"
        if not (folder / "ready").exists() or not exe.is_file():
            with zipfile.ZipFile(fetch("vulkan-b13671.zip")) as archive:
                archive.extractall(folder)
            if not exe.exists():
                raise FileNotFoundError(exe)
            (folder / "ready").touch()
    return subprocess.Popen(
        [
            str(exe),
            "-m",
            str(fetch(MODEL)),
            "--mmproj",
            str(fetch(VISION)),
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
            "--alias",
            "mise",
            "--api-key",
            key,
            "-c",
            "4096" if light else "8192",
            "-np",
            "1",
            "-ngl",
            "99",
            *(["-b", "256", "-ub", "128"] if light else []),
            "--no-webui",
        ]
    )
