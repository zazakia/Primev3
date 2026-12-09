/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Building,
  CheckCircle2,
  FileBarChart2,
  FileText,
  Landmark,
  Lock,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { BRANCHES, BranchId, UserRole } from '../types/branchesAndRoles';
import {
  AccountCategory,
  AccountingPeriod,
  ApBill,
  ApPaymentMethod,
  ApPaymentVoucher,
  ChartOfAccount,
  JournalEntry,
  JournalEntryLine,
  SupplierRecord,
} from '../types/accounting';
import { InventoryItem, InventoryTransaction } from '../types/inventory';
import { SalesOrder } from '../types/salesOrder';
import { CustomerLedgerEntry } from '../types/settlement';
import {
  assertBalancedJournalLines,
  buildApAgingReport,
  buildArAgingReport,
  buildJournalEntryForApBill,
  buildJournalEntryForApPayment,
  buildReversingJournalEntry,
  buildTrialBalance,
  canPostToAccountingPeriod,
  DEFAULT_CHART_OF_ACCOUNTS,
  formatPeriodLabel,
  FOUR_EYES_AP_THRESHOLD,
  generateApBillNumber,
  generateApVoucherNumber,
  generateJournalNumber,
  getPeriodKey,
} from '../utils/accountingEngine';
import { fromCentavos, toCentavos } from '../utils/inventoryEngine';
import { formatPhp, PrintableDocumentPayload } from '../utils/printTransactionForms';
import { AccountingReportsPanel } from './AccountingReportsPanel';

type AccountingSubTab =
  | 'ar'
  | 'ap'
  | 'gl'
  | 'coa'
  | 'reports'
  | 'periods';

interface AccountingSystemViewProps {
  selectedBranch: BranchId;
  currentRole: UserRole;
  currentUserName: string;
  currentUserUid?: string;
  salesOrders: SalesOrder[];
  customerLedger: CustomerLedgerEntry[];
  inventoryItems: InventoryItem[];
  inventoryTransactions: InventoryTransaction[];
  chartOfAccounts: ChartOfAccount[];
  journalEntries: JournalEntry[];
  suppliers: SupplierRecord[];
  apBills: ApBill[];
  apPayments: ApPaymentVoucher[];
  accountingPeriods: AccountingPeriod[];
  onInitializeAccountingDefaults: () => Promise<void>;
  onUpsertChartOfAccount: (acc: ChartOfAccount, isUpdate: boolean) => Promise<void>;
  onPostManualJournalEntry: (entry: JournalEntry) => Promise<void>;
  onReverseJournalEntry: (originalId: string, reversingEntry: JournalEntry) => Promise<void>;
  onUpsertSupplier: (supplier: SupplierRecord, isUpdate: boolean) => Promise<void>;
  onPostApBillWithGl: (
    bill: ApBill,
    je: JournalEntry,
    linkedReceiveTxId?: string
  ) => Promise<void>;
  onCreateApVoucher: (voucher: ApPaymentVoucher) => Promise<void>;
  onApproveApVoucher: (
    voucherId: string,
    updates: {
      status: ApPaymentVoucher['status'];
      firstApprover?: string;
      firstApprovedAt?: string;
      secondApprover?: string;
      secondApprovedAt?: string;
    }
  ) => Promise<void>;
  onPostApVoucherWithGl: (
    voucher: ApPaymentVoucher,
    je: JournalEntry,
    updatedBills: Array<{
      billId: string;
      paidAmount: number;
      balanceDue: number;
      status: ApBill['status'];
    }>
  ) => Promise<void>;
  onUpsertAccountingPeriod: (period: AccountingPeriod, isUpdate: boolean) => Promise<void>;
  onOpenPrintDocument: (
    payload: PrintableDocumentPayload,
    onPrinted?: () => void
  ) => void;
  onIncrementPrintCount: (
    col: 'apPayments' | 'journalEntries',
    docId: string,
    nextCount: number
  ) => Promise<void>;
}

