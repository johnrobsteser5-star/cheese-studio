#!/bin/bash
echo "Stopping Cheese Studio local AI + stuck downloads…"

# Local AI worker
for port in 8765; do
  PIDS=$(lsof -ti:$port 2>/dev/null)
  [ -n "$PIDS" ] && kill $PIDS 2>/dev/null
done
sleep 1
PIDS=$(lsof -ti:8765 2>/dev/null)
[ -n "$PIDS" ] && kill -9 $PIDS 2>/dev/null

pkill -f "ltx_worker.py" 2>/dev/null
pkill -f "download_model.py" 2>/dev/null
pkill -f "npm run local-ai" 2>/dev/null
pkill -f "local-ai/run.sh" 2>/dev/null
pkill -f "curl.*127.0.0.1:8765" 2>/dev/null

# Optional: dev servers (uncomment if you want these stopped too)
# for port in 3847 3850 5173 5175 5187 3872; do
#   kill $(lsof -ti:$port) 2>/dev/null
# done

echo ""
if lsof -ti:8765 >/dev/null 2>&1; then
  echo "⚠️  Port 8765 still in use — close the Terminal window manually (Cmd+Q)."
else
  echo "✅ Local AI worker stopped. Port 8765 is free."
fi
echo ""
echo "To close frozen Terminal windows: Terminal menu → Quit Terminal (Cmd+Q)"
echo "Or Activity Monitor → search 'Python' or 'node' → Force Quit"
echo ""
read -n 1 -s -r -p "Press any key to close this window…"
