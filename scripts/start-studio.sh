#!/bin/bash
# Fresh Cheese Studio: local AI + API + Vite UI
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

bash "$ROOT/scripts/stop-studio.sh"

echo ""
echo "Starting local AI worker (LTX-Video)…"
osascript -e "tell application \"Terminal\" to do script \"cd '$ROOT' && npm run local-ai\"" >/dev/null 2>&1 || {
  echo "  Run in another terminal: cd '$ROOT' && npm run local-ai"
}

sleep 2
echo "Starting Cheese Studio (API + UI)…"
npm run dev
