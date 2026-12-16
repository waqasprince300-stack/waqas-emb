import { loadPdfLibs } from './loadPdfLibs';

const C = {
  ink: [15, 23, 42],
  slate: [51, 65, 85],
  muted: [100, 116, 139],
  border: [203, 213, 225],
  rowBorder: [226, 232, 240],
  zebra: [248, 250, 252],
  footBg: [241, 245, 249],
  emerald: [4, 120, 87],
  red: [185, 28, 28],
  white: [255, 255, 255],
};

function safeFileSegment(value, fallback = 'Bill') {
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

/**
 * Build a clean, lightweight vector PDF for an Owner Bill using jsPDF + autoTable.
 * Supports `pageSize`: `'a4'` (210x297mm) or `'a5'` (148x210mm mobile-friendly).
 */
export async function buildOwnerBillPdf(billData, options = {}) {
  const { jsPDF, autoTable } = await loadPdfLibs();
  const isA5 = options.pageSize === 'a5';
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: isA5 ? 'a5' : 'a4',
    compress: true,
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = isA5 ? 9 : 12;
  const contentW = pageW - marginX * 2;
  const header = billData.header || {};
  const businessName = String(header.businessName || 'EMBROIDERY WORKS').toUpperCase();
  const ownerPerson = String(header.ownerName || '').trim();
  const mobile = String(header.mobile || '').trim();
  const address = String(header.address || '').trim();
  const copyBadge = String(billData.copyBadge || 'ORIGINAL').toUpperCase();
  const lots = Array.isArray(billData.lots) ? billData.lots : [];
  const totalQty = lots.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);

  let y = isA5 ? 10 : 12;

  // 1. Top Left: Business Title & Contact
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 15 : 19);
  doc.setTextColor(...C.ink);
  doc.text(businessName, marginX, y + (isA5 ? 4 : 5));

  // Top Right: Invoice Badge + Book#/Bill# + Date
  const badgeText = `INVOICE - ${copyBadge}`;
  doc.setFontSize(isA5 ? 7.5 : 8.5);
  const badgePadX = isA5 ? 3 : 4;
  const badgeW = doc.getTextWidth(badgeText) + badgePadX * 2;
  const badgeH = isA5 ? 5.5 : 6.5;
  doc.setFillColor(...C.ink);
  doc.roundedRect(pageW - marginX - badgeW, y - 0.5, badgeW, badgeH, 1.2, 1.2, 'F');
  doc.setTextColor(...C.white);
  doc.text(badgeText, pageW - marginX - badgeW / 2, y + (isA5 ? 3.3 : 4), {
    align: 'center',
  });

  let leftY = y + (isA5 ? 9 : 11);
  doc.setTextColor(...C.slate);
  doc.setFontSize(isA5 ? 8.5 : 9.5);
  const propLine = [
    ownerPerson ? `Prop: ${ownerPerson}` : '',
    mobile ? `Mob: ${mobile}` : '',
  ]
    .filter(Boolean)
    .join('   ');
  if (propLine) {
    doc.setFont('helvetica', 'bold');
    doc.text(propLine, marginX, leftY);
    leftY += isA5 ? 4 : 4.5;
  }
  if (address) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isA5 ? 7.8 : 8.8);
    const addrLines = doc.splitTextToSize(`Address: ${address}`, contentW * 0.62);
    doc.text(addrLines, marginX, leftY);
    leftY += addrLines.length * (isA5 ? 3.5 : 4);
  }

  let rightY = y + badgeH + (isA5 ? 4.5 : 5.5);
  doc.setTextColor(...C.ink);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 8.8 : 10);
  doc.text(
    `Book# ${billData.bookNo || 1}  |  Bill# ${billData.billNo || 1}`,
    pageW - marginX,
    rightY,
    { align: 'right' }
  );
  rightY += isA5 ? 4 : 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...C.slate);
  doc.setFontSize(isA5 ? 8.2 : 9.2);
  doc.text(`Date: ${billData.billDateFormatted || ''}`, pageW - marginX, rightY, {
    align: 'right',
  });
  rightY += isA5 ? 3 : 3.5;

  y = Math.max(leftY, rightY) + 1.5;
  doc.setDrawColor(...C.ink);
  doc.setLineWidth(0.6);
  doc.line(marginX, y, pageW - marginX, y);
  y += isA5 ? 3.5 : 4.5;

  // 2. Bill To Strip
  const stripH = isA5 ? 12 : 14;
  doc.setFillColor(...C.zebra);
  doc.setDrawColor(...C.border);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, y, contentW, stripH, 1.5, 1.5, 'FD');
  doc.setFillColor(...C.ink);
  doc.rect(marginX, y, 1.3, stripH, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 6.5 : 7.2);
  doc.setTextColor(...C.muted);
  doc.text('BILL TO', marginX + 4, y + (isA5 ? 4.2 : 4.8));
  doc.text('LOTS / TOTAL SUITS', pageW - marginX - 3, y + (isA5 ? 4.2 : 4.8), {
    align: 'right',
  });

  doc.setFontSize(isA5 ? 10.5 : 12);
  doc.setTextColor(...C.ink);
  doc.text(String(billData.ownerName || '-'), marginX + 4, y + (isA5 ? 9.5 : 10.8));
  doc.setFontSize(isA5 ? 9 : 10);
  doc.text(
    `${lots.length} ${lots.length === 1 ? 'Lot' : 'Lots'} - ${totalQty.toLocaleString()} Suits`,
    pageW - marginX - 3,
    y + (isA5 ? 9.5 : 10.8),
    { align: 'right' }
  );

  y += stripH + (isA5 ? 3.5 : 4.5);

  // 3. Lots Table (Tight auto-fit padding when lots > 9 so standard bills stay 1 page)
  const dense = lots.length > 9;
  const cellPadV = isA5 ? (dense ? 1.5 : 2.1) : dense ? 2.1 : 2.8;
  const tableFont = isA5 ? (dense ? 8 : 8.8) : dense ? 8.8 : 9.8;

  const bodyRows =
    lots.length === 0
      ? [
          [
            {
              content: 'No lots added to this bill.',
              colSpan: 6,
              styles: { halign: 'center', fontStyle: 'italic', textColor: C.muted },
            },
          ],
        ]
      : lots.map((l, idx) => {
          const lotText = l.note
            ? `${l.lotNoDisplay || '-'} (${l.note})`
            : String(l.lotNoDisplay || '-');
          return [
            String(idx + 1),
            lotText,
            String(l.designNo || '-'),
            String(Number(l.quantity || 0)),
            String(Number(l.rate || 0)),
            fmtRs(l.amount || 0),
          ];
        });

  const colWidths = isA5
    ? {
        0: { cellWidth: 9, halign: 'center', fontStyle: 'normal', textColor: C.slate },
        1: { cellWidth: 'auto', fontStyle: 'bold' },
        2: { cellWidth: 24, fontStyle: 'bold' },
        3: { cellWidth: 14, halign: 'right', fontStyle: 'bold' },
        4: { cellWidth: 15, halign: 'right', fontStyle: 'bold' },
        5: { cellWidth: 28, halign: 'right', fontStyle: 'bold' },
      }
    : {
        0: { cellWidth: 12, halign: 'center', fontStyle: 'normal', textColor: C.slate },
        1: { cellWidth: 'auto', fontStyle: 'bold' },
        2: { cellWidth: 34, fontStyle: 'bold' },
        3: { cellWidth: 20, halign: 'right', fontStyle: 'bold' },
        4: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
        5: { cellWidth: 38, halign: 'right', fontStyle: 'bold' },
      };

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX, bottom: 10 },
    head: [['SR#', 'LOT#', 'DESIGN#', 'QTY', 'RATE', 'AMOUNT (RS)']],
    body: bodyRows,
    foot: [
      [
        {
          content: `TOTAL (${lots.length} ${lots.length === 1 ? 'LOT' : 'LOTS'}):`,
          colSpan: 3,
          styles: { halign: 'right', fontStyle: 'bold' },
        },
        {
          content: totalQty.toLocaleString(),
          styles: { halign: 'right', fontStyle: 'bold' },
        },
        { content: '' },
        {
          content: fmtRs(billData.currentBillTotal || 0),
          styles: { halign: 'right', fontStyle: 'bold' },
        },
      ],
    ],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: tableFont,
      textColor: C.ink,
      lineColor: C.rowBorder,
      lineWidth: 0.2,
      cellPadding: { top: cellPadV, bottom: cellPadV, left: 2.5, right: 2.5 },
      valign: 'middle',
    },
    headStyles: {
      fillColor: C.ink,
      textColor: C.white,
      fontStyle: 'bold',
      fontSize: isA5 ? 7.8 : 8.5,
      lineColor: C.ink,
      lineWidth: 0.25,
    },
    footStyles: {
      fillColor: C.footBg,
      textColor: C.ink,
      fontStyle: 'bold',
      fontSize: isA5 ? 8.6 : 9.6,
      lineColor: C.border,
      lineWidth: 0.25,
    },
    alternateRowStyles: {
      fillColor: C.zebra,
    },
    columnStyles: colWidths,
    didParseCell(data) {
      if (data.section === 'head') {
        if (data.column.index === 0) data.cell.styles.halign = 'center';
        else if (data.column.index >= 3) data.cell.styles.halign = 'right';
      }
    },
  });

  let afterTableY = (doc.lastAutoTable?.finalY || y + 25) + (isA5 ? 4.5 : 6);

  // 4. Summary Box + Notes
  const summaryRows = [
    { label: 'Current Work (Lots Total):', value: fmtRs(billData.currentBillTotal), bold: true, color: C.ink },
  ];
  if (Number(billData.prevBillTotal || 0) > 0) {
    summaryRows.push({
      label: `+ Previous Bill (${billData.prevBillNo || 'Prev'}):`,
      value: `+${fmtRs(billData.prevBillTotal)}`,
      color: C.slate,
    });
    summaryRows.push({
      label: '= Total Work:',
      value: fmtRs(billData.kulKaamTotal),
      bold: true,
      topRule: true,
      color: C.ink,
    });
  }
  const sabqa = Number(billData.sabqaBaqaya || 0);
  summaryRows.push({
    label: sabqa < 0 ? '- Advance Surplus:' : '+ Previous Balance:',
    value: `${sabqa < 0 ? '-' : '+'}${fmtRs(sabqa)}`,
    bold: true,
    color: sabqa < 0 ? C.emerald : C.slate,
  });
  const gross = Number(billData.grossTotal || 0);
  summaryRows.push({
    label: '= Gross Total:',
    value: `${gross < 0 ? '-' : ''}${fmtRs(gross)}`,
    bold: true,
    topRule: true,
    color: C.ink,
  });
  for (const entry of billData.groupedPayments || []) {
    const [dateKey, totalAmt, shortNote] = Array.isArray(entry)
      ? entry
      : [entry?.dateKey, entry?.amount, entry?.note];
    const cleanNote = String(shortNote || '').trim();
    const labelText = cleanNote
      ? `- Received (${dateKey} · ${cleanNote}):`
      : `- Received (${dateKey}):`;
    summaryRows.push({
      label: labelText,
      value: `-${fmtRs(totalAmt)}`,
      bold: true,
      color: C.emerald,
    });
  }
  if (Number(billData.totalKatoti || 0) > 0) {
    summaryRows.push({
      label: `- ${billData.katotiTitle || 'Deduction'}:`,
      value: `-${fmtRs(billData.totalKatoti)}`,
      bold: true,
      color: C.red,
    });
  }

  const postSettlements = (Array.isArray(billData.postBillSettlements) ? billData.postBillSettlements : [])
    .filter((s) => Number(s?.amount || 0) > 0);
  const hasPostBill = postSettlements.length > 0;
  if (hasPostBill) {
    const issuedNet =
      billData.issuedNetPayable != null
        ? Number(billData.issuedNetPayable)
        : Number(billData.grandTotalBaqaya || 0) + Number(billData.totalPostBillSettled || 0);
    summaryRows.push({
      label: '= Issued Bill Total:',
      value: `${issuedNet < 0 ? '-' : ''}${fmtRs(issuedNet)}`,
      bold: true,
      topRule: true,
      color: C.ink,
    });
    for (const ps of postSettlements) {
      const isClaim = String(ps?.kind || '').toLowerCase() === 'claim';
      const dateStr = ps?.date ? String(ps.date).slice(0, 10) : '';
      const cleanNote = String(ps?.note || '').trim();
      const detail = [dateStr, cleanNote].filter(Boolean).join(' · ');
      const prefix = isClaim ? '- Claim on Bill' : '- Cash on Bill';
      summaryRows.push({
        label: detail ? `${prefix} (${detail}):` : `${prefix}:`,
        value: `-${fmtRs(ps.amount)}`,
        bold: true,
        color: isClaim ? C.red : C.emerald,
      });
    }
  }

  const baqaya = Number(billData.grandTotalBaqaya || 0);
  const netLabel =
    baqaya < 0 ? '= NET ADVANCE' : hasPostBill ? '= CLOSING BALANCE' : '= NET PAYABLE';
  const netValOnly = fmtRs(baqaya);
  const netFullRight = billData.lakhCroreText
    ? `(${billData.lakhCroreText}) ${netValOnly}`
    : netValOnly;

  const boxW = isA5 ? Math.min(92, contentW * 0.68) : 96;
  const boxX = pageW - marginX - boxW;
  const notesW = Math.max(36, boxX - marginX - 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 8.2 : 9.4);
  const needsTwoLineNetBanner =
    Boolean(billData.lakhCroreText) &&
    doc.getTextWidth(netLabel) + doc.getTextWidth(netFullRight) + 10 > boxW;

  const rowH = isA5 ? 5 : 5.8;
  const bannerH = needsTwoLineNetBanner ? (isA5 ? 11.5 : 13) : isA5 ? 8.5 : 10;
  const boxH = summaryRows.length * rowH + 5 + bannerH;

  if (afterTableY + boxH > pageH - 8) {
    doc.addPage();
    afterTableY = isA5 ? 10 : 12;
  }

  // Left side: Note + Prepared By
  let leftFootY = afterTableY + 1;
  if (billData.notes && String(billData.notes).trim()) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isA5 ? 7.8 : 8.5);
    doc.setTextColor(...C.ink);
    doc.text('Note:', marginX, leftFootY + 2.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...C.slate);
    const noteLines = doc.splitTextToSize(String(billData.notes).trim(), notesW);
    doc.text(noteLines, marginX, leftFootY + (isA5 ? 6.2 : 7));
    leftFootY += noteLines.length * 3.8 + 7;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 8 : 8.8);
  doc.setTextColor(...C.ink);
  doc.text('Prepared By: __________________', marginX, leftFootY + 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isA5 ? 7.3 : 8);
  doc.setTextColor(...C.muted);
  doc.text('Thank you for your business!', marginX, leftFootY + (isA5 ? 8.5 : 9.5));

  // Right side: Framed Summary Box
  doc.setFillColor(...C.white);
  doc.setDrawColor(...C.border);
  doc.setLineWidth(0.35);
  doc.roundedRect(boxX, afterTableY, boxW, boxH, 1.5, 1.5, 'FD');

  let sy = afterTableY + 4.5;
  for (const r of summaryRows) {
    if (r.topRule) {
      doc.setDrawColor(...C.border);
      doc.setLineWidth(0.2);
      doc.line(boxX + 3, sy - 3.2, boxX + boxW - 3, sy - 3.2);
    }
    doc.setFont('helvetica', r.bold ? 'bold' : 'normal');
    doc.setFontSize(isA5 ? 7.8 : 8.8);
    doc.setTextColor(...(r.color || C.slate));
    const valW = doc.getTextWidth(r.value);
    const maxLblW = Math.max(20, boxW - valW - 10);
    let safeLabel = r.label;
    while (safeLabel.length > 8 && doc.getTextWidth(safeLabel) > maxLblW) {
      safeLabel = `${safeLabel.slice(0, -4)}...`;
    }
    doc.text(safeLabel, boxX + 3.5, sy);
    doc.text(r.value, boxX + boxW - 3.5, sy, { align: 'right' });
    sy += rowH;
  }

  // Bottom Net Payable Banner
  const bannerY = afterTableY + boxH - bannerH;
  doc.setFillColor(...C.ink);
  doc.roundedRect(boxX, bannerY, boxW, bannerH, 1.5, 1.5, 'F');
  doc.rect(boxX, bannerY, boxW, 2, 'F'); // square off top corners so it meets box cleanly
  doc.setTextColor(...C.white);
  doc.setFont('helvetica', 'bold');
  if (needsTwoLineNetBanner) {
    doc.setFontSize(isA5 ? 8.2 : 9.4);
    doc.text(netLabel, boxX + 3.5, bannerY + (isA5 ? 5 : 5.6));
    doc.text(netValOnly, boxX + boxW - 3.5, bannerY + (isA5 ? 5 : 5.6), { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isA5 ? 7 : 7.8);
    doc.text(`(${billData.lakhCroreText})`, boxX + boxW - 3.5, bannerY + (isA5 ? 9.2 : 10.5), {
      align: 'right',
    });
  } else {
    doc.setFontSize(isA5 ? 8.2 : 9.4);
    doc.text(netLabel, boxX + 3.5, bannerY + (isA5 ? 5.6 : 6.5));
    doc.text(netFullRight, boxX + boxW - 3.5, bannerY + (isA5 ? 5.6 : 6.5), { align: 'right' });
  }

  return doc;
}

export async function downloadOwnerBillPdf(billData, options = {}) {
  const doc = await buildOwnerBillPdf(billData, options);
  const biz = safeFileSegment(billData?.header?.businessName || 'Bill', 'Bill');
  const party = safeFileSegment(billData?.ownerName || 'Party', 'Party');
  const billNum = String(billData?.billNo || 1).trim();
  const sizeTag = options.pageSize === 'a5' ? '_Compact' : '';
  const filename = `${biz}_Bill_${billNum}_${party}${sizeTag}.pdf`;
  doc.save(filename);
  return filename;
}
