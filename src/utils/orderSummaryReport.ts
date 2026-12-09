/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from 'jspdf';
import { BranchId, BRANCHES, BranchInfo } from '../types/branchesAndRoles';
import { SalesOrder, SalesOrderStatus } from '../types/salesOrder';

export interface OrderSummaryFilterOptions {
  includeCancelled?: boolean;
  dateFrom?: string;
  dateTo?: string;
}

export interface StatusSummaryRow {
  status: SalesOrderStatus;
  label: string;
  orderCount: number;
  vatableSubtotal: number;
  vatAmount: number;
  totalAmount: number;
}

export interface ClientSummaryRow {
  clientCompany: string;
  orderCount: number;
  vatableSubtotal: number;
  vatAmount: number;
  totalAmount: number;
}

export interface BranchOrderSummaryReport {
  branchId: BranchId;
  branch: BranchInfo;
  generatedAt: string;
  filters: {
    includeCancelled: boolean;
    dateFrom: string;
    dateTo: string;
  };
  orderCount: number;
  cancelledCount: number;
  cancelledAmount: number;
  totalUnits: number;
  vatableSalesSubtotal: number;
  totalVat12: number;
  totalDiscounts: number;
  grossSalesTotal: number;
  averageOrderValue: number;
  estimatedWithholdingTax: number;
  statusBreakdown: StatusSummaryRow[];
  topClients: ClientSummaryRow[];
  orders: SalesOrder[];
}

function roundCentavos(amount: number): number {
  const safe = Number.isFinite(amount) ? amount : 0;
  return Math.round(safe * 100) / 100;
}

export function formatStatusDisplay(status: SalesOrderStatus): string {
  switch (status) {
    case 'pending_review':
      return 'Pending Review';
    case 'encoded':
      return 'Encoded in Ledger';
    case 'on_credit_hold':
      return 'On Credit Hold';
    case 'approved':
      return 'Approved';
    case 'queued_legacy':
      return 'Queued for Legacy ERP';
    case 'keyed_confirmed':
      return 'Legacy Keyed';
    case 'dispatched':
      return 'Dispatched';
    case 'delivered':
      return 'Delivered';
    case 'invoiced':
      return 'Invoiced & Billed';
    case 'fulfilled':
      return 'Fulfilled';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status;
  }
}

/**
 * Pure aggregator for branch-scoped sales totals and Philippine 12% VAT breakdown.
 * Defaults legacy/untagged orders without branchId to 'davao_main' consistently
 * with SalesOrderDetailDrawer and App branch defaults.
 */
