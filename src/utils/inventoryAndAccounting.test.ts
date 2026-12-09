/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyInventoryTransaction,
  buildInventoryValuationSummary,
  buildStarterDistributionCatalog,
  buildStockCardForSku,
  computeMovingWeightedAverage,
  detectExpiryAlerts,
  generateInventoryDocNumber,
  validateInventoryTransactionDraft,
} from './inventoryEngine';
import {
  areBarcodesEquivalent,
  lookupInventoryByCode,
  normalizeBarcodeValue,
  verifyGs1CheckDigit,
} from './barcodeLookup';
import {
  buildApAgingReport,
  buildBalanceSheet,
  buildCashFlowSummary,
  buildIncomeStatement,
  buildJournalEntryForApBill,
  buildJournalEntryForApPayment,
  buildJournalEntryForArSettlement,
  buildJournalEntryForInventoryTransaction,
  buildReversingJournalEntry,
  buildTrialBalance,
  buildVatAndWithholdingReport,
  canPostToAccountingPeriod,
  DEFAULT_CHART_OF_ACCOUNTS,
} from './accountingEngine';
import { generatePrintableDocumentHtml } from './printTransactionForms';
import { InventoryTransaction } from '../types/inventory';
import { AccountingPeriod, ApBill, ApPaymentVoucher, JournalEntry } from '../types/accounting';
import { PaymentMatchProposal } from '../types/settlement';

test('Moving Weighted Average computes exact centavo cost across multiple stock receipts', () => {
  // Start with 10 units @ ₱100.00 (₱1,000.00), receive 10 more @ ₱140.00 (₱1,400.00) -> 20 units @ ₱120.00
  const result = computeMovingWeightedAverage(10, 100_000, 10, 14_000);
  assert.equal(result.newQty, 20);
  assert.equal(result.newTotalValueCentavos, 240_000);
  assert.equal(result.newAvgCostCentavos, 12_000);
});

