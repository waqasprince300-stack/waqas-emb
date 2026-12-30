import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
/* eslint-disable react-hooks/exhaustive-deps */
import { useSearchParams } from 'react-router-dom';
import Swal from 'sweetalert2';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { PaginationFooter } from '../components/UI';
import LoaderDashboard from '../components/LoaderDashboard';
import apiService from '../services/api';
import {
  isWithinDateRange,
  getPartyLedgerLotDate,
  comparePartyLedgerLots,
  toLocalYmd,
} from '../utils/dateFilters';
import { getPartyLedgerBillDisplay, getPartyLedgerBillNumeric, getAdminLedgerOrBusinessBill } from '../utils/partyBillPrivacy';
import { workspaceDisplayTitleForLot, normalizedBusinessOwnerId } from '../utils/businessWorkspace';
import { lotLinkValueFromLot, paymentMatchesLot } from '../utils/lotKeyHelpers';
import {
  countPendingBillRevisionRequests,
  hasPendingBillRevisionRequest,
  partyEditForLot,
} from '../utils/partyLedgerNotifications';
import { exportPartyLedgerCsv } from '../utils/csvExport';

// Sub-components
import PLSummaryCards from '../components/partyLedger/PLSummaryCards';
import PLToolbar from '../components/partyLedger/PLToolbar';
import PLDesktopTable from '../components/partyLedger/PLDesktopTable';
import PLMobileTiles from '../components/partyLedger/PLMobileTiles';
import PLMobileCards from '../components/partyLedger/PLMobileCards';
import PLEditModal from '../components/partyLedger/PLEditModal';
import PLPicturesModal from '../components/partyLedger/PLPicturesModal';
import PLReceiptPreviewModal from '../components/partyLedger/PLReceiptPreviewModal';
import PLRevisionRequestModal from '../components/partyLedger/PLRevisionRequestModal';
import PLRevisionReviewModal from '../components/partyLedger/PLRevisionReviewModal';
import { adminLotNotDispatched, partyFacingStatusLabel } from '../utils/ledgerStatusHelpers';
import { pairLinkedLots } from '../utils/lotStatusVisuals';
import useDebounce from '../hooks/useDebounce';
import useIsMobile from '../hooks/useIsMobile';
import { fileToFinalizedImage, finalizeStoredImage } from '../utils/imageCompress';

const LEDGER_CHIP_STATUSES = ['Pending', 'In Progress', 'Pending review', 'Rejected'];

// From the party's perspective: dispatched = In Progress, received back = Completed
// If party name is unknown, status should be Pending
const toLedgerStatus = (status, partyName) => {
  if (
    !partyName ||
    String(partyName).toLowerCase().includes('unknown') ||
    String(status).toLowerCase() === 'pending'
  ) {
    return 'Pending';
  }
  const s = String(status || '').trim().toLowerCase();
  if (s === 'received back' || s === 'completed' || s === 'complete' || s === 'billable') {
    return 'Completed';
  }
  return 'In Progress';
};

function pendingRevisionIsReal(pe) {
  const pr = pe?.pendingRevision;
  if (!pr) return false;
  return Number(pr.fromAmount) !== Number(pr.toAmount);
}

/** Max lot pictures = number of colors on the lot (minimum 1). */
function lotPicturesMax(lot) {
  const n = Number(lot?.colors);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.floor(n);
}

