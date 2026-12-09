/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  DEFAULT_WORKSPACE_ID,
  isBootstrapAdminUser,
  sanitizeFirestoreId,
  stripUndefinedDeep,
} from './firestoreErpService';
import { BRANCHES, BranchId } from '../types/branchesAndRoles';
import {
  InventoryItem,
  InventoryTransaction,
} from '../types/inventory';
import {
  AccountingPeriod,
  ApBill,
  ApPaymentVoucher,
  ChartOfAccount,
  JournalEntry,
  SupplierRecord,
} from '../types/accounting';

export interface InventoryAccountingSnapshot {
  inventoryItems: InventoryItem[];
  inventoryTransactions: InventoryTransaction[];
  chartOfAccounts: ChartOfAccount[];
  journalEntries: JournalEntry[];
  suppliers: SupplierRecord[];
  apBills: ApBill[];
  apPayments: ApPaymentVoucher[];
  accountingPeriods: AccountingPeriod[];
}

function currentUid(user?: User | null): string {
  const uid = user?.uid || auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required to write to Firestore.');
  }
  return uid;
}

function wsDoc(colName: string, docId: string) {
  return doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, colName, docId);
}

function wsCol(colName: string) {
  return collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, colName);
}

function serializeTimestampValue(val: unknown): unknown {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  return val;
}

function serializeDoc<T extends Record<string, any>>(
  id: string,
  data: Record<string, any>
): T {
  const out: Record<string, any> = { ...data, id };
  delete out.workspaceId;
  delete out.ownerUid;
  if ('createdAt' in out) out.createdAt = serializeTimestampValue(out.createdAt);
  if ('updatedAt' in out) out.updatedAt = serializeTimestampValue(out.updatedAt);
  return out as T;
}

function cleanStr(val: unknown, fallback: string, maxLen: number): string {
  const s = typeof val === 'string' ? val.trim() : val == null ? '' : String(val).trim();
  return (s.length > 0 ? s : fallback).slice(0, maxLen);
}

function cleanOptStr(val: unknown, maxLen: number): string | undefined {
  if (val === undefined || val === null) return undefined;
  const s = typeof val === 'string' ? val.trim() : String(val).trim();
  return s.length > 0 ? s.slice(0, maxLen) : undefined;
}

function cleanNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function cleanBranch(val: unknown): BranchId {
  return val === 'gensan' ? 'gensan' : 'davao_main';
}

/**
 * Real-time subscription for all 8 Inventory & Accounting Firestore collections.
 */
export function subscribeInventoryAccountingData(
  user: User,
  onUpdate: (partial: Partial<InventoryAccountingSnapshot>) => void,
  onError: (error: Error) => void
): Unsubscribe {
  const isAdmin = isBootstrapAdminUser(user);

  const makeQuery = (colName: string, maxDocs?: number) => {
    const baseCol = wsCol(colName);
    if (isAdmin) {
      return maxDocs ? query(baseCol, limit(maxDocs)) : baseCol;
    }
    return maxDocs
      ? query(baseCol, where('ownerUid', '==', user.uid), limit(maxDocs))
      : query(baseCol, where('ownerUid', '==', user.uid));
  };

  const subscribeCol = <K extends keyof InventoryAccountingSnapshot>(
    colName: string,
    stateKey: K,
    sortFn?: (a: any, b: any) => number,
    maxDocs?: number
  ) => {
    const colPath = `workspaces/${DEFAULT_WORKSPACE_ID}/${colName}`;
    return onSnapshot(
      makeQuery(colName, maxDocs),
      (snapshot) => {
        const items = snapshot.docs.map((d) => serializeDoc(d.id, d.data()));
        if (sortFn) items.sort(sortFn);
        onUpdate({ [stateKey]: items } as Partial<InventoryAccountingSnapshot>);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, colPath);
        } catch (wrapped) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );
  };

  const unsubscribers: Unsubscribe[] = [
    subscribeCol('inventoryItems', 'inventoryItems', (a, b) =>
      String(a.sku || '').localeCompare(String(b.sku || ''))
    ),
    subscribeCol(
      'inventoryTransactions',
      'inventoryTransactions',
      (a, b) =>
        String(b.transactionDate || '').localeCompare(String(a.transactionDate || '')) ||
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      500
    ),
    subscribeCol('chartOfAccounts', 'chartOfAccounts', (a, b) =>
      String(a.code || '').localeCompare(String(b.code || ''))
    ),
    subscribeCol(
      'journalEntries',
      'journalEntries',
      (a, b) =>
        String(b.entryDate || '').localeCompare(String(a.entryDate || '')) ||
        String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      500
    ),
    subscribeCol('suppliers', 'suppliers', (a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''))
    ),
    subscribeCol('apBills', 'apBills', (a, b) =>
      String(b.billDate || '').localeCompare(String(a.billDate || ''))
    ),
    subscribeCol('apPayments', 'apPayments', (a, b) =>
      String(b.paymentDate || '').localeCompare(String(a.paymentDate || ''))
    ),
    subscribeCol('accountingPeriods', 'accountingPeriods', (a, b) =>
      String(b.periodKey || '').localeCompare(String(a.periodKey || ''))
    ),
  ];

  return () => {
    for (const unsub of unsubscribers) unsub();
  };
}

