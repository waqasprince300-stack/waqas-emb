/**
 * Safe Excel-compatible CSV export helpers (UTF-8 BOM + RFC-4180 quoting + formula neutralization).
 */

function todayStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function safeFileSegment(value, fallback = 'export') {
  const cleaned = String(value || '')
    .trim()
    .replace(/[<>:"/\\|?*]+/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 48);
  return cleaned || fallback;
}

function formatCsvLotNo(l) {
  const raw = String(l?.lotNo || l?.lotNumber || '').trim();
  if (!raw) return '';
  if (l?.suitComponent === 'dupatta' && !/-d$/i.test(raw) && !/\(d\)$/i.test(raw)) {
    return `${raw}-D`;
  }
  return raw;
}

/**
 * Neutralize Excel formula injection for untrusted strings while keeping pure finite numbers numeric.
 */
export function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    s = `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCsvString(headers = [], rows = []) {
  const lines = [];
  if (Array.isArray(headers) && headers.length > 0) {
    lines.push(headers.map((h) => escapeCsvCell(h)).join(','));
  }
  for (const row of Array.isArray(rows) ? rows : []) {
    lines.push((Array.isArray(row) ? row : []).map((cell) => escapeCsvCell(cell)).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadCsvFile(filename, headers, rows) {
  const csv = buildCsvString(headers, rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export function exportWorkspaceLotsCsv(lots = [], { getPartyName, workspaceLabel = 'All_Workspaces' } = {}) {
  const headers = [
    'Lot No',
    'Design No',
    'Type',
    'Fabric',
    'Colors',
    'Pieces',
    'Party',
    'Status',
    'Allot Date',
    'Dispatch Date',
    'Received Back Date',
    'Bill Amount (Rs)',
    'Billed In Bill#',
    'Description',
  ];
  const rows = lots.map((l) => [
    formatCsvLotNo(l),
    l.designNo || '',
    l.suitComponent === 'dupatta' ? 'Dupatta' : l.isRework ? 'Rework' : 'Main',
    l.itemType || l.fabric || l.customFabric || '',
    Number(l.colors || l.colorCount || 0) || '',
    Number(l.suitQuantity || l.pieces || l.quantity || 0) || 0,
    getPartyName ? getPartyName(l.partyId) || l.partyName || '' : l.partyName || '',
    l.status || '',
    l.allotDate ? String(l.allotDate).slice(0, 10) : '',
    l.dispatchDate ? String(l.dispatchDate).slice(0, 10) : '',
    l.receivedBackDate ? String(l.receivedBackDate).slice(0, 10) : '',
    Number(l.billAmount || 0),
    l.billedInBillNo || '',
    l.description || l.itemDescription || '',
  ]);
  return downloadCsvFile(
    `Lots_${safeFileSegment(workspaceLabel)}_${todayStamp()}.csv`,
    headers,
    rows
  );
}

export function exportPartyLedgerCsv(
  lots = [],
  {
    getPartyName,
    getBillFn,
    getStatusFn,
    getAllotDateFn,
    getCompleteDateFn,
    includeWorkspace = false,
    getWorkspaceFn,
    workspaceLabel = 'Ledger',
    isParty = false,
  } = {}
) {
  const headers = [
    'Lot No',
    'Design No',
    'Type',
    'Fabric',
    'Pieces',
    ...(isParty ? [] : ['Party']),
    ...(includeWorkspace ? [isParty ? 'Business' : 'Workspace'] : []),
    'Status',
    'Allot / Dispatch Date',
    'Complete Date',
    'Bill Amount (Rs)',
    'Description',
  ];
  const rows = lots.map((l) => {
    const billVal = getBillFn ? getBillFn(l) : Number(l.billAmount || 0);
    const statusVal = getStatusFn ? getStatusFn(l) : l.status || '';
    const allotRaw = getAllotDateFn
      ? getAllotDateFn(l)
      : isParty
        ? l.dispatchDate
        : l.allotDate;
    const completeRaw = getCompleteDateFn ? getCompleteDateFn(l) : l.receivedBackDate;
    return [
      formatCsvLotNo(l),
      l.designNo || '',
      l.suitComponent === 'dupatta' ? 'Dupatta' : l.isRework ? 'Rework' : 'Main',
      l.itemType || l.fabric || l.customFabric || '',
      Number(l.suitQuantity || l.pieces || l.quantity || 0) || 0,
      ...(isParty
        ? []
        : [getPartyName ? getPartyName(l.partyId) || l.partyName || '' : l.partyName || '']),
      ...(includeWorkspace ? [getWorkspaceFn ? getWorkspaceFn(l) || '' : ''] : []),
      statusVal,
      allotRaw ? String(allotRaw).slice(0, 10) : '',
      completeRaw ? String(completeRaw).slice(0, 10) : '',
      billVal == null ? '' : Number(billVal),
      l.description || l.itemDescription || '',
    ];
  });
  return downloadCsvFile(
    `PartyLedger_${safeFileSegment(workspaceLabel)}_${todayStamp()}.csv`,
    headers,
    rows
  );
}

export function exportPaymentsCsv(
  rows = [],
  {
    isParty = false,
    workspaceLabel = 'Payments',
    getTypeLabelFn,
    getPartyLabelFn,
    getWorkspaceLabelFn,
    getDesignFn,
  } = {}
) {
  const headers = isParty
    ? ['Date', 'Type', 'Linked Lot', 'Design No', 'Note', 'Amount (Rs)', 'Balance (Rs)']
    : ['Date', 'Type', 'Party / Source', 'Workspace', 'Linked Lot', 'Billed In Bill#', 'Note', 'Amount (Rs)'];
  const data = rows.map((p) =>
    isParty
      ? [
          p.date ? String(p.date).slice(0, 10) : '',
          p._synthetic || p.type === 'Bill'
            ? 'Kaam Bill'
            : p.type === 'Received'
              ? 'Wapasi (Returned)'
              : 'Received (Wasooli)',
          p.linkedLot || '',
          getDesignFn ? getDesignFn(p) || '' : p.linkedDesignNo || '',
          p.note || '',
          Number(p.amount || 0),
          p.runningBalance == null ? '' : Number(p.runningBalance),
        ]
      : [
          p.date ? String(p.date).slice(0, 10) : '',
          getTypeLabelFn ? getTypeLabelFn(p) : p.type || '',
          getPartyLabelFn ? getPartyLabelFn(p) : p.party || '',
          getWorkspaceLabelFn ? getWorkspaceLabelFn(p) || '' : '',
          p.linkedLot || '',
          p.billedInBillNo || '',
          p.note || '',
          Number(p.amount || 0),
        ]
  );
  return downloadCsvFile(
    `Payments_${safeFileSegment(workspaceLabel)}_${todayStamp()}.csv`,
    headers,
    data
  );
}

export function exportOwnerBillsCsv(bills = [], ownerName = 'Owner') {
  const headers = [
    'Book #',
    'Bill #',
    'Date',
    'Lots Count',
    'Current Work (Rs)',
    'Sabqa Baqaya (Rs)',
    'Payments Received (Rs)',
    'Deductions (Rs)',
    'Issued Net Payable (Rs)',
    'Post-Bill Settled (Rs)',
    'Closing Baqaya (Rs)',
    'Status',
    'Notes',
  ];
  const rows = bills.map((b) => [
    Number(b.bookNo || 1),
    Number(b.billNo || 0),
    b.date ? String(b.date).slice(0, 10) : '',
    Array.isArray(b.lots) ? b.lots.length : 0,
    Number(b.currentBillTotal || 0),
    Number(b.sabqaBaqaya || 0),
    Number(b.totalPaymentsReceived || 0),
    Number(b.totalDeductions || 0),
    Number(b.issuedNetPayable ?? Number(b.grandTotalBaqaya || 0) + Number(b.totalPostBillSettled || 0)),
    Number(b.totalPostBillSettled || 0),
    Number(b.grandTotalBaqaya || 0),
    b.status || 'finalized',
    b.notes || '',
  ]);
  return downloadCsvFile(
    `OwnerBills_${safeFileSegment(ownerName)}_${todayStamp()}.csv`,
    headers,
    rows
  );
}

export function exportProfitMarginCsv(marginReport, workspaceLabel = 'All_Workspaces') {
  const headers = [
    'Month',
    'Total Lots',
    'Costed Lots',
    'Unpriced Lots',
    'All Owner Bill (Rs)',
    'Costed Owner Bill (Rs)',
    'Party Cost (Rs)',
    'Net Margin (Rs)',
    'Margin %',
  ];
  const rows = (marginReport?.rows || []).map((r) => [
    r.label,
    r.totalLots,
    r.costedLots,
    r.unpricedLots,
    r.ownerRevenue,
    r.costedOwnerRevenue,
    r.partyCost,
    r.netMargin,
    r.marginPct == null ? '' : r.marginPct,
  ]);
  if (marginReport?.totals) {
    const t = marginReport.totals;
    rows.push([
      'TOTAL',
      t.totalLots,
      t.costedLots,
      t.unpricedLots,
      t.ownerRevenue,
      t.costedOwnerRevenue,
      t.partyCost,
      t.netMargin,
      t.marginPct == null ? '' : t.marginPct,
    ]);
  }
  return downloadCsvFile(
    `ProfitMargin_${safeFileSegment(workspaceLabel)}_${todayStamp()}.csv`,
    headers,
    rows
  );
}
