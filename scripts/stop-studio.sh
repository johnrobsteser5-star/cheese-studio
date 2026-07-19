#!/bin/bash
# Stop Cheese Studio + local AI worker processes on default ports.
set -e
# Default API, local-AI worker, and Vite (plus stale fallbacks when 5173 was busy).
PORTS="8765 3847"
for p in $(seq 5173 5195); do PORTS="$PORTS $p"; done
for p in $PORTS; do
  pids=$(lsof -ti:$p 2>/dev/null || true)
  if [ -n "$pids" ]; then
    echo "Stopping port $p (PID $pids)"
    kill -9 $pids 2>/dev/null || true
  fi
done
echo "✅ Cheese Studio ports cleared (5173–5195, 3847, 8765)"
