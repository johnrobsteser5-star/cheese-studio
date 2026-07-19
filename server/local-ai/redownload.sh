#!/bin/bash
# Stop stuck worker, wipe broken cache, re-download model with HTTP (not xet).
set -e
cd "$(dirname "$0")"

if [ ! -d ".venv" ]; then
  echo "Run setup first: npm run local-ai:setup"
  exit 1
fi

echo ">>> Stopping local AI worker on port 8765 (if running)…"
PIDS=$(lsof -ti:8765 2>/dev/null || true)
if [ -n "$PIDS" ]; then
  kill $PIDS 2>/dev/null || true
  sleep 2
  # Force kill if still listening
  PIDS=$(lsof -ti:8765 2>/dev/null || true)
  [ -n "$PIDS" ] && kill -9 $PIDS 2>/dev/null || true
  sleep 1
fi

echo ">>> Removing stuck zero-byte LTX cache…"
rm -rf "$HOME/.cache/huggingface/hub/models--Lightricks--LTX-Video"
rm -rf "$HOME/.cache/huggingface/hub/.locks/models--Lightricks--LTX-Video"

export HF_HUB_DISABLE_XET=1
export HF_HUB_ENABLE_HF_TRANSFER=0
export HF_HUB_DISABLE_TELEMETRY=1
export PYTORCH_ENABLE_MPS_FALLBACK=1
export TOKENIZERS_PARALLELISM=false

echo ">>> Re-downloading model (you should see progress bars)…"
.venv/bin/python download_model.py

echo ""
echo "✅ Model ready. Start the engine with: npm run local-ai"
