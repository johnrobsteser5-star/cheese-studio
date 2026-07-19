const path = require('path');
const fs = require('fs');
const { ffmpeg, getDuration, hasAudioStream, escapeSubPath } = require('../utils/ffmpeg');

function buildSrt(segments, timings) {
  const fmt = (s) => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = Math.floor(s % 60);
    const ms = Math.floor((s % 1) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  };
  return segments
    .map((seg, i) => `${i + 1}\n${fmt(timings[i].start)} --> ${fmt(timings[i].end)}\n${seg.text}\n`)
    .join('\n');
}

// Convert a libass-style colour (&HBBGGRR or &HAABBGGRR) to ASS &HAABBGGRR (8 hex).
function colorToAss(c, fallback = '&H00FFFFFF') {
  if (!c) return fallback;
  let hex = String(c).replace(/^&H/i, '').replace(/&$/, '');
  if (hex.length === 6) hex = '00' + hex;       // add opaque alpha
  if (hex.length !== 8) return fallback;
  return '&H' + hex.toUpperCase();
}

function assTime(s) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const cs = Math.floor((s % 1) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/**
 * Build a proper ASS subtitle file with EXACT 1080x1920 resolution so font sizes
 * are in real pixels (fixes the "subtitles cover the whole screen" bug).
 *
 * Brand-kit font sizes (~30-36) are designed for the old 288px canvas, so we scale
 * them ~2x into pixel space for clean, readable TikTok-style captions.
 */
function buildAss(segments, timings, style = {}, dims = null) {
  const W = dims?.width || 1080;
  const H = dims?.height || 1920;
  const baseFont = Number(style.fontSize) || 32;
  const fontSize = Math.round(Math.min(Math.max(baseFont, 34), 42)); // normal readable captions
  const primary = colorToAss(style.primaryColor, '&H00FFFFFF');
  const outlineCol = colorToAss(style.outlineColor, '&H00000000');
  const bold = style.bold ? -1 : 0; // ASS: -1 = true
  const alignment = style.alignment || 2; // 2 = bottom-center
  const outline = Number(style.outline) || 3;
  const shadow = 1;
  const marginV = Math.round(Number(style.marginV) || 220);
  const marginLR = 120; // keeps text off the edges so it wraps instead of covering screen
  const font = style.fontName || 'Arial';

  const head = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${font},${fontSize},${primary},${outlineCol},&H64000000,${bold},0,0,0,100,100,0,0,1,${outline},${shadow},${alignment},${marginLR},${marginLR},${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
  ].join('\n');

  const events = segments.map((seg, i) => {
    const start = assTime(timings[i].start);
    const end = assTime(timings[i].end);
    const text = String(seg.text || '')
      .replace(/\r?\n/g, '\\N')
      .replace(/\{/g, '(').replace(/\}/g, ')');
    return `Dialogue: 0,${start},${end},Default,,0,0,0,,${text}`;
  }).join('\n');

  return head + '\n' + events + '\n';
}

async function mergeSegmentsToVideo({ segments, outputPath, workDir }) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });

  const listPath = path.join(workDir, 'concat.txt');
  const assPath = path.join(workDir, 'subs.ass');
  const mergedAudio = path.join(workDir, 'merged.mp3');
  const bgPath = path.join(workDir, 'background.mp4');
  const bgAudioPath = path.join(workDir, 'bg_audio.mp4');

  async function applyDurationTarget(seg, idx) {
    if (!seg.targetDuration) return seg.path;
    const current = await getDuration(seg.path);
    const target = Math.max(Number(seg.targetDuration) || 0, current);
    if (target <= current + 0.05) return seg.path;
    const out = path.join(workDir, `line_${idx}_padded.mp3`);
    await ffmpeg([
      '-y',
      '-i',
      seg.path,
      '-af',
      `apad=pad_dur=${Math.max(target - current, 0).toFixed(3)}`,
      '-t',
      target.toFixed(3),
      '-codec:a',
      'libmp3lame',
      '-q:a',
      '4',
      out
    ]);
    seg.path = out;
    return out;
  }

  let t = 0;
  const timings = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    await applyDurationTarget(seg, i);
    const dur = await getDuration(seg.path);
    timings.push({ start: t, end: t + dur });
    t += dur + 0.12;
  }
  const totalDur = Math.max(t, 3);

  const subtitleStyle = segments[0]?.subtitleStyle || {};
  fs.writeFileSync(assPath, buildAss(segments, timings, subtitleStyle));
  fs.writeFileSync(
    listPath,
    segments.map((s) => `file '${path.resolve(s.path).replace(/'/g, "'\\''")}'`).join('\n')
  );
  await ffmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', mergedAudio]);

  const audioBed = segments[0]?.audioBed || 'none';
  const audioBedLevel = Number(segments[0]?.audioBedLevel ?? 0.18);
  const mixedAudio = path.join(workDir, 'mixed.mp3');
  if (audioBed && audioBed !== 'none') {
    const bed1 = path.join(workDir, 'bed_1.wav');
    const bed2 = path.join(workDir, 'bed_2.wav');
    // Multi-harmonic chord beds — each preset is tuned to its mood
    const bedExprs = {
      epic: `0.22*sin(2*PI*110*t)+0.14*sin(2*PI*165*t)+0.09*sin(2*PI*220*t)+0.06*sin(2*PI*73.4*t)`,
      upbeat: `0.18*sin(2*PI*262*t)+0.14*sin(2*PI*330*t)+0.10*sin(2*PI*392*t)+0.07*sin(2*PI*523*t)`,
      lofi: `0.18*sin(2*PI*180*t)+0.06*sin(2*PI*360*t)*(0.55+0.45*sin(2*PI*0.4*t))`,
      chill: `0.14*sin(2*PI*130*t)+0.09*sin(2*PI*195*t)+0.07*sin(2*PI*260*t)+0.04*sin(2*PI*97.5*t)`,
      futuristic: `0.18*sin(2*PI*55*t)+0.14*sin(2*PI*110*t)+0.11*sin(2*PI*220*t)+0.08*sin(2*PI*440*t)*(0.55+0.45*sin(2*PI*0.18*t))+0.06*sin(2*PI*82.5*t)+0.04*sin(2*PI*330*t)`
    };
    const bedExpr = bedExprs[audioBed] || bedExprs.epic;
    await ffmpeg([
      '-y', '-f', 'lavfi', '-i',
      `aevalsrc='${bedExpr}':c=stereo:s=44100:d=${totalDur}`,
      '-c:a', 'pcm_s16le', bed1
    ]);
    await ffmpeg([
      '-y', '-f', 'lavfi', '-i',
      `anoisesrc=color=pink:duration=${totalDur}:amplitude=0.012`,
      '-c:a', 'pcm_s16le', bed2
    ]);
    await ffmpeg([
      '-y',
      '-i', mergedAudio,
      '-i', bed1,
      '-i', bed2,
      '-filter_complex',
      `[1:a]volume=${audioBedLevel.toFixed(3)}[beda];[2:a]volume=${(audioBedLevel * 0.3).toFixed(3)}[bedb];[0:a][beda][bedb]amix=inputs=3:duration=first:normalize=0[mix]`,
      '-map', '[mix]',
      '-codec:a', 'libmp3lame', '-q:a', '4',
      mixedAudio
    ]);
  }
  const finalAudio = fs.existsSync(mixedAudio) ? mixedAudio : mergedAudio;

  const bgColorHex = segments[0]?.bgColor || '0x0a0a0a';
  await ffmpeg([
    '-y',
    '-f', 'lavfi',
    '-i', `color=c=${bgColorHex}:s=1080x1920:d=${totalDur}:r=30`,
    '-vf', 'scale=1080:1920',
    '-an',
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    bgPath
  ]);

  await ffmpeg([
    '-y',
    '-i',
    bgPath,
    '-i',
    finalAudio,
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-shortest',
    bgAudioPath
  ]);

  const subEsc = escapeSubPath(assPath);
  await ffmpeg([
    '-y',
    '-i',
    bgAudioPath,
    '-vf',
    `subtitles=filename='${subEsc}'`,
    '-c:v',
    'libx264',
    '-c:a',
    'copy',
    outputPath
  ]);

  return { outputPath, duration: totalDur };
}