export function buildBranchOrderSummary(
  salesOrders: SalesOrder[],
  branchId: BranchId,
  options: OrderSummaryFilterOptions = {}
): BranchOrderSummaryReport {
  const branch = BRANCHES[branchId] || BRANCHES.davao_main;
  const includeCancelled = Boolean(options.includeCancelled);
  const dateFrom = (options.dateFrom || '').trim();
  const dateTo = (options.dateTo || '').trim();

  const branchOrders = salesOrders.filter((order) => {
    const orderBranch: BranchId = order.branchId || 'davao_main';
    if (orderBranch !== branchId) return false;
    const orderDate = (order.orderDate || '').slice(0, 10);
    if (dateFrom && orderDate && orderDate < dateFrom) return false;
    if (dateTo && orderDate && orderDate > dateTo) return false;
    return true;
  });

  const cancelledOrders = branchOrders.filter((o) => o.status === 'cancelled');
  const includedOrders = (includeCancelled
    ? branchOrders
    : branchOrders.filter((o) => o.status !== 'cancelled')
  )
    .slice()
    .sort((a, b) => (b.orderDate || '').localeCompare(a.orderDate || ''));

  let vatableCents = 0;
  let vatCents = 0;
  let discountCents = 0;
  let grossCents = 0;
  let ewtCents = 0;
  let totalUnits = 0;

  const statusMap = new Map<
    SalesOrderStatus,
    { orderCount: number; vatableCents: number; vatCents: number; totalCents: number }
  >();
  const clientMap = new Map<
    string,
    { clientCompany: string; orderCount: number; vatableCents: number; vatCents: number; totalCents: number }
  >();

  for (const order of includedOrders) {
    const sub = Number.isFinite(order.subtotal) ? order.subtotal : 0;
    const vatRate = Number.isFinite(order.vatRate) ? order.vatRate : 0.12;
    const tax = Number.isFinite(order.taxAmount) ? order.taxAmount : roundCentavos(sub * vatRate);
    const disc = Number.isFinite(order.discountAmount) ? order.discountAmount : 0;
    const total = Number.isFinite(order.totalAmount)
      ? order.totalAmount
      : roundCentavos(sub + tax - disc);
    const ewt = Number.isFinite(order.withholdingTaxAmount) ? Number(order.withholdingTaxAmount) : 0;

    const subC = Math.round(sub * 100);
    const taxC = Math.round(tax * 100);
    const discC = Math.round(disc * 100);
    const totalC = Math.round(total * 100);
    const ewtC = Math.round(ewt * 100);

    vatableCents += subC;
    vatCents += taxC;
    discountCents += discC;
    grossCents += totalC;
    ewtCents += ewtC;

    for (const item of order.lineItems || []) {
      totalUnits += Number.isFinite(item.quantity) ? item.quantity : 0;
    }

    const stEntry = statusMap.get(order.status) || {
      orderCount: 0,
      vatableCents: 0,
      vatCents: 0,
      totalCents: 0,
    };
    stEntry.orderCount += 1;
    stEntry.vatableCents += subC;
    stEntry.vatCents += taxC;
    stEntry.totalCents += totalC;
    statusMap.set(order.status, stEntry);

    const companyKey = (order.clientCompany || order.clientName || 'Unnamed Client').trim();
    const clEntry = clientMap.get(companyKey) || {
      clientCompany: companyKey,
      orderCount: 0,
      vatableCents: 0,
      vatCents: 0,
      totalCents: 0,
    };
    clEntry.orderCount += 1;
    clEntry.vatableCents += subC;
    clEntry.vatCents += taxC;
    clEntry.totalCents += totalC;
    clientMap.set(companyKey, clEntry);
  }

  const cancelledAmount = roundCentavos(
    cancelledOrders.reduce((sum, o) => sum + (Number.isFinite(o.totalAmount) ? o.totalAmount : 0), 0)
  );
  const vatableSalesSubtotal = vatableCents / 100;
  const totalVat12 = vatCents / 100;
  const totalDiscounts = discountCents / 100;
  const grossSalesTotal = grossCents / 100;
  const estimatedWithholdingTax = ewtCents / 100;
  const averageOrderValue =
    includedOrders.length > 0 ? roundCentavos(grossSalesTotal / includedOrders.length) : 0;

  const statusBreakdown: StatusSummaryRow[] = Array.from(statusMap.entries())
    .map(([status, agg]) => ({
      status,
      label: formatStatusDisplay(status),
      orderCount: agg.orderCount,
      vatableSubtotal: agg.vatableCents / 100,
      vatAmount: agg.vatCents / 100,
      totalAmount: agg.totalCents / 100,
    }))
    .sort((a, b) => b.totalAmount - a.totalAmount);

  const topClients: ClientSummaryRow[] = Array.from(clientMap.values())
    .map((agg) => ({
      clientCompany: agg.clientCompany,
      orderCount: agg.orderCount,
      vatableSubtotal: agg.vatableCents / 100,
      vatAmount: agg.vatCents / 100,
      totalAmount: agg.totalCents / 100,
    }))
    .sort((a, b) => b.totalAmount - a.totalAmount);

  return {
    branchId,
    branch,
    generatedAt: new Date().toISOString(),
    filters: {
      includeCancelled,
      dateFrom,
      dateTo,
    },
    orderCount: includedOrders.length,
    cancelledCount: cancelledOrders.length,
    cancelledAmount,
    totalUnits,
    vatableSalesSubtotal,
    totalVat12,
    totalDiscounts,
    grossSalesTotal,
    averageOrderValue,
    estimatedWithholdingTax,
    statusBreakdown,
    topClients,
    orders: includedOrders,
  };
}

function formatPdfPhp(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `PHP ${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatUiPhp(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₱${safe.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function sanitizeAsciiPdfText(value: string): string {
  return String(value || '')
    .replace(/₱/g, 'PHP ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function truncateText(text: string, maxLen: number): string {
  const clean = sanitizeAsciiPdfText(text).trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 3))}...`;
}

/**
 * Builds an offline-ready multi-page A4/Letter PDF document containing
 * the Prime Choice Marketing Corporation branch Order Summary & VAT Report.
 */