test('All 4 IN and 4 OUT inventory types update balances, prevent negative stock, and balance GL Trial Balance, P&L & Balance Sheet', () => {
  let items = buildStarterDistributionCatalog();
  // Zero out SKU 1 on Davao & GenSan so we test a clean lifecycle from scratch
  items = items.map((item) =>
    item.id === 'inv_pcmc_001'
      ? {
          ...item,
          balances: {
            davao_main: {
              warehouseCode: 'WH-DVO-01',
              branchId: 'davao_main',
              onHandQty: 0,
              reservedQty: 0,
              movingAvgCostCentavos: 0,
              totalValueCentavos: 0,
              lots: [],
            },
            gensan: {
              warehouseCode: 'WH-GES-02',
              branchId: 'gensan',
              onHandQty: 0,
              reservedQty: 0,
              movingAvgCostCentavos: 0,
              totalValueCentavos: 0,
              lots: [],
            },
          },
        }
      : item
  );

  const transactions: InventoryTransaction[] = [];
  const journals: JournalEntry[] = [];

  const postTx = (draft: Omit<InventoryTransaction, 'id' | 'documentNumber' | 'status' | 'printCount'>) => {
    const docNum = generateInventoryDocNumber(
      draft.transactionType,
      draft.branchId,
      transactions,
      draft.transactionDate
    );
    const txInput: InventoryTransaction = {
      ...draft,
      id: `tx_${transactions.length + 1}`,
      documentNumber: docNum,
      status: 'draft',
      printCount: 0,
    };
    const res = applyInventoryTransaction(txInput, items);
    items = res.updatedItems;
    transactions.push(res.postedTransaction);
    const je = buildJournalEntryForInventoryTransaction(
      res.postedTransaction,
      journals,
      DEFAULT_CHART_OF_ACCOUNTS,
      { autoCreditApDirect: false }
    );
    if (je) {
      assert.equal(je.totalDebitCentavos, je.totalCreditCentavos, `JE for ${docNum} must be balanced`);
      journals.push(je);
    }
    return res.postedTransaction;
  };

  // IN 1: Receive 10 tubs @ ₱2,000 + Receive 10 tubs @ ₱2,400 -> MAC = ₱2,200
  const rr1 = postTx({
    direction: 'in',
    transactionType: 'receive',
    transactionDate: '2026-12-01',
    branchId: 'davao_main',
    warehouseCode: 'WH-DVO-01',
    counterpartyName: 'Prime Nutrition Philippines Inc.',
    vatRate: 0.12,
    subtotalCost: 20_000,
    lines: [
      {
        id: 'l1',
        itemId: 'inv_pcmc_001',
        sku: 'PCMC-WHEY-5LB',
        description: 'Prime Whey Protein Isolate 5lb',
        uom: 'tub',
        quantity: 10,
        unitCost: 2000,
        lineCostTotal: 20_000,
        lotNumber: 'LOT-A1',
        expiryDate: '2027-06-30',
      },
    ],
    encodedBy: 'Encoder 1',
  });
  assert.equal(rr1.documentNumber, 'RR-DVO-2026-0001');

  postTx({
    direction: 'in',
    transactionType: 'receive',
    transactionDate: '2026-12-02',
    branchId: 'davao_main',
    warehouseCode: 'WH-DVO-01',
    counterpartyName: 'Prime Nutrition Philippines Inc.',
    vatRate: 0.12,
    subtotalCost: 24_000,
    lines: [
      {
        id: 'l2',
        itemId: 'inv_pcmc_001',
        sku: 'PCMC-WHEY-5LB',
        description: 'Prime Whey Protein Isolate 5lb',
        uom: 'tub',
        quantity: 10,
        unitCost: 2400,
        lineCostTotal: 24_000,
        lotNumber: 'LOT-A2',
        expiryDate: '2027-09-30',
      },
    ],
    encodedBy: 'Encoder 1',
  });

  const afterReceive = items.find((i) => i.id === 'inv_pcmc_001')!;
  assert.equal(afterReceive.balances.davao_main.onHandQty, 20);
  assert.equal(afterReceive.balances.davao_main.movingAvgCostCentavos, 220_000); // ₱2,200.00

  // Negative Stock Guard: attempting to sell 25 tubs when only 20 available MUST fail validation
  const badOutValidation = validateInventoryTransactionDraft(
    {
      documentNumber: 'DR-DVO-2026-0001',
      direction: 'out',
      transactionType: 'sales',
      transactionDate: '2026-12-03',
      branchId: 'davao_main',
      warehouseCode: 'WH-DVO-01',
      counterpartyName: 'FitZone Davao',
      subtotalCost: 0,
      lines: [
        {
          id: 'bad',
          itemId: 'inv_pcmc_001',
          sku: 'PCMC-WHEY-5LB',
          description: 'Prime Whey Protein Isolate 5lb',
          uom: 'tub',
          quantity: 25,
          unitCost: 2200,
          lineCostTotal: 55_000,
        },
      ],
      encodedBy: 'Encoder 1',
    },
    items
  );
  assert.equal(badOutValidation.valid, false);
  assert.match(badOutValidation.errors[0], /Insufficient available stock/i);

  // OUT 1: Sales 8 tubs @ ₱3,500 selling price (COGS = 8 * ₱2,200 = ₱17,600)
  postTx({
    direction: 'out',
    transactionType: 'sales',
    transactionDate: '2026-12-03',
    branchId: 'davao_main',
    warehouseCode: 'WH-DVO-01',
    counterpartyName: 'FitZone Davao',
    referenceDocumentNumber: 'SO-PCMC-2026-0001',
    vatRate: 0.12,
    subtotalCost: 17_600,
    lines: [
      {
        id: 'l3',
        itemId: 'inv_pcmc_001',
        sku: 'PCMC-WHEY-5LB',
        description: 'Prime Whey Protein Isolate 5lb',
        uom: 'tub',
        quantity: 8,
        unitCost: 2200,
        unitPrice: 3500,
        lineCostTotal: 17_600,
      },
    ],
    encodedBy: 'Encoder 1',
  });

  // IN 2: Customer Return 2 salable tubs
  postTx({
    direction: 'in',
    transactionType: 'customer_return',
    transactionDate: '2026-12-04',
    branchId: 'davao_main',
    warehouseCode: 'WH-DVO-01',
    counterpartyName: 'FitZone Davao',
    reasonCode: 'Customer Order Return (Salable)',
    vatRate: 0.12,
    subtotalCost: 4_400,
    lines: [
      {
        id: 'l4',
        itemId: 'inv_pcmc_001',
        sku: 'PCMC-WHEY-5LB',
        description: 'Prime Whey Protein Isolate 5lb',
        uom: 'tub',
        quantity: 2,
        unitCost: 2200,
        unitPrice: 3500,
        lineCostTotal: 4_400,
        disposition: 'salable',
      },
    ],
    encodedBy: 'Encoder 1',
  });

  // OUT 2: Return to Supplier 2 tubs
  postTx({
    direction: 'out',
    transactionType: 'return_to_supplier',
    transactionDate: '2026-12-05',
    branchId: 'davao_main',
    warehouseCode: 'WH-DVO-01',
    counterpartyName: 'Prime Nutrition Philippines Inc.',
    reasonCode: 'Supplier Short / Defective Return',
    vatRate: 0.12,
    subtotalCost: 4_400,
    lines: [
      {
        id: 'l5',
        itemId: 'inv_pcmc_001',
        sku: 'PCMC-WHEY-5LB',
        description: 'Prime Whey Protein Isolate 5lb',
        uom: 'tub',
        quantity: 2,
        unitCost: 2200,
        unitPrice: 2200,
        lineCostTotal: 4_400,
      },
    ],
    encodedBy: 'Encoder 1',
  });

  // IN 3: Adjustment In 1 tub
  postTx({
    direction: 'in',
    transactionType: 'adjustment_in',
    transactionDate: '2026-12-05',
    branchId: 'davao_main',
    warehouseCode: 'WH-DVO-01',
    reasonCode: 'Physical Count Variance',
    vatRate: 0,
    subtotalCost: 2_200,
    lines: [
      {
        id: 'l6',
        itemId: 'inv_pcmc_001',
        sku: 'PCMC-WHEY-5LB',
        description: 'Prime Whey Protein Isolate 5lb',
        uom: 'tub',
        quantity: 1,
        unitCost: 2200,
        lineCostTotal: 2_200,
      },
    ],
    encodedBy: 'Manager 1',
  });

  // OUT 3: Adjustment Out 1 tub (spoilage)
  postTx({
    direction: 'out',
    transactionType: 'adjustment_out',
    transactionDate: '2026-12-06',
    branchId: 'davao_main',
    warehouseCode: 'WH-DVO-01',
    reasonCode: 'Damaged / Broken in Warehouse',
    vatRate: 0,
    subtotalCost: 2_200,
    lines: [
      {
        id: 'l7',
        itemId: 'inv_pcmc_001',
        sku: 'PCMC-WHEY-5LB',
        description: 'Prime Whey Protein Isolate 5lb',
        uom: 'tub',
        quantity: 1,
        unitCost: 2200,
        lineCostTotal: 2_200,
      },
    ],
    encodedBy: 'Manager 1',
  });

  // OUT 4 + IN 4: Transfer Out 5 tubs Davao -> GenSan, then Transfer In 5 tubs at GenSan
  const trOut = postTx({
    direction: 'out',
    transactionType: 'transfer_out',
    transactionDate: '2026-12-06',
    branchId: 'davao_main',
    warehouseCode: 'WH-DVO-01',
    counterpartyBranchId: 'gensan',
    counterpartyWarehouseCode: 'WH-GES-02',
    vatRate: 0,
    subtotalCost: 11_000,
    lines: [
      {
        id: 'l8',
        itemId: 'inv_pcmc_001',
        sku: 'PCMC-WHEY-5LB',
        description: 'Prime Whey Protein Isolate 5lb',
        uom: 'tub',
        quantity: 5,
        unitCost: 2200,
        lineCostTotal: 11_000,
      },
    ],
    encodedBy: 'Encoder 1',
  });
  assert.equal(trOut.transferState, 'in_transit');

  postTx({
    direction: 'in',
    transactionType: 'transfer_in',
    transactionDate: '2026-12-07',
    branchId: 'gensan',
    warehouseCode: 'WH-GES-02',
    counterpartyBranchId: 'davao_main',
    counterpartyWarehouseCode: 'WH-DVO-01',
    referenceDocumentId: trOut.id,
    referenceDocumentNumber: trOut.documentNumber,
    vatRate: 0,
    subtotalCost: 11_000,
    lines: [
      {
        id: 'l9',
        itemId: 'inv_pcmc_001',
        sku: 'PCMC-WHEY-5LB',
        description: 'Prime Whey Protein Isolate 5lb',
        uom: 'tub',
        quantity: 5,
        unitCost: 2200,
        lineCostTotal: 11_000,
      },
    ],
    encodedBy: 'GenSan Clerk',
  });

  // Final qty check: Davao = 20 - 8 + 2 - 2 + 1 - 1 - 5 = 7; GenSan = 5
  const finalSku = items.find((i) => i.id === 'inv_pcmc_001')!;
  assert.equal(finalSku.balances.davao_main.onHandQty, 7);
  assert.equal(finalSku.balances.gensan.onHandQty, 5);

  // Stock Card & Valuation Summary verification (newest on top by default, oldest at bottom)
  const davaoCard = buildStockCardForSku('inv_pcmc_001', 'davao_main', transactions);
  assert.equal(davaoCard.length, 8);
  assert.equal(davaoCard[0].runningQty, 7);
  assert.ok(davaoCard[0].transactionDate >= davaoCard[davaoCard.length - 1].transactionDate);
  const davaoCardOldestFirst = buildStockCardForSku(
    'inv_pcmc_001',
    'davao_main',
    transactions,
    'oldest_first'
  );
  assert.equal(davaoCardOldestFirst[davaoCardOldestFirst.length - 1].runningQty, 7);
  assert.equal(davaoCard[0].transactionId, davaoCardOldestFirst[davaoCardOldestFirst.length - 1].transactionId);

  const valuation = buildInventoryValuationSummary(items, transactions, 'davao_main');
  const skuValRow = valuation.find((r) => r.itemId === 'inv_pcmc_001')!;
  assert.equal(skuValRow.receiveQty, 20);
  assert.equal(skuValRow.salesQty, 8);
  assert.equal(skuValRow.transferOutQty, 5);
  assert.equal(skuValRow.endingQty, 7);

  // Add AP Supplier Bill (3-way match to RR1), AP Payment Voucher, and AR Settlement with BIR 2307
  const apBill: ApBill = {
    id: 'ap_1',
    billNumber: 'AP-2026-0001',
    supplierInvoiceNumber: 'SI-99201',
    supplierId: 'sup_prime_nutri',
    supplierName: 'Prime Nutrition Philippines Inc.',
    branchId: 'davao_main',
    billDate: '2026-12-01',
    dueDate: '2026-12-31',
    linkedReceiveTransactionId: rr1.id,
    linkedReceiveDocNumber: rr1.documentNumber,
    lines: [{ description: 'Whey 10 tubs', quantity: 10, unitCost: 2000, amount: 20_000 }],
    subtotal: 20_000,
    vatRate: 0.12,
    vatAmount: 2_400,
    ewtRate: 0.01,
    ewtAmount: 200,
    grossAmount: 22_400,
    netPayableAmount: 22_200,
    debitMemoAmount: 0,
    paidAmount: 0,
    balanceDue: 22_200,
    status: 'open',
    encodedBy: 'Accountant',
  };
  journals.push(buildJournalEntryForApBill(apBill, journals, 'Accountant'));

  const apVoucher: ApPaymentVoucher = {
    id: 'cv_1',
    voucherNumber: 'CV-2026-0001',
    paymentDate: '2026-12-08',
    branchId: 'davao_main',
    supplierId: 'sup_prime_nutri',
    supplierName: 'Prime Nutrition Philippines Inc.',
    paymentMethod: 'check',
    bankName: 'Metrobank',
    checkNumber: '000991122',
    allocations: [
      {
        billId: apBill.id,
        billNumber: apBill.billNumber,
        supplierInvoiceNumber: apBill.supplierInvoiceNumber,
        appliedAmount: 10_000,
        ewtApplied: 0,
      },
    ],
    grossSettledAmount: 10_000,
    ewtWithheldAmount: 0,
    netDisbursementAmount: 10_000,
    requiresFourEyesApproval: false,
    status: 'posted',
    encodedBy: 'Accountant',
    printCount: 0,
  };
  journals.push(buildJournalEntryForApPayment(apVoucher, journals, 'Accountant'));

  const arProposal: PaymentMatchProposal = {
    id: 'prop_1',
    paymentReference: 'Check #000112233',
    paymentMethod: 'check',
    payerName: 'FitZone Davao',
    payerCompany: 'FitZone Davao',
    paymentAmount: 23_310,
    branchId: 'davao_main',
    allocations: [],
    totalAppliedAmount: 23_520,
    unappliedAmount: 0,
    matchType: 'withholding_2307',
    matchConfidence: 98,
    matchReason: 'Exact net of 1% 2307',
    totalWithholdingTax: 210,
    bir2307Status: 'certificate_received',
    bir2307CertificateNumber: '2307-2026-881',
    requiresFourEyesApproval: false,
    status: 'posted',
    encodedBy: 'Cashier',
    encodedAt: '2026-12-08T08:00:00Z',
  };
  journals.push(buildJournalEntryForArSettlement(arProposal, journals, 'Accountant'));

  // Consolidated Financial Statements checks
  const tb = buildTrialBalance(journals, DEFAULT_CHART_OF_ACCOUNTS, 'all');
  assert.equal(tb.isBalanced, true, 'Trial Balance MUST be strictly balanced');
  assert.equal(tb.variance, 0);

  // Verify Goods-in-Transit (1210) cleared completely to 0 after Transfer Out + Transfer In
  const transitRow = tb.rows.find((r) => r.accountCode === '1210');
  assert.equal(transitRow?.endingDebit || 0, 0);
  assert.equal(transitRow?.endingCredit || 0, 0);

  const pnl = buildIncomeStatement(journals, DEFAULT_CHART_OF_ACCOUNTS, 'all');
  // Gross Sales = 8*3500 = 28,000; Returns = 2*3500 = 7,000; Net Sales = 21,000
  // Net COGS = 17,600 - 4,400 = 13,200; Gross Profit = 7,800
  assert.equal(pnl.netSales, 21_000);
  assert.equal(pnl.costOfGoodsSold, 13_200);
  assert.equal(pnl.grossProfit, 7_800);

  const bs = buildBalanceSheet(journals, DEFAULT_CHART_OF_ACCOUNTS, 'all');
  assert.equal(bs.isBalanced, true, 'Balance Sheet MUST satisfy Assets === Liabilities + Equity');
  assert.equal(bs.variance, 0);
  assert.equal(bs.totalAssets, bs.totalLiabilitiesAndEquity);

  const cf = buildCashFlowSummary(journals, 'all');
  assert.equal(cf.cashInflowsAr, 23_310);
  assert.equal(cf.cashOutflowsAp, 10_000);
  assert.equal(cf.endingCashBalance, 13_310);

  const vat = buildVatAndWithholdingReport(journals, 'all');
  assert.equal(vat.bir2307CwtReceivable, 210);
  assert.equal(vat.ewtPayableToBir, 200);

  // Reversing entry cancels original JE cleanly
  const revJe = buildReversingJournalEntry(
    journals[0],
    journals,
    '2026-12-08',
    'Audit correction',
    'Accountant'
  );
  assert.equal(revJe.totalDebitCentavos, journals[0].totalDebitCentavos);

  // AP Aging check
  const apAging = buildApAgingReport([apBill], 'davao_main', '2027-01-15');
  assert.equal(apAging.totals.days1To30, 22_200);
});

