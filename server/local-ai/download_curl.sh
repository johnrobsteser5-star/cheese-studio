#!/bin/bash
# Download LTX-Video pipeline files one-by-one with curl resume.
# Tries multiple HuggingFace mirrors when huggingface.co is unreachable.
set -euo pipefail
cd "$(dirname "$0")"

REPO="Lightricks/LTX-Video"
REV="main"
MODEL_DIR="$(pwd)/models/LTX-Video"

# Override with: HF_MIRROR=https://hf-mirror.com npm run local-ai:download-curl
if [ -n "${HF_MIRROR:-}" ]; then
  MIRRORS=("$HF_MIRROR")
else
  MIRRORS=(
    "https://huggingface.co"
    "https://hf-mirror.com"
  )
fi

# path|expected_bytes
FILES=(
  "model_index.json|412"
  "scheduler/scheduler_config.json|418"
  "tokenizer/added_tokens.json|2593"
  "tokenizer/special_tokens_map.json|2543"
  "tokenizer/spiece.model|791656"
  "tokenizer/tokenizer_config.json|20618"
  "text_encoder/config.json|781"
  "text_encoder/model.safetensors.index.json|19886"
  "text_encoder/model-00001-of-00004.safetensors|4989319680"
  "text_encoder/model-00002-of-00004.safetensors|4999830656"
  "text_encoder/model-00003-of-00004.safetensors|4865612720"
  "text_encoder/model-00004-of-00004.safetensors|4194506688"
  "transformer/config.json|500"
  "transformer/diffusion_pytorch_model.safetensors.index.json|72060"
  "transformer/diffusion_pytorch_model-00001-of-00002.safetensors|4939189200"
  "transformer/diffusion_pytorch_model-00002-of-00002.safetensors|2754433648"
  "vae/config.json|501"
  "vae/diffusion_pytorch_model.safetensors|1676798532"
)

fmt_bytes() {
  local b=$1
  if [ "$b" -ge 1073741824 ]; then
    awk "BEGIN {printf \"%.1f GB\", $b/1073741824}"
  elif [ "$b" -ge 1048576 ]; then
    awk "BEGIN {printf \"%.0f MB\", $b/1048576}"
  else
    awk "BEGIN {printf \"%.0f KB\", $b/1024}"
  fi
}

pick_mirror() {
  for base in "${MIRRORS[@]}"; do
    if curl -sI --connect-timeout 8 --max-time 15 "${base}" >/dev/null 2>&1; then
      echo "$base"
      return 0
    fi
    echo "   ⚠ cannot reach ${base}" >&2
  done
  return 1
}

download_file() {
  local path="$1"
  local dest="$2"
  local mirror="$3"
  local url="${mirror}/${REPO}/resolve/${REV}/${path}"
  local attempt=1
  local max_attempts=5

  while [ "$attempt" -le "$max_attempts" ]; do
    if curl -L --fail --continue-at - \
      --http1.1 \
      --retry 12 --retry-delay 20 --retry-all-errors \
      --connect-timeout 60 --max-time 0 \
      --speed-time 300 --speed-limit 500 \
      --progress-bar \
      -o "$dest" "$url"; then
      return 0
    fi
    echo "   ⚠ attempt ${attempt}/${max_attempts} failed on ${mirror}" >&2
    attempt=$((attempt + 1))
    sleep 10
  done
  return 1
}

total_bytes=0
done_bytes=0
for entry in "${FILES[@]}"; do
  size="${entry##*|}"
  total_bytes=$((total_bytes + size))
  path="${entry%%|*}"
  dest="${MODEL_DIR}/${path}"
  if [ -f "$dest" ]; then
    have=$(stat -f%z "$dest" 2>/dev/null || stat -c%s "$dest" 2>/dev/null)
    if [ "$have" = "$size" ]; then
      done_bytes=$((done_bytes + size))
    elif [ "$have" -gt 0 ] && [ "$have" -lt "$size" ]; then
      done_bytes=$((done_bytes + have))
    fi
  fi
done

echo "============================================================"
echo " Cheese Studio — LTX pipeline download (curl, resumable)"
echo " Repo:  ${REPO}"
echo " Into:  ${MODEL_DIR}"
echo " Total: ~$(fmt_bytes "$total_bytes") (pipeline only, not full 281 GB repo)"
echo " Done:  ~$(fmt_bytes "$done_bytes") so far"
echo "============================================================"
echo ""
echo ">>> Checking mirrors…"
ACTIVE_MIRROR=$(pick_mirror) || {
  echo ""
  echo "❌ Cannot reach HuggingFace or mirror."
  echo "   Try:"
  echo "   1. Switch network / turn VPN on or off"
  echo "   2. HF_MIRROR=https://hf-mirror.com npm run local-ai:download-curl"
  echo "   3. Test: curl -I https://hf-mirror.com"
  exit 1
}
echo ">>> Using mirror: ${ACTIVE_MIRROR}"
echo ""

mkdir -p "$MODEL_DIR"
idx=0
count=${#FILES[@]}

for entry in "${FILES[@]}"; do
  idx=$((idx + 1))
  path="${entry%%|*}"
  expected="${entry##*|}"
  dest="${MODEL_DIR}/${path}"
  mkdir -p "$(dirname "$dest")"

  if [ -f "$dest" ]; then
    have=$(stat -f%z "$dest" 2>/dev/null || stat -c%s "$dest" 2>/dev/null)
    if [ "$have" = "$expected" ]; then
      echo "[$idx/$count] ✓ skip (complete) $path"
      continue
    fi
    if [ "$have" -gt "$expected" ]; then
      echo "[$idx/$count] ⚠ removing corrupt oversized file $path"
      rm -f "$dest"
      have=0
    fi
    if [ "$have" -gt 0 ]; then
      echo "[$idx/$count] ↻ resume $path ($(fmt_bytes "$have") / $(fmt_bytes "$expected"))"
    else
      echo "[$idx/$count] ↓ download $path ($(fmt_bytes "$expected"))"
    fi
  else
    echo "[$idx/$count] ↓ download $path ($(fmt_bytes "$expected"))"
  fi

  ok=0
  for mirror in "${MIRRORS[@]}"; do
    if download_file "$path" "$dest" "$mirror"; then
      ok=1
      ACTIVE_MIRROR="$mirror"
      break
    fi
    echo "   ⚠ all retries failed via ${mirror}, trying next mirror…"
  done

  if [ "$ok" -ne 1 ]; then
    echo ""
    echo "❌ Failed on: $path (all mirrors)"
    echo "   Your progress is saved. When network is back, run:"
    echo "   npm run local-ai:download-curl"
    echo ""
    echo "   Or force the China/APAC mirror:"
    echo "   HF_MIRROR=https://hf-mirror.com npm run local-ai:download-curl"
    exit 1
  fi

  have=$(stat -f%z "$dest" 2>/dev/null || stat -c%s "$dest" 2>/dev/null)
  if [ "$have" != "$expected" ]; then
    echo "❌ Size mismatch for $path (got $have, expected $expected)"
    exit 1
  fi
  echo "[$idx/$count] ✓ done $path (via ${ACTIVE_MIRROR})"
  echo ""
done

echo "✅ All pipeline files downloaded."
echo "   Model folder: ${MODEL_DIR}"
echo "   Start engine: npm run local-ai"
