const OpenAI = require('openai');
const path = require('path');
const fs = require('fs');
const { synthesizeOne, normalizeVoiceLoudness } = require('./tts');
const { composeImageNarrationVideo, concatenateSceneClips, imageToBackgroundVideo, muxAudioOntoVideo, buildAudioTrack } = require('./video');
const { getDuration } = require('../utils/ffmpeg');
const { generateImageToVideoWithProvider } = require('./ai-video-provider');
const { getLocalEngineStatus, generateVideoLocal } = require('./local-ai-video');
const { resolveVoiceId } = require('./voices');
const { synthesizeClonedVoice } = require('./voice-clone');

async function narrationForPrompt({ prompt, apiKey }) {
  const line = `Watch this: ${prompt}. The motion feels alive and cinematic.`;
  if (!apiKey) return line;
  try {
    const openai = new OpenAI({ apiKey });
    const res = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content:
            'Write one short dramatic narration line (max 20 words) for a vertical video from an image.'
        },
        { role: 'user', content: prompt }
      ],
      max_tokens: 60
    });
    return res.choices[0]?.message?.content?.trim() || line;
  } catch {
    return line;
  }
}

async function addNarrationToVideo({ videoPath, prompt, workDir, apiKey, outputPath }) {
  const narration = await narrationForPrompt({ prompt, apiKey });
  const audioPath = path.join(workDir, 'narration.mp3');
  await synthesizeOne(narration, 'en-US-JennyNeural', audioPath, apiKey, 'narrator');
  const muxed = outputPath || path.join(workDir, 'with_narration.mp4');
  await muxAudioOntoVideo({ videoPath, audioPath, outputPath: muxed });
  let dur; try { dur = await getDuration(muxed); } catch (_) { dur = 5; }
  return { outputPath: muxed, narration, duration: dur };
}

/** Render one image → one short MP4 clip. */
async function processSingleImageToVideo({
  imagePath,
  prompt,
  durationSec,
  workDir,
  outputPath,
  apiKey,
  replicateToken,
  replicateModel,
  videoEngine = 'auto',
  localVideoUrl,
  onStatus,
  withNarration = true
}) {
  const status = (s) => {
    if (typeof onStatus === 'function') onStatus(s);
  };
  const rawOut = path.join(workDir, 'raw_visual.mp4');
  const finalOut = outputPath;

  if (videoEngine === 'off') {
    status('rendering_video');
    const dur = Math.max(parseFloat(durationSec) || 5, 3);
    if (withNarration) {
      const narration = await narrationForPrompt({ prompt, apiKey });
      const audioPath = path.join(workDir, 'narration.mp3');
      await synthesizeOne(narration, 'en-US-JennyNeural', audioPath, apiKey, 'narrator');
      const finalDur = Math.max(dur, (await getDuration(audioPath)) + 0.3);
      await composeImageNarrationVideo({ imagePath, audioPath, outputPath: finalOut, duration: finalDur });
      return {
        outputPath: finalOut,
        source: 'ken-burns',
        warning: 'Video engine is off — Ken Burns animation only (no diffusion AI).',
        narration,
        duration: finalDur
      };
    }
    await imageToBackgroundVideo({ imagePath, durationSec: dur, outputPath: finalOut });
    return { outputPath: finalOut, source: 'ken-burns', duration: dur };
  }

  const wantLocal = videoEngine === 'local' || videoEngine === 'auto';
  if (wantLocal) {
    const engine = await getLocalEngineStatus(localVideoUrl);
    if (engine.running) {
      status('rendering_ai_video_local');
      try {
        const result = await generateVideoLocal({
          url: localVideoUrl,
          mode: 'image',
          prompt,
          imagePath,
          durationSec,
          outputPath: rawOut
        });
        if (withNarration) {
          const narrated = await addNarrationToVideo({
            videoPath: rawOut, prompt, workDir, apiKey, outputPath: finalOut
          });
          return { ...result, ...narrated, outputPath: finalOut, source: 'local-ltx' };
        }
        fs.copyFileSync(rawOut, finalOut);
        return { ...result, outputPath: finalOut };
      } catch (e) {
        if (videoEngine === 'local') {
          throw new Error(`Local LTX-Video failed: ${e.message}`);
        }
        console.warn('Local AI image-to-video failed, trying next option:', e.message);
      }
    } else if (videoEngine === 'local') {
      throw new Error(
        `Local AI engine not running (${engine.error || 'start with: npm run local-ai'})`
      );
    }
  }

  if (replicateToken && videoEngine !== 'local') {
    status('rendering_ai_video_cloud');
    try {
      const result = await generateImageToVideoWithProvider({
        token: replicateToken,
        modelOrVersion: replicateModel,
        imagePath,
        prompt,
        durationSec,
        outputPath: rawOut
      });
      if (withNarration) {
        const narrated = await addNarrationToVideo({
          videoPath: rawOut, prompt, workDir, apiKey, outputPath: finalOut
        });
        return { ...result, ...narrated, outputPath: finalOut, source: 'replicate' };
      }
      fs.copyFileSync(rawOut, finalOut);
      return { ...result, outputPath: finalOut, source: 'replicate' };
    } catch (e) {
      if (videoEngine === 'cloud') {
        throw new Error(`Replicate image-to-video failed: ${e.message}`);
      }
      console.warn('AI image-to-video provider failed, using animated fallback:', e.message);
    }
  } else if (videoEngine === 'cloud') {
    throw new Error('Cloud video engine selected but Replicate API token is not configured.');
  }

  status('rendering_video');
  const dur = Math.max(parseFloat(durationSec) || 5, 3);
  if (withNarration) {
    const narration = await narrationForPrompt({ prompt, apiKey });
    const audioPath = path.join(workDir, 'narration.mp3');
    await synthesizeOne(narration, 'en-US-JennyNeural', audioPath, apiKey, 'narrator');
    const finalDur = Math.max(dur, (await getDuration(audioPath)) + 0.3);
    await composeImageNarrationVideo({ imagePath, audioPath, outputPath: finalOut, duration: finalDur });
    return {
      outputPath: finalOut,
      source: 'ken-burns',
      warning:
        'No AI diffusion used — Ken Burns zoom + narration. Start `npm run local-ai` or add Replicate for real AI video.',
      narration,
      duration: finalDur
    };
  }
  await imageToBackgroundVideo({ imagePath, durationSec: dur, outputPath: finalOut });
  return {
    outputPath: finalOut,
    source: 'ken-burns',
    warning: 'Ken Burns animation (no AI engine).',
    duration: dur
  };
}

