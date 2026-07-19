#!/usr/bin/env node
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { renderCheeseTrailerV2 } = require('../server/services/trailer-render-v2');
const { hasAudioStream } = require('../server/utils/ffmpeg');

const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, 'assets', 'cheese-script-scenes');
const OUTPUT_DIR = path.join(ROOT, 'output');

async function main() {
  const id = uuidv4().slice(0, 8);
  const workDir = path.join(OUTPUT_DIR, `trailer_v2_${id}`);
  const outputPath = path.join(OUTPUT_DIR, `CHEESE_BLOCKCHAIN_TRAILER_v2_${id}.mp4`);

  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  console.log('🧀 CHEESE Trailer v2 — 24 static images (A+B per scene) + full audio');
  console.log('   Output:', outputPath);
  console.log('');

  const start = Date.now();
  await renderCheeseTrailerV2({
    assetsRoot: ASSETS,
    outputPath,
    workDir,
    apiKey: process.env.OPENAI_API_KEY || '',
    onProgress: (msg) => console.log(`[${Math.round((Date.now() - start) / 1000)}s]`, msg)
  });

  const stats = fs.statSync(outputPath);
  const hasAudio = await hasAudioStream(outputPath);
  console.log('');
  console.log('✅ Trailer v2 complete');
  console.log('   File:', outputPath);
  console.log('   Size:', (stats.size / 1024 / 1024).toFixed(1), 'MB');
  console.log('   Audio track:', hasAudio ? 'YES ✓' : 'MISSING ✗');
}

main().catch((e) => {
  console.error('❌ Render failed:', e.message);
  process.exit(1);
});
