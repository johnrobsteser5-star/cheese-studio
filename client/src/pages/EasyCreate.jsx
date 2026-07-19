import { useState } from 'react';
import { generateTextToVideo, pollProject } from '../api';

/**
 * One-button studio — expert AI picks everything else.
 */
export default function EasyCreate() {
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState(null);
  const [projectId, setProjectId] = useState(null);

  const generate = async () => {
    if (!text.trim()) return setError('Paste your script or idea');
    setError('');
    setPreviewUrl(null);
    setStatus('processing');
    try {
      const { projectId: id } = await generateTextToVideo({
        text: text.trim(),
        characterId: 'narrator',
        useAiSplit: true,
        brandKitId: 'cinema-gold',
        visualSource: 'smart',
        resolution: '1080p',
        aspectRatio: '9:16'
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

  const busy = status && !['completed', 'failed', ''].includes(status);

  return (
    <div>
      <h1>⚡ Easy Create</h1>
      <p className="sub">
        Paste anything — the expert AI director plans scenes, picks visuals, writes voiceover, and builds your video.
        No settings. No decisions. Just hit the button.
      </p>
      <div className="card">
        <label>Your script, idea, or narration</label>
        <textarea
          rows={12}
          placeholder={'Paste your full script here…\n\nOr just write what you want the video to say.\nThe AI director handles scenes, stock footage, voice, and music.'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          className="btn btn-primary"
          style={{ fontSize: '1.1rem', padding: '0.85rem 2rem', marginTop: '0.5rem' }}
          disabled={!text.trim() || busy}
          onClick={generate}
        >
          {busy ? 'Expert AI is creating your video…' : '🧀 Make My Video'}
        </button>
        {status && (
          <div className={`status ${status === 'completed' ? 'completed' : status === 'failed' ? 'failed' : 'processing'}`} style={{ marginTop: 12 }}>
            Status: {status.replace(/_/g, ' ')}
          </div>
        )}
        {error && <div className="status failed" style={{ marginTop: 8 }}>{error}</div>}
        {previewUrl && (
          <div style={{ marginTop: '1rem' }}>
            <video controls style={{ width: '100%', maxWidth: 360, borderRadius: 8 }} src={previewUrl} />
            <a className="btn btn-outline" href={`/api/projects/${projectId}/download`} download style={{ marginTop: 8, display: 'inline-flex' }}>
              ⬇ Download MP4
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
