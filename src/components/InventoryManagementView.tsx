/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Boxes,
  Clock,
  Edit3,
  FileSpreadsheet,
  History,
  Package,
  Plus,
  Printer,
  ScanBarcode,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { BRANCHES, BranchId, UserRole } from '../types/branchesAndRoles';
import {
  INVENTORY_IN_TYPES,
  INVENTORY_OUT_TYPES,
  INVENTORY_TRANSACTION_META,
  InventoryItem,
  InventoryTransaction,
  InventoryTransactionType,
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
  buildStockCardForSku,
  createDefaultBalances,
  detectExpiryAlerts,
  fromCentavos,
  getWarehouseBalance,
} from '../utils/inventoryEngine';
import { formatPhp, PrintableDocumentPayload } from '../utils/printTransactionForms';
import { InventoryTransactionModal } from './InventoryTransactionModal';
import { BarcodeScannerModal } from './BarcodeScannerModal';

type InventorySubTab = 'balances' | 'transactions' | 'transfers' | 'alerts';

interface InventoryManagementViewProps {
  selectedBranch: BranchId;
  currentRole: UserRole;
  currentUserName: string;
  currentUserUid?: string;
  items: InventoryItem[];
  transactions: InventoryTransaction[];
  suppliers: SupplierRecord[];
  customers: CustomerRecord[];
  salesOrders: SalesOrder[];
  chartOfAccounts: ChartOfAccount[];
  journalEntries: JournalEntry[];
  apBills: ApBill[];
  accountingPeriods: AccountingPeriod[];
  onUpsertItem: (item: InventoryItem, isUpdate: boolean) => Promise<void>;
  onPostTransaction: (params: {
    transaction: InventoryTransaction;
    affectedItems: InventoryItem[];
    journalEntry: JournalEntry | null;
    sourceTransferOutId?: string;
    autoApBill?: ApBill | null;
    autoApBillJournalEntry?: JournalEntry | null;
    openPrintAfterPost: boolean;
  }) => Promise<void>;
  onOpenPrintDocument: (
    payload: PrintableDocumentPayload,
    onPrinted?: () => void
  ) => void;
  onIncrementTxPrintCount: (txId: string, nextCount: number) => Promise<void>;
  onInitializeStarterCatalog: () => Promise<void>;
  openScannerSignal?: number;
}