export function createOrderSummaryPdfDocument(
  summary: BranchOrderSummaryReport,
  preparedBy = 'ERP Authorized User'
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 612 pt
  const pageHeight = doc.internal.pageSize.getHeight(); // 792 pt
  const margin = 38;
  const contentWidth = pageWidth - margin * 2;
  let y = 40;

  const ensureSpace = (neededPt: number) => {
    if (y + neededPt > pageHeight - 46) {
      doc.addPage();
      y = 42;
    }
  };

  // Header Banner
  doc.setFillColor(15, 23, 42); // slate-900
  doc.roundedRect(margin, y, contentWidth, 74, 6, 6, 'F');

  doc.setTextColor(147, 197, 253); // blue-300
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('PRIME CHOICE MARKETING CORPORATION', margin + 14, y + 18);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text('ORDER SUMMARY & VAT REPORT', margin + 14, y + 36);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225); // slate-300
  doc.text(
    sanitizeAsciiPdfText(
      `${summary.branch.name} (${summary.branch.code}) - Warehouse ${summary.branch.warehouseCode}`
    ),
    margin + 14,
    y + 52
  );
  doc.text(
    sanitizeAsciiPdfText(`${summary.branch.streetAddress}, ${summary.branch.city}`),
    margin + 14,
    y + 64
  );

  // Right metadata block in banner
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  const periodLabel =
    summary.filters.dateFrom || summary.filters.dateTo
      ? `${summary.filters.dateFrom || 'Start'} to ${summary.filters.dateTo || 'Present'}`
      : 'All Recorded Dates';
  doc.text(`Period: ${sanitizeAsciiPdfText(periodLabel)}`, pageWidth - margin - 14, y + 26, {
    align: 'right',
  });
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Generated: ${sanitizeAsciiPdfText(new Date(summary.generatedAt).toLocaleString('en-US'))}`,
    pageWidth - margin - 14,
    y + 42,
    { align: 'right' }
  );
  doc.text(`Prepared by: ${truncateText(preparedBy, 32)}`, pageWidth - margin - 14, y + 56, {
    align: 'right',
  });

  y += 90;

  // KPI Summary Boxes (4 columns)
  const cardGap = 10;
  const cardWidth = (contentWidth - cardGap * 3) / 4;
  const cards = [
    {
      label: 'ACTIVE BRANCH ORDERS',
      value: `${summary.orderCount}`,
      sub: `${summary.totalUnits.toLocaleString('en-US')} total units`,
    },
    {
      label: 'VATABLE SALES (NET)',
      value: formatPdfPhp(summary.vatableSalesSubtotal),
      sub: 'Tax-exclusive base',
    },
    {
      label: '12% PHILIPPINE VAT',
      value: formatPdfPhp(summary.totalVat12),
      sub: 'Output VAT total',
    },
    {
      label: 'GROSS TOTAL SALES',
      value: formatPdfPhp(summary.grossSalesTotal),
      sub: `Avg: ${formatPdfPhp(summary.averageOrderValue)}`,
    },
  ];

  cards.forEach((card, idx) => {
    const cx = margin + idx * (cardWidth + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(cx, y, cardWidth, 54, 4, 4, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, cx + 8, y + 14);

    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(card.value, cx + 8, y + 32);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(card.sub, cx + 8, y + 45);
  });

  y += 70;

  // Philippine VAT & Tax Reconciliation Panel
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, 94, 4, 4, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('PHILIPPINE VAT & TAX AGGREGATION RECONCILIATION', margin + 12, y + 16);

  const taxRows: Array<[string, string, boolean?]> = [
    ['VATable Sales Subtotal (Net of 12% VAT)', formatPdfPhp(summary.vatableSalesSubtotal)],
    ['Plus: 12% Philippine Value-Added Tax (Output VAT)', formatPdfPhp(summary.totalVat12)],
    ['Less: Approved Commercial Discounts', `-${formatPdfPhp(summary.totalDiscounts)}`],
    ['Total Gross Sales (VAT-Inclusive Invoice Amount)', formatPdfPhp(summary.grossSalesTotal), true],
  ];

  let ty = y + 32;
  taxRows.forEach(([label, val, bold]) => {
    if (bold) {
      doc.setDrawColor(148, 163, 184);
      doc.line(margin + 12, ty - 7, pageWidth - margin - 12, ty - 7);
    }
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 10 : 8.5);
    doc.setTextColor(bold ? 15 : 51, bold ? 23 : 65, bold ? 42 : 85);
    doc.text(label, margin + 12, ty);
    doc.text(val, pageWidth - margin - 12, ty, { align: 'right' });
    ty += 16;
  });

  if (summary.estimatedWithholdingTax > 0 || summary.cancelledCount > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    const footnoteParts: string[] = [];
    if (summary.estimatedWithholdingTax > 0) {
      footnoteParts.push(`Recorded BIR 2307 EWT: ${formatPdfPhp(summary.estimatedWithholdingTax)}`);
    }
    if (summary.cancelledCount > 0) {
      footnoteParts.push(
        `${summary.cancelledCount} cancelled order(s) (${formatPdfPhp(summary.cancelledAmount)}) ${
          summary.filters.includeCancelled ? 'included' : 'excluded'
        }`
      );
    }
    doc.text(footnoteParts.join('  |  '), margin + 12, y + 90);
  }

  y += 110;

  // Status Breakdown Table
  if (summary.statusBreakdown.length > 0) {
    ensureSpace(80);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('BREAKDOWN BY ORDER STATUS', margin, y);
    y += 10;

    doc.setFillColor(226, 232, 240);
    doc.rect(margin, y, contentWidth, 18, 'F');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    doc.text('Status', margin + 8, y + 12);
    doc.text('Orders', margin + 210, y + 12, { align: 'right' });
    doc.text('VATable Subtotal', margin + 335, y + 12, { align: 'right' });
    doc.text('12% VAT', margin + 430, y + 12, { align: 'right' });
    doc.text('Total Amount', pageWidth - margin - 8, y + 12, { align: 'right' });
    y += 18;

    summary.statusBreakdown.forEach((row) => {
      ensureSpace(18);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      doc.text(truncateText(row.label, 34), margin + 8, y + 12);
      doc.text(String(row.orderCount), margin + 210, y + 12, { align: 'right' });
      doc.text(formatPdfPhp(row.vatableSubtotal), margin + 335, y + 12, { align: 'right' });
      doc.text(formatPdfPhp(row.vatAmount), margin + 430, y + 12, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(formatPdfPhp(row.totalAmount), pageWidth - margin - 8, y + 12, { align: 'right' });
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + 17, pageWidth - margin, y + 17);
      y += 18;
    });

    y += 16;
  }

  // Orders Schedule Table
  ensureSpace(64);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`BRANCH SALES ORDERS SCHEDULE (${summary.orders.length})`, margin, y);
  y += 10;

  const drawScheduleHeader = () => {
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, contentWidth, 20, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    doc.text('Order #', margin + 6, y + 13);
    doc.text('Date', margin + 96, y + 13);
    doc.text('Client Account', margin + 154, y + 13);
    doc.text('VATable', margin + 356, y + 13, { align: 'right' });
    doc.text('12% VAT', margin + 436, y + 13, { align: 'right' });
    doc.text('Total', pageWidth - margin - 6, y + 13, { align: 'right' });
    y += 20;
  };

  drawScheduleHeader();

  if (summary.orders.length === 0) {
    doc.setFillColor(248, 250, 252);
    doc.rect(margin, y, contentWidth, 28, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No sales orders recorded for this branch and filter criteria.', margin + 10, y + 18);
    y += 34;
  } else {
    summary.orders.forEach((order, index) => {
      if (y + 20 > pageHeight - 48) {
        doc.addPage();
        y = 42;
        drawScheduleHeader();
      }
      if (index % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentWidth, 18, 'F');
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      doc.text(truncateText(order.orderNumber, 18), margin + 6, y + 12);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(51, 65, 85);
      doc.text(truncateText(order.orderDate || '-', 12), margin + 96, y + 12);
      doc.text(truncateText(order.clientCompany || order.clientName, 26), margin + 154, y + 12);
      doc.text(formatPdfPhp(order.subtotal), margin + 356, y + 12, { align: 'right' });
      doc.text(formatPdfPhp(order.taxAmount), margin + 436, y + 12, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(formatPdfPhp(order.totalAmount), pageWidth - margin - 6, y + 12, {
        align: 'right',
      });
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + 18, pageWidth - margin, y + 18);
      y += 18;
    });

    // Totals row
    ensureSpace(24);
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentWidth, 20, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text('BRANCH REPORT TOTALS', margin + 6, y + 13);
    doc.text(formatPdfPhp(summary.vatableSalesSubtotal), margin + 356, y + 13, { align: 'right' });
    doc.text(formatPdfPhp(summary.totalVat12), margin + 436, y + 13, { align: 'right' });
    doc.text(formatPdfPhp(summary.grossSalesTotal), pageWidth - margin - 6, y + 13, {
      align: 'right',
    });
    y += 24;
  }

  // Page Footers across all pages
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      sanitizeAsciiPdfText(
        `Prime Choice Marketing Corp · ${summary.branch.warehouseCode} · BIR 12% VAT Summary`
      ),
      margin,
      pageHeight - 24
    );
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 24, {
      align: 'right',
    });
  }

  return doc;
}

/**
 * Generates and downloads a real binary PDF file for the branch Order Summary Report.
 */
export function downloadOrderSummaryPdf(
  summary: BranchOrderSummaryReport,
  preparedBy?: string
): string {
  const doc = createOrderSummaryPdfDocument(summary, preparedBy);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = `PrimeChoice-Order-Summary-${summary.branch.warehouseCode}-${dateStamp}.pdf`;
  doc.save(fileName);
  return fileName;
}

function escapeHtml(value: string | number | undefined | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Builds standalone printable HTML for physical printing / browser Print-to-PDF.
 */
export function generateOrderSummaryPrintHtml(
  summary: BranchOrderSummaryReport,
  preparedBy = 'ERP Authorized User'
): string {
  const periodLabel =
    summary.filters.dateFrom || summary.filters.dateTo
      ? `${summary.filters.dateFrom || 'Beginning'} to ${summary.filters.dateTo || 'Present'}`
      : 'All Recorded Dates';

  const statusRowsHtml = summary.statusBreakdown
    .map(
      (row) => `
      <tr>
        <td>${escapeHtml(row.label)}</td>
        <td class="num">${row.orderCount}</td>
        <td class="num">${formatUiPhp(row.vatableSubtotal)}</td>
        <td class="num">${formatUiPhp(row.vatAmount)}</td>
        <td class="num bold">${formatUiPhp(row.totalAmount)}</td>
      </tr>`
    )
    .join('');

  const orderRowsHtml = summary.orders
    .map(
      (o) => `
      <tr>
        <td class="mono bold">${escapeHtml(o.orderNumber)}</td>
        <td>${escapeHtml(o.orderDate)}</td>
        <td>${escapeHtml(o.clientCompany || o.clientName)}</td>
        <td>${escapeHtml(formatStatusDisplay(o.status))}</td>
        <td class="num">${formatUiPhp(o.subtotal)}</td>
        <td class="num">${formatUiPhp(o.taxAmount)}</td>
        <td class="num bold">${formatUiPhp(o.totalAmount)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Order Summary Report — ${escapeHtml(summary.branch.warehouseCode)}</title>
  <style>
    @page { size: letter portrait; margin: 12mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; font-size: 10.5px; line-height: 1.45; }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 14px; }
    .kicker { font-size: 9px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #1d4ed8; }
    h1 { font-size: 18px; font-weight: 800; margin-top: 2px; }
    .sub { font-size: 10px; color: #475569; margin-top: 2px; }
    .meta { text-align: right; font-size: 10px; color: #334155; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 14px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
    .kpi-label { font-size: 8.5px; font-weight: 700; color: #64748b; text-transform: uppercase; }
    .kpi-val { font-size: 13.5px; font-weight: 800; margin-top: 3px; font-family: ui-monospace, monospace; }
    .vat-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px; background: #f8fafc; margin-bottom: 14px; }
    .section-title { font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #475569; margin: 12px 0 6px; }
    table { width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1; margin-bottom: 12px; }
    th { background: #f1f5f9; text-align: left; padding: 6px 8px; font-size: 9px; text-transform: uppercase; color: #334155; border-bottom: 1.5px solid #94a3b8; }
    td { padding: 6px 8px; border-bottom: 1px solid #e2e8f0; }
    .num { text-align: right; font-family: ui-monospace, monospace; white-space: nowrap; }
    .mono { font-family: ui-monospace, monospace; }
    .bold { font-weight: 700; }
    tfoot td { background: #f1f5f9; font-weight: 800; border-top: 1.5px solid #0f172a; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="kicker">Prime Choice Marketing Corporation</div>
      <h1>Branch Order Summary &amp; VAT Report</h1>
      <div class="sub">${escapeHtml(summary.branch.name)} (${escapeHtml(summary.branch.code)}) · Warehouse ${escapeHtml(summary.branch.warehouseCode)}</div>
      <div class="sub">${escapeHtml(summary.branch.streetAddress)}, ${escapeHtml(summary.branch.city)}</div>
    </div>
    <div class="meta">
      <div><strong>Period:</strong> ${escapeHtml(periodLabel)}</div>
      <div><strong>Generated:</strong> ${escapeHtml(new Date(summary.generatedAt).toLocaleString('en-PH'))}</div>
      <div><strong>Prepared by:</strong> ${escapeHtml(preparedBy)}</div>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="kpi-label">Active Orders</div><div class="kpi-val">${summary.orderCount}</div></div>
    <div class="kpi"><div class="kpi-label">VATable Sales (Net)</div><div class="kpi-val">${formatUiPhp(summary.vatableSalesSubtotal)}</div></div>
    <div class="kpi"><div class="kpi-label">12% Philippine VAT</div><div class="kpi-val">${formatUiPhp(summary.totalVat12)}</div></div>
    <div class="kpi"><div class="kpi-label">Gross Total Sales</div><div class="kpi-val">${formatUiPhp(summary.grossSalesTotal)}</div></div>
  </div>

  <div class="section-title">Philippine VAT Computation Summary</div>
  <div class="vat-box">
    <table>
      <tbody>
        <tr><td>VATable Sales Subtotal (Net of VAT)</td><td class="num">${formatUiPhp(summary.vatableSalesSubtotal)}</td></tr>
        <tr><td>12% Philippine Output VAT</td><td class="num">${formatUiPhp(summary.totalVat12)}</td></tr>
        <tr><td>Less: Approved Discounts</td><td class="num">-${formatUiPhp(summary.totalDiscounts)}</td></tr>
      </tbody>
      <tfoot>
        <tr><td>TOTAL BRANCH SALES (VAT-INCLUSIVE)</td><td class="num">${formatUiPhp(summary.grossSalesTotal)}</td></tr>
      </tfoot>
    </table>
  </div>

  ${
    summary.statusBreakdown.length > 0
      ? `<div class="section-title">Breakdown by Order Status</div>
         <table>
           <thead><tr><th>Status</th><th class="num">Orders</th><th class="num">VATable Subtotal</th><th class="num">12% VAT</th><th class="num">Total</th></tr></thead>
           <tbody>${statusRowsHtml}</tbody>
         </table>`
      : ''
  }

  <div class="section-title">Branch Sales Orders Schedule (${summary.orders.length})</div>
  <table>
    <thead>
      <tr>
        <th>Order No.</th><th>Date</th><th>Client Account</th><th>Status</th>
        <th class="num">VATable</th><th class="num">12% VAT</th><th class="num">Total (₱)</th>
      </tr>
    </thead>
    <tbody>
      ${orderRowsHtml || '<tr><td colspan="7">No orders recorded for this branch and filter range.</td></tr>'}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="4">TOTAL (${summary.orderCount} ORDERS)</td>
        <td class="num">${formatUiPhp(summary.vatableSalesSubtotal)}</td>
        <td class="num">${formatUiPhp(summary.totalVat12)}</td>
        <td class="num">${formatUiPhp(summary.grossSalesTotal)}</td>
      </tr>
    </tfoot>
  </table>
</body>
</html>`;
}

export function printOrderSummaryReport(
  summary: BranchOrderSummaryReport,
  preparedBy?: string
): void {
  const html = generateOrderSummaryPrintHtml(summary, preparedBy);
  try {
    let iframe = document.getElementById('order-summary-print-iframe') as HTMLIFrameElement | null;
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.id = 'order-summary-print-iframe';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.style.opacity = '0';
      iframe.style.pointerEvents = 'none';
      iframe.setAttribute('aria-hidden', 'true');
      document.body.appendChild(iframe);
    }

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(() => {
        try {
          iframe?.contentWindow?.focus();
          iframe?.contentWindow?.print();
        } catch {
          window.print();
        }
      }, 250);
      return;
    }
  } catch {
    // Fallback below
  }
  window.print();
}
