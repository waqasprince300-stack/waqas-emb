import React, { useState, useMemo, useRef, useEffect, useCallback, lazy, Suspense } from 'react';
import Swal from 'sweetalert2';
import { useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import {
  billBelongsToWorkspace,
  computeOwnerBillNextDefaults,
  sortOwnerBillsNewestFirst,
} from '../utils/ownerBillDefaults';
import BusinessOwnerSwitcher from '../components/BusinessOwnerSwitcher';
import {
  Modal,
  StatusBadge as _StatusBadge,
  SearchBar,
  ConfirmDialog,
  PaginationFooter,
} from '../components/UI';
import LoaderDashboard from '../components/LoaderDashboard';
import {
  DateRangeSelect,
  isWithinDateRange,
  getWorkspaceLotDate,
  compareWorkspaceLots,
  compareBillableLotsNewestFirst,
  parseDateValue,
  toLocalYmd,
} from '../utils/dateFilters';
import { workspaceDisplayTitleForLot } from '../utils/businessWorkspace';
import { getBusinessBillAmount } from '../utils/partyBillPrivacy';
import { exportWorkspaceLotsCsv } from '../utils/csvExport';
import {
  rememberLotFormSave,
} from '../utils/lotFieldMemory';
import {
  STATUS_OPTIONS,
  lotSaveErrorToast,
  normalizeLotNumberKey,
  messageFromLotSaveError,
  hasPositiveBillAmount,
  checkIsCombinedDupatta,
  matchLotSearch,
} from '../utils/ghausiaHelpers';

// Sub-components
import LotForm from '../components/ghausia/LotForm';
import SummaryCards from '../components/ghausia/SummaryCards';
import BillableSection from '../components/ghausia/BillableSection';
import LotTableDesktop from '../components/ghausia/LotTableDesktop';
import LotMobileViews from '../components/ghausia/LotMobileViews';
import PaymentModal from '../components/ghausia/PaymentModal';
import CompleteBillModal from '../components/ghausia/CompleteBillModal';
import WorkspaceChooserModal from '../components/ledger/WorkspaceChooserModal';

const OwnerBillModal = lazy(() =>
  import(/* webpackChunkName: "owner-bill-modal" */ '../components/ledger/OwnerBillModal')
);
const OwnerBillsListModal = lazy(() =>
  import(/* webpackChunkName: "owner-bills-list-modal" */ '../components/ledger/OwnerBillsListModal')
);
import { LotStatusChips } from '../components/lots/LotVisuals';
import { pairLinkedLots, adminStatusShortLabel } from '../utils/lotStatusVisuals';
import { createOwnerSettledAmountLookup, scopedLinkedLotKey } from '../utils/lotKeyHelpers';
import { triggerPaymentCelebration } from '../utils/paymentFeedback';
import { isAutoOwnerLotSettlement, isOwnerPartyMatch } from '../utils/paymentDisplay';
import {
  computeWorkspaceOwnerReceivable,
  tallyTimestampInfo,
  parseTallyBaqayaAmount,
} from '../utils/ownerReceivable';
import useDebounce from '../hooks/useDebounce';
import useIsMobile from '../hooks/useIsMobile';
import apiService from '../services/api';

const modalLoadingFallback = (
  <div
    className="modal-overlay"
    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200 }}
  >
    <LoaderDashboard height={28} width={28} />
  </div>
);

