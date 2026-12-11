/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from 'jspdf';
import { BRANCHES, BranchId } from '../types/branchesAndRoles';
import {
  INVENTORY_TRANSACTION_META,
  InventoryTransaction,
} from '../types/inventory';
import {
  AgingReport,
  ApPaymentVoucher,
  BalanceSheetReport,
  IncomeStatementReport,
  JournalEntry,
  TrialBalanceReport,
  VatAndWithholdingReport,
} from '../types/accounting';
import { numberToWordsPHP } from './checkStorage';
import { fromCentavos } from './inventoryEngine';
import {
  AgentCollectionRecord,
  AgentRemittanceBatch,
  HANDOVER_METHOD_LABELS,
  PAYMENT_METHOD_LABELS,
} from '../types/agentPortal';

export type PrintPaperSize = 'a4' | 'a5';

export type PrintableDocumentPayload =
  | { kind: 'inventory_tx'; data: InventoryTransaction }
  | { kind: 'ap_voucher'; data: ApPaymentVoucher }
  | { kind: 'journal_entry'; data: JournalEntry }
  | {
      kind: 'ar_soa';
      data: {
        customerName: string;
        asOfDate: string;
        branchLabel: string;
        rows: Array<{
          date: string;
          reference: string;
          description: string;
          debit: number;
          credit: number;
          balance: number;
        }>;
        totalDue: number;
      };
    }
  | {
      kind: 'financial_report';
      data: {
        reportTitle: string;
        periodLabel: string;
        branchLabel: string;
        trialBalance?: TrialBalanceReport;
        incomeStatement?: IncomeStatementReport;
        balanceSheet?: BalanceSheetReport;
        aging?: AgingReport;
        vat?: VatAndWithholdingReport;
      };
    }
  | {
      kind: 'stock_card';
      data: {
        sku: string;
        itemName: string;
        uom: string;
        branchId: BranchId;
        warehouseCode: string;
        sortOrderLabel: string;
        asOfDate: string;
        currentOnHandQty: number;
        currentMovingAvgCost: number;
        currentTotalValue: number;
        rows: Array<{
          date: string;
          documentNumber: string;
          typeLabel: string;
          counterpartyOrRef: string;
          qtyIn: number;
          qtyOut: number;
          unitCost: number;
          runningQty: number;
          runningValue: number;
        }>;
      };
    }
  | {
      kind: 'agent_collection_report';
      data: {
        reportTitle: string;
        agentName: string;
        territory?: string;
        branchId: BranchId;
        dateRangeLabel: string;
        collections: AgentCollectionRecord[];
      };
    }
  | {
      kind: 'agent_remittance_slip';
      data: {
        remittance: AgentRemittanceBatch;
        collections: AgentCollectionRecord[];
      };
    };

