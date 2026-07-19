import { useState } from 'react';
import { generateCheeseTrailer, pollProject } from '../api';

const MODES = [
  {
    id: 'pro',
    label: 'Pro Render',
    desc: '12 scenes · full voiceover · Set A + Set B dissolve · whole images · smooth crossfades'
  },
  {
    id: 'reassemble',
    label: 'Reassemble Clips',
    desc: 'Stitch an existing clip folder with crossfades — no re-voice (paste work folder path)'
  },
  {
    id: 'export-clips',
    label: 'Export for Editor',
    desc: 'Generate DaVinci / Premiere import list from existing clips'
  }
];

export default function InvestorTrailer() {
  const [mode, setMode] = useState('pro');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [imageFit, setImageFit] = useState('fit');
  const [clipFolder, setClipFolder] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState(null);
  const [projectId, setProjectId] = useState(null);

  const render = async () => {
    setError('');
    setPreviewUrl(null);
    setStatus('processing');
    try {
      const body = { mode, aspectRatio, imageFit: imageFit };
      if (mode !== 'pro' && clipFolder.trim()) body.clipFolder = clipFolder.trim();

      const { projectId: id } = await generateCheeseTrailer(body);
      setProjectId(id);
      const result = await pollProject(id, (p) => setStatus(p.status));
      if (mode === 'export-clips') {
        setStatus('completed — check server output folder for editor_manifest.json');
        return;
      }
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
      <h1>🎬 Investor Trailer</h1>
      <p className="sub">
        Built-in CHEESE Blockchain trailer pipeline — full narration, dual image sets, and production-grade transitions.
        No external tools required.
      </p>

      <div className="card">
        <label>Pipeline mode</label>
        <div style={{ display: 'grid', gap: 8, marginBottom: 16 }}>
          {MODES.map((m) => (
            <label key={m.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' }}>
              <input
                type="radio"
                name="trailer-mode"
                checked={mode === m.id}
                onChange={() => setMode(m.id)}
              />
              <span>
                <strong>{m.label}</strong>
                <br />
                <span style={{ opacity: 0.75, fontSize: '0.9rem' }}>{m.desc}</span>
              </span>
            </label>
          ))}
        </div>

        {mode === 'pro' && (
          <>
            <label>Aspect ratio</label>
            <select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)} style={{ marginBottom: 12 }}>
              <option value="16:9">16:9 landscape (best for your scene images)</option>
              <option value="9:16">9:16 portrait (TikTok / Reels)</option>
            </select>

            <label>Image framing</label>
            <select value={imageFit} onChange={(e) => setImageFit(e.target.value)} style={{ marginBottom: 12 }}>
              <option value="fit">Show whole image (letterbox bars)</option>
              <option value="fill">Fill frame (may crop edges)</option>
            </select>
          </>
        )}

        {mode !== 'pro' && (
          <>
            <label>Clip folder path (on this machine)</label>
            <input
              type="text"
              placeholder="e.g. /Users/you/.../output/trailer_v4_abc123"
              value={clipFolder}
              onChange={(e) => setClipFolder(e.target.value)}
              style={{ width: '100%', marginBottom: 12 }}
            />
          </>
        )}

        <button
          className="btn btn-primary"
          style={{ fontSize: '1.05rem', padding: '0.75rem 1.5rem' }}
          disabled={busy || (mode !== 'pro' && !clipFolder.trim())}
          onClick={render}
        >
          {busy ? 'Rendering trailer…' : mode === 'pro' ? '🧀 Render CHEESE Trailer' : mode === 'reassemble' ? '🔗 Reassemble Clips' : '📦 Export Clip Pack'}
        </button>

        {status && (
          <div className={`status ${status === 'completed' ? 'completed' : status === 'failed' ? 'failed' : 'processing'}`} style={{ marginTop: 12 }}>
            Status: {status.replace(/_/g, ' ')}
          </div>
        )}
        {error && <div className="status failed" style={{ marginTop: 8 }}>{error}</div>}
        {previewUrl && (
          <div style={{ marginTop: '1rem' }}>
            <video controls style={{ width: '100%', maxWidth: 720, borderRadius: 8 }} src={previewUrl} />
            <a className="btn btn-outline" href={`/api/projects/${projectId}/download`} download style={{ marginTop: 8, display: 'inline-flex' }}>
              ⬇ Download MP4
            </a>
          </div>
        )}
      </div>

      <div className="card" style={{ marginTop: 16, opacity: 0.85 }}>
        <h3 style={{ marginTop: 0 }}>What v3 got wrong (now fixed in Pro)</h3>
        <ul>
          <li>Voice was <em>split in half</em> between Set A and Set B — captions were incomplete</li>
          <li>Images were <em>cropped</em> to fill the frame instead of showing the full artwork</li>
          <li>Transitions faded to black instead of smooth dissolves</li>
        </ul>
      </div>
    </div>
  );
}
