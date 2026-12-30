import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiService } from '../services/api';
import { disconnectRealtime, onDataChanged, onRealtimeConnect } from '../services/realtime';
import { useAuth } from './AuthContext';
import {
  normalizeDateString,
  normalizeLotData,
  normalizeParty,
  normalizeOwners,
  businessOwnerIdToString,
  INITIAL_PARTY_EDITS,
  mergePartyEditsFromRemote,
} from '../utils/lotNormalizer';
import { toLocalYmd } from '../utils/dateFilters';
import { clearOwnerBillsSessionCache } from '../utils/ownerBillCache';
import {
  readBootstrapIdbCache,
  writeBootstrapIdbCache,
  clearBootstrapIdbCache,
} from '../utils/bootstrapIdbCache';
import { createRecentWriteRegistry } from '../utils/recentWrites';
import { normalizeOwnerBillRow, billBelongsToWorkspace } from '../utils/ownerBillDefaults';

const INITIAL_OWNER_BILLS = [];

import { usePartiesData, INITIAL_PARTIES } from '../hooks/usePartiesData';
import { useBusinessOwnersData } from '../hooks/useBusinessOwnersData';
import { useNotificationsData } from '../hooks/useNotificationsData';
import { usePaymentsData, INITIAL_PAYMENTS } from '../hooks/usePaymentsData';

const AppContext = createContext(null);
const AppStatusContext = createContext(null);
const BackgroundRefreshContext = createContext(false);

const INITIAL_GHAUSIA = [];
const BUSINESS_OWNER_KEY = 'waqas_emb_business_owner_id';
const WORKSPACE_VIEW_ALL_KEY = 'waqas_emb_workspace_view_all';

export const ADMIN_ALL_WORKSPACES_ID = '__all_workspaces__';

const FULL_REFRESH_INTERVAL_MS = 45_000;
const NAV_REFRESH_MIN_INTERVAL_MS = 30_000;
const REALTIME_MIN_INTERVAL_MS = 2_500;
const WRITE_SETTLE_MS = 2_500;