async function composeDialogueVideo(opts) {
  return mergeSegmentsToVideo(opts);
}

/** Mux LTX/Replicate AI visuals with TTS narration + brand-kit audio bed + burned-in subtitles. */
async function composeAiVideoWithNarration({ aiVideoPath, segments, outputPath, workDir, dims = null }) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });

  const listPath = path.join(workDir, 'concat.txt');
  const assPath = path.join(workDir, 'subs.ass');
  const mergedAudio = path.join(workDir, 'merged.mp3');
  const videoWithAudio = path.join(workDir, 'ai_with_audio.mp4');

  let t = 0;
  const timings = [];
  for (const seg of segments) {
    const dur = await getDuration(seg.path);
    timings.push({ start: t, end: t + dur });
    t += dur + 0.12;
  }
  const totalDur = Math.max(t, 3);

  const subtitleStyle = segments[0]?.subtitleStyle || {};
  fs.writeFileSync(assPath, buildAss(segments, timings, subtitleStyle, dims));
  fs.writeFileSync(
    listPath,
    segments.map((s) => `file '${path.resolve(s.path).replace(/'/g, "'\\''")}'`).join('\n')
  );
  await ffmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', mergedAudio]);

  const scaleVF = dims?.scaleCropVF || 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1';

  // Brand-kit audio bed — same as caption path so quality is consistent.
  const audioBed = segments[0]?.audioBed || 'none';
  const audioBedLevel = Number(segments[0]?.audioBedLevel ?? 0.14);
  const mixedAudio = path.join(workDir, 'mixed_ai.mp3');
  if (audioBed && audioBed !== 'none') {
    const bed1 = path.join(workDir, 'ai_bed_1.wav');
    const bed2 = path.join(workDir, 'ai_bed_2.wav');
    const bedExprs = {
      epic:   `0.22*sin(2*PI*110*t)+0.14*sin(2*PI*165*t)+0.09*sin(2*PI*220*t)+0.06*sin(2*PI*73.4*t)`,
      upbeat: `0.18*sin(2*PI*262*t)+0.14*sin(2*PI*330*t)+0.10*sin(2*PI*392*t)+0.07*sin(2*PI*523*t)`,
      lofi:   `0.18*sin(2*PI*180*t)+0.06*sin(2*PI*360*t)*(0.55+0.45*sin(2*PI*0.4*t))`,
      chill:  `0.14*sin(2*PI*130*t)+0.09*sin(2*PI*195*t)+0.07*sin(2*PI*260*t)+0.04*sin(2*PI*97.5*t)`,
      futuristic: `0.18*sin(2*PI*55*t)+0.14*sin(2*PI*110*t)+0.11*sin(2*PI*220*t)+0.08*sin(2*PI*440*t)*(0.55+0.45*sin(2*PI*0.18*t))+0.06*sin(2*PI*82.5*t)+0.04*sin(2*PI*330*t)`
    };
    const bedExpr = bedExprs[audioBed] || bedExprs.epic;
    await ffmpeg(['-y', '-f', 'lavfi', '-i', `aevalsrc='${bedExpr}':c=stereo:s=44100:d=${totalDur}`, '-c:a', 'pcm_s16le', bed1]);
    await ffmpeg(['-y', '-f', 'lavfi', '-i', `anoisesrc=color=pink:duration=${totalDur}:amplitude=0.012`, '-c:a', 'pcm_s16le', bed2]);
    await ffmpeg([
      '-y',
      '-i', mergedAudio, '-i', bed1, '-i', bed2,
      '-filter_complex',
      `[1:a]volume=${audioBedLevel.toFixed(3)}[beda];[2:a]volume=${(audioBedLevel * 0.3).toFixed(3)}[bedb];[0:a][beda][bedb]amix=inputs=3:duration=first:normalize=0[mix]`,
      '-map', '[mix]', '-codec:a', 'libmp3lame', '-q:a', '4', mixedAudio
    ]);
  }
  const finalAudio = fs.existsSync(mixedAudio) ? mixedAudio : mergedAudio;

  await ffmpeg([
    '-y', '-stream_loop', '-1',
    '-i', aiVideoPath,
    '-i', finalAudio,
    '-t', String(totalDur),
    '-vf', scaleVF,
    '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
    videoWithAudio
  ]);

  const subEsc = escapeSubPath(assPath);
  await ffmpeg([
    '-y', '-i', videoWithAudio,
    '-vf', `subtitles=filename='${subEsc}'`,
    '-c:v', 'libx264', '-c:a', 'copy', outputPath
  ]);

  return { outputPath, duration: totalDur };
}

