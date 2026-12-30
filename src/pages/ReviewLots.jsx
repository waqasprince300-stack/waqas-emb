import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import LazyReceiptThumb from '../components/receipt/LazyReceiptThumb';
import { NoteReadOnlyBox, VoiceNotePlayerPill } from '../components/voice/VoiceNoteControl';
import Swal from 'sweetalert2';
import { useApp } from '../context/AppContext';
import { Modal, FormGroup, EmptyState, SearchBar, PaginationFooter } from '../components/UI';
import Loader from '../components/Loader';
import LoaderDashboard from '../components/LoaderDashboard';
import {
  comparePartyLedgerLots,
  formatDisplayDateTime,
  parseDateValue,
} from '../utils/dateFilters';
import { getAdminLedgerOrBusinessBill } from '../utils/partyBillPrivacy';

import {
  paymentMatchesLot,
  ownerSettledAmountForLot,
} from '../utils/lotKeyHelpers';
import useDebounce from '../hooks/useDebounce';
import useIsMobile from '../hooks/useIsMobile';
import { LotKindBadge, LotAlertTags } from '../components/lots/LotVisuals';
import { lotStatusTone, adminStatusShortLabel, pairLinkedLots, isPairedWithPrevious } from '../utils/lotStatusVisuals';
import { triggerPaymentCelebration } from '../utils/paymentFeedback';

function hasOwnerReceivedForLot(lot, payments) {
  if (!lot) return false;
  if (lot.ownerBillId || lot.billedInBillNo) return true;
  if (!Array.isArray(payments)) return false;
  return payments.some(
    (p) =>
      String(p.party || '').trim().toLowerCase() === 'owner' &&
      paymentMatchesLot(p, lot)
  );
}

function pendingRevisionIsReal(pe) {
  const pr = pe?.pendingRevision;
  if (!pr) return false;
  return Number(pr.fromAmount) !== Number(pr.toAmount);
}

/** Party submit moment for Review Lots (date + time). */
function formatReviewSubmittedAt(lot, pe) {
  const raw = lot?.pendingReviewSubmittedAt || pe?.updatedAt || lot?.updatedAt || '';
  if (!raw) return null;
  const label = formatDisplayDateTime(raw, '');
  return label || null;
}

/**
 * Only treat explicit stale-status/conflict responses from the server as "Lot already updated"
 * so genuine server/validation errors surface clearly instead of falsely claiming the lot changed.
 */
function isStaleLotApprovalError(e) {
  const status = Number(e?.status);
  if (status === 409) return true;
  if (status !== 400) return false;
  if (e?.body?.code === 'NOT_AWAITING_APPROVAL') return true;
  const msg = String(e?.message || e || '').toLowerCase();
  return (
    msg.includes('not awaiting approval') ||
    msg.includes('already approved') ||
    msg.includes('already rejected') ||
    msg.includes('already updated')
  );
}

