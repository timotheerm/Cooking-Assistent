"""Optional regression test against the actual 4B model, with synthetic images only."""

import argparse
import base64
import re
import sys
import threading
import time
from fractions import Fraction
from pathlib import Path
from types import SimpleNamespace

import av
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app

COLOURS = {"blue": (0, 0, 255), "red": (255, 0, 0), "green": (0, 128, 0)}


def chart(name):
    pixels = np.full((320, 480, 3), 255, dtype=np.uint8)
    pixels[80:240, 160:320] = COLOURS[name]
    codec = av.CodecContext.create("mjpeg", "w")
    codec.width = 480
    codec.height = 320
    codec.time_base = Fraction(1, 1)
    codec.pix_fmt = "yuvj420p"
    packet = codec.encode(av.VideoFrame.from_ndarray(pixels, format="rgb24"))[0]
    return "data:image/jpeg;base64," + base64.b64encode(bytes(packet)).decode()


def run(link):
    def ask(colour, question):
        data = {
            "question": question,
            "image": chart(colour),
            "context": "Current step: Slice potatoes 2–3 mm thick for gratin.",
        }
        result = ""
        started = time.perf_counter()
        for event in link.stream(data):
            if "error" in event:
                raise RuntimeError(event["error"])
            result += event.get("delta", "")
            if event.get("done"):
                print(
                    f"{colour} | first text {event['first_ms']} ms | total {time.perf_counter() - started:.2f} s | {result.strip()}"
                )
        return result.lower().strip()

    for name in COLOURS:
        text = ask(name, "What colour is the shape? Answer in one word.")
        if not re.search(r"\b" + name + r"\b", text) or any(
            other in text for other in COLOURS if other != name
        ):
            raise AssertionError("Wrong or ambiguous colour")
    text = ask("red", "Are my potatoes thin enough?")
    if not re.search(
        r"\b(no|not|cannot|can.t|unable|only|nothing)\b", text
    ) or re.search(r"\b(yes|mm|millimet\w+)\b", text):
        raise AssertionError(
            "Review possible false measurement or unexpected wording on an empty scene"
        )
    print(
        "PASS: three colour changes and missing food. Review the printed answers too."
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--light", action="store_true")
    args = parser.parse_args()
    app.HOME.mkdir(parents=True, exist_ok=True)
    state = SimpleNamespace(link=None, model_status="Starting")
    stop = threading.Event()
    worker = threading.Thread(
        target=app.run_local, args=(state, stop, args.light), daemon=True
    )
    worker.start()
    try:
        while state.link is None:
            if not worker.is_alive():
                raise RuntimeError(state.model_status)
            time.sleep(0.25)
        run(state.link)
    finally:
        stop.set()
        worker.join(timeout=15)


if __name__ == "__main__":
    main()