// --- NORMALIZERS (STRICTLY MATCHING firestore.rules KEY ALLOWLISTS) ---

export function normalizeInventoryItemPayload(item: InventoryItem, docId: string) {
  return stripUndefinedDeep({
    id: docId,
    sku: cleanStr(item.sku, `SKU-${docId}`, 64),
    barcode: cleanOptStr(item.barcode, 64),
    name: cleanStr(item.name, 'Merchandise Item', 200),
    category: cleanStr(item.category, 'General Merchandise', 120),
    uom: cleanStr(item.uom, 'pcs', 32),
    reorderPoint: cleanNum(item.reorderPoint, 0),
    safetyStock: cleanNum(item.safetyStock, 0),
    sellingPrice: cleanNum(item.sellingPrice, 0),
    standardCost: cleanNum(item.standardCost, 0),
    trackBatchExpiry: Boolean(item.trackBatchExpiry),
    isActive: item.isActive !== false,
    defaultSupplierId: cleanOptStr(item.defaultSupplierId, 128),
    defaultSupplierName: cleanOptStr(item.defaultSupplierName, 200),
    balances: item.balances,
  });
}

export function normalizeInventoryTransactionPayload(
  tx: InventoryTransaction,
  docId: string
) {
  const branchId = cleanBranch(tx.branchId);
  return stripUndefinedDeep({
    id: docId,
    documentNumber: cleanStr(tx.documentNumber, docId, 64),
    direction: tx.direction === 'out' ? 'out' : 'in',
    transactionType: tx.transactionType,
    transactionDate: cleanStr(tx.transactionDate, new Date().toISOString().split('T')[0], 20),
    branchId,
    warehouseCode: cleanStr(tx.warehouseCode, BRANCHES[branchId].warehouseCode, 32),
    counterpartyBranchId:
      tx.counterpartyBranchId === 'davao_main' || tx.counterpartyBranchId === 'gensan'
        ? tx.counterpartyBranchId
        : undefined,
    counterpartyWarehouseCode: cleanOptStr(tx.counterpartyWarehouseCode, 32),
    counterpartyId: cleanOptStr(tx.counterpartyId, 128),
    counterpartyName: cleanOptStr(tx.counterpartyName, 200),
    referenceDocumentId: cleanOptStr(tx.referenceDocumentId, 128),
    referenceDocumentNumber: cleanOptStr(tx.referenceDocumentNumber, 128),
    reasonCode: cleanOptStr(tx.reasonCode, 160),
    vatInclusive: typeof tx.vatInclusive === 'boolean' ? tx.vatInclusive : undefined,
    vatRate: typeof tx.vatRate === 'number' ? tx.vatRate : undefined,
    vatAmount: typeof tx.vatAmount === 'number' ? cleanNum(tx.vatAmount, 0) : undefined,
    subtotalCost: cleanNum(tx.subtotalCost, 0),
    commercialSubtotal:
      typeof tx.commercialSubtotal === 'number' ? cleanNum(tx.commercialSubtotal, 0) : undefined,
    commercialTotal:
      typeof tx.commercialTotal === 'number' ? cleanNum(tx.commercialTotal, 0) : undefined,
    lines: Array.isArray(tx.lines) ? tx.lines.slice(0, 100) : [],
    status: tx.status === 'draft' || tx.status === 'reversed' ? tx.status : 'posted',
    transferState:
      tx.transferState === 'in_transit' || tx.transferState === 'received'
        ? tx.transferState
        : undefined,
    linkedTransferInId: cleanOptStr(tx.linkedTransferInId, 128),
    linkedApBillId: cleanOptStr(tx.linkedApBillId, 128),
    linkedJournalEntryId: cleanOptStr(tx.linkedJournalEntryId, 128),
    reversedByTransactionId: cleanOptStr(tx.reversedByTransactionId, 128),
    notes: cleanOptStr(tx.notes, 1000),
    encodedBy: cleanStr(tx.encodedBy, 'Staff Member', 160),
    encodedByUid: cleanOptStr(tx.encodedByUid, 128),
    approvedBy: cleanOptStr(tx.approvedBy, 160),
    approvedAt: cleanOptStr(tx.approvedAt, 64),
    printCount: cleanNum(tx.printCount, 0),
    lastPrintedAt: cleanOptStr(tx.lastPrintedAt, 64),
  });
}

