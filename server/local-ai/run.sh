#!/bin/bash
# Starts the local AI video worker. Run `npm run local-ai` (or this script directly).
set -e
cd "$(dirname "$0")"

if [ ! -d ".venv" ]; then
  echo "⚠️  Local AI engine not installed yet. Run:  npm run local-ai:setup"
  exit 1
fi

# HuggingFace: use normal HTTP downloads (xet often stalls at 0 bytes).
export HF_HUB_DISABLE_XET=1
export HF_HUB_ENABLE_HF_TRANSFER=0
export HF_HUB_DISABLE_TELEMETRY=1
# Allow MPS to fall back to CPU for any unsupported op (prevents hard crashes).
export PYTORCH_ENABLE_MPS_FALLBACK=1
# Avoid tokenizer fork warnings.
export TOKENIZERS_PARALLELISM=false

echo "Starting local AI video worker…"
exec .venv/bin/python ltx_worker.py
