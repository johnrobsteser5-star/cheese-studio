#!/bin/bash
cd "$(dirname "$0")/../.." || exit 1
npm run local-ai:download-curl
echo ""
echo "Press any key to close."
read -n 1
