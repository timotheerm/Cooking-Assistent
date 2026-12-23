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
from chef import Speech, ask_model
from link import LAN_PORT, LOCAL, Desktop, Handler, Link, private

WEB = Path(__file__).parent / "web"
KITCHEN_PORT = 8790
PAIR = HOME / "desktop.txt"


def desktop():
    keyfile = HOME / "relay.key"
    if not keyfile.exists():
        keyfile.write_bytes(Fernet.generate_key())
    key = keyfile.read_bytes()
    model_key = secrets.token_hex(24)
    with socket.socket() as sock:
        sock.bind((LOCAL, 0))
        port = sock.getsockname()[1]
    with Desktop(
        ("0.0.0.0", LAN_PORT), key, lambda d: ask_model(d, port, model_key)
    ) as server:
        model = launch_model(port, model_key)
        try:
            for _ in range(240):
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
            print(
                "\nMISE READY. Paste one pairing line into Kitchen > Connect desktop."
            )
            print(
                "Choose the LAN address. Keep the line private. Leave this window open."
            )
            for ip in sorted(
                set(socket.gethostbyname_ex(socket.gethostname())[2]) | {LOCAL}
            ):
                if private(ip):
                    print(
                        ("Same PC only" if ip.startswith("127.") else "LAN"),
                        "  ",
                        ip + "/" + key.decode(),
                    )
            server.timeout = 1
            while model.poll() is None:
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

    def action(self, data):
        link = self.server.link
        if self.path == "/pair":
            code = data["code"].strip()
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
            return {"ip": link.ip if link else "", "voice": self.server.speech.status}
        if not link:
            return {
                "error": "Connect the desktop for AI answers. Steps and timers work offline."
            }
        if self.path == "/ping":
            return link.call("ping")
        if self.path == "/test":
            return link.benchmark()
        if self.path == "/ask":
            return link.call("ask", data)
        raise ValueError()


def kitchen():
    with ThreadingHTTPServer((LOCAL, KITCHEN_PORT), Kitchen) as server:
        server.speech = Speech()
        server.link = None
        if PAIR.exists():
            try:
                server.link = Link(PAIR.read_text())
            except ValueError:
                print("Invalid saved pairing. Connect your desktop again.")
        threading.Thread(target=server.speech.load, daemon=True).start()
        url = f"http://{LOCAL}:{KITCHEN_PORT}/"
        print("Open", url, "in Chrome or Edge. Keep this window open.")
        if not os.getenv("MISE_NO_BROWSER"):
            webbrowser.open(url)
        server.serve_forever()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("role", choices=("desktop", "kitchen"))
    HOME.mkdir(mode=0o700, parents=True, exist_ok=True)
    try:
        (desktop if parser.parse_args().role == "desktop" else kitchen)()
    except KeyboardInterrupt:
        print("Stopped.")