export function normalizeChartOfAccountPayload(acc: ChartOfAccount, docId: string) {
  return stripUndefinedDeep({
    id: docId,
    code: cleanStr(acc.code, '9999', 20),
    name: cleanStr(acc.name, 'General Account', 160),
    category: acc.category,
    normalBalance: acc.normalBalance === 'credit' ? 'credit' : 'debit',
    subCategory: cleanStr(acc.subCategory, 'General', 100),
    isControlAccount: Boolean(acc.isControlAccount),
    isSystemProtected: Boolean(acc.isSystemProtected),
    isActive: acc.isActive !== false,
    description: cleanOptStr(acc.description, 400),
  });
}

export function normalizeJournalEntryPayload(je: JournalEntry, docId: string) {
  const entryDate = cleanStr(je.entryDate, new Date().toISOString().split('T')[0], 20);
  return stripUndefinedDeep({
    id: docId,
    entryNumber: cleanStr(je.entryNumber, docId, 64),
    entryDate,
    periodKey: cleanStr(je.periodKey, entryDate.slice(0, 7), 10),
    branchId: cleanBranch(je.branchId),
    sourceModule: je.sourceModule,
    sourceDocumentId: cleanOptStr(je.sourceDocumentId, 128),
    sourceDocumentNumber: cleanOptStr(je.sourceDocumentNumber, 128),
    memo: cleanStr(je.memo, 'General Ledger Journal Entry', 500),
    lines: Array.isArray(je.lines) ? je.lines.slice(0, 30) : [],
    totalDebitCentavos: Math.round(cleanNum(je.totalDebitCentavos, 0)),
    totalCreditCentavos: Math.round(cleanNum(je.totalCreditCentavos, 0)),
    status: je.status === 'reversed' ? 'reversed' : 'posted',
    reversesEntryId: cleanOptStr(je.reversesEntryId, 128),
    reversedByEntryId: cleanOptStr(je.reversedByEntryId, 128),
    createdBy: cleanStr(je.createdBy, 'Accountant', 160),
    createdByUid: cleanOptStr(je.createdByUid, 128),
    approvedBy: cleanOptStr(je.approvedBy, 160),
    printCount: typeof je.printCount === 'number' ? cleanNum(je.printCount, 0) : 0,
  });
}

