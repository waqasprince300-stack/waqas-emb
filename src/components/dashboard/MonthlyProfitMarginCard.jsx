import React, { useMemo } from 'react';
import { computeMonthlyProfitMargins } from '../../utils/profitMargin';
import { exportProfitMarginCsv } from '../../utils/csvExport';
import { formatLakhCrore } from '../../utils/numberToWords';

const fmt = (val, hideAmounts) => {
  if (hideAmounts) return '****';
  const n = Math.round(Number(val) || 0);
  const sign = n < 0 ? '-' : '';
  return `${sign}Rs ${Math.abs(n).toLocaleString('en-US')}`;
};

export default function MonthlyProfitMarginCard({
  lots = [],
  partyEdits = {},
  hideAmounts = false,
  workspaceLabel = 'All Workspaces',
  referenceDate = '',
  startDate = '',
  isFilteredRange = false,
}) {
  const report = useMemo(
    () =>
      computeMonthlyProfitMargins(lots, partyEdits, {
        months: 6,
        referenceDate: referenceDate || undefined,
        startDate: startDate || undefined,
      }),
    [lots, partyEdits, referenceDate, startDate]
  );
  const { rows, totals } = report;
  const visibleRows = useMemo(
    () => (isFilteredRange ? rows.filter((r) => r.totalLots > 0) : rows),
    [rows, isFilteredRange]
  );

  return (
    <section style={{ marginBottom: 28 }}>
      <div className="card">
        <div
          className="card-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div>
            <span className="card-title">Monthly Profit Margin (Owner vs Party Cost)</span>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
              Sirf un {totals.costedLots} / {totals.totalLots} lots ka margin jinka party bill darj hai
              {totals.unpricedLots > 0 ? ` (${totals.unpricedLots} lots unpriced)` : ''}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm hide-print"
            onClick={() => exportProfitMarginCsv({ ...report, rows: visibleRows }, workspaceLabel)}
            disabled={totals.totalLots === 0}
            style={{ fontSize: 12, padding: '5px 10px', whiteSpace: 'nowrap' }}
          >
            Export CSV
          </button>
        </div>

        <div className="card-body">
          {/* KPI Summary Strip */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 10,
              marginBottom: 14,
            }}
          >
            <div
              style={{
                background: 'var(--body-bg, rgba(0,0,0,0.02))',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: '10px 12px',
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>Costed Owner Bill</div>
              <div style={{ fontSize: 16, fontWeight: 800, marginTop: 2 }}>
                {fmt(totals.costedOwnerRevenue, hideAmounts)}
              </div>
              {!hideAmounts && formatLakhCrore(totals.costedOwnerRevenue) && (
                <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {formatLakhCrore(totals.costedOwnerRevenue)}
                </div>
              )}
            </div>

            <div
              style={{
                background: 'var(--body-bg, rgba(0,0,0,0.02))',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: '10px 12px',
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>Party Cost</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--warning, #b45309)', marginTop: 2 }}>
                {fmt(totals.partyCost, hideAmounts)}
              </div>
              {!hideAmounts && formatLakhCrore(totals.partyCost) && (
                <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {formatLakhCrore(totals.partyCost)}
                </div>
              )}
            </div>

            <div
              style={{
                background: 'var(--body-bg, rgba(0,0,0,0.02))',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: '10px 12px',
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>Net Margin</div>
              <div
                style={{
                  fontSize: 16,
                  fontWeight: 800,
                  color: totals.netMargin >= 0 ? 'var(--success, #15803d)' : 'var(--danger, #dc2626)',
                  marginTop: 2,
                }}
              >
                {fmt(totals.netMargin, hideAmounts)}
              </div>
              {!hideAmounts && formatLakhCrore(totals.netMargin) && (
                <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {formatLakhCrore(totals.netMargin)}
                </div>
              )}
            </div>

            <div
              style={{
                background: 'var(--body-bg, rgba(0,0,0,0.02))',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: '10px 12px',
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>Margin %</div>
              <div
                style={{
                  fontSize: 16,
                  fontWeight: 800,
                  color:
                    totals.marginPct == null
                      ? 'var(--text-muted)'
                      : totals.marginPct >= 0
                        ? 'var(--success, #15803d)'
                        : 'var(--danger, #dc2626)',
                  marginTop: 2,
                }}
              >
                {hideAmounts ? '****' : totals.marginPct == null ? 'N/A' : `${totals.marginPct.toFixed(1)}%`}
              </div>
            </div>
          </div>

          {/* Month-by-month breakdown */}
          {totals.totalLots === 0 ? (
            <div
              style={{
                padding: '20px 14px',
                textAlign: 'center',
                border: '1px dashed var(--border)',
                borderRadius: 10,
                color: 'var(--text-muted)',
                fontSize: 13,
              }}
            >
              Is 6-mahine ke period mein koi completed ya billable lot mojood nahi hai.
            </div>
          ) : (
          <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 10 }}>
            <table className="table" style={{ width: '100%', minWidth: 540, marginBottom: 0, fontSize: 12.5 }}>
              <thead>
                <tr>
                  <th style={{ padding: '8px 10px' }}>Month</th>
                  <th style={{ padding: '8px 10px', textAlign: 'center' }}>Lots (Costed/Total)</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Owner Bill</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Party Cost</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Net Margin</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Margin %</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((r) => (
                  <tr key={r.key}>
                    <td style={{ padding: '8px 10px', fontWeight: 700, whiteSpace: 'nowrap' }}>{r.label}</td>
                    <td style={{ padding: '8px 10px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                      {r.costedLots}/{r.totalLots}
                      {r.unpricedLots > 0 && (
                        <span style={{ fontSize: 10.5, color: 'var(--warning, #d97706)', marginLeft: 4 }}>
                          ({r.unpricedLots} pending)
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '8px 10px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      {fmt(r.costedOwnerRevenue, hideAmounts)}
                    </td>
                    <td style={{ padding: '8px 10px', textAlign: 'right', color: 'var(--warning, #b45309)', fontVariantNumeric: 'tabular-nums' }}>
                      {fmt(r.partyCost, hideAmounts)}
                    </td>
                    <td
                      style={{
                        padding: '8px 10px',
                        textAlign: 'right',
                        fontWeight: 700,
                        color: r.netMargin >= 0 ? 'var(--success, #15803d)' : 'var(--danger, #dc2626)',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {fmt(r.netMargin, hideAmounts)}
                    </td>
                    <td
                      style={{
                        padding: '8px 10px',
                        textAlign: 'right',
                        fontWeight: 700,
                        color:
                          r.marginPct == null
                            ? 'var(--text-muted)'
                            : r.marginPct >= 0
                              ? 'var(--success, #15803d)'
                              : 'var(--danger, #dc2626)',
                      }}
                    >
                      {hideAmounts ? '****' : r.marginPct == null ? '—' : `${r.marginPct.toFixed(1)}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </div>
      </div>
    </section>
  );
}
