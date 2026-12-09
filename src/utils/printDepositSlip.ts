/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BankCheckRecord } from '../types/check';
import { numberToWordsPHP } from './checkStorage';

export interface PrintDepositSlipData {
  slipNumber: string;
  depositDate: string;
  accountName: string;
  accountNumber: string;
  accountType: 'Current Account' | 'Savings Account';
  targetBranch: string;
  depositorName: string;
  depositorPhone: string;
  checks: Array<{
    id?: string;
    checkNumber: string;
    bankName: string;
    branch?: string;
    issuerName: string;
    amount: number;
  }>;
  totalAmount?: number;
}

/**
 * Formats a 13-digit or standard bank account number into individual digit boxes
 */
export function renderAccountDigitBoxes(accountNumber: string): string {
  // Clean non-alphanumeric except dashes
  const cleanDigits = accountNumber.replace(/[^0-9]/g, '');
  const digits = cleanDigits.split('');
  
  // Group into standard Metrobank 3-1-8-1 format if 13 digits, otherwise display all digits
  return `
    <div style="display: flex; align-items: center; gap: 4px; flex-wrap: wrap;">
      ${digits.map((digit, idx) => `
        <span style="
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 22px;
          height: 26px;
          border: 1.5px solid #002b66;
          background: #ffffff;
          font-family: 'Courier New', Courier, monospace;
          font-weight: 800;
          font-size: 14px;
          color: #002b66;
          border-radius: 2px;
          margin-right: ${idx === 2 || idx === 3 || idx === 11 ? '6px' : '0'};
        ">${digit}</span>
      `).join('')}
    </div>
  `;
}

/**
 * Generates standalone, self-contained HTML for Metrobank Check Deposit Slip
 */
