/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Lock,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import { BRANCHES, BranchId, UserRole } from '../types/branchesAndRoles';
import {
  ADJUSTMENT_REASON_CODES,
  INVENTORY_IN_TYPES,
  INVENTORY_OUT_TYPES,
  INVENTORY_TRANSACTION_META,
  InventoryItem,
  InventoryTransaction,
  InventoryTransactionLine,
  InventoryTransactionType,
  StockDisposition,
} from '../types/inventory';
import {
  AccountingPeriod,
  ApBill,
  ChartOfAccount,
  JournalEntry,
  SupplierRecord,
} from '../types/accounting';
import { SalesOrder } from '../types/salesOrder';
import { CustomerRecord } from '../types/customer';
import {
  applyInventoryTransaction,
  fromCentavos,
  generateInventoryDocNumber,
  getAvailableQty,
  getWarehouseBalance,
  validateInventoryTransactionDraft,
} from '../utils/inventoryEngine';
import {
  buildJournalEntryForApBill,
  buildJournalEntryForInventoryTransaction,
  canPostToAccountingPeriod,
  generateApBillNumber,
} from '../utils/accountingEngine';
import { formatPhp } from '../utils/printTransactionForms';

export interface InventoryTransactionModalProps {
  isOpen: boolean;
  initialType?: InventoryTransactionType;
  initialBranchId: BranchId;
  prefillTransferOut?: InventoryTransaction | null;
  prefillSkuId?: string | null;
  items: InventoryItem[];
  transactions: InventoryTransaction[];
  suppliers: SupplierRecord[];
  customers: CustomerRecord[];
  salesOrders: SalesOrder[];
  chartOfAccounts: ChartOfAccount[];
  journalEntries: JournalEntry[];
  apBills: ApBill[];
  accountingPeriods: AccountingPeriod[];
  currentUserName: string;
  currentUserUid?: string;
  currentRole: UserRole;
  onClose: () => void;
  onPostTransaction: (params: {
    transaction: InventoryTransaction;
    affectedItems: InventoryItem[];
    journalEntry: JournalEntry | null;
    sourceTransferOutId?: string;
    autoApBill?: ApBill | null;
    autoApBillJournalEntry?: JournalEntry | null;
    openPrintAfterPost: boolean;
  }) => Promise<void>;
}

interface DraftLineState {
  id: string;
  itemId: string;
  quantity: string;
  unitCost: string;
  unitPrice: string;
  lotNumber: string;
  expiryDate: string;
  disposition: StockDisposition;
}

