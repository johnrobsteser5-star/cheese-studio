#!/usr/bin/env node
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { runTrailerPipeline } = require('../server/services/trailer-pipeline');
const { getAudioDuration } = require('../server/services/trailer-assemble');
const { hasAudioStream } = require('../server/utils/ffmpeg');

const ROOT = path.join(__dirname, '..');
const OUTPUT_DIR = path.join(ROOT, 'output');

async function main() {
  const id = uuidv4().slice(0, 8);
  const workDir = path.join(OUTPUT_DIR, `trailer_v4_${id}`);
  const outputPath = path.join(OUTPUT_DIR, `CHEESE_BLOCKCHAIN_TRAILER_v4_${id}.mp4`);

  console.log('🧀 CHEESE Trailer v4 (Cheese Studio Pro)');
  console.log('   12 scenes · full VO · whole images · A↔B dissolve · scene crossfades');
  console.log('   Output:', outputPath);
  console.log('');

  const start = Date.now();
  await runTrailerPipeline({
    mode: 'pro',
    outputPath,
    workDir,
    apiKey: process.env.OPENAI_API_KEY || '',
    aspectRatio: '16:9',
    imageFit: 'fit',
    sceneCrossfadeSec: 0.65,
    onProgress: (msg) => console.log(`[${Math.round((Date.now() - start) / 1000)}s]`, msg)
  });

  const stats = fs.statSync(outputPath);
  const audioDur = await getAudioDuration(outputPath);
  const hasAudio = await hasAudioStream(outputPath);

  console.log('');
  console.log('✅ Trailer v4 complete');
  console.log('   File:', outputPath);
  console.log('   Size:', (stats.size / 1024 / 1024).toFixed(1), 'MB');
  console.log('   Audio:', hasAudio ? `YES (${audioDur?.toFixed(1)}s)` : 'NO');
}

main().catch((e) => {
  console.error('❌ Render failed:', e.message);
  process.exit(1);
});
