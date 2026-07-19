#!/bin/bash
# Resume an interrupted LTX-Video download — keeps existing partial cache.
set -e
cd "$(dirname "$0")"

CACHE="$HOME/.cache/huggingface/hub/models--Lightricks--LTX-Video"

if [ ! -d ".venv" ]; then
  echo "Run setup first: npm run local-ai:setup"
  exit 1
fi

echo ">>> Cheese Studio — resume LTX-Video download"
echo ">>> Cache folder: $CACHE"

if [ -d "$CACHE" ]; then
  SIZE=$(du -sh "$CACHE" 2>/dev/null | cut -f1)
  PARTIAL=$(find "$CACHE" -name "*.incomplete" ! -size 0 2>/dev/null | wc -l | tr -d ' ')
  echo ">>> Existing cache: $SIZE (will NOT be deleted)"
  echo ">>> Partial files in progress: $PARTIAL"
else
  echo ">>> No cache yet — starting fresh download"
fi

# Stop worker if it's holding locks on the cache.
PIDS=$(lsof -ti:8765 2>/dev/null || true)
if [ -n "$PIDS" ]; then
  echo ">>> Stopping local AI worker on port 8765…"
  kill $PIDS 2>/dev/null || true
  sleep 2
  PIDS=$(lsof -ti:8765 2>/dev/null || true)
  [ -n "$PIDS" ] && kill -9 $PIDS 2>/dev/null || true
fi

# Remove only zero-byte .incomplete stubs (from stalled xet); keep real partial blobs.
if [ -d "$CACHE" ]; then
  STUBS=$(find "$CACHE" -name "*.incomplete" -size 0 2>/dev/null | wc -l | tr -d ' ')
  if [ "$STUBS" -gt 0 ]; then
    echo ">>> Removing $STUBS zero-byte incomplete stubs (keeping real partial files)…"
    find "$CACHE" -name "*.incomplete" -size 0 -delete 2>/dev/null || true
  fi
fi

export HF_HUB_DISABLE_XET=1
export HF_HUB_ENABLE_HF_TRANSFER=0
export HF_HUB_DISABLE_TELEMETRY=1
export PYTORCH_ENABLE_MPS_FALLBACK=1
export TOKENIZERS_PARALLELISM=false

echo ">>> Method 1: curl downloader (recommended — file-by-file resume)"
echo ""
bash download_curl.sh && exit 0

echo ""
echo ">>> curl failed — trying HuggingFace snapshot_download fallback…"
.venv/bin/python download_model.py

echo ""
echo "✅ Model ready. Start the engine with: npm run local-ai"
