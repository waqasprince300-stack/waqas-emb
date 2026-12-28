export const STANDARD_BILL_ROWS = 15;
export const STANDARD_BILL_LOTS_LIMIT = 15;

let _ownerBillRowSeq = 0;
export const makeBillRowKey = (prefix) => `${prefix}_${Date.now()}_${++_ownerBillRowSeq}`;

export const localTodayISO = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export function isPreFirstBillHistoricalPayment(p, firstBillAnchorMs) {
  if (!firstBillAnchorMs || !p) return false;
  if (p.isBillManualCash || p.ownerBillId) return false;
  const payMs = new Date(p.createdAt || p.date || 0).getTime();
  return Number.isFinite(payMs) && payMs > 0 && payMs < firstBillAnchorMs;
}

export const formatShortWasooliNote = (note) => {
  if (!note) return '';
  const s = String(note).trim();
  if (s.toLowerCase().includes('bill revision adjustment')) return 'Adjustment';
  if (s.length > 20) return s.slice(0, 18) + '…';
  return s;
};

export const formatShortDateYY = (dateVal) => {
  if (!dateVal) return '—';
  const str = String(dateVal).trim();
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(str)) {
    const parts = str.split(/[/-]/);
    const day = parts[0].padStart(2, '0');
    const month = parts[1].padStart(2, '0');
    const yy = parts[2].slice(-2);
    return `${day}-${month}-${yy}`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    const parts = str.slice(0, 10).split('-');
    const yy = parts[0].slice(-2);
    return `${parts[2]}-${parts[1]}-${yy}`;
  }
  const d = new Date(dateVal);
  if (!isNaN(d.getTime())) {
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(-2);
    return `${day}-${month}-${yy}`;
  }
  return str;
};

export const toStandardDateIso = (dateVal) => {
  if (!dateVal) return '9999-99-99';
  const str = String(dateVal).trim();
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(str)) {
    const parts = str.split(/[/-]/);
    const day = parts[0].padStart(2, '0');
    const month = parts[1].padStart(2, '0');
    const year = parts[2];
    return `${year}-${month}-${day}`;
  }
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2}$/.test(str)) {
    const parts = str.split(/[/-]/);
    const day = parts[0].padStart(2, '0');
    const month = parts[1].padStart(2, '0');
    const year = `20${parts[2]}`;
    return `${year}-${month}-${day}`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const d = new Date(dateVal);
  if (!isNaN(d.getTime())) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return str;
};

export const getPaymentSortScore = (p, originalIdx = 0) => {
  if (!p) return 0;
  if (p.createdAt) {
    const t = new Date(p.createdAt).getTime();
    if (!Number.isNaN(t) && t > 0) return t;
  }
  const idStr = String(p.paymentId || p.id || p._id || '').trim();
  if (/^[0-9a-fA-F]{24}$/.test(idStr)) {
    return parseInt(idStr.slice(0, 8), 16) * 1000;
  }
  const noteMatch = String(p.note || '').trim().match(/^(\d+)(?:st|nd|rd|th)?\b/i);
  if (noteMatch) {
    return parseInt(noteMatch[1], 10);
  }
  return originalIdx;
};

export const formatBillLotNo = (l) => {
  if (!l) return '';
  let no = String(l.lotNo || l.lotNumber || '').trim();
  if (l.suitComponent === 'dupatta' && no && !no.endsWith('-D') && !no.endsWith('(D)')) {
    no = `${no}-D`;
  }
  return no;
};

export const isCombinedDupattaCandidate = (l) => {
  if (!l || l.suitComponent !== 'dupatta') return false;
  const amtVal = Number(l.businessBillAmount ?? l.billAmount ?? 0);
  if (l.ownerBillingChoice === 'combined') return true;
  if (l.ownerBillingChoice === 'separate') return false;
  return amtVal === 0;
};

export const isOwnerCashPaymentParty = (p, ownerNameLower = '') => {
  const partyLower = String(p?.party || '').trim().toLowerCase();
  if (partyLower === 'owner' || partyLower === '') return true;
  return Boolean(ownerNameLower && ownerNameLower !== 'owner' && partyLower === ownerNameLower);
};

export const resolveCandidateBillableAmount = (l) => {
  const raw = Number(l?.businessBillAmount ?? l?.billAmount ?? 0);
  const settled = Number(l?._ownerSettledAmount || 0);
  if (settled > 0) return Math.max(0, raw - settled);
  return raw;
};

export const fallbackCopyText = (str) => {
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  } catch (_) {
    // ignore clipboard error
  }
};
