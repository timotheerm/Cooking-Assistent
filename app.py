"""Mise. Run 'python app.py desktop' or 'python app.py kitchen'."""

import argparse
import http.client
import json
import mimetypes
import os
import secrets
import socket
import threading
import time
import webbrowser
from http.server import ThreadingHTTPServer
from pathlib import Path

from cryptography.fernet import Fernet

from assets import HOME, launch_model
from chef import Speech, ask_model, cancel_model, stream_model
from link import LAN_PORT, LOCAL, Desktop, Handler, Link, private

WEB = Path(__file__).parent / "web"
KITCHEN_PORT = 8790
PAIR = HOME / "desktop.txt"


def desktop(light=False, local_ui=None, stop=None):
    if local_ui is None:
        keyfile = HOME / "relay.key"
        if not keyfile.exists():
            keyfile.write_bytes(Fernet.generate_key())
        key = keyfile.read_bytes()
    else:
        key = Fernet.generate_key()
    model_key = secrets.token_hex(24)
    with socket.socket() as sock:
        sock.bind((LOCAL, 0))
        port = sock.getsockname()[1]
    with Desktop(
        ("0.0.0.0", LAN_PORT) if local_ui is None else (LOCAL, 0),
        key,
        lambda d: ask_model(d, port, model_key),
        stream=lambda d: stream_model(d, port, model_key),
        cancel=cancel_model,
    ) as server:
        model = launch_model(port, model_key, light)
        try:
            for _ in range(240):
                if stop and stop.is_set():
                    return
                if model.poll() is not None:
                    raise RuntimeError(
                        "Model stopped. Check the AMD driver, Visual C++ runtime and log above."
                    )
                conn = http.client.HTTPConnection(LOCAL, port, timeout=1)
                try:
                    conn.request(
                        "GET",
                        "/health",
                        headers={"Authorization": "Bearer " + model_key},
                    )
                    if conn.getresponse().status == 200:
                        break
                except OSError:
                    pass
                finally:
                    conn.close()
                time.sleep(0.5)
            else:
                raise RuntimeError("Model startup timed out")
            if local_ui is not None:
                local_ui.link = Link(LOCAL + "/" + key.decode(), server.server_port)
                local_ui.model_status = "Ready"
                print("MISE READY. This computer only.")
            else:
                print(
                    "\nMISE READY. Paste one pairing line into Kitchen > Connect desktop."
                )
                print(
                    "Choose the LAN address. Keep the line private. Leave this window open."
                )
                try:
                    addresses = set(socket.gethostbyname_ex(socket.gethostname())[2])
                except OSError:
                    addresses = set()
                for ip in sorted(addresses | {LOCAL}):
                    if private(ip):
                        print(
                            ("Same PC only" if ip.startswith("127.") else "LAN"),
                            "  ",
                            ip + "/" + key.decode(),
                        )
            server.timeout = 1
            while model.poll() is None:
                if stop and stop.is_set():
                    return
                server.handle_request()
            raise RuntimeError("Model exited. Restart Desktop.")
        finally:
            if model.poll() is None:
                model.terminate()
                model.wait(timeout=10)


