import React from 'react';
import LotStatusSelect from '../LotStatusSelect';
import PartyPickerSelect from '../PartyPickerSelect';
import { ActionBtn } from '../UI';
import LotEmptyState from './LotEmptyState';
import { NoteReadOnlyBox } from '../voice/VoiceNoteControl';
import { formatDisplayDate } from '../../utils/dateFilters';
import { workspaceDisplayTitleForLot } from '../../utils/businessWorkspace';
import { STATUS_OPTIONS } from '../../utils/ghausiaHelpers';
import { lotStatusTone, lotKind, isPairedWithPrevious } from '../../utils/lotStatusVisuals';
import { LotKindBadge, LotAlertTags } from '../lots/LotVisuals';

const lotCardToneClasses = (l, tab) => {
  const tone = tab === 'completed' ? 'completed' : lotStatusTone(l.status);
  return `lot-tone-card lot-tone--${tone}${lotKind(l) === 'dupatta' ? ' lot-card--dupatta' : ''}`;
};

const PairNote = ({ list, index }) => {
  if (!isPairedWithPrevious(list, index)) return null;
  const main = list[index - 1];
  return (
    <span className="lot-pair-note">↳ Lot #{main.lotNumber || main.lotNo || '—'} ka dupatta</span>
  );
};

const getLotStatusDate = (lot) => {
  if (!lot) return null;
  const s = String(lot.status || '').toLowerCase().trim();
  let rawDate = null;
  if (s === 'dispatched') rawDate = lot.dispatchDate || lot.allotDate;
  else if (s === 'received back') rawDate = lot.receivedBackDate || lot.allotDate;
  else if (s === 'completed') rawDate = lot.completionApprovedAt || lot.receivedBackDate || lot.allotDate;
  else if (s === 'rejected') rawDate = lot.rejectedDate || lot.allotDate;
  else if (s === 'pending approval') rawDate = lot.pendingReviewSubmittedAt || lot.allotDate;
  else rawDate = lot.allotDate || lot.createdAt;

  return rawDate ? formatDisplayDate(rawDate) : null;
};

