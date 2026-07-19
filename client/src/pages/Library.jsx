import { useEffect, useState } from 'react';
import { cancelProject, deleteProject, getProjects, retryProject, generateProjectMetadata } from '../api';

const MODE_ICONS = {
  brainrot: '🧠',
  ai_movie: '🎬',
  teaches: '📚',
  storytelling: '📖',
  text_to_video: '📝',
  custom: '✂️',
  image_to_video: '🖼️',
  motion_transfer: '🎭',
  timeline: '🎬'
};

const ACTIVE_STATUSES = new Set([
  'queued', 'processing', 'directing', 'writing_script', 'generating_voice', 'rendering_video', 'rendering_talking_head',
  'rendering_ai_video_local', 'rendering_ai_video_cloud', 'preparing', 'splitting_text', 'finalizing'
]);

const STATUS_LABELS = {
  queued: 'Queued',
  processing: 'Processing',
  directing: 'AI director planning scenes',
  rendering_talking_head: 'Presenter lip-sync…',
  writing_script: 'Writing script',
  generating_voice: 'Generating voice',
  rendering_video: 'Rendering video',
  rendering_ai_video_local: 'LTX AI rendering…',
  rendering_ai_video_cloud: 'Cloud AI rendering…',
  preparing: 'Preparing',
  splitting_text: 'Splitting text',
  finalizing: 'Finalizing',
  completed: 'Completed',
  failed: 'Failed',
};

const STATUS_COLORS = {
  completed: 'var(--accent)',
  failed: '#ef4444',
  rendering_ai_video_local: '#818cf8',
  rendering_ai_video_cloud: '#818cf8',
  finalizing: '#22d3ee',
};

const RENDER_LABELS = {
  'local-ltx': { label: '✦ LTX AI', color: 'var(--accent)' },
  replicate: { label: '☁ Replicate AI', color: 'var(--accent)' },
  'ken-burns': { label: '⚡ Ken Burns', color: '#eab308' },
  'caption-only': { label: '⚡ Captions', color: '#eab308' },
};

function StatusBadge({ status }) {
  const color = STATUS_COLORS[status] || '#eab308';
  const label = STATUS_LABELS[status] || status?.replace(/_/g, ' ');
  const isActive = ACTIVE_STATUSES.has(status);
  return (
    <span
      className="badge"
      style={{
        background: `${color}22`,
        color,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        flexShrink: 0
      }}
    >
      {isActive && (
        <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: color, animation: 'pulse 1.2s infinite' }} />
      )}
      {label}
    </span>
  );
}

function ProjectCard({ p, onRetry, onGenerateMeta, onDelete, onCancel, busyId }) {
  const [expanded, setExpanded] = useState(false);
  const icon = MODE_ICONS[p.mode] || '🎞️';
  const isActive = ACTIVE_STATUSES.has(p.status);
  const isBusy = busyId === p.id;
  const renderInfo = RENDER_LABELS[p.renderSource];

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden', background: 'var(--surface)' }}>
      <div style={{ display: 'flex', gap: '0.75rem', padding: '0.85rem' }}>
        {/* Thumbnail */}
        <div style={{
          width: 72, height: 96, borderRadius: 6, overflow: 'hidden', flexShrink: 0,
          background: 'var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.8rem'
        }}>
          {p.thumbnailUrl
            ? <img src={p.thumbnailUrl} alt="thumb" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            : icon}
        </div>

        {/* Info */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {p.metadata?.videoTitle || p.title || p.mode}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--muted)', marginTop: 2, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <span>{icon} {p.mode?.replace(/_/g, ' ')}</span>
                {renderInfo && <span style={{ color: renderInfo.color }}>{renderInfo.label}</span>}
                <span>· {new Date(p.created_at).toLocaleDateString()}</span>
              </div>
            </div>
            <StatusBadge status={p.status} />
          </div>

          {p.renderWarning && (
            <p style={{ fontSize: '0.76rem', color: '#eab308', marginTop: '0.25rem', lineHeight: 1.4 }}>
              ⚠ {p.renderWarning}
            </p>
          )}

          {p.metadata?.description && (
            <p style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: '0.35rem', lineHeight: 1.4 }}>
              {p.metadata.description}
            </p>
          )}

          {p.metadata?.hashtags?.length > 0 && (
            <div style={{ fontSize: '0.72rem', color: 'var(--accent)', marginTop: '0.25rem' }}>
              {p.metadata.hashtags.slice(0, 6).join(' ')}
            </div>
          )}

          {p.status === 'failed' && p.error && (
            <div className="status failed" style={{ fontSize: '0.78rem', marginTop: '0.35rem', padding: '0.35rem 0.6rem' }}>
              {p.error}
            </div>
          )}

          <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
            {p.status === 'completed' && (
              <>
                <button
                  className="btn btn-outline"
                  style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem' }}
                  onClick={() => setExpanded((v) => !v)}
                >
                  {expanded ? '▾ Hide' : '▶ Preview'}
                </button>
                <a
                  className="btn btn-outline"
                  style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem', textDecoration: 'none', color: 'var(--text)' }}
                  href={`/api/projects/${p.id}/download`}
                  download
                >
                  ⬇ Download
                </a>
                {!p.metadata && (
                  <button
                    className="btn btn-outline"
                    style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem' }}
                    disabled={isBusy}
                    onClick={() => onGenerateMeta(p.id)}
                  >
                    {isBusy ? 'Generating…' : '✨ Metadata'}
                  </button>
                )}
              </>
            )}
            {p.status === 'failed' && (
              <button
                className="btn btn-outline"
                style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem' }}
                disabled={isBusy}
                onClick={() => onRetry(p.id)}
              >
                {isBusy ? 'Retrying…' : '↺ Retry'}
              </button>
            )}
            {isActive && (
              <button
                className="btn btn-outline"
                style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem', color: '#f97316', borderColor: '#f9731666' }}
                disabled={isBusy}
                onClick={() => onCancel(p)}
              >
                {isBusy ? 'Cancelling…' : '✕ Cancel'}
              </button>
            )}
            <button
              className="btn btn-outline"
              style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem', color: '#ef4444', borderColor: '#ef444466' }}
              disabled={isBusy}
              onClick={() => onDelete(p)}
            >
              {isBusy ? 'Busy…' : '🗑 Delete'}
            </button>
          </div>
        </div>
      </div>

      {expanded && p.previewUrl && (
        <div style={{ padding: '0 0.85rem 0.85rem' }}>
          <video controls autoPlay src={p.previewUrl}
            style={{ width: '100%', maxWidth: 280, borderRadius: 8, display: 'block' }} />
        </div>
      )}
    </div>
  );
}