export default function ReviewLots() {
  const isMobile = useIsMobile();
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinkAppliedRef = useRef('');
  const [highlightLotId, setHighlightLotId] = useState(null);
  const {
    reportingLots,
    reportingPartyEdits,
    reportingPayments,
    parties,
    businessOwners,
    approveLotCompletion,
    rejectLotCompletion,
    refreshData,
    initialDataLoading,
  } = useApp();

  const PAGE_SIZE = 15;
  const [search, setSearch] = useState('');
  const [searchField, setSearchField] = useState('all');
  const [quickFilter, setQuickFilter] = useState('all');
  const [page, setPage] = useState(1);
  const listTopRef = useRef(null);
  const [busyId, setBusyId] = useState(null);
  const [rejectModal, setRejectModal] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [receiptPreview, setReceiptPreview] = useState(null);

  const businessNameById = useMemo(() => {
    const map = new Map();
    for (const b of businessOwners) {
      const bid = String(b?.id ?? b?._id ?? '').trim();
      if (bid && !map.has(bid)) map.set(bid, b.name);
    }
    return map;
  }, [businessOwners]);

  const businessName = useCallback(
    (bizId) => {
      const key = String(bizId || '').trim();
      return (key && businessNameById.get(key)) || '—';
    },
    [businessNameById]
  );

  const partyNameById = useMemo(() => {
    const map = new Map();
    for (const p of parties) {
      const pid = String(p?.id ?? p?._id ?? '').trim();
      if (pid && !map.has(pid)) map.set(pid, p.name);
    }
    return map;
  }, [parties]);

  const partyName = useCallback(
    (pid, fallback) => {
      const key = String(pid || '').trim();
      return (key && partyNameById.get(key)) || fallback || '—';
    },
    [partyNameById]
  );

  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, searchField, quickFilter]);

  const basePendingLots = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const list = reportingLots.filter((l) => {
      if (
        String(l.status || '')
          .toLowerCase()
          .trim() !== 'pending approval'
      )
        return false;
      if (!q) return true;
      const lotNo = String(l.lotNo || l.lotNumber || '').toLowerCase();
      const designNo = String(l.designNo || '').toLowerCase();
      const party = String(l.partyName || partyNameById.get(String(l.partyId || '').trim()) || '').toLowerCase();

      let matchQ = true;
      if (searchField === 'all') {
        const label = `${lotNo} ${designNo} ${party}`.toLowerCase();
        matchQ = label.includes(q);
      } else if (searchField === 'lotNo') {
        matchQ = lotNo.includes(q);
      } else if (searchField === 'designNo') {
        matchQ = designNo.includes(q);
      } else if (searchField === 'party') {
        matchQ = party.includes(q);
      }
      return matchQ;
    });
    return [...list].sort((a, b) => {
      const subA = parseDateValue(a?.pendingReviewSubmittedAt)?.getTime() || 0;
      const subB = parseDateValue(b?.pendingReviewSubmittedAt)?.getTime() || 0;
      if (subB !== subA) return subB - subA;
      return comparePartyLedgerLots(a, b, reportingPartyEdits);
    });
  }, [reportingLots, reportingPartyEdits, debouncedSearch, searchField, partyNameById]);

  const pendingLots = useMemo(() => {
    let list = basePendingLots;
    if (quickFilter === 'dupatta') {
      list = list.filter((l) => l.suitComponent === 'dupatta');
    } else if (quickFilter === 'main') {
      list = list.filter((l) => l.suitComponent !== 'dupatta');
    } else if (quickFilter === 'revision') {
      list = list.filter((l) => pendingRevisionIsReal(reportingPartyEdits[l.id]));
    }
    return pairLinkedLots(list);
  }, [basePendingLots, quickFilter, reportingPartyEdits]);

  const totalPages = Math.max(1, Math.ceil(pendingLots.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const paginatedPendingLots = useMemo(
    () => pendingLots.slice(pageStart, pageStart + PAGE_SIZE),
    [pendingLots, pageStart]
  );

  /** Deep link: /review-lots?lotId=… → focus that pending lot. */
  const deepLinkScrollTimerRef = useRef(null);
  const busyActionRef = useRef(false);
  const [busyMode, setBusyMode] = useState('');

  useEffect(() => {
    return () => {
      if (deepLinkScrollTimerRef.current) {
        clearTimeout(deepLinkScrollTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!highlightLotId) return undefined;
    const clearHl = setTimeout(() => setHighlightLotId(null), 8000);
    return () => clearTimeout(clearHl);
  }, [highlightLotId]);

  useEffect(() => {
    const lotId = String(searchParams.get('lotId') || '').trim();
    if (!lotId || initialDataLoading) return;
    if (deepLinkAppliedRef.current === lotId) return;

    const idx = pendingLots.findIndex((l) => String(l.id) === lotId);
    if (idx === -1) return;

    deepLinkAppliedRef.current = lotId;
    setPage(Math.floor(idx / PAGE_SIZE) + 1);
    setHighlightLotId(lotId);

    const next = new URLSearchParams(searchParams);
    next.delete('lotId');
    setSearchParams(next, { replace: true });

    if (deepLinkScrollTimerRef.current) {
      clearTimeout(deepLinkScrollTimerRef.current);
    }
    deepLinkScrollTimerRef.current = setTimeout(() => {
      deepLinkScrollTimerRef.current = null;
      const rowEl = document.getElementById(`rl-lot-row-${lotId}`);
      const cardEl = document.getElementById(`rl-lot-card-${lotId}`);
      const el =
        rowEl && rowEl.offsetParent !== null
          ? rowEl
          : cardEl && cardEl.offsetParent !== null
            ? cardEl
            : rowEl || cardEl;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        const scroller = el.closest('.table-scroll');
        if (scroller) scroller.scrollLeft = 0;
      }
    }, 250);
  }, [searchParams, setSearchParams, pendingLots, initialDataLoading]);

  const peBill = (lotId, lot) => {
    const pe = reportingPartyEdits[lotId] || {};
    return getAdminLedgerOrBusinessBill(lot, pe);
  };

  const handleApprove = async (lot) => {
    if (busyActionRef.current) return;
    const pe = reportingPartyEdits[lot.id] || {};
    const ownerSettledForLot = hasOwnerReceivedForLot(lot, reportingPayments);

    if (ownerSettledForLot) {
      // Simplified workflow for already billed lots
      const ok = await Swal.fire({
        title: 'Already billed to owner',
        text: `This lot's bill has already been billed to the owner. Do you want to add any difference in the owner bill amount now?`,
        icon: 'question',
        showCancelButton: true,
        showDenyButton: true,
        confirmButtonText: 'Yes (Add Difference)',
        denyButtonText: 'No (Keep Same)',
        cancelButtonText: 'Cancel',
      });
      
      if (ok.isDismissed) return; // Cancelled
      
      let finalOwnerBillAmount = undefined;
      let skipBillable = false;

      if (ok.isDenied) {
        // No (Keep Same) -> Skip billable, go straight to completed
        skipBillable = true;
      } else if (ok.isConfirmed) {
        // Yes (Add Difference) -> Ask for the new total bill amount
        const partyBillNow = peBill(lot.id, lot);
        const oldOwnerBill = Number(pe.amountChangeNote?.ghausiaAmount || lot.billAmount || 0);
        const { value: customAmount } = await Swal.fire({
          title: 'Enter new Owner Bill Amount',
          input: 'number',
          inputValue: partyBillNow,
          html: `<div style="font-size: 14px; margin-bottom: 6px;">Previous Owner Bill: <strong>₨${oldOwnerBill.toLocaleString()}</strong></div><div style="font-size: 13px; color: var(--text-muted);">The difference will be calculated automatically in the Billable list.</div>`,
          showCancelButton: true,
          inputValidator: (value) => {
            if (!value || Number(value) < 0) {
              return 'Enter a valid positive number';
            }
          }
        });
        
        if (customAmount == null || String(customAmount).trim() === '') return; // Cancelled second popup
        finalOwnerBillAmount = Number(customAmount);
        const primaryOwnerId = String(businessOwners?.[0]?.id ?? businessOwners?.[0]?._id ?? '');
        const alreadySettled = ownerSettledAmountForLot(lot, reportingPayments, primaryOwnerId);
        if (finalOwnerBillAmount < alreadySettled) {
          const confirmLower = await Swal.fire({
            icon: 'warning',
            title: 'Reduced below settled amount',
            html: `<div style="font-size:13.5px;line-height:1.5;">You entered <strong>₨${finalOwnerBillAmount.toLocaleString()}</strong>, which is <strong>₨${(alreadySettled - finalOwnerBillAmount).toLocaleString()} less</strong> than what was already billed to Owner (<strong>₨${alreadySettled.toLocaleString()}</strong>). Unpaid billable will show ₨0 — record a Katoti/credit in Owner Bills if reducing an already finalized bill. Continue?</div>`,
            showCancelButton: true,
            confirmButtonText: 'Continue',
            cancelButtonText: 'Cancel',
          });
          if (!confirmLower.isConfirmed) return;
        }
        skipBillable = false; // Go to billable to settle difference
      }

      if (busyActionRef.current) return;
      busyActionRef.current = true;
      setBusyId(lot.id);
      setBusyMode('approve');
      try {
        await approveLotCompletion(lot.id, {
          businessOwnerId: lot.businessOwnerId,
          ...(finalOwnerBillAmount !== undefined ? { ownerBillingChoice: 'custom_ghausia', ownerBillAmount: finalOwnerBillAmount } : {}),
          skipBillable,
        });
        triggerPaymentCelebration({
          title: `Lot #${lot.lotNo || lot.lotNumber || '—'} Approved`,
          subtitle: skipBillable ? 'Marked completed' : 'Moved to Billable Lots',
          playSound: false,
        });
      } catch (e) {
        if (isStaleLotApprovalError(e)) {
          refreshData?.({ force: true });
          Swal.fire({ icon: 'info', title: 'Lot already updated', text: 'This lot is no longer awaiting approval.' });
        } else {
          Swal.fire({ icon: 'error', title: 'Could not approve', text: String(e?.message || e || '') });
        }
      } finally {
        busyActionRef.current = false;
        setBusyId(null);
        setBusyMode('');
      }
      return;
    }

    // Normal workflow for lots NOT billed to owner yet
    let normalBillingBody = {};
    if (pendingRevisionIsReal(pe)) {
      const partyBillNow = Number(pe?.partyBillAmount ?? peBill(lot.id, lot));
      const curOwnerBill = Number(lot.billAmount || 0);
      const revRes = await Swal.fire({
        title: 'Party updated the bill amount',
        icon: 'question',
        html: `<div style="font-size:13.5px;line-height:1.55;text-align:left;">
          <div><strong>Current Owner Bill:</strong> ₨${curOwnerBill.toLocaleString()}</div>
          <div><strong>Party Requested Amount:</strong> ₨${partyBillNow.toLocaleString()}</div>
          <div style="margin-top:8px;color:var(--text-secondary);">Do you want to update the Owner Business Bill to match before moving this lot to Billable?</div>
        </div>`,
        showCancelButton: true,
        showDenyButton: true,
        confirmButtonText: `Update Owner Bill (₨${partyBillNow.toLocaleString()})`,
        denyButtonText: `Keep ₨${curOwnerBill.toLocaleString()}`,
        cancelButtonText: 'Cancel',
      });
      if (revRes.isDismissed) return;
      if (revRes.isConfirmed) {
        normalBillingBody = { ownerBillingChoice: 'sync_party' };
      }
    } else {
      const ok = await Swal.fire({
        title: 'Approve completion?',
        text: `${lot.lotNo || lot.lotNumber} will become billable to owner (received back).`,
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Approve',
        cancelButtonText: 'Cancel',
      });
      if (!ok.isConfirmed) return;
    }

    if (busyActionRef.current) return;
    busyActionRef.current = true;
    setBusyId(lot.id);
    setBusyMode('approve');
    try {
      await approveLotCompletion(lot.id, {
        businessOwnerId: lot.businessOwnerId,
        ...normalBillingBody,
      });
      triggerPaymentCelebration({
        title: `Lot #${lot.lotNo || lot.lotNumber || '—'} Approved`,
        subtitle: 'Moved to Billable Lots',
        playSound: false,
      });
    } catch (e) {
      if (isStaleLotApprovalError(e)) {
        refreshData?.({ force: true });
        Swal.fire({
          icon: 'info',
          title: 'Lot already updated',
          text: 'This lot is no longer awaiting approval (it was already approved, rejected, or changed). The list has been refreshed.',
        });
      } else {
        Swal.fire({
          icon: 'error',
          title: 'Could not approve',
          text: String(e?.message || e || ''),
        });
      }
    } finally {
      busyActionRef.current = false;
      setBusyId(null);
      setBusyMode('');
    }
  };

  const openReject = (lot) => {
    setRejectReason('');
    setRejectModal(lot);
  };

  const submitReject = async () => {
    if (!rejectModal || busyActionRef.current) return;
    const note = String(rejectReason || '').trim();
    if (!note) {
      Swal.fire({ icon: 'warning', title: 'Enter a rejection message' });
      return;
    }
    busyActionRef.current = true;
    const rejectedLotLabel = rejectModal.lotNo || rejectModal.lotNumber || '—';
    setBusyId(rejectModal.id);
    setBusyMode('reject');
    try {
      await rejectLotCompletion(rejectModal.id, note, {
        businessOwnerId: rejectModal.businessOwnerId,
      });
      setRejectModal(null);
      setRejectReason('');
      triggerPaymentCelebration({
        title: `Lot #${rejectedLotLabel} Rejected`,
        subtitle: 'Sent back to party with note',
        playSound: false,
        tone: 'amber',
      });
    } catch (e) {
      if (isStaleLotApprovalError(e)) {
        setRejectModal(null);
        setRejectReason('');
        refreshData?.({ force: true });
        Swal.fire({
          icon: 'info',
          title: 'Lot already updated',
          text: 'This lot is no longer awaiting approval (it was already approved, rejected, or changed). The list has been refreshed.',
        });
      } else {
        Swal.fire({
          icon: 'error',
          title: 'Could not reject',
          text: String(e?.message || e || ''),
        });
      }
    } finally {
      busyActionRef.current = false;
      setBusyId(null);
      setBusyMode('');
    }
  };

  if (initialDataLoading) {
    return (
      <div
        style={{
          textAlign: 'center',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: '100vh',
        }}
      >
        <LoaderDashboard height={30} width={30} />
      </div>
    );
  }

  return (
    <div>
      <div className="page-header rl-page-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className="page-title">Review lots</div>
            <span className="lot-tone-pill lot-tone--review">{basePendingLots.length} waiting</span>
          </div>
          <div className="page-subtitle">
            Party-submitted completions wait here. Approve to make lots billable to owner, or reject
            with a note the party will see.
          </div>
        </div>
      </div>

      <div ref={listTopRef} className="rl-filter-bar">
        <div className="toolbar pl-toolbar rl-toolbar-search">
          <SearchBar 
            value={search} 
            onChange={setSearch} 
            placeholder="Search..." 
            searchField={searchField}
            onSearchFieldChange={setSearchField}
            resultCount={pendingLots.length}
            searchOptions={[
              { label: 'All', value: 'all' },
              { label: 'Lot', value: 'lotNo' },
              { label: 'Design', value: 'designNo' },
              { label: 'Party', value: 'party' },
            ]}
          />
        </div>

        <div className="lot-status-chips hide-scrollbar rl-filter-chips" role="toolbar" aria-label="Quick filter review lots">
        {[
          { value: 'all', label: 'All Review', count: basePendingLots.length, tone: 'review' },
          { value: 'main', label: 'Main / Single', count: basePendingLots.filter((x) => x.suitComponent !== 'dupatta').length, tone: 'all' },
          { value: 'dupatta', label: 'Dupatta', count: basePendingLots.filter((x) => x.suitComponent === 'dupatta').length, tone: 'all' },
          { value: 'revision', label: 'Bill Revised', count: basePendingLots.filter((x) => pendingRevisionIsReal(reportingPartyEdits[x.id])).length, tone: 'pending' },
        ].map((chip) => {
          const active = quickFilter === chip.value;
          return (
            <button
              key={chip.value}
              type="button"
              aria-pressed={active}
              className={`lot-status-chip lot-tone--${chip.tone}${active ? ' is-active' : ''}${!active && chip.count === 0 ? ' is-empty' : ''}`}
              onClick={() => setQuickFilter(active && chip.value !== 'all' ? 'all' : chip.value)}
            >
              <span className="lot-status-chip-dot" aria-hidden="true" />
              <span>{chip.label}</span>
              <span className="lot-status-chip-count">{chip.count}</span>
            </button>
          );
        })}
      </div>
      </div>

      {!isMobile ? (
      <div className="table-wrapper desktop-only-table">
        <div className="table-scroll">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Lot</th>
                <th>Design</th>
                <th>Color</th>
                <th>Pieces</th>
                <th>Party</th>
                <th>Collection</th>
                <th>Submitted</th>
                <th style={{ textAlign: 'right' }}>Amount (₨)</th>
                <th>Receipt</th>
                <th>Notes</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedPendingLots.length === 0 ? (
                <tr>
                  <td colSpan={11}>
                    <EmptyState message="No lots are waiting for review" />
                  </td>
                </tr>
              ) : (
                paginatedPendingLots.map((l, idx) => {
                  const pe = reportingPartyEdits[l.id] || {};
                  const submittedLabel = formatReviewSubmittedAt(l, pe);
                  const pairedChild = isPairedWithPrevious(paginatedPendingLots, idx);
                  const tone = lotStatusTone(l.status);
                  return (
                    <tr
                      key={l.id}
                      id={`rl-lot-row-${l.id}`}
                      className={`lot-tone-row lot-tone--${tone}${l.suitComponent === 'dupatta' ? ' lot-row-dupatta' : ''}${pairedChild ? ' lot-row-pair-child' : ''}${busyId === l.id ? ` rl-lot-processing rl-lot-processing--${busyMode || 'approve'}` : ''}`}
                      style={
                        String(highlightLotId) === String(l.id)
                          ? { background: 'var(--warning-bg, #fef3c7)', boxShadow: 'inset 0 0 0 2px var(--warning, #f59e0b)' }
                          : undefined
                      }
                    >
                      <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span>{l.lotNo || l.lotNumber}</span>
                          <LotKindBadge lot={l} compact />
                          <span className={`lot-tone-pill lot-tone--${tone}`}>
                            {adminStatusShortLabel(l.status)}
                          </span>
                        </div>
                        {pairedChild && <div className="lot-pair-note">↳ Linked to Main Lot</div>}
                        <LotAlertTags lot={l} showMissingParty={false} />
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{l.designNo}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{l.colors || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{l.pieces || l.quantity || '—'}</td>
                      <td>{partyName(l.partyId, l.partyName)}</td>
                      <td style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                        {businessName(l.businessOwnerId)}
                      </td>
                      <td
                        style={{
                          fontSize: 12.5,
                          color: 'var(--text-secondary)',
                          whiteSpace: 'nowrap',
                        }}
                        title="When the party submitted this lot for review"
                      >
                        {submittedLabel || '—'}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>
                        ₨{peBill(l.id, l).toLocaleString()}
                      </td>
                      <td>
                        <LazyReceiptThumb
                          lotId={l.id}
                          receipt={pe.receipt}
                          hasReceipt={pe.hasReceipt}
                          businessOwnerId={l.businessOwnerId}
                          lotLabel={l.lotNo || l.lotNumber}
                          onOpen={setReceiptPreview}
                          emptyLabel="—"
                        />
                      </td>
                      <td style={{ fontSize: 12, maxWidth: 240 }}>
                        <div>{pe.notes || (pe.adminNotes || pe.hasPartyVoiceNote || pe.partyVoiceNote || pe.hasAdminVoiceNote || pe.adminVoiceNote ? '' : '—')}</div>
                        {pe.adminNotes && (
                          <div style={{ fontSize: 11.5, color: 'var(--primary, #1e40af)', marginTop: pe.notes ? 4 : 0 }}>
                            <strong>Admin:</strong> {pe.adminNotes}
                          </div>
                        )}
                        {(pe.hasPartyVoiceNote || pe.partyVoiceNote || pe.hasAdminVoiceNote || pe.adminVoiceNote) && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                            <VoiceNotePlayerPill
                              compact
                              lotId={l.id}
                              src={pe.partyVoiceNote || ''}
                              hasVoiceNote={Boolean(pe.hasPartyVoiceNote || pe.partyVoiceNote)}
                              duration={pe.partyVoiceNoteDuration || 0}
                              label="Party Voice"
                              roleTone="party"
                              businessOwnerId={l.businessOwnerId}
                            />
                            <VoiceNotePlayerPill
                              compact
                              lotId={l.id}
                              src={pe.adminVoiceNote || ''}
                              hasVoiceNote={Boolean(pe.hasAdminVoiceNote || pe.adminVoiceNote)}
                              duration={pe.adminVoiceNoteDuration || 0}
                              label="Admin Voice"
                              roleTone="admin"
                              businessOwnerId={l.businessOwnerId}
                            />
                          </div>
                        )}
                        {pendingRevisionIsReal(pe) ? (
                          <div
                            style={{
                              fontSize: 11,
                              color: 'var(--warning, #92400e)',
                              marginTop: 6,
                              lineHeight: 1.35,
                            }}
                          >
                            Party revised bill: ₨
                            {Number(pe.pendingRevision.fromAmount).toLocaleString()} → ₨
                            {Number(pe.pendingRevision.toAmount).toLocaleString()}
                            {hasOwnerReceivedForLot(l, reportingPayments) ? (
                              <span> · Owner payment exists for this lot</span>
                            ) : null}
                          </div>
                        ) : hasOwnerReceivedForLot(l, reportingPayments) ? (
                          <div style={{ fontSize: 11, color: 'var(--primary-light, #0369a1)', marginTop: 6 }}>
                            Owner payment is linked to this lot — choose how Owner bill should
                            follow.
                          </div>
                        ) : null}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ color: 'var(--danger, #b91c1c)', borderColor: 'var(--danger-bg, #fecaca)', marginRight: 6 }}
                          disabled={busyId === l.id}
                          onClick={() => openReject(l)}
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          disabled={busyId === l.id}
                          onClick={() => handleApprove(l)}
                        >
                          {busyId === l.id ? (
                            <>
                              <Loader /> …
                            </>
                          ) : (
                            'Approve'
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      ) : (
      <div className="mobile-only-review-cards">
        {paginatedPendingLots.length === 0 ? (
          <EmptyState message="No lots are waiting for review" />
        ) : (
          paginatedPendingLots.map((l, idx) => {
            const pe = reportingPartyEdits[l.id] || {};
            const submittedLabel = formatReviewSubmittedAt(l, pe);
            const pairedChild = isPairedWithPrevious(paginatedPendingLots, idx);
            const tone = lotStatusTone(l.status);
            return (
              <div key={l.id} id={`rl-lot-card-${l.id}`} className={`review-mobile-card modern-lot-card lot-tone-card lot-tone--${tone}${l.suitComponent === 'dupatta' ? ' lot-card--dupatta' : ''}${pairedChild ? ' lot-row-pair-child' : ''}${busyId === l.id ? ` rl-lot-processing rl-lot-processing--${busyMode || 'approve'}` : ''} animate-fade-in`} style={String(highlightLotId) === String(l.id) ? { outline: '2px solid var(--warning, #f59e0b)' } : undefined}>
                <div className="rl-mob-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                    <div className="rl-mob-lot-no">{l.lotNo || l.lotNumber}</div>
                    <LotKindBadge lot={l} compact />
                    <span className={`lot-tone-pill lot-tone--${tone}`}>
                      {adminStatusShortLabel(l.status)}
                    </span>
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--danger, #dc2626)', whiteSpace: 'nowrap' }}>
                    ₨{peBill(l.id, l).toLocaleString()}
                  </div>
                </div>
                <div className="pmc-body rl-mob-body" style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {pairedChild && <div className="lot-pair-note">↳ Linked to Main Lot</div>}
                  <div className="pl-mob-meta-line" style={{ fontSize: 12.5 }}>
                    <span className="meta-fabric">{l.designNo || '—'}</span>
                    {' · '}
                    <span>{l.colors || '—'} col</span>
                    {' · '}
                    <strong>{l.pieces || l.quantity || '—'} pcs</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Party:</span>
                    <span style={{ fontWeight: 600, textAlign: 'right' }}>{partyName(l.partyId, l.partyName)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5 }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Collection:</span>
                    <span style={{ fontWeight: 600, textAlign: 'right' }}>{businessName(l.businessOwnerId)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {submittedLabel || '—'}
                    </span>
                    <LazyReceiptThumb
                      lotId={l.id}
                      receipt={pe.receipt}
                      hasReceipt={pe.hasReceipt}
                      businessOwnerId={l.businessOwnerId}
                      lotLabel={l.lotNo || l.lotNumber}
                      onOpen={setReceiptPreview}
                      emptyLabel="No receipt"
                    />
                  </div>
                  {(pe.notes ||
                    pe.adminNotes ||
                    pe.hasPartyVoiceNote ||
                    pe.partyVoiceNote ||
                    pe.hasAdminVoiceNote ||
                    pe.adminVoiceNote ||
                    pendingRevisionIsReal(pe) ||
                    hasOwnerReceivedForLot(l, reportingPayments)) && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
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
                        businessOwnerId={l.businessOwnerId}
                      />
                      <NoteReadOnlyBox
                        compact
                        title="Admin"
                        text={pe.adminNotes || ''}
                        lotId={l.id}
                        voiceSrc={pe.adminVoiceNote || ''}
                        hasVoiceNote={Boolean(pe.hasAdminVoiceNote || pe.adminVoiceNote)}
                        duration={pe.adminVoiceNoteDuration || 0}
                        voiceLabel="Admin Voice"
                        roleTone="admin"
                        businessOwnerId={l.businessOwnerId}
                      />
                      {pendingRevisionIsReal(pe) ? (
                        <div style={{ fontSize: 11.5, color: 'var(--warning, #92400e)', lineHeight: 1.4, padding: '4px 8px', background: 'var(--warning-bg, #fef3c7)', borderRadius: 6 }}>
                          Party revised bill: ₨
                          {Number(pe.pendingRevision.fromAmount).toLocaleString()} → ₨
                          {Number(pe.pendingRevision.toAmount).toLocaleString()}
                          {hasOwnerReceivedForLot(l, reportingPayments) ? (
                            <span style={{ display: 'block', marginTop: 2 }}>· Owner payment exists</span>
                          ) : null}
                        </div>
                      ) : hasOwnerReceivedForLot(l, reportingPayments) ? (
                        <div style={{ fontSize: 11.5, color: 'var(--primary-light, #0369a1)' }}>
                          Owner payment is linked to this lot.
                        </div>
                      ) : null}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ flex: 1, padding: '8px 10px', fontSize: 13.5, color: 'var(--danger, #b91c1c)', borderColor: 'var(--danger-bg, #fecaca)' }}
                      disabled={busyId === l.id}
                      onClick={() => openReject(l)}
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      className="btn btn-success"
                      style={{ flex: 1, padding: '8px 10px', fontSize: 13.5 }}
                      disabled={busyId === l.id}
                      onClick={() => handleApprove(l)}
                    >
                      {busyId === l.id ? <><Loader /> …</> : 'Approve'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
      )}

      {pendingLots.length > PAGE_SIZE && (
        <PaginationFooter
          currentPage={safePage}
          totalPages={totalPages}
          totalItems={pendingLots.length}
          pageStart={pageStart}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          scrollTargetRef={listTopRef}
        />
      )}

      {rejectModal && (
        <Modal
          title={`Reject completion — ${rejectModal.lotNo || rejectModal.lotNumber}`}
          onClose={() => !busyId && setRejectModal(null)}
          onFormSubmit={() => {
            void submitReject();
          }}
          footer={
            <>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busyId}
                onClick={() => setRejectModal(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-danger"
                disabled={busyId}
              >
                {busyId ? (
                  <>
                    <Loader /> Rejecting…
                  </>
                ) : (
                  'Reject lot'
                )}
              </button>
            </>
          }
        >
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 14 }}>
            The party will see this message on their ledger when the lot is rejected. They should
            return the lot to <strong>In progress</strong> before resubmitting.
          </p>
          <FormGroup label="Rejection description *">
            <textarea
              className="form-textarea"
              rows={4}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Explain what needs to be fixed or corrected…"
              style={{ resize: 'vertical' }}
            />
          </FormGroup>
        </Modal>
      )}

      {receiptPreview?.kind === 'image' && (
        <Modal
          title={`Receipt — ${receiptPreview.title || ''}`}
          onClose={() => setReceiptPreview(null)}
          footer={
            <button type="button" className="btn btn-ghost" onClick={() => setReceiptPreview(null)}>
              Close
            </button>
          }
        >
          <img
            src={receiptPreview.src}
            alt="Receipt"
            decoding="async"
            style={{
              maxWidth: '100%',
              maxHeight: '78vh',
              width: 'auto',
              height: 'auto',
              objectFit: 'contain',
              display: 'block',
              margin: '0 auto',
              borderRadius: 8,
              background: 'var(--primary-bg, #f3f4f6)',
            }}
          />
        </Modal>
      )}
      {receiptPreview?.kind === 'pdf' && (
        <Modal
          title={`Receipt — ${receiptPreview.title || ''}`}
          onClose={() => setReceiptPreview(null)}
          footer={
            <button type="button" className="btn btn-ghost" onClick={() => setReceiptPreview(null)}>
              Close
            </button>
          }
        >
          <iframe
            src={receiptPreview.src}
            title="PDF"
            style={{
              width: '100%',
              height: '70vh',
              border: '1px solid var(--border)',
              borderRadius: 8,
            }}
          />
        </Modal>
      )}
      {receiptPreview?.kind === 'url' && (
        <Modal
          title={`Receipt — ${receiptPreview.title || ''}`}
          onClose={() => setReceiptPreview(null)}
          footer={
            <>
              <a
                className="btn btn-primary"
                href={receiptPreview.src}
                target="_blank"
                rel="noreferrer"
              >
                Open
              </a>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setReceiptPreview(null)}
              >
                Close
              </button>
            </>
          }
        >
          <p style={{ fontSize: 14 }}>{receiptPreview.src}</p>
        </Modal>
      )}
      {receiptPreview?.kind === 'filename' && (
        <Modal
          title={`Receipt — ${receiptPreview.title || ''}`}
          onClose={() => setReceiptPreview(null)}
          footer={
            <button type="button" className="btn btn-ghost" onClick={() => setReceiptPreview(null)}>
              Close
            </button>
          }
        >
          <p>{receiptPreview.name}</p>
        </Modal>
      )}
    </div>
  );
}