test('Period-Close Locks enforce Open, Soft-Closed (Accountant/Admin only), and Locked immutability', () => {
  const periods: AccountingPeriod[] = [
    { id: 'period_2026_10', periodKey: '2026-10', label: 'October 2026', status: 'locked' },
    { id: 'period_2026_11', periodKey: '2026-11', label: 'November 2026', status: 'soft_closed' },
    { id: 'period_2026_12', periodKey: '2026-12', label: 'December 2026', status: 'open' },
  ];

  // Locked blocks even admin
  assert.equal(canPostToAccountingPeriod('2026-10-15', periods, 'admin').allowed, false);
  // Soft-closed blocks encoder, allows accountant
  assert.equal(canPostToAccountingPeriod('2026-11-20', periods, 'encoder').allowed, false);
  assert.equal(canPostToAccountingPeriod('2026-11-20', periods, 'accountant').allowed, true);
  // Open allows encoder
  assert.equal(canPostToAccountingPeriod('2026-12-05', periods, 'encoder').allowed, true);
});

test('FEFO Expiry Alerts detect expired and soon-to-expire lots accurately', () => {
  const catalog = buildStarterDistributionCatalog();
  const alerts = detectExpiryAlerts(catalog, 'all');
  assert.ok(alerts.length >= 2, 'Starter catalog should surface 24-day and 42-day expiring lots');
  assert.equal(alerts[0].severity, 'critical_30');
});

