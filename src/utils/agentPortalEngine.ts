/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BranchId, USER_ROLES, UserRole } from '../types/branchesAndRoles';
import { CustomerRecord } from '../types/customer';
import { SalesOrder } from '../types/salesOrder';
import { CustomerLedgerEntry } from '../types/settlement';
import { ChartOfAccount, JournalEntry, JournalEntryLine } from '../types/accounting';
import {
  AgentCollectionRecord,
  AgentPortfolioSummary,
  AgentRemittanceBatch,
  CashDenominationRow,
  CustomerArAgingSummary,
  PH_CASH_DENOMINATIONS,
} from '../types/agentPortal';
import { fromCentavos, toCentavos } from './inventoryEngine';

export interface AgentDirectoryMember {
  uid: string;
  displayName: string;
  role: UserRole;
  branchId: BranchId;
  territory?: string;
  employeeCode?: string;
  status?: 'active' | 'suspended';
}

const EXCLUDED_AR_ORDER_STATUSES = new Set([
  'rejected',
  'cancelled',
  'pending_review',
]);

export function normalizePartyName(name: string | undefined | null): string {
  return (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function daysBetweenIsoDates(fromDate: string, toDate: string): number {
  const fromMs = Date.parse(fromDate);
  const toMs = Date.parse(toDate);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return 0;
  return Math.max(0, Math.floor((toMs - fromMs) / (1000 * 60 * 60 * 24)));
}

/**
 * Computes per-customer AR balance, aging buckets, credit utilization, and open orders.
 * Combines Sales Orders (invoiced/active receivables) against posted Customer Ledger credits
 * and tracks pending unverified field collections separately so cash isn't double-counted.
 */
export function computeCustomerArSummaries(
  customers: CustomerRecord[],
  salesOrders: SalesOrder[],
  ledgerEntries: CustomerLedgerEntry[],
  agentCollections: AgentCollectionRecord[],
  asOfDate: string = new Date().toISOString().slice(0, 10)
): CustomerArAgingSummary[] {
  return customers.map((customer) => {
    const custKey = normalizePartyName(customer.fullName);

    const matchingOrders = salesOrders.filter((order) => {
      if (EXCLUDED_AR_ORDER_STATUSES.has(order.status)) return false;
      const companyKey = normalizePartyName(order.clientCompany);
      const clientKey = normalizePartyName(order.clientName);
      return (
        (custKey.length > 0 && (companyKey === custKey || clientKey === custKey)) ||
        (customer.email &&
          order.clientEmail &&
          customer.email.toLowerCase() === order.clientEmail.toLowerCase())
      );
    });

    const matchingLedger = ledgerEntries.filter((entry) => {
      if (entry.isReversed) return false;
      if (entry.customerId && entry.customerId === customer.id) return true;
      const compKey = normalizePartyName(entry.companyName);
      const nameKey = normalizePartyName(entry.customerName);
      return custKey.length > 0 && (compKey === custKey || nameKey === custKey);
    });

    const matchingCollections = agentCollections.filter(
      (col) =>
        col.status !== 'voided' &&
        (col.customerId === customer.id ||
          (custKey.length > 0 && normalizePartyName(col.customerName) === custKey))
    );

    const orderDebitCentavos = matchingOrders.reduce(
      (sum, o) => sum + toCentavos(o.netReceivableAmount ?? o.totalAmount),
      0
    );
    const ledgerDebitCentavos = matchingLedger.reduce(
      (sum, e) => sum + toCentavos(e.debit),
      0
    );
    const ledgerCreditCentavos = matchingLedger.reduce(
      (sum, e) => sum + toCentavos(e.credit),
      0
    );

    // Avoid double-counting verified collections that already wrote a ledger credit
    const unlinkedVerifiedCollectionCentavos = matchingCollections
      .filter((c) => c.status === 'verified_posted' && !c.linkedLedgerEntryId)
      .reduce((sum, c) => sum + toCentavos(c.totalArCredit), 0);

    const pendingUnverifiedCentavos = matchingCollections
      .filter((c) => c.status === 'collected' || c.status === 'remitted')
      .reduce((sum, c) => sum + toCentavos(c.totalArCredit), 0);

    // Use the higher of sales-order debits vs explicit ledger debits as gross billed AR
    const totalInvoicedCentavos = Math.max(orderDebitCentavos, ledgerDebitCentavos);
    const totalSettledCentavos = ledgerCreditCentavos + unlinkedVerifiedCollectionCentavos;
    const outstandingCentavos = Math.max(0, totalInvoicedCentavos - totalSettledCentavos);

    // FIFO aging allocation: apply credits to oldest orders first
    const sortedOrders = [...matchingOrders].sort((a, b) =>
      (a.orderDate || '').localeCompare(b.orderDate || '')
    );

    let remainingCreditCentavos = totalSettledCentavos;
    let currentCentavos = 0;
    let d31To60Centavos = 0;
    let d61To90Centavos = 0;
    let over90Centavos = 0;

    const openOrders: CustomerArAgingSummary['openOrders'] = [];

    for (const order of sortedOrders) {
      const grossCentavos = toCentavos(order.netReceivableAmount ?? order.totalAmount);
      const applied = Math.min(grossCentavos, remainingCreditCentavos);
      remainingCreditCentavos -= applied;
      const openCentavos = Math.max(0, grossCentavos - applied);
      const ageDays = daysBetweenIsoDates(order.orderDate || asOfDate, asOfDate);

      if (openCentavos > 0) {
        if (ageDays <= 30) currentCentavos += openCentavos;
        else if (ageDays <= 60) d31To60Centavos += openCentavos;
        else if (ageDays <= 90) d61To90Centavos += openCentavos;
        else over90Centavos += openCentavos;

        openOrders.push({
          id: order.id,
          orderNumber: order.orderNumber,
          orderDate: order.orderDate,
          totalAmount: fromCentavos(openCentavos),
          ageDays,
          status: order.status,
        });
      }
    }

    // If ledger debits exceeded sales orders, place residual into current bucket
    const bucketSumCentavos =
      currentCentavos + d31To60Centavos + d61To90Centavos + over90Centavos;
    if (outstandingCentavos > bucketSumCentavos) {
      currentCentavos += outstandingCentavos - bucketSumCentavos;
    }

    const overdueCentavos = d31To60Centavos + d61To90Centavos + over90Centavos;
    const creditLimit = Math.max(0, Number(customer.creditLimit || 0));
    const outstandingArBalance = fromCentavos(outstandingCentavos);
    const creditUtilizationPct =
      creditLimit > 0 ? Math.round((outstandingArBalance / creditLimit) * 1000) / 10 : 0;

    const lastCollectionDate = matchingCollections
      .map((c) => c.collectionDate)
      .sort((a, b) => b.localeCompare(a))[0];

    return {
      customerId: customer.id,
      customerName: customer.fullName,
      assignedAgentUid: customer.assignedAgentUid,
      assignedAgentName: customer.assignedAgentName,
      assignedTerritory: customer.assignedTerritory,
      creditLimit,
      openOrdersCount: openOrders.length,
      totalInvoiced: fromCentavos(totalInvoicedCentavos),
      totalSettledAndCollected: fromCentavos(totalSettledCentavos),
      pendingUnverifiedCollections: fromCentavos(pendingUnverifiedCentavos),
      outstandingArBalance,
      currentBucket: fromCentavos(currentCentavos),
      days31To60Bucket: fromCentavos(d31To60Centavos),
      days61To90Bucket: fromCentavos(d61To90Centavos),
      over90Bucket: fromCentavos(over90Centavos),
      overdueAmount: fromCentavos(overdueCentavos),
      creditUtilizationPct,
      lastCollectionDate,
      openOrders: openOrders.reverse(), // newest first for UI convenience
    };
  });
}

/**
 * Aggregates workload, AR portfolio, unremitted field cash/checks, and MTD collections per staff member.
 */
export function computeAgentPortfolioSummaries(
  members: AgentDirectoryMember[],
  customerArSummaries: CustomerArAgingSummary[],
  agentCollections: AgentCollectionRecord[],
  remittances: AgentRemittanceBatch[],
  referenceMonth: string = new Date().toISOString().slice(0, 7)
): AgentPortfolioSummary[] {
  const summaries: AgentPortfolioSummary[] = members
    .filter((m) => m.status !== 'suspended')
    .map((member) => {
      const assigned = customerArSummaries.filter(
        (c) => c.assignedAgentUid === member.uid
      );
      const myCollections = agentCollections.filter(
        (c) => c.agentUid === member.uid && c.status !== 'voided'
      );
      const myRemittances = remittances.filter(
        (r) => r.agentUid === member.uid && r.status !== 'cancelled'
      );

      const totalPortfolioArCentavos = assigned.reduce(
        (s, c) => s + toCentavos(c.outstandingArBalance),
        0
      );
      const overduePortfolioArCentavos = assigned.reduce(
        (s, c) => s + toCentavos(c.overdueAmount),
        0
      );

      const mtdCollectedCentavos = myCollections
        .filter((c) => c.collectionDate.startsWith(referenceMonth))
        .reduce((s, c) => s + toCentavos(c.amountCollected), 0);

      const unremitted = myCollections.filter((c) => c.status === 'collected');
      const unremittedCashCentavos = unremitted
        .filter((c) => c.paymentMethod === 'cash')
        .reduce((s, c) => s + toCentavos(c.amountCollected), 0);
      const unremittedCheckCentavos = unremitted
        .filter((c) => c.paymentMethod === 'check')
        .reduce((s, c) => s + toCentavos(c.amountCollected), 0);
      const unremittedTotalCentavos = unremitted.reduce(
        (s, c) => s + toCentavos(c.amountCollected),
        0
      );

      const pendingRemittanceBatchCount = myRemittances.filter(
        (r) => r.status === 'submitted' || r.status === 'discrepancy_flagged'
      ).length;

      const verifiedRemittedCentavos = myRemittances
        .filter((r) => r.status === 'verified_received')
        .reduce((s, r) => s + toCentavos(r.totalRemittedAmount), 0);

      return {
        agentUid: member.uid,
        agentName: member.displayName,
        branchId: member.branchId,
        territory: member.territory || 'Unassigned Territory',
        employeeCode: member.employeeCode || '—',
        role: member.role,
        assignedCustomerCount: assigned.length,
        totalPortfolioAr: fromCentavos(totalPortfolioArCentavos),
        overduePortfolioAr: fromCentavos(overduePortfolioArCentavos),
        mtdCollectedAmount: fromCentavos(mtdCollectedCentavos),
        unremittedCashAmount: fromCentavos(unremittedCashCentavos),
        unremittedCheckAmount: fromCentavos(unremittedCheckCentavos),
        unremittedTotalAmount: fromCentavos(unremittedTotalCentavos),
        unremittedCount: unremitted.length,
        pendingRemittanceBatchCount,
        verifiedRemittedTotal: fromCentavos(verifiedRemittedCentavos),
      };
    });

  return summaries.sort((a, b) => {
    // Field agents first, then by assigned accounts / portfolio AR
    if (a.role === 'agent' && b.role !== 'agent') return -1;
    if (b.role === 'agent' && a.role !== 'agent') return 1;
    if (b.assignedCustomerCount !== a.assignedCustomerCount) {
      return b.assignedCustomerCount - a.assignedCustomerCount;
    }
    return b.totalPortfolioAr - a.totalPortfolioAr;
  });
}

export function createEmptyDenominationRows(): CashDenominationRow[] {
  return PH_CASH_DENOMINATIONS.map((denomination) => ({
    denomination,
    count: 0,
    subtotal: 0,
  }));
}

export function computeDenominationTotal(rows: CashDenominationRow[]): {
  totalCentavos: number;
  totalPhp: number;
  normalizedRows: CashDenominationRow[];
} {
  let totalCentavos = 0;
  const normalizedRows = rows.map((row) => {
    const safeCount = Math.max(0, Math.floor(Number(row.count) || 0));
    const safeDenom = Math.max(0, Number(row.denomination) || 0);
    const subCentavos = toCentavos(safeDenom) * safeCount;
    totalCentavos += subCentavos;
    return {
      denomination: safeDenom,
      count: safeCount,
      subtotal: fromCentavos(subCentavos),
    };
  });
  return {
    totalCentavos,
    totalPhp: fromCentavos(totalCentavos),
    normalizedRows,
  };
}

export function buildRemittanceTotals(collections: AgentCollectionRecord[]): {
  totalCashAmount: number;
  totalCheckAmount: number;
  totalTransferAmount: number;
  totalWithholdingTax: number;
  totalRemittedAmount: number;
  totalArCredit: number;
} {
  let cashC = 0;
  let checkC = 0;
  let transferC = 0;
  let whtC = 0;

  for (const col of collections) {
    const amtC = toCentavos(col.amountCollected);
    whtC += toCentavos(col.withholdingTaxAmount);
    if (col.paymentMethod === 'cash') cashC += amtC;
    else if (col.paymentMethod === 'check') checkC += amtC;
    else transferC += amtC;
  }

  const remittedC = cashC + checkC + transferC;
  return {
    totalCashAmount: fromCentavos(cashC),
    totalCheckAmount: fromCentavos(checkC),
    totalTransferAmount: fromCentavos(transferC),
    totalWithholdingTax: fromCentavos(whtC),
    totalRemittedAmount: fromCentavos(remittedC),
    totalArCredit: fromCentavos(remittedC + whtC),
  };
}

/**
 * Separation-of-duties guard for Cashier / Accountant remittance verification.
 * Non-admin staff with verification authority cannot verify their own remittance batch.
 */
export function canVerifyRemittance(params: {
  remittance: AgentRemittanceBatch;
  verifierRole: UserRole;
  verifierUid: string;
  isBootstrapAdmin?: boolean;
}): { allowed: boolean; reason?: string } {
  const { remittance, verifierRole, verifierUid, isBootstrapAdmin } = params;
  if (remittance.status === 'verified_received' || remittance.status === 'cancelled') {
    return { allowed: false, reason: 'This remittance batch is already finalized.' };
  }
  const roleDef = USER_ROLES[verifierRole];
  if (!isBootstrapAdmin && !roleDef?.canVerifyRemittances) {
    return {
      allowed: false,
      reason: 'Only Cashiers, Accountants, Managers, or Administrators can verify remittances.',
    };
  }
  if (!isBootstrapAdmin && remittance.agentUid === verifierUid) {
    return {
      allowed: false,
      reason: 'Separation of duties: the submitting agent cannot self-verify their own remittance.',
    };
  }
  return { allowed: true };
}

export function buildNextReceiptNumber(
  existingCollections: AgentCollectionRecord[],
  branchId: BranchId,
  year: number = new Date().getFullYear()
): string {
  const code = branchId === 'gensan' ? 'GES' : 'DVO';
  const prefix = `PR-${code}-${year}-`;
  let maxSeq = 0;
  for (const col of existingCollections) {
    if (col.receiptNumber.startsWith(prefix)) {
      const seq = Number.parseInt(col.receiptNumber.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function buildNextRemittanceNumber(
  existingRemittances: AgentRemittanceBatch[],
  branchId: BranchId,
  year: number = new Date().getFullYear()
): string {
  const code = branchId === 'gensan' ? 'GES' : 'DVO';
  const prefix = `REM-${code}-${year}-`;
  let maxSeq = 0;
  for (const rem of existingRemittances) {
    if (rem.remittanceNumber.startsWith(prefix)) {
      const seq = Number.parseInt(rem.remittanceNumber.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

/**
 * Generates append-only CustomerLedgerEntry credits when a remittance batch is verified by Cashier/Accounting.
 */
export function buildLedgerEntriesForVerifiedRemittance(
  remittance: AgentRemittanceBatch,
  batchCollections: AgentCollectionRecord[],
  existingLedger: CustomerLedgerEntry[]
): CustomerLedgerEntry[] {
  const nowIso = new Date().toISOString();
  const runningBalanceByCustomer = new Map<string, number>();

  for (const entry of existingLedger) {
    if (entry.isReversed) continue;
    const key = normalizePartyName(entry.companyName || entry.customerName);
    const prev = runningBalanceByCustomer.get(key) ?? 0;
    runningBalanceByCustomer.set(
      key,
      prev + toCentavos(entry.debit) - toCentavos(entry.credit)
    );
  }

  const created: CustomerLedgerEntry[] = [];

  for (const col of batchCollections) {
    const key = normalizePartyName(col.customerName);
    const currentBalC = runningBalanceByCustomer.get(key) ?? 0;
    const payC = toCentavos(col.amountCollected);
    const nextBalC = Math.max(0, currentBalC - payC);
    runningBalanceByCustomer.set(key, nextBalC);

    const entryType: CustomerLedgerEntry['entryType'] =
      col.paymentMethod === 'check' ? 'payment_check' : 'payment_cash';

    created.push({
      id: `led_rem_${col.id}`,
      customerId: col.customerId,
      customerName: col.customerName,
      companyName: col.customerName,
      branchId: col.branchId,
      date: remittance.remittanceDate,
      referenceNumber: `${col.receiptNumber} / ${remittance.remittanceNumber}`,
      entryType,
      debit: 0,
      credit: fromCentavos(payC),
      balance: fromCentavos(nextBalC),
      description: `Agent remittance (${remittance.agentName}) via ${col.paymentMethod.replace('_', ' ')}${
        col.checkNumber ? ` · Check #${col.checkNumber}` : ''
      }`,
    });

    const whtC = toCentavos(col.withholdingTaxAmount);
    if (whtC > 0) {
      const afterWhtC = Math.max(0, nextBalC - whtC);
      runningBalanceByCustomer.set(key, afterWhtC);
      created.push({
        id: `led_wht_${col.id}`,
        customerId: col.customerId,
        customerName: col.customerName,
        companyName: col.customerName,
        branchId: col.branchId,
        date: remittance.remittanceDate,
        referenceNumber: col.bir2307CertificateNumber || col.receiptNumber,
        entryType: 'withholding_2307',
        debit: 0,
        credit: fromCentavos(whtC),
        balance: fromCentavos(afterWhtC),
        description: `BIR 2307 Creditable Withholding Tax remitted via ${remittance.remittanceNumber}`,
      });
    }
  }

  return created;
}

function resolveAccountName(
  coa: ChartOfAccount[],
  code: string,
  fallback: string
): string {
  return coa.find((a) => a.code === code)?.name || fallback;
}

/**
 * Generates a guaranteed-balanced Double-Entry General Ledger Journal Entry in integer centavos
 * when a Cashier/Accountant verifies an Agent Remittance batch.
 *
 * Debits:
 *  - 1010 Cash in Bank (direct bank deposits, bank transfers, e-wallets)
 *  - 1020 Petty Cash & Undeposited Funds (cash & checks turned over to cashier desk / branch vault)
 *  - 1320 Creditable Withholding Tax (BIR 2307) (if any WHT credits included)
 * Credit:
 *  - 1100 Accounts Receivable - Trade (total AR cleared across all collections in the batch)
 */
export function buildJournalEntryForVerifiedRemittance(params: {
  remittance: AgentRemittanceBatch;
  batchCollections: AgentCollectionRecord[];
  existingJournalEntries: JournalEntry[];
  verifiedBy: string;
  verifiedByUid: string;
  chartOfAccounts: ChartOfAccount[];
}): JournalEntry {
  const {
    remittance,
    batchCollections,
    existingJournalEntries,
    verifiedBy,
    verifiedByUid,
    chartOfAccounts,
  } = params;

  const year = remittance.remittanceDate.slice(0, 4) || String(new Date().getFullYear());
  const periodKey = remittance.remittanceDate.slice(0, 7);
  const prefix = `JV-${year}-`;
  let maxSeq = 0;
  for (const je of existingJournalEntries) {
    if (je.entryNumber.startsWith(prefix)) {
      const seq = Number.parseInt(je.entryNumber.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  const entryNumber = `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;

  const cashC = toCentavos(remittance.totalCashAmount);
  const checkC = toCentavos(remittance.totalCheckAmount);
  const transferC = toCentavos(remittance.totalTransferAmount);
  const whtC = toCentavos(remittance.totalWithholdingTax);

  const isDirectBankDeposit = remittance.handoverMethod === 'bank_deposit';
  const bankDebitC = isDirectBankDeposit ? cashC + checkC + transferC : transferC;
  const undepositedDebitC = isDirectBankDeposit ? 0 : cashC + checkC;
  const totalArCreditC = bankDebitC + undepositedDebitC + whtC;

  const lines: JournalEntryLine[] = [];

  if (undepositedDebitC > 0) {
    lines.push({
      accountCode: '1020',
      accountName: resolveAccountName(
        chartOfAccounts,
        '1020',
        'Petty Cash & Undeposited Funds'
      ),
      description: `Agent remittance cash/checks received (${remittance.remittanceNumber})`,
      debitCentavos: undepositedDebitC,
      creditCentavos: 0,
      partnerName: remittance.agentName,
    });
  }

  if (bankDebitC > 0) {
    lines.push({
      accountCode: '1010',
      accountName: resolveAccountName(
        chartOfAccounts,
        '1010',
        'Cash in Bank - Metrobank PHP'
      ),
      description: `Agent bank transfer / direct deposit remittance (${remittance.remittanceNumber})`,
      debitCentavos: bankDebitC,
      creditCentavos: 0,
      partnerName: remittance.agentName,
    });
  }

  if (whtC > 0) {
    lines.push({
      accountCode: '1320',
      accountName: resolveAccountName(
        chartOfAccounts,
        '1320',
        'Creditable Withholding Tax (BIR 2307)'
      ),
      description: `BIR Form 2307 CWT credits turned over (${remittance.remittanceNumber})`,
      debitCentavos: whtC,
      creditCentavos: 0,
      partnerName: remittance.agentName,
    });
  }

  // Group AR credits by customer when <= 20 distinct customers so sub-ledger is crisp & within 30-line rule limit
  const customerCreditMap = new Map<string, number>();
  for (const col of batchCollections) {
    const prev = customerCreditMap.get(col.customerName) ?? 0;
    customerCreditMap.set(
      col.customerName,
      prev + toCentavos(col.amountCollected) + toCentavos(col.withholdingTaxAmount)
    );
  }

  const arName = resolveAccountName(chartOfAccounts, '1100', 'Accounts Receivable - Trade');
  const summedCustomerC = Array.from(customerCreditMap.values()).reduce((s, v) => s + v, 0);

  if (customerCreditMap.size > 0 && customerCreditMap.size <= 20 && summedCustomerC === totalArCreditC) {
    for (const [customerName, creditC] of customerCreditMap.entries()) {
      if (creditC <= 0) continue;
      lines.push({
        accountCode: '1100',
        accountName: arName,
        description: `AR collection cleared via ${remittance.remittanceNumber}`,
        debitCentavos: 0,
        creditCentavos: creditC,
        partnerName: customerName,
      });
    }
  } else {
    lines.push({
      accountCode: '1100',
      accountName: arName,
      description: `Trade AR cleared by ${remittance.agentName} (${remittance.collectionCount} receipts)`,
      debitCentavos: 0,
      creditCentavos: totalArCreditC,
      partnerName: remittance.agentName,
    });
  }

  const totalDebitCentavos = lines.reduce((s, l) => s + l.debitCentavos, 0);
  const totalCreditCentavos = lines.reduce((s, l) => s + l.creditCentavos, 0);

  const nowIso = new Date().toISOString();
  return {
    id: `je_rem_${remittance.id}`,
    entryNumber,
    entryDate: remittance.remittanceDate,
    periodKey,
    branchId: remittance.branchId,
    sourceModule: 'ar_settlement',
    sourceDocumentId: remittance.id,
    sourceDocumentNumber: remittance.remittanceNumber,
    memo: `Verified Agent Remittance ${remittance.remittanceNumber} — ${remittance.agentName} (${remittance.collectionCount} receipt${
      remittance.collectionCount === 1 ? '' : 's'
    })`,
    lines,
    totalDebitCentavos,
    totalCreditCentavos,
    status: 'posted',
    createdBy: verifiedBy,
    createdByUid: verifiedByUid,
    approvedBy: verifiedBy,
    printCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportAgentCollectionsCsv(collections: AgentCollectionRecord[]): string {
  const headers = [
    'Receipt Number',
    'Collection Date',
    'Agent Name',
    'Territory',
    'Branch',
    'Customer',
    'Payment Method',
    'Amount Collected (PHP)',
    'BIR 2307 WHT (PHP)',
    'Total AR Credit (PHP)',
    'Check / Reference #',
    'Bank',
    'Status',
    'Remittance Batch #',
    'Verified By',
  ];

  const rows = collections.map((c) => [
    c.receiptNumber,
    c.collectionDate,
    c.agentName,
    c.territory || '',
    c.branchId,
    c.customerName,
    c.paymentMethod,
    c.amountCollected.toFixed(2),
    c.withholdingTaxAmount.toFixed(2),
    c.totalArCredit.toFixed(2),
    c.checkNumber || c.referenceNumber || '',
    c.bankName || '',
    c.status,
    c.remittanceNumber || '',
    c.verifiedBy || '',
  ]);

  return [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\n');
}
