/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BRANCHES } from '../types/branchesAndRoles';
import { SalesOrder } from '../types/salesOrder';
import { numberToWordsPHP } from './checkStorage';

function escapeHtml(value: string | number | undefined | null): string {
  const str = String(value ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPhpCurrency(amount: number): string {
  return `₱${(Number.isFinite(amount) ? amount : 0).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatStatusLabel(status: SalesOrder['status']): string {
  switch (status) {
    case 'encoded':
      return 'ENCODED IN LEDGER';
    case 'invoiced':
      return 'INVOICED & BILLED';
    case 'fulfilled':
      return 'DELIVERY FULFILLED';
    case 'cancelled':
      return 'CANCELLED';
    case 'pending_review':
    default:
      return 'PENDING REVIEW';
  }
}

export interface PrintSalesOrderOptions {
  intakeMailbox?: string;
}

/**
 * Generates a standalone print-ready commercial Sales Order slip HTML document
 * for Prime Choice Marketing Corporation.
 */
export function generateSalesOrderPrintHtml(
  order: SalesOrder,
  options: PrintSalesOrderOptions = {}
): string {
  const branch = BRANCHES[order.branchId || 'davao_main'] || BRANCHES.davao_main;
  const amountInWords = numberToWordsPHP(order.totalAmount);
  const totalQuantity = order.lineItems.reduce((sum, item) => sum + (item.quantity || 0), 0);
  const intakeMailbox = options.intakeMailbox?.trim() || 'Connected Google Mail Intake';
  const encodedTimestamp = new Date(order.encodedAt || order.createdAt || Date.now()).toLocaleString(
    'en-PH'
  );

  const lineItemRows = order.lineItems
    .map(
      (item, index) => `
      <tr>
        <td class="col-num">${index + 1}</td>
        <td class="col-code">${escapeHtml(item.itemCode)}</td>
        <td class="col-desc">
          <div class="item-title">${escapeHtml(item.description)}</div>
          <div class="item-meta">Unit: ${escapeHtml(item.uom.toUpperCase())}</div>
        </td>
        <td class="col-qty">${item.quantity.toLocaleString('en-PH')} ${escapeHtml(item.uom)}</td>
        <td class="col-money">${formatPhpCurrency(item.unitPrice)}</td>
        <td class="col-money total-cell">${formatPhpCurrency(item.lineTotal)}</td>
      </tr>`
    )
    .join('');

  const discountRow =
    order.discountAmount > 0
      ? `
      <tr class="discount-row">
        <td>Less: Approved Discount</td>
        <td class="text-right">-${formatPhpCurrency(order.discountAmount)}</td>
      </tr>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Sales Order ${escapeHtml(order.orderNumber)} — Prime Choice Marketing Corporation</title>
  <style>
    @page {
      size: letter portrait;
      margin: 12mm;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 11px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      width: 100%;
      max-width: 780px;
      margin: 0 auto;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 14px;
      border-bottom: 2px solid #0f172a;
    }
    .brand-kicker {
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #1d4ed8;
      margin-bottom: 4px;
    }
    .brand-name {
      font-size: 19px;
      font-weight: 800;
      letter-spacing: -0.02em;
      color: #0f172a;
    }
    .brand-sub {
      font-size: 10px;
      color: #475569;
      margin-top: 2px;
    }
    .doc-meta {
      text-align: right;
      min-width: 210px;
    }
    .doc-label {
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: #64748b;
    }
    .doc-number {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 17px;
      font-weight: 800;
      color: #0f172a;
      margin-top: 2px;
    }
    .doc-status {
      display: inline-block;
      margin-top: 4px;
      padding: 2px 8px;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: #1e293b;
      background: #f8fafc;
    }
    .meta-line {
      font-size: 10px;
      color: #334155;
      margin-top: 3px;
    }
    .grid-two {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-top: 14px;
    }
    .panel {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 12px;
      background: #f8fafc;
      break-inside: avoid;
    }
    .panel-title {
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #475569;
      margin-bottom: 6px;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 4px;
    }
    .client-name {
      font-size: 12.5px;
      font-weight: 700;
      color: #0f172a;
    }
    .field-row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      margin-top: 4px;
      font-size: 10.5px;
    }
    .field-label {
      color: #64748b;
      flex-shrink: 0;
    }
    .field-value {
      color: #0f172a;
      font-weight: 600;
      text-align: right;
    }
    .section-title {
      margin-top: 16px;
      margin-bottom: 6px;
      display: flex;
      justify-content: space-between;
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #475569;
    }
    table.items {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #cbd5e1;
    }
    table.items thead th {
      background: #f1f5f9;
      border-bottom: 1.5px solid #94a3b8;
      padding: 7px 8px;
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #334155;
      text-align: left;
    }
    table.items tbody td {
      padding: 7px 8px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
    }
    table.items tbody tr:last-child td {
      border-bottom: none;
    }
    .col-num {
      width: 30px;
      text-align: center !important;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #64748b;
    }
    .col-code {
      width: 112px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-weight: 600;
      color: #1e293b;
    }
    .item-title {
      font-weight: 600;
      color: #0f172a;
    }
    .item-meta {
      font-size: 9.5px;
      color: #64748b;
      margin-top: 1px;
    }
    .col-qty {
      width: 86px;
      text-align: right !important;
      font-weight: 600;
      white-space: nowrap;
    }
    .col-money {
      width: 105px;
      text-align: right !important;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .total-cell {
      font-weight: 700;
      color: #0f172a;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: 1.25fr 0.9fr;
      gap: 14px;
      margin-top: 14px;
      align-items: start;
      break-inside: avoid;
    }
    .notes-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 12px;
      background: #ffffff;
    }
    .notes-text {
      font-size: 10.5px;
      color: #334155;
      margin-top: 4px;
      min-height: 28px;
    }
    .words-box {
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px dashed #cbd5e1;
      font-size: 10px;
      color: #334155;
    }
    .totals-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 12px;
      background: #f8fafc;
    }
    table.totals {
      width: 100%;
      border-collapse: collapse;
    }
    table.totals td {
      padding: 3px 0;
      font-size: 10.5px;
      color: #334155;
    }
    table.totals td.text-right {
      text-align: right;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-variant-numeric: tabular-nums;
      font-weight: 600;
    }
    table.totals tr.discount-row td {
      color: #047857;
    }
    table.totals tr.grand-total td {
      padding-top: 8px;
      border-top: 1.5px solid #0f172a;
      font-size: 13px;
      font-weight: 800;
      color: #0f172a;
    }
    .signatures {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 18px;
      margin-top: 26px;
      padding-top: 12px;
      border-top: 1px solid #cbd5e1;
      break-inside: avoid;
    }
    .sig-block {
      text-align: center;
    }
    .sig-line {
      height: 36px;
      border-bottom: 1px solid #475569;
      margin-bottom: 5px;
    }
    .sig-role {
      font-size: 10px;
      font-weight: 700;
      color: #0f172a;
    }
    .sig-sub {
      font-size: 9px;
      color: #64748b;
    }
    .footer-note {
      margin-top: 18px;
      padding-top: 8px;
      border-top: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      font-size: 8.5px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="brand-kicker">Official Commercial Sales Order</div>
        <div class="brand-name">PRIME CHOICE MARKETING CORPORATION</div>
        <div class="brand-sub">${escapeHtml(branch.name)} (${escapeHtml(branch.code)}) · Warehouse ${escapeHtml(branch.warehouseCode)}</div>
        <div class="brand-sub">${escapeHtml(branch.streetAddress)}, ${escapeHtml(branch.city)} · Tel: ${escapeHtml(branch.phone)}</div>
        <div class="brand-sub">Order Intake Mailbox: <strong>${escapeHtml(intakeMailbox)}</strong></div>
      </div>

      <div class="doc-meta">
        <div class="doc-label">Order Control No.</div>
        <div class="doc-number">${escapeHtml(order.orderNumber)}</div>
        <div class="doc-status">${formatStatusLabel(order.status)}</div>
        ${
          order.clientPoNumber
            ? `<div class="meta-line">Client PO #: <strong>${escapeHtml(order.clientPoNumber)}</strong></div>`
            : ''
        }
        <div class="meta-line">Order Date: <strong>${escapeHtml(order.orderDate)}</strong></div>
      </div>
    </div>

    <div class="grid-two">
      <div class="panel">
        <div class="panel-title">Sold To / Client Account</div>
        <div class="client-name">${escapeHtml(order.clientCompany)}</div>
        <div class="meta-line">Attention: <strong>${escapeHtml(order.clientName)}</strong></div>
        <div class="meta-line">Email: ${escapeHtml(order.clientEmail)}</div>
        <div class="meta-line">Phone: ${escapeHtml(order.clientPhone || 'Not specified')}</div>
      </div>

      <div class="panel">
        <div class="panel-title">Delivery &amp; Commercial Terms</div>
        <div style="font-weight: 600; color: #0f172a;">
          ${escapeHtml(order.deliveryAddress)}${order.city ? `, ${escapeHtml(order.city)}` : ''}${order.stateOrProvince ? `, ${escapeHtml(order.stateOrProvince)}` : ''}${order.postalCode ? ` ${escapeHtml(order.postalCode)}` : ''}
        </div>
        <div class="field-row" style="margin-top: 8px;">
          <span class="field-label">Requested Delivery:</span>
          <span class="field-value">${escapeHtml(order.requestedDeliveryDate || 'Standard Dispatch')}</span>
        </div>
        <div class="field-row">
          <span class="field-label">Payment Terms:</span>
          <span class="field-value">${escapeHtml(order.paymentTerms)}</span>
        </div>
      </div>
    </div>

    <div class="section-title">
      <span>Ordered Line Items &amp; Specifications</span>
      <span>${order.lineItems.length} Line(s) · ${totalQuantity.toLocaleString('en-PH')} Total Units</span>
    </div>

    <table class="items">
      <thead>
        <tr>
          <th class="col-num">#</th>
          <th class="col-code">Item Code</th>
          <th>Item Description</th>
          <th class="col-qty">Quantity</th>
          <th class="col-money">Unit Price</th>
          <th class="col-money">Line Total</th>
        </tr>
      </thead>
      <tbody>
        ${lineItemRows}
      </tbody>
    </table>

    <div class="summary-grid">
      <div class="notes-box">
        <div class="panel-title">Special Instructions &amp; Encoding Audit</div>
        <div class="notes-text">${escapeHtml(order.notes || 'No special shipping or billing remarks recorded.')}</div>
        <div class="words-box">
          <strong>Amount in Words:</strong> ${escapeHtml(amountInWords)}
        </div>
      </div>

      <div class="totals-box">
        <div class="panel-title">Philippine VAT &amp; Settlement Summary</div>
        <table class="totals">
          <tr>
            <td>VATable Sales (Subtotal)</td>
            <td class="text-right">${formatPhpCurrency(order.subtotal)}</td>
          </tr>
          <tr>
            <td>12% Philippine VAT</td>
            <td class="text-right">${formatPhpCurrency(order.taxAmount)}</td>
          </tr>
          ${discountRow}
          <tr class="grand-total">
            <td>TOTAL DUE (PHP)</td>
            <td class="text-right">${formatPhpCurrency(order.totalAmount)}</td>
          </tr>
        </table>
      </div>
    </div>

    <div class="signatures">
      <div class="sig-block">
        <div class="sig-line"></div>
        <div class="sig-role">Prepared &amp; Encoded By</div>
        <div class="sig-sub">Sales Order Desk · ${escapeHtml(branch.code)}</div>
      </div>
      <div class="sig-block">
        <div class="sig-line"></div>
        <div class="sig-role">Checked &amp; Released By</div>
        <div class="sig-sub">Warehouse ${escapeHtml(branch.warehouseCode)}</div>
      </div>
      <div class="sig-block">
        <div class="sig-line"></div>
        <div class="sig-role">Client Conforme / Received By</div>
        <div class="sig-sub">${escapeHtml(order.clientCompany)}</div>
      </div>
    </div>

    <div class="footer-note">
      <span>System Record ID: ${escapeHtml(order.id)}</span>
      <span>Encoded: ${escapeHtml(encodedTimestamp)}</span>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Prints an individual sales order cleanly using a hidden isolated iframe.
 * Falls back to window.print() if iframe printing is blocked.
 */
export function printSalesOrderSlip(
  order: SalesOrder,
  options: PrintSalesOrderOptions = {}
): void {
  const html = generateSalesOrderPrintHtml(order, options);

  try {
    let iframe = document.getElementById('sales-order-print-iframe') as HTMLIFrameElement | null;
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.id = 'sales-order-print-iframe';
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

/**
 * Downloads a standalone printable HTML copy of the sales order.
 */
export function downloadSalesOrderPrintHtml(
  order: SalesOrder,
  options: PrintSalesOrderOptions = {}
): void {
  const html = generateSalesOrderPrintHtml(order, options);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${order.orderNumber || 'sales-order'}-printable.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