export default function PartyLedger() {
  const isMobile = useIsMobile();
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinkAppliedRef = useRef('');
  const [highlightLotId, setHighlightLotId] = useState(null);
  const {
    reportingLots,
    reportingPayments,
    reportingPartyEdits,
    partyCrossLots,
    partyCrossPayments,
    partyCrossPartyEdits,
    updateLot,
    updatePartyEdit,
    addPayment,
    updatePayment,
    parties,
    businessOwners,
    initialDataLoading,
    patchLotImages,
    patchLotReceipt,
    patchLotVoiceNotes,
  } = useApp();

  const { isAdmin, isParty, user } = useAuth();

  /** Admin: merged lots/edits/payments across all workspaces; party login: scoped cross-collection rows */
  const ledgerLots = isParty ? partyCrossLots : reportingLots;
  const ledgerPayments = isParty ? partyCrossPayments : reportingPayments;
  const ledgerPartyEdits = isParty ? partyCrossPartyEdits : reportingPartyEdits;
  const PAGE_SIZE = 10;
  const [search, setSearch] = useState('');
  const [searchField, setSearchField] = useState('all');
  const debouncedSearch = useDebounce(search, 300);

  const [workspaceFilter, setWorkspaceFilter] = useState('All');
  const [partyFilter, setPartyFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [componentFilter, setComponentFilter] = useState('All');
  const [dateRange, setDateRange] = useState('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const customRange = useMemo(
    () => ({ start: customStart, end: customEnd }),
    [customStart, customEnd]
  );
  const [editingId, setEditingId] = useState(null);
  const [ledgerEditKind, setLedgerEditKind] = useState(null);
  /** null | 'pendingReview' | 'standard' - pending = awaiting admin, party may still edit */
  const [editForm, setEditForm] = useState({});
  const [ledgerSaving, setLedgerSaving] = useState(false);
  const [ledgerFormErrors, setLedgerFormErrors] = useState({});
  const [receiptPreview, setReceiptPreview] = useState(null);
  /** Party quick-upload bill snapshot to API row */
  const [billPicSavingLotId, setBillPicSavingLotId] = useState(null);
  const [recentlySavedLotId, setRecentlySavedLotId] = useState(null);
  const justSavedTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (justSavedTimerRef.current) clearTimeout(justSavedTimerRef.current);
    };
  }, []);

  const flashSavedLot = useCallback((id) => {
    if (!id) return;
    if (justSavedTimerRef.current) clearTimeout(justSavedTimerRef.current);
    setRecentlySavedLotId(String(id));
    justSavedTimerRef.current = setTimeout(() => {
      setRecentlySavedLotId(null);
      justSavedTimerRef.current = null;
    }, 1400);
  }, []);
  /** Lot pictures modal (both admin & party): { lot } while open */
  const [picsLot, setPicsLot] = useState(null);
  const [picsImages, setPicsImages] = useState([]);
  const [picsLoading, setPicsLoading] = useState(false);
  const [picsSaving, setPicsSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const listTopRef = useRef(null);
  /** Split view: non-completed vs completed (same for admin & party) */
  const [ledgerLotsTab, setLedgerLotsTab] = useState('other');
  const [viewMode, setViewMode] = useState('tile');
  const [showSummaryCards, setShowSummaryCards] = useState(() => {
    const saved = localStorage.getItem('pl_show_summary_cards_v1');
    return saved !== null ? saved === 'true' : true;
  });

  useEffect(() => {
    localStorage.setItem('pl_show_summary_cards_v1', String(showSummaryCards));
  }, [showSummaryCards]);
  /** Party: request a bill-amount change on a completed lot { lot, newAmount, reason } */
  const [revisionRequest, setRevisionRequest] = useState(null);
  const [revisionSaving, setRevisionSaving] = useState(false);
  /** Admin: review a party's pending bill-change request */
  const [revisionReview, setRevisionReview] = useState(null);
  const [revisionReviewSaving, setRevisionReviewSaving] = useState(false);

  const samePartyId = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();

  const currentPartyObj = useMemo(() => {
    if (!isParty) return null;
    return (
      parties.find((p) => {
        const pid = (p.id ?? p._id) || '';
        return samePartyId(pid, user?.partyId);
      }) || null
    );
  }, [isParty, parties, user?.partyId]);

  const getWorkspaceOverrideForLot = (l) => {
    if (!isParty || !currentPartyObj) return null;
    const bizId = normalizedBusinessOwnerId(l?.businessOwnerId);
    if (!bizId || !Array.isArray(currentPartyObj.workspaceOverrides)) return null;
    return (
      currentPartyObj.workspaceOverrides.find(
        (o) => String(o.businessOwnerId ?? '').trim() === String(bizId).trim()
      ) || null
    );
  };

  const showWorkspaceColForLot = (l) => {
    if (isParty) {
      if (!currentPartyObj) return false;
      const ov = getWorkspaceOverrideForLot(l);
      if (ov) {
        if (ov.showWorkspace && ov.alias && ov.alias.trim()) return true;
        if (ov.showWorkspace === false) {
          return Boolean(currentPartyObj.workspaceAlias && currentPartyObj.workspaceAlias.trim());
        }
      }
      if (currentPartyObj.showWorkspace === false) {
        return Boolean(currentPartyObj.workspaceAlias && currentPartyObj.workspaceAlias.trim());
      }
      return true;
    }
    return isAdmin && (workspaceFilter === 'All' || businessOwners.length > 1);
  };

  const workspaceNameForLot = (l) => {
    if (isParty) {
      const ov = getWorkspaceOverrideForLot(l);
      if (ov && ov.showWorkspace && ov.alias && ov.alias.trim()) return ov.alias.trim();
      if (currentPartyObj?.workspaceAlias && currentPartyObj.workspaceAlias.trim()) {
        return currentPartyObj.workspaceAlias.trim();
      }
    }
    return workspaceDisplayTitleForLot(l, businessOwners, { shortIdFallback: !isParty, partyObj: currentPartyObj });
  };

  const getPartyAllotDate = (l) => {
    if (isParty) {
      if (adminLotNotDispatched(l) || !l.dispatchDate) {
        return null;
      }
      return l.dispatchDate || l.allotDate;
    }
    return l.allotDate;
  };

  const lotWorkspaceOpts = (lot) => {
    const biz = normalizedBusinessOwnerId(lot?.businessOwnerId);
    return biz ? { businessOwnerId: biz } : {};
  };

  const lotNumberOf = (lot) => lot?.lotNo || lot?.lotNumber || '';

  /** Owner settlement payments linked to this lot (admin already "made payment & settled"). */
  const ownerSettlementForLot = (lot) => {
    if (!lot) return [];
    return ledgerPayments.filter(
      (p) =>
        p.type === 'Paid' &&
        String(p.party || '')
          .trim()
          .toLowerCase() === 'owner' &&
        paymentMatchesLot(p, lot)
    );
  };

  const assignedLots = useMemo(() => {
    const byWorkspace = (l) => {
      if (isParty || !isAdmin) return true;
      if (workspaceFilter === 'All') return true;
      return normalizedBusinessOwnerId(l.businessOwnerId) === String(workspaceFilter).trim();
    };

    return ledgerLots
      .filter(byWorkspace)
      .filter((l) => {
        const pid = String(l.partyId || '').trim();
        const pname = String(l.partyName || '').trim().toLowerCase();
        if (pid && pid !== 'null' && pid !== 'undefined') return true;
        if (pname && pname !== 'unknown' && pname !== '-') return true;
        return false;
      })
      .filter((lot) =>
        isWithinDateRange(
          getPartyLedgerLotDate(lot, ledgerPartyEdits[lot.id]),
          dateRange,
          customRange
        )
      );
  }, [ledgerLots, ledgerPartyEdits, dateRange, customRange, isAdmin, isParty, workspaceFilter]);

  const formatYmd = (value) => toLocalYmd(value);

  /** Party ledger completion date: party edit override, else Ghausia lot received-back date, else submission timestamp. */
  const getDisplayCompleteDate = (l, pe) => {
    const ls = String(l?.status || '').toLowerCase().trim();
    const ov = String(pe?.overrideStatus || '').toLowerCase().trim();
    const isSubmittedOrDone =
      ls === 'pending approval' ||
      ov === 'pending review' ||
      ov === 'pending approval' ||
      ['completed', 'complete', 'received back', 'billable'].includes(ls) ||
      ['completed', 'complete', 'received back', 'billable'].includes(ov);
    const ymd =
      formatYmd(pe.completeDate) ||
      formatYmd(l.receivedBackDate) ||
      (isSubmittedOrDone ? formatYmd(l.pendingReviewSubmittedAt) : '');
    return ymd || null;
  };

  const partyNameById = useMemo(() => {
    const map = new Map();
    for (const p of parties) {
      const pid = String(p?.id ?? p?._id ?? '').trim();
      if (pid && !map.has(pid)) map.set(pid, p.name);
    }
    return map;
  }, [parties]);

  const getPartyNameLocal = useCallback(
    (partyId, fallback) => {
      const pid = String(partyId ?? '').trim();
      return (pid && partyNameById.get(pid)) || fallback || '-';
    },
    [partyNameById]
  );

  const computeDisplayStatus = useCallback(
    (l) => {
      const ls = String(l.status || '')
        .trim()
        .toLowerCase();
      if (ls === 'pending approval') return 'Pending review';
      if (ls === 'rejected') return 'Rejected';
      // Authoritative approved/completed status always wins over any stale PartyEdit.overrideStatus.
      if (['completed', 'complete', 'received back', 'billable'].includes(ls)) {
        return 'Completed';
      }
      const pe = ledgerPartyEdits[l.id] || {};
      const ov = String(pe.overrideStatus || '').trim().toLowerCase();
      if (['completed', 'complete', 'received back', 'billable'].includes(ov)) {
        return 'Completed';
      }
      if (ov === 'pending review' || ov === 'pending approval') return 'Pending review';
      if (ov === 'rejected') return 'Rejected';
      if (ov === 'pending') return 'Pending';
      if (ov === 'in progress' || ov === 'dispatched') return 'In Progress';

      // Otherwise derive from lot status, passing party name to check if known
      const partyNameDisplay = getPartyNameLocal(l.partyId, l.partyName);
      return toLedgerStatus(
        l.status,
        partyNameDisplay !== '-' ? partyNameDisplay : ''
      );
    },
    [ledgerPartyEdits, getPartyNameLocal]
  );

  const displayStatusByLotId = useMemo(() => {
    const map = new Map();
    for (const l of assignedLots) {
      if (l?.id != null) map.set(String(l.id), computeDisplayStatus(l));
    }
    return map;
  }, [assignedLots, computeDisplayStatus]);

  const getDisplayStatus = useCallback(
    (l) => {
      if (l?.id != null) {
        const cached = displayStatusByLotId.get(String(l.id));
        if (cached) return cached;
      }
      return computeDisplayStatus(l);
    },
    [displayStatusByLotId, computeDisplayStatus]
  );

  /** Completed lots use agreed party amount when set, falling back to lot bill for admin reconciliation (matches Parties page). */
  const getLedgerAmountForTotals = (l) => {
    const pe = ledgerPartyEdits[l.id] || {};
    if (isParty) {
      return getPartyLedgerBillNumeric(pe);
    }
    return getAdminLedgerOrBusinessBill(l, pe);
  };

  /** Non-completed lots strictly read explicit party-facing bills (never owner-bill fallback). */
  const getActiveLedgerBillDisplay = (l) => getPartyLedgerBillDisplay(ledgerPartyEdits[l.id] || {});

  const matchesLedgerBaseFilters = useCallback(
    (l) => {
      const q = debouncedSearch.toLowerCase();
      const lotLabel = (l.lotNo || l.lotNumber || '').toLowerCase();
      const designNo = String(l.designNo || '').toLowerCase();
      const fabric = String(l.fabric || '').toLowerCase();
      const description = String(l.description || '').toLowerCase();

      let matchQ = true;
      if (q) {
        if (searchField === 'all') {
          matchQ = lotLabel.includes(q) || designNo.includes(q) || fabric.includes(q) || description.includes(q);
        } else if (searchField === 'lotNo') {
          matchQ = lotLabel.includes(q);
        } else if (searchField === 'designNo') {
          matchQ = designNo.includes(q);
        } else if (searchField === 'fabric') {
          matchQ = fabric.includes(q);
        } else if (searchField === 'description') {
          matchQ = description.includes(q);
        }
      }
      if (!matchQ) return false;
      if (partyFilter !== 'All' && !samePartyId(l.partyId, partyFilter)) return false;
      if (componentFilter === 'dupatta' && l.suitComponent !== 'dupatta') return false;
      if (componentFilter === 'main' && l.suitComponent === 'dupatta') return false;
      return true;
    },
    [debouncedSearch, searchField, partyFilter, componentFilter]
  );

  const filtered = useMemo(() => {
    const list = assignedLots.filter((l) => {
      if (!matchesLedgerBaseFilters(l)) return false;
      const displayStatus = getDisplayStatus(l);
      if (ledgerLotsTab === 'completed') return displayStatus === 'Completed';
      if (displayStatus === 'Completed') return false;
      return statusFilter === 'All' || displayStatus === statusFilter;
    });
    return pairLinkedLots(
      [...list].sort((a, b) => {
        if (ledgerLotsTab === 'completed' && isAdmin) {
          const aPend = hasPendingBillRevisionRequest(partyEditForLot(ledgerPartyEdits, a));
          const bPend = hasPendingBillRevisionRequest(partyEditForLot(ledgerPartyEdits, b));
          if (aPend !== bPend) return aPend ? -1 : 1;
        }
        return comparePartyLedgerLots(a, b, ledgerPartyEdits);
      })
    );
  }, [assignedLots, matchesLedgerBaseFilters, getDisplayStatus, ledgerLotsTab, statusFilter, ledgerPartyEdits, isAdmin]);

  /** One-tap status chips for the "Other lots" tab (counts ignore only the status filter). */
  const ledgerStatusChipOptions = useMemo(() => {
    const counts = {};
    let total = 0;
    for (const l of assignedLots) {
      if (!matchesLedgerBaseFilters(l)) continue;
      const ds = getDisplayStatus(l);
      if (ds === 'Completed') continue;
      counts[ds] = (counts[ds] || 0) + 1;
      total += 1;
    }
    return [
      { value: 'All', label: 'Sab', count: total },
      ...LEDGER_CHIP_STATUSES.map((s) => ({
        value: s,
        label: partyFacingStatusLabel(s, isParty),
        count: counts[s] || 0,
      })),
    ];
  }, [assignedLots, matchesLedgerBaseFilters, getDisplayStatus, isParty]);

  /** Summary cards ignore Status filter - only party / search / dates / workspace (via assignedLots). */
  const lotsForSummaryStats = useMemo(() => {
    return assignedLots.filter((lot) => {
      if (partyFilter !== 'All' && !samePartyId(lot.partyId, partyFilter)) return false;
      if (componentFilter === 'dupatta' && lot.suitComponent !== 'dupatta') return false;
      if (componentFilter === 'main' && lot.suitComponent === 'dupatta') return false;

      const q = debouncedSearch.toLowerCase();
      if (q) {
        const lotLabel = (lot.lotNo || lot.lotNumber || '').toLowerCase();
        const designNo = String(lot.designNo || '').toLowerCase();
        const fabric = String(lot.fabric || '').toLowerCase();
        const description = String(lot.description || '').toLowerCase();

        let matchQ = true;
        if (searchField === 'all') {
          matchQ = lotLabel.includes(q) || designNo.includes(q) || fabric.includes(q) || description.includes(q);
        } else if (searchField === 'lotNo') {
          matchQ = lotLabel.includes(q);
        } else if (searchField === 'designNo') {
          matchQ = designNo.includes(q);
        } else if (searchField === 'fabric') {
          matchQ = fabric.includes(q);
        } else if (searchField === 'description') {
          matchQ = description.includes(q);
        }
        if (!matchQ) return false;
      }
      return true;
    });
  }, [assignedLots, debouncedSearch, searchField, partyFilter, componentFilter, ledgerPartyEdits]);

  const otherLotsTabCount = useMemo(
    () =>
      assignedLots.reduce((n, l) => {
        if (!matchesLedgerBaseFilters(l)) return n;
        const ds = getDisplayStatus(l);
        if (ds === 'Completed') return n;
        return n + (statusFilter === 'All' || ds === statusFilter ? 1 : 0);
      }, 0),
    [assignedLots, matchesLedgerBaseFilters, getDisplayStatus, statusFilter]
  );
  const completedLotsTabCount = useMemo(
    () =>
      assignedLots.reduce((n, l) => {
        if (!matchesLedgerBaseFilters(l)) return n;
        return n + (getDisplayStatus(l) === 'Completed' ? 1 : 0);
      }, 0),
    [assignedLots, matchesLedgerBaseFilters, getDisplayStatus]
  );
  /**
   * Total pending bill-change requests across all ledger lots (ignores the active
   * party/workspace/date filters) so this banner matches the sidebar badge exactly.
   */
  const pendingRevisionRequestCount = useMemo(
    () => countPendingBillRevisionRequests(ledgerLots, ledgerPartyEdits),
    [ledgerLots, ledgerPartyEdits]
  );

  const showPartyNameCol = !isParty;
  const showWorkspaceCol = isParty
    ? Boolean(
        currentPartyObj &&
          (currentPartyObj.showWorkspace !== false ||
            (currentPartyObj.workspaceAlias && currentPartyObj.workspaceAlias.trim()) ||
            (currentPartyObj.workspaceOverrides || []).some(
              (o) => o.showWorkspace && o.alias && o.alias.trim()
            ))
      )
    : isAdmin && (workspaceFilter === 'All' || businessOwners.length > 1);
  const ledgerTableColSpan = 13 + (showPartyNameCol ? 1 : 0) + (showWorkspaceCol ? 1 : 0);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const pageStart = (safeCurrentPage - 1) * PAGE_SIZE;
  const paginatedLots = filtered.slice(pageStart, pageStart + PAGE_SIZE);

  const lotWriteLocksRef = useRef(new Set());
  const picsReqSeqRef = useRef(0);
  const picsSavingRef = useRef(false);
  const revisionSavingRef = useRef(false);
  const revisionReviewSavingRef = useRef(false);
  const ledgerSavingRef = useRef(false);

  const savePartyLotReceiptFromFile = async (lot, file) => {
    if (!file || !lot?.id) return;
    const lockKey = `receipt:${lot.id}`;
    if (lotWriteLocksRef.current.has(lockKey)) return;
    lotWriteLocksRef.current.add(lockKey);
    setBillPicSavingLotId(lot.id);
    try {
      const receipt = await fileToFinalizedImage(file);
      await updatePartyEdit(lot.id, { receipt }, lotWorkspaceOpts(lot));
      flashSavedLot(lot.id);
    } catch (e) {
      const msg =
        e?.message || (typeof e === 'string' ? e : 'Could not save bill photo. Try a smaller JPG.');
      await Swal.fire({
        icon: 'error',
        title: 'Upload failed',
        text: msg,
      });
    } finally {
      lotWriteLocksRef.current.delete(lockKey);
      setBillPicSavingLotId(null);
    }
  };

  const removePartyLotReceipt = async (lot) => {
    if (!lot?.id) return;
    const lockKey = `receipt:${lot.id}`;
    if (lotWriteLocksRef.current.has(lockKey)) return;
    const ok = await Swal.fire({
      icon: 'question',
      title: 'Delete bill photo?',
      showCancelButton: true,
      confirmButtonText: 'Delete',
      cancelButtonText: 'Cancel',
    });
    if (!ok.isConfirmed) return;
    if (lotWriteLocksRef.current.has(lockKey)) return;
    lotWriteLocksRef.current.add(lockKey);
    setBillPicSavingLotId(lot.id);
    try {
      await updatePartyEdit(lot.id, { receipt: '' }, lotWorkspaceOpts(lot));
    } catch (e) {
      await Swal.fire({
        icon: 'error',
        title: 'Could not remove photo',
        text: e?.message || 'Please try again.',
      });
    } finally {
      lotWriteLocksRef.current.delete(lockKey);
      setBillPicSavingLotId(null);
    }
  };

  /** Open the lot-pictures modal immediately; hydrate pictures in the background (lotImages only). */
  const openLotPictures = async (lot) => {
    const seq = ++picsReqSeqRef.current;
    setPicsLot(lot);
    const maxPics = lotPicturesMax(lot);
    const pe = ledgerPartyEdits[lot.id] || {};
    const cached = Array.isArray(pe.lotImages) ? pe.lotImages.filter(Boolean) : [];
    setPicsImages(cached.slice(0, maxPics));
    setPicsLoading(cached.length === 0);
    try {
      const row = await apiService.getPartyEditByLotId(lot.id, {
        includeLotImages: true,
        businessOwnerId: normalizedBusinessOwnerId(lot.businessOwnerId) || undefined,
        skipTenantHeader: isParty,
      });
      if (seq !== picsReqSeqRef.current) return;
      const imgs = Array.isArray(row?.lotImages) ? row.lotImages.filter(Boolean) : [];
      setPicsImages(imgs.slice(0, maxPics));
      patchLotImages?.(lot.id, imgs);
    } catch {
      // No party edit yet (404) or transient error - keep cached / empty.
    } finally {
      if (seq === picsReqSeqRef.current) {
        setPicsLoading(false);
      }
    }
  };

  const saveLotPictures = async () => {
    if (!picsLot || picsSavingRef.current) return;
    picsSavingRef.current = true;
    const maxPics = lotPicturesMax(picsLot);
    const trimmed = picsImages.slice(0, maxPics);
    if (trimmed.length !== picsImages.length) {
      setPicsImages(trimmed);
    }
    setPicsSaving(true);
    try {
      const savedLotId = picsLot.id;
      await updatePartyEdit(savedLotId, { lotImages: trimmed }, lotWorkspaceOpts(picsLot));
      flashSavedLot(savedLotId);
      picsReqSeqRef.current += 1;
      setPicsLot(null);
      setPicsImages([]);
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: 'Pictures saved',
        showConfirmButton: false,
        timer: 2200,
        timerProgressBar: true,
      });
    } catch (e) {
      await Swal.fire({
        icon: 'error',
        title: 'Could not save pictures',
        text: e?.message || 'Please try again with smaller images.',
      });
    } finally {
      picsSavingRef.current = false;
      setPicsSaving(false);
    }
  };

  /** Party: submit a request to the admin to change the agreed bill on a completed lot. */
  const submitRevisionRequest = async () => {
    if (!revisionRequest || revisionSavingRef.current) return;
    const { lot } = revisionRequest;
    const pe = ledgerPartyEdits[lot.id] || {};
    const current = getPartyLedgerBillNumeric(pe) || 0;
    const next = Number(revisionRequest.newAmount);
    const reason = String(revisionRequest.reason || '').trim();
    if (!Number.isFinite(next) || next < 0) {
      await Swal.fire({ icon: 'error', title: 'Enter a valid amount' });
      return;
    }
    if (next === current) {
      await Swal.fire({
        icon: 'info',
        title: 'Same amount',
        text: 'New amount must differ from the current amount.',
      });
      return;
    }
    if (!reason) {
      await Swal.fire({
        icon: 'error',
        title: 'Reason required',
        text: 'Please enter a reason for the bill change.',
      });
      return;
    }
    revisionSavingRef.current = true;
    setRevisionSaving(true);
    try {
      await updatePartyEdit(
        lot.id,
        {
          billRevisionRequest: {
            fromAmount: current,
            toAmount: next,
            reason,
            requestedAt: new Date().toISOString(),
            status: 'pending',
          },
        },
        lotWorkspaceOpts(lot)
      );
      setRevisionRequest(null);
      await Swal.fire({
        icon: 'success',
        title: 'Request sent',
        text: 'Your bill change request was sent to the business. The amount updates when approved.',
        timer: 2200,
        showConfirmButton: false,
      });
    } catch (e) {
      await Swal.fire({
        icon: 'error',
        title: 'Request fail',
        text: e?.message || 'Please try again.',
      });
    } finally {
      revisionSavingRef.current = false;
      setRevisionSaving(false);
    }
  };

  /** Admin: approve a party's bill-change request and reconcile the owner bill + settlement. */
  const approveRevision = async () => {
    if (!revisionReview || revisionReviewSavingRef.current) return;
    revisionReviewSavingRef.current = true;
    const { lot } = revisionReview;
    const pe = ledgerPartyEdits[lot.id] || {};
    const req = pe.billRevisionRequest || {};
    const fromAmount = Number(req.fromAmount) || getPartyLedgerBillNumeric(pe) || 0;
    const toAmount = Number(req.toAmount) || 0;
    const updateOwner = !!revisionReview.updateOwnerBill;
    const prevOwnerBill = Math.round(Number(lot.billAmount) || 0);
    const customOwner =
      revisionReview.useCustomOwner && revisionReview.customOwnerAmount !== ''
        ? Number(revisionReview.customOwnerAmount)
        : null;
    const newOwnerBill = updateOwner
      ? customOwner != null && Number.isFinite(customOwner) && customOwner >= 0
        ? customOwner
        : toAmount
      : prevOwnerBill;
    const settlements = ownerSettlementForLot(lot);
    const ownerChanged = updateOwner && newOwnerBill !== prevOwnerBill;

    setRevisionReviewSaving(true);
    try {
      const tasks = [
        updatePartyEdit(
          lot.id,
          {
            partyBillAmount: toAmount,
            amountChangeNote: {
              previousAmount: fromAmount,
              updatedAmount: toAmount,
              difference: toAmount - fromAmount,
              ghausiaAmount: prevOwnerBill,
              changedAt: new Date().toISOString(),
              source: 'party-request',
            },
            billRevisionRequest: null,
          },
          lotWorkspaceOpts(lot)
        ),
      ];
      if (ownerChanged) {
        tasks.push(
          updateLot(
            lot.id,
            { billAmount: newOwnerBill, totalAmount: newOwnerBill, allowRevisionAmountUpdate: true },
            lotWorkspaceOpts(lot)
          )
        );
      }
      await Promise.all(tasks);

      if (ownerChanged && settlements.length > 0) {
        const delta = newOwnerBill - prevOwnerBill;
        const lotNo = lotNumberOf(lot);
        const linkedLotVal = lotLinkValueFromLot(lot) || String(lotNo);
        if (delta > 0) {
          await addPayment(
            {
              party: 'Owner',
              date: toLocalYmd(),
              linkedLot: linkedLotVal,
              type: 'Paid',
              amount: delta,
              note: `Bill revision adjustment (+) - lot ${lotNo}: owner bill Rs.${prevOwnerBill.toLocaleString()} -> Rs.${newOwnerBill.toLocaleString()}`,
            },
            lotWorkspaceOpts(lot)
          );
        } else if (delta < 0) {
          // Adjust unbilled standalone "Paid -> Owner" settlement rows instead of
          // creating a fake "Received" cash inflow. Billed settlements belong to
          // finalized OwnerBills and must be adjusted in Owner Ledger.
          let remainingToReduce = Math.abs(delta);
          const unbilledSettlements = settlements.filter(
            (s) => !s.ownerBillId && !s.billedInBillNo && Number(s.amount || 0) > 0
          );
          for (const s of unbilledSettlements) {
            if (remainingToReduce <= 0) break;
            const sId = s.id || s._id;
            const sAmt = Number(s.amount || 0);
            if (!sId || sAmt <= 0) continue;
            const deduct = Math.min(sAmt, remainingToReduce);
            const nextAmt = Math.max(0, Math.round(sAmt - deduct));
            const adjTag = `[Revision adjustment -Rs.${deduct.toLocaleString()}: owner bill Rs.${prevOwnerBill.toLocaleString()} -> Rs.${newOwnerBill.toLocaleString()}]`;
            const nextNote = s.note ? `${s.note} ${adjTag}` : adjTag;
            await updatePayment(
              sId,
              { amount: nextAmt, note: nextNote },
              lotWorkspaceOpts(lot)
            );
            remainingToReduce -= deduct;
          }
          if (remainingToReduce > 0) {
            await Swal.fire({
              icon: 'info',
              title: 'Owner settlement adjustment needed',
              text: `Lot ${lotNo} owner bill dropped by Rs.${Math.abs(delta).toLocaleString()}, and Rs.${remainingToReduce.toLocaleString()} is already settled inside an Owner Bill (or exceeds unbilled settlements). Apply the deduction in Owner Ledger.`,
            });
          }
        }
      }

      setRevisionReview(null);
      await Swal.fire({
        icon: 'success',
        title: 'Approved',
        text:
          ownerChanged && settlements.length > 0
            ? 'Party ledger and owner bill updated; adjustment payment recorded for settlement.'
            : ownerChanged
              ? 'Party ledger and owner bill were updated.'
              : 'Party ledger amount updated (owner bill unchanged).',
        timer: 2600,
        showConfirmButton: false,
      });
    } catch (e) {
      await Swal.fire({
        icon: 'error',
        title: 'Approve fail',
        text: e?.message || 'Please try again.',
      });
    } finally {
      revisionReviewSavingRef.current = false;
      setRevisionReviewSaving(false);
    }
  };

  /** Admin: reject a party's bill-change request with a reason. */
  const rejectRevision = async () => {
    if (!revisionReview || revisionReviewSavingRef.current) return;
    const { lot } = revisionReview;
    const pe = ledgerPartyEdits[lot.id] || {};
    const req = pe.billRevisionRequest || {};
    const note = String(revisionReview.rejectionNote || '').trim();
    if (!note) {
      await Swal.fire({
        icon: 'error',
        title: 'Reason required',
        text: 'Please enter a reason for rejection.',
      });
      return;
    }
    revisionReviewSavingRef.current = true;
    setRevisionReviewSaving(true);
    try {
      await updatePartyEdit(
        lot.id,
        {
          billRevisionRequest: {
            ...req,
            status: 'rejected',
            rejectionNote: note,
            resolvedAt: new Date().toISOString(),
          },
        },
        lotWorkspaceOpts(lot)
      );
      setRevisionReview(null);
      await Swal.fire({
        icon: 'success',
        title: 'Request rejected',
        timer: 1800,
        showConfirmButton: false,
      });
    } catch (e) {
      await Swal.fire({
        icon: 'error',
        title: 'Reject fail',
        text: e?.message || 'Please try again.',
      });
    } finally {
      setRevisionReviewSaving(false);
    }
  };

  useEffect(() => {
    setCurrentPage(1);
  }, [
    search,
    partyFilter,
    statusFilter,
    ledgerLotsTab,
    dateRange,
    customStart,
    customEnd,
    workspaceFilter,
  ]);

  useEffect(() => {
    if (ledgerLotsTab === 'other' && statusFilter === 'Completed') {
      setStatusFilter('All');
    }
  }, [ledgerLotsTab, statusFilter]);

  useEffect(() => {
    if (ledgerLotsTab === 'completed') {
      setStatusFilter('All');
    }
  }, [ledgerLotsTab]);

  useEffect(() => {
    if (isParty) {
      setPartyFilter('All');
    }
  }, [isParty, user?.partyId]);

  /** Deep link: /party-ledger?partyId=... -> pre-select that party */
  useEffect(() => {
    const pId = String(searchParams.get('partyId') || '').trim();
    if (!pId || initialDataLoading) return;
    
    // Only set if we're not a party user (party users shouldn't change their own filter)
    if (!isParty) {
      setPartyFilter(pId);
    }
    
    const next = new URLSearchParams(searchParams);
    next.delete('partyId');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, initialDataLoading, isParty]);

  /** Deep link: /party-ledger?search=... or /party-ledger?lotNo=... or ?tab=completed|other */
  useEffect(() => {
    const q = String(searchParams.get('search') || searchParams.get('lotNo') || '').trim();
    const tab = String(searchParams.get('tab') || '').trim().toLowerCase();
    const shouldReset = searchParams.get('resetFilters') === '1';
    if (initialDataLoading) return;
    if (shouldReset) {
      setStatusFilter('All');
      setComponentFilter('All');
      setDateRange('all');
      if (!isParty) {
        setPartyFilter('All');
        setWorkspaceFilter('All');
      }
      const next = new URLSearchParams(searchParams);
      next.delete('resetFilters');
      next.delete('search');
      next.delete('tab');
      setSearchParams(next, { replace: true });
    }
    if (q) {
      setSearch(q);
      setSearchField('all');
    }
    if (tab === 'completed' || tab === 'other') {
      setLedgerLotsTab(tab);
    }
  }, [searchParams, setSearchParams, initialDataLoading, isParty]);


  /** Deep link: /party-ledger?lotId=... -> show that lot (and open bill review if billReview=1). */
  const deepLinkScrollTimerRef = useRef(null);
  const activeEditLotIdRef = useRef(null);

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
    if (!lotId) {
      deepLinkAppliedRef.current = '';
      return;
    }
    if (initialDataLoading) return;
    if (deepLinkAppliedRef.current === lotId) return;

    const lot = ledgerLots.find((l) => String(l.id) === lotId);
    if (!lot) return;

    deepLinkAppliedRef.current = lotId;
    const openBillReview = String(searchParams.get('billReview') || '').trim() === '1';
    const status = getDisplayStatus(lot);
    if (status === 'Completed') {
      setLedgerLotsTab('completed');
    } else {
      setLedgerLotsTab('other');
      if (
        status === 'Rejected' ||
        status === 'Pending' ||
        status === 'In Progress' ||
        status === 'Pending review'
      ) {
        setStatusFilter(status);
      } else {
        setStatusFilter('All');
      }
    }
    setComponentFilter('All');
    setPartyFilter('All');
    setWorkspaceFilter('All');
    setDateRange('all');
    setCustomStart('');
    setCustomEnd('');
    const cleanLotLabel = String(lot.lotNo || lot.lotNumber || '').trim();
    const cleanDesignLabel = String(lot.designNo || '').trim();
    setSearch(cleanLotLabel || cleanDesignLabel);
    setSearchField(cleanLotLabel ? 'lotNo' : cleanDesignLabel ? 'designNo' : 'all');
    setHighlightLotId(lotId);
    setCurrentPage(1);

    const next = new URLSearchParams(searchParams);
    next.delete('lotId');
    next.delete('billReview');
    setSearchParams(next, { replace: true });

    const pe = partyEditForLot(ledgerPartyEdits, lot) || {};
    const shouldOpenReview = isAdmin && (openBillReview || hasPendingBillRevisionRequest(pe));

    if (deepLinkScrollTimerRef.current) {
      clearTimeout(deepLinkScrollTimerRef.current);
    }
    deepLinkScrollTimerRef.current = setTimeout(() => {
      deepLinkScrollTimerRef.current = null;
      const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(String(lotId)) : String(lotId);
      const nodes = document.querySelectorAll(`[data-pl-lot-id="${escaped}"]`);
      const el = Array.from(nodes).find((n) => n.offsetParent !== null) || nodes[0] || document.getElementById(`pl-lot-row-${lotId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        const scroller = el.closest('.table-scroll');
        if (scroller) scroller.scrollLeft = 0;
      }
      if (shouldOpenReview) {
        setRevisionReview({
          lot,
          updateOwnerBill: true,
          useCustomOwner: false,
          customOwnerAmount: '',
          rejectionNote: '',
        });
      } else if (isParty && (status === 'Rejected' || status === 'Pending review')) {
        openEdit(lot);
      }
    }, 350);
  }, [searchParams, setSearchParams, ledgerLots, ledgerPartyEdits, initialDataLoading, isAdmin, isParty]);

  const jumpToPendingBillRevision = () => {
    const pendingLot = ledgerLots.find((l) =>
      hasPendingBillRevisionRequest(partyEditForLot(ledgerPartyEdits, l))
    );
    if (!pendingLot) {
      setLedgerLotsTab('completed');
      return;
    }
    if (getDisplayStatus(pendingLot) === 'Completed') {
      setLedgerLotsTab('completed');
    } else {
      setLedgerLotsTab('other');
      setStatusFilter('All');
    }
    deepLinkAppliedRef.current = '';
    setSearchParams(
      {
        lotId: String(pendingLot.id),
        billReview: '1',
      },
      { replace: false }
    );
  };

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const editOpenSeqRef = useRef(0);

  const openEdit = (lot, initialStatus) => {
    const pe = ledgerPartyEdits[lot.id] || {};
    const statusForForm = initialStatus || getDisplayStatus(lot);
    const rowDisplay = getDisplayStatus(lot);
    if (!isAdmin && rowDisplay === 'Completed') return;
    const kind = rowDisplay === 'Pending review' ? 'pendingReview' : 'standard';
    setLedgerEditKind(kind);
    const existingComplete = formatYmd(pe.completeDate) || formatYmd(lot.receivedBackDate) || '';
    setLedgerFormErrors({});
    const peOpen = ledgerPartyEdits[lot.id] || {};
    const initialBill =
      peOpen.partyBillAmount != null && peOpen.partyBillAmount !== ''
        ? String(peOpen.partyBillAmount)
        : '';

    const hasPv = Boolean(pe.hasPartyVoiceNote || pe.partyVoiceNote);
    const hasAv = Boolean(pe.hasAdminVoiceNote || pe.adminVoiceNote);
    const hasRcpt = Boolean(pe.hasReceipt || pe.receipt);

    setEditForm({
      allotDate: isParty ? (getPartyAllotDate(lot) || '') : (lot.allotDate || ''),
      completeDate:
        existingComplete ||
        (statusForForm === 'Completed' ? toLocalYmd() : ''),
      status: statusForForm,
      billAmount: initialBill,
      receipt: pe.receipt || '',
      hasReceipt: hasRcpt,
      receiptDirty: false,
      notes: pe.notes || '',
      partyVoiceNote: pe.partyVoiceNote || '',
      partyVoiceNoteDuration: Number(pe.partyVoiceNoteDuration || 0),
      hasPartyVoiceNote: hasPv,
      partyVoiceDirty: false,
      adminNotes: pe.adminNotes || '',
      adminNotesDirty: false,
      adminVoiceNote: pe.adminVoiceNote || '',
      adminVoiceNoteDuration: Number(pe.adminVoiceNoteDuration || 0),
      hasAdminVoiceNote: hasAv,
      adminVoiceDirty: false,
      partyId: lot.partyId != null && lot.partyId !== '' ? String(lot.partyId) : '',
      partyName: getPartyNameLocal(lot.partyId, lot.partyName),
    });
    setEditingId(lot.id);
    activeEditLotIdRef.current = lot.id;
    const openSeq = ++editOpenSeqRef.current;

    const needVoice = (hasPv && !pe.partyVoiceNote) || (hasAv && !pe.adminVoiceNote);
    const needReceipt = hasRcpt && !pe.receipt;
    if (needVoice || needReceipt) {
      const targetLotId = lot.id;
      apiService
        .getPartyEditByLotId(targetLotId, {
          includeVoiceNotes: true,
          includeReceipts: needReceipt,
          businessOwnerId: normalizedBusinessOwnerId(lot.businessOwnerId) || undefined,
          skipTenantHeader: isParty,
        })
        .then((row) => {
          if (!row) return;
          const serverHasPv = Boolean(row.hasPartyVoiceNote || row.partyVoiceNote);
          const serverHasAv = Boolean(row.hasAdminVoiceNote || row.adminVoiceNote);
          const serverHasRcpt = Boolean(row.hasReceipt || row.receipt);
          patchLotVoiceNotes?.(targetLotId, {
            partyVoiceNote: row.partyVoiceNote || '',
            partyVoiceNoteDuration: row.partyVoiceNoteDuration || 0,
            hasPartyVoiceNote: serverHasPv,
            adminVoiceNote: row.adminVoiceNote || '',
            adminVoiceNoteDuration: row.adminVoiceNoteDuration || 0,
            hasAdminVoiceNote: serverHasAv,
            ...(needReceipt && row.receipt !== undefined
              ? { receipt: row.receipt || '', hasReceipt: serverHasRcpt }
              : {}),
          });
          if (editOpenSeqRef.current !== openSeq || activeEditLotIdRef.current !== targetLotId) return;
          setEditForm((prev) => ({
            ...prev,
            ...(prev.partyVoiceDirty
              ? {}
              : {
                  partyVoiceNote: row.partyVoiceNote || prev.partyVoiceNote || '',
                  partyVoiceNoteDuration: Number(
                    row.partyVoiceNoteDuration ?? prev.partyVoiceNoteDuration ?? 0
                  ),
                  hasPartyVoiceNote: serverHasPv,
                }),
            ...(prev.adminNotesDirty
              ? {}
              : {
                  adminNotes:
                    row.adminNotes !== undefined ? (row.adminNotes ?? '') : prev.adminNotes,
                }),
            ...(prev.adminVoiceDirty
              ? {}
              : {
                  adminVoiceNote: row.adminVoiceNote || prev.adminVoiceNote || '',
                  adminVoiceNoteDuration: Number(
                    row.adminVoiceNoteDuration ?? prev.adminVoiceNoteDuration ?? 0
                  ),
                  hasAdminVoiceNote: serverHasAv,
                }),
            ...(needReceipt && !prev.receiptDirty && row.receipt !== undefined
              ? {
                  receipt: row.receipt || prev.receipt || '',
                  hasReceipt: serverHasRcpt,
                }
              : {}),
          }));
        })
        .catch(() => {});
    }
  };

  const handleSave = async () => {
    if (ledgerSavingRef.current) return;
    const lot = ledgerLots.find((l) => l.id === editingId);
    if (!lot) return;

    const rawLotStatus = String(lot.status || '').toLowerCase().trim();
    const isApprovedOrCompleted =
      rawLotStatus === 'completed' || rawLotStatus === 'received back';
    const isPartyApprovedLocked = Boolean(isParty && isApprovedOrCompleted);

    const buildVoiceAndNotesPatch = () => {
      const out = {};
      if (!isPartyApprovedLocked) {
        out.notes = editForm.notes ?? '';
        if (editForm.partyVoiceDirty) {
          out.partyVoiceNote = editForm.partyVoiceNote || '';
          out.partyVoiceNoteDuration = Number(editForm.partyVoiceNoteDuration || 0);
        }
      }
      return out;
    };

    if (ledgerEditKind === 'pendingReview') {
      const err = {};
      if (!String(editForm.partyId || '').trim()) {
        err.partyId = 'Party is required.';
      }
      if (!String(editForm.completeDate || '').trim()) {
        err.completeDate = 'Complete date is required.';
      }
      if (Object.keys(err).length > 0) {
        setLedgerFormErrors(err);
        return;
      }
      setLedgerFormErrors({});
      ledgerSavingRef.current = true;
      setLedgerSaving(true);
      try {
        let receiptToSave;
        try {
          receiptToSave =
            editForm.receiptDirty && editForm.receipt
              ? await finalizeStoredImage(editForm.receipt)
              : editForm.receipt;
        } catch (receiptErr) {
          await Swal.fire({
            icon: 'error',
            title: 'Receipt could not be processed',
            text: receiptErr?.message || 'Try a smaller JPG/PNG or a different photo.',
          });
          return;
        }
        const partyChanged =
          String(editForm.partyId || '').trim() !== '' &&
          !samePartyId(editForm.partyId, lot.partyId);
        const prevPe = ledgerPartyEdits[lot.id] || {};
        const previousLedgerAmount = getPartyLedgerBillNumeric(prevPe);
        const nextLedgerAmount = Math.round(Number(editForm.billAmount) || 0);
        const ghausiaAmount = Math.round(Number(lot.billAmount || 0));
        let pendingRevisionPayload = null;

        if (previousLedgerAmount !== nextLedgerAmount) {
          const diff = nextLedgerAmount - previousLedgerAmount;
          const businessLine = !isParty
            ? `<div><strong>Business / owner bill on lot:</strong> Rs.${ghausiaAmount.toLocaleString()}</div>`
            : '';
          const footnote = isParty
            ? `<div style="margin-top:10px;color:var(--warning, #92400e)">This lot stays <strong>under business review</strong>. The business reconciles your ledger separately - you do not see the business-side bill.</div>`
            : `<div style="margin-top:10px;color:var(--warning, #92400e)">This lot stays <strong>under admin review</strong>. If the owner was already billed for this lot, the admin will choose how to update the business bill when approving.</div>`;
          const result = await Swal.fire({
            title: isParty ? 'Ledger amount change' : 'Party bill amount change',
            icon: 'question',
            html: `
            <div style="text-align:left;font-size:14px;line-height:1.6;color:var(--text-primary)">
              <div><strong>${isParty ? 'Your amount (old)' : 'Party ledger (old)'}:</strong> Rs.${previousLedgerAmount.toLocaleString()}</div>
              <div><strong>${isParty ? 'Your amount (new)' : 'Party ledger (new)'}:</strong> Rs.${nextLedgerAmount.toLocaleString()}</div>
              <div><strong>Difference:</strong> Rs.${diff.toLocaleString()}</div>
              ${businessLine}
              ${footnote}
            </div>
          `,
            showCancelButton: true,
            confirmButtonText: 'Save & keep in review',
            cancelButtonText: 'Cancel',
          });
          if (!result.isConfirmed) {
            return;
          }
          pendingRevisionPayload = {
            fromAmount: previousLedgerAmount,
            toAmount: nextLedgerAmount,
            ghausiaAmount,
            updatedAt: new Date().toISOString(),
          };
        }

        const nextCompleteDate = editForm.completeDate || toLocalYmd();
        const prevReceivedBackYmd = formatYmd(lot.receivedBackDate);
        const includeReceipt =
          !editForm.hasReceipt || editForm.receipt !== '' || editForm.receiptDirty;
        const revertedBackToOriginalRev =
          prevPe.pendingRevision &&
          nextLedgerAmount === Number(prevPe.pendingRevision.fromAmount);
        const nextPendingRevision = revertedBackToOriginalRev
          ? null
          : (pendingRevisionPayload ?? prevPe.pendingRevision ?? null);

        const lotPendingPatch = {};
        if (nextCompleteDate && nextCompleteDate !== prevReceivedBackYmd) {
          lotPendingPatch.receivedBackDate = nextCompleteDate;
        }
        if (partyChanged) {
          const sel = parties.find((p) => samePartyId(p.id, editForm.partyId));
          lotPendingPatch.partyId = editForm.partyId;
          lotPendingPatch.partyName = sel?.name || editForm.partyName;
        }
        if (Object.keys(lotPendingPatch).length > 0) {
          await updateLot(editingId, lotPendingPatch, lotWorkspaceOpts(lot));
        }
        if (!partyChanged) {
          await updatePartyEdit(
            editingId,
            {
              completeDate: nextCompleteDate,
              partyBillAmount: nextLedgerAmount,
              ...(includeReceipt ? { receipt: receiptToSave } : {}),
              ...buildVoiceAndNotesPatch(),
              pendingRevision: nextPendingRevision,
            },
            lotWorkspaceOpts(lot)
          );
        }

        editOpenSeqRef.current += 1;
        activeEditLotIdRef.current = null;
        setEditingId(null);
        setLedgerEditKind(null);
      } catch (e) {
        const msg = e?.message || (typeof e === 'string' ? e : 'Save failed. Please try again.');
        await Swal.fire({
          icon: 'error',
          title: 'Could not save',
          text: msg,
        });
      } finally {
        ledgerSavingRef.current = false;
        setLedgerSaving(false);
      }
      return;
    }

    if (editForm.status === 'Completed') {
      const err = {};
      if (!String(editForm.partyId || '').trim())
        err.partyId = 'Party is required when status is Completed.';
      if (!String(editForm.completeDate || '').trim())
        err.completeDate = 'Complete date is required when status is Completed.';
      if (Object.keys(err).length > 0) {
        setLedgerFormErrors(err);
        return;
      }
    }
    setLedgerFormErrors({});

    ledgerSavingRef.current = true;
    setLedgerSaving(true);
    try {
      let receiptToSave;
      try {
        receiptToSave =
          editForm.receiptDirty && editForm.receipt
            ? await finalizeStoredImage(editForm.receipt)
            : editForm.receipt;
      } catch (receiptErr) {
        await Swal.fire({
          icon: 'error',
          title: 'Receipt could not be processed',
          text: receiptErr?.message || 'Try a smaller JPG/PNG or a different photo.',
        });
        return;
      }

      const partyChanged =
        String(editForm.partyId || '').trim() !== '' && !samePartyId(editForm.partyId, lot.partyId);

      const prevPeStd = ledgerPartyEdits[lot.id] || {};
      const previousLedgerAmount = getPartyLedgerBillNumeric(prevPeStd);
      const hasBillAmountInput = String(editForm.billAmount ?? '').trim() !== '';
      const shouldWritePartyBillAmount =
        hasBillAmountInput || prevPeStd.partyBillAmount != null;
      const nextLedgerAmount = shouldWritePartyBillAmount
        ? Math.round(Number(editForm.billAmount) || 0)
        : previousLedgerAmount;
      const partyBillAmountPatch = shouldWritePartyBillAmount
        ? { partyBillAmount: nextLedgerAmount }
        : {};
      const partyReassignExplicitEditPatch = () => {
        const out = {};
        if (hasBillAmountInput && nextLedgerAmount !== previousLedgerAmount) {
          out.partyBillAmount = nextLedgerAmount;
        }
        if (editForm.receiptDirty) {
          out.receipt = receiptToSave;
        }
        if (!isPartyApprovedLocked) {
          if (editForm.notes !== (prevPeStd.notes || '') && String(editForm.notes || '').trim() !== '') {
            out.notes = editForm.notes;
          }
          if (editForm.partyVoiceDirty) {
            out.partyVoiceNote = editForm.partyVoiceNote || '';
            out.partyVoiceNoteDuration = Number(editForm.partyVoiceNoteDuration || 0);
          }
        }
        return out;
      };
      const completedAmountChanged =
        getDisplayStatus(lot) === 'Completed' &&
        shouldWritePartyBillAmount &&
        previousLedgerAmount !== nextLedgerAmount;
      let amountChangeNote = null;

      if (completedAmountChanged) {
        if (!isAdmin) return;
        const ghausiaAmount = Math.round(Number(lot.billAmount || 0));
        const difference = nextLedgerAmount - previousLedgerAmount;
        const result = await Swal.fire({
          title: 'Confirm completed lot amount change',
          icon: 'warning',
          html: `
            <div style="text-align:left;font-size:14px;line-height:1.6;color:var(--text-primary)">
              <div><strong>Owner amount:</strong> Rs.${ghausiaAmount.toLocaleString()}</div>
              <div><strong>Current party ledger amount:</strong> Rs.${previousLedgerAmount.toLocaleString()}</div>
              <div><strong>Updated party ledger amount:</strong> Rs.${nextLedgerAmount.toLocaleString()}</div>
              <div><strong>Difference:</strong> Rs.${difference.toLocaleString()}</div>
              <div style="margin-top:10px;color:var(--warning)">Only the party ledger is updated. The business (owner) bill on the lot is <strong>not</strong> changed - edit it in the collection workspace or when reviewing completion so the owner sees the correct amount.</div>
              <div style="margin-top:8px;color:var(--text-muted);font-size:12px">No payment transaction will be created automatically.</div>
            </div>
          `,
          showCancelButton: true,
          confirmButtonText: 'Save amount note',
          cancelButtonText: 'Cancel',
        });
        if (!result.isConfirmed) {
          return;
        }
        amountChangeNote = {
          previousAmount: previousLedgerAmount,
          updatedAmount: nextLedgerAmount,
          difference,
          ghausiaAmount,
          changedAt: new Date().toISOString(),
        };
      }

      const wasAlreadyCompleted =
        isApprovedOrCompleted || getDisplayStatus(lot) === 'Completed';
      const includeReceipt =
        !editForm.hasReceipt || editForm.receipt !== '' || editForm.receiptDirty;
      if (editForm.status === 'Completed' && wasAlreadyCompleted) {
        const completedLotUpdates = {};
        if (editForm.completeDate) {
          completedLotUpdates.receivedBackDate = editForm.completeDate;
        }
        if (partyChanged) {
          const sel = parties.find((p) => samePartyId(p.id, editForm.partyId));
          completedLotUpdates.partyId = editForm.partyId;
          completedLotUpdates.partyName = sel?.name || editForm.partyName;
        }
        const peExisting = ledgerPartyEdits[editingId] || {};
        if (Object.keys(completedLotUpdates).length > 0) {
          await updateLot(editingId, completedLotUpdates, lotWorkspaceOpts(lot));
        }
        if (!partyChanged) {
          await updatePartyEdit(
            editingId,
            {
              completeDate:
                editForm.completeDate ||
                formatYmd(peExisting.completeDate) ||
                formatYmd(lot.receivedBackDate) ||
                toLocalYmd(),
              ...partyBillAmountPatch,
              ...(includeReceipt ? { receipt: receiptToSave } : {}),
              ...buildVoiceAndNotesPatch(),
              overrideStatus: 'Completed',
              ...(amountChangeNote ? { amountChangeNote } : {}),
            },
            lotWorkspaceOpts(lot)
          );
        } else {
          await updatePartyEdit(
            editingId,
            {
              completeDate: editForm.completeDate || toLocalYmd(),
              overrideStatus: 'Completed',
              ...partyReassignExplicitEditPatch(),
            },
            lotWorkspaceOpts(lot)
          );
        }
      } else if (editForm.status === 'Completed') {
        const submitDate = editForm.completeDate || toLocalYmd();
        const isDirectAdminComplete = isAdmin && !isParty;
        const lotUpdates = isDirectAdminComplete
          ? {
              status: 'received back',
              receivedBackDate: submitDate,
              completionApprovedAt: new Date().toISOString(),
              rejectionNote: '',
            }
          : {
              status: 'pending approval',
              receivedBackDate: submitDate,
            };
        if (partyChanged) {
          const sel = parties.find((p) => samePartyId(p.id, editForm.partyId));
          lotUpdates.partyId = editForm.partyId;
          lotUpdates.partyName = sel?.name || editForm.partyName;
        }
        await updateLot(editingId, lotUpdates, lotWorkspaceOpts(lot));
        const nextOv = isDirectAdminComplete ? 'Completed' : 'Pending Approval';
        if (!partyChanged) {
          await updatePartyEdit(
            editingId,
            {
              completeDate: submitDate,
              ...partyBillAmountPatch,
              ...(includeReceipt ? { receipt: receiptToSave } : {}),
              ...buildVoiceAndNotesPatch(),
              overrideStatus: nextOv,
              ...(amountChangeNote ? { amountChangeNote } : {}),
            },
            lotWorkspaceOpts(lot)
          );
        } else {
          await updatePartyEdit(
            editingId,
            {
              completeDate: submitDate,
              overrideStatus: nextOv,
              ...partyReassignExplicitEditPatch(),
            },
            lotWorkspaceOpts(lot)
          );
        }
      } else if (editForm.status === 'Rejected') {
        if (partyChanged) {
          const sel = parties.find((p) => samePartyId(p.id, editForm.partyId));
          await updateLot(
            editingId,
            { partyId: editForm.partyId, partyName: sel?.name || editForm.partyName },
            lotWorkspaceOpts(lot)
          );
          const extraReassign = partyReassignExplicitEditPatch();
          if (editForm.completeDate || Object.keys(extraReassign).length > 0) {
            await updatePartyEdit(
              editingId,
              {
                ...(editForm.completeDate ? { completeDate: editForm.completeDate } : {}),
                ...extraReassign,
              },
              lotWorkspaceOpts(lot)
            );
          }
        }
        if (!partyChanged) {
          await updatePartyEdit(
            editingId,
            {
              completeDate: editForm.completeDate || null,
              ...partyBillAmountPatch,
              ...(includeReceipt ? { receipt: receiptToSave } : {}),
              ...buildVoiceAndNotesPatch(),
            },
            lotWorkspaceOpts(lot)
          );
        }
      } else {
        if (isParty && getDisplayStatus(lot) === 'In Progress' && editForm.status === 'Pending') {
          await Swal.fire({
            icon: 'info',
            title: 'Not available',
            text: 'From In Progress you can only submit for review. You cannot save as not received.',
          });
          return;
        }
        if (
          isParty &&
          (adminLotNotDispatched(lot) || getDisplayStatus(lot) === 'Pending') &&
          editForm.status !== 'Pending'
        ) {
          await Swal.fire({
            icon: 'info',
            title: 'Not available',
            text: 'You cannot change status until the business has dispatched this lot to you.',
          });
          return;
        }
        const nextOverrideStatus = editForm.status === 'Pending' ? 'Pending' : 'In Progress';
        const lotUpdates = {};
        const lowerStatus = (lot.status || '').toLowerCase();
        if (editForm.status === 'Pending') {
          if (lowerStatus !== 'pending') {
            lotUpdates.status = 'pending';
            lotUpdates.dispatchDate = '';
          }
        } else if (lowerStatus !== 'dispatched') {
          lotUpdates.status = 'dispatched';
          lotUpdates.dispatchDate = lot.dispatchDate || toLocalYmd();
        }
        if (partyChanged) {
          const sel = parties.find((p) => samePartyId(p.id, editForm.partyId));
          lotUpdates.partyId = editForm.partyId;
          lotUpdates.partyName = sel?.name || editForm.partyName;
        }
        if (Object.keys(lotUpdates).length > 0) {
          await updateLot(editingId, lotUpdates, lotWorkspaceOpts(lot));
        }
        if (!partyChanged) {
          await updatePartyEdit(
            editingId,
            {
              completeDate: editForm.completeDate || null,
              ...partyBillAmountPatch,
              ...(includeReceipt ? { receipt: receiptToSave } : {}),
              ...buildVoiceAndNotesPatch(),
              overrideStatus: nextOverrideStatus,
            },
            lotWorkspaceOpts(lot)
          );
        } else {
          await updatePartyEdit(
            editingId,
            {
              ...(editForm.completeDate ? { completeDate: editForm.completeDate } : {}),
              overrideStatus: nextOverrideStatus,
              ...partyReassignExplicitEditPatch(),
            },
            lotWorkspaceOpts(lot)
          );
        }
      }

      const savedId = editingId;
      editOpenSeqRef.current += 1;
      activeEditLotIdRef.current = null;
      setEditingId(null);
      setLedgerEditKind(null);
      flashSavedLot(savedId);
    } catch (e) {
      const msg = e?.message || (typeof e === 'string' ? e : 'Save failed. Please try again.');
      await Swal.fire({
        icon: 'error',
        title: 'Could not save',
        text: msg,
      });
    } finally {
      ledgerSavingRef.current = false;
      setLedgerSaving(false);
    }
  };

  const totals = useMemo(() => {
    let completedAmount = 0;
    let inProgressAmount = 0;
    let hasInProgressPartyBill = false;
    let otherAmount = 0;
    let pending = 0;
    let inProgress = 0;
    let pendingReview = 0;
    let rejected = 0;
    let completed = 0;

    lotsForSummaryStats.forEach((l) => {
      const status = getDisplayStatus(l);

      if (status === 'Completed') {
        completedAmount += getLedgerAmountForTotals(l);
        completed += 1;
      } else {
        const activePartyAmt = getActiveLedgerBillDisplay(l);
        if (status === 'Pending') {
          pending += 1;
        } else if (status === 'In Progress') {
          if (activePartyAmt != null) {
            inProgressAmount += activePartyAmt;
            hasInProgressPartyBill = true;
          }
          inProgress += 1;
        } else if (status === 'Pending review') {
          if (activePartyAmt != null) otherAmount += activePartyAmt;
          pendingReview += 1;
        } else if (status === 'Rejected') {
          if (activePartyAmt != null) otherAmount += activePartyAmt;
          rejected += 1;
        } else if (activePartyAmt != null) {
          otherAmount += activePartyAmt;
        }
      }
    });

    return {
      lots: lotsForSummaryStats.length,
      billTotal: completedAmount + inProgressAmount + otherAmount,
      completed,
      pending,
      inProgress,
      pendingReview,
      rejected,
      otherCount: pendingReview + rejected,
      completedAmount,
      inProgressAmount,
      hasInProgressPartyBill,
      otherAmount,
      withReceipt: lotsForSummaryStats.filter((l) => ledgerPartyEdits[l.id]?.receipt).length,
    };
  }, [lotsForSummaryStats, ledgerPartyEdits, isParty]);

  const partyBalanceInfo = useMemo(() => {
    const withinWorkspace = (p) => {
      if (!isAdmin || workspaceFilter === 'All') return true;
      return String(p.businessOwnerId ?? '').trim() === String(workspaceFilter).trim();
    };
    const paysDateScoped = ledgerPayments.filter(
      (p) => p.type === 'Paid' && isWithinDateRange(p.date || p.createdAt, dateRange, customRange)
    );
    const pays = paysDateScoped.filter(withinWorkspace);
    const receivedDateScoped = ledgerPayments.filter(
      (p) =>
        p.type === 'Received' && isWithinDateRange(p.date || p.createdAt, dateRange, customRange)
    );
    const receiveds = receivedDateScoped.filter(withinWorkspace);

    // Build lookup sets for registered production vendor parties and business workspaces
    const partyIdSet = new Set(
      parties.map((p) => String(p.id ?? p._id ?? '').trim()).filter(Boolean)
    );
    const partyNameSet = new Set(
      parties.map((p) => String(p.name || '').trim().toLowerCase()).filter(Boolean)
    );
    const ownerNamesSet = new Set(
      (businessOwners || [])
        .map((bo) => String(bo?.name || '').trim().toLowerCase())
        .filter(Boolean)
    );
    ownerNamesSet.add('owner');

    const isVendorPartyPayment = (p) => {
      const pid = String(p.partyId || '').trim();
      const pname = String(p.party || '').trim().toLowerCase();
      if (!pname && !pid) return false;
      // Exclude Owner or business workspace entity transactions from vendor totals
      if (pname === 'owner' || (!pid && ownerNamesSet.has(pname) && !partyNameSet.has(pname))) {
        return false;
      }
      if (pid && partyIdSet.has(pid)) return true;
      if (!pid && pname && partyNameSet.has(pname)) return true;
      return false;
    };

    const sumPartyLedgerLots = (lotsList) => {
      let partyCompletedAmt = 0;
      let partyTotalBillAmt = 0;
      for (const l of lotsList) {
        if (getDisplayStatus(l) === 'Completed') {
          const amt = getLedgerAmountForTotals(l);
          partyCompletedAmt += amt;
          partyTotalBillAmt += amt;
        } else {
          const activePartyAmt = getActiveLedgerBillDisplay(l);
          if (activePartyAmt != null) partyTotalBillAmt += activePartyAmt;
        }
      }
      return { partyCompletedAmt, partyTotalBillAmt };
    };

    const lotsForBalance =
      partyFilter === 'All'
        ? assignedLots
        : assignedLots.filter((l) => samePartyId(l.partyId, partyFilter));

    if (isParty) {
      const userPid = String(user?.partyId || '').trim();
      const userPname = String(user?.partyName || '').trim().toLowerCase();
      const matchesPartyUserPayment = (p) => {
        const pid = String(p.partyId || '').trim();
        const pname = String(p.party || '').trim().toLowerCase();
        if (pname === 'owner') return false;
        if (!pid && ownerNamesSet.has(pname) && !partyNameSet.has(pname)) return false;
        if (userPid && pid) return pid === userPid;
        if (userPname && pname) return pname === userPname;
        return isVendorPartyPayment(p);
      };
      const { partyCompletedAmt, partyTotalBillAmt } = sumPartyLedgerLots(assignedLots);
      const receivedFromBusiness = pays
        .filter(matchesPartyUserPayment)
        .reduce((s, p) => s + Number(p.amount || 0), 0);
      const paidToBusiness = receiveds
        .filter(matchesPartyUserPayment)
        .reduce((s, p) => s + Number(p.amount || 0), 0);
      const completedNet = partyCompletedAmt - receivedFromBusiness + paidToBusiness;
      const balance = partyTotalBillAmt - receivedFromBusiness + paidToBusiness;
      return {
        balance,
        receivedFromBusiness,
        paidToBusiness,
        completedNet,
        totalAdvance: completedNet < 0 ? Math.abs(completedNet) : 0,
        hint:
          workspaceFilter === 'All'
            ? 'Overall ledger (Status filter does not change these totals).'
            : 'Overall for this workspace (Status filter does not change these totals).',
      };
    }

    if (partyFilter === 'All') {
      // Reconciled per-party aggregation (matches Parties page vendor accounting):
      // Each party's balance is evaluated independently. Advances of one party do NOT reduce what is owed to another party.
      const partyIdByLowerName = new Map();
      for (const party of parties) {
        const pid = String(party.id ?? party._id ?? '').trim();
        const lowerName = String(party.name || '').trim().toLowerCase();
        if (pid && lowerName && !partyIdByLowerName.has(lowerName)) {
          partyIdByLowerName.set(lowerName, pid);
        }
      }

      const lotsByParty = new Map();
      for (const l of lotsForBalance) {
        let pid = String(l.partyId ?? '').trim();
        if (!pid) {
          const lowerLotParty = String(l.partyName || '').trim().toLowerCase();
          pid = partyIdByLowerName.get(lowerLotParty) || '';
        }
        if (!lotsByParty.has(pid)) lotsByParty.set(pid, []);
        lotsByParty.get(pid).push(l);
      }

      const addAmt = (byId, byName, p, amt) => {
        if (p.partyId != null && String(p.partyId).trim() !== '') {
          const k = String(p.partyId);
          byId.set(k, (byId.get(k) || 0) + amt);
        } else {
          const k = String(p.party || '').trim().toLowerCase();
          byName.set(k, (byName.get(k) || 0) + amt);
        }
      };

      const paidByPartyId = new Map();
      const paidByPartyName = new Map();
      const receivedByPartyId = new Map();
      const receivedByPartyName = new Map();
      for (const p of pays.filter(isVendorPartyPayment)) {
        addAmt(paidByPartyId, paidByPartyName, p, Number(p.amount || 0));
      }
      for (const p of receiveds.filter(isVendorPartyPayment)) {
        addAmt(receivedByPartyId, receivedByPartyName, p, Number(p.amount || 0));
      }

      let totalCompletedPayable = 0;
      let totalOverallPayable = 0;
      let totalAdvance = 0;
      let totalPaidAll = 0;
      let totalReceivedAll = 0;

      for (const party of parties) {
        const pid = String(party.id ?? party._id ?? '');
        const lots = lotsByParty.get(pid) || [];
        const pname = String(party.name || '').trim().toLowerCase();

        const { partyCompletedAmt, partyTotalBillAmt } = sumPartyLedgerLots(lots);

        const totalPaid = (paidByPartyId.get(pid) || 0) + (paidByPartyName.get(pname) || 0);
        const receivedFromParty = (receivedByPartyId.get(pid) || 0) + (receivedByPartyName.get(pname) || 0);
        totalPaidAll += totalPaid;
        totalReceivedAll += receivedFromParty;

        const completedRem = partyCompletedAmt - totalPaid + receivedFromParty;
        const overallRem = partyTotalBillAmt - totalPaid + receivedFromParty;

        if (completedRem > 0) totalCompletedPayable += completedRem;
        else if (completedRem < 0) totalAdvance += Math.abs(completedRem);

        if (overallRem > 0) totalOverallPayable += overallRem;
      }

      return {
        balance: totalOverallPayable,
        receivedFromBusiness: totalPaidAll,
        paidToBusiness: totalReceivedAll,
        completedNet: totalCompletedPayable,
        totalAdvance,
        hint:
          workspaceFilter === 'All'
            ? isParty
              ? 'Overall ledger (Status filter does not change these totals).'
              : 'Sum of individual party payables (matches Parties page).'
            : isParty
              ? 'Overall for this workspace (Status filter does not change these totals).'
              : 'Overall for this workspace - matches individual party payables.',
      };
    }

    const party = parties.find((p) => samePartyId(p.id, partyFilter));
    const pname = (party?.name || '').trim();

    const { partyCompletedAmt, partyTotalBillAmt } = sumPartyLedgerLots(lotsForBalance);

    const receivedFromBusiness = pays
      .filter(
        (p) =>
          samePartyId(p.partyId, partyFilter) ||
          ((!p.partyId || String(p.partyId).trim() === '') &&
            pname &&
            String(p.party || '').trim().toLowerCase() === pname.toLowerCase())
      )
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    const paidToBusiness = receiveds
      .filter(
        (p) =>
          samePartyId(p.partyId, partyFilter) ||
          ((!p.partyId || String(p.partyId).trim() === '') &&
            pname &&
            String(p.party || '').trim().toLowerCase() === pname.toLowerCase())
      )
      .reduce((s, p) => s + Number(p.amount || 0), 0);

    return {
      balance: partyTotalBillAmt - receivedFromBusiness + paidToBusiness,
      receivedFromBusiness,
      paidToBusiness,
      completedNet: partyCompletedAmt - receivedFromBusiness + paidToBusiness,
      hint: pname
        ? isParty
          ? `${pname} - overall balance (bill - paid to you + you paid back). Status filter does not change this.`
          : `${pname}: overall = bill - paid to party + received from party. Status filter only filters the table.`
        : 'Bill - paid to party + received from party (overall; Status filter ignores summary).',
    };
  }, [
    partyFilter,
    assignedLots,
    ledgerPayments,
    parties,
    businessOwners,
    totals.billTotal,
    totals.completedAmount,
    dateRange,
    customRange,
    isAdmin,
    workspaceFilter,
    isParty,
    user?.partyId,
    user?.partyName,
  ]);
  const handleRowStatusChange = async (lot, newStatus) => {
    if (newStatus === 'Completed') {
      openEdit(lot, 'Completed');
      return;
    }
    if (isParty && getDisplayStatus(lot) === 'In Progress') {
      if (newStatus === 'In Progress') return;
      await Swal.fire({
        icon: 'info',
        title: 'Not available',
        text: 'From In Progress you can only submit this lot for review. You cannot move it back to not received.',
      });
      return;
    }
    if (isParty && adminLotNotDispatched(lot) && newStatus === 'In Progress') {
      await Swal.fire({
        icon: 'info',
        title: 'Not available',
        text: 'You cannot set this to In Progress until the business has sent the lot to you. Your status will move forward when that happens on the business side.',
      });
      return;
    }
    try {
      if (newStatus === 'Pending') {
        if ((lot.status || '').toLowerCase() !== 'pending') {
          await updateLot(lot.id, { status: 'pending', dispatchDate: '' }, lotWorkspaceOpts(lot));
        }
        await updatePartyEdit(
          lot.id,
          { overrideStatus: 'Pending', completeDate: '' },
          lotWorkspaceOpts(lot)
        );
        flashSavedLot(lot.id);
        return;
      }
      const lowerStatus = (lot.status || '').toLowerCase();
      if (lowerStatus !== 'dispatched') {
        await updateLot(
          lot.id,
          {
            status: 'dispatched',
            dispatchDate: toLocalYmd(),
          },
          lotWorkspaceOpts(lot)
        );
      }
      await updatePartyEdit(lot.id, { overrideStatus: 'In Progress' }, lotWorkspaceOpts(lot));
      flashSavedLot(lot.id);
    } catch (err) {
      await Swal.fire({
        icon: 'error',
        title: 'Status update failed',
        text: err?.message || 'Could not update lot status. Please try again.',
      });
    }
  };

  const handleDirectBillUpload = async (lot, file) => {
    setBillPicSavingLotId(lot.id);
    try {
      const cropped = await fileToFinalizedImage(file);
      await updatePartyEdit(lot.id, { receipt: cropped }, lotWorkspaceOpts(lot));
      patchLotReceipt?.(lot.id, cropped);
      flashSavedLot(lot.id);
    } catch (err) {
      await Swal.fire({
        icon: 'error',
        title: 'Could not upload bill',
        text: err?.message || 'Try a smaller JPG/PNG.',
      });
    } finally {
      setBillPicSavingLotId(null);
    }
  };

  const editingLot = ledgerLots.find((l) => l.id === editingId);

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

  const renderLotPicturesButton = (l, pe, options = {}) => {
    const extraStyle = options.extraStyle || {};
    const picsMax = lotPicturesMax(l);
    const hydrated = Array.isArray(pe.lotImages) && pe.lotImages.length > 0 ? pe.lotImages.length : null;
    const counted = Number(pe.lotImagesCount);
    const picsCount = hydrated != null ? hydrated : Number.isFinite(counted) && counted >= 0 ? counted : pe.hasLotImages ? null : 0;
    return (
      <button
        type="button"
        onClick={() => void openLotPictures(l)}
        title={`Lot pictures (max ${picsMax} - one per color)`}
        style={{
          fontSize: 11,
          fontWeight: 600,
          border: '1px solid var(--border, #E0E7FF)',
          background: 'var(--primary-bg, #eef2ff)',
          color: 'var(--primary, #3730a3)',
          cursor: 'pointer',
          padding: '3px 8px',
          borderRadius: 6,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          ...extraStyle,
        }}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <polyline points="21 15 16 10 5 21" />
        </svg>
        <span>Pictures</span>
        <span style={{
          background: picsCount == null || picsCount > 0 ? 'var(--purple, #4f46e5)' : 'var(--border, #c7d2fe)',
          color: picsCount == null || picsCount > 0 ? 'var(--on-purple-text, #ffffff)' : 'var(--text-secondary, #4338ca)',
          borderRadius: 999,
          padding: '1px 7px',
          fontSize: 10,
          fontWeight: 700,
          lineHeight: 1.4,
        }}>
          {picsCount != null ? `${picsCount}/${picsMax}` : `./${picsMax}`}
        </span>
      </button>
    );
  };

  return (
    <div>
      <div className="page-header pl-page-header">
        <div style={{ width: '100%' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
            <div className="page-title" style={{ margin: 0, padding: 0 }}>{isParty ? 'My Lots' : 'Party Ledger'}</div>
            <button
              type="button"
              onClick={() => setShowSummaryCards((prev) => !prev)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                fontSize: 12,
                fontWeight: 600,
                color: showSummaryCards ? 'var(--text-secondary, #475569)' : 'var(--primary, #1e40af)',
                border: '1px solid var(--border)',
                background: showSummaryCards ? 'var(--card-bg, #ffffff)' : 'var(--primary-bg, #eff6ff)',
                borderRadius: 20,
                padding: '5px 14px',
                minWidth: 126,
                cursor: 'pointer',
                boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
              title={showSummaryCards ? 'Hide summary stat cards for privacy' : 'Show summary stat cards'}
            >
              {showSummaryCards ? (
                <>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                  <span>Hide Summary</span>
                </>
              ) : (
                <>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                  <span>Show Summary</span>
                </>
              )}
            </button>
          </div>
          <div className="page-subtitle desktop-only-action" style={{ margin: 0, marginTop: 4 }}>
            {isAdmin
              ? 'All workspaces by default \u2014 filter by party, workspace, dates, and status'
              : 'Your assigned lots \u2014 update status, amounts, and completion details'}
          </div>
        </div>
      </div>
      {isAdmin && pendingRevisionRequestCount > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            background: 'var(--primary-bg, #fffbeb)',
            border: '1px solid var(--warning-bg, #fcd34d)',
            borderRadius: 10,
            padding: '12px 16px',
            marginBottom: 16,
          }}
        >
          <div style={{ fontSize: 13, color: 'var(--warning, #92400e)', fontWeight: 600 }}>
            {pendingRevisionRequestCount} bill change request
            {pendingRevisionRequestCount === 1 ? '' : 's'} pending party bill-change review.
          </div>
          <button
            type="button"
            className="btn btn-sm"
            style={{ background: 'var(--warning, #f59e0b)', color: '#111827', border: 'none', fontWeight: 700 }}
            onClick={jumpToPendingBillRevision}
          >
            Open request
          </button>
        </div>
      )}

      {/* Summary Cards */}
      {showSummaryCards && (
        <PLSummaryCards
          totals={totals}
          partyBalanceInfo={partyBalanceInfo}
          isParty={isParty}
        />
      )}

      {/* Tabs + Toolbar + Filters */}
      <PLToolbar
        ledgerLotsTab={ledgerLotsTab}
        setLedgerLotsTab={setLedgerLotsTab}
        otherLotsTabCount={otherLotsTabCount}
        completedLotsTabCount={completedLotsTabCount}
        viewMode={viewMode}
        setViewMode={setViewMode}
        search={search}
        setSearch={setSearch}
        searchField={searchField}
        setSearchField={setSearchField}
        resultCount={filtered.length}
        workspaceFilter={workspaceFilter}
        setWorkspaceFilter={setWorkspaceFilter}
        businessOwners={businessOwners}
        partyFilter={partyFilter}
        setPartyFilter={setPartyFilter}
        parties={parties}
        dateRange={dateRange}
        setDateRange={setDateRange}
        customStart={customStart}
        customEnd={customEnd}
        setCustomStart={setCustomStart}
        setCustomEnd={setCustomEnd}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        statusChipOptions={ledgerStatusChipOptions}
        componentFilter={componentFilter}
        setComponentFilter={setComponentFilter}
        isAdmin={isAdmin}
        isParty={isParty}
        onExportCsv={() => {
          if (!filtered.length) {
            Swal.fire({
              toast: true,
              position: 'top-end',
              icon: 'info',
              title: 'Export karne ke liye koi lot nahi hai',
              showConfirmButton: false,
              timer: 2000,
            });
            return;
          }
          const wsLabel = isParty
            ? 'My_Ledger'
            : workspaceFilter === 'All'
              ? 'All_Workspaces'
              : businessOwners.find(
                  (o) => String(o.id || o._id) === String(workspaceFilter)
                )?.name || 'Workspace';
          exportPartyLedgerCsv(filtered, {
            isParty,
            workspaceLabel: wsLabel,
            getPartyName: (pid) => parties.find((p) => String(p.id) === String(pid))?.name || '',
            includeWorkspace: Boolean(showWorkspaceCol),
            getWorkspaceFn: (l) => (showWorkspaceColForLot(l) ? workspaceNameForLot(l) : ''),
            getBillFn: (l) => {
              const pe = ledgerPartyEdits[l.id] || {};
              return isParty ? getPartyLedgerBillDisplay(pe) : getAdminLedgerOrBusinessBill(l, pe);
            },
            getStatusFn: (l) => getDisplayStatus(l),
            getAllotDateFn: (l) => getPartyAllotDate(l),
            getCompleteDateFn: (l) => getDisplayCompleteDate(l, ledgerPartyEdits[l.id] || {}),
          });
        }}
      />

      <div ref={listTopRef} />

      {/* Active Viewport View (Desktop Table OR Mobile Cards/Tiles — never double-mounted) */}
      {!isMobile ? (
        <PLDesktopTable
          filtered={filtered}
          paginatedLots={paginatedLots}
          ledgerTableColSpan={ledgerTableColSpan}
          ledgerPartyEdits={ledgerPartyEdits}
          isParty={isParty}
          isAdmin={isAdmin}
          showPartyNameCol={showPartyNameCol}
          showWorkspaceCol={showWorkspaceCol}
          highlightLotId={highlightLotId}
          recentlySavedLotId={recentlySavedLotId}
          billPicSavingLotId={billPicSavingLotId}
          getDisplayStatus={getDisplayStatus}
          getPartyNameLocal={getPartyNameLocal}
          getDisplayCompleteDate={getDisplayCompleteDate}
          getPartyAllotDate={getPartyAllotDate}
          showWorkspaceColForLot={showWorkspaceColForLot}
          workspaceNameForLot={workspaceNameForLot}
          openEdit={openEdit}
          handleRowStatusChange={handleRowStatusChange}
          savePartyLotReceiptFromFile={savePartyLotReceiptFromFile}
          removePartyLotReceipt={removePartyLotReceipt}
          setReceiptPreview={setReceiptPreview}
          setRevisionRequest={setRevisionRequest}
          setRevisionReview={setRevisionReview}
          renderLotPicturesButton={renderLotPicturesButton}
          getPartyLedgerBillNumeric={getPartyLedgerBillNumeric}
          pendingRevisionIsReal={pendingRevisionIsReal}
        />
      ) : viewMode === 'tile' ? (
        <PLMobileTiles
          filtered={filtered}
          paginatedLots={paginatedLots}
          ledgerPartyEdits={ledgerPartyEdits}
          isParty={isParty}
          isAdmin={isAdmin}
          showPartyNameCol={showPartyNameCol}
          getDisplayStatus={getDisplayStatus}
          getPartyNameLocal={getPartyNameLocal}
          getDisplayCompleteDate={getDisplayCompleteDate}
          getPartyAllotDate={getPartyAllotDate}
          showWorkspaceColForLot={showWorkspaceColForLot}
          workspaceNameForLot={workspaceNameForLot}
          highlightLotId={highlightLotId}
          recentlySavedLotId={recentlySavedLotId}
          openEdit={openEdit}
          handleRowStatusChange={handleRowStatusChange}
          handleDirectBillUpload={handleDirectBillUpload}
          setReceiptPreview={setReceiptPreview}
          setRevisionRequest={setRevisionRequest}
          setRevisionReview={setRevisionReview}
          renderLotPicturesButton={renderLotPicturesButton}
          getPartyLedgerBillNumeric={getPartyLedgerBillNumeric}
        />
      ) : (
        <PLMobileCards
          filtered={filtered}
          paginatedLots={paginatedLots}
          ledgerPartyEdits={ledgerPartyEdits}
          isParty={isParty}
          isAdmin={isAdmin}
          showPartyNameCol={showPartyNameCol}
          getDisplayStatus={getDisplayStatus}
          getPartyNameLocal={getPartyNameLocal}
          getDisplayCompleteDate={getDisplayCompleteDate}
          getPartyAllotDate={getPartyAllotDate}
          showWorkspaceColForLot={showWorkspaceColForLot}
          workspaceNameForLot={workspaceNameForLot}
          highlightLotId={highlightLotId}
          recentlySavedLotId={recentlySavedLotId}
          openEdit={openEdit}
          handleRowStatusChange={handleRowStatusChange}
          handleDirectBillUpload={handleDirectBillUpload}
          setReceiptPreview={setReceiptPreview}
          setRevisionRequest={setRevisionRequest}
          setRevisionReview={setRevisionReview}
          renderLotPicturesButton={renderLotPicturesButton}
          getPartyLedgerBillNumeric={getPartyLedgerBillNumeric}
        />
      )}

      {/* Pagination */}
      <PaginationFooter
        currentPage={safeCurrentPage}
        totalPages={totalPages}
        totalItems={filtered.length}
        pageStart={pageStart}
        pageSize={PAGE_SIZE}
        onPageChange={setCurrentPage}
        scrollTargetRef={listTopRef}
      />

      {/* Modals */}
      <PLEditModal
        editingId={editingId}
        editingLot={editingLot}
        editForm={editForm}
        setEditForm={setEditForm}
        ledgerEditKind={ledgerEditKind}
        ledgerSaving={ledgerSaving}
        ledgerFormErrors={ledgerFormErrors}
        setLedgerFormErrors={setLedgerFormErrors}
        handleSave={handleSave}
        onClose={() => {
          if (!ledgerSaving) {
            activeEditLotIdRef.current = null;
      setEditingId(null);
            setLedgerEditKind(null);
            setLedgerFormErrors({});
          }
        }}
        parties={parties}
        isParty={isParty}
        isAdmin={isAdmin}
        setReceiptPreview={setReceiptPreview}
        getDisplayStatus={getDisplayStatus}
        samePartyId={samePartyId}
      />

      <PLPicturesModal
        picsLot={picsLot}
        picsImages={picsImages}
        setPicsImages={setPicsImages}
        picsLoading={picsLoading}
        picsSaving={picsSaving}
        saveLotPictures={saveLotPictures}
        onClose={() => {
          if (!picsSaving) {
            setPicsLot(null);
            setPicsImages([]);
          }
        }}
        lotPicturesMax={lotPicturesMax}
      />

      <PLReceiptPreviewModal
        receiptPreview={receiptPreview}
        setReceiptPreview={setReceiptPreview}
        isParty={isParty}
        ledgerLots={ledgerLots}
        openEdit={openEdit}
        getDisplayStatus={getDisplayStatus}
      />

      <PLRevisionRequestModal
        revisionRequest={revisionRequest}
        setRevisionRequest={setRevisionRequest}
        revisionSaving={revisionSaving}
        submitRevisionRequest={submitRevisionRequest}
        ledgerPartyEdits={ledgerPartyEdits}
      />

      <PLRevisionReviewModal
        revisionReview={revisionReview}
        setRevisionReview={setRevisionReview}
        revisionReviewSaving={revisionReviewSaving}
        approveRevision={approveRevision}
        rejectRevision={rejectRevision}
        ledgerPartyEdits={ledgerPartyEdits}
        getPartyNameLocal={getPartyNameLocal}
        ownerSettlementForLot={ownerSettlementForLot}
      />
    </div>
  );
}
