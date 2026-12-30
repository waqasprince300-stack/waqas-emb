import React, { useMemo, useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { normalizedBusinessOwnerId, workspaceDisplayTitleForLot, workspaceLabelEmbeddedInLot } from '../utils/businessWorkspace';

import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { StatusBadge, Modal, scrollToSectionTop } from '../components/UI';
import LoaderDashboard from '../components/LoaderDashboard';
import {
  DateRangeSelect,
  isWithinDateRange,
  latestDateFrom,
  compareRowsByUpdatedNewestFirst,
  compareWorkspaceLots,
  comparePartyLedgerLots,
  compareBillableLotsNewestFirst,
  getPartyLedgerLotDate,
  formatDisplayDate,
} from '../utils/dateFilters';
import {
  adminPaymentPartyLabel,
  adminPaymentTypeLabel,
  isOwnerBillSettlement,
  isOwnerPartyMatch,
} from '../utils/paymentDisplay';
import { createOwnerSettledAmountLookup } from '../utils/lotKeyHelpers';
import { partyFacingLotStatusLabel, lotStatusBadgeKey } from '../utils/partyFacingLabels';
import { getBusinessBillAmount, getAdminLedgerOrBusinessBill } from '../utils/partyBillPrivacy';
import MonthlyProfitMarginCard from '../components/dashboard/MonthlyProfitMarginCard';
import { normalizeFabric, checkIsCombinedDupatta } from '../utils/ghausiaHelpers';
import { apiService } from '../services/api';
import { formatLakhCrore } from '../utils/numberToWords';
import { LotKindBadge, LotAlertTags } from '../components/lots/LotVisuals';
import { lotStatusTone, pairLinkedLots, isPairedWithPrevious } from '../utils/lotStatusVisuals';

function lotRelevantDate(l, partyEdit = null, isPartyView = false) {
  if (isPartyView) {
    return getPartyLedgerLotDate(l, partyEdit);
  }
  const st = String(l?.status || '').toLowerCase().trim();
  if (st === 'dispatched' && (l?.dispatchedAt || l?.dispatchDate)) {
    return l.dispatchedAt || l.dispatchDate;
  }
  if (st === 'received back' && (l?.completionApprovedAt || l?.receivedBackDate)) {
    return l.completionApprovedAt || l.receivedBackDate;
  }
  if (st === 'completed') {
    return l?.completionApprovedAt || l?.receivedBackDate || l?.allotDate || l?.createdAt;
  }
  return l?.allotDate || l?.dispatchDate || l?.createdAt || l?.date;
}

function lotBelongsToPartyUser(lot, partyId, partyName) {
  const pid = String(partyId || '').trim();
  const pname = String(partyName || '').trim().toLowerCase();
  if (!pid && !pname) return false;
  if (pid && String(lot.partyId || '').trim() === pid) return true;
  if (
    pname &&
    (!lot.partyId || String(lot.partyId).trim() === '') &&
    String(lot.partyName || '').trim().toLowerCase() === pname
  ) {
    return true;
  }
  return false;
}

function paymentBelongsToPartyUser(payment, partyId, partyName) {
  const pid = String(partyId || '').trim();
  const pname = String(partyName || '').trim().toLowerCase();
  if (payment.partyId != null && String(payment.partyId).trim() !== '') {
    return String(payment.partyId) === pid;
  }
  return Boolean(pname) && String(payment.party || '').trim().toLowerCase() === pname;
}

function getPageNumbers(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  if (current <= 4) {
    return [1, 2, 3, 4, 5, '...', total];
  }
  if (current >= total - 3) {
    return [1, '...', total - 4, total - 3, total - 2, total - 1, total];
  }
  return [1, '...', current - 1, current, current + 1, '...', total];
}

// Resilient wrappers to protect Dashboard from any undefined import (tree-shaking/HMR)
const SafeLoaderDashboard = LoaderDashboard || (({ height = 24, width = 24 }) => <div style={{ height, width, display: 'inline-block' }}>Loading...</div>);
const SafeDateRangeSelect = DateRangeSelect || (() => null);
const SafeStatusBadge = StatusBadge || (({ status, label }) => <span className="badge">{label || status}</span>);
const SafeModal = Modal || (({ children }) => <div>{children}</div>);
const LazyFabricPieChart = lazy(() =>
  import('../components/dashboard/DashboardCharts').then((m) => ({ default: m.FabricPieChart }))
);
const LazyRevenueLineChart = lazy(() =>
  import('../components/dashboard/DashboardCharts').then((m) => ({ default: m.RevenueLineChart }))
);

export default function Dashboard() {
  const {
    reportingLots,
    reportingPayments,
    parties,
    initialDataLoading,
    partyCrossLots,
    partyCrossPayments,
    partyCrossPartyEdits,
    payments,
    businessOwners,
    reportingPartyEdits,
  } = useApp();
  const { isParty, isAdmin, user } = useAuth();
  const navigate = useNavigate();

  const currentPartyObj = useMemo(() => {
    if (!isParty) return null;
    const uid = String(user?.partyId || '').trim();
    const uname = String(user?.partyName || '').trim().toLowerCase();
    return (
      parties.find((p) => String((p.id ?? p._id) || '').trim() === uid) ||
      parties.find((p) => String(p.name || '').trim().toLowerCase() === uname) ||
      null
    );
  }, [isParty, parties, user?.partyId, user?.partyName]);

  const [dateRange, setDateRange] = useState('all');




  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [hideAmounts, setHideAmounts] = useState(() => {
    return localStorage.getItem('dash_hide_amounts') === 'true';
  });
  const [hidePartyPerf, setHidePartyPerf] = useState(() => {
    return localStorage.getItem('dash_hide_party_perf') === 'true';
  });

  useEffect(() => {
    localStorage.setItem('dash_hide_amounts', String(hideAmounts));
  }, [hideAmounts]);

  useEffect(() => {
    localStorage.setItem('dash_hide_party_perf', String(hidePartyPerf));
  }, [hidePartyPerf]);

  const recentLotsCardRef = useRef(null);
  const [isMobileScreen, setIsMobileScreen] = useState(() => {
    return typeof window !== 'undefined' ? window.innerWidth <= 768 : false;
  });

  useEffect(() => {
    const handleResize = () => {
      setIsMobileScreen(window.innerWidth <= 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const [mobilePageSize, setMobilePageSize] = useState(5);
  const [desktopPageSize, setDesktopPageSize] = useState(10);
  const recentLotsPageSize = isMobileScreen ? mobilePageSize : desktopPageSize;

  const [recentLotsStatusFilter, setRecentLotsStatusFilter] = useState('all');
  const [selectedLotDetail, setSelectedLotDetail] = useState(null);
  const [recentLotsPage, setRecentLotsPage] = useState(1);

  const handlePageChange = useCallback((newPage) => {
    setRecentLotsPage(newPage);
    scrollToSectionTop(recentLotsCardRef);
  }, []);
  const [selectedFabric, setSelectedFabric] = useState(null);
  const [alertDaysThreshold, setAlertDaysThreshold] = useState(7);
  const [adminPartyMotivation, setAdminPartyMotivation] = useState(null);
  const customRange = useMemo(
    () => ({ start: customStart, end: customEnd }),
    [customStart, customEnd]
  );
  const partyUserId = String(user?.partyId || '');
  const partyNameTrim = String(user?.partyName || '').trim();

  const lotsPool = useMemo(() => {
    if (!isParty) return reportingLots;
    return partyCrossLots.length ? partyCrossLots : reportingLots;
  }, [isParty, partyCrossLots, reportingLots]);

  const paymentsPool = useMemo(() => {
    if (!isParty) return reportingPayments;
    return partyCrossPayments.length ? partyCrossPayments : payments;
  }, [isParty, partyCrossPayments, reportingPayments, payments]);

  const partyEditsPool = useMemo(() => {
    if (!isParty) return reportingPartyEdits;
    return Object.keys(partyCrossPartyEdits || {}).length ? partyCrossPartyEdits : reportingPartyEdits;
  }, [isParty, partyCrossPartyEdits, reportingPartyEdits]);

  const scopedLots = useMemo(() => {
    const lots =
      isParty && (partyUserId || partyNameTrim)
        ? lotsPool.filter((lot) => lotBelongsToPartyUser(lot, partyUserId, partyNameTrim))
        : lotsPool;
    return lots.filter((lot) =>
      isWithinDateRange(
        isParty
          ? getPartyLedgerLotDate(lot, partyEditsPool[lot.id])
          : latestDateFrom(lot, [
              'completionApprovedAt',
              'receivedBackDate',
              'dispatchDate',
              'allotDate',
              'receivedDate',
              'createdAt',
            ]),
        dateRange,
        customRange
      )
    );
  }, [lotsPool, isParty, partyUserId, partyNameTrim, partyEditsPool, dateRange, customRange]);

  const scopedPayments = useMemo(() => {
    const list =
      isParty && (partyUserId || partyNameTrim)
        ? paymentsPool.filter((p) => paymentBelongsToPartyUser(p, partyUserId, partyNameTrim))
        : paymentsPool;
    return list.filter((payment) =>
      isWithinDateRange(payment.date || payment.createdAt, dateRange, customRange)
    );
  }, [paymentsPool, isParty, partyUserId, partyNameTrim, dateRange, customRange]);

  /** Minimal party dashboard stats (counts honoring PartyEdit overrideStatus + net payments); null for admin views */
  const partyMiniStatsCards = useMemo(() => {
    if (!isParty) return null;
    const effectivePartyStatus = (l) => {
      const ls = String(l.status || '').toLowerCase().trim();
      if (ls === 'pending approval' || ls === 'rejected') return ls;
      if (ls === 'completed' || ls === 'received back') return ls;
      const ov = String(partyEditsPool[l.id]?.overrideStatus || '').toLowerCase().trim();
      if (ov === 'pending review' || ov === 'pending approval') return 'pending approval';
      if (ov === 'rejected') return 'rejected';
      if (ov === 'in progress') return 'in progress';
      if (ov === 'pending') return 'pending';
      return ls;
    };
    const statusList = scopedLots.map(effectivePartyStatus);
    const by = (s) => statusList.filter((st) => st === s).length;
    const nonTally = scopedPayments.filter((p) => p.type !== 'Tally');
    const paidFromBiz = nonTally
      .filter((p) => p.type === 'Paid')
      .reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const returnedToBiz = nonTally
      .filter((p) => p.type === 'Received')
      .reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const paidTotal = paidFromBiz - returnedToBiz;
    const partyApprovedDone = by('received back') + by('completed');
    const partyNeedsAttention = by('pending approval') + by('rejected');
    const partyInProgressRough =
      by('pending') +
      by('dispatched') +
      statusList.filter((st) => st.includes('in progress')).length;
    return [
      {
        label: 'My lots',
        value: scopedLots.length,
        color: 'var(--primary, #1e40af)',
        sub: 'In selected period',
      },
      {
        label: 'Active work',
        value: partyInProgressRough,
        color: 'var(--primary-light, #0284c7)',
        sub: 'Not received yet + with you + in progress',
      },
      {
        label: 'Needs your action',
        value: partyNeedsAttention,
        color: 'var(--warning, #ca8a04)',
        sub: 'Submitted for review + needs rework',
      },
      {
        label: 'Finished & delivered',
        value: partyApprovedDone,
        color: 'var(--success, #15803d)',
        sub: 'Delivered to business + completed',
      },
      {
        label: 'Paid to you',
        display: `₨${paidTotal.toLocaleString()}`,
        lakhCrore: formatLakhCrore(Math.abs(paidTotal)),
        color: 'var(--success, #166534)',
        sub: returnedToBiz > 0 ? 'Net payments received from business' : 'Payments from the business',
      },
    ];
  }, [isParty, scopedLots, scopedPayments, partyEditsPool]);

  const effectiveLotStatus = useCallback(
    (l) => {
      const ls = String(l?.status || '').toLowerCase().trim();
      if (!isParty) return ls;
      if (ls === 'pending approval' || ls === 'rejected' || ls === 'completed' || ls === 'received back') {
        return ls;
      }
      const ov = String(partyEditsPool[l?.id]?.overrideStatus || '').toLowerCase().trim();
      if (ov === 'pending review' || ov === 'pending approval') return 'pending approval';
      if (ov === 'rejected') return 'rejected';
      if (ov === 'in progress') return 'in progress';
      if (ov === 'pending') return 'pending';
      return ls;
    },
    [isParty, partyEditsPool]
  );

  const nonTallyScopedPayments = useMemo(
    () => scopedPayments.filter((p) => p.type !== 'Tally'),
    [scopedPayments]
  );

  const ownerNamesSet = useMemo(
    () =>
      new Set(
        (businessOwners || [])
          .map((o) => String(o?.name || '').trim().toLowerCase())
          .filter(Boolean)
      ),
    [businessOwners]
  );

  const paidToNonOwnerParties = useMemo(() => {
    return nonTallyScopedPayments
      .filter((p) => p.type === 'Paid' && !isOwnerPartyMatch(p, { allowEmpty: false, ownerNamesSet }))
      .reduce((s, p) => s + (Number(p.amount) || 0), 0);
  }, [nonTallyScopedPayments, ownerNamesSet]);

  const recentPayments = useMemo(
    () =>
      [...nonTallyScopedPayments]
        .sort((a, b) => compareRowsByUpdatedNewestFirst(a, b, 'payment'))
        .slice(0, 8),
    [nonTallyScopedPayments]
  );

  // Alerts logic
  const alerts = useMemo(() => {
    if (isParty) return [];
    const now = new Date();
    const alertList = [];

    // Dispatched too long
    const dispatchedLots = scopedLots.filter(l => l.status === 'dispatched');
    let stuckLots = [];
    let stuckLotsIds = [];
    dispatchedLots.forEach(l => {
      const dispatchDateStr = l.dispatchDate || latestDateFrom(l, ['createdAt', 'allotDate']);
      if (dispatchDateStr) {
        const diffTime = Math.max(0, now - new Date(dispatchDateStr));
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        if (diffDays > alertDaysThreshold) {
          stuckLots.push(l.lotNo || l.lotNumber);
          stuckLotsIds.push(l.id);
        }
      }
    });
    if (stuckLots.length > 0) {
      const viewAllParam = (businessOwners || []).length > 1 ? 'viewAll=1&' : '';
      alertList.push({
        type: 'warning',
        title: stuckLots.length + ' lots stuck in dispatch',
        desc: 'Lots: ' + stuckLots.slice(0, 5).join(', ') + (stuckLots.length > 5 ? '...' : '') + '. Click to view.',
        link: `/ghausia?${viewAllParam}status=dispatched&stuckLotIds=${stuckLotsIds.join(',')}`
      });
    }

    // Pending approval too long
    const pendingApprovalLots = scopedLots.filter(l => l.status === 'pending approval');
    if (pendingApprovalLots.length > 0) {
      const pendingLotsNo = pendingApprovalLots.map(l => l.lotNo || l.lotNumber);
      alertList.push({
        type: 'danger',
        title: pendingApprovalLots.length + ' lots awaiting your approval',
        desc: 'Lots: ' + pendingLotsNo.slice(0, 5).join(', ') + (pendingLotsNo.length > 5 ? '...' : '') + '. Click to review.',
        link: pendingApprovalLots.length === 1 ? `/review-lots?lotId=${pendingApprovalLots[0].id}` : '/review-lots'
      });
    }
    return alertList;
  }, [scopedLots, isParty, alertDaysThreshold, businessOwners]);

  // Revenue Trends (Line Chart Data)
  const revenueTrendData = useMemo(() => {
    if (isParty) return [];
    const monthsMap = {};
    const completedLots = scopedLots.filter(l => l.status === 'completed' || l.status === 'received back');

    // Initialize last 6 months
    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setDate(1); // Set to 1st to prevent month overflow (e.g. Oct 31 -> Sep 31 -> Oct 1)
      d.setMonth(d.getMonth() - i);
      const mLabel = d.toLocaleString('default', { month: 'short', year: '2-digit' });
      monthsMap[mLabel] = { name: mLabel, revenue: 0, sortKey: d.getTime() };
    }

    completedLots.forEach(l => {
      const dStr = latestDateFrom(l, ['completionApprovedAt', 'receivedBackDate', 'createdAt']);
      if (!dStr) return;
      const d = new Date(dStr);
      const mLabel = d.toLocaleString('default', { month: 'short', year: '2-digit' });
      if (monthsMap[mLabel]) {
        monthsMap[mLabel].revenue += (Number(getBusinessBillAmount(l)) || 0);
      }
    });

    return Object.values(monthsMap).sort((a, b) => a.sortKey - b.sortKey);
  }, [scopedLots, isParty]);

  // Month-over-month calculation for the "Completed Revenue" card
  const momGrowth = useMemo(() => {
    if (revenueTrendData.length < 2) return null;
    const currentM = revenueTrendData[revenueTrendData.length - 1].revenue;
    const prevM = revenueTrendData[revenueTrendData.length - 2].revenue;
    if (prevM === 0) return currentM > 0 ? 100 : 0;
    return ((currentM - prevM) / prevM) * 100;
  }, [revenueTrendData]);



  const firstOwnerId = String(businessOwners?.[0]?.id ?? businessOwners?.[0]?._id ?? '');

  // Optimized single-pass calculation for lots statuses and values
  const lotStats = useMemo(() => {
    const settledLookup = createOwnerSettledAmountLookup(paymentsPool, firstOwnerId);
    return scopedLots.reduce((acc, l) => {
      const effSt = effectiveLotStatus(l);
      acc.byStatus[effSt] = (acc.byStatus[effSt] || 0) + 1;
      const bill = (Number(getBusinessBillAmount(l)) || 0);
      acc.totalLotValue += bill;
      if (
        String(l.status || '').toLowerCase() === 'received back' &&
        !l.ownerBillId &&
        !l.billedInBillNo &&
        !checkIsCombinedDupatta(l)
      ) {
        const lotOwnerId = normalizedBusinessOwnerId(l) || firstOwnerId;
        const settled = settledLookup(l, lotOwnerId);
        const unpaidRemaining = Math.max(0, bill - settled);
        acc.billable.push({ ...l, _unpaidBalance: unpaidRemaining });
        acc.billableTotal += unpaidRemaining;
      }
      if (l.status === 'completed') {
        acc.completedTotal += bill;
      }
      return acc;
    }, {
      byStatus: {},
      billable: [],
      billableTotal: 0,
      completedTotal: 0,
      totalLotValue: 0
    });
  }, [scopedLots, paymentsPool, firstOwnerId, effectiveLotStatus]);


  const partyStats = useMemo(() => {
    const statsByPartyKey = new Map();
    const bump = (key, l) => {
      let entry = statsByPartyKey.get(key);
      if (!entry) {
        entry = {
          total: 0,
          value: 0,
          completed: 0,
          pending: 0,
          completedOwnerValue: 0,
          completedPartyValue: 0,
        };
        statsByPartyKey.set(key, entry);
      }
      const ownerBill = Number(getBusinessBillAmount(l)) || 0;
      entry.total += 1;
      entry.value += ownerBill;
      const st = String(l.status || '').toLowerCase().trim();
      if (st === 'completed' || st === 'received back') {
        entry.completed += 1;
        entry.completedOwnerValue += ownerBill;
        const pe = reportingPartyEdits?.[l.id] || {};
        entry.completedPartyValue += Number(getAdminLedgerOrBusinessBill(l, pe)) || 0;
      } else if (st === 'pending') {
        entry.pending += 1;
      }
    };

    for (const l of scopedLots) {
      const pid = String(l.partyId || '').trim();
      if (pid) {
        bump(`id:${pid}`, l);
      } else {
        const pname = String(l.partyName || '').trim().toLowerCase();
        if (pname) bump(`name:${pname}`, l);
      }
    }

    const out = [];
    for (const p of parties) {
      const pid = String(p.id || '').trim();
      const pname = String(p.name || '').trim().toLowerCase();
      const byId = pid ? statsByPartyKey.get(`id:${pid}`) : null;
      const byName = pname ? statsByPartyKey.get(`name:${pname}`) : null;
      if (!byId && !byName) continue;
      const total = (byId?.total || 0) + (byName?.total || 0);
      if (total <= 0) continue;
      out.push({
        id: p.id,
        name: p.name,
        total,
        value: (byId?.value || 0) + (byName?.value || 0),
        completed: (byId?.completed || 0) + (byName?.completed || 0),
        pending: (byId?.pending || 0) + (byName?.pending || 0),
        completedOwnerValue:
          (byId?.completedOwnerValue || 0) + (byName?.completedOwnerValue || 0),
        completedPartyValue:
          (byId?.completedPartyValue || 0) + (byName?.completedPartyValue || 0),
      });
    }
    return out;
  }, [parties, scopedLots, reportingPartyEdits]);

  const topParties = useMemo(
    () =>
      partyStats
        .filter((p) => p.completed > 0)
        .sort(
          (a, b) =>
            b.completedOwnerValue - a.completedOwnerValue || b.completed - a.completed
        )
        .slice(0, 5),
    [partyStats]
  );

  // Fetch admin party performance insights
  useEffect(() => {
    if (!isAdmin || isParty) return;
    let cancelled = false;
    apiService.getAllPartyMotivation().then(data => {
      if (!cancelled && Array.isArray(data)) setAdminPartyMotivation(data);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [isAdmin, isParty]);

  const fabricStats = useMemo(() => {
    const fabricMap = {};
    scopedLots.forEach(l => {
      let fabric = String(l.itemType || l.fabric || l.customFabric || 'Unknown').trim() || 'Unknown';
      fabric = normalizeFabric(fabric);
      if (!fabricMap[fabric]) fabricMap[fabric] = { name: fabric, count: 0, revenue: 0, lots: [] };
      fabricMap[fabric].count += 1;
      fabricMap[fabric].revenue += (Number(getBusinessBillAmount(l)) || 0);
      fabricMap[fabric].lots.push(l);
    });
    const sorted = Object.values(fabricMap).sort((a, b) => b.count - a.count);
    // Show top 4, group remaining into "Others" so pie chart total always matches Total Lots
    if (sorted.length <= 5) return sorted;
    const top = sorted.slice(0, 4);
    const rest = sorted.slice(4);
    const others = rest.reduce(
      (acc, f) => { 
        acc.count += f.count; 
        acc.revenue += f.revenue; 
        acc.lots.push(...f.lots);
        acc.subFabrics.push(f);
        return acc; 
      },
      { name: 'Others', count: 0, revenue: 0, lots: [], subFabrics: [] }
    );
    return [...top, others];
  }, [scopedLots]);

  // TAT Calculation
  const avgTatDisplay = useMemo(() => {
    const lotsWithTatDates = scopedLots.filter(l => l.dispatchDate && l.receivedBackDate);
    if (lotsWithTatDates.length === 0) return 'N/A';
    const totalDays = lotsWithTatDates.reduce((sum, l) => {
      const end = new Date(l.receivedBackDate);
      const start = new Date(l.dispatchDate);
      const diffTime = Math.max(0, end - start);
      return sum + Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    }, 0);
    return `${(totalDays / lotsWithTatDates.length).toFixed(1)} Days`;
  }, [scopedLots]);

  const byStatusCount = useCallback(
    (s) => {
      const target = String(s).toLowerCase().trim();
      let count = 0;
      for (const [k, v] of Object.entries(lotStats.byStatus || {})) {
        const key = String(k).toLowerCase().trim();
        if (key === target || (isParty && target === 'dispatched' && key === 'in progress')) {
          count += Number(v) || 0;
        }
      }
      return count;
    },
    [lotStats.byStatus, isParty]
  );

  const LOT_FILTER_TABS = useMemo(
    () => [
      { key: 'all', label: 'All', dotColor: 'var(--primary-light, #3b82f6)' },
      { key: 'dispatched', label: isParty ? 'With You (Dispatched)' : 'Dispatched', dotColor: '#0ea5e9' },
      { key: 'received back', label: isParty ? 'Delivered (Received Back)' : 'Received Back', dotColor: '#ef4444' },
      { key: 'completed', label: 'Completed', dotColor: '#10b981' },
      { key: 'pending', label: isParty ? 'Not Received Yet' : 'Pending', dotColor: '#f59e0b' },
      { key: 'pending approval', label: isParty ? 'In Review' : 'Pending Approval', dotColor: '#eab308' },
      { key: 'rejected', label: isParty ? 'Needs Rework' : 'Rejected', dotColor: '#f87171' },
    ],
    [isParty]
  );

  const filteredRecentLots = useMemo(() => {
    let list = scopedLots;
    if (recentLotsStatusFilter !== 'all') {
      const target = recentLotsStatusFilter.toLowerCase().trim();
      list = scopedLots.filter((l) => {
        const eff = effectiveLotStatus(l);
        if (eff === target) return true;
        if (isParty && target === 'dispatched' && eff === 'in progress') return true;
        return false;
      });
    }
    const sorted = [...list].sort((a, b) =>
      isParty
        ? comparePartyLedgerLots(a, b, partyEditsPool)
        : compareWorkspaceLots(a, b)
    );
    return pairLinkedLots(sorted);
  }, [scopedLots, recentLotsStatusFilter, isParty, partyEditsPool, effectiveLotStatus]);

  const totalRecentPages = Math.max(1, Math.ceil(filteredRecentLots.length / recentLotsPageSize));

  useEffect(() => {
    setRecentLotsPage(1);
  }, [recentLotsStatusFilter, dateRange, customStart, customEnd, scopedLots.length, recentLotsPageSize]);

  const safeRecentPage = Math.min(recentLotsPage, totalRecentPages);

  const paginatedRecentLots = useMemo(() => {
    const startIndex = (safeRecentPage - 1) * recentLotsPageSize;
    return filteredRecentLots.slice(startIndex, startIndex + recentLotsPageSize);
  }, [filteredRecentLots, safeRecentPage, recentLotsPageSize]);

  const showPartyWorkspaceForLot = useCallback(
    (lot) => {
      if (!isParty) return true;
      if (!currentPartyObj) {
        return Boolean(workspaceLabelEmbeddedInLot(lot));
      }
      const lotWid = normalizedBusinessOwnerId(lot?.businessOwnerId);
      const ov = (currentPartyObj.workspaceOverrides || []).find(
        (o) => normalizedBusinessOwnerId(o?.businessOwnerId) === lotWid
      );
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
    },
    [isParty, currentPartyObj]
  );

  const showPartyBusinessCol = useMemo(() => {
    if (!isParty) return true;
    if (!currentPartyObj) return false;
    return Boolean(
      currentPartyObj.showWorkspace !== false ||
        (currentPartyObj.workspaceAlias && currentPartyObj.workspaceAlias.trim()) ||
        (currentPartyObj.workspaceOverrides || []).some(
          (o) => o.showWorkspace && o.alias && o.alias.trim()
        )
    );
  }, [isParty, currentPartyObj]);

  const piecesByPartyId = useMemo(() => {
    const map = new Map();
    for (const l of scopedLots) {
      const pid = String(l.partyId ?? '').trim();
      if (!pid) continue;
      map.set(pid, (map.get(pid) || 0) + (Number(l.pieces || l.quantity) || 0));
    }
    return map;
  }, [scopedLots]);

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
        <SafeLoaderDashboard height={30} width={30} />
      </div>
    );
  }

  if (!isParty && isAdmin && businessOwners.length === 0) {
    return (
      <div>
        <div className="page-header">
          <div>
            <div className="page-title">Dashboard</div>
            <div className="page-subtitle">
              Add a business workspace first — new accounts start with an empty list.
            </div>
          </div>
        </div>
        <div className="stat-card" style={{ maxWidth: 520 }}>
          <div className="stat-label">No workspaces yet</div>
          <p style={{ margin: '12px 0', color: 'var(--text-secondary, #64748b)' }}>
            Open <strong>Work Spaces</strong> and use <strong>+ New workspace</strong> to create
            your business collection (or any name you use for production).
          </p>
          <Link
            className="btn btn-primary"
            to="/ghausia"
            style={{ display: 'inline-flex', textDecoration: 'none' }}
          >
            Go to Work Spaces
          </Link>
        </div>
      </div>
    );
  }
  const byStatus = (s) => lotStats.byStatus[s] || 0;
  const pendingCount = byStatus('pending');
  const dispatchedCount = byStatus('dispatched');
  const pendingApprovalCount = byStatus('pending approval');
  const receivedBackCount = byStatus('received back');
  const completedCount = byStatus('completed');
  const rejectedCount = byStatus('rejected');



  // WIP Value Calculation
  const wipLots = scopedLots.filter(l => ['dispatched', 'pending approval', 'received back'].includes(String(l.status || '').toLowerCase()));
  const wipValue = wipLots.reduce((sum, l) => {
    const bill = getBusinessBillAmount(l) || 0;
    return sum + Number(bill);
  }, 0);

  const { billable, billableTotal, completedTotal, totalLotValue } = lotStats;

  const ownerIn = nonTallyScopedPayments
    .filter((p) => p.type === 'Received' && isOwnerPartyMatch(p, { allowEmpty: true, ownerNamesSet }))
    .reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const receivedFromNonOwnerParties = nonTallyScopedPayments
    .filter((p) => p.type === 'Received' && !isOwnerPartyMatch(p, { allowEmpty: true, ownerNamesSet }))
    .reduce((s, p) => s + (Number(p.amount) || 0), 0);
  /** Net workspace cash matching Payments summary: (owner + party cash received) − paid out to parties. */
  const netOwnerVsParties = ownerIn + receivedFromNonOwnerParties - paidToNonOwnerParties;

  const paymentTypeClass = (p) => {
    if (p.type === 'Received') return 'dash-pay-type--in';
    if (isOwnerBillSettlement(p)) return 'dash-pay-type--bill';
    return 'dash-pay-type--out';
  };


  // Donut chart colors
  const COLORS = ['var(--primary-light, #3b82f6)', 'var(--success, #10b981)', 'var(--warning, #f59e0b)', 'var(--danger, #ef4444)', 'var(--purple, #8b5cf6)', 'var(--text-muted, #64748b)'];

  const activePartyStat = {
    label: 'Active Parties',
    value: partyStats.length,
    color: 'var(--purple, #7c3aed)',
    sub: 'With assigned lots',
  };

  const formatRupee = (n) => `₨${(Number(n) || 0).toLocaleString()}`;
  const formatSignedRupee = (n) => {
    const v = (Number(n) || 0);
    if (v === 0) return '₨0';
    const abs = `₨${Math.abs(v).toLocaleString()}`;
    return v < 0 ? `−${abs}` : abs;
  };

  const finCards = [
    { label: 'Total Lot Value', value: totalLotValue, color: 'var(--primary, #1e40af)' },
    {
      label: 'Billable to Owner',
      value: billableTotal,
      color: 'var(--primary-light, #0369a1)',
      note: `${billable.length} lot${billable.length === 1 ? '' : 's'} — ready to invoice`,
    },
    { label: 'Completed Revenue', value: completedTotal, color: 'var(--success, #15803d)' },
    { label: 'Received from Owner', value: ownerIn, color: 'var(--primary-light, #0284c7)' },
    { label: 'Paid to Parties', value: paidToNonOwnerParties, color: 'var(--purple, #7c3aed)' },
    {
      label: 'Net (owner vs parties)',
      value: netOwnerVsParties,
      color: netOwnerVsParties >= 0 ? 'var(--success, #15803d)' : 'var(--danger, #dc2626)',
      tooltip:
        netOwnerVsParties >= 0
          ? 'Received more than paid to parties'
          : 'Paid parties more than received from owner',
      signed: true,
      highlight: true,
    },
  ];

  return (
    <div>
      <div className="dash-modern-header">
        <div>
          <div className="dash-modern-header-title">{isParty ? 'Home' : 'Dashboard'}</div>
          <div className="dash-modern-header-subtitle">
            {isParty
              ? `Welcome back${partyNameTrim ? `, ${partyNameTrim}` : ''}. Summary of your lots.`
              : 'Overview of all production and financial activity'}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {!isParty && (
            <div className="dash-quick-actions" style={{ marginRight: 'auto' }}>
              <Link to="/ghausia?action=new" className="dash-btn-primary" title="Alt+A">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                Add Lot
              </Link>
              <Link to="/payments?action=new" className="dash-btn-secondary" title="Alt+P / Alt+R">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 1v22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
                Record Payment
              </Link>
            </div>
          )}
          <div className="dash-filter-toggles" style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <SafeDateRangeSelect
              value={dateRange}
              onChange={setDateRange}
              customStart={customStart}
              customEnd={customEnd}
              onCustomChange={({ start, end }) => {
                setCustomStart(start);
                setCustomEnd(end);
              }}
              containerClassName="dash-top-date-range"
            />
            {!isParty && (
              <>
                <button
                  onClick={() => setHideAmounts(h => !h)}
                  className="dash-desktop-only"
                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-start', gap: 6, fontSize: 13, color: 'var(--text-muted)', fontWeight: 600, minWidth: 124, whiteSpace: 'nowrap', flexShrink: 0 }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    {hideAmounts
                      ? <><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></>
                      : <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></>
                    }
                  </svg>
                  {hideAmounts ? 'Show Amounts' : 'Hide Amounts'}
                </button>
                <button
                  onClick={() => setHideAmounts(h => !h)}
                  className="dash-mobile-only"
                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-start', gap: 6, fontSize: 13, color: 'var(--text-muted)', fontWeight: 600, minWidth: 124, whiteSpace: 'nowrap', flexShrink: 0 }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    {hideAmounts
                      ? <><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></>
                      : <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></>
                    }
                  </svg>
                  {hideAmounts ? 'Show Summary' : 'Hide Summary'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {partyMiniStatsCards?.length ? (
        <section style={{ marginBottom: 28 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary, #64748b)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Performance Summary
            </span>
            <button
              onClick={() => setHidePartyPerf(h => !h)}
              style={{ background: 'var(--primary-bg, #f0f7ff)', border: '1px solid var(--border, #e2e8f0)', borderRadius: 12, padding: '4px 10px', minWidth: 54, textAlign: 'center', whiteSpace: 'nowrap', flexShrink: 0, cursor: 'pointer', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}
            >
              {hidePartyPerf ? 'Show' : 'Hide'}
            </button>
          </div>
          {!hidePartyPerf && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                gap: 14,
              }}
            >
              {partyMiniStatsCards.map((c) => (
                <div key={c.label} className="stat-card-modern" style={{ '--card-accent': c.color, justifyContent: 'space-between' }}>
                  <div>
                    <div className="stat-label">{c.label}</div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
                      <div className="stat-value" style={{ color: c.color, marginBottom: 0 }}>
                        {'display' in c ? c.display : c.value}
                      </div>
                      <div style={{ minHeight: 20, display: 'flex', alignItems: 'center' }}>
                        {c.lakhCrore ? (
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: '1.5px 6px',
                              borderRadius: 6,
                              background: 'var(--primary-bg, rgba(255, 255, 255, 0.08))',
                              color: 'var(--text-secondary, #c2b6b1)',
                              border: '1px solid var(--border)',
                              letterSpacing: '0.01em',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {c.lakhCrore}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="stat-sub" style={{ marginTop: 4 }}>{c.sub}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {!isParty && (
        <>
          <section style={{ marginBottom: 28 }} className={hideAmounts ? 'dash-pipeline-mobile-hidden' : ''}>
            <div className="section-title" style={{ textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: 13, fontWeight: 700, color: 'var(--text-secondary, #64748b)', marginBottom: 12 }}>Production Pipeline</div>
            <div className="dash-pipeline-grid">
              <div className="stat-card-modern" style={{ '--card-accent': 'var(--purple, #8b5cf6)' }}>
                <div className="stat-label" style={{ textTransform: 'uppercase' }} title="Total Lots">Total Lots</div>
                <div className="stat-value" style={{ color: 'var(--purple, #8b5cf6)', fontSize: 24 }}>{scopedLots.length}</div>
                <div className="stat-sub" title="All assigned lots">All assigned lots</div>
              </div>
              <div className="stat-card-modern" style={{ '--card-accent': 'var(--warning, #f59e0b)' }}>
                <div className="stat-label" style={{ textTransform: 'uppercase' }} title="Pending">Pending</div>
                <div className="stat-value" style={{ color: 'var(--warning, #f59e0b)', fontSize: 24 }}>{pendingCount}</div>
                <div className="stat-sub" title="Awaiting dispatch">Awaiting dispatch</div>
              </div>
              <div className="stat-card-modern" style={{ '--card-accent': 'var(--primary-light, #0ea5e9)' }}>
                <div className="stat-label" style={{ textTransform: 'uppercase' }} title="Dispatched">Dispatched</div>
                <div className="stat-value" style={{ color: 'var(--primary-light, #0ea5e9)', fontSize: 24 }}>{dispatchedCount}</div>
                <div className="stat-sub" title="Currently with party">Currently with party</div>
              </div>
              <div className="stat-card-modern" style={{ '--card-accent': 'var(--warning, #eab308)' }}>
                <div className="stat-label" style={{ textTransform: 'uppercase' }} title="Awaiting Approval">Awaiting Approval</div>
                <div className="stat-value" style={{ color: 'var(--warning, #eab308)', fontSize: 24 }}>{pendingApprovalCount}</div>
                <div className="stat-sub" title="Party submitted completion">Party submitted completion</div>
              </div>
              <div className="stat-card-modern" style={{ '--card-accent': 'var(--danger, #ef4444)' }}>
                <div className="stat-label" style={{ textTransform: 'uppercase' }} title="Rejected">Rejected</div>
                <div className="stat-value" style={{ color: 'var(--danger, #ef4444)', fontSize: 24 }}>{rejectedCount}</div>
                <div className="stat-sub" title="Needs rework">Needs rework</div>
              </div>
              <div className="stat-card-modern" style={{ '--card-accent': 'var(--success, #14b8a6)' }}>
                <div className="stat-label" style={{ textTransform: 'uppercase' }} title="Received Back">Received Back</div>
                <div className="stat-value" style={{ color: 'var(--success, #14b8a6)', fontSize: 24 }}>{receivedBackCount}</div>
                <div className="stat-sub" title="Ready to bill owner">Ready to bill owner</div>
              </div>
              <div className="stat-card-modern" style={{ '--card-accent': 'var(--success, #22c55e)' }}>
                <div className="stat-label" style={{ textTransform: 'uppercase' }} title="Completed">Completed</div>
                <div className="stat-value" style={{ color: 'var(--success, #22c55e)', fontSize: 24 }}>{completedCount}</div>
                <div className="stat-sub" title="Fully done">Fully done</div>
              </div>
              <div className="stat-card-modern" style={{ '--card-accent': 'var(--danger, #ec4899)' }}>
                <div className="stat-label" style={{ textTransform: 'uppercase' }} title="Average TAT">Average TAT</div>
                <div className="stat-value" style={{ color: 'var(--danger, #ec4899)', fontSize: 18 }}>{avgTatDisplay}</div>
                <div className="stat-sub" title="Dispatch to Received Back">Dispatch to Received Back</div>
              </div>
              <div className="stat-card-modern" style={{ '--card-accent': 'var(--primary-light, #0ea5e9)' }}>
                <div className="stat-label" style={{ textTransform: 'uppercase' }} title="WIP Value">WIP Value</div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 3, marginBottom: 4 }}>
                  <div
                    className="stat-value"
                    title={hideAmounts ? 'Amounts hidden' : formatRupee(wipValue)}
                    style={{
                      color: 'var(--primary-light, #0ea5e9)',
                      fontSize: hideAmounts
                        ? 18
                        : wipValue >= 10000000
                          ? 14
                          : wipValue >= 1000000
                            ? 15
                            : wipValue >= 100000
                              ? 16
                              : 20,
                      letterSpacing: '-0.03em',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      maxWidth: '100%',
                      marginBottom: 0,
                      minHeight: 22,
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    {hideAmounts ? '***' : formatRupee(wipValue)}
                  </div>
                  <div style={{ minHeight: 18, display: 'flex', alignItems: 'center' }}>
                    {(() => {
                      const wipBadge = !hideAmounts ? formatLakhCrore(wipValue) : null;
                      return wipBadge ? (
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: '1px 5px',
                            borderRadius: 5,
                            background: 'var(--primary-bg, rgba(255, 255, 255, 0.08))',
                            color: 'var(--text-secondary, #c2b6b1)',
                            border: '1px solid var(--border)',
                            letterSpacing: '0.01em',
                            lineHeight: 1.2,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {wipBadge}
                        </span>
                      ) : null;
                    })()}
                  </div>
                </div>
                <div className="stat-sub" title="Value of active work">Value of active work</div>
              </div>
            </div>
          </section>

          <section className={hideAmounts ? 'dash-pipeline-mobile-hidden' : ''} style={{ marginBottom: 28 }}>
            <div className="section-title">Parties & Finances</div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))',
                gap: 14,
              }}
            >
              <div className="stat-card-modern" style={{ '--card-accent': activePartyStat.color }}>
                <div className="stat-label" style={{ minHeight: 36, lineHeight: 1.3 }}>{activePartyStat.label}</div>
                <div className="stat-value" style={{ color: activePartyStat.color, fontSize: 28 }}>
                  {activePartyStat.value}
                </div>
                <div className="stat-sub">{activePartyStat.sub}</div>
              </div>
              {finCards.map((c) => {
                const lakhCrore = !hideAmounts ? formatLakhCrore(c.value) : null;
                return (
                  <div
                    key={c.label}
                    className="stat-card-modern"
                    style={{
                      '--card-accent': c.color,
                      ...(c.highlight
                        ? {
                          borderColor: netOwnerVsParties >= 0 ? 'var(--success-bg, #86efac)' : 'var(--danger-bg, #fecaca)',
                          background: netOwnerVsParties >= 0
                              ? 'var(--card-bg, linear-gradient(145deg, var(--card-bg, #ffffff) 0%, var(--success-bg, #f0fdf4) 100%))'
                              : 'var(--card-bg, linear-gradient(145deg, var(--card-bg, #ffffff) 0%, var(--danger-bg, #fef2f2) 100%))',
                        }
                        : {}),
                    }}
                  >
                    <div className="stat-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, minHeight: 36, lineHeight: 1.3 }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {c.label}
                        {c.tooltip && (
                          <span
                            title={c.tooltip}
                            style={{
                              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                              width: 16, height: 16, borderRadius: '50%', background: 'var(--border, #e2e8f0)', color: 'var(--text-muted, #64748b)',
                              fontSize: 10, fontWeight: 'bold', cursor: 'help', flexShrink: 0,
                            }}
                          >
                            i
                          </span>
                        )}
                      </span>
                      {c.label === 'Completed Revenue' && momGrowth !== null && !hideAmounts && (
                        <span className={'dash-trend ' + (momGrowth >= 0 ? 'up' : 'down')} style={{ marginTop: 0, whiteSpace: 'nowrap', flexShrink: 0 }}>
                          {momGrowth >= 0 ? '⬆️' : '⬇️'} {Math.abs(momGrowth).toFixed(1)}%
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                      <div className="stat-value" style={{ color: c.color, fontSize: 'clamp(18px, 1.7vw, 24px)', whiteSpace: 'nowrap', marginBottom: 0 }}>
                        {hideAmounts ? '****' : (c.signed ? formatSignedRupee(c.value) : formatRupee(c.value))}
                      </div>
                      <div style={{ minHeight: 21, display: 'flex', alignItems: 'center' }}>
                        {lakhCrore ? (
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: '1.5px 6px',
                              borderRadius: 6,
                              background: 'var(--primary-bg, rgba(255, 255, 255, 0.08))',
                              color: 'var(--text-secondary, #c2b6b1)',
                              border: '1px solid var(--border)',
                              letterSpacing: '0.01em',
                              lineHeight: 1.2,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {lakhCrore}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    {c.note && <div className="stat-sub" style={{ marginTop: 4 }}>{c.note}</div>}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="dash-desktop-only" style={{ marginBottom: 28 }}>
            <div className="dash-grid-2">
              {/* Top Performing Parties */}
              <div className="card">
                <div className="card-header">
                  <span className="card-title">Top Performing Parties</span>
                </div>
                <div className="card-body" style={{ padding: 0 }}>
                  {topParties.length > 0 ? (
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ margin: 0, minWidth: 400 }}>
                        <tbody>
                          {topParties.map((p, idx) => (
                            <tr key={p.id}>
                              <td style={{ width: 40, textAlign: 'center' }}>
                                <div style={{ width: 24, height: 24, borderRadius: '50%', background: idx === 0 ? 'var(--warning-bg, #fef08a)' : idx === 1 ? 'var(--border, #e2e8f0)' : idx === 2 ? 'var(--warning-bg, #fed7aa)' : 'var(--bg-subtle, #f1f5f9)', color: idx === 0 ? 'var(--warning-text, #a16207)' : idx === 1 ? 'var(--text-secondary, #475569)' : idx === 2 ? 'var(--warning, #9a3412)' : 'var(--text-secondary, #475569)', border: idx > 2 ? '1px solid var(--border, #e2e8f0)' : 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, margin: '0 auto' }}>
                                  {idx + 1}
                                </div>
                              </td>
                              <td style={{ fontWeight: 600 }}>{p.name}</td>
                              <td style={{ textAlign: 'center' }}>
                                <div style={{ fontSize: 13, fontWeight: 600 }}>{p.completed}</div>
                                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Completed</div>
                              </td>
                              <td style={{ textAlign: 'right', minWidth: 145, whiteSpace: 'nowrap' }}>
                                <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--success, #15803d)', lineHeight: 1.3 }} title="Completed Owner Bill Revenue">
                                  {hideAmounts ? '****' : `₨${p.completedOwnerValue.toLocaleString()}`}
                                </div>
                                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary, #64748b)', marginTop: 2, lineHeight: 1.25 }} title="Completed Party Ledger Bill">
                                  Party Bill: {hideAmounts ? '****' : `₨${p.completedPartyValue.toLocaleString()}`}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted, #64748b)', fontSize: 13 }}>No active parties found.</div>
                  )}
                </div>
              </div>


              {/* Fabric Breakdown */}
              <div className="card">
                <div className="card-header">
                  <span className="card-title">Fabric Insights</span>
                </div>
                <div className="card-body" style={{ padding: '24px' }}>
                  {fabricStats.length > 0 ? (
                    <>
                      <div style={{ height: 180 }}>
                        {!isMobileScreen && (
                          <Suspense fallback={<div style={{ height: '100%' }} />}>
                            <LazyFabricPieChart
                              fabricStats={fabricStats}
                              colors={COLORS}
                              hideAmounts={hideAmounts}
                              onSelectFabric={setSelectedFabric}
                            />
                          </Suspense>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 12px', justifyContent: 'center', marginTop: 16 }}>
                        {fabricStats.map((f, idx) => (
                          <div 
                            key={f.name} 
                            onClick={() => setSelectedFabric(f)}
                            style={{ 
                              display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, 
                              color: 'var(--text-secondary, #475569)', cursor: 'pointer', 
                              padding: '4px 8px', borderRadius: 6, transition: 'background 0.2s' 
                            }}
                            onMouseEnter={e => e.currentTarget.style.background = 'var(--primary-bg, #f1f5f9)'}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                          >
                            <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: COLORS[idx % COLORS.length] }}></span>
                            {f.name} ({f.count})
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted, #64748b)', fontSize: 13 }}>No fabric data available.</div>
                  )}
                </div>
              </div>
            </div>
          </section>

          {isAdmin && !isParty && (
            <MonthlyProfitMarginCard
              lots={scopedLots}
              partyEdits={reportingPartyEdits}
              hideAmounts={hideAmounts}
              workspaceLabel={dateRange === 'all' ? 'All_Workspaces' : dateRange}
              referenceDate={dateRange === 'custom' && customEnd ? customEnd : ''}
              startDate={dateRange === 'custom' && customStart ? customStart : ''}
              isFilteredRange={dateRange !== 'all'}
            />
          )}

          {!isParty && (
            <div className="dash-grid-2" style={{ marginBottom: 28 }}>
              {/* Revenue Trends Chart */}
              <div className="card dash-desktop-only" style={{ boxShadow: '0 4px 15px rgba(0,0,0,0.02)', border: '1px solid rgba(226,232,240,0.8)', borderRadius: 16 }}>
                <div className="card-header" style={{ borderBottom: '1px solid var(--primary-bg, #f1f5f9)', padding: '20px 24px' }}>
                  <span className="card-title" style={{ fontSize: 16, fontWeight: 700 }}>Revenue Trends (6 Months)</span>
                </div>
                <div className="card-body" style={{ padding: '24px', height: 350 }}>
                  {revenueTrendData.some(d => d.revenue > 0) ? (
                    !isMobileScreen ? (
                      <Suspense fallback={<div style={{ height: '100%' }} />}>
                        <LazyRevenueLineChart revenueTrendData={revenueTrendData} hideAmounts={hideAmounts} />
                      </Suspense>
                    ) : null
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-muted, #64748b)' }}>
                      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke='var(--border, #cbd5e1)' strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginBottom: 16 }}>
                        <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                        <line x1="3" y1="9" x2="21" y2="9"></line>
                        <line x1="9" y1="21" x2="9" y2="9"></line>
                      </svg>
                      <p style={{ margin: 0, fontWeight: 500, color: 'var(--text-secondary, #475569)' }}>No revenue data yet</p>
                      <p style={{ margin: '4px 0 0', fontSize: 13 }}>Complete lots to see your trends over time.</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Alerts & Notifications */}
              <div className="card" style={{ boxShadow: 'var(--shadow)', border: '1px solid var(--border)', borderRadius: 16 }}>
                <div className="card-header" style={{ borderBottom: '1px solid var(--primary-bg, #f1f5f9)', padding: '20px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="card-title" style={{ fontSize: 16, fontWeight: 700 }}>Needs Attention</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted, #64748b)' }}>
                    Threshold:
                    <input
                      type="number"
                      value={alertDaysThreshold}
                      onChange={(e) => setAlertDaysThreshold(Number(e.target.value) || 7)}
                      style={{ width: 40, padding: '2px 4px', border: '1px solid var(--border, #cbd5e1)', borderRadius: 4, textAlign: 'center', background: 'var(--primary-bg)', color: 'var(--text-primary)' }}
                      min="1"
                    /> days
                  </div>
                </div>
                <div className="card-body" style={{ padding: '24px' }}>
                  {alerts.length === 0 ? (
                    <div style={{ textAlign: 'center', color: 'var(--text-muted, #64748b)', padding: '40px 0' }}>
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted, #94a3b8)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginBottom: 12 }}><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
                      <p>All caught up! No active alerts.</p>
                    </div>
                  ) : (
                    <div className="dash-alert-container">
                      {alerts.map((alert, idx) => (
                        <Link
                          key={idx}
                          to={alert.link || '#'}
                          className={'dash-alert-item ' + (alert.type === 'danger' ? 'alert-danger' : '')}
                          style={{ textDecoration: 'none', display: 'flex' }}
                        >
                          <div className="dash-alert-icon">
                            {alert.type === 'danger' ? (
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke='var(--danger, #ef4444)' strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                            ) : (
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--warning, #f97316)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
                            )}
                          </div>
                          <div className="dash-alert-content">
                            <div className="dash-alert-title">{alert.title}</div>
                            <div className="dash-alert-desc">{alert.desc}</div>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="dash-admin-split">
            {/* Status Breakdown */}
            <div className="card">
              <div className="card-header">
                <span className="card-title">Lot Status Breakdown</span>
              </div>
              <div className="card-body">
                {[
                  { label: 'Pending', count: byStatus('pending'), color: 'var(--warning, #d97706)' },
                  { label: 'Dispatched', count: byStatus('dispatched'), color: 'var(--primary-light, #0284c7)' },
                  { label: 'Pending Approval', count: byStatus('pending approval'), color: 'var(--warning, #eab308)' },
                  { label: 'Rejected', count: byStatus('rejected'), color: 'var(--danger, #ef4444)' },
                  { label: 'Received Back', count: byStatus('received back'), color: 'var(--success, #0d9488)' },
                  { label: 'Completed', count: byStatus('completed'), color: 'var(--success, #15803d)' },
                ].filter((s) => s.count > 0).map((s) => (
                  <div
                    key={s.label}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}
                  >
                    <div
                      style={{
                        width: 120,
                        fontSize: 13,
                        color: 'var(--text-secondary)',
                        flexShrink: 0,
                      }}
                    >
                      {s.label}
                    </div>
                    <div
                      style={{
                        flex: 1,
                        background: 'var(--primary-bg, #f3f4f6)',
                        borderRadius: 6,
                        height: 14,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${scopedLots.length ? (s.count / scopedLots.length) * 100 : 0}%`,
                          background: s.color,
                          height: '100%',
                          borderRadius: 6,
                          transition: 'width 0.6s ease',
                        }}
                      />
                    </div>
                    <div
                      style={{
                        width: 28,
                        fontSize: 13,
                        fontWeight: 700,
                        color: s.color,
                        textAlign: 'right',
                      }}
                    >
                      {s.count}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Billable Lots */}
            <div className="card">
              <div className="card-header">
                <span className="card-title">Billable to Owner</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, whiteSpace: 'nowrap', minHeight: 22 }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--primary-light, #0369a1)' }}>
                    {hideAmounts ? '****' : `₨${billableTotal.toLocaleString()}`}
                  </span>
                  {!hideAmounts && formatLakhCrore(billableTotal) && (
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        padding: '1px 5px',
                        borderRadius: 5,
                        background: 'var(--primary-bg, rgba(255, 255, 255, 0.08))',
                        color: 'var(--text-secondary, #c2b6b1)',
                        border: '1px solid var(--border)',
                        letterSpacing: '0.01em',
                        lineHeight: 1.2,
                      }}
                    >
                      {formatLakhCrore(billableTotal)}
                    </span>
                  )}
                </div>
              </div>
              <div className="card-body" style={{ padding: billable.length ? 0 : 22 }}>
                {billable.length === 0 ? (
                  <p
                    style={{
                      fontSize: 13,
                      color: 'var(--text-muted)',
                      textAlign: 'center',
                      padding: '24px 0',
                    }}
                  >
                    No lots received back yet
                  </p>
                ) : (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Lot / Design</th>
                          <th>Party</th>
                          <th>Business</th>
                          <th style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pairLinkedLots([...billable].sort(compareBillableLotsNewestFirst))
                          .map((l) => {
                            const grossBill = Number(getBusinessBillAmount(l)) || 0;
                            const unpaidAmt = l._unpaidBalance != null ? Number(l._unpaidBalance) : grossBill;
                            const isPartial = unpaidAmt < grossBill;
                            return (
                              <tr key={l.id} className={`lot-tone-row lot-tone--billable${l.suitComponent === 'dupatta' ? ' lot-row-dupatta' : ''}`}>
                                <td>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                    <span style={{ fontWeight: 600 }}>{l.lotNo || l.lotNumber}</span>
                                    <span>/ {l.designNo}</span>
                                    <LotKindBadge lot={l} compact />
                                  </div>
                                </td>
                                <td style={{ color: 'var(--text-secondary)' }}>{l.partyName}</td>
                                <td style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                                  {workspaceDisplayTitleForLot(l, businessOwners)}
                                </td>
                                <td style={{ textAlign: 'right', fontWeight: 600, color: 'var(--primary-light, #0369a1)', whiteSpace: 'nowrap' }}>
                                  {hideAmounts ? (
                                    '****'
                                  ) : (
                                    <>
                                      {`₨${unpaidAmt.toLocaleString()}`}
                                      {isPartial && (
                                        <div style={{ fontSize: 10.5, fontWeight: 500, color: 'var(--text-muted)' }}>
                                          of ₨{grossBill.toLocaleString()}
                                        </div>
                                      )}
                                    </>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* Top Performing Parties (Mobile Only - Replaces Billable Lots) */}
            <div className="card dash-mobile-only">
              <div className="card-header">
                <span className="card-title">Top Performing Parties</span>
              </div>
              <div className="card-body" style={{ padding: 0 }}>
                {topParties.length > 0 ? (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ margin: 0, width: '100%', minWidth: 300 }}>
                      <tbody>
                        {topParties.map((p, idx) => (
                          <tr key={p.id}>
                            <td style={{ width: 34, textAlign: 'center', padding: '10px 6px' }}>
                              <div style={{ width: 24, height: 24, borderRadius: '50%', background: idx === 0 ? 'var(--warning-bg, #fef08a)' : idx === 1 ? 'var(--border, #e2e8f0)' : idx === 2 ? 'var(--warning-bg, #fed7aa)' : 'var(--bg-subtle, #f1f5f9)', color: idx === 0 ? 'var(--warning-text, #a16207)' : idx === 1 ? 'var(--text-secondary, #475569)' : idx === 2 ? 'var(--warning, #9a3412)' : 'var(--text-secondary, #475569)', border: idx > 2 ? '1px solid var(--border, #e2e8f0)' : 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, margin: '0 auto' }}>
                                {idx + 1}
                              </div>
                            </td>
                            <td style={{ fontWeight: 600, fontSize: 13, padding: '10px 6px' }}>{p.name}</td>
                            <td style={{ textAlign: 'center', padding: '10px 6px', whiteSpace: 'nowrap' }}>
                              <div style={{ fontSize: 13, fontWeight: 600 }}>{p.completed}</div>
                              <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Completed</div>
                            </td>
                            <td style={{ textAlign: 'right', whiteSpace: 'nowrap', padding: '10px 12px 10px 6px' }}>
                              <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--success, #15803d)', lineHeight: 1.25 }}>
                                {hideAmounts ? '****' : `₨${p.completedOwnerValue.toLocaleString()}`}
                              </div>
                              <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-secondary, #64748b)', marginTop: 2, lineHeight: 1.2 }}>
                                Party Bill: {hideAmounts ? '****' : `₨${p.completedPartyValue.toLocaleString()}`}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted, #64748b)', fontSize: 13 }}>No active parties found.</div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {!isParty && adminPartyMotivation === null && (
        <section style={{ marginBottom: 28 }}>
          <div className="card">
            <div className="card-header">
              <span className="card-title">Party Performance Insights</span>
            </div>
            <div className="card-body" style={{ padding: '16px' }}>
              <div className="admin-perf-grid">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div key={`skel-${idx}`} className="admin-perf-card" style={{ pointerEvents: 'none', border: '1px solid var(--border)' }}>
                    <div className="admin-perf-card-header">
                      <div className="skeleton skeleton-title" style={{ margin: 0 }}></div>
                    </div>
                    <div className="admin-perf-card-stats" style={{ gap: '8px', marginTop: '16px' }}>
                      <div className="skeleton skeleton-stat"></div>
                      <div className="skeleton skeleton-stat"></div>
                      <div className="skeleton skeleton-stat"></div>
                    </div>
                    <div className="admin-perf-card-footer" style={{ marginTop: '16px', borderTop: 'none', padding: 0 }}>
                      <div className="skeleton skeleton-footer"></div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {!isParty && adminPartyMotivation && adminPartyMotivation.length > 0 && (
        <section style={{ marginBottom: 28 }}>
          <div className="card">
            <div className="card-header">
              <span className="card-title">Party Performance Insights</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {!hidePartyPerf && (
                  <>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>Pichle 90 din</span>
                    <Link to="/parties" style={{ fontSize: 12, fontWeight: 600, color: 'var(--primary-light, #3b82f6)', textDecoration: 'none' }}>View All →</Link>
                  </>
                )}
                <button
                  onClick={() => setHidePartyPerf(h => !h)}
                  style={{ background: 'var(--primary-bg, #f0f7ff)', border: '1px solid var(--border, #e2e8f0)', borderRadius: 12, padding: '4px 10px', minWidth: 54, textAlign: 'center', whiteSpace: 'nowrap', flexShrink: 0, cursor: 'pointer', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}
                >
                  {hidePartyPerf ? 'Show' : 'Hide'}
                </button>
              </div>
            </div>
            {!hidePartyPerf && (
              <div className="card-body" style={{ padding: '16px' }}>
              <div className="admin-perf-grid">
                {adminPartyMotivation.map(p => {
                  const s = p.stats || {};
                  const badgeClass = s.rejectionRate === 0 && s.completedCount >= 3
                    ? 'admin-perf-badge--good'
                    : s.rejectionRate > 20
                      ? 'admin-perf-badge--bad'
                      : s.rejectionRate > 10
                        ? 'admin-perf-badge--warn'
                        : 'admin-perf-badge--good';
                  const badgeLabel = s.rejectionRate === 0 && s.completedCount >= 3
                    ? 'Excellent'
                    : s.rejectionRate > 20
                      ? 'Needs Work'
                      : s.rejectionRate > 10
                        ? 'Average'
                        : 'Good';
                  // Precomputed total pieces for this party from piecesByPartyId
                  const totalPieces = piecesByPartyId.get(String(p.partyId ?? '').trim()) || 0;
                  return (
                    <div
                      key={p.partyId}
                      className="admin-perf-card admin-perf-card--clickable"
                      onClick={() => navigate(`/party-ledger?partyId=${p.partyId}`)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/party-ledger?partyId=${p.partyId}`); }}
                    >
                      <div className="admin-perf-card-header">
                        <span className="admin-perf-card-name">{p.partyName}</span>
                        <span className={`admin-perf-badge ${badgeClass}`}>{badgeLabel}</span>
                      </div>
                      <div className="admin-perf-card-stats">
                        {s.totalLots != null && (
                          <div className="admin-perf-mini-stat">
                            <span className="admin-perf-mini-stat-val">{s.totalLots}</span>
                            <span className="admin-perf-mini-stat-lbl">Total</span>
                          </div>
                        )}
                        {s.completedCount != null && (
                          <div className="admin-perf-mini-stat">
                            <span className="admin-perf-mini-stat-val" style={{ color: 'var(--success, #059669)' }}>{s.completedCount}</span>
                            <span className="admin-perf-mini-stat-lbl">Done</span>
                          </div>
                        )}
                        {s.avgReturnDays != null && (
                          <div className="admin-perf-mini-stat">
                            <span className="admin-perf-mini-stat-val">{s.avgReturnDays}d</span>
                            <span className="admin-perf-mini-stat-lbl">Avg Days</span>
                          </div>
                        )}
                        {s.streak > 0 && (
                          <div className="admin-perf-mini-stat">
                            <span className="admin-perf-mini-stat-val">{s.streak}🔥</span>
                            <span className="admin-perf-mini-stat-lbl">Streak</span>
                          </div>
                        )}
                        {s.rejectionRate != null && (
                          <div className="admin-perf-mini-stat">
                            <span className="admin-perf-mini-stat-val" style={s.rejectionRate > 15 ? { color: 'var(--danger, #ef4444)' } : {}}>{s.rejectionRate}%</span>
                            <span className="admin-perf-mini-stat-lbl">Reject</span>
                          </div>
                        )}
                        {totalPieces > 0 && (
                          <div className="admin-perf-mini-stat">
                            <span className="admin-perf-mini-stat-val" style={{ color: 'var(--primary-light, #0ea5e9)' }}>{totalPieces.toLocaleString()}</span>
                            <span className="admin-perf-mini-stat-lbl">Pieces</span>
                          </div>
                        )}
                      </div>
                      <div className="admin-perf-card-footer">
                        <div className="admin-perf-msgs" style={{ flex: 1 }}>
                          {p.messages && p.messages.length > 0 && (
                            p.messages.slice(0, 2).map((m, i) => (
                              <div key={i} className="admin-perf-msg">
                                <span className="admin-perf-msg-icon">{m.icon}</span>
                                <span><strong>{m.title}</strong> — {m.body}</span>
                              </div>
                            ))
                          )}
                        </div>
                        {s.completedThisMonth != null && (
                          <div className="admin-perf-this-month">
                            <span className="admin-perf-this-month-val">{s.completedThisMonth}</span>
                            <span className="admin-perf-this-month-lbl">This Month</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              </div>
            )}
          </div>
        </section>
      )}

      <div style={{ marginBottom: 24 }}>
        <div className="card" ref={recentLotsCardRef}>
          <div className="card-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="card-title">Recent Lots</span>
              <span className="dash-recent-count-tag">
                {recentLotsStatusFilter === 'all'
                  ? `${filteredRecentLots.length} ${filteredRecentLots.length === 1 ? 'lot' : 'lots'}`
                  : `${filteredRecentLots.length} of ${scopedLots.length} lots`}
              </span>
            </div>
            <Link
              to={(() => {
                if (isParty) {
                  return recentLotsStatusFilter !== 'all'
                    ? `/party-ledger?status=${encodeURIComponent(recentLotsStatusFilter)}`
                    : '/party-ledger';
                }
                const params = new URLSearchParams();
                if ((businessOwners || []).length > 1) params.set('viewAll', '1');
                if (recentLotsStatusFilter !== 'all') params.set('status', recentLotsStatusFilter);
                const q = params.toString();
                return q ? `/ghausia?${q}` : '/ghausia';
              })()}
              style={{ fontSize: 12, fontWeight: 600, color: 'var(--primary-light, #3b82f6)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              View All {recentLotsStatusFilter !== 'all' ? `(${byStatusCount(recentLotsStatusFilter)})` : ''} →
            </Link>
          </div>

          <div className="dash-recent-filter-bar">
            <div className="dash-recent-filter-scroll">
              {LOT_FILTER_TABS.map((tab) => {
                const isSelected = recentLotsStatusFilter === tab.key;
                const count = tab.key === 'all' ? scopedLots.length : byStatusCount(tab.key);
                return (
                  <button
                    key={tab.key}
                    type="button"
                    className={`dash-recent-filter-btn ${isSelected ? 'active' : ''}`}
                    onClick={() => {
                      setRecentLotsStatusFilter(tab.key);
                      setRecentLotsPage(1);
                    }}
                    aria-pressed={isSelected}
                  >
                    {tab.dotColor && (
                      <span
                        className="dash-recent-filter-dot"
                        style={{ background: tab.dotColor }}
                      />
                    )}
                    <span>{tab.label}</span>
                    <span className="dash-recent-filter-count">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="card-body dash-recent" style={{ padding: 0 }}>
            {filteredRecentLots.length === 0 ? (
              <div className="dash-recent-empty">
                <p style={{ margin: 0, fontWeight: 600, fontSize: 13 }}>
                  No {recentLotsStatusFilter === 'all' ? '' : `“${LOT_FILTER_TABS.find(t => t.key === recentLotsStatusFilter)?.label || recentLotsStatusFilter}”`} lots in this period
                </p>
                {recentLotsStatusFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => {
                      setRecentLotsStatusFilter('all');
                      setRecentLotsPage(1);
                    }}
                    style={{
                      marginTop: 10,
                      background: 'transparent',
                      border: '1px solid var(--border)',
                      color: 'var(--primary-light, #3b82f6)',
                      borderRadius: 8,
                      padding: '5px 12px',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Show All Lots ({scopedLots.length})
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Mobile: stacked list */}
                <div className="dash-recent-mobile">
                  <ul className="dash-recent-list">
                    {paginatedRecentLots.map((l, idx) => {
                      const lotNo = l.lotNo || l.lotNumber || '—';
                      const design = l.designNo || '—';
                      const piecesVal = l.pieces || l.quantity || 0;
                      const effSt = isParty ? effectiveLotStatus(l) : l.status;
                      const tone = lotStatusTone(effSt);
                      const pairedChild = isPairedWithPrevious(paginatedRecentLots, idx);
                      const rawBusiness = workspaceDisplayTitleForLot(l, businessOwners, {
                        shortIdFallback: !isParty,
                        partyObj: currentPartyObj,
                      });
                      const business =
                        !isParty || (showPartyWorkspaceForLot(l) && rawBusiness && rawBusiness !== '—')
                          ? rawBusiness
                          : '';
                      const lotDateStr = formatDisplayDate(lotRelevantDate(l, partyEditsPool[l.id], isParty));
                      return (
                        <li
                          key={l.id}
                          className={`dash-recent-item dash-recent-item-clickable lot-tone-card lot-tone--${tone}${l.suitComponent === 'dupatta' ? ' lot-card--dupatta' : ''}${pairedChild ? ' lot-row-pair-child' : ''}`}
                          onClick={() => setSelectedLotDetail(l)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') setSelectedLotDetail(l);
                          }}
                          title="Tap to view lot details"
                        >
                          <div className="dash-recent-item-main">
                            <div className="dash-recent-item-title">
                              <span className="dash-recent-lot">{lotNo}</span>
                              <LotKindBadge lot={l} compact />
                              <span className="dash-recent-sep">·</span>
                              <span className="dash-recent-design">{design}</span>
                              {piecesVal ? <span className="dash-recent-pcs">{piecesVal} pcs</span> : null}
                            </div>
                            <div className="dash-recent-item-meta">
                              {!isParty && l.partyName ? (
                                <span className="dash-recent-party">{l.partyName}</span>
                              ) : null}
                              {!isParty && l.partyName && business ? (
                                <span className="dash-recent-sep" style={{ opacity: 0.6 }}>·</span>
                              ) : null}
                              {business ? <span className="dash-recent-biz">{business}</span> : null}
                            </div>
                            <LotAlertTags
                              lot={l}
                              withPartyStatus={isParty ? effSt : null}
                              partyView={isParty}
                              showMissingParty={!isParty}
                            />
                          </div>
                          <div className="dash-recent-item-status">
                            <SafeStatusBadge
                              status={lotStatusBadgeKey(effSt)}
                              label={isParty ? partyFacingLotStatusLabel(effSt) : undefined}
                            />
                            {lotDateStr !== '—' && (
                              <span className="dash-recent-date-sub">
                                {lotDateStr}
                              </span>
                            )}
                          </div>
                          <div className="dash-recent-chevron" aria-hidden="true">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="9 18 15 12 9 6"></polyline>
                            </svg>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {totalRecentPages > 1 && (
                    <div className="dash-recent-mobile-pagination">
                      <button
                        type="button"
                        className="dash-page-btn dash-page-nav-btn"
                        disabled={safeRecentPage <= 1}
                        onClick={() => handlePageChange(Math.max(1, safeRecentPage - 1))}
                      >
                        ← Prev
                      </button>
                      <div className="dash-page-mobile-indicator">
                        <div>
                          Page <strong>{safeRecentPage}</strong> of <strong>{totalRecentPages}</strong>
                        </div>
                        <span className="dash-page-mobile-total">({filteredRecentLots.length} lots)</span>
                      </div>
                      <button
                        type="button"
                        className="dash-page-btn dash-page-nav-btn"
                        disabled={safeRecentPage >= totalRecentPages}
                        onClick={() => handlePageChange(Math.min(totalRecentPages, safeRecentPage + 1))}
                      >
                        Next →
                      </button>
                    </div>
                  )}
                  <div className="dash-recent-mobile-size-row">
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>Lots:</span>
                    {[5, 10, 15].map((size) => (
                      <button
                        key={size}
                        type="button"
                        className={`dash-recent-size-pill ${mobilePageSize === size ? 'active' : ''}`}
                        onClick={() => {
                          setMobilePageSize(size);
                          setRecentLotsPage(1);
                        }}
                      >
                        {size}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Desktop: table */}
                <div className="dash-recent-desktop table-scroll">
                  <table className="dash-recent-table fixed-grid-table">
                    <colgroup>
                      <col style={{ width: isParty ? (showPartyBusinessCol ? '13%' : '18%') : '12%' }} />
                      <col style={{ width: isParty ? (showPartyBusinessCol ? '13%' : '18%') : '12%' }} />
                      <col style={{ width: isParty ? (showPartyBusinessCol ? '11%' : '16%') : '10%' }} />
                      {!isParty && <col style={{ width: '17%' }} />}
                      {(!isParty || showPartyBusinessCol) && (
                        <col style={{ width: isParty ? '24%' : '17%' }} />
                      )}
                      <col style={{ width: isParty ? (showPartyBusinessCol ? '16%' : '22%') : '14%' }} />
                      <col style={{ width: isParty ? (showPartyBusinessCol ? '23%' : '26%') : '18%' }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>Lot</th>
                        <th>Design</th>
                        <th>Pieces</th>
                        {!isParty && <th>Party</th>}
                        {(!isParty || showPartyBusinessCol) && <th>Business</th>}
                        <th>Date</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedRecentLots.map((l, idx) => {
                        const effSt = isParty ? effectiveLotStatus(l) : l.status;
                        const tone = lotStatusTone(effSt);
                        const pairedChild = isPairedWithPrevious(paginatedRecentLots, idx);
                        return (
                        <tr
                          key={l.id}
                          className={`dash-recent-row-clickable lot-tone-row lot-tone--${tone}${l.suitComponent === 'dupatta' ? ' lot-row-dupatta' : ''}${pairedChild ? ' lot-row-pair-child' : ''}`}
                          onClick={() => setSelectedLotDetail(l)}
                          title="Click to view lot details"
                        >
                          <td>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="dash-recent-lot-badge-link"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedLotDetail(l);
                                }}
                                title="View lot details"
                              >
                                {l.lotNo || l.lotNumber || '—'}
                              </button>
                              <LotKindBadge lot={l} compact />
                            </div>
                            {pairedChild && <div className="lot-pair-note">↳ Linked to Main</div>}
                          </td>
                          <td style={{ fontWeight: 500 }}>{l.designNo || '—'}</td>
                          <td style={{ fontWeight: 600, color: 'var(--primary-light, #0ea5e9)', whiteSpace: 'nowrap' }}>
                            {l.pieces || l.quantity || '—'}
                          </td>
                          {!isParty && (
                            <td style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                              <span className="table-cell-ellipsis" title={l.partyName || ''}>
                                {l.partyName || '—'}
                              </span>
                            </td>
                          )}
                          {(!isParty || showPartyBusinessCol) && (
                            <td style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                              {(() => {
                                const bizTitle =
                                  !isParty || showPartyWorkspaceForLot(l)
                                    ? workspaceDisplayTitleForLot(l, businessOwners, {
                                        shortIdFallback: !isParty,
                                        partyObj: currentPartyObj,
                                      })
                                    : '—';
                                return (
                                  <span className="table-cell-ellipsis" title={typeof bizTitle === 'string' && bizTitle !== '—' ? bizTitle : ''}>
                                    {bizTitle}
                                  </span>
                                );
                              })()}
                            </td>
                          )}
                          <td style={{ color: 'var(--text-secondary)', fontSize: 12, whiteSpace: 'nowrap' }}>
                            {formatDisplayDate(lotRelevantDate(l, partyEditsPool[l.id], isParty))}
                          </td>
                          <td>
                            <SafeStatusBadge
                              status={lotStatusBadgeKey(effSt)}
                              label={isParty ? partyFacingLotStatusLabel(effSt) : undefined}
                            />
                            <LotAlertTags
                              lot={l}
                              withPartyStatus={isParty ? effSt : null}
                              partyView={isParty}
                              showMissingParty={!isParty}
                            />
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Desktop Pagination */}
                {totalRecentPages > 1 && (
                  <div className="dash-recent-desktop">
                    <div className="dash-recent-pagination">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                        <span className="dash-recent-pagination-info">
                          Showing <strong>{(safeRecentPage - 1) * recentLotsPageSize + 1}</strong>–<strong>{Math.min(safeRecentPage * recentLotsPageSize, filteredRecentLots.length)}</strong> of <strong>{filteredRecentLots.length}</strong> lots
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>Per page:</span>
                          {[10, 15, 25, 50].map((size) => (
                            <button
                              key={size}
                              type="button"
                              className={`dash-recent-size-pill ${desktopPageSize === size ? 'active' : ''}`}
                              onClick={() => {
                                setDesktopPageSize(size);
                                setRecentLotsPage(1);
                              }}
                            >
                              {size}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="dash-recent-pagination-controls">
                        <button
                          type="button"
                          className="dash-page-btn"
                          disabled={safeRecentPage <= 1}
                          onClick={() => handlePageChange(Math.max(1, safeRecentPage - 1))}
                          title="Previous Page"
                        >
                          ← Prev
                        </button>
                        <div className="dash-page-numbers">
                          {getPageNumbers(safeRecentPage, totalRecentPages).map((pNum, idx) =>
                            pNum === '...' ? (
                              <span key={`dots-${idx}`} className="dash-page-dots">…</span>
                            ) : (
                              <button
                                key={pNum}
                                type="button"
                                className={`dash-page-num ${safeRecentPage === pNum ? 'active' : ''}`}
                                onClick={() => handlePageChange(pNum)}
                              >
                                {pNum}
                              </button>
                            )
                          )}
                        </div>
                        <button
                          type="button"
                          className="dash-page-btn"
                          disabled={safeRecentPage >= totalRecentPages}
                          onClick={() => handlePageChange(Math.min(totalRecentPages, safeRecentPage + 1))}
                          title="Next Page"
                        >
                          Next →
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {!isParty && (
        <div className="card">
          <div className="card-header">
            <span className="card-title">Recent Payments</span>
          </div>
          <div className="card-body dash-recent" style={{ padding: 0 }}>
            {nonTallyScopedPayments.length === 0 ? (
              <p className="dash-recent-empty">No payments recorded</p>
            ) : (
              <>
                <ul className="dash-recent-list dash-recent-mobile">
                  {recentPayments.map((p) => {
                    const linkedStr = String(p.linkedLot || '').trim();
                    return (
                      <li key={p.id} className="dash-recent-item">
                        <div className="dash-recent-item-main">
                          <div className="dash-recent-item-title dash-recent-pay-title">
                            <span className="dash-recent-date">{formatDisplayDate(p.date)}</span>
                            <span className={`dash-pay-type ${paymentTypeClass(p)}`}>
                              {adminPaymentTypeLabel(p)}
                            </span>
                          </div>
                          <div className="dash-recent-item-meta">
                            <span className="dash-recent-party">
                              {adminPaymentPartyLabel(p, businessOwners)}
                            </span>
                            {linkedStr ? <span className="dash-recent-note" style={{ marginLeft: 6 }}>[Lot {linkedStr}]</span> : null}
                            {p.note ? <span className="dash-recent-note" style={{ marginLeft: 6 }}>{p.note}</span> : null}
                          </div>
                        </div>
                        <div
                          className={`dash-recent-amount ${p.type === 'Received'
                              ? 'dash-recent-amount--in'
                              : 'dash-recent-amount--out'
                            }`}
                        >
                          {hideAmounts ? '****' : `₨${(Number(p.amount) || 0).toLocaleString()}`}
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <div className="dash-recent-desktop table-scroll">
                  <table className="dash-recent-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Type</th>
                        <th>Party / From</th>
                        <th>Linked Lot</th>
                        <th>Note</th>
                        <th style={{ textAlign: 'right', minWidth: 115 }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentPayments.map((p) => {
                        const linkedStr = String(p.linkedLot || '').trim();
                        return (
                          <tr key={p.id}>
                            <td>{formatDisplayDate(p.date)}</td>
                            <td>
                              <span className={`dash-pay-type ${paymentTypeClass(p)}`}>
                                {adminPaymentTypeLabel(p)}
                              </span>
                            </td>
                            <td>{adminPaymentPartyLabel(p, businessOwners)}</td>
                            <td style={{ fontSize: 13, color: 'var(--text-secondary, #475569)', fontWeight: 600 }}>
                              {linkedStr || '—'}
                            </td>
                            <td style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                              {p.note || '—'}
                            </td>
                            <td
                              style={{
                                textAlign: 'right',
                                fontWeight: 700,
                                color: p.type === 'Received' ? 'var(--success, #15803d)' : 'var(--danger, #dc2626)',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {hideAmounts ? '****' : `₨${(Number(p.amount) || 0).toLocaleString()}`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {selectedFabric && (
        <SafeModal title={`${selectedFabric.name} Insights`} onClose={() => setSelectedFabric(null)}>
          <div style={{ padding: '4px 8px' }}>
            {selectedFabric.name === 'Others' ? (
              <div>
                <p style={{ marginBottom: 16, color: 'var(--text-secondary, #64748b)', fontSize: 13 }}>
                  This category contains smaller fabric types that do not fit in the main pie chart slices.
                </p>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', paddingBottom: 8, borderBottom: '1px solid var(--border, #e2e8f0)', color: 'var(--text-muted, #94a3b8)' }}>Fabric</th>
                      <th style={{ textAlign: 'center', paddingBottom: 8, borderBottom: '1px solid var(--border, #e2e8f0)', color: 'var(--text-muted, #94a3b8)' }}>Lots</th>
                      <th style={{ textAlign: 'right', paddingBottom: 8, borderBottom: '1px solid var(--border, #e2e8f0)', color: 'var(--text-muted, #94a3b8)' }}>Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...(selectedFabric.subFabrics || [])].sort((a,b) => b.count - a.count).map(sf => (
                      <tr key={sf.name}>
                        <td style={{ padding: '12px 0', borderBottom: '1px solid var(--primary-bg, #f1f5f9)', fontWeight: 600 }}>{sf.name}</td>
                        <td style={{ padding: '12px 0', borderBottom: '1px solid var(--primary-bg, #f1f5f9)', textAlign: 'center' }}>{sf.count}</td>
                        <td style={{ padding: '12px 0', borderBottom: '1px solid var(--primary-bg, #f1f5f9)', textAlign: 'right', color: 'var(--success, #15803d)', fontWeight: 600 }}>
                          {hideAmounts ? '****' : formatRupee(sf.revenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 20 }}>
                  <div className="stat-card-modern" style={{ '--card-accent': 'var(--purple, #8b5cf6)', padding: '16px' }}>
                    <div className="stat-label">Total Lots</div>
                    <div className="stat-value" style={{ color: 'var(--purple, #8b5cf6)' }}>{selectedFabric.count}</div>
                  </div>
                  <div className="stat-card-modern" style={{ '--card-accent': 'var(--success, #10b981)', padding: '16px' }}>
                    <div className="stat-label">Total Revenue</div>
                    <div className="stat-value" style={{ color: 'var(--success, #15803d)' }}>{hideAmounts ? '****' : formatRupee(selectedFabric.revenue)}</div>
                  </div>
                </div>

                <div style={{ marginBottom: 20 }}>
                  <h4 style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--text-primary, #0f172a)' }}>Status Breakdown</h4>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {Object.entries(
                      (selectedFabric.lots || []).reduce((acc, l) => {
                        const s = String(l.status || 'pending').toLowerCase();
                        acc[s] = (acc[s] || 0) + 1;
                        return acc;
                      }, {})
                    ).sort((a, b) => b[1] - a[1]).map(([status, count]) => (
                      <div key={status} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--primary-bg, #f1f5f9)', padding: '6px 12px', borderRadius: 12, fontSize: 12, fontWeight: 600, color: 'var(--text-secondary, #475569)' }}>
                        <SafeStatusBadge status={status} />
                        <span style={{ color: 'var(--text-muted, #94a3b8)' }}>({count})</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--text-primary, #0f172a)' }}>Top Parties</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {Object.entries(
                      (selectedFabric.lots || []).reduce((acc, l) => {
                        const pName = l.partyName || 'Unknown Party';
                        if (!acc[pName]) acc[pName] = { count: 0, revenue: 0 };
                        acc[pName].count += 1;
                        acc[pName].revenue += (Number(getBusinessBillAmount(l)) || 0);
                        return acc;
                      }, {})
                    )
                      .sort((a, b) => b[1].count - a[1].count)
                      .slice(0, 5)
                      .map(([pName, stats], idx) => (
                        <div key={pName} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: 'var(--card-bg, #ffffff)', border: '1px solid var(--border, #e2e8f0)', borderRadius: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted, #94a3b8)' }}>#{idx + 1}</span>
                            <span style={{ fontWeight: 600, color: 'var(--text-primary, #0f172a)', fontSize: 13 }}>{pName}</span>
                          </div>
                          <div style={{ textAlign: 'right', fontSize: 12 }}>
                            <span style={{ fontWeight: 600, color: 'var(--text-secondary, #475569)' }}>{stats.count} lots</span>
                            <span style={{ margin: '0 6px', color: 'var(--border, #e2e8f0)' }}>|</span>
                            <span style={{ color: 'var(--success, #15803d)', fontWeight: 600 }}>{hideAmounts ? '****' : formatRupee(stats.revenue)}</span>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </SafeModal>
      )}

      {selectedLotDetail && (
        <SafeModal
          title={`Lot Details #${selectedLotDetail.lotNo || selectedLotDetail.lotNumber || '—'}`}
          onClose={() => setSelectedLotDetail(null)}
          footer={
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setSelectedLotDetail(null)}
              >
                Close
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const lotNo = selectedLotDetail.lotNo || selectedLotDetail.lotNumber;
                  const searchToken = String(lotNo || selectedLotDetail.designNo || '').trim();
                  const adminParams = new URLSearchParams();
                  if ((businessOwners || []).length > 1) adminParams.set('viewAll', '1');
                  if (searchToken) adminParams.set('search', searchToken);
                  const adminQuery = adminParams.toString();
                  const targetUrl = isParty
                    ? `/party-ledger?lotId=${selectedLotDetail.id}&search=${encodeURIComponent(searchToken)}`
                    : adminQuery
                      ? `/ghausia?${adminQuery}`
                      : '/ghausia';
                  setSelectedLotDetail(null);
                  navigate(targetUrl);
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <span>{isParty ? 'View in Party Ledger' : 'Open in Work Spaces'}</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                  <polyline points="15 3 21 3 21 9"></polyline>
                  <line x1="10" y1="14" x2="21" y2="3"></line>
                </svg>
              </button>
            </div>
          }
        >
          <div style={{ padding: '4px 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
              <div>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Status</span>
                <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {(() => {
                    const detailEff = isParty ? effectiveLotStatus(selectedLotDetail) : selectedLotDetail.status;
                    return (
                      <>
                        <SafeStatusBadge
                          status={lotStatusBadgeKey(detailEff)}
                          label={isParty ? partyFacingLotStatusLabel(detailEff) : undefined}
                        />
                        <LotKindBadge lot={selectedLotDetail} compact />
                        <LotAlertTags
                          lot={selectedLotDetail}
                          withPartyStatus={isParty ? detailEff : null}
                          partyView={isParty}
                          showMissingParty={!isParty}
                        />
                      </>
                    );
                  })()}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Date</span>
                <div style={{ fontWeight: 600, fontSize: 13, marginTop: 4 }}>
                  {formatDisplayDate(
                    lotRelevantDate(selectedLotDetail, partyEditsPool[selectedLotDetail.id], isParty)
                  )}
                </div>
              </div>
            </div>

            <div className="dash-lot-modal-grid">
              <div className="dash-lot-detail-item">
                <span className="dash-lot-detail-label">Lot Number</span>
                <span className="dash-lot-detail-value" style={{ color: 'var(--primary-light, #0284c7)', fontSize: 16 }}>
                  {selectedLotDetail.lotNo || selectedLotDetail.lotNumber || '—'}
                </span>
              </div>
              <div className="dash-lot-detail-item">
                <span className="dash-lot-detail-label">Design Number</span>
                <span className="dash-lot-detail-value">
                  {selectedLotDetail.designNo || '—'}
                </span>
              </div>
              <div className="dash-lot-detail-item">
                <span className="dash-lot-detail-label">Pieces / Quantity</span>
                <span className="dash-lot-detail-value" style={{ color: 'var(--success, #16a34a)' }}>
                  {selectedLotDetail.pieces || selectedLotDetail.quantity || '0'} pcs
                </span>
              </div>
              {!isParty && (
                <div className="dash-lot-detail-item">
                  <span className="dash-lot-detail-label">Party</span>
                  <span className="dash-lot-detail-value">
                    {selectedLotDetail.partyName || '—'}
                  </span>
                </div>
              )}
              {(!isParty || showPartyWorkspaceForLot(selectedLotDetail)) && (
                <div className="dash-lot-detail-item">
                  <span className="dash-lot-detail-label">Workspace / Collection</span>
                  <span className="dash-lot-detail-value">
                    {workspaceDisplayTitleForLot(selectedLotDetail, businessOwners, {
                      shortIdFallback: !isParty,
                      partyObj: currentPartyObj,
                    }) || '—'}
                  </span>
                </div>
              )}
              <div className="dash-lot-detail-item">
                <span className="dash-lot-detail-label">Fabric / Item Type</span>
                <span className="dash-lot-detail-value">
                  {selectedLotDetail.itemType || selectedLotDetail.fabric || selectedLotDetail.customFabric || '—'}
                </span>
              </div>
              {selectedLotDetail.colors && (
                <div className="dash-lot-detail-item">
                  <span className="dash-lot-detail-label">Colors</span>
                  <span className="dash-lot-detail-value">
                    {selectedLotDetail.colors}
                  </span>
                </div>
              )}
              {!isParty && !hideAmounts && (
                <div className="dash-lot-detail-item">
                  <span className="dash-lot-detail-label">Bill Amount</span>
                  <span className="dash-lot-detail-value" style={{ color: 'var(--primary-light, #0284c7)' }}>
                    {formatRupee(getBusinessBillAmount(selectedLotDetail))}
                  </span>
                </div>
              )}
              {selectedLotDetail.description && (
                <div className="dash-lot-detail-item dash-lot-detail-item--full">
                  <span className="dash-lot-detail-label">Description / Remarks</span>
                  <span className="dash-lot-detail-value" style={{ fontWeight: 400, fontSize: 13 }}>
                    {selectedLotDetail.description}
                  </span>
                </div>
              )}
            </div>
          </div>
        </SafeModal>
      )}
    </div>
  );
}
