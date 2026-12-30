import React from 'react';
import { EmptyState } from '../UI';
import LazyReceiptThumb from '../receipt/LazyReceiptThumb';
import { NoteReadOnlyBox } from '../voice/VoiceNoteControl';
import { getPartyLedgerBillDisplay } from '../../utils/partyBillPrivacy';
import { normalizedBusinessOwnerId } from '../../utils/businessWorkspace';
import { formatDisplayDate } from '../../utils/dateFilters';

import { partyFacingStatusLabel, adminLotNotDispatched } from '../../utils/ledgerStatusHelpers';
import { lotStatusTone, lotKind, isPairedWithPrevious } from '../../utils/lotStatusVisuals';
import { LotKindBadge, LotAlertTags } from '../lots/LotVisuals';

/**
 * PLMobileCards — Renders the card-list view for mobile Party Ledger.
 * Pure render component — all data and callbacks come from props.
 */
function PLMobileCards({
  filtered,
  paginatedLots,
  ledgerPartyEdits,
  isParty,
  isAdmin,
  showPartyNameCol,
  // Helper callbacks from parent
  getDisplayStatus,
  getPartyNameLocal,
  getDisplayCompleteDate,
  getPartyAllotDate,
  showWorkspaceColForLot,
  workspaceNameForLot,
  highlightLotId,
  recentlySavedLotId = null,
  // Action callbacks from parent
  openEdit,
  handleRowStatusChange,
  handleDirectBillUpload,
  setReceiptPreview,
  setRevisionRequest,
  setRevisionReview,
  renderLotPicturesButton,
  // Utils
  getPartyLedgerBillNumeric,
}) {
  return (
    <div className="mobile-only-party-ledger-cards">
      {filtered.length === 0 ? (
        <EmptyState message={isParty ? 'No lots found' : 'No assigned lots found'} />
      ) : (
        paginatedLots.map((l, idx) => {
          const pe = ledgerPartyEdits[l.id] || {};
          const displayStatus = getDisplayStatus(l);
          const partyBillOnly = getPartyLedgerBillDisplay(pe);
          const displayComplete = getDisplayCompleteDate(l, pe);
          const tone = lotStatusTone(displayStatus);
          const pairedMain = isPairedWithPrevious(paginatedLots, idx) ? paginatedLots[idx - 1] : null;

          return (
            <div
              key={`pl-mob-${l.id}`}
              data-pl-lot-id={l.id}
              className={`party-ledger-mobile-card modern-lot-card stagger-item lot-tone-card lot-tone--${tone}${lotKind(l) === 'dupatta' ? ' lot-card--dupatta' : ''}${recentlySavedLotId && String(recentlySavedLotId) === String(l.id) ? ' lot-just-saved' : ''}`}
              style={
                String(highlightLotId) === String(l.id)
                  ? { background: 'var(--warning-bg, #fef3c7)', outline: '2px solid var(--warning, #f59e0b)' }
                  : undefined
              }
            >
              <div className="pl-mob-header">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="pl-mob-lot-no">Lot #{l.lotNo || l.lotNumber}</span>
                    <LotKindBadge lot={l} />
                  </div>
                  {l.designNo ? <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary, #475569)' }}>Design #{l.designNo}</span> : null}
                  {pairedMain && (
                    <span className="lot-pair-note">↳ Lot #{pairedMain.lotNo || pairedMain.lotNumber} ka dupatta</span>
                  )}
                </div>
                <div>
                  <span className={`lot-tone-pill lot-tone--${tone}`}>
                    {displayStatus === 'Completed' ? 'Completed' : partyFacingStatusLabel(displayStatus, isParty)}
                  </span>
                </div>
              </div>

              <div className="pl-mob-body">
                <div className="pl-mob-chips hide-scrollbar" style={{ display: 'flex', flexWrap: 'nowrap', gap: 4, overflow: 'hidden', paddingBottom: 4 }}>
                  <span className="fabric-chip">{l.fabric || l.itemType || 'Lawn'}</span>
                  <span className="info-chip">Col: {l.colors || 0}</span>
                  <span className="info-chip">Pcs: {l.pieces || 0}</span>
                </div>
                <LotAlertTags lot={l} withPartyStatus={displayStatus} partyView={isParty} showMissingParty={false} />

                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="pl-mob-info">
                    {showPartyNameCol && <div>Party: <strong>{getPartyNameLocal(l.partyId, l.partyName)}</strong></div>}
                    {showWorkspaceColForLot(l) && <div>{isParty ? 'Business' : 'Workspace'}: <strong>{workspaceNameForLot(l)}</strong></div>}
                    <div>Allot Date: {getPartyAllotDate(l) ? formatDisplayDate(getPartyAllotDate(l)) : '\u2014'}</div>
                    <div>Complete Date: {displayComplete ? formatDisplayDate(displayComplete) : '\u2014'}</div>
                    {l.description && <div>Note: {l.description}</div>}
                    {(() => {
                      const plAdminText =
                        String(pe.adminNotes || '').trim() === String(l.description || '').trim()
                          ? ''
                          : pe.adminNotes || '';
                      if (!(pe.notes || plAdminText || pe.hasPartyVoiceNote || pe.partyVoiceNote || pe.hasAdminVoiceNote || pe.adminVoiceNote)) {
                        return null;
                      }
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 4 }}>
                          <NoteReadOnlyBox
                            compact
                            title="Party"
                            text={pe.notes || ''}
                            lotId={l.id}
                            voiceSrc={pe.partyVoiceNote || ''}
                            hasVoiceNote={Boolean(pe.hasPartyVoiceNote || pe.partyVoiceNote)}
                            duration={pe.partyVoiceNoteDuration || 0}
                            voiceLabel="Party Voice"
                            roleTone="party"
                            businessOwnerId={normalizedBusinessOwnerId(l.businessOwnerId)}
                            isParty={isParty}
                            locked={
                              isParty &&
                              ['completed', 'received back'].includes(
                                String(l.status || '').toLowerCase().trim()
                              )
                            }
                          />
                          <NoteReadOnlyBox
                            compact
                            title="Admin"
                            text={plAdminText}
                            lotId={l.id}
                            voiceSrc={pe.adminVoiceNote || ''}
                            hasVoiceNote={Boolean(pe.hasAdminVoiceNote || pe.adminVoiceNote)}
                            duration={pe.adminVoiceNoteDuration || 0}
                            voiceLabel="Admin Voice"
                            roleTone="admin"
                            businessOwnerId={normalizedBusinessOwnerId(l.businessOwnerId)}
                            isParty={isParty}
                          />
                        </div>
                      );
                    })()}
                    {l.rejectionNote && displayStatus === 'Rejected' && (
                      <div style={{ color: 'var(--danger, #dc2626)', fontWeight: 600 }}>
                        Rejected: {l.rejectionNote}
                      </div>
                    )}
                  </div>
                  
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <LazyReceiptThumb
                      lotId={l.id}
                      receipt={pe.receipt}
                      hasReceipt={pe.hasReceipt}
                      businessOwnerId={normalizedBusinessOwnerId(l.businessOwnerId)}
                      lotLabel={l.lotNo || l.lotNumber}
                      onOpen={setReceiptPreview}
                      emptyLabel={isAdmin || (isParty && displayStatus !== 'Completed' && displayStatus !== 'Pending') ? 'Add bill' : 'No bill'}
                      onUpload={isAdmin || (isParty && displayStatus !== 'Completed' && displayStatus !== 'Pending') ? (f) => handleDirectBillUpload(l, f) : undefined}
                    />
                    {displayStatus !== 'Pending' && renderLotPicturesButton(l, pe)}
                    {!(displayStatus === 'Completed' && isParty) && !(displayStatus === 'Pending' && isParty) && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ padding: '4px 12px', fontSize: 12, height: 'auto', minHeight: 28, background: 'var(--border, #f1f5f9)' }}
                        onClick={() => openEdit(l, displayStatus)}
                      >
                        Edit
                      </button>
                    )}
                    {displayStatus === 'Completed' && isParty && (
                      (() => {
                        const req = pe.billRevisionRequest;
                        const st = String(req?.status || '').toLowerCase();
                        if (st === 'pending') {
                          return (
                            <span style={{ fontSize: 12, color: 'var(--warning, #92400e)', fontWeight: 600 }}>
                              Change requested
                            </span>
                          );
                        }
                        return (
                          <button
                            onClick={() =>
                              setRevisionRequest({ lot: l, newAmount: String(getPartyLedgerBillNumeric(pe) ?? ''), reason: '' })
                            }
                            style={{ padding: '4px 12px', fontSize: 12, fontWeight: 600, borderRadius: 6, cursor: 'pointer', background: 'var(--primary-bg, #FFF7ED)', color: 'var(--warning, #c2410c)', border: '1px solid var(--warning-bg, #fed7aa)', fontFamily: 'Inter, sans-serif' }}
                          >
                            {st === 'rejected' ? 'Request again' : 'Request bill change'}
                          </button>
                        );
                      })()
                    )}
                    {isAdmin && pe.billRevisionRequest && String(pe.billRevisionRequest.status || '').toLowerCase() === 'pending' && (
                      <button
                        onClick={() => setRevisionReview({ lot: l, updateOwnerBill: true, useCustomOwner: false, customOwnerAmount: '', rejectionNote: '' })}
                        style={{ padding: '4px 12px', fontSize: 12, fontWeight: 700, borderRadius: 6, cursor: 'pointer', background: 'var(--warning, #f59e0b)', color: '#111827', border: 'none', fontFamily: 'Inter, sans-serif' }}
                      >
                        Review request
                      </button>
                    )}
                  </div>
                </div>

                <div className="pl-mob-bill-row">
                  <span style={{ fontSize: 13, color: 'var(--text-muted, #64748b)' }}>{isParty ? 'Your ledger:' : 'Bill Amount:'}</span>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                    <strong style={{ fontSize: 15, color: 'var(--primary, #1e40af)' }}>
                      {partyBillOnly == null ? '\u2014' : `₨${partyBillOnly.toLocaleString()}`}
                    </strong>
                    {pe.billRevisionRequest && String(pe.billRevisionRequest.status || '').toLowerCase() === 'pending' && (
                      <div style={{ fontSize: 11, color: 'var(--warning, #b45309)', marginTop: 2 }}>
                        Change requested: ₨{pe.billRevisionRequest.fromAmount} → ₨{pe.billRevisionRequest.toAmount}
                      </div>
                    )}
                    {pe.billRevisionRequest && String(pe.billRevisionRequest.status || '').toLowerCase() === 'rejected' && (
                      <div style={{ fontSize: 11, color: 'var(--danger, #b91c1c)', marginTop: 2 }}>
                        Change request rejected
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {displayStatus !== 'Completed' && displayStatus !== 'Pending review' && !(displayStatus === 'Pending' && isParty) && (
                <div className="pl-mob-footer" style={{ justifyContent: 'flex-end' }}>
                  <select
                    className={`form-select lot-tone-select lot-tone--${tone}`}
                    style={{ padding: '6px 10px', borderRadius: 6, width: '100%', maxWidth: '100%', textAlign: 'center' }}
                    value={displayStatus === 'Rejected' ? 'Rejected' : displayStatus}
                    onChange={(e) => handleRowStatusChange(l, e.target.value)}
                  >
                    {displayStatus === 'Rejected' && (
                      <option value="Rejected" disabled style={{ fontWeight: 600, color: 'var(--danger, #b91c1c)' }}>
                        {partyFacingStatusLabel('Rejected', isParty)}
                      </option>
                    )}
                    {!(isParty && displayStatus === 'In Progress') && (
                      <option value="Pending">{partyFacingStatusLabel('Pending', isParty)}</option>
                    )}
                    {isParty && adminLotNotDispatched(l) && displayStatus === 'In Progress' ? (
                      <option value="In Progress">{partyFacingStatusLabel('In Progress', isParty)}</option>
                    ) : null}
                    {!(isParty && adminLotNotDispatched(l)) ? (
                      <option value="In Progress">{partyFacingStatusLabel('In Progress', isParty)}</option>
                    ) : null}
                    <option value="Completed">{isParty ? 'Submit for review' : 'Completed'}</option>
                  </select>
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

export default React.memo(PLMobileCards);
