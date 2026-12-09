/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BranchId, UserRole } from '../types/branchesAndRoles';
import {
  AccountingPeriod,
  AgingReport,
  AgingRow,
  ApBill,
  ApPaymentVoucher,
  BalanceSheetReport,
  CashFlowSummaryReport,
  ChartOfAccount,
  IncomeStatementReport,
  JournalEntry,
  JournalEntryLine,
  SupplierRecord,
  TrialBalanceReport,
  TrialBalanceRow,
  VatAndWithholdingReport,
} from '../types/accounting';
import { InventoryTransaction } from '../types/inventory';
import { SalesOrder } from '../types/salesOrder';
import { CustomerLedgerEntry, PaymentMatchProposal } from '../types/settlement';
import { fromCentavos, toCentavos } from './inventoryEngine';

export const FOUR_EYES_AP_THRESHOLD = 100_000;

export const DEFAULT_CHART_OF_ACCOUNTS: ChartOfAccount[] = [
  // 1xxx Assets
  {
    id: 'coa_1010',
    code: '1010',
    name: 'Cash in Bank - Metrobank PHP',
    category: 'asset',
    normalBalance: 'debit',
    subCategory: 'Current Assets',
    isControlAccount: true,
    isSystemProtected: true,
    isActive: true,
    description: 'Primary operating corporate checking and depository bank accounts.',
  },
  {
    id: 'coa_1020',
    code: '1020',
    name: 'Petty Cash & Undeposited Funds',
    category: 'asset',
    normalBalance: 'debit',
    subCategory: 'Current Assets',
    isControlAccount: false,
    isSystemProtected: true,
    isActive: true,
    description: 'Cash on hand at Davao and GenSan cashier desks prior to bank deposit.',
  },
  {
    id: 'coa_1100',
    code: '1100',
    name: 'Accounts Receivable - Trade',
    category: 'asset',
    normalBalance: 'debit',
    subCategory: 'Current Assets',
    isControlAccount: true,
    isSystemProtected: true,
    isActive: true,
    description: 'Receivables from commercial customers net of credit memos and collections.',
  },
  {
    id: 'coa_1200',
    code: '1200',
    name: 'Merchandise Inventory',
    category: 'asset',
    normalBalance: 'debit',
    subCategory: 'Current Assets',
    isControlAccount: true,
    isSystemProtected: true,
    isActive: true,
    description: 'Perpetual warehouse merchandise valued at Moving Weighted Average cost.',
  },
  {
    id: 'coa_1210',
    code: '1210',
    name: 'Inventory in Transit',
    category: 'asset',
    normalBalance: 'debit',
    subCategory: 'Current Assets',
    isControlAccount: true,
    isSystemProtected: true,
    isActive: true,
    description: 'Clearing asset for stock dispatched via Transfer Out awaiting Transfer In receipt.',
  },
  {
    id: 'coa_1310',
    code: '1310',
    name: 'Input VAT',
    category: 'asset',
    normalBalance: 'debit',
    subCategory: 'Current Assets',
    isControlAccount: true,
    isSystemProtected: true,
    isActive: true,
    description: '12% Philippine Input Value-Added Tax on VAT-registered supplier purchases.',
  },
  {
    id: 'coa_1320',
    code: '1320',
    name: 'Creditable Withholding Tax (BIR 2307)',
    category: 'asset',
    normalBalance: 'debit',
    subCategory: 'Current Assets',
    isControlAccount: true,
    isSystemProtected: true,
    isActive: true,
    description: 'Tax credits withheld by top-withholding corporate clients evidenced by BIR Form 2307.',
  },
  // 2xxx Liabilities
  {
    id: 'coa_2100',
    code: '2100',
    name: 'Accounts Payable - Trade',
    category: 'liability',
    normalBalance: 'credit',
    subCategory: 'Current Liabilities',
    isControlAccount: true,
    isSystemProtected: true,
    isActive: true,
    description: 'Amounts owed to merchandise suppliers and principals.',
  },
  {
    id: 'coa_2110',
    code: '2110',
    name: 'Goods Received / Invoice Received (GR/IR) Clearing',
    category: 'liability',
    normalBalance: 'credit',
    subCategory: 'Current Liabilities',
    isControlAccount: true,
    isSystemProtected: true,
    isActive: true,
    description: 'Temporary liability accrued on warehouse Receive prior to AP Supplier Bill match.',
  },
  {
    id: 'coa_2210',
    code: '2210',
    name: 'Output VAT Payable',
    category: 'liability',
    normalBalance: 'credit',
    subCategory: 'Current Liabilities',
    isControlAccount: true,
    isSystemProtected: true,
    isActive: true,
    description: '12% Philippine Output VAT collected on commercial sales invoices.',
  },
  {
    id: 'coa_2220',
    code: '2220',
    name: 'Expanded Withholding Tax (EWT) Payable',
    category: 'liability',
    normalBalance: 'credit',
    subCategory: 'Current Liabilities',
    isControlAccount: true,
    isSystemProtected: true,
    isActive: true,
    description: '1%/2% EWT withheld from supplier payments for monthly BIR remittance.',
  },
  {
    id: 'coa_2300',
    code: '2300',
    name: 'Accrued Expenses & Payroll Payable',
    category: 'liability',
    normalBalance: 'credit',
    subCategory: 'Current Liabilities',
    isControlAccount: false,
    isSystemProtected: false,
    isActive: true,
    description: 'Accrued utilities, rent, freight, and operating payables.',
  },
  // 3xxx Equity
  {
    id: 'coa_3100',
    code: '3100',
    name: "Owner's Capital & Opening Equity",
    category: 'equity',
    normalBalance: 'credit',
    subCategory: 'Shareholders Equity',
    isControlAccount: false,
    isSystemProtected: true,
    isActive: true,
    description: 'Paid-in capital and opening inventory/balance cutover equity.',
  },
  {
    id: 'coa_3200',
    code: '3200',
    name: 'Retained Earnings',
    category: 'equity',
    normalBalance: 'credit',
    subCategory: 'Shareholders Equity',
    isControlAccount: false,
    isSystemProtected: true,
    isActive: true,
    description: 'Accumulated prior-period earnings retained in the corporation.',
  },
  // 4xxx Revenue
  {
    id: 'coa_4100',
    code: '4100',
    name: 'Sales Revenue - Commercial Distribution',
    category: 'revenue',
    normalBalance: 'credit',
    subCategory: 'Operating Revenue',
    isControlAccount: true,
    isSystemProtected: true,
    isActive: true,
    description: 'Gross commercial wholesale sales net of 12% VAT.',
  },
  {
    id: 'coa_4110',
    code: '4110',
    name: 'Sales Returns & Allowances',
    category: 'revenue',
    normalBalance: 'debit',
    subCategory: 'Contra Revenue',
    isControlAccount: true,
    isSystemProtected: true,
    isActive: true,
    description: 'Contra-revenue account for customer returned merchandise and credit memos.',
  },
  {
    id: 'coa_4120',
    code: '4120',
    name: 'Sales Discounts',
    category: 'revenue',
    normalBalance: 'debit',
    subCategory: 'Contra Revenue',
    isControlAccount: false,
    isSystemProtected: true,
    isActive: true,
    description: 'Trade and early-settlement discounts granted to commercial buyers.',
  },
  {
    id: 'coa_4200',
    code: '4200',
    name: 'Inventory Overage / Adjustment Gain',
    category: 'revenue',
    normalBalance: 'credit',
    subCategory: 'Other Income',
    isControlAccount: false,
    isSystemProtected: true,
    isActive: true,
    description: 'Positive stock count variances recognized via Adjustment In.',
  },
  // 5xxx Cost of Goods Sold
  {
    id: 'coa_5100',
    code: '5100',
    name: 'Cost of Goods Sold',
    category: 'cogs',
    normalBalance: 'debit',
    subCategory: 'Direct Cost of Sales',
    isControlAccount: true,
    isSystemProtected: true,
    isActive: true,
    description: 'Moving Weighted Average cost of merchandise sold and issued from warehouses.',
  },
  {
    id: 'coa_5110',
    code: '5110',
    name: 'Purchase Return & Cost Variance',
    category: 'cogs',
    normalBalance: 'debit',
    subCategory: 'Direct Cost of Sales',
    isControlAccount: false,
    isSystemProtected: true,
    isActive: true,
    description: 'Difference between supplier debit memo credit price and warehouse MAC on Return to Supplier.',
  },
  // 6xxx Operating Expenses
  {
    id: 'coa_6110',
    code: '6110',
    name: 'Inventory Shrinkage, Damage & Spoilage',
    category: 'expense',
    normalBalance: 'debit',
    subCategory: 'Warehouse & Distribution',
    isControlAccount: false,
    isSystemProtected: true,
    isActive: true,
    description: 'Negative stock write-offs for expired, broken, or missing inventory.',
  },
  {
    id: 'coa_6120',
    code: '6120',
    name: 'Freight, Delivery & Logistics Expense',
    category: 'expense',
    normalBalance: 'debit',
    subCategory: 'Warehouse & Distribution',
    isControlAccount: false,
    isSystemProtected: false,
    isActive: true,
    description: 'Fuel, trucking, inter-branch haulage, and delivery expenses.',
  },
  {
    id: 'coa_6200',
    code: '6200',
    name: 'General & Administrative Expense',
    category: 'expense',
    normalBalance: 'debit',
    subCategory: 'Operating Expenses',
    isControlAccount: false,
    isSystemProtected: false,
    isActive: true,
    description: 'Utilities, rent, salaries, bank charges, and corporate administration.',
  },
];

