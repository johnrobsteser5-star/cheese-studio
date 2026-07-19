#!/usr/bin/env python3
# Disable HuggingFace xet downloader (often stalls at 0 bytes on some networks).
import os

os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
os.environ.setdefault("HF_HUB_ENABLE_HF_TRANSFER", "0")

"""
Cheese Studio — Local AI video worker (Apple Silicon / MPS).

Runs the LTX-Video diffusion model locally and exposes a tiny HTTP API that the
Node server calls. The model is loaded lazily on the first /generate request so
the process starts fast and /health is always responsive.

Endpoints:
  GET  /health   -> { ok, device, model, loaded }
  POST /generate -> { mode, prompt, image_path?, output_path,
                      duration_sec?, fps?, width?, height?, steps?, negative_prompt? }
                    returns { ok, output_path, num_frames, fps }

Everything is passed by local file path (input image / output mp4) because the
worker and the Node server share the same filesystem. No data leaves the machine.
"""

import json
import random
import sys
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = os.environ.get("LTX_HOST", "127.0.0.1")
PORT = int(os.environ.get("LTX_PORT", "8765"))
_LOCAL_MODEL_DIR = os.path.join(os.path.dirname(__file__), "models", "LTX-Video")
_DEFAULT_HF_MODEL = "Lightricks/LTX-Video"


def _resolve_model_id():
    """Prefer a locally downloaded pipeline folder over HuggingFace hub."""
    override = os.environ.get("LTX_MODEL")
    if override:
        return override
    if os.path.isfile(os.path.join(_LOCAL_MODEL_DIR, "model_index.json")):
        return _LOCAL_MODEL_DIR
    return _DEFAULT_HF_MODEL


MODEL_ID = _resolve_model_id()

# Lazily-initialized globals (loading torch + the model is expensive).
_state = {"loaded": False, "loading": False, "error": None, "device": None}
_pipe_i2v = None
_pipe_t2v = None
_load_lock = threading.Lock()
# Only one generation at a time to prevent MPS OOM.
_gen_sem = threading.Semaphore(1)


def _pick_device():
    import torch

    if torch.backends.mps.is_available():
        return "mps"
    if torch.cuda.is_available():
        return "cuda"
    return "cpu"


