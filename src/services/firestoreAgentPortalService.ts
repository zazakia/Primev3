/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { User } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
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
  normalizeCheckPayload,
  sanitizeFirestoreId,
  stripUndefinedDeep,
} from './firestoreErpService';
import {
  AgentCollectionRecord,
  AgentRemittanceBatch,
} from '../types/agentPortal';
import { BranchId } from '../types/branchesAndRoles';
import { BankCheckRecord } from '../types/check';
import { CustomerLedgerEntry } from '../types/settlement';
import { JournalEntry } from '../types/accounting';
import { numberToWordsPHP } from '../utils/checkStorage';

export interface AgentPortalSnapshot {
  agentCollections: AgentCollectionRecord[];
  agentRemittances: AgentRemittanceBatch[];
}

function wsDoc(colName: string, docId: string) {
  return doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, colName, docId);
}

function wsCol(colName: string) {
  return collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, colName);
}

function currentUid(user?: User | null): string {
  const uid = user?.uid || auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required to write to Firestore.');
  return uid;
}

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  return typeof val === 'string' ? val : '';
}

function deserializeDoc<T extends Record<string, any>>(
  id: string,
  raw: Record<string, any>
): T {
  const out: Record<string, any> = { ...raw, id };
  delete out.workspaceId;
  delete out.ownerUid;
  out.createdAt = toIso(out.createdAt);
  out.updatedAt = toIso(out.updatedAt);
  return out as T;
}

/**
 * Live-subscribes to agentCollections and agentRemittances with Zero-Trust query scoping.
 */
export function subscribeAgentPortalData(
  user: User,
  onUpdate: (partial: Partial<AgentPortalSnapshot>) => void,
  onError: (error: Error) => void
): Unsubscribe {
  const isAdmin = isBootstrapAdminUser(user);

  const subscribeScoped = <K extends keyof AgentPortalSnapshot>(
    colName: string,
    stateKey: K,
    sortFn: (a: any, b: any) => number
  ): Unsubscribe => {
    const colPath = `workspaces/${DEFAULT_WORKSPACE_ID}/${colName}`;
    if (isAdmin) {
      return onSnapshot(
        wsCol(colName),
        (snap) => {
          const items = snap.docs
            .map((d) => deserializeDoc(d.id, d.data()))
            .sort(sortFn);
          onUpdate({ [stateKey]: items } as Partial<AgentPortalSnapshot>);
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.LIST, colPath);
          } catch (wrapped) {
            onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
          }
        }
      );
    }

    const ownedMap = new Map<string, any>();
    const agentMap = new Map<string, any>();
    const emit = () => {
      const merged = new Map<string, any>();
      for (const [k, v] of ownedMap.entries()) merged.set(k, v);
      for (const [k, v] of agentMap.entries()) merged.set(k, v);
      onUpdate({
        [stateKey]: Array.from(merged.values()).sort(sortFn),
      } as Partial<AgentPortalSnapshot>);
    };

    const u1 = onSnapshot(
      query(wsCol(colName), where('ownerUid', '==', user.uid)),
      (snap) => {
        ownedMap.clear();
        for (const d of snap.docs) ownedMap.set(d.id, deserializeDoc(d.id, d.data()));
        emit();
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, colPath);
        } catch (wrapped) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );

    const u2 = onSnapshot(
      query(wsCol(colName), where('agentUid', '==', user.uid)),
      (snap) => {
        agentMap.clear();
        for (const d of snap.docs) agentMap.set(d.id, deserializeDoc(d.id, d.data()));
        emit();
      },
      () => undefined
    );

    return () => {
      u1();
      u2();
    };
  };

  const uCols = subscribeScoped('agentCollections', 'agentCollections', (a, b) =>
    String(b.collectionDate || b.createdAt).localeCompare(
      String(a.collectionDate || a.createdAt)
    )
  );
  const uRems = subscribeScoped('agentRemittances', 'agentRemittances', (a, b) =>
    String(b.remittanceDate || b.createdAt).localeCompare(
      String(a.remittanceDate || a.createdAt)
    )
  );

  return () => {
    uCols();
    uRems();
  };
}

/**
 * Records a new field agent payment collection provisional receipt.
 * If paymentMethod === 'check', atomically creates the linked BankCheckRecord
 * in bankChecks with custodyStatus: 'agent_collected'.
 */
