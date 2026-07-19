/**
 * CHEESE trailer v2 — 24 static frames (Set A + Set B per scene), full audio, no motion.
 */
const path = require('path');
const fs = require('fs');
const { parseScenes, toScriptLines } = require('./text-to-video');
const { synthesizeLines } = require('./tts');
const { composeStaticSceneClip, concatenateSceneClips } = require('./video');
const { getBrandKit, toSubtitleStyle } = require('./brand-kit');
const { resolveDimensions } = require('../utils/video-dimensions');
const { hasAudioStream } = require('../utils/ffmpeg');
const { SCENE_FILES, splitVoIntoCaptionLines } = require('./trailer-render');

function loadScriptBody(scriptPath) {
  const raw = fs.readFileSync(scriptPath, 'utf8');
  const idx = raw.indexOf('SCENE 1');
  return idx >= 0 ? raw.slice(idx) : raw;
}

async function applyBrandKitToSegments(segments, brandKitId) {
  const kit = getBrandKit(brandKitId);
  segments.forEach((seg) => {
    seg.subtitleStyle = toSubtitleStyle(kit);
    seg.audioBed = kit.audioBed;
    seg.audioBedLevel = kit.audioBedLevel;
  });
}

function splitHalf(lines) {
  const mid = Math.ceil(lines.length / 2);
  return [lines.slice(0, mid), lines.slice(mid)];
}

async function renderCheeseTrailerV2({
  assetsRoot,
  outputPath,
  workDir,
  apiKey,
  brandKitId = 'futuristic-gold',
  skipFinalConcat = false,
  onProgress = console.log
}) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });

  const scriptPath = path.join(assetsRoot, 'CHEESE_BLOCKCHAIN_SCRIPT.txt');
  const setA = path.join(assetsRoot, 'set-a-cinematic-3d');
  const setB = path.join(assetsRoot, 'set-b-photoreal-4d');

  const scenes = parseScenes(loadScriptBody(scriptPath));
  if (scenes.length < 12) throw new Error(`Expected 12 scenes, got ${scenes.length}`);

  const dims = resolveDimensions({ resolution: '1080p', aspectRatio: '9:16' });
  const brandKit = getBrandKit(brandKitId);
  const subtitleStyle = toSubtitleStyle(brandKit);
  const bgColorHex = brandKit.bgColor || '0x050810';

  const clipPaths = [];
  let clipIndex = 0;

  for (let i = 0; i < 12; i++) {
    const scene = scenes[i];
    const sceneNum = i + 1;
    const captionLines = splitVoIntoCaptionLines(scene.voLines.join(' '));
    const [linesA, linesB] = splitHalf(captionLines);

    const pairs = [
      { set: 'A', dir: setA, lines: linesA.length ? linesA : [captionLines[0] || scene.voLines[0]] },
      { set: 'B', dir: setB, lines: linesB.length ? linesB : [captionLines[captionLines.length - 1] || scene.voLines[0]] }
    ];

    for (const pair of pairs) {
      clipIndex += 1;
      const imagePath = path.join(pair.dir, SCENE_FILES[i]);
      if (!fs.existsSync(imagePath)) throw new Error(`Missing: ${imagePath}`);

      onProgress(`Clip ${clipIndex}/24 — Scene ${sceneNum} Set ${pair.set} — voice…`);
      const clipWorkDir = path.join(workDir, `clip_${clipIndex}`);
      if (!fs.existsSync(clipWorkDir)) fs.mkdirSync(clipWorkDir, { recursive: true });

      const scriptLines = toScriptLines(pair.lines, 'narrator');
      const segments = await synthesizeLines(scriptLines, clipWorkDir, 'narrator', apiKey);
      await applyBrandKitToSegments(segments, brandKitId);

      const clipOut = path.join(clipWorkDir, 'clip.mp4');
      onProgress(`Clip ${clipIndex}/24 — Scene ${sceneNum} Set ${pair.set} — static frame + subs…`);
      await composeStaticSceneClip({
        backgroundPath: imagePath,
        segments,
        outputPath: clipOut,
        workDir: clipWorkDir,
        subtitleStyle,
        bgColorHex,
        dims
      });

      if (!(await hasAudioStream(clipOut))) {
        throw new Error(`Clip ${clipIndex} has no audio — TTS failed`);
      }
      clipPaths.push(clipOut);
    }
  }

  if (!skipFinalConcat) {
    onProgress('Stitching 24 clips (hard concat, audio-safe)…');
    await concatenateSceneClips({
      clipPaths,
      outputPath,
      workDir,
      crossfadeSec: 0
    });

    if (!(await hasAudioStream(outputPath))) {
      throw new Error('Final video has no audio track');
    }

    onProgress(`Done: ${outputPath}`);
    return { outputPath, clipCount: 24, clipPaths };
  }

  onProgress(`Clips ready (${clipPaths.length}) — skipping final concat`);
  return { outputPath: null, clipCount: clipPaths.length, clipPaths };
}

module.exports = { renderCheeseTrailerV2 };
