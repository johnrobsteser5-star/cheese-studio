#!/bin/bash
# Double-click to resume an interrupted LTX-Video download (keeps partial cache).
cd "$(dirname "$0")/../.." || exit 1
bash server/local-ai/resume_download.sh
echo ""
echo "Press any key to close."
read -n 1
