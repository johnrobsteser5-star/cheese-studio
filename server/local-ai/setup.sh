#!/bin/bash
# One-time setup for the local AI video engine (Apple Silicon).
# Installs an isolated Python 3.11 environment with the diffusion stack.
# Your system Python is left untouched.
set -e
cd "$(dirname "$0")"

echo "🧀 Cheese Studio — local AI video setup"
echo "---------------------------------------"

# 1. Ensure 'uv' (fast Python manager) is available.
if ! command -v uv >/dev/null 2>&1; then
  echo "Installing uv (Python environment manager)…"
  curl -LsSf https://astral.sh/uv/install.sh | sh
  export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"
fi

if ! command -v uv >/dev/null 2>&1; then
  echo "❌ Could not find 'uv' after install. Open a new terminal and re-run, or install Python 3.11+ manually."
  exit 1
fi

# 2. Create an isolated venv with Python 3.11.
echo "Creating virtual environment (.venv) with Python 3.11…"
uv venv --python 3.11 .venv

# 3. Install dependencies (this downloads PyTorch etc — a few hundred MB).
echo "Installing PyTorch + diffusers (this can take several minutes)…"
uv pip install --python .venv -r requirements.txt

echo ""
echo "✅ Local AI video engine installed."
echo "   Start it any time with:  npm run local-ai"
echo "   (first video also downloads the LTX-Video model weights, ~a few GB)"
