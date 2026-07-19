/**
 * Reliable trailer assembly: smooth fade transitions + guaranteed stereo audio.
 */
const path = require('path');
const fs = require('fs');
const { ffmpeg, getDuration, hasAudioStream, ffprobe } = require('../utils/ffmpeg');

async function getAudioDuration(file) {
  const out = await ffprobe([
    '-v', 'error', '-select_streams', 'a:0',
    '-show_entries', 'stream=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    file
  ]);
  const n = parseFloat(String(out).trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function applySmoothClipFades({ clipPath, outputPath, fadeSec = 0.45 }) {
  const dur = await getDuration(clipPath);
  const audioDur = (await getAudioDuration(clipPath)) || dur;
  const useDur = Math.max(dur, audioDur);
  const fade = Math.min(Math.max(fadeSec, 0.2), useDur / 3);
  const fadeOutStart = Math.max(0, useDur - fade);

  await ffmpeg([
    '-y', '-i', clipPath,
    '-vf', `fade=t=in:st=0:d=${fade.toFixed(3)},fade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fade.toFixed(3)}`,
    '-af', `afade=t=in:st=0:d=${fade.toFixed(3)},afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fade.toFixed(3)},volume=1.8`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '44100',
    '-movflags', '+faststart',
    outputPath
  ]);

  const ad = await getAudioDuration(outputPath);
  if (!ad || ad < 0.5) throw new Error(`Fade step killed audio on ${path.basename(clipPath)}`);
  return outputPath;
}

/**
 * Assemble clips with per-clip fade in/out (smooth dynamic transitions) + concat demuxer.
 * Audio is built as one continuous stereo AAC track — never dropped.
 */
async function assembleTrailerWithFades({ clipPaths, outputPath, workDir, fadeSec = 0.45 }) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });

  const faded = [];
  for (let i = 0; i < clipPaths.length; i++) {
    const out = path.join(workDir, `faded_${i}.mp4`);
    await applySmoothClipFades({ clipPath: clipPaths[i], outputPath: out, fadeSec });
    if (!(await hasAudioStream(out))) throw new Error(`Clip ${i + 1} lost audio after fades`);
    faded.push(out);
  }

  const listPath = path.join(workDir, 'assemble_list.txt');
  fs.writeFileSync(
    listPath,
    faded.map((f) => `file '${path.resolve(f).replace(/'/g, "'\\''")}'`).join('\n')
  );

  await ffmpeg([
    '-y', '-f', 'concat', '-safe', '0', '-i', listPath,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '44100',
    '-movflags', '+faststart',
    outputPath
  ]);

  if (!(await hasAudioStream(outputPath))) {
    throw new Error('Final concat has no audio stream');
  }
  const finalAudioDur = await getAudioDuration(outputPath);
  if (!finalAudioDur || finalAudioDur < 10) {
    throw new Error(`Final audio too short (${finalAudioDur}s) — mux failed`);
  }

  return { outputPath, clipCount: faded.length, audioDurationSec: finalAudioDur };
}

/**
 * Reassemble an existing clip folder (option 3) — no re-TTS.
 */
async function reassembleFromClipFolder({ clipPaths, outputPath, workDir, crossfadeSec = 0.65 }) {
  const { concatenateSceneClips } = require('./video');
  if (!clipPaths?.length) throw new Error('No clips to reassemble');
  for (const p of clipPaths) {
    if (!fs.existsSync(p)) throw new Error(`Missing clip: ${p}`);
    if (!(await hasAudioStream(p))) throw new Error(`Clip has no audio: ${p}`);
  }
  await concatenateSceneClips({ clipPaths, outputPath, workDir, crossfadeSec });
  const ad = await getAudioDuration(outputPath);
  if (!ad || ad < 5) throw new Error(`Reassembled audio too short (${ad}s)`);
  return { outputPath, clipCount: clipPaths.length, audioDurationSec: ad };
}

/** Write a DaVinci / Premiere friendly clip manifest (option 4). */
function writeEditorExportManifest({ clipPaths, outputDir, projectName = 'CHEESE_Trailer' }) {
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  const manifest = {
    project: projectName,
    clipCount: clipPaths.length,
    clips: clipPaths.map((p, i) => ({ index: i + 1, file: path.resolve(p) }))
  };
  const jsonPath = path.join(outputDir, 'editor_manifest.json');
  const txtPath = path.join(outputDir, 'editor_import_list.txt');
  fs.writeFileSync(jsonPath, JSON.stringify(manifest, null, 2));
  fs.writeFileSync(txtPath, clipPaths.map((p) => path.resolve(p)).join('\n'));
  return { jsonPath, txtPath, manifest };
}

module.exports = {
  assembleTrailerWithFades,
  applySmoothClipFades,
  getAudioDuration,
  reassembleFromClipFolder,
  writeEditorExportManifest
};