def _round_to_multiple(value, multiple, minimum):
    value = max(int(value), minimum)
    return max(minimum, (value // multiple) * multiple)


def _device_caps(device):
    """Conservative caps — MPS blows up with large SDPA buffers at high res/frame counts."""
    if device == "mps":
        return {"max_w": 512, "max_h": 768, "max_frames": 49, "default_steps": 25, "max_dur": 6.0}
    if device == "cpu":
        return {"max_w": 480, "max_h": 704, "max_frames": 33, "default_steps": 20, "max_dur": 4.0}
    return {"max_w": 704, "max_h": 1280, "max_frames": 161, "default_steps": 40, "max_dur": 12.0}


def _frames_for(duration_sec, fps, max_frames=161):
    # LTX-Video wants num_frames in the form 8 * n + 1.
    raw = max(1.0, float(duration_sec)) * float(fps)
    n = max(1, round((raw - 1) / 8))
    frames = 8 * n + 1
    return min(frames, max_frames)


def _clamp_dims(width, height, caps):
    width = _round_to_multiple(min(int(width), caps["max_w"]), 32, 256)
    height = _round_to_multiple(min(int(height), caps["max_h"]), 32, 256)
    return width, height


def _ensure_loaded():
    """Load the diffusion pipelines once. Safe to call repeatedly."""
    global _pipe_i2v, _pipe_t2v
    if _state["loaded"]:
        return
    with _load_lock:
        if _state["loaded"]:
            return
        _state["loading"] = True
        _state["error"] = None
        try:
            import torch
            from diffusers import LTXImageToVideoPipeline, LTXPipeline

            print(f"[ltx] downloading/loading {MODEL_ID} (HTTP download, xet disabled)…", flush=True)
            device = _pick_device()
            _state["device"] = device
            dtype = torch.bfloat16 if device in ("mps", "cuda") else torch.float32

            _pipe_t2v = LTXPipeline.from_pretrained(MODEL_ID, torch_dtype=dtype)
            # Reuse the heavy components across both pipelines to save memory.
            _pipe_i2v = LTXImageToVideoPipeline.from_pretrained(
                MODEL_ID,
                vae=_pipe_t2v.vae,
                text_encoder=_pipe_t2v.text_encoder,
                tokenizer=_pipe_t2v.tokenizer,
                transformer=_pipe_t2v.transformer,
                scheduler=_pipe_t2v.scheduler,
                torch_dtype=dtype,
            )
            _pipe_t2v.to(device)
            _pipe_i2v.to(device)
            for pipe in (_pipe_t2v, _pipe_i2v):
                try:
                    pipe.vae.enable_tiling()
                    pipe.vae.enable_slicing()
                except Exception:
                    pass

            _state["loaded"] = True
        except Exception as e:  # noqa: BLE001
            _state["error"] = f"{e}\n{traceback.format_exc()}"
            raise
        finally:
            _state["loading"] = False


def _run_pipeline(mode, common, image_path=None):
    if mode == "image":
        from diffusers.utils import load_image

        if not image_path or not os.path.exists(image_path):
            raise ValueError(f"image_path not found: {image_path}")
        image = load_image(image_path)
        return _pipe_i2v(image=image, **common)
    return _pipe_t2v(**common)


def _generate(payload):
    # Single-flight: only one generation at a time (prevents MPS OOM crashes).
    _gen_sem.acquire()
    try:
        return _generate_inner(payload)
    finally:
        _gen_sem.release()


def _generate_inner(payload):
    _ensure_loaded()
    import torch
    from diffusers.utils import export_to_video

    mode = payload.get("mode", "image")
    prompt = (payload.get("prompt") or "").strip() or "cinematic motion, highly detailed, smooth camera move"
    negative = payload.get("negative_prompt") or "worst quality, blurry, distorted, static, jittery, watermark, text"
    output_path = payload["output_path"]
    fps = int(payload.get("fps") or 24)
    device = _state["device"] or "cpu"
    caps = _device_caps(device)

    duration_sec = min(float(payload.get("duration_sec") or 5), caps["max_dur"])
    steps = int(payload.get("steps") or caps["default_steps"])
    default_w, default_h = (512, 768) if device in ("mps", "cpu") else (704, 1280)
    width, height = _clamp_dims(payload.get("width") or default_w, payload.get("height") or default_h, caps)
    num_frames = _frames_for(duration_sec, fps, caps["max_frames"])

    seed = int(payload.get("seed") or 0) or random.randint(1, 2**31)
    generator = torch.Generator(device="cpu").manual_seed(seed)
    image_path = payload.get("image_path")

    attempts = [
        {"width": width, "height": height, "num_frames": num_frames, "steps": steps},
        {"width": 480, "height": 704, "num_frames": min(num_frames, 33), "steps": max(20, steps - 5)},
        {"width": 480, "height": 704, "num_frames": 17, "steps": 20},
    ]

    last_err = None
    for attempt in attempts:
        w, h = _clamp_dims(attempt["width"], attempt["height"], caps)
        nf = min(attempt["num_frames"], caps["max_frames"])
        nf = max(9, (nf // 8) * 8 + 1)  # enforce 8n+1
        st = attempt["steps"]
        common = dict(
            prompt=prompt[:500],
            negative_prompt=negative,
            width=w,
            height=h,
            num_frames=nf,
            num_inference_steps=st,
            generator=generator,
        )
        try:
            print(
                f"[ltx] attempt {w}x{h} frames={nf} steps={st} device={device}",
                flush=True,
            )
            result = _run_pipeline(mode, common, image_path=image_path)
            frames = result.frames[0]
            os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
            export_to_video(frames, output_path, fps=fps)
            return {
                "ok": True,
                "output_path": output_path,
                "num_frames": nf,
                "fps": fps,
                "device": device,
                "width": w,
                "height": h,
                "seed": seed,
            }
        except Exception as e:  # noqa: BLE001
            last_err = e
            msg = str(e).lower()
            if "invalid buffer size" in msg or "out of memory" in msg or "mps backend" in msg:
                print(f"[ltx] memory pressure, retrying smaller: {e}", flush=True)
                continue
            raise

    raise last_err or RuntimeError("LTX generation failed")


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):  # silence default noisy logging
        pass

    def do_GET(self):
        if self.path.rstrip("/") == "/health":
            return self._send(
                200,
                {
                    "ok": True,
                    "loaded": _state["loaded"],
                    "loading": _state["loading"],
                    "device": _state["device"],
                    "model": MODEL_ID,
                    "error": _state["error"],
                },
            )
        return self._send(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        if self.path.rstrip("/") != "/generate":
            return self._send(404, {"ok": False, "error": "not found"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
            payload = json.loads(self.rfile.read(length) or "{}")
        except Exception as e:  # noqa: BLE001
            return self._send(400, {"ok": False, "error": f"bad request: {e}"})

        try:
            print(f"[ltx] generating ({payload.get('mode')}) -> {payload.get('output_path')}", flush=True)
            result = _generate(payload)
            print(f"[ltx] done -> {result['output_path']}", flush=True)
            return self._send(200, result)
        except Exception as e:  # noqa: BLE001
            print(f"[ltx] generation failed: {e}", flush=True)
            traceback.print_exc()
            return self._send(500, {"ok": False, "error": str(e)})


def main():
    print(f"🧀 Cheese Studio local AI video worker on http://{HOST}:{PORT}", flush=True)
    print(f"   model: {MODEL_ID}", flush=True)
    print("   (model loads on first generation; /health is live now)", flush=True)
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down local AI worker.", flush=True)
        server.shutdown()


if __name__ == "__main__":
    sys.exit(main())
