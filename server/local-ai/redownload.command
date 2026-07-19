#!/bin/bash
cd "$(dirname "$0")/../.." || exit 1
echo "============================================================"
echo " 🧀 Cheese Studio — Re-download AI model (fix stuck download)"
echo "============================================================"
npm run local-ai:redownload
echo ""
echo "Done. Press any key to close."
read -n 1
