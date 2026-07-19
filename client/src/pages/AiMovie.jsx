import { useEffect, useState } from 'react';
import { getCharacters, getVoices, pollProject } from '../api';
import ReferenceImagesUploader from '../components/ReferenceImagesUploader';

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
  { id: '0.08', label: 'Medium' },
  { id: '0.12', label: 'Strong' },
];

const ASPECT_RATIOS = [
  { id: '9:16', label: '9:16 — TikTok / Reels / Shorts' },
  { id: '16:9', label: '16:9 — YouTube / landscape' },
  { id: '1:1', label: '1:1 — Square feed' },
];

const RESOLUTIONS = [
  { id: '720p', label: '720p — faster render' },
  { id: '1080p', label: '1080p — HD (recommended)' },
  { id: '4k', label: '4K — maximum quality' },
];

const FALLBACK_TRANSITIONS = [
  { id: 'fade', label: 'Crossfade (dissolve)' },
  { id: 'fadeblack', label: 'Fade through black' },
  { id: 'slideleft', label: 'Slide left' },
  { id: 'none', label: 'Hard cut' },
];

const sectionStyle = { marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' };

/**
 * AI Movie Maker — host/avatar style video from presenter photo + script.
 */
export default function AiMovie() {
  const [presenter, setPresenter] = useState([]);
  const [sceneImages, setSceneImages] = useState([]);
  const [script, setScript] = useState('');

  const [characters, setCharacters] = useState([]);
  const [characterId, setCharacterId] = useState('narrator');
  const [voiceId, setVoiceId] = useState('en-US-JennyNeural');
  const [voices, setVoices] = useState([]);

  const [audioBed, setAudioBed] = useState('epic');
  const [audioBedLevel, setAudioBedLevel] = useState('0.08');
  const [transition, setTransition] = useState('fade');
  const [transitions, setTransitions] = useState(FALLBACK_TRANSITIONS);

  const [aspectRatio, setAspectRatio] = useState('9:16');
  const [resolution, setResolution] = useState('1080p');
  const [imageFit, setImageFit] = useState('fit');

  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState(null);
  const [projectId, setProjectId] = useState(null);
  const [renderWarning, setRenderWarning] = useState(null);

  useEffect(() => {
    getCharacters().then((r) => setCharacters(r.data || [])).catch(() => {});
    getVoices()
      .then((r) => {
        if (r.data?.length) setVoices(r.data);
        if (r.transitions?.length) setTransitions(r.transitions);
      })
      .catch(() => {});
  }, []);

  const generate = async () => {
    if (!presenter.length) return setError('Upload a presenter / host photo');
    if (!script.trim()) return setError('Write your movie script');
    setError('');
    setPreviewUrl(null);
    setRenderWarning(null);
    setStatus('processing');
    try {
      const fd = new FormData();
      fd.append('text', script.trim());
      fd.append('characterId', characterId);
      fd.append('voiceId', voiceId);
      fd.append('useAiSplit', 'true');
      fd.append('brandKitId', 'cinema-gold');
      fd.append('visualSource', 'my-images');
      fd.append('mode', 'ai_movie');
      fd.append('audioBed', audioBed);
      fd.append('audioBedLevel', audioBedLevel);
      fd.append('aspectRatio', aspectRatio);
      fd.append('resolution', resolution);
      fd.append('imageFit', imageFit);
      fd.append('transition', transition);
      presenter.forEach((img) => fd.append('presenterImage', img.file));
      sceneImages.forEach((img) => fd.append('referenceImages', img.file));

      const res = await fetch('/api/generate/ai-movie', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setProjectId(data.projectId);
      const result = await pollProject(data.projectId, (p) => {
        setStatus(p.status);
        if (p.renderWarning) setRenderWarning(p.renderWarning);
      });
      setPreviewUrl(result.previewUrl);
      setStatus('completed');
    } catch (e) {
      setError(e.message);
      setStatus('failed');
    }
  };

  const busy = status && !['completed', 'failed', ''].includes(status);

  return (
    <div>
      <h1>🎬 AI Movie Maker</h1>
      <p className="sub">
        Upload a host photo and scene images in order, pick voice and music, choose your video format —
        the director maps <strong>scene 1 → host</strong>, then <strong>scene 2 → image 1</strong>, <strong>scene 3 → image 2</strong>, and so on.
      </p>
      <div className="card">
        <ReferenceImagesUploader
          images={presenter}
          onChange={setPresenter}
          maxImages={3}
          label="Presenter / Host (required)"
          hint="Scene 1 uses @Host1 (lip-sync when Wav2Lip is running). Drag or ◀ ▶ to order host angles."
          tagPrefix="@Host"
          reorderable
        />
        <ReferenceImagesUploader
          images={sceneImages}
          onChange={setSceneImages}
          label="Scene images (optional, unlimited)"
          hint="B-roll in exact order: scene 2 → first image, scene 3 → second, etc. Drag or ◀ ▶ to arrange."
          reorderable
        />

        <label>Movie script</label>
        <textarea
          rows={12}
          placeholder={'Write your movie like a screenplay:\n\nSCENE 1\nVisual: Host introduces the topic\nVO: Welcome to the future of blockchain…\n\nSCENE 2\nVisual: Product demo on screen\nVO: Here is how it works…'}
          value={script}
          onChange={(e) => setScript(e.target.value)}
          disabled={busy}
        />

        {/* ── Voice ─────────────────────────────────────────────── */}
        <div style={sectionStyle}>
          <label style={{ marginTop: 0 }}>🎙️ Narrator voice</label>
          <select value={voiceId} onChange={(e) => setVoiceId(e.target.value)} disabled={busy}>
            {voices.length === 0 && <option value="en-US-JennyNeural">Jenny — US female</option>}
            {voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} — {v.accent} {v.gender}{v.style ? ` · ${v.style}` : ''}
              </option>
            ))}
          </select>
          <label>Speaker persona (subtitles)</label>
          <select value={characterId} onChange={(e) => setCharacterId(e.target.value)} disabled={busy}>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>
            ))}
            {characters.length === 0 && <option value="narrator">🎙️ Narrator</option>}
          </select>
        </div>

        {/* ── Music ─────────────────────────────────────────────── */}
        <div style={sectionStyle}>
          <label style={{ marginTop: 0 }}>🎵 Background music</label>
          <select value={audioBed} onChange={(e) => setAudioBed(e.target.value)} disabled={busy}>
            {MUSIC_BEDS.map((b) => (
              <option key={b.id} value={b.id}>{b.label}</option>
            ))}
          </select>
          {audioBed !== 'none' && (
            <>
              <label>Music volume</label>
              <select value={audioBedLevel} onChange={(e) => setAudioBedLevel(e.target.value)} disabled={busy}>
                {MUSIC_LEVELS.map((l) => (
                  <option key={l.id} value={l.id}>{l.label}</option>
                ))}
              </select>
            </>
          )}
        </div>

        {/* ── Video format ──────────────────────────────────────── */}
        <div style={sectionStyle}>
          <label style={{ marginTop: 0 }}>📐 Video format</label>
          <select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)} disabled={busy}>
            {ASPECT_RATIOS.map((a) => (
              <option key={a.id} value={a.id}>{a.label}</option>
            ))}
          </select>
          <label>Resolution</label>
          <select value={resolution} onChange={(e) => setResolution(e.target.value)} disabled={busy}>
            {RESOLUTIONS.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>
          <label>Image framing</label>
          <select value={imageFit} onChange={(e) => setImageFit(e.target.value)} disabled={busy}>
            <option value="fit">Show whole image (letterbox — no crop)</option>
            <option value="fill">Fill frame (may crop edges)</option>
          </select>
          <label>Transition between scenes</label>
          <select value={transition} onChange={(e) => setTransition(e.target.value)} disabled={busy}>
            {transitions.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </div>

        <button
          className="btn btn-primary"
          style={{ fontSize: '1.05rem', padding: '0.8rem 1.5rem', marginTop: '1rem' }}
          disabled={busy || !presenter.length || !script.trim()}
          onClick={generate}
        >
          {busy ? 'AI Movie Director working…' : '🎬 Make AI Movie'}
        </button>

        {status && (
          <div className={`status ${status === 'completed' ? 'completed' : status === 'failed' ? 'failed' : 'processing'}`} style={{ marginTop: 12 }}>
            Status: {status.replace(/_/g, ' ')}
          </div>
        )}
        {renderWarning && (
          <div style={{ marginTop: 8, fontSize: '0.85rem', color: '#eab308' }}>⚠ {renderWarning}</div>
        )}
        {error && <div className="status failed" style={{ marginTop: 8 }}>{error}</div>}
        {previewUrl && (
          <div style={{ marginTop: '1rem' }}>
            <video controls style={{ width: '100%', maxWidth: aspectRatio === '16:9' ? 480 : 360, borderRadius: 8 }} src={previewUrl} />
            <a className="btn btn-outline" href={`/api/projects/${projectId}/download`} download style={{ marginTop: 8, display: 'inline-flex' }}>
              ⬇ Download Movie
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
