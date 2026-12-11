/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJournalEntryForVerifiedRemittance,
  buildLedgerEntriesForVerifiedRemittance,
  buildNextReceiptNumber,
  buildNextRemittanceNumber,
  buildRemittanceTotals,
  canVerifyRemittance,
  computeAgentPortfolioSummaries,
  computeCustomerArSummaries,
  computeDenominationTotal,
  exportAgentCollectionsCsv,
} from './agentPortalEngine';
import { DEFAULT_CHART_OF_ACCOUNTS } from './accountingEngine';
import { CustomerRecord } from '../types/customer';
import { SalesOrder } from '../types/salesOrder';
import { CustomerLedgerEntry } from '../types/settlement';
import { AgentCollectionRecord, AgentRemittanceBatch } from '../types/agentPortal';

const sampleCustomers: CustomerRecord[] = [
  {
    id: 'cust_1',
    fullName: 'Davao Builders Supply Corp.',
    email: 'ap@davaobuilders.ph',
    phone: '09171234567',
    streetAddress: 'JP Laurel Ave',
    city: 'Davao City',
    stateOrProvince: 'Davao del Sur',
    postalCode: '8000',
    idType: 'TIN',
    idNumber: '123-456-789-000',
    dateOfBirth: '',
    notes: '',
    creditLimit: 500_000,
    assignedAgentUid: 'agent_1',
    assignedAgentName: 'Marco Reyes',
    assignedTerritory: 'Davao North',
    assignedBranchId: 'davao_main',
    collectionFrequency: 'weekly',
    confidenceScore: 98,
    documentSummary: 'Active trade customer',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

const sampleOrders: SalesOrder[] = [
  {
    id: 'so_old',
    orderNumber: 'SO-2026-0001',
    clientPoNumber: 'PO-1',
    clientName: 'Buyer A',
    clientCompany: 'Davao Builders Supply Corp.',
    clientEmail: 'ap@davaobuilders.ph',
    clientPhone: '',
    deliveryAddress: 'Davao',
    city: 'Davao City',
    stateOrProvince: 'Davao del Sur',
    postalCode: '8000',
    orderDate: '2026-09-01',
    requestedDeliveryDate: '2026-09-05',
    paymentTerms: '30 Days',
    status: 'invoiced',
    branchId: 'davao_main',
    lineItems: [],
    subtotal: 89285.71,
    vatRate: 0.12,
    taxAmount: 10714.29,
    discountAmount: 0,
    totalAmount: 100_000,
    notes: '',
    encodedAt: '2026-09-01T00:00:00Z',
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
  },
  {
    id: 'so_recent',
    orderNumber: 'SO-2026-0002',
    clientPoNumber: 'PO-2',
    clientName: 'Buyer A',
    clientCompany: 'Davao Builders Supply Corp.',
    clientEmail: 'ap@davaobuilders.ph',
    clientPhone: '',
    deliveryAddress: 'Davao',
    city: 'Davao City',
    stateOrProvince: 'Davao del Sur',
    postalCode: '8000',
    orderDate: '2026-12-01',
    requestedDeliveryDate: '2026-12-05',
    paymentTerms: '30 Days',
    status: 'approved',
    branchId: 'davao_main',
    lineItems: [],
    subtotal: 133928.57,
    vatRate: 0.12,
    taxAmount: 16071.43,
    discountAmount: 0,
    totalAmount: 150_000,
    notes: '',
    encodedAt: '2026-12-01T00:00:00Z',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
];

const sampleLedger: CustomerLedgerEntry[] = [
  {
    id: 'led_1',
    customerId: 'cust_1',
    customerName: 'Davao Builders Supply Corp.',
    companyName: 'Davao Builders Supply Corp.',
    branchId: 'davao_main',
    date: '2026-10-01',
    referenceNumber: 'OR-1001',
    entryType: 'payment_cash',
    debit: 0,
    credit: 40_000,
    balance: 60_000,
    description: 'Partial payment',
  },
];

const sampleCollections: AgentCollectionRecord[] = [
  {
    id: 'col_1',
    receiptNumber: 'PR-DVO-2026-0001',
    agentUid: 'agent_1',
    agentName: 'Marco Reyes',
    territory: 'Davao North',
    customerId: 'cust_1',
    customerName: 'Davao Builders Supply Corp.',
    branchId: 'davao_main',
    collectionDate: '2026-12-08',
    paymentMethod: 'cash',
    amountCollected: 25_000,
    withholdingTaxAmount: 500,
    totalArCredit: 25_500,
    status: 'collected',
    printCount: 0,
    createdAt: '2026-12-08T08:00:00Z',
    updatedAt: '2026-12-08T08:00:00Z',
  },
  {
    id: 'col_2',
    receiptNumber: 'PR-DVO-2026-0002',
    agentUid: 'agent_1',
    agentName: 'Marco Reyes',
    territory: 'Davao North',
    customerId: 'cust_1',
    customerName: 'Davao Builders Supply Corp.',
    branchId: 'davao_main',
    collectionDate: '2026-12-09',
    paymentMethod: 'check',
    amountCollected: 34_500,
    withholdingTaxAmount: 0,
    totalArCredit: 34_500,
    bankName: 'Metrobank',
    checkNumber: '0048291',
    checkDate: '2026-12-15',
    status: 'collected',
    printCount: 0,
    createdAt: '2026-12-09T09:00:00Z',
    updatedAt: '2026-12-09T09:00:00Z',
  },
];

describe('Agent Portal AR, Collection, Remittance & GL Engine', () => {
  it('computes FIFO customer AR aging, credit utilization, and separates pending unverified collections', () => {
    const summaries = computeCustomerArSummaries(
      sampleCustomers,
      sampleOrders,
      sampleLedger,
      sampleCollections,
      '2026-12-09'
    );
    assert.equal(summaries.length, 1);
    const s = summaries[0];
    assert.equal(s.totalInvoiced, 250_000);
    assert.equal(s.totalSettledAndCollected, 40_000);
    assert.equal(s.outstandingArBalance, 210_000);
    assert.equal(s.pendingUnverifiedCollections, 60_000);
    // 2026-09-01 to 2026-12-09 is 99 days (>90d): 100k - 40k FIFO credit = 60k overdue
    assert.equal(s.over90Bucket, 60_000);
    assert.equal(s.currentBucket, 150_000);
    assert.equal(s.overdueAmount, 60_000);
    assert.equal(s.creditUtilizationPct, 42);
  });

  it('reconciles PHP cash denominations accurately in integer centavos', () => {
    const res = computeDenominationTotal([
      { denomination: 1000, count: 20, subtotal: 0 },
      { denomination: 500, count: 10, subtotal: 0 },
      { denomination: 100, count: -3, subtotal: 0 }, // clamped to 0
    ]);
    assert.equal(res.totalPhp, 25_000);
    assert.equal(res.totalCentavos, 2_500_000);
    assert.equal(res.normalizedRows[2].count, 0);
  });

  it('aggregates remittance totals and enforces separation of duties on verification', () => {
    const totals = buildRemittanceTotals(sampleCollections);
    assert.equal(totals.totalCashAmount, 25_000);
    assert.equal(totals.totalCheckAmount, 34_500);
    assert.equal(totals.totalWithholdingTax, 500);
    assert.equal(totals.totalRemittedAmount, 59_500);
    assert.equal(totals.totalArCredit, 60_000);

    const batch: AgentRemittanceBatch = {
      id: 'rem_1',
      remittanceNumber: 'REM-DVO-2026-0001',
      agentUid: 'agent_1',
      agentName: 'Marco Reyes',
      branchId: 'davao_main',
      remittanceDate: '2026-12-09',
      handoverMethod: 'cashier_desk',
      collectionIds: ['col_1', 'col_2'],
      collectionCount: 2,
      totalCashAmount: totals.totalCashAmount,
      totalCheckAmount: totals.totalCheckAmount,
      totalTransferAmount: totals.totalTransferAmount,
      totalWithholdingTax: totals.totalWithholdingTax,
      totalRemittedAmount: totals.totalRemittedAmount,
      status: 'submitted',
      printCount: 0,
      createdAt: '2026-12-09T10:00:00Z',
      updatedAt: '2026-12-09T10:00:00Z',
    };

    // Self-verification blocked for non-admin
    const selfCheck = canVerifyRemittance({
      remittance: batch,
      verifierRole: 'cashier',
      verifierUid: 'agent_1',
      isBootstrapAdmin: false,
    });
    assert.equal(selfCheck.allowed, false);

    // Agent role cannot verify
    const agentCheck = canVerifyRemittance({
      remittance: batch,
      verifierRole: 'agent',
      verifierUid: 'agent_2',
      isBootstrapAdmin: false,
    });
    assert.equal(agentCheck.allowed, false);

    // Independent cashier allowed
    const cashierCheck = canVerifyRemittance({
      remittance: batch,
      verifierRole: 'cashier',
      verifierUid: 'cashier_1',
      isBootstrapAdmin: false,
    });
    assert.equal(cashierCheck.allowed, true);
  });

  it('builds balanced double-entry GL Journal Entry and append-only AR Ledger entries on remittance verification', () => {
    const totals = buildRemittanceTotals(sampleCollections);
    const batch: AgentRemittanceBatch = {
      id: 'rem_1',
      remittanceNumber: 'REM-DVO-2026-0001',
      agentUid: 'agent_1',
      agentName: 'Marco Reyes',
      branchId: 'davao_main',
      remittanceDate: '2026-12-09',
      handoverMethod: 'cashier_desk',
      collectionIds: ['col_1', 'col_2'],
      collectionCount: 2,
      totalCashAmount: totals.totalCashAmount,
      totalCheckAmount: totals.totalCheckAmount,
      totalTransferAmount: totals.totalTransferAmount,
      totalWithholdingTax: totals.totalWithholdingTax,
      totalRemittedAmount: totals.totalRemittedAmount,
      status: 'submitted',
      printCount: 0,
      createdAt: '2026-12-09T10:00:00Z',
      updatedAt: '2026-12-09T10:00:00Z',
    };

    const je = buildJournalEntryForVerifiedRemittance({
      remittance: batch,
      batchCollections: sampleCollections,
      existingJournalEntries: [],
      verifiedBy: 'Elena Cruz',
      verifiedByUid: 'cashier_1',
      chartOfAccounts: DEFAULT_CHART_OF_ACCOUNTS,
    });

    assert.equal(je.entryNumber, 'JV-2026-0001');
    assert.equal(je.totalDebitCentavos, 6_000_000); // 59,500 + 500 WHT = 60,000.00 PHP
    assert.equal(je.totalCreditCentavos, 6_000_000);
    assert.equal(je.totalDebitCentavos, je.totalCreditCentavos);
    assert.ok(je.lines.some((l) => l.accountCode === '1020' && l.debitCentavos === 5_950_000));
    assert.ok(je.lines.some((l) => l.accountCode === '1320' && l.debitCentavos === 50_000));
    assert.ok(je.lines.some((l) => l.accountCode === '1100' && l.creditCentavos === 6_000_000));

    const ledgerAdds = buildLedgerEntriesForVerifiedRemittance(
      batch,
      sampleCollections,
      sampleLedger
    );
    // 2 payments + 1 BIR 2307 WHT entry = 3 append-only ledger rows
    assert.equal(ledgerAdds.length, 3);
    assert.equal(ledgerAdds[0].entryType, 'payment_cash');
    assert.equal(ledgerAdds[1].entryType, 'withholding_2307');
    assert.equal(ledgerAdds[2].entryType, 'payment_check');
  });

  it('generates sequential receipt & remittance numbers, portfolio summaries, and escaped CSV', () => {
    assert.equal(
      buildNextReceiptNumber(sampleCollections, 'davao_main', 2026),
      'PR-DVO-2026-0003'
    );
    assert.equal(
      buildNextRemittanceNumber([], 'gensan', 2026),
      'REM-GES-2026-0001'
    );

    const arSummaries = computeCustomerArSummaries(
      sampleCustomers,
      sampleOrders,
      sampleLedger,
      sampleCollections,
      '2026-12-09'
    );
    const portfolios = computeAgentPortfolioSummaries(
      [
        {
          uid: 'agent_1',
          displayName: 'Marco Reyes',
          role: 'agent',
          branchId: 'davao_main',
          territory: 'Davao North',
          employeeCode: 'AGT-001',
          status: 'active',
        },
      ],
      arSummaries,
      sampleCollections,
      [],
      '2026-12'
    );
    assert.equal(portfolios[0].assignedCustomerCount, 1);
    assert.equal(portfolios[0].unremittedCashAmount, 25_000);
    assert.equal(portfolios[0].unremittedCheckAmount, 34_500);
    assert.equal(portfolios[0].unremittedTotalAmount, 59_500);

    const csv = exportAgentCollectionsCsv(sampleCollections);
    assert.ok(csv.includes('PR-DVO-2026-0001'));
    assert.ok(csv.includes('Davao Builders Supply Corp.'));
  });
});