export function AppProvider({ children }) {
  const { isAuthenticated, user } = useAuth();
  const queryClient = useQueryClient();

  // 1. Ref tracking
  const hasLoadedOnceRef = useRef(false);
  const workspaceSwitchRef = useRef(false);
  const loadGenerationRef = useRef(0);
  const isBackgroundRefreshRef = useRef(false);

  const lastRefreshRef = useRef(0);
  const lastFullBootstrapRef = useRef(0);
  const lastAnyRefreshRef = useRef(0);

  const pendingWritesRef = useRef(0);
  const lastWriteAtRef = useRef(0);

  const ledgerReceiptsLoadRef = useRef(null);

  // 2. Track Write helper for pause-on-save
  const invalidateBootstrapCache = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
  }, [queryClient]);

  const trackWrite = useCallback(
    (promise) => {
      pendingWritesRef.current += 1;
      return Promise.resolve(promise).finally(() => {
        pendingWritesRef.current = Math.max(0, pendingWritesRef.current - 1);
        lastWriteAtRef.current = Date.now();
        invalidateBootstrapCache();
      });
    },
    [invalidateBootstrapCache]
  );

  const isRefreshSuppressed = useCallback(
    () => pendingWritesRef.current > 0 || Date.now() - lastWriteAtRef.current < WRITE_SETTLE_MS,
    []
  );

  // 3. Domain Hooks
  const {
    parties,
    setParties,
    addParty,
    updateParty,
    deleteParty,
    getPartyById,
    getPartyName,
    reconcileServerParties,
    resetRecentPartyWrites,
  } = usePartiesData({ trackWrite });

  const {
    businessOwners,
    setBusinessOwners,
    activeBusinessOwnerId,
    setActiveBusinessOwnerId,
    viewAllWorkspaces,
    setViewAllWorkspaces,
    selectBusinessOwner,
    selectAllWorkspacesView,
    createBusinessOwner,
  } = useBusinessOwnersData({ invalidateBootstrapCache, workspaceSwitchRef });

  const {
    notifications,
    setNotifications,
    notificationUnreadCount,
    setNotificationUnreadCount,
    refreshNotifications,
    markNotificationRead,
    applyRemoteNotificationRead,
    markAllNotificationsRead,
    markNotificationsReadByContext,
    applyLocalNotificationsReadByContext,
    clearPendingLotNotice,
    pendingLotNotice,
    setPendingLotNotice,
    activeAnnouncement,
    setActiveAnnouncement,
    partyMotivation,
  } = useNotificationsData({
    isAuthenticated,
    userRole: user?.role,
    userId: user?._id || user?.id || '',
  });

  const {
    payments,
    adminReportingPayments,
    setAdminReportingPayments,
    partyCrossPayments,
    setPartyCrossPayments,
    addPayment,
    updatePayment,
    deletePayment,
    applyPaymentPatchedLocally,
    reconcileServerPayments,
    resetRecentPaymentWrites,
  } = usePaymentsData({ trackWrite, userRole: user?.role, activeBusinessOwnerId });

  // 4. Lots and Party Edits State (single superset stores; active workspace slices derived via useMemo)
  const [adminReportingLots, setAdminReportingLots] = useState(INITIAL_GHAUSIA);
  const [adminReportingPartyEdits, setAdminReportingPartyEdits] = useState(INITIAL_PARTY_EDITS);
  const [adminReportingOwnerBills, setAdminReportingOwnerBills] = useState(INITIAL_OWNER_BILLS);

  const [partyCrossLots, setPartyCrossLots] = useState(INITIAL_GHAUSIA);
  const [partyCrossPartyEdits, setPartyCrossPartyEdits] = useState(INITIAL_PARTY_EDITS);

  const adminReportingLotsRef = useRef(adminReportingLots);
  adminReportingLotsRef.current = adminReportingLots;
  const partyCrossLotsRef = useRef(partyCrossLots);
  partyCrossLotsRef.current = partyCrossLots;
  const businessOwnersRef = useRef(businessOwners);
  businessOwnersRef.current = businessOwners;

  /** Recent local lot writes, re-applied over stale bootstrap snapshots (prevents old status/amount flashing). */
  const recentLotWritesRef = useRef(null);
  if (!recentLotWritesRef.current) recentLotWritesRef.current = createRecentWriteRegistry();
  const reconcileServerLots = useCallback(
    (list) => recentLotWritesRef.current.reconcile(list),
    []
  );

  /** Recent local OwnerBill writes, re-applied over stale bootstrap snapshots. */
  const recentOwnerBillWritesRef = useRef(null);
  if (!recentOwnerBillWritesRef.current) recentOwnerBillWritesRef.current = createRecentWriteRegistry();

  const activeBusinessOwnerIdRef = useRef(activeBusinessOwnerId);
  activeBusinessOwnerIdRef.current = activeBusinessOwnerId;

  const ghausiaLots = useMemo(() => {
    if (user?.role === 'admin') {
      const active = String(activeBusinessOwnerId ?? '').trim();
      if (!active) return adminReportingLots;
      return adminReportingLots.filter((l) => {
        const resolved = businessOwnerIdToString(l?.businessOwnerId).trim();
        return !resolved || resolved === active;
      });
    }
    if (user?.role === 'party') {
      return partyCrossLots;
    }
    return INITIAL_GHAUSIA;
  }, [user?.role, activeBusinessOwnerId, adminReportingLots, partyCrossLots]);

  const partyEdits = useMemo(() => {
    if (user?.role === 'admin') {
      const active = String(activeBusinessOwnerId ?? '').trim();
      if (!active) return adminReportingPartyEdits;
      const scopedLotIds = new Set();
      for (const l of ghausiaLots) {
        if (l?.id != null) scopedLotIds.add(String(l.id));
      }
      const next = {};
      for (const [lotId, pe] of Object.entries(adminReportingPartyEdits)) {
        const peBiz = businessOwnerIdToString(pe?.businessOwnerId).trim();
        if (scopedLotIds.has(lotId) || (peBiz && peBiz === active)) {
          next[lotId] = pe;
        }
      }
      return next;
    }
    if (user?.role === 'party') {
      return partyCrossPartyEdits;
    }
    return INITIAL_PARTY_EDITS;
  }, [user?.role, activeBusinessOwnerId, adminReportingPartyEdits, ghausiaLots, partyCrossPartyEdits]);

  // Loading States
  const [initialDataPhase, setInitialDataPhase] = useState('idle');
  const [scopedDataLoading, setScopedDataLoading] = useState(true);
  const [backgroundRefreshing, setBackgroundRefreshing] = useState(false);
  const [bootstrapLoadError, setBootstrapLoadError] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [ledgerReceiptsVersion, setLedgerReceiptsVersion] = useState(0);

  const initialDataLoading = initialDataPhase === 'idle';

  // Apply Payloads Helpers
  const applyReporting = useCallback((reporting) => {
    if (!reporting) return;
    if (Array.isArray(reporting.lots)) {
      setAdminReportingLots(reconcileServerLots(reporting.lots.map(normalizeLotData)));
    }
    if (Array.isArray(reporting.payments)) {
      setAdminReportingPayments(reconcileServerPayments(reporting.payments));
    }
    if (Array.isArray(reporting.partyEdits)) {
      setAdminReportingPartyEdits((prev) => mergePartyEditsFromRemote(reporting.partyEdits, prev, { prune: true }));
    }
    if (Array.isArray(reporting.ownerBills)) {
      setAdminReportingOwnerBills(
        recentOwnerBillWritesRef.current.reconcile(
          reporting.ownerBills.map(normalizeOwnerBillRow)
        )
      );
    }
  }, [setAdminReportingPayments, reconcileServerLots, reconcileServerPayments]);

  const applyPartyCross = useCallback((cross) => {
    if (!cross) return;
    if (Array.isArray(cross.lots)) {
      setPartyCrossLots(reconcileServerLots(cross.lots.map(normalizeLotData)));
    }
    if (Array.isArray(cross.payments)) {
      setPartyCrossPayments(reconcileServerPayments(cross.payments));
    }
    if (Array.isArray(cross.partyEdits)) {
      setPartyCrossPartyEdits((prev) => mergePartyEditsFromRemote(cross.partyEdits, prev, { prune: true }));
    }
  }, [setPartyCrossPayments, reconcileServerLots, reconcileServerPayments]);

  const applyScopedFallback = useCallback((data) => {
    if (!data || data.reporting || data.partyCross) return;
    if (user?.role === 'admin') {
      if (Array.isArray(data.ghausiaLots)) {
        setAdminReportingLots(reconcileServerLots(data.ghausiaLots.map(normalizeLotData)));
      }
      if (Array.isArray(data.payments)) setAdminReportingPayments(reconcileServerPayments(data.payments));
      if (Array.isArray(data.partyEdits)) {
        setAdminReportingPartyEdits((prev) => mergePartyEditsFromRemote(data.partyEdits, prev, { prune: true }));
      }
    } else if (user?.role === 'party') {
      if (Array.isArray(data.ghausiaLots)) {
        setPartyCrossLots(reconcileServerLots(data.ghausiaLots.map(normalizeLotData)));
      }
      if (Array.isArray(data.payments)) setPartyCrossPayments(reconcileServerPayments(data.payments));
      if (Array.isArray(data.partyEdits)) {
        setPartyCrossPartyEdits((prev) => mergePartyEditsFromRemote(data.partyEdits, prev, { prune: true }));
      }
    }
  }, [setAdminReportingPayments, setPartyCrossPayments, user?.role, reconcileServerLots, reconcileServerPayments]);

  // Receipts Helpers
  const mergeReceiptRows = useCallback((setter, rows) => {
    if (!Array.isArray(rows) || rows.length === 0) return;
    setter((prev) => {
      const next = { ...prev };
      rows.forEach((row) => {
        const lotId = row?.lotId != null ? String(row.lotId) : '';
        if (!lotId) return;
        const incomingReceipt = row.receipt ?? '';
        const incomingLotImages = Array.isArray(row.lotImages) ? row.lotImages : undefined;
        if (!incomingReceipt && incomingLotImages === undefined) return;
        const existing = next[lotId] || { lotId };
        const lotImagesCount =
          incomingLotImages !== undefined
            ? incomingLotImages.length
            : Number.isFinite(Number(row.lotImagesCount))
              ? Number(row.lotImagesCount)
              : existing.lotImagesCount;
        next[lotId] = {
          ...existing,
          ...(incomingReceipt ? { receipt: incomingReceipt, hasReceipt: true } : {}),
          ...(incomingLotImages !== undefined
            ? {
              lotImages: incomingLotImages,
              lotImagesCount,
              hasLotImages: incomingLotImages.length > 0,
            }
            : {}),
        };
      });
      return next;
    });
  }, []);

  const loadLedgerReceipts = useCallback(
    async (opts = {}) => {
      if (!isAuthenticated) return;
      if (user?.role !== 'admin' && user?.role !== 'party') return;

      if (opts.force) {
        ledgerReceiptsLoadRef.current = null;
      } else if (ledgerReceiptsLoadRef.current) {
        return ledgerReceiptsLoadRef.current;
      }

      const task = (async () => {
        try {
          if (user?.role === 'admin') {
            const reporting = await apiService.getPartyEdits({
              scope: 'all',
              includeReceipts: true,
            });
            mergeReceiptRows(setAdminReportingPartyEdits, reporting);
          } else {
            const cross = await apiService.getPartyEdits({
              skipTenantHeader: true,
              partyScope: 'all',
              includeReceipts: true,
            });
            mergeReceiptRows(setPartyCrossPartyEdits, cross);
          }
          setLedgerReceiptsVersion((v) => v + 1);
        } catch (error) {
          console.warn('Ledger receipt load failed', error);
          ledgerReceiptsLoadRef.current = null;
          throw error;
        }
      })();

      ledgerReceiptsLoadRef.current = task;
      return task;
    },
    [isAuthenticated, mergeReceiptRows, user?.role]
  );

  const invalidateLotReceipt = useCallback((lotId) => {
    const id = lotId != null ? String(lotId) : '';
    if (!id) return;
    apiService.invalidateMediaCacheById?.(id);
    const clear = (prev) => {
      const existing = prev[id];
      if (!existing) return prev;
      if (
        !existing.receipt &&
        !existing.partyVoiceNote &&
        !existing.adminVoiceNote &&
        !(Array.isArray(existing.lotImages) && existing.lotImages.length > 0)
      ) {
        return prev;
      }
      return {
        ...prev,
        [id]: {
          ...existing,
          receipt: '',
          partyVoiceNote: '',
          adminVoiceNote: '',
          lotImages: [],
        },
      };
    };
    setAdminReportingPartyEdits(clear);
    setPartyCrossPartyEdits(clear);
  }, []);

  const patchLotReceipt = useCallback(
    (lotId, receipt) => {
      if (!lotId || !receipt) return;
      const merge = (prev) => {
        const existing = prev[lotId];
        if (existing?.receipt === receipt) return prev;
        return { ...prev, [lotId]: { ...(existing || { lotId }), receipt, hasReceipt: true } };
      };
      if (user?.role === 'admin') setAdminReportingPartyEdits(merge);
      if (user?.role === 'party') setPartyCrossPartyEdits(merge);
    },
    [user?.role]
  );

  const patchLotImages = useCallback(
    (lotId, lotImages) => {
      if (!lotId || !Array.isArray(lotImages)) return;
      const count = lotImages.length;
      const merge = (prev) => {
        const existing = prev[lotId] || { lotId };
        return {
          ...prev,
          [lotId]: {
            ...existing,
            lotImages,
            lotImagesCount: count,
            hasLotImages: count > 0,
          },
        };
      };
      if (user?.role === 'admin') setAdminReportingPartyEdits(merge);
      if (user?.role === 'party') setPartyCrossPartyEdits(merge);
    },
    [user?.role]
  );

  const patchLotVoiceNotes = useCallback(
    (lotId, voicePatch) => {
      const id = lotId != null ? String(lotId) : '';
      if (!id || !voicePatch || typeof voicePatch !== 'object') return;
      const merge = (prev) => {
        const existing = prev[id] || { lotId: id };
        const nextRow = { ...existing };
        if (Object.prototype.hasOwnProperty.call(voicePatch, 'partyVoiceNote')) {
          nextRow.partyVoiceNote = voicePatch.partyVoiceNote || '';
          nextRow.hasPartyVoiceNote = Boolean(nextRow.partyVoiceNote);
        } else if (typeof voicePatch.hasPartyVoiceNote === 'boolean') {
          nextRow.hasPartyVoiceNote = voicePatch.hasPartyVoiceNote;
        }
        if (Object.prototype.hasOwnProperty.call(voicePatch, 'partyVoiceNoteDuration')) {
          nextRow.partyVoiceNoteDuration = Number(voicePatch.partyVoiceNoteDuration) || 0;
        }
        if (Object.prototype.hasOwnProperty.call(voicePatch, 'adminVoiceNote')) {
          nextRow.adminVoiceNote = voicePatch.adminVoiceNote || '';
          nextRow.hasAdminVoiceNote = Boolean(nextRow.adminVoiceNote);
        } else if (typeof voicePatch.hasAdminVoiceNote === 'boolean') {
          nextRow.hasAdminVoiceNote = voicePatch.hasAdminVoiceNote;
        }
        if (Object.prototype.hasOwnProperty.call(voicePatch, 'adminVoiceNoteDuration')) {
          nextRow.adminVoiceNoteDuration = Number(voicePatch.adminVoiceNoteDuration) || 0;
        }
        return { ...prev, [id]: nextRow };
      };
      if (user?.role === 'admin') setAdminReportingPartyEdits(merge);
      if (user?.role === 'party') setPartyCrossPartyEdits(merge);
    },
    [user?.role]
  );

  // Background Refreshes
  const runLightBootstrapRefresh = useCallback(async () => {
    if (!isAuthenticated || user?.role === 'super_admin' || user?.role === 'personal_khata') return;
    if (isRefreshSuppressed()) return;

    const gen = ++loadGenerationRef.current;
    const isAdminUser = user?.role === 'admin';
    const partyOpts = isAdminUser ? {} : { skipTenantHeader: true };

    setBackgroundRefreshing(true);
    try {
      const reqStart = Date.now();
      const fullBootstrapKey = [
        'bootstrap',
        user?._id,
        user?.role,
        'superset',
      ];
      // Directly call apiService to ensure reqStart accurately reflects the start of the network request.
      const full = await apiService.getBootstrap({ ...partyOpts });
      queryClient.setQueryData(fullBootstrapKey, full);
      if (gen !== loadGenerationRef.current) return;
      if (pendingWritesRef.current > 0 || lastWriteAtRef.current > reqStart) return;

      if (Array.isArray(full?.parties)) {
        setParties(reconcileServerParties(full.parties.map(normalizeParty)));
      }
      if (isAdminUser) {
        if (Array.isArray(full?.businessOwners)) {
          setBusinessOwners(normalizeOwners(full.businessOwners));
        }
        applyReporting(full?.reporting);
      } else {
        setBusinessOwners(normalizeOwners(full?.businessOwners));
        applyPartyCross(full?.partyCross);
      }
      applyScopedFallback(full);
      setBootstrapLoadError(null);
      void writeBootstrapIdbCache(user?._id || user?.id, user?.role, full);
    } catch (error) {
      if (gen === loadGenerationRef.current) {
        console.warn('Background refresh failed', error);
      }
    } finally {
      if (gen === loadGenerationRef.current) {
        setBackgroundRefreshing(false);
      }
    }
  }, [
    applyPartyCross,
    applyReporting,
    applyScopedFallback,
    isAuthenticated,
    isRefreshSuppressed,
    queryClient,
    setBusinessOwners,
    setParties,
    reconcileServerParties,
    user?._id,
    user?.id,
    user?.role,
  ]);

  const refreshData = useCallback(
    (opts = {}) => {
      if (!isAuthenticated) return;
      if (user?.role === 'super_admin' || user?.role === 'personal_khata') return;
      if (isRefreshSuppressed() && !opts.force) return;
      const now = Date.now();
      if (now - lastRefreshRef.current < 800 && !opts.force) return;
      lastRefreshRef.current = now;

      if (opts.force) {
        lastFullBootstrapRef.current = 0;
      }

      if (
        hasLoadedOnceRef.current &&
        !opts.force &&
        now - lastAnyRefreshRef.current < NAV_REFRESH_MIN_INTERVAL_MS
      ) {
        return;
      }

      if (
        hasLoadedOnceRef.current &&
        !opts.force &&
        now - lastFullBootstrapRef.current < FULL_REFRESH_INTERVAL_MS
      ) {
        lastAnyRefreshRef.current = now;
        void runLightBootstrapRefresh();
        return;
      }

      lastFullBootstrapRef.current = now;
      lastAnyRefreshRef.current = now;
      isBackgroundRefreshRef.current = true;
      queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
      setRefreshTick((t) => t + 1);
    },
    [isAuthenticated, isRefreshSuppressed, user?.role, queryClient, runLightBootstrapRefresh]
  );

  // App Data Bootstrap Effect
  const prevUserIdRef = useRef(null);

  useEffect(() => {
    const clearAllData = () => {
      queryClient.clear();
      recentLotWritesRef.current?.clear();
      recentOwnerBillWritesRef.current?.clear();
      resetRecentPaymentWrites();
      resetRecentPartyWrites();
      clearOwnerBillsSessionCache();
      setParties(INITIAL_PARTIES);
      setAdminReportingLots(INITIAL_GHAUSIA);
      setAdminReportingPayments(INITIAL_PAYMENTS);
      setAdminReportingPartyEdits(INITIAL_PARTY_EDITS);
      setAdminReportingOwnerBills(INITIAL_OWNER_BILLS);
      setPartyCrossLots(INITIAL_GHAUSIA);
      setPartyCrossPartyEdits(INITIAL_PARTY_EDITS);
      setPartyCrossPayments(INITIAL_PAYMENTS);
      setBusinessOwners([]);
    };

    const currentUid = user?._id || user?.id || null;
    if (prevUserIdRef.current !== currentUid) {
      if (prevUserIdRef.current) {
        clearAllData();
        void clearBootstrapIdbCache();
      }
      hasLoadedOnceRef.current = false;
      prevUserIdRef.current = currentUid;
    }

    const markLoaded = (didFullBootstrap = false) => {
      setInitialDataPhase('full');
      setScopedDataLoading(false);
      setBackgroundRefreshing(false);
      hasLoadedOnceRef.current = true;
      if (didFullBootstrap) {
        lastFullBootstrapRef.current = Date.now();
      }
    };

    if (!isAuthenticated || user?.role === 'super_admin' || user?.role === 'personal_khata') {
      clearAllData();
      try {
        localStorage.removeItem(WORKSPACE_VIEW_ALL_KEY);
      } catch {
        /* ignore */
      }
      setViewAllWorkspaces(false);
      markLoaded();
      return;
    }

    const isAdminUser = user?.role === 'admin';
    const partyOpts = isAdminUser ? {} : { skipTenantHeader: true };

    const fullBootstrapKey = [
      'bootstrap',
      user?._id,
      user?.role,
      'superset',
    ];

    function applyBootstrapSnapshot(full) {
      queryClient.setQueryData(fullBootstrapKey, full);

      if (Array.isArray(full?.parties)) {
        setParties(reconcileServerParties(full.parties.map(normalizeParty)));
      }

      if (isAdminUser) {
        const remoteOwners = normalizeOwners(full?.businessOwners);
        setBusinessOwners(remoteOwners);
        if (remoteOwners.length === 0) {
          try {
            localStorage.removeItem(BUSINESS_OWNER_KEY);
            localStorage.removeItem(WORKSPACE_VIEW_ALL_KEY);
          } catch {
            /* ignore */
          }
          setViewAllWorkspaces(false);
          setActiveBusinessOwnerId('');
          clearAllData();
          return false;
        }
        const curBizId = String(activeBusinessOwnerIdRef.current || '').trim();
        const selectedExists = remoteOwners.some(
          (owner) => String(owner.id || owner._id) === curBizId
        );
        const nextOwner = selectedExists
          ? curBizId
          : String(remoteOwners[0]?.id || remoteOwners[0]?._id || '');
        if (nextOwner && nextOwner !== curBizId) {
          try {
            localStorage.setItem(BUSINESS_OWNER_KEY, nextOwner);
          } catch {
            /* ignore */
          }
          setActiveBusinessOwnerId(nextOwner);
        }
        applyReporting(full?.reporting);
      } else {
        setBusinessOwners(normalizeOwners(full?.businessOwners));
        applyPartyCross(full?.partyCross);
      }
      applyScopedFallback(full);
      setBootstrapLoadError(null);
      return true;
    }

    async function loadAppData() {
      const gen = ++loadGenerationRef.current;
      const isFirst = !hasLoadedOnceRef.current;
      const isBg = !isFirst && isBackgroundRefreshRef.current;
      isBackgroundRefreshRef.current = false;

      if (isFirst) {
        setInitialDataPhase('idle');
        setScopedDataLoading(true);
        setBootstrapLoadError(null);
      } else if (isBg) {
        setBackgroundRefreshing(true);
      }

      let hydratedFromIdb = false;
      let networkResolved = false;

      try {
        const reqStart = Date.now();
        // Start network bootstrap immediately at t=0ms; hydrate local IndexedDB snapshot in parallel (~15ms)
        const networkPromise = apiService.getBootstrap({ ...partyOpts });

        if (isFirst && currentUid) {
          void readBootstrapIdbCache(currentUid, user?.role).then((cached) => {
            if (
              !cached ||
              networkResolved ||
              gen !== loadGenerationRef.current ||
              pendingWritesRef.current > 0
            ) {
              return;
            }
            hydratedFromIdb = true;
            applyBootstrapSnapshot(cached);
            markLoaded(false);
            setBackgroundRefreshing(true);
          });
        }

        const full = await networkPromise;
        networkResolved = true;
        if (gen !== loadGenerationRef.current) return;
        if (pendingWritesRef.current > 0 || lastWriteAtRef.current > reqStart) {
          markLoaded(false);
          return;
        }

        const hasOwners = applyBootstrapSnapshot(full);
        markLoaded(true);
        if (hasOwners && currentUid) {
          void writeBootstrapIdbCache(currentUid, user?.role, full);
        }
      } catch (error) {
        networkResolved = true;
        console.error('Unable to load bootstrap data', error);
        if (gen === loadGenerationRef.current && isFirst && !hydratedFromIdb) {
          setBootstrapLoadError(error?.message || 'Unable to load data');
        }
        if (gen === loadGenerationRef.current) {
          markLoaded(false);
        }
      }
    }

    loadAppData();
  }, [
    applyPartyCross,
    applyReporting,
    applyScopedFallback,
    isAuthenticated,
    queryClient,
    refreshTick,
    setActiveBusinessOwnerId,
    setBusinessOwners,
    setParties,
    reconcileServerParties,
    setAdminReportingPayments,
    setPartyCrossPayments,
    setViewAllWorkspaces,
    resetRecentPartyWrites,
    resetRecentPaymentWrites,
    user?._id,
    user?.id,
    user?.role,
  ]);

  // Workspace switching is instant via derived state; only refresh in background if stale (> 15s)
  useEffect(() => {
    if (!hasLoadedOnceRef.current || !workspaceSwitchRef.current) return;
    workspaceSwitchRef.current = false;
    setScopedDataLoading(false);
    if (Date.now() - lastAnyRefreshRef.current > 15_000) {
      lastAnyRefreshRef.current = Date.now();
      void runLightBootstrapRefresh();
    }
  }, [activeBusinessOwnerId, runLightBootstrapRefresh]);

  // Tab Visibility Refresh Effect
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    if (user?.role === 'super_admin' || user?.role === 'personal_khata') return undefined;

    let timer = null;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshNotifications();
        if (hasLoadedOnceRef.current) {
          if (Date.now() - lastAnyRefreshRef.current < NAV_REFRESH_MIN_INTERVAL_MS) return;
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            lastAnyRefreshRef.current = Date.now();
            void runLightBootstrapRefresh();
          }, 150);
        }
      }
    };

    const onFocus = () => {
      void refreshNotifications();
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      if (timer) clearTimeout(timer);
    };
  }, [isAuthenticated, user?.role, runLightBootstrapRefresh, refreshNotifications]);

  // Realtime Socket Effect
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    if (user?.role !== 'admin' && user?.role !== 'party') return undefined;

    const onSockConnect = () => {
      void refreshNotifications();
    };
    const unsubscribeConnect = onRealtimeConnect(onSockConnect);
    let timer = null;
    const pendingLotIds = new Set();
    const handleChange = (payload) => {
      if (!hasLoadedOnceRef.current) return;

      const currentUserId = String(user?._id || user?.id || '');
      const action = payload && payload.action != null ? String(payload.action) : '';
      const isTargetMe = !payload?.targetUserId || String(payload.targetUserId) === currentUserId;

      if (action === 'notification_read_all') {
        if (isTargetMe) {
          const now = new Date().toISOString();
          setNotifications((prev) => prev.map((n) => (n.readAt ? n : { ...n, readAt: now })));
          setNotificationUnreadCount(0);
          clearPendingLotNotice?.();
          void refreshNotifications();
        }
        return;
      }

      if (action === 'notification_read') {
        if (isTargetMe) {
          const notifId = payload.notificationId ? String(payload.notificationId) : '';
          if (notifId) {
            applyRemoteNotificationRead(notifId);
          } else {
            setNotificationUnreadCount((c) => Math.max(0, c - 1));
          }
          void refreshNotifications();
        }
        return;
      }

      if (action === 'notifications_marked_read') {
        if (isTargetMe) {
          applyLocalNotificationsReadByContext({
            category: payload.category ? String(payload.category) : '',
            type: payload.type ? String(payload.type) : '',
            types: Array.isArray(payload.types) ? payload.types : [],
            lotId: payload.lotId ? String(payload.lotId).trim() : '',
          });
          void refreshNotifications();
        }
        return;
      }

      const lotId = payload && payload.lotId != null ? String(payload.lotId) : '';
      if (lotId) pendingLotIds.add(lotId);
      if (payload?.paymentId != null) {
        apiService.invalidateMediaCacheById?.(String(payload.paymentId));
      }

      const isOwnWriteEcho =
        Boolean(payload?.actorUserId) &&
        Boolean(currentUserId) &&
        String(payload.actorUserId) === currentUserId &&
        isRefreshSuppressed();
      if (isOwnWriteEcho) {
        if (lotId) pendingLotIds.delete(lotId);
        return;
      }

      const adminActions = new Set([
        'lot_pending_review',
        'bill_revision_request',
        'lots_billed',
        'lots_unbilled',
        'owner_bill_created',
        'owner_bill_updated',
        'owner_bill_deleted',
      ]);
      const partyActions = new Set([
        'lot_rejected',
        'lot_approved',
        'lot_dispatched',
        'lot_assigned',
        'bill_revision_approved',
        'bill_revision_rejected',
      ]);
      const sharedPaymentActions = new Set([
        'payment_recorded',
        'payment_updated',
        'payment_deleted',
      ]);
      const shouldNotifyRole =
        sharedPaymentActions.has(action) ||
        (user?.role === 'admin' && adminActions.has(action)) ||
        (user?.role === 'party' && partyActions.has(action));

      if (shouldNotifyRole) {
        setPendingLotNotice({
          action,
          lotId: lotId || (payload.paymentId != null ? String(payload.paymentId) : ''),
          linkPath: payload.linkPath || (action === 'payment_recorded' ? '/payments' : ''),
          partyId: payload.partyId != null ? String(payload.partyId) : '',
          at: payload.at || Date.now(),
        });
        void refreshNotifications();
      }

      if (action === 'admin_broadcast_start') {
        if (payload.targetPartyId === 'all' || payload.targetPartyId === String(user?.partyId) || user?.role === 'admin') {
          setActiveAnnouncement({ ...payload, isActive: true });
        }
        return;
      }
      if (action === 'admin_broadcast_stop') {
        setActiveAnnouncement(null);
        return;
      }

      if (Date.now() - lastAnyRefreshRef.current < REALTIME_MIN_INTERVAL_MS) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => handleChange(null), REALTIME_MIN_INTERVAL_MS);
        return;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (isRefreshSuppressed()) {
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => handleChange(payload), WRITE_SETTLE_MS + 50);
          return;
        }
        lastAnyRefreshRef.current = Date.now();
        pendingLotIds.forEach((id) => invalidateLotReceipt(id));
        pendingLotIds.clear();
        setLedgerReceiptsVersion((v) => v + 1);
        void runLightBootstrapRefresh();
      }, 200);
    };

    const unsubscribe = onDataChanged(handleChange);
    return () => {
      unsubscribe();
      unsubscribeConnect();
      if (timer) clearTimeout(timer);
    };
  }, [
    isAuthenticated,
    user?.role,
    user?.id,
    user?._id,
    runLightBootstrapRefresh,
    invalidateLotReceipt,
    isRefreshSuppressed,
    refreshNotifications,
    applyRemoteNotificationRead,
    applyLocalNotificationsReadByContext,
    setNotifications,
    setNotificationUnreadCount,
    setPendingLotNotice,
    clearPendingLotNotice,
    setActiveAnnouncement,
    user?.partyId,
  ]);

  useEffect(() => {
    // Sweep any stale pre-fix sessionStorage OwnerBill caches on app startup / auth transitions.
    clearOwnerBillsSessionCache();
    if (!isAuthenticated) {
      apiService.clearMediaCache?.();
      disconnectRealtime();
    }
  }, [isAuthenticated]);

  // Business Owner CRUD helpers
  const deleteBusinessOwner = useCallback(
    async (id, opts = {}) => {
      const idStr = String(id ?? '').trim();
      if (!idStr) return;
      await apiService.deleteBusinessOwner(id, opts);
      invalidateBootstrapCache();

      const removedLotIds = new Set();
      for (const l of adminReportingLotsRef.current) {
        if (String(l.businessOwnerId ?? '') === idStr) removedLotIds.add(String(l.id));
      }

      const remaining = businessOwnersRef.current.filter((o) => String(o.id || o._id) !== idStr);

      setBusinessOwners(remaining);
      setAdminReportingLots((arr) => arr.filter((l) => String(l.businessOwnerId ?? '') !== idStr));
      setParties((arr) => arr.filter((p) => String(p.businessOwnerId ?? '') !== idStr));
      setAdminReportingPayments((arr) =>
        arr.filter((p) => String(p.businessOwnerId ?? '') !== idStr)
      );
      setAdminReportingOwnerBills((arr) =>
        arr.filter((b) => String(b.businessOwnerId ?? '') !== idStr)
      );
      setAdminReportingPartyEdits((prev) => {
        if (removedLotIds.size === 0) return prev;
        const next = { ...prev };
        for (const lid of removedLotIds) delete next[lid];
        return next;
      });

      if (String(activeBusinessOwnerIdRef.current ?? '') === idStr) {
        if (remaining.length === 0) {
          try {
            localStorage.removeItem(BUSINESS_OWNER_KEY);
            localStorage.removeItem(WORKSPACE_VIEW_ALL_KEY);
          } catch {
            /* ignore */
          }
          setViewAllWorkspaces(false);
          setActiveBusinessOwnerId('');
          setParties(INITIAL_PARTIES);
          setAdminReportingLots(INITIAL_GHAUSIA);
          setAdminReportingPayments(INITIAL_PAYMENTS);
          setAdminReportingPartyEdits(INITIAL_PARTY_EDITS);
        } else {
          selectBusinessOwner(String(remaining[0].id || remaining[0]._id));
        }
      }
    },
    [
      invalidateBootstrapCache,
      selectBusinessOwner,
      setActiveBusinessOwnerId,
      setBusinessOwners,
      setParties,
      setAdminReportingPayments,
      setViewAllWorkspaces,
    ]
  );

  // Lot CRUD Handlers
  const addLot = useCallback(
    async (lot, opts = {}) => {
      const { businessOwnerId } = opts;
      const response = await trackWrite(apiService.createGhausiaLot(lot, businessOwnerId));
      if (Array.isArray(response)) {
        const normArray = response.map(normalizeLotData);
        recentLotWritesRef.current.recordUpsert(normArray);
        if (user?.role === 'admin') {
          setAdminReportingLots((arr) => [...arr, ...normArray]);
        }
        return normArray;
      } else {
        const created = normalizeLotData(response);
        recentLotWritesRef.current.recordUpsert(created);
        if (user?.role === 'admin') {
          setAdminReportingLots((arr) => [...arr, created]);
        }
        return created;
      }
    },
    [trackWrite, user?.role]
  );

  const updateLot = useCallback(
    async (id, patch, opts = {}) => {
      const { businessOwnerId } = opts;
      const response = await trackWrite(apiService.updateGhausiaLot(id, patch, businessOwnerId));

      const isArr = Array.isArray(response);
      const rawList = isArr
        ? response
        : Array.isArray(response?.lots)
          ? response.lots
          : [response];
      const deletedLinkedIdStr =
        !isArr && response?.deletedLinkedId ? String(response.deletedLinkedId) : null;
      const updatedLots = rawList.filter(Boolean).map(normalizeLotData);
      recentLotWritesRef.current.recordUpsert(updatedLots);
      if (deletedLinkedIdStr) recentLotWritesRef.current.recordDelete(deletedLinkedIdStr);

      const applyUpdates = (arr) => {
        let next = [...arr];
        if (deletedLinkedIdStr) {
          next = next.filter((x) => String(x.id) !== deletedLinkedIdStr);
        }
        for (const lot of updatedLots) {
          const lotIdStr = String(lot.id);
          const idx = next.findIndex((x) => String(x.id) === lotIdStr);
          if (idx !== -1) {
            next[idx] = lot;
          } else {
            next.push(lot);
          }
        }
        return next;
      };

      if (user?.role === 'admin') {
        setAdminReportingLots(applyUpdates);
      }
      if (user?.role === 'party') {
        setPartyCrossLots(applyUpdates);
      }
      if (
        deletedLinkedIdStr ||
        (patch && (Object.prototype.hasOwnProperty.call(patch, 'partyId') || Object.prototype.hasOwnProperty.call(patch, 'status')))
      ) {
        const idStr = String(id);
        const prevLot =
          adminReportingLotsRef.current.find((x) => String(x.id) === idStr) ||
          partyCrossLotsRef.current.find((x) => String(x.id) === idStr);
        const isReassigned =
          Boolean(patch) &&
          Object.prototype.hasOwnProperty.call(patch, 'partyId') &&
          Boolean(prevLot) &&
          String(patch.partyId || '') !== String(prevLot.partyId || '');
        const shouldClearOverride =
          Boolean(patch) &&
          (Object.prototype.hasOwnProperty.call(patch, 'partyId') ||
            Object.prototype.hasOwnProperty.call(patch, 'status'));
        const syncPe = (prev) => {
          const base = deletedLinkedIdStr
            ? (() => {
                const copy = { ...prev };
                delete copy[deletedLinkedIdStr];
                return copy;
              })()
            : prev;
          const existingPe = base[idStr];
          if (!existingPe || !shouldClearOverride) return base;
          if (isReassigned) {
            return {
              ...base,
              [idStr]: {
                ...existingPe,
                notes: '',
                partyVoiceNote: '',
                partyVoiceNoteDuration: 0,
                hasPartyVoiceNote: false,
                receipt: '',
                hasReceipt: false,
                lotImages: [],
                lotImagesCount: 0,
                hasLotImages: false,
                partyBillAmount: null,
                completeDate: '',
                overrideStatus: '',
                pendingRevision: undefined,
                billRevisionRequest: undefined,
              },
            };
          }
          return {
            ...base,
            [idStr]: {
              ...existingPe,
              overrideStatus: '',
            },
          };
        };
        if (user?.role === 'admin') setAdminReportingPartyEdits(syncPe);
        if (user?.role === 'party') setPartyCrossPartyEdits(syncPe);
      }
      return isArr ? updatedLots : updatedLots[0];
    },
    [trackWrite, user?.role]
  );

  const deleteLot = useCallback(
    async (id, opts = {}) => {
      const { businessOwnerId } = opts;
      const response = await trackWrite(apiService.deleteGhausiaLot(id, businessOwnerId));
      const idStr = String(id);

      const deletedLinkedIdStr = response && response.deletedLinkedId ? String(response.deletedLinkedId) : null;
      const updatedLinkedLotRaw = response && response.updatedLinkedLot ? response.updatedLinkedLot : null;
      const updatedLinkedLot = updatedLinkedLotRaw ? normalizeLotData(updatedLinkedLotRaw) : null;
      recentLotWritesRef.current.recordDelete(
        deletedLinkedIdStr ? [idStr, deletedLinkedIdStr] : [idStr]
      );
      if (updatedLinkedLot) recentLotWritesRef.current.recordUpsert(updatedLinkedLot);

      const applyUpdates = (arr) => {
        let next = arr.filter((x) => String(x.id) !== idStr);
        if (deletedLinkedIdStr) {
          next = next.filter((x) => String(x.id) !== deletedLinkedIdStr);
        }
        if (updatedLinkedLot) {
          next = next.map((x) => String(x.id) === String(updatedLinkedLot.id) ? updatedLinkedLot : x);
        }
        return next;
      };

      if (user?.role === 'admin') {
        setAdminReportingLots(applyUpdates);
      }
      if (user?.role === 'party') {
        setPartyCrossLots(applyUpdates);
      }
      const pruneDeletedPe = (prev) => {
        const next = { ...prev };
        delete next[idStr];
        if (deletedLinkedIdStr) delete next[deletedLinkedIdStr];
        return next;
      };
      if (user?.role === 'admin') setAdminReportingPartyEdits(pruneDeletedPe);
      if (user?.role === 'party') setPartyCrossPartyEdits(pruneDeletedPe);
    },
    [trackWrite, user?.role]
  );

  const mergeLotAcrossCollections = useCallback(
    (raw) => {
      const normalized = normalizeLotData(raw);
      const idStr = String(normalized.id);
      recentLotWritesRef.current.recordUpsert(normalized);
      const apply = (arr) =>
        arr.some((x) => String(x.id) === idStr)
          ? arr.map((x) => (String(x.id) === idStr ? normalized : x))
          : arr;
      if (user?.role === 'admin') {
        setAdminReportingLots(apply);
      }
      if (user?.role === 'party') {
        setPartyCrossLots(apply);
      }
      return normalized;
    },
    [user?.role]
  );

  const markLotsBilledLocally = useCallback((lotsBilled, billInfo) => {
    if (!lotsBilled || lotsBilled.length === 0) return;
    const billBizId = String(billInfo?.businessOwnerId || '').trim();
    const lotIdSet = new Set(
      lotsBilled
        .map((l) => String(l.lotId || l.id || l._id || '').trim())
        .filter(Boolean)
    );

    const normalizeBilledBaseKey = (raw, suitComponent, isRework) => {
      const s = String(raw || '').trim().toLowerCase();
      if (!s) return '';
      const comp = String(suitComponent || 'main').toLowerCase() === 'dupatta' ? 'dupatta' : 'main';
      const rw = isRework ? '1' : '0';
      return `${comp}:${rw}:${s}`;
    };

    const exactKeysMap = new Map();
    for (const b of lotsBilled) {
      const k = normalizeBilledBaseKey(
        b.lotNo || b.lotNumber,
        b.suitComponent,
        Boolean(b.isRework)
      );
      if (k) exactKeysMap.set(k, b);
    }

    const nowIso = new Date().toISOString();
    const mapLotForBilling = (lot) => {
      const curLotId = String(lot.id || lot._id || '');
      const lotBizId = String(lot.businessOwnerId?._id ?? lot.businessOwnerId ?? '').trim();
      if (billBizId && lotBizId && billBizId !== lotBizId) {
        return null;
      }

      const matchId = Boolean(curLotId && lotIdSet.has(curLotId));
      const lotStatusLower = String(lot.status || '').toLowerCase().trim();
      const isCombinedChildEligible =
        lot.suitComponent === 'dupatta' &&
        lot.linkedLotId &&
        lotIdSet.has(String(lot.linkedLotId)) &&
        (lot.ownerBillingChoice === 'combined' ||
          (lot.ownerBillingChoice !== 'separate' && Number(lot.billAmount || 0) === 0)) &&
        (['received back', 'completed'].includes(lotStatusLower) ||
          (lotStatusLower === 'pending' && !String(lot.partyId || '').trim()));
      const matchCombinedChild = isCombinedChildEligible;
      const curKey = normalizeBilledBaseKey(
        lot.lotNo || lot.lotNumber,
        lot.suitComponent,
        Boolean(lot.isRework)
      );
      const matchByKey = !lotIdSet.size && curKey && exactKeysMap.has(curKey);

      if (matchId || matchCombinedChild || matchByKey) {
        const matchBilled =
          lotsBilled.find(
            (l) => curLotId && String(l.lotId || l.id || l._id || '').trim() === curLotId
          ) || (curKey ? exactKeysMap.get(curKey) : null);

        const updated = {
          ...lot,
          status: 'completed',
          ownerBillId: billInfo?.id || billInfo?._id || lot.ownerBillId,
          billedInBillNo: billInfo?.billNo || lot.billedInBillNo,
          billedInBookNo: billInfo?.bookNo || lot.billedInBookNo,
          completionApprovedAt: lot.completionApprovedAt || nowIso,
          receivedBackDate: lot.receivedBackDate || toLocalYmd(),
          updatedAt: nowIso,
        };

        if (matchBilled && !matchCombinedChild) {
          const r = Number(matchBilled.rate || 0);
          const a = Number(matchBilled.amount || 0);
          if (r > 0) updated.rate = r;
          if (a > 0) {
            updated.billAmount = a;
            updated.totalAmount = a;
          }
        }

        return updated;
      }
      return null;
    };

    const mutated = [];
    for (const lot of adminReportingLotsRef.current || []) {
      const nextLot = mapLotForBilling(lot);
      if (nextLot) mutated.push(nextLot);
    }
    if (mutated.length > 0) {
      recentLotWritesRef.current.recordUpsert(mutated);
    }

    setAdminReportingLots((arr) => arr.map((lot) => mapLotForBilling(lot) || lot));
  }, []);

  const revertLotsBilledLocally = useCallback((billId, billNo, bookNo, businessOwnerId, billLots = []) => {
    const cleanBiz = String(businessOwnerId || '').trim();
    const prevByLotId = new Map();
    const prevChildStatusByMainId = new Map();
    for (const item of billLots || []) {
      const lid = String(item?.lotId || item?.id || item?._id || '').trim();
      if (!lid) continue;
      if (item.preBillAmount != null || item.preBillStatus) {
        prevByLotId.set(lid, {
          rate: item.preBillRate != null ? Number(item.preBillRate) : null,
          billAmount: item.preBillAmount != null ? Number(item.preBillAmount) : null,
          status: item.preBillStatus ? String(item.preBillStatus).trim().toLowerCase() : null,
        });
      }
      if (item.preBillChildStatus) {
        prevChildStatusByMainId.set(lid, String(item.preBillChildStatus).trim().toLowerCase());
      }
    }

    const nowIso = new Date().toISOString();
    const mapLotForRevert = (lot) => {
      const lid = String(lot.id || lot._id || '').trim();
      const matchBillId = billId && String(lot.ownerBillId || '') === String(billId);
      const lotBiz = String(lot.businessOwnerId?._id ?? lot.businessOwnerId ?? '').trim();
      const sameBiz = !cleanBiz || lotBiz === cleanBiz;
      const sameBook = !bookNo || String(lot.billedInBookNo || '') === String(bookNo);
      const matchBillNo =
        Boolean(billNo) &&
        String(lot.billedInBillNo || '') === String(billNo) &&
        sameBook &&
        sameBiz;
      if (matchBillId || matchBillNo) {
        const prev = prevByLotId.get(lid);
        const childPrev =
          lot.suitComponent === 'dupatta' && lot.linkedLotId
            ? prevChildStatusByMainId.get(String(lot.linkedLotId))
            : null;
        const restoredStatus = prev?.status || childPrev || 'received back';
        const clearedOnRevert = ['pending', 'dispatched', 'in progress', 'rejected'].includes(
          restoredStatus
        );
        return {
          ...lot,
          status: restoredStatus,
          ownerBillId: null,
          billedInBillNo: null,
          billedInBookNo: null,
          updatedAt: nowIso,
          ...(prev?.rate != null ? { rate: prev.rate } : {}),
          ...(prev?.billAmount != null
            ? { billAmount: prev.billAmount, totalAmount: prev.billAmount }
            : {}),
          ...(clearedOnRevert
            ? {
                completionApprovedAt: null,
                receivedBackDate: '',
                pendingReviewSubmittedAt: null,
                ...(restoredStatus === 'pending' ? { dispatchedAt: null, dispatchDate: '' } : {}),
              }
            : {}),
        };
      }
      return null;
    };

    const mutated = [];
    for (const lot of adminReportingLotsRef.current || []) {
      const nextLot = mapLotForRevert(lot);
      if (nextLot) mutated.push(nextLot);
    }
    if (mutated.length > 0) {
      recentLotWritesRef.current.recordUpsert(mutated);
    }

    setAdminReportingLots((arr) => arr.map((lot) => mapLotForRevert(lot) || lot));
  }, []);

  const applyOwnerBillSavedLocally = useCallback((rawBill) => {
    if (!rawBill || typeof rawBill !== 'object') return null;
    const normalized = normalizeOwnerBillRow({
      ...rawBill,
      updatedAt: rawBill.updatedAt || new Date().toISOString(),
    });
    const idStr = String(normalized.id || '').trim();
    if (!idStr) return normalized;
    recentOwnerBillWritesRef.current.recordUpsert(normalized);
    setAdminReportingOwnerBills((arr) => {
      const exists = arr.some((x) => String(x.id || x._id) === idStr);
      return exists
        ? arr.map((x) => (String(x.id || x._id) === idStr ? normalized : x))
        : [normalized, ...arr];
    });
    return normalized;
  }, []);

  const applyOwnerBillDeletedLocally = useCallback((billId) => {
    const idStr = String(billId || '').trim();
    if (!idStr) return;
    recentOwnerBillWritesRef.current.recordDelete(idStr);
    setAdminReportingOwnerBills((arr) =>
      arr.filter((x) => String(x.id || x._id) !== idStr)
    );
  }, []);

  const replaceWorkspaceOwnerBills = useCallback((workspaceId, rawBills = []) => {
    const targetBiz = String(workspaceId || '').trim();
    if (!targetBiz || !Array.isArray(rawBills)) return;
    const ownersList = businessOwnersRef.current || [];
    const firstOwnerId = String(ownersList[0]?.id ?? ownersList[0]?._id ?? '').trim();
    const isPrimary = !firstOwnerId || targetBiz === firstOwnerId;
    const normalizedFresh = rawBills.map(normalizeOwnerBillRow);
    setAdminReportingOwnerBills((arr) => {
      const keptOthers = arr.filter(
        (b) => !billBelongsToWorkspace(b, targetBiz, { isPrimary })
      );
      return recentOwnerBillWritesRef.current.reconcile([
        ...normalizedFresh,
        ...keptOthers,
      ]);
    });
  }, []);

  const approveLotCompletion = useCallback(
    async (lotId, opts = {}) => {
      const { businessOwnerId, ownerBillingChoice, ownerBillAmount, resolvedBusinessBill, skipBillable } = opts;
      const raw = await trackWrite(
        apiService.approveLotCompletion(lotId, {
          businessOwnerId,
          ownerBillingChoice,
          ownerBillAmount,
          skipBillable,
        })
      );

      const unwrapLot = (payload) => {
        if (!payload || typeof payload !== 'object') return payload;
        if (payload.lot && typeof payload.lot === 'object') return payload.lot;
        if (payload.data && typeof payload.data === 'object') return payload.data;
        return payload;
      };

      let body = unwrapLot(raw);
      if (resolvedBusinessBill != null && Number.isFinite(Number(resolvedBusinessBill))) {
        const amt = Number(resolvedBusinessBill);
        if (body && typeof body === 'object') {
          body = { ...body, billAmount: amt, totalAmount: amt };
        } else {
          body = { id: lotId, billAmount: amt, totalAmount: amt };
        }
      }
      if (body && typeof body === 'object' && body.id == null && body._id == null) {
        body = { ...body, id: lotId };
      }

      const normalized = mergeLotAcrossCollections(body);
      const idStr = String(lotId);
      const mergePe = (prev) => ({
        ...prev,
        [idStr]: {
          ...(prev[idStr] || {}),
          overrideStatus: 'Completed',
          completeDate: prev[idStr]?.completeDate || normalized.receivedBackDate,
          pendingRevision: undefined,
        },
      });
      setAdminReportingPartyEdits(mergePe);
      setPartyCrossPartyEdits(mergePe);
      return normalized;
    },
    [mergeLotAcrossCollections, trackWrite]
  );

  const rejectLotCompletion = useCallback(
    async (lotId, rejectionNote, opts = {}) => {
      const { businessOwnerId } = opts;
      const raw = await trackWrite(
        apiService.rejectLotCompletion(lotId, rejectionNote, businessOwnerId)
      );
      const normalized = mergeLotAcrossCollections(raw);
      const idStr = String(lotId);
      const mergePe = (prev) => ({
        ...prev,
        [idStr]: {
          ...(prev[idStr] || {}),
          overrideStatus: 'Rejected',
          pendingRevision: undefined,
        },
      });
      setAdminReportingPartyEdits(mergePe);
      setPartyCrossPartyEdits(mergePe);
      return normalized;
    },
    [mergeLotAcrossCollections, trackWrite]
  );

  const updatePartyEdit = useCallback(
    async (lotId, data, opts = {}) => {
      const { businessOwnerId } = opts;
      try {
        const result = await trackWrite(
          apiService.upsertPartyEditByLotId(lotId, data, businessOwnerId, {
            skipTenantHeader: user?.role === 'party',
          })
        );
        const sentReceipt = Object.prototype.hasOwnProperty.call(data || {}, 'receipt');
        const sentLotImages = Object.prototype.hasOwnProperty.call(data || {}, 'lotImages');
        const sentPartyVoice = Object.prototype.hasOwnProperty.call(data || {}, 'partyVoiceNote');
        const sentAdminVoice = Object.prototype.hasOwnProperty.call(data || {}, 'adminVoiceNote');
        const uploadedImgs = sentLotImages
          ? Array.isArray(data.lotImages)
            ? data.lotImages
            : []
          : undefined;
        const imgs = Array.isArray(result.lotImages) ? result.lotImages : uploadedImgs;
        const lotImagesCount =
          imgs !== undefined
            ? imgs.length
            : Number.isFinite(Number(result.lotImagesCount))
              ? Number(result.lotImagesCount)
              : undefined;
        const normalizedEdit = {
          ...result,
          updatedAt: result.updatedAt || new Date().toISOString(),
          _localWriteAt: Date.now(),
          completeDate: result.completeDate ? normalizeDateString(result.completeDate) : '',
          allotDate: result.allotDate ? normalizeDateString(result.allotDate) : '',
          hasReceipt: sentReceipt
            ? Boolean(data.receipt && String(data.receipt).trim() !== '')
            : typeof result.receipt === 'string'
              ? result.receipt.trim() !== ''
              : Boolean(result.hasReceipt),
          hasPartyVoiceNote: sentPartyVoice
            ? Boolean(data.partyVoiceNote && String(data.partyVoiceNote).trim() !== '')
            : typeof result.partyVoiceNote === 'string'
              ? result.partyVoiceNote.trim() !== ''
              : Boolean(result.hasPartyVoiceNote),
          hasAdminVoiceNote: sentAdminVoice
            ? Boolean(data.adminVoiceNote && String(data.adminVoiceNote).trim() !== '')
            : typeof result.adminVoiceNote === 'string'
              ? result.adminVoiceNote.trim() !== ''
              : Boolean(result.hasAdminVoiceNote),
          ...(lotImagesCount !== undefined
            ? { lotImagesCount, hasLotImages: lotImagesCount > 0 }
            : {}),
        };
        const mergeNormalized = (prev) => {
          const existing = prev[lotId] || {};
          const resolvedHasReceipt = sentReceipt
            ? Boolean(data.receipt && String(data.receipt).trim() !== '')
            : typeof result.receipt === 'string'
              ? result.receipt.trim() !== ''
              : typeof result.hasReceipt === 'boolean'
                ? result.hasReceipt
                : Boolean(existing.hasReceipt);
          const resolvedHasPartyVoice = sentPartyVoice
            ? Boolean(data.partyVoiceNote && String(data.partyVoiceNote).trim() !== '')
            : typeof result.partyVoiceNote === 'string'
              ? result.partyVoiceNote.trim() !== ''
              : typeof result.hasPartyVoiceNote === 'boolean'
                ? result.hasPartyVoiceNote
                : Boolean(existing.hasPartyVoiceNote);
          const resolvedHasAdminVoice = sentAdminVoice
            ? Boolean(data.adminVoiceNote && String(data.adminVoiceNote).trim() !== '')
            : typeof result.adminVoiceNote === 'string'
              ? result.adminVoiceNote.trim() !== ''
              : typeof result.hasAdminVoiceNote === 'boolean'
                ? result.hasAdminVoiceNote
                : Boolean(existing.hasAdminVoiceNote);
          const resolvedImgCount =
            lotImagesCount !== undefined ? lotImagesCount : existing.lotImagesCount;
          return {
            ...prev,
            [lotId]: {
              ...existing,
              ...normalizedEdit,
              hasReceipt: resolvedHasReceipt,
              hasPartyVoiceNote: resolvedHasPartyVoice,
              hasAdminVoiceNote: resolvedHasAdminVoice,
              ...(resolvedImgCount !== undefined
                ? {
                    lotImagesCount: resolvedImgCount,
                    hasLotImages: Number(resolvedImgCount) > 0,
                  }
                : {}),
              // Preserve uploaded or already-hydrated blobs when write responses omit heavy base64 strings
              receipt: sentReceipt
                ? (data.receipt ?? '')
                : Object.prototype.hasOwnProperty.call(result, 'receipt')
                  ? (result.receipt ?? '')
                  : (existing.receipt ?? ''),
              lotImages: sentLotImages
                ? uploadedImgs
                : Array.isArray(result.lotImages)
                  ? result.lotImages
                  : existing.lotImages,
              partyVoiceNote: sentPartyVoice
                ? (data.partyVoiceNote ?? '')
                : Object.prototype.hasOwnProperty.call(result, 'partyVoiceNote')
                  ? (result.partyVoiceNote ?? '')
                  : (existing.partyVoiceNote ?? ''),
              adminVoiceNote: sentAdminVoice
                ? (data.adminVoiceNote ?? '')
                : Object.prototype.hasOwnProperty.call(result, 'adminVoiceNote')
                  ? (result.adminVoiceNote ?? '')
                  : (existing.adminVoiceNote ?? ''),
            },
          };
        };
        if (user?.role === 'admin') {
          setAdminReportingPartyEdits(mergeNormalized);
        }
        if (user?.role === 'party') {
          setPartyCrossPartyEdits(mergeNormalized);
        }
        return normalizedEdit;
      } catch (error) {
        console.error('Error updating party edit:', error);
        throw error;
      }
    },
    [trackWrite, user?.role]
  );

  const reportingLots = user?.role === 'admin' ? adminReportingLots : ghausiaLots;
  const reportingPayments = user?.role === 'admin' ? adminReportingPayments : payments;
  const reportingPartyEdits = user?.role === 'admin' ? adminReportingPartyEdits : partyEdits;
  const reportingOwnerBills = useMemo(
    () => (user?.role === 'admin' ? adminReportingOwnerBills : INITIAL_OWNER_BILLS),
    [user?.role, adminReportingOwnerBills]
  );

  const statusContextValue = useMemo(
    () => ({
      notifications,
      notificationUnreadCount,
      refreshNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      markNotificationsReadByContext,
      pendingLotNotice,
      clearPendingLotNotice,
      activeAnnouncement,
      setActiveAnnouncement,
      partyMotivation,
    }),
    [
      notifications,
      notificationUnreadCount,
      refreshNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      markNotificationsReadByContext,
      pendingLotNotice,
      clearPendingLotNotice,
      activeAnnouncement,
      setActiveAnnouncement,
      partyMotivation,
    ]
  );

  const contextValue = useMemo(
    () => ({
      parties,
      addParty,
      updateParty,
      deleteParty,
      ghausiaLots,
      addLot,
      updateLot,
      deleteLot,
      approveLotCompletion,
      rejectLotCompletion,
      markLotsBilledLocally,
      revertLotsBilledLocally,
      partyEdits,
      updatePartyEdit,
      patchLotReceipt,
      patchLotImages,
      patchLotVoiceNotes,
      loadLedgerReceipts,
      ledgerReceiptsVersion,
      payments,
      addPayment,
      updatePayment,
      deletePayment,
      applyPaymentPatchedLocally,
      reportingLots,
      reportingPayments,
      reportingPartyEdits,
      reportingOwnerBills,
      applyOwnerBillSavedLocally,
      applyOwnerBillDeletedLocally,
      replaceWorkspaceOwnerBills,
      partyCrossLots,
      partyCrossPartyEdits,
      partyCrossPayments,
      businessOwners,
      activeBusinessOwnerId,
      selectBusinessOwner,
      selectAllWorkspacesView,
      viewAllWorkspaces,
      createBusinessOwner,
      deleteBusinessOwner,
      getPartyById,
      getPartyName,
      initialDataLoading,
      initialDataPhase,
      scopedDataLoading,
      bootstrapLoadError,
      refreshData,
      refreshNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      markNotificationsReadByContext,
      clearPendingLotNotice,
      setActiveAnnouncement,
    }),
    [
      parties,
      addParty,
      updateParty,
      deleteParty,
      ghausiaLots,
      addLot,
      updateLot,
      deleteLot,
      approveLotCompletion,
      rejectLotCompletion,
      markLotsBilledLocally,
      revertLotsBilledLocally,
      partyEdits,
      updatePartyEdit,
      patchLotReceipt,
      patchLotImages,
      patchLotVoiceNotes,
      loadLedgerReceipts,
      ledgerReceiptsVersion,
      payments,
      addPayment,
      updatePayment,
      deletePayment,
      applyPaymentPatchedLocally,
      reportingLots,
      reportingPayments,
      reportingPartyEdits,
      reportingOwnerBills,
      applyOwnerBillSavedLocally,
      applyOwnerBillDeletedLocally,
      replaceWorkspaceOwnerBills,
      partyCrossLots,
      partyCrossPartyEdits,
      partyCrossPayments,
      businessOwners,
      activeBusinessOwnerId,
      selectBusinessOwner,
      selectAllWorkspacesView,
      viewAllWorkspaces,
      createBusinessOwner,
      deleteBusinessOwner,
      getPartyById,
      getPartyName,
      initialDataLoading,
      initialDataPhase,
      scopedDataLoading,
      bootstrapLoadError,
      refreshData,
      refreshNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      markNotificationsReadByContext,
      clearPendingLotNotice,
      setActiveAnnouncement,
    ]
  );

  return (
    <BackgroundRefreshContext.Provider value={backgroundRefreshing}>
      <AppStatusContext.Provider value={statusContextValue}>
        <AppContext.Provider value={contextValue}>{children}</AppContext.Provider>
      </AppStatusContext.Provider>
    </BackgroundRefreshContext.Provider>
  );
}

export const useApp = () => useContext(AppContext);
export const useAppStatus = () => useContext(AppStatusContext);
export const useBackgroundRefreshing = () => useContext(BackgroundRefreshContext);