/** Decide the narration text based on the chosen mode. */
async function resolveNarrationText({ narrationMode, narrationScript, prompt, apiKey }) {
  if (narrationMode === 'off') return '';
  if (narrationMode === 'custom') return (narrationScript || '').trim();
  return narrationForPrompt({ prompt, apiKey });
}

/**
 * Produce a single narration voice file (cloned or standard), normalized loud.
 * @returns {Promise<{ path: string|null, warning: string|null, cloned: boolean }>}
 */
async function buildNarrationVoice({
  text, voiceId, useVoiceClone, voiceSamplePath, apiKey, workDir, elevenlabsKey, cloneUrl
}) {
  if (!text || !text.trim()) return { path: null, warning: null, cloned: false };
  const outPath = path.join(workDir, 'narration.mp3');

  if (useVoiceClone && voiceSamplePath && fs.existsSync(voiceSamplePath)) {
    try {
      await synthesizeClonedVoice({ text, samplePath: voiceSamplePath, outPath, elevenlabsKey, cloneUrl });
      await normalizeVoiceLoudness(outPath);
      return { path: outPath, warning: null, cloned: true };
    } catch (e) {
      // Fall back to a normal narrator voice rather than failing the whole render.
      const voice = resolveVoiceId(voiceId);
      await synthesizeOne(text, voice, outPath, apiKey, 'narrator');
      return { path: outPath, warning: `Voice cloning unavailable (${e.message}) — used narrator voice instead.`, cloned: false };
    }
  }

  const voice = resolveVoiceId(voiceId);
  await synthesizeOne(text, voice, outPath, apiKey, 'narrator');
  return { path: outPath, warning: null, cloned: false };
}

/**
 * Animate one or many images into a final video with selectable transitions,
 * a chosen narrator voice (or cloned voice) and an optional music bed.
 * Images are processed in the order provided (reordering is done client-side).
 */
