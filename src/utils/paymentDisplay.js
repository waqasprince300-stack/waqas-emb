import {
  businessOwnerRegistryMap,
  normalizedBusinessOwnerId,
  ownerDisplayNameFromRow,
} from './businessWorkspace';

/** Admin bookkeeping: Paid → Owner = bill settlement against a workspace. */
export function isOwnerBillSettlement(payment) {
  return (
    String(payment?.type || '').trim() === 'Paid' &&
    String(payment?.party || '')
      .toLowerCase()
      .trim() === 'owner'
  );
}

export function isOwnerParty(payment) {
  return (
    String(payment?.party || '')
      .toLowerCase()
      .trim() === 'owner'
  );
}

/**
 * Check whether a payment's `party` belongs to a business owner (capital / settlement),
 * matching 'owner', optionally blank '', active workspace `ownerName`, or any name in `ownerNamesSet`.
 */
export function isOwnerPartyMatch(
  payment,
  { allowEmpty = false, ownerName = '', ownerNamesSet = null } = {}
) {
  const partyLower = String(payment?.party || '')
    .toLowerCase()
    .trim();
  if (partyLower === 'owner') return true;
  if (allowEmpty && partyLower === '') return true;
  const single = String(ownerName || '')
    .toLowerCase()
    .trim();
  if (single && single !== 'owner' && single !== 'all workspaces' && partyLower === single) {
    return true;
  }
  if (ownerNamesSet && ownerNamesSet.has(partyLower)) return true;
  return false;
}

/** True for auto-generated Paid -> Owner lot settlement ledger entries (covered by lots themselves). */
export function isAutoOwnerLotSettlement(payment) {
  if (!payment || payment.type !== 'Paid') return false;
  if (payment.ownerBillId) return true;
  if (payment.billedInBillNo && payment.billedInBillNo !== 'none') return true;
  const note = String(payment.note || '').trim();
  if (note.includes('billed to owner')) return true;
  return /^(Billable lot settled|Defective lot settled|Lot completed|Rework lot settled|Rework lot completed)/i.test(
    note
  );
}

/** True when deleting/modifying payment financials is blocked because it belongs to a finalized OwnerBill. */
export function isPaymentLockedToOwnerBill(payment) {
  if (!payment || payment._synthetic) return false;
  if (payment.isLegacySettled) return false;
  if (payment.ownerBillId || payment.isBillManualCash) return true;
  const billNo = payment.billedInBillNo;
  if (
    billNo != null &&
    billNo !== '' &&
    billNo !== 'none' &&
    billNo !== 'legacy_settled' &&
    billNo !== 'historical'
  ) {
    return true;
  }
  return false;
}

/**
 * Admin-facing type label.
 * Owner bill settlements show as "Bill" (not "Paid").
 */
export function adminPaymentTypeLabel(payment) {
  if (isOwnerBillSettlement(payment)) return 'Bill';
  return String(payment?.type || '').trim() || '—';
}

/**
 * Party / From column: for Owner rows, show the billed workspace name.
 */
export function adminPaymentPartyLabel(payment, businessOwners) {
  if (!isOwnerParty(payment)) {
    return String(payment?.party || '').trim() || '—';
  }
  const bid = normalizedBusinessOwnerId(payment?.businessOwnerId?._id ?? payment?.businessOwnerId);
  if (bid) {
    const nm = businessOwnerRegistryMap(businessOwners).get(bid);
    if (nm) return nm;
  }
  // Populated object on the payment itself
  if (payment?.businessOwnerId != null && typeof payment.businessOwnerId === 'object') {
    const embedded = ownerDisplayNameFromRow(payment.businessOwnerId);
    if (embedded) return embedded;
  }
  return 'Owner';
}