test('A4 and A5 Print Engine renders distinct page sizes and escapes untrusted HTML', () => {
  const tx: InventoryTransaction = {
    id: 'tx_print',
    documentNumber: 'RR-DVO-2026-0009',
    direction: 'in',
    transactionType: 'receive',
    transactionDate: '2026-12-08',
    branchId: 'davao_main',
    warehouseCode: 'WH-DVO-01',
    counterpartyName: '<script>alert(1)</script>Supplier Co.',
    subtotalCost: 5000,
    commercialSubtotal: 5000,
    vatRate: 0.12,
    vatAmount: 600,
    commercialTotal: 5600,
    lines: [
      {
        id: 'l1',
        itemId: 'inv_1',
        sku: 'SKU-1',
        description: 'Test Item',
        uom: 'pcs',
        quantity: 5,
        unitCost: 1000,
        lineCostTotal: 5000,
        lotNumber: 'LOT-01',
        expiryDate: '2027-01-01',
      },
    ],
    status: 'posted',
    encodedBy: 'Encoder',
    printCount: 1,
  };

  const htmlA4 = generatePrintableDocumentHtml({ kind: 'inventory_tx', data: tx }, 'a4');
  const htmlA5 = generatePrintableDocumentHtml({ kind: 'inventory_tx', data: tx }, 'a5');

  assert.ok(htmlA4.includes('size: A4 portrait'));
  assert.ok(htmlA5.includes('size: A5 landscape'));
  assert.ok(htmlA4.includes('REPRINT COPY #2'));
  assert.ok(!htmlA4.includes('<script>alert(1)</script>'));
  assert.ok(htmlA4.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

  const stockCardHtml = generatePrintableDocumentHtml(
    {
      kind: 'stock_card',
      data: {
        sku: 'PCMC-WHEY-5LB',
        itemName: 'Prime Whey <img src=x onerror=alert(1)>',
        uom: 'tub',
        branchId: 'davao_main',
        warehouseCode: 'WH-DVO-01',
        sortOrderLabel: 'Newest on Top → Oldest',
        asOfDate: '2026-12-09',
        currentOnHandQty: 60,
        currentMovingAvgCost: 2350,
        currentTotalValue: 141000,
        rows: [
          {
            date: '2026-12-08',
            documentNumber: 'RR-DVO-2026-0001',
            typeLabel: 'Receive',
            counterpartyOrRef: 'Prime Nutrition',
            qtyIn: 60,
            qtyOut: 0,
            unitCost: 2350,
            runningQty: 60,
            runningValue: 141000,
          },
        ],
      },
    },
    'a5'
  );
  assert.ok(stockCardHtml.includes('PERPETUAL STOCK CARD'));
  assert.ok(stockCardHtml.includes('size: A5 landscape'));
  assert.ok(!stockCardHtml.includes('<img src=x onerror=alert(1)>'));
});

test('SKU and EAN/UPC barcode lookup handles exact EAN-13, UPC-A zero prefix, compact SKU, and suggestions', () => {
  const catalog = buildStarterDistributionCatalog();

  // Starter GS1 Philippines (480) EAN-13 check digits must be valid
  assert.equal(verifyGs1CheckDigit('4806512000011'), true);
  assert.equal(verifyGs1CheckDigit('4806512000028'), true);
  assert.equal(verifyGs1CheckDigit('4806512000019'), false);

  // Control characters from hardware scanners are stripped
  assert.equal(normalizeBarcodeValue('  4806512000011\r\n'), '4806512000011');

  // Exact EAN-13 match
  const eanHit = lookupInventoryByCode('4806512000028\r\n', catalog);
  assert.equal(eanHit.matchKind, 'exact_barcode');
  assert.equal(eanHit.detectedFormatHint, 'EAN-13');
  assert.equal(eanHit.isValidCheckDigit, true);
  assert.equal(eanHit.exactItem?.sku, 'PCMC-VITC-100');

  // UPC-A (12-digit) <-> EAN-13 ("0" + 12-digit) equivalence
  assert.equal(areBarcodesEquivalent('012345678905', '0012345678905'), true);
  const upcCatalog = [
    ...catalog,
    { ...catalog[0], id: 'inv_upc', sku: 'UPC-TEST-1', barcode: '0012345678905' },
  ];
  const upcHit = lookupInventoryByCode('012345678905', upcCatalog);
  assert.equal(upcHit.matchKind, 'exact_barcode');
  assert.equal(upcHit.detectedFormatHint, 'UPC-A');
  assert.equal(upcHit.exactItem?.id, 'inv_upc');

  // Exact case-insensitive SKU match & compact dash-stripped SKU match
  const skuHit = lookupInventoryByCode('pcmc-whey-5lb', catalog);
  assert.equal(skuHit.matchKind, 'exact_sku');
  assert.equal(skuHit.exactItem?.id, 'inv_pcmc_001');

  const compactHit = lookupInventoryByCode('PCMCWHEY5LB', catalog);
  assert.equal(compactHit.matchKind, 'normalized_sku');
  assert.equal(compactHit.exactItem?.id, 'inv_pcmc_001');

  // Partial suggestions when no exact code matches
  const partial = lookupInventoryByCode('LOTION', catalog);
  assert.equal(partial.matchKind, 'partial');
  assert.equal(partial.exactItem, null);
  assert.equal(partial.suggestions.length, 1);
  assert.equal(partial.suggestions[0].sku, 'PCMC-LOTION-500');

  // Unknown EAN returns clean 'none' result
  const miss = lookupInventoryByCode('4809999999992', catalog);
  assert.equal(miss.matchKind, 'none');
  assert.equal(miss.exactItem, null);
  assert.equal(miss.suggestions.length, 0);
});

