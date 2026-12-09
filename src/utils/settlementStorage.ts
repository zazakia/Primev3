/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { PaymentMatchProposal, CustomerLedgerEntry, ProposedInvoiceAllocation } from '../types/settlement';
import { SalesOrder } from '../types/salesOrder';
import { BankCheckRecord } from '../types/check';

const PROPOSALS_STORAGE_KEY = 'pcmc_payment_proposals_v1';
const LEDGER_STORAGE_KEY = 'pcmc_customer_ledger_v1';

export function getStoredProposals(): PaymentMatchProposal[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PROPOSALS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to get stored payment proposals:', e);
    return [];
  }
}

export function saveStoredProposals(proposals: PaymentMatchProposal[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PROPOSALS_STORAGE_KEY, JSON.stringify(proposals));
  } catch (e) {
    console.error('Failed to save stored payment proposals:', e);
  }
}

export function getStoredLedger(): CustomerLedgerEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LEDGER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to get stored ledger:', e);
    return [];
  }
}

export function saveStoredLedger(ledger: CustomerLedgerEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(ledger));
  } catch (e) {
    console.error('Failed to save stored ledger:', e);
  }
}

/**
 * Intelligent algorithm proposing matches between checks/cash and open sales orders.
 */
export function generateProposalForCheck(
  check: BankCheckRecord,
  openOrders: SalesOrder[],
  encoderName = 'Cashier Desk'
): PaymentMatchProposal {
  const checkAmt = Number(check.amount) || 0;
  const memo = (check.remarks || '').toLowerCase();
  const issuer = (check.issuerName || '').toLowerCase();

  // 1. Check for exact match net of 1% BIR Form 2307 withholding
  const matchWithholding = openOrders.find((order) => {
    const net = order.netReceivableAmount || Math.round(order.totalAmount * 0.99 * 100) / 100;
    const diff = Math.abs(net - checkAmt);
    return diff < 1.0;
  });

  if (matchWithholding) {
    const withholdingTax = Math.round(matchWithholding.totalAmount * 0.01 * 100) / 100;
    return {
      id: `prop-auto-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      paymentReference: `${check.bankName} Check #${check.checkNumber}`,
      paymentMethod: 'check',
      checkId: check.id,
      checkNumber: check.checkNumber,
      payerName: check.issuerName,
      payerCompany: matchWithholding.clientCompany,
      paymentAmount: checkAmt,
      branchId: check.branchId || matchWithholding.branchId || 'davao_main',
      bankName: check.bankName,
      allocations: [
        {
          orderId: matchWithholding.id,
          orderNumber: matchWithholding.orderNumber,
          clientPoNumber: matchWithholding.clientPoNumber,
          invoiceDate: matchWithholding.orderDate,
          grossAmount: matchWithholding.totalAmount,
          withholdingTaxAmount: withholdingTax,
          appliedCashAmount: checkAmt,
          remainingOrderBalance: 0,
        },
      ],
      totalAppliedAmount: checkAmt,
      unappliedAmount: 0,
      matchType: 'withholding_2307',
      matchConfidence: 98,
      matchReason: `Matches ${matchWithholding.orderNumber} (${matchWithholding.clientCompany}) exactly net of 1% BIR Form 2307 withholding tax (₱${withholdingTax.toLocaleString('en-PH', { minimumFractionDigits: 2 })}).`,
      totalWithholdingTax: withholdingTax,
      bir2307Status: 'pending_certificate',
      requiresFourEyesApproval: checkAmt >= 100000,
      status: 'proposed',
      encodedBy: encoderName,
      encodedAt: new Date().toISOString(),
    };
  }

  // 2. Check for exact gross match
  const matchExactGross = openOrders.find((order) => Math.abs(order.totalAmount - checkAmt) < 1.0);
  if (matchExactGross) {
    return {
      id: `prop-auto-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      paymentReference: `${check.bankName} Check #${check.checkNumber}`,
      paymentMethod: 'check',
      checkId: check.id,
      checkNumber: check.checkNumber,
      payerName: check.issuerName,
      payerCompany: matchExactGross.clientCompany,
      paymentAmount: checkAmt,
      branchId: check.branchId || matchExactGross.branchId || 'davao_main',
      bankName: check.bankName,
      allocations: [
        {
          orderId: matchExactGross.id,
          orderNumber: matchExactGross.orderNumber,
          clientPoNumber: matchExactGross.clientPoNumber,
          invoiceDate: matchExactGross.orderDate,
          grossAmount: matchExactGross.totalAmount,
          withholdingTaxAmount: 0,
          appliedCashAmount: checkAmt,
          remainingOrderBalance: 0,
        },
      ],
      totalAppliedAmount: checkAmt,
      unappliedAmount: 0,
      matchType: 'exact_single',
      matchConfidence: 95,
      matchReason: `Exact gross payment amount matching ${matchExactGross.orderNumber} for ${matchExactGross.clientCompany}.`,
      totalWithholdingTax: 0,
      bir2307Status: 'exempt',
      requiresFourEyesApproval: checkAmt >= 100000,
      status: 'proposed',
      encodedBy: encoderName,
      encodedAt: new Date().toISOString(),
    };
  }

  // 3. Fallback: match by company or memo reference
  const candidate = openOrders.find(
    (o) =>
      (check.matchedSalesOrderId && o.orderNumber === check.matchedSalesOrderId) ||
      (memo && memo.includes(o.orderNumber.toLowerCase())) ||
      issuer.includes(o.clientCompany.toLowerCase()) ||
      o.clientCompany.toLowerCase().includes(issuer)
  ) || openOrders[0];

  const appliedAmt = candidate ? Math.min(candidate.totalAmount, checkAmt) : checkAmt;
  const unapplied = Math.max(0, checkAmt - appliedAmt);

  return {
    id: `prop-auto-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    paymentReference: `${check.bankName} Check #${check.checkNumber}`,
    paymentMethod: 'check',
    checkId: check.id,
    checkNumber: check.checkNumber,
    payerName: check.issuerName,
    payerCompany: candidate ? candidate.clientCompany : check.issuerName,
    paymentAmount: checkAmt,
    branchId: check.branchId || 'davao_main',
    bankName: check.bankName,
    allocations: candidate
      ? [
          {
            orderId: candidate.id,
            orderNumber: candidate.orderNumber,
            clientPoNumber: candidate.clientPoNumber,
            invoiceDate: candidate.orderDate,
            grossAmount: candidate.totalAmount,
            withholdingTaxAmount: 0,
            appliedCashAmount: appliedAmt,
            remainingOrderBalance: Math.max(0, candidate.totalAmount - appliedAmt),
          },
        ]
      : [],
    totalAppliedAmount: appliedAmt,
    unappliedAmount: unapplied,
    matchType: candidate && appliedAmt < candidate.totalAmount ? 'partial_payment' : 'historical_pattern',
    matchConfidence: candidate ? 78 : 45,
    matchReason: candidate
      ? `Proposed partial application to open order ${candidate.orderNumber} based on customer account history.`
      : 'Unapplied payment awaiting manual accountant invoice selection.',
    totalWithholdingTax: 0,
    bir2307Status: 'exempt',
    requiresFourEyesApproval: checkAmt >= 100000,
    status: 'proposed',
    encodedBy: encoderName,
    encodedAt: new Date().toISOString(),
  };
}

