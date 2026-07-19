#!/bin/bash
# Optional: install Wav2Lip for real lip-sync (run after local-ai:setup).
set -e
cd "$(dirname "$0")"

if [ ! -d ".venv" ]; then
  echo "Run npm run local-ai:setup first"
  exit 1
fi

if [ ! -d "Wav2Lip" ]; then
  echo "Cloning Wav2Lip…"
  git clone --depth 1 https://github.com/Rudrabha/Wav2Lip.git Wav2Lip
fi

mkdir -p checkpoints
CKPT="checkpoints/wav2lip_gan.pth"
if [ ! -f "$CKPT" ]; then
  echo "Downloading Wav2Lip checkpoint (~140MB)…"
  curl -L -o "$CKPT" "https://github.com/Rudrabha/Wav2Lip/releases/download/v1.0/wav2lip_gan.pth"
fi

echo "Installing Wav2Lip Python deps…"
.venv/bin/pip install -q librosa opencv-python-headless

echo "✅ Talking-head lip-sync ready. Start with: npm run local-talking-head"
