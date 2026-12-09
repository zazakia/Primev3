/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BRANCHES, BranchId } from '../types/branchesAndRoles';
import {
  ExpiryAlertItem,
  INVENTORY_TRANSACTION_META,
  InventoryItem,
  InventoryLotBalance,
  InventoryStockCardRow,
  InventoryTransaction,
  InventoryTransactionLine,
  InventoryTransactionType,
  InventoryValuationRow,
  WarehouseStockBalance,
} from '../types/inventory';

export function toCentavos(php: number): number {
  if (!Number.isFinite(php)) return 0;
  return Math.round(php * 100);
}

export function fromCentavos(centavos: number): number {
  if (!Number.isFinite(centavos)) return 0;
  return Math.round(centavos) / 100;
}

export function createEmptyWarehouseBalance(branchId: BranchId): WarehouseStockBalance {
  const branch = BRANCHES[branchId] || BRANCHES.davao_main;
  return {
    warehouseCode: branch.warehouseCode,
    branchId,
    onHandQty: 0,
    reservedQty: 0,
    movingAvgCostCentavos: 0,
    totalValueCentavos: 0,
    lots: [],
  };
}

export function createDefaultBalances(
  initialQtyDavao = 0,
  initialCostPhp = 0,
  initialQtyGensan = 0
): Record<BranchId, WarehouseStockBalance> {
  const costCentavos = toCentavos(initialCostPhp);
  return {
    davao_main: {
      warehouseCode: BRANCHES.davao_main.warehouseCode,
      branchId: 'davao_main',
      onHandQty: initialQtyDavao,
      reservedQty: 0,
      movingAvgCostCentavos: initialQtyDavao > 0 ? costCentavos : 0,
      totalValueCentavos: Math.round(initialQtyDavao * costCentavos),
      lots: [],
    },
    gensan: {
      warehouseCode: BRANCHES.gensan.warehouseCode,
      branchId: 'gensan',
      onHandQty: initialQtyGensan,
      reservedQty: 0,
      movingAvgCostCentavos: initialQtyGensan > 0 ? costCentavos : 0,
      totalValueCentavos: Math.round(initialQtyGensan * costCentavos),
      lots: [],
    },
  };
}

export function getWarehouseBalance(
  item: InventoryItem,
  branchId: BranchId
): WarehouseStockBalance {
  return item.balances?.[branchId] || createEmptyWarehouseBalance(branchId);
}

export function getAvailableQty(balance: WarehouseStockBalance): number {
  return Math.max(0, (balance.onHandQty || 0) - (balance.reservedQty || 0));
}

/**
 * Generates sequential official warehouse document numbers per transaction type.
 * E.g. RR-DVO-2026-0001, DR-GES-2026-0014, TROUT-DVO-2026-0003
 */