/**
 * Approve and atomically post payment proposal to the customer AR ledger.
 */
export function postPaymentProposalToLedger(
  proposal: PaymentMatchProposal,
  approverName: string,
  approverRole: string,
  currentLedgerOverride?: CustomerLedgerEntry[]
): { updatedProposal: PaymentMatchProposal; newLedgerEntries: CustomerLedgerEntry[] } {
  const isHighValue = proposal.requiresFourEyesApproval;
  let nextStatus = proposal.status;

  let firstApprover = proposal.firstApprover;
  let firstApprovedAt = proposal.firstApprovedAt;
  let secondApprover = proposal.secondApprover;
  let secondApprovedAt = proposal.secondApprovedAt;

  if (isHighValue) {
    if (!firstApprover) {
      firstApprover = `${approverName} (${approverRole})`;
      firstApprovedAt = new Date().toISOString();
      nextStatus = 'approved';
    } else if (!secondApprover && firstApprover !== `${approverName} (${approverRole})`) {
      secondApprover = `${approverName} (${approverRole})`;
      secondApprovedAt = new Date().toISOString();
      nextStatus = 'posted';
    } else {
      nextStatus = 'posted';
    }
  } else {
    firstApprover = `${approverName} (${approverRole})`;
    firstApprovedAt = new Date().toISOString();
    nextStatus = 'posted';
  }

  const updatedProposal: PaymentMatchProposal = {
    ...proposal,
    status: nextStatus,
    firstApprover,
    firstApprovedAt,
    secondApprover,
    secondApprovedAt,
  };

  const newLedgerEntries: CustomerLedgerEntry[] = [];

  // If fully posted, write atomic ledger entries
  if (nextStatus === 'posted') {
    const currentLedger = currentLedgerOverride ?? getStoredLedger();
    const lastBalance = currentLedger.length > 0 ? currentLedger[currentLedger.length - 1].balance : 0;
    let runningBalance = lastBalance;

    // 1. Payment entry
    runningBalance -= proposal.totalAppliedAmount;
    const paymentEntry: CustomerLedgerEntry = {
      id: `ledg-post-${Date.now()}-1`,
      customerName: proposal.payerName,
      companyName: proposal.payerCompany,
      branchId: proposal.branchId,
      date: new Date().toISOString().slice(0, 10),
      referenceNumber: `PMT-${proposal.paymentReference.replace(/[^a-zA-Z0-9-]/g, '_')}`,
      entryType: proposal.paymentMethod === 'check' ? 'payment_check' : 'payment_cash',
      debit: 0,
      credit: proposal.totalAppliedAmount,
      balance: Math.max(0, runningBalance),
      description: `Payment settled via ${proposal.paymentReference} (Approved by ${firstApprover}${secondApprover ? ' & ' + secondApprover : ''})`,
    };
    newLedgerEntries.push(paymentEntry);

    // 2. BIR Form 2307 Creditable Withholding Tax entry if applicable
    if (proposal.totalWithholdingTax > 0) {
      runningBalance -= proposal.totalWithholdingTax;
      const taxEntry: CustomerLedgerEntry = {
        id: `ledg-post-${Date.now()}-2`,
        customerName: proposal.payerName,
        companyName: proposal.payerCompany,
        branchId: proposal.branchId,
        date: new Date().toISOString().slice(0, 10),
        referenceNumber: proposal.bir2307CertificateNumber || `2307-${proposal.allocations[0]?.orderNumber || 'GEN'}`,
        entryType: 'withholding_2307',
        debit: 0,
        credit: proposal.totalWithholdingTax,
        balance: Math.max(0, runningBalance),
        description: `BIR Form 2307 Creditable Withholding Tax Credit (1% EWT - Certificate: ${proposal.bir2307CertificateNumber || 'Pending'})`,
      };
      newLedgerEntries.push(taxEntry);
    }

    if (!currentLedgerOverride) {
      saveStoredLedger([...currentLedger, ...newLedgerEntries]);
    }
  }

  if (!currentLedgerOverride) {
    const currentProposals = getStoredProposals();
    saveStoredProposals(currentProposals.map((p) => (p.id === updatedProposal.id ? updatedProposal : p)));
  }

  return { updatedProposal, newLedgerEntries };
}
