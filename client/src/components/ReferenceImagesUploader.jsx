import { useRef, useState } from 'react';

const ACCEPT = 'image/png,image/jpeg,image/jpg,image/webp';

/**
 * Multi-image uploader (unlimited by default).
 * Props:
 *   images — [{ id, file, previewUrl }]
 *   onChange — (nextArray) => void
 *   maxImages — optional cap (omit for unlimited)
 *   label, hint — optional copy
 *   tagPrefix — default "@Image" → @Image1, @Image2…
 *   reorderable — enable drag + ◀ ▶ buttons to change image order
 */
export default function ReferenceImagesUploader({
  images = [],
  onChange,
  maxImages = null,
  label = 'Images',
  hint = 'Upload as many as you need. Each is labeled @Image1, @Image2, and so on.',
  tagPrefix = '@Image',
  reorderable = false
}) {
  const inputRef = useRef(null);
  const [dragIndex, setDragIndex] = useState(null);
  const capped = Number.isFinite(maxImages) && maxImages > 0;
  const remaining = capped ? maxImages - images.length : null;
  const canAdd = !capped || remaining > 0;

  const reorder = (from, to) => {
    if (from === to || from < 0 || to < 0 || from >= images.length || to >= images.length) return;
    const next = images.slice();
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  };

  const addFiles = (fileList) => {
    const incoming = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (!incoming.length) return;
    const limit = capped ? remaining : incoming.length;
    const toAdd = incoming.slice(0, limit).map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      file,
      previewUrl: URL.createObjectURL(file)
    }));
    onChange([...images, ...toAdd]);
  };

  const remove = (id) => {
    const target = images.find((i) => i.id === id);
    if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
    onChange(images.filter((i) => i.id !== id));
  };

  const onDrop = (e) => {
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  };

  const countLabel = capped ? `max ${maxImages}` : `${images.length} added — unlimited`;

  return (
    <div style={{ marginBottom: '1rem' }}>
      <label>{label} ({countLabel})</label>
      {hint && (
        <p style={{ fontSize: '0.78rem', color: 'var(--muted)', margin: '4px 0 10px' }}>{hint}</p>
      )}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))',
          gap: 8,
          marginBottom: 8,
          maxHeight: images.length > 20 ? 320 : 'none',
          overflowY: images.length > 20 ? 'auto' : 'visible',
          padding: images.length > 20 ? 4 : 0
        }}
      >
        {images.map((img, idx) => (
          <div
            key={img.id}
            draggable={reorderable}
            onDragStart={reorderable ? () => setDragIndex(idx) : undefined}
            onDragOver={reorderable ? (e) => e.preventDefault() : undefined}
            onDrop={reorderable ? (e) => { e.preventDefault(); if (dragIndex !== null) reorder(dragIndex, idx); setDragIndex(null); } : undefined}
            onDragEnd={reorderable ? () => setDragIndex(null) : undefined}
            style={{
              position: 'relative',
              borderRadius: 8,
              overflow: 'hidden',
              border: dragIndex === idx ? '2px solid var(--accent)' : '1px solid var(--border)',
              aspectRatio: '3/4',
              background: '#111',
              cursor: reorderable ? 'grab' : 'default'
            }}
          >
            <img
              src={img.previewUrl}
              alt={`${tagPrefix}${idx + 1}`}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
            <div
              style={{
                position: 'absolute',
                bottom: 0,
                left: 0,
                right: 0,
                background: 'rgba(0,0,0,0.65)',
                color: '#fff',
                fontSize: '0.68rem',
                padding: '2px 4px',
                textAlign: 'center'
              }}
            >
              {tagPrefix}{idx + 1}
            </div>
            <button
              type="button"
              onClick={() => remove(img.id)}
              style={{
                position: 'absolute',
                top: 4,
                right: 4,
                width: 22,
                height: 22,
                borderRadius: '50%',
                border: 'none',
                background: 'rgba(0,0,0,0.7)',
                color: '#fff',
                cursor: 'pointer',
                fontSize: '0.75rem',
                lineHeight: 1
              }}
              title="Remove"
            >
              ✕
            </button>
            {reorderable && images.length > 1 && (
              <div
                style={{
                  position: 'absolute',
                  top: 4,
                  left: 4,
                  display: 'flex',
                  gap: 3
                }}
              >
                <button
                  type="button"
                  onClick={() => reorder(idx, idx - 1)}
                  disabled={idx === 0}
                  title="Move earlier"
                  style={{
                    width: 22, height: 22, borderRadius: 4, border: 'none',
                    background: idx === 0 ? 'rgba(0,0,0,0.3)' : 'rgba(0,0,0,0.7)',
                    color: '#fff', cursor: idx === 0 ? 'default' : 'pointer', fontSize: '0.7rem', lineHeight: 1
                  }}
                >
                  ◀
                </button>
                <button
                  type="button"
                  onClick={() => reorder(idx, idx + 1)}
                  disabled={idx === images.length - 1}
                  title="Move later"
                  style={{
                    width: 22, height: 22, borderRadius: 4, border: 'none',
                    background: idx === images.length - 1 ? 'rgba(0,0,0,0.3)' : 'rgba(0,0,0,0.7)',
                    color: '#fff', cursor: idx === images.length - 1 ? 'default' : 'pointer', fontSize: '0.7rem', lineHeight: 1
                  }}
                >
                  ▶
                </button>
              </div>
            )}
          </div>
        ))}

        {canAdd && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
            style={{
              aspectRatio: '3/4',
              borderRadius: 8,
              border: '2px dashed var(--border)',
              background: 'var(--surface)',
              color: 'var(--muted)',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              fontSize: '0.75rem',
              minHeight: 100
            }}
          >
            <span style={{ fontSize: '1.4rem' }}>+</span>
            <span>Add image</span>
            {capped && <span style={{ fontSize: '0.65rem' }}>{remaining} left</span>}
          </button>
        )}
      </div>

      {canAdd && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
          onClick={() => inputRef.current?.click()}
          style={{
            border: '1px dashed var(--border)',
            borderRadius: 8,
            padding: '0.75rem',
            textAlign: 'center',
            color: 'var(--muted)',
            fontSize: '0.82rem',
            cursor: 'pointer'
          }}
        >
          Click or drag &amp; drop multiple images — png, jpg, webp
          {capped ? ` (${remaining} slots left)` : ' (no limit)'}
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}
