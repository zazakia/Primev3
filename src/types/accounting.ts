/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BranchId } from './branchesAndRoles';

export type AccountCategory = 'asset' | 'liability' | 'equity' | 'revenue' | 'cogs' | 'expense';
export type NormalBalance = 'debit' | 'credit';

export interface ChartOfAccount {
  id: string;
  code: string; // e.g., "1010", "1200", "2100", "4100", "5100"
  name: string;
  category: AccountCategory;
  normalBalance: NormalBalance;
  subCategory: string;
  isControlAccount: boolean;
  isSystemProtected: boolean;
  isActive: boolean;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type JournalSourceModule =
  | 'inventory'
  | 'ar_invoice'
  | 'ar_settlement'
  | 'ap_bill'
  | 'ap_payment'
  | 'manual_jv'
  | 'reversal';

export type JournalEntryStatus = 'posted' | 'reversed';

export interface JournalEntryLine {
  accountCode: string;
  accountName: string;
  description: string;
  debitCentavos: number;
  creditCentavos: number;
  partnerName?: string;
}

export interface JournalEntry {
  id: string;
  entryNumber: string; // e.g., "JV-2026-0001"
  entryDate: string; // YYYY-MM-DD
  periodKey: string; // YYYY-MM
  branchId: BranchId;
  sourceModule: JournalSourceModule;
  sourceDocumentId?: string;
  sourceDocumentNumber?: string;
  memo: string;
  lines: JournalEntryLine[];
  totalDebitCentavos: number;
  totalCreditCentavos: number;
  status: JournalEntryStatus;
  reversesEntryId?: string;
  reversedByEntryId?: string;
  createdBy: string;
  createdByUid?: string;
  approvedBy?: string;
  printCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface SupplierRecord {
  id: string;
  code: string; // e.g., "SUP-001"
  name: string;
  tin?: string;
  vatRegistered: boolean;
  defaultEwtRate: number; // e.g., 0.01 for 1% goods, 0.02 for 2% services, 0 for exempt
  paymentTerms: string; // e.g., "30 Days Net", "COD"
  paymentDays: number;
  contactPerson?: string;
  email?: string;
  phone?: string;
  address?: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type ApBillStatus = 'open' | 'partial' | 'paid' | 'voided';

export interface ApBillLine {
  description: string;
  sku?: string;
  quantity: number;
  unitCost: number;
  amount: number; // Net of VAT
}

export interface ApBill {
  id: string;
  billNumber: string; // Internal AP-YYYY-NNNN
  supplierInvoiceNumber: string;
  supplierId: string;
  supplierName: string;
  branchId: BranchId;
  billDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  linkedReceiveTransactionId?: string;
  linkedReceiveDocNumber?: string;
  lines: ApBillLine[];
  subtotal: number; // Net of VAT
  vatRate: number; // 0.12 or 0
  vatAmount: number; // Input VAT
  ewtRate: number; // 0.01 / 0.02 / 0
  ewtAmount: number; // Expanded Withholding Tax
  grossAmount: number; // subtotal + vatAmount
  netPayableAmount: number; // grossAmount - ewtAmount
  debitMemoAmount: number; // Applied from Return to Supplier (RTS)
  paidAmount: number; // Cumulative disbursements applied
  balanceDue: number; // max(0, netPayableAmount - debitMemoAmount - paidAmount)
  status: ApBillStatus;
  linkedJournalEntryId?: string;
  notes?: string;
  encodedBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export type ApPaymentMethod = 'check' | 'cash' | 'bank_transfer';
export type ApVoucherStatus = 'pending_approval' | 'approved' | 'posted' | 'reversed';

export interface ApPaymentAllocation {
  billId: string;
  billNumber: string;
  supplierInvoiceNumber: string;
  appliedAmount: number;
  ewtApplied: number;
}

export interface ApPaymentVoucher {
  id: string;
  voucherNumber: string; // CV-YYYY-NNNN
  paymentDate: string; // YYYY-MM-DD
  branchId: BranchId;
  supplierId: string;
  supplierName: string;
  paymentMethod: ApPaymentMethod;
  bankName?: string;
  checkNumber?: string;
  allocations: ApPaymentAllocation[];
  grossSettledAmount: number;
  ewtWithheldAmount: number;
  netDisbursementAmount: number;
  requiresFourEyesApproval: boolean; // Mandatory for >= ₱100,000
  status: ApVoucherStatus;
  encodedBy: string;
  encodedByUid?: string;
  firstApprover?: string;
  firstApprovedAt?: string;
  secondApprover?: string;
  secondApprovedAt?: string;
  linkedJournalEntryId?: string;
  notes?: string;
  printCount: number;
  createdAt?: string;
  updatedAt?: string;
}

export type AccountingPeriodStatus = 'open' | 'soft_closed' | 'locked';

export interface AccountingPeriod {
  id: string; // e.g., "period_2026_12"
  periodKey: string; // YYYY-MM
  label: string; // e.g., "December 2026"
  status: AccountingPeriodStatus;
  closedBy?: string;
  closedAt?: string;
  lockedBy?: string;
  lockedAt?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface TrialBalanceRow {
  accountCode: string;
  accountName: string;
  category: AccountCategory;
  normalBalance: NormalBalance;
  periodDebit: number;
  periodCredit: number;
  endingDebit: number;
  endingCredit: number;
}

export interface TrialBalanceReport {
  rows: TrialBalanceRow[];
  totalPeriodDebit: number;
  totalPeriodCredit: number;
  totalEndingDebit: number;
  totalEndingCredit: number;
  isBalanced: boolean;
  variance: number;
}

export interface IncomeStatementReport {
  grossSales: number;
  salesReturns: number;
  salesDiscounts: number;
  netSales: number;
  costOfGoodsSold: number;
  purchaseReturnVariance: number;
  grossProfit: number;
  grossMarginPct: number;
  otherIncome: number; // Inventory overage/gain
  operatingExpenses: Array<{ accountCode: string; accountName: string; amount: number }>;
  totalOperatingExpenses: number;
  netIncome: number;
}

export interface BalanceSheetReport {
  assets: Array<{ accountCode: string; accountName: string; subCategory: string; balance: number }>;
  totalAssets: number;
  liabilities: Array<{ accountCode: string; accountName: string; subCategory: string; balance: number }>;
  totalLiabilities: number;
  equity: Array<{ accountCode: string; accountName: string; subCategory: string; balance: number }>;
  currentPeriodNetIncome: number;
  totalEquity: number;
  totalLiabilitiesAndEquity: number;
  isBalanced: boolean;
  variance: number;
}

export interface CashFlowSummaryReport {
  cashInflowsAr: number;
  cashOutflowsAp: number;
  otherOperatingCashNet: number;
  netCashChange: number;
  endingCashBalance: number;
}

export interface AgingRow {
  partyName: string;
  partyCode?: string;
  documentCount: number;
  current: number;
  days1To30: number;
  days31To60: number;
  days61To90: number;
  days90Plus: number;
  totalOutstanding: number;
}

export interface AgingReport {
  asOfDate: string;
  rows: AgingRow[];
  totals: {
    current: number;
    days1To30: number;
    days31To60: number;
    days61To90: number;
    days90Plus: number;
    totalOutstanding: number;
  };
}

export interface VatAndWithholdingReport {
  outputVat: number;
  inputVat: number;
  netVatPayable: number; // Positive = Payable to BIR; Negative = Creditable Excess Input VAT
  bir2307CwtReceivable: number;
  ewtPayableToBir: number;
}
