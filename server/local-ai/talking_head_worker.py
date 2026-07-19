#!/usr/bin/env python3
"""HTTP worker for presenter lip-sync (Wav2Lip or audio-reactive fallback)."""
import json
import os
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
INFER = HERE / "talking_head_infer.py"
HOST = os.environ.get("TALKING_HEAD_HOST", "127.0.0.1")
PORT = int(os.environ.get("TALKING_HEAD_PORT", "8766"))

_gen_lock = threading.Lock()
_state = {"error": None, "wav2lip": False}


def _wav2lip_ready():
    try:
        from talking_head_infer import wav2lip_available
        return wav2lip_available()
    except Exception:
        return False


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print(f"[talking-head] {self.address_string()} {fmt % args}")

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path != "/health":
            return self._json(404, {"ok": False, "error": "not found"})
        self._json(200, {
            "ok": True,
            "running": True,
            "wav2lip": _wav2lip_ready(),
            "device": "mps" if sys.platform == "darwin" else "cpu",
            "error": _state.get("error"),
        })

    def do_POST(self):
        if self.path != "/generate":
            return self._json(404, {"ok": False, "error": "not found"})
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length).decode() if length else "{}"
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError:
            return self._json(400, {"ok": False, "error": "invalid JSON"})

        with _gen_lock:
            try:
                py = str(HERE / ".venv" / "bin" / "python")
                if not Path(py).is_file():
                    py = sys.executable
                proc = subprocess.run(
                    [py, str(INFER)],
                    input=raw,
                    capture_output=True,
                    text=True,
                    cwd=str(HERE),
                    env={**os.environ, "PYTORCH_ENABLE_MPS_FALLBACK": "1"},
                    timeout=60 * 20,
                )
                if proc.returncode != 0:
                    raise RuntimeError(proc.stderr.strip() or proc.stdout.strip() or "inference failed")
                result = json.loads(proc.stdout.strip() or "{}")
                if not result.get("ok"):
                    raise RuntimeError(result.get("error") or "inference failed")
                self._json(200, result)
            except Exception as e:
                _state["error"] = str(e)
                self._json(500, {"ok": False, "error": str(e)})


def main():
    _state["wav2lip"] = _wav2lip_ready()
    print(f"🎤 Talking-head worker http://{HOST}:{PORT} (wav2lip: {_state['wav2lip']})")
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.serve_forever()


if __name__ == "__main__":
    main()
