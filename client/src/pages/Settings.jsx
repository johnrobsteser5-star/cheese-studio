import { useEffect, useState } from 'react';
import {
  getAiModels,
  getBrandKits,
  getCloudHealth,
  getLocalEngine,
  getSettings,
  getStylePacks,
  getTools,
  saveSettings
} from '../api';

export default function Settings() {
  const [openaiConfigured, setOpenaiConfigured] = useState(false);
  const [tools, setTools] = useState(null);
  const [models, setModels] = useState([]);
  const [styles, setStyles] = useState([]);
  const [brandKits, setBrandKits] = useState([]);
  const [openaiKey, setOpenaiKey] = useState('');
  const [replicateKey, setReplicateKey] = useState('');
  const [pexelsKey, setPexelsKey] = useState('');
  const [elevenlabsKey, setElevenlabsKey] = useState('');
  const [voiceCloneUrl, setVoiceCloneUrl] = useState('');
  const [elevenlabsConfigured, setElevenlabsConfigured] = useState(false);
  const [voiceCloneConfigured, setVoiceCloneConfigured] = useState(false);
  const [imageToVideoModel, setImageToVideoModel] = useState('');
  const [motionTransferModel, setMotionTransferModel] = useState('');
  const [aiVideoConfigured, setAiVideoConfigured] = useState(false);
  const [cloudHealth, setCloudHealth] = useState(null);
  const [checkingCloud, setCheckingCloud] = useState(false);
  const [videoEngine, setVideoEngine] = useState('auto');
  const [localVideoUrl, setLocalVideoUrl] = useState('http://127.0.0.1:8765');
  const [localEngine, setLocalEngine] = useState(null);
  const [saved, setSaved] = useState(false);

  const refreshCloudHealth = async () => {
    setCheckingCloud(true);
    try {
      const result = await getCloudHealth();
      setCloudHealth(result.data);
      if (result.data?.localEngine) setLocalEngine(result.data.localEngine);
    } finally {
      setCheckingCloud(false);
    }
  };

  useEffect(() => {
    getSettings()
      .then((r) => {
        setOpenaiConfigured(r.openaiConfigured);
        setAiVideoConfigured(r.aiVideoConfigured || r.localEngine?.running);
        setImageToVideoModel(r.imageToVideoModel || '');
        setMotionTransferModel(r.motionTransferModel || '');
        setVideoEngine(r.videoEngine || 'auto');
        if (r.localVideoUrl) setLocalVideoUrl(r.localVideoUrl);
        if (r.localEngine) setLocalEngine(r.localEngine);
        setElevenlabsConfigured(!!r.elevenlabsConfigured);
        setVoiceCloneConfigured(!!r.voiceCloneConfigured);
        if (r.voiceCloneUrl) setVoiceCloneUrl(r.voiceCloneUrl);
      })
      .catch(() => {});
    getLocalEngine()
      .then((r) => {
        if (r.data) {
          setLocalEngine(r.data);
          if (r.data.running) setAiVideoConfigured(true);
        }
      })
      .catch(() => {});
    getTools().then(setTools).catch(() => {});
    getAiModels().then((r) => setModels(r.data || [])).catch(() => {});
    getStylePacks().then((r) => setStyles(r.data || [])).catch(() => {});
    getBrandKits().then((r) => setBrandKits(r.data || [])).catch(() => {});
    refreshCloudHealth().catch(() => {});
  }, []);

  const save = async () => {
    const body = { imageToVideoModel, motionTransferModel, videoEngine, localVideoUrl, voiceCloneUrl };
    // Include key fields only if user typed something (empty = clear the stored key)
    if (openaiKey !== undefined) body.openaiApiKey = openaiKey;
    if (replicateKey !== undefined) body.replicateApiToken = replicateKey;
    if (pexelsKey !== undefined) body.pexelsApiKey = pexelsKey;
    if (elevenlabsKey !== undefined) body.elevenlabsApiKey = elevenlabsKey;
    await saveSettings(body);
    setSaved(true);
    if (openaiKey) setOpenaiConfigured(true);
    else if (openaiKey === '') setOpenaiConfigured(false);
    if (replicateKey) setAiVideoConfigured(true);
    if (elevenlabsKey) setElevenlabsConfigured(true);
    else if (elevenlabsKey === '') setElevenlabsConfigured(false);
    setVoiceCloneConfigured(!!(elevenlabsKey || voiceCloneUrl));
    setTimeout(() => setSaved(false), 2000);
    getTools().then(setTools).catch(() => {});
    refreshCloudHealth().catch(() => {});
  };

  const openaiHealth = cloudHealth?.openai;
  const replicateHealth = cloudHealth?.replicate;

  return (
    <div>
      <h1>Settings</h1>
      <p className="sub">
        Three keys, one engine choice — the expert AI director handles everything else.
      </p>
      <div className="card">
        <p>
          <strong>Plan:</strong> Personal · Unlimited · Expert AI built in
        </p>
        <p style={{ marginTop: 8 }}>
          <strong>OpenAI:</strong> {openaiConfigured ? 'Connected' : 'Not configured'}
        </p>
        <p style={{ marginTop: 8 }}>
          <strong>AI video provider:</strong> {aiVideoConfigured ? 'Connected' : 'Local fallback only'}
        </p>
        {cloudHealth && openaiHealth && replicateHealth && (
          <div
            style={{
              marginTop: 12,
              padding: '0.85rem',
              border: '1px solid var(--border)',
              borderRadius: 8,
              background: cloudHealth.cloudReady ? 'var(--accent-dim)' : 'rgba(234,179,8,0.12)'
            }}
          >
            <p style={{ marginBottom: 6 }}>
              <strong>Cloud AI status:</strong>{' '}
              {cloudHealth.cloudReady
                ? 'fully connected'
                : cloudHealth.generationReady
                  ? 'OpenAI connected (no video provider)'
                  : 'not connected'}
            </p>
            <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
              Internet reachable: {cloudHealth.online ? '✓ yes' : '✗ no'}
            </p>
            <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
              OpenAI: {openaiHealth.connected ? '✓ connected' : openaiHealth.error || 'not connected'}
            </p>
            <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
              Replicate video AI: {replicateHealth.connected ? '✓ connected' : replicateHealth.error || 'not connected'}
            </p>
            {cloudHealth.blocker === 'no-internet' && (
              <p style={{ fontSize: '0.82rem', color: '#ef4444', marginTop: 8, lineHeight: 1.5 }}>
                <strong>No internet reachable from the server process.</strong> This usually means the app was launched
                inside a restricted/sandboxed environment. Stop it and run <code>npm run dev</code> in your own Terminal
                (not via an AI agent), then retry. Cloud AI cannot work until the server itself can reach the internet.
              </p>
            )}
            {cloudHealth.blocker === 'openai-auth' && (
              <p style={{ fontSize: '0.82rem', color: '#ef4444', marginTop: 8, lineHeight: 1.5 }}>
                <strong>OpenAI rejected the API key.</strong> The key is invalid, expired, or has no billing/credits.
                Create a fresh key at platform.openai.com and confirm the account has an active payment method.
              </p>
            )}
            {(cloudHealth.blocker === 'replicate-missing' || cloudHealth.blocker === 'replicate-auth') &&
              !localEngine?.running && (
              <p style={{ fontSize: '0.82rem', color: '#eab308', marginTop: 8, lineHeight: 1.5 }}>
                <strong>No AI video engine running.</strong> Start local LTX with <code>npm run local-ai</code>, or add
                a Replicate token for cloud image-to-video.
              </p>
            )}
          </div>
        )}
        <div
          style={{
            marginTop: 12,
            padding: '0.85rem',
            border: '1px solid var(--border)',
            borderRadius: 8,
            background: localEngine?.running ? 'var(--accent-dim)' : 'rgba(99,102,241,0.10)'
          }}
        >
          <p style={{ marginBottom: 6 }}>
            <strong>Local AI engine (Apple Silicon):</strong>{' '}
            {localEngine?.running
              ? localEngine.loaded
                ? `✓ running · model loaded (${localEngine.device || 'mps'})`
                : localEngine.loading
                  ? '✓ running · loading model…'
                  : `✓ running (${localEngine.device || 'mps'}) · model loads on first video`
              : '○ not running'}
          </p>
          <p style={{ fontSize: '0.82rem', color: 'var(--muted)', lineHeight: 1.5, marginTop: 6 }}>
            LTX and talking-head auto-start with <code>npm run dev</code>. For real lip-sync: <code>npm run local-talking-head:setup</code>
          </p>
          {!localEngine?.running && (
            <p style={{ fontSize: '0.82rem', color: 'var(--muted)', lineHeight: 1.5 }}>
              Not running yet? One-time: <code>npm run local-ai:setup</code> then restart dev.
            </p>
          )}
          {localEngine?.error && localEngine?.running && (
            <p style={{ fontSize: '0.8rem', color: '#ef4444', marginTop: 6 }}>Worker error: {localEngine.error}</p>
          )}
          <label style={{ marginTop: 10 }}>Video engine</label>
          <select value={videoEngine} onChange={(e) => setVideoEngine(e.target.value)}>
            <option value="auto">Auto — local if running, else cloud, else caption fallback</option>
            <option value="local">Local only (Apple Silicon LTX-Video)</option>
            <option value="cloud">Cloud only (Replicate)</option>
            <option value="off">Off — caption / Ken Burns only (fastest, no AI)</option>
          </select>
          </div>
        <label style={{ marginTop: '1rem' }}>OpenAI API Key — expert director + voices</label>
        <input type="password" placeholder="sk-..." value={openaiKey} onChange={(e) => setOpenaiKey(e.target.value)} />
        <label style={{ marginTop: '0.85rem' }}>
          Pexels API Key — free stock footage
          <span style={{ marginLeft: 6, fontSize: '0.8rem', color: 'var(--muted)' }}>
            <a href="https://www.pexels.com/api/" target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>pexels.com/api</a>
          </span>
        </label>
        <input type="password" placeholder="Pexels API key" value={pexelsKey} onChange={(e) => setPexelsKey(e.target.value)} />
        <label>Replicate API Token (optional cloud AI video)</label>
        <input type="password" placeholder="r8_..." value={replicateKey} onChange={(e) => setReplicateKey(e.target.value)} />

        <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
          <p style={{ marginBottom: 8 }}>
            <strong>Voice cloning:</strong>{' '}
            {voiceCloneConfigured ? '✓ configured' : '○ not configured'}
          </p>
          <label>
            ElevenLabs API Key — instant voice cloning
            <span style={{ marginLeft: 6, fontSize: '0.8rem', color: 'var(--muted)' }}>
              {elevenlabsConfigured ? '(saved)' : ''}
            </span>
          </label>
          <input type="password" placeholder="ElevenLabs API key" value={elevenlabsKey} onChange={(e) => setElevenlabsKey(e.target.value)} />
          <label>Local voice-clone (XTTS) server URL — optional, fully offline</label>
          <input type="text" placeholder="http://127.0.0.1:8020" value={voiceCloneUrl} onChange={(e) => setVoiceCloneUrl(e.target.value)} />
          <p style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: 4, lineHeight: 1.5 }}>
            Either one enables “Clone a voice” in Image to Video. ElevenLabs needs internet; XTTS runs locally
            (POST <code>/clone</code> with <code>text</code> + <code>speaker_wav</code>).
          </p>
        </div>

        <button className="btn btn-primary" style={{ marginTop: '1rem' }} onClick={save}>
          Save
        </button>
        <button className="btn btn-outline" style={{ marginLeft: 8 }} disabled={checkingCloud} onClick={refreshCloudHealth}>
          {checkingCloud ? 'Checking…' : 'Check status'}
        </button>
        {saved && <span style={{ marginLeft: 8, color: 'var(--accent)' }}>Saved</span>}
        <details style={{ marginTop: '1.25rem' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Advanced (optional)</summary>
          <div style={{ marginTop: '0.75rem' }}>
            <label>Local AI worker URL</label>
            <input
              type="text"
              placeholder="http://127.0.0.1:8765"
              value={localVideoUrl}
              onChange={(e) => setLocalVideoUrl(e.target.value)}
            />
            <label>Image-to-video model</label>
            <input
              type="text"
              placeholder="stability-ai/stable-video-diffusion"
              value={imageToVideoModel}
              onChange={(e) => setImageToVideoModel(e.target.value)}
            />
            <label>Motion-transfer model</label>
            <input
              type="text"
              placeholder="Only for motion transfer"
              value={motionTransferModel}
              onChange={(e) => setMotionTransferModel(e.target.value)}
            />
            {tools && (
              <ul style={{ fontSize: '0.85rem', color: 'var(--muted)', marginTop: 12, lineHeight: 1.8 }}>
                <li>ffmpeg: {tools.ffmpeg ? '✓' : '✗'}</li>
                <li>TTS: {tools.tts ? '✓' : `✗ ${tools.ttsError || ''}`}</li>
                <li>
                  AI video:{' '}
                  {tools.localAi
                    ? `✓ Local LTX${tools.localAiLoaded ? ` (${tools.localAiDevice || 'mps'})` : ''}`
                    : tools.aiVideo
                      ? `✓ Replicate`
                      : '✗ start npm run local-ai'}
                </li>
              </ul>
            )}
            {models.length > 0 && (
              <ul style={{ fontSize: '0.85rem', color: 'var(--muted)', lineHeight: 1.6, marginTop: 8 }}>
                {models.map((m) => (
                  <li key={m.id}>{m.label}: {m.specialty}</li>
                ))}
              </ul>
            )}
          </div>
        </details>
      </div>
    </div>
  );
}
