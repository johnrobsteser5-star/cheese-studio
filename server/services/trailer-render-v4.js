/**
 * CHEESE trailer v4 — production quality inside Cheese Studio.
 * 12 scenes · Set A + Set B per scene · FULL voiceover + captions · whole images · xfade transitions.
 */
const path = require('path');
const fs = require('fs');
const { parseScenes, toScriptLines } = require('./text-to-video');
const { synthesizeLines } = require('./tts');
const { composeDualImageSceneClip, concatenateSceneClips } = require('./video');
const { getBrandKit, toSubtitleStyle } = require('./brand-kit');
const { resolveDimensions } = require('../utils/video-dimensions');
const { hasAudioStream, getDuration } = require('../utils/ffmpeg');
const { SCENE_FILES, splitVoIntoCaptionLines } = require('./trailer-render');
const { getAudioDuration } = require('./trailer-assemble');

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

async function renderCheeseTrailerV4({
  assetsRoot,
  outputPath,
  workDir,
  apiKey,
  brandKitId = 'futuristic-gold',
  aspectRatio = '16:9',
  resolution = '1080p',
  imageFit = 'fit',
  sceneCrossfadeSec = 0.65,
  dualCrossfadeSec = 0.55,
  skipFinalConcat = false,
  onProgress = console.log
}) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });

  const scriptPath = path.join(assetsRoot, 'CHEESE_BLOCKCHAIN_SCRIPT.txt');
  const setA = path.join(assetsRoot, 'set-a-cinematic-3d');
  const setB = path.join(assetsRoot, 'set-b-photoreal-4d');

  const scenes = parseScenes(loadScriptBody(scriptPath));
  if (scenes.length < 12) throw new Error(`Expected 12 scenes, got ${scenes.length}`);

  const dims = resolveDimensions({ resolution, aspectRatio });
  const brandKit = getBrandKit(brandKitId);
  const subtitleStyle = toSubtitleStyle(brandKit);
  const bgColorHex = brandKit.bgColor || '0x050810';

  const clipPaths = [];

  for (let i = 0; i < 12; i++) {
    const scene = scenes[i];
    const sceneNum = i + 1;
    const fullVo = scene.voLines.join(' ').trim();
    const captionLines = splitVoIntoCaptionLines(fullVo);
    const imageA = path.join(setA, SCENE_FILES[i]);
    const imageB = path.join(setB, SCENE_FILES[i]);
    if (!fs.existsSync(imageA)) throw new Error(`Missing Set A: ${imageA}`);
    if (!fs.existsSync(imageB)) throw new Error(`Missing Set B: ${imageB}`);

    onProgress(`Scene ${sceneNum}/12 — full voiceover (${captionLines.length} lines)…`);
    const clipWorkDir = path.join(workDir, `scene_${sceneNum}`);
    if (!fs.existsSync(clipWorkDir)) fs.mkdirSync(clipWorkDir, { recursive: true });

    const scriptLines = toScriptLines(captionLines, 'narrator');
    const segments = await synthesizeLines(scriptLines, clipWorkDir, 'narrator', apiKey);
    const silent = segments.filter((s) => s.voiced === false);
    if (silent.length) {
      throw new Error(
        `Scene ${sceneNum}: voiceover engine unavailable (got silent placeholder). ` +
        `Install edge-tts (pip3 install edge-tts) or a working OpenAI key, then re-render.`
      );
    }
    const engineUsed = segments[0]?.engine || 'unknown';
    onProgress(`Scene ${sceneNum}/12 — voice via ${engineUsed}`);
    await applyBrandKitToSegments(segments, brandKitId);

    const clipOut = path.join(clipWorkDir, 'scene.mp4');
    onProgress(`Scene ${sceneNum}/12 — Set A ↔ Set B dissolve + captions…`);
    await composeDualImageSceneClip({
      imageA,
      imageB,
      segments,
      outputPath: clipOut,
      workDir: clipWorkDir,
      subtitleStyle,
      bgColorHex,
      dims,
      imageFit,
      crossfadeSec: dualCrossfadeSec
    });

    if (!(await hasAudioStream(clipOut))) {
      throw new Error(`Scene ${sceneNum} has no audio`);
    }
    const ad = await getAudioDuration(clipOut);
    const vd = await getDuration(clipOut);
    if (!ad || ad < 1) throw new Error(`Scene ${sceneNum} audio truncated (${ad}s)`);
    onProgress(`Scene ${sceneNum}/12 — ok (${vd.toFixed(1)}s video, ${ad.toFixed(1)}s audio)`);
    clipPaths.push(clipOut);
  }

  if (skipFinalConcat) {
    onProgress(`12 scenes ready — skipping final stitch`);
    return { outputPath: null, clipCount: 12, clipPaths, workDir };
  }

  onProgress(`Stitching 12 scenes with smooth crossfades (${sceneCrossfadeSec}s)…`);
  const stitchDir = path.join(workDir, 'stitch');
  await concatenateSceneClips({
    clipPaths,
    outputPath,
    workDir: stitchDir,
    crossfadeSec: sceneCrossfadeSec
  });

  if (!(await hasAudioStream(outputPath))) {
    throw new Error('Final trailer has no audio track');
  }
  const finalAudioDur = await getAudioDuration(outputPath);
  if (!finalAudioDur || finalAudioDur < 30) {
    throw new Error(`Final audio too short (${finalAudioDur}s)`);
  }

  onProgress(`Done: ${outputPath} (${finalAudioDur.toFixed(1)}s audio)`);
  return { outputPath, clipCount: 12, clipPaths, audioDurationSec: finalAudioDur };
}

module.exports = { renderCheeseTrailerV4 };
