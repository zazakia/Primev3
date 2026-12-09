/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BranchId } from './branchesAndRoles';

export type InventoryDirection = 'in' | 'out';

export type InventoryInType =
  | 'receive'
  | 'customer_return'
  | 'adjustment_in'
  | 'transfer_in';

export type InventoryOutType =
  | 'sales'
  | 'return_to_supplier'
  | 'adjustment_out'
  | 'transfer_out';

export type InventoryTransactionType = InventoryInType | InventoryOutType;

export type InventoryTransactionStatus = 'draft' | 'posted' | 'reversed';

export type StockDisposition = 'salable' | 'damaged' | 'expired' | 'quarantine';

export interface InventoryLotBalance {
  lotNumber: string;
  expiryDate: string; // YYYY-MM-DD
  qty: number;
}

export interface WarehouseStockBalance {
  warehouseCode: string; // WH-DVO-01 or WH-GES-02
  branchId: BranchId;
  onHandQty: number;
  reservedQty: number;
  movingAvgCostCentavos: number; // Integer centavos for precision
  totalValueCentavos: number;
  lots: InventoryLotBalance[];
}

export interface InventoryItem {
  id: string;
  sku: string;
  barcode?: string; // Optional EAN-13, UPC-A, EAN-8, or Code-128 barcode
  name: string;
  category: string;
  uom: string;
  reorderPoint: number;
  safetyStock: number;
  sellingPrice: number; // Default commercial selling price (PHP)
  standardCost: number; // Reference/initial unit cost (PHP)
  trackBatchExpiry: boolean;
  isActive: boolean;
  defaultSupplierId?: string;
  defaultSupplierName?: string;
  balances: Record<BranchId, WarehouseStockBalance>;
  createdAt?: string;
  updatedAt?: string;
}

export interface InventoryTransactionLine {
  id: string;
  itemId: string;
  sku: string;
  description: string;
  uom: string;
  quantity: number;
  unitCost: number; // PHP (receipt cost for Receive, MAC for Out, return cost for SRR/TR-IN)
  unitPrice?: number; // Optional selling / supplier credit price (for Sales / Customer Return / RTS)
  lineCostTotal: number; // quantity * unitCost
  lineCommercialTotal?: number; // quantity * unitPrice (used for VAT/AR/AP)
  lotNumber?: string;
  expiryDate?: string; // YYYY-MM-DD
  disposition?: StockDisposition;
  previousAvgCost?: number;
  resultingAvgCost?: number;
  resultingOnHandQty?: number;
}