class Kitchen(Handler):
    def valid_host(self):
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

    def do_GET(self):
        path = self.path.split("?")[0]
        if not self.valid_host() or path not in (
            "/",
            "/app.js",
            "/style.css",
            "/menu.js",
            "/talk.js",
            "/capture.js",
            "/devices.js",
            "/setup.js",
            "/kitchen.js",
            "/pan.svg",
        ):
            return self.send(b"{}", status=404)
        file = WEB / ("index.html" if path == "/" else path[1:])
        mime = (
            "text/javascript" if file.suffix == ".js" else mimetypes.guess_type(file)[0]
        )
        self.send(
            file.read_bytes(),
            "text/css" if file.suffix == ".css" else mime or "application/octet-stream",
        )

    def do_POST(self):
        if (
            not self.valid_host()
            or self.headers.get("X-Mise") != "1"
            or self.headers.get("Origin") != "http://" + self.headers["Host"]
        ):
            return self.send(b"{}", status=403)
        try:
            body = self.body()
            if self.path == "/stream":
                return self.answer(json.loads(body))
            if self.path == "/listen":
                result = {"text": self.server.speech.transcribe(body)}
            elif self.path == "/speak":
                return self.send(
                    self.server.speech.speak(json.loads(body)["text"]), "audio/wav"
                )
            else:
                result = self.action(json.loads(body))
            self.send(json.dumps(result).encode())
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:  # noqa: BLE001 - contain backend failures at the local HTTP boundary
            print("Request failed:", self.path, type(exc).__name__)
            if self.path in ("/listen", "/speak"):
                error = "Audio failed. Check the kitchen window or try again."
            elif self.path == "/pair":
                error = "Pairing failed. Check the LAN code, time on both PCs and private firewall access."
            else:
                error = "Desktop unreachable. Local steps and timers still work."
            self.send(json.dumps({"error": error}).encode(), status=400)

    def answer(self, data):
        self.begin_stream()
        target = self.server.link

        def emit(obj):
            self.write_line(json.dumps(obj).encode())

        if not target:
            emit(
                {
                    "error": "Connect your desktop for AI answers. Steps and timers work offline."
                }
            )
            return
        try:
            for item in target.stream(data):
                try:
                    emit(item)
                except (BrokenPipeError, ConnectionResetError):
                    return
        except TimeoutError:
            emit(
                {
                    "error": "Desktop connection timed out. Check Wi-Fi and try again. Timers still work.",
                    "offline": True,
                }
            )
        except ConnectionError:
            emit(
                {
                    "error": "Desktop connection interrupted. Check the desktop window and Wi-Fi. Timers still work.",
                    "offline": True,
                }
            )
        except Exception as exc:  # noqa: BLE001 - handle relay and transport failures without leaking payloads
            print("Stream failed:", type(exc).__name__)
            emit(
                {
                    "error": "Answer interrupted. Check the desktop connection and use the same release on both PCs."
                }
            )

    def action(self, data):
        link = self.server.link
        if self.path in ("/pair", "/forget") and getattr(self.server, "solo", False):
            return {"error": "Run Kitchen.cmd to connect a separate desktop."}
        if self.path == "/pair":
            code = (
                data["code"]
                .strip()
                .removeprefix("LAN ")
                .removeprefix("Same PC only ")
                .strip()
            )
            link = Link(code)
            link.call("ping")
            PAIR.write_text(code)
            self.server.link = link
            return {"ip": link.ip}
        if self.path == "/forget":
            self.server.link = None
            PAIR.unlink(missing_ok=True)
            return {}
        if self.path == "/status":
            return {
                "ip": link.ip if link else "",
                "voice": self.server.speech.status,
                "solo": self.server.solo,
                "model": self.server.model_status,
            }
        if not link:
            return {
                "error": "Connect the desktop for AI answers. Steps and timers work offline."
            }
        if self.path == "/cancel":
            return link.call("cancel", {"job": data["job"]})
        if self.path == "/ping":
            return link.call("ping")
        if self.path == "/test":
            return link.benchmark()
        if self.path == "/ask":
            return link.call("ask", data)
        raise ValueError()


def run_local(server, stop, light):
    try:
        desktop(light, server, stop)
    except Exception as exc:  # noqa: BLE001 - preserve offline functionality on native model errors
        print("Local model failed:", exc)
        server.link = None
        server.model_status = (
            "Model failed. Check the console. Local steps and timers still work."
        )


def kitchen(solo=False, light=False):
    with ThreadingHTTPServer((LOCAL, KITCHEN_PORT), Kitchen) as server:
        server.speech = Speech()
        server.link = None
        server.solo = solo
        server.model_status = "Starting local AI" if solo else ""
        stop = threading.Event()
        if solo:
            worker = threading.Thread(
                target=run_local, args=(server, stop, light), daemon=True
            )
            worker.start()
        elif PAIR.exists():
            try:
                server.link = Link(PAIR.read_text())
            except ValueError:
                print("Invalid saved pairing. Connect your desktop again.")
        threading.Thread(target=server.speech.load, daemon=True).start()
        url = f"http://{LOCAL}:{KITCHEN_PORT}/"
        print("Open", url, "in Chrome or Edge. Keep this window open.")
        if not os.getenv("MISE_NO_BROWSER"):
            webbrowser.open(url)
        try:
            server.serve_forever()
        finally:
            stop.set()
            if solo:
                worker.join(timeout=5)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("role", choices=("desktop", "kitchen", "solo"))
    parser.add_argument("--light", action="store_true")
    args = parser.parse_args()
    HOME.mkdir(mode=0o700, parents=True, exist_ok=True)
    try:
        if args.role == "desktop":
            desktop(args.light)
        else:
            kitchen(args.role == "solo", args.light)
    except KeyboardInterrupt:
        print("Stopped.")
