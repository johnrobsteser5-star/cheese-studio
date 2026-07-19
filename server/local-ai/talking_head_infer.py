#!/usr/bin/env python3
"""Talking-head inference: Wav2Lip when installed, else audio-reactive presenter. Enhanced with GFPGAN Face Restoration."""
import json
import os
import subprocess
import sys
from pathlib import Path

# Redirect deprecated torchvision functional_tensor import required by basicsr (GFPGAN dependency)
try:
    import torchvision.transforms.functional as functional
    sys.modules["torchvision.transforms.functional_tensor"] = functional
except Exception:
    pass

import cv2
import torch
from gfpgan import GFPGANer

HERE = Path(__file__).resolve().parent
WAV2LIP_DIR = HERE / "Wav2Lip"
CHECKPOINT = HERE / "checkpoints" / "wav2lip_gan.pth"
VENV_PY = HERE / ".venv" / "bin" / "python"


def wav2lip_available():
    return WAV2LIP_DIR.is_dir() and CHECKPOINT.is_file() and (WAV2LIP_DIR / "inference.py").is_file()


def enhance_video_with_gfpgan(video_path, output_path):
    """Pass individual frames of the video through GFPGAN face restoration model."""
    model_path = str(CHECKPOINT.parent / "GFPGANv1.4.pth")
    if not Path(model_path).is_file():
        raise FileNotFoundError(f"GFPGAN model checkpoint not found at: {model_path}")
        
    device = torch.device('mps' if torch.backends.mps.is_available() else 'cpu')
    print(f"[talking-head] Initializing GFPGAN v1.4 on device={device} with {model_path}...", flush=True)
    restorer = GFPGANer(
        model_path=model_path,
        upscale=1,
        arch='clean',
        channel_multiplier=2,
        bg_upsampler=None,
        device=device
    )
    
    cap = cv2.VideoCapture(str(video_path))
    fps = cap.get(cv2.CAP_PROP_FPS) or 25
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    
    temp_enhanced = Path(output_path).with_suffix(".enhanced.mp4")
    fourcc = cv2.VideoWriter_fourcc(*'mp4v')
    writer = cv2.VideoWriter(str(temp_enhanced), fourcc, fps, (width, height))
    
    print(f"[talking-head] GFPGAN: enhancing {total_frames} frames...", flush=True)
    
    processed = 0
    while True:
        ret, frame = cap.read()
        if not ret:
            break
        
        # enhance face
        _, _, restored_img = restorer.enhance(
            frame,
            has_aligned=False,
            only_center_face=False,
            paste_back=True
        )
        writer.write(restored_img)
        processed += 1
        
    cap.release()
    writer.release()
    
    # Merge original audio back to enhanced video
    ff = find_ffmpeg()
    cmd = [
        ff, "-y",
        "-i", str(temp_enhanced),
        "-i", str(video_path),
        "-map", "0:v",
        "-map", "1:a?",
        "-c:v", "copy",
        "-c:a", "copy",
        str(output_path)
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    
    if temp_enhanced.exists():
        temp_enhanced.unlink(missing_ok=True)


def enhance_image_with_gfpgan(image_path, output_path):
    """Restore a static face image using GFPGAN before doing dynamic movement/zoompan."""
    model_path = str(CHECKPOINT.parent / "GFPGANv1.4.pth")
    if not Path(model_path).is_file():
        raise FileNotFoundError(f"GFPGAN model checkpoint not found at: {model_path}")
        
    device = torch.device('mps' if torch.backends.mps.is_available() else 'cpu')
    restorer = GFPGANer(
        model_path=model_path,
        upscale=1,
        arch='clean',
        channel_multiplier=2,
        bg_upsampler=None,
        device=device
    )
    img = cv2.imread(str(image_path))
    _, _, restored_img = restorer.enhance(
        img,
        has_aligned=False,
        only_center_face=False,
        paste_back=True
    )
    cv2.imwrite(str(output_path), restored_img)


def run_wav2lip(image_path, audio_path, output_path, width, height):
    py = str(VENV_PY if VENV_PY.is_file() else sys.executable)
    infer = WAV2LIP_DIR / "inference.py"
    tmp_out = Path(output_path).with_suffix(".wav2lip.mp4")
    cmd = [
        py, str(infer),
        "--checkpoint_path", str(CHECKPOINT),
        "--face", str(image_path),
        "--audio", str(audio_path),
        "--outfile", str(tmp_out),
        "--resize_factor", "1",
        "--pads", "0", "12", "0", "0",
    ]
    env = os.environ.copy()
    env["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"
    subprocess.run(cmd, check=True, cwd=str(WAV2LIP_DIR), env=env)
    
    # Enhance the generated video with GFPGAN!
    enhanced_out = Path(output_path).with_suffix(".enhanced_lip.mp4")
    try:
        enhance_video_with_gfpgan(tmp_out, enhanced_out)
        src_for_scaling = enhanced_out
    except Exception as e:
        print(f"[talking-head] GFPGAN enhancement failed, using raw Wav2Lip: {e}", file=sys.stderr)
        src_for_scaling = tmp_out
    
    scale_video(src_for_scaling, output_path, width, height)
    
    # Clean up temp files
    if tmp_out.exists() and tmp_out != Path(output_path):
        tmp_out.unlink(missing_ok=True)
    if enhanced_out.exists() and enhanced_out != Path(output_path):
        enhanced_out.unlink(missing_ok=True)
        
    return "wav2lip+gfpgan"


def find_ffmpeg():
    for name in ("ffmpeg", "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"):
        try:
            subprocess.run([name, "-version"], capture_output=True, check=True)
            return name
        except (subprocess.CalledProcessError, FileNotFoundError):
            continue
    raise RuntimeError("ffmpeg not found")


def scale_video(src, dst, width, height):
    ff = find_ffmpeg()
    subprocess.run([
        ff, "-y", "-i", str(src),
        "-vf", f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},setsar=1",
        "-c:v", "libx264", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-ar", "44100",
        str(dst)
    ], check=True)


def run_audio_reactive(image_path, audio_path, output_path, width, height):
    """Fallback: presenter photo + audio with subtle speech-synced motion."""
    # Enhance face image first
    enhanced_img = Path(output_path).parent / "enhanced_face_temp.png"
    try:
        print(f"[talking-head] GFPGAN: enhancing starting frame image...", flush=True)
        enhance_image_with_gfpgan(image_path, enhanced_img)
        img_input = enhanced_img
    except Exception as e:
        print(f"[talking-head] GFPGAN static image enhancement failed: {e}", file=sys.stderr)
        img_input = image_path
        
    ff = find_ffmpeg()
    vf = (
        f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},"
        f"zoompan=z='1.02+0.02*sin(2*3.14159*on/30)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s={width}x{height}:fps=30"
    )
    subprocess.run([
        ff, "-y",
        "-loop", "1", "-i", str(img_input),
        "-i", str(audio_path),
        "-vf", vf,
        "-map", "0:v", "-map", "1:a",
        "-c:v", "libx264", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-ar", "44100",
        "-shortest", str(output_path)
    ], check=True)
    
    if enhanced_img.exists():
        enhanced_img.unlink(missing_ok=True)
        
    return "audio-reactive+gfpgan"


def infer(image_path, audio_path, output_path, width=1080, height=1920):
    image_path = Path(image_path)
    audio_path = Path(audio_path)
    output_path = Path(output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    if wav2lip_available():
        try:
            method = run_wav2lip(str(image_path), str(audio_path), str(output_path), width, height)
            return {"ok": True, "method": method, "wav2lip": True}
        except Exception as e:
            print(f"[talking-head] Wav2Lip failed, using fallback: {e}", file=sys.stderr)

    method = run_audio_reactive(str(image_path), str(audio_path), str(output_path), width, height)
    return {"ok": True, "method": method, "wav2lip": False}


if __name__ == "__main__":
    payload = json.loads(sys.stdin.read() or "{}")
    result = infer(
        payload.get("image_path"),
        payload.get("audio_path"),
        payload.get("output_path"),
        int(payload.get("width") or 1080),
        int(payload.get("height") or 1920),
    )
    print(json.dumps(result))