export const InventoryTransactionModal: React.FC<InventoryTransactionModalProps> = ({
  isOpen,
  initialType = 'receive',
  initialBranchId,
  prefillTransferOut,
  prefillSkuId,
  items,
  transactions,
  suppliers,
  customers,
  salesOrders,
  chartOfAccounts,
  journalEntries,
  apBills,
  accountingPeriods,
  currentUserName,
  currentUserUid,
  currentRole,
  onClose,
  onPostTransaction,
}) => {
  const today = new Date().toISOString().split('T')[0];

  const resolvedInitialType: InventoryTransactionType = prefillTransferOut
    ? 'transfer_in'
    : initialType;
  const resolvedInitialBranch: BranchId =
    prefillTransferOut?.counterpartyBranchId || initialBranchId;

  const [txType, setTxType] = useState<InventoryTransactionType>(resolvedInitialType);
  const [branchId, setBranchId] = useState<BranchId>(resolvedInitialBranch);
  const [transactionDate, setTransactionDate] = useState<string>(today);
  const [counterpartyId, setCounterpartyId] = useState<string>('');
  const [counterpartyName, setCounterpartyName] = useState<string>('');
  const [counterpartyBranchId, setCounterpartyBranchId] = useState<BranchId>(
    prefillTransferOut
      ? prefillTransferOut.branchId
      : resolvedInitialBranch === 'davao_main'
        ? 'gensan'
        : 'davao_main'
  );
  const [selectedTransferOutId, setSelectedTransferOutId] = useState<string>(
    prefillTransferOut?.id || ''
  );
  const [selectedSalesOrderId, setSelectedSalesOrderId] = useState<string>('');
  const [referenceDocumentNumber, setReferenceDocumentNumber] = useState<string>(
    prefillTransferOut?.documentNumber || ''
  );
  const [reasonCode, setReasonCode] = useState<string>('');
  const [applyVat, setApplyVat] = useState<boolean>(true);
  const [autoCreateApBill, setAutoCreateApBill] = useState<boolean>(false);
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const initialLines = (): DraftLineState[] => {
    if (prefillTransferOut) {
      return prefillTransferOut.lines.map((l, idx) => ({
        id: `dl_${idx + 1}`,
        itemId: l.itemId,
        quantity: String(l.quantity),
        unitCost: String(l.unitCost),
        unitPrice: String(l.unitPrice ?? l.unitCost),
        lotNumber: l.lotNumber || '',
        expiryDate: l.expiryDate || '',
        disposition: 'salable',
      }));
    }
    const defaultItem =
      items.find((i) => i.id === prefillSkuId) || items[0] || null;
    if (!defaultItem) return [];
    const bal = getWarehouseBalance(defaultItem, resolvedInitialBranch);
    const mac =
      bal.movingAvgCostCentavos > 0
        ? fromCentavos(bal.movingAvgCostCentavos)
        : defaultItem.standardCost;
    return [
      {
        id: 'dl_1',
        itemId: defaultItem.id,
        quantity: '1',
        unitCost: String(mac),
        unitPrice: String(defaultItem.sellingPrice || mac),
        lotNumber: '',
        expiryDate: '',
        disposition: 'salable',
      },
    ];
  };

  const [lines, setLines] = useState<DraftLineState[]>(initialLines);

  const meta = INVENTORY_TRANSACTION_META[txType];
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const pendingTransfersForBranch = useMemo(
    () =>
      transactions.filter(
        (t) =>
          t.transactionType === 'transfer_out' &&
          t.status === 'posted' &&
          t.transferState === 'in_transit' &&
          t.counterpartyBranchId === branchId
      ),
    [transactions, branchId]
  );

  const eligibleSalesOrders = useMemo(
    () =>
      salesOrders.filter(
        (so) =>
          so.status !== 'cancelled' &&
          so.status !== 'rejected' &&
          so.status !== 'fulfilled'
      ),
    [salesOrders]
  );

  const handleSelectType = (nextType: InventoryTransactionType) => {
    setTxType(nextType);
    setSubmitError(null);
    setSelectedTransferOutId('');
    setSelectedSalesOrderId('');
    const nextMeta = INVENTORY_TRANSACTION_META[nextType];
    if (nextMeta.requiresCounterparty === 'warehouse') {
      setCounterpartyBranchId(branchId === 'davao_main' ? 'gensan' : 'davao_main');
    }
    if (nextMeta.requiresReasonCode && !reasonCode) {
      setReasonCode(
        nextType === 'customer_return'
          ? 'Customer Order Return (Salable)'
          : nextType === 'return_to_supplier'
            ? 'Supplier Short / Defective Return'
            : nextType === 'adjustment_out'
              ? 'Damaged / Broken in Warehouse'
              : 'Physical Count Variance'
      );
    }
    setApplyVat(
      nextType === 'receive' ||
        nextType === 'sales' ||
        nextType === 'customer_return' ||
        nextType === 'return_to_supplier'
    );
  };

  const handlePickTransferOut = (transferId: string) => {
    setSelectedTransferOutId(transferId);
    const found = transactions.find((t) => t.id === transferId);
    if (!found) return;
    setCounterpartyBranchId(found.branchId);
    setReferenceDocumentNumber(found.documentNumber);
    setLines(
      found.lines.map((l, idx) => ({
        id: `dl_tr_${idx + 1}`,
        itemId: l.itemId,
        quantity: String(l.quantity),
        unitCost: String(l.unitCost),
        unitPrice: String(l.unitCost),
        lotNumber: l.lotNumber || '',
        expiryDate: l.expiryDate || '',
        disposition: 'salable',
      }))
    );
  };

  const handlePickSalesOrder = (soId: string) => {
    setSelectedSalesOrderId(soId);
    const so = salesOrders.find((o) => o.id === soId);
    if (!so) return;
    setCounterpartyName(so.clientCompany || so.clientName);
    setReferenceDocumentNumber(so.orderNumber);
    const matchedLines: DraftLineState[] = [];
    so.lineItems.forEach((li, idx) => {
      const matchedItem = items.find(
        (i) =>
          i.sku.toLowerCase() === String(li.itemCode || '').toLowerCase() ||
          i.name.toLowerCase().includes(String(li.description || '').toLowerCase().slice(0, 16))
      );
      if (matchedItem) {
        const bal = getWarehouseBalance(matchedItem, branchId);
        const mac =
          bal.movingAvgCostCentavos > 0
            ? fromCentavos(bal.movingAvgCostCentavos)
            : matchedItem.standardCost;
        matchedLines.push({
          id: `dl_so_${idx + 1}`,
          itemId: matchedItem.id,
          quantity: String(li.quantity || 1),
          unitCost: String(mac),
          unitPrice: String(li.unitPrice || matchedItem.sellingPrice),
          lotNumber: '',
          expiryDate: '',
          disposition: 'salable',
        });
      }
    });
    if (matchedLines.length > 0) {
      setLines(matchedLines);
    }
  };

  const handleAddLine = () => {
    const firstItem = items[0];
    if (!firstItem) return;
    const bal = getWarehouseBalance(firstItem, branchId);
    const mac =
      bal.movingAvgCostCentavos > 0
        ? fromCentavos(bal.movingAvgCostCentavos)
        : firstItem.standardCost;
    setLines((prev) => [
      ...prev,
      {
        id: `dl_${Date.now()}_${prev.length}`,
        itemId: firstItem.id,
        quantity: '1',
        unitCost: String(mac),
        unitPrice: String(firstItem.sellingPrice || mac),
        lotNumber: '',
        expiryDate: '',
        disposition: 'salable',
      },
    ]);
  };

  const handleLineChange = (
    idx: number,
    field: keyof DraftLineState,
    value: string
  ) => {
    setLines((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (field === 'itemId') {
          const nextItem = itemById.get(value);
          if (nextItem) {
            const bal = getWarehouseBalance(nextItem, branchId);
            const mac =
              bal.movingAvgCostCentavos > 0
                ? fromCentavos(bal.movingAvgCostCentavos)
                : nextItem.standardCost;
            return {
              ...row,
              itemId: value,
              unitCost: String(mac),
              unitPrice: String(nextItem.sellingPrice || mac),
              lotNumber: '',
              expiryDate: '',
            };
          }
        }
        return { ...row, [field]: value };
      })
    );
  };

  // Build live preview of InventoryTransaction + Validation + GL Journal Entry
  const preview = useMemo(() => {
    const docNo = generateInventoryDocNumber(txType, branchId, transactions, transactionDate);
    const txLines: InventoryTransactionLine[] = lines
      .map((l, idx) => {
        const item = itemById.get(l.itemId);
        if (!item) return null;
        const qty = Number(l.quantity) || 0;
        const bal = getWarehouseBalance(item, branchId);
        const mac =
          bal.movingAvgCostCentavos > 0
            ? fromCentavos(bal.movingAvgCostCentavos)
            : item.standardCost;
        const unitCost = meta.direction === 'out' ? mac : Number(l.unitCost) || 0;
        const unitPrice =
          txType === 'sales' || txType === 'customer_return' || txType === 'return_to_supplier'
            ? Number(l.unitPrice) || item.sellingPrice || unitCost
            : unitCost;

        return {
          id: `line_${idx + 1}`,
          itemId: item.id,
          sku: item.sku,
          description: item.name,
          uom: item.uom,
          quantity: qty,
          unitCost,
          unitPrice,
          lineCostTotal: Number((qty * unitCost).toFixed(2)),
          lineCommercialTotal: Number((qty * unitPrice).toFixed(2)),
          lotNumber: l.lotNumber.trim() || undefined,
          expiryDate: l.expiryDate.trim() || undefined,
          disposition: txType === 'customer_return' ? l.disposition : 'salable',
        } as InventoryTransactionLine;
      })
      .filter((x): x is InventoryTransactionLine => x !== null);

    const resolvedSupplier = suppliers.find((s) => s.id === counterpartyId);
    const effectiveVatRate =
      applyVat &&
      (txType === 'receive' ||
        txType === 'sales' ||
        txType === 'customer_return' ||
        txType === 'return_to_supplier')
        ? txType === 'receive' && resolvedSupplier && !resolvedSupplier.vatRegistered
          ? 0
          : 0.12
        : 0;

    const draftTx: InventoryTransaction = {
      id: `invtx_${Date.now()}`,
      documentNumber: docNo,
      direction: meta.direction,
      transactionType: txType,
      transactionDate,
      branchId,
      warehouseCode: BRANCHES[branchId].warehouseCode,
      counterpartyBranchId:
        meta.requiresCounterparty === 'warehouse' ? counterpartyBranchId : undefined,
      counterpartyWarehouseCode:
        meta.requiresCounterparty === 'warehouse'
          ? BRANCHES[counterpartyBranchId].warehouseCode
          : undefined,
      counterpartyId: counterpartyId || undefined,
      counterpartyName:
        meta.requiresCounterparty === 'warehouse'
          ? BRANCHES[counterpartyBranchId].name
          : counterpartyName.trim() || undefined,
      referenceDocumentId: selectedTransferOutId || selectedSalesOrderId || undefined,
      referenceDocumentNumber: referenceDocumentNumber.trim() || undefined,
      reasonCode: reasonCode.trim() || undefined,
      vatRate: effectiveVatRate,
      subtotalCost: txLines.reduce((s, l) => s + l.lineCostTotal, 0),
      lines: txLines,
      status: 'draft',
      notes: notes.trim() || undefined,
      encodedBy: currentUserName,
      encodedByUid: currentUserUid,
      printCount: 0,
    };

    const periodCheck = canPostToAccountingPeriod(
      transactionDate,
      accountingPeriods,
      currentRole
    );
    const validation = validateInventoryTransactionDraft(draftTx, items, false);

    let applied: ReturnType<typeof applyInventoryTransaction> | null = null;
    let glPreview: JournalEntry | null = null;
    if (validation.valid && periodCheck.allowed) {
      try {
        applied = applyInventoryTransaction(draftTx, items, false);
        glPreview = buildJournalEntryForInventoryTransaction(
          applied.postedTransaction,
          journalEntries,
          chartOfAccounts,
          { autoCreditApDirect: txType === 'receive' && autoCreateApBill }
        );
      } catch {
        applied = null;
        glPreview = null;
      }
    }

    return {
      docNo,
      draftTx,
      periodCheck,
      validation,
      applied,
      glPreview,
      resolvedSupplier,
    };
  }, [
    txType,
    branchId,
    transactionDate,
    lines,
    itemById,
    meta,
    suppliers,
    counterpartyId,
    counterpartyName,
    counterpartyBranchId,
    selectedTransferOutId,
    selectedSalesOrderId,
    referenceDocumentNumber,
    reasonCode,
    applyVat,
    notes,
    currentUserName,
    currentUserUid,
    transactions,
    accountingPeriods,
    currentRole,
    items,
    journalEntries,
    chartOfAccounts,
    autoCreateApBill,
  ]);

  if (!isOpen) return null;

  const handleSubmit = async (openPrintAfterPost: boolean) => {
    setSubmitError(null);
    if (!preview.periodCheck.allowed) {
      setSubmitError(preview.periodCheck.reason || 'Accounting period is closed.');
      return;
    }
    if (!preview.validation.valid || !preview.applied) {
      setSubmitError(preview.validation.errors[0] || 'Please fix validation errors before posting.');
      return;
    }

    const { postedTransaction, updatedItems } = preview.applied;
    const affectedItemIds = new Set(postedTransaction.lines.map((l) => l.itemId));
    const affectedItems = updatedItems.filter((i) => affectedItemIds.has(i.id));

    let autoApBill: ApBill | null = null;
    let autoApBillJournalEntry: JournalEntry | null = null;

    if (txType === 'receive' && autoCreateApBill) {
      const sup = preview.resolvedSupplier;
      const ewtRate = sup?.defaultEwtRate ?? 0;
      const subtotal = postedTransaction.subtotalCost;
      const vatAmount = postedTransaction.vatAmount || 0;
      const grossAmount = Number((subtotal + vatAmount).toFixed(2));
      const ewtAmount = Number((subtotal * ewtRate).toFixed(2));
      const netPayableAmount = Number((grossAmount - ewtAmount).toFixed(2));
      const payDays = sup?.paymentDays ?? 30;
      const dueDateObj = new Date(`${transactionDate}T00:00:00`);
      dueDateObj.setDate(dueDateObj.getDate() + payDays);
      const dueDate = dueDateObj.toISOString().split('T')[0];

      autoApBill = {
        id: `apb_${Date.now()}`,
        billNumber: generateApBillNumber(apBills, transactionDate),
        supplierInvoiceNumber:
          supplierInvoiceNumber.trim() ||
          referenceDocumentNumber.trim() ||
          postedTransaction.documentNumber,
        supplierId: sup?.id || `sup_${Date.now()}`,
        supplierName: postedTransaction.counterpartyName || sup?.name || 'Supplier',
        branchId,
        billDate: transactionDate,
        dueDate,
        linkedReceiveTransactionId: postedTransaction.id,
        linkedReceiveDocNumber: postedTransaction.documentNumber,
        lines: postedTransaction.lines.map((l) => ({
          description: `${l.sku} — ${l.description}`,
          sku: l.sku,
          quantity: l.quantity,
          unitCost: l.unitCost,
          amount: l.lineCostTotal,
        })),
        subtotal,
        vatRate: postedTransaction.vatRate || 0,
        vatAmount,
        ewtRate,
        ewtAmount,
        grossAmount,
        netPayableAmount,
        debitMemoAmount: 0,
        paidAmount: 0,
        balanceDue: netPayableAmount,
        status: 'open',
        notes: `Auto-generated from Receiving Report ${postedTransaction.documentNumber}`,
        encodedBy: currentUserName,
      };
      // Since Receive JE already credited 2100 AP directly when autoCreateApBill is true,
      // only create an EWT reclass entry if EWT > 0; otherwise Receive JE is the AP GL posting.
      if (ewtAmount > 0) {
        autoApBillJournalEntry = buildJournalEntryForApBill(
          { ...autoApBill, linkedReceiveTransactionId: undefined },
          preview.glPreview ? [...journalEntries, preview.glPreview] : journalEntries,
          currentUserName,
          currentUserUid,
          chartOfAccounts
        );
        // Better: let Receive credit 2110 GR/IR and AP Bill clear 2110 GR/IR -> 2100 AP + 2220 EWT!
      }
    }

    // Use clean 2-step GR/IR -> AP clearing whenever autoCreateApBill is checked so EWT + 3-way match are 100% consistent
    const finalGl =
      txType === 'receive' && autoCreateApBill && autoApBill
        ? buildJournalEntryForInventoryTransaction(
            postedTransaction,
            journalEntries,
            chartOfAccounts,
            { autoCreditApDirect: false }
          )
        : preview.glPreview;

    if (txType === 'receive' && autoCreateApBill && autoApBill) {
      autoApBillJournalEntry = buildJournalEntryForApBill(
        autoApBill,
        finalGl ? [...journalEntries, finalGl] : journalEntries,
        currentUserName,
        currentUserUid,
        chartOfAccounts
      );
    }

    setIsSubmitting(true);
    try {
      await onPostTransaction({
        transaction: postedTransaction,
        affectedItems,
        journalEntry: finalGl,
        sourceTransferOutId: txType === 'transfer_in' ? selectedTransferOutId || undefined : undefined,
        autoApBill,
        autoApBillJournalEntry,
        openPrintAfterPost,
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to post inventory transaction.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const canPost = preview.periodCheck.allowed && preview.validation.valid && Boolean(preview.applied);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Record Inventory Transaction · <span className="font-mono text-blue-700">{preview.docNo}</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {meta.description}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close transaction composer"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* 4 IN / 4 OUT Type Switcher */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700 mb-2">
                <ArrowDownLeft className="w-3.5 h-3.5" />
                <span>Stock IN Types (4)</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {INVENTORY_IN_TYPES.map((t) => {
                  const m = INVENTORY_TRANSACTION_META[t];
                  const active = txType === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => handleSelectType(t)}
                      className={`px-2.5 py-2 rounded-md text-xs font-semibold border transition-colors text-left whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
                      }`}
                    >
                      {m.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-700 mb-2">
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>Stock OUT Types (4)</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {INVENTORY_OUT_TYPES.map((t) => {
                  const m = INVENTORY_TRANSACTION_META[t];
                  const active = txType === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => handleSelectType(t)}
                      className={`px-2.5 py-2 rounded-md text-xs font-semibold border transition-colors text-left whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-rose-300'
                      }`}
                    >
                      {m.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Period Lock Warning */}
          {!preview.periodCheck.allowed && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-xs">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Accounting Period Blocked</div>
                <div>{preview.periodCheck.reason}</div>
              </div>
            </div>
          )}

          {/* Header Metadata Form */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Transaction Date
              </label>
              <input
                type="date"
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Warehouse / Branch
              </label>
              <select
                value={branchId}
                onChange={(e) => {
                  const nextBranch = e.target.value as BranchId;
                  setBranchId(nextBranch);
                  if (meta.requiresCounterparty === 'warehouse') {
                    setCounterpartyBranchId(
                      nextBranch === 'davao_main' ? 'gensan' : 'davao_main'
                    );
                  }
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
              >
                <option value="davao_main">Davao Main (WH-DVO-01)</option>
                <option value="gensan">General Santos (WH-GES-02)</option>
              </select>
            </div>

            {/* Dynamic Counterparty Field */}
            {meta.requiresCounterparty === 'supplier' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Supplier
                </label>
                {suppliers.length > 0 ? (
                  <select
                    value={counterpartyId}
                    onChange={(e) => {
                      const sup = suppliers.find((s) => s.id === e.target.value);
                      setCounterpartyId(e.target.value);
                      setCounterpartyName(sup?.name || '');
                      if (sup) setApplyVat(sup.vatRegistered);
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
                  >
                    <option value="">Select supplier...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} · {s.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    placeholder="Supplier company name"
                    value={counterpartyName}
                    onChange={(e) => setCounterpartyName(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
                  />
                )}
              </div>
            )}

            {meta.requiresCounterparty === 'customer' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Customer / Client
                </label>
                <input
                  list="inv-customer-options"
                  type="text"
                  placeholder="Select or type customer..."
                  value={counterpartyName}
                  onChange={(e) => setCounterpartyName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
                />
                <datalist id="inv-customer-options">
                  {customers.map((c) => (
                    <option key={c.id} value={c.fullName} />
                  ))}
                </datalist>
              </div>
            )}

            {meta.requiresCounterparty === 'warehouse' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {txType === 'transfer_out' ? 'Destination Warehouse' : 'Origin Warehouse'}
                </label>
                <select
                  value={counterpartyBranchId}
                  onChange={(e) => setCounterpartyBranchId(e.target.value as BranchId)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
                >
                  <option value="davao_main" disabled={branchId === 'davao_main'}>
                    Davao Main (WH-DVO-01)
                  </option>
                  <option value="gensan" disabled={branchId === 'gensan'}>
                    General Santos (WH-GES-02)
                  </option>
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reference Doc # (PO / SO / DR)
              </label>
              <input
                type="text"
                placeholder="e.g. PO-2026-041 or SI-8812"
                value={referenceDocumentNumber}
                onChange={(e) => setReferenceDocumentNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 font-mono"
              />
            </div>

            {/* Optional Link Pickers */}
            {txType === 'transfer_in' && pendingTransfersForBranch.length > 0 && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-blue-700 mb-1">
                  Link In-Transit Transfer Out Slip ({pendingTransfersForBranch.length} pending)
                </label>
                <select
                  value={selectedTransferOutId}
                  onChange={(e) => handlePickTransferOut(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-blue-300 rounded-lg bg-blue-50/40 text-slate-900"
                >
                  <option value="">Pick an open Transfer Out slip to auto-fill exact cost...</option>
                  {pendingTransfersForBranch.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.documentNumber} · From {tr.warehouseCode} · {formatPhp(tr.subtotalCost)} ({tr.lines.length} SKU)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {txType === 'sales' && eligibleSalesOrders.length > 0 && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-blue-700 mb-1">
                  Pre-fill from Sales Order (Optional)
                </label>
                <select
                  value={selectedSalesOrderId}
                  onChange={(e) => handlePickSalesOrder(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-blue-300 rounded-lg bg-blue-50/40 text-slate-900"
                >
                  <option value="">Manual sales issuance (or pick an active Sales Order)...</option>
                  {eligibleSalesOrders.slice(0, 30).map((so) => (
                    <option key={so.id} value={so.id}>
                      {so.orderNumber} · {so.clientCompany} · {formatPhp(so.totalAmount)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {meta.requiresReasonCode && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Structured Reason Code <span className="text-rose-600">*</span>
                </label>
                <select
                  value={reasonCode}
                  onChange={(e) => setReasonCode(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
                >
                  <option value="">Select reason code...</option>
                  {ADJUSTMENT_REASON_CODES.map((rc) => (
                    <option key={rc} value={rc}>
                      {rc}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Receive AP Bill Auto-Match & VAT Toggles */}
            {(txType === 'receive' ||
              txType === 'sales' ||
              txType === 'customer_return' ||
              txType === 'return_to_supplier') && (
              <div className="sm:col-span-2 flex flex-wrap items-center gap-4 pt-4">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyVat}
                    onChange={(e) => setApplyVat(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Apply 12% Philippine VAT</span>
                </label>

                {txType === 'receive' && (
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoCreateApBill}
                      onChange={(e) => setAutoCreateApBill(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Auto-Post Linked AP Supplier Bill</span>
                  </label>
                )}
              </div>
            )}

            {txType === 'receive' && autoCreateApBill && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Supplier Invoice # (for AP Bill 3-Way Match)
                </label>
                <input
                  type="text"
                  placeholder="e.g. SI-2026-9041"
                  value={supplierInvoiceNumber}
                  onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 font-mono"
                />
              </div>
            )}
          </div>

          {/* Line Items Grid */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">
                SKU Line Items ({lines.length})
              </span>
              <button
                type="button"
                onClick={handleAddLine}
                disabled={items.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Line</span>
              </button>
            </div>

            {items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No SKUs exist yet. Add SKUs in the Stock Balances tab first.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="text-left py-2 px-3">SKU &amp; Item</th>
                      <th className="text-right py-2 px-2 w-24">Qty</th>
                      <th className="text-right py-2 px-2 w-28">
                        {meta.direction === 'out' ? 'MAC Cost' : 'Unit Cost'}
                      </th>
                      {(txType === 'sales' ||
                        txType === 'customer_return' ||
                        txType === 'return_to_supplier') && (
                        <th className="text-right py-2 px-2 w-28">
                          {txType === 'return_to_supplier' ? 'Credit Price' : 'Unit Price'}
                        </th>
                      )}
                      {txType === 'customer_return' && (
                        <th className="text-left py-2 px-2 w-28">Disposition</th>
                      )}
                      <th className="text-left py-2 px-2 w-32">Lot / Batch #</th>
                      <th className="text-left py-2 px-2 w-32">Expiry Date</th>
                      <th className="text-right py-2 px-3 w-28">Extended</th>
                      <th className="w-9" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lines.map((row, idx) => {
                      const item = itemById.get(row.itemId);
                      const bal = item ? getWarehouseBalance(item, branchId) : null;
                      const avail = bal ? getAvailableQty(bal) : 0;
                      const mac =
                        bal && bal.movingAvgCostCentavos > 0
                          ? fromCentavos(bal.movingAvgCostCentavos)
                          : item?.standardCost || 0;
                      const effectiveCost =
                        meta.direction === 'out' ? mac : Number(row.unitCost) || 0;
                      const qty = Number(row.quantity) || 0;

                      return (
                        <tr key={row.id} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 min-w-[210px]">
                            <select
                              value={row.itemId}
                              onChange={(e) => handleLineChange(idx, 'itemId', e.target.value)}
                              className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white text-slate-900"
                            >
                              {items.map((it) => (
                                <option key={it.id} value={it.id}>
                                  {it.sku} · {it.name}
                                </option>
                              ))}
                            </select>
                            {item && (
                              <div className="text-[10px] text-slate-500 mt-0.5 font-mono tabular-nums">
                                Avail at {BRANCHES[branchId].warehouseCode}: <strong>{avail} {item.uom}</strong> · MAC {formatPhp(mac)}
                                {item.trackBatchExpiry ? ' · Lot Tracked' : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="number"
                              min="0.01"
                              step="any"
                              value={row.quantity}
                              onChange={(e) => handleLineChange(idx, 'quantity', e.target.value)}
                              className="w-full px-2 py-1.5 text-right font-mono tabular-nums text-xs border border-slate-300 rounded"
                            />
                          </td>
                          <td className="py-2 px-2">
                            {meta.direction === 'out' ? (
                              <div className="text-right font-mono tabular-nums text-slate-700 py-1.5 px-2 bg-slate-100 rounded border border-slate-200">
                                {formatPhp(mac)}
                              </div>
                            ) : (
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.unitCost}
                                onChange={(e) => handleLineChange(idx, 'unitCost', e.target.value)}
                                className="w-full px-2 py-1.5 text-right font-mono tabular-nums text-xs border border-slate-300 rounded"
                              />
                            )}
                          </td>
                          {(txType === 'sales' ||
                            txType === 'customer_return' ||
                            txType === 'return_to_supplier') && (
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.unitPrice}
                                onChange={(e) => handleLineChange(idx, 'unitPrice', e.target.value)}
                                className="w-full px-2 py-1.5 text-right font-mono tabular-nums text-xs border border-slate-300 rounded"
                              />
                            </td>
                          )}
                          {txType === 'customer_return' && (
                            <td className="py-2 px-2">
                              <select
                                value={row.disposition}
                                onChange={(e) =>
                                  handleLineChange(idx, 'disposition', e.target.value)
                                }
                                className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                              >
                                <option value="salable">Salable (Restock)</option>
                                <option value="damaged">Damaged (No Restock)</option>
                                <option value="expired">Expired</option>
                                <option value="quarantine">Quarantine</option>
                              </select>
                            </td>
                          )}
                          <td className="py-2 px-2">
                            <input
                              type="text"
                              placeholder={item?.trackBatchExpiry ? 'Required lot' : 'Optional'}
                              value={row.lotNumber}
                              onChange={(e) => handleLineChange(idx, 'lotNumber', e.target.value)}
                              className={`w-full px-2 py-1.5 text-xs font-mono border rounded ${
                                item?.trackBatchExpiry && txType === 'receive' && !row.lotNumber
                                  ? 'border-amber-400 bg-amber-50/40'
                                  : 'border-slate-300'
                              }`}
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="date"
                              value={row.expiryDate}
                              onChange={(e) => handleLineChange(idx, 'expiryDate', e.target.value)}
                              className={`w-full px-2 py-1.5 text-xs font-mono border rounded ${
                                item?.trackBatchExpiry && txType === 'receive' && !row.expiryDate
                                  ? 'border-amber-400 bg-amber-50/40'
                                  : 'border-slate-300'
                              }`}
                            />
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatPhp(qty * effectiveCost)}
                          </td>
                          <td className="py-2 px-2 text-center">
                            {lines.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                                aria-label="Remove line"
                                className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Warehouse Remarks / Driver / Handling Notes
            </label>
            <input
              type="text"
              placeholder="Optional remarks printed on the A4 / A5 transaction slip..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
            />
          </div>

          {/* Live Validation + Double-Entry GL Preview */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Validation & MAC Impact */}
            <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/70 space-y-2">
              <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                {preview.validation.valid ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                )}
                <span>Control Validation &amp; Moving Avg Impact</span>
              </div>
              {preview.validation.errors.length > 0 && (
                <ul className="space-y-1 text-xs text-rose-700">
                  {preview.validation.errors.map((err, i) => (
                    <li key={i}>• {err}</li>
                  ))}
                </ul>
              )}
              {preview.validation.warnings.length > 0 && (
                <ul className="space-y-1 text-xs text-amber-700">
                  {preview.validation.warnings.map((w, i) => (
                    <li key={i}>• {w}</li>
                  ))}
                </ul>
              )}
              {preview.applied && (
                <div className="space-y-1 pt-1">
                  {preview.applied.postedTransaction.lines.map((l) => (
                    <div
                      key={l.id}
                      className="flex items-center justify-between text-[11px] text-slate-700 font-mono tabular-nums"
                    >
                      <span className="truncate pr-2">{l.sku}</span>
                      <span>
                        MAC {formatPhp(l.previousAvgCost || 0)} →{' '}
                        <strong>{formatPhp(l.resultingAvgCost || 0)}</strong> · New Qty{' '}
                        <strong>{l.resultingOnHandQty}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Automated GL Double-Entry Preview */}
            <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/70 space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-blue-600" />
                  <span>Auto Double-Entry GL Preview</span>
                </div>
                {preview.glPreview && (
                  <span className="text-[11px] font-mono font-semibold text-emerald-700 tabular-nums">
                    Balanced · {formatPhp(fromCentavos(preview.glPreview.totalDebitCentavos))}
                  </span>
                )}
              </div>
              {preview.glPreview ? (
                <div className="space-y-1">
                  {preview.glPreview.lines.map((gl, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-700"
                    >
                      <span className="truncate pr-2">
                        {gl.debitCentavos > 0 ? 'Dr' : 'Cr'} {gl.accountCode} {gl.accountName}
                      </span>
                      <span className={gl.debitCentavos > 0 ? 'text-slate-900 font-semibold' : 'text-slate-600'}>
                        {gl.debitCentavos > 0
                          ? formatPhp(fromCentavos(gl.debitCentavos))
                          : `(${formatPhp(fromCentavos(gl.creditCentavos))})`}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-500">
                  Complete required fields above to preview balanced General Ledger lines.
                </div>
              )}
            </div>
          </div>

          {submitError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {submitError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            Inventory Cost: <strong>{formatPhp(preview.applied?.postedTransaction.subtotalCost || 0)}</strong>
            {preview.applied?.postedTransaction.vatAmount ? (
              <> · 12% VAT: <strong>{formatPhp(preview.applied.postedTransaction.vatAmount)}</strong></>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canPost || isSubmitting}
              onClick={() => handleSubmit(false)}
              className="px-3.5 py-2 rounded-lg border border-blue-600 text-blue-700 bg-white hover:bg-blue-50 text-xs font-semibold disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {isSubmitting ? 'Posting...' : 'Post & Sync GL'}
            </button>
            <button
              type="button"
              disabled={!canPost || isSubmitting}
              onClick={() => handleSubmit(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Post &amp; Print Slip (A4 / A5)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