async function composeImageNarrationVideo({ imagePath, audioPath, outputPath, duration }) {
  let baseDur = duration;
  if (!baseDur) { try { baseDur = await getDuration(audioPath); } catch (_) { baseDur = 5; } }
  const dur = baseDur + 0.5;
  await ffmpeg([
    '-y',
    '-loop',
    '1',
    '-i',
    imagePath,
    '-i',
    audioPath,
    '-t',
    String(dur),
    '-vf',
    "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,zoompan=z='min(zoom+0.0012,1.35)':x=iw/2-(iw/zoom/2):y=ih/2-(ih/zoom/2):d=1:s=1080x1920:fps=30",
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    outputPath
  ]);
  return { outputPath, duration: dur };
}

async function composeMotionTransfer({ videoPath, imagePath, outputPath }) {
  let durProbe; try { durProbe = await getDuration(videoPath); } catch (_) { durProbe = 5; }
  const maxDur = Math.max(durProbe, 1);
  await ffmpeg([
    '-y',
    '-i',
    videoPath,
    '-i',
    imagePath,
    '-t',
    String(maxDur),
    '-filter_complex',
    [
      '[0:v]scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1[bg]',
      '[1:v]scale=480:-1,format=rgba,colorchannelmixer=aa=0.95[fg]',
      "[bg][fg]overlay=x='(W-w)/2':y='(H-h)/2+30*sin(2*PI*t/3)':shortest=1[outv]"
    ].join(';'),
    '-map',
    '[outv]',
    '-map',
    '0:a?',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-movflags',
    '+faststart',
    outputPath
  ]);
  return { outputPath, duration: maxDur };
}

