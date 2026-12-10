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

/** Build a workspace+rework-aware lookup key for linked lot duplicate guards in Payments. */
export function scopedLinkedLotKey(linkedLot, businessOwnerId = '') {
  const k = normalizeLotKey(linkedLot);
  if (!k) return '';
  const biz = String(businessOwnerId || '').trim();
  return biz ? `${biz}::${k}` : k;
}