export default function GhausiaCollection() {
  const isMobile = useIsMobile();
  const location = useLocation();
  const navigate = useNavigate();
  const {
    ghausiaLots,
    reportingLots,
    reportingPayments,
    reportingPartyEdits,
    reportingOwnerBills,
    addLot,
    updateLot,
    deleteLot,
    parties,
    getPartyName,
    partyEdits: partyEditsSingleWorkspace,
    payments: paymentsSingleWorkspace,
    addPayment,
    updatePartyEdit,
    initialDataLoading,
    scopedDataLoading,
    activeBusinessOwnerId,
    businessOwners,
    viewAllWorkspaces,
    selectBusinessOwner,
    selectAllWorkspacesView,
    refreshData,
    markLotsBilledLocally,
    revertLotsBilledLocally,
    applyOwnerBillSavedLocally,
    applyOwnerBillDeletedLocally,
    replaceWorkspaceOwnerBills,
  } = useApp();

  const collectionLots = useMemo(
    () => (viewAllWorkspaces ? reportingLots : ghausiaLots),
    [viewAllWorkspaces, reportingLots, ghausiaLots]
  );
  const payments = useMemo(
    () => (viewAllWorkspaces ? reportingPayments : paymentsSingleWorkspace),
    [viewAllWorkspaces, reportingPayments, paymentsSingleWorkspace]
  );
  const partyEdits = useMemo(
    () => (viewAllWorkspaces ? reportingPartyEdits : partyEditsSingleWorkspace),
    [viewAllWorkspaces, reportingPartyEdits, partyEditsSingleWorkspace]
  );

  /** API business owner id for a row (critical when viewing all workspaces) */
  const lotBizId = (lot) => String(lot?.businessOwnerId ?? activeBusinessOwnerId ?? '').trim();
  const PAGE_SIZE = 10;
  const [modal, setModal] = useState(null);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [lotSaving, setLotSaving] = useState(false);
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const lotSavingRef = useRef(false);
  const paymentSavingRef = useRef(false);
  const deleteLoadingRef = useRef(false);
  const partyChangeLocksRef = useRef(new Set());
  const [search, setSearch] = useState('');
  const [searchField, setSearchField] = useState('all');
  const debouncedSearch = useDebounce(search, 300);
  const [statusFilter, setStatusFilter] = useState('All');
  const [stuckLotIdsFilter, setStuckLotIdsFilter] = useState([]);
  const [partyFilter, setPartyFilter] = useState('All');
  const [componentFilter, setComponentFilter] = useState('All');
  const [dateRange, setDateRange] = useState('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [showSummaryCards, setShowSummaryCards] = useState(() => {
    return localStorage.getItem('hideLedgerSummary') !== 'true';
  });
  const customRange = useMemo(
    () => ({ start: customStart, end: customEnd }),
    [customStart, customEnd]
  );
  const [lotTableTab, setLotTableTab] = useState('others');
  const [viewMode, setViewMode] = useState('tile');
  const [payModal, setPayModal] = useState(false);
  const [payForm, setPayForm] = useState({
    type: 'Received',
    amount: '',
    party: 'Owner',
    date: '',
    note: '',
    linkedLot: '',
  });
  const [payErrors, setPayErrors] = useState({});
  const [completeBillModal, setCompleteBillModal] = useState(null);
  const [completeBillInput, setCompleteBillInput] = useState('');
  const [completeBillError, setCompleteBillError] = useState('');
  const completeBillResolveRef = useRef(null);
  const [completionPersistingLotId, setCompletionPersistingLotId] = useState(null);
  /** Lots currently being completed/settled — blocks a second concurrent trigger (no double entry). */
  const completingLotsRef = useRef(new Set());
  const [inlineSummaryBusy, setInlineSummaryBusy] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const lotsSectionTopRef = useRef(null);
  const [billableCollapsed, setBillableCollapsed] = useState(() => {
    return localStorage.getItem('ghausia_billable_collapsed') === 'true';
  });

  useEffect(() => {
    localStorage.setItem('ghausia_billable_collapsed', String(billableCollapsed));
  }, [billableCollapsed]);

  const [billableSearch, setBillableSearch] = useState('');
  const [highlightedBillableLotId, setHighlightedBillableLotId] = useState(null);
  const debouncedBillableSearch = useDebounce(billableSearch, 300);
  const [billablePage, setBillablePage] = useState(1);
  const BILLABLE_PAGE_SIZE = 5;
  /** Instant UI while complete/settle API calls finish (removed when server state catches up). */
  const [optimisticCompletions, setOptimisticCompletions] = useState({});
  /** Instant 0ms optimistic status & party dropdown patches on slow connections. */
  const [optimisticInlinePatches, setOptimisticInlinePatches] = useState({});
  const [recentlySavedLotId, setRecentlySavedLotId] = useState(null);
  const justSavedTimerRef = useRef(null);
  const lotFormDirtyRef = useRef(false);
  const openedBillDeepLinkRef = useRef('');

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

  const clearOptimisticInlinePatch = useCallback((lotKey) => {
    setOptimisticInlinePatches((prev) => {
      if (!prev[lotKey]) return prev;
      const next = { ...prev };
      delete next[lotKey];
      return next;
    });
  }, []);

  const confirmCloseLotModal = async () => {
    if (lotSaving) return false;
    if (!lotFormDirtyRef.current) return true;
    const res = await Swal.fire({
      icon: 'warning',
      title: 'Unsaved Lot Changes',
      text: 'Lot form mein tabdeeli abhi save nahi hui. Kya aap waqai band karna chahte hain?',
      showCancelButton: true,
      confirmButtonText: 'Haan, band karein',
      cancelButtonText: 'Wapas jayein',
      confirmButtonColor: '#dc2626',
    });
    return Boolean(res.isConfirmed);
  };

  const requestCloseLotModal = async () => {
    const allowed = await confirmCloseLotModal();
    if (!allowed) return;
    lotFormDirtyRef.current = false;
    setModal(null);
    setEditing(null);
  };

  useEffect(() => {
    if (!modal) lotFormDirtyRef.current = false;
  }, [modal]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const shouldViewAll = params.get('viewAll') === '1';
    const shouldReset = params.get('resetFilters') === '1';
    const actionParam = params.get('action');
    const statusParam = params.get('status');
    const tabParam = String(params.get('tab') || '').toLowerCase();
    const compParam = params.get('component') || params.get('componentType') || params.get('type');
    const q = params.get('search') || params.get('lotNo') || params.get('lotNumber');
    const stuckParam = params.get('stuckLotIds');

    let dirtyUrl = false;
    if (shouldViewAll && businessOwners?.length > 1) {
      selectAllWorkspacesView?.();
    }
    if (shouldReset) {
      setPartyFilter('All');
      setStatusFilter('All');
      setComponentFilter('All');
      setDateRange('all');
      setHighlightedBillableLotId(null);
      setStuckLotIdsFilter([]);
      params.delete('resetFilters');
      params.delete('search');
      params.delete('tab');
      params.delete('viewAll');
      dirtyUrl = true;
    }
    if (actionParam === 'new') {
      setEditing(null);
      setModal('form');
      params.delete('action');
      params.delete('t');
      dirtyUrl = true;
    }
    if (statusParam) {
      setStatusFilter(statusParam);
    }
    if (tabParam === 'completed' || tabParam === 'others') {
      setLotTableTab(tabParam);
    }
    if (compParam && ['main', 'dupatta'].includes(compParam.toLowerCase())) {
      setComponentFilter(compParam.toLowerCase());
    }
    if (q) {
      setSearch(q);
      setSearchField('all');
    }
    if (stuckParam) {
      setStuckLotIdsFilter(
        stuckParam.split(',').map((s) => s.trim()).filter(Boolean)
      );
    }
    if (dirtyUrl) {
      const nextSearch = params.toString();
      navigate(nextSearch ? `${location.pathname}?${nextSearch}` : location.pathname, {
        replace: true,
      });
    }
  }, [location.search, location.pathname, navigate, businessOwners?.length, selectAllWorkspacesView]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const openBillId = String(params.get('openBillId') || '').trim();
    if (!openBillId) {
      openedBillDeepLinkRef.current = '';
      return;
    }
    if (openedBillDeepLinkRef.current === openBillId) return;
    if (!Array.isArray(reportingOwnerBills) || reportingOwnerBills.length === 0) return;
    const billMatch = reportingOwnerBills.find(
      (b) => String(b.id || b._id || '') === openBillId
    );
    if (!billMatch) return;
    openedBillDeepLinkRef.current = openBillId;
    const targetOwner = String(
      params.get('billOwnerId') || billMatch.businessOwnerId || ''
    ).trim();
    if (targetOwner) {
      setBillTargetOwnerId(targetOwner);
      if (!viewAllWorkspaces && String(activeBusinessOwnerId || '') !== targetOwner) {
        selectBusinessOwner?.(targetOwner);
      }
    }
    setSelectedBillToView(billMatch);
    setShowOwnerBillModal(true);
    params.delete('openBillId');
    params.delete('billOwnerId');
    const nextSearch = params.toString();
    navigate(nextSearch ? `${location.pathname}?${nextSearch}` : location.pathname, {
      replace: true,
    });
  }, [
    location.search,
    location.pathname,
    navigate,
    reportingOwnerBills,
    viewAllWorkspaces,
    activeBusinessOwnerId,
    selectBusinessOwner,
  ]);

  const effectiveCollectionLots = useMemo(() => {
    const hasComp = Object.keys(optimisticCompletions).length > 0;
    const hasInline = Object.keys(optimisticInlinePatches).length > 0;
    if (!hasComp && !hasInline) return collectionLots;
    return collectionLots.map((l) => {
      const key = String(l.id);
      const inlinePatch = hasInline ? optimisticInlinePatches[key] : null;
      const compPatch = hasComp ? optimisticCompletions[key]?.lotPatch : null;
      if (!inlinePatch && !compPatch) return l;
      return { ...l, ...(inlinePatch || {}), ...(compPatch || {}) };
    });
  }, [collectionLots, optimisticCompletions, optimisticInlinePatches]);

  const effectivePayments = useMemo(() => {
    const pending = Object.values(optimisticCompletions)
      .map((o) => o.payment)
      .filter(Boolean);
    if (!pending.length) return payments;
    return [...payments, ...pending];
  }, [payments, optimisticCompletions]);

  const clearOptimisticCompletion = (lotKey) => {
    setOptimisticCompletions((prev) => {
      if (!prev[lotKey]) return prev;
      const next = { ...prev };
      delete next[lotKey];
      return next;
    });
  };

  const activeWorkspace = useMemo(() => {
    if (viewAllWorkspaces) return { name: 'All workspaces' };
    return businessOwners.find((o) => String(o.id || o._id) === String(activeBusinessOwnerId));
  }, [businessOwners, activeBusinessOwnerId, viewAllWorkspaces]);

  const dismissCompleteBillModal = () => {
    const resolve = completeBillResolveRef.current;
    completeBillResolveRef.current = null;
    setCompleteBillModal(null);
    setCompleteBillInput('');
    setCompleteBillError('');
    if (resolve) resolve(null);
  };

  const confirmCompleteBillModal = () => {
    const n = Number(completeBillInput);
    if (completeBillInput === '' || Number.isNaN(n) || n < 0) {
      setCompleteBillError('Enter a valid amount (0 or greater)');
      return;
    }
    const resolve = completeBillResolveRef.current;
    completeBillResolveRef.current = null;
    setCompleteBillModal(null);
    setCompleteBillInput('');
    setCompleteBillError('');
    if (resolve) resolve(n);
  };

  const promptBillAmountForCompletion = (lot, options = {}) =>
    new Promise((resolve) => {
      const unpaid = getOwnerUnpaidBalance(lot);
      const ov = options.billAmountOverride;
      const rawBill =
        ov !== undefined && ov !== null ? Number(ov) : Number(lot.billAmount || 0);
      completeBillResolveRef.current = resolve;
      const isCombDup = checkIsCombinedDupatta(lot);
      setCompleteBillInput(isCombDup ? '0' : (unpaid > 0 ? String(unpaid) : '0'));
      setCompleteBillError('');
      setCompleteBillModal({
        lot,
        fromBillable: !!options.fromBillable,
        billAmountOverride: options.billAmountOverride,
        unpaidBalance: unpaid,
        totalBill: rawBill,
      });
    });

  const persistLotCompletedWithPayment = async (lot, billAmount, options = {}) => {
    const { fromBillable = false } = options;
    const lotKey = String(lot.id);
    if (completingLotsRef.current.has(lotKey)) return;
    completingLotsRef.current.add(lotKey);
    setCompletionPersistingLotId(lot.id);

    const today = toLocalYmd();
    const existingLotBill = Number(lot.billAmount || 0);
    const enteredBill = Number(billAmount || 0);
    const resolvedLotBillAmount =
      fromBillable && existingLotBill > 0 ? existingLotBill : enteredBill;
    const lotUpdate = {
      status: 'completed',
      receivedBackDate: lot.receivedBackDate || today,
      billAmount: resolvedLotBillAmount,
    };

    const rawLotNum = String(lot.lotNumber || lot.lotNo || '').trim();
    const isReworkLot = Boolean(lot.isRework);
    const isReEditedLot = fromBillable && !!partyEdits[lot.id]?.amountChangeNote;
    const paymentAmount = Number(billAmount) || 0;
    const paymentType = 'Paid';

    const linkedLot = isReworkLot && rawLotNum ? `${rawLotNum} (Rework)` : rawLotNum;
    const partyName =
      (lot.partyName && String(lot.partyName).trim()) ||
      (lot.partyId ? getPartyName(lot.partyId) : '') ||
      '';
    const designNo = String(lot.designNo || '').trim() || '—';

    let optimisticPayment = null;
    if (paymentAmount > 0) {
      optimisticPayment = {
        id: `optimistic-${lotKey}-${Date.now()}`,
        type: paymentType,
        amount: paymentAmount,
        party: 'Owner',
        date: today,
        linkedLot,
        note: fromBillable
          ? (isReworkLot
            ? `Rework lot settled — Party: ${partyName || '—'}; Design: ${designNo}`
            : (isReEditedLot ? `Billable lot settled (difference) — Party: ${partyName || '—'}; Design: ${designNo}` : `Defective lot settled — Party: ${partyName || '—'}`))
          : (isReworkLot
            ? `Rework lot completed — Party: ${partyName || '—'}; Design: ${designNo}`
            : `Lot completed — Party: ${partyName || '—'}; Design: ${designNo}; Type: ${lot.itemType || lot.fabric || '—'}`),
        businessOwnerId: lotBizId(lot),
      };
    }

    setOptimisticCompletions((prev) => ({
      ...prev,
      [lotKey]: { lotPatch: lotUpdate, payment: optimisticPayment },
    }));

    try {
      try {
        await updateLot(lot.id, lotUpdate, { businessOwnerId: lotBizId(lot) });
      } catch (e) {
        clearOptimisticCompletion(lotKey);
        Swal.fire({ icon: 'error', title: 'Could not update lot', text: 'Please try again.' });
        return;
      }

      const partyEditPromise = updatePartyEdit(
        lot.id,
        {
          overrideStatus: 'Completed',
          completeDate: partyEdits[lot.id]?.completeDate || lot.receivedBackDate || today,
        },
        { businessOwnerId: lotBizId(lot) }
      ).catch((_e) => {
        console.error(_e);
      });

      let paymentPromise = Promise.resolve();
      if (paymentAmount > 0) {
        paymentPromise = addPayment(
          {
            type: paymentType,
            amount: paymentAmount,
            party: 'Owner',
            date: today,
            linkedLot,
            note: optimisticPayment?.note || (fromBillable
              ? (isReEditedLot ? `Billable lot settled (difference) — Party: ${partyName || '—'}; Design: ${designNo}` : `Defective lot settled — Party: ${partyName || '—'}`)
              : `Lot completed — Party: ${partyName || '—'}; Design: ${designNo}; Type: ${lot.itemType || lot.fabric || '—'}`),
          },
          { businessOwnerId: lotBizId(lot) }
        ).catch(() => {
          Swal.fire({
            icon: 'warning',
            title: 'Lot updated; payment failed',
            text: 'The lot was marked completed, but saving the payment failed. Add it manually if needed.',
          });
        });
      }

      await Promise.all([partyEditPromise, paymentPromise]);
      flashSavedLot(lot.id);
    } finally {
      completingLotsRef.current.delete(lotKey);
      setCompletionPersistingLotId(null);
      clearOptimisticCompletion(lotKey);
    }
  };

  const handleCompleteFromBillable = async (lot) => {
    const amount = await promptBillAmountForCompletion(lot, {
      fromBillable: true,
    });
    if (amount == null) return;
    await persistLotCompletedWithPayment(lot, amount, { fromBillable: true });
  };

  const recordOwnerReceivedForCompletedLot = async (lotRef, amount, paymentDate) => {
    const rawLotNum = String(lotRef.lotNumber || lotRef.lotNo || '').trim();
    const linkedLot = lotRef.isRework && rawLotNum ? `${rawLotNum} (Rework)` : rawLotNum;
    const partyName =
      (lotRef.partyName && String(lotRef.partyName).trim()) ||
      (lotRef.partyId ? getPartyName(lotRef.partyId) : '') ||
      '';
    const designNo = String(lotRef.designNo || '').trim() || '—';
    await addPayment(
      {
        type: 'Paid',
        amount: Number(amount),
        party: 'Owner',
        date: paymentDate,
        linkedLot,
        note: `${lotRef.isRework ? 'Rework lot completed' : 'Lot completed'} — Party: ${partyName || '—'}; Design: ${designNo}; Type: ${lotRef.itemType || lotRef.fabric || '—'}`,
      },
      { businessOwnerId: lotBizId(lotRef) }
    );
  };

  const setLotStatus = async (lot, newStatus) => {
    if (newStatus === 'dispatched' && !lot.partyId) {
      Swal.fire({ icon: 'warning', title: 'Select a Party', text: 'You must assign a party before dispatching this lot.' });
      return;
    }
    if (newStatus === 'completed') {
      const amount = await promptBillAmountForCompletion(lot);
      if (amount == null) return;
      await persistLotCompletedWithPayment(lot, amount);
      return;
    }

    const lotIdKey = String(lot?.id || '');
    const key = `status:${lotIdKey}`;
    if (!lotIdKey || partyChangeLocksRef.current.has(key)) return;
    partyChangeLocksRef.current.add(key);
    setInlineSummaryBusy(true);
    try {
      const today = toLocalYmd();
      const lotUpdate = { status: newStatus };
      if (newStatus === 'dispatched') {
        lotUpdate.dispatchDate = today;
        lotUpdate.dispatchedAt = new Date().toISOString();
      }
      if (newStatus === 'received back') {
        lotUpdate.receivedBackDate = lot.receivedBackDate || today;
        lotUpdate.completionApprovedAt = new Date().toISOString();
      }
      if (newStatus === 'rejected') lotUpdate.rejectedDate = today;
      if (newStatus === 'pending approval') {
        lotUpdate.pendingReviewSubmittedAt = new Date().toISOString();
      }

      setOptimisticInlinePatches((prev) => ({
        ...prev,
        [lotIdKey]: lotUpdate,
      }));

      try {
        await updateLot(lot.id, lotUpdate, { businessOwnerId: lotBizId(lot) });
        flashSavedLot(lot.id);
      } catch (e) {
        clearOptimisticInlinePatch(lotIdKey);
        Swal.fire({ icon: 'error', title: 'Could not update lot', text: 'Please try again.' });
        return;
      }

      const ledgerStatus =
        newStatus === 'dispatched'
          ? 'In Progress'
          : newStatus === 'received back'
            ? 'Received Back'
            : newStatus;
      const partyEditPatch = { overrideStatus: ledgerStatus };
      if (newStatus === 'received back') {
        partyEditPatch.completeDate =
          partyEdits[lot.id]?.completeDate || lot.receivedBackDate || today;
      } else if (['pending', 'dispatched', 'rejected'].includes(newStatus)) {
        partyEditPatch.completeDate = '';
      }
      try {
        await updatePartyEdit(
          lot.id,
          partyEditPatch,
          { businessOwnerId: lotBizId(lot) }
        );
      } catch (e) {
        console.error(e);
      }
    } finally {
      clearOptimisticInlinePatch(lotIdKey);
      partyChangeLocksRef.current.delete(key);
      setInlineSummaryBusy(false);
    }
  };

  const partyMap = useMemo(
    () => new Map((parties || []).map((p) => [String(p?.id), String(p?.name || '').toLowerCase()])),
    [parties]
  );

  const isLotCompletedOrBilled = useCallback(
    (l) => String(l?.status || '').trim().toLowerCase() === 'completed',
    []
  );

  // ─── Filtered & Paginated Lots ───
  const filtered = useMemo(() => {
    const list = effectiveCollectionLots.filter((l) => {
      if (highlightedBillableLotId && String(l.id) !== String(highlightedBillableLotId)) return false;
      if (componentFilter === 'dupatta' && l.suitComponent !== 'dupatta') return false;
      if (componentFilter === 'main' && l.suitComponent === 'dupatta') return false;
      if (!matchLotSearch(l, debouncedSearch, searchField, partyMap)) return false;
      if (partyFilter !== 'All' && String(l.partyId || '') !== String(partyFilter)) return false;
      if (stuckLotIdsFilter.length > 0 && !stuckLotIdsFilter.includes(String(l.id))) return false;
      if (
        !isWithinDateRange(
          getWorkspaceLotDate(l),
          dateRange,
          customRange
        )
      )
        return false;
      const isCompleted = isLotCompletedOrBilled(l);
      if (lotTableTab === 'completed') return isCompleted;
      if (isCompleted) return false;
      return statusFilter === 'All' || l.status === statusFilter;
    });
    return pairLinkedLots([...list].sort((a, b) => compareWorkspaceLots(a, b)));
  }, [
    effectiveCollectionLots,
    debouncedSearch,
    searchField,
    partyMap,
    componentFilter,
    partyFilter,
    dateRange,
    customRange,
    statusFilter,
    stuckLotIdsFilter,
    lotTableTab,
    highlightedBillableLotId,
    isLotCompletedOrBilled,
  ]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const pageStart = (safeCurrentPage - 1) * PAGE_SIZE;
  const paginatedLots = filtered.slice(pageStart, pageStart + PAGE_SIZE);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, searchField, componentFilter, partyFilter, dateRange, customRange, statusFilter, stuckLotIdsFilter, lotTableTab, viewAllWorkspaces]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const visibleLots = useMemo(
    () =>
      effectiveCollectionLots.filter((l) => {
        if (componentFilter === 'dupatta' && l.suitComponent !== 'dupatta') return false;
        if (componentFilter === 'main' && l.suitComponent === 'dupatta') return false;
        if (partyFilter !== 'All' && String(l.partyId || '') !== String(partyFilter)) return false;
        return isWithinDateRange(
          getWorkspaceLotDate(l),
          dateRange,
          customRange
        );
      }),
    [effectiveCollectionLots, componentFilter, partyFilter, dateRange, customRange]
  );

  const completedLotsCount = useMemo(
    () => {
      let lots = visibleLots;
      if (highlightedBillableLotId) {
        lots = lots.filter(l => String(l.id) === String(highlightedBillableLotId));
      }
      if (stuckLotIdsFilter.length > 0) {
        lots = lots.filter(l => stuckLotIdsFilter.includes(String(l.id)));
      }
      return lots.filter(isLotCompletedOrBilled).length;
    },
    [visibleLots, highlightedBillableLotId, stuckLotIdsFilter, isLotCompletedOrBilled]
  );
  const otherLotsCount = useMemo(() => {
    let lots = visibleLots;
    if (highlightedBillableLotId) {
      lots = lots.filter(l => String(l.id) === String(highlightedBillableLotId));
    }
    if (stuckLotIdsFilter.length > 0) {
      lots = lots.filter(l => stuckLotIdsFilter.includes(String(l.id)));
    }
    return lots.filter((l) => !isLotCompletedOrBilled(l)).length;
  }, [visibleLots, highlightedBillableLotId, stuckLotIdsFilter, isLotCompletedOrBilled]);
  const othersTabStatusLabel =
    statusFilter === 'All'
      ? 'Others'
      : statusFilter
        .split(' ')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
  const othersTabCount = useMemo(() => {
    let lots = visibleLots;
    if (highlightedBillableLotId) {
      lots = lots.filter(l => String(l.id) === String(highlightedBillableLotId));
    }
    if (stuckLotIdsFilter.length > 0) {
      lots = lots.filter(l => stuckLotIdsFilter.includes(String(l.id)));
    }
    if (statusFilter === 'All') return otherLotsCount;
    return lots.filter((l) => !isLotCompletedOrBilled(l) && l.status === statusFilter).length;
  }, [visibleLots, statusFilter, otherLotsCount, highlightedBillableLotId, stuckLotIdsFilter, isLotCompletedOrBilled]);
  const othersTabHint =
    statusFilter === 'All'
      ? 'Pending, dispatched, and received back (not completed)'
      : `${othersTabStatusLabel} lots in the current filters`;

  // Search-aware tab counts so tab badge numbers match search queries
  const searchOthersCount = useMemo(() => {
    if (!debouncedSearch.trim()) return othersTabCount;
    let lots = visibleLots.filter((l) => !isLotCompletedOrBilled(l));
    if (highlightedBillableLotId) {
      lots = lots.filter(l => String(l.id) === String(highlightedBillableLotId));
    }
    if (stuckLotIdsFilter.length > 0) {
      lots = lots.filter(l => stuckLotIdsFilter.includes(String(l.id)));
    }
    if (statusFilter !== 'All') {
      lots = lots.filter(l => l.status === statusFilter);
    }
    return lots.filter(l => matchLotSearch(l, debouncedSearch, searchField, partyMap)).length;
  }, [visibleLots, highlightedBillableLotId, stuckLotIdsFilter, statusFilter, debouncedSearch, searchField, partyMap, othersTabCount, isLotCompletedOrBilled]);

  const searchCompletedCount = useMemo(() => {
    if (!debouncedSearch.trim()) return completedLotsCount;
    let lots = visibleLots.filter(isLotCompletedOrBilled);
    if (highlightedBillableLotId) {
      lots = lots.filter(l => String(l.id) === String(highlightedBillableLotId));
    }
    if (stuckLotIdsFilter.length > 0) {
      lots = lots.filter(l => stuckLotIdsFilter.includes(String(l.id)));
    }
    return lots.filter(l => matchLotSearch(l, debouncedSearch, searchField, partyMap)).length;
  }, [visibleLots, highlightedBillableLotId, stuckLotIdsFilter, debouncedSearch, searchField, partyMap, completedLotsCount, isLotCompletedOrBilled]);

  const displayOthersTabCount = debouncedSearch.trim() ? searchOthersCount : othersTabCount;
  const displayCompletedLotsCount = debouncedSearch.trim() ? searchCompletedCount : completedLotsCount;

  /** One-tap status chips: counts respect every filter except the status filter itself. */
  const statusChipOptions = useMemo(() => {
    let lots = visibleLots.filter((l) => !isLotCompletedOrBilled(l));
    if (highlightedBillableLotId) {
      lots = lots.filter((l) => String(l.id) === String(highlightedBillableLotId));
    }
    if (stuckLotIdsFilter.length > 0) {
      lots = lots.filter((l) => stuckLotIdsFilter.includes(String(l.id)));
    }
    if (debouncedSearch.trim()) {
      lots = lots.filter((l) => matchLotSearch(l, debouncedSearch, searchField, partyMap));
    }
    const counts = {};
    for (const l of lots) {
      const s = String(l.status || '').trim().toLowerCase();
      counts[s] = (counts[s] || 0) + 1;
    }
    return [
      { value: 'All', label: 'Sab', count: lots.length },
      ...STATUS_OPTIONS.filter((s) => s !== 'completed').map((s) => ({
        value: s,
        label: adminStatusShortLabel(s),
        count: counts[s] || 0,
      })),
    ];
  }, [visibleLots, highlightedBillableLotId, stuckLotIdsFilter, debouncedSearch, searchField, partyMap, isLotCompletedOrBilled]);

  // Selected billable lot object
  const highlightedLot = useMemo(() => {
    if (!highlightedBillableLotId) return null;
    return effectiveCollectionLots.find(l => String(l.id) === String(highlightedBillableLotId)) || null;
  }, [highlightedBillableLotId, effectiveCollectionLots]);

  // Check if matches exist without highlighted billable lot filter
  const matchesWithoutHighlight = useMemo(() => {
    if (!highlightedBillableLotId || !debouncedSearch.trim()) return 0;
    return effectiveCollectionLots.filter(l => {
      if (componentFilter === 'dupatta' && l.suitComponent !== 'dupatta') return false;
      if (componentFilter === 'main' && l.suitComponent === 'dupatta') return false;
      if (lotTableTab === 'completed' && !isLotCompletedOrBilled(l)) return false;
      if (lotTableTab === 'others' && isLotCompletedOrBilled(l)) return false;
      return matchLotSearch(l, debouncedSearch, searchField, partyMap);
    }).length;
  }, [highlightedBillableLotId, debouncedSearch, searchField, partyMap, effectiveCollectionLots, lotTableTab, componentFilter, isLotCompletedOrBilled]);

  // Check if search query matches lots in the other tab
  const otherTabMatchCount = useMemo(() => {
    if (!debouncedSearch.trim()) return 0;
    const targetStatus = lotTableTab === 'others' ? 'completed' : 'others';
    return effectiveCollectionLots.filter(l => {
      if (componentFilter === 'dupatta' && l.suitComponent !== 'dupatta') return false;
      if (componentFilter === 'main' && l.suitComponent === 'dupatta') return false;
      const isCompleted = isLotCompletedOrBilled(l);
      if (targetStatus === 'completed' && !isCompleted) return false;
      if (targetStatus === 'others' && isCompleted) return false;
      return matchLotSearch(l, debouncedSearch, searchField, partyMap);
    }).length;
  }, [debouncedSearch, searchField, partyMap, effectiveCollectionLots, lotTableTab, componentFilter, isLotCompletedOrBilled]);

  // Filter clear callbacks
  const handleClearSearch = useCallback(() => {
    setSearch('');
    setSearchField('all');
  }, []);

  const handleClearHighlightedLot = useCallback(() => {
    setHighlightedBillableLotId(null);
  }, []);

  const handleClearPartyFilter = useCallback(() => {
    setPartyFilter('All');
  }, []);

  const handleClearComponentFilter = useCallback(() => {
    setComponentFilter('All');
  }, []);

  const handleClearStatusFilter = useCallback(() => {
    setStatusFilter('All');
  }, []);

  const handleClearDateRange = useCallback(() => {
    setDateRange('all');
  }, []);

  const handleResetAllFilters = useCallback(() => {
    setSearch('');
    setSearchField('all');
    setPartyFilter('All');
    setComponentFilter('All');
    setStatusFilter('All');
    setDateRange('all');
    setStuckLotIdsFilter([]);
    setHighlightedBillableLotId(null);
  }, []);

  // ─── Owner Bill & Settle Integration State ───
  const [showOwnerBillModal, setShowOwnerBillModal] = useState(false);
  const [showBillsHistoryModal, setShowBillsHistoryModal] = useState(false);
  const [selectedBillToView, setSelectedBillToView] = useState(null);
  const [focusPostBillOnOpen, setFocusPostBillOnOpen] = useState(false);
  const [returnToBillsHistory, setReturnToBillsHistory] = useState(false);
  const [billableWorkspaceFilter, setBillableWorkspaceFilter] = useState('all');
  const [billTargetOwnerId, setBillTargetOwnerId] = useState('');
  const [workspaceChooserMode, setWorkspaceChooserMode] = useState(null);

  useEffect(() => {
    setBillableWorkspaceFilter('all');
  }, [viewAllWorkspaces, activeBusinessOwnerId]);

  const primaryOwnerId = useMemo(
    () =>
      businessOwners && businessOwners.length > 0
        ? String(businessOwners[0].id || businessOwners[0]._id || '').trim()
        : '',
    [businessOwners]
  );

  const activeBillOwnerId = useMemo(() => {
    if (!viewAllWorkspaces && activeBusinessOwnerId) {
      return String(activeBusinessOwnerId);
    }
    if (billTargetOwnerId) return String(billTargetOwnerId);
    return primaryOwnerId;
  }, [viewAllWorkspaces, activeBusinessOwnerId, billTargetOwnerId, primaryOwnerId]);

  const modalOwnerId = useMemo(() => {
    const billBiz = String(
      selectedBillToView?.businessOwnerId?._id ?? selectedBillToView?.businessOwnerId ?? ''
    ).trim();
    if (billBiz) return billBiz;
    if (viewAllWorkspaces && billTargetOwnerId) return String(billTargetOwnerId);
    return activeBillOwnerId;
  }, [selectedBillToView, viewAllWorkspaces, billTargetOwnerId, activeBillOwnerId]);

  // Live workspace Owner Bills map derived directly from AppContext (zero stale sessionStorage reads)
  const allWorkspaceBillsMap = useMemo(() => {
    const map = {};
    for (const o of businessOwners || []) {
      const oid = String(o.id || o._id || '').trim();
      if (!oid) continue;
      const isPrimary = oid === primaryOwnerId;
      const wsBills = sortOwnerBillsNewestFirst(
        (reportingOwnerBills || []).filter((b) =>
          billBelongsToWorkspace(b, oid, { isPrimary })
        )
      );
      const wsPays = (effectivePayments || []).filter((p) => {
        const pBiz = String(p.businessOwnerId || p.ownerWorkspaceId || '').trim();
        return pBiz ? pBiz === oid : isPrimary;
      });
      map[oid] = {
        bills: wsBills,
        defaults: computeOwnerBillNextDefaults(wsBills, wsPays),
      };
    }
    return map;
  }, [businessOwners, primaryOwnerId, reportingOwnerBills, effectivePayments]);

  const ownerBills = useMemo(() => {
    if (activeBillOwnerId && allWorkspaceBillsMap[activeBillOwnerId]) {
      return allWorkspaceBillsMap[activeBillOwnerId].bills;
    }
    if (!activeBillOwnerId) return [];
    const isPrimary = !primaryOwnerId || activeBillOwnerId === primaryOwnerId;
    return (reportingOwnerBills || []).filter((b) =>
      billBelongsToWorkspace(b, activeBillOwnerId, { isPrimary })
    );
  }, [activeBillOwnerId, primaryOwnerId, allWorkspaceBillsMap, reportingOwnerBills]);

  const ownerBillsDefaults = useMemo(() => {
    if (activeBillOwnerId && allWorkspaceBillsMap[activeBillOwnerId]) {
      return allWorkspaceBillsMap[activeBillOwnerId].defaults;
    }
    return computeOwnerBillNextDefaults(ownerBills, effectivePayments);
  }, [activeBillOwnerId, allWorkspaceBillsMap, ownerBills, effectivePayments]);

  const fetchOwnerBills = useCallback(async (explicitOwnerId = '') => {
    const targets = [];
    if (explicitOwnerId) {
      targets.push(String(explicitOwnerId));
    } else if (viewAllWorkspaces && businessOwners && businessOwners.length > 1) {
      businessOwners.forEach((o) => {
        const oid = String(o.id || o._id || '').trim();
        if (oid) targets.push(oid);
      });
    } else if (activeBillOwnerId) {
      targets.push(activeBillOwnerId);
    }
    if (targets.length === 0) return;

    await Promise.all(
      targets.map(async (oid) => {
        try {
          const res = await apiService.getOwnerBills(oid);
          if (Array.isArray(res?.bills)) {
            replaceWorkspaceOwnerBills?.(oid, res.bills);
          }
        } catch (_) {
          // Ignore background bill sync errors silently
        }
      })
    );
  }, [activeBillOwnerId, viewAllWorkspaces, businessOwners, replaceWorkspaceOwnerBills]);

  // ─── Billable Lots (Strictly 'received back' and unbilled; newest approved always on top) ───
  const billable = useMemo(
    () =>
      effectiveCollectionLots
        .filter((l) => {
          if (l.status !== 'received back') return false;
          if (l.ownerBillId || l.billedInBillNo) return false;
          if (viewAllWorkspaces) return true;
          const matchesOwner =
            !activeBillOwnerId ||
            !l.businessOwnerId ||
            String(l.businessOwnerId) === String(activeBillOwnerId);
          return matchesOwner;
        })
        .sort((a, b) => compareBillableLotsNewestFirst(a, b)),
    [effectiveCollectionLots, activeBillOwnerId, viewAllWorkspaces]
  );

  const getOwnerSettledAmount = useMemo(
    () => createOwnerSettledAmountLookup(payments, primaryOwnerId),
    [payments, primaryOwnerId]
  );

  const getOwnerUnpaidBalance = useCallback(
    (lot) => {
      const expectedAmount = getBusinessBillAmount(lot);
      const totalSettled = getOwnerSettledAmount(lot);
      return Math.max(0, expectedAmount - totalSettled);
    },
    [getOwnerSettledAmount]
  );

  const modalOwnerWorkspace = useMemo(
    () => (businessOwners || []).find((o) => String(o.id || o._id) === String(modalOwnerId)) || null,
    [businessOwners, modalOwnerId]
  );

  const modalOwnerName = useMemo(() => {
    if (modalOwnerWorkspace?.name) return modalOwnerWorkspace.name;
    if (!viewAllWorkspaces && activeWorkspace?.name && activeWorkspace.name !== 'All workspaces') {
      return activeWorkspace.name;
    }
    return 'Owner';
  }, [modalOwnerWorkspace, viewAllWorkspaces, activeWorkspace]);

  const modalOwnerBills = useMemo(() => {
    if (modalOwnerId && allWorkspaceBillsMap[modalOwnerId]?.bills) {
      return allWorkspaceBillsMap[modalOwnerId].bills;
    }
    return ownerBills;
  }, [modalOwnerId, allWorkspaceBillsMap, ownerBills]);

  const modalFirstBillAnchorMs = useMemo(() => {
    const finalized = (modalOwnerBills || []).filter((b) => b.status !== 'draft');
    const times = finalized
      .map((b) => parseDateValue(b.createdAt || b.date)?.getTime() || 0)
      .filter((t) => Number.isFinite(t) && t > 0);
    return times.length > 0 ? Math.min(...times) : null;
  }, [modalOwnerBills]);

  const modalInitialPreviousBalance = useMemo(() => {
    const finalized = (modalOwnerBills || []).filter((b) => b.status !== 'draft');
    if (finalized.length > 0) {
      const sorted = [...finalized].sort((a, b) => {
        const bd = Number(b.bookNo || 1) - Number(a.bookNo || 1);
        if (bd !== 0) return bd;
        return Number(b.billNo || 0) - Number(a.billNo || 0);
      });
      if (sorted[0]?.grandTotalBaqaya != null) {
        return Number(sorted[0].grandTotalBaqaya);
      }
    }
    const tallyPayments = (effectivePayments || []).filter((p) => {
      const pBiz = String(p.businessOwnerId || p.ownerWorkspaceId || '').trim();
      const matchesBiz = !modalOwnerId
        ? true
        : pBiz
          ? pBiz === String(modalOwnerId)
          : String(modalOwnerId) === primaryOwnerId;
      return p.type === 'Tally' && matchesBiz;
    });
    const sortedTally = [...tallyPayments].sort((a, b) => {
      const ia = tallyTimestampInfo(a);
      const ib = tallyTimestampInfo(b);
      if (ib.sortMs !== ia.sortMs) return ib.sortMs - ia.sortMs;
      return ib.createdMs - ia.createdMs;
    });
    for (const t of sortedTally) {
      const amt = parseTallyBaqayaAmount(t);
      if (amt != null) return amt;
    }
    return 0;
  }, [modalOwnerBills, effectivePayments, modalOwnerId, primaryOwnerId]);

  const ownerPaymentsForBill = useMemo(() => {
    const ownerNameLower = String(modalOwnerName || '').trim().toLowerCase();
    return payments.filter((p) => {
      if (p.type !== 'Received') return false;
      const isOwnerParty = isOwnerPartyMatch(p, {
        allowEmpty: true,
        ownerName: ownerNameLower,
      });
      const pBiz = String(p.businessOwnerId?._id ?? p.businessOwnerId ?? '').trim();
      const matchesBiz =
        !modalOwnerId ||
        (pBiz
          ? pBiz === String(modalOwnerId)
          : businessOwners.length <= 1 || String(modalOwnerId) === primaryOwnerId);
      return isOwnerParty && matchesBiz;
    });
  }, [payments, modalOwnerId, modalOwnerName, businessOwners.length, primaryOwnerId]);

  const allWorkspaceBillableLots = useMemo(() => {
    const isTargetPrimary = !modalOwnerId || String(modalOwnerId) === primaryOwnerId;
    return billable
      .filter((l) =>
        !modalOwnerId ||
        !l.businessOwnerId ||
        String(l.businessOwnerId) === String(modalOwnerId) ||
        (!l.businessOwnerId && isTargetPrimary)
      )
      .map((l) => ({
        ...l,
        _ownerSettledAmount: getOwnerSettledAmount(l),
      }));
  }, [billable, modalOwnerId, primaryOwnerId, getOwnerSettledAmount]);

  const directCompletedUnbilledForModal = useMemo(() => {
    const isTargetPrimary = !modalOwnerId || String(modalOwnerId) === primaryOwnerId;
    return effectiveCollectionLots
      .filter((l) => {
        if (String(l.status || '').toLowerCase().trim() !== 'completed') return false;
        if (l.ownerBillId || l.billedInBillNo) return false;
        if (checkIsCombinedDupatta(l)) return false;
        const lBiz = String(l.businessOwnerId || '').trim();
        const matchesBiz = !modalOwnerId
          ? true
          : lBiz
            ? lBiz === String(modalOwnerId)
            : isTargetPrimary;
        if (!matchesBiz) return false;
        if (modalFirstBillAnchorMs) {
          const doneMs =
            parseDateValue(
              l.completionApprovedAt || l.receivedBackDate || l.updatedAt || l.createdAt
            )?.getTime() || 0;
          if (Number.isFinite(doneMs) && doneMs > 0 && doneMs < modalFirstBillAnchorMs) {
            return false;
          }
        }
        return true;
      })
      .map((l) => ({ ...l, _isDirectCompletedUnbilled: true, _ownerSettledAmount: 0 }));
  }, [effectiveCollectionLots, modalOwnerId, primaryOwnerId, modalFirstBillAnchorMs]);

  const modalCandidateLots = useMemo(() => {
    if (!selectedBillToView) {
      return [...allWorkspaceBillableLots, ...directCompletedUnbilledForModal];
    }
    const inBillIds = new Set(
      (selectedBillToView.lots || []).map((b) => String(b.lotId || b._id || b.id || '')).filter(Boolean)
    );
    const billLotsFormatted = (selectedBillToView.lots || []).map((bLot) => {
      const found = effectiveCollectionLots.find(
        (l) => String(l.id || l._id) === String(bLot.lotId || bLot._id || bLot.id)
      );
      return (
        found || {
          _id: bLot.lotId,
          id: bLot.lotId,
          lotNo: bLot.lotNo,
          lotNumber: bLot.lotNo,
          designNo: bLot.designNo,
          suitQuantity: bLot.quantity,
          rate: bLot.rate,
          billAmount: bLot.amount,
          status: 'completed',
          ownerBillId: selectedBillToView.id || selectedBillToView._id,
          billedInBillNo: selectedBillToView.billNo,
        }
      );
    });
    const extraDirect = directCompletedUnbilledForModal.filter(
      (l) => !inBillIds.has(String(l.id || l._id))
    );
    return [...billLotsFormatted, ...allWorkspaceBillableLots, ...extraDirect];
  }, [
    selectedBillToView,
    allWorkspaceBillableLots,
    directCompletedUnbilledForModal,
    effectiveCollectionLots,
  ]);

  const activeBillOwnerName = useMemo(() => {
    if (!viewAllWorkspaces && activeWorkspace?.name && activeWorkspace.name !== 'All workspaces') {
      return activeWorkspace.name;
    }
    const matched = businessOwners?.find(
      (o) => String(o.id || o._id) === String(activeBillOwnerId)
    );
    return matched?.name || 'Owner';
  }, [viewAllWorkspaces, activeWorkspace, businessOwners, activeBillOwnerId]);

  const getOwnerBillableAmount = (lot) => getBusinessBillAmount(lot);
  const isCombinedDupatta = checkIsCombinedDupatta;
  const renderOwnerBillableAmount = (l) => {
    if (isCombinedDupatta(l)) {
      return (
        <span style={{ fontSize: 11, color: 'var(--warning, #d97706)', fontWeight: 600, background: 'var(--warning-bg, #fffbeb)', padding: '2px 8px', borderRadius: 12 }}>
          Combined Bill
        </span>
      );
    }
    return `Rs${getOwnerBillableAmount(l).toLocaleString()}`;
  };

  const renderOwnerUnpaidBalance = (l) => {
    if (isCombinedDupatta(l)) {
      return (
        <span style={{ fontSize: 11, color: 'var(--warning, #d97706)', fontWeight: 600, background: 'var(--warning-bg, #fffbeb)', padding: '2px 8px', borderRadius: 12 }}>
          Combined Bill
        </span>
      );
    }
    return `Rs${getOwnerUnpaidBalance(l).toLocaleString()}`;
  };
  const billableTotal = billable.reduce((s, l) => s + getOwnerUnpaidBalance(l), 0);

  const allBillableLotsAllWorkspaces = useMemo(
    () =>
      (reportingLots || [])
        .map((l) => {
          const opt = optimisticCompletions[String(l.id)];
          return opt?.lotPatch ? { ...l, ...opt.lotPatch } : l;
        })
        .filter(
          (l) =>
            l.status === 'received back' &&
            !l.ownerBillId &&
            !l.billedInBillNo
        ),
    [reportingLots, optimisticCompletions]
  );

  const billableWorkspaceSummaries = useMemo(() => {
    const paymentsPoolForAll = viewAllWorkspaces ? effectivePayments : reportingPayments;
    const settledLookup = createOwnerSettledAmountLookup(paymentsPoolForAll, primaryOwnerId);
    return (businessOwners || []).map((o) => {
      const oid = String(o.id || o._id || '').trim();
      const isPrimary = oid === primaryOwnerId;
      const wsLots = allBillableLotsAllWorkspaces.filter((l) =>
        l.businessOwnerId ? String(l.businessOwnerId) === oid : isPrimary
      );
      const wsTotal = wsLots.reduce((s, l) => {
        const expected = getBusinessBillAmount(l);
        const settled = settledLookup(l);
        return s + Math.max(0, expected - settled);
      }, 0);

      const wsBills = allWorkspaceBillsMap[oid]?.bills || [];
      const finalized = wsBills.filter((b) => b.status !== 'draft');
      const sortedFinalized = [...finalized].sort((a, b) => {
        const bd = Number(b.bookNo || 1) - Number(a.bookNo || 1);
        if (bd !== 0) return bd;
        return Number(b.billNo || 0) - Number(a.billNo || 0);
      });
      return {
        id: oid,
        oid,
        name: o.name || 'Owner',
        lots: wsLots,
        count: wsLots.length,
        billableCount: wsLots.length,
        total: wsTotal,
        billableTotal: wsTotal,
        billsCount: finalized.length,
        latestBill: sortedFinalized[0] || null,
      };
    });
  }, [
    businessOwners,
    primaryOwnerId,
    allBillableLotsAllWorkspaces,
    viewAllWorkspaces,
    effectivePayments,
    reportingPayments,
    allWorkspaceBillsMap,
  ]);

  const billableSectionLots = useMemo(() => {
    if (!viewAllWorkspaces || billableWorkspaceFilter === 'all') return billable;
    const isTargetPrimary = String(billableWorkspaceFilter) === primaryOwnerId;
    return billable.filter((l) =>
      l.businessOwnerId
        ? String(l.businessOwnerId) === String(billableWorkspaceFilter)
        : isTargetPrimary
    );
  }, [billable, viewAllWorkspaces, billableWorkspaceFilter, primaryOwnerId]);

  const billableSectionTotal = useMemo(
    () => billableSectionLots.reduce((s, l) => s + getOwnerUnpaidBalance(l), 0),
    [billableSectionLots, getOwnerUnpaidBalance]
  );

  const billableFiltered = useMemo(() => {
    const q = debouncedBillableSearch.trim().toLowerCase();
    if (!q) return billableSectionLots;
    return billableSectionLots.filter((l) => {
      const lotNo = String(l.lotNumber || l.lotNo || '').toLowerCase();
      const design = String(l.designNo || '').toLowerCase();
      const party = String(l.partyName || '').toLowerCase();
      const wsName = String(workspaceDisplayTitleForLot(l, businessOwners) || '').toLowerCase();
      return lotNo.includes(q) || design.includes(q) || party.includes(q) || wsName.includes(q);
    });
  }, [billableSectionLots, debouncedBillableSearch, businessOwners]);

  const billablePageCount = Math.max(1, Math.ceil(billableFiltered.length / BILLABLE_PAGE_SIZE));
  const billableSafePage = Math.min(billablePage, billablePageCount);
  const billablePageItems = billableFiltered.slice(
    (billableSafePage - 1) * BILLABLE_PAGE_SIZE,
    billableSafePage * BILLABLE_PAGE_SIZE
  );

  useEffect(() => {
    setBillablePage(1);
  }, [debouncedBillableSearch, billableWorkspaceFilter]);

  useEffect(() => {
    if (billablePage > billablePageCount) setBillablePage(billablePageCount);
  }, [billablePage, billablePageCount]);
  const ownerIn = useMemo(() => {
    const bizNameLower = String(activeWorkspace?.name || '').trim().toLowerCase();
    const ownerNamesSet = new Set(
      (businessOwners || []).map((o) => String(o?.name || '').trim().toLowerCase()).filter(Boolean)
    );
    return effectivePayments
      .filter((p) => {
        if (p.type !== 'Received') return false;
        const partyLower = String(p.party || '').trim().toLowerCase();
        return (
          partyLower === 'owner' ||
          partyLower === '' ||
          (bizNameLower && bizNameLower !== 'all workspaces' && partyLower === bizNameLower) ||
          (viewAllWorkspaces && ownerNamesSet.has(partyLower))
        );
      })
      .reduce((s, p) => s + Number(p.amount || 0), 0);
  }, [effectivePayments, activeWorkspace, viewAllWorkspaces, businessOwners]);

  const ownerPaidToOwner = useMemo(() => {
    const bizNameLower = String(activeWorkspace?.name || '').trim().toLowerCase();
    const ownerNamesSet = new Set(
      (businessOwners || []).map((o) => String(o?.name || '').trim().toLowerCase()).filter(Boolean)
    );
    return effectivePayments
      .filter((p) => {
        if (p.type !== 'Paid') return false;
        if (isAutoOwnerLotSettlement(p)) return false;
        return isOwnerPartyMatch(p, {
          allowEmpty: false,
          ownerName: bizNameLower,
          ownerNamesSet: viewAllWorkspaces ? ownerNamesSet : null,
        });
      })
      .reduce((s, p) => s + Number(p.amount || 0), 0);
  }, [effectivePayments, activeWorkspace, viewAllWorkspaces, businessOwners]);

  const isPrimaryWorkspace = useMemo(() => {
    return !activeBillOwnerId || !primaryOwnerId || String(activeBillOwnerId) === primaryOwnerId;
  }, [activeBillOwnerId, primaryOwnerId]);

  const billableSettledTotal = useMemo(
    () =>
      effectiveCollectionLots
        .filter((l) => {
          if (!isLotCompletedOrBilled(l)) return false;
          if (viewAllWorkspaces) return true;
          const matchesBiz = !activeBillOwnerId
            ? true
            : l.businessOwnerId
              ? String(l.businessOwnerId) === String(activeBillOwnerId)
              : isPrimaryWorkspace;
          return matchesBiz;
        })
        .reduce((s, l) => s + Number(getBusinessBillAmount(l) || 0), 0),
    [effectiveCollectionLots, activeBillOwnerId, viewAllWorkspaces, isPrimaryWorkspace, isLotCompletedOrBilled]
  );
  const ownerReceivedNet = ownerIn - ownerPaidToOwner - billableSettledTotal;
  const ownerReceivedIsPending = ownerReceivedNet < 0;

  const latestFinalizedBill = useMemo(() => {
    if (!ownerBills || ownerBills.length === 0) return null;
    const finalized = ownerBills.filter((b) => b.status !== 'draft');
    if (finalized.length === 0) return null;
    const sorted = [...finalized].sort((a, b) => {
      const bookDiff = Number(b.bookNo || 1) - Number(a.bookNo || 1);
      if (bookDiff !== 0) return bookDiff;
      return Number(b.billNo || 0) - Number(a.billNo || 0);
    });
    return sorted[0] || null;
  }, [ownerBills]);

  // Receivable = Latest anchor (newer of Finalized Bill or Manual Tally) + Unbilled Lots - Unbilled Fresh Payments
  const ownerReceivableFromBills = useMemo(() => {
    if (viewAllWorkspaces && businessOwners && businessOwners.length > 1) {
      let total = 0;
      let anyAnchored = false;
      for (const o of businessOwners) {
        const oid = String(o.id || o._id || '').trim();
        const wsEntry = allWorkspaceBillsMap[oid] || { bills: [], defaults: null };
        const res = computeWorkspaceOwnerReceivable({
          bizId: oid,
          bizName: o.name,
          isPrimary: oid === primaryOwnerId,
          primaryOwnerId,
          wsBills: wsEntry.bills,
          wsDefaults: wsEntry.defaults,
          lots: effectiveCollectionLots,
          payments: effectivePayments,
        });
        if (res.hasAnchor) anyAnchored = true;
        total += res.receivable;
      }
      return anyAnchored ? Math.round(total) : null;
    }

    const res = computeWorkspaceOwnerReceivable({
      bizId: activeBillOwnerId,
      bizName: activeWorkspace?.name || activeBillOwnerName,
      isPrimary: isPrimaryWorkspace,
      primaryOwnerId,
      wsBills: ownerBills,
      wsDefaults: ownerBillsDefaults,
      lots: effectiveCollectionLots,
      payments: effectivePayments,
    });
    return res.hasAnchor ? res.receivable : null;
  }, [
    viewAllWorkspaces,
    businessOwners,
    primaryOwnerId,
    allWorkspaceBillsMap,
    activeBillOwnerId,
    activeWorkspace?.name,
    activeBillOwnerName,
    isPrimaryWorkspace,
    ownerBills,
    ownerBillsDefaults,
    effectiveCollectionLots,
    effectivePayments,
  ]);

  const handleOpenSmartBillModal = useCallback(() => {
    setReturnToBillsHistory(false);
    setFocusPostBillOnOpen(false);
    setSelectedBillToView(null);
    if (!viewAllWorkspaces || (businessOwners || []).length <= 1) {
      setBillTargetOwnerId(activeBusinessOwnerId || primaryOwnerId || '');
      setShowOwnerBillModal(true);
      return;
    }
    if (billableWorkspaceFilter !== 'all') {
      setBillTargetOwnerId(String(billableWorkspaceFilter));
      setShowOwnerBillModal(true);
      return;
    }
    const withLots = billableWorkspaceSummaries.filter((w) => w.count > 0);
    if (withLots.length === 1) {
      setBillTargetOwnerId(withLots[0].oid);
      setShowOwnerBillModal(true);
      return;
    }
    setWorkspaceChooserMode('create_bill');
  }, [
    viewAllWorkspaces,
    businessOwners,
    activeBusinessOwnerId,
    primaryOwnerId,
    billableWorkspaceFilter,
    billableWorkspaceSummaries,
  ]);

  const handleOpenSmartBillHistory = useCallback(() => {
    if (!viewAllWorkspaces || (businessOwners || []).length <= 1) {
      setBillTargetOwnerId(activeBusinessOwnerId || primaryOwnerId || '');
      setShowBillsHistoryModal(true);
      return;
    }
    if (billableWorkspaceFilter !== 'all') {
      setBillTargetOwnerId(String(billableWorkspaceFilter));
      setShowBillsHistoryModal(true);
      return;
    }
    const withBills = billableWorkspaceSummaries.filter((w) => w.billsCount > 0);
    if (withBills.length === 1) {
      setBillTargetOwnerId(withBills[0].oid);
      setShowBillsHistoryModal(true);
      return;
    }
    setWorkspaceChooserMode('history');
  }, [
    viewAllWorkspaces,
    businessOwners,
    activeBusinessOwnerId,
    primaryOwnerId,
    billableWorkspaceFilter,
    billableWorkspaceSummaries,
  ]);

  const activeBillBtnLabel = useMemo(() => {
    if (!viewAllWorkspaces || (businessOwners || []).length <= 1) return '';
    if (billableWorkspaceFilter !== 'all') {
      const chosen = billableWorkspaceSummaries.find(
        (w) => String(w.oid) === String(billableWorkspaceFilter)
      );
      if (chosen) {
        return chosen.count > 0 ? `Bill ${chosen.name} (${chosen.count})` : `Bill ${chosen.name}`;
      }
    }
    const withLots = billableWorkspaceSummaries.filter((w) => w.count > 0);
    if (withLots.length === 1) {
      return `Bill ${withLots[0].name} (${withLots[0].count})`;
    }
    return '';
  }, [viewAllWorkspaces, businessOwners, billableWorkspaceFilter, billableWorkspaceSummaries]);

  const activeHistoryBtnLabel = useMemo(() => {
    if (!viewAllWorkspaces || (businessOwners || []).length <= 1) return '';
    if (billableWorkspaceFilter !== 'all') {
      const chosen = billableWorkspaceSummaries.find(
        (w) => String(w.oid) === String(billableWorkspaceFilter)
      );
      if (chosen) return `${chosen.name} History`;
    }
    return '';
  }, [viewAllWorkspaces, businessOwners, billableWorkspaceFilter, billableWorkspaceSummaries]);

  const workspaceOptionsList = useMemo(
    () =>
      (businessOwners || []).map((o) => ({
        id: String(o.id || o._id || '').trim(),
        name: o.name || 'Owner',
      })),
    [businessOwners]
  );

  const statsRefreshing = lotSaving || paymentSaving || deleteLoading || inlineSummaryBusy;

  // ─── Lot CRUD handlers ───
  const openEdit = (lot) => {
    let editPayload = lot;
    if (
      lot.suitType === '3-piece' &&
      (!lot.suitComponent || lot.suitComponent === 'main') &&
      lot.linkedLotId
    ) {
      const linkedDupatta = effectiveCollectionLots.find(
        (l) => String(l.id || l._id) === String(lot.linkedLotId)
      );
      if (linkedDupatta) {
        editPayload = {
          ...lot,
          dupattaDetails: {
            partyId: linkedDupatta.partyId || '',
            partyName: linkedDupatta.partyName || '',
            description: linkedDupatta.description || '',
            fabric: linkedDupatta.fabric || '',
            itemType: linkedDupatta.itemType || linkedDupatta.fabric || '',
            customFabric: linkedDupatta.customFabric || '',
            quantity: linkedDupatta.quantity || '',
            billAmount: linkedDupatta.billAmount || '',
          }
        };
      }
    }
    setEditing(editPayload);
    setModal('form');
  };
  const openLinkedLot = (linkedId) => {
    const linked = effectiveCollectionLots.find((lot) => lot.id === linkedId || lot._id === linkedId);
    if (linked) {
      openEdit(linked);
    } else {
      Swal.fire({ icon: 'info', title: 'Not found', text: 'The linked lot could not be found in current collection.' });
    }
  };
  const openAdd = () => {
    setEditing(null);
    setModal('form');
  };

  useEffect(() => {
    const handleOpenLot = () => {
      openAdd();
    };
    window.addEventListener('open-new-lot', handleOpenLot);
    return () => window.removeEventListener('open-new-lot', handleOpenLot);
  }, []);



  const findSavedDupattaId = (saveResult, fallbackId = null) => {
    if (Array.isArray(saveResult)) {
      const dup = saveResult.find((item) => item?.suitComponent === 'dupatta') || saveResult[1];
      if (dup?.id || dup?._id) return String(dup.id || dup._id);
    }
    return fallbackId ? String(fallbackId) : null;
  };

  const handleSave = async (form) => {
    if (lotSavingRef.current) return;
    const { _adminNoteMeta, _dupattaAdminNoteMeta, ...formWithoutMeta } = form;
    const adminNoteMeta = _adminNoteMeta || null;
    const dupattaAdminNoteMeta = _dupattaAdminNoteMeta || null;
    if (formWithoutMeta.status === 'dispatched' && !formWithoutMeta.partyId) {
      Swal.fire({ icon: 'warning', title: 'Select a Party', text: 'You must select a party before dispatching this lot.' });
      return;
    }
    const bulkLotNumbers = Array.isArray(formWithoutMeta.bulkLotNumbers) ? formWithoutMeta.bulkLotNumbers : null;

    const prev = editing;
    const wasCompleted = prev?.status === 'completed';
    const nowCompleted = formWithoutMeta.status === 'completed';
    const becomingCompleted = nowCompleted && !wasCompleted;
    let saveForm = { ...formWithoutMeta };
    let recordOwnerPaymentAfterSave = false;

    if (bulkLotNumbers && bulkLotNumbers.length > 1 && !prev) {
      const targetBiz = String(formWithoutMeta.saveBusinessOwnerId || activeBusinessOwnerId || '').trim();
      if (!targetBiz.trim()) {
        lotSaveErrorToast('Select a business collection before saving lots.');
        return;
      }

      const {
        saveBusinessOwnerId: _ignoreSaveOwner,
        bulkLotNumbers: _bulk,
        ...basePayload
      } = saveForm;
      const isReworkBulk = Boolean(basePayload.isRework);
      const suitCompBulk = basePayload.suitComponent || 'main';
      const existingKeys = new Set(
        collectionLots
          .filter((l) =>
            String(l.businessOwnerId ?? '') === targetBiz &&
            Boolean(l.isRework) === isReworkBulk &&
            (l.suitComponent || 'main') === suitCompBulk
          )
          .map((l) => normalizeLotNumberKey(l.lotNumber ?? l.lotNo))
      );

      lotSavingRef.current = true;
      setLotSaving(true);
      let created = 0;
      let skipped = 0;
      let noteFailedCount = 0;
      const failed = [];

      try {
        for (const lotNumber of bulkLotNumbers) {
          const lotKey = normalizeLotNumberKey(lotNumber);
          if (!lotKey) continue;
          if (existingKeys.has(lotKey)) {
            skipped += 1;
            continue;
          }
          try {
            const bulkStatus = basePayload.partyId ? (basePayload.status || 'pending') : 'pending';
            const createdBulkResult = await addLot(
              {
                ...basePayload,
                lotNumber,
                lotNo: lotNumber,
                status: bulkStatus,
                ...(bulkStatus === 'dispatched' && !basePayload.dispatchDate
                  ? { dispatchDate: basePayload.allotDate || toLocalYmd() }
                  : {}),
              },
              { businessOwnerId: targetBiz }
            );
            const createdBulkLot = Array.isArray(createdBulkResult)
              ? createdBulkResult[0]
              : createdBulkResult;
            const createdBulkDupattaId = findSavedDupattaId(createdBulkResult);
            if ((adminNoteMeta && createdBulkLot?.id) || (dupattaAdminNoteMeta && createdBulkDupattaId)) {
              try {
                if (adminNoteMeta && createdBulkLot?.id) {
                  await updatePartyEdit(createdBulkLot.id, adminNoteMeta, { businessOwnerId: targetBiz });
                }
                if (dupattaAdminNoteMeta && createdBulkDupattaId) {
                  await updatePartyEdit(createdBulkDupattaId, dupattaAdminNoteMeta, { businessOwnerId: targetBiz });
                }
              } catch (noteErr) {
                noteFailedCount += 1;
                console.warn('Failed to save admin note/voice note for bulk lot', noteErr);
              }
            }
            existingKeys.add(lotKey);
            created += 1;
          } catch (e) {
            failed.push({ lotNumber, message: messageFromLotSaveError(e) });
          }
        }

        if (created === 0 && failed.length === 0) {
          lotSaveErrorToast(
            skipped > 0
              ? 'All lot numbers in this range already exist in this collection.'
              : 'No lots were saved. Check your lot numbers.'
          );
          return;
        }

        const parts = [`${created} lot${created === 1 ? '' : 's'} saved`];
        if (skipped > 0) parts.push(`${skipped} skipped (already exist)`);
        if (failed.length > 0) parts.push(`${failed.length} failed`);
        if (noteFailedCount > 0) parts.push(`${noteFailedCount} admin note${noteFailedCount === 1 ? '' : 's'} failed`);

        const escapeSwalHtml = (v) =>
          String(v ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
        await Swal.fire({
          icon: failed.length > 0 || noteFailedCount > 0 ? 'warning' : 'success',
          title: 'Bulk save done',
          html: `<p style="margin:0 0 8px">${parts.map(escapeSwalHtml).join(' · ')}</p>${failed.length > 0
            ? `<p style="margin:0;font-size:13px;color:var(--text-muted, #64748b)">${failed
              .slice(0, 5)
              .map((f) => `${escapeSwalHtml(f.lotNumber)}: ${escapeSwalHtml(f.message)}`)
              .join('<br/>')}${failed.length > 5 ? '<br/>…' : ''}</p>`
            : ''
            }`,
        });

        if (created > 0) {
          rememberLotFormSave(saveForm, { collectionId: targetBiz, bulkLotNumbers });
        }

        setModal(null);
        setEditing(null);
      } finally {
        lotSavingRef.current = false;
        setLotSaving(false);
      }
      return;
    }

    if (becomingCompleted && !hasPositiveBillAmount(saveForm)) {
      const lotForPrompt = prev ? { ...prev, ...saveForm } : saveForm;
      const amount = await promptBillAmountForCompletion(lotForPrompt);
      if (amount == null) return;
      saveForm = { ...saveForm, billAmount: amount };
      recordOwnerPaymentAfterSave = true;
    }

    const lotKey = normalizeLotNumberKey(saveForm.lotNumber ?? saveForm.lotNo);
    const targetBiz = prev
      ? lotBizId(prev)
      : String(form.saveBusinessOwnerId || activeBusinessOwnerId || '').trim();

    if (lotKey) {
      if (!targetBiz.trim()) {
        lotSaveErrorToast('Select a business collection before saving lots.');
        return;
      }
      const dupLocal = collectionLots.some((l) => {
        if (prev && String(l.id) === String(prev.id)) return false;
        if (String(l.businessOwnerId ?? '') !== targetBiz) return false;
        if (normalizeLotNumberKey(l.lotNumber ?? l.lotNo) !== lotKey) return false;
        const thisSuitComp = saveForm.suitComponent || 'main';
        const thatSuitComp = l.suitComponent || 'main';
        const thisRework = Boolean(saveForm.isRework);
        const thatRework = Boolean(l.isRework);
        return thisSuitComp === thatSuitComp && thisRework === thatRework;
      });
      if (dupLocal) {
        lotSaveErrorToast(
          'A lot with this number already exists in this collection. Try a different number.'
        );
        return;
      }
    }

    const { saveBusinessOwnerId: _ignoreSaveOwner, ...lotPayloadForApi } = saveForm;

    const today = toLocalYmd();
    lotSavingRef.current = true;
    setLotSaving(true);
    try {
      if (prev) {
        const prevStatusNorm = String(prev.status || '').toLowerCase().trim();
        const nextStatusNorm = String(saveForm.status || '').toLowerCase().trim();
        const transitioningToApproved =
          prevStatusNorm !== 'completed' &&
          prevStatusNorm !== 'received back' &&
          (nextStatusNorm === 'completed' || nextStatusNorm === 'received back');
        const postMoveBiz =
          String(saveForm.moveToBusinessOwnerId || targetBiz || '').trim() || targetBiz;
        let adminNoteSavedPreApproval = false;
        if (adminNoteMeta && transitioningToApproved) {
          await updatePartyEdit(prev.id, adminNoteMeta, { businessOwnerId: targetBiz });
          adminNoteSavedPreApproval = true;
        }
        const updatedRes = await updateLot(prev.id, lotPayloadForApi, { businessOwnerId: targetBiz });

        // Auto-sync lot number and design number to the linked lot
        if (prev.linkedLotId && (saveForm.lotNumber !== prev.lotNumber || saveForm.designNo !== prev.designNo)) {
          const linkedLot = collectionLots.find((l) => String(l.id || l._id) === String(prev.linkedLotId));
          const syncUpdates = {};
          if (saveForm.lotNumber !== prev.lotNumber) {
            let syncedLotNum = String(saveForm.lotNumber || '').trim();
            if (linkedLot && linkedLot.suitComponent === 'dupatta') {
              syncedLotNum = syncedLotNum.endsWith('-D') ? syncedLotNum : syncedLotNum + '-D';
            } else if (linkedLot && linkedLot.suitComponent === 'main') {
              syncedLotNum = syncedLotNum.endsWith('-D') ? syncedLotNum.slice(0, -2) : syncedLotNum;
            }
            syncUpdates.lotNumber = syncedLotNum;
            syncUpdates.lotNo = syncedLotNum;
          }
          if (saveForm.designNo !== prev.designNo) {
            syncUpdates.designNo = saveForm.designNo;
          }
          try {
            await updateLot(prev.linkedLotId, syncUpdates, { businessOwnerId: postMoveBiz });
          } catch (err) {
            console.warn('Failed to sync lot details to linked lot', err);
          }
        }
        if (saveForm.status === 'completed' || (adminNoteMeta && !adminNoteSavedPreApproval)) {
          await updatePartyEdit(
            prev.id,
            {
              ...(saveForm.status === 'completed'
                ? {
                  overrideStatus: 'Completed',
                  completeDate:
                    saveForm.receivedBackDate ||
                    partyEdits[prev.id]?.completeDate ||
                    prev.receivedBackDate ||
                    today,
                }
                : {}),
              ...(adminNoteMeta && !adminNoteSavedPreApproval ? adminNoteMeta : {}),
            },
            { businessOwnerId: postMoveBiz }
          );
        }
        const savedDupattaId = findSavedDupattaId(
          updatedRes,
          prev.suitComponent !== 'dupatta' ? prev.linkedLotId : null
        );
        if (dupattaAdminNoteMeta && savedDupattaId) {
          await updatePartyEdit(savedDupattaId, dupattaAdminNoteMeta, { businessOwnerId: postMoveBiz });
        }
        if (recordOwnerPaymentAfterSave) {
          try {
            await recordOwnerReceivedForCompletedLot(
              { ...prev, ...saveForm, businessOwnerId: postMoveBiz },
              saveForm.billAmount,
              today
            );
          } catch (e) {
            Swal.fire({
              icon: 'warning',
              title: 'Lot saved; payment failed',
              text: 'Add the owner payment manually from Payment Management if needed.',
            });
          }
        }
      } else {
        const createdRes = await addLot(lotPayloadForApi, { businessOwnerId: targetBiz });
        const createdMain = Array.isArray(createdRes) ? createdRes[0] : createdRes;
        const createdDupattaId = findSavedDupattaId(createdRes);
        if ((saveForm.status === 'completed' || adminNoteMeta) && createdMain?.id) {
          await updatePartyEdit(
            createdMain.id,
            {
              ...(saveForm.status === 'completed'
                ? { overrideStatus: 'Completed', completeDate: saveForm.receivedBackDate || today }
                : {}),
              ...(adminNoteMeta || {}),
            },
            { businessOwnerId: targetBiz }
          );
        }
        if (dupattaAdminNoteMeta && createdDupattaId) {
          await updatePartyEdit(createdDupattaId, dupattaAdminNoteMeta, { businessOwnerId: targetBiz });
        }
        if (recordOwnerPaymentAfterSave) {
          try {
            await recordOwnerReceivedForCompletedLot(
              { ...(createdMain || {}), ...saveForm, businessOwnerId: targetBiz },
              saveForm.billAmount,
              today
            );
          } catch (e) {
            Swal.fire({
              icon: 'warning',
              title: 'Lot saved; payment failed',
              text: 'Add the owner payment manually from Payment Management if needed.',
            });
          }
        }
        if (createdMain?.id) {
          flashSavedLot(createdMain.id);
        }
      }
      if (editing?.id) {
        flashSavedLot(editing.id);
      }
      rememberLotFormSave(saveForm, { collectionId: targetBiz });
      setModal(null);
      setEditing(null);
    } catch (e) {
      lotSaveErrorToast(messageFromLotSaveError(e));
    } finally {
      lotSavingRef.current = false;
      setLotSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleteLoadingRef.current) return;
    deleteLoadingRef.current = true;
    setDeleteLoading(true);
    try {
      await deleteLot(deleteTarget.id, { businessOwnerId: lotBizId(deleteTarget) });
      setDeleteTarget(null);
    } catch (e) {
      Swal.fire({
        icon: 'error',
        title: 'Delete Failed',
        text: e?.message || 'Could not delete the lot. Please try again.',
        confirmButtonColor: 'var(--danger, #dc2626)',
      });
    } finally {
      deleteLoadingRef.current = false;
      setDeleteLoading(false);
    }
  };

  const handleSeparateDupattaBill = async () => {
    if (!editing || editing.suitComponent !== 'dupatta' || !editing.linkedLotId) return;
    const mainLot = collectionLots.find(l => String(l.id || l._id) === String(editing.linkedLotId));
    const mainBill = mainLot ? Number(mainLot.billAmount || 0) : 0;

    const { value: formValues } = await Swal.fire({
      title: 'Separate Dupatta Bill',
      html: `
        <div style="text-align: left; font-size: 14px; color: var(--text-secondary); margin-bottom: 12px;">
          This Dupatta's bill is currently combined with the Main Lot.<br/>
          Main Lot Bill: <strong>₨${mainBill.toLocaleString()}</strong>
        </div>
        <div style="margin-bottom: 12px; text-align: left;">
          <label style="display: block; font-size: 13px; font-weight: 600; margin-bottom: 4px;">New Dupatta Bill Amount</label>
          <input id="swal-dup-bill" type="number" class="swal2-input" style="width: 100%; box-sizing: border-box; margin: 0;" placeholder="e.g. 500">
        </div>
        <div style="text-align: left;">
          <label style="display: block; font-size: 13px; font-weight: 600; margin-bottom: 4px;">New Main Lot Bill Amount</label>
          <input id="swal-main-bill" type="number" class="swal2-input" style="width: 100%; box-sizing: border-box; margin: 0;" value="${mainBill}">
          <div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">(Adjust this to reduce the main lot's bill)</div>
        </div>
      `,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: 'Save Changes',
      preConfirm: () => {
        const dup = document.getElementById('swal-dup-bill').value;
        const main = document.getElementById('swal-main-bill').value;
        if (!dup || Number(dup) <= 0) {
          Swal.showValidationMessage('Enter a valid Dupatta bill amount');
          return false;
        }
        return { dupAmt: Number(dup), mainAmt: Number(main) };
      }
    });

    if (formValues) {
      if (lotSavingRef.current) return;
      lotSavingRef.current = true;
      setLotSaving(true);
      try {
        await updateLot(editing.id || editing._id, { billAmount: formValues.dupAmt, totalAmount: formValues.dupAmt }, { businessOwnerId: lotBizId(editing) });
        if (mainLot) {
          await updateLot(mainLot.id || mainLot._id, {
            billAmount: formValues.mainAmt,
            totalAmount: formValues.mainAmt,
            suitType: '3-piece',
            ownerBillingChoice: 'separate',
            dupattaDetails: {
              ...(mainLot.dupattaDetails || {}),
              partyId: editing.partyId || '',
              partyName: editing.partyName || '',
              billAmount: formValues.dupAmt
            }
          }, { businessOwnerId: lotBizId(mainLot) });
        }
        setModal(null);
        setEditing(null);
        Swal.fire({ icon: 'success', title: 'Bill Separated', showConfirmButton: false, timer: 1500 });
      } catch (e) {
        Swal.fire('Error', 'Failed to separate bill', 'error');
      } finally {
        lotSavingRef.current = false;
        setLotSaving(false);
      }
    }
  };

  const handlePartyChange = async (lotId, partyId) => {
    const key = String(lotId || '');
    if (!key || partyChangeLocksRef.current.has(key)) return;
    partyChangeLocksRef.current.add(key);
    setInlineSummaryBusy(true);
    try {
      const lot =
        effectiveCollectionLots.find((l) => String(l.id) === String(lotId)) ||
        collectionLots.find((l) => String(l.id) === String(lotId));
      const biz = lot ? lotBizId(lot) : String(activeBusinessOwnerId || '').trim();
      const currentDate = toLocalYmd();
      const selectedParty = parties.find((p) => p.id === partyId);

      const currentStatus = String(lot?.status || 'pending').toLowerCase().trim();
      const shouldUpdateStatus = currentStatus === 'pending' || currentStatus === 'dispatched';

      const payload = {
        partyId: partyId || '',
        partyName: selectedParty ? selectedParty.name : '',
      };

      if (shouldUpdateStatus) {
        payload.status = partyId ? 'dispatched' : 'pending';
        if (partyId) payload.dispatchDate = currentDate;
      }

      setOptimisticInlinePatches((prev) => ({
        ...prev,
        [key]: payload,
      }));

      await updateLot(lotId, payload, { businessOwnerId: biz });
      flashSavedLot(lotId);

      if (partyId && shouldUpdateStatus) {
        await updatePartyEdit(
          lotId,
          {
            overrideStatus: 'In Progress',
            allotDate: currentDate,
          },
          { businessOwnerId: biz }
        );
      }
    } catch (err) {
      clearOptimisticInlinePatch(key);
      Swal.fire({
        icon: 'error',
        title: 'Party update failed',
        text: err?.message || 'Could not update party assignment.',
      });
    } finally {
      clearOptimisticInlinePatch(key);
      partyChangeLocksRef.current.delete(key);
      setInlineSummaryBusy(false);
    }
  };

  const validatePayForm = () => {
    const errs = {};
    const numAmt = Number(payForm.amount);
    if (!payForm.amount || String(payForm.amount).trim() === '') {
      errs.amount = 'Amount is required';
    } else if (!Number.isFinite(numAmt) || numAmt <= 0) {
      errs.amount = 'Amount must be greater than zero';
    }
    if (!payForm.date) errs.date = 'Date is required';
    if (payForm.type === 'Paid' && !payForm.party) errs.party = 'Please select a party';
    if (payForm.linkedLot) {
      const targetBiz = String(
        (!viewAllWorkspaces && activeBusinessOwnerId) ||
          businessOwners?.[0]?.id ||
          businessOwners?.[0]?._id ||
          ''
      ).trim();
      const scopedKey = scopedLinkedLotKey(payForm.linkedLot, targetBiz);
      const dup = (reportingPayments || []).some((p) => {
        if (p.type !== payForm.type || !p.linkedLot) return false;
        const pBiz = String(p.businessOwnerId?._id ?? p.businessOwnerId ?? '').trim();
        if (targetBiz && pBiz && targetBiz !== pBiz) return false;
        return scopedLinkedLotKey(p.linkedLot, pBiz) === scopedKey;
      });
      if (dup) {
        errs.linkedLot =
          payForm.type === 'Received'
            ? 'An owner payment is already linked to this lot in this workspace.'
            : 'A party payment is already linked to this lot in this workspace.';
      }
    }
    setPayErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleAddPayment = async () => {
    if (paymentSavingRef.current) return;
    if (!validatePayForm()) return;
    paymentSavingRef.current = true;
    setPaymentSaving(true);
    try {
      const targetBiz = String(
        (!viewAllWorkspaces && activeBusinessOwnerId) ||
          businessOwners?.[0]?.id ||
          businessOwners?.[0]?._id ||
          ''
      ).trim();
      const partyTrim = String(payForm.party || '').trim();
      const partyLower = partyTrim.toLowerCase();
      const isOwnerName =
        partyLower === 'owner' ||
        partyLower === 'other' ||
        (businessOwners || []).some(
          (o) => String(o?.name || '').trim().toLowerCase() === partyLower
        );
      const matchedParty =
        partyLower && !isOwnerName
          ? (parties || []).find(
              (p) =>
                String(p.name || '').trim().toLowerCase() === partyLower &&
                targetBiz &&
                String(p.businessOwnerId || '') === targetBiz
            ) ||
            (parties || []).find(
              (p) => String(p.name || '').trim().toLowerCase() === partyLower
            )
          : null;
      const savedAmt = Number(payForm.amount);
      const savedType = payForm.type;
      await addPayment(
        {
          type: payForm.type,
          amount: savedAmt,
          party: payForm.party,
          ...(matchedParty ? { partyId: matchedParty.id || matchedParty._id } : {}),
          date: payForm.date,
          linkedLot: payForm.linkedLot,
          note: payForm.note,
        },
        { businessOwnerId: targetBiz }
      );
      setPayModal(false);
      setPayErrors({});
      setPayForm({
        type: 'Received',
        amount: '',
        party: 'Owner',
        date: '',
        note: '',
        linkedLot: '',
      });
      triggerPaymentCelebration({
        title: `₨${savedAmt.toLocaleString()} ${savedType === 'Paid' ? 'Paid' : 'Received'} Saved`,
        subtitle: partyTrim || 'Owner',
      });
    } catch (err) {
      Swal.fire({
        icon: 'error',
        title: 'Error',
        text: 'Failed to save payment. Please try again.',
      });
    } finally {
      paymentSavingRef.current = false;
      setPaymentSaving(false);
    }
  };

  // ─── Loading ───
  if (initialDataLoading || (!viewAllWorkspaces && scopedDataLoading)) {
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
      {/* Hero / Header */}
      <div
        className="ghausia-collection-page-hero"
        style={{
          background: 'var(--card-bg, #ffffff)',
          border: '1px solid var(--border)',
          borderRadius: 16,
          boxShadow: 'var(--shadow-md)',
          overflow: 'hidden',
        }}
      >
        <div className="ghausia-hero-top">
          <div className="ghausia-hero-heading" style={{ minWidth: 0 }}>
            <div className="ghausia-hero-eyebrow">
              <span
                aria-hidden
                className="ghausia-hero-dot"
                style={{
                  background: 'linear-gradient(135deg, var(--primary-light), var(--primary))',
                  boxShadow: '0 0 0 3px var(--primary-bg)',
                }}
              />
              Workspace
            </div>
            <h1 className="page-title ghausia-hero-title">
              {activeWorkspace?.name || 'Select a workspace'}
            </h1>
            <p className="ghausia-hero-desc">
              {viewAllWorkspaces
                ? 'Showing lots across every workspace. Select a workspace below to anchor new payments or add lots inside that business.'
                : 'Manage design lots, statuses, and owner billing for this business. Use the dropdown below to switch workspace or view all workspaces.'}
            </p>
          </div>
          <div className="ghausia-hero-actions">
            <button
              type="button"
              className={`ghausia-summary-toggle-btn${showSummaryCards ? '' : ' is-hidden'}`}
              onClick={() => {
                const next = !showSummaryCards;
                setShowSummaryCards(next);
                localStorage.setItem('hideLedgerSummary', !next ? 'true' : 'false');
              }}
              title={showSummaryCards ? 'Hide summary stat cards for privacy' : 'Show summary stat cards'}
            >
              {showSummaryCards ? (
                <>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                  <span className="ghausia-desktop-inline">Hide Summary</span>
                  <span className="ghausia-mobile-inline">Hide</span>
                </>
              ) : (
                <>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                  <span className="ghausia-desktop-inline">Show Summary</span>
                  <span className="ghausia-mobile-inline">Show</span>
                </>
              )}
            </button>
            <button
              type="button"
              className="btn btn-secondary ghausia-csv-btn"
              onClick={() => {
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
                exportWorkspaceLotsCsv(filtered, {
                  getPartyName,
                  workspaceLabel: activeWorkspace?.name || 'All_Workspaces',
                });
              }}
              title="Export current filtered lots to Excel CSV"
              style={{ fontSize: 12.5, padding: '7px 11px', whiteSpace: 'nowrap' }}
            >
              <span className="ghausia-desktop-inline">Export CSV</span>
              <span className="ghausia-mobile-inline">CSV</span>
            </button>
            <button
              type="button"
              className="btn btn-primary ghausia-add-lot-btn"
              onClick={openAdd}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
              >
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>Add lot</span>
            </button>
          </div>
        </div>
        <div className="ghausia-hero-ws-bar">
          <span className="ghausia-hero-ws-label">Workspace:</span>
          <div className="ghausia-hero-ws-control">
            <BusinessOwnerSwitcher compact />
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      <SummaryCards
        showSummaryCards={showSummaryCards}
        visibleLots={visibleLots}
        billable={billable}
        billableTotal={billableTotal}
        ownerReceivedNet={ownerReceivedNet}
        ownerReceivedIsPending={ownerReceivedIsPending}
        ownerIn={ownerIn}
        ownerPaidToOwner={ownerPaidToOwner}
        billableSettledTotal={billableSettledTotal}
        ownerReceivableFromBills={ownerReceivableFromBills}
        latestFinalizedBill={latestFinalizedBill}
        statsRefreshing={statsRefreshing}
        onOpenBillModal={handleOpenSmartBillModal}
      />

      {/* Billable Section */}
      <BillableSection
        billable={billableSectionLots}
        billableTotal={billableSectionTotal}
        viewAllWorkspaces={viewAllWorkspaces}
        activeBusinessOwnerId={activeBusinessOwnerId}
        businessOwners={businessOwners}
        billableWorkspaceSummaries={billableWorkspaceSummaries}
        billableWorkspaceFilter={billableWorkspaceFilter}
        setBillableWorkspaceFilter={setBillableWorkspaceFilter}
        onSelectWorkspacePill={(targetId, wasActive) => {
          if (viewAllWorkspaces) {
            setBillableWorkspaceFilter(targetId === 'all' || wasActive ? 'all' : targetId);
          } else if (targetId === 'all') {
            selectAllWorkspacesView?.();
          } else {
            selectBusinessOwner?.(targetId);
          }
        }}
        activeBillBtnLabel={activeBillBtnLabel}
        activeHistoryBtnLabel={activeHistoryBtnLabel}
        billableCollapsed={billableCollapsed}
        setBillableCollapsed={setBillableCollapsed}
        billableSearch={billableSearch}
        setBillableSearch={setBillableSearch}
        billableFiltered={billableFiltered}
        billablePageItems={billablePageItems}
        billableSafePage={billableSafePage}
        billablePageCount={billablePageCount}
        setBillablePage={setBillablePage}
        BILLABLE_PAGE_SIZE={BILLABLE_PAGE_SIZE}
        highlightedBillableLotId={highlightedBillableLotId}
        setHighlightedBillableLotId={setHighlightedBillableLotId}
        setLotTableTab={setLotTableTab}
        setStatusFilter={setStatusFilter}
        setPartyFilter={setPartyFilter}
        setDateRange={setDateRange}
        completionPersistingLotId={completionPersistingLotId}
        handleCompleteFromBillable={handleCompleteFromBillable}
        getOwnerSettledAmount={getOwnerSettledAmount}
        renderOwnerUnpaidBalance={renderOwnerUnpaidBalance}
        partyEdits={partyEdits}
        onOpenBillModal={handleOpenSmartBillModal}
        onOpenBillHistory={handleOpenSmartBillHistory}
      />

      {/* Active Billable Filter Banner */}
      {highlightedLot && (
        <div
          className="billable-filter-banner animate-fade-in"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '10px 14px',
            marginBottom: 14,
            background: 'color-mix(in srgb, var(--primary, #3b82f6) 12%, var(--card-bg, #231b17))',
            border: '1px solid var(--primary, #3b82f6)',
            borderRadius: 8,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-primary)' }}>
            <span style={{ fontSize: 16 }}>📌</span>
            <span>
              <strong>Billable Lot Selected:</strong> Table is filtered to show only Lot{' '}
              <strong style={{ color: 'var(--primary, #3b82f6)' }}>
                {(highlightedLot.lotNumber || highlightedLot.lotNo)
                  ? `#${highlightedLot.lotNumber || highlightedLot.lotNo} / ${highlightedLot.designNo || '—'}`
                  : `(No Lot) / ${highlightedLot.designNo || '—'}`}
              </strong>{' '}
              {highlightedLot.isRework && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '2px 8px',
                    background: 'var(--primary-bg, #fffbeb)',
                    color: 'var(--primary, #b45309)',
                    border: '1px solid var(--border, #fde68a)',
                    borderRadius: 4,
                    marginRight: 6,
                  }}
                >
                  Rework
                </span>
              )}
              ({highlightedLot.partyName || 'Own Factory'}).
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setHighlightedBillableLotId(null)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '5px 12px',
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--primary, #3b82f6)',
              borderColor: 'var(--primary, #3b82f6)',
              background: 'transparent',
              cursor: 'pointer',
            }}
          >
            ✕ Show All Lots (Deselect)
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="toolbar pl-toolbar">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search..."
          searchField={searchField}
          onSearchFieldChange={setSearchField}
          resultCount={filtered.length}
          searchOptions={[
            { label: 'All', value: 'all' },
            { label: 'Lot', value: 'lotNo' },
            { label: 'Design', value: 'designNo' },
            { label: 'Fabric', value: 'fabric' },
            { label: 'Desc', value: 'description' },
            { label: 'Party', value: 'partyName' },
          ]}
        />
        <DateRangeSelect
          value={dateRange}
          onChange={setDateRange}
          customStart={customStart}
          customEnd={customEnd}
          onCustomChange={({ start, end }) => {
            setCustomStart(start);
            setCustomEnd(end);
          }}
          className="pl-toolbar-filter pl-toolbar-filter--date"
          containerClassName="pl-toolbar-filter pl-toolbar-filter--date"
        />
        <select
          className="form-select pl-toolbar-filter pl-toolbar-filter--party"
          value={partyFilter}
          onChange={(e) => setPartyFilter(e.target.value)}
        >
          <option value="All">All Parties</option>
          {parties.map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          className="form-select pl-toolbar-filter pl-toolbar-filter--type"
          value={componentFilter}
          onChange={(e) => setComponentFilter(e.target.value)}
          aria-label="Filter by lot type"
        >
          <option value="All">All Types</option>
          <option value="main">Main Lots Only</option>
          <option value="dupatta">Dupatta Lots Only</option>
        </select>

        {lotTableTab === 'others' ? (
          <select
            className="form-select pl-toolbar-filter pl-toolbar-filter--status"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setStuckLotIdsFilter([]); }}
          >
            <option value="All">All Statuses</option>
            {STATUS_OPTIONS.filter((s) => s !== 'completed').map((s) => (
              <option key={s} value={s}>
                {s
                  .split(' ')
                  .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                  .join(' ')}
              </option>
            ))}
          </select>
        ) : (
          <span style={{ fontSize: 13, color: 'var(--text-secondary)', alignSelf: 'center', minWidth: 140 }}>
            Completed lots only
          </span>
        )}
      </div>

      {/* Table tabs & View Mode Switcher */}
      <div
        ref={lotsSectionTopRef}
        role="tablist"
        aria-label="Lots by completion"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          marginBottom: 16,
        }}
      >
        <div className="segmented-tabs">
          {[
            {
              id: 'others',
              label: othersTabStatusLabel,
              count: displayOthersTabCount,
              hint: debouncedSearch.trim()
                ? `${displayOthersTabCount} matching lots (of ${othersTabCount} in category)`
                : othersTabHint,
            },
            {
              id: 'completed',
              label: 'Completed',
              count: displayCompletedLotsCount,
              hint: debouncedSearch.trim()
                ? `${displayCompletedLotsCount} matching lots (of ${completedLotsCount} completed)`
                : 'Lots marked completed',
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={lotTableTab === tab.id}
              title={tab.hint}
              className={`segmented-tab ${lotTableTab === tab.id ? 'active' : ''}`}
              onClick={() => { setLotTableTab(tab.id); setStuckLotIdsFilter([]); }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {tab.label}
              <span
                className="glass-badge"
                style={{
                  padding: '2px 6px',
                  fontSize: 11,
                  background: lotTableTab === tab.id ? 'var(--primary-bg, #eff6ff)' : 'rgba(0,0,0,0.06)',
                  color: lotTableTab === tab.id ? 'var(--primary, #1e40af)' : 'inherit',
                  border: 'none'
                }}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* View Switcher */}
        <div className="segmented-tabs mobile-view-switcher">
          <button
            type="button"
            className={`segmented-tab ${viewMode === 'table' ? 'active' : ''}`}
            onClick={() => setViewMode('table')}
            style={{ padding: '6px 10px', fontSize: 12 }}
          >
            List
          </button>
          <button
            type="button"
            className={`segmented-tab ${viewMode === 'tile' ? 'active' : ''}`}
            onClick={() => setViewMode('tile')}
            style={{ padding: '6px 10px', fontSize: 12 }}
          >
            Tiles
          </button>
        </div>
      </div>

      {lotTableTab === 'others' && (
        <LotStatusChips
          options={statusChipOptions}
          value={statusFilter}
          onChange={(next) => {
            setStatusFilter(next);
            setStuckLotIdsFilter([]);
          }}
        />
      )}

      {/* Active Viewport View (Desktop Table OR Mobile Cards/Tiles — never double-mounted) */}
      {!isMobile ? (
        <LotTableDesktop
          filtered={filtered}
          paginatedLots={paginatedLots}
          search={search}
          searchField={searchField}
          componentFilter={componentFilter}
          partyFilter={partyFilter}
          statusFilter={statusFilter}
          dateRange={dateRange}
          highlightedBillableLotId={highlightedBillableLotId}
          highlightedLot={highlightedLot}
          totalUnfilteredLots={lotTableTab === 'completed' ? completedLotsCount : othersTabCount}
          matchesWithoutHighlight={matchesWithoutHighlight}
          otherTabMatchCount={otherTabMatchCount}
          onClearSearch={handleClearSearch}
          onClearHighlightedLot={handleClearHighlightedLot}
          onClearComponentFilter={handleClearComponentFilter}
          onClearPartyFilter={handleClearPartyFilter}
          onClearStatusFilter={handleClearStatusFilter}
          onClearDateRange={handleClearDateRange}
          onResetAllFilters={handleResetAllFilters}
          onSwitchTab={(targetTab) => { setLotTableTab(targetTab); setStuckLotIdsFilter([]); }}
          lotTableTab={lotTableTab}
          parties={parties}
          businessOwners={businessOwners}
          completionPersistingLotId={completionPersistingLotId}
          recentlySavedLotId={recentlySavedLotId}
          inlineSummaryBusy={inlineSummaryBusy}
          setLotStatus={setLotStatus}
          handlePartyChange={handlePartyChange}
          openEdit={openEdit}
          openLinkedLot={openLinkedLot}
          setDeleteTarget={setDeleteTarget}
          renderOwnerBillableAmount={renderOwnerBillableAmount}
          partyEdits={partyEdits}
        />
      ) : (
        <LotMobileViews
          filtered={filtered}
          paginatedLots={paginatedLots}
          viewMode={viewMode}
          search={search}
          searchField={searchField}
          componentFilter={componentFilter}
          partyFilter={partyFilter}
          statusFilter={statusFilter}
          dateRange={dateRange}
          highlightedBillableLotId={highlightedBillableLotId}
          highlightedLot={highlightedLot}
          totalUnfilteredLots={lotTableTab === 'completed' ? completedLotsCount : othersTabCount}
          matchesWithoutHighlight={matchesWithoutHighlight}
          otherTabMatchCount={otherTabMatchCount}
          onClearSearch={handleClearSearch}
          onClearHighlightedLot={handleClearHighlightedLot}
          onClearComponentFilter={handleClearComponentFilter}
          onClearPartyFilter={handleClearPartyFilter}
          onClearStatusFilter={handleClearStatusFilter}
          onClearDateRange={handleClearDateRange}
          onResetAllFilters={handleResetAllFilters}
          onSwitchTab={(targetTab) => { setLotTableTab(targetTab); setStuckLotIdsFilter([]); }}
          lotTableTab={lotTableTab}
          parties={parties}
          businessOwners={businessOwners}
          completionPersistingLotId={completionPersistingLotId}
          recentlySavedLotId={recentlySavedLotId}
          inlineSummaryBusy={inlineSummaryBusy}
          setLotStatus={setLotStatus}
          handlePartyChange={handlePartyChange}
          openEdit={openEdit}
          openLinkedLot={openLinkedLot}
          setDeleteTarget={setDeleteTarget}
          renderOwnerBillableAmount={renderOwnerBillableAmount}
          partyEdits={partyEdits}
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
        scrollTargetRef={lotsSectionTopRef}
      />

      {/* Lot Form Modal */}
      {modal === 'form' && (() => {
        const editingLinkedDupatta =
          editing && editing.suitComponent !== 'dupatta' && editing.linkedLotId
            ? effectiveCollectionLots.find((l) => String(l.id || l._id) === String(editing.linkedLotId)) || null
            : null;
        const editingLinkedMain =
          editing && editing.suitComponent === 'dupatta' && editing.linkedLotId
            ? effectiveCollectionLots.find((l) => String(l.id || l._id) === String(editing.linkedLotId)) || null
            : null;
        const editingLinkedDupattaId =
          editingLinkedDupatta?.id || editingLinkedDupatta?._id || editing?.linkedLotId;
        return (
          <Modal
            title={editing ? (editing.suitComponent === 'dupatta' ? 'Edit Lot (Dupatta)' : 'Edit Lot') : 'Add New Lot'}
            beforeClose={confirmCloseLotModal}
            onClose={() => {
              lotFormDirtyRef.current = false;
              setModal(null);
              setEditing(null);
            }}
          >
            <LotForm
              key={editing?.id || 'new'}
              initial={editing}
              initialPartyEdit={editing ? partyEdits[editing.id] || null : null}
              initialDupattaPartyEdit={
                editingLinkedDupattaId ? partyEdits[String(editingLinkedDupattaId)] || null : null
              }
              linkedDupattaStatus={editingLinkedDupatta?.status || ''}
              linkedDupattaBilledBillNo={
                editingLinkedDupatta?.ownerBillId || editingLinkedDupatta?.billedInBillNo
                  ? editingLinkedDupatta?.billedInBillNo || true
                  : null
              }
              linkedMainBilledBillNo={
                editingLinkedMain?.ownerBillId || editingLinkedMain?.billedInBillNo
                  ? editingLinkedMain?.billedInBillNo || true
                  : null
              }
              onSave={handleSave}
              onClose={requestCloseLotModal}
              onDirtyChange={(dirty) => {
                lotFormDirtyRef.current = dirty;
              }}
              onSeparateBill={handleSeparateDupattaBill}
              parties={parties}
              saving={lotSaving}
              pickWorkspaceForNewLot={viewAllWorkspaces && !editing}
              workspaceOwnerOptions={businessOwners}
              defaultNewLotOwnerId={activeBusinessOwnerId}
              onJumpToLinkedLot={openLinkedLot}
            />
          </Modal>
        );
      })()}

      {/* Complete Bill Modal */}
      <CompleteBillModal
        completeBillModal={completeBillModal}
        completeBillInput={completeBillInput}
        setCompleteBillInput={setCompleteBillInput}
        completeBillError={completeBillError}
        setCompleteBillError={setCompleteBillError}
        dismissCompleteBillModal={dismissCompleteBillModal}
        confirmCompleteBillModal={confirmCompleteBillModal}
        ownerReceivedNet={ownerReceivedNet}
        getPartyName={getPartyName}
      />

      {/* Payment Modal */}
      <PaymentModal
        payModal={payModal}
        payForm={payForm}
        setPayForm={setPayForm}
        payErrors={payErrors}
        setPayErrors={setPayErrors}
        paymentSaving={paymentSaving}
        setPayModal={setPayModal}
        handleAddPayment={handleAddPayment}
        parties={parties}
        collectionLots={collectionLots}
      />

      {/* Confirm Delete */}
      {deleteTarget && (
        <ConfirmDialog
          message={
            (deleteTarget.suitComponent !== 'dupatta' && (deleteTarget.linkedLotId || (deleteTarget.suitType === '3-piece' && collectionLots.some(l => String(l.linkedLotId) === String(deleteTarget.id)))))
              ? `Delete lot ${deleteTarget.lotNumber || deleteTarget.lotNo} / ${deleteTarget.designNo}? This will also delete the linked Dupatta lot. This action cannot be undone.`
              : deleteTarget.suitComponent === 'dupatta' && deleteTarget.linkedLotId
                ? `Delete lot ${deleteTarget.lotNumber || deleteTarget.lotNo} / ${deleteTarget.designNo}? This will downgrade the linked Main lot to a 2-piece suit. This action cannot be undone.`
                : `Delete lot ${deleteTarget.lotNumber || deleteTarget.lotNo} / ${deleteTarget.designNo}? This action cannot be undone.`
          }
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
          confirming={deleteLoading}
        />
      )}

      {/* Workspace Chooser Modal for All-Workspaces Billing */}
      {workspaceChooserMode && (
        <WorkspaceChooserModal
          mode={workspaceChooserMode}
          title={
            workspaceChooserMode === 'history'
              ? 'Kis Workspace ki Bill History Dekhni Hai?'
              : 'Kis Workspace / Owner ka Bill Banana Hai?'
          }
          subtitle="All workspaces active hai — har business workspace ki apni alag Bill Book, serial #, aur Sabqa Baqaya chain hoti hai."
          workspaces={billableWorkspaceSummaries}
          onClose={() => setWorkspaceChooserMode(null)}
          onSelect={(ws) => {
            const chosenId = ws.oid || ws.id;
            const modeSelected = workspaceChooserMode;
            setWorkspaceChooserMode(null);
            setBillTargetOwnerId(chosenId);
            if (modeSelected === 'history') {
              setShowBillsHistoryModal(true);
            } else {
              setReturnToBillsHistory(false);
              setSelectedBillToView(null);
              setShowOwnerBillModal(true);
            }
          }}
        />
      )}

      {/* Owner Bill / Parchi Modal */}
      {showOwnerBillModal && (
        <Suspense fallback={modalLoadingFallback}>
          <OwnerBillModal
          key={`owner-bill-${modalOwnerId}-${selectedBillToView?.id || selectedBillToView?._id || 'new'}-${focusPostBillOnOpen ? 'settle' : 'view'}`}
          ownerId={modalOwnerId}
          ownerName={modalOwnerName}
          candidateLots={modalCandidateLots}
          candidatePayments={ownerPaymentsForBill}
          existingBill={selectedBillToView}
          initialFocusPostBill={focusPostBillOnOpen}
          initialPreviousBalance={modalInitialPreviousBalance}
          initialFirstBillAnchorMs={modalFirstBillAnchorMs}
          workspaceOptions={viewAllWorkspaces ? workspaceOptionsList : []}
          onSwitchWorkspace={
            viewAllWorkspaces && workspaceOptionsList.length > 1
              ? (nextOwnerId) => setBillTargetOwnerId(String(nextOwnerId || ''))
              : null
          }
          onRefreshPayments={() => void refreshData()}
          onClose={() => {
            setShowOwnerBillModal(false);
            setFocusPostBillOnOpen(false);
            setSelectedBillToView(null);
            if (returnToBillsHistory) {
              setReturnToBillsHistory(false);
              setShowBillsHistoryModal(true);
            }
          }}
          onSaved={(savedBill) => {
            const savedBizId = String(savedBill?.businessOwnerId || modalOwnerId || '');
            const billedLots = savedBill?.lots || [];
            applyOwnerBillSavedLocally?.({ ...savedBill, businessOwnerId: savedBizId });
            if (selectedBillToView) {
              revertLotsBilledLocally(
                selectedBillToView.id || selectedBillToView._id,
                selectedBillToView.billNo,
                selectedBillToView.bookNo,
                savedBizId,
                selectedBillToView.lots
              );
            }
            if (savedBill?.status !== 'draft') {
              markLotsBilledLocally(billedLots, { ...savedBill, businessOwnerId: savedBizId });
            }
            setOptimisticCompletions((prev) => {
              const next = { ...prev };
              (selectedBillToView?.lots || []).forEach((bl) => {
                const id = String(bl.lotId || bl.id || bl._id || '');
                if (id) delete next[id];
              });
              if (savedBill?.status !== 'draft') {
                billedLots.forEach((bl) => {
                  const id = String(bl.lotId || bl.id || bl._id || '');
                  if (id) {
                    next[id] = {
                      lotPatch: {
                        status: 'completed',
                        ownerBillId: savedBill?.id || savedBill?._id,
                        billedInBillNo: savedBill?.billNo,
                        billedInBookNo: savedBill?.bookNo,
                      },
                    };
                  }
                });
              }
              return next;
            });
            refreshData({ force: true });
            fetchOwnerBills(savedBizId);
          }}
          />
        </Suspense>
      )}

      {/* Owner Past Bills History Modal */}
      {showBillsHistoryModal && (
        <Suspense fallback={modalLoadingFallback}>
          <OwnerBillsListModal
          ownerId={modalOwnerId}
          ownerName={modalOwnerName}
          workspaceOptions={viewAllWorkspaces ? workspaceOptionsList : []}
          onSwitchOwner={
            viewAllWorkspaces && workspaceOptionsList.length > 1
              ? (nextOwnerId) => setBillTargetOwnerId(String(nextOwnerId || ''))
              : null
          }
          onClose={() => setShowBillsHistoryModal(false)}
          onSelectBill={(b, opts) => {
            const billOwner = String(b?.businessOwnerId?._id ?? b?.businessOwnerId ?? modalOwnerId);
            if (billOwner) setBillTargetOwnerId(billOwner);
            setReturnToBillsHistory(true);
            setFocusPostBillOnOpen(Boolean(opts?.focusPostBill));
            setSelectedBillToView(b);
            setShowOwnerBillModal(true);
          }}
          onCreateNew={() => {
            setShowBillsHistoryModal(false);
            setReturnToBillsHistory(true);
            setFocusPostBillOnOpen(false);
            setSelectedBillToView(null);
            setShowOwnerBillModal(true);
          }}
          onBillDeleted={(b, deletedOwnerId) => {
            const ownerForRevert = String(
              deletedOwnerId || b?.businessOwnerId?._id || b?.businessOwnerId || modalOwnerId || ''
            );
            applyOwnerBillDeletedLocally?.(b?.id || b?._id);
            revertLotsBilledLocally(b?.id || b?._id, b?.billNo, b?.bookNo, ownerForRevert, b?.lots);
            setOptimisticCompletions((prev) => {
              const next = { ...prev };
              (b?.lots || []).forEach((bl) => {
                const id = String(bl.lotId || bl.id || bl._id || '');
                if (id) delete next[id];
              });
              return next;
            });
            refreshData({ force: true });
            fetchOwnerBills(ownerForRevert);
          }}
          />
        </Suspense>
      )}
    </div>
  );
}