export function escapePrintHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatPhp(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '-' : '';
  return `${sign}₱${Math.abs(safe).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function buildBaseStyles(paperSize: PrintPaperSize): string {
  const isA5 = paperSize === 'a5';
  const pageRule = isA5
    ? '@page { size: A5 landscape; margin: 7mm; }'
    : '@page { size: A4 portrait; margin: 12mm; }';

  return `
    ${pageRule}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: ${isA5 ? '9.5px' : '11px'};
      line-height: 1.4;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      width: 100%;
      max-width: ${isA5 ? '760px' : '790px'};
      margin: 0 auto;
      padding: ${isA5 ? '4px' : '8px'};
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f172a;
      padding-bottom: ${isA5 ? '6px' : '10px'};
      margin-bottom: ${isA5 ? '8px' : '12px'};
    }
    .brand-name { font-size: ${isA5 ? '13px' : '16px'}; font-weight: 800; letter-spacing: -0.02em; color: #0f172a; }
    .brand-sub { font-size: ${isA5 ? '8.5px' : '10px'}; color: #475569; margin-top: 2px; }
    .doc-box { text-align: right; }
    .doc-title { font-size: ${isA5 ? '11px' : '13px'}; font-weight: 800; color: #1d4ed8; letter-spacing: 0.02em; }
    .doc-no { font-family: "JetBrains Mono", monospace; font-size: ${isA5 ? '11px' : '13px'}; font-weight: 700; margin-top: 2px; }
    .copy-tag { font-size: 8.5px; font-weight: 700; color: #475569; margin-top: 2px; letter-spacing: 0.05em; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: ${isA5 ? '6px' : '10px'};
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: ${isA5 ? '6px 8px' : '9px 12px'};
      margin-bottom: ${isA5 ? '8px' : '12px'};
    }
    .meta-label { font-size: 8px; text-transform: uppercase; color: #64748b; font-weight: 700; letter-spacing: 0.04em; }
    .meta-val { font-size: ${isA5 ? '9.5px' : '11px'}; font-weight: 600; color: #0f172a; margin-top: 1px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: ${isA5 ? '8px' : '12px'}; }
    th {
      background: #0f172a;
      color: #ffffff;
      font-size: ${isA5 ? '8.5px' : '9.5px'};
      font-weight: 700;
      text-align: left;
      padding: ${isA5 ? '4px 6px' : '6px 8px'};
      border: 1px solid #0f172a;
    }
    td {
      padding: ${isA5 ? '4px 6px' : '6px 8px'};
      border: 1px solid #cbd5e1;
      vertical-align: top;
    }
    tr:nth-child(even) td { background: #f8fafc; }
    .num { text-align: right; font-family: "JetBrains Mono", monospace; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .mono { font-family: "JetBrains Mono", monospace; }
    .totals-wrap {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: ${isA5 ? '10px' : '16px'};
    }
    .words-box {
      flex: 1;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: ${isA5 ? '6px 8px' : '8px 10px'};
      background: #f8fafc;
    }
    .totals-table { width: ${isA5 ? '220px' : '270px'}; margin-bottom: 0; }
    .totals-table td { padding: ${isA5 ? '3px 6px' : '5px 8px'}; }
    .grand-row td { background: #0f172a !important; color: #ffffff; font-weight: 700; font-size: ${isA5 ? '10px' : '12px'}; }
    .sig-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: ${isA5 ? '10px' : '16px'};
      margin-top: ${isA5 ? '12px' : '22px'};
    }
    .sig-box { border-top: 1px solid #334155; padding-top: 4px; text-align: center; }
    .sig-role { font-size: 8.5px; font-weight: 700; color: #334155; text-transform: uppercase; }
    .sig-name { font-size: ${isA5 ? '9px' : '10px'}; color: #0f172a; margin-top: 2px; min-height: 14px; }
    .footer-note {
      margin-top: ${isA5 ? '8px' : '14px'};
      padding-top: 6px;
      border-top: 1px dashed #cbd5e1;
      display: flex;
      justify-content: space-between;
      font-size: 8px;
      color: #64748b;
    }
    .section-hdr {
      font-size: ${isA5 ? '10px' : '11.5px'};
      font-weight: 800;
      color: #0f172a;
      margin: 10px 0 4px;
      padding-bottom: 3px;
      border-bottom: 1px solid #cbd5e1;
    }
  `;
}

function renderHeader(
  branchId: BranchId,
  docTitle: string,
  docNo: string,
  printCount: number,
  paperSize: PrintPaperSize
): string {
  const branch = BRANCHES[branchId] || BRANCHES.davao_main;
  const copyLabel = printCount > 0 ? `REPRINT COPY #${printCount + 1}` : 'ORIGINAL COPY';
  return `
    <div class="header">
      <div>
        <div class="brand-name">PRIME CHOICE MARKETING CORPORATION</div>
        <div class="brand-sub">${escapePrintHtml(branch.name)} · ${escapePrintHtml(branch.warehouseCode)}</div>
        <div class="brand-sub">${escapePrintHtml(branch.streetAddress)}, ${escapePrintHtml(branch.city)} · ${escapePrintHtml(branch.phone)}</div>
      </div>
      <div class="doc-box">
        <div class="doc-title">${escapePrintHtml(docTitle)}</div>
        <div class="doc-no">${escapePrintHtml(docNo)}</div>
        <div class="copy-tag">${escapePrintHtml(copyLabel)} · ${paperSize.toUpperCase()}</div>
      </div>
    </div>
  `;
}

export function generatePrintableDocumentHtml(
  payload: PrintableDocumentPayload,
  paperSize: PrintPaperSize = 'a4'
): string {
  const styles = buildBaseStyles(paperSize);
  let title = 'Prime Choice Document';
  let bodyContent = '';

  if (payload.kind === 'inventory_tx') {
    const tx = payload.data;
    const meta = INVENTORY_TRANSACTION_META[tx.transactionType];
    title = `${tx.documentNumber} — ${meta.documentTitle}`;
    const hasLotColumn = tx.lines.some((l) => Boolean(l.lotNumber || l.expiryDate));
    const displayTotal = tx.commercialTotal && tx.commercialTotal > 0 ? tx.commercialTotal : tx.subtotalCost;
    const totalQty = tx.lines.reduce((s, l) => s + (l.quantity || 0), 0);

    const rowsHtml = tx.lines
      .map(
        (l, idx) => `
        <tr>
          <td class="num">${idx + 1}</td>
          <td class="mono">${escapePrintHtml(l.sku)}</td>
          <td>
            <div><strong>${escapePrintHtml(l.description)}</strong></div>
            ${l.disposition && l.disposition !== 'salable' ? `<div style="font-size:8.5px;color:#b45309;">Disposition: ${escapePrintHtml(l.disposition.toUpperCase())}</div>` : ''}
          </td>
          ${
            hasLotColumn
              ? `<td class="mono">${escapePrintHtml(l.lotNumber || '—')}${l.expiryDate ? `<br/><span style="color:#64748b;font-size:8.5px;">Exp: ${escapePrintHtml(l.expiryDate)}</span>` : ''}</td>`
              : ''
          }
          <td class="num">${l.quantity.toLocaleString('en-PH')} ${escapePrintHtml(l.uom)}</td>
          <td class="num">${formatPhp(l.unitCost)}</td>
          <td class="num"><strong>${formatPhp(l.lineCostTotal)}</strong></td>
        </tr>`
      )
      .join('');

    bodyContent = `
      ${renderHeader(tx.branchId, meta.documentTitle, tx.documentNumber, tx.printCount || 0, paperSize)}
      <div class="meta-grid">
        <div>
          <div class="meta-label">Transaction Type</div>
          <div class="meta-val">${tx.direction.toUpperCase()} · ${escapePrintHtml(meta.label)}</div>
        </div>
        <div>
          <div class="meta-label">Date &amp; Warehouse</div>
          <div class="meta-val">${escapePrintHtml(tx.transactionDate)} · ${escapePrintHtml(tx.warehouseCode)}</div>
        </div>
        <div>
          <div class="meta-label">Counterparty / Destination</div>
          <div class="meta-val">${escapePrintHtml(tx.counterpartyName || tx.counterpartyWarehouseCode || 'Internal Warehouse')}</div>
        </div>
        <div>
          <div class="meta-label">Reference Document</div>
          <div class="meta-val mono">${escapePrintHtml(tx.referenceDocumentNumber || '—')}</div>
        </div>
        <div>
          <div class="meta-label">Reason / Disposition</div>
          <div class="meta-val">${escapePrintHtml(tx.reasonCode || 'Standard Movement')}</div>
        </div>
        <div>
          <div class="meta-label">Status &amp; Total Units</div>
          <div class="meta-val">${escapePrintHtml(tx.status.toUpperCase())} · ${totalQty.toLocaleString('en-PH')} units</div>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:28px;">#</th>
            <th style="width:110px;">SKU Code</th>
            <th>Item Description</th>
            ${hasLotColumn ? '<th style="width:110px;">Lot / Expiry</th>' : ''}
            <th class="num" style="width:88px;">Quantity</th>
            <th class="num" style="width:92px;">Unit Cost (MAC)</th>
            <th class="num" style="width:100px;">Extended Cost</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="totals-wrap">
        <div class="words-box">
          <div class="meta-label">Amount in Words</div>
          <div style="font-weight:600;margin-top:2px;">${escapePrintHtml(numberToWordsPHP(displayTotal))}</div>
          ${tx.notes ? `<div style="margin-top:6px;color:#475569;"><strong>Remarks:</strong> ${escapePrintHtml(tx.notes)}</div>` : ''}
        </div>
        <table class="totals-table">
          <tbody>
            <tr><td>Inventory Cost Value</td><td class="num">${formatPhp(tx.subtotalCost)}</td></tr>
            ${
              tx.commercialSubtotal && tx.commercialSubtotal !== tx.subtotalCost
                ? `<tr><td>Commercial Net Subtotal</td><td class="num">${formatPhp(tx.commercialSubtotal)}</td></tr>`
                : ''
            }
            ${
              tx.vatAmount && tx.vatAmount > 0
                ? `<tr><td>12% Philippine VAT</td><td class="num">${formatPhp(tx.vatAmount)}</td></tr>`
                : ''
            }
            <tr class="grand-row"><td>DOCUMENT TOTAL</td><td class="num">${formatPhp(displayTotal)}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="sig-grid">
        <div class="sig-box">
          <div class="sig-name">${escapePrintHtml(tx.encodedBy)}</div>
          <div class="sig-role">Prepared / Encoded By</div>
        </div>
        <div class="sig-box">
          <div class="sig-name">${escapePrintHtml(tx.approvedBy || '')}</div>
          <div class="sig-role">Checked / Verified By</div>
        </div>
        <div class="sig-box">
          <div class="sig-name"></div>
          <div class="sig-role">Approved / Received By (Signature &amp; Date)</div>
        </div>
      </div>
    `;
  } else if (payload.kind === 'ap_voucher') {
    const v = payload.data;
    title = `${v.voucherNumber} — Check / Disbursement Voucher`;
    const rowsHtml = v.allocations
      .map(
        (a, i) => `
        <tr>
          <td class="num">${i + 1}</td>
          <td class="mono">${escapePrintHtml(a.billNumber)}</td>
          <td class="mono">${escapePrintHtml(a.supplierInvoiceNumber)}</td>
          <td class="num">${formatPhp(a.appliedAmount)}</td>
          <td class="num">${formatPhp(a.ewtApplied)}</td>
          <td class="num"><strong>${formatPhp(a.appliedAmount - a.ewtApplied)}</strong></td>
        </tr>`
      )
      .join('');

    bodyContent = `
      ${renderHeader(v.branchId, 'CHECK / CASH DISBURSEMENT VOUCHER', v.voucherNumber, v.printCount || 0, paperSize)}
      <div class="meta-grid">
        <div><div class="meta-label">Payee / Supplier</div><div class="meta-val">${escapePrintHtml(v.supplierName)}</div></div>
        <div><div class="meta-label">Voucher Date</div><div class="meta-val">${escapePrintHtml(v.paymentDate)}</div></div>
        <div><div class="meta-label">Payment Method</div><div class="meta-val">${escapePrintHtml(v.paymentMethod.replace(/_/g, ' ').toUpperCase())}</div></div>
        <div><div class="meta-label">Bank &amp; Check #</div><div class="meta-val mono">${escapePrintHtml(v.bankName || 'Cash Desk')} · ${escapePrintHtml(v.checkNumber || 'N/A')}</div></div>
        <div><div class="meta-label">Four-Eyes Governance</div><div class="meta-val">${v.requiresFourEyesApproval ? 'DUAL APPROVAL REQUIRED' : 'STANDARD APPROVAL'}</div></div>
        <div><div class="meta-label">Status</div><div class="meta-val">${escapePrintHtml(v.status.replace(/_/g, ' ').toUpperCase())}</div></div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:28px;">#</th>
            <th>AP Bill #</th>
            <th>Supplier Invoice #</th>
            <th class="num">Gross Applied</th>
            <th class="num">Less EWT</th>
            <th class="num">Net Disbursement</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="totals-wrap">
        <div class="words-box">
          <div class="meta-label">Net Amount Payable in Words</div>
          <div style="font-weight:600;margin-top:2px;">${escapePrintHtml(numberToWordsPHP(v.netDisbursementAmount))}</div>
          ${v.notes ? `<div style="margin-top:6px;color:#475569;"><strong>Memo:</strong> ${escapePrintHtml(v.notes)}</div>` : ''}
        </div>
        <table class="totals-table">
          <tbody>
            <tr><td>Gross Bills Settled</td><td class="num">${formatPhp(v.grossSettledAmount)}</td></tr>
            <tr><td>Less: EWT Withheld (BIR)</td><td class="num">-${formatPhp(v.ewtWithheldAmount)}</td></tr>
            <tr class="grand-row"><td>NET CHECK / CASH PAID</td><td class="num">${formatPhp(v.netDisbursementAmount)}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="sig-grid">
        <div class="sig-box"><div class="sig-name">${escapePrintHtml(v.encodedBy)}</div><div class="sig-role">Prepared By (AP Clerk)</div></div>
        <div class="sig-box"><div class="sig-name">${escapePrintHtml(v.firstApprover || '')}</div><div class="sig-role">Reviewed By (Accountant)</div></div>
        <div class="sig-box"><div class="sig-name">${escapePrintHtml(v.secondApprover || '')}</div><div class="sig-role">Approved / Received By</div></div>
      </div>
    `;
  } else if (payload.kind === 'journal_entry') {
    const je = payload.data;
    title = `${je.entryNumber} — Journal Voucher`;
    const rowsHtml = je.lines
      .map(
        (l) => `
        <tr>
          <td class="mono">${escapePrintHtml(l.accountCode)}</td>
          <td><strong>${escapePrintHtml(l.accountName)}</strong></td>
          <td>${escapePrintHtml(l.description)}</td>
          <td class="num">${l.debitCentavos > 0 ? formatPhp(fromCentavos(l.debitCentavos)) : '—'}</td>
          <td class="num">${l.creditCentavos > 0 ? formatPhp(fromCentavos(l.creditCentavos)) : '—'}</td>
        </tr>`
      )
      .join('');

    bodyContent = `
      ${renderHeader(je.branchId, 'GENERAL LEDGER JOURNAL VOUCHER', je.entryNumber, je.printCount || 0, paperSize)}
      <div class="meta-grid">
        <div><div class="meta-label">Posting Date &amp; Period</div><div class="meta-val">${escapePrintHtml(je.entryDate)} (${escapePrintHtml(je.periodKey)})</div></div>
        <div><div class="meta-label">Source Module</div><div class="meta-val">${escapePrintHtml(je.sourceModule.replace(/_/g, ' ').toUpperCase())}</div></div>
        <div><div class="meta-label">Source Document</div><div class="meta-val mono">${escapePrintHtml(je.sourceDocumentNumber || 'Manual Entry')}</div></div>
      </div>
      <div style="margin-bottom:8px;"><strong>Particulars / Memo:</strong> ${escapePrintHtml(je.memo)}</div>
      <table>
        <thead>
          <tr>
            <th style="width:70px;">Acct #</th>
            <th>Account Title</th>
            <th>Line Description</th>
            <th class="num" style="width:110px;">Debit (PHP)</th>
            <th class="num" style="width:110px;">Credit (PHP)</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <tr class="grand-row">
            <td colspan="3">TOTAL BALANCED JOURNAL ENTRY</td>
            <td class="num">${formatPhp(fromCentavos(je.totalDebitCentavos))}</td>
            <td class="num">${formatPhp(fromCentavos(je.totalCreditCentavos))}</td>
          </tr>
        </tbody>
      </table>
      <div class="sig-grid">
        <div class="sig-box"><div class="sig-name">${escapePrintHtml(je.createdBy)}</div><div class="sig-role">Encoded By</div></div>
        <div class="sig-box"><div class="sig-name">${escapePrintHtml(je.approvedBy || '')}</div><div class="sig-role">Verified By (Accountant)</div></div>
        <div class="sig-box"><div class="sig-name"></div><div class="sig-role">Approved By (Controller)</div></div>
      </div>
    `;
  } else if (payload.kind === 'ar_soa') {
    const soa = payload.data;
    title = `Statement of Account — ${soa.customerName}`;
    const rowsHtml = soa.rows
      .map(
        (r) => `
        <tr>
          <td class="mono">${escapePrintHtml(r.date)}</td>
          <td class="mono">${escapePrintHtml(r.reference)}</td>
          <td>${escapePrintHtml(r.description)}</td>
          <td class="num">${r.debit > 0 ? formatPhp(r.debit) : '—'}</td>
          <td class="num">${r.credit > 0 ? formatPhp(r.credit) : '—'}</td>
          <td class="num"><strong>${formatPhp(r.balance)}</strong></td>
        </tr>`
      )
      .join('');
    bodyContent = `
      ${renderHeader('davao_main', 'STATEMENT OF ACCOUNT (AR)', `SOA-${soa.asOfDate}`, 0, paperSize)}
      <div class="meta-grid">
        <div><div class="meta-label">Customer Account</div><div class="meta-val">${escapePrintHtml(soa.customerName)}</div></div>
        <div><div class="meta-label">Statement As Of</div><div class="meta-val">${escapePrintHtml(soa.asOfDate)}</div></div>
        <div><div class="meta-label">Branch Scope</div><div class="meta-val">${escapePrintHtml(soa.branchLabel)}</div></div>
      </div>
      <table>
        <thead>
          <tr><th>Date</th><th>Reference</th><th>Description</th><th class="num">Charges (Dr)</th><th class="num">Credits (Cr)</th><th class="num">Running Balance</th></tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="6" style="text-align:center;color:#64748b;">No open receivables recorded.</td></tr>'}
          <tr class="grand-row"><td colspan="5">TOTAL OUTSTANDING BALANCE DUE</td><td class="num">${formatPhp(soa.totalDue)}</td></tr>
        </tbody>
      </table>
      <div class="sig-grid">
        <div class="sig-box"><div class="sig-name"></div><div class="sig-role">Prepared By (AR Desk)</div></div>
        <div class="sig-box"><div class="sig-name"></div><div class="sig-role">Certified Correct (Accountant)</div></div>
        <div class="sig-box"><div class="sig-name"></div><div class="sig-role">Received By (Client Representative)</div></div>
      </div>
    `;
  } else if (payload.kind === 'financial_report') {
    const rep = payload.data;
    title = `${rep.reportTitle} — Prime Choice Marketing Corporation`;
    let reportHtml = '';

    if (rep.trialBalance) {
      const tb = rep.trialBalance;
      reportHtml += `
        <div class="section-hdr">Trial Balance (${tb.isBalanced ? 'BALANCED' : 'OUT OF BALANCE'})</div>
        <table>
          <thead><tr><th>Code</th><th>Account Name</th><th>Category</th><th class="num">Period Dr</th><th class="num">Period Cr</th><th class="num">Ending Dr</th><th class="num">Ending Cr</th></tr></thead>
          <tbody>
            ${tb.rows
              .map(
                (r) => `<tr><td class="mono">${escapePrintHtml(r.accountCode)}</td><td>${escapePrintHtml(r.accountName)}</td><td>${escapePrintHtml(r.category.toUpperCase())}</td><td class="num">${formatPhp(r.periodDebit)}</td><td class="num">${formatPhp(r.periodCredit)}</td><td class="num">${formatPhp(r.endingDebit)}</td><td class="num">${formatPhp(r.endingCredit)}</td></tr>`
              )
              .join('')}
            <tr class="grand-row"><td colspan="3">TOTALS</td><td class="num">${formatPhp(tb.totalPeriodDebit)}</td><td class="num">${formatPhp(tb.totalPeriodCredit)}</td><td class="num">${formatPhp(tb.totalEndingDebit)}</td><td class="num">${formatPhp(tb.totalEndingCredit)}</td></tr>
          </tbody>
        </table>`;
    }

    if (rep.incomeStatement) {
      const pnl = rep.incomeStatement;
      reportHtml += `
        <div class="section-hdr">Income Statement (Profit &amp; Loss)</div>
        <table>
          <tbody>
            <tr><td>Gross Commercial Sales Revenue</td><td class="num">${formatPhp(pnl.grossSales)}</td></tr>
            <tr><td>Less: Sales Returns &amp; Allowances</td><td class="num">(${formatPhp(pnl.salesReturns)})</td></tr>
            <tr><td>Less: Sales Discounts</td><td class="num">(${formatPhp(pnl.salesDiscounts)})</td></tr>
            <tr><td><strong>Net Sales Revenue</strong></td><td class="num"><strong>${formatPhp(pnl.netSales)}</strong></td></tr>
            <tr><td>Less: Cost of Goods Sold (Moving Weighted Avg)</td><td class="num">(${formatPhp(pnl.costOfGoodsSold)})</td></tr>
            <tr><td><strong>Gross Profit (${pnl.grossMarginPct.toFixed(1)}% Margin)</strong></td><td class="num"><strong>${formatPhp(pnl.grossProfit)}</strong></td></tr>
            ${pnl.otherIncome !== 0 ? `<tr><td>Other Income (Inventory Overage / Gain)</td><td class="num">${formatPhp(pnl.otherIncome)}</td></tr>` : ''}
            ${pnl.operatingExpenses
              .map(
                (e) => `<tr><td>Less: ${escapePrintHtml(e.accountCode)} ${escapePrintHtml(e.accountName)}</td><td class="num">(${formatPhp(e.amount)})</td></tr>`
              )
              .join('')}
            <tr class="grand-row"><td>NET INCOME / (LOSS)</td><td class="num">${formatPhp(pnl.netIncome)}</td></tr>
          </tbody>
        </table>`;
    }

    if (rep.balanceSheet) {
      const bs = rep.balanceSheet;
      reportHtml += `
        <div class="section-hdr">Statement of Financial Position (Balance Sheet — ${bs.isBalanced ? 'IN EQUILIBRIUM' : 'CHECK VARIANCE'})</div>
        <table>
          <thead><tr><th>Code</th><th>Account</th><th>Section</th><th class="num">Balance (PHP)</th></tr></thead>
          <tbody>
            ${bs.assets.map((a) => `<tr><td class="mono">${escapePrintHtml(a.accountCode)}</td><td>${escapePrintHtml(a.accountName)}</td><td>Asset</td><td class="num">${formatPhp(a.balance)}</td></tr>`).join('')}
            <tr><td colspan="3"><strong>TOTAL ASSETS</strong></td><td class="num"><strong>${formatPhp(bs.totalAssets)}</strong></td></tr>
            ${bs.liabilities.map((l) => `<tr><td class="mono">${escapePrintHtml(l.accountCode)}</td><td>${escapePrintHtml(l.accountName)}</td><td>Liability</td><td class="num">${formatPhp(l.balance)}</td></tr>`).join('')}
            <tr><td colspan="3"><strong>TOTAL LIABILITIES</strong></td><td class="num"><strong>${formatPhp(bs.totalLiabilities)}</strong></td></tr>
            ${bs.equity.map((e) => `<tr><td class="mono">${escapePrintHtml(e.accountCode)}</td><td>${escapePrintHtml(e.accountName)}</td><td>Equity</td><td class="num">${formatPhp(e.balance)}</td></tr>`).join('')}
            <tr><td class="mono">—</td><td>Current Period Net Income</td><td>Equity</td><td class="num">${formatPhp(bs.currentPeriodNetIncome)}</td></tr>
            <tr class="grand-row"><td colspan="3">TOTAL LIABILITIES &amp; EQUITY</td><td class="num">${formatPhp(bs.totalLiabilitiesAndEquity)}</td></tr>
          </tbody>
        </table>`;
    }

    if (rep.vat) {
      const v = rep.vat;
      reportHtml += `
        <div class="section-hdr">Philippine BIR VAT &amp; Withholding Tax Schedule</div>
        <table>
          <tbody>
            <tr><td>12% Output VAT (Sales)</td><td class="num">${formatPhp(v.outputVat)}</td></tr>
            <tr><td>Less: 12% Input VAT (Purchases)</td><td class="num">(${formatPhp(v.inputVat)})</td></tr>
            <tr><td><strong>${v.netVatPayable >= 0 ? 'Net VAT Payable to BIR' : 'Excess Input VAT Creditable'}</strong></td><td class="num"><strong>${formatPhp(Math.abs(v.netVatPayable))}</strong></td></tr>
            <tr><td>BIR Form 2307 CWT Receivable (Customer Withheld)</td><td class="num">${formatPhp(v.bir2307CwtReceivable)}</td></tr>
            <tr><td>Expanded Withholding Tax (EWT) Payable to BIR</td><td class="num">${formatPhp(v.ewtPayableToBir)}</td></tr>
          </tbody>
        </table>`;
    }

    bodyContent = `
      ${renderHeader('davao_main', rep.reportTitle.toUpperCase(), rep.periodLabel, 0, paperSize)}
      <div class="meta-grid">
        <div><div class="meta-label">Report Title</div><div class="meta-val">${escapePrintHtml(rep.reportTitle)}</div></div>
        <div><div class="meta-label">Reporting Period</div><div class="meta-val">${escapePrintHtml(rep.periodLabel)}</div></div>
        <div><div class="meta-label">Branch Scope</div><div class="meta-val">${escapePrintHtml(rep.branchLabel)}</div></div>
      </div>
      ${reportHtml}
    `;
  } else if (payload.kind === 'stock_card') {
    const sc = payload.data;
    title = `Stock Card - ${sc.sku} (${sc.warehouseCode})`;
    const totalIn = sc.rows.reduce((s, r) => s + r.qtyIn, 0);
    const totalOut = sc.rows.reduce((s, r) => s + r.qtyOut, 0);
    const rowsHtml = sc.rows
      .map(
        (r) => `
      <tr>
        <td class="mono">${escapePrintHtml(r.date)}</td>
        <td class="mono"><strong>${escapePrintHtml(r.documentNumber)}</strong></td>
        <td><strong>${escapePrintHtml(r.typeLabel)}</strong><div style="color:#64748b;font-size:9px;">${escapePrintHtml(r.counterpartyOrRef)}</div></td>
        <td class="num">${r.qtyIn > 0 ? `+${r.qtyIn}` : '—'}</td>
        <td class="num">${r.qtyOut > 0 ? `-${r.qtyOut}` : '—'}</td>
        <td class="num">${formatPhp(r.unitCost)}</td>
        <td class="num"><strong>${r.runningQty}</strong></td>
        <td class="num"><strong>${formatPhp(r.runningValue)}</strong></td>
      </tr>`
      )
      .join('');

    bodyContent = `
      ${renderHeader(sc.branchId, 'PERPETUAL STOCK CARD (BIN CARD)', `${sc.sku} · ${sc.warehouseCode}`, 0, paperSize)}
      <div class="meta-grid">
        <div><div class="meta-label">SKU &amp; Item</div><div class="meta-val">${escapePrintHtml(sc.sku)} — ${escapePrintHtml(sc.itemName)}</div></div>
        <div><div class="meta-label">Warehouse / Sort Order</div><div class="meta-val">${escapePrintHtml(sc.warehouseCode)} · ${escapePrintHtml(sc.sortOrderLabel)}</div></div>
        <div><div class="meta-label">Current On-Hand &amp; Valuation</div><div class="meta-val">${sc.currentOnHandQty.toLocaleString('en-PH')} ${escapePrintHtml(sc.uom)} @ ${formatPhp(sc.currentMovingAvgCost)} (${formatPhp(sc.currentTotalValue)})</div></div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Document #</th>
            <th>Movement Type &amp; Ref</th>
            <th class="num">In</th>
            <th class="num">Out</th>
            <th class="num">Unit Cost</th>
            <th class="num">Bal Qty</th>
            <th class="num">Running Value</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="8" style="text-align:center;color:#64748b;padding:12px;">No posted transactions for this SKU in this warehouse.</td></tr>'}
          <tr style="background:#f8fafc;font-weight:700;">
            <td colspan="3">TOTALS / CURRENT BALANCE (AS OF ${escapePrintHtml(sc.asOfDate)})</td>
            <td class="num">+${totalIn}</td>
            <td class="num">-${totalOut}</td>
            <td class="num">${formatPhp(sc.currentMovingAvgCost)}</td>
            <td class="num">${sc.currentOnHandQty}</td>
            <td class="num">${formatPhp(sc.currentTotalValue)}</td>
          </tr>
        </tbody>
      </table>
    `;
  } else if (payload.kind === 'agent_collection_report') {
    const rep = payload.data;
    title = `${rep.reportTitle} - ${rep.agentName}`;
    const totalCash = rep.collections
      .filter((c) => c.paymentMethod === 'cash')
      .reduce((s, c) => s + c.amountCollected, 0);
    const totalCheck = rep.collections
      .filter((c) => c.paymentMethod === 'check')
      .reduce((s, c) => s + c.amountCollected, 0);
    const totalOther = rep.collections
      .filter((c) => c.paymentMethod === 'bank_transfer' || c.paymentMethod === 'ewallet')
      .reduce((s, c) => s + c.amountCollected, 0);
    const totalWht = rep.collections.reduce((s, c) => s + c.withholdingTaxAmount, 0);
    const grandCollected = totalCash + totalCheck + totalOther;

    const rowsHtml = rep.collections
      .map(
        (c) => `
      <tr>
        <td class="mono"><strong>${escapePrintHtml(c.receiptNumber)}</strong></td>
        <td class="mono">${escapePrintHtml(c.collectionDate)}</td>
        <td><strong>${escapePrintHtml(c.customerName)}</strong></td>
        <td>${escapePrintHtml(PAYMENT_METHOD_LABELS[c.paymentMethod])}${
          c.checkNumber
            ? `<div style="color:#64748b;font-size:9px;">${escapePrintHtml(c.bankName || '')} #${escapePrintHtml(c.checkNumber)}</div>`
            : c.referenceNumber
              ? `<div style="color:#64748b;font-size:9px;">Ref: ${escapePrintHtml(c.referenceNumber)}</div>`
              : ''
        }</td>
        <td class="num">${formatPhp(c.amountCollected)}</td>
        <td class="num">${c.withholdingTaxAmount > 0 ? formatPhp(c.withholdingTaxAmount) : '—'}</td>
        <td class="mono">${escapePrintHtml(c.status.replace('_', ' ').toUpperCase())}</td>
      </tr>`
      )
      .join('');

    bodyContent = `
      ${renderHeader(rep.branchId, rep.reportTitle.toUpperCase(), rep.dateRangeLabel, 0, paperSize)}
      <div class="meta-grid">
        <div><div class="meta-label">Field Sales Agent</div><div class="meta-val">${escapePrintHtml(rep.agentName)}</div></div>
        <div><div class="meta-label">Assigned Territory</div><div class="meta-val">${escapePrintHtml(rep.territory || 'All Territories')}</div></div>
        <div><div class="meta-label">Receipts Included</div><div class="meta-val">${rep.collections.length} Provisional Receipt(s)</div></div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Receipt #</th>
            <th>Date</th>
            <th>Customer Account</th>
            <th>Method / Reference</th>
            <th class="num">Amount Collected</th>
            <th class="num">BIR 2307</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="7" style="text-align:center;color:#64748b;padding:12px;">No payment collections in selected range.</td></tr>'}
          <tr style="background:#f8fafc;font-weight:700;">
            <td colspan="4">TOTALS (Cash ${formatPhp(totalCash)} · Checks ${formatPhp(totalCheck)} · Transfer/E-Wallet ${formatPhp(totalOther)})</td>
            <td class="num">${formatPhp(grandCollected)}</td>
            <td class="num">${formatPhp(totalWht)}</td>
            <td class="mono">AR ${formatPhp(grandCollected + totalWht)}</td>
          </tr>
        </tbody>
      </table>
      <div class="signatures">
        <div class="sig-box"><div class="sig-line">Prepared by Field Agent (${escapePrintHtml(rep.agentName)})</div></div>
        <div class="sig-box"><div class="sig-line">Checked by Branch Cashier</div></div>
        <div class="sig-box"><div class="sig-line">Noted by AR / Accounting</div></div>
      </div>
    `;
  } else if (payload.kind === 'agent_remittance_slip') {
    const { remittance, collections } = payload.data;
    title = `Remittance Turn-Over Slip - ${remittance.remittanceNumber}`;
    const denomRows = (remittance.denominations || [])
      .filter((d) => d.count > 0)
      .map(
        (d) => `
      <tr>
        <td class="mono">₱${d.denomination.toLocaleString('en-PH')}</td>
        <td class="num">${d.count.toLocaleString('en-PH')}</td>
        <td class="num"><strong>${formatPhp(d.subtotal)}</strong></td>
      </tr>`
      )
      .join('');

    const itemRows = collections
      .map(
        (c) => `
      <tr>
        <td class="mono"><strong>${escapePrintHtml(c.receiptNumber)}</strong></td>
        <td>${escapePrintHtml(c.customerName)}</td>
        <td>${escapePrintHtml(PAYMENT_METHOD_LABELS[c.paymentMethod])}${
          c.checkNumber ? ` · #${escapePrintHtml(c.checkNumber)}` : ''
        }</td>
        <td class="num">${formatPhp(c.amountCollected)}</td>
        <td class="num">${c.withholdingTaxAmount > 0 ? formatPhp(c.withholdingTaxAmount) : '—'}</td>
      </tr>`
      )
      .join('');

    bodyContent = `
      ${renderHeader(
        remittance.branchId,
        'AGENT REMITTANCE TURN-OVER SLIP',
        remittance.remittanceNumber,
        remittance.printCount,
        paperSize
      )}
      <div class="meta-grid">
        <div><div class="meta-label">Remitting Agent</div><div class="meta-val">${escapePrintHtml(remittance.agentName)}${
          remittance.territory ? ` · ${escapePrintHtml(remittance.territory)}` : ''
        }</div></div>
        <div><div class="meta-label">Remittance Date &amp; Handover</div><div class="meta-val">${escapePrintHtml(remittance.remittanceDate)} · ${escapePrintHtml(HANDOVER_METHOD_LABELS[remittance.handoverMethod])}</div></div>
        <div><div class="meta-label">Status / Cashier Ref</div><div class="meta-val">${escapePrintHtml(remittance.status.replace('_', ' ').toUpperCase())}${
          remittance.cashierReceiptNumber ? ` · ${escapePrintHtml(remittance.cashierReceiptNumber)}` : ''
        }</div></div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Receipt #</th>
            <th>Customer Account</th>
            <th>Method / Check #</th>
            <th class="num">Amount Remitted</th>
            <th class="num">BIR 2307</th>
          </tr>
        </thead>
        <tbody>
          ${itemRows}
          <tr style="background:#f8fafc;font-weight:700;">
            <td colspan="3">TOTAL REMITTED (${remittance.collectionCount} Receipts) — ${escapePrintHtml(numberToWordsPHP(remittance.totalRemittedAmount))}</td>
            <td class="num">${formatPhp(remittance.totalRemittedAmount)}</td>
            <td class="num">${formatPhp(remittance.totalWithholdingTax)}</td>
          </tr>
        </tbody>
      </table>
      ${
        denomRows
          ? `<div style="margin-top:10px;">
              <div class="meta-label" style="margin-bottom:4px;">PHP Cash Denomination Tally</div>
              <table>
                <thead><tr><th>Bill / Coin</th><th class="num">Pieces</th><th class="num">Subtotal</th></tr></thead>
                <tbody>${denomRows}</tbody>
              </table>
            </div>`
          : ''
      }
      <div class="meta-grid" style="margin-top:10px;">
        <div><div class="meta-label">Cash Turned Over</div><div class="meta-val">${formatPhp(remittance.totalCashAmount)}</div></div>
        <div><div class="meta-label">Checks Turned Over</div><div class="meta-val">${formatPhp(remittance.totalCheckAmount)}</div></div>
        <div><div class="meta-label">Bank Transfer / E-Wallet</div><div class="meta-val">${formatPhp(remittance.totalTransferAmount)}</div></div>
      </div>
      <div class="signatures">
        <div class="sig-box"><div class="sig-line">Turned Over By (${escapePrintHtml(remittance.agentName)})</div></div>
        <div class="sig-box"><div class="sig-line">Counted &amp; Verified By (${escapePrintHtml(remittance.verifiedBy || 'Branch Cashier')})</div></div>
        <div class="sig-box"><div class="sig-line">Posted to GL / AR By (Accountant)</div></div>
      </div>
    `;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapePrintHtml(title)}</title>
  <style>${styles}</style>
</head>
<body>
  <div class="sheet">
    ${bodyContent}
    <div class="footer-note">
      <span>PrimeFlow Enterprise ERP · Prime Choice Marketing Corporation</span>
      <span>Printed ${escapePrintHtml(new Date().toLocaleString('en-PH'))} · Format: ${paperSize.toUpperCase()}</span>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Generates and downloads an exact A4 portrait or A5 landscape PDF using jsPDF.
 */
export function downloadPrintableDocumentPdf(
  payload: PrintableDocumentPayload,
  paperSize: PrintPaperSize = 'a4'
): void {
  const isA5 = paperSize === 'a5';
  const pdf = new jsPDF({
    orientation: isA5 ? 'landscape' : 'portrait',
    unit: 'mm',
    format: isA5 ? 'a5' : 'a4',
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const margin = isA5 ? 10 : 14;
  let y = margin;

  const line = (left: string, right?: string, bold = false, size = isA5 ? 8.5 : 9.5) => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    pdf.text(left, margin, y);
    if (right) {
      pdf.text(right, pageWidth - margin, y, { align: 'right' });
    }
    y += isA5 ? 4.5 : 5.5;
    if (y > pdf.internal.pageSize.getHeight() - margin) {
      pdf.addPage();
      y = margin;
    }
  };

  line('PRIME CHOICE MARKETING CORPORATION', paperSize.toUpperCase(), true, isA5 ? 11 : 13);

  let fileName = 'primeflow-document.pdf';

  if (payload.kind === 'inventory_tx') {
    const tx = payload.data;
    const meta = INVENTORY_TRANSACTION_META[tx.transactionType];
    fileName = `${tx.documentNumber}-${paperSize}.pdf`;
    line(meta.documentTitle, tx.documentNumber, true, isA5 ? 9.5 : 11);
    line(`Date: ${tx.transactionDate} | Warehouse: ${tx.warehouseCode}`, `Type: ${tx.direction.toUpperCase()} - ${meta.label}`);
    line(`Counterparty: ${tx.counterpartyName || tx.counterpartyWarehouseCode || 'Internal'}`, `Ref: ${tx.referenceDocumentNumber || 'N/A'}`);
    y += 2;
    line('SKU / Description', 'Qty  |  Unit Cost  |  Extended', true);
    for (const l of tx.lines) {
      line(
        `${l.sku} - ${l.description.slice(0, 42)}${l.lotNumber ? ` [Lot ${l.lotNumber}]` : ''}`,
        `${l.quantity} ${l.uom} | ${formatPhp(l.unitCost)} | ${formatPhp(l.lineCostTotal)}`
      );
    }
    y += 2;
    line('Inventory Valuation Total', formatPhp(tx.subtotalCost), true);
    if (tx.vatAmount && tx.vatAmount > 0) {
      line('12% VAT', formatPhp(tx.vatAmount));
    }
    if (tx.commercialTotal && tx.commercialTotal > 0) {
      line('Document Commercial Total', formatPhp(tx.commercialTotal), true);
    }
    y += 6;
    line(`Prepared: ${tx.encodedBy}     |     Verified: ${tx.approvedBy || '____________'}     |     Received: ____________`);
  } else if (payload.kind === 'ap_voucher') {
    const v = payload.data;
    fileName = `${v.voucherNumber}-${paperSize}.pdf`;
    line('CHECK / CASH DISBURSEMENT VOUCHER', v.voucherNumber, true, isA5 ? 9.5 : 11);
    line(`Payee: ${v.supplierName}`, `Date: ${v.paymentDate}`);
    line(`Method: ${v.paymentMethod.toUpperCase()} ${v.checkNumber ? `#${v.checkNumber}` : ''}`, `Status: ${v.status.toUpperCase()}`);
    y += 2;
    for (const a of v.allocations) {
      line(`Bill ${a.billNumber} (Inv ${a.supplierInvoiceNumber})`, `${formatPhp(a.appliedAmount - a.ewtApplied)}`);
    }
    y += 2;
    line('Gross Applied', formatPhp(v.grossSettledAmount));
    line('Less: EWT Withheld', `-${formatPhp(v.ewtWithheldAmount)}`);
    line('NET DISBURSEMENT', formatPhp(v.netDisbursementAmount), true);
  } else if (payload.kind === 'journal_entry') {
    const je = payload.data;
    fileName = `${je.entryNumber}-${paperSize}.pdf`;
    line('GENERAL LEDGER JOURNAL VOUCHER', je.entryNumber, true, isA5 ? 9.5 : 11);
    line(`Date: ${je.entryDate} (${je.periodKey})`, `Ref: ${je.sourceDocumentNumber || 'Manual'}`);
    line(`Memo: ${je.memo.slice(0, 80)}`);
    y += 2;
    for (const l of je.lines) {
      line(
        `${l.accountCode} ${l.accountName}`,
        `${l.debitCentavos > 0 ? `Dr ${formatPhp(fromCentavos(l.debitCentavos))}` : `Cr ${formatPhp(fromCentavos(l.creditCentavos))}`}`
      );
    }
    y += 2;
    line(
      'TOTALS',
      `Dr ${formatPhp(fromCentavos(je.totalDebitCentavos))} / Cr ${formatPhp(fromCentavos(je.totalCreditCentavos))}`,
      true
    );
  } else if (payload.kind === 'ar_soa') {
    const soa = payload.data;
    fileName = `SOA-${soa.customerName.replace(/[^a-zA-Z0-9]/g, '_')}-${paperSize}.pdf`;
    line('STATEMENT OF ACCOUNT (AR)', `As of ${soa.asOfDate}`, true, isA5 ? 9.5 : 11);
    line(`Customer: ${soa.customerName}`, soa.branchLabel);
    y += 2;
    for (const r of soa.rows) {
      line(`${r.date} ${r.reference} - ${r.description.slice(0, 38)}`, formatPhp(r.balance));
    }
    y += 2;
    line('TOTAL OUTSTANDING BALANCE DUE', formatPhp(soa.totalDue), true);
  } else if (payload.kind === 'financial_report') {
    const rep = payload.data;
    fileName = `${rep.reportTitle.replace(/[^a-zA-Z0-9]/g, '_')}-${paperSize}.pdf`;
    line(rep.reportTitle.toUpperCase(), rep.periodLabel, true, isA5 ? 9.5 : 11);
    line(`Scope: ${rep.branchLabel}`);
    y += 2;
    if (rep.incomeStatement) {
      line('Net Sales Revenue', formatPhp(rep.incomeStatement.netSales));
      line('Cost of Goods Sold', `(${formatPhp(rep.incomeStatement.costOfGoodsSold)})`);
      line('Gross Profit', formatPhp(rep.incomeStatement.grossProfit), true);
      line('Total Operating Expenses', `(${formatPhp(rep.incomeStatement.totalOperatingExpenses)})`);
      line('NET INCOME', formatPhp(rep.incomeStatement.netIncome), true);
    }
    if (rep.balanceSheet) {
      y += 2;
      line('TOTAL ASSETS', formatPhp(rep.balanceSheet.totalAssets), true);
      line('TOTAL LIABILITIES', formatPhp(rep.balanceSheet.totalLiabilities));
      line('TOTAL EQUITY (INCL. NET INCOME)', formatPhp(rep.balanceSheet.totalEquity));
      line('TOTAL LIABILITIES & EQUITY', formatPhp(rep.balanceSheet.totalLiabilitiesAndEquity), true);
    }
    if (rep.trialBalance) {
      y += 2;
      for (const r of rep.trialBalance.rows) {
        line(`${r.accountCode} ${r.accountName}`, `Dr ${formatPhp(r.endingDebit)} | Cr ${formatPhp(r.endingCredit)}`);
      }
      line(
        'TRIAL BALANCE TOTALS',
        `Dr ${formatPhp(rep.trialBalance.totalEndingDebit)} | Cr ${formatPhp(rep.trialBalance.totalEndingCredit)}`,
        true
      );
    }
  } else if (payload.kind === 'stock_card') {
    const sc = payload.data;
    fileName = `StockCard-${sc.sku.replace(/[^a-zA-Z0-9]/g, '_')}-${sc.warehouseCode}-${paperSize}.pdf`;
    line('PERPETUAL STOCK CARD (BIN CARD)', `${sc.sku} (${sc.warehouseCode})`, true, isA5 ? 9.5 : 11);
    line(`Item: ${sc.itemName}`, `Order: ${sc.sortOrderLabel}`);
    line(
      `Current Balance: ${sc.currentOnHandQty} ${sc.uom}`,
      `MAC ${formatPhp(sc.currentMovingAvgCost)} | Val ${formatPhp(sc.currentTotalValue)}`,
      true
    );
    y += 2;
    line('Date | Doc # | Type', 'In / Out | Bal Qty | Running Value', true);
    for (const r of sc.rows) {
      const qtyDelta = r.qtyIn > 0 ? `+${r.qtyIn}` : r.qtyOut > 0 ? `-${r.qtyOut}` : '0';
      line(
        `${r.date} ${r.documentNumber} (${r.typeLabel})`,
        `${qtyDelta} | Bal ${r.runningQty} | ${formatPhp(r.runningValue)}`
      );
    }
  } else if (payload.kind === 'agent_collection_report') {
    const rep = payload.data;
    fileName = `CollectionReport-${rep.agentName.replace(/[^a-zA-Z0-9]/g, '_')}-${paperSize}.pdf`;
    line(rep.reportTitle.toUpperCase(), rep.dateRangeLabel, true, isA5 ? 9.5 : 11);
    line(`Agent: ${rep.agentName}`, `Territory: ${rep.territory || 'All'}`);
    y += 2;
    for (const c of rep.collections) {
      line(
        `${c.receiptNumber} | ${c.collectionDate} | ${c.customerName.slice(0, 30)}`,
        `${PAYMENT_METHOD_LABELS[c.paymentMethod]} | ${formatPhp(c.amountCollected)}`
      );
    }
    const grand = rep.collections.reduce((s, c) => s + c.amountCollected, 0);
    const wht = rep.collections.reduce((s, c) => s + c.withholdingTaxAmount, 0);
    y += 2;
    line('TOTAL COLLECTED / BIR 2307', `${formatPhp(grand)} / WHT ${formatPhp(wht)}`, true);
  } else if (payload.kind === 'agent_remittance_slip') {
    const { remittance, collections } = payload.data;
    fileName = `${remittance.remittanceNumber}-${paperSize}.pdf`;
    line('AGENT REMITTANCE TURN-OVER SLIP', remittance.remittanceNumber, true, isA5 ? 9.5 : 11);
    line(`Agent: ${remittance.agentName}`, `Date: ${remittance.remittanceDate}`);
    line(`Handover: ${HANDOVER_METHOD_LABELS[remittance.handoverMethod]}`, `Status: ${remittance.status.toUpperCase()}`);
    y += 2;
    for (const c of collections) {
      line(
        `${c.receiptNumber} | ${c.customerName.slice(0, 32)}`,
        `${PAYMENT_METHOD_LABELS[c.paymentMethod]} | ${formatPhp(c.amountCollected)}`
      );
    }
    y += 2;
    line('Cash / Checks / Transfers', `${formatPhp(remittance.totalCashAmount)} / ${formatPhp(remittance.totalCheckAmount)} / ${formatPhp(remittance.totalTransferAmount)}`);
    line('TOTAL REMITTED AMOUNT', formatPhp(remittance.totalRemittedAmount), true);
    y += 5;
    line(`Agent: ${remittance.agentName}  |  Verified: ${remittance.verifiedBy || '____________'}`);
  }

  pdf.save(fileName);
}
