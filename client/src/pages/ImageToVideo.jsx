import { useEffect, useRef, useState } from 'react';
import { pollProject, getVoices } from '../api';
import ReferenceImagesUploader from '../components/ReferenceImagesUploader';

const ACTIVE = new Set(['processing', 'preparing', 'generating_voice', 'rendering_ai_video_local', 'rendering_ai_video_cloud', 'rendering_video', 'finalizing']);

const STATUS_LABELS = {
  preparing: 'Preparing…',
  generating_voice: 'Generating voiceover…',
  rendering_ai_video_local: 'LTX AI generating — this takes a few minutes…',
  rendering_ai_video_cloud: 'Cloud AI generating…',
  rendering_video: 'Compositing final video…',
  finalizing: 'Adding audio & wrapping up…',
  completed: 'Done!',
  failed: 'Failed',
};

const FALLBACK_TRANSITIONS = [
  { id: 'none', label: 'Hard cut (no transition)' },
  { id: 'fade', label: 'Crossfade (dissolve)' },
  { id: 'fadeblack', label: 'Fade through black' },
  { id: 'slideleft', label: 'Slide left' },
  { id: 'wiperight', label: 'Wipe right' },
];

const MUSIC_BEDS = [
  { id: 'none', label: 'No music' },
  { id: 'epic', label: 'Epic / cinematic' },
  { id: 'upbeat', label: 'Upbeat' },
  { id: 'lofi', label: 'Lo-fi' },
  { id: 'chill', label: 'Chill ambient' },
  { id: 'futuristic', label: 'Futuristic' },
];

const MUSIC_LEVELS = [
  { id: '0.05', label: 'Soft (under voice)' },
  { id: '0.09', label: 'Medium' },
  { id: '0.14', label: 'Strong' },
];

