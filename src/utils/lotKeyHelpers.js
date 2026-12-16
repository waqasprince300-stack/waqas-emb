/**
 * Normalize a lot reference key for case-insensitive comparison.
 * Used for matching payments to lots by lot number.
 */
export function normalizeLotKey(linkedLot) {
  return String(linkedLot || '')
    .trim()
    .toLowerCase();
}

/** Display-friendly lot reference from a lot object. */
export function lotDisplayRef(l) {
  return String(l?.lotNumber ?? l?.lotNo ?? '').trim();
}

/** Lot key extracted from a lot object (for matching against payments). */
export function lotKeyFromLot(l) {
  return String(l?.lotNumber ?? l?.lotNo ?? '').trim();
}

/** Payment-link string including `(Rework)` suffix when `l.isRework` is set. */
export function lotLinkValueFromLot(l) {
  const base = lotKeyFromLot(l);
  if (!base) return '';
  if (l?.isRework && !/\(rework\)\s*$/i.test(base)) {
    return `${base} (Rework)`;
  }
  return base;
}

/** Canonical lot key including `-d` for dupattas when stored without suffix. */
export function canonicalLotNoKey(rawLotNo, suitComponent = 'main') {
  let k = normalizeLotKey(
    String(rawLotNo || '')
      .replace(/\s*\(rework\)\s*/i, '')
      .replace(/(?:-d)?\s*\((?:dupatta|d)\)\s*/i, '-d')
  );
  if (!k) return '';
  if (
    String(suitComponent || 'main').toLowerCase() === 'dupatta' &&
    !k.endsWith('-d')
  ) {
    k = `${k}-d`;
  }
  return k;
}

/** Check whether a payment's linkedLot + workspace + rework + component matches a target lot cleanly. */
export function paymentMatchesLot(payment, lot, primaryOwnerId = '') {
  if (!payment?.linkedLot || !lot) return false;
  const rawLinked = String(payment.linkedLot || '').trim();
  const payIsDupattaHint =
    /\(\s*(?:dupatta|d)\s*\)|-d(?:\s*\(rework\))?\s*$/i.test(rawLinked);
  const payCanon = canonicalLotNoKey(
    rawLinked,
    payIsDupattaHint ? 'dupatta' : 'main'
  );
  if (!payCanon) return false;

  const lotRaw = normalizeLotKey(
    String(lotKeyFromLot(lot)).replace(/\s*\(rework\)\s*/i, '')
  );
  const lotCanon = canonicalLotNoKey(lotKeyFromLot(lot), lot.suitComponent);
  if (!lotRaw && !lotCanon) return false;

  if (payCanon !== lotRaw && payCanon !== lotCanon) return false;

  const payIsRework =
    /\(rework\)/i.test(rawLinked) || /rework/i.test(String(payment.note || ''));
  if (payIsRework !== Boolean(lot.isRework)) return false;

  const lotBiz = String(lot.businessOwnerId?._id ?? lot.businessOwnerId ?? '').trim();
  const payBiz = String(payment.businessOwnerId?._id ?? payment.businessOwnerId ?? '').trim();
  if (lotBiz && payBiz && lotBiz !== payBiz) return false;
  if (
    primaryOwnerId &&
    ((!lotBiz && payBiz && payBiz !== primaryOwnerId) ||
      (!payBiz && lotBiz && lotBiz !== primaryOwnerId))
  ) {
    return false;
  }
  return true;
}

/** Sum of `Paid -> Owner` settlements already linked to a lot inside its workspace. */
export function ownerSettledAmountForLot(lot, payments, primaryOwnerId = '') {
  if (!lot || !Array.isArray(payments)) return 0;
  return payments
    .filter(
      (p) =>
        p.type === 'Paid' &&
        String(p.party || '').trim().toLowerCase() === 'owner' &&
        paymentMatchesLot(p, lot, primaryOwnerId)
    )
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
}

/**
 * Build an O(1)-bucketed lookup `(lot, primaryOwnerIdOverride?) => number` over `payments`
 * that returns the exact same sum as `ownerSettledAmountForLot` without scanning all payments per lot.
 */
export function createOwnerSettledAmountLookup(payments, defaultPrimaryOwnerId = '') {
  const byCanon = new Map();
  if (Array.isArray(payments)) {
    for (const p of payments) {
      if (
        !p ||
        p.type !== 'Paid' ||
        String(p.party || '').trim().toLowerCase() !== 'owner' ||
        !p.linkedLot
      ) {
        continue;
      }
      const rawLinked = String(p.linkedLot || '').trim();
      const payIsDupattaHint =
        /\(\s*(?:dupatta|d)\s*\)|-d(?:\s*\(rework\))?\s*$/i.test(rawLinked);
      const payCanon = canonicalLotNoKey(
        rawLinked,
        payIsDupattaHint ? 'dupatta' : 'main'
      );
      if (!payCanon) continue;
      let bucket = byCanon.get(payCanon);
      if (!bucket) {
        bucket = [];
        byCanon.set(payCanon, bucket);
      }
      bucket.push(p);
    }
  }

  return (lot, primaryOwnerIdOverride = defaultPrimaryOwnerId) => {
    if (!lot || byCanon.size === 0) return 0;
    const rawLotKey = lotKeyFromLot(lot);
    const lotRaw = normalizeLotKey(String(rawLotKey).replace(/\s*\(rework\)\s*/i, ''));
    const lotCanon = canonicalLotNoKey(rawLotKey, lot.suitComponent);
    if (!lotRaw && !lotCanon) return 0;

    let sum = 0;
    const primaryBuckets = lotCanon ? byCanon.get(lotCanon) : null;
    if (primaryBuckets) {
      for (const p of primaryBuckets) {
        if (paymentMatchesLot(p, lot, primaryOwnerIdOverride)) {
          sum += Number(p.amount || 0);
        }
      }
    }
    if (lotRaw && lotRaw !== lotCanon) {
      const altBuckets = byCanon.get(lotRaw);
      if (altBuckets) {
        for (const p of altBuckets) {
          if (paymentMatchesLot(p, lot, primaryOwnerIdOverride)) {
            sum += Number(p.amount || 0);
          }
        }
      }
    }
    return sum;
  };
}

/** Build a workspace+rework-aware lookup key for linked lot duplicate guards in Payments. */
export function scopedLinkedLotKey(linkedLot, businessOwnerId = '') {
  const k = normalizeLotKey(linkedLot);
  if (!k) return '';
  const biz = String(businessOwnerId || '').trim();
  return biz ? `${biz}::${k}` : k;
}