/**
 * Compose a single scene: loops a background video/image over the scene's audio segments
 * then burns subtitles. Returns the output path.
 */
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp)$/i;

// Selectable scene transitions (ffmpeg xfade names) with friendly labels for the UI.
const XFADE_TRANSITIONS = [
  { id: 'none', label: 'Hard cut (no transition)' },
  { id: 'fade', label: 'Crossfade (dissolve)' },
  { id: 'fadeblack', label: 'Fade through black' },
  { id: 'fadewhite', label: 'Fade through white' },
  { id: 'dissolve', label: 'Grain dissolve' },
  { id: 'slideleft', label: 'Slide left' },
  { id: 'slideright', label: 'Slide right' },
  { id: 'slideup', label: 'Slide up' },
  { id: 'slidedown', label: 'Slide down' },
  { id: 'wipeleft', label: 'Wipe left' },
  { id: 'wiperight', label: 'Wipe right' },
  { id: 'smoothleft', label: 'Smooth glide left' },
  { id: 'smoothright', label: 'Smooth glide right' },
  { id: 'circleopen', label: 'Circle open' },
  { id: 'circleclose', label: 'Circle close' },
  { id: 'radial', label: 'Radial sweep' },
  { id: 'pixelize', label: 'Pixelize' }
];
const XFADE_IDS = new Set(XFADE_TRANSITIONS.map((t) => t.id));

const BED_EXPRS = {
  epic: `0.22*sin(2*PI*110*t)+0.14*sin(2*PI*165*t)+0.09*sin(2*PI*220*t)+0.06*sin(2*PI*73.4*t)`,
  upbeat: `0.18*sin(2*PI*262*t)+0.14*sin(2*PI*330*t)+0.10*sin(2*PI*392*t)+0.07*sin(2*PI*523*t)`,
  lofi: `0.18*sin(2*PI*180*t)+0.06*sin(2*PI*360*t)*(0.55+0.45*sin(2*PI*0.4*t))`,
  chill: `0.14*sin(2*PI*130*t)+0.09*sin(2*PI*195*t)+0.07*sin(2*PI*260*t)+0.04*sin(2*PI*97.5*t)`,
  futuristic: `0.18*sin(2*PI*55*t)+0.14*sin(2*PI*110*t)+0.11*sin(2*PI*220*t)+0.08*sin(2*PI*440*t)*(0.55+0.45*sin(2*PI*0.18*t))+0.06*sin(2*PI*82.5*t)+0.04*sin(2*PI*330*t)`
};

async function mixAudioBed({ voicePath, workDir, totalDur, audioBed = 'none', audioBedLevel = 0.14 }) {
  if (!audioBed || audioBed === 'none') return voicePath;
  const bed1 = path.join(workDir, 'bed_1.wav');
  const bed2 = path.join(workDir, 'bed_2.wav');
  const mixed = path.join(workDir, 'mixed.mp3');
  const bedExpr = BED_EXPRS[audioBed] || BED_EXPRS.epic;
  // Hard cap the bed so music can NEVER bury the voiceover (investor trailers need clear VO).
  const bedLevel = Math.min(Math.max(Number(audioBedLevel) || 0.06, 0), 0.08);
  await ffmpeg(['-y', '-f', 'lavfi', '-i', `aevalsrc='${bedExpr}':c=stereo:s=44100:d=${totalDur}`, '-c:a', 'pcm_s16le', bed1]);
  await ffmpeg(['-y', '-f', 'lavfi', '-i', `anoisesrc=color=pink:duration=${totalDur}:amplitude=0.012`, '-c:a', 'pcm_s16le', bed2]);
  // Build the bed, then SIDECHAIN-DUCK it under the voice so the voice always sits on top,
  // and keep the voice at unity. amix with normalize=0 preserves the loud, normalized voice.
  const filter =
    `[1:a]volume=${bedLevel.toFixed(3)}[beda];` +
    `[2:a]volume=${(bedLevel * 0.3).toFixed(3)}[bedb];` +
    `[beda][bedb]amix=inputs=2:duration=first:normalize=0[bed];` +
    `[bed][0:a]sidechaincompress=threshold=0.02:ratio=12:attack=8:release=320[bedduck];` +
    `[0:a][bedduck]amix=inputs=2:duration=first:normalize=0[mix]`;
  await ffmpeg([
    '-y', '-i', voicePath, '-i', bed1, '-i', bed2,
    '-filter_complex', filter,
    '-map', '[mix]', '-ar', '44100', '-codec:a', 'libmp3lame', '-q:a', '2', mixed
  ]);
  return fs.existsSync(mixed) ? mixed : voicePath;
}

