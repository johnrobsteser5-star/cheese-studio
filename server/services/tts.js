const { execFile, execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const OpenAI = require('openai');
const characters = require('../../data/characters.json');
const { ffmpeg, getDuration } = require('../utils/ffmpeg');

const OPENAI_VOICES = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'];

// Preferred macOS `say` voice per edge voice id. We VALIDATE these against the
// voices actually installed on the machine (classic Fred/Alex are now optional
// downloads on modern macOS), falling back to whatever good voice is present.
const MAC_VOICES = {
  'en-US-GuyNeural': 'Tom',
  'en-GB-RyanNeural': 'Daniel',
  'en-US-DavisNeural': 'Aaron',
  'en-US-TonyNeural': 'Tom',
  'en-US-ChristopherNeural': 'Tom',
  'en-US-EricNeural': 'Aaron',
  'en-US-AndrewNeural': 'Tom',
  'en-US-RogerNeural': 'Daniel',
  'en-US-JennyNeural': 'Samantha',
  'en-US-BrianNeural': 'Aaron',
  'en-US-SteffanNeural': 'Daniel'
};

// Voices that ship by default on most macOS installs (best → acceptable).
const MAC_VOICE_FALLBACKS = ['Tom', 'Aaron', 'Daniel', 'Samantha', 'Alex', 'Victoria', 'Karen', 'Moira', 'Rishi', 'Fred', 'Albert'];

function run(cmd, args, timeout = 120000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout }, (err) => (err ? reject(err) : resolve()));
  });
}

let _installedSayVoices = null;
function getInstalledSayVoices() {
  if (_installedSayVoices) return _installedSayVoices;
  if (process.platform !== 'darwin') return (_installedSayVoices = []);
  try {
    const out = execFileSync('say', ['-v', '?'], { encoding: 'utf8', timeout: 10000 });
    _installedSayVoices = out
      .split('\n')
      .map((l) => {
        const loc = l.match(/[a-z]{2}_[A-Z]{2}/);
        if (!loc) return null;
        return l.slice(0, loc.index).replace(/\s*\(.*\)\s*$/, '').trim() || null;
      })
      .filter(Boolean);
  } catch (_) {
    _installedSayVoices = [];
  }
  return _installedSayVoices;
}

/** Map a desired voice to one that is actually installed; never returns a missing voice. */
function resolveSayVoice(preferred) {
  const installed = getInstalledSayVoices();
  if (!installed.length) return preferred; // can't introspect → trust caller
  if (preferred && installed.includes(preferred)) return preferred;
  for (const v of MAC_VOICE_FALLBACKS) {
    if (installed.includes(v)) return v;
  }
  const firstEnglish = installed.find((v) => v) || preferred;
  return firstEnglish;
}

function findBinary(candidates) {
  for (const bin of candidates) {
    try {
      if (bin.includes('/')) {
        if (fs.existsSync(bin)) return bin;
      } else {
        execFileSync(bin, ['--version'], { stdio: 'ignore', timeout: 5000 });
        return bin;
      }
    } catch (_) {
      /* keep looking */
    }
  }
  return null;
}

/** A produced audio file is only valid if it has real, audible duration — not an empty header. */
async function audioHasRealDuration(filePath, minSec = 0.25) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).size <= 800) return false;
  try {
    const d = await getDuration(filePath);
    return Number.isFinite(d) && d >= minSec;
  } catch (_) {
    return false;
  }
}

/**
 * Force every voice line up to a loud, consistent broadcast level (~-16 LUFS).
 * This is what guarantees the voiceover is actually audible regardless of engine.
 */
async function normalizeVoiceLoudness(outPath) {
  const tmp = outPath.replace(/\.mp3$/i, '.norm.mp3');
  try {
    await ffmpeg([
      '-y', '-i', outPath,
      '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11',
      '-ar', '44100', '-codec:a', 'libmp3lame', '-q:a', '2',
      tmp
    ]);
    if (await audioHasRealDuration(tmp)) {
      fs.renameSync(tmp, outPath);
    } else if (fs.existsSync(tmp)) {
      fs.unlinkSync(tmp);
    }
  } catch (_) {
    if (fs.existsSync(tmp)) { try { fs.unlinkSync(tmp); } catch (__) {} }
  }
  return outPath;
}

