import { useEffect, useState } from 'react';
import { getCharacters, getBrandKits, getSettings, generateTextToVideo, getDirectorPlan, pollProject } from '../api';
import VisualSourceSelector from '../components/VisualSourceSelector';
import ReferenceImagesUploader from '../components/ReferenceImagesUploader';

const RESOLUTIONS = ['720p', '1080p'];
const ASPECTS = [
  { id: '9:16', label: '9:16 TikTok' },
  { id: '16:9', label: '16:9 YouTube' },
  { id: '1:1', label: '1:1 Square' }
];

export default function TextToVideo() {
  const [chars, setChars] = useState([]);
  const [brandKits, setBrandKits] = useState([]);
  const [text, setText] = useState('');
  const [characterId, setCharacterId] = useState('narrator');
  const [useAiSplit, setUseAiSplit] = useState(true);
  const [brandKitId, setBrandKitId] = useState('neon-dark');
  const [visualSource, setVisualSource] = useState('smart');
  const [resolution, setResolution] = useState('1080p');
  const [aspectRatio, setAspectRatio] = useState('9:16');
  const [hasPexels, setHasPexels] = useState(undefined);
  const [localRunning, setLocalRunning] = useState(undefined);
  const [status, setStatus] = useState('');
  const [projectId, setProjectId] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [error, setError] = useState('');
  const [renderSource, setRenderSource] = useState(null);
  const [renderWarning, setRenderWarning] = useState(null);
  const [directorPlan, setDirectorPlan] = useState(null);
  const [planning, setPlanning] = useState(false);
  const [referenceImages, setReferenceImages] = useState([]);

  useEffect(() => {
    getCharacters().then((r) => setChars(r.data || []));
    getBrandKits().then((r) => setBrandKits(r.data || []));
    getSettings().then((r) => {
      setHasPexels(!!r.pexelsConfigured);
      setLocalRunning(!!r.localEngine?.running);
    }).catch(() => {});
  }, []);

  const planVideo = async () => {
    if (!text.trim()) return setError('Enter your script first');
    setError('');
    setPlanning(true);
    setDirectorPlan(null);
    try {
      const r = await getDirectorPlan({ text: text.trim(), useAiSplit });
      setDirectorPlan(r);
    } catch (e) {
      setError(e.message);
    } finally {
      setPlanning(false);
    }
  };

  const generate = async () => {
    if (!text.trim()) return setError('Enter some text');
    setError('');
    setPreviewUrl(null);
    setRenderSource(null);
    setRenderWarning(null);
    setStatus('processing');
    try {
      const { projectId: id } = await generateTextToVideo({
        text: text.trim(),
        characterId,
        useAiSplit,
        brandKitId,
        visualSource,
        resolution,
        aspectRatio,
        referenceImages: referenceImages.map((r) => r.file)
      });
      setProjectId(id);
      const result = await pollProject(id, (p) => setStatus(p.status));
      setPreviewUrl(result.previewUrl);
      setRenderSource(result.renderSource);
      setRenderWarning(result.renderWarning);
      setStatus('completed');
    } catch (e) {
      setError(e.message);
      setStatus('failed');
    }
  };

  const isGenerating = status && !['completed', 'failed', ''].includes(status);

  return (
    <div>
      <h1>📝 Text to Video</h1>
      <p className="sub">
        Seedance-style studio: paste any script or narration — the <strong>Director</strong> plans scenes,
        picks visuals per beat, adds voiceover + music, and stitches with smooth transitions.
      </p>
      <div className="card">
        <label>Your text / script</label>
        <textarea
          rows={10}
          placeholder={'Paste your full script with SCENE/Visual/VO markers,\n\nOR just paste plain narration text — the Director will plan scenes automatically.'}
          value={text}
          onChange={(e) => { setText(e.target.value); setDirectorPlan(null); }}
        />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 1rem' }}>
          <div>
            <label>Voice character</label>
            <select value={characterId} onChange={(e) => setCharacterId(e.target.value)}>
              {chars.map((c) => (
                <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label>Brand kit</label>
            <select value={brandKitId} onChange={(e) => setBrandKitId(e.target.value)}>
              {brandKits.map((k) => (
                <option key={k.id} value={k.id}>{k.label}</option>
              ))}
            </select>
          </div>
        </div>

        <ReferenceImagesUploader
          images={referenceImages}
          onChange={setReferenceImages}
          label="Reference images"
          hint="Upload unlimited images. Scene 1 uses @Image1, Scene 2 uses @Image2, etc. (Smart mode uses stock/AI for scenes beyond your image count)."
        />

        <VisualSourceSelector
          value={visualSource}
          onChange={setVisualSource}
          hasPexels={hasPexels}
          localRunning={localRunning}
          hasReferenceImages={referenceImages.length > 0}
        />

        {/* Seedance-style output controls */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 1rem', marginBottom: '1rem' }}>
          <div>
            <label>Resolution</label>
            <div style={{ display: 'flex', gap: 6 }}>
              {RESOLUTIONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setResolution(r)}
                  style={{
                    flex: 1, padding: '0.5rem', borderRadius: 8, cursor: 'pointer',
                    border: resolution === r ? '2px solid var(--accent)' : '1px solid var(--border)',
                    background: resolution === r ? 'rgba(34,197,94,0.12)' : 'var(--surface)',
                    color: 'var(--text)', fontWeight: resolution === r ? 700 : 400
                  }}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label>Aspect ratio</label>
            <select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}>
              {ASPECTS.map((a) => (
                <option key={a.id} value={a.id}>{a.label}</option>
              ))}
            </select>
          </div>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: '1rem' }}>
          <input type="checkbox" checked={useAiSplit} onChange={(e) => setUseAiSplit(e.target.checked)} />
          Smart line split (OpenAI — better pacing &amp; natural breaks)
        </label>

        {/* Director preview — Seedance "plan before generate" step */}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <button
            type="button"
            className="btn btn-outline"
            disabled={!text.trim() || planning || isGenerating}
            onClick={planVideo}
          >
            {planning ? 'Director thinking…' : '🎬 Preview Director Plan'}
          </button>
          <button
            className="btn btn-primary"
            disabled={!text.trim() || isGenerating}
            onClick={generate}
          >
            {isGenerating ? 'Creating video…' : '▶ Generate Video'}
          </button>
        </div>

        {directorPlan?.data?.length > 0 && (
          <div style={{ marginBottom: '1rem', border: '1px solid var(--border)', borderRadius: 10, padding: '0.8rem', background: 'var(--surface)' }}>
            <div style={{ fontWeight: 700, marginBottom: 8, fontSize: '0.9rem' }}>
              🎬 Director Plan — {directorPlan.sceneCount} scenes · ~{Math.round(directorPlan.estimatedDurationSec)}s
            </div>
            <div style={{ maxHeight: 220, overflow: 'auto' }}>
              {directorPlan.data.map((s, idx) => (
                <div key={s.sceneNum} style={{ marginBottom: 10, fontSize: '0.82rem', borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
                  <div style={{ color: 'var(--accent)', fontWeight: 600 }}>Scene {s.sceneNum} · {s.mood}</div>
                  {referenceImages.length > 0 && (
                    <div style={{ color: 'var(--accent)', marginTop: 2 }}>
                      🖼️ Uses @Image{(idx % referenceImages.length) + 1}
                    </div>
                  )}
                  <div style={{ color: 'var(--muted)', marginTop: 2 }}>🎥 {s.visual}</div>
                  {referenceImages.length === 0 && (
                    <div style={{ color: 'var(--muted)', marginTop: 2 }}>🔍 Stock: "{s.searchQuery}"</div>
                  )}
                  <div style={{ marginTop: 2 }}>🎙️ {s.voPreview}{s.voPreview?.length >= 120 ? '…' : ''}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {status && (
          <div className={`status ${status === 'completed' ? 'completed' : status === 'failed' ? 'failed' : 'processing'}`}>
            Status: {status.replace(/_/g, ' ')}
          </div>
        )}
        {error && <div className="status failed">{error}</div>}

        {renderSource && (
          <div style={{ marginTop: 10, fontSize: '0.85rem', color: renderSource === 'caption-only' ? '#eab308' : 'var(--accent)' }}>
            <strong>Renderer:</strong>{' '}
            {{
              'reference-image': '🖼️ Your reference images',
              'local-ltx': '🤖 LTX-Video AI (local)',
              'pexels-stock': '🎬 Real stock video (Pexels)',
              'pexels-photo': '🖼️ Real stock photos (Pexels)',
              'caption-only': '⚡ Caption mode (solid background)'
            }[renderSource] || renderSource}
            {renderWarning && <div style={{ marginTop: 4, color: '#eab308' }}>⚠ {renderWarning}</div>}
          </div>
        )}

        {status === 'completed' && previewUrl && (
          <div style={{ marginTop: '1rem' }}>
            <video controls style={{ width: '100%', maxWidth: 360, borderRadius: 8, display: 'block' }} src={previewUrl} />
            <a className="btn btn-outline" href={`/api/projects/${projectId}/download`} download style={{ marginTop: 8, display: 'inline-flex' }}>
              ⬇ Download MP4
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