export function normalizeSupplierPayload(sup: SupplierRecord, docId: string) {
  return stripUndefinedDeep({
    id: docId,
    code: cleanStr(sup.code, `SUP-${docId.slice(-4)}`, 32),
    name: cleanStr(sup.name, 'Commercial Supplier', 200),
    tin: cleanOptStr(sup.tin, 40),
    vatRegistered: Boolean(sup.vatRegistered),
    defaultEwtRate: Math.min(0.2, cleanNum(sup.defaultEwtRate, 0)),
    paymentTerms: cleanStr(sup.paymentTerms, '30 Days Net', 80),
    paymentDays: cleanNum(sup.paymentDays, 30),
    contactPerson: cleanOptStr(sup.contactPerson, 120),
    email: cleanOptStr(sup.email, 254),
    phone: cleanOptStr(sup.phone, 40),
    address: cleanOptStr(sup.address, 400),
    isActive: sup.isActive !== false,
  });
}

export function normalizeApBillPayload(bill: ApBill, docId: string) {
  return stripUndefinedDeep({
    id: docId,
    billNumber: cleanStr(bill.billNumber, docId, 64),
    supplierInvoiceNumber: cleanStr(bill.supplierInvoiceNumber, 'SI-PENDING', 64),
    supplierId: cleanStr(bill.supplierId, 'sup_general', 128),
    supplierName: cleanStr(bill.supplierName, 'Supplier', 200),
    branchId: cleanBranch(bill.branchId),
    billDate: cleanStr(bill.billDate, new Date().toISOString().split('T')[0], 20),
    dueDate: cleanStr(bill.dueDate, new Date().toISOString().split('T')[0], 20),
    linkedReceiveTransactionId: cleanOptStr(bill.linkedReceiveTransactionId, 128),
    linkedReceiveDocNumber: cleanOptStr(bill.linkedReceiveDocNumber, 64),
    lines: Array.isArray(bill.lines) ? bill.lines.slice(0, 50) : [],
    subtotal: cleanNum(bill.subtotal, 0),
    vatRate: cleanNum(bill.vatRate, 0),
    vatAmount: cleanNum(bill.vatAmount, 0),
    ewtRate: cleanNum(bill.ewtRate, 0),
    ewtAmount: cleanNum(bill.ewtAmount, 0),
    grossAmount: cleanNum(bill.grossAmount, 0),
    netPayableAmount: cleanNum(bill.netPayableAmount, 0),
    debitMemoAmount: cleanNum(bill.debitMemoAmount, 0),
    paidAmount: cleanNum(bill.paidAmount, 0),
    balanceDue: cleanNum(bill.balanceDue, 0),
    status:
      bill.status === 'partial' || bill.status === 'paid' || bill.status === 'voided'
        ? bill.status
        : 'open',
    linkedJournalEntryId: cleanOptStr(bill.linkedJournalEntryId, 128),
    notes: cleanOptStr(bill.notes, 1000),
    encodedBy: cleanStr(bill.encodedBy, 'AP Clerk', 160),
  });
}

export function normalizeApPaymentPayload(voucher: ApPaymentVoucher, docId: string) {
  return stripUndefinedDeep({
    id: docId,
    voucherNumber: cleanStr(voucher.voucherNumber, docId, 64),
    paymentDate: cleanStr(voucher.paymentDate, new Date().toISOString().split('T')[0], 20),
    branchId: cleanBranch(voucher.branchId),
    supplierId: cleanStr(voucher.supplierId, 'sup_general', 128),
    supplierName: cleanStr(voucher.supplierName, 'Supplier', 200),
    paymentMethod:
      voucher.paymentMethod === 'cash' || voucher.paymentMethod === 'bank_transfer'
        ? voucher.paymentMethod
        : 'check',
    bankName: cleanOptStr(voucher.bankName, 160),
    checkNumber: cleanOptStr(voucher.checkNumber, 64),
    allocations: Array.isArray(voucher.allocations) ? voucher.allocations.slice(0, 30) : [],
    grossSettledAmount: Math.max(0.01, cleanNum(voucher.grossSettledAmount, 0.01)),
    ewtWithheldAmount: cleanNum(voucher.ewtWithheldAmount, 0),
    netDisbursementAmount: cleanNum(voucher.netDisbursementAmount, 0),
    requiresFourEyesApproval: Boolean(voucher.requiresFourEyesApproval),
    status:
      voucher.status === 'approved' ||
      voucher.status === 'posted' ||
      voucher.status === 'reversed'
        ? voucher.status
        : 'pending_approval',
    encodedBy: cleanStr(voucher.encodedBy, 'AP Clerk', 160),
    encodedByUid: cleanOptStr(voucher.encodedByUid, 128),
    firstApprover: cleanOptStr(voucher.firstApprover, 160),
    firstApprovedAt: cleanOptStr(voucher.firstApprovedAt, 64),
    secondApprover: cleanOptStr(voucher.secondApprover, 160),
    secondApprovedAt: cleanOptStr(voucher.secondApprovedAt, 64),
    linkedJournalEntryId: cleanOptStr(voucher.linkedJournalEntryId, 128),
    notes: cleanOptStr(voucher.notes, 1000),
    printCount: cleanNum(voucher.printCount, 0),
  });
}