export function generateMetrobankDepositSlipHtml(data: PrintDepositSlipData): string {
  const totalAmount = data.totalAmount ?? data.checks.reduce((sum, c) => sum + (c.amount || 0), 0);
  const totalWords = numberToWordsPHP(totalAmount);
  const minRows = Math.max(5, data.checks.length);
  const formattedDate = new Date(data.depositDate).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const txnNumber = Math.floor(100000 + Math.random() * 900000);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Metrobank Deposit Slip - ${data.slipNumber}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 10mm 12mm;
    }
    *, *::before, *::after {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      margin: 0;
      padding: 16px;
      color: #0f172a;
      background: #ffffff;
      font-size: 11px;
      line-height: 1.35;
    }
    .slip-container {
      max-width: 800px;
      margin: 0 auto;
      border: 2.5px solid #002b66;
      border-radius: 8px;
      padding: 20px 24px;
      background: #ffffff;
      position: relative;
    }
    .header-bar {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2.5px solid #002b66;
      padding-bottom: 14px;
      margin-bottom: 14px;
    }
    .brand-section {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .brand-logo {
      width: 44px;
      height: 44px;
      background: #002b66;
      border-radius: 6px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #ffffff;
      font-weight: 900;
      font-size: 20px;
      letter-spacing: -1px;
      border: 1.5px solid #f37021;
    }
    .brand-title {
      font-size: 22px;
      font-weight: 900;
      color: #002b66;
      letter-spacing: -0.5px;
      margin: 0;
      line-height: 1;
    }
    .brand-subtitle {
      font-size: 9px;
      font-weight: 700;
      color: #334155;
      text-transform: uppercase;
      letter-spacing: 1px;
      margin-top: 4px;
    }
    .brand-insurance {
      font-size: 8px;
      color: #64748b;
      margin-top: 2px;
    }
    .slip-badge {
      background: #002b66;
      color: #ffffff;
      font-weight: 800;
      font-size: 12px;
      padding: 5px 14px;
      border-radius: 4px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      text-align: right;
      display: inline-block;
    }
    .slip-meta {
      text-align: right;
      margin-top: 6px;
      font-size: 10px;
      color: #475569;
    }
    .account-grid {
      display: grid;
      grid-template-columns: 1.2fr 1.6fr 1.8fr;
      gap: 12px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 14px;
      margin-bottom: 14px;
    }
    .field-label {
      font-size: 9px;
      font-weight: 800;
      color: #475569;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 3px;
    }
    .field-val-primary {
      font-size: 13px;
      font-weight: 800;
      color: #002b66;
    }
    .field-val-sub {
      font-size: 9.5px;
      color: #64748b;
      margin-top: 2px;
    }
    table.check-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 14px;
      font-size: 10.5px;
    }
    table.check-table th {
      background: #002b66;
      color: #ffffff;
      padding: 7px 10px;
      text-align: left;
      font-size: 9.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      border: 1px solid #002b66;
    }
    table.check-table td {
      padding: 6px 10px;
      border: 1px solid #cbd5e1;
      color: #1e293b;
    }
    table.check-table tr:nth-child(even) {
      background-color: #f8fafc;
    }
    .col-item { width: 36px; text-align: center; font-weight: 700; font-family: monospace; }
    .col-bank { width: 30%; font-weight: 600; }
    .col-chkno { width: 18%; font-family: 'Courier New', monospace; font-weight: 700; color: #002b66; }
    .col-issuer { width: 28%; }
    .col-amount { width: 20%; text-align: right; font-family: 'Courier New', monospace; font-weight: 800; font-size: 11.5px; }
    .total-row {
      background: #e2e8f0 !important;
      font-weight: 800;
      border-top: 2px solid #002b66;
    }
    .words-box {
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 14px;
    }
    .words-label {
      font-size: 9px;
      font-weight: 800;
      color: #475569;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 2px;
    }
    .words-text {
      font-size: 11px;
      font-weight: 800;
      color: #002b66;
      text-transform: uppercase;
      line-height: 1.4;
    }
    .bottom-grid {
      display: grid;
      grid-template-columns: 1.1fr 1fr;
      gap: 14px;
      margin-bottom: 12px;
    }
    .sig-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 14px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 110px;
    }
    .sig-line {
      border-bottom: 1.5px solid #0f172a;
      width: 80%;
      margin: 32px auto 4px auto;
    }
    .val-box {
      border: 1.5px dashed #002b66;
      background: #f8fafc;
      border-radius: 6px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .val-content {
      font-family: 'Courier New', monospace;
      font-size: 10px;
      font-weight: 800;
      color: #002b66;
      background: #ffffff;
      border: 1px solid #94a3b8;
      border-radius: 4px;
      padding: 8px;
      text-align: center;
      line-height: 1.45;
    }
    .footer-microprint {
      border-top: 1px solid #e2e8f0;
      padding-top: 8px;
      font-size: 8px;
      color: #64748b;
      text-align: center;
      letter-spacing: 0.5px;
    }
  </style>
</head>
<body>
  <div class="slip-container">
    <!-- Header -->
    <div class="header-bar">
      <div class="brand-section">
        <div class="brand-logo">M</div>
        <div>
          <h1 class="brand-title">Metrobank</h1>
          <div class="brand-subtitle">METROPOLITAN BANK &amp; TRUST COMPANY · PHILIPPINES</div>
          <div class="brand-insurance">Member: PDIC · Maximum Deposit Insurance Per Depositor ₱500,000</div>
        </div>
      </div>

      <div>
        <div class="slip-badge">CHECK DEPOSIT SLIP</div>
        <div class="slip-meta">
          <div>REF: <strong>${data.slipNumber}</strong></div>
          <div>CURRENCY: <strong>PHP (₱)</strong></div>
        </div>
      </div>
    </div>

    <!-- Account Details -->
    <div class="account-grid">
      <div>
        <div class="field-label">Date of Deposit</div>
        <div class="field-val-primary">${formattedDate}</div>
        <div class="field-val-sub">PCHC Clearing Cycle Cut-off</div>
      </div>

      <div>
        <div class="field-label">Account Name / Title</div>
        <div class="field-val-primary" style="text-transform: uppercase;">${data.accountName}</div>
        <div class="field-val-sub" style="color: #002b66; font-weight: 700;">${data.accountType}</div>
      </div>

      <div>
        <div class="field-label">Metrobank Account Number (13 Digits)</div>
        <div style="margin-top: 4px;">
          ${renderAccountDigitBoxes(data.accountNumber)}
        </div>
        <div class="field-val-sub">${data.targetBranch}</div>
      </div>
    </div>

    <!-- Checks Breakdown Table -->
    <table class="check-table">
      <thead>
        <tr>
          <th class="col-item">#</th>
          <th class="col-bank">DRAWEE BANK &amp; BRANCH</th>
          <th class="col-chkno">CHECK NUMBER</th>
          <th class="col-issuer">DRAWER / ISSUER NAME</th>
          <th class="col-amount">AMOUNT (PHP ₱)</th>
        </tr>
      </thead>
      <tbody>
        ${data.checks.map((chk, i) => `
          <tr>
            <td class="col-item">${(i + 1).toString().padStart(2, '0')}</td>
            <td class="col-bank">
              <strong>${chk.bankName}</strong>
              ${chk.branch ? `<br/><span style="font-size: 8.5px; color: #64748b;">${chk.branch}</span>` : ''}
            </td>
            <td class="col-chkno">${chk.checkNumber}</td>
            <td class="col-issuer">${chk.issuerName}</td>
            <td class="col-amount">₱${chk.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          </tr>
        `).join('')}

        <!-- Blank rows to simulate standard bank slip layout -->
        ${Array.from({ length: Math.max(0, minRows - data.checks.length) }).map((_, i) => `
          <tr style="color: #94a3b8;">
            <td class="col-item">${(data.checks.length + i + 1).toString().padStart(2, '0')}</td>
            <td class="col-bank">-</td>
            <td class="col-chkno">-</td>
            <td class="col-issuer">-</td>
            <td class="col-amount">₱0.00</td>
          </tr>
        `).join('')}
      </tbody>
      <tfoot>
        <tr class="total-row">
          <td colspan="4" style="text-align: right; padding: 9px 12px; font-size: 11px; color: #002b66; text-transform: uppercase;">
            TOTAL CHECKS AMOUNT (${data.checks.length} ${data.checks.length === 1 ? 'CHECK' : 'CHECKS'}):
          </td>
          <td class="col-amount" style="font-size: 13px; color: #002b66; border: 1.5px solid #002b66;">
            ₱${totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </td>
        </tr>
      </tfoot>
    </table>

    <!-- Amount In Words -->
    <div class="words-box">
      <div class="words-label">TOTAL AMOUNT IN WORDS (PESOS):</div>
      <div class="words-text">${totalWords}</div>
    </div>

    <!-- Signatures and Machine Validation -->
    <div class="bottom-grid">
      <div class="sig-box">
        <div>
          <div class="field-label">Depositor's Declaration &amp; Signature</div>
          <div style="font-size: 8.5px; color: #64748b; margin-top: 2px;">
            Checks are received as collection items subject to final payment and clearing per Bangko Sentral ng Pilipinas &amp; PCHC rules.
          </div>
        </div>

        <div>
          <div class="sig-line"></div>
          <div style="text-align: center; font-weight: 800; font-size: 10.5px; text-transform: uppercase; color: #0f172a;">
            ${data.depositorName}
          </div>
          <div style="text-align: center; font-size: 8.5px; color: #64748b;">
            SIGNATURE OVER PRINTED NAME · TEL: ${data.depositorPhone}
          </div>
        </div>
      </div>

      <div class="val-box">
        <div>
          <div class="field-label">For Metrobank Teller &amp; Machine Validation Only</div>
          <div style="font-size: 8.5px; color: #64748b; margin-top: 2px;">
            Do not write or stamp below this line
          </div>
        </div>

        <div class="val-content">
          <div>* MBTC PHILIPPINES TELLER VALIDATION *</div>
          <div>DATE: ${data.depositDate} · BR: 007 MAKATI</div>
          <div>TXN: #${txnNumber} · SEQ: 00${data.checks.length} · ITEMS: ${data.checks.length}</div>
          <div style="color: #002b66; font-size: 11px; margin-top: 2px;">
            CR: PHP ₱${totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
      </div>
    </div>

    <!-- Microprint Footer -->
    <div class="footer-microprint">
      METROPOLITAN BANK &amp; TRUST COMPANY (METROBANK) · REGULATED BY BANGKO SENTRAL NG PILIPINAS (BSP) · PCHC FORM MBTC-DS-2026
    </div>
  </div>

  <script>
    // Auto-trigger print when loaded inside an isolated printing iframe
    window.onload = function() {
      // Small pause to ensure full font rendering
      setTimeout(function() {
        window.focus();
        window.print();
      }, 300);
    };
  </script>
</body>
</html>`;
}

/**
 * Triggers printing using an isolated hidden iframe
 * Falls back to window.print() if iframe printing fails or is blocked
 */
export function printMetrobankDepositSlip(data: PrintDepositSlipData): void {
  const html = generateMetrobankDepositSlipHtml(data);

  try {
    let iframe = document.getElementById('metrobank-print-iframe') as HTMLIFrameElement | null;
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.id = 'metrobank-print-iframe';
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
        } catch (e) {
          console.warn('Iframe print error, falling back to window.print():', e);
          window.print();
        }
      }, 350);
      return;
    }
  } catch (err) {
    console.warn('Could not print via isolated iframe, falling back to standard print:', err);
  }

  // Fallback
  window.print();
}

/**
 * Downloads the printable deposit slip as a standalone HTML file
 */
export function downloadMetrobankDepositSlip(data: PrintDepositSlipData): void {
  const html = generateMetrobankDepositSlipHtml(data);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Metrobank_Deposit_Slip_${data.slipNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
