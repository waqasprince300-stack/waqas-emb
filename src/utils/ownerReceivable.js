import { parseDateValue } from './dateFilters';
import { getBusinessBillAmount } from './partyBillPrivacy';
import { normalizedBusinessOwnerId } from './businessWorkspace';
import { ownerSettledAmountForLot } from './lotKeyHelpers';
import { isAutoOwnerLotSettlement, isOwnerPartyMatch } from './paymentDisplay';

export function tallyTimestampInfo(t) {
  if (!t) return { sortMs: 0, createdMs: 0 };
  const createdMs = parseDateValue(t.createdAt)?.getTime() || 0;
  const when = parseDateValue(t.date) || parseDateValue(t.createdAt);
  if (when && String(t.date || '').length === 10) {
    when.setHours(23, 59, 59, 999);
  }
  return {
    sortMs: when ? when.getTime() : createdMs,
    createdMs,
  };
}

export function parseTallyBaqayaAmount(t) {
  const note = String(t?.note || '').trim();
  if (!t || /^\[Checkpoint\]/i.test(note)) return null;
  const m = note.match(/Baqaya:\s*Rs\s*(-?[0-9,]+)/i);
  if (m) {
    const parsed = Number(m[1].replace(/,/g, ''));
    if (Number.isFinite(parsed)) return parsed;
  }
  if (t.ownerBillId && t.amount != null && Number.isFinite(Number(t.amount))) {
    return Number(t.amount);
  }
  if (Number(t.amount || 0) !== 0 && Number.isFinite(Number(t.amount))) {
    return Number(t.amount);
  }
  return null;
}

/**
 * Unified Owner Receivable calculation shared across Work Spaces & Owner Ledger Modal:
 * Receivable = Latest Anchor (newer of Finalized Bill vs Manual Tally)
 *            + Unbilled Billable ('received back') Lots (remaining unpaid)
 *            + Direct-Completed Unbilled Lots (completed without OwnerBill >= firstBill/anchor)
 *            - Fresh Unbilled Received Payments from Owner
 */
