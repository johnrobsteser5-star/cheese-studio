#!/usr/bin/env python3
"""Pre-download LTX-Video pipeline weights only (not the full 281 GB repo)."""
import os
import sys

# Must be set before huggingface_hub is imported anywhere.
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
os.environ.setdefault("HF_HUB_ENABLE_HF_TRANSFER", "0")
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")

MODEL_ID = os.environ.get("LTX_MODEL", "Lightricks/LTX-Video")

# Only what diffusers LTXPipeline.from_pretrained() needs (~20–30 GB).
# The full repo also ships every standalone variant (13B dev, distilled, fp8,
# 2B, upscalers, etc.) — ~281 GB total. We skip all of that.
PIPELINE_PATTERNS = [
    "model_index.json",
    "scheduler/*",
    "text_encoder/*",
    "tokenizer/*",
    "transformer/*",
    "vae/*",
]


def main():
    print("=" * 60)
    print("Cheese Studio — pipeline download (HTTP, xet OFF)")
    print(f"Model: {MODEL_ID}")
    print("Downloading diffusers pipeline only (~20–30 GB, not full 281 GB repo)")
    print("Files: model_index, scheduler, text_encoder, tokenizer, transformer, vae")
    print("=" * 60)
    sys.stdout.flush()

    from huggingface_hub import snapshot_download

    path = snapshot_download(
        MODEL_ID,
        allow_patterns=PIPELINE_PATTERNS,
        max_workers=4,
    )
    print("")
    print(f"✅ Pipeline download complete: {path}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        print("\nDownload cancelled — run again to resume from cache.")
        raise SystemExit(1)
    except Exception as e:
        print(f"\n❌ Download failed: {e}")
        if "403" in str(e):
            print(
                "\nThe repo is public — 403 usually means a network/proxy block.\n"
                "Try again from Terminal (not a restricted environment), or:\n"
                "  export HF_HUB_DISABLE_XET=1\n"
                "  npm run local-ai:resume"
            )
        raise SystemExit(1)