async function processImageToVideo(opts) {
  const imagePaths = (opts.imagePaths || []).filter((p) => p && fs.existsSync(p));
  const single = opts.imagePath && fs.existsSync(opts.imagePath) ? opts.imagePath : null;
  const paths = imagePaths.length ? imagePaths : (single ? [single] : []);
  if (!paths.length) throw new Error('At least one image is required');

  const {
    workDir, outputPath, prompt, durationSec, onStatus, apiKey,
    narrationMode = 'auto', narrationScript = '', voiceId,
    audioBed = 'none', audioBedLevel = 0.06,
    transition = 'fade',
    useVoiceClone = false, voiceSamplePath = null,
    elevenlabsKey, cloneUrl
  } = opts;
  const status = (s) => { if (typeof onStatus === 'function') onStatus(s); };
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });

  // ── 1. Build narration first so we can size the visuals to cover it ──────────
  const narrationText = await resolveNarrationText({ narrationMode, narrationScript, prompt, apiKey });
  let voiceInfo = { path: null, warning: null, cloned: false };
  if (narrationText) {
    status('generating_voice');
    voiceInfo = await buildNarrationVoice({
      text: narrationText, voiceId, useVoiceClone, voiceSamplePath,
      apiKey, workDir, elevenlabsKey, cloneUrl
    });
  }
  let voiceDur = 0;
  if (voiceInfo.path) { try { voiceDur = await getDuration(voiceInfo.path); } catch (_) { voiceDur = 0; } }

  // Per-image duration: honor the request, but stretch so visuals cover the voiceover.
  const baseDur = Math.max(parseFloat(durationSec) || 5, 3);
  const neededPer = voiceDur ? (voiceDur + 0.6) / paths.length : 0;
  const perClipDur = Math.max(3, Math.min(Math.max(baseDur, neededPer), 15));

  // ── 2. Render each image into a silent visual clip ───────────────────────────
  const clipPaths = [];
  let bestSource = 'ken-burns';
  for (let i = 0; i < paths.length; i++) {
    status(paths.length > 1 ? `rendering_image_${i + 1}_of_${paths.length}` : 'rendering_video');
    const clipDir = path.join(workDir, `img_${i}`);
    if (!fs.existsSync(clipDir)) fs.mkdirSync(clipDir, { recursive: true });
    const clipOut = path.join(clipDir, 'clip.mp4');
    const clipPrompt = paths.length > 1 ? `${prompt} — shot ${i + 1} of ${paths.length}` : prompt;

    const result = await processSingleImageToVideo({
      ...opts,
      imagePath: paths[i],
      prompt: clipPrompt,
      durationSec: perClipDur,
      workDir: clipDir,
      outputPath: clipOut,
      withNarration: false,
      onStatus: paths.length > 1 ? null : onStatus
    });
    clipPaths.push(clipOut);
    if (result.source === 'local-ltx' || result.source === 'replicate') bestSource = result.source;
  }

  // ── 3. Stitch with the chosen transition ─────────────────────────────────────
  let visual;
  if (clipPaths.length === 1) {
    visual = clipPaths[0];
  } else {
    status('rendering_video');
    visual = path.join(workDir, 'stitched.mp4');
    const crossfadeSec = transition === 'none' ? 0 : 0.45;
    await concatenateSceneClips({ clipPaths, outputPath: visual, workDir, crossfadeSec, transition });
  }

  let videoDur; try { videoDur = await getDuration(visual); } catch (_) { videoDur = perClipDur * paths.length; }

  // ── 4. Build the final audio track (voice + optional music bed) and mux ───────
  status('finalizing');
  const audioTrack = await buildAudioTrack({
    voicePath: voiceInfo.path,
    audioBed,
    audioBedLevel,
    totalDur: videoDur,
    workDir
  });

  if (audioTrack) {
    await muxAudioOntoVideo({ videoPath: visual, audioPath: audioTrack, outputPath });
  } else {
    fs.copyFileSync(visual, outputPath);
  }

  let finalDur; try { finalDur = await getDuration(outputPath); } catch (_) { finalDur = videoDur; }
  const bits = [];
  if (paths.length > 1) bits.push(`${paths.length} images, ${transition} transition`);
  if (voiceInfo.cloned) bits.push('cloned voice');
  else if (voiceInfo.path) bits.push('narrator voice');
  else if (audioBed !== 'none') bits.push('music only');
  if (audioBed !== 'none' && voiceInfo.path) bits.push(`${audioBed} bed`);

  return {
    outputPath,
    source: bestSource,
    warning: voiceInfo.warning || (bits.length ? bits.join(' · ') : undefined),
    imageCount: paths.length,
    duration: finalDur,
    narration: narrationText || undefined,
    cloned: voiceInfo.cloned
  };
}

module.exports = { processImageToVideo, processSingleImageToVideo };
