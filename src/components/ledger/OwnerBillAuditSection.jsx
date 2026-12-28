import React, { useState } from 'react';
import { formatDisplayDateTime } from '../../utils/dateFilters';

const ACTION_META = {
  created: { label: 'Created', bg: 'rgba(22, 163, 74, 0.16)', color: 'var(--success, #15803d)' },
  updated: { label: 'Edited', bg: 'rgba(59, 130, 246, 0.16)', color: 'var(--primary, #2563eb)' },
  post_bill_settlement: { label: 'Post-Bill', bg: 'rgba(14, 165, 233, 0.16)', color: 'var(--info, #0284c7)' },
  cascade_recalc: { label: 'Chain Update', bg: 'rgba(217, 119, 6, 0.18)', color: 'var(--warning, #d97706)' },
};

export default function OwnerBillAuditSection({ auditLog = [] }) {
  const [open, setOpen] = useState(false);
  const items = Array.isArray(auditLog) ? [...auditLog].reverse() : [];
  if (items.length === 0) return null;

  return (
    <div
      className="hide-print"
      style={{
        marginTop: 12,
        border: '1px solid var(--border)',
        borderRadius: 10,
        background: 'var(--body-bg, rgba(0,0,0,0.02))',
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '8px 12px',
          border: 'none',
          background: 'transparent',
          color: 'var(--text-primary)',
          fontSize: 12.5,
          fontWeight: 700,
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <span>🕒 Audit History ({items.length})</span>
        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          {open ? 'Hide ▲' : 'Show ▼'}
        </span>
      </button>

      {open && (
        <div
          style={{
            borderTop: '1px solid var(--border)',
            padding: '8px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            maxHeight: 240,
            overflowY: 'auto',
          }}
        >
          {items.map((entry, idx) => {
            const meta = ACTION_META[entry.action] || ACTION_META.updated;
            const hasDelta =
              entry.oldGrandTotal != null &&
              entry.newGrandTotal != null &&
              Number(entry.oldGrandTotal) !== Number(entry.newGrandTotal);
            return (
              <div
                key={`${entry.at || idx}-${entry.action || 'edit'}-${idx}`}
                style={{
                  background: 'var(--card-bg, #ffffff)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: '7px 10px',
                  fontSize: 12,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 6,
                    marginBottom: 3,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 800,
                        padding: '1.5px 6px',
                        borderRadius: 99,
                        background: meta.bg,
                        color: meta.color,
                      }}
                    >
                      {meta.label}
                    </span>
                    <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                      {entry.actorName || 'Admin'}
                    </span>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {entry.at ? formatDisplayDateTime(entry.at) : '-'}
                  </span>
                </div>
                <div style={{ color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                  {entry.summary || 'Bill updated'}
                </div>
                {hasDelta && (
                  <div style={{ marginTop: 3, fontSize: 11, fontWeight: 700, color: 'var(--primary)' }}>
                    Baqaya: Rs {Number(entry.oldGrandTotal).toLocaleString()} → Rs{' '}
                    {Number(entry.newGrandTotal).toLocaleString()}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
