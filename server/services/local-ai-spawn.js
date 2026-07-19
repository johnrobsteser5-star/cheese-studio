const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { getLocalEngineStatus } = require('./local-ai-video');
const { getTalkingHeadStatus } = require('./talking-head');

const LOCAL_AI_DIR = path.join(__dirname, '..', 'local-ai');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForWorker(checkFn, url, attempts = 45, intervalMs = 2000) {
  for (let i = 0; i < attempts; i++) {
    const status = await checkFn(url);
    if (status.running) return status;
    await sleep(intervalMs);
  }
  return { running: false, error: 'startup timeout' };
}

function spawnDetached(scriptName) {
  const scriptPath = path.join(LOCAL_AI_DIR, scriptName);
  if (!fs.existsSync(scriptPath)) {
    return { started: false, error: `${scriptName} not found` };
  }
  const venv = path.join(LOCAL_AI_DIR, '.venv');
  if (!fs.existsSync(venv)) {
    return { started: false, error: 'Run npm run local-ai:setup first' };
  }
  const child = spawn('bash', [scriptPath], {
    cwd: LOCAL_AI_DIR,
    detached: true,
    stdio: 'ignore',
    env: { ...process.env }
  });
  child.unref();
  return { started: true };
}

async function ensureLocalAiRunning(url, { autoStart = true } = {}) {
  const current = await getLocalEngineStatus(url);
  if (current.running) return current;
  if (!autoStart || process.env.AUTO_START_LOCAL_AI === 'false') return current;

  console.log('[local-ai] LTX worker not running — auto-starting…');
  const spawnResult = spawnDetached('run.sh');
  if (!spawnResult.started) {
    console.warn('[local-ai] Auto-start skipped:', spawnResult.error);
    return current;
  }
  const ready = await waitForWorker(getLocalEngineStatus, url);
  if (ready.running) console.log('[local-ai] LTX worker ready');
  else console.warn('[local-ai] LTX auto-start timed out — run: npm run local-ai');
  return ready;
}

async function ensureTalkingHeadRunning(url, { autoStart = true } = {}) {
  const current = await getTalkingHeadStatus(url);
  if (current.running) return current;
  if (!autoStart || process.env.AUTO_START_TALKING_HEAD === 'false') return current;

  console.log('[talking-head] Worker not running — auto-starting…');
  const spawnResult = spawnDetached('run_talking_head.sh');
  if (!spawnResult.started) {
    console.warn('[talking-head] Auto-start skipped:', spawnResult.error);
    return current;
  }
  const ready = await waitForWorker(getTalkingHeadStatus, url);
  if (ready.running) console.log(`[talking-head] Ready (wav2lip: ${ready.wav2lip ? 'yes' : 'audio-reactive fallback'})`);
  return ready;
}

async function ensureAllLocalEngines(localVideoUrl, talkingHeadUrl) {
  const [ltx, head] = await Promise.all([
    ensureLocalAiRunning(localVideoUrl),
    ensureTalkingHeadRunning(talkingHeadUrl)
  ]);
  return { ltx, talkingHead: head };
}

module.exports = { ensureLocalAiRunning, ensureTalkingHeadRunning, ensureAllLocalEngines };
