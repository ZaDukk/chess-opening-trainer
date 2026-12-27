"""Lets the trainer's page, and nothing else, ask whether a break is on. Reachable from this computer only."""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit


def origin_of(url):
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}"


def serve(bank, trainer_url, port):
    allowed = origin_of(trainer_url)

    class Handler(BaseHTTPRequestHandler):
        def _reply(self, status, body=None):
            data = json.dumps(body).encode() if body is not None else b""
            self.send_response(status)
            if self.headers.get("Origin") == allowed:
                self.send_header("Access-Control-Allow-Origin", allowed)
                self.send_header("Access-Control-Allow-Methods", "GET, POST")
                self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _handle(self, path, action):
            if self.headers.get("Origin") != allowed:
                self._reply(403, {"error": "wrong page"})
            elif self.path != path:
                self._reply(404, {"error": "not found"})
            else:
                action()
                self._reply(200, bank.state())

        def do_OPTIONS(self):
            self._reply(204)

        def do_GET(self):
            self._handle("/state", lambda: None)

        def do_POST(self):
            self._handle("/start", bank.start)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True, name="chess-breaks").start()
    return server
