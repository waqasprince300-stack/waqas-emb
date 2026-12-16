import React, { useEffect, useRef, useState } from 'react';

/** @returns {'image'|'pdf'|'url'|'filename'|'none'} */
export function receiptPreviewKind(receipt) {
  const s = String(receipt || '').trim();
  if (!s) return 'none';
  if (/^data:image\//i.test(s)) return 'image';
  if (/^data:application\/pdf/i.test(s)) return 'pdf';
  if (/^https?:\/\//i.test(s)) return 'url';
  return 'filename';
}

function ThumbImg({ src, size }) {
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef(null);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src]);

  return (
    <span
      style={{
        position: 'relative',
        display: 'block',
        width: size,
        height: size,
        borderRadius: 8,
        overflow: 'hidden',
        border: '1px solid var(--border)',
        background: 'var(--primary-bg, #f3f4f6)',
      }}
    >
      {!loaded && (
        <span
          aria-hidden
          className="skeleton-box"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            borderRadius: 0,
          }}
        />
      )}
      <img
        ref={imgRef}
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(true)}
        className="img-smooth-fade"
        style={{
          width: size,
          height: size,
          objectFit: 'cover',
          display: 'block',
          opacity: loaded ? 1 : 0,
        }}
      />
    </span>
  );
}

export default function ReceiptThumb({ receipt, lotId, lotLabel, onOpen, size = 44 }) {
  const kind = receiptPreviewKind(receipt);
  if (kind === 'none') return null;
  const openPayload = (extra) =>
    onOpen({
      ...extra,
      title: lotLabel,
      ...(lotId ? { lotId } : {}),
    });

  const baseBtn = {
    padding: 0,
    border: 'none',
    background: 'transparent',
    cursor: 'pointer',
    borderRadius: 8,
    lineHeight: 0,
    display: 'inline-block',
    verticalAlign: 'middle',
  };

  if (kind === 'image') {
    return (
      <button
        type="button"
        aria-label="View receipt image"
        title="View receipt"
        style={baseBtn}
        onClick={() => openPayload({ kind: 'image', src: receipt })}
      >
        <ThumbImg src={receipt} size={size} />
      </button>
    );
  }

  if (kind === 'pdf') {
    return (
      <button
        type="button"
        aria-label="View receipt PDF"
        title="View receipt PDF"
        style={{ ...baseBtn, padding: 6, background: 'var(--danger-bg, #fef2f2)', border: '1px solid var(--danger-bg, #fecaca)' }}
        onClick={() => openPayload({ kind: 'pdf', src: receipt })}
      >
        <span style={{ fontSize: size * 0.55 }}>PDF</span>
      </button>
    );
  }

  if (kind === 'url') {
    return (
      <button
        type="button"
        aria-label="View receipt"
        title="View receipt"
        style={baseBtn}
        onClick={() => openPayload({ kind: 'url', src: receipt })}
      >
        <ThumbImg src={receipt} size={size} />
      </button>
    );
  }

  return (
    <button
      type="button"
      aria-label="Receipt file"
      title={receipt}
      style={{
        ...baseBtn,
        padding: '6px 8px',
        background: 'var(--success-bg, #f0fdf4)',
        border: '1px solid var(--success-bg, #bbf7d0)',
        borderRadius: 8,
        fontSize: 12,
      }}
      onClick={() => openPayload({ kind: 'filename', name: receipt })}
    >
      File
    </button>
  );
}
