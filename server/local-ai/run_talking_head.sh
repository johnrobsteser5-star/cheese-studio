#!/bin/bash
set -e
cd "$(dirname "$0")"

if [ ! -d ".venv" ]; then
  echo "⚠️  Run: npm run local-ai:setup"
  exit 1
fi

export PYTORCH_ENABLE_MPS_FALLBACK=1
echo "Starting talking-head worker (port ${TALKING_HEAD_PORT:-8766})…"
exec .venv/bin/python talking_head_worker.py
