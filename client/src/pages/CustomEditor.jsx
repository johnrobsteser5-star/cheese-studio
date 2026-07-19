import { useEffect, useState } from 'react';
import { getBrandKits, getCharacters, generateCustom, pollProject } from '../api';

export default function CustomEditor() {
  const [chars, setChars] = useState([]);
  const [brandKits, setBrandKits] = useState([]);
  const [characterId, setCharacterId] = useState('narrator');
  const [brandKitId, setBrandKitId] = useState('neon-dark');
  const [clips, setClips] = useState([{ id: 1, text: 'Welcome to Cheese Studio!', duration: 3 }]);
  const [status, setStatus] = useState('');
  const [projectId, setProjectId] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getCharacters().then((r) => setChars(r.data || []));
    getBrandKits().then((r) => setBrandKits(r.data || []));
  }, []);

  const addClip = () => setClips([...clips, { id: Date.now(), text: 'New line', duration: 2 }]);

  const exportVideo = async () => {
    setError('');
    setPreviewUrl(null);
    setStatus('processing');
    try {
      const { projectId: id } = await generateCustom({
        characterId,
        brandKitId,
        clips: clips.map((c) => ({ text: c.text, duration: c.duration }))
      });
      setProjectId(id);
      const result = await pollProject(id, (p) => setStatus(p.status));
      setPreviewUrl(result.previewUrl);
      setStatus('completed');
    } catch (e) {
      setError(e.message);
      setStatus('failed');
    }
  };

  return (
    <div>
      <h1>Custom Editor</h1>
      <p className="sub">Write your script lines — each line gets a voice and becomes part of your MP4.</p>
      <div className="card">
        <label>Default voice character</label>
        <select value={characterId} onChange={(e) => setCharacterId(e.target.value)}>
          {chars.map((c) => (
            <option key={c.id} value={c.id}>
              {c.emoji} {c.name}
            </option>
          ))}
        </select>
        <label>Brand kit</label>
        <select value={brandKitId} onChange={(e) => setBrandKitId(e.target.value)}>
          {brandKits.map((kit) => (
            <option key={kit.id} value={kit.id}>
              {kit.label}
            </option>
          ))}
        </select>
        {clips.map((c, i) => (
          <div key={c.id} style={{ marginBottom: '0.75rem', display: 'grid', gridTemplateColumns: '1fr 100px 44px', gap: '0.5rem', marginTop: '0.75rem' }}>
            <input
              value={c.text}
              onChange={(e) => {
                const next = [...clips];
                next[i].text = e.target.value;
                setClips(next);
              }}
              placeholder="Dialogue line"
            />
            <input
              type="number"
              min="0.5"
              step="0.5"
              value={c.duration}
              onChange={(e) => {
                const next = [...clips];
                next[i].duration = e.target.value;
                setClips(next);
              }}
              aria-label="Clip duration"
            />
            <button
              type="button"
              className="btn btn-outline"
              style={{ padding: '0.4rem' }}
              disabled={clips.length === 1}
              onClick={() => setClips(clips.filter((clip) => clip.id !== c.id))}
            >
              x
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-outline" onClick={addClip}>
          + Add line
        </button>
        <button
          className="btn btn-primary"
          style={{ marginTop: '1rem' }}
          disabled={status === 'processing'}
          onClick={exportVideo}
        >
          {status === 'processing' ? 'Rendering…' : 'Export Video'}
        </button>
        {status && <div className={`status ${status}`}>Status: {status}</div>}
        {error && <div className="status failed">{error}</div>}
        {status === 'completed' && previewUrl && (
          <>
            <video controls style={{ width: '100%', maxWidth: 360, marginTop: 12 }} src={previewUrl} />
            <a className="btn btn-outline" href={`/api/projects/${projectId}/download`} download>
              Download MP4
            </a>
          </>
        )}
      </div>
    </div>
  );
}
