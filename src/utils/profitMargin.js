import { getBusinessBillAmount, getPartyLedgerBillDisplay } from './partyBillPrivacy';
import { checkIsCombinedDupatta } from './ghausiaHelpers';

/**
 * Compute Admin-only Monthly Profit Margin (Owner Bill vs Entered Party Cost).
 * Only lots with an explicitly entered party bill amount are included in `costedOwnerRevenue`
 * and `netMargin` so unpriced lots never artificially inflate profit margins.
 */
function parseLocalDateSafe(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (m) {
      return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function computeMonthlyProfitMargins(
  lots = [],
  partyEditsMap = {},
  { months = 6, referenceDate = new Date(), startDate = '' } = {}
) {
  const buckets = new Map();
  const baseRef = parseLocalDateSafe(referenceDate) || new Date();
  let windowMonths = Math.max(1, Number(months) || 6);
  const parsedStart = parseLocalDateSafe(startDate);
  if (parsedStart && parsedStart <= baseRef) {
    const span =
      (baseRef.getFullYear() - parsedStart.getFullYear()) * 12 +
      (baseRef.getMonth() - parsedStart.getMonth()) +
      1;
    if (span > windowMonths) {
      windowMonths = Math.min(36, span);
    }
  }

  for (let i = windowMonths - 1; i >= 0; i -= 1) {
    const d = new Date(baseRef.getFullYear(), baseRef.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleString('en-US', { month: 'short', year: '2-digit' });
    buckets.set(key, {
      key,
      label,
      ownerRevenue: 0,
      costedOwnerRevenue: 0,
      partyCost: 0,
      netMargin: 0,
      marginPct: null,
      totalLots: 0,
      costedLots: 0,
      unpricedLots: 0,
    });
  }

  for (const l of Array.isArray(lots) ? lots : []) {
    if (!l) continue;
    const st = String(l.status || '').trim().toLowerCase();
    if (st !== 'completed' && st !== 'received back') continue;

    const pe = partyEditsMap?.[l.id] || partyEditsMap?.[String(l._id || '')] || {};
    const partyCostVal = getPartyLedgerBillDisplay(pe);

    // Skip combined Rs 0 dupatta lots that have no separate party cost.
    if (checkIsCombinedDupatta(l) && (partyCostVal === null || partyCostVal === 0)) {
      continue;
    }

    // Match Dashboard.jsx lotRelevantDate priority so backdated entries with newer createdAt stay in their completion month.
    const rawDate =
      st === 'received back'
        ? l.completionApprovedAt || l.receivedBackDate || l.allotDate || l.createdAt
        : l.completionApprovedAt || l.receivedBackDate || l.allotDate || l.createdAt;
    const dt = parseLocalDateSafe(rawDate);
    if (!dt) continue;
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const bucket = buckets.get(key);
    if (!bucket) continue;

    const ownerBill = getBusinessBillAmount(l);
    bucket.ownerRevenue += ownerBill;
    bucket.totalLots += 1;

    if (partyCostVal !== null) {
      bucket.costedOwnerRevenue += ownerBill;
      bucket.partyCost += partyCostVal;
      bucket.costedLots += 1;
    } else {
      bucket.unpricedLots += 1;
    }
  }

  const rows = [];
  const totals = {
    ownerRevenue: 0,
    costedOwnerRevenue: 0,
    partyCost: 0,
    netMargin: 0,
    marginPct: null,
    totalLots: 0,
    costedLots: 0,
    unpricedLots: 0,
  };

  for (const bucket of buckets.values()) {
    bucket.netMargin = bucket.costedOwnerRevenue - bucket.partyCost;
    bucket.marginPct =
      bucket.costedOwnerRevenue > 0
        ? Math.round((bucket.netMargin / bucket.costedOwnerRevenue) * 1000) / 10
        : null;
    rows.push(bucket);

    totals.ownerRevenue += bucket.ownerRevenue;
    totals.costedOwnerRevenue += bucket.costedOwnerRevenue;
    totals.partyCost += bucket.partyCost;
    totals.totalLots += bucket.totalLots;
    totals.costedLots += bucket.costedLots;
    totals.unpricedLots += bucket.unpricedLots;
  }

  totals.netMargin = totals.costedOwnerRevenue - totals.partyCost;
  totals.marginPct =
    totals.costedOwnerRevenue > 0
      ? Math.round((totals.netMargin / totals.costedOwnerRevenue) * 1000) / 10
      : null;

  return { rows, totals };
}
