/**
 * Unified CHEESE trailer pipeline inside Cheese Studio.
 * Modes: pro (v4) · reassemble · export-clips
 */
const path = require('path');
const fs = require('fs');
const { renderCheeseTrailerV4 } = require('./trailer-render-v4');
const { reassembleFromClipFolder, writeEditorExportManifest } = require('./trailer-assemble');

const DEFAULT_ASSETS = path.join(__dirname, '..', '..', 'assets', 'cheese-script-scenes');

function discoverClips(workDir) {
  const sceneDirs = fs.readdirSync(workDir)
    .filter((d) => /^scene_\d+$/.test(d))
    .sort((a, b) => parseInt(a.split('_')[1], 10) - parseInt(b.split('_')[1], 10));
  const sceneClips = sceneDirs
    .map((d) => path.join(workDir, d, 'scene.mp4'))
    .filter((p) => fs.existsSync(p));

  if (sceneClips.length >= 2) return sceneClips;

  const numbered = [];
  for (let i = 1; i <= 48; i++) {
    const p = path.join(workDir, `clip_${i}`, 'clip.mp4');
    if (fs.existsSync(p)) numbered.push(p);
  }
  return numbered;
}

async function runTrailerPipeline({
  mode = 'pro',
  assetsRoot = DEFAULT_ASSETS,
  outputPath,
  workDir,
  apiKey = '',
  clipFolder = null,
  aspectRatio = '16:9',
  resolution = '1080p',
  imageFit = 'fit',
  sceneCrossfadeSec = 0.65,
  onProgress = console.log
}) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });

  if (mode === 'export-clips') {
    const folder = clipFolder || workDir;
    const clipPaths = discoverClips(folder);
    if (!clipPaths.length) throw new Error(`No clips found in ${folder}`);
    const manifest = writeEditorExportManifest({
      clipPaths,
      outputDir: path.join(workDir, 'editor_export'),
      projectName: 'CHEESE_Blockchain_Trailer'
    });
    onProgress(`Exported ${clipPaths.length} clips for external editor`);
    return { mode, clipCount: clipPaths.length, ...manifest };
  }

  if (mode === 'reassemble') {
    const folder = clipFolder || workDir;
    const clipPaths = discoverClips(folder);
    if (!clipPaths.length) throw new Error(`No clips found in ${folder}`);
    onProgress(`Reassembling ${clipPaths.length} clips with crossfades…`);
    const result = await reassembleFromClipFolder({
      clipPaths,
      outputPath,
      workDir: path.join(workDir, 'reassemble'),
      crossfadeSec: sceneCrossfadeSec
    });
    return { mode, ...result, clipPaths };
  }

  // mode === 'pro' (default v4)
  return renderCheeseTrailerV4({
    assetsRoot,
    outputPath,
    workDir,
    apiKey,
    aspectRatio,
    resolution,
    imageFit,
    sceneCrossfadeSec,
    onProgress
  });
}

module.exports = { runTrailerPipeline, discoverClips, DEFAULT_ASSETS };
