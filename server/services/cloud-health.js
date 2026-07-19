const OpenAI = require('openai');

function withTimeout(promise, timeoutMs, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out`)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function probeInternet() {
  // Neutral reachability probe to distinguish "no network" from "bad credentials".
  for (const url of ['https://api.openai.com/v1', 'https://www.google.com', 'https://api.replicate.com']) {
    try {
      await withTimeout(fetch(url, { method: 'HEAD' }), 6000, 'Internet probe');
      return true;
    } catch (_) {
      // try next host
    }
  }
  return false;
}

function classifyError(message = '') {
  const m = message.toLowerCase();
  if (
    m.includes('timed out') ||
    m.includes('fetch failed') ||
    m.includes('connection error') ||
    m.includes('enotfound') ||
    m.includes('econnrefused') ||
    m.includes('network')
  ) {
    return 'network';
  }
  if (m.includes('401') || m.includes('unauthorized') || m.includes('invalid api key') || m.includes('incorrect api key')) {
    return 'auth';
  }
  if (m.includes('429') || m.includes('quota') || m.includes('billing')) {
    return 'quota';
  }
  return 'unknown';
}

async function checkOpenAi(apiKey, online) {
  if (!apiKey) {
    return { configured: false, connected: false, provider: 'openai', error: 'OpenAI API key missing', reason: 'missing' };
  }
  try {
    const openai = new OpenAI({ apiKey });
    await withTimeout(openai.models.list(), 8000, 'OpenAI health check');
    return { configured: true, connected: true, provider: 'openai' };
  } catch (e) {
    const reason = online ? classifyError(e.message) : 'network';
    return { configured: true, connected: false, provider: 'openai', error: e.message, reason };
  }
}

async function checkReplicate(token, online) {
  if (!token) {
    return {
      configured: false,
      connected: false,
      provider: 'replicate',
      error: 'Replicate API token missing',
      reason: 'missing'
    };
  }
  try {
    const res = await withTimeout(
      fetch('https://api.replicate.com/v1/account', {
        headers: { Authorization: `Token ${token}` }
      }),
      8000,
      'Replicate health check'
    );
    if (!res.ok) throw new Error(`Replicate returned ${res.status}`);
    return { configured: true, connected: true, provider: 'replicate' };
  } catch (e) {
    const reason = online ? classifyError(e.message) : 'network';
    return { configured: true, connected: false, provider: 'replicate', error: e.message, reason };
  }
}

async function getCloudHealth({ openaiApiKey, replicateToken }) {
  const online = await probeInternet();
  const [openai, replicate] = await Promise.all([
    checkOpenAi(openaiApiKey, online),
    checkReplicate(replicateToken, online)
  ]);

  let blocker = null;
  if (!online) blocker = 'no-internet';
  else if (!openai.connected && openai.reason === 'auth') blocker = 'openai-auth';
  else if (!replicate.connected && !replicate.configured) blocker = 'replicate-missing';
  else if (!replicate.connected && replicate.reason === 'auth') blocker = 'replicate-auth';

  return {
    online,
    openai,
    replicate,
    cloudReady: openai.connected && replicate.connected,
    generationReady: openai.connected,
    videoAiReady: replicate.connected,
    blocker
  };
}

module.exports = { getCloudHealth };
