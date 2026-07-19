#!/bin/bash
# Double-clickable / openable launcher: installs (if needed) and runs the local AI video engine.
cd "$(dirname "$0")/../.." || exit 1

echo "============================================================"
echo " 🧀 Cheese Studio — Local AI Video Engine"
echo "============================================================"
echo "Project: $(pwd)"
echo ""

# Run one-time setup only if the venv isn't there yet.
if [ ! -d "server/local-ai/.venv" ]; then
  echo ">>> First-time setup (installing Python AI stack)…"
  npm run local-ai:setup || { echo "❌ Setup failed. See messages above."; echo "Press any key to close."; read -n 1; exit 1; }
  echo ""
fi

# Resume interrupted download if model isn't complete yet (keeps existing partial cache).
CACHE="$HOME/.cache/huggingface/hub/models--Lightricks--LTX-Video"
if [ ! -d "$CACHE/snapshots" ] || [ -z "$(ls -A "$CACHE/snapshots" 2>/dev/null)" ]; then
  echo ">>> Model not fully downloaded yet."
  if [ -d "$CACHE" ]; then
    SIZE=$(du -sh "$CACHE" 2>/dev/null | cut -f1)
    echo ">>> Resuming from existing cache ($SIZE) — not starting over…"
    npm run local-ai:resume || { echo "❌ Download failed."; echo "Press any key to close."; read -n 1; exit 1; }
  else
    echo ">>> No cache found — starting first download (this can take 20–60 min)…"
    npm run local-ai:resume || { echo "❌ Download failed."; echo "Press any key to close."; read -n 1; exit 1; }
  fi
  echo ""
fi

echo ">>> Starting the local AI video engine."
echo ">>> Keep THIS window open while you generate videos in Cheese Studio."
echo "------------------------------------------------------------"
npm run local-ai

echo ""
echo "Local AI engine stopped. Press any key to close."
read -n 1
