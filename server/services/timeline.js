const path = require('path');
const fs = require('fs');
const { ffmpeg, getDuration } = require('../utils/ffmpeg');
const { getBrandKit } = require('./brand-kit');
const { synthesizeOne } = require('./tts');
const { resolveDimensions, buildCameraMoveVF } = require('../utils/video-dimensions');
const { fetchStockVideo, fetchStockPhoto, visualToQuery } = require('./stock-footage');
const { generateVideoLocal } = require('./local-ai-video');
const { imageToBackgroundVideo } = require('./video');

function safeText(t = '') {
  return String(t)
    .replace(/[':=%\\]/g, ' ')
    .replace(/[\x00-\x1f]/g, '')
    .trim()
    .slice(0, 80);
}

async function resolveShotBackground({ shot, index, workDir, dims, opts }) {
  const { visualSource = 'captions', apiKey, localVideoUrl, videoEngine, hasPexels, referenceImagePath } = opts;
  const dur = Math.max(Number(shot.duration) || 3, 0.5);

  if (referenceImagePath && fs.existsSync(referenceImagePath)) {
    const out = path.join(workDir, `shot_${index}_ref.mp4`);
    await imageToBackgroundVideo({ imagePath: referenceImagePath, outputPath: out, durationSec: dur, dims });
    return { path: out, hasAudio: false };
  }

  if (visualSource === 'stock' && hasPexels) {
    const query = visualToQuery(shot.visualQuery || shot.text || shot.voiceover || 'cinematic');
    try {
      const stockVid = path.join(workDir, `shot_${index}_stock.mp4`);
      const p = await fetchStockVideo({ query, outputPath: stockVid, pickIndex: index });
      if (p) return { path: p, hasAudio: false };
      const stockImg = path.join(workDir, `shot_${index}_stock.jpg`);
      const photo = await fetchStockPhoto({ query, outputPath: stockImg, pickIndex: index });
      if (photo) {
        const out = path.join(workDir, `shot_${index}_stock_kb.mp4`);
        await imageToBackgroundVideo({ imagePath: photo, outputPath: out, durationSec: dur, dims });
        return { path: out, hasAudio: false };
      }
    } catch (_) {}
  }

  if (visualSource === 'ai' && localVideoUrl) {
    try {
      const engine = opts.localRunning;
      if (engine) {
        const prompt = (shot.visualQuery || shot.text || shot.voiceover || 'cinematic vertical b-roll').slice(0, 300);
        const ltxPath = path.join(workDir, `shot_${index}_ltx.mp4`);
        await generateVideoLocal({
          url: localVideoUrl,
          mode: 'text',
          prompt: `${prompt}. Cinematic vertical video, smooth motion.`,
          durationSec: Math.min(Math.max(dur, 3), 8),
          width: dims.ltxWidth,
          height: dims.ltxHeight,
          outputPath: ltxPath
        });
        return { path: ltxPath, hasAudio: false };
      }
      if (videoEngine === 'ai') throw new Error('LTX not running');
    } catch (e) {
      console.warn(`[timeline shot ${index + 1}] AI visual failed:`, e.message);
    }
  }

  return { path: null, hasAudio: false };
}

async function buildShotVideo({ shot, index, workDir, brandKit, apiKey, dims, renderOpts }) {
  const dur = Math.max(Number(shot.duration) || 3, 0.5);
  const bgColor = brandKit.bgColor || '0x0a0a0a';
  const moveVf = buildCameraMoveVF(shot.cameraMove, dims);
  const fontSize = brandKit.subtitleFontSize || 32;
  const marginV = brandKit.subtitleMarginV || 140;
  const txtColor = shot.textColor || 'white';
  const { width, height } = dims;

  const rawPath = path.join(workDir, `shot_${index}_raw.mp4`);
  const shotPath = path.join(workDir, `shot_${index}.mp4`);
  const audioPath = path.join(workDir, `shot_${index}_audio.mp3`);

  const bg = await resolveShotBackground({
    shot, index, workDir, dims, opts: renderOpts
  });

  let vfChain = moveVf;
  if (shot.text?.trim()) {
    const txt = safeText(shot.text);
    vfChain += `,drawtext=text='${txt}':fontcolor=${txtColor}:fontsize=${fontSize}:x=(w-tw)/2:y=h-${marginV}:box=1:boxcolor=black@0.45:boxborderw=10`;
  }

  if (bg.path && fs.existsSync(bg.path)) {
    await ffmpeg([
      '-y', '-stream_loop', '-1', '-i', bg.path,
      '-t', String(dur),
      '-vf', `${dims.scaleCropVF},${vfChain}`,
      '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      rawPath
    ]);
  } else {
    await ffmpeg([
      '-y', '-f', 'lavfi', '-i', `color=c=${bgColor}:s=${width}x${height}:d=${dur}`,
      '-vf', vfChain,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      rawPath
    ]);
  }

  if (shot.voiceover?.trim()) {
    await synthesizeOne(shot.voiceover.trim(), 'en-US-JennyNeural', audioPath, apiKey, 'narrator');
    const audioDur = await getDuration(audioPath);
    const finalDur = Math.max(dur, audioDur + 0.2);
    if (finalDur > dur + 0.05 && !bg.path) {
      const extPath = path.join(workDir, `shot_${index}_ext.mp4`);
      await ffmpeg([
        '-y', '-f', 'lavfi', '-i', `color=c=${bgColor}:s=${width}x${height}:d=${finalDur}`,
        '-vf', vfChain,
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', extPath
      ]);
      await ffmpeg(['-y', '-i', extPath, '-i', audioPath, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-shortest', shotPath]);
    } else if (finalDur > dur + 0.05 && bg.path) {
      await ffmpeg([
        '-y', '-stream_loop', '-1', '-i', bg.path, '-i', audioPath,
        '-t', String(finalDur),
        '-vf', `${dims.scaleCropVF},${vfChain}`,
        '-map', '0:v', '-map', '1:a',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
        shotPath
      ]);
    } else {
      await ffmpeg(['-y', '-i', rawPath, '-i', audioPath, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-shortest', shotPath]);
    }
  } else {
    await ffmpeg([
      '-y', '-i', rawPath,
      '-f', 'lavfi', '-i', `anullsrc=r=44100:cl=stereo:d=${dur}`,
      '-map', '0:v', '-map', '1:a',
      '-c:v', 'copy', '-c:a', 'aac', '-shortest',
      shotPath
    ]);
  }
  return shotPath;
}

async function applyTransition({ fileA, fileB, transition, workDir, index }) {
  if (!transition || transition === 'cut') return [fileA, fileB];

  if (transition === 'fade') {
    const durA = await getDuration(fileA);
    const fadeDur = 0.4;
    const fadeOutStart = Math.max(0, durA - fadeDur);
    const fadeOutPath = path.join(workDir, `trans_${index}_out.mp4`);
    const fadeInPath = path.join(workDir, `trans_${index}_in.mp4`);

    await ffmpeg([
      '-y', '-i', fileA,
      '-vf', `fade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeDur}`,
      '-af', `afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeDur}`,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
      fadeOutPath
    ]);
    await ffmpeg([
      '-y', '-i', fileB,
      '-vf', `fade=t=in:st=0:d=${fadeDur}`,
      '-af', `afade=t=in:st=0:d=${fadeDur}`,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
      fadeInPath
    ]);
    return [fadeOutPath, fadeInPath];
  }
  return [fileA, fileB];
}

async function composeTimelineVideo({
  shots,
  outputPath,
  workDir,
  brandKitId = 'neon-dark',
  apiKey,
  resolution = '1080p',
  aspectRatio = '9:16',
  localVideoUrl,
  videoEngine = 'auto',
  hasPexels = false,
  localRunning = false
}) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
  if (!shots?.length) throw new Error('No shots provided');

  const brandKit = getBrandKit(brandKitId);
  const dims = resolveDimensions({ resolution, aspectRatio });
  const shotFiles = [];

  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    let referenceImagePath = null;
    if (shot.referenceImage && fs.existsSync(shot.referenceImage)) {
      referenceImagePath = shot.referenceImage;
    }
    const shotPath = await buildShotVideo({
      shot,
      index: i,
      workDir,
      brandKit,
      apiKey,
      dims,
      renderOpts: {
        visualSource: shot.visualSource || 'captions',
        apiKey,
        localVideoUrl,
        videoEngine,
        hasPexels,
        localRunning,
        referenceImagePath
      }
    });
    shotFiles.push(shotPath);
  }

  const withTransitions = [];
  for (let i = 0; i < shotFiles.length; i++) {
    if (i === 0) { withTransitions.push(shotFiles[i]); continue; }
    const transition = shots[i].transitionIn || 'cut';
    const [prev, cur] = await applyTransition({
      fileA: withTransitions[withTransitions.length - 1],
      fileB: shotFiles[i],
      transition,
      workDir,
      index: i
    });
    withTransitions[withTransitions.length - 1] = prev;
    withTransitions.push(cur);
  }

  const listPath = path.join(workDir, 'timeline_list.txt');
  fs.writeFileSync(listPath, withTransitions.map((f) => `file '${path.resolve(f).replace(/'/g, "'\\''")}'`).join('\n'));
  await ffmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', outputPath]);
  return { outputPath };
}

module.exports = { composeTimelineVideo };
