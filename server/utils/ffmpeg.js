const { execFile, execFileSync } = require('child_process');
const path = require('path');

let ffmpegPath = 'ffmpeg';
let ffprobePath = 'ffprobe';

// Prefer Homebrew / system binaries on Apple Silicon (avoids ffprobe-static x86 bug)
const HOMEBREW_BIN = '/opt/homebrew/bin';
function systemBin(name) {
  const p = path.join(HOMEBREW_BIN, name);
  try { execFileSync(p, ['-version'], { timeout: 5000, stdio: 'pipe' }); return p; } catch (_) {}
  return null;
}
function staticBin(getPath) {
  try {
    const p = getPath();
    if (!p) return null;
    execFileSync(p, ['-version'], { timeout: 5000, stdio: 'pipe' });
    return p;
  } catch (_) { return null; }
}

// ffmpeg-static is preferred for ffmpeg: it includes libass (subtitles filter).
// Homebrew ffmpeg lacks libass by default.
ffmpegPath  = staticBin(() => require('ffmpeg-static'))  || systemBin('ffmpeg')  || 'ffmpeg';
// ffprobe-static ships an x86 binary on Apple Silicon (broken); prefer Homebrew arm64 build.
ffprobePath = systemBin('ffprobe') || staticBin(() => require('ffprobe-static').path) || 'ffprobe';

function run(bin, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: opts.timeout || 600000, cwd: opts.cwd }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message || '').trim() || err.message));
      else resolve(stdout);
    });
  });
}

function ffmpeg(args, opts) {
  return run(ffmpegPath, args, opts);
}

function ffprobe(args, opts) {
  return run(ffprobePath, args, opts);
}

async function getDuration(file) {
  if (!file) throw new Error('getDuration: no file provided');
  const out = await ffprobe([
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    file
  ]);
  const n = parseFloat(String(out).trim());
  if (!Number.isFinite(n) || n <= 0) throw new Error(`getDuration: invalid duration for ${file}`);
  return n;
}

function escapeSubPath(p) {
  return path.resolve(p).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "'\\''");
}

async function hasAudioStream(file) {
  try {
    const out = await ffprobe([
      '-v', 'error', '-select_streams', 'a',
      '-show_entries', 'stream=codec_type',
      '-of', 'csv=p=0', file
    ]);
    return String(out).trim().includes('audio');
  } catch {
    return false;
  }
}

module.exports = { ffmpeg, ffprobe, getDuration, hasAudioStream, escapeSubPath, ffmpegPath, ffprobePath };
