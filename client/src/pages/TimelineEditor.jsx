import { useState, useEffect } from 'react';
import { getBrandKits, generateTimeline, pollProject } from '../api';

const CAMERA_MOVES = [
  { id: 'static', label: 'Static' },
  { id: 'zoom-in', label: 'Zoom In' },
  { id: 'zoom-out', label: 'Zoom Out' },
  { id: 'pan-left', label: 'Pan Left' },
  { id: 'pan-right', label: 'Pan Right' }
];

const TRANSITIONS = [
  { id: 'cut', label: 'Hard Cut' },
  { id: 'fade', label: 'Fade' }
];

const VISUAL_SOURCES = [
  { id: 'captions', label: 'Solid color + captions' },
  { id: 'stock', label: 'Stock footage (Pexels)' },
  { id: 'ai', label: 'AI visuals (LTX)' }
];

function newShot() {
  return {
    id: crypto.randomUUID(),
    text: '',
    voiceover: '',
    visualQuery: '',
    visualSource: 'captions',
    duration: 3,
    cameraMove: 'static',
    transitionIn: 'cut',
    textColor: 'white'
  };
}

export default function TimelineEditor() {
  const [shots, setShots] = useState([newShot()]);
  const [brandKits, setBrandKits] = useState([]);
  const [brandKitId, setBrandKitId] = useState('neon-dark');
  const [title, setTitle] = useState('My Timeline Video');
  const [resolution, setResolution] = useState('1080p');
  const [aspectRatio, setAspectRatio] = useState('9:16');
  const [status, setStatus] = useState('');
  const [projectId, setProjectId] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    getBrandKits().then((r) => setBrandKits(r.data || []));
  }, []);

  function updateShot(id, field, value) {
    setShots((prev) => prev.map((s) => (s.id === id ? { ...s, [field]: value } : s)));
  }

  function addShot() {
    setShots((prev) => [...prev, newShot()]);
  }

  function removeShot(id) {
    setShots((prev) => (prev.length > 1 ? prev.filter((s) => s.id !== id) : prev));
  }

  function moveShot(id, dir) {
    setShots((prev) => {
      const idx = prev.findIndex((s) => s.id === id);
      if (idx < 0) return prev;
      const next = idx + dir;
      if (next < 0 || next >= prev.length) return prev;
      const arr = [...prev];
      [arr[idx], arr[next]] = [arr[next], arr[idx]];
      return arr;
    });
  }

  async function generate() {
    if (loading) return;
    setLoading(true);
    setError('');
    setPreviewUrl(null);
    setStatus('Queuing…');
    try {
      const payload = shots.map(({ id: _id, ...s }) => s);
      const { projectId: pid } = await generateTimeline({ shots: payload, brandKitId, title, resolution, aspectRatio });
      setProjectId(pid);
      setStatus('Rendering shots…');
      const result = await pollProject(pid, (d) => {
        setStatus(`Status: ${d.status}`);
      });
      setPreviewUrl(result.previewUrl);
      setStatus('Done!');
    } catch (e) {
      setError(e.message);
      setStatus('');
    } finally {
      setLoading(false);
    }
  }

  const totalSec = shots.reduce((s, sh) => s + Number(sh.duration || 3), 0);

  return (
    <div>
      <h1>🎬 Shot Timeline Editor</h1>
      <p className="sub">
        Build your video shot-by-shot with camera moves, transitions, captions, and optional AI voiceovers.
        Pick a brand kit for consistent style. No limits.
      </p>

      <div className="card" style={{ marginBottom: '1rem' }}>
        <label>Project title</label>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="My Timeline Video"
        />

        <label>Brand kit</label>
        <select value={brandKitId} onChange={(e) => setBrandKitId(e.target.value)}>
          {brandKits.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 1rem' }}>
          <div>
            <label>Resolution</label>
            <select value={resolution} onChange={(e) => setResolution(e.target.value)}>
              <option value="720p">720p</option>
              <option value="1080p">1080p</option>
            </select>
          </div>
          <div>
            <label>Aspect ratio</label>
            <select value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}>
              <option value="9:16">9:16 (vertical)</option>
              <option value="16:9">16:9 (landscape)</option>
              <option value="1:1">1:1 (square)</option>
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', color: 'var(--muted)', fontSize: '0.85rem' }}>
          <span>{shots.length} shots</span>
          <span>Total: {totalSec}s (~{Math.ceil(totalSec / 60)}m)</span>
        </div>
      </div>

      {shots.map((shot, idx) => (
        <div
          key={shot.id}
          className="card"
          style={{ borderLeft: '3px solid var(--accent)', position: 'relative' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <span style={{ fontWeight: 700, color: 'var(--accent)' }}>Shot {idx + 1}</span>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <button
                className="btn btn-outline"
                style={{ padding: '0.25rem 0.6rem', fontSize: '0.8rem' }}
                onClick={() => moveShot(shot.id, -1)}
                disabled={idx === 0}
              >
                ↑
              </button>
              <button
                className="btn btn-outline"
                style={{ padding: '0.25rem 0.6rem', fontSize: '0.8rem' }}
                onClick={() => moveShot(shot.id, 1)}
                disabled={idx === shots.length - 1}
              >
                ↓
              </button>
              <button
                className="btn btn-outline"
                style={{ padding: '0.25rem 0.6rem', fontSize: '0.8rem', color: '#ef4444', borderColor: '#ef4444' }}
                onClick={() => removeShot(shot.id)}
              >
                ✕
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 1rem' }}>
            <div>
              <label>Caption / on-screen text</label>
              <input
                type="text"
                value={shot.text}
                onChange={(e) => updateShot(shot.id, 'text', e.target.value)}
                placeholder="Text shown on screen"
              />
            </div>
            <div>
              <label>Duration (seconds)</label>
              <input
                type="number"
                min="0.5"
                max="300"
                step="0.5"
                value={shot.duration}
                onChange={(e) => updateShot(shot.id, 'duration', e.target.value)}
              />
            </div>
          </div>

          <label>Voiceover text (AI TTS — optional)</label>
          <textarea
            value={shot.voiceover}
            onChange={(e) => updateShot(shot.id, 'voiceover', e.target.value)}
            placeholder="Leave blank for silent shot"
            style={{ minHeight: '60px' }}
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 1rem' }}>
            <div>
              <label>Visual source</label>
              <select value={shot.visualSource} onChange={(e) => updateShot(shot.id, 'visualSource', e.target.value)}>
                {VISUAL_SOURCES.map((v) => (
                  <option key={v.id} value={v.id}>{v.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label>Visual search / AI prompt</label>
              <input
                type="text"
                value={shot.visualQuery}
                onChange={(e) => updateShot(shot.id, 'visualQuery', e.target.value)}
                placeholder="e.g. city skyline, product demo"
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0 1rem' }}>
            <div>
              <label>Camera move</label>
              <select value={shot.cameraMove} onChange={(e) => updateShot(shot.id, 'cameraMove', e.target.value)}>
                {CAMERA_MOVES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label>Transition in</label>
              <select value={shot.transitionIn} onChange={(e) => updateShot(shot.id, 'transitionIn', e.target.value)}>
                {TRANSITIONS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label>Text color</label>
              <select value={shot.textColor} onChange={(e) => updateShot(shot.id, 'textColor', e.target.value)}>
                {['white', 'yellow', 'cyan', 'lime', 'orange', 'red', 'black'].map((c) => (
                  <option key={c} value={c}>
                    {c.charAt(0).toUpperCase() + c.slice(1)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      ))}

      <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem', marginBottom: '1.5rem' }}>
        <button className="btn btn-outline" onClick={addShot}>
          + Add Shot
        </button>
        <button className="btn btn-primary" onClick={generate} disabled={loading}>
          {loading ? 'Rendering…' : '🎬 Render Timeline Video'}
        </button>
      </div>

      {status && (
        <div className={`status ${previewUrl ? 'completed' : 'processing'}`}>
          {status}
          {projectId && !previewUrl && (
            <span style={{ marginLeft: '0.5rem', color: 'var(--muted)', fontSize: '0.8rem' }}>
              #{projectId.slice(0, 8)}
            </span>
          )}
        </div>
      )}
      {error && <div className="status failed">Error: {error}</div>}

      {previewUrl && (
        <div className="card" style={{ marginTop: '1rem' }}>
          <h3 style={{ marginBottom: '0.75rem' }}>Timeline Preview</h3>
          <video
            src={previewUrl}
            controls
            autoPlay
            style={{ width: '100%', maxWidth: '360px', borderRadius: '8px', display: 'block' }}
          />
          <a
            href={previewUrl}
            download
            className="btn btn-outline"
            style={{ marginTop: '0.75rem', display: 'inline-flex' }}
          >
            ⬇ Download
          </a>
        </div>
      )}
    </div>
  );
}