/** Generate a standalone music-bed track (no voice) sized to a duration. */
async function composeMusicBed({ audioBed = 'epic', audioBedLevel = 0.18, totalDur, workDir }) {
  const bedExpr = BED_EXPRS[audioBed] || BED_EXPRS.epic;
  const level = Math.min(Math.max(Number(audioBedLevel) || 0.18, 0.02), 0.6);
  const out = path.join(workDir, 'music_bed.mp3');
  await ffmpeg([
    '-y', '-f', 'lavfi', '-i', `aevalsrc='${bedExpr}':c=stereo:s=44100:d=${totalDur}`,
    '-af', `volume=${level.toFixed(3)},afade=t=in:st=0:d=0.6,afade=t=out:st=${Math.max(0, totalDur - 0.8).toFixed(2)}:d=0.8`,
    '-ar', '44100', '-codec:a', 'libmp3lame', '-q:a', '3', out
  ]);
  return fs.existsSync(out) ? out : null;
}

/**
 * Build the final audio track for a clip/video from any combination of:
 *   - a voice narration file (already synthesized)
 *   - a background music bed
 * Returns a path, or null when there is neither voice nor bed.
 */
async function buildAudioTrack({ voicePath, audioBed = 'none', audioBedLevel = 0.06, totalDur, workDir }) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
  const hasVoice = voicePath && fs.existsSync(voicePath);
  const wantsBed = audioBed && audioBed !== 'none';
  if (hasVoice && wantsBed) {
    return mixAudioBed({ voicePath, workDir, totalDur, audioBed, audioBedLevel });
  }
  if (hasVoice) return voicePath;
  if (wantsBed) {
    // Music-only: a slightly louder bed since there's no voice to sit under.
    return composeMusicBed({ audioBed, audioBedLevel: Math.max(Number(audioBedLevel) || 0, 0.16), totalDur, workDir });
  }
  return null;
}

/** Burn ASS subtitles onto a video that already has synced audio (talking-head clips). */
async function burnSubtitlesOnVideo({ videoPath, segments, outputPath, workDir, subtitleStyle = {}, dims = null }) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
  const assPath = path.join(workDir, 'subs_burn.ass');
  let t = 0;
  const timings = [];
  for (const seg of segments) {
    let dur; try { dur = await getDuration(seg.path); } catch (_) { dur = 2; }
    timings.push({ start: t, end: t + dur });
    t += dur + 0.12;
  }
  fs.writeFileSync(assPath, buildAss(segments, timings, subtitleStyle, dims));
  const subEsc = escapeSubPath(assPath);
  await ffmpeg([
    '-y', '-i', videoPath,
    '-vf', `subtitles=filename='${subEsc}'`,
    '-c:v', 'libx264', '-c:a', 'copy', '-ar', '44100', outputPath
  ]);
  return { outputPath, duration: t };
}

/** Static still + voice + subtitles — no Ken Burns / zoom (for precise trailer cuts). */
async function composeStaticSceneClip({ backgroundPath, segments, outputPath, workDir, subtitleStyle = {}, bgColorHex = '0x0a0a0a', dims = null, imageFit = 'fill' }) {
  return composeSceneClip({
    backgroundPath,
    backgroundType: 'image',
    segments,
    outputPath,
    workDir,
    subtitleStyle,
    bgColorHex,
    dims,
    staticImage: true,
    imageFit
  });
}

/**
 * One scene: Set A + Set B images with full narration, synced captions, and a smooth dissolve between looks.
 */