export const AccountingSystemView: React.FC<AccountingSystemViewProps> = ({
  selectedBranch,
  currentRole,
  currentUserName,
  currentUserUid,
  salesOrders,
  customerLedger,
  inventoryItems,
  inventoryTransactions,
  chartOfAccounts,
  journalEntries,
  suppliers,
  apBills,
  apPayments,
  accountingPeriods,
  onInitializeAccountingDefaults,
  onUpsertChartOfAccount,
  onPostManualJournalEntry,
  onReverseJournalEntry,
  onUpsertSupplier,
  onPostApBillWithGl,
  onCreateApVoucher,
  onApproveApVoucher,
  onPostApVoucherWithGl,
  onUpsertAccountingPeriod,
  onOpenPrintDocument,
  onIncrementPrintCount,
}) => {
  const today = new Date().toISOString().split('T')[0];
  const [subTab, setSubTab] = useState<AccountingSubTab>('ar');
  const [branchScope, setBranchScope] = useState<BranchId | 'all'>('all');
  const [apSection, setApSection] = useState<'bills' | 'vouchers' | 'suppliers' | 'aging'>('bills');
  const [isInitializing, setIsInitializing] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const effectiveCoa =
    chartOfAccounts.length > 0 ? chartOfAccounts : DEFAULT_CHART_OF_ACCOUNTS;

  // --- LIVE METRICS ---
  const arAging = useMemo(
    () => buildArAgingReport(salesOrders, customerLedger, branchScope, today),
    [salesOrders, customerLedger, branchScope, today]
  );

  const apAging = useMemo(
    () => buildApAgingReport(apBills, branchScope, today),
    [apBills, branchScope, today]
  );

  const trialBalance = useMemo(
    () => buildTrialBalance(journalEntries, effectiveCoa, branchScope),
    [journalEntries, effectiveCoa, branchScope]
  );

  const unbilledReceives = useMemo(
    () =>
      inventoryTransactions.filter(
        (tx) =>
          tx.transactionType === 'receive' &&
          tx.status === 'posted' &&
          !tx.linkedApBillId
      ),
    [inventoryTransactions]
  );

  // --- MODALS STATE ---
  // 1. Supplier Modal
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [supplierForm, setSupplierForm] = useState({
    code: '',
    name: '',
    tin: '',
    vatRegistered: true,
    defaultEwtRate: '0.01',
    paymentTerms: '30 Days Net',
    paymentDays: '30',
    contactPerson: '',
    email: '',
    phone: '',
    address: '',
  });

  // 2. AP Bill Modal
  const [billModalOpen, setBillModalOpen] = useState(false);
  const [billForm, setBillForm] = useState({
    supplierId: '',
    supplierInvoiceNumber: '',
    billDate: today,
    linkedReceiveId: '',
    description: 'Merchandise Purchase / Operating Expense',
    subtotal: '',
    applyVat: true,
    ewtRate: '0.01',
    notes: '',
  });

  // 3. AP Check / Cash Disbursement Voucher Modal
  const [voucherModalOpen, setVoucherModalOpen] = useState(false);
  const [voucherForm, setVoucherForm] = useState({
    supplierId: '',
    paymentDate: today,
    paymentMethod: 'check' as ApPaymentMethod,
    bankName: 'Metropolitan Bank & Trust Co.',
    checkNumber: '',
    selectedBillIds: [] as string[],
    notes: '',
  });

  // 4. Manual Journal Entry Modal
  const [jvModalOpen, setJvModalOpen] = useState(false);
  const [jvDate, setJvDate] = useState(today);
  const [jvMemo, setJvMemo] = useState('');
  const [jvLines, setJvLines] = useState<
    Array<{ accountCode: string; description: string; debit: string; credit: string }>
  >([
    { accountCode: '6200', description: '', debit: '', credit: '' },
    { accountCode: '1010', description: '', debit: '', credit: '' },
  ]);

  // 5. Custom COA Modal
  const [coaModalOpen, setCoaModalOpen] = useState(false);
  const [coaForm, setCoaForm] = useState({
    code: '',
    name: '',
    category: 'expense' as AccountCategory,
    subCategory: 'Operating Expenses',
    description: '',
  });

  // 6. Period Modal
  const [newPeriodKey, setNewPeriodKey] = useState(getPeriodKey(today));

  // --- HANDLERS ---

  const handlePrintCustomerSoa = (customerName: string) => {
    const key = customerName.trim().toLowerCase();
    const orderRows = salesOrders
      .filter(
        (so) =>
          (so.clientCompany || so.clientName || '').trim().toLowerCase() === key &&
          so.status !== 'cancelled' &&
          so.status !== 'rejected'
      )
      .map((so) => ({
        date: so.orderDate,
        reference: so.orderNumber,
        description: `Sales Order / Invoice (${so.paymentTerms})`,
        debit: so.totalAmount || 0,
        credit: 0,
      }));
    const creditRows = customerLedger
      .filter(
        (e) =>
          !e.isReversed &&
          e.companyName.trim().toLowerCase() === key &&
          e.credit > 0
      )
      .map((e) => ({
        date: e.date,
        reference: e.referenceNumber,
        description: e.description,
        debit: 0,
        credit: e.credit,
      }));

    const combined = [...orderRows, ...creditRows].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    let running = 0;
    const rows = combined.map((r) => {
      running = Math.max(0, Number((running + r.debit - r.credit).toFixed(2)));
      return { ...r, balance: running };
    });

    onOpenPrintDocument({
      kind: 'ar_soa',
      data: {
        customerName,
        asOfDate: today,
        branchLabel:
          branchScope === 'all'
            ? 'Consolidated (Davao + GenSan)'
            : BRANCHES[branchScope].name,
        rows,
        totalDue: running,
      },
    });
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierForm.name.trim()) return;
    setActionError(null);
    const sup: SupplierRecord = {
      id: `sup_${Date.now()}`,
      code:
        supplierForm.code.trim().toUpperCase() ||
        `SUP-${String(suppliers.length + 1).padStart(3, '0')}`,
      name: supplierForm.name.trim(),
      tin: supplierForm.tin.trim() || undefined,
      vatRegistered: supplierForm.vatRegistered,
      defaultEwtRate: Number(supplierForm.defaultEwtRate) || 0,
      paymentTerms: supplierForm.paymentTerms.trim() || '30 Days Net',
      paymentDays: Math.max(0, Number(supplierForm.paymentDays) || 30),
      contactPerson: supplierForm.contactPerson.trim() || undefined,
      email: supplierForm.email.trim() || undefined,
      phone: supplierForm.phone.trim() || undefined,
      address: supplierForm.address.trim() || undefined,
      isActive: true,
    };
    await onUpsertSupplier(sup, false);
    setSupplierModalOpen(false);
    setSupplierForm({
      code: '',
      name: '',
      tin: '',
      vatRegistered: true,
      defaultEwtRate: '0.01',
      paymentTerms: '30 Days Net',
      paymentDays: '30',
      contactPerson: '',
      email: '',
      phone: '',
      address: '',
    });
  };

  const handleSaveApBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const periodCheck = canPostToAccountingPeriod(
      billForm.billDate,
      accountingPeriods,
      currentRole
    );
    if (!periodCheck.allowed) {
      setActionError(periodCheck.reason || 'Period is closed.');
      return;
    }

    const sup = suppliers.find((s) => s.id === billForm.supplierId);
    const linkedTx = unbilledReceives.find((t) => t.id === billForm.linkedReceiveId);
    const subtotal = linkedTx ? linkedTx.subtotalCost : Number(billForm.subtotal) || 0;
    if (!sup || subtotal <= 0 || !billForm.supplierInvoiceNumber.trim()) {
      setActionError('Supplier, Supplier Invoice #, and a positive subtotal are required.');
      return;
    }

    const vatRate = billForm.applyVat ? 0.12 : 0;
    const vatAmount = linkedTx
      ? linkedTx.vatAmount || Number((subtotal * vatRate).toFixed(2))
      : Number((subtotal * vatRate).toFixed(2));
    const ewtRate = Number(billForm.ewtRate) || 0;
    const ewtAmount = Number((subtotal * ewtRate).toFixed(2));
    const grossAmount = Number((subtotal + vatAmount).toFixed(2));
    const netPayableAmount = Number((grossAmount - ewtAmount).toFixed(2));

    const dueDateObj = new Date(`${billForm.billDate}T00:00:00`);
    dueDateObj.setDate(dueDateObj.getDate() + (sup.paymentDays || 30));
    const dueDate = dueDateObj.toISOString().split('T')[0];

    const bill: ApBill = {
      id: `apb_${Date.now()}`,
      billNumber: generateApBillNumber(apBills, billForm.billDate),
      supplierInvoiceNumber: billForm.supplierInvoiceNumber.trim(),
      supplierId: sup.id,
      supplierName: sup.name,
      branchId: linkedTx?.branchId || selectedBranch,
      billDate: billForm.billDate,
      dueDate,
      linkedReceiveTransactionId: linkedTx?.id,
      linkedReceiveDocNumber: linkedTx?.documentNumber,
      lines: linkedTx
        ? linkedTx.lines.map((l) => ({
            description: `${l.sku} — ${l.description}`,
            sku: l.sku,
            quantity: l.quantity,
            unitCost: l.unitCost,
            amount: l.lineCostTotal,
          }))
        : [
            {
              description: billForm.description.trim() || 'Supplier Expense',
              quantity: 1,
              unitCost: subtotal,
              amount: subtotal,
            },
          ],
      subtotal,
      vatRate,
      vatAmount,
      ewtRate,
      ewtAmount,
      grossAmount,
      netPayableAmount,
      debitMemoAmount: 0,
      paidAmount: 0,
      balanceDue: netPayableAmount,
      status: 'open',
      notes: billForm.notes.trim() || undefined,
      encodedBy: currentUserName,
    };

    const je = buildJournalEntryForApBill(
      bill,
      journalEntries,
      currentUserName,
      currentUserUid,
      effectiveCoa
    );
    await onPostApBillWithGl(bill, je, linkedTx?.id);
    setBillModalOpen(false);
  };

  const handleCreateVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const sup = suppliers.find((s) => s.id === voucherForm.supplierId);
    const chosenBills = apBills.filter(
      (b) =>
        voucherForm.selectedBillIds.includes(b.id) &&
        b.balanceDue > 0 &&
        b.status !== 'paid' &&
        b.status !== 'voided'
    );
    if (!sup || chosenBills.length === 0) {
      setActionError('Select a supplier and at least one open AP bill.');
      return;
    }

    const allocations = chosenBills.map((b) => ({
      billId: b.id,
      billNumber: b.billNumber,
      supplierInvoiceNumber: b.supplierInvoiceNumber,
      appliedAmount: b.balanceDue,
      ewtApplied: 0, // EWT already withheld on Bill posting
    }));
    const grossSettledAmount = Number(
      allocations.reduce((s, a) => s + a.appliedAmount, 0).toFixed(2)
    );
    const ewtWithheldAmount = Number(
      allocations.reduce((s, a) => s + a.ewtApplied, 0).toFixed(2)
    );
    const netDisbursementAmount = Number(
      (grossSettledAmount - ewtWithheldAmount).toFixed(2)
    );

    const voucher: ApPaymentVoucher = {
      id: `apv_${Date.now()}`,
      voucherNumber: generateApVoucherNumber(apPayments, voucherForm.paymentDate),
      paymentDate: voucherForm.paymentDate,
      branchId: selectedBranch,
      supplierId: sup.id,
      supplierName: sup.name,
      paymentMethod: voucherForm.paymentMethod,
      bankName: voucherForm.bankName.trim() || undefined,
      checkNumber: voucherForm.checkNumber.trim() || undefined,
      allocations,
      grossSettledAmount,
      ewtWithheldAmount,
      netDisbursementAmount,
      requiresFourEyesApproval: netDisbursementAmount >= FOUR_EYES_AP_THRESHOLD,
      status: 'pending_approval',
      encodedBy: currentUserName,
      encodedByUid: currentUserUid,
      notes: voucherForm.notes.trim() || undefined,
      printCount: 0,
    };

    await onCreateApVoucher(voucher);
    setVoucherModalOpen(false);
    setVoucherForm((p) => ({ ...p, selectedBillIds: [], checkNumber: '', notes: '' }));
  };

  const handleVoucherWorkflow = async (voucher: ApPaymentVoucher) => {
    setActionError(null);
    const periodCheck = canPostToAccountingPeriod(
      voucher.paymentDate,
      accountingPeriods,
      currentRole
    );
    if (!periodCheck.allowed) {
      setActionError(periodCheck.reason || 'Period is locked.');
      return;
    }

    const nowIso = new Date().toISOString();
    // Four-Eyes dual approval gate for >= ₱100,000
    if (voucher.requiresFourEyesApproval && !voucher.firstApprover) {
      await onApproveApVoucher(voucher.id, {
        status: 'approved',
        firstApprover: currentUserName,
        firstApprovedAt: nowIso,
      });
      return;
    }

    // Final approval & post to GL + update AP Bills
    const finalVoucher: ApPaymentVoucher = {
      ...voucher,
      firstApprover: voucher.firstApprover || currentUserName,
      firstApprovedAt: voucher.firstApprovedAt || nowIso,
      secondApprover: voucher.requiresFourEyesApproval ? currentUserName : undefined,
      secondApprovedAt: voucher.requiresFourEyesApproval ? nowIso : undefined,
    };
    const je = buildJournalEntryForApPayment(
      finalVoucher,
      journalEntries,
      currentUserName,
      currentUserUid,
      effectiveCoa
    );

    const updatedBills = voucher.allocations
      .map((alloc) => {
        const bill = apBills.find((b) => b.id === alloc.billId);
        if (!bill) return null;
        const nextPaid = Number((bill.paidAmount + alloc.appliedAmount).toFixed(2));
        const nextDue = Math.max(
          0,
          Number((bill.netPayableAmount - bill.debitMemoAmount - nextPaid).toFixed(2))
        );
        const nextStatus: ApBill['status'] = nextDue <= 0 ? 'paid' : 'partial';
        return {
          billId: bill.id,
          paidAmount: nextPaid,
          balanceDue: nextDue,
          status: nextStatus,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    await onPostApVoucherWithGl(finalVoucher, je, updatedBills);
  };

  const handlePostManualJv = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const periodCheck = canPostToAccountingPeriod(jvDate, accountingPeriods, currentRole);
    if (!periodCheck.allowed) {
      setActionError(periodCheck.reason || 'Accounting period is closed.');
      return;
    }

    try {
      const builtLines: JournalEntryLine[] = jvLines.map((l) => {
        const acc = effectiveCoa.find((a) => a.code === l.accountCode);
        return {
          accountCode: l.accountCode,
          accountName: acc?.name || `Account ${l.accountCode}`,
          description: l.description.trim() || jvMemo.trim() || 'Manual Journal Entry',
          debitCentavos: toCentavos(Number(l.debit) || 0),
          creditCentavos: toCentavos(Number(l.credit) || 0),
        };
      });
      const { totalDebitCentavos, totalCreditCentavos, cleanedLines } =
        assertBalancedJournalLines(builtLines);

      const entry: JournalEntry = {
        id: `je_${Date.now()}`,
        entryNumber: generateJournalNumber(journalEntries, jvDate),
        entryDate: jvDate,
        periodKey: getPeriodKey(jvDate),
        branchId: selectedBranch,
        sourceModule: 'manual_jv',
        memo: jvMemo.trim() || 'Manual Adjusting Journal Entry',
        lines: cleanedLines,
        totalDebitCentavos,
        totalCreditCentavos,
        status: 'posted',
        createdBy: currentUserName,
        createdByUid: currentUserUid,
        printCount: 0,
      };
      await onPostManualJournalEntry(entry);
      setJvModalOpen(false);
      setJvMemo('');
      setJvLines([
        { accountCode: '6200', description: '', debit: '', credit: '' },
        { accountCode: '1010', description: '', debit: '', credit: '' },
      ]);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Invalid journal entry.');
    }
  };

  const handleReverseJe = async (entry: JournalEntry) => {
    setActionError(null);
    const periodCheck = canPostToAccountingPeriod(today, accountingPeriods, currentRole);
    if (!periodCheck.allowed) {
      setActionError(periodCheck.reason || 'Current period is closed.');
      return;
    }
    const rev = buildReversingJournalEntry(
      entry,
      journalEntries,
      today,
      `Staff reversal by ${currentUserName}`,
      currentUserName,
      currentUserUid
    );
    await onReverseJournalEntry(entry.id, rev);
  };

  const handleSaveCustomCoa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!coaForm.code.trim() || !coaForm.name.trim()) return;
    const normalBalance =
      coaForm.category === 'asset' ||
      coaForm.category === 'cogs' ||
      coaForm.category === 'expense'
        ? 'debit'
        : 'credit';
    const acc: ChartOfAccount = {
      id: `coa_${coaForm.code.trim().replace(/[^a-zA-Z0-9]/g, '')}`,
      code: coaForm.code.trim(),
      name: coaForm.name.trim(),
      category: coaForm.category,
      normalBalance,
      subCategory: coaForm.subCategory.trim() || 'General',
      isControlAccount: false,
      isSystemProtected: false,
      isActive: true,
      description: coaForm.description.trim() || undefined,
    };
    await onUpsertChartOfAccount(acc, false);
    setCoaModalOpen(false);
    setCoaForm({
      code: '',
      name: '',
      category: 'expense',
      subCategory: 'Operating Expenses',
      description: '',
    });
  };

  const handleTransitionPeriod = async (
    periodKey: string,
    targetStatus: AccountingPeriod['status']
  ) => {
    setActionError(null);
    const existing = accountingPeriods.find((p) => p.periodKey === periodKey);
    const nowIso = new Date().toISOString();
    const nextPeriod: AccountingPeriod = existing
      ? {
          ...existing,
          status: targetStatus,
          closedBy: targetStatus === 'soft_closed' ? currentUserName : existing.closedBy,
          closedAt: targetStatus === 'soft_closed' ? nowIso : existing.closedAt,
          lockedBy: targetStatus === 'locked' ? currentUserName : existing.lockedBy,
          lockedAt: targetStatus === 'locked' ? nowIso : existing.lockedAt,
        }
      : {
          id: `period_${periodKey.replace('-', '_')}`,
          periodKey,
          label: formatPeriodLabel(periodKey),
          status: targetStatus,
          closedBy: targetStatus === 'soft_closed' ? currentUserName : undefined,
          closedAt: targetStatus === 'soft_closed' ? nowIso : undefined,
          lockedBy: targetStatus === 'locked' ? currentUserName : undefined,
          lockedAt: targetStatus === 'locked' ? nowIso : undefined,
        };
    await onUpsertAccountingPeriod(nextPeriod, Boolean(existing));
  };

  // Manual JV balance preview
  const jvTotals = useMemo(() => {
    const dr = jvLines.reduce((s, l) => s + toCentavos(Number(l.debit) || 0), 0);
    const cr = jvLines.reduce((s, l) => s + toCentavos(Number(l.credit) || 0), 0);
    return { dr, cr, balanced: dr > 0 && dr === cr };
  }, [jvLines]);

  // Period list including current month + any stored periods
  const displayedPeriods = useMemo(() => {
    const map = new Map<string, AccountingPeriod>();
    for (const p of accountingPeriods) {
      map.set(p.periodKey, p);
    }
    const curKey = getPeriodKey(today);
    if (!map.has(curKey)) {
      map.set(curKey, {
        id: `period_${curKey.replace('-', '_')}`,
        periodKey: curKey,
        label: formatPeriodLabel(curKey),
        status: 'open',
      });
    }
    return Array.from(map.values()).sort((a, b) => b.periodKey.localeCompare(a.periodKey));
  }, [accountingPeriods, today]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Accounting System · AR, AP, General Ledger &amp; Financial Reports
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Philippine PFRS &amp; BIR 4-digit Chart of Accounts · Automated double-entry GL · Monthly period-close locks · A4 &amp; A5 printable vouchers
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Accounting branch scope"
            value={branchScope}
            onChange={(e) => setBranchScope(e.target.value as BranchId | 'all')}
            className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="all">Consolidated (Davao + GenSan)</option>
            <option value="davao_main">Davao Main</option>
            <option value="gensan">General Santos</option>
          </select>

          {chartOfAccounts.length === 0 && (
            <button
              type="button"
              disabled={isInitializing}
              onClick={async () => {
                setIsInitializing(true);
                try {
                  await onInitializeAccountingDefaults();
                } finally {
                  setIsInitializing(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isInitializing ? 'Initializing...' : 'Initialize PFRS COA & Suppliers'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setJvModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Manual Journal Entry</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Accounts Receivable (AR)
          </div>
          <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
            {formatPhp(arAging.totals.totalOutstanding)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {arAging.rows.length} active client balances
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Accounts Payable (AP)
          </div>
          <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
            {formatPhp(apAging.totals.totalOutstanding)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {apBills.filter((b) => b.status === 'open' || b.status === 'partial').length} open bills ·{' '}
            {unbilledReceives.length} unbilled receipts
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            General Ledger Integrity
          </div>
          <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
            {journalEntries.length} JEs
          </div>
          <div
            className={`text-[11px] font-semibold mt-1 ${
              trialBalance.isBalanced ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {trialBalance.isBalanced
              ? 'Trial Balance Verified (₱0.00 variance)'
              : `Variance: ${formatPhp(trialBalance.variance)}`}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Period-Close Governance
          </div>
          <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
            {accountingPeriods.filter((p) => p.status === 'locked').length} Locked
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Active period: {getPeriodKey(today)}
          </div>
        </div>
      </div>

      {actionError && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium flex items-center justify-between gap-2">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-600 hover:text-rose-900 font-bold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Workspace Card with 6 Sub-Tabs */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
          {[
            { id: 'ar', label: 'Accounts Receivable (AR)', icon: Receipt },
            { id: 'ap', label: 'Accounts Payable (AP)', icon: Building },
            { id: 'gl', label: 'General Ledger & JVs', icon: BookOpen },
            { id: 'coa', label: 'Chart of Accounts', icon: Landmark },
            { id: 'reports', label: 'Financial & BIR Reports', icon: FileBarChart2 },
            { id: 'periods', label: 'Period Close & Locks', icon: Lock },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id as AccountingSubTab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-4">
          {/* SUB-TAB 1: ACCOUNTS RECEIVABLE (AR AGING + PRINTABLE SOA) */}
          {subTab === 'ar' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Accounts Receivable Aging Schedule &amp; Customer Statements
                  </h2>
                  <p className="text-xs text-slate-500">
                    Computed from open Sales Orders net of posted Customer Ledger settlements as of {today}
                  </p>
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                    <tr>
                      <th className="text-left py-2.5 px-4">Customer / Company</th>
                      <th className="text-right py-2.5 px-2">Docs</th>
                      <th className="text-right py-2.5 px-3">Current</th>
                      <th className="text-right py-2.5 px-3">1–30 Days</th>
                      <th className="text-right py-2.5 px-3">31–60 Days</th>
                      <th className="text-right py-2.5 px-3">61–90 Days</th>
                      <th className="text-right py-2.5 px-3">90+ Days</th>
                      <th className="text-right py-2.5 px-3">Total Due</th>
                      <th className="text-right py-2.5 px-4">Statement</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {arAging.rows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-8 text-center font-sans text-slate-500">
                          No open accounts receivable balances found.
                        </td>
                      </tr>
                    ) : (
                      arAging.rows.map((r) => (
                        <tr key={r.partyName} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-sans font-semibold text-slate-900">
                            {r.partyName}
                          </td>
                          <td className="py-2.5 px-2 text-right">{r.documentCount}</td>
                          <td className="py-2.5 px-3 text-right">{formatPhp(r.current)}</td>
                          <td className="py-2.5 px-3 text-right">{formatPhp(r.days1To30)}</td>
                          <td className="py-2.5 px-3 text-right">{formatPhp(r.days31To60)}</td>
                          <td className="py-2.5 px-3 text-right text-amber-700">
                            {formatPhp(r.days61To90)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-rose-700 font-semibold">
                            {formatPhp(r.days90Plus)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                            {formatPhp(r.totalOutstanding)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-sans">
                            <button
                              type="button"
                              onClick={() => handlePrintCustomerSoa(r.partyName)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                            >
                              <Printer className="w-3 h-3 text-blue-600" />
                              <span>Print SOA</span>
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                    <tr className="bg-slate-900 text-white font-bold">
                      <td colSpan={2} className="py-2.5 px-4 font-sans">
                        TOTAL RECEIVABLES
                      </td>
                      <td className="py-2.5 px-3 text-right">{formatPhp(arAging.totals.current)}</td>
                      <td className="py-2.5 px-3 text-right">{formatPhp(arAging.totals.days1To30)}</td>
                      <td className="py-2.5 px-3 text-right">{formatPhp(arAging.totals.days31To60)}</td>
                      <td className="py-2.5 px-3 text-right">{formatPhp(arAging.totals.days61To90)}</td>
                      <td className="py-2.5 px-3 text-right">{formatPhp(arAging.totals.days90Plus)}</td>
                      <td className="py-2.5 px-3 text-right">{formatPhp(arAging.totals.totalOutstanding)}</td>
                      <td />
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-TAB 2: ACCOUNTS PAYABLE (SUPPLIER BILLS, CHECK VOUCHERS, SUPPLIERS, AP AGING) */}
          {subTab === 'ap' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  {[
                    { id: 'bills', label: `Supplier Bills (${apBills.length})` },
                    { id: 'vouchers', label: `Check Vouchers (${apPayments.length})` },
                    { id: 'suppliers', label: `Suppliers (${suppliers.length})` },
                    { id: 'aging', label: 'AP Aging' },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setApSection(s.id as typeof apSection)}
                      className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                        apSection === s.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSupplierModalOpen(true)}
                    className="px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    + Add Supplier
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBillForm((p) => ({
                        ...p,
                        supplierId: suppliers[0]?.id || '',
                        linkedReceiveId: '',
                      }));
                      setBillModalOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-md border border-blue-600 text-blue-700 bg-white hover:bg-blue-50 text-xs font-semibold cursor-pointer"
                  >
                    + Record AP Bill
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVoucherForm((p) => ({
                        ...p,
                        supplierId: suppliers[0]?.id || '',
                        selectedBillIds: [],
                      }));
                      setVoucherModalOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    + Issue Check Voucher
                  </button>
                </div>
              </div>

              {apSection === 'bills' && (
                <div className="border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="text-left py-2.5 px-4">Bill # · Supplier Inv</th>
                        <th className="text-left py-2.5 px-3">Supplier · Match</th>
                        <th className="text-left py-2.5 px-3">Bill / Due Date</th>
                        <th className="text-right py-2.5 px-3">Gross (incl. VAT)</th>
                        <th className="text-right py-2.5 px-3">EWT</th>
                        <th className="text-right py-2.5 px-3">Net Payable</th>
                        <th className="text-right py-2.5 px-3">Balance Due</th>
                        <th className="text-right py-2.5 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {apBills.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-slate-500">
                            No AP Supplier Bills yet. Record a standalone bill or match an incoming Inventory Receive slip.
                          </td>
                        </tr>
                      ) : (
                        apBills.map((b) => (
                          <tr key={b.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-mono">
                              <div className="font-bold text-slate-900">{b.billNumber}</div>
                              <div className="text-[10px] text-slate-500">
                                Inv #{b.supplierInvoiceNumber}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-slate-900">{b.supplierName}</div>
                              <div className="text-[10px] text-slate-500 font-mono">
                                {b.linkedReceiveDocNumber
                                  ? `3-Way Match: ${b.linkedReceiveDocNumber}`
                                  : 'Direct Expense Bill'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-600">
                              <div>{b.billDate}</div>
                              <div className="text-[10px] text-slate-400">Due {b.dueDate}</div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {formatPhp(b.grossAmount)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                              -{formatPhp(b.ewtAmount)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                              {formatPhp(b.netPayableAmount)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                              {formatPhp(b.balanceDue)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-semibold uppercase text-[11px]">
                              <span
                                className={
                                  b.status === 'paid'
                                    ? 'text-emerald-700'
                                    : b.status === 'partial'
                                      ? 'text-amber-700'
                                      : 'text-blue-700'
                                }
                              >
                                {b.status}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {apSection === 'vouchers' && (
                <div className="border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="text-left py-2.5 px-4">Voucher # · Date</th>
                        <th className="text-left py-2.5 px-3">Payee / Supplier</th>
                        <th className="text-left py-2.5 px-3">Method &amp; Check #</th>
                        <th className="text-right py-2.5 px-3">Net Disbursement</th>
                        <th className="text-left py-2.5 px-3">Governance &amp; Status</th>
                        <th className="text-right py-2.5 px-4">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {apPayments.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-500">
                            No Check / Cash Disbursement Vouchers issued yet.
                          </td>
                        </tr>
                      ) : (
                        apPayments.map((v) => (
                          <tr key={v.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-mono">
                              <div className="font-bold text-slate-900">{v.voucherNumber}</div>
                              <div className="text-[10px] text-slate-500">{v.paymentDate}</div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-slate-900">{v.supplierName}</div>
                              <div className="text-[10px] text-slate-500">
                                {v.allocations.length} bill(s) settled
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-700">
                              {v.paymentMethod.toUpperCase()}
                              {v.checkNumber ? ` · #${v.checkNumber}` : ''}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                              {formatPhp(v.netDisbursementAmount)}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold uppercase text-[11px] text-slate-800">
                                {v.status.replace(/_/g, ' ')}
                              </div>
                              {v.requiresFourEyesApproval && (
                                <div className="text-[10px] text-amber-700 font-semibold flex items-center gap-1">
                                  <ShieldCheck className="w-3 h-3" />
                                  <span>
                                    Four-Eyes (&ge;₱100k)
                                    {v.firstApprover ? ` · 1st: ${v.firstApprover}` : ''}
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {v.status !== 'posted' && v.status !== 'reversed' && (
                                  <button
                                    type="button"
                                    onClick={() => handleVoucherWorkflow(v)}
                                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                                  >
                                    {v.requiresFourEyesApproval && !v.firstApprover
                                      ? '1st Approve'
                                      : 'Approve & Post GL'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenPrintDocument({ kind: 'ap_voucher', data: v }, () => {
                                      onIncrementPrintCount(
                                        'apPayments',
                                        v.id,
                                        (v.printCount || 0) + 1
                                      );
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                                >
                                  <Printer className="w-3 h-3 text-blue-600" />
                                  <span>Print CV</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {apSection === 'suppliers' && (
                <div className="border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="text-left py-2.5 px-4">Code · Supplier</th>
                        <th className="text-left py-2.5 px-3">TIN &amp; Tax Profile</th>
                        <th className="text-left py-2.5 px-3">Payment Terms</th>
                        <th className="text-left py-2.5 px-4">Contact</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {suppliers.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-8 text-center text-slate-500">
                            No suppliers configured yet. Add a supplier or click Initialize PFRS COA &amp; Suppliers above.
                          </td>
                        </tr>
                      ) : (
                        suppliers.map((s) => (
                          <tr key={s.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4">
                              <div className="font-mono font-bold text-slate-900">{s.code}</div>
                              <div className="font-semibold text-slate-800">{s.name}</div>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-600">
                              <div>{s.tin || 'No TIN'}</div>
                              <div className="text-[10px] font-sans text-slate-500">
                                {s.vatRegistered ? '12% VAT Registered' : 'Non-VAT'} · EWT{' '}
                                {(s.defaultEwtRate * 100).toFixed(1)}%
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-slate-700">{s.paymentTerms}</td>
                            <td className="py-2.5 px-4 text-slate-600">
                              <div>{s.contactPerson || '—'}</div>
                              <div className="text-[11px] text-slate-400">
                                {s.email || s.phone || '—'}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {apSection === 'aging' && (
                <div className="border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="text-left py-2.5 px-4">Supplier</th>
                        <th className="text-right py-2.5 px-2">Bills</th>
                        <th className="text-right py-2.5 px-3">Current</th>
                        <th className="text-right py-2.5 px-3">1–30d</th>
                        <th className="text-right py-2.5 px-3">31–60d</th>
                        <th className="text-right py-2.5 px-3">61–90d</th>
                        <th className="text-right py-2.5 px-3">90+d</th>
                        <th className="text-right py-2.5 px-4">Total Payable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {apAging.rows.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 text-center font-sans text-slate-500">
                            No open Accounts Payable balances.
                          </td>
                        </tr>
                      ) : (
                        apAging.rows.map((r) => (
                          <tr key={r.partyName} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-sans font-semibold text-slate-900">
                              {r.partyName}
                            </td>
                            <td className="py-2.5 px-2 text-right">{r.documentCount}</td>
                            <td className="py-2.5 px-3 text-right">{formatPhp(r.current)}</td>
                            <td className="py-2.5 px-3 text-right">{formatPhp(r.days1To30)}</td>
                            <td className="py-2.5 px-3 text-right">{formatPhp(r.days31To60)}</td>
                            <td className="py-2.5 px-3 text-right">{formatPhp(r.days61To90)}</td>
                            <td className="py-2.5 px-3 text-right text-rose-700 font-semibold">
                              {formatPhp(r.days90Plus)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-bold text-slate-900">
                              {formatPhp(r.totalOutstanding)}
                            </td>
                          </tr>
                        ))
                      )}
                      <tr className="bg-slate-900 text-white font-bold">
                        <td colSpan={2} className="py-2.5 px-4 font-sans">
                          TOTAL PAYABLES
                        </td>
                        <td className="py-2.5 px-3 text-right">{formatPhp(apAging.totals.current)}</td>
                        <td className="py-2.5 px-3 text-right">{formatPhp(apAging.totals.days1To30)}</td>
                        <td className="py-2.5 px-3 text-right">{formatPhp(apAging.totals.days31To60)}</td>
                        <td className="py-2.5 px-3 text-right">{formatPhp(apAging.totals.days61To90)}</td>
                        <td className="py-2.5 px-3 text-right">{formatPhp(apAging.totals.days90Plus)}</td>
                        <td className="py-2.5 px-4 text-right">{formatPhp(apAging.totals.totalOutstanding)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB 3: GENERAL LEDGER & JOURNAL VOUCHERS */}
          {subTab === 'gl' && (
            <div className="space-y-3">
              {journalEntries.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  No General Ledger entries yet. Post an Inventory movement, AP Bill, AR Settlement, or click Manual Journal Entry above.
                </div>
              ) : (
                journalEntries
                  .filter((je) => branchScope === 'all' || je.branchId === branchScope)
                  .map((je) => (
                    <div
                      key={je.id}
                      className="border border-slate-200 rounded-lg overflow-hidden bg-white"
                    >
                      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-slate-900">
                            {je.entryNumber}
                          </span>
                          <span className="font-mono text-slate-500">
                            {je.entryDate} ({je.periodKey})
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-semibold text-blue-700 uppercase text-[10px]">
                            {je.sourceModule.replace(/_/g, ' ')}
                          </span>
                          {je.status === 'reversed' && (
                            <span className="text-[10px] font-bold text-rose-700 uppercase">
                              REVERSED
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {je.status === 'posted' && je.sourceModule !== 'reversal' && (
                            <button
                              type="button"
                              onClick={() => handleReverseJe(je)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white hover:bg-rose-50 hover:text-rose-700 text-[11px] font-semibold text-slate-700 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reverse</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onOpenPrintDocument({ kind: 'journal_entry', data: je }, () => {
                                onIncrementPrintCount(
                                  'journalEntries',
                                  je.id,
                                  (je.printCount || 0) + 1
                                );
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                          >
                            <Printer className="w-3 h-3 text-blue-600" />
                            <span>Print JV</span>
                          </button>
                        </div>
                      </div>
                      <div className="px-4 py-2 text-xs text-slate-600 border-b border-slate-100">
                        {je.memo}
                      </div>
                      <table className="w-full text-xs">
                        <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                          {je.lines.map((l, idx) => (
                            <tr key={idx}>
                              <td className="py-1.5 px-4 w-20 font-bold text-slate-700">
                                {l.accountCode}
                              </td>
                              <td className="py-1.5 px-2 font-sans font-medium text-slate-900">
                                {l.accountName}
                                <span className="text-slate-400 ml-2 text-[11px]">
                                  {l.description}
                                </span>
                              </td>
                              <td className="py-1.5 px-3 text-right w-32 text-slate-900">
                                {l.debitCentavos > 0
                                  ? formatPhp(fromCentavos(l.debitCentavos))
                                  : '—'}
                              </td>
                              <td className="py-1.5 px-4 text-right w-32 text-slate-700">
                                {l.creditCentavos > 0
                                  ? formatPhp(fromCentavos(l.creditCentavos))
                                  : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))
              )}
            </div>
          )}

          {/* SUB-TAB 4: CHART OF ACCOUNTS */}
          {subTab === 'coa' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs text-slate-600">
                  Showing {effectiveCoa.length} PFRS/BIR accounts ({chartOfAccounts.length} saved in Firestore)
                </div>
                <button
                  type="button"
                  onClick={() => setCoaModalOpen(true)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Custom Account</span>
                </button>
              </div>
              <div className="border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                    <tr>
                      <th className="text-left py-2.5 px-4">Code</th>
                      <th className="text-left py-2.5 px-3">Account Title</th>
                      <th className="text-left py-2.5 px-3">Category · Normal</th>
                      <th className="text-left py-2.5 px-3">Sub-Category</th>
                      <th className="text-right py-2.5 px-4">Live Net Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {effectiveCoa.map((acc) => {
                      const tbRow = trialBalance.rows.find((r) => r.accountCode === acc.code);
                      const netBalance = tbRow
                        ? acc.normalBalance === 'debit'
                          ? tbRow.periodDebit - tbRow.periodCredit
                          : tbRow.periodCredit - tbRow.periodDebit
                        : 0;
                      return (
                        <tr key={acc.code} className="hover:bg-slate-50">
                          <td className="py-2 px-4 font-mono font-bold text-slate-900">
                            {acc.code}
                          </td>
                          <td className="py-2 px-3">
                            <div className="font-semibold text-slate-900">{acc.name}</div>
                            {acc.description && (
                              <div className="text-[11px] text-slate-400">{acc.description}</div>
                            )}
                          </td>
                          <td className="py-2 px-3 uppercase text-[11px] text-slate-600 font-semibold">
                            {acc.category} · {acc.normalBalance}
                          </td>
                          <td className="py-2 px-3 text-slate-600">{acc.subCategory}</td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                            {formatPhp(netBalance)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUB-TAB 5: FINANCIAL & BIR REPORTS */}
          {subTab === 'reports' && (
            <AccountingReportsPanel
              journalEntries={journalEntries}
              chartOfAccounts={effectiveCoa}
              inventoryItems={inventoryItems}
              inventoryTransactions={inventoryTransactions}
              onOpenPrintDocument={(p) => onOpenPrintDocument(p)}
            />
          )}

          {/* SUB-TAB 6: MONTHLY PERIOD-CLOSE & LOCKS */}
          {subTab === 'periods' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    Monthly Accounting Period-Close Governance
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Soft-Closed restricts backdated entries to Accountant/Executive/Admin. Locked permanently freezes the month in Firestore security rules.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="month"
                    value={newPeriodKey}
                    onChange={(e) => setNewPeriodKey(e.target.value)}
                    className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handleTransitionPeriod(newPeriodKey, 'open')}
                    className="px-3 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    Track Period
                  </button>
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                {displayedPeriods.map((p) => {
                  const isLocked = p.status === 'locked';
                  const isSoft = p.status === 'soft_closed';
                  return (
                    <div
                      key={p.periodKey}
                      className="p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3">
                        {isLocked ? (
                          <Lock className="w-5 h-5 text-rose-600" />
                        ) : isSoft ? (
                          <ShieldCheck className="w-5 h-5 text-amber-600" />
                        ) : (
                          <Unlock className="w-5 h-5 text-emerald-600" />
                        )}
                        <div>
                          <div className="text-sm font-bold text-slate-900">
                            {p.label}{' '}
                            <span className="font-mono text-xs text-slate-500">
                              ({p.periodKey})
                            </span>
                          </div>
                          <div className="text-xs text-slate-500">
                            Status:{' '}
                            <strong className="uppercase">{p.status.replace('_', ' ')}</strong>
                            {p.lockedBy ? ` · Locked by ${p.lockedBy}` : p.closedBy ? ` · Soft-closed by ${p.closedBy}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {!isLocked && (
                          <>
                            {p.status !== 'open' && (
                              <button
                                type="button"
                                onClick={() => handleTransitionPeriod(p.periodKey, 'open')}
                                className="px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                              >
                                Re-Open
                              </button>
                            )}
                            {p.status !== 'soft_closed' && (
                              <button
                                type="button"
                                onClick={() => handleTransitionPeriod(p.periodKey, 'soft_closed')}
                                className="px-3 py-1.5 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-800 cursor-pointer"
                              >
                                Soft-Close Period
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={!trialBalance.isBalanced}
                              onClick={() => handleTransitionPeriod(p.periodKey, 'locked')}
                              className="px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                            >
                              Hard Lock Period
                            </button>
                          </>
                        )}
                        {isLocked && (
                          <span className="text-xs font-bold text-rose-700 font-mono">
                            IMMUTABLE LOCKED
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* MODAL 1: ADD SUPPLIER */}
      {supplierModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveSupplier}
            className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-lg overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Add Commercial Supplier</h3>
              <button
                type="button"
                onClick={() => setSupplierModalOpen(false)}
                aria-label="Close supplier modal"
                className="p-1.5 rounded hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Supplier Code</label>
                <input
                  type="text"
                  placeholder="SUP-004"
                  value={supplierForm.code}
                  onChange={(e) => setSupplierForm((p) => ({ ...p, code: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">TIN (BIR)</label>
                <input
                  type="text"
                  placeholder="000-000-000-000"
                  value={supplierForm.tin}
                  onChange={(e) => setSupplierForm((p) => ({ ...p, tin: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Supplier Name *</label>
                <input
                  required
                  type="text"
                  value={supplierForm.name}
                  onChange={(e) => setSupplierForm((p) => ({ ...p, name: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Default EWT Rate</label>
                <select
                  value={supplierForm.defaultEwtRate}
                  onChange={(e) =>
                    setSupplierForm((p) => ({ ...p, defaultEwtRate: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="0">0% (Exempt)</option>
                  <option value="0.01">1% (Goods — Top Withholding)</option>
                  <option value="0.02">2% (Services)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Payment Terms (Days)</label>
                <input
                  type="number"
                  min="0"
                  value={supplierForm.paymentDays}
                  onChange={(e) =>
                    setSupplierForm((p) => ({
                      ...p,
                      paymentDays: e.target.value,
                      paymentTerms: `${e.target.value || 0} Days Net`,
                    }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={supplierForm.vatRegistered}
                    onChange={(e) =>
                      setSupplierForm((p) => ({ ...p, vatRegistered: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>12% VAT-Registered Supplier (BIR Form 2303)</span>
                </label>
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSupplierModalOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Supplier
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 2: RECORD AP SUPPLIER BILL (STANDALONE OR 3-WAY MATCH FROM RECEIVE) */}
      {billModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveApBill}
            className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-lg overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Record AP Supplier Bill</h3>
              <button
                type="button"
                onClick={() => setBillModalOpen(false)}
                aria-label="Close AP bill modal"
                className="p-1.5 rounded hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              {unbilledReceives.length > 0 && (
                <div>
                  <label className="block font-semibold text-blue-700 mb-1">
                    3-Way Match from Unbilled Warehouse Receive (Optional)
                  </label>
                  <select
                    value={billForm.linkedReceiveId}
                    onChange={(e) => {
                      const tx = unbilledReceives.find((t) => t.id === e.target.value);
                      setBillForm((p) => ({
                        ...p,
                        linkedReceiveId: e.target.value,
                        supplierId: tx?.counterpartyId || p.supplierId,
                        subtotal: tx ? String(tx.subtotalCost) : p.subtotal,
                        applyVat: tx ? (tx.vatRate || 0) > 0 : p.applyVat,
                      }));
                    }}
                    className="w-full px-3 py-2 border border-blue-300 rounded-lg bg-blue-50/40"
                  >
                    <option value="">Standalone Supplier Expense Bill</option>
                    {unbilledReceives.map((tx) => (
                      <option key={tx.id} value={tx.id}>
                        {tx.documentNumber} · {tx.counterpartyName} · {formatPhp(tx.subtotalCost)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Supplier *</label>
                  <select
                    required
                    value={billForm.supplierId}
                    onChange={(e) => {
                      const sup = suppliers.find((s) => s.id === e.target.value);
                      setBillForm((p) => ({
                        ...p,
                        supplierId: e.target.value,
                        applyVat: sup ? sup.vatRegistered : p.applyVat,
                        ewtRate: sup ? String(sup.defaultEwtRate) : p.ewtRate,
                      }));
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Select supplier...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} · {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Supplier Invoice # *
                  </label>
                  <input
                    required
                    type="text"
                    placeholder="SI-2026-4410"
                    value={billForm.supplierInvoiceNumber}
                    onChange={(e) =>
                      setBillForm((p) => ({ ...p, supplierInvoiceNumber: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Bill Date</label>
                  <input
                    type="date"
                    value={billForm.billDate}
                    onChange={(e) => setBillForm((p) => ({ ...p, billDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Net Amount (Ex-VAT) *
                  </label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    disabled={Boolean(billForm.linkedReceiveId)}
                    value={billForm.subtotal}
                    onChange={(e) => setBillForm((p) => ({ ...p, subtotal: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">EWT Rate</label>
                  <select
                    value={billForm.ewtRate}
                    onChange={(e) => setBillForm((p) => ({ ...p, ewtRate: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="0">0% Exempt</option>
                    <option value="0.01">1% Goods</option>
                    <option value="0.02">2% Services</option>
                  </select>
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={billForm.applyVat}
                      onChange={(e) => setBillForm((p) => ({ ...p, applyVat: e.target.checked }))}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Include 12% Input VAT</span>
                  </label>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Description</label>
                <input
                  type="text"
                  value={billForm.description}
                  onChange={(e) => setBillForm((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBillModalOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Post AP Bill &amp; GL
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 3: ISSUE AP CHECK / CASH DISBURSEMENT VOUCHER */}
      {voucherModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateVoucher}
            className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-lg overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Issue AP Check / Cash Disbursement Voucher
              </h3>
              <button
                type="button"
                onClick={() => setVoucherModalOpen(false)}
                aria-label="Close voucher modal"
                className="p-1.5 rounded hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Supplier *</label>
                  <select
                    required
                    value={voucherForm.supplierId}
                    onChange={(e) =>
                      setVoucherForm((p) => ({
                        ...p,
                        supplierId: e.target.value,
                        selectedBillIds: [],
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Select supplier...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Payment Date</label>
                  <input
                    type="date"
                    value={voucherForm.paymentDate}
                    onChange={(e) =>
                      setVoucherForm((p) => ({ ...p, paymentDate: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Payment Method</label>
                  <select
                    value={voucherForm.paymentMethod}
                    onChange={(e) =>
                      setVoucherForm((p) => ({
                        ...p,
                        paymentMethod: e.target.value as ApPaymentMethod,
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="check">Corporate Check (1010)</option>
                    <option value="bank_transfer">Bank Transfer (1010)</option>
                    <option value="cash">Cash Disbursement (1020)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Check / Ref Number
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. MBTC-004192"
                    value={voucherForm.checkNumber}
                    onChange={(e) =>
                      setVoucherForm((p) => ({ ...p, checkNumber: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <div className="font-semibold text-slate-700 mb-1.5">
                  Select Open Supplier Bills to Settle
                </div>
                <div className="border border-slate-200 rounded-lg max-h-48 overflow-y-auto divide-y divide-slate-100">
                  {apBills
                    .filter(
                      (b) =>
                        b.supplierId === voucherForm.supplierId &&
                        b.balanceDue > 0 &&
                        b.status !== 'paid' &&
                        b.status !== 'voided'
                    )
                    .map((b) => {
                      const checked = voucherForm.selectedBillIds.includes(b.id);
                      return (
                        <label
                          key={b.id}
                          className="flex items-center justify-between px-3 py-2 hover:bg-slate-50 cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setVoucherForm((p) => ({
                                  ...p,
                                  selectedBillIds: checked
                                    ? p.selectedBillIds.filter((id) => id !== b.id)
                                    : [...p.selectedBillIds, b.id],
                                }))
                              }
                            />
                            <span className="font-mono font-bold text-slate-900">
                              {b.billNumber}
                            </span>
                            <span className="text-slate-500">
                              (Inv #{b.supplierInvoiceNumber} · Due {b.dueDate})
                            </span>
                          </div>
                          <span className="font-mono font-bold text-slate-900">
                            {formatPhp(b.balanceDue)}
                          </span>
                        </label>
                      );
                    })}
                  {apBills.filter(
                    (b) =>
                      b.supplierId === voucherForm.supplierId &&
                      b.balanceDue > 0 &&
                      b.status !== 'paid'
                  ).length === 0 && (
                    <div className="p-4 text-center text-slate-400">
                      No open bills for this supplier.
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoucherModalOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Create Disbursement Voucher
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 4: MANUAL JOURNAL ENTRY */}
      {jvModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handlePostManualJv}
            className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Post Manual Double-Entry Journal Voucher
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setJvModalOpen(false)}
                aria-label="Close journal modal"
                className="p-1.5 rounded hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Entry Date</label>
                  <input
                    type="date"
                    value={jvDate}
                    onChange={(e) => setJvDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Memo / Particulars *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Monthly office rent, utilities accrual, or opening capital entry"
                    value={jvMemo}
                    onChange={(e) => setJvMemo(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-slate-800">Journal Lines</span>
                  <button
                    type="button"
                    onClick={() =>
                      setJvLines((prev) => [
                        ...prev,
                        { accountCode: '6200', description: '', debit: '', credit: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white text-[11px] font-semibold cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Row</span>
                  </button>
                </div>
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                    <tr>
                      <th className="text-left py-2 px-3">Account</th>
                      <th className="text-left py-2 px-2">Line Description</th>
                      <th className="text-right py-2 px-2 w-28">Debit</th>
                      <th className="text-right py-2 px-2 w-28">Credit</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {jvLines.map((row, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 px-3">
                          <select
                            value={row.accountCode}
                            onChange={(e) =>
                              setJvLines((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, accountCode: e.target.value } : r
                                )
                              )
                            }
                            className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                          >
                            {effectiveCoa.map((a) => (
                              <option key={a.code} value={a.code}>
                                {a.code} · {a.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            placeholder="Optional line note"
                            value={row.description}
                            onChange={(e) =>
                              setJvLines((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, description: e.target.value } : r
                                )
                              )
                            }
                            className="w-full px-2 py-1.5 border border-slate-300 rounded"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={row.debit}
                            onChange={(e) =>
                              setJvLines((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, debit: e.target.value, credit: '' } : r
                                )
                              )
                            }
                            className="w-full px-2 py-1.5 text-right font-mono border border-slate-300 rounded"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={row.credit}
                            onChange={(e) =>
                              setJvLines((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, credit: e.target.value, debit: '' } : r
                                )
                              )
                            }
                            className="w-full px-2 py-1.5 text-right font-mono border border-slate-300 rounded"
                          />
                        </td>
                        <td className="py-1.5 px-1 text-center">
                          {jvLines.length > 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                setJvLines((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="Remove journal row"
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg bg-slate-50 border border-slate-200 font-mono tabular-nums">
                <div>
                  Total Debits: <strong>{formatPhp(fromCentavos(jvTotals.dr))}</strong> · Total Credits:{' '}
                  <strong>{formatPhp(fromCentavos(jvTotals.cr))}</strong>
                </div>
                <div
                  className={`font-sans font-bold flex items-center gap-1 ${
                    jvTotals.balanced ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {jvTotals.balanced && <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>{jvTotals.balanced ? 'Balanced' : 'Debits must equal Credits'}</span>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setJvModalOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!jvTotals.balanced}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                Post Journal Entry
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 5: ADD CUSTOM COA ACCOUNT */}
      {coaModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCustomCoa}
            className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Add GL Account</h3>
              <button
                type="button"
                onClick={() => setCoaModalOpen(false)}
                aria-label="Close account modal"
                className="p-1.5 rounded hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Account Code *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. 6250"
                    value={coaForm.code}
                    onChange={(e) => setCoaForm((p) => ({ ...p, code: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={coaForm.category}
                    onChange={(e) =>
                      setCoaForm((p) => ({ ...p, category: e.target.value as AccountCategory }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="asset">Asset</option>
                    <option value="liability">Liability</option>
                    <option value="equity">Equity</option>
                    <option value="revenue">Revenue</option>
                    <option value="cogs">COGS</option>
                    <option value="expense">Expense</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Account Title *</label>
                <input
                  required
                  type="text"
                  placeholder="e.g. Warehouse Utilities & Electricity"
                  value={coaForm.name}
                  onChange={(e) => setCoaForm((p) => ({ ...p, name: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Sub-Category</label>
                <input
                  type="text"
                  value={coaForm.subCategory}
                  onChange={(e) => setCoaForm((p) => ({ ...p, subCategory: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCoaModalOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Add Account
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
