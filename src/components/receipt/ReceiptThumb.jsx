import React from 'react';

/** @returns {'image'|'pdf'|'url'|'filename'|'none'} */
export function receiptPreviewKind(receipt) {
  const s = String(receipt || '').trim();
  if (!s) return 'none';
  if (/^data:image\//i.test(s)) return 'image';
  if (/^data:application\/pdf/i.test(s)) return 'pdf';
  if (/^https?:\/\//i.test(s)) return 'url';
  return 'filename';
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
        <img
          src={receipt}
          alt=""
          style={{
            width: size,
            height: size,
            objectFit: 'cover',
            borderRadius: 8,
            border: '1px solid var(--border)',
            display: 'block',
          }}
        />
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
        <img
          src={receipt}
          alt=""
          style={{
            width: size,
            height: size,
            objectFit: 'cover',
            borderRadius: 8,
            border: '1px solid var(--border)',
            display: 'block',
            background: 'var(--primary-bg, #f3f4f6)',
          }}
        />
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