export async function createAgentCollectionInFirestore(
  user: User,
  record: AgentCollectionRecord
): Promise<{ collection: AgentCollectionRecord; createdCheck?: BankCheckRecord }> {
  const uid = currentUid(user);
  const colId = sanitizeFirestoreId(record.id, 'col');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/agentCollections/${colId}`;

  let createdCheck: BankCheckRecord | undefined;
  let linkedCheckId = record.linkedCheckId;

  try {
    const batch = writeBatch(db);

    if (record.paymentMethod === 'check' && record.checkNumber) {
      const checkId = sanitizeFirestoreId(`chk_col_${colId}`, 'chk');
      linkedCheckId = checkId;
      const nowIso = new Date().toISOString();
      createdCheck = {
        id: checkId,
        bankName: (record.bankName || 'Philippine Bank').trim().slice(0, 160),
        branch: '',
        checkNumber: record.checkNumber.trim().slice(0, 64),
        accountNumber: '',
        checkDate: record.checkDate || record.collectionDate,
        payee: 'PRIME CHOICE MARKETING CORPORATION',
        amount: record.amountCollected,
        amountInWords: numberToWordsPHP(record.amountCollected),
        issuerName: record.customerName.slice(0, 200),
        status: 'undeposited',
        remarks: `Field collection ${record.receiptNumber} by ${record.agentName}`,
        confidenceScore: 100,
        branchId: record.branchId,
        custodyStatus: 'agent_collected',
        collectedByAgentName: record.agentName.slice(0, 160),
        matchedWithOrder: Boolean(record.linkedSalesOrderIds?.length),
        matchedSalesOrderId: record.linkedSalesOrderIds?.[0],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const normalizedCheck = normalizeCheckPayload(createdCheck, checkId);
      batch.set(wsDoc('bankChecks', checkId), {
        ...normalizedCheck,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const colPayload = stripUndefinedDeep({
      id: colId,
      workspaceId: DEFAULT_WORKSPACE_ID,
      ownerUid: uid,
      receiptNumber: record.receiptNumber.trim().slice(0, 64),
      agentUid: record.agentUid.trim().slice(0, 128),
      agentName: record.agentName.trim().slice(0, 120),
      territory: record.territory?.trim().slice(0, 120) || undefined,
      customerId: record.customerId.trim().slice(0, 128),
      customerName: record.customerName.trim().slice(0, 200),
      branchId: record.branchId,
      collectionDate: record.collectionDate.slice(0, 20),
      paymentMethod: record.paymentMethod,
      amountCollected: Math.max(0.01, Number(record.amountCollected)),
      withholdingTaxAmount: Math.max(0, Number(record.withholdingTaxAmount || 0)),
      totalArCredit: Math.max(
        0.01,
        Number(record.amountCollected) + Math.max(0, Number(record.withholdingTaxAmount || 0))
      ),
      bankName: record.bankName?.trim().slice(0, 160) || undefined,
      checkNumber: record.checkNumber?.trim().slice(0, 64) || undefined,
      checkDate: record.checkDate?.trim().slice(0, 40) || undefined,
      referenceNumber: record.referenceNumber?.trim().slice(0, 120) || undefined,
      linkedCheckId,
      linkedSalesOrderIds: record.linkedSalesOrderIds?.slice(0, 30),
      linkedOrderNumbers: record.linkedOrderNumbers?.slice(0, 30),
      bir2307CertificateNumber:
        record.bir2307CertificateNumber?.trim().slice(0, 100) || undefined,
      status: 'collected' as const,
      notes: record.notes?.trim().slice(0, 1000) || undefined,
      printCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(wsDoc('agentCollections', colId), colPayload);
    await batch.commit();

    return {
      collection: { ...record, id: colId, linkedCheckId, status: 'collected' },
      createdCheck,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Bundles unremitted agent collections into a Remittance Batch and transitions all included
 * collections from 'collected' -> 'remitted' atomically.
 */
export async function submitAgentRemittanceInFirestore(
  user: User,
  remittance: AgentRemittanceBatch
): Promise<AgentRemittanceBatch> {
  const uid = currentUid(user);
  const remId = sanitizeFirestoreId(remittance.id, 'rem');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/agentRemittances/${remId}`;

  try {
    const batch = writeBatch(db);
    const payload = stripUndefinedDeep({
      id: remId,
      workspaceId: DEFAULT_WORKSPACE_ID,
      ownerUid: uid,
      remittanceNumber: remittance.remittanceNumber.trim().slice(0, 64),
      agentUid: remittance.agentUid.trim().slice(0, 128),
      agentName: remittance.agentName.trim().slice(0, 120),
      territory: remittance.territory?.trim().slice(0, 120) || undefined,
      branchId: remittance.branchId,
      remittanceDate: remittance.remittanceDate.slice(0, 20),
      handoverMethod: remittance.handoverMethod,
      collectionIds: remittance.collectionIds.slice(0, 100),
      collectionCount: Math.max(1, remittance.collectionIds.length),
      totalCashAmount: Math.max(0, Number(remittance.totalCashAmount || 0)),
      totalCheckAmount: Math.max(0, Number(remittance.totalCheckAmount || 0)),
      totalTransferAmount: Math.max(0, Number(remittance.totalTransferAmount || 0)),
      totalWithholdingTax: Math.max(0, Number(remittance.totalWithholdingTax || 0)),
      totalRemittedAmount: Math.max(0.01, Number(remittance.totalRemittedAmount)),
      denominations: remittance.denominations?.slice(0, 12),
      bankDepositReference: remittance.bankDepositReference?.trim().slice(0, 120) || undefined,
      status: 'submitted' as const,
      notes: remittance.notes?.trim().slice(0, 1000) || undefined,
      printCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(wsDoc('agentRemittances', remId), payload);

    for (const rawColId of remittance.collectionIds.slice(0, 100)) {
      const colId = sanitizeFirestoreId(rawColId, 'col');
      batch.update(wsDoc('agentCollections', colId), {
        status: 'remitted',
        remittanceId: remId,
        remittanceNumber: remittance.remittanceNumber.trim().slice(0, 64),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return { ...remittance, id: remId, status: 'submitted' };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Cashier / Accountant verification & posting of an Agent Remittance Batch.
 * Atomically:
 * 1. Marks agentRemittances/{remId} as 'verified_received'
 * 2. Marks all included agentCollections as 'verified_posted'
 * 3. Moves linked bankChecks custody from 'agent_collected' -> 'cashier_vault'
 * 4. Appends CustomerLedgerEntry credits to customerLedger
 * 5. Posts the balanced Double-Entry GL JournalEntry to journalEntries
 */
export async function verifyAgentRemittanceInFirestore(params: {
  user: User;
  remittance: AgentRemittanceBatch;
  batchCollections: AgentCollectionRecord[];
  ledgerEntries: CustomerLedgerEntry[];
  journalEntry: JournalEntry;
  cashierReceiptNumber: string;
  verifiedBy: string;
}): Promise<void> {
  const {
    user,
    remittance,
    batchCollections,
    ledgerEntries,
    journalEntry,
    cashierReceiptNumber,
    verifiedBy,
  } = params;
  const uid = currentUid(user);
  const remId = sanitizeFirestoreId(remittance.id, 'rem');
  const jeId = sanitizeFirestoreId(journalEntry.id, 'je');
  const nowIso = new Date().toISOString();
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/agentRemittances/${remId}`;

  try {
    const batch = writeBatch(db);

    // 1. Update remittance batch
    batch.update(
      wsDoc('agentRemittances', remId),
      stripUndefinedDeep({
        status: 'verified_received',
        cashierReceiptNumber: cashierReceiptNumber.trim().slice(0, 64),
        verifiedBy: verifiedBy.trim().slice(0, 160),
        verifiedByUid: uid,
        verifiedAt: nowIso,
        linkedJournalEntryId: jeId,
        updatedAt: serverTimestamp(),
      })
    );

    // 2. Update collections & 3. Move linked checks to cashier vault
    for (const col of batchCollections) {
      const colId = sanitizeFirestoreId(col.id, 'col');
      const primaryLedger = ledgerEntries.find((l) => l.id === `led_rem_${col.id}`);
      batch.update(
        wsDoc('agentCollections', colId),
        stripUndefinedDeep({
          status: 'verified_posted',
          linkedLedgerEntryId: primaryLedger ? sanitizeFirestoreId(primaryLedger.id, 'led') : undefined,
          linkedJournalEntryId: jeId,
          verifiedBy: verifiedBy.trim().slice(0, 160),
          verifiedAt: nowIso,
          updatedAt: serverTimestamp(),
        })
      );

      if (col.linkedCheckId) {
        const chkId = sanitizeFirestoreId(col.linkedCheckId, 'chk');
        batch.update(wsDoc('bankChecks', chkId), {
          custodyStatus: 'cashier_vault',
          updatedAt: serverTimestamp(),
        });
      }
    }

    // 4. Append AR Customer Ledger entries
    for (const entry of ledgerEntries) {
      const ledId = sanitizeFirestoreId(entry.id, 'led');
      batch.set(
        wsDoc('customerLedger', ledId),
        stripUndefinedDeep({
          id: ledId,
          workspaceId: DEFAULT_WORKSPACE_ID,
          ownerUid: uid,
          customerId: entry.customerId ? entry.customerId.slice(0, 128) : undefined,
          customerName: entry.customerName.slice(0, 160),
          companyName: entry.companyName.slice(0, 200),
          branchId: entry.branchId,
          date: entry.date.slice(0, 40),
          referenceNumber: entry.referenceNumber.slice(0, 128),
          entryType: entry.entryType,
          debit: Math.max(0, Number(entry.debit || 0)),
          credit: Math.max(0, Number(entry.credit || 0)),
          balance: Math.max(0, Number(entry.balance || 0)),
          description: entry.description.slice(0, 500),
          isReversed: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }

    // 5. Post Double-Entry GL Journal Entry
    batch.set(
      wsDoc('journalEntries', jeId),
      stripUndefinedDeep({
        id: jeId,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        entryNumber: journalEntry.entryNumber.slice(0, 64),
        entryDate: journalEntry.entryDate.slice(0, 20),
        periodKey: journalEntry.periodKey.slice(0, 10),
        branchId: journalEntry.branchId,
        sourceModule: 'ar_settlement',
        sourceDocumentId: remId,
        sourceDocumentNumber: remittance.remittanceNumber.slice(0, 64),
        memo: journalEntry.memo.slice(0, 500),
        lines: journalEntry.lines.slice(0, 30),
        totalDebitCentavos: journalEntry.totalDebitCentavos,
        totalCreditCentavos: journalEntry.totalCreditCentavos,
        status: 'posted',
        createdBy: verifiedBy.trim().slice(0, 160),
        createdByUid: uid,
        approvedBy: verifiedBy.trim().slice(0, 160),
        printCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function flagRemittanceDiscrepancyInFirestore(params: {
  user: User;
  remittance: AgentRemittanceBatch;
  discrepancyAmount: number;
  discrepancyNotes: string;
  flaggedBy: string;
}): Promise<void> {
  const { user, remittance, discrepancyAmount, discrepancyNotes, flaggedBy } = params;
  const uid = currentUid(user);
  const remId = sanitizeFirestoreId(remittance.id, 'rem');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/agentRemittances/${remId}`;

  try {
    const batch = writeBatch(db);
    batch.update(
      wsDoc('agentRemittances', remId),
      stripUndefinedDeep({
        status: 'discrepancy_flagged',
        discrepancyAmount: Number(discrepancyAmount || 0),
        discrepancyNotes: discrepancyNotes.trim().slice(0, 500),
        verifiedBy: flaggedBy.trim().slice(0, 160),
        verifiedByUid: uid,
        verifiedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      })
    );

    for (const rawColId of remittance.collectionIds.slice(0, 100)) {
      const colId = sanitizeFirestoreId(rawColId, 'col');
      batch.update(wsDoc('agentCollections', colId), {
        status: 'disputed',
        notes: discrepancyNotes.trim().slice(0, 1000),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Bulk assigns (or unassigns) selected customers to a Field Sales Agent, Territory, Branch, and Collection Frequency.
 */
export async function bulkAssignCustomersToAgentInFirestore(params: {
  customerIds: string[];
  agentUid: string;
  agentName: string;
  territory: string;
  branchId?: BranchId;
  collectionFrequency?: 'weekly' | 'biweekly' | 'monthly' | 'per_invoice';
}): Promise<void> {
  const {
    customerIds,
    agentUid,
    agentName,
    territory,
    branchId,
    collectionFrequency,
  } = params;
  if (customerIds.length === 0) return;

  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/customers`;
  const nowIso = new Date().toISOString();

  try {
    const chunkSize = 400;
    for (let i = 0; i < customerIds.length; i += chunkSize) {
      const slice = customerIds.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const rawId of slice) {
        const docId = sanitizeFirestoreId(rawId, 'cust');
        batch.update(
          wsDoc('customers', docId),
          stripUndefinedDeep({
            assignedAgentUid: agentUid.trim().slice(0, 128),
            assignedAgentName: agentName.trim().slice(0, 120),
            assignedTerritory: territory.trim().slice(0, 120),
            assignedBranchId: branchId,
            collectionFrequency,
            assignedAt: agentUid ? nowIso : '',
            updatedAt: serverTimestamp(),
          })
        );
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function incrementAgentRemittancePrintCountInFirestore(
  remittanceId: string,
  nextPrintCount: number
): Promise<void> {
  const remId = sanitizeFirestoreId(remittanceId, 'rem');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/agentRemittances/${remId}`;
  try {
    await updateDoc(wsDoc('agentRemittances', remId), {
      printCount: Math.max(1, Math.round(nextPrintCount)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
