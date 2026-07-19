/**
 * Voice cloning provider abstraction.
 *
 * Two backends are supported (auto-detected from config):
 *   1. ElevenLabs (cloud)  — set ELEVENLABS_API_KEY. Instant voice cloning from a short sample.
 *   2. Local XTTS server   — set VOICE_CLONE_URL (e.g. http://127.0.0.1:8020).
 *                            Expected: POST {url}/clone  (multipart: text, speaker_wav) -> audio bytes.
 *
 * If neither is configured, synthesizeClonedVoice throws a clear, actionable error
 * so callers can fall back to a normal narrator voice instead of failing silently.
 */
const fs = require('fs');
const path = require('path');

function getCloneConfig({ elevenlabsKey, cloneUrl } = {}) {
  const key = elevenlabsKey || process.env.ELEVENLABS_API_KEY || '';
  const url = cloneUrl || process.env.VOICE_CLONE_URL || '';
  let provider = null;
  if (url) provider = 'xtts';
  else if (key) provider = 'elevenlabs';
  return { provider, key, url };
}

function isVoiceCloneConfigured(opts) {
  return !!getCloneConfig(opts).provider;
}

async function readFileAsBlob(filePath, type) {
  const buf = await fs.promises.readFile(filePath);
  return new Blob([buf], { type });
}

/** ElevenLabs: create an instant voice from the sample, synthesize, then clean up the voice. */
async function elevenLabsClone({ text, samplePath, outPath, key }) {
  if (typeof fetch !== 'function') throw new Error('Node 18+ (global fetch) required for ElevenLabs cloning');
  const name = `cheese-clone-${Date.now()}`;

  const addForm = new FormData();
  addForm.append('name', name);
  addForm.append('files', await readFileAsBlob(samplePath, 'audio/mpeg'), path.basename(samplePath));
  const addRes = await fetch('https://api.elevenlabs.io/v1/voices/add', {
    method: 'POST',
    headers: { 'xi-api-key': key },
    body: addForm
  });
  if (!addRes.ok) {
    const msg = await addRes.text().catch(() => addRes.statusText);
    throw new Error(`ElevenLabs voice add failed (${addRes.status}): ${msg.slice(0, 200)}`);
  }
  const { voice_id: voiceId } = await addRes.json();
  if (!voiceId) throw new Error('ElevenLabs did not return a voice_id');

  try {
    const ttsRes = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({
        text,
        model_id: 'eleven_multilingual_v2',
        voice_settings: { stability: 0.5, similarity_boost: 0.85 }
      })
    });
    if (!ttsRes.ok) {
      const msg = await ttsRes.text().catch(() => ttsRes.statusText);
      throw new Error(`ElevenLabs TTS failed (${ttsRes.status}): ${msg.slice(0, 200)}`);
    }
    const buf = Buffer.from(await ttsRes.arrayBuffer());
    await fs.promises.writeFile(outPath, buf);
  } finally {
    // Best-effort cleanup so we don't fill the ElevenLabs voice library.
    fetch(`https://api.elevenlabs.io/v1/voices/${voiceId}`, {
      method: 'DELETE',
      headers: { 'xi-api-key': key }
    }).catch(() => {});
  }
  return outPath;
}

/** Local XTTS-style server: POST multipart {text, speaker_wav} -> audio bytes. */
async function xttsClone({ text, samplePath, outPath, url }) {
  if (typeof fetch !== 'function') throw new Error('Node 18+ (global fetch) required for XTTS cloning');
  const endpoint = url.replace(/\/$/, '') + '/clone';
  const form = new FormData();
  form.append('text', text);
  form.append('speaker_wav', await readFileAsBlob(samplePath, 'audio/wav'), path.basename(samplePath));
  const res = await fetch(endpoint, { method: 'POST', body: form });
  if (!res.ok) {
    const msg = await res.text().catch(() => res.statusText);
    throw new Error(`XTTS clone server failed (${res.status}): ${msg.slice(0, 200)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.promises.writeFile(outPath, buf);
  return outPath;
}

/**
 * Synthesize `text` in the cloned voice from `samplePath`, writing to `outPath`.
 * @returns {Promise<{ outPath: string, provider: string }>}
 */
async function synthesizeClonedVoice({ text, samplePath, outPath, elevenlabsKey, cloneUrl }) {
  if (!text || !text.trim()) throw new Error('No narration text to clone');
  if (!samplePath || !fs.existsSync(samplePath)) throw new Error('Voice sample file is missing');
  const { provider, key, url } = getCloneConfig({ elevenlabsKey, cloneUrl });
  if (!provider) {
    throw new Error(
      'Voice cloning is not configured. Add an ElevenLabs API key (Settings) ' +
      'or run a local XTTS server and set its URL, then try again.'
    );
  }
  if (provider === 'xtts') {
    await xttsClone({ text, samplePath, outPath, url });
  } else {
    await elevenLabsClone({ text, samplePath, outPath, key });
  }
  return { outPath, provider };
}

module.exports = { synthesizeClonedVoice, isVoiceCloneConfigured, getCloneConfig };