function LotMobileViews({
  filtered,
  paginatedLots,
  viewMode,
  search = '',
  searchField = 'all',
  componentFilter = 'All',
  partyFilter = 'All',
  statusFilter = 'All',
  dateRange = 'all',
  highlightedBillableLotId = null,
  highlightedLot = null,
  totalUnfilteredLots = 0,
  matchesWithoutHighlight = 0,
  otherTabMatchCount = 0,
  onClearSearch,
  onClearHighlightedLot,
  onClearComponentFilter,
  onClearPartyFilter,
  onClearStatusFilter,
  onClearDateRange,
  onResetAllFilters,
  onSwitchTab,
  lotTableTab,
  parties,
  businessOwners,
  completionPersistingLotId,
  recentlySavedLotId = null,
  inlineSummaryBusy,
  setLotStatus,
  handlePartyChange,
  openEdit,
  openLinkedLot,
  setDeleteTarget,
  renderOwnerBillableAmount,
  partyEdits = {},
}) {
  const emptyStateProps = {
    search,
    searchField,
    partyFilter,
    parties,
    componentFilter,
    statusFilter,
    dateRange,
    highlightedBillableLotId,
    highlightedLot,
    lotTableTab,
    totalUnfilteredLots,
    matchesWithoutHighlight,
    otherTabMatchCount,
    onClearSearch,
    onClearHighlightedLot,
    onClearComponentFilter,
    onClearPartyFilter,
    onClearStatusFilter,
    onClearDateRange,
    onResetAllFilters,
    onSwitchTab,
  };

  if (viewMode === 'tile') {
    return (
      <div className="tiles-grid mobile-only-tiles">
        {filtered.length === 0 ? (
          <LotEmptyState {...emptyStateProps} />
        ) : (
          paginatedLots.map((l, idx) => (
            <div key={`gh-tile-${l.id}`} className={`lot-tile-card modern-lot-card stagger-item ${lotCardToneClasses(l, lotTableTab)}${recentlySavedLotId && String(recentlySavedLotId) === String(l.id) ? ' lot-just-saved' : ''}`}>
              <div className="lot-tile-header">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                    <span className="lot-tile-number">Lot {l.lotNumber ? `#${l.lotNumber}` : <span style={{ fontStyle: 'italic', fontWeight: 500, color: 'var(--text-muted, #94a3b8)' }}>(No Lot)</span>}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                    <LotKindBadge lot={l} onClick={() => openEdit(l)} />
                    {l.isRework && <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', background: 'var(--primary-bg, #fffbeb)', color: 'var(--primary, #b45309)', border: '1px solid var(--border, #fde68a)', borderRadius: 4 }}>Rework</span>}
                    {l.linkedLotId && (
                      <button type="button" onClick={() => openLinkedLot(l.linkedLotId)} style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', background: 'var(--primary-bg, #f8fafc)', color: 'var(--text-secondary, #334155)', border: '1px solid var(--border, #cbd5e1)', borderRadius: 4, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>
                        {l.suitComponent === 'main' ? 'View Dupatta' : 'View Main'}
                      </button>
                    )}
                  </div>
                  </div>
                  {l.designNo ? <div className="lot-tile-design">Design #{l.designNo}</div> : null}
                  <PairNote list={paginatedLots} index={idx} />
                </div>
                <div style={{ flexBasis: '100%', marginTop: 4 }}>
                  {lotTableTab === 'completed' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <span className="badge-completed" style={{ display: 'block', textAlign: 'center', fontSize: 13, padding: '4px 0', borderRadius: 20 }}>Done</span>
                      {l.billedInBillNo ? (
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: '#2563eb',
                            background: 'rgba(37, 99, 235, 0.1)',
                            border: '1px solid rgba(37, 99, 235, 0.25)',
                            padding: '2px 6px',
                            borderRadius: 4,
                            textAlign: 'center',
                            display: 'block',
                          }}
                        >
                          🧾 Bill #{l.billedInBillNo} {l.billedInBookNo ? `(Book ${l.billedInBookNo})` : ''}
                        </span>
                      ) : null}
                      <div style={{ fontSize: 11, color: 'var(--success, #166534)', textAlign: 'center', fontWeight: 600 }}>
                        Completed Date: {formatDisplayDate(l.completionApprovedAt || l.receivedBackDate || l.allotDate)}
                      </div>
                    </div>
                  ) : (
                    <LotStatusSelect
                      value={l.status}
                      options={STATUS_OPTIONS}
                      date={getLotStatusDate(l)}
                      disabled={completionPersistingLotId === l.id || inlineSummaryBusy}
                      onChange={(next) => setLotStatus(l, next)}
                      className={`lot-tone-select lot-tone--${lotStatusTone(l.status)}`}
                      wrapStyle={{ display: 'block', width: '100%' }}
                      style={{
                        width: '100%',
                        minWidth: 0,
                        maxWidth: 'none',
                        fontSize: 12,
                        fontWeight: 700,
                        padding: '4px 22px 4px 10px',
                        minHeight: 32,
                        height: 'auto',
                        backgroundPosition: 'right 8px center',
                        borderRadius: 20,
                      }}
                    />
                  )}
                </div>
              </div>

              <div className="lot-tile-body">
                <div className="lot-tile-chips">
                  <span className="fabric-chip">{l.itemType || l.fabric || 'Lawn'}</span>
                  <span className="info-chip">{l.colors || 0} col</span>
                  <span className="info-chip">{l.pieces || 0} pcs</span>
                </div>
                {lotTableTab !== 'completed' && <LotAlertTags lot={l} />}

                <div style={{ marginTop: 4 }}>
                  <PartyPickerSelect
                    value={l.partyId || ''}
                    fallbackName={l.partyName}
                    onChange={(val) => handlePartyChange(l.id, val)}
                    parties={parties}
                  />
                </div>
                {(() => {
                  const pe = partyEdits[l.id] || {};
                  const hasPv = Boolean(pe.hasPartyVoiceNote || pe.partyVoiceNote);
                  const hasAv = Boolean(pe.hasAdminVoiceNote || pe.adminVoiceNote);
                  if (!pe.adminNotes && !pe.notes && !hasPv && !hasAv) return null;
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 6 }}>
                      <NoteReadOnlyBox
                        compact
                        title="Admin"
                        text={pe.adminNotes || ''}
                        lotId={l.id}
                        voiceSrc={pe.adminVoiceNote || ''}
                        hasVoiceNote={hasAv}
                        duration={pe.adminVoiceNoteDuration || 0}
                        voiceLabel="Admin"
                        roleTone="admin"
                        businessOwnerId={l.businessOwnerId}
                      />
                      <NoteReadOnlyBox
                        compact
                        title="Party"
                        text={pe.notes || ''}
                        lotId={l.id}
                        voiceSrc={pe.partyVoiceNote || ''}
                        hasVoiceNote={hasPv}
                        duration={pe.partyVoiceNoteDuration || 0}
                        voiceLabel="Party"
                        roleTone="party"
                        businessOwnerId={l.businessOwnerId}
                      />
                    </div>
                  );
                })()}
              </div>

              <div className="lot-tile-footer">
                <span className="lot-tile-price">
                  {renderOwnerBillableAmount(l)}
                </span>
                <div className="lot-tile-actions">
                  <button
                    type="button"
                    className="btn-tile-action"
                    onClick={() => openEdit(l)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn-tile-action delete"
                    onClick={() => setDeleteTarget(l)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    );
  }

  // List / card view
  return (
    <div className="mobile-only-ghausia-cards">
      {filtered.length === 0 ? (
        <LotEmptyState {...emptyStateProps} />
      ) : (
        paginatedLots.map((l, idx) => (
          <div key={`gh-mob-${l.id}`} className={`ghausia-mobile-card modern-lot-card animate-fade-in ${lotCardToneClasses(l, lotTableTab)}${recentlySavedLotId && String(recentlySavedLotId) === String(l.id) ? ' lot-just-saved' : ''}`}>
            <div className="gh-mob-header">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                  <span className="gh-mob-lot-no">Lot {l.lotNumber ? `#${l.lotNumber}` : <span style={{ fontStyle: 'italic', fontWeight: 500, color: 'var(--text-muted, #94a3b8)' }}>(No Lot)</span>}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                    <LotKindBadge lot={l} onClick={() => openEdit(l)} />
                    {l.isRework && <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', background: 'var(--primary-bg, #fffbeb)', color: 'var(--primary, #b45309)', border: '1px solid var(--border, #fde68a)', borderRadius: 4 }}>Rework</span>}
                    {l.linkedLotId && (
                      <button type="button" onClick={() => openLinkedLot(l.linkedLotId)} style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', background: 'var(--primary-bg, #f8fafc)', color: 'var(--text-secondary, #334155)', border: '1px solid var(--border, #cbd5e1)', borderRadius: 4, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>
                        {l.suitComponent === 'main' ? 'View Dupatta' : 'View Main'}
                      </button>
                    )}
                  </div>
                </div>
                {l.designNo ? <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary, #475569)' }}>Design #{l.designNo}</span> : null}
                <PairNote list={paginatedLots} index={idx} />
              </div>
              <div>
                {lotTableTab === 'completed' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                    <span className="badge-completed">Completed</span>
                    {l.billedInBillNo ? (
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          color: '#2563eb',
                          background: 'rgba(37, 99, 235, 0.1)',
                          border: '1px solid rgba(37, 99, 235, 0.25)',
                          padding: '2px 6px',
                          borderRadius: 4,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        🧾 Bill #{l.billedInBillNo} {l.billedInBookNo ? `(Book ${l.billedInBookNo})` : ''}
                      </span>
                    ) : null}
                    <div style={{ fontSize: 11, color: 'var(--success, #166534)', fontWeight: 600 }}>
                      Completed Date: {formatDisplayDate(l.completionApprovedAt || l.receivedBackDate || l.allotDate)}
                    </div>
                  </div>
                ) : (
                  <LotStatusSelect
                    value={l.status}
                    options={STATUS_OPTIONS}
                    date={getLotStatusDate(l)}
                    disabled={completionPersistingLotId === l.id || inlineSummaryBusy}
                    onChange={(next) => setLotStatus(l, next)}
                    className={`lot-tone-select lot-tone--${lotStatusTone(l.status)}`}
                    style={{
                      fontSize: 12.5,
                      fontWeight: 700,
                      borderRadius: 20,
                      minHeight: 32,
                      height: 'auto',
                      padding: '4px 26px 4px 10px',
                    }}
                  />
                )}
              </div>
            </div>

            <div className="gh-mob-body">
              <div className="gh-mob-chips">
                <span className="fabric-chip">{l.itemType || l.fabric || 'Lawn'}</span>
                <span className="info-chip">Col: {l.colors || 0}</span>
                <span className="info-chip">Pcs: {l.pieces || 0}</span>
              </div>
              {lotTableTab !== 'completed' && <LotAlertTags lot={l} />}

              <div style={{ marginTop: 4 }}>
                <PartyPickerSelect
                  value={l.partyId || ''}
                  fallbackName={l.partyName || ''}
                  onChange={(val) => handlePartyChange(l.id, val)}
                  parties={parties}
                />
              </div>

              <div className="gh-mob-info">
                <div>Workspace: {workspaceDisplayTitleForLot(l, businessOwners)}</div>
                <div>Allot Date: {formatDisplayDate(l.allotDate)}</div>
                {l.description && <div>Note: {l.description}</div>}
                {(() => {
                  const pe = partyEdits[l.id] || {};
                  const hasPv = Boolean(pe.hasPartyVoiceNote || pe.partyVoiceNote);
                  const hasAv = Boolean(pe.hasAdminVoiceNote || pe.adminVoiceNote);
                  const cardAdminText =
                    String(pe.adminNotes || '').trim() === String(l.description || '').trim()
                      ? ''
                      : pe.adminNotes || '';
                  if (!cardAdminText && !pe.notes && !hasPv && !hasAv) return null;
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 6 }}>
                      <NoteReadOnlyBox
                        compact
                        title="Admin"
                        text={cardAdminText}
                        lotId={l.id}
                        voiceSrc={pe.adminVoiceNote || ''}
                        hasVoiceNote={hasAv}
                        duration={pe.adminVoiceNoteDuration || 0}
                        voiceLabel="Admin Voice"
                        roleTone="admin"
                        businessOwnerId={l.businessOwnerId}
                      />
                      <NoteReadOnlyBox
                        compact
                        title="Party"
                        text={pe.notes || ''}
                        lotId={l.id}
                        voiceSrc={pe.partyVoiceNote || ''}
                        hasVoiceNote={hasPv}
                        duration={pe.partyVoiceNoteDuration || 0}
                        voiceLabel="Party Voice"
                        roleTone="party"
                        businessOwnerId={l.businessOwnerId}
                      />
                    </div>
                  );
                })()}
              </div>

              <div className="gh-mob-bill-row">
                <span style={{ fontSize: 13, color: 'var(--text-muted, #64748b)' }}>Bill Amount:</span>
                <strong style={{ fontSize: 15, color: 'var(--primary, #1e40af)' }}>
                  {renderOwnerBillableAmount(l)}
                </strong>
              </div>
            </div>

            <div className="gh-mob-footer">
              <ActionBtn variant="edit" onClick={() => openEdit(l)} />
              <ActionBtn variant="delete" onClick={() => setDeleteTarget(l)} />
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export default React.memo(LotMobileViews);
