const fs = require('fs');

const DEFAULT_URL = process.env.LOCAL_AI_VIDEO_URL || 'http://127.0.0.1:8765';

function baseUrl(url) {
  return (url || DEFAULT_URL).replace(/\/$/, '');
}

function withTimeout(promise, timeoutMs, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out`)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Quick liveness/health probe for the local worker. Never throws. */
async function getLocalEngineStatus(url) {
  try {
    const res = await withTimeout(fetch(`${baseUrl(url)}/health`), 2500, 'Local AI health');
    if (!res.ok) return { running: false, error: `worker returned ${res.status}` };
    const data = await res.json();
    return {
      running: true,
      loaded: !!data.loaded,
      loading: !!data.loading,
      device: data.device || null,
      model: data.model || null,
      error: data.error || null
    };
  } catch (e) {
    return { running: false, error: e.message };
  }
}

async function generateVideoLocal({
  url,
  mode = 'image',
  prompt,
  imagePath,
  durationSec,
  fps = 24,
  width,
  height,
  outputPath,
  timeoutMs = 30 * 60 * 1000
}) {
  if (mode === 'image' && (!imagePath || !fs.existsSync(imagePath))) {
    throw new Error('Local AI image-to-video requires a valid image path');
  }
  const body = {
    mode,
    prompt,
    image_path: imagePath,
    output_path: outputPath,
    duration_sec: Number(durationSec) || 5,
    fps,
    width,
    height,
    steps: 25
  };

  const res = await withTimeout(
    fetch(`${baseUrl(url)}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }),
    timeoutMs,
    'Local AI generation'
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Local AI worker failed (${res.status})`);
  }
  if (!fs.existsSync(outputPath)) {
    throw new Error('Local AI worker reported success but produced no file');
  }
  return { outputPath, source: 'local-ltx', numFrames: data.num_frames, fps: data.fps, device: data.device };
}

module.exports = { getLocalEngineStatus, generateVideoLocal, DEFAULT_LOCAL_AI_URL: DEFAULT_URL };