function pickOpenAiVoice(characterId) {
  const sum = [...(characterId || 'narrator')].reduce((a, c) => a + c.charCodeAt(0), 0);
  return OPENAI_VOICES[sum % OPENAI_VOICES.length];
}

function isValidAudio(filePath) {
  return fs.existsSync(filePath) && fs.statSync(filePath).size > 800;
}

async function openaiTts(text, characterId, outPath, apiKey) {
  const openai = new OpenAI({ apiKey });
  const response = await openai.audio.speech.create({
    model: 'tts-1',
    voice: pickOpenAiVoice(characterId),
    input: text.slice(0, 4096)
  });
  const buffer = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(outPath, buffer);
}

function edgeTtsBinaries() {
  const home = process.env.HOME || '';
  return [
    'edge-tts',
    path.join(home, 'Library/Python/3.14/bin/edge-tts'),
    path.join(home, 'Library/Python/3.13/bin/edge-tts'),
    path.join(home, 'Library/Python/3.12/bin/edge-tts'),
    path.join(home, 'Library/Python/3.11/bin/edge-tts'),
    path.join(home, 'Library/Python/3.10/bin/edge-tts'),
    path.join(home, 'Library/Python/3.9/bin/edge-tts'),
    '/opt/homebrew/bin/edge-tts',
    '/usr/local/bin/edge-tts'
  ];
}

function pythonBinaries() {
  return ['python3.14', 'python3.13', 'python3.12', 'python3.11', 'python3', 'python3.9'];
}