export default function ImageToVideo() {
  const [images, setImages] = useState([]);
  const [prompt, setPrompt] = useState('');
  const [duration, setDuration] = useState('5');

  const [transition, setTransition] = useState('fade');
  const [transitions, setTransitions] = useState(FALLBACK_TRANSITIONS);

  const [narrationMode, setNarrationMode] = useState('auto');
  const [narrationScript, setNarrationScript] = useState('');
  const [voiceId, setVoiceId] = useState('en-US-JennyNeural');
  const [voices, setVoices] = useState([]);

  const [audioBed, setAudioBed] = useState('none');
  const [audioBedLevel, setAudioBedLevel] = useState('0.05');

  const [useVoiceClone, setUseVoiceClone] = useState(false);
  const [voiceSample, setVoiceSample] = useState(null);
  const [voiceCloneConfigured, setVoiceCloneConfigured] = useState(false);

  const [status, setStatus] = useState('');
  const [projectId, setProjectId] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [error, setError] = useState('');
  const [renderSource, setRenderSource] = useState(null);
  const [renderWarning, setRenderWarning] = useState(null);
  const abortRef = useRef(false);

  const imagesRef = useRef(images);
  imagesRef.current = images;
  useEffect(() => () => {
    imagesRef.current.forEach((img) => { if (img.previewUrl) URL.revokeObjectURL(img.previewUrl); });
  }, []);

  useEffect(() => {
    getVoices()
      .then((r) => {
        if (r.data?.length) setVoices(r.data);
        if (r.transitions?.length) setTransitions(r.transitions);
        setVoiceCloneConfigured(!!r.voiceCloneConfigured);
      })
      .catch(() => {});
  }, []);

  const isActive = ACTIVE.has(status) || (status && status.startsWith('rendering_image_'));

  const submit = async () => {
    if (!images.length) return setError('Upload at least one image');
    if (!prompt.trim()) return setError('Describe the action');
    if (narrationMode === 'custom' && !narrationScript.trim()) return setError('Enter your narration script, or switch narration mode');
    if (useVoiceClone && !voiceSample) return setError('Upload a short voice sample to clone, or turn off voice cloning');
    setError('');
    setPreviewUrl(null);
    setRenderSource(null);
    setRenderWarning(null);
    abortRef.current = false;
    setStatus('processing');
    try {
      const fd = new FormData();
      images.forEach((img) => fd.append('images', img.file));
      fd.append('prompt', prompt);
      fd.append('duration', duration);
      fd.append('transition', transition);
      fd.append('narrationMode', narrationMode);
      if (narrationMode === 'custom') fd.append('narrationScript', narrationScript);
      fd.append('voiceId', voiceId);
      fd.append('audioBed', audioBed);
      fd.append('audioBedLevel', audioBedLevel);
      fd.append('useVoiceClone', String(useVoiceClone));
      if (useVoiceClone && voiceSample) fd.append('voiceSample', voiceSample);

      const res = await fetch('/api/generate/image-to-video', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setProjectId(data.projectId);
      const result = await pollProject(data.projectId, (p) => {
        if (abortRef.current) return;
        setStatus(p.status);
        if (p.renderWarning) setRenderWarning(p.renderWarning);
      });
      setPreviewUrl(result.previewUrl);
      setRenderSource(result.renderSource);
      setRenderWarning(result.renderWarning);
      setStatus('completed');
    } catch (e) {
      if (!abortRef.current) {
        setError(e.message);
        setStatus('failed');
      }
    }
  };

  const RENDER_LABELS = {
    'local-ltx': { label: '✦ LTX-Video AI (local)', color: 'var(--accent)' },
    replicate: { label: '☁ Replicate AI', color: 'var(--accent)' },
    'ken-burns': { label: '⚡ Ken Burns (no AI engine)', color: '#eab308' },
    'caption-only': { label: '⚡ Caption mode', color: '#eab308' },
  };
  const ri = RENDER_LABELS[renderSource];
  const statusLabel = STATUS_LABELS[status] || status.replace(/_/g, ' ');

  const sectionStyle = { marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' };

  return (
    <div>
      <h1>🖼️ Image to Video</h1>
      <p className="sub">
        Upload <strong>unlimited images</strong>, drag to reorder, pick a transition and a narrator (or clone your own voice),
        and add a music bed. Each image becomes a clip stitched into one video.
      </p>
      <div className="card">
        <ReferenceImagesUploader
          images={images}
          onChange={setImages}
          label="Images to animate"
          hint="Add images, then drag tiles or use ◀ ▶ to set the order. They play top-left → bottom-right."
          reorderable
        />

        <label style={{ marginTop: '0.85rem' }}>Action prompt (applies to all images)</label>
        <textarea
          placeholder="e.g. person waves and smiles at camera, golden hour light, smooth slow motion"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          disabled={isActive}
        />

        <label>Duration per image (seconds)</label>
        <input
          type="number" min="1" max="12" step="1"
          value={duration}
          onChange={(e) => setDuration(e.target.value)}
          disabled={isActive}
        />
        {images.length > 1 && (
          <p style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: 4 }}>
            {images.length} images × {duration}s ≈ ~{Math.round(images.length * Number(duration || 5))}s total video
          </p>
        )}

        {/* ── Transitions ─────────────────────────────────────────── */}
        <div style={sectionStyle}>
          <label style={{ marginTop: 0 }}>🎬 Transition between images</label>
          <select value={transition} onChange={(e) => setTransition(e.target.value)} disabled={isActive}>
            {transitions.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </div>

        {/* ── Narration ───────────────────────────────────────────── */}
        <div style={sectionStyle}>
          <label style={{ marginTop: 0 }}>🎙️ Narration</label>
          <select value={narrationMode} onChange={(e) => setNarrationMode(e.target.value)} disabled={isActive}>
            <option value="auto">Auto — AI writes a line from your prompt</option>
            <option value="custom">Custom — write my own script</option>
            <option value="off">No narration (music / silent)</option>
          </select>

          {narrationMode === 'custom' && (
            <textarea
              placeholder="Type exactly what the narrator should say…"
              value={narrationScript}
              onChange={(e) => setNarrationScript(e.target.value)}
              disabled={isActive}
              style={{ marginTop: 8 }}
            />
          )}

          {narrationMode !== 'off' && !useVoiceClone && (
            <>
              <label>Narrator voice</label>
              <select value={voiceId} onChange={(e) => setVoiceId(e.target.value)} disabled={isActive}>
                {voices.length === 0 && <option value="en-US-JennyNeural">Jenny — US female (warm)</option>}
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} — {v.accent} {v.gender}{v.style ? ` · ${v.style}` : ''}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        {/* ── Voice cloning ───────────────────────────────────────── */}
        {narrationMode !== 'off' && (
          <div style={sectionStyle}>
            <label style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={useVoiceClone}
                onChange={(e) => setUseVoiceClone(e.target.checked)}
                disabled={isActive}
                style={{ width: 'auto' }}
              />
              🧬 Clone a voice from a sample
            </label>
            {useVoiceClone && (
              <div style={{ marginTop: 6 }}>
                <input
                  type="file"
                  accept="audio/*"
                  disabled={isActive}
                  onChange={(e) => setVoiceSample(e.target.files?.[0] || null)}
                />
                {voiceSample && (
                  <p style={{ fontSize: '0.78rem', color: 'var(--accent)', marginTop: 4 }}>
                    Sample: {voiceSample.name}
                  </p>
                )}
                <p style={{ fontSize: '0.78rem', color: voiceCloneConfigured ? 'var(--muted)' : '#eab308', marginTop: 4, lineHeight: 1.5 }}>
                  {voiceCloneConfigured
                    ? 'Upload 10–30s of clean speech. The narration will be spoken in that voice.'
                    : '⚠ No cloning engine configured. Add an ElevenLabs key or a local XTTS URL in Settings — otherwise it falls back to the narrator voice.'}
                </p>
              </div>
            )}
          </div>
        )}

        {/* ── Music bed ───────────────────────────────────────────── */}
        <div style={sectionStyle}>
          <label style={{ marginTop: 0 }}>🎵 Background music</label>
          <select value={audioBed} onChange={(e) => setAudioBed(e.target.value)} disabled={isActive}>
            {MUSIC_BEDS.map((b) => (
              <option key={b.id} value={b.id}>{b.label}</option>
            ))}
          </select>
          {audioBed !== 'none' && (
            <>
              <label>Music volume</label>
              <select value={audioBedLevel} onChange={(e) => setAudioBedLevel(e.target.value)} disabled={isActive}>
                {MUSIC_LEVELS.map((l) => (
                  <option key={l.id} value={l.id}>{l.label}</option>
                ))}
              </select>
            </>
          )}
        </div>

        <button className="btn btn-primary" disabled={isActive || !images.length} onClick={submit} style={{ marginTop: '1rem' }}>
          {isActive ? 'Generating…' : `Generate Video${images.length > 1 ? ` (${images.length} images)` : ''}`}
        </button>

        {status && !previewUrl && (
          <div className={`status ${ACTIVE.has(status) || status.startsWith('rendering_image_') ? 'processing' : status}`} style={{ marginTop: 8 }}>
            {statusLabel}
          </div>
        )}
        {error && <div className="status failed" style={{ marginTop: 8 }}>{error}</div>}

        {ri && (
          <div style={{ marginTop: 10, fontSize: '0.85rem', color: ri.color }}>
            <strong>Renderer:</strong> {ri.label}
            {renderWarning && <div style={{ marginTop: 4, color: '#eab308' }}>⚠ {renderWarning}</div>}
          </div>
        )}

        {status === 'completed' && previewUrl && (
          <div style={{ marginTop: 12 }}>
            <video controls style={{ width: '100%', maxWidth: 360, borderRadius: 8 }} src={previewUrl} />
            <div style={{ marginTop: 8 }}>
              <a className="btn btn-outline" href={`/api/projects/${projectId}/download`} download>⬇ Download MP4</a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
