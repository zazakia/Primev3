import test from 'node:test';
import assert from 'node:assert';
import { generateProposalForCheck, postPaymentProposalToLedger } from './settlementStorage';
import { BankCheckRecord } from '../types/check';
import { SalesOrder } from '../types/salesOrder';
import { PaymentMatchProposal } from '../types/settlement';

test('Settlement matching detects exact match net of 1% BIR 2307 Creditable Withholding Tax', () => {
  const sampleOrder: SalesOrder = {
    id: 'so-1',
    orderNumber: 'SO-PCMC-2026-0102',
    clientPoNumber: 'PO-RRH-9921',
    orderDate: '2026-11-07',
    clientCompany: 'Robinsons Retail Holdings, Inc.',
    clientName: 'Eduardo Tan',
    clientEmail: 'eduardo.tan@robinsonsretail.com.ph',
    clientPhone: '+63 2 8635 0751',
    deliveryAddress: 'Robinsons Logistics Depot',
    city: 'Pasig City',
    stateOrProvince: 'Metro Manila',
    paymentTerms: '30 Days Net',
    status: 'encoded',
    lineItems: [],
    subtotal: 100000,
    vatRate: 0.12,
    taxAmount: 12000,
    discountAmount: 0,
    totalAmount: 100000, // Gross ₱100,000
    withholdingTaxRate: 0.01,
    withholdingTaxAmount: 1000, // 1% EWT = ₱1,000
    netReceivableAmount: 99000, // Net receivable = ₱99,000
    bir2307Status: 'pending_certificate',
    encodedAt: '2026-11-07T10:00:00Z',
    createdAt: '2026-11-07T10:00:00Z',
    updatedAt: '2026-11-07T10:00:00Z',
  };

  // Check issued net of 1% withholding (₱99,000.00)
  const sampleCheck: BankCheckRecord = {
    id: 'chk-1',
    checkNumber: '0004928104',
    accountNumber: '007-3-00482-1',
    bankName: 'Metropolitan Bank & Trust Co.',
    branch: 'BGC Uptown Branch',
    payee: 'Prime Choice Marketing Corporation',
    amount: 99000,
    amountInWords: 'NINETY NINE THOUSAND PESOS ONLY',
    checkDate: '2026-11-10',
    issuerName: 'Robinsons Retail Holdings, Inc.',
    status: 'undeposited',
    createdAt: '2026-11-10T08:00:00Z',
    updatedAt: '2026-11-10T08:00:00Z',
  };

  const proposal = generateProposalForCheck(sampleCheck, [sampleOrder]);

  assert.strictEqual(proposal.matchType, 'withholding_2307');
  assert.strictEqual(proposal.totalWithholdingTax, 1000);
  assert.strictEqual(proposal.paymentAmount, 99000);
  assert.strictEqual(proposal.totalAppliedAmount, 99000);
  assert.strictEqual(proposal.matchConfidence >= 95, true);
  assert.strictEqual(proposal.allocations.length, 1);
  assert.strictEqual(proposal.allocations[0].orderNumber, 'SO-PCMC-2026-0102');
});

test('Settlement enforces Four-Eyes dual approval for amounts >= ₱100,000', () => {
  const highValueProposal: PaymentMatchProposal = {
    id: 'prop-high-val',
    paymentReference: 'Metrobank Check #8820194821',
    paymentMethod: 'check',
    payerName: 'Alexander Vance',
    payerCompany: 'Pacific Apex Distribution Corp',
    paymentAmount: 150000, // >= ₱100,000 threshold
    branchId: 'davao_main',
    allocations: [
      {
        orderId: 'so-apex-1',
        orderNumber: 'SO-PCMC-2026-0101',
        invoiceDate: '2026-11-08',
        grossAmount: 150000,
        withholdingTaxAmount: 0,
        appliedCashAmount: 150000,
        remainingOrderBalance: 0,
      },
    ],
    totalAppliedAmount: 150000,
    unappliedAmount: 0,
    matchType: 'exact_single',
    matchConfidence: 98,
    matchReason: 'Exact match with SO-PCMC-2026-0101.',
    totalWithholdingTax: 0,
    bir2307Status: 'exempt',
    requiresFourEyesApproval: true,
    status: 'proposed',
    encodedBy: 'Cashier Desk (Ana Gomez)',
    encodedAt: '2026-11-10T09:00:00Z',
  };

  // Step 1: First approver signs (AR Accountant)
  const { updatedProposal: step1 } = postPaymentProposalToLedger(
    highValueProposal,
    'Teresa Sy',
    'AR Accountant'
  );

  // Status should remain 'approved' (awaiting second manager signature)
  assert.strictEqual(step1.status, 'approved');
  assert.strictEqual(step1.firstApprover?.includes('Teresa Sy'), true);
  assert.strictEqual(step1.secondApprover, undefined);

  // Step 2: Second approver signs (Operations Manager)
  const { updatedProposal: step2 } = postPaymentProposalToLedger(
    step1,
    'Roberto Tan',
    'Operations Manager'
  );

  // Status becomes 'posted' after dual approval
  assert.strictEqual(step2.status, 'posted');
  assert.strictEqual(step2.secondApprover?.includes('Roberto Tan'), true);
});