export function buildStarterSuppliers(): SupplierRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'sup_prime_nutri',
      code: 'SUP-001',
      name: 'Prime Nutrition Philippines Inc.',
      tin: '248-119-842-000',
      vatRegistered: true,
      defaultEwtRate: 0.01,
      paymentTerms: '30 Days Net',
      paymentDays: 30,
      contactPerson: 'M. Villareal',
      email: 'ar@primenutrition.ph',
      phone: '+63 2 8842 1920',
      address: 'BGC Corporate Center, Taguig City',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'sup_splash_dist',
      code: 'SUP-002',
      name: 'Splash Wellness Distribution Corp.',
      tin: '004-912-330-000',
      vatRegistered: true,
      defaultEwtRate: 0.01,
      paymentTerms: '45 Days Net',
      paymentDays: 45,
      contactPerson: 'C. Mendoza',
      email: 'billing@splashwellness.ph',
      phone: '+63 2 8635 4400',
      address: 'Ortigas Center, Pasig City',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'sup_mindanao_pack',
      code: 'SUP-003',
      name: 'Mindanao Merchandising & Packaging Co.',
      tin: '412-660-198-000',
      vatRegistered: false,
      defaultEwtRate: 0,
      paymentTerms: '15 Days Net',
      paymentDays: 15,
      contactPerson: 'R. Delgado',
      email: 'orders@mindanaopack.ph',
      phone: '+63 82 291 4418',
      address: 'Panacan Industrial Zone, Davao City',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function getPeriodKey(dateStr: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return dateStr.slice(0, 7);
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function formatPeriodLabel(periodKey: string): string {
  const [y, m] = periodKey.split('-').map(Number);
  if (!y || !m) return periodKey;
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

/**
 * Period-Close Lock Guard:
 * - 'open': anyone with module permission may post.
 * - 'soft_closed': only accountant/admin/executive may post adjustments.
 * - 'locked': strictly immutable — blocks ALL posting (Inventory, AR, AP, Manual JV).
 */
export function canPostToAccountingPeriod(
  dateStr: string,
  periods: AccountingPeriod[],
  role: UserRole
): { allowed: boolean; periodKey: string; reason?: string } {
  const periodKey = getPeriodKey(dateStr);
  const period = periods.find((p) => p.periodKey === periodKey);
  if (!period || period.status === 'open') {
    return { allowed: true, periodKey };
  }
  if (period.status === 'locked') {
    return {
      allowed: false,
      periodKey,
      reason: `Accounting period ${period.label} (${periodKey}) is LOCKED. Backdated transactions are prohibited; post in an open period or create a current-period adjusting entry.`,
    };
  }
  if (period.status === 'soft_closed') {
    const canOverride = role === 'accountant' || role === 'admin' || role === 'executive';
    if (!canOverride) {
      return {
        allowed: false,
        periodKey,
        reason: `Accounting period ${period.label} (${periodKey}) is SOFT-CLOSED. Only an Accountant, Executive, or Admin may post closing entries.`,
      };
    }
    return { allowed: true, periodKey };
  }
  return { allowed: true, periodKey };
}

export function generateJournalNumber(
  existingEntries: JournalEntry[],
  dateStr?: string
): string {
  const year = (dateStr && dateStr.slice(0, 4)) || String(new Date().getFullYear());
  const prefix = `JV-${year}-`;
  let maxSeq = 0;
  for (const je of existingEntries) {
    if (je.entryNumber?.startsWith(prefix)) {
      const seq = Number(je.entryNumber.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function generateApBillNumber(existingBills: ApBill[], dateStr?: string): string {
  const year = (dateStr && dateStr.slice(0, 4)) || String(new Date().getFullYear());
  const prefix = `AP-${year}-`;
  let maxSeq = 0;
  for (const b of existingBills) {
    if (b.billNumber?.startsWith(prefix)) {
      const seq = Number(b.billNumber.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function generateApVoucherNumber(
  existingVouchers: ApPaymentVoucher[],
  dateStr?: string
): string {
  const year = (dateStr && dateStr.slice(0, 4)) || String(new Date().getFullYear());
  const prefix = `CV-${year}-`;
  let maxSeq = 0;
  for (const v of existingVouchers) {
    if (v.voucherNumber?.startsWith(prefix)) {
      const seq = Number(v.voucherNumber.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

function resolveAccountName(code: string, coa: ChartOfAccount[]): string {
  return (
    coa.find((a) => a.code === code)?.name ||
    DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === code)?.name ||
    `Account ${code}`
  );
}

/**
 * Verifies strict double-entry integrity in integer centavos:
 * - At least 2 non-zero lines
 * - No negative debit or credit
 * - Sum(Debits) === Sum(Credits) > 0
 */
export function assertBalancedJournalLines(lines: JournalEntryLine[]): {
  totalDebitCentavos: number;
  totalCreditCentavos: number;
  cleanedLines: JournalEntryLine[];
} {
  const cleanedLines = lines
    .map((l) => ({
      ...l,
      debitCentavos: Math.round(l.debitCentavos || 0),
      creditCentavos: Math.round(l.creditCentavos || 0),
    }))
    .filter((l) => l.debitCentavos > 0 || l.creditCentavos > 0);

  if (cleanedLines.length < 2) {
    throw new Error('A journal entry must have at least two non-zero lines.');
  }

  let totalDebitCentavos = 0;
  let totalCreditCentavos = 0;
  for (const l of cleanedLines) {
    if (l.debitCentavos < 0 || l.creditCentavos < 0) {
      throw new Error('Journal line debit and credit amounts cannot be negative.');
    }
    if (l.debitCentavos > 0 && l.creditCentavos > 0) {
      throw new Error(`Account ${l.accountCode} cannot have both debit and credit on the same line.`);
    }
    totalDebitCentavos += l.debitCentavos;
    totalCreditCentavos += l.creditCentavos;
  }

  if (totalDebitCentavos <= 0 || totalDebitCentavos !== totalCreditCentavos) {
    throw new Error(
      `Out-of-balance journal entry: Debits ₱${fromCentavos(totalDebitCentavos).toFixed(2)} ≠ Credits ₱${fromCentavos(totalCreditCentavos).toFixed(2)}.`
    );
  }

  return { totalDebitCentavos, totalCreditCentavos, cleanedLines };
}

/**
 * Automated Double-Entry Journal Entry Builder for ALL 8 Inventory IN/OUT Transaction Types.
 */
export function buildJournalEntryForInventoryTransaction(
  tx: InventoryTransaction,
  existingEntries: JournalEntry[],
  coa: ChartOfAccount[] = DEFAULT_CHART_OF_ACCOUNTS,
  options: { autoCreditApDirect?: boolean } = {}
): JournalEntry | null {
  const costCentavos = toCentavos(tx.subtotalCost);
  const commercialNetCentavos = toCentavos(tx.commercialSubtotal ?? tx.subtotalCost);
  const vatCentavos = toCentavos(tx.vatAmount ?? 0);
  const commercialGrossCentavos = commercialNetCentavos + vatCentavos;
  const lines: JournalEntryLine[] = [];

  const pushDebit = (code: string, centavos: number, desc: string) => {
    if (centavos <= 0) return;
    lines.push({
      accountCode: code,
      accountName: resolveAccountName(code, coa),
      description: desc,
      debitCentavos: centavos,
      creditCentavos: 0,
      partnerName: tx.counterpartyName,
    });
  };

  const pushCredit = (code: string, centavos: number, desc: string) => {
    if (centavos <= 0) return;
    lines.push({
      accountCode: code,
      accountName: resolveAccountName(code, coa),
      description: desc,
      debitCentavos: 0,
      creditCentavos: centavos,
      partnerName: tx.counterpartyName,
    });
  };

  switch (tx.transactionType) {
    case 'receive': {
      // Dr 1200 Merchandise Inventory (net cost) + Dr 1310 Input VAT -> Cr 2100 AP (or 2110 GR/IR)
      const creditAcc = options.autoCreditApDirect ? '2100' : '2110';
      pushDebit('1200', costCentavos, `Stock receipt ${tx.documentNumber}`);
      if (vatCentavos > 0) {
        pushDebit('1310', vatCentavos, `12% Input VAT on ${tx.documentNumber}`);
      }
      pushCredit(
        creditAcc,
        costCentavos + vatCentavos,
        `${options.autoCreditApDirect ? 'AP accrual' : 'GR/IR clearing'} for ${tx.documentNumber}`
      );
      break;
    }
    case 'customer_return': {
      // Commercial credit memo: Dr 4110 Sales Returns + Dr 2210 Output VAT -> Cr 1100 AR
      if (commercialGrossCentavos > 0) {
        pushDebit('4110', commercialNetCentavos, `Customer return credit ${tx.documentNumber}`);
        if (vatCentavos > 0) {
          pushDebit('2210', vatCentavos, `Output VAT reversal on ${tx.documentNumber}`);
        }
        pushCredit('1100', commercialGrossCentavos, `AR credit memo ${tx.documentNumber}`);
      }
      // Restore salable inventory cost: Dr 1200 Inventory -> Cr 5100 COGS
      const salableCostCentavos = tx.lines
        .filter((l) => !l.disposition || l.disposition === 'salable')
        .reduce((sum, l) => sum + toCentavos(l.lineCostTotal), 0);
      if (salableCostCentavos > 0) {
        pushDebit('1200', salableCostCentavos, `Salable stock restored ${tx.documentNumber}`);
        pushCredit('5100', salableCostCentavos, `COGS reversal on ${tx.documentNumber}`);
      }
      break;
    }
    case 'adjustment_in': {
      const creditAccount =
        tx.reasonCode?.toLowerCase().includes('opening') ? '3100' : '4200';
      pushDebit('1200', costCentavos, `Positive stock adjustment ${tx.documentNumber}`);
      pushCredit(
        creditAccount,
        costCentavos,
        `${tx.reasonCode || 'Inventory overage'} (${tx.documentNumber})`
      );
      break;
    }
    case 'transfer_in': {
      pushDebit('1200', costCentavos, `Transfer receipt into ${tx.warehouseCode} (${tx.documentNumber})`);
      pushCredit('1210', costCentavos, `Clear Goods-in-Transit (${tx.referenceDocumentNumber || tx.documentNumber})`);
      break;
    }
    case 'sales': {
      // Perpetual COGS recognition: Dr 5100 COGS -> Cr 1200 Merchandise Inventory
      if (costCentavos > 0) {
        pushDebit('5100', costCentavos, `COGS for sales issuance ${tx.documentNumber}`);
        pushCredit('1200', costCentavos, `Inventory release ${tx.documentNumber}`);
      }
      // Revenue & AR recognition: Dr 1100 AR -> Cr 4100 Sales Revenue + Cr 2210 Output VAT
      if (commercialGrossCentavos > 0) {
        pushDebit('1100', commercialGrossCentavos, `Trade AR billed on ${tx.documentNumber}`);
        pushCredit('4100', commercialNetCentavos, `Commercial sales revenue ${tx.documentNumber}`);
        if (vatCentavos > 0) {
          pushCredit('2210', vatCentavos, `12% Output VAT on ${tx.documentNumber}`);
        }
      }
      break;
    }
    case 'return_to_supplier': {
      // Dr 2100 AP (supplier credit gross) -> Cr 1200 Inventory (at MAC) + Cr 1310 Input VAT + Variance
      const supplierCreditNet = commercialNetCentavos > 0 ? commercialNetCentavos : costCentavos;
      const supplierDebitMemoGross = supplierCreditNet + vatCentavos;
      pushDebit('2100', supplierDebitMemoGross, `Supplier debit memo ${tx.documentNumber}`);
      pushCredit('1200', costCentavos, `Inventory returned to supplier ${tx.documentNumber}`);
      if (vatCentavos > 0) {
        pushCredit('1310', vatCentavos, `Input VAT reversal on ${tx.documentNumber}`);
      }
      const variance = supplierCreditNet - costCentavos;
      if (variance > 0) {
        pushCredit('5110', variance, `Purchase return favorable variance ${tx.documentNumber}`);
      } else if (variance < 0) {
        pushDebit('5110', Math.abs(variance), `Purchase return cost variance ${tx.documentNumber}`);
      }
      break;
    }
    case 'adjustment_out': {
      pushDebit(
        '6110',
        costCentavos,
        `${tx.reasonCode || 'Inventory shrinkage / spoilage'} (${tx.documentNumber})`
      );
      pushCredit('1200', costCentavos, `Negative stock adjustment ${tx.documentNumber}`);
      break;
    }
    case 'transfer_out': {
      pushDebit('1210', costCentavos, `Stock in transit to ${tx.counterpartyWarehouseCode || 'branch'} (${tx.documentNumber})`);
      pushCredit('1200', costCentavos, `Stock dispatched from ${tx.warehouseCode} (${tx.documentNumber})`);
      break;
    }
  }

  if (lines.length < 2) return null;
  const { totalDebitCentavos, totalCreditCentavos, cleanedLines } = assertBalancedJournalLines(lines);

  return {
    id: `je_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    entryNumber: generateJournalNumber(existingEntries, tx.transactionDate),
    entryDate: tx.transactionDate,
    periodKey: getPeriodKey(tx.transactionDate),
    branchId: tx.branchId,
    sourceModule: 'inventory',
    sourceDocumentId: tx.id,
    sourceDocumentNumber: tx.documentNumber,
    memo: `Auto-posted from ${tx.documentNumber} (${tx.transactionType.replace(/_/g, ' ')})`,
    lines: cleanedLines,
    totalDebitCentavos,
    totalCreditCentavos,
    status: 'posted',
    createdBy: tx.encodedBy,
    createdByUid: tx.encodedByUid,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Automated Double-Entry JE for AR Settlement Posting (with BIR 2307 CWT).
 */
export function buildJournalEntryForArSettlement(
  proposal: PaymentMatchProposal,
  existingEntries: JournalEntry[],
  createdBy: string,
  createdByUid?: string,
  coa: ChartOfAccount[] = DEFAULT_CHART_OF_ACCOUNTS
): JournalEntry {
  const entryDate = new Date().toISOString().split('T')[0];
  const cashCentavos = toCentavos(proposal.paymentAmount);
  const cwtCentavos = toCentavos(proposal.totalWithholdingTax || 0);
  const grossArCentavos = cashCentavos + cwtCentavos;

  const cashAccount = proposal.paymentMethod === 'cash' ? '1020' : '1010';
  const lines: JournalEntryLine[] = [
    {
      accountCode: cashAccount,
      accountName: resolveAccountName(cashAccount, coa),
      description: `AR collection ${proposal.paymentReference}`,
      debitCentavos: cashCentavos,
      creditCentavos: 0,
      partnerName: proposal.payerCompany,
    },
  ];

  if (cwtCentavos > 0) {
    lines.push({
      accountCode: '1320',
      accountName: resolveAccountName('1320', coa),
      description: `BIR Form 2307 CWT (${proposal.bir2307CertificateNumber || 'Pending cert'})`,
      debitCentavos: cwtCentavos,
      creditCentavos: 0,
      partnerName: proposal.payerCompany,
    });
  }

  lines.push({
    accountCode: '1100',
    accountName: resolveAccountName('1100', coa),
    description: `AR settlement applied for ${proposal.payerCompany}`,
    debitCentavos: 0,
    creditCentavos: grossArCentavos,
    partnerName: proposal.payerCompany,
  });

  const { totalDebitCentavos, totalCreditCentavos, cleanedLines } = assertBalancedJournalLines(lines);

  return {
    id: `je_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    entryNumber: generateJournalNumber(existingEntries, entryDate),
    entryDate,
    periodKey: getPeriodKey(entryDate),
    branchId: proposal.branchId,
    sourceModule: 'ar_settlement',
    sourceDocumentId: proposal.id,
    sourceDocumentNumber: proposal.paymentReference,
    memo: `AR Settlement posted: ${proposal.payerCompany} (${proposal.paymentReference})`,
    lines: cleanedLines,
    totalDebitCentavos,
    totalCreditCentavos,
    status: 'posted',
    createdBy,
    createdByUid,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Automated Double-Entry JE for AP Supplier Bill (either clearing GR/IR from Receive, or direct Expense/Inventory + Input VAT -> AP).
 */
export function buildJournalEntryForApBill(
  bill: ApBill,
  existingEntries: JournalEntry[],
  createdBy: string,
  createdByUid?: string,
  coa: ChartOfAccount[] = DEFAULT_CHART_OF_ACCOUNTS
): JournalEntry {
  const subtotalCentavos = toCentavos(bill.subtotal);
  const vatCentavos = toCentavos(bill.vatAmount);
  const grossCentavos = subtotalCentavos + vatCentavos;
  const ewtCentavos = toCentavos(bill.ewtAmount);
  const netApCentavos = grossCentavos - ewtCentavos;

  const lines: JournalEntryLine[] = [];

  if (bill.linkedReceiveTransactionId) {
    // Clear GR/IR accrued during Receiving Report -> reclassify to AP Trade (+ EWT if withheld on bill)
    lines.push({
      accountCode: '2110',
      accountName: resolveAccountName('2110', coa),
      description: `3-Way Match GR/IR clearing for ${bill.linkedReceiveDocNumber || bill.billNumber}`,
      debitCentavos: grossCentavos,
      creditCentavos: 0,
      partnerName: bill.supplierName,
    });
  } else {
    // Standalone non-stock / service / direct expense supplier bill
    lines.push({
      accountCode: '6200',
      accountName: resolveAccountName('6200', coa),
      description: `Supplier bill ${bill.billNumber} (${bill.supplierInvoiceNumber})`,
      debitCentavos: subtotalCentavos,
      creditCentavos: 0,
      partnerName: bill.supplierName,
    });
    if (vatCentavos > 0) {
      lines.push({
        accountCode: '1310',
        accountName: resolveAccountName('1310', coa),
        description: `12% Input VAT on ${bill.supplierInvoiceNumber}`,
        debitCentavos: vatCentavos,
        creditCentavos: 0,
        partnerName: bill.supplierName,
      });
    }
  }

  lines.push({
    accountCode: '2100',
    accountName: resolveAccountName('2100', coa),
    description: `Accounts Payable to ${bill.supplierName} (${bill.supplierInvoiceNumber})`,
    debitCentavos: 0,
    creditCentavos: netApCentavos,
    partnerName: bill.supplierName,
  });

  if (ewtCentavos > 0) {
    lines.push({
      accountCode: '2220',
      accountName: resolveAccountName('2220', coa),
      description: `EWT withheld (${(bill.ewtRate * 100).toFixed(1)}%) on ${bill.billNumber}`,
      debitCentavos: 0,
      creditCentavos: ewtCentavos,
      partnerName: bill.supplierName,
    });
  }

  const { totalDebitCentavos, totalCreditCentavos, cleanedLines } = assertBalancedJournalLines(lines);

  return {
    id: `je_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    entryNumber: generateJournalNumber(existingEntries, bill.billDate),
    entryDate: bill.billDate,
    periodKey: getPeriodKey(bill.billDate),
    branchId: bill.branchId,
    sourceModule: 'ap_bill',
    sourceDocumentId: bill.id,
    sourceDocumentNumber: bill.billNumber,
    memo: `AP Supplier Bill ${bill.billNumber} — ${bill.supplierName} (Inv #${bill.supplierInvoiceNumber})`,
    lines: cleanedLines,
    totalDebitCentavos,
    totalCreditCentavos,
    status: 'posted',
    createdBy,
    createdByUid,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Automated Double-Entry JE for AP Check / Cash Disbursement Voucher.
 */
export function buildJournalEntryForApPayment(
  voucher: ApPaymentVoucher,
  existingEntries: JournalEntry[],
  createdBy: string,
  createdByUid?: string,
  coa: ChartOfAccount[] = DEFAULT_CHART_OF_ACCOUNTS
): JournalEntry {
  const grossCentavos = toCentavos(voucher.grossSettledAmount);
  const ewtCentavos = toCentavos(voucher.ewtWithheldAmount);
  const netCashCentavos = grossCentavos - ewtCentavos;
  const cashAcc = voucher.paymentMethod === 'cash' ? '1020' : '1010';

  const lines: JournalEntryLine[] = [
    {
      accountCode: '2100',
      accountName: resolveAccountName('2100', coa),
      description: `AP settlement ${voucher.voucherNumber} (${voucher.supplierName})`,
      debitCentavos: grossCentavos,
      creditCentavos: 0,
      partnerName: voucher.supplierName,
    },
    {
      accountCode: cashAcc,
      accountName: resolveAccountName(cashAcc, coa),
      description: `Disbursement ${voucher.voucherNumber}${voucher.checkNumber ? ` · Chk #${voucher.checkNumber}` : ''}`,
      debitCentavos: 0,
      creditCentavos: netCashCentavos,
      partnerName: voucher.supplierName,
    },
  ];

  if (ewtCentavos > 0) {
    lines.push({
      accountCode: '2220',
      accountName: resolveAccountName('2220', coa),
      description: `EWT payable on ${voucher.voucherNumber}`,
      debitCentavos: 0,
      creditCentavos: ewtCentavos,
      partnerName: voucher.supplierName,
    });
  }

  const { totalDebitCentavos, totalCreditCentavos, cleanedLines } = assertBalancedJournalLines(lines);

  return {
    id: `je_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    entryNumber: generateJournalNumber(existingEntries, voucher.paymentDate),
    entryDate: voucher.paymentDate,
    periodKey: getPeriodKey(voucher.paymentDate),
    branchId: voucher.branchId,
    sourceModule: 'ap_payment',
    sourceDocumentId: voucher.id,
    sourceDocumentNumber: voucher.voucherNumber,
    memo: `AP Disbursement Voucher ${voucher.voucherNumber} — ${voucher.supplierName}`,
    lines: cleanedLines,
    totalDebitCentavos,
    totalCreditCentavos,
    status: 'posted',
    createdBy,
    createdByUid,
    approvedBy: voucher.secondApprover || voucher.firstApprover,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Append-Only Reversal Builder: creates an exact opposite Journal Entry referencing the original.
 */
export function buildReversingJournalEntry(
  original: JournalEntry,
  existingEntries: JournalEntry[],
  reversalDate: string,
  reason: string,
  createdBy: string,
  createdByUid?: string
): JournalEntry {
  const reversedLines: JournalEntryLine[] = original.lines.map((l) => ({
    ...l,
    description: `REVERSAL: ${l.description}`,
    debitCentavos: l.creditCentavos,
    creditCentavos: l.debitCentavos,
  }));

  const { totalDebitCentavos, totalCreditCentavos, cleanedLines } =
    assertBalancedJournalLines(reversedLines);

  return {
    id: `je_rev_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    entryNumber: generateJournalNumber(existingEntries, reversalDate),
    entryDate: reversalDate,
    periodKey: getPeriodKey(reversalDate),
    branchId: original.branchId,
    sourceModule: 'reversal',
    sourceDocumentId: original.id,
    sourceDocumentNumber: original.entryNumber,
    memo: `Reversal of ${original.entryNumber}: ${reason}`,
    lines: cleanedLines,
    totalDebitCentavos,
    totalCreditCentavos,
    status: 'posted',
    reversesEntryId: original.id,
    createdBy,
    createdByUid,
    createdAt: new Date().toISOString(),
  };
}

function filterJournalEntries(
  entries: JournalEntry[],
  branchFilter: BranchId | 'all',
  startDate?: string,
  endDate?: string
): JournalEntry[] {
  return entries.filter((je) => {
    if (branchFilter !== 'all' && je.branchId !== branchFilter) return false;
    if (startDate && je.entryDate < startDate) return false;
    if (endDate && je.entryDate > endDate) return false;
    return true;
  });
}

/**
 * Trial Balance Report — guaranteed mathematically balanced when every posted JE is balanced.
 */
export function buildTrialBalance(
  entries: JournalEntry[],
  coa: ChartOfAccount[] = DEFAULT_CHART_OF_ACCOUNTS,
  branchFilter: BranchId | 'all' = 'all',
  startDate?: string,
  endDate?: string
): TrialBalanceReport {
  const filtered = filterJournalEntries(entries, branchFilter, startDate, endDate);
  const coaMap = new Map(coa.map((a) => [a.code, a]));
  const agg = new Map<string, { debit: number; credit: number; name: string }>();

  for (const je of filtered) {
    for (const line of je.lines) {
      const cur = agg.get(line.accountCode) || {
        debit: 0,
        credit: 0,
        name: coaMap.get(line.accountCode)?.name || line.accountName,
      };
      cur.debit += Math.round(line.debitCentavos || 0);
      cur.credit += Math.round(line.creditCentavos || 0);
      agg.set(line.accountCode, cur);
    }
  }

  let totalPeriodDebitC = 0;
  let totalPeriodCreditC = 0;
  let totalEndingDebitC = 0;
  let totalEndingCreditC = 0;

  const rows: TrialBalanceRow[] = Array.from(agg.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, val]) => {
      const acc = coaMap.get(code) || DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === code);
      const net = val.debit - val.credit;
      const endingDebitC = net > 0 ? net : 0;
      const endingCreditC = net < 0 ? Math.abs(net) : 0;

      totalPeriodDebitC += val.debit;
      totalPeriodCreditC += val.credit;
      totalEndingDebitC += endingDebitC;
      totalEndingCreditC += endingCreditC;

      return {
        accountCode: code,
        accountName: val.name,
        category: acc?.category || 'expense',
        normalBalance: acc?.normalBalance || 'debit',
        periodDebit: fromCentavos(val.debit),
        periodCredit: fromCentavos(val.credit),
        endingDebit: fromCentavos(endingDebitC),
        endingCredit: fromCentavos(endingCreditC),
      };
    });

  const varianceC = Math.abs(totalEndingDebitC - totalEndingCreditC);

  return {
    rows,
    totalPeriodDebit: fromCentavos(totalPeriodDebitC),
    totalPeriodCredit: fromCentavos(totalPeriodCreditC),
    totalEndingDebit: fromCentavos(totalEndingDebitC),
    totalEndingCredit: fromCentavos(totalEndingCreditC),
    isBalanced: varianceC === 0,
    variance: fromCentavos(varianceC),
  };
}

/**
 * Income Statement (Profit & Loss) computed directly from posted General Ledger entries.
 */
export function buildIncomeStatement(
  entries: JournalEntry[],
  coa: ChartOfAccount[] = DEFAULT_CHART_OF_ACCOUNTS,
  branchFilter: BranchId | 'all' = 'all',
  startDate?: string,
  endDate?: string
): IncomeStatementReport {
  const tb = buildTrialBalance(entries, coa, branchFilter, startDate, endDate);
  const netByCode = new Map<string, number>(); // positive = credit balance for revenue, debit for cost/expense
  for (const r of tb.rows) {
    const rawCreditMinusDebit = toCentavos(r.periodCredit) - toCentavos(r.periodDebit);
    netByCode.set(r.accountCode, rawCreditMinusDebit);
  }

  const grossSalesC = Math.max(0, netByCode.get('4100') || 0);
  const salesReturnsC = Math.max(0, -(netByCode.get('4110') || 0));
  const salesDiscountsC = Math.max(0, -(netByCode.get('4120') || 0));
  const netSalesC = grossSalesC - salesReturnsC - salesDiscountsC;

  const cogsC = -(netByCode.get('5100') || 0);
  const purchaseVarC = -(netByCode.get('5110') || 0);
  const grossProfitC = netSalesC - cogsC - purchaseVarC;

  const otherIncomeC = netByCode.get('4200') || 0;

  const operatingExpenses: Array<{ accountCode: string; accountName: string; amount: number }> = [];
  let totalOpExC = 0;
  for (const r of tb.rows) {
    if (r.category === 'expense') {
      const expC = toCentavos(r.periodDebit) - toCentavos(r.periodCredit);
      if (expC !== 0) {
        operatingExpenses.push({
          accountCode: r.accountCode,
          accountName: r.accountName,
          amount: fromCentavos(expC),
        });
        totalOpExC += expC;
      }
    }
  }

  const netIncomeC = grossProfitC + otherIncomeC - totalOpExC;
  const grossMarginPct = netSalesC > 0 ? Number(((grossProfitC / netSalesC) * 100).toFixed(2)) : 0;

  return {
    grossSales: fromCentavos(grossSalesC),
    salesReturns: fromCentavos(salesReturnsC),
    salesDiscounts: fromCentavos(salesDiscountsC),
    netSales: fromCentavos(netSalesC),
    costOfGoodsSold: fromCentavos(cogsC),
    purchaseReturnVariance: fromCentavos(purchaseVarC),
    grossProfit: fromCentavos(grossProfitC),
    grossMarginPct,
    otherIncome: fromCentavos(otherIncomeC),
    operatingExpenses,
    totalOperatingExpenses: fromCentavos(totalOpExC),
    netIncome: fromCentavos(netIncomeC),
  };
}

/**
 * Balance Sheet (Statement of Financial Position) as of endDate.
 * Automatically folds Current Period Net Income into Equity so Assets === Liabilities + Equity.
 */
export function buildBalanceSheet(
  entries: JournalEntry[],
  coa: ChartOfAccount[] = DEFAULT_CHART_OF_ACCOUNTS,
  branchFilter: BranchId | 'all' = 'all',
  asOfDate?: string
): BalanceSheetReport {
  const tb = buildTrialBalance(entries, coa, branchFilter, undefined, asOfDate);
  const pnl = buildIncomeStatement(entries, coa, branchFilter, undefined, asOfDate);
  const coaMap = new Map(coa.map((a) => [a.code, a]));

  const assets: BalanceSheetReport['assets'] = [];
  const liabilities: BalanceSheetReport['liabilities'] = [];
  const equity: BalanceSheetReport['equity'] = [];

  let totalAssetsC = 0;
  let totalLiabilitiesC = 0;
  let totalEquityC = 0;

  for (const r of tb.rows) {
    const acc = coaMap.get(r.accountCode) || DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === r.accountCode);
    const subCategory = acc?.subCategory || 'General';
    if (r.category === 'asset') {
      const balC = toCentavos(r.periodDebit) - toCentavos(r.periodCredit);
      if (balC !== 0) {
        assets.push({
          accountCode: r.accountCode,
          accountName: r.accountName,
          subCategory,
          balance: fromCentavos(balC),
        });
        totalAssetsC += balC;
      }
    } else if (r.category === 'liability') {
      const balC = toCentavos(r.periodCredit) - toCentavos(r.periodDebit);
      if (balC !== 0) {
        liabilities.push({
          accountCode: r.accountCode,
          accountName: r.accountName,
          subCategory,
          balance: fromCentavos(balC),
        });
        totalLiabilitiesC += balC;
      }
    } else if (r.category === 'equity') {
      const balC = toCentavos(r.periodCredit) - toCentavos(r.periodDebit);
      if (balC !== 0) {
        equity.push({
          accountCode: r.accountCode,
          accountName: r.accountName,
          subCategory,
          balance: fromCentavos(balC),
        });
        totalEquityC += balC;
      }
    }
  }

  const netIncomeC = toCentavos(pnl.netIncome);
  totalEquityC += netIncomeC;
  const totalLiabAndEquityC = totalLiabilitiesC + totalEquityC;
  const varianceC = Math.abs(totalAssetsC - totalLiabAndEquityC);

  return {
    assets,
    totalAssets: fromCentavos(totalAssetsC),
    liabilities,
    totalLiabilities: fromCentavos(totalLiabilitiesC),
    equity,
    currentPeriodNetIncome: pnl.netIncome,
    totalEquity: fromCentavos(totalEquityC),
    totalLiabilitiesAndEquity: fromCentavos(totalLiabAndEquityC),
    isBalanced: varianceC === 0,
    variance: fromCentavos(varianceC),
  };
}

/**
 * Cash Flow Summary derived from Cash in Bank (1010) and Petty Cash (1020) movements.
 */
export function buildCashFlowSummary(
  entries: JournalEntry[],
  branchFilter: BranchId | 'all' = 'all',
  startDate?: string,
  endDate?: string
): CashFlowSummaryReport {
  const periodEntries = filterJournalEntries(entries, branchFilter, startDate, endDate);
  const cumulativeEntries = filterJournalEntries(entries, branchFilter, undefined, endDate);

  let arInflowsC = 0;
  let apOutflowsC = 0;
  let otherNetC = 0;

  for (const je of periodEntries) {
    for (const l of je.lines) {
      if (l.accountCode !== '1010' && l.accountCode !== '1020') continue;
      const net = l.debitCentavos - l.creditCentavos;
      if (je.sourceModule === 'ar_settlement') arInflowsC += net;
      else if (je.sourceModule === 'ap_payment') apOutflowsC += Math.abs(Math.min(0, net));
      else otherNetC += net;
    }
  }

  let endingCashC = 0;
  for (const je of cumulativeEntries) {
    for (const l of je.lines) {
      if (l.accountCode === '1010' || l.accountCode === '1020') {
        endingCashC += l.debitCentavos - l.creditCentavos;
      }
    }
  }

  return {
    cashInflowsAr: fromCentavos(arInflowsC),
    cashOutflowsAp: fromCentavos(apOutflowsC),
    otherOperatingCashNet: fromCentavos(otherNetC),
    netCashChange: fromCentavos(arInflowsC - apOutflowsC + otherNetC),
    endingCashBalance: fromCentavos(endingCashC),
  };
}

function daysBetween(olderDateStr: string, newerDateStr: string): number {
  const older = new Date(`${olderDateStr.slice(0, 10)}T00:00:00`);
  const newer = new Date(`${newerDateStr.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(older.getTime()) || Number.isNaN(newer.getTime())) return 0;
  return Math.floor((newer.getTime() - older.getTime()) / 86_400_000);
}

function addAgingBucket(row: AgingRow, daysPastDue: number, amount: number) {
  if (daysPastDue <= 0) row.current = Number((row.current + amount).toFixed(2));
  else if (daysPastDue <= 30) row.days1To30 = Number((row.days1To30 + amount).toFixed(2));
  else if (daysPastDue <= 60) row.days31To60 = Number((row.days31To60 + amount).toFixed(2));
  else if (daysPastDue <= 90) row.days61To90 = Number((row.days61To90 + amount).toFixed(2));
  else row.days90Plus = Number((row.days90Plus + amount).toFixed(2));
  row.totalOutstanding = Number((row.totalOutstanding + amount).toFixed(2));
  row.documentCount += 1;
}

function finalizeAgingReport(asOfDate: string, map: Map<string, AgingRow>): AgingReport {
  const rows = Array.from(map.values())
    .filter((r) => r.totalOutstanding > 0)
    .sort((a, b) => b.totalOutstanding - a.totalOutstanding);
  const totals = rows.reduce(
    (acc, r) => ({
      current: Number((acc.current + r.current).toFixed(2)),
      days1To30: Number((acc.days1To30 + r.days1To30).toFixed(2)),
      days31To60: Number((acc.days31To60 + r.days31To60).toFixed(2)),
      days61To90: Number((acc.days61To90 + r.days61To90).toFixed(2)),
      days90Plus: Number((acc.days90Plus + r.days90Plus).toFixed(2)),
      totalOutstanding: Number((acc.totalOutstanding + r.totalOutstanding).toFixed(2)),
    }),
    { current: 0, days1To30: 0, days31To60: 0, days61To90: 0, days90Plus: 0, totalOutstanding: 0 }
  );
  return { asOfDate, rows, totals };
}

/**
 * Accounts Receivable (AR) Aging Report from open Sales Orders net of posted ledger credits.
 */
export function buildArAgingReport(
  salesOrders: SalesOrder[],
  ledgerEntries: CustomerLedgerEntry[],
  branchFilter: BranchId | 'all' = 'all',
  asOfDate = new Date().toISOString().split('T')[0]
): AgingReport {
  // Calculate total credits already posted per customer company in CustomerLedger
  const creditsByCompany = new Map<string, number>();
  for (const e of ledgerEntries) {
    if (branchFilter !== 'all' && e.branchId !== branchFilter) continue;
    if (e.isReversed) continue;
    const key = e.companyName.trim().toLowerCase();
    creditsByCompany.set(key, (creditsByCompany.get(key) || 0) + (e.credit || 0));
  }

  const map = new Map<string, AgingRow>();
  const activeOrders = salesOrders
    .filter((so) => {
      if (branchFilter !== 'all' && so.branchId && so.branchId !== branchFilter) return false;
      return so.status !== 'cancelled' && so.status !== 'rejected' && so.status !== 'fulfilled';
    })
    .sort((a, b) => (a.orderDate || '').localeCompare(b.orderDate || ''));

  for (const so of activeOrders) {
    const companyKey = (so.clientCompany || so.clientName || 'Client').trim().toLowerCase();
    let remainingCredits = creditsByCompany.get(companyKey) || 0;
    const applied = Math.min(remainingCredits, so.totalAmount || 0);
    creditsByCompany.set(companyKey, Math.max(0, remainingCredits - applied));

    const openBalance = Number(((so.totalAmount || 0) - applied).toFixed(2));
    if (openBalance <= 0) continue;

    // Parse payment term days (e.g. "30 Days Net" -> 30, "COD" -> 0)
    const termMatch = String(so.paymentTerms || '').match(/(\d+)/);
    const termDays = termMatch ? Number(termMatch[1]) : 30;
    const ageDays = daysBetween(so.orderDate || asOfDate, asOfDate);
    const daysPastDue = ageDays - termDays;

    const existing = map.get(companyKey) || {
      partyName: so.clientCompany || so.clientName,
      documentCount: 0,
      current: 0,
      days1To30: 0,
      days31To60: 0,
      days61To90: 0,
      days90Plus: 0,
      totalOutstanding: 0,
    };
    addAgingBucket(existing, daysPastDue, openBalance);
    map.set(companyKey, existing);
  }

  return finalizeAgingReport(asOfDate, map);
}

/**
 * Accounts Payable (AP) Aging Report from open/partial Supplier Bills.
 */
export function buildApAgingReport(
  bills: ApBill[],
  branchFilter: BranchId | 'all' = 'all',
  asOfDate = new Date().toISOString().split('T')[0]
): AgingReport {
  const map = new Map<string, AgingRow>();

  for (const bill of bills) {
    if (branchFilter !== 'all' && bill.branchId !== branchFilter) continue;
    if (bill.status === 'paid' || bill.status === 'voided' || bill.balanceDue <= 0) continue;
    const key = bill.supplierId || bill.supplierName.toLowerCase();
    const daysPastDue = daysBetween(bill.dueDate || bill.billDate, asOfDate);
    const existing = map.get(key) || {
      partyName: bill.supplierName,
      documentCount: 0,
      current: 0,
      days1To30: 0,
      days31To60: 0,
      days61To90: 0,
      days90Plus: 0,
      totalOutstanding: 0,
    };
    addAgingBucket(existing, daysPastDue, bill.balanceDue);
    map.set(key, existing);
  }

  return finalizeAgingReport(asOfDate, map);
}

/**
 * Philippine BIR VAT & Withholding Tax Summary computed from GL accounts 2210, 1310, 1320, 2220.
 */
export function buildVatAndWithholdingReport(
  entries: JournalEntry[],
  branchFilter: BranchId | 'all' = 'all',
  startDate?: string,
  endDate?: string
): VatAndWithholdingReport {
  const filtered = filterJournalEntries(entries, branchFilter, startDate, endDate);
  let outputVatC = 0;
  let inputVatC = 0;
  let cwt2307C = 0;
  let ewtPayableC = 0;

  for (const je of filtered) {
    for (const l of je.lines) {
      if (l.accountCode === '2210') outputVatC += l.creditCentavos - l.debitCentavos;
      else if (l.accountCode === '1310') inputVatC += l.debitCentavos - l.creditCentavos;
      else if (l.accountCode === '1320') cwt2307C += l.debitCentavos - l.creditCentavos;
      else if (l.accountCode === '2220') ewtPayableC += l.creditCentavos - l.debitCentavos;
    }
  }

  return {
    outputVat: fromCentavos(outputVatC),
    inputVat: fromCentavos(inputVatC),
    netVatPayable: fromCentavos(outputVatC - inputVatC),
    bir2307CwtReceivable: fromCentavos(cwt2307C),
    ewtPayableToBir: fromCentavos(ewtPayableC),
  };
}
