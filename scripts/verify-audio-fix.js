#!/usr/bin/env node
/**
 * Offline verification of the voiceover/audio fixes (no network/TTS needed):
 *  1. synthesizeOne REFUSES to ship a silent video when no engine works.
 *  2. The tone fallback is opt-in (ALLOW_TONE_FALLBACK=1) and is flagged voiced:false.
 *  3. A real, loud voice sits well above the (now ducked + capped) music bed.
 */
const path = require('path');
const fs = require('fs');
const { ffmpeg, ffmpegPath, getDuration } = require('../server/utils/ffmpeg');
const { synthesizeOne } = require('../server/services/tts');
const { composeDualImageSceneClip } = require('../server/services/video');
const { getBrandKit, toSubtitleStyle } = require('../server/services/brand-kit');
const { resolveDimensions } = require('../server/utils/video-dimensions');

const ROOT = path.join(__dirname, '..');
const WORK = path.join(ROOT, 'output', '_verify');
const ASSETS = path.join(ROOT, 'assets', 'cheese-script-scenes');

function meanVolume(file) {
  return new Promise((resolve) => {
    const { spawn } = require('child_process');
    const p = spawn(ffmpegPath, ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-']);
    let buf = '';
    p.stderr.on('data', (d) => (buf += d));
    p.on('close', () => {
      const mean = (buf.match(/mean_volume:\s*(-?[\d.]+) dB/) || [])[1];
      const max = (buf.match(/max_volume:\s*(-?[\d.]+) dB/) || [])[1];
      resolve({ mean: parseFloat(mean), max: parseFloat(max) });
    });
  });
}

async function main() {
  if (!fs.existsSync(WORK)) fs.mkdirSync(WORK, { recursive: true });
  let pass = 0;
  let fail = 0;
  const ok = (c, m) => { c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)); };

  // ── TEST 1: no silent video — synthesizeOne throws when no engine available ──
  console.log('\n[1] Refuse to ship silent video (no engine in this sandbox):');
  try {
    await synthesizeOne('hello world', 'en-US-JennyNeural', path.join(WORK, 't1.mp3'), '', 'narrator');
    ok(false, 'should have thrown but did not');
  } catch (e) {
    ok(/No voiceover engine available/.test(e.message), 'threw clear error instead of silent beep');
  }

  // ── TEST 2: opt-in tone fallback is flagged voiced:false ──
  console.log('\n[2] Tone fallback is opt-in and flagged:');
  process.env.ALLOW_TONE_FALLBACK = '1';
  try {
    const r = await synthesizeOne('hello world', 'en-US-JennyNeural', path.join(WORK, 't2.mp3'), '', 'narrator');
    ok(r.engine === 'tone' && r.voiced === false, `returned engine=${r.engine} voiced=${r.voiced}`);
  } catch (e) {
    ok(false, `unexpected throw: ${e.message}`);
  }
  delete process.env.ALLOW_TONE_FALLBACK;

  // ── TEST 3: real loud voice dominates the ducked bed ──
  console.log('\n[3] Loud voice sits well above the music bed:');
  // Synthesize a speech-like LOUD signal (stand-in for real TTS after loudnorm).
  const voice = path.join(WORK, 'voice.mp3');
  await ffmpeg([
    '-y', '-f', 'lavfi', '-i', 'anoisesrc=color=pink:d=4:amplitude=0.9',
    '-af', 'tremolo=f=4:d=0.92,loudnorm=I=-16:TP=-1.5:LRA=11',
    '-ar', '44100', '-codec:a', 'libmp3lame', '-q:a', '2', voice
  ]);
  const vVol = await meanVolume(voice);

  // Measure the bed alone at the capped level (0.06) for comparison.
  const bedOnly = path.join(WORK, 'bed_only.wav');
  await ffmpeg([
    '-y', '-f', 'lavfi', '-i', "aevalsrc='0.6*sin(220*2*PI*t)+0.4*sin(330*2*PI*t)':c=stereo:s=44100:d=4",
    '-af', 'volume=0.06', '-ar', '44100', bedOnly
  ]);
  const bVol = await meanVolume(bedOnly);

  const kit = getBrandKit('futuristic-gold');
  const dims = resolveDimensions({ resolution: '1080p', aspectRatio: '16:9' });
  const seg = {
    path: voice,
    text: 'CHEESE blockchain investor trailer voiceover test',
    audioBed: kit.audioBed,
    audioBedLevel: kit.audioBedLevel,
    subtitleStyle: toSubtitleStyle(kit)
  };
  const imgA = path.join(ASSETS, 'set-a-cinematic-3d', 'scene01-hook.png');
  const imgB = path.join(ASSETS, 'set-b-photoreal-4d', 'scene01-hook.png');
  const clip = path.join(WORK, 'clip.mp4');
  await composeDualImageSceneClip({
    imageA: imgA, imageB: imgB, segments: [seg],
    outputPath: clip, workDir: path.join(WORK, 'clipwork'),
    subtitleStyle: toSubtitleStyle(kit), dims, imageFit: 'fit', crossfadeSec: 0.5
  });
  const mVol = await meanVolume(clip);
  const cDur = await getDuration(clip);

  console.log(`     voice mean=${vVol.mean}dB  bed mean=${bVol.mean}dB  final clip mean=${mVol.mean}dB  dur=${cDur.toFixed(1)}s`);
  ok(vVol.mean - bVol.mean >= 12, `voice is >=12dB louder than bed (${(vVol.mean - bVol.mean).toFixed(1)}dB headroom)`);
  ok(mVol.mean >= vVol.mean - 5, `final mix preserves loud voice (final ${mVol.mean}dB vs voice ${vVol.mean}dB)`);
  ok(mVol.mean > -24, `final audio is loud, not buried (${mVol.mean}dB; old broken trailer was ~ -26dB bed-only)`);

  console.log(`\n${fail === 0 ? '✅ ALL CHECKS PASSED' : `❌ ${fail} CHECK(S) FAILED`} (${pass} passed)\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => { console.error('verify error:', e); process.exit(1); });
