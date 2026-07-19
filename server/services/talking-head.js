const fs = require('fs');
const path = require('path');
const { ffmpeg } = require('../utils/ffmpeg');

const DEFAULT_URL = process.env.LOCAL_TALKING_HEAD_URL || 'http://127.0.0.1:8766';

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

async function getTalkingHeadStatus(url) {
  try {
    const res = await withTimeout(fetch(`${baseUrl(url)}/health`), 2500, 'Talking head health');
    if (!res.ok) return { running: false, error: `worker returned ${res.status}` };
    const data = await res.json();
    return {
      running: true,
      wav2lip: !!data.wav2lip,
      device: data.device || null,
      error: data.error || null
    };
  } catch (e) {
    return { running: false, error: e.message };
  }
}

/** Merge segment audio files into one track for lip-sync input. */
async function mergeSegmentAudio(segments, outputPath, workDir) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
  const listPath = path.join(workDir, 'voice_concat.txt');
  fs.writeFileSync(
    listPath,
    segments.map((s) => `file '${path.resolve(s.path).replace(/'/g, "'\\''")}'`).join('\n')
  );
  await ffmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', outputPath]);
  return outputPath;
}

const http = require('http');

function postJsonHttp(targetUrl, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(targetUrl);
    const postData = JSON.stringify(body);
    
    const options = {
      hostname: parsedUrl.hostname,
      port: parsedUrl.port,
      path: parsedUrl.pathname + parsedUrl.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };
    
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        resolve({
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode,
          json: async () => JSON.parse(data)
        });
      });
    });
    
    req.on('error', (err) => { reject(err); });
    
    // Set connection/socket timeout explicitly
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      reject(new Error(`Request timed out after ${timeoutMs}ms`));
    });
    
    req.write(postData);
    req.end();
  });
}

async function generateTalkingHead({
  url,
  imagePath,
  audioPath,
  outputPath,
  width,
  height,
  timeoutMs = 20 * 60 * 1000
}) {
  if (!imagePath || !fs.existsSync(imagePath)) throw new Error('Presenter image missing');
  if (!audioPath || !fs.existsSync(audioPath)) throw new Error('Scene audio missing');

  const res = await postJsonHttp(
    `${baseUrl(url)}/generate`,
    {
      image_path: imagePath,
      audio_path: audioPath,
      output_path: outputPath,
      width,
      height
    },
    timeoutMs
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Talking head worker failed (${res.status})`);
  }
  if (!fs.existsSync(outputPath)) {
    throw new Error('Talking head worker reported success but produced no file');
  }
  return { outputPath, source: data.method || 'talking-head', device: data.device };
}

module.exports = {
  getTalkingHeadStatus,
  generateTalkingHead,
  mergeSegmentAudio,
  DEFAULT_TALKING_HEAD_URL: DEFAULT_URL
};