export const InventoryManagementView: React.FC<InventoryManagementViewProps> = ({
  selectedBranch,
  currentRole,
  currentUserName,
  currentUserUid,
  items,
  transactions,
  suppliers,
  customers,
  salesOrders,
  chartOfAccounts,
  journalEntries,
  apBills,
  accountingPeriods,
  onUpsertItem,
  onPostTransaction,
  onOpenPrintDocument,
  onIncrementTxPrintCount,
  onInitializeStarterCatalog,
  openScannerSignal = 0,
}) => {
  const [subTab, setSubTab] = useState<InventorySubTab>('balances');
  const [branchScope, setBranchScope] = useState<BranchId | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [txDirectionFilter, setTxDirectionFilter] = useState<'all' | 'in' | 'out'>('all');
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | InventoryTransactionType>('all');
  const [isInitializing, setIsInitializing] = useState<boolean>(false);

  // Composer Modal state
  const [composerOpen, setComposerOpen] = useState<boolean>(false);
  const [composerType, setComposerType] = useState<InventoryTransactionType>('receive');
  const [composerPrefillTransfer, setComposerPrefillTransfer] =
    useState<InventoryTransaction | null>(null);
  const [composerPrefillSkuId, setComposerPrefillSkuId] = useState<string | null>(null);

  // Barcode Scanner Modal state
  const [scannerOpen, setScannerOpen] = useState<boolean>(false);
  const [scannerMode, setScannerMode] = useState<'lookup' | 'capture_code'>('lookup');

  React.useEffect(() => {
    if (openScannerSignal > 0) {
      setScannerMode('lookup');
      setScannerOpen(true);
    }
  }, [openScannerSignal]);

  // Add/Edit SKU Modal state
  const [skuModalOpen, setSkuModalOpen] = useState<boolean>(false);
  const [editingSku, setEditingSku] = useState<InventoryItem | null>(null);
  const [skuForm, setSkuForm] = useState({
    sku: '',
    barcode: '',
    name: '',
    category: 'Fitness & Supplements',
    uom: 'pcs',
    reorderPoint: '20',
    safetyStock: '10',
    sellingPrice: '0',
    standardCost: '0',
    trackBatchExpiry: false,
    defaultSupplierId: '',
  });
  const [skuSaving, setSkuSaving] = useState<boolean>(false);

  // Perpetual Stock Card Drawer state
  const [stockCardSkuId, setStockCardSkuId] = useState<string | null>(null);
  const [stockCardBranch, setStockCardBranch] = useState<BranchId>(selectedBranch);
  const [stockCardSort, setStockCardSort] = useState<'newest_first' | 'oldest_first'>(
    'newest_first'
  );

  const openComposer = (
    type: InventoryTransactionType,
    opts?: { transferOut?: InventoryTransaction; skuId?: string }
  ) => {
    setComposerType(type);
    setComposerPrefillTransfer(opts?.transferOut || null);
    setComposerPrefillSkuId(opts?.skuId || null);
    setComposerOpen(true);
  };

  const openSkuModal = (item?: InventoryItem, prefillBarcode?: string) => {
    if (item) {
      setEditingSku(item);
      setSkuForm({
        sku: item.sku,
        barcode: item.barcode || '',
        name: item.name,
        category: item.category,
        uom: item.uom,
        reorderPoint: String(item.reorderPoint),
        safetyStock: String(item.safetyStock),
        sellingPrice: String(item.sellingPrice),
        standardCost: String(item.standardCost),
        trackBatchExpiry: item.trackBatchExpiry,
        defaultSupplierId: item.defaultSupplierId || '',
      });
    } else {
      setEditingSku(null);
      setSkuForm({
        sku: '',
        barcode: prefillBarcode || '',
        name: '',
        category: 'Fitness & Supplements',
        uom: 'pcs',
        reorderPoint: '20',
        safetyStock: '10',
        sellingPrice: '0',
        standardCost: '0',
        trackBatchExpiry: false,
        defaultSupplierId: suppliers[0]?.id || '',
      });
    }
    setSkuModalOpen(true);
  };

  const handleSaveSku = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!skuForm.sku.trim() || !skuForm.name.trim()) return;
    setSkuSaving(true);
    try {
      const sup = suppliers.find((s) => s.id === skuForm.defaultSupplierId);
      const trimmedBarcode = skuForm.barcode.trim();
      const nextItem: InventoryItem = editingSku
        ? {
            ...editingSku,
            sku: skuForm.sku.trim().toUpperCase(),
            barcode: trimmedBarcode || undefined,
            name: skuForm.name.trim(),
            category: skuForm.category.trim() || 'General Merchandise',
            uom: skuForm.uom.trim() || 'pcs',
            reorderPoint: Math.max(0, Number(skuForm.reorderPoint) || 0),
            safetyStock: Math.max(0, Number(skuForm.safetyStock) || 0),
            sellingPrice: Math.max(0, Number(skuForm.sellingPrice) || 0),
            standardCost: Math.max(0, Number(skuForm.standardCost) || 0),
            trackBatchExpiry: skuForm.trackBatchExpiry,
            defaultSupplierId: sup?.id,
            defaultSupplierName: sup?.name,
          }
        : {
            id: `inv_${Date.now()}`,
            sku: skuForm.sku.trim().toUpperCase(),
            barcode: trimmedBarcode || undefined,
            name: skuForm.name.trim(),
            category: skuForm.category.trim() || 'General Merchandise',
            uom: skuForm.uom.trim() || 'pcs',
            reorderPoint: Math.max(0, Number(skuForm.reorderPoint) || 0),
            safetyStock: Math.max(0, Number(skuForm.safetyStock) || 0),
            sellingPrice: Math.max(0, Number(skuForm.sellingPrice) || 0),
            standardCost: Math.max(0, Number(skuForm.standardCost) || 0),
            trackBatchExpiry: skuForm.trackBatchExpiry,
            isActive: true,
            defaultSupplierId: sup?.id,
            defaultSupplierName: sup?.name,
            balances: createDefaultBalances(0, Number(skuForm.standardCost) || 0, 0),
          };
      await onUpsertItem(nextItem, Boolean(editingSku));
      setSkuModalOpen(false);
    } finally {
      setSkuSaving(false);
    }
  };

  // KPI Metrics
  const kpis = useMemo(() => {
    let totalValueCentavos = 0;
    let totalUnits = 0;
    let lowStockCount = 0;
    const branches: BranchId[] =
      branchScope === 'all' ? ['davao_main', 'gensan'] : [branchScope];

    for (const item of items) {
      if (!item.isActive) continue;
      let scopedQty = 0;
      for (const b of branches) {
        const bal = getWarehouseBalance(item, b);
        totalValueCentavos += bal.totalValueCentavos || 0;
        totalUnits += bal.onHandQty || 0;
        scopedQty += bal.onHandQty || 0;
      }
      if (scopedQty <= item.reorderPoint) lowStockCount++;
    }

    const inTransitTransfers = transactions.filter(
      (t) =>
        t.transactionType === 'transfer_out' &&
        t.status === 'posted' &&
        t.transferState === 'in_transit'
    );
    const inTransitValue = inTransitTransfers.reduce((s, t) => s + (t.subtotalCost || 0), 0);
    const expiryAlerts = detectExpiryAlerts(items, branchScope);

    return {
      totalValuation: fromCentavos(totalValueCentavos),
      totalUnits,
      lowStockCount,
      inTransitCount: inTransitTransfers.length,
      inTransitValue,
      inTransitTransfers,
      expiryAlerts,
    };
  }, [items, transactions, branchScope]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (!q) return true;
      return (
        item.sku.toLowerCase().includes(q) ||
        (item.barcode || '').toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (branchScope !== 'all' && tx.branchId !== branchScope) return false;
      if (txDirectionFilter !== 'all' && tx.direction !== txDirectionFilter) return false;
      if (txTypeFilter !== 'all' && tx.transactionType !== txTypeFilter) return false;
      if (!q) return true;
      return (
        tx.documentNumber.toLowerCase().includes(q) ||
        (tx.counterpartyName || '').toLowerCase().includes(q) ||
        (tx.referenceDocumentNumber || '').toLowerCase().includes(q) ||
        tx.lines.some(
          (l) =>
            l.sku.toLowerCase().includes(q) || l.description.toLowerCase().includes(q)
        )
      );
    });
  }, [transactions, branchScope, txDirectionFilter, txTypeFilter, searchQuery]);

  const lowStockRows = useMemo(() => {
    const branches: BranchId[] =
      branchScope === 'all' ? ['davao_main', 'gensan'] : [branchScope];
    return items
      .filter((i) => i.isActive)
      .flatMap((item) =>
        branches
          .map((b) => {
            const bal = getWarehouseBalance(item, b);
            return { item, branchId: b, balance: bal };
          })
          .filter((entry) => entry.balance.onHandQty <= item.reorderPoint)
      );
  }, [items, branchScope]);

  const stockCardItem = useMemo(
    () => items.find((i) => i.id === stockCardSkuId) || null,
    [items, stockCardSkuId]
  );

  const stockCardRows = useMemo(() => {
    if (!stockCardItem) return [];
    return buildStockCardForSku(
      stockCardItem.id,
      stockCardBranch,
      transactions,
      stockCardSort
    );
  }, [stockCardItem, stockCardBranch, transactions, stockCardSort]);

  const handlePrintStockCard = () => {
    if (!stockCardItem) return;
    const bal = getWarehouseBalance(stockCardItem, stockCardBranch);
    const branchInfo = BRANCHES[stockCardBranch];
    onOpenPrintDocument({
      kind: 'stock_card',
      data: {
        sku: stockCardItem.sku,
        itemName: stockCardItem.name,
        uom: stockCardItem.uom,
        branchId: stockCardBranch,
        warehouseCode: branchInfo.warehouseCode,
        sortOrderLabel:
          stockCardSort === 'newest_first'
            ? 'Newest on Top → Oldest'
            : 'Oldest on Top → Newest',
        asOfDate: new Date().toISOString().slice(0, 10),
        currentOnHandQty: bal.onHandQty,
        currentMovingAvgCost: fromCentavos(bal.movingAvgCostCentavos),
        currentTotalValue: fromCentavos(bal.totalValueCentavos),
        rows: stockCardRows.map((r) => ({
          date: r.transactionDate,
          documentNumber: r.documentNumber,
          typeLabel: INVENTORY_TRANSACTION_META[r.transactionType].shortLabel,
          counterpartyOrRef: r.counterpartyOrRef,
          qtyIn: r.qtyIn,
          qtyOut: r.qtyOut,
          unitCost: r.unitCost,
          runningQty: r.runningQty,
          runningValue: r.runningValue,
        })),
      },
    });
  };

  const triggerPrintTx = (tx: InventoryTransaction) => {
    onOpenPrintDocument({ kind: 'inventory_tx', data: tx }, () => {
      onIncrementTxPrintCount(tx.id, (tx.printCount || 0) + 1);
    });
  };

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Inventory Control &amp; Warehouse Movements
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            4 IN &amp; 4 OUT perpetual stock ledger · Moving Weighted Average costing · Optional per-SKU lot/expiry tracking · A4 &amp; A5 printable slips
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter warehouse scope"
            value={branchScope}
            onChange={(e) => setBranchScope(e.target.value as BranchId | 'all')}
            className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="all">Consolidated (Davao + GenSan)</option>
            <option value="davao_main">Davao Main (WH-DVO-01)</option>
            <option value="gensan">General Santos (WH-GES-02)</option>
          </select>

          <button
            type="button"
            onClick={() => {
              setScannerMode('lookup');
              setScannerOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-semibold text-blue-800 whitespace-nowrap cursor-pointer"
          >
            <ScanBarcode className="w-4 h-4" />
            <span>Scan Barcode</span>
          </button>

          <button
            type="button"
            onClick={() => openSkuModal()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer"
          >
            <Package className="w-3.5 h-3.5" />
            <span>Add SKU</span>
          </button>

          <button
            type="button"
            onClick={() => openComposer('receive')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New In / Out Transaction</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Inventory Valuation (MAC)
          </div>
          <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
            {formatPhp(kpis.totalValuation)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {items.length} SKUs · {kpis.totalUnits.toLocaleString('en-PH')} units on hand
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Recorded Movements
          </div>
          <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
            {transactions.length.toLocaleString('en-PH')}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {transactions.filter((t) => t.direction === 'in').length} IN ·{' '}
            {transactions.filter((t) => t.direction === 'out').length} OUT posted
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Goods In Transit (1210)
          </div>
          <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
            {formatPhp(kpis.inTransitValue)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {kpis.inTransitCount} open inter-branch transfers
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Expiry &amp; Reorder Alerts
          </div>
          <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
            {kpis.expiryAlerts.length + kpis.lowStockCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {kpis.expiryAlerts.length} expiring lots · {kpis.lowStockCount} low-stock SKUs
          </div>
        </div>
      </div>

      {/* Quick Action Bar for All 8 Transaction Types */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 mr-1">
            4 IN:
          </span>
          {INVENTORY_IN_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => openComposer(t)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50/60 hover:bg-emerald-100/80 text-emerald-800 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <ArrowDownLeft className="w-3 h-3" />
              <span>{INVENTORY_TRANSACTION_META[t].shortLabel}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700 mr-1">
            4 OUT:
          </span>
          {INVENTORY_OUT_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => openComposer(t)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-200 bg-rose-50/60 hover:bg-rose-100/80 text-rose-800 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <ArrowUpRight className="w-3 h-3" />
              <span>{INVENTORY_TRANSACTION_META[t].shortLabel}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Sub-Tabs & Search */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto">
            {[
              { id: 'balances', label: 'Stock Balances & SKUs', icon: Boxes, count: items.length },
              { id: 'transactions', label: 'In / Out Ledger', icon: FileSpreadsheet, count: transactions.length },
              { id: 'transfers', label: 'In-Transit Transfers', icon: ArrowLeftRight, count: kpis.inTransitCount },
              { id: 'alerts', label: 'Expiry & Reorder Alerts', icon: AlertTriangle, count: kpis.expiryAlerts.length + lowStockRows.length },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id as InventorySubTab)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono text-[11px] ${
                      active ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    ({tab.count})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search SKU, EAN, doc #, party..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setScannerMode('lookup');
                setScannerOpen(true);
              }}
              title="Scan SKU or EAN barcode with camera"
              aria-label="Scan SKU or EAN barcode with camera"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shrink-0 cursor-pointer"
            >
              <ScanBarcode className="w-3.5 h-3.5 text-blue-700" />
              <span className="hidden sm:inline">Scan</span>
            </button>
          </div>
        </div>

        {/* SUB-TAB 1: STOCK BALANCES & SKU MASTER */}
        {subTab === 'balances' && (
          <div>
            {items.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <Boxes className="w-10 h-10 text-slate-300 mx-auto" />
                <div className="text-sm font-bold text-slate-900">
                  No Inventory SKUs Configured Yet
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Start by adding your first product SKU manually, or initialize Prime Choice&apos;s starter Philippine distribution catalog, suppliers, and PFRS Chart of Accounts in one click.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    disabled={isInitializing}
                    onClick={async () => {
                      setIsInitializing(true);
                      try {
                        await onInitializeStarterCatalog();
                      } finally {
                        setIsInitializing(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {isInitializing
                        ? 'Initializing Catalog...'
                        : 'Load Starter SKUs, Suppliers & COA'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openSkuModal()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create Custom SKU</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="text-left py-2.5 px-4">SKU &amp; Product</th>
                      <th className="text-left py-2.5 px-3">Category · UOM</th>
                      <th className="text-right py-2.5 px-3">Davao (WH-DVO-01)</th>
                      <th className="text-right py-2.5 px-3">GenSan (WH-GES-02)</th>
                      <th className="text-right py-2.5 px-3">Moving Avg Cost</th>
                      <th className="text-right py-2.5 px-3">Total Value</th>
                      <th className="text-right py-2.5 px-4">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredItems.map((item) => {
                      const dvo = getWarehouseBalance(item, 'davao_main');
                      const ges = getWarehouseBalance(item, 'gensan');
                      const totalQty =
                        branchScope === 'davao_main'
                          ? dvo.onHandQty
                          : branchScope === 'gensan'
                            ? ges.onHandQty
                            : dvo.onHandQty + ges.onHandQty;
                      const totalValCentavos =
                        branchScope === 'davao_main'
                          ? dvo.totalValueCentavos
                          : branchScope === 'gensan'
                            ? ges.totalValueCentavos
                            : dvo.totalValueCentavos + ges.totalValueCentavos;
                      const blendedMac =
                        totalQty > 0
                          ? fromCentavos(Math.round(totalValCentavos / totalQty))
                          : item.standardCost;
                      const isLow = totalQty <= item.reorderPoint;

                      return (
                        <tr key={item.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-bold text-slate-900">{item.sku}</span>
                              {item.barcode && (
                                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                                  EAN {item.barcode}
                                </span>
                              )}
                            </div>
                            <div className="text-slate-700 font-medium">{item.name}</div>
                            <div className="text-[11px] text-slate-400">
                              Sell {formatPhp(item.sellingPrice)}
                              {item.trackBatchExpiry ? ' · Lot/Expiry Tracked' : ''}
                              {isLow ? ' · Below Reorder Point' : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            <div>{item.category}</div>
                            <div className="text-[11px] text-slate-400">
                              UOM: {item.uom} · Min {item.reorderPoint}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="font-semibold text-slate-900">
                              {dvo.onHandQty.toLocaleString('en-PH')} {item.uom}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {formatPhp(fromCentavos(dvo.movingAvgCostCentavos || 0))}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="font-semibold text-slate-900">
                              {ges.onHandQty.toLocaleString('en-PH')} {item.uom}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {formatPhp(fromCentavos(ges.movingAvgCostCentavos || 0))}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatPhp(blendedMac)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                            {formatPhp(fromCentavos(totalValCentavos))}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setStockCardSkuId(item.id);
                                  setStockCardBranch(
                                    branchScope === 'all' ? selectedBranch : branchScope
                                  );
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                              >
                                <History className="w-3 h-3" />
                                <span>Stock Card</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openSkuModal(item)}
                                aria-label={`Edit ${item.sku}`}
                                className="p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 2: IN / OUT TRANSACTIONS LEDGER */}
        {subTab === 'transactions' && (
          <div>
            <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-xs">
                {[
                  { id: 'all', label: 'All Movements' },
                  { id: 'in', label: '4 IN Types' },
                  { id: 'out', label: '4 OUT Types' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setTxDirectionFilter(opt.id as 'all' | 'in' | 'out');
                      setTxTypeFilter('all');
                    }}
                    className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                      txDirectionFilter === opt.id
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filter specific transaction type"
                value={txTypeFilter}
                onChange={(e) =>
                  setTxTypeFilter(e.target.value as 'all' | InventoryTransactionType)
                }
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
              >
                <option value="all">All 8 Transaction Types</option>
                <optgroup label="Stock IN (4)">
                  {INVENTORY_IN_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {INVENTORY_TRANSACTION_META[t].label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Stock OUT (4)">
                  {INVENTORY_OUT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {INVENTORY_TRANSACTION_META[t].label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            {filteredTransactions.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No inventory movements match your filters. Use the buttons above to post a Stock IN or Stock OUT transaction.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="text-left py-2.5 px-4">Document # · Date</th>
                      <th className="text-left py-2.5 px-3">Type</th>
                      <th className="text-left py-2.5 px-3">Warehouse · Counterparty</th>
                      <th className="text-left py-2.5 px-3">SKUs &amp; Reference</th>
                      <th className="text-right py-2.5 px-3">Valuation (MAC)</th>
                      <th className="text-right py-2.5 px-4">Print A4 / A5</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTransactions.map((tx) => {
                      const m = INVENTORY_TRANSACTION_META[tx.transactionType];
                      const totalQty = tx.lines.reduce((s, l) => s + l.quantity, 0);
                      return (
                        <tr key={tx.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4">
                            <div className="font-mono font-bold text-slate-900">
                              {tx.documentNumber}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {tx.transactionDate} · {tx.encodedBy}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                tx.direction === 'in' ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {tx.direction.toUpperCase()} · {m.shortLabel}
                            </span>
                            {tx.transferState === 'in_transit' && (
                              <div className="text-[10px] font-semibold text-amber-700">
                                In Transit
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-800">{tx.warehouseCode}</div>
                            <div className="text-[11px] text-slate-500">
                              {tx.counterpartyName ||
                                tx.counterpartyWarehouseCode ||
                                tx.reasonCode ||
                                'Warehouse Internal'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="text-slate-800">
                              {tx.lines.length} line{tx.lines.length === 1 ? '' : 's'} ·{' '}
                              <span className="font-mono">{totalQty}</span> units
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono truncate max-w-[220px]">
                              {tx.lines.map((l) => l.sku).join(', ')}
                              {tx.referenceDocumentNumber ? ` · Ref ${tx.referenceDocumentNumber}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="font-bold text-slate-900">
                              {formatPhp(tx.subtotalCost)}
                            </div>
                            {tx.commercialTotal && tx.commercialTotal !== tx.subtotalCost ? (
                              <div className="text-[10px] text-slate-500">
                                Gross {formatPhp(tx.commercialTotal)}
                              </div>
                            ) : null}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => triggerPrintTx(tx)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5 text-blue-600" />
                              <span>
                                {tx.printCount > 0 ? `Reprint (${tx.printCount})` : 'Print Slip'}
                              </span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 3: IN-TRANSIT TRANSFERS */}
        {subTab === 'transfers' && (
          <div className="p-4">
            {kpis.inTransitTransfers.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <ArrowLeftRight className="w-8 h-8 text-slate-300 mx-auto" />
                <div className="text-sm font-bold text-slate-900">
                  No Pending Inter-Branch Transfers
                </div>
                <p className="text-xs text-slate-500">
                  When a warehouse posts a Transfer Out, it appears here in Goods-in-Transit (GL 1210) until the destination branch receives it via Transfer In.
                </p>
                <button
                  type="button"
                  onClick={() => openComposer('transfer_out')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold mt-2 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Transfer Out</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {kpis.inTransitTransfers.map((tr) => (
                  <div
                    key={tr.id}
                    className="border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-slate-900">
                          {tr.documentNumber}
                        </span>
                        <span className="text-xs text-slate-500 font-mono">
                          {tr.transactionDate}
                        </span>
                      </div>
                      <div className="text-xs text-slate-700 mt-1">
                        <strong>{tr.warehouseCode}</strong> →{' '}
                        <strong>{tr.counterpartyWarehouseCode}</strong> ·{' '}
                        {tr.lines.map((l) => `${l.sku} (${l.quantity} ${l.uom})`).join(', ')}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-xs font-bold text-slate-900">
                          {formatPhp(tr.subtotalCost)}
                        </div>
                        <div className="text-[10px] text-amber-700 font-semibold">
                          Held in GL 1210
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => triggerPrintTx(tr)}
                        className="px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        Print Dispatch
                      </button>
                      <button
                        type="button"
                        onClick={() => openComposer('transfer_in', { transferOut: tr })}
                        className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        Receive Transfer In
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 4: EXPIRY & REORDER ALERTS */}
        {subTab === 'alerts' && (
          <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* FEFO Expiry Alerts */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-amber-600" />
                  <span>FEFO Lot Expiry Alerts (≤ 90 Days)</span>
                </div>
                <span className="font-mono text-xs text-slate-500">
                  {kpis.expiryAlerts.length} lots
                </span>
              </div>
              {kpis.expiryAlerts.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No tracked lots are expiring within the next 90 days.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {kpis.expiryAlerts.map((a, idx) => (
                    <div
                      key={`${a.itemId}_${a.lotNumber}_${idx}`}
                      className="p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-mono font-bold text-slate-900">
                          {a.sku} · Lot {a.lotNumber}
                        </div>
                        <div className="text-slate-600">{a.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {a.warehouseCode} · Exp {a.expiryDate} ·{' '}
                          <span
                            className={
                              a.severity === 'expired' || a.severity === 'critical_30'
                                ? 'text-rose-700 font-bold'
                                : 'text-amber-700 font-semibold'
                            }
                          >
                            {a.daysUntilExpiry <= 0
                              ? `EXPIRED (${Math.abs(a.daysUntilExpiry)}d ago)`
                              : `${a.daysUntilExpiry}d left`}
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-bold text-slate-900">
                          {a.qty} units · {formatPhp(a.estimatedValue)}
                        </div>
                        <button
                          type="button"
                          onClick={() => openComposer('adjustment_out', { skuId: a.itemId })}
                          className="text-[11px] font-semibold text-rose-700 hover:underline mt-0.5 cursor-pointer"
                        >
                          Write Off (Adj Out)
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Reorder Point Alerts */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  <span>Low Stock &amp; Reorder Point Alerts</span>
                </div>
                <span className="font-mono text-xs text-slate-500">
                  {lowStockRows.length} alerts
                </span>
              </div>
              {lowStockRows.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  All active SKUs are currently above their configured reorder points.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {lowStockRows.map(({ item, branchId: b, balance }) => (
                    <div
                      key={`${item.id}_${b}`}
                      className="p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-mono font-bold text-slate-900">
                          {item.sku} · {balance.warehouseCode}
                        </div>
                        <div className="text-slate-600">{item.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          On Hand: <strong className="text-rose-700">{balance.onHandQty} {item.uom}</strong> · Reorder at {item.reorderPoint}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openComposer('receive', { skuId: item.id })}
                        className="px-2.5 py-1.5 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        Receive Stock
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 8-TYPE TRANSACTION COMPOSER MODAL */}
      {composerOpen && (
        <InventoryTransactionModal
          isOpen={composerOpen}
          initialType={composerType}
          initialBranchId={
            composerPrefillTransfer?.counterpartyBranchId ||
            (branchScope === 'all' ? selectedBranch : branchScope)
          }
          prefillTransferOut={composerPrefillTransfer}
          prefillSkuId={composerPrefillSkuId}
          items={items}
          transactions={transactions}
          suppliers={suppliers}
          customers={customers}
          salesOrders={salesOrders}
          chartOfAccounts={chartOfAccounts}
          journalEntries={journalEntries}
          apBills={apBills}
          accountingPeriods={accountingPeriods}
          currentUserName={currentUserName}
          currentUserUid={currentUserUid}
          currentRole={currentRole}
          onClose={() => {
            setComposerOpen(false);
            setComposerPrefillTransfer(null);
            setComposerPrefillSkuId(null);
          }}
          onPostTransaction={onPostTransaction}
        />
      )}

      {/* ADD / EDIT SKU MODAL */}
      {skuModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveSku}
            className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-lg overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {editingSku ? `Edit SKU · ${editingSku.sku}` : 'Create Inventory SKU'}
              </h3>
              <button
                type="button"
                onClick={() => setSkuModalOpen(false)}
                aria-label="Close SKU modal"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">SKU Code *</label>
                <input
                  required
                  type="text"
                  value={skuForm.sku}
                  onChange={(e) => setSkuForm((p) => ({ ...p, sku: e.target.value }))}
                  placeholder="e.g. PCMC-WHEY-5LB"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Unit of Measure *</label>
                <input
                  required
                  type="text"
                  value={skuForm.uom}
                  onChange={(e) => setSkuForm((p) => ({ ...p, uom: e.target.value }))}
                  placeholder="pcs / box / case / tub"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  EAN / UPC / Barcode (Optional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={skuForm.barcode}
                    onChange={(e) => setSkuForm((p) => ({ ...p, barcode: e.target.value }))}
                    placeholder="e.g. 4806512000011"
                    className="flex-1 px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setScannerMode('capture_code');
                      setScannerOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 font-semibold shrink-0 cursor-pointer"
                  >
                    <ScanBarcode className="w-3.5 h-3.5" />
                    <span>Scan</span>
                  </button>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Item Description *</label>
                <input
                  required
                  type="text"
                  value={skuForm.name}
                  onChange={(e) => setSkuForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Full commercial product description"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Category</label>
                <input
                  type="text"
                  value={skuForm.category}
                  onChange={(e) => setSkuForm((p) => ({ ...p, category: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Default Supplier</label>
                <select
                  value={skuForm.defaultSupplierId}
                  onChange={(e) => setSkuForm((p) => ({ ...p, defaultSupplierId: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">None</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Standard Cost (PHP)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={skuForm.standardCost}
                  onChange={(e) => setSkuForm((p) => ({ ...p, standardCost: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Selling Price (PHP)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={skuForm.sellingPrice}
                  onChange={(e) => setSkuForm((p) => ({ ...p, sellingPrice: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Reorder Point</label>
                <input
                  type="number"
                  min="0"
                  value={skuForm.reorderPoint}
                  onChange={(e) => setSkuForm((p) => ({ ...p, reorderPoint: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Safety Stock</label>
                <input
                  type="number"
                  min="0"
                  value={skuForm.safetyStock}
                  onChange={(e) => setSkuForm((p) => ({ ...p, safetyStock: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div className="sm:col-span-2 pt-1">
                <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skuForm.trackBatchExpiry}
                    onChange={(e) =>
                      setSkuForm((p) => ({ ...p, trackBatchExpiry: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Track Lot / Batch Numbers &amp; FEFO Expiry Dates for this SKU</span>
                </label>
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSkuModalOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={skuSaving}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {skuSaving ? 'Saving...' : editingSku ? 'Save Changes' : 'Create SKU'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PERPETUAL STOCK CARD (BIN CARD) SLIDE-OVER DRAWER */}
      {stockCardItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end">
          <div className="bg-white w-full max-w-3xl h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-mono font-bold text-blue-700">
                  PERPETUAL STOCK CARD · {stockCardItem.sku}
                </div>
                <h3 className="text-base font-bold text-slate-900">{stockCardItem.name}</h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={stockCardBranch}
                  onChange={(e) => setStockCardBranch(e.target.value as BranchId)}
                  aria-label="Stock card warehouse branch"
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="davao_main">Davao (WH-DVO-01)</option>
                  <option value="gensan">GenSan (WH-GES-02)</option>
                </select>
                <select
                  value={stockCardSort}
                  onChange={(e) =>
                    setStockCardSort(e.target.value as 'newest_first' | 'oldest_first')
                  }
                  aria-label="Stock card sort order"
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-medium text-slate-700"
                >
                  <option value="newest_first">Newest on Top → Oldest</option>
                  <option value="oldest_first">Oldest on Top → Newest</option>
                </select>
                <button
                  type="button"
                  onClick={handlePrintStockCard}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold border border-slate-300 rounded-md bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print (A4/A5)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStockCardSkuId(null)}
                  aria-label="Close stock card"
                  className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {(() => {
                const bal = getWarehouseBalance(stockCardItem, stockCardBranch);
                return (
                  <div className="grid grid-cols-3 gap-3">
                    <div className="border border-slate-200 rounded-lg p-3 bg-slate-50">
                      <div className="text-[10px] font-bold uppercase text-slate-500">
                        Current On-Hand
                      </div>
                      <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                        {bal.onHandQty.toLocaleString('en-PH')} {stockCardItem.uom}
                      </div>
                    </div>
                    <div className="border border-slate-200 rounded-lg p-3 bg-slate-50">
                      <div className="text-[10px] font-bold uppercase text-slate-500">
                        Moving Avg Cost
                      </div>
                      <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                        {formatPhp(fromCentavos(bal.movingAvgCostCentavos))}
                      </div>
                    </div>
                    <div className="border border-slate-200 rounded-lg p-3 bg-slate-50">
                      <div className="text-[10px] font-bold uppercase text-slate-500">
                        Total Valuation
                      </div>
                      <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                        {formatPhp(fromCentavos(bal.totalValueCentavos))}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Active Lots */}
              {getWarehouseBalance(stockCardItem, stockCardBranch).lots.length > 0 && (
                <div className="border border-slate-200 rounded-lg p-3">
                  <div className="text-xs font-bold text-slate-800 mb-2">
                    Active FEFO Lots at {BRANCHES[stockCardBranch].warehouseCode}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {getWarehouseBalance(stockCardItem, stockCardBranch).lots.map((l, idx) => (
                      <div
                        key={idx}
                        className="px-2.5 py-1.5 rounded border border-slate-200 bg-slate-50 text-[11px] font-mono"
                      >
                        <strong>{l.lotNumber}</strong> · Exp {l.expiryDate} · {l.qty}{' '}
                        {stockCardItem.uom}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Stock Card Movement History Table */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] text-slate-600">
                  <span className="font-semibold text-slate-800">
                    Transaction History ({stockCardRows.length}{' '}
                    {stockCardRows.length === 1 ? 'movement' : 'movements'})
                  </span>
                  <span>
                    {stockCardSort === 'newest_first'
                      ? 'Sorted: Newest on top → Oldest at bottom'
                      : 'Sorted: Oldest on top → Newest at bottom'}
                  </span>
                </div>
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                    <tr>
                      <th className="text-left py-2 px-3">Date · Doc #</th>
                      <th className="text-left py-2 px-2">Type</th>
                      <th className="text-right py-2 px-2">In</th>
                      <th className="text-right py-2 px-2">Out</th>
                      <th className="text-right py-2 px-2">Unit Cost</th>
                      <th className="text-right py-2 px-2">Bal Qty</th>
                      <th className="text-right py-2 px-3">Running Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {stockCardRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center font-sans text-slate-500">
                          No posted transactions yet for {stockCardItem.sku} in{' '}
                          {BRANCHES[stockCardBranch].warehouseCode}.
                        </td>
                      </tr>
                    ) : (
                      stockCardRows.map((r, i) => {
                        const sourceTx = transactions.find((t) => t.id === r.transactionId);
                        return (
                          <tr key={`${r.transactionId}_${i}`} className="hover:bg-slate-50">
                            <td className="py-2 px-3">
                              {sourceTx ? (
                                <button
                                  type="button"
                                  onClick={() => triggerPrintTx(sourceTx)}
                                  className="font-bold text-blue-700 hover:underline text-left cursor-pointer"
                                  title="Open printable slip (A4/A5)"
                                >
                                  {r.documentNumber}
                                </button>
                              ) : (
                                <div className="font-bold text-slate-900">{r.documentNumber}</div>
                              )}
                              <div className="text-[10px] text-slate-500">{r.transactionDate}</div>
                            </td>
                            <td className="py-2 px-2 font-sans">
                              <div className="font-semibold text-slate-800">
                                {INVENTORY_TRANSACTION_META[r.transactionType].shortLabel}
                              </div>
                              <div className="text-[10px] text-slate-400 truncate max-w-[130px]">
                                {r.counterpartyOrRef}
                              </div>
                            </td>
                            <td className="py-2 px-2 text-right text-emerald-700 font-semibold">
                              {r.qtyIn > 0 ? `+${r.qtyIn}` : '—'}
                            </td>
                            <td className="py-2 px-2 text-right text-rose-700 font-semibold">
                              {r.qtyOut > 0 ? `-${r.qtyOut}` : '—'}
                            </td>
                            <td className="py-2 px-2 text-right">{formatPhp(r.unitCost)}</td>
                            <td className="py-2 px-2 text-right font-bold text-slate-900">
                              {r.runningQty}
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-slate-900">
                              {formatPhp(r.runningValue)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LIVE CAMERA BARCODE SCANNER & INSTANT STOCK CARD LOOKUP MODAL */}
      <BarcodeScannerModal
        isOpen={scannerOpen}
        mode={scannerMode}
        selectedBranch={branchScope === 'all' ? selectedBranch : branchScope}
        items={items}
        transactions={transactions}
        onClose={() => setScannerOpen(false)}
        onOpenStockCard={(item, bId) => {
          setStockCardBranch(bId);
          setStockCardSort('newest_first');
          setStockCardSkuId(item.id);
        }}
        onQuickTransaction={(item, txType) => {
          openComposer(txType, { skuId: item.id });
        }}
        onAssignBarcodeToSku={async (item, barcode) => {
          await onUpsertItem({ ...item, barcode }, true);
        }}
        onCreateSkuWithBarcode={(barcode) => {
          openSkuModal(undefined, barcode);
        }}
        onCodeCaptured={(code) => {
          setSkuForm((prev) => ({ ...prev, barcode: code }));
        }}
      />
    </div>
  );
};
