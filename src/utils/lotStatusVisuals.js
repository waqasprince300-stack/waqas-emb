import { parseDateValue } from './dateFilters';

/** Days after dispatch when a lot still with the party is flagged as overdue. */
export const DISPATCH_OVERDUE_DAYS = 7;

/**
 * Map an admin raw lot status ("dispatched", "received back", ...) or a Party Ledger
 * display status ("In Progress", "Pending review", ...) to one visual tone.
 */
export function lotStatusTone(status) {
  const s = String(status || '').trim().toLowerCase();
  switch (s) {
    case 'pending':
      return 'pending';
    case 'dispatched':
    case 'in progress':
      return 'dispatched';
    case 'pending approval':
    case 'pending review':
      return 'review';
    case 'rejected':
      return 'rejected';
    case 'received back':
    case 'billable':
      return 'billable';
    case 'completed':
    case 'complete':
      return 'completed';
    default:
      return 'pending';
  }
}

/** Short admin label for status chips / pills. */
export function adminStatusShortLabel(status) {
  const s = String(status || '').trim().toLowerCase();
  switch (s) {
    case 'pending':
      return 'Pending';
    case 'dispatched':
      return 'Dispatched';
    case 'pending approval':
      return 'Approval';
    case 'rejected':
      return 'Rejected';
    case 'received back':
      return 'Billable';
    case 'completed':
      return 'Completed';
    default:
      return s ? s.charAt(0).toUpperCase() + s.slice(1) : '—';
  }
}

const daysBetween = (fromDate) => {
  const d = parseDateValue(fromDate);
  if (!d) return null;
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const days = Math.floor((today - start) / 86_400_000);
  return Number.isFinite(days) && days >= 0 ? days : null;
};

/**
 * How long a dispatched lot has been with the party.
 * Returns null when the lot is not currently with the party or has no dispatch date.
 */
export function dispatchAgeInfo(lot, { withPartyStatus = null, overdueDays = DISPATCH_OVERDUE_DAYS } = {}) {
  if (!lot) return null;
  const tone = lotStatusTone(withPartyStatus || lot.status);
  if (tone !== 'dispatched') return null;
  const days = daysBetween(lot.dispatchedAt || lot.dispatchDate);
  if (days == null) return null;
  return { days, overdue: days >= overdueDays };
}

/** Human Roman-Urdu label for dispatch age ("Aaj", "1 din se", "5 din se"). */
export function dispatchAgeLabel(days) {
  if (days == null) return '';
  if (days === 0) return 'Aaj dispatch';
  return `${days} din se`;
}

/** Pending lot that has no party assigned yet (admin needs to pick one before dispatch). */
export function isPendingWithoutParty(lot) {
  if (!lot) return false;
  const s = String(lot.status || '').trim().toLowerCase();
  return s === 'pending' && !String(lot.partyId || '').trim();
}

/** Main / Dupatta kind for 3-piece suits (null for plain single lots). */
export function lotKind(lot) {
  if (!lot) return null;
  if (lot.suitComponent === 'dupatta') return 'dupatta';
  if (lot.suitType === '3-piece' || lot.linkedLotId) return 'main';
  return null;
}

/**
 * Keep each 3-piece pair together: when both the main lot and its dupatta are in the list,
 * the dupatta is placed right after its main lot (pair sits where its first member sorted).
 */
export function pairLinkedLots(list) {
  if (!Array.isArray(list) || list.length < 2) return list;
  const byId = new Map();
  for (const l of list) {
    if (l?.id != null) byId.set(String(l.id), l);
  }
  const placed = new Set();
  const out = [];
  const push = (l) => {
    const id = String(l?.id ?? '');
    if (!id || placed.has(id)) return;
    placed.add(id);
    out.push(l);
  };

  for (const l of list) {
    const id = String(l?.id ?? '');
    if (placed.has(id)) continue;
    const partnerId = l?.linkedLotId ? String(l.linkedLotId) : '';
    const partner = partnerId ? byId.get(partnerId) : null;
    if (!partner || placed.has(partnerId)) {
      push(l);
      continue;
    }
    if (l.suitComponent === 'dupatta') {
      push(partner);
      push(l);
    } else {
      push(l);
      push(partner);
    }
  }
  return out;
}

/** True when the item at `index` is a dupatta displayed directly under its main lot. */
export function isPairedWithPrevious(list, index) {
  if (!Array.isArray(list) || index <= 0) return false;
  const cur = list[index];
  const prev = list[index - 1];
  return Boolean(
    cur &&
      prev &&
      cur.suitComponent === 'dupatta' &&
      cur.linkedLotId &&
      String(cur.linkedLotId) === String(prev.id)
  );
}
