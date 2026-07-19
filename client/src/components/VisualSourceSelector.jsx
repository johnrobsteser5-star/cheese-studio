const OPTIONS = [
  {
    id: 'smart',
    icon: '✨',
    title: 'Smart (recommended)',
    desc: 'Your uploaded images first (@Image1…), then stock video → photo → AI → captions.'
  },
  {
    id: 'my-images',
    icon: '📷',
    title: 'My Images Only',
    desc: 'Use only your uploaded reference images (cycles if more scenes than images).'
  },
  {
    id: 'stock-video',
    icon: '🎬',
    title: 'Real Videos',
    desc: 'Matching stock video clips per scene (needs free Pexels key).'
  },
  {
    id: 'stock-photo',
    icon: '🖼️',
    title: 'Real Photos',
    desc: 'Matching stock photos with Ken Burns motion (needs Pexels key).'
  },
  {
    id: 'ai',
    icon: '🤖',
    title: 'AI Generated',
    desc: 'On-device LTX-Video per scene (needs npm run local-ai).'
  },
  {
    id: 'captions',
    icon: '⚡',
    title: 'Captions Only',
    desc: 'Solid brand background + subtitles. Fastest, always works.'
  }
];

/**
 * Reusable "how should we make the visuals?" picker.
 * Props: value, onChange, hasPexels?, localRunning?
 */
export default function VisualSourceSelector({ value, onChange, hasPexels, localRunning, hasReferenceImages }) {
  return (
    <div style={{ marginBottom: '1rem' }}>
      <label style={{ display: 'block', marginBottom: 8 }}>
        Visuals — how should Cheese Studio make this video?
      </label>
      {hasReferenceImages && (
        <div style={{ fontSize: '0.78rem', color: 'var(--accent)', marginBottom: 8 }}>
          📷 Reference images uploaded — Scene 1 uses @Image1, Scene 2 uses @Image2, etc.
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.5rem' }}>
        {OPTIONS.map((opt) => {
          const active = value === opt.id;
          const needsKey = (opt.id === 'stock-video' || opt.id === 'stock-photo') && hasPexels === false;
          const needsAi = opt.id === 'ai' && localRunning === false;
          const needsImages = opt.id === 'my-images' && !hasReferenceImages;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              style={{
                textAlign: 'left',
                padding: '0.7rem 0.8rem',
                borderRadius: 10,
                border: active ? '2px solid var(--accent)' : '1px solid var(--border)',
                background: active ? 'rgba(34,197,94,0.12)' : 'var(--surface)',
                cursor: 'pointer',
                transition: 'all 0.15s',
                position: 'relative'
              }}
            >
              <div style={{ fontSize: '1.3rem', marginBottom: 4 }}>{opt.icon}</div>
              <div style={{ fontWeight: 700, fontSize: '0.85rem' }}>{opt.title}</div>
              <div style={{ fontSize: '0.72rem', color: 'var(--muted)', marginTop: 2, lineHeight: 1.35 }}>
                {opt.desc}
              </div>
              {(needsKey || needsAi || needsImages) && (
                <div style={{ fontSize: '0.68rem', color: '#eab308', marginTop: 4 }}>
                  {needsImages ? '⚠ Upload reference images above' : needsKey ? '⚠ Add Pexels key in Settings' : '⚠ Start npm run local-ai'}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