async function composeDualImageSceneClip({
  imageA,
  imageB,
  segments,
  outputPath,
  workDir,
  subtitleStyle = {},
  bgColorHex = '0x050810',
  dims = null,
  imageFit = 'fit',
  crossfadeSec = 0.55
}) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });

  const assPath = path.join(workDir, 'subs.ass');
  const mergedAudio = path.join(workDir, 'audio.mp3');
  const finalAudio = path.join(workDir, 'mixed.mp3');
  const silentA = path.join(workDir, 'silent_a.mp4');
  const silentB = path.join(workDir, 'silent_b.mp4');
  const visual = path.join(workDir, 'visual.mp4');
  const withAudio = path.join(workDir, 'with_audio.mp4');

  let t = 0;
  const timings = [];
  for (const seg of segments) {
    let dur; try { dur = await getDuration(seg.path); } catch (_) { dur = 2; }
    timings.push({ start: t, end: t + dur });
    t += dur + 0.12;
  }
  const totalDur = Math.max(t, 2);

  const listPath = path.join(workDir, 'concat.txt');
  fs.writeFileSync(assPath, buildAss(segments, timings, subtitleStyle, dims));
  fs.writeFileSync(listPath, segments.map((s) => `file '${path.resolve(s.path).replace(/'/g, "'\\''")}'`).join('\n'));
  await ffmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', mergedAudio]);

  const bedAudio = await mixAudioBed({
    voicePath: mergedAudio,
    workDir,
    totalDur,
    audioBed: segments[0]?.audioBed,
    audioBedLevel: segments[0]?.audioBedLevel
  });
  fs.copyFileSync(bedAudio, finalAudio);

  const W = dims?.width || 1920;
  const H = dims?.height || 1080;
  const vf = dims?.imageVF ? dims.imageVF(imageFit) : dims?.fitPadVF || `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${bgColorHex},setsar=1`;
  const fade = Math.min(Math.max(crossfadeSec, 0.25), totalDur / 4);
  const half = totalDur / 2;
  const durA = half + fade / 2;
  const durB = half + fade / 2;
  const xfadeOffset = Math.max(0, durA - fade);

  await ffmpeg([
    '-y', '-loop', '1', '-i', imageA,
    '-t', durA.toFixed(3),
    '-vf', `${vf},fps=30`,
    '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
    silentA
  ]);
  await ffmpeg([
    '-y', '-loop', '1', '-i', imageB,
    '-t', durB.toFixed(3),
    '-vf', `${vf},fps=30`,
    '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
    silentB
  ]);

  await ffmpeg([
    '-y', '-i', silentA, '-i', silentB,
    '-filter_complex', `[0:v][1:v]xfade=transition=fade:duration=${fade.toFixed(3)}:offset=${xfadeOffset.toFixed(3)}[outv]`,
    '-map', '[outv]',
    '-t', totalDur.toFixed(3),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    visual
  ]);

  let audioDur; try { audioDur = await getDuration(finalAudio); } catch (_) { audioDur = totalDur; }
  const muxDur = Math.max(totalDur, audioDur);
  await ffmpeg([
    '-y', '-i', visual, '-i', finalAudio,
    '-t', muxDur.toFixed(3),
    '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '44100',
    withAudio
  ]);

  const subEsc = escapeSubPath(assPath);
  await ffmpeg([
    '-y', '-i', withAudio,
    '-vf', `subtitles=filename='${subEsc}'`,
    '-map', '0:v', '-map', '0:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '44100',
    '-movflags', '+faststart',
    outputPath
  ]);

  return { outputPath, duration: totalDur };
}

