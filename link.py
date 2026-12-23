"""Authenticated local transport. Only the desktop relay listens on the LAN."""

import base64
import http.client
import ipaddress
import json
import secrets
import statistics
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from cryptography.fernet import Fernet, InvalidToken

LAN_PORT = 8791
LOCAL = "127.0.0.1"
NETWORKS = [
    ipaddress.ip_network(n)
    for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "127.0.0.0/8")
]


def private(ip):
    return any(ipaddress.ip_address(ip) in net for net in NETWORKS)


def post(ip, port, path, body, timeout, headers=None):
    con = http.client.HTTPConnection(ip, port, timeout=timeout)
    try:
        con.request("POST", path, body, headers or {})
        response = con.getresponse()
        if response.status != 200:
            raise ConnectionError(f"HTTP {response.status}")
        return response.read(4_000_000)
    finally:
        con.close()


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(12)

    def log_message(self, *args):
        pass

    def send(self, body, mime="application/json", status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'",
        )
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        size = int(self.headers.get("Content-Length", "-1"))
        if not 0 < size <= 4_000_000:
            raise ValueError("Invalid request size")
        return self.rfile.read(size)


class Relay(Handler):
    def do_POST(self):
        try:
            if self.path != "/rpc" or not private(self.client_address[0]):
                raise ValueError()
            box = self.server.box
            packet = json.loads(box.decrypt(self.body(), ttl=120))
            rid = packet["id"]
            self.server.remember(rid)
            op = packet["op"]
            if op == "ask":
                result = self.server.ask(packet["data"])
            elif op == "ping":
                result = {"ok": True}
            else:
                raise ValueError()
            response = json.dumps({"id": rid, "result": result}).encode()
            self.send(box.encrypt(response), "application/octet-stream")
        except (ValueError, KeyError, TypeError, InvalidToken):
            self.send(b"{}", status=403)


class Desktop(ThreadingHTTPServer):
    def __init__(self, address, key, ask):
        super().__init__(address, Relay)
        self.box = Fernet(key)
        self.ask = ask
        self.seen = {}
        self.lock = threading.Lock()

    def remember(self, rid):
        with self.lock:
            now = time.monotonic()
            self.seen = {k: v for k, v in self.seen.items() if v > now}
            if rid in self.seen or len(self.seen) >= 5000:
                raise ValueError()
            self.seen[rid] = now + 190


class Link:
    def __init__(self, code, port=LAN_PORT):
        ip, key = code.strip().split("/", 1)
        if not private(ip):
            raise ValueError("Use a local IPv4 address")
        self.ip, self.port, self.box = ip, port, Fernet(key.encode())

    def call(self, op, data=None):
        rid = secrets.token_hex(16)
        body = self.box.encrypt(
            json.dumps({"id": rid, "op": op, "data": data}).encode()
        )
        raw = post(self.ip, self.port, "/rpc", body, 95 if op == "ask" else 6)
        answer = json.loads(self.box.decrypt(raw, ttl=120))
        if answer.get("id") != rid:
            raise ValueError("Response mismatch")
        return answer["result"]

    def benchmark(self):
        samples = []
        for _ in range(10):
            start = time.perf_counter()
            self.call("ping")
            samples.append((time.perf_counter() - start) * 1000)
        data = base64.b64encode(secrets.token_bytes(750000)).decode()
        start = time.perf_counter()
        self.call("ping", data)
        return {
            "median": round(statistics.median(samples), 1),
            "max": round(max(samples), 1),
            "mbps": round(8 / (time.perf_counter() - start), 1),
        }