export interface InventoryTransaction {
  id: string;
  documentNumber: string; // RR-..., SRR-..., ADJIN-..., TRIN-..., DR-..., RTS-..., ADJOUT-..., TROUT-...
  direction: InventoryDirection;
  transactionType: InventoryTransactionType;
  transactionDate: string; // YYYY-MM-DD
  branchId: BranchId;
  warehouseCode: string;
  counterpartyBranchId?: BranchId; // For transfer_out / transfer_in
  counterpartyWarehouseCode?: string;
  counterpartyId?: string; // Supplier ID or Customer ID
  counterpartyName?: string;
  referenceDocumentId?: string; // Linked SalesOrder ID, TransferOut ID, or AP Bill ID
  referenceDocumentNumber?: string; // SO #, PO #, Supplier Invoice #, or Transfer Out #
  reasonCode?: string; // Mandatory for adjustment_in / adjustment_out / returns
  vatInclusive?: boolean;
  vatRate?: number; // e.g., 0.12
  vatAmount?: number;
  subtotalCost: number; // Total inventory valuation impact (PHP)
  commercialSubtotal?: number; // Total selling / supplier billing amount ex-VAT
  commercialTotal?: number; // Gross amount incl. VAT
  lines: InventoryTransactionLine[];
  status: InventoryTransactionStatus;
  transferState?: 'in_transit' | 'received'; // Only for transfer_out
  linkedTransferInId?: string;
  linkedApBillId?: string;
  linkedJournalEntryId?: string;
  reversedByTransactionId?: string;
  notes?: string;
  encodedBy: string;
  encodedByUid?: string;
  approvedBy?: string;
  approvedAt?: string;
  printCount: number;
  lastPrintedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface InventoryStockCardRow {
  transactionId: string;
  documentNumber: string;
  transactionDate: string;
  direction: InventoryDirection;
  transactionType: InventoryTransactionType;
  warehouseCode: string;
  counterpartyOrRef: string;
  lotNumber?: string;
  expiryDate?: string;
  qtyIn: number;
  qtyOut: number;
  unitCost: number;
  runningQty: number;
  runningAvgCost: number;
  runningValue: number;
}

export interface ExpiryAlertItem {
  itemId: string;
  sku: string;
  name: string;
  branchId: BranchId;
  warehouseCode: string;
  lotNumber: string;
  expiryDate: string;
  qty: number;
  daysUntilExpiry: number;
  severity: 'expired' | 'critical_30' | 'warning_60' | 'notice_90';
  estimatedValue: number;
}

export interface InventoryValuationRow {
  itemId: string;
  sku: string;
  name: string;
  category: string;
  uom: string;
  branchId: BranchId;
  warehouseCode: string;
  beginningQty: number;
  receiveQty: number;
  customerReturnQty: number;
  adjustmentInQty: number;
  transferInQty: number;
  salesQty: number;
  returnToSupplierQty: number;
  adjustmentOutQty: number;
  transferOutQty: number;
  endingQty: number;
  movingAvgCost: number;
  endingValue: number;
}

export interface InventoryTransactionTypeMeta {
  type: InventoryTransactionType;
  direction: InventoryDirection;
  label: string;
  shortLabel: string;
  documentTitle: string;
  prefix: string;
  description: string;
  requiresCounterparty: 'supplier' | 'customer' | 'warehouse' | 'none';
  requiresReasonCode: boolean;
}

export const INVENTORY_TRANSACTION_META: Record<
  InventoryTransactionType,
  InventoryTransactionTypeMeta
> = {
  receive: {
    type: 'receive',
    direction: 'in',
    label: 'Receive (Supplier)',
    shortLabel: 'Receive',
    documentTitle: 'RECEIVING REPORT (GOODS RECEIPT)',
    prefix: 'RR',
    description: 'Receive merchandise from supplier; recalculates Moving Weighted Average cost and optionally drafts an AP Bill.',
    requiresCounterparty: 'supplier',
    requiresReasonCode: false,
  },
  customer_return: {
    type: 'customer_return',
    direction: 'in',
    label: 'Customer Return',
    shortLabel: 'Cust. Return',
    documentTitle: 'SALES RETURN RECEIPT (CUSTOMER RETURN)',
    prefix: 'SRR',
    description: 'Record returned merchandise from customer; restores salable stock, reverses COGS, and credits Customer AR.',
    requiresCounterparty: 'customer',
    requiresReasonCode: true,
  },
  adjustment_in: {
    type: 'adjustment_in',
    direction: 'in',
    label: 'Adjustment In',
    shortLabel: 'Adj. In',
    documentTitle: 'INVENTORY ADJUSTMENT SLIP (STOCK IN)',
    prefix: 'ADJIN',
    description: 'Positive stock adjustment for physical count overages, found units, or opening warehouse balances.',
    requiresCounterparty: 'none',
    requiresReasonCode: true,
  },
  transfer_in: {
    type: 'transfer_in',
    direction: 'in',
    label: 'Transfer In',
    shortLabel: 'Transfer In',
    documentTitle: 'INTER-BRANCH STOCK TRANSFER RECEIPT',
    prefix: 'TRIN',
    description: 'Receive stock dispatched from another branch warehouse, clearing Goods-in-Transit at exact transfer cost.',
    requiresCounterparty: 'warehouse',
    requiresReasonCode: false,
  },
  sales: {
    type: 'sales',
    direction: 'out',
    label: 'Sales Issuance',
    shortLabel: 'Sales Out',
    documentTitle: 'DELIVERY RECEIPT / SALES ISSUANCE SLIP',
    prefix: 'DR',
    description: 'Release merchandise to customers against Sales Orders; deducts stock at Moving Weighted Average and posts COGS.',
    requiresCounterparty: 'customer',
    requiresReasonCode: false,
  },
  return_to_supplier: {
    type: 'return_to_supplier',
    direction: 'out',
    label: 'Return to Supplier',
    shortLabel: 'Return Supplier',
    documentTitle: 'PURCHASE RETURN / SUPPLIER DEBIT SLIP',
    prefix: 'RTS',
    description: 'Return defective, expired, or excess stock to supplier; deducts warehouse stock and issues AP Debit Memo.',
    requiresCounterparty: 'supplier',
    requiresReasonCode: true,
  },
  adjustment_out: {
    type: 'adjustment_out',
    direction: 'out',
    label: 'Adjustment Out',
    shortLabel: 'Adj. Out',
    documentTitle: 'INVENTORY ADJUSTMENT SLIP (STOCK OUT)',
    prefix: 'ADJOUT',
    description: 'Negative stock adjustment for spoilage, expired write-off, breakage, or physical count shortages.',
    requiresCounterparty: 'none',
    requiresReasonCode: true,
  },
  transfer_out: {
    type: 'transfer_out',
    direction: 'out',
    label: 'Transfer Out',
    shortLabel: 'Transfer Out',
    documentTitle: 'INTER-BRANCH STOCK TRANSFER DISPATCH',
    prefix: 'TROUT',
    description: 'Dispatch stock to another Prime Choice branch warehouse; moves value to Goods-in-Transit until received.',
    requiresCounterparty: 'warehouse',
    requiresReasonCode: false,
  },
};

export const INVENTORY_IN_TYPES: InventoryInType[] = [
  'receive',
  'customer_return',
  'adjustment_in',
  'transfer_in',
];

export const INVENTORY_OUT_TYPES: InventoryOutType[] = [
  'sales',
  'return_to_supplier',
  'adjustment_out',
  'transfer_out',
];

export const ADJUSTMENT_REASON_CODES = [
  'Physical Count Variance',
  'Opening Inventory Balance',
  'Damaged / Broken in Warehouse',
  'Expired / Spoilage Write-Off',
  'Quality Quarantine / Defect',
  'Customer Order Return (Salable)',
  'Customer Order Return (Damaged)',
  'Supplier Short / Defective Return',
  'Sampling / Marketing Allocation',
] as const;