async function composeSceneClip({ backgroundPath, backgroundType, segments, outputPath, workDir, subtitleStyle = {}, bgColorHex = '0x0a0a0a', dims = null, staticImage = false, imageFit = 'fill' }) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });

  const listPath = path.join(workDir, 'concat.txt');
  const assPath = path.join(workDir, 'subs.ass');
  const mergedAudio = path.join(workDir, 'audio.mp3');
  const withAudio = path.join(workDir, 'with_audio.mp4');

  let t = 0;
  const timings = [];
  for (const seg of segments) {
    let dur; try { dur = await getDuration(seg.path); } catch (_) { dur = 2; }
    timings.push({ start: t, end: t + dur });
    t += dur + 0.12;
  }
  const totalDur = Math.max(t, 2);

  fs.writeFileSync(assPath, buildAss(segments, timings, subtitleStyle, dims));
  fs.writeFileSync(listPath, segments.map(s => `file '${path.resolve(s.path).replace(/'/g, "'\\''")}'`).join('\n'));
  await ffmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', mergedAudio]);

  const finalAudio = await mixAudioBed({
    voicePath: mergedAudio, workDir, totalDur,
    audioBed: segments[0]?.audioBed, audioBedLevel: segments[0]?.audioBedLevel
  });

  const W = dims?.width || 1080;
  const H = dims?.height || 1920;
  const scaleVF = dims?.imageVF
    ? dims.imageVF(imageFit)
    : (dims?.scaleCropVF || `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1`);
  const isImage = backgroundType === 'image' || (backgroundPath && IMAGE_EXT_RE.test(backgroundPath));

  if (backgroundPath && fs.existsSync(backgroundPath) && isImage) {
    const stillVf = staticImage
      ? `${scaleVF},fps=30`
      : (() => {
          const frames = Math.ceil(totalDur * 30);
          return dims?.kenBurnsVF ? dims.kenBurnsVF(frames) : `scale=${Math.round(W * 1.5)}:${Math.round(H * 1.5)}:force_original_aspect_ratio=increase,crop=${Math.round(W * 1.5)}:${Math.round(H * 1.5)},zoompan=z='min(zoom+0.0009,1.3)':x=iw/2-(iw/zoom/2):y=ih/2-(ih/zoom/2):d=${frames}:s=${W}x${H}:fps=30,setsar=1`;
        })();
    const silentV = path.join(workDir, 'silent_bg.mp4');
    await ffmpeg([
      '-y', '-loop', '1', '-i', backgroundPath,
      '-t', String(totalDur),
      '-vf', stillVf,
      '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
      silentV
    ]);
    let audioDur; try { audioDur = await getDuration(finalAudio); } catch (_) { audioDur = totalDur; }
    const muxDur = Math.max(totalDur, audioDur);
    await ffmpeg([
      '-y', '-i', silentV, '-i', finalAudio,
      '-t', String(muxDur),
      '-map', '0:v', '-map', '1:a',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '44100',
      withAudio
    ]);
  } else if (backgroundPath && fs.existsSync(backgroundPath)) {
    // Loop a background video to cover the narration
    await ffmpeg([
      '-y', '-stream_loop', '-1', '-i', backgroundPath,
      '-i', finalAudio,
      '-t', String(totalDur),
      '-vf', scaleVF,
      '-map', '0:v', '-map', '1:a',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
      withAudio
    ]);
  } else {
    // Solid color fallback
    const solidBg = path.join(workDir, 'solid.mp4');
    await ffmpeg(['-y', '-f', 'lavfi', '-i', `color=c=${bgColorHex}:s=${W}x${H}:d=${totalDur}:r=30`, '-vf', `scale=${W}:${H}`, '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', solidBg]);
    await ffmpeg(['-y', '-i', solidBg, '-i', finalAudio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-shortest', withAudio]);
  }

  const subEsc = escapeSubPath(assPath);
  await ffmpeg([
    '-y', '-i', withAudio,
    '-vf', `subtitles=filename='${subEsc}'`,
    '-map', '0:v', '-map', '0:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '44100',
    '-movflags', '+faststart',
    outputPath
  ]);

  return { outputPath, duration: totalDur };
}

/** Mux an audio file onto a (possibly silent) video. */
async function muxAudioOntoVideo({ videoPath, audioPath, outputPath }) {
  await ffmpeg([
    '-y', '-i', videoPath, '-i', audioPath,
    '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '44100',
    '-shortest', '-movflags', '+faststart', outputPath
  ]);
  return outputPath;
}

/** Ensure clip has a stereo audio track (LTX/silent clips need this for concat). */
async function ensureClipHasAudio(clipPath, workDir, index) {
  if (await hasAudioStream(clipPath)) return clipPath;
  const out = path.join(workDir, `with_audio_${index}.mp4`);
  let dur; try { dur = await getDuration(clipPath); } catch (_) { dur = 4; }
  await ffmpeg([
    '-y', '-i', clipPath,
    '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
    '-t', String(dur),
    '-map', '0:v', '-map', '1:a',
    '-c:v', 'copy', '-c:a', 'aac', '-shortest', out
  ]);
  return out;
}

/**
 * Concatenate multiple scene clip files into a single final video.
 */
async function concatenateSceneClips({ clipPaths, outputPath, workDir, crossfadeSec = 0.35, transition = 'fade' }) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
  const readyClips = [];
  for (let i = 0; i < clipPaths.length; i++) {
    readyClips.push(await ensureClipHasAudio(clipPaths[i], workDir, i));
  }
  if (readyClips.length === 1) {
    fs.copyFileSync(readyClips[0], outputPath);
    return outputPath;
  }

  const inputs = [];
  readyClips.forEach((p) => { inputs.push('-i', p); });
  const n = readyClips.length;
  const xtype = XFADE_IDS.has(transition) ? transition : 'fade';
  // 'none' → straight cut. Otherwise apply the chosen xfade between every clip.
  const fade = transition === 'none' ? 0 : Math.min(Math.max(crossfadeSec, 0), 1);

  if (fade > 0 && n >= 2) {
    const durations = [];
    for (const p of readyClips) {
      let d; try { d = await getDuration(p); } catch (_) { d = 4; }
      durations.push(Math.max(d, 1));
    }

    const vParts = [];
    const aParts = [];
    let vIn = '[0:v]';
    let aIn = '[0:a]';
    let offset = durations[0] - fade;

    for (let i = 1; i < n; i++) {
      const vOut = i === n - 1 ? '[outv]' : `[vx${i}]`;
      const aOut = i === n - 1 ? '[outa]' : `[ax${i}]`;
      vParts.push(`${vIn}[${i}:v]xfade=transition=${xtype}:duration=${fade}:offset=${Math.max(offset, 0).toFixed(3)}${vOut}`);
      aParts.push(`${aIn}[${i}:a]acrossfade=d=${fade}${aOut}`);
      vIn = vOut;
      aIn = aOut;
      offset += durations[i] - fade;
    }

    const filter = [...vParts, ...aParts].join(';');
    try {
      await ffmpeg([
        '-y', ...inputs,
        '-filter_complex', filter,
        '-map', '[outv]', '-map', '[outa]',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '44100',
        '-movflags', '+faststart',
        outputPath
      ]);
      const ok = await hasAudioStream(outputPath).catch(() => false);
      if (ok) return outputPath;
      console.warn('[concat] xfade produced no audio, falling back to hard concat');
    } catch (e) {
      console.warn('[concat] xfade failed, falling back to hard concat:', e.message);
    }
  }

  // Hard concat fallback (re-encode to fix mismatched timebases)
  const filterParts = readyClips.map((_, i) => `[${i}:v:0][${i}:a:0]`).join('');
  const filter = `${filterParts}concat=n=${n}:v=1:a=1[outv][outa]`;
  await ffmpeg([
    '-y', ...inputs,
    '-filter_complex', filter,
    '-map', '[outv]', '-map', '[outa]',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '44100',
    '-movflags', '+faststart',
    outputPath
  ]);
  if (!(await hasAudioStream(outputPath).catch(() => false))) {
    const listPath = path.join(workDir, 'concat_demuxer.txt');
    fs.writeFileSync(
      listPath,
      readyClips.map((f) => `file '${path.resolve(f).replace(/'/g, "'\\''")}'`).join('\n')
    );
    await ffmpeg([
      '-y', '-f', 'concat', '-safe', '0', '-i', listPath,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '44100',
      '-movflags', '+faststart', outputPath
    ]);
  }
  return outputPath;
}

