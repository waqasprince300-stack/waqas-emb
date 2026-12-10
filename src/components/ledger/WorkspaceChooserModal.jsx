import React from 'react';
import { Modal } from '../UI';
import { formatLakhCrore } from '../../utils/numberToWords';

/**
 * Prompts admin to choose a specific Business Owner / Workspace when an action
 * requiring a single owner ledger/bill-book is triggered from All-Workspaces views.
 */
export default function WorkspaceChooserModal({
  title = 'Select Workspace / Owner',
  subtitle = 'Har workspace ka apna alag Bill Book, Bill #, aur Sabqa Baqaya khata hota hai.',
  workspaces = [],
  mode = 'create_bill',
  onSelect,
  onClose,
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {subtitle ? (
          <div
            style={{
              fontSize: 12.5,
              color: 'var(--text-secondary)',
              lineHeight: 1.45,
              background: 'var(--primary-bg, rgba(59, 130, 246, 0.08))',
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: '9px 12px',
            }}
          >
            {subtitle}
          </div>
        ) : null}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 10,
          }}
        >
          {workspaces.map((ws) => {
            const hasBillable = Number(ws.billableCount || 0) > 0;
            const lakhBillable = formatLakhCrore(ws.billableTotal || 0);
            const hasLatestBill = Boolean(ws.latestBill);
            const baqaya = hasLatestBill ? Number(ws.latestBill.grandTotalBaqaya || 0) : 0;

            return (
              <button
                key={ws.id}
                type="button"
                onClick={() => onSelect?.(ws)}
                style={{
                  textAlign: 'left',
                  padding: '13px 14px',
                  borderRadius: 10,
                  border: hasBillable && mode === 'create_bill'
                    ? '1.5px solid var(--primary, #3b82f6)'
                    : '1px solid var(--border)',
                  background: hasBillable && mode === 'create_bill'
                    ? 'color-mix(in srgb, var(--primary, #3b82f6) 8%, var(--card-bg))'
                    : 'var(--card-bg)',
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 8,
                  transition: 'transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease',
                  boxShadow: 'var(--shadow)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = 'var(--primary, #3b82f6)';
                  e.currentTarget.style.transform = 'translateY(-1px)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor =
                    hasBillable && mode === 'create_bill'
                      ? 'var(--primary, #3b82f6)'
                      : 'var(--border)';
                  e.currentTarget.style.transform = 'none';
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--text-primary)', wordBreak: 'break-word' }}>
                    {ws.name}
                  </div>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: 'var(--primary, #3b82f6)',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    Open →
                  </span>
                </div>

                {mode === 'create_bill' ? (
                  <div>
                    {hasBillable ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: 'rgba(37, 99, 235, 0.15)',
                            color: '#60a5fa',
                            border: '1px solid rgba(59, 130, 246, 0.3)',
                          }}
                        >
                          {ws.billableCount} Billable
                        </span>
                        <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-primary)' }}>
                          Rs {Number(ws.billableTotal || 0).toLocaleString()}
                        </span>
                        {lakhBillable ? (
                          <span style={{ fontSize: 10.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
                            ({lakhBillable})
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                        0 billable lots (naya manual / payment bill bana sakte hain)
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {ws.billsCount > 0 ? (
                      <span>
                        <strong style={{ color: 'var(--text-primary)' }}>{ws.billsCount}</strong> saved{' '}
                        {ws.billsCount === 1 ? 'bill' : 'bills'}
                      </span>
                    ) : (
                      <span>Abhi koi saved bill nahi</span>
                    )}
                    {hasBillable ? ` · ${ws.billableCount} billable` : ''}
                  </div>
                )}

                <div
                  style={{
                    fontSize: 11,
                    color: 'var(--text-muted)',
                    borderTop: '1px solid var(--border)',
                    paddingTop: 6,
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 6,
                    flexWrap: 'wrap',
                  }}
                >
                  {hasLatestBill ? (
                    <span>
                      Last Bill #{ws.latestBill.billNo}:{' '}
                      <strong style={{ color: baqaya > 0 ? 'var(--warning, #f59e0b)' : 'var(--success, #10b981)' }}>
                        Rs {Math.abs(baqaya).toLocaleString()}
                        {baqaya < 0 ? ' Adv' : ''}
                      </strong>
                    </span>
                  ) : (
                    <span>No saved bill yet</span>
                  )}
                  {ws.receivable != null && mode === 'ledger' ? (
                    <span>
                      Live:{' '}
                      <strong style={{ color: 'var(--text-primary)' }}>
                        Rs {Number(ws.receivable || 0).toLocaleString()}
                      </strong>
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 2 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
}
