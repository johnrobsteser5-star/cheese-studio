const path = require('path');
const fs = require('fs');
const { renderCheeseTrailerV2 } = require('./trailer-render-v2');
const { assembleTrailerWithFades } = require('./trailer-assemble');
const { getAudioDuration } = require('./trailer-assemble');
const { hasAudioStream } = require('../utils/ffmpeg');

/**
 * v3: 24 static images (A+B), fixed audio mux, smooth fade transitions.
 */
async function renderCheeseTrailerV3(opts) {
  const { outputPath, workDir, onProgress = console.log, fadeSec = 0.45, ...rest } = opts;
  const clipsDir = path.join(workDir, 'clips');
  const rawOut = path.join(workDir, 'raw_clips');

  const result = await renderCheeseTrailerV2({
    ...rest,
    outputPath: path.join(workDir, '_skip_final.mp4'),
    workDir: clipsDir,
    skipFinalConcat: true,
    onProgress
  });

  const clipPaths = result.clipPaths || [];
  for (let i = 0; i < clipPaths.length; i++) {
    const ad = await getAudioDuration(clipPaths[i]);
    if (!ad || ad < 0.3) throw new Error(`Clip ${i + 1} audio broken (${ad}s) before assembly`);
  }

  onProgress('Applying smooth fade transitions + mastering audio…');
  const assembled = await assembleTrailerWithFades({
    clipPaths,
    outputPath,
    workDir: rawOut,
    fadeSec
  });

  onProgress(`Done: ${outputPath} (audio ${assembled.audioDurationSec.toFixed(1)}s)`);
  return { ...assembled, outputPath };
}

module.exports = { renderCheeseTrailerV3 };