export function normalizeAccountingPeriodPayload(period: AccountingPeriod, docId: string) {
  return stripUndefinedDeep({
    id: docId,
    periodKey: cleanStr(period.periodKey, '2026-01', 10),
    label: cleanStr(period.label, period.periodKey, 64),
    status:
      period.status === 'soft_closed' || period.status === 'locked' ? period.status : 'open',
    closedBy: cleanOptStr(period.closedBy, 160),
    closedAt: cleanOptStr(period.closedAt, 64),
    lockedBy: cleanOptStr(period.lockedBy, 160),
    lockedAt: cleanOptStr(period.lockedAt, 64),
    notes: cleanOptStr(period.notes, 500),
  });
}

// --- CRUD & ATOMIC WRITE OPERATIONS ---

export async function upsertInventoryItemInFirestore(
  user: User,
  item: InventoryItem,
  isUpdate: boolean
): Promise<InventoryItem> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(item.id, 'inv');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/inventoryItems/${docId}`;
  const normalized = normalizeInventoryItemPayload(item, docId);

  try {
    if (isUpdate) {
      const updatePayload = stripUndefinedDeep({ ...normalized });
      delete (updatePayload as any).id;
      await updateDoc(wsDoc('inventoryItems', docId), {
        ...updatePayload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(wsDoc('inventoryItems', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...item, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

/**
 * Atomically posts an Inventory IN/OUT Transaction + Updated SKU Moving Avg Balances
 * + Automated Double-Entry Journal Entry (+ optional Transfer Out receipt link & AP Bill).
 */
export async function postInventoryTransactionWithGlInFirestore(
  user: User,
  params: {
    transaction: InventoryTransaction;
    affectedItems: InventoryItem[];
    journalEntry: JournalEntry | null;
    sourceTransferOutId?: string;
    autoApBill?: ApBill | null;
    autoApBillJournalEntry?: JournalEntry | null;
  }
): Promise<{
  transaction: InventoryTransaction;
  journalEntry: JournalEntry | null;
  apBill: ApBill | null;
}> {
  const uid = currentUid(user);
  const txDocId = sanitizeFirestoreId(params.transaction.id, 'invtx');
  const jeDocId = params.journalEntry ? sanitizeFirestoreId(params.journalEntry.id, 'je') : undefined;
  const billDocId = params.autoApBill ? sanitizeFirestoreId(params.autoApBill.id, 'apb') : undefined;
  const billJeDocId = params.autoApBillJournalEntry
    ? sanitizeFirestoreId(params.autoApBillJournalEntry.id, 'je')
    : undefined;

  const finalTx: InventoryTransaction = {
    ...params.transaction,
    id: txDocId,
    linkedJournalEntryId: jeDocId,
    linkedApBillId: billDocId,
  };

  const finalJe: JournalEntry | null = params.journalEntry
    ? {
        ...params.journalEntry,
        id: jeDocId!,
        sourceDocumentId: txDocId,
      }
    : null;

  const finalBill: ApBill | null = params.autoApBill
    ? {
        ...params.autoApBill,
        id: billDocId!,
        linkedReceiveTransactionId: txDocId,
        linkedJournalEntryId: billJeDocId || jeDocId,
      }
    : null;

  const finalBillJe: JournalEntry | null = params.autoApBillJournalEntry
    ? {
        ...params.autoApBillJournalEntry,
        id: billJeDocId!,
        sourceDocumentId: billDocId,
      }
    : null;

  const batch = writeBatch(db);

  // 1. Write Inventory Transaction
  batch.set(wsDoc('inventoryTransactions', txDocId), {
    ...normalizeInventoryTransactionPayload(finalTx, txDocId),
    workspaceId: DEFAULT_WORKSPACE_ID,
    ownerUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 2. Update affected SKU warehouse balances
  for (const item of params.affectedItems) {
    const itemId = sanitizeFirestoreId(item.id, 'inv');
    batch.update(wsDoc('inventoryItems', itemId), {
      balances: stripUndefinedDeep(item.balances),
      updatedAt: serverTimestamp(),
    });
  }

  // 3. Write automated Double-Entry Journal Entry
  if (finalJe) {
    batch.set(wsDoc('journalEntries', finalJe.id), {
      ...normalizeJournalEntryPayload(finalJe, finalJe.id),
      workspaceId: DEFAULT_WORKSPACE_ID,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 4. Mark source Transfer Out as received if this is a Transfer In
  if (params.sourceTransferOutId) {
    const srcId = sanitizeFirestoreId(params.sourceTransferOutId, 'invtx');
    batch.update(wsDoc('inventoryTransactions', srcId), {
      transferState: 'received',
      linkedTransferInId: txDocId,
      updatedAt: serverTimestamp(),
    });
  }

  // 5. Optionally create linked AP Supplier Bill (+ its GR/IR clearing JE if separate)
  if (finalBill) {
    batch.set(wsDoc('apBills', finalBill.id), {
      ...normalizeApBillPayload(finalBill, finalBill.id),
      workspaceId: DEFAULT_WORKSPACE_ID,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  if (finalBillJe) {
    batch.set(wsDoc('journalEntries', finalBillJe.id), {
      ...normalizeJournalEntryPayload(finalBillJe, finalBillJe.id),
      workspaceId: DEFAULT_WORKSPACE_ID,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return { transaction: finalTx, journalEntry: finalJe, apBill: finalBill };
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `workspaces/${DEFAULT_WORKSPACE_ID}/inventoryTransactions/${txDocId}`
    );
  }
}

export async function incrementDocumentPrintCountInFirestore(
  colName: 'inventoryTransactions' | 'apPayments' | 'journalEntries',
  docId: string,
  nextCount: number
): Promise<void> {
  const safeId = sanitizeFirestoreId(docId);
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/${colName}/${safeId}`;
  try {
    const payload: Record<string, unknown> = {
      printCount: Math.max(1, Math.round(nextCount)),
      updatedAt: serverTimestamp(),
    };
    if (colName === 'inventoryTransactions') {
      payload.lastPrintedAt = new Date().toISOString();
    }
    await updateDoc(wsDoc(colName, safeId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function upsertChartOfAccountInFirestore(
  user: User,
  account: ChartOfAccount,
  isUpdate: boolean
): Promise<ChartOfAccount> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(account.id, 'coa');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/chartOfAccounts/${docId}`;
  const normalized = normalizeChartOfAccountPayload(account, docId);

  try {
    if (isUpdate) {
      await updateDoc(wsDoc('chartOfAccounts', docId), {
        name: normalized.name,
        subCategory: normalized.subCategory,
        isActive: normalized.isActive,
        ...(normalized.description ? { description: normalized.description } : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(wsDoc('chartOfAccounts', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...account, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function postJournalEntryInFirestore(
  user: User,
  entry: JournalEntry
): Promise<JournalEntry> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(entry.id, 'je');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/journalEntries/${docId}`;
  const normalized = normalizeJournalEntryPayload(entry, docId);

  try {
    await setDoc(wsDoc('journalEntries', docId), {
      ...normalized,
      workspaceId: DEFAULT_WORKSPACE_ID,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ...entry, id: docId };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function reverseJournalEntryInFirestore(
  user: User,
  originalEntryId: string,
  reversingEntry: JournalEntry
): Promise<JournalEntry> {
  const uid = currentUid(user);
  const origId = sanitizeFirestoreId(originalEntryId, 'je');
  const revId = sanitizeFirestoreId(reversingEntry.id, 'je_rev');
  const normalizedRev = normalizeJournalEntryPayload(
    { ...reversingEntry, id: revId, reversesEntryId: origId },
    revId
  );

  const batch = writeBatch(db);
  batch.set(wsDoc('journalEntries', revId), {
    ...normalizedRev,
    workspaceId: DEFAULT_WORKSPACE_ID,
    ownerUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(wsDoc('journalEntries', origId), {
    status: 'reversed',
    reversedByEntryId: revId,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { ...reversingEntry, id: revId, reversesEntryId: origId };
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `workspaces/${DEFAULT_WORKSPACE_ID}/journalEntries/${revId}`
    );
  }
}

export async function upsertSupplierInFirestore(
  user: User,
  supplier: SupplierRecord,
  isUpdate: boolean
): Promise<SupplierRecord> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(supplier.id, 'sup');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/suppliers/${docId}`;
  const normalized = normalizeSupplierPayload(supplier, docId);

  try {
    if (isUpdate) {
      const updatePayload = stripUndefinedDeep({ ...normalized });
      delete (updatePayload as any).id;
      await updateDoc(wsDoc('suppliers', docId), {
        ...updatePayload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(wsDoc('suppliers', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...supplier, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function postApBillWithGlInFirestore(
  user: User,
  bill: ApBill,
  journalEntry: JournalEntry,
  linkedReceiveTxId?: string
): Promise<{ bill: ApBill; journalEntry: JournalEntry }> {
  const uid = currentUid(user);
  const billId = sanitizeFirestoreId(bill.id, 'apb');
  const jeId = sanitizeFirestoreId(journalEntry.id, 'je');

  const finalBill: ApBill = {
    ...bill,
    id: billId,
    linkedJournalEntryId: jeId,
  };
  const finalJe: JournalEntry = {
    ...journalEntry,
    id: jeId,
    sourceDocumentId: billId,
  };

  const batch = writeBatch(db);
  batch.set(wsDoc('apBills', billId), {
    ...normalizeApBillPayload(finalBill, billId),
    workspaceId: DEFAULT_WORKSPACE_ID,
    ownerUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(wsDoc('journalEntries', jeId), {
    ...normalizeJournalEntryPayload(finalJe, jeId),
    workspaceId: DEFAULT_WORKSPACE_ID,
    ownerUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (linkedReceiveTxId) {
    batch.update(wsDoc('inventoryTransactions', sanitizeFirestoreId(linkedReceiveTxId)), {
      linkedApBillId: billId,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return { bill: finalBill, journalEntry: finalJe };
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `workspaces/${DEFAULT_WORKSPACE_ID}/apBills/${billId}`
    );
  }
}

export async function createApPaymentVoucherInFirestore(
  user: User,
  voucher: ApPaymentVoucher
): Promise<ApPaymentVoucher> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(voucher.id, 'apv');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/apPayments/${docId}`;
  const normalized = normalizeApPaymentPayload(voucher, docId);

  try {
    await setDoc(wsDoc('apPayments', docId), {
      ...normalized,
      workspaceId: DEFAULT_WORKSPACE_ID,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ...voucher, id: docId };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateApPaymentApprovalInFirestore(
  voucherId: string,
  updates: {
    status: ApPaymentVoucher['status'];
    firstApprover?: string;
    firstApprovedAt?: string;
    secondApprover?: string;
    secondApprovedAt?: string;
  }
): Promise<void> {
  const docId = sanitizeFirestoreId(voucherId, 'apv');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/apPayments/${docId}`;
  try {
    await updateDoc(wsDoc('apPayments', docId), {
      ...stripUndefinedDeep(updates),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function postApPaymentWithGlInFirestore(
  user: User,
  voucher: ApPaymentVoucher,
  journalEntry: JournalEntry,
  updatedBills: Array<{
    billId: string;
    paidAmount: number;
    balanceDue: number;
    status: ApBill['status'];
  }>
): Promise<{ voucher: ApPaymentVoucher; journalEntry: JournalEntry }> {
  const uid = currentUid(user);
  const voucherId = sanitizeFirestoreId(voucher.id, 'apv');
  const jeId = sanitizeFirestoreId(journalEntry.id, 'je');

  const finalJe: JournalEntry = {
    ...journalEntry,
    id: jeId,
    sourceDocumentId: voucherId,
  };

  const batch = writeBatch(db);
  batch.update(wsDoc('apPayments', voucherId), {
    status: 'posted',
    linkedJournalEntryId: jeId,
    ...(voucher.firstApprover ? { firstApprover: voucher.firstApprover } : {}),
    ...(voucher.firstApprovedAt ? { firstApprovedAt: voucher.firstApprovedAt } : {}),
    ...(voucher.secondApprover ? { secondApprover: voucher.secondApprover } : {}),
    ...(voucher.secondApprovedAt ? { secondApprovedAt: voucher.secondApprovedAt } : {}),
    updatedAt: serverTimestamp(),
  });
  batch.set(wsDoc('journalEntries', jeId), {
    ...normalizeJournalEntryPayload(finalJe, jeId),
    workspaceId: DEFAULT_WORKSPACE_ID,
    ownerUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  for (const b of updatedBills) {
    batch.update(wsDoc('apBills', sanitizeFirestoreId(b.billId, 'apb')), {
      paidAmount: cleanNum(b.paidAmount, 0),
      balanceDue: cleanNum(b.balanceDue, 0),
      status: b.status,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return {
      voucher: { ...voucher, id: voucherId, status: 'posted', linkedJournalEntryId: jeId },
      journalEntry: finalJe,
    };
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `workspaces/${DEFAULT_WORKSPACE_ID}/apPayments/${voucherId}`
    );
  }
}

export async function upsertAccountingPeriodInFirestore(
  user: User,
  period: AccountingPeriod,
  isUpdate: boolean
): Promise<AccountingPeriod> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(period.id, 'period');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/accountingPeriods/${docId}`;
  const normalized = normalizeAccountingPeriodPayload(period, docId);

  try {
    if (isUpdate) {
      await updateDoc(wsDoc('accountingPeriods', docId), {
        status: normalized.status,
        ...(normalized.closedBy ? { closedBy: normalized.closedBy } : {}),
        ...(normalized.closedAt ? { closedAt: normalized.closedAt } : {}),
        ...(normalized.lockedBy ? { lockedBy: normalized.lockedBy } : {}),
        ...(normalized.lockedAt ? { lockedAt: normalized.lockedAt } : {}),
        ...(normalized.notes ? { notes: normalized.notes } : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(wsDoc('accountingPeriods', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...period, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

/**
 * Explicit user-triggered initialization for PFRS/BIR Chart of Accounts, Starter Suppliers,
 * and Starter Philippine Distribution SKUs (never auto-invoked on mount).
 */
export async function batchSeedInventoryAndAccountingInFirestore(
  user: User,
  params: {
    accounts?: ChartOfAccount[];
    suppliers?: SupplierRecord[];
    items?: InventoryItem[];
  }
): Promise<void> {
  const uid = currentUid(user);
  const batch = writeBatch(db);
  let count = 0;

  for (const acc of params.accounts || []) {
    const docId = sanitizeFirestoreId(acc.id, 'coa');
    batch.set(wsDoc('chartOfAccounts', docId), {
      ...normalizeChartOfAccountPayload(acc, docId),
      workspaceId: DEFAULT_WORKSPACE_ID,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count++;
  }

  for (const sup of params.suppliers || []) {
    const docId = sanitizeFirestoreId(sup.id, 'sup');
    batch.set(wsDoc('suppliers', docId), {
      ...normalizeSupplierPayload(sup, docId),
      workspaceId: DEFAULT_WORKSPACE_ID,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count++;
  }

  for (const item of params.items || []) {
    const docId = sanitizeFirestoreId(item.id, 'inv');
    batch.set(wsDoc('inventoryItems', docId), {
      ...normalizeInventoryItemPayload(item, docId),
      workspaceId: DEFAULT_WORKSPACE_ID,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count++;
  }

  if (count === 0) return;

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `workspaces/${DEFAULT_WORKSPACE_ID}/chartOfAccounts`
    );
  }
}