export function computeWorkspaceOwnerReceivable({
  bizId = '',
  bizName = '',
  isPrimary = false,
  primaryOwnerId = '',
  wsBills = [],
  wsDefaults = null,
  lots = [],
  payments = [],
}) {
  const cleanBiz = normalizedBusinessOwnerId(bizId);
  const belongsToBiz = (rawDocBizId) => {
    if (!cleanBiz) return true;
    const docBiz = normalizedBusinessOwnerId(rawDocBizId);
    return docBiz ? docBiz === cleanBiz : Boolean(isPrimary);
  };

  const tallyPayments = (payments || []).filter((p) => {
    const pBiz = normalizedBusinessOwnerId(p.businessOwnerId || p.ownerWorkspaceId);
    return p.type === 'Tally' && belongsToBiz(pBiz);
  });

  const sortedTallies = [...tallyPayments].sort((a, b) => {
    const ia = tallyTimestampInfo(a);
    const ib = tallyTimestampInfo(b);
    if (ib.sortMs !== ia.sortMs) return ib.sortMs - ia.sortMs;
    return ib.createdMs - ia.createdMs;
  });

  let latestTallyRecord = null;
  let latestTallyAmount = null;
  for (const t of sortedTallies) {
    const amt = parseTallyBaqayaAmount(t);
    if (amt != null) {
      latestTallyRecord = t;
      latestTallyAmount = amt;
      break;
    }
  }

  const finalizedBills = (wsBills || []).filter((b) => b.status !== 'draft');
  const sortedBills = [...finalizedBills].sort((a, b) => {
    const bookDiff = Number(b.bookNo || 1) - Number(a.bookNo || 1);
    if (bookDiff !== 0) return bookDiff;
    const billDiff = Number(b.billNo || 0) - Number(a.billNo || 0);
    if (billDiff !== 0) return billDiff;
    return (
      (parseDateValue(b.createdAt)?.getTime() || 0) -
      (parseDateValue(a.createdAt)?.getTime() || 0)
    );
  });
  const latestBill = sortedBills[0] || null;
  const billDateObj = latestBill ? parseDateValue(latestBill.date) : null;
  if (billDateObj && String(latestBill?.date || '').length === 10) {
    billDateObj.setHours(23, 59, 59, 999);
  }
  const latestBillSortMs = latestBill
    ? billDateObj?.getTime() || parseDateValue(latestBill.createdAt)?.getTime() || 0
    : 0;
  const latestBillCreatedMs = latestBill
    ? parseDateValue(latestBill.createdAt)?.getTime() || 0
    : 0;

  const tallyInfo = tallyTimestampInfo(latestTallyRecord);
  const isTallySameBill =
    latestBill &&
    latestTallyRecord &&
    String(latestTallyRecord.ownerBillId || '') === String(latestBill.id || latestBill._id || '');
  const useTallyAsAnchor =
    latestTallyAmount != null &&
    !isTallySameBill &&
    (!latestBill ||
      tallyInfo.sortMs > latestBillSortMs ||
      (tallyInfo.sortMs === latestBillSortMs && tallyInfo.createdMs > latestBillCreatedMs));

  const baseBaqaya = useTallyAsAnchor
    ? latestTallyAmount
    : latestBill
      ? Number(latestBill.grandTotalBaqaya || 0)
      : latestTallyAmount;

  const wsBillableLots = (lots || []).filter(
    (l) =>
      String(l.status || '').toLowerCase().trim() === 'received back' &&
      !l.ownerBillId &&
      !l.billedInBillNo &&
      belongsToBiz(l.businessOwnerId)
  );

  const unpaidBalanceForLot = (l) => {
    const expected = getBusinessBillAmount(l);
    const settled = ownerSettledAmountForLot(l, payments, primaryOwnerId || cleanBiz);
    return Math.max(0, expected - settled);
  };

  const unbilledLotsWork = wsBillableLots.reduce((s, l) => s + unpaidBalanceForLot(l), 0);

  if (baseBaqaya == null) {
    const wsIn = (payments || [])
      .filter(
        (p) =>
          p.type === 'Received' &&
          belongsToBiz(p.businessOwnerId || p.ownerWorkspaceId) &&
          isOwnerPartyMatch(p, { allowEmpty: true, ownerName: bizName })
      )
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    const wsPaid = (payments || [])
      .filter(
        (p) =>
          p.type === 'Paid' &&
          !isAutoOwnerLotSettlement(p) &&
          belongsToBiz(p.businessOwnerId || p.ownerWorkspaceId) &&
          isOwnerPartyMatch(p, { allowEmpty: false, ownerName: bizName })
      )
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    const wsSettled = (lots || [])
      .filter(
        (l) =>
          String(l.status || '').toLowerCase().trim() === 'completed' &&
          belongsToBiz(l.businessOwnerId)
      )
      .reduce((s, l) => s + Number(getBusinessBillAmount(l) || 0), 0);
    return {
      hasAnchor: false,
      anchorKind: null,
      anchorLabel: '',
      latestBill,
      latestTallyRecord,
      baseBaqaya: null,
      unbilledLotsCount: wsBillableLots.length,
      unbilledLotsWork,
      directCompletedUnbilledCount: 0,
      directCompletedUnbilledWork: 0,
      freshReceivedCount: 0,
      freshReceived: 0,
      receivable: Math.round(unbilledLotsWork - (wsIn - wsPaid - wsSettled)),
    };
  }

  const firstBillMs = (() => {
    const times = finalizedBills
      .map((b) => parseDateValue(b.createdAt || b.date)?.getTime() || 0)
      .filter((t) => Number.isFinite(t) && t > 0);
    return times.length > 0 ? Math.min(...times) : null;
  })();
  const anchorBoundaryMs = useTallyAsAnchor ? tallyInfo.sortMs : firstBillMs || 0;

  const directCompletedLots = (lots || []).filter((l) => {
    if (String(l.status || '').toLowerCase().trim() !== 'completed') return false;
    if (l.ownerBillId || l.billedInBillNo) return false;
    if (!belongsToBiz(l.businessOwnerId)) return false;
    if (!anchorBoundaryMs) return true;
    const doneMs =
      parseDateValue(
        l.completionApprovedAt || l.receivedBackDate || l.updatedAt || l.createdAt
      )?.getTime() || 0;
    return Number.isFinite(doneMs) && doneMs >= anchorBoundaryMs;
  });

  const directCompletedUnbilledWork = directCompletedLots.reduce(
    (s, l) => s + Number(getBusinessBillAmount(l) || 0),
    0
  );

  const settledPaymentIds = new Set(wsDefaults?.billedPaymentIds || []);
  (wsBills || []).forEach((b) => {
    if (b.status === 'draft') return;
    (b.paymentsReceived || []).forEach((pr) => {
      const pid = String(pr.paymentId || pr._id || pr.id || '').trim();
      if (pid) settledPaymentIds.add(pid);
    });
    (b.postBillSettlements || []).forEach((ps) => {
      const pid = String(ps.paymentId || '').trim();
      if (pid) settledPaymentIds.add(pid);
    });
  });

  const freshReceivedRows = (payments || []).filter((p) => {
    if (p.type !== 'Received') return false;
    if (!belongsToBiz(p.businessOwnerId || p.ownerWorkspaceId)) return false;
    if (!isOwnerPartyMatch(p, { allowEmpty: true, ownerName: bizName })) return false;
    const pid = String(p._id || p.id || '');
    if (settledPaymentIds.has(pid)) return false;
    if (p.billedInBillNo && p.billedInBillNo !== 'none') return false;
    if (p.isLegacySettled) return false;
    if (anchorBoundaryMs && !p.isBillManualCash && !p.ownerBillId) {
      const payMs = parseDateValue(p.createdAt || p.date)?.getTime() || 0;
      if (!Number.isFinite(payMs) || payMs <= 0 || payMs < anchorBoundaryMs) return false;
    }
    return true;
  });

  const freshReceived = freshReceivedRows.reduce((s, p) => s + Number(p.amount || 0), 0);

  return {
    hasAnchor: true,
    anchorKind: useTallyAsAnchor ? 'tally' : 'bill',
    anchorLabel: useTallyAsAnchor
      ? 'Khata Tally'
      : latestBill
        ? `Bill #${latestBill.billNo}`
        : 'Khata Tally',
    latestBill,
    latestTallyRecord,
    baseBaqaya,
    unbilledLotsCount: wsBillableLots.length,
    unbilledLotsWork,
    directCompletedUnbilledCount: directCompletedLots.length,
    directCompletedUnbilledWork,
    freshReceivedCount: freshReceivedRows.length,
    freshReceived,
    receivable: Math.round(
      baseBaqaya + unbilledLotsWork + directCompletedUnbilledWork - freshReceived
    ),
  };
}
