import { loadPdfLibs } from './loadPdfLibs';

const COLORS = {
  ink: [15, 23, 42],
  slate: [51, 65, 85],
  muted: [100, 116, 139],
  border: [203, 213, 225],
  zebra: [248, 250, 252],
  emerald: [4, 120, 87],
  red: [185, 28, 28],
  white: [255, 255, 255],
};

function safeFileSegment(value, fallback = 'Party') {
  const cleaned = String(value || '')
    .trim()
    .replace(/[<>:"/\\|?*]+/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 40);
  return cleaned || fallback;
}

function fmtRs(amount) {
  const n = Math.round(Math.abs(Number(amount) || 0));
  return `Rs ${n.toLocaleString('en-US')}`;
}

function localTodayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Normalize Pakistani mobile numbers to WhatsApp international format (923xxxxxxxxx).
 * Safely handles dual/multi-number fields (e.g. "0300-1234567 / 0321-7654321") by
 * splitting on common separators and returning the first valid E.164 candidate (10-15 digits).
 */
export function normalizePkWhatsAppPhone(phone) {
  const segments = String(phone || '').split(/[/,;|\n]+/);
  for (const seg of segments) {
    let digits = String(seg || '').replace(/\D+/g, '');
    if (!digits) continue;
    if (digits.startsWith('0092')) {
      digits = digits.slice(2);
    } else if (digits.startsWith('03') && digits.length === 11) {
      digits = `92${digits.slice(1)}`;
    } else if (digits.startsWith('3') && digits.length === 10) {
      digits = `92${digits}`;
    } else if (digits.startsWith('0') && digits.length >= 10 && digits.length <= 12) {
      digits = `92${digits.slice(1)}`;
    }
    if (digits.length >= 10 && digits.length <= 15) {
      return digits;
    }
  }
  return '';
}

export function buildPartyStatementSummary({
  partyName = 'Party',
  partyPhone = '',
  periodLabel = 'All Time',
  businessTitle = 'Seam & Grace',
  perspective = 'admin',
  rows = [],
  totalWork = 0,
  totalPaid = 0,
  totalReceivedFromParty = 0,
  netBalance = 0,
  completedLotsCount = 0,
} = {}) {
  return {
    partyName: String(partyName || 'Party').trim(),
    partyPhone: String(partyPhone || '').trim(),
    periodLabel: String(periodLabel || 'All Time').trim(),
    businessTitle: String(businessTitle || 'Seam & Grace').trim(),
    perspective: perspective === 'party' ? 'party' : 'admin',
    generatedDate: localTodayIso(),
    rows: Array.isArray(rows) ? rows : [],
    totalWork: Math.round(Number(totalWork) || 0),
    totalPaid: Math.round(Number(totalPaid) || 0),
    totalReceivedFromParty: Math.round(Number(totalReceivedFromParty) || 0),
    netBalance: Math.round(Number(netBalance) || 0),
    completedLotsCount: Number(completedLotsCount) || 0,
  };
}

export function formatPartyStatementWhatsAppText(summary) {
  const s = summary || {};
  const isPartySelf = s.perspective === 'party';
  const lines = [
    `*${s.businessTitle || 'Seam & Grace'} — Party Khata Statement*`,
    `Party: *${s.partyName || 'Party'}*`,
    `Period: ${s.periodLabel || 'All Time'}`,
    `Date: ${s.generatedDate || localTodayIso()}`,
    `────────────────`,
    `Kul Kaam (Work): *${fmtRs(s.totalWork)}*`,
    `${isPartySelf ? 'Total Wasooli (Received)' : 'Total Paid (Adaigi)'}: *${fmtRs(s.totalPaid)}*`,
  ];

  if (Number(s.totalReceivedFromParty || 0) > 0) {
    lines.push(`${isPartySelf ? 'Wapasi (Paid to Biz)' : 'Wapasi / Received'}: *${fmtRs(s.totalReceivedFromParty)}*`);
  }

  const net = Math.round(Number(s.netBalance) || 0);
  if (net > 0) {
    lines.push(`*${isPartySelf ? 'Baqaya (Lena Hai)' : 'Baqaya (Dena Hai)'}: ${fmtRs(net)}*`);
  } else if (net < 0) {
    lines.push(`*Advance: ${fmtRs(net)}*`);
  } else {
    lines.push(`*Balance: Rs 0 (Settled)*`);
  }

  const recent = Array.isArray(s.rows) ? s.rows.slice(-8).reverse() : [];
  if (recent.length > 0) {
    lines.push(`────────────────`, `Recent Entries (${recent.length}):`);
    for (const r of recent) {
      const dt = r.dateLabel ? `${r.dateLabel} — ` : '';
      const label = r.details || r.title || '-';
      const parts = [];
      if (Number(r.credit || 0) > 0) parts.push(`+${fmtRs(r.credit)}`);
      if (Number(r.debit || 0) > 0) parts.push(`-${fmtRs(r.debit)}`);
      lines.push(`• ${dt}${label}${parts.length ? ` (${parts.join(' / ')})` : ''}`);
    }
  }

  lines.push(`────────────────`, `Shukriya — ${s.businessTitle || 'Seam & Grace'}`);
  return lines.join('\n');
}

export function openPartyStatementWhatsApp(summary, phone = '') {
  const text = formatPartyStatementWhatsAppText(summary);
  const norm = normalizePkWhatsAppPhone(phone || summary?.partyPhone || '');
  const base = norm ? `https://wa.me/${norm}` : 'https://wa.me/';
  const url = `${base}?text=${encodeURIComponent(text)}`;
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return url;
}

/**
 * Convert common Unicode typography (em/en dashes, middle dots, smart quotes) to printable ASCII
 * so jsPDF's built-in Helvetica font never prints mojibake characters.
 */
export function pdfSafeText(value) {
  return String(value ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00B7/g, ' | ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function downloadPartyStatementPdf(summary) {
  const { jsPDF, autoTable } = await loadPdfLibs();
  const s = buildPartyStatementSummary(summary);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentW = pageW - marginX * 2;
  let y = 14;

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...COLORS.ink);
  doc.text(pdfSafeText(s.businessTitle).toUpperCase(), marginX, y + 4);

  const badgeText = 'PARTY STATEMENT';
  doc.setFontSize(8);
  const badgeW = doc.getTextWidth(badgeText) + 8;
  doc.setFillColor(...COLORS.ink);
  doc.roundedRect(pageW - marginX - badgeW, y - 1, badgeW, 6.5, 1.2, 1.2, 'F');
  doc.setTextColor(...COLORS.white);
  doc.text(badgeText, pageW - marginX - badgeW / 2, y + 3.4, { align: 'center' });

  y += 10;
  doc.setDrawColor(...COLORS.ink);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, pageW - marginX, y);
  y += 6;

  // Party Info Strip
  doc.setFillColor(...COLORS.zebra);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, y, contentW, 15, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(...COLORS.muted);
  doc.text('PARTY NAME', marginX + 4, y + 4.8);
  doc.text('PERIOD & GENERATED', pageW - marginX - 4, y + 4.8, { align: 'right' });

  doc.setFontSize(11.5);
  doc.setTextColor(...COLORS.ink);
  const partyLabel = s.partyPhone
    ? `${pdfSafeText(s.partyName)} (${pdfSafeText(s.partyPhone)})`
    : pdfSafeText(s.partyName);
  doc.text(partyLabel, marginX + 4, y + 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...COLORS.slate);
  doc.text(`${pdfSafeText(s.periodLabel)}  |  ${pdfSafeText(s.generatedDate)}`, pageW - marginX - 4, y + 11, {
    align: 'right',
  });

  y += 20;

  // 4-Box Summary Strip
  const isPartySelf = s.perspective === 'party';
  const boxGap = 3;
  const boxW = (contentW - boxGap * 3) / 4;
  const boxH = 15;
  const netLabel =
    s.netBalance > 0
      ? isPartySelf
        ? 'BAQAYA (LENA HAI)'
        : 'BAQAYA (DUE)'
      : s.netBalance < 0
        ? 'ADVANCE'
        : 'SETTLED';
  const netColor = s.netBalance > 0 ? COLORS.red : COLORS.emerald;
  const summaryBoxes = [
    { label: 'KUL KAAM (WORK)', value: fmtRs(s.totalWork), color: COLORS.ink },
    { label: isPartySelf ? 'WASOOLI (RECEIVED)' : 'TOTAL PAID', value: fmtRs(s.totalPaid), color: COLORS.emerald },
    { label: netLabel, value: fmtRs(s.netBalance), color: netColor },
    {
      label: 'ENTRIES / LOTS',
      value: `${s.rows.length}${s.completedLotsCount ? ` (${s.completedLotsCount} done)` : ''}`,
      color: COLORS.slate,
    },
  ];

  summaryBoxes.forEach((b, idx) => {
    const bx = marginX + idx * (boxW + boxGap);
    doc.setFillColor(...COLORS.white);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(bx, y, boxW, boxH, 1.2, 1.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...COLORS.muted);
    doc.text(b.label, bx + 3, y + 5);
    doc.setFontSize(10);
    doc.setTextColor(...b.color);
    doc.text(b.value, bx + 3, y + 11.2);
  });

  y += boxH + 6;

  // Ledger Table (chronological oldest -> newest for running balance readability)
  const tableRows = s.rows.length
    ? s.rows.map((r) => [
        pdfSafeText(r.dateLabel || '-'),
        pdfSafeText(r.details || r.title || '-'),
        Number(r.credit || 0) > 0 ? fmtRs(r.credit) : '-',
        Number(r.debit || 0) > 0 ? fmtRs(r.debit) : '-',
        r.balanceAfter != null
          ? `${r.balanceAfter < 0 ? 'Adv ' : ''}${fmtRs(r.balanceAfter)}`
          : '-',
      ])
    : [[{ content: 'No transactions in this period.', colSpan: 5, styles: { halign: 'center' } }]];

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX, bottom: 14 },
    head: [['Date', 'Details', 'Kaam (+)', isPartySelf ? 'Wasooli (-)' : 'Paid (-)', 'Balance']],
    body: tableRows,
    theme: 'grid',
    styles: {
      fontSize: 8.5,
      cellPadding: 2.3,
      textColor: COLORS.ink,
      lineColor: COLORS.border,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: COLORS.ink,
      textColor: COLORS.white,
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    alternateRowStyles: {
      fillColor: COLORS.zebra,
    },
    columnStyles: {
      0: { cellWidth: 24 },
      2: { halign: 'right', cellWidth: 28 },
      3: { halign: 'right', cellWidth: 28 },
      4: { halign: 'right', cellWidth: 32, fontStyle: 'bold' },
    },
  });

  // Draw accurate "Page X of N" footers after all pages have been created
  const totalPages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLORS.muted);
    doc.text(
      `${pdfSafeText(s.businessTitle)} - Party Statement (${pdfSafeText(s.partyName)})`,
      marginX,
      pageH - 6
    );
    doc.text(`Page ${p} of ${totalPages}`, pageW - marginX, pageH - 6, {
      align: 'right',
    });
  }

  const fileName = `${safeFileSegment(s.partyName, 'Party')}_Statement_${s.generatedDate}.pdf`;
  doc.save(fileName);
  return fileName;
}