export function generateInventoryDocNumber(
  type: InventoryTransactionType,
  branchId: BranchId,
  existingTransactions: InventoryTransaction[],
  dateStr?: string
): string {
  const meta = INVENTORY_TRANSACTION_META[type];
  const branchCode = (BRANCHES[branchId] || BRANCHES.davao_main).code;
  const year = (dateStr && dateStr.slice(0, 4)) || String(new Date().getFullYear());
  const prefix = `${meta.prefix}-${branchCode}-${year}-`;
  let maxSeq = 0;
  for (const tx of existingTransactions) {
    if (tx.documentNumber && tx.documentNumber.startsWith(prefix)) {
      const seq = Number(tx.documentNumber.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

/**
 * Moving Weighted Average Costing formula (Philippine distribution standard):
 * New MAC = (Previous Total Value + Incoming Qty * Incoming Unit Cost) / (Previous Qty + Incoming Qty)
 * Computed in integer centavos to avoid floating-point drift.
 */
export function computeMovingWeightedAverage(
  prevQty: number,
  prevTotalValueCentavos: number,
  incomingQty: number,
  incomingUnitCostCentavos: number
): {
  newQty: number;
  newAvgCostCentavos: number;
  newTotalValueCentavos: number;
} {
  const safePrevQty = Math.max(0, prevQty);
  const safePrevVal = Math.max(0, Math.round(prevTotalValueCentavos));
  const safeInQty = Math.max(0, incomingQty);
  const incomingValueCentavos = Math.round(safeInQty * incomingUnitCostCentavos);
  const newQty = safePrevQty + safeInQty;

  if (newQty <= 0) {
    return { newQty: 0, newAvgCostCentavos: 0, newTotalValueCentavos: 0 };
  }

  const newTotalValueCentavos = safePrevVal + incomingValueCentavos;
  const newAvgCostCentavos = Math.round(newTotalValueCentavos / newQty);
  return { newQty, newAvgCostCentavos, newTotalValueCentavos };
}

function addLotQuantity(
  lots: InventoryLotBalance[],
  lotNumber: string | undefined,
  expiryDate: string | undefined,
  qtyDelta: number
): InventoryLotBalance[] {
  const cleanLot = (lotNumber || '').trim();
  if (!cleanLot || qtyDelta <= 0) return [...lots];
  const cleanExpiry = (expiryDate || '').trim() || '2099-12-31';
  const next = lots.map((l) => ({ ...l }));
  const existing = next.find(
    (l) => l.lotNumber.toLowerCase() === cleanLot.toLowerCase() && l.expiryDate === cleanExpiry
  );
  if (existing) {
    existing.qty = Number((existing.qty + qtyDelta).toFixed(4));
  } else {
    next.push({ lotNumber: cleanLot, expiryDate: cleanExpiry, qty: qtyDelta });
  }
  // Keep sorted FEFO (First-Expired, First-Out)
  next.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  return next.slice(0, 40);
}

function deductLotQuantity(
  lots: InventoryLotBalance[],
  lotNumber: string | undefined,
  qtyToDeduct: number
): InventoryLotBalance[] {
  if (lots.length === 0 || qtyToDeduct <= 0) return [...lots];
  // Sort FEFO first so earliest expiry is consumed when no specific lot is picked
  const next = lots
    .map((l) => ({ ...l }))
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

  let remaining = qtyToDeduct;
  const cleanLot = (lotNumber || '').trim().toLowerCase();

  if (cleanLot) {
    const target = next.find((l) => l.lotNumber.toLowerCase() === cleanLot);
    if (target) {
      const take = Math.min(target.qty, remaining);
      target.qty = Number((target.qty - take).toFixed(4));
      remaining = Number((remaining - take).toFixed(4));
    }
  }

  // Fallback FEFO consumption for any remainder
  if (remaining > 0) {
    for (const lot of next) {
      if (remaining <= 0) break;
      const take = Math.min(lot.qty, remaining);
      lot.qty = Number((lot.qty - take).toFixed(4));
      remaining = Number((remaining - take).toFixed(4));
    }
  }

  return next.filter((l) => l.qty > 0);
}

export interface InventoryPostValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export function validateInventoryTransactionDraft(
  draft: Omit<InventoryTransaction, 'id' | 'status' | 'printCount'>,
  items: InventoryItem[],
  allowNegativeStock = false
): InventoryPostValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const meta = INVENTORY_TRANSACTION_META[draft.transactionType];
  const itemById = new Map(items.map((i) => [i.id, i]));

  if (!draft.transactionDate || !/^\d{4}-\d{2}-\d{2}$/.test(draft.transactionDate)) {
    errors.push('Valid transaction date (YYYY-MM-DD) is required.');
  }
  if (!draft.lines || draft.lines.length === 0) {
    errors.push('At least one SKU line item is required.');
  }
  if (meta.requiresCounterparty === 'supplier' && !draft.counterpartyName?.trim()) {
    errors.push('Supplier name is required for this transaction type.');
  }
  if (meta.requiresCounterparty === 'customer' && !draft.counterpartyName?.trim()) {
    errors.push('Customer name is required for this transaction type.');
  }
  if (meta.requiresCounterparty === 'warehouse') {
    if (!draft.counterpartyBranchId) {
      errors.push('Destination / origin branch warehouse is required for stock transfers.');
    } else if (draft.counterpartyBranchId === draft.branchId) {
      errors.push('Source and destination branch warehouses must be different.');
    }
  }
  if (meta.requiresReasonCode && !draft.reasonCode?.trim()) {
    errors.push('A structured Reason Code is mandatory for adjustments and returns.');
  }

  // Aggregate requested quantities per item for OUT transactions to prevent split-line overselling
  const requestedOutByItem = new Map<string, number>();

  for (const line of draft.lines || []) {
    const skuItem = itemById.get(line.itemId);
    if (!skuItem) {
      errors.push(`Unknown SKU selected: ${line.sku || line.itemId}.`);
      continue;
    }
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
      errors.push(`Quantity for ${skuItem.sku} must be greater than zero.`);
    }
    if (draft.direction === 'in' && (!Number.isFinite(line.unitCost) || line.unitCost < 0)) {
      errors.push(`Unit cost for ${skuItem.sku} cannot be negative.`);
    }
    if (skuItem.trackBatchExpiry && draft.transactionType === 'receive') {
      if (!line.lotNumber?.trim()) {
        errors.push(`SKU ${skuItem.sku} requires a Lot/Batch Number on receiving.`);
      }
      if (!line.expiryDate?.trim()) {
        errors.push(`SKU ${skuItem.sku} requires an Expiry Date on receiving.`);
      }
    }
    if (draft.direction === 'out') {
      requestedOutByItem.set(
        skuItem.id,
        (requestedOutByItem.get(skuItem.id) || 0) + (Number(line.quantity) || 0)
      );
    }
  }

  if (draft.direction === 'out') {
    for (const [itemId, totalOutQty] of requestedOutByItem.entries()) {
      const skuItem = itemById.get(itemId);
      if (!skuItem) continue;
      const balance = getWarehouseBalance(skuItem, draft.branchId);
      const available = getAvailableQty(balance);
      if (!allowNegativeStock && totalOutQty > available) {
        errors.push(
          `Insufficient available stock for ${skuItem.sku} at ${balance.warehouseCode}: requested ${totalOutQty}, available ${available}.`
        );
      } else if (balance.onHandQty - totalOutQty <= skuItem.reorderPoint) {
        warnings.push(
          `${skuItem.sku} will drop to ${balance.onHandQty - totalOutQty} ${skuItem.uom} (at or below reorder point of ${skuItem.reorderPoint}).`
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export interface AppliedInventoryResult {
  updatedItems: InventoryItem[];
  postedTransaction: InventoryTransaction;
}

/**
 * Pure deterministic stock mutation engine for all 4 IN and 4 OUT types.
 * Returns updated InventoryItem snapshots and enriched posted InventoryTransaction
 * (with exact previousAvgCost, resultingAvgCost, resultingOnHandQty, and subtotalCost).
 */
export function applyInventoryTransaction(
  transaction: InventoryTransaction,
  items: InventoryItem[],
  allowNegativeStock = false
): AppliedInventoryResult {
  const validation = validateInventoryTransactionDraft(transaction, items, allowNegativeStock);
  if (!validation.valid) {
    throw new Error(validation.errors[0]);
  }

  const itemMap = new Map<string, InventoryItem>(
    items.map((item) => [
      item.id,
      {
        ...item,
        balances: {
          davao_main: {
            ...getWarehouseBalance(item, 'davao_main'),
            lots: [...getWarehouseBalance(item, 'davao_main').lots],
          },
          gensan: {
            ...getWarehouseBalance(item, 'gensan'),
            lots: [...getWarehouseBalance(item, 'gensan').lots],
          },
        },
      },
    ])
  );

  let subtotalCostCentavos = 0;
  let commercialSubtotalCentavos = 0;

  const enrichedLines: InventoryTransactionLine[] = transaction.lines.map((line) => {
    const item = itemMap.get(line.itemId)!;
    const balance = item.balances[transaction.branchId];
    const prevAvgCostCentavos =
      balance.movingAvgCostCentavos > 0
        ? balance.movingAvgCostCentavos
        : toCentavos(item.standardCost);

    const qty = Number(line.quantity);
    let effectiveUnitCostCentavos = prevAvgCostCentavos;

    if (transaction.direction === 'in') {
      // Customer return marked damaged/quarantine does not inflate salable stock
      const isNonSalableReturn =
        transaction.transactionType === 'customer_return' &&
        line.disposition &&
        line.disposition !== 'salable';

      if (transaction.transactionType === 'receive' || transaction.transactionType === 'transfer_in') {
        effectiveUnitCostCentavos =
          line.unitCost > 0 ? toCentavos(line.unitCost) : prevAvgCostCentavos;
      } else if (transaction.transactionType === 'adjustment_in') {
        effectiveUnitCostCentavos =
          line.unitCost > 0 ? toCentavos(line.unitCost) : prevAvgCostCentavos;
      } else {
        // customer_return restores at current MAC (or explicit historical cost if provided)
        effectiveUnitCostCentavos =
          line.unitCost > 0 ? toCentavos(line.unitCost) : prevAvgCostCentavos;
      }

      if (!isNonSalableReturn) {
        const nextMac = computeMovingWeightedAverage(
          balance.onHandQty,
          balance.totalValueCentavos,
          qty,
          effectiveUnitCostCentavos
        );
        balance.onHandQty = nextMac.newQty;
        balance.movingAvgCostCentavos = nextMac.newAvgCostCentavos;
        balance.totalValueCentavos = nextMac.newTotalValueCentavos;
        if (item.trackBatchExpiry || line.lotNumber) {
          balance.lots = addLotQuantity(balance.lots, line.lotNumber, line.expiryDate, qty);
        }
      }
    } else {
      // All 4 OUT types deduct at current Moving Weighted Average Cost
      effectiveUnitCostCentavos = prevAvgCostCentavos;
      const deductionValueCentavos = Math.round(qty * effectiveUnitCostCentavos);
      const nextQty = Math.max(0, Number((balance.onHandQty - qty).toFixed(4)));
      const nextValue =
        nextQty === 0
          ? 0
          : Math.max(0, balance.totalValueCentavos - deductionValueCentavos);

      balance.onHandQty = nextQty;
      balance.totalValueCentavos = nextValue;
      // Preserve last MAC if stock hits zero so next reference still knows cost, or keep weighted average
      balance.movingAvgCostCentavos =
        nextQty > 0 ? Math.round(nextValue / nextQty) : effectiveUnitCostCentavos;
      if (balance.lots.length > 0) {
        balance.lots = deductLotQuantity(balance.lots, line.lotNumber, qty);
      }
    }

    const lineCostCentavos = Math.round(qty * effectiveUnitCostCentavos);
    const commercialUnitPrice =
      line.unitPrice !== undefined && Number.isFinite(line.unitPrice)
        ? line.unitPrice
        : transaction.transactionType === 'sales' ||
            transaction.transactionType === 'customer_return'
          ? item.sellingPrice
          : fromCentavos(effectiveUnitCostCentavos);
    const lineCommercialCentavos = Math.round(qty * toCentavos(commercialUnitPrice));

    subtotalCostCentavos += lineCostCentavos;
    commercialSubtotalCentavos += lineCommercialCentavos;

    return {
      ...line,
      unitCost: fromCentavos(effectiveUnitCostCentavos),
      unitPrice: commercialUnitPrice,
      lineCostTotal: fromCentavos(lineCostCentavos),
      lineCommercialTotal: fromCentavos(lineCommercialCentavos),
      previousAvgCost: fromCentavos(prevAvgCostCentavos),
      resultingAvgCost: fromCentavos(balance.movingAvgCostCentavos),
      resultingOnHandQty: balance.onHandQty,
    };
  });

  const vatRate =
    transaction.vatRate !== undefined
      ? transaction.vatRate
      : transaction.transactionType === 'receive' ||
          transaction.transactionType === 'sales' ||
          transaction.transactionType === 'customer_return' ||
          transaction.transactionType === 'return_to_supplier'
        ? 0.12
        : 0;
  const vatCentavos = Math.round(commercialSubtotalCentavos * vatRate);
  const commercialTotalCentavos = commercialSubtotalCentavos + vatCentavos;

  const postedTransaction: InventoryTransaction = {
    ...transaction,
    lines: enrichedLines,
    subtotalCost: fromCentavos(subtotalCostCentavos),
    commercialSubtotal: fromCentavos(commercialSubtotalCentavos),
    vatRate,
    vatAmount: fromCentavos(vatCentavos),
    commercialTotal: fromCentavos(commercialTotalCentavos),
    status: 'posted',
    transferState:
      transaction.transactionType === 'transfer_out' ? 'in_transit' : transaction.transferState,
  };

  return {
    updatedItems: Array.from(itemMap.values()),
    postedTransaction,
  };
}

/**
 * Builds the Perpetual Stock Card (Bin Card) for a single SKU + Branch.
 * Running quantity, Moving Average Cost, and valuation are always computed chronologically
 * from oldest to newest, then returned newest-first on top by default (or oldest-first if requested).
 */
export function buildStockCardForSku(
  itemId: string,
  branchId: BranchId,
  transactions: InventoryTransaction[],
  sortOrder: 'newest_first' | 'oldest_first' = 'newest_first'
): InventoryStockCardRow[] {
  const relevant = transactions
    .filter((tx) => tx.status === 'posted' && tx.branchId === branchId)
    .sort((a, b) => {
      const dateCmp = a.transactionDate.localeCompare(b.transactionDate);
      if (dateCmp !== 0) return dateCmp;
      return String(a.createdAt || a.id).localeCompare(String(b.createdAt || b.id));
    });

  let runningQty = 0;
  let runningValueCentavos = 0;
  let runningAvgCostCentavos = 0;
  const rows: InventoryStockCardRow[] = [];

  for (const tx of relevant) {
    for (const line of tx.lines) {
      if (line.itemId !== itemId) continue;
      const isNonSalableReturn =
        tx.transactionType === 'customer_return' &&
        line.disposition &&
        line.disposition !== 'salable';
      const qtyIn = tx.direction === 'in' && !isNonSalableReturn ? line.quantity : 0;
      const qtyOut = tx.direction === 'out' ? line.quantity : 0;
      const unitCostCentavos = toCentavos(line.unitCost);

      if (qtyIn > 0) {
        const mac = computeMovingWeightedAverage(
          runningQty,
          runningValueCentavos,
          qtyIn,
          unitCostCentavos
        );
        runningQty = mac.newQty;
        runningValueCentavos = mac.newTotalValueCentavos;
        runningAvgCostCentavos = mac.newAvgCostCentavos;
      } else if (qtyOut > 0) {
        runningQty = Math.max(0, Number((runningQty - qtyOut).toFixed(4)));
        runningValueCentavos =
          runningQty === 0
            ? 0
            : Math.max(0, runningValueCentavos - Math.round(qtyOut * unitCostCentavos));
        runningAvgCostCentavos =
          runningQty > 0 ? Math.round(runningValueCentavos / runningQty) : unitCostCentavos;
      }

      rows.push({
        transactionId: tx.id,
        documentNumber: tx.documentNumber,
        transactionDate: tx.transactionDate,
        direction: tx.direction,
        transactionType: tx.transactionType,
        warehouseCode: tx.warehouseCode,
        counterpartyOrRef:
          tx.counterpartyName ||
          tx.counterpartyWarehouseCode ||
          tx.referenceDocumentNumber ||
          tx.reasonCode ||
          'Warehouse Internal',
        lotNumber: line.lotNumber,
        expiryDate: line.expiryDate,
        qtyIn,
        qtyOut,
        unitCost: line.unitCost,
        runningQty,
        runningAvgCost: fromCentavos(runningAvgCostCentavos),
        runningValue: fromCentavos(runningValueCentavos),
      });
    }
  }

  return sortOrder === 'newest_first' ? [...rows].reverse() : rows;
}

/**
 * Detects expiring & expired lot batches within 90 days across tracked SKUs (FEFO alerts).
 */
export function detectExpiryAlerts(
  items: InventoryItem[],
  branchFilter: BranchId | 'all' = 'all',
  asOfDateStr?: string
): ExpiryAlertItem[] {
  const today = asOfDateStr ? new Date(`${asOfDateStr}T00:00:00`) : new Date();
  const msPerDay = 86_400_000;
  const branches: BranchId[] = branchFilter === 'all' ? ['davao_main', 'gensan'] : [branchFilter];
  const alerts: ExpiryAlertItem[] = [];

  for (const item of items) {
    if (!item.isActive) continue;
    for (const branchId of branches) {
      const bal = getWarehouseBalance(item, branchId);
      for (const lot of bal.lots || []) {
        if (lot.qty <= 0 || !lot.expiryDate || lot.expiryDate === '2099-12-31') continue;
        const expDate = new Date(`${lot.expiryDate}T00:00:00`);
        if (Number.isNaN(expDate.getTime())) continue;
        const daysUntilExpiry = Math.ceil((expDate.getTime() - today.getTime()) / msPerDay);
        if (daysUntilExpiry <= 90) {
          const severity: ExpiryAlertItem['severity'] =
            daysUntilExpiry <= 0
              ? 'expired'
              : daysUntilExpiry <= 30
                ? 'critical_30'
                : daysUntilExpiry <= 60
                  ? 'warning_60'
                  : 'notice_90';
          alerts.push({
            itemId: item.id,
            sku: item.sku,
            name: item.name,
            branchId,
            warehouseCode: bal.warehouseCode,
            lotNumber: lot.lotNumber,
            expiryDate: lot.expiryDate,
            qty: lot.qty,
            daysUntilExpiry,
            severity,
            estimatedValue: fromCentavos(Math.round(lot.qty * bal.movingAvgCostCentavos)),
          });
        }
      }
    }
  }

  return alerts.sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry);
}

/**
 * Builds the Inventory Movement & Valuation Summary across all 4 IN and 4 OUT types.
 */
export function buildInventoryValuationSummary(
  items: InventoryItem[],
  transactions: InventoryTransaction[],
  branchFilter: BranchId | 'all' = 'all',
  startDate?: string,
  endDate?: string
): InventoryValuationRow[] {
  const branches: BranchId[] = branchFilter === 'all' ? ['davao_main', 'gensan'] : [branchFilter];
  const postedTxs = transactions.filter((tx) => tx.status === 'posted');
  const rows: InventoryValuationRow[] = [];

  for (const item of items) {
    for (const branchId of branches) {
      const bal = getWarehouseBalance(item, branchId);
      const counters = {
        receive: 0,
        customer_return: 0,
        adjustment_in: 0,
        transfer_in: 0,
        sales: 0,
        return_to_supplier: 0,
        adjustment_out: 0,
        transfer_out: 0,
      };
      let netAfterRange = 0;

      for (const tx of postedTxs) {
        if (tx.branchId !== branchId) continue;
        for (const line of tx.lines) {
          if (line.itemId !== item.id) continue;
          const isNonSalableReturn =
            tx.transactionType === 'customer_return' &&
            line.disposition &&
            line.disposition !== 'salable';
          if (isNonSalableReturn) continue;

          if (endDate && tx.transactionDate > endDate) {
            netAfterRange += tx.direction === 'in' ? line.quantity : -line.quantity;
            continue;
          }
          if (startDate && tx.transactionDate < startDate) {
            continue;
          }
          counters[tx.transactionType] += line.quantity;
        }
      }

      const endingQty = Math.max(0, Number((bal.onHandQty - netAfterRange).toFixed(4)));
      const totalIn =
        counters.receive + counters.customer_return + counters.adjustment_in + counters.transfer_in;
      const totalOut =
        counters.sales +
        counters.return_to_supplier +
        counters.adjustment_out +
        counters.transfer_out;
      const beginningQty = Math.max(0, Number((endingQty - totalIn + totalOut).toFixed(4)));
      const movingAvgCost = fromCentavos(bal.movingAvgCostCentavos);
      const endingValue = fromCentavos(Math.round(endingQty * bal.movingAvgCostCentavos));

      rows.push({
        itemId: item.id,
        sku: item.sku,
        name: item.name,
        category: item.category,
        uom: item.uom,
        branchId,
        warehouseCode: bal.warehouseCode,
        beginningQty,
        receiveQty: counters.receive,
        customerReturnQty: counters.customer_return,
        adjustmentInQty: counters.adjustment_in,
        transferInQty: counters.transfer_in,
        salesQty: counters.sales,
        returnToSupplierQty: counters.return_to_supplier,
        adjustmentOutQty: counters.adjustment_out,
        transferOutQty: counters.transfer_out,
        endingQty,
        movingAvgCost,
        endingValue,
      });
    }
  }

  return rows;
}

/**
 * Starter Philippine Distribution SKU Catalog (explicitly triggered by user action only).
 */
export function buildStarterDistributionCatalog(): InventoryItem[] {
  const now = new Date().toISOString();
  const makeDate = (daysAhead: number) => {
    const d = new Date(Date.now() + daysAhead * 86_400_000);
    return d.toISOString().split('T')[0];
  };

  return [
    {
      id: 'inv_pcmc_001',
      sku: 'PCMC-WHEY-5LB',
      barcode: '4806512000011',
      name: 'Prime Whey Protein Isolate 5lb (Chocolate)',
      category: 'Fitness & Supplements',
      uom: 'tub',
      reorderPoint: 20,
      safetyStock: 10,
      sellingPrice: 3450,
      standardCost: 2350,
      trackBatchExpiry: true,
      isActive: true,
      defaultSupplierId: 'sup_prime_nutri',
      defaultSupplierName: 'Prime Nutrition Philippines Inc.',
      balances: {
        davao_main: {
          warehouseCode: 'WH-DVO-01',
          branchId: 'davao_main',
          onHandQty: 60,
          reservedQty: 0,
          movingAvgCostCentavos: 235000,
          totalValueCentavos: 14100000,
          lots: [
            { lotNumber: 'LOT-26A1', expiryDate: makeDate(42), qty: 18 },
            { lotNumber: 'LOT-26B4', expiryDate: makeDate(220), qty: 42 },
          ],
        },
        gensan: {
          warehouseCode: 'WH-GES-02',
          branchId: 'gensan',
          onHandQty: 24,
          reservedQty: 0,
          movingAvgCostCentavos: 235000,
          totalValueCentavos: 5640000,
          lots: [{ lotNumber: 'LOT-26B4', expiryDate: makeDate(220), qty: 24 }],
        },
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'inv_pcmc_002',
      sku: 'PCMC-VITC-100',
      barcode: '4806512000028',
      name: 'Ascorbic Acid + Zinc 500mg Box of 100',
      category: 'Personal Care & Wellness',
      uom: 'box',
      reorderPoint: 40,
      safetyStock: 20,
      sellingPrice: 680,
      standardCost: 420,
      trackBatchExpiry: true,
      isActive: true,
      defaultSupplierId: 'sup_splash_dist',
      defaultSupplierName: 'Splash Wellness Distribution Corp.',
      balances: {
        davao_main: {
          warehouseCode: 'WH-DVO-01',
          branchId: 'davao_main',
          onHandQty: 120,
          reservedQty: 0,
          movingAvgCostCentavos: 42000,
          totalValueCentavos: 5040000,
          lots: [
            { lotNumber: 'VC-2026-09', expiryDate: makeDate(24), qty: 25 },
            { lotNumber: 'VC-2026-11', expiryDate: makeDate(310), qty: 95 },
          ],
        },
        gensan: {
          warehouseCode: 'WH-GES-02',
          branchId: 'gensan',
          onHandQty: 35,
          reservedQty: 0,
          movingAvgCostCentavos: 42000,
          totalValueCentavos: 1470000,
          lots: [{ lotNumber: 'VC-2026-11', expiryDate: makeDate(310), qty: 35 }],
        },
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'inv_pcmc_003',
      sku: 'PCMC-LOTION-500',
      barcode: '4806512000035',
      name: 'Niacinamide Whitening Body Lotion 500ml Case (12s)',
      category: 'Personal Care & Cosmetics',
      uom: 'case',
      reorderPoint: 15,
      safetyStock: 8,
      sellingPrice: 2880,
      standardCost: 1920,
      trackBatchExpiry: true,
      isActive: true,
      defaultSupplierId: 'sup_splash_dist',
      defaultSupplierName: 'Splash Wellness Distribution Corp.',
      balances: {
        davao_main: {
          warehouseCode: 'WH-DVO-01',
          branchId: 'davao_main',
          onHandQty: 45,
          reservedQty: 0,
          movingAvgCostCentavos: 192000,
          totalValueCentavos: 8640000,
          lots: [{ lotNumber: 'NL-2608', expiryDate: makeDate(260), qty: 45 }],
        },
        gensan: {
          warehouseCode: 'WH-GES-02',
          branchId: 'gensan',
          onHandQty: 12,
          reservedQty: 0,
          movingAvgCostCentavos: 192000,
          totalValueCentavos: 2304000,
          lots: [{ lotNumber: 'NL-2608', expiryDate: makeDate(260), qty: 12 }],
        },
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'inv_pcmc_004',
      sku: 'PCMC-SHAKER-700',
      barcode: '4806512000042',
      name: 'BPA-Free Stainless Gym Shaker Bottle 700ml',
      category: 'Accessories & Merch',
      uom: 'pcs',
      reorderPoint: 50,
      safetyStock: 25,
      sellingPrice: 395,
      standardCost: 215,
      trackBatchExpiry: false,
      isActive: true,
      defaultSupplierId: 'sup_mindanao_pack',
      defaultSupplierName: 'Mindanao Merchandising & Packaging Co.',
      balances: {
        davao_main: {
          warehouseCode: 'WH-DVO-01',
          branchId: 'davao_main',
          onHandQty: 180,
          reservedQty: 0,
          movingAvgCostCentavos: 21500,
          totalValueCentavos: 3870000,
          lots: [],
        },
        gensan: {
          warehouseCode: 'WH-GES-02',
          branchId: 'gensan',
          onHandQty: 65,
          reservedQty: 0,
          movingAvgCostCentavos: 21500,
          totalValueCentavos: 1397500,
          lots: [],
        },
      },
      createdAt: now,
      updatedAt: now,
    },
  ];
}