/**
 * Convert a still photo into a silent Ken Burns background video of a given length.
 * Useful as a background for composeAiVideoWithNarration.
 */
/** Multi-preset Ken Burns + drift so stills feel alive (image-to-video fallback). */
function buildAliveMotionVF(dims, frames, presetIndex = 0) {
  const W = dims?.width || 1080;
  const H = dims?.height || 1920;
  const zw = Math.round(W * 1.55);
  const zh = Math.round(H * 1.55);
  const f = Math.max(frames, 30);
  const presets = [
    `scale=${zw}:${zh},zoompan=z='min(zoom+0.0018,1.42)':x='iw/2-(iw/zoom/2)+35*sin(2*PI*on/${f})':y='ih/2-(ih/zoom/2)+18*cos(2*PI*on/${f})':d=${f}:s=${W}x${H}:fps=30,setsar=1`,
    `scale=${zw}:${zh},zoompan=z='1.38-0.0010*on':x='min(iw-iw/zoom,iw/2-(iw/zoom/2)+on*1.4)':y='ih/2-(ih/zoom/2)+12*sin(2*PI*on/60)':d=${f}:s=${W}x${H}:fps=30,setsar=1`,
    `scale=${zw}:${zh},zoompan=z='1.12+0.0007*on':x='max(0,iw/2-(iw/zoom/2)-on*1.1)':y='ih/2-(ih/zoom/2)+25*sin(2*PI*on/50)':d=${f}:s=${W}x${H}:fps=30,setsar=1`,
    `scale=${zw}:${zh},zoompan=z='1.25+0.15*sin(2*PI*on/${f})':x='iw/2-(iw/zoom/2)+40*cos(2*PI*on/${f})':y='ih/2-(ih/zoom/2)':d=${f}:s=${W}x${H}:fps=30,setsar=1`
  ];
  return presets[presetIndex % presets.length];
}

async function imageToBackgroundVideo({ imagePath, durationSec = 6, outputPath, dims = null, motionPreset = 0 }) {
  const dur = Math.max(Number(durationSec) || 6, 2);
  const frames = Math.ceil(dur * 30);
  const kbVf = buildAliveMotionVF(dims || { width: 1080, height: 1920 }, frames, motionPreset);
  await ffmpeg([
    '-y', '-loop', '1', '-i', imagePath,
    '-t', String(dur),
    '-vf', kbVf,
    '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    outputPath
  ]);
  return outputPath;
}

module.exports = {
  composeDialogueVideo,
  composeBrainrotVideo: composeDialogueVideo,
  burnSubtitlesOnVideo,
  composeStaticSceneClip,
  mergeSegmentsToVideo,
  composeAiVideoWithNarration,
  composeImageNarrationVideo,
  composeMotionTransfer,
  composeSceneClip,
  composeDualImageSceneClip,
  concatenateSceneClips,
  imageToBackgroundVideo,
  buildAliveMotionVF,
  muxAudioOntoVideo,
  ensureClipHasAudio,
  buildAudioTrack,
  composeMusicBed,
  XFADE_TRANSITIONS,
  getDuration
};
