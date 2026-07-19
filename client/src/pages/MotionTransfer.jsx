import { useEffect, useRef, useState } from 'react';
import { pollProject } from '../api';

const ACTIVE = new Set(['processing', 'rendering_video', 'finalizing']);

export default function MotionTransfer() {
  const [video, setVideo] = useState(null);
  const [videoPreview, setVideoPreview] = useState(null);
  const [image, setImage] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [status, setStatus] = useState('');
  const [projectId, setProjectId] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [error, setError] = useState('');
  const abortRef = useRef(false);

  const onVideoChange = (e) => {
    const file = e.target.files[0];
    setVideo(file || null);
    setVideoPreview(file ? URL.createObjectURL(file) : null);
  };

  const onImageChange = (e) => {
    const file = e.target.files[0];
    setImage(file || null);
    setImagePreview(file ? URL.createObjectURL(file) : null);
  };

  useEffect(() => () => {
    if (videoPreview) URL.revokeObjectURL(videoPreview);
    if (imagePreview) URL.revokeObjectURL(imagePreview);
  }, [videoPreview, imagePreview]);

  const isActive = ACTIVE.has(status);

  const submit = async () => {
    if (!video || !image) return setError('Upload both video and reference image');
    setError('');
    setPreviewUrl(null);
    abortRef.current = false;
    setStatus('processing');
    try {
      const fd = new FormData();
      fd.append('video', video);
      fd.append('image', image);
      const res = await fetch('/api/generate/motion-transfer', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setProjectId(data.projectId);
      const result = await pollProject(data.projectId, (p) => {
        if (!abortRef.current) setStatus(p.status);
      });
      setPreviewUrl(result.previewUrl);
      setStatus('completed');
    } catch (e) {
      if (!abortRef.current) {
        setError(e.message);
        setStatus('failed');
      }
    }
  };

  return (
    <div>
      <h1>🎭 Motion Transfer</h1>
      <p className="sub">
        Composites a reference image onto source video motion. Uses Replicate AI if configured, otherwise a local FFmpeg overlay.
        Personal · unlimited.
      </p>
      <div className="card">
        <label>Source video (drives motion)</label>
        <input type="file" accept="video/*" onChange={onVideoChange} disabled={isActive} />
        {videoPreview && (
          <video src={videoPreview} muted playsInline controls
            style={{ marginTop: 8, maxHeight: 160, maxWidth: '100%', borderRadius: 8, display: 'block' }} />
        )}

        <label style={{ marginTop: '0.85rem' }}>Reference image (character)</label>
        <input type="file" accept="image/*" onChange={onImageChange} disabled={isActive} />
        {imagePreview && (
          <img src={imagePreview} alt="reference preview"
            style={{ marginTop: 8, maxHeight: 160, maxWidth: '100%', borderRadius: 8, objectFit: 'contain', display: 'block' }} />
        )}

        <button className="btn btn-primary" style={{ marginTop: '0.75rem' }} disabled={isActive} onClick={submit}>
          {isActive ? 'Processing…' : 'Start Motion Transfer'}
        </button>

        {status && !previewUrl && (
          <div className={`status ${isActive ? 'processing' : status}`} style={{ marginTop: 8 }}>
            {status.replace(/_/g, ' ')}
          </div>
        )}
        {error && <div className="status failed" style={{ marginTop: 8 }}>{error}</div>}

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
