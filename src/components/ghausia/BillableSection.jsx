import React, { useRef } from 'react';
import Loader from '../Loader';
import { PaginationFooter } from '../UI';
import { formatDisplayDate } from '../../utils/dateFilters';
import { getBusinessBillAmount } from '../../utils/partyBillPrivacy';
import { formatLakhCrore } from '../../utils/numberToWords';
import { workspaceDisplayTitleForLot } from '../../utils/businessWorkspace';
import { LotKindBadge } from '../lots/LotVisuals';
import { isPairedWithPrevious, pairLinkedLots } from '../../utils/lotStatusVisuals';

function BillableSection({
  billable,
  billableTotal,
  viewAllWorkspaces = false,
  activeBusinessOwnerId = '',
  businessOwners = [],
  billableWorkspaceSummaries = [],
  billableWorkspaceFilter = 'all',
  setBillableWorkspaceFilter = null,
  onSelectWorkspacePill = null,
  activeBillBtnLabel = '',
  activeHistoryBtnLabel = '',
  billableCollapsed,
  setBillableCollapsed,
  billableSearch,
  setBillableSearch,
  billableFiltered,
  billablePageItems,
  billableSafePage,
  billablePageCount,
  setBillablePage,
  BILLABLE_PAGE_SIZE,
  highlightedBillableLotId,
  setHighlightedBillableLotId,
  setLotTableTab,
  setStatusFilter,
  setPartyFilter,
  setDateRange,
  completionPersistingLotId,
  handleCompleteFromBillable,
  getOwnerSettledAmount,
  renderOwnerUnpaidBalance,
  partyEdits,
  onOpenBillModal,
  onOpenBillHistory,
}) {
  const sectionTopRef = useRef(null);
  const allWorkspacesCount = (billableWorkspaceSummaries || []).reduce(
    (sum, ws) => sum + Number(ws.count || 0),
    0
  );
  const allWorkspacesTotal = (billableWorkspaceSummaries || []).reduce(
    (sum, ws) => sum + Number(ws.total || 0),
    0
  );
  const allTotalLabel =
    allWorkspacesCount > 0
      ? formatLakhCrore(allWorkspacesTotal) || `Rs ${allWorkspacesTotal.toLocaleString()}`
      : 'Rs 0';
  const selectedWsSummary =
    billableWorkspaceFilter !== 'all'
      ? (billableWorkspaceSummaries || []).find(
          (w) => String(w.oid) === String(billableWorkspaceFilter)
        )
      : null;

  const renderToggleBtn = (extraClass = '') =>
    billable.length > 0 ? (
      <button
        type="button"
        className={`billable-toggle-btn ${extraClass}`.trim()}
        onClick={() => setBillableCollapsed((v) => !v)}
        title={billableCollapsed ? 'Show billable lots' : 'Hide billable lots'}
      >
        {billableCollapsed ? 'Show' : 'Hide'}
      </button>
    ) : null;

  return (
    <div ref={sectionTopRef} className="card billable-section-card">
      <div className="card-header billable-card-header">
        <div className="billable-header-info">
          <div className="billable-title-top">
            <div className="billable-title-left">
              <span className="card-title billable-card-title">
                Billable lots to Owner
                {(billable.length > 0 || selectedWsSummary) && (
                  <span
                    className={`billable-count-badge${billable.length === 0 ? ' billable-count-badge--zero' : ''}`}
                  >
                    {billable.length}
                  </span>
                )}
              </span>
            </div>
            {renderToggleBtn('billable-toggle-mobile')}
          </div>
          {billable.length > 0 && (
            <span className="billable-total-row">
              <span className="billable-total-sep" aria-hidden="true">·</span>
              <span>
                Total: <strong style={{ color: 'var(--text-primary)' }}>Rs {billableTotal.toLocaleString()}</strong>
              </span>
              {formatLakhCrore(billableTotal) && (
                <span className="billable-lakh-badge">
                  {formatLakhCrore(billableTotal)}
                </span>
              )}
            </span>
          )}
        </div>

        <div className="billable-header-actions">
          {onOpenBillHistory && (
            <button
              type="button"
              className="billable-action-btn billable-action-btn--history"
              onClick={onOpenBillHistory}
              title={activeHistoryBtnLabel || 'Pichle banaye gaye bills dekhein'}
            >
              <span aria-hidden="true">📋</span>
              <span className="billable-history-label-desktop">
                {activeHistoryBtnLabel || 'Bill History'}
              </span>
              <span className="billable-history-label-mobile">
                {selectedWsSummary ? 'History' : 'Bill History'}
              </span>
            </button>
          )}
          {onOpenBillModal && (
            <button
              type="button"
              className="billable-action-btn billable-action-btn--primary"
              onClick={onOpenBillModal}
              title={activeBillBtnLabel || 'Is workspace ki billable lots ka bill banayein'}
            >
              <span aria-hidden="true">🧾</span>
              <span className="billable-btn-text-ellipsis">
                {activeBillBtnLabel || (billable.length > 0 ? `Bill Banayein (${billable.length})` : 'Naya Bill Banayein')}
              </span>
            </button>
          )}
          {renderToggleBtn('billable-toggle-desktop')}
        </div>
      </div>
      {billableWorkspaceSummaries.length > 1 && (setBillableWorkspaceFilter || onSelectWorkspacePill) && (
        <div
          className={`billable-ws-bar${billable.length === 0 || billableCollapsed ? ' billable-ws-bar--flush' : ''}`}
        >
          <span className="billable-ws-bar-label">Workspaces:</span>
          <div className="billable-ws-pills hide-scrollbar">
            <button
              type="button"
              className={`billable-ws-pill${
                viewAllWorkspaces && billableWorkspaceFilter === 'all' ? ' billable-ws-pill--active' : ''
              }`}
              onClick={() => {
                if (onSelectWorkspacePill) onSelectWorkspacePill('all');
                else setBillableWorkspaceFilter?.('all');
              }}
            >
              All ({allWorkspacesCount} · {allTotalLabel})
            </button>
            {billableWorkspaceSummaries.map((ws) => {
              const isActive = viewAllWorkspaces
                ? String(billableWorkspaceFilter) === String(ws.oid)
                : String(activeBusinessOwnerId || '') === String(ws.oid);
              const hasLots = ws.count > 0;
              return (
                <button
                  key={ws.oid}
                  type="button"
                  className={`billable-ws-pill${isActive ? ' billable-ws-pill--active' : ''}${!hasLots && !isActive ? ' billable-ws-pill--zero' : ''}`}
                  onClick={() => {
                    if (onSelectWorkspacePill) {
                      onSelectWorkspacePill(ws.oid, isActive);
                    } else {
                      setBillableWorkspaceFilter?.(isActive ? 'all' : ws.oid);
                    }
                  }}
                >
                  {ws.name} ({ws.count}
                  {hasLots
                    ? ` · ${formatLakhCrore(ws.total) || `Rs ${Number(ws.total || 0).toLocaleString()}`}`
                    : ''}
                  )
                </button>
              );
            })}
          </div>
        </div>
      )}
      {billable.length > 0 && !billableCollapsed && (
        <div className="billable-list-body">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              marginBottom: 10,
            }}
          >
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>
              Showing {billableFiltered.length} of {billable.length} billable lots
            </div>
            <input
              type="text"
              className="form-input"
              value={billableSearch}
              onChange={(e) => setBillableSearch(e.target.value)}
              placeholder="Search lot, design, party…"
              style={{
                padding: '6px 12px',
                borderRadius: 8,
                border: '1px solid var(--border)',
                background: 'var(--body-bg)',
                color: 'var(--text-primary)',
                minWidth: 180,
                width: 'auto',
                flex: '0 1 240px',
              }}
            />
          </div>

          {billableFiltered.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', padding: '8px 0' }}>
              No billable lots match &quot;{billableSearch}&quot;.
            </div>
          ) : (
            <>
              <div style={{ marginTop: 8 }}>
                {(() => {
                  const displayBillableItems = pairLinkedLots(billablePageItems);
                  return displayBillableItems.map((l, bIdx) => {
                  const isHighlighted = highlightedBillableLotId === l.id;
                  const pairedChild = isPairedWithPrevious(displayBillableItems, bIdx);
                  const totalPieces = Number(l.pieces != null && l.pieces !== '' ? l.pieces : (l.quantity || 0));
                  const billAmt = getBusinessBillAmount(l) || Number(l.billAmount || 0);
                  let perPieceRate = 0;
                  if (l.rate && Number(l.rate) > 0) {
                    perPieceRate = Number(l.rate);
                  } else if (totalPieces > 0 && billAmt > 0) {
                    perPieceRate = billAmt / totalPieces;
                  }
                  const approveDate = l.completionApprovedAt || l.receivedBackDate || l.updatedAt;
                  const settled = getOwnerSettledAmount ? getOwnerSettledAmount(l) : 0;
                  const unpaidBal = Math.max(0, billAmt - settled);

                  return (
                    <div
                      key={l.id}
                      onClick={() => {
                        const nextId = isHighlighted ? null : l.id;
                        setHighlightedBillableLotId(nextId);
                        if (nextId) {
                          setLotTableTab('others');
                          setStatusFilter('All');
                          setPartyFilter('All');
                          setDateRange('all');
                        }
                      }}
                      className={`billable-row lot-tone-card lot-tone--billable${l.suitComponent === 'dupatta' ? ' lot-card--dupatta' : ''}${pairedChild ? ' lot-row-pair-child' : ''}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'nowrap',
                        fontSize: 12,
                        padding: '10px 8px',
                        cursor: 'pointer',
                        background: isHighlighted ? 'color-mix(in srgb, var(--primary) 20%, transparent)' : 'transparent',
                        borderBottom: isHighlighted ? '1px solid var(--primary)' : '1px solid var(--border)',
                        transition: 'background 0.2s',
                      }}
                    >
                    <div className="billable-row-title" style={{ display: 'flex', alignItems: 'center', gap: '8px 12px', flexWrap: 'wrap', flex: '1 1 auto', minWidth: 0, color: 'var(--text-primary)' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, maxWidth: '100%', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 13, color: 'var(--text-primary)' }}>
                          {(l.lotNumber || l.lotNo) ? (
                            `${l.lotNumber || l.lotNo} / ${l.designNo || '—'}`
                          ) : (
                            <>
                              <span style={{ color: 'var(--text-muted, #94a3b8)', fontStyle: 'italic', fontWeight: 500 }}>(No Lot)</span>
                              {l.designNo ? ` / ${l.designNo}` : ''}
                            </>
                          )}
                        </strong>
                        <LotKindBadge lot={l} compact />
                        <span style={{ color: 'var(--text-muted, #71717a)' }}>—</span>
                        <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                          {l.partyName || '—'}
                        </span>
                        {l.isRework && (
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: '2px 8px',
                              background: 'var(--primary-bg, #fffbeb)',
                              color: 'var(--primary, #b45309)',
                              border: '1px solid var(--border, #fde68a)',
                              borderRadius: 4,
                            }}
                          >
                            Rework
                          </span>
                        )}
                        {viewAllWorkspaces && businessOwners.length > 1 && (
                          <span
                            title="Business Workspace"
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: '2px 7px',
                              background: 'rgba(14, 165, 233, 0.12)',
                              color: '#38bdf8',
                              border: '1px solid rgba(14, 165, 233, 0.28)',
                              borderRadius: 5,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {workspaceDisplayTitleForLot(l, businessOwners) || 'Workspace'}
                          </span>
                        )}
                      </div>

                      {/* Info Badges: Total Pieces, Rate / Pc, Approve Date */}
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {/* Total Pieces */}
                        <span
                          title="Total Pieces"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '2px 7px',
                            borderRadius: 6,
                            background: 'var(--primary-bg, rgba(255, 255, 255, 0.08))',
                            color: 'var(--primary-light, #f5b989)',
                            border: '1px solid var(--border)',
                            letterSpacing: '0.01em',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <span style={{ opacity: 0.75 }}>Pcs:</span>
                          <strong>{totalPieces > 0 ? totalPieces.toLocaleString() : '0'}</strong>
                        </span>

                        {/* Per Piece Rate */}
                        <span
                          title="Per Piece Rate"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '2px 7px',
                            borderRadius: 6,
                            background: 'var(--primary-bg, rgba(255, 255, 255, 0.08))',
                            color: 'var(--success, #81c995)',
                            border: '1px solid var(--border)',
                            letterSpacing: '0.01em',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <span style={{ opacity: 0.75 }}>Rate:</span>
                          <strong>
                            {perPieceRate > 0
                              ? `₨${perPieceRate % 1 === 0 ? Math.round(perPieceRate).toLocaleString() : (Math.round(perPieceRate * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}/pc`
                              : '—'}
                          </strong>
                        </span>

                        {/* Approve Date */}
                        {approveDate && (
                          <span
                            title="Approved Date"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontSize: 11,
                              fontWeight: 600,
                              padding: '2px 7px',
                              borderRadius: 6,
                              background: 'var(--primary-bg, rgba(255, 255, 255, 0.08))',
                              color: 'var(--text-secondary, #c2b6b1)',
                              border: '1px solid var(--border)',
                              letterSpacing: '0.01em',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <span style={{ opacity: 0.75 }}>Approved:</span>
                            <span>{formatDisplayDate(approveDate)}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  <div className="billable-row-right" style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    {(() => {
                      return partyEdits[l.id]?.amountChangeNote ? (
                        <div style={{ textAlign: 'right', color: 'var(--text-primary)' }}>
                          <div
                            className="billable-amount-wrap"
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              justifyContent: 'flex-end',
                            }}
                          >
                            {formatLakhCrore(unpaidBal) && (
                              <span
                                className="billable-lakh-badge"
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  padding: '1px 5px',
                                  borderRadius: 5,
                                  background: 'var(--primary-bg, rgba(255, 255, 255, 0.08))',
                                  color: 'var(--text-secondary, #c2b6b1)',
                                  border: '1px solid var(--border)',
                                  letterSpacing: '0.01em',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {formatLakhCrore(unpaidBal)}
                              </span>
                            )}
                            <strong
                              className="billable-amount-val"
                              style={{
                                color: 'var(--text-primary)',
                                fontSize: 13,
                                minWidth: 95,
                                textAlign: 'right',
                                fontVariantNumeric: 'tabular-nums',
                                whiteSpace: 'nowrap',
                                display: 'inline-block',
                              }}
                            >
                              {renderOwnerUnpaidBalance(l)}
                            </strong>
                          </div>
                          {settled > 0 && (
                            <div style={{ fontSize: 10, color: 'var(--success, #16a34a)', marginTop: 2 }}>
                              Owner already billed: ₨{settled.toLocaleString()}
                            </div>
                          )}
                          <div style={{ fontSize: 10, color: 'var(--warning)', marginTop: 2 }}>
                            Party ledger: Previous ₨
                            {Number(
                              partyEdits[l.id].amountChangeNote.previousAmount || 0
                            ).toLocaleString()}{' '}
                            → Updated ₨
                            {Number(
                              partyEdits[l.id].amountChangeNote.updatedAmount || 0
                            ).toLocaleString()}
                          </div>
                        </div>
                      ) : (
                        <div style={{ textAlign: 'right' }}>
                          <div
                            className="billable-amount-wrap"
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              justifyContent: 'flex-end',
                            }}
                          >
                            {formatLakhCrore(unpaidBal) && (
                              <span
                                className="billable-lakh-badge"
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  padding: '1px 5px',
                                  borderRadius: 5,
                                  background: 'var(--primary-bg, rgba(255, 255, 255, 0.08))',
                                  color: 'var(--text-secondary, #c2b6b1)',
                                  border: '1px solid var(--border)',
                                  letterSpacing: '0.01em',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {formatLakhCrore(unpaidBal)}
                              </span>
                            )}
                            <strong
                              className="billable-amount-val"
                              style={{
                                color: 'var(--text-primary)',
                                fontSize: 13,
                                minWidth: 95,
                                textAlign: 'right',
                                fontVariantNumeric: 'tabular-nums',
                                whiteSpace: 'nowrap',
                                display: 'inline-block',
                              }}
                            >
                              {renderOwnerUnpaidBalance(l)}
                            </strong>
                          </div>
                          {settled > 0 && (
                            <div style={{ fontSize: 10, color: 'var(--success, #16a34a)', marginTop: 2 }}>
                              Owner already billed: ₨{settled.toLocaleString()}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={completionPersistingLotId === l.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCompleteFromBillable(l);
                      }}
                      style={{ whiteSpace: 'nowrap', background: 'var(--primary)', color: 'var(--primary-text, #fff)', border: 'none', fontWeight: 600, padding: '4px 10px', fontSize: 11.5 }}
                    >
                      {completionPersistingLotId === l.id ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Loader /> ...
                        </span>
                      ) : (
                        'Complete'
                      )}
                    </button>
                  </div>
                </div>
                  );
                });
                })()}
              </div>

                {billablePageCount > 1 && (
                  <PaginationFooter
                    currentPage={billableSafePage}
                    totalPages={billablePageCount}
                    totalItems={billableFiltered.length}
                    pageStart={(billableSafePage - 1) * BILLABLE_PAGE_SIZE}
                    pageSize={BILLABLE_PAGE_SIZE}
                    onPageChange={setBillablePage}
                    scrollTargetRef={sectionTopRef}
                    compact
                    prevLabel="‹ Prev"
                    nextLabel="Next ›"
                  />
                )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default React.memo(BillableSection);
