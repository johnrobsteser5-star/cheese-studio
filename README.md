# Cheese Studio

Personal AI video studio (rotgen-style) — **unlimited, no subscriptions, no credit limits.**

## Features (all functional)

| Mode | What it does |
|------|----------------|
| **Brainrot / Teaches / Storytelling** | GPT script → TTS → gameplay-style MP4 with subtitles |
| **Batch Queue** | Queue many topics in one click (studio render queue) |
| **AI Expert Models** | Director, Story Architect, Edu Master, Ad Copy Pro, Comedy Writer |
| **Storyboards** | AI shot-plan generator with scene beats + voiceover hints |
| **Campaign Mode** | Seed one concept and auto-generate multiple video topic variants |
| **Motion Transfer** | AI provider when configured, otherwise local motion composite |
| **Image to Video** | Local on-device LTX-Video (Apple Silicon) or Replicate when configured, otherwise Ken Burns + AI narration |
| **Text to Video** | Paste script → AI voice + burned-in captions |
| **Custom Editor** | Write lines → export full video |
| **Timeline Editor** | Shot-by-shot captions, durations, camera moves, transitions, voiceover |
| **Brand Kits** | Subtitle style, colors, and audio mood presets |
| **Reference image** | DALL-E 3 character art (OpenAI key) |
| **Library** | Preview + download all videos |

## Quick start

```bash
cd /Users/cheeseblockchain/CascadeProjects/cheese-studio
npm install
# Optional free voices (if no OpenAI):
pip3 install edge-tts
npm run dev
```

Open **http://localhost:5173**

If you ever have stale-process/port conflicts, run:

```bash
npm run dev:fresh
```

This starts a clean instance at **http://localhost:5175** with API on **http://localhost:3850**.

## API keys (`.env`)

```bash
OPENAI_API_KEY=sk-...   # Scripts + TTS + DALL-E (recommended)
REPLICATE_API_TOKEN=r8_... # Optional real AI image-to-video provider
REPLICATE_IMAGE_TO_VIDEO_MODEL=stability-ai/stable-video-diffusion
# Optional: only set when you have a compatible Replicate motion-transfer model/version
REPLICATE_MOTION_TRANSFER_MODEL=
```

OpenAI TTS is used first when the key is set. Without it, the app tries `edge-tts` (free) then macOS `say`.
Replicate is used first for Image-to-Video and compatible Motion Transfer models when configured. If the provider is unavailable, Cheese Studio falls back to local ffmpeg rendering so generation still completes.
Use **Settings → Check Cloud AI** to verify OpenAI and Replicate connectivity. For fully cloud-AI-powered generation, OpenAI must be connected for scripts/voice/metadata and Replicate must be connected for real AI video generation.

**ffmpeg** is bundled via `ffmpeg-static` — no Homebrew required.

## Local AI video on Apple Silicon (free, offline, unlimited)

Generate real AI video on your own Mac (M-series) with no cloud, no token, no per-clip cost — using the LTX-Video diffusion model.

```bash
# One-time install (creates an isolated Python env; ~a few hundred MB)
npm run local-ai:setup

# Start the local AI engine (keep this terminal open while generating)
npm run local-ai
```

Then in **Settings → Video engine**, choose **Auto** (uses local when running) or **Local only**. Use **Image to Video** (or generate a reference image first) — Cheese Studio sends the image to the local engine and gets back a real AI-generated clip.

- First generation also downloads the model weights (~a few GB) — one time.
- Generation runs on the Apple GPU (MPS); expect ~30s–a few minutes per short clip.
- Recommended: 16 GB+ unified memory. Tested target: M5 / 24 GB.
- Engine precedence is controlled by `VIDEO_ENGINE` (`auto` / `local` / `cloud`) and the worker URL by `LOCAL_AI_VIDEO_URL`.
- If the engine isn't running, the app automatically falls back to cloud (if a Replicate token is set) or the built-in animated renderer.

## Personal use

- No Stripe, no credits UI, no paywalls
- Videos saved under `output/`
- Unlimited generations
