/**
 * CHEESE Blockchain investor trailer — precise script + dual image set render.
 * Alternates Set A (cinematic) / Set B (photoreal) per scene; alive motion on every still.
 */
const path = require('path');
const fs = require('fs');
const { parseScenes, toScriptLines } = require('./text-to-video');
const { synthesizeLines } = require('./tts');
const { composeSceneClip, concatenateSceneClips, imageToBackgroundVideo } = require('./video');
const { getBrandKit, toSubtitleStyle } = require('./brand-kit');
const { resolveDimensions } = require('../utils/video-dimensions');
const { getDuration } = require('../utils/ffmpeg');
const { getLocalEngineStatus, generateVideoLocal } = require('./local-ai-video');
const SCENE_FILES = [
  'scene01-hook.png',
  'scene02-problem.png',
  'scene03-revelation.png',
  'scene04-farmers-consensus.png',
  'scene05-notary.png',
  'scene06-wallet.png',
  'scene07-dex.png',
  'scene08-nch-coin.png',
  'scene09-games.png',
  'scene10-studio.png',
  'scene11-investor-close.png',
  'scene12-cta.png'
];

/** Split VO into short caption lines (~7 words) so subtitles never overflow. */
function splitVoIntoCaptionLines(vo) {
  const chunks = String(vo || '')
    .split(/(?<=[.!?])\s+/)
    .flatMap((s) => s.trim())
    .filter(Boolean);
  const out = [];
  for (const chunk of chunks) {
    const words = chunk.split(/\s+/);
    let buf = [];
    for (const w of words) {
      buf.push(w);
      if (buf.length >= 7) {
        out.push(buf.join(' '));
        buf = [];
      }
    }
    if (buf.length) out.push(buf.join(' '));
  }
  return out.length ? out : [vo];
}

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

async function resolveAliveBackground({
  imagePath,
  sceneWorkDir,
  sceneIndex,
  visual,
  durationSec,
  dims,
  localVideoUrl,
  videoEngine,
  useLtx
}) {
  const bgPath = path.join(sceneWorkDir, 'bg.mp4');
  const motionPreset = sceneIndex;

  if (useLtx) {
    try {
      const engine = await getLocalEngineStatus(localVideoUrl);
      if (engine.running) {
        const prompt = `${visual || 'cinematic vertical scene'}. Slow cinematic camera motion, alive atmosphere, futuristic, smooth parallax, photoreal lighting.`;
        const ltxDur = Math.min(Math.max(durationSec, 4), 8);
        await generateVideoLocal({
          url: localVideoUrl,
          mode: 'image',
          imagePath,
          prompt: prompt.slice(0, 400),
          durationSec: ltxDur,
          width: dims.ltxWidth,
          height: dims.ltxHeight,
          outputPath: bgPath,
          timeoutMs: 3 * 60 * 1000
        });
        const stat = fs.statSync(bgPath);
        if (stat.size > 50000) {
          const dur = await getDuration(bgPath);
          if (dur > 1) return { path: bgPath, type: 'video', source: 'local-ltx-image' };
        }
        console.warn(`[scene ${sceneIndex + 1}] LTX output invalid, using alive Ken Burns`);
      }
    } catch (e) {
      console.warn(`[scene ${sceneIndex + 1}] LTX image motion fallback:`, e.message);
    }
  }

  await imageToBackgroundVideo({
    imagePath,
    durationSec,
    outputPath: bgPath,
    dims,
    motionPreset
  });
  return { path: bgPath, type: 'video', source: 'alive-ken-burns' };
}

/**
 * Render full 12-scene trailer.
 * @param {object} opts
 * @param {string} opts.assetsRoot - path to cheese-script-scenes folder
 * @param {string} opts.outputPath - final MP4 path
 * @param {string} opts.workDir
 * @param {string} opts.apiKey
 * @param {string} opts.localVideoUrl
 * @param {string} opts.videoEngine - auto|local|off
 * @param {function} opts.onProgress - (msg) => void
 */
async function renderCheeseTrailer({
  assetsRoot,
  outputPath,
  workDir,
  apiKey,
  localVideoUrl = 'http://127.0.0.1:8765',
  videoEngine = 'auto',
  brandKitId = 'futuristic-gold',
  onProgress = console.log
}) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });

  const scriptPath = path.join(assetsRoot, 'CHEESE_BLOCKCHAIN_SCRIPT.txt');
  const setA = path.join(assetsRoot, 'set-a-cinematic-3d');
  const setB = path.join(assetsRoot, 'set-b-photoreal-4d');

  const scriptBody = loadScriptBody(scriptPath);
  const scenes = parseScenes(scriptBody);
  if (scenes.length < 12) {
    throw new Error(`Expected 12 scenes in script, got ${scenes.length}`);
  }

  const dims = resolveDimensions({ resolution: '1080p', aspectRatio: '9:16' });
  const brandKit = getBrandKit(brandKitId);
  const subtitleStyle = toSubtitleStyle(brandKit);
  const bgColorHex = brandKit.bgColor || '0x050810';
  const useLtx = videoEngine !== 'off';

  const clipPaths = [];

  for (let i = 0; i < 12; i++) {
    const scene = scenes[i];
    const sceneNum = i + 1;
    const imageDir = i % 2 === 0 ? setA : setB;
    const setLabel = i % 2 === 0 ? 'A' : 'B';
    const imagePath = path.join(imageDir, SCENE_FILES[i]);

    if (!fs.existsSync(imagePath)) {
      throw new Error(`Missing image: ${imagePath}`);
    }

    onProgress(`Scene ${sceneNum}/12 — Set ${setLabel} — voice…`);
    const sceneWorkDir = path.join(workDir, `scene_${i}`);
    if (!fs.existsSync(sceneWorkDir)) fs.mkdirSync(sceneWorkDir, { recursive: true });

    const vo = scene.voLines.join(' ');
    const captionLines = splitVoIntoCaptionLines(vo);
    const lines = toScriptLines(captionLines, 'narrator');
    const segments = await synthesizeLines(lines, sceneWorkDir, 'narrator', apiKey);
    await applyBrandKitToSegments(segments, brandKitId);

    let segDur = 0;
    for (const s of segments) {
      try { segDur += await getDuration(s.path) + 0.1; } catch (_) { segDur += 2; }
    }
    const sceneDur = Math.max(segDur + 0.5, 6);

    onProgress(`Scene ${sceneNum}/12 — Set ${setLabel} — alive motion…`);
    const bg = await resolveAliveBackground({
      imagePath,
      sceneWorkDir,
      sceneIndex: i,
      visual: scene.visual,
      durationSec: sceneDur,
      dims,
      localVideoUrl,
      videoEngine,
      useLtx
    });

    const sceneClip = path.join(sceneWorkDir, 'clip.mp4');
    onProgress(`Scene ${sceneNum}/12 — Set ${setLabel} — compose + subtitles…`);
    await composeSceneClip({
      backgroundPath: bg.path,
      backgroundType: bg.type,
      segments,
      outputPath: sceneClip,
      workDir: sceneWorkDir,
      subtitleStyle,
      bgColorHex,
      dims
    });
    clipPaths.push(sceneClip);
  }

  onProgress('Stitching 12 scenes with crossfades…');
  await concatenateSceneClips({
    clipPaths,
    outputPath,
    workDir,
    crossfadeSec: 0.4
  });

  onProgress(`Done: ${outputPath}`);
  return { outputPath, sceneCount: 12 };
}

module.exports = { renderCheeseTrailer, SCENE_FILES, splitVoIntoCaptionLines };
