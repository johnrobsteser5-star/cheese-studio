#!/usr/bin/env node
/**
 * Render CHEESE Blockchain investor trailer from script + Set A/B images.
 * Usage: node scripts/render-cheese-trailer.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { renderCheeseTrailer } = require('../server/services/trailer-render');

const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, 'assets', 'cheese-script-scenes');
const OUTPUT_DIR = path.join(ROOT, 'output');

async function main() {
  const id = uuidv4().slice(0, 8);
  const workDir = path.join(OUTPUT_DIR, `trailer_${id}`);
  const outputPath = path.join(OUTPUT_DIR, `CHEESE_BLOCKCHAIN_TRAILER_${id}.mp4`);

  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const apiKey = process.env.OPENAI_API_KEY || '';
  const localVideoUrl = process.env.LOCAL_AI_VIDEO_URL || 'http://127.0.0.1:8765';
  // Ken Burns alive motion (fast + reliable). Set TRAILER_USE_LTX=1 to try LTX per scene.
  const videoEngine = process.env.TRAILER_USE_LTX === '1' ? 'auto' : 'off';

  console.log('🧀 CHEESE Blockchain Trailer Render');
  console.log('   Script + Set A/B images · alive motion · futuristic audio');
  console.log('   Output:', outputPath);
  console.log('');

  const start = Date.now();
  await renderCheeseTrailer({
    assetsRoot: ASSETS,
    outputPath,
    workDir,
    apiKey,
    localVideoUrl,
    videoEngine,
    brandKitId: 'futuristic-gold',
    onProgress: (msg) => console.log(`[${Math.round((Date.now() - start) / 1000)}s]`, msg)
  });

  const stats = fs.statSync(outputPath);
  console.log('');
  console.log('✅ Trailer complete');
  console.log('   File:', outputPath);
  console.log('   Size:', (stats.size / 1024 / 1024).toFixed(1), 'MB');
}

main().catch((e) => {
  console.error('❌ Render failed:', e.message);
  process.exit(1);
});