async function edgeTtsCli(text, voice, outPath) {
  let lastErr;
  for (const bin of edgeTtsBinaries()) {
    try {
      await run(bin, ['--voice', voice, '--text', text, '--write-media', outPath]);
      if (isValidAudio(outPath)) return;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('edge-tts not found');
}

async function edgeTtsPython(text, voice, outPath) {
  let lastErr;
  for (const bin of pythonBinaries()) {
    try {
      await run(bin, ['-m', 'edge_tts', '--voice', voice, '--text', text, '--write-media', outPath]);
      if (isValidAudio(outPath)) return;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('edge_tts python module not found');
}

async function sayTts(text, voice, outPath) {
  if (process.platform !== 'darwin') throw new Error('macOS say unavailable');
  const wav = outPath.replace(/\.mp3$/i, '.say.wav');
  const macVoice = resolveSayVoice(MAC_VOICES[voice] || 'Samantha');
  await run('say', ['-v', macVoice, '-o', wav, '--data-format=LEI16@22050', text]);
  if (!(await audioHasRealDuration(wav))) {
    if (fs.existsSync(wav)) { try { fs.unlinkSync(wav); } catch (_) {} }
    throw new Error(`macOS say produced no audio (voice "${macVoice}" unavailable or no audio service)`);
  }
  await ffmpeg(['-y', '-i', wav, '-ar', '44100', '-codec:a', 'libmp3lame', '-q:a', '2', outPath]);
  if (fs.existsSync(wav)) { try { fs.unlinkSync(wav); } catch (_) {} }
}

let _espeakBin;
function espeakBinary() {
  if (_espeakBin !== undefined) return _espeakBin;
  _espeakBin = findBinary(['espeak-ng', 'espeak', '/opt/homebrew/bin/espeak-ng', '/usr/local/bin/espeak-ng', '/usr/bin/espeak-ng']);
  return _espeakBin;
}

/** Fully-offline, headless fallback that speaks REAL WORDS (robotic but intelligible). */
async function espeakNgTts(text, outPath) {
  const bin = espeakBinary();
  if (!bin) throw new Error('espeak-ng not installed');
  const wav = outPath.replace(/\.mp3$/i, '.espeak.wav');
  await run(bin, ['-v', 'en-us+m3', '-s', '160', '-p', '40', '-a', '180', '-w', wav, text]);
  if (!(await audioHasRealDuration(wav))) {
    if (fs.existsSync(wav)) { try { fs.unlinkSync(wav); } catch (_) {} }
    throw new Error('espeak-ng produced no audio');
  }
  await ffmpeg(['-y', '-i', wav, '-ar', '44100', '-codec:a', 'libmp3lame', '-q:a', '2', outPath]);
  if (fs.existsSync(wav)) { try { fs.unlinkSync(wav); } catch (_) {} }
}

/**
 * LAST-RESORT placeholder so a render can complete offline. This is NOT speech —
 * it is a faint tone and MUST be flagged so callers can warn instead of shipping
 * a "silent" video. Disabled by default; enable with ALLOW_TONE_FALLBACK=1.
 */
async function fallbackTone(text, outPath) {
  const words = (text || '').trim().split(/\s+/).filter(Boolean).length;
  const duration = Math.min(8, Math.max(1.2, words * 0.34));
  await ffmpeg([
    '-y', '-f', 'lavfi', '-i', `sine=frequency=220:duration=${duration}`,
    '-af', 'volume=0.08', '-ar', '44100', '-codec:a', 'libmp3lame', '-q:a', '4', outPath
  ]);
}

const { isQuotaOrAuthError, shouldSkipOpenAi, markOpenAiBlocked } = require('../utils/openai-errors');

/**
 * Synthesize one line. Tries real speech engines in order, validates the output
 * actually contains audio, then normalizes it to a loud, consistent level.
 * Throws (instead of silently shipping a beep) when no real voice is available,
 * unless ALLOW_TONE_FALLBACK=1 is set.
 *
 * @returns {Promise<{ path: string, engine: string, voiced: boolean }>}
 */
async function synthesizeOne(text, voice, outPath, apiKey, characterId) {
  const engines = [];
  // Offline-first mode: skip cloud engines (no internet needed, no edge-tts timeout waits).
  const offlineOnly = process.env.TTS_OFFLINE === '1';
  const openaiUsable = apiKey && !shouldSkipOpenAi() && !offlineOnly;
  if (openaiUsable) {
    engines.push(['openai', async () => {
      try {
        await openaiTts(text, characterId, outPath, apiKey);
      } catch (e) {
        if (isQuotaOrAuthError(e.message)) markOpenAiBlocked();
        throw e;
      }
    }]);
  }
  if (!offlineOnly) {
    engines.push(['edge-tts', () => edgeTtsCli(text, voice, outPath)]);
    engines.push(['edge-tts(py)', () => edgeTtsPython(text, voice, outPath)]);
  }
  engines.push(['macos-say', () => sayTts(text, voice, outPath)]);
  engines.push(['espeak-ng', () => espeakNgTts(text, outPath)]);

  const errors = [];
  for (const [name, fn] of engines) {
    try {
      await fn();
      if (await audioHasRealDuration(outPath)) {
        await normalizeVoiceLoudness(outPath);
        return { path: outPath, engine: name, voiced: true };
      }
      errors.push(`${name}: no audible audio`);
    } catch (e) {
      errors.push(`${name}: ${e.message}`);
    }
  }

  if (process.env.ALLOW_TONE_FALLBACK === '1') {
    await fallbackTone(text, outPath);
    console.warn(`[tts] ⚠️  No speech engine worked — wrote SILENT placeholder tone. Voiceover will be missing. Tried: ${errors.join(' | ')}`);
    return { path: outPath, engine: 'tone', voiced: false };
  }

  throw new Error(
    `No voiceover engine available — refusing to ship a silent video.\n` +
    `  Install one of: edge-tts (pip3 install edge-tts), or ensure macOS 'say' voices are installed, or set a working OPENAI_API_KEY.\n` +
    `  Attempts: ${errors.join(' | ')}`
  );
}

async function synthesizeLines(lines, workDir, defaultCharacterId, apiKey, voiceId = null) {
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
  const { resolveVoiceId } = require('./voices');
  const segments = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const char =
      characters.find((c) => c.id === line.characterId) ||
      characters.find((c) => c.id === defaultCharacterId) ||
      characters[0];
    const out = path.join(workDir, `line_${i}.mp3`);
    const voice = voiceId ? resolveVoiceId(voiceId) : char.voice;
    const result = await synthesizeOne(line.text, voice, out, apiKey, char.id);
    segments.push({
      path: out,
      text: line.text,
      speaker: line.speaker || char.name,
      engine: result.engine,
      voiced: result.voiced
    });
  }
  return segments;
}

module.exports = { synthesizeLines, synthesizeOne, resolveSayVoice, getInstalledSayVoices, normalizeVoiceLoudness };