export default function Library() {
  const [projects, setProjects] = useState([]);
  const [busyId, setBusyId] = useState('');
  const [filter, setFilter] = useState('all');

  const load = () => getProjects().then((r) => setProjects(r.data || []));

  useEffect(() => {
    load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, []);

  const withBusy = (id, fn) => async (...args) => {
    try { setBusyId(id); await fn(...args); await load(); }
    finally { setBusyId(''); }
  };

  const retry = (projectId) => withBusy(projectId, () => retryProject(projectId))();
  const generateMeta = (projectId) => withBusy(projectId, () => generateProjectMetadata(projectId))();

  const cancel = (project) => withBusy(project.id, async () => {
    if (!window.confirm(`Cancel "${project.metadata?.videoTitle || project.title || project.mode}"?`)) throw new Error('aborted');
    await cancelProject(project.id);
  })();

  const remove = (project) => withBusy(project.id, async () => {
    const label = project.metadata?.videoTitle || project.title || project.mode;
    if (!window.confirm(`Delete "${label}"? This removes the video file from your Mac.`)) throw new Error('aborted');
    await deleteProject(project.id);
  })();

  const inProgress = projects.filter((p) => ACTIVE_STATUSES.has(p.status)).length;
  const filtered = filter === 'all' ? projects
    : projects.filter((p) => filter === 'done' ? p.status === 'completed' : ACTIVE_STATUSES.has(p.status) || p.status === 'failed');

  return (
    <div>
      <h1>My Videos</h1>
      <p className="sub">
        All videos saved locally on your Mac. Auto-refreshes every 2 seconds.
        {inProgress > 0 && (
          <span style={{ color: '#eab308', marginLeft: '0.5rem' }}>
            {inProgress} rendering…
          </span>
        )}
      </p>

      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
        {[
          { key: 'all', label: `All (${projects.length})` },
          { key: 'done', label: `Completed (${projects.filter(p => p.status === 'completed').length})` },
          { key: 'active', label: `Active (${inProgress + projects.filter(p => p.status === 'failed').length})` },
        ].map((f) => (
          <button
            key={f.key}
            className={`btn ${filter === f.key ? 'btn-primary' : 'btn-outline'}`}
            style={{ fontSize: '0.85rem', padding: '0.4rem 0.8rem' }}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <p style={{ color: 'var(--muted)' }}>
            {filter === 'all' ? 'No videos yet. Create one from Brainrot, Teaches, or any mode.' : 'No videos in this filter.'}
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {filtered.map((p) => (
            <ProjectCard key={p.id} p={p} onRetry={retry} onGenerateMeta={generateMeta}
              onDelete={remove} onCancel={cancel} busyId={busyId} />
          ))}
        </div>
      )}
    </div>
  );
}
