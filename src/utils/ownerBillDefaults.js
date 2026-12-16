import { normalizedBusinessOwnerId } from './businessWorkspace';

export function normalizeOwnerBillRow(bill) {
  if (!bill || typeof bill !== 'object') return bill;
  const rawId = bill.id ?? bill._id;
  const id = rawId != null && rawId !== '' ? String(rawId) : '';
  const biz = normalizedBusinessOwnerId(bill.businessOwnerId);
  return {
    ...bill,
    ...(id ? { id, _id: id } : {}),
    ...(biz ? { businessOwnerId: biz } : {}),
  };
}

export function billBelongsToWorkspace(bill, targetOwnerId, { isPrimary = false } = {}) {
  const target = normalizedBusinessOwnerId(targetOwnerId);
  if (!target) return true;
  const billBiz = normalizedBusinessOwnerId(bill?.businessOwnerId);
  return billBiz ? billBiz === target : Boolean(isPrimary);
}

export function sortOwnerBillsNewestFirst(bills = []) {
  return [...(Array.isArray(bills) ? bills : [])].sort((a, b) => {
    const bookDiff = Number(b?.bookNo || 1) - Number(a?.bookNo || 1);
    if (bookDiff !== 0) return bookDiff;
    const billDiff = Number(b?.billNo || 0) - Number(a?.billNo || 0);
    if (billDiff !== 0) return billDiff;
    return (Date.parse(b?.createdAt || '') || 0) - (Date.parse(a?.createdAt || '') || 0);
  });
}

/** Mirrors backend GET /ownerBills `nextDefaults` directly from live state (no stale sessionStorage). */
export function computeOwnerBillNextDefaults(wsBills = [], wsPayments = []) {
  const sorted = sortOwnerBillsNewestFirst(wsBills);
  const nextDefaults = {
    nextBookNo: 1,
    nextBillNo: 1,
    lastSabqaBaqaya: 0,
    lastBillDate: null,
    lastBillId: null,
    firstBillCreatedAt: null,
    billedPaymentIds: [],
  };

  const finalized = sorted.filter((b) => b?.status !== 'draft');
  const occupiedSerials = new Set(
    sorted.map((b) => `${Number(b?.bookNo || 1)}:${Number(b?.billNo || 1)}`)
  );

  if (finalized.length > 0) {
    const highest = finalized[0];
    let nextBook = Number(highest.bookNo || 1);
    let nextBill = Number(highest.billNo || 1);
    if (nextBill >= 100) {
      nextBook += 1;
      nextBill = 1;
    } else {
      nextBill += 1;
    }
    while (occupiedSerials.has(`${nextBook}:${nextBill}`)) {
      if (nextBill >= 100) {
        nextBook += 1;
        nextBill = 1;
      } else {
        nextBill += 1;
      }
    }
    nextDefaults.nextBookNo = nextBook;
    nextDefaults.nextBillNo = nextBill;
  } else if (occupiedSerials.size > 0) {
    let nextBook = 1;
    let nextBill = 1;
    while (occupiedSerials.has(`${nextBook}:${nextBill}`)) {
      if (nextBill >= 100) {
        nextBook += 1;
        nextBill = 1;
      } else {
        nextBill += 1;
      }
    }
    nextDefaults.nextBookNo = nextBook;
    nextDefaults.nextBillNo = nextBill;
  }

  if (finalized.length > 0) {
    const latest = finalized[0];
    const latestPostSettled = Number(latest.totalPostBillSettled || 0);
    const latestIssued =
      latest.issuedNetPayable != null
        ? Number(latest.issuedNetPayable)
        : Number(latest.grandTotalBaqaya || 0) + latestPostSettled;
    nextDefaults.lastSabqaBaqaya = Number(latest.grandTotalBaqaya || 0);
    nextDefaults.lastBillDate = latest.date || null;
    nextDefaults.lastBillId = String(latest.id || latest._id || '') || null;
    nextDefaults.lastBillMeta = {
      bookNo: Number(latest.bookNo || 1),
      billNo: Number(latest.billNo || 1),
      date: latest.date || null,
      issuedNetPayable: latestIssued,
      totalPostBillCash: Number(latest.totalPostBillCash || 0),
      totalPostBillClaims: Number(latest.totalPostBillClaims || 0),
      totalPostBillSettled: latestPostSettled,
      grandTotalBaqaya: Number(latest.grandTotalBaqaya || 0),
    };
    const anchorTimes = finalized
      .map((b) => new Date(b.createdAt || b.date || 0).getTime())
      .filter((t) => Number.isFinite(t) && t > 0);
    nextDefaults.firstBillCreatedAt = anchorTimes.length
      ? new Date(Math.min(...anchorTimes)).toISOString()
      : null;
  } else {
    nextDefaults.lastBillMeta = null;
  }

  const billedPaymentIds = new Set();
  for (const b of finalized) {
    for (const pr of b.paymentsReceived || []) {
      const pid = String(pr?.paymentId || pr?.id || pr?._id || '').trim();
      if (pid) billedPaymentIds.add(pid);
    }
    for (const ps of b.postBillSettlements || []) {
      const pid = String(ps?.paymentId || '').trim();
      if (pid) billedPaymentIds.add(pid);
    }
  }
  for (const p of wsPayments || []) {
    if (
      p?.isLegacySettled ||
      p?.billedInBillNo === 'legacy_settled' ||
      p?.billedInBillNo === 'historical'
    ) {
      const pid = String(p.id || p._id || '').trim();
      if (pid) billedPaymentIds.add(pid);
    }
  }
  nextDefaults.billedPaymentIds = Array.from(billedPaymentIds);
  return nextDefaults;
}
