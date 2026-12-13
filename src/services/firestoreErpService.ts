/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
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
import { BranchId, BRANCHES, UserRole } from '../types/branchesAndRoles';
import {
  AiExecutionAuditRecord,
  AiModelRoutingConfig,
  DEFAULT_WORKSPACE_GOVERNANCE,
  FieldConfidenceMap,
  InboundEmailArchiveRecord,
  LearnedMappingRule,
  SalesOrder,
  WorkspaceGovernanceConfig,
} from '../types/salesOrder';
import { CustomerRecord } from '../types/customer';
import { BankCheckRecord, DepositSlipRecord } from '../types/check';
import { CustomerLedgerEntry, PaymentMatchProposal } from '../types/settlement';
import { LegacySyncJob } from '../types/legacyBot';
import {
  DeliveryTrip,
  DeliveryTruck,
  StockTransferManifest,
} from '../types/logistics';
import {
  isValidAlertEmail,
  normalizeOrderAlertPreferences,
  SalesOrderAlertPreferences,
} from '../utils/orderAlertService';

import { AccessRequestRecord } from '../types/agentPortal';

export const DEFAULT_WORKSPACE_ID = 'prime_choice_corp';
export const BOOTSTRAP_ADMIN_EMAIL = 'pinoygym@gmail.com';
export const WORKSPACE_DISPLAY_NAME = 'Prime Choice Marketing Corporation';

export interface WorkspaceMemberRecord {
  uid: string;
  workspaceId: string;
  displayName: string;
  role: UserRole;
  branchId: BranchId;
  territory?: string;
  employeeCode?: string;
  status?: 'active' | 'suspended';
  addedByUid: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface BootstrapWorkspaceResult {
  isBootstrapAdmin: boolean;
  isMember: boolean;
  isSuspended?: boolean;
  role: UserRole;
  branchId: BranchId;
  displayName: string;
  territory?: string;
  employeeCode?: string;
  alertPreferences: SalesOrderAlertPreferences;
}

export interface ErpCollectionsSnapshot {
  salesOrders: SalesOrder[];
  customers: CustomerRecord[];
  checks: BankCheckRecord[];
  depositSlips: DepositSlipRecord[];
  settlementProposals: PaymentMatchProposal[];
  customerLedger: CustomerLedgerEntry[];
  legacyJobs: LegacySyncJob[];
  trucks: DeliveryTruck[];
  trips: DeliveryTrip[];
  transfers: StockTransferManifest[];
  inboundEmails: InboundEmailArchiveRecord[];
  mappingRules: LearnedMappingRule[];
  aiAuditLogs: AiExecutionAuditRecord[];
  governanceConfig: WorkspaceGovernanceConfig;
}

export function isBootstrapAdminUser(user: User | null): boolean {
  return Boolean(
    user?.emailVerified &&
      user.email &&
      user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL
  );
}

export function sanitizeFirestoreId(rawId: string, fallbackPrefix = 'doc'): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}-${Date.now()}`;
}

export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined && item !== null)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object' && !(value instanceof Timestamp)) {
    // Preserve Firestore FieldValue sentinels (e.g., serverTimestamp())
    if ('_methodName' in (value as Record<string, unknown>)) {
      return value;
    }
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined && v !== null) {
        result[k] = stripUndefinedDeep(v);
      }
    }
    return result as T;
  }
  return value;
}

function cleanRequiredString(val: unknown, fallback: string, maxLen: number): string {
  const str = typeof val === 'string' ? val.trim() : val == null ? '' : String(val).trim();
  return (str.length > 0 ? str : fallback).slice(0, maxLen);
}

function cleanOptionalString(val: unknown, maxLen: number): string | undefined {
  if (val === undefined || val === null) return undefined;
  const str = typeof val === 'string' ? val.trim() : String(val).trim();
  return str.slice(0, maxLen);
}

function cleanOptionalNonEmptyString(val: unknown, maxLen: number): string | undefined {
  if (val === undefined || val === null) return undefined;
  const str = typeof val === 'string' ? val.trim() : String(val).trim();
  return str.length > 0 ? str.slice(0, maxLen) : undefined;
}

function cleanNonNegativeNumber(val: unknown, fallback = 0): number {
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function cleanOptionalNumber(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const num = Number(val);
  return Number.isFinite(num) ? num : undefined;
}

function cleanEnum<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val)
    ? (val as T)
    : fallback;
}

const VALID_SALES_ORDER_STATUSES = [
  'pending_review',
  'encoded',
  'on_credit_hold',
  'approved',
  'queued_legacy',
  'keyed_confirmed',
  'dispatched',
  'delivered',
  'invoiced',
  'fulfilled',
  'rejected',
  'failed_keying',
  'cancelled',
] as const;

const VALID_APPROVAL_TIERS = ['standard', 'manager', 'executive'] as const;
const VALID_SENDER_TRUST_STATUSES = [
  'verified',
  'staff_approved',
  'lookalike_warning',
  'unknown_sender',
  'quarantined',
] as const;
const VALID_EXTRACTION_STATUSES = [
  'received',
  'extracted',
  'encoded',
  'quarantined',
  'duplicate_skipped',
] as const;
const VALID_MAPPING_RULE_TYPES = ['sku', 'uom', 'ship_to'] as const;

export function normalizeGovernanceConfig(
  raw?: Record<string, unknown> | null
): WorkspaceGovernanceConfig {
  const managerThreshold = cleanNonNegativeNumber(
    raw?.managerApprovalThreshold,
    DEFAULT_WORKSPACE_GOVERNANCE.managerApprovalThreshold
  );
  const executiveThreshold = Math.max(
    managerThreshold,
    cleanNonNegativeNumber(
      raw?.executiveApprovalThreshold,
      DEFAULT_WORKSPACE_GOVERNANCE.executiveApprovalThreshold
    )
  );
  const rawTolerance = Number(raw?.priceVarianceTolerancePct);
  const priceVarianceTolerancePct =
    Number.isFinite(rawTolerance) && rawTolerance >= 0 && rawTolerance <= 100
      ? rawTolerance
      : DEFAULT_WORKSPACE_GOVERNANCE.priceVarianceTolerancePct;
  const rawDays = Number(raw?.stockReservationDays);
  const stockReservationDays =
    Number.isFinite(rawDays) && rawDays >= 1 && rawDays <= 90
      ? Math.round(rawDays)
      : DEFAULT_WORKSPACE_GOVERNANCE.stockReservationDays;

  const rawAi = (raw?.aiModelConfig && typeof raw.aiModelConfig === 'object'
    ? raw.aiModelConfig
    : {}) as Record<string, unknown>;
  const cleanOptSpec = (val: unknown): string | undefined => {
    const s = typeof val === 'string' ? val.trim().slice(0, 160) : '';
    return s || undefined;
  };
  const customModels = Array.isArray(rawAi.customModels)
    ? rawAi.customModels
        .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
        .map((m) => m.trim().slice(0, 160))
        .slice(0, 30)
    : undefined;

  const aiModelConfig: AiModelRoutingConfig | undefined =
    cleanOptSpec(rawAi.parseDocument) ||
    cleanOptSpec(rawAi.emailPo) ||
    cleanOptSpec(rawAi.scanCheck) ||
    cleanOptSpec(rawAi.scanCustomer) ||
    (customModels && customModels.length > 0)
      ? stripUndefinedDeep({
          parseDocument: cleanOptSpec(rawAi.parseDocument),
          emailPo: cleanOptSpec(rawAi.emailPo),
          scanCheck: cleanOptSpec(rawAi.scanCheck),
          scanCustomer: cleanOptSpec(rawAi.scanCustomer),
          customModels,
        })
      : undefined;

  return {
    managerApprovalThreshold: managerThreshold,
    executiveApprovalThreshold: executiveThreshold,
    priceVarianceTolerancePct,
    stockReservationDays,
    showLogisticsModule:
      typeof raw?.showLogisticsModule === 'boolean'
        ? raw.showLogisticsModule
        : DEFAULT_WORKSPACE_GOVERNANCE.showLogisticsModule,
    showVoiceCopilot:
      typeof raw?.showVoiceCopilot === 'boolean'
        ? raw.showVoiceCopilot
        : DEFAULT_WORKSPACE_GOVERNANCE.showVoiceCopilot,
    aiModelConfig,
  };
}

const VALID_CHECK_STATUSES = ['undeposited', 'deposited', 'cleared', 'bounced'] as const;
const VALID_CUSTODY_STATUSES = [
  'agent_collected',
  'cashier_vault',
  'bank_transit',
  'deposited',
] as const;
const VALID_DEPOSIT_SLIP_STATUSES = ['draft', 'printed', 'submitted', 'cleared'] as const;
const VALID_PAYMENT_METHODS = ['check', 'cash', 'bank_transfer', 'online_deposit'] as const;
const VALID_MATCH_TYPES = [
  'exact_single',
  'split_invoices',
  'withholding_2307',
  'multi_invoice',
  'partial_payment',
  'short_pay_dispute',
  'historical_pattern',
] as const;
const VALID_BIR2307_STATUSES = [
  'not_applicable',
  'pending_certificate',
  'certificate_received',
  'exempt',
] as const;
const VALID_PROPOSAL_STATUSES = ['proposed', 'approved', 'posted', 'reversed', 'rejected'] as const;
const VALID_LEDGER_ENTRY_TYPES = [
  'invoice',
  'payment_check',
  'payment_cash',
  'withholding_2307',
  'reversal',
  'credit_memo',
  'adjustment',
] as const;
const VALID_LEGACY_JOB_STATUSES = [
  'queued',
  'running_dry_run',
  'dry_run_passed',
  'running_live',
  'completed',
  'halted_on_doubt',
  'failed',
] as const;
const VALID_TRUCK_STATUSES = ['available', 'on_trip', 'maintenance'] as const;
const VALID_TRIP_STATUSES = [
  'planned',
  'loading',
  'in_transit',
  'delivered',
  'returned',
  'settled',
] as const;
const VALID_TRANSFER_STATUSES = ['draft', 'in_transit', 'received'] as const;

function serializeTimestampValue(val: unknown): unknown {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  return val;
}

function serializeFirestoreDoc<T extends Record<string, any>>(
  id: string,
  data: Record<string, any>,
  keepTimestampsAsIso = true,
  colName?: string
): T {
  const out: Record<string, any> = { ...data, id };
  delete out.workspaceId;
  delete out.ownerUid;
  if (colName === 'salesOrders') {
    out.clientEmail = typeof out.clientEmail === 'string' ? out.clientEmail : '';
    out.clientPhone = typeof out.clientPhone === 'string' ? out.clientPhone : '';
    out.deliveryAddress = typeof out.deliveryAddress === 'string' ? out.deliveryAddress : '';
    out.city = typeof out.city === 'string' ? out.city : '';
    out.stateOrProvince = typeof out.stateOrProvince === 'string' ? out.stateOrProvince : '';
    out.postalCode = typeof out.postalCode === 'string' ? out.postalCode : '';
  } else if (colName === 'customers') {
    out.email = typeof out.email === 'string' ? out.email : '';
    out.phone = typeof out.phone === 'string' ? out.phone : '';
    out.streetAddress = typeof out.streetAddress === 'string' ? out.streetAddress : '';
    out.city = typeof out.city === 'string' ? out.city : '';
    out.stateOrProvince = typeof out.stateOrProvince === 'string' ? out.stateOrProvince : '';
    out.postalCode = typeof out.postalCode === 'string' ? out.postalCode : '';
    out.idType = typeof out.idType === 'string' ? out.idType : '';
    out.idNumber = typeof out.idNumber === 'string' ? out.idNumber : '';
  } else if (colName === 'bankChecks') {
    out.branch = typeof out.branch === 'string' ? out.branch : '';
    out.accountNumber = typeof out.accountNumber === 'string' ? out.accountNumber : '';
    out.amountInWords = typeof out.amountInWords === 'string' ? out.amountInWords : '';
    out.issuerName = typeof out.issuerName === 'string' ? out.issuerName : '';
  }
  if (keepTimestampsAsIso) {
    if ('createdAt' in out) out.createdAt = serializeTimestampValue(out.createdAt);
    if ('updatedAt' in out) out.updatedAt = serializeTimestampValue(out.updatedAt);
  }
  return out as T;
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

function buildUpdatePayload(
  payload: Record<string, unknown>,
  immutableKeys: string[]
): Record<string, unknown> {
  const cleaned = stripUndefinedDeep({ ...payload });
  for (const key of immutableKeys) {
    delete cleaned[key];
  }
  cleaned.updatedAt = serverTimestamp();
  return cleaned;
}

/**
 * Ensures the signed-in user has a profile + isolated PII record, and if bootstrap admin
 * (pinoygym@gmail.com), atomically initializes the workspace & owner membership document.
 */
export async function bootstrapUserAndWorkspace(
  user: User,
  defaultBranchId: BranchId = 'davao_main'
): Promise<BootstrapWorkspaceResult> {
  if (!user.emailVerified) {
    throw new Error('Verified Google account email is required.');
  }

  // Ensure the Firebase Auth ID token is hydrated/refreshed before the first Firestore read
  await user.getIdToken().catch(() => undefined);

  const isAdmin = isBootstrapAdminUser(user);
  const safeDisplayName = (
    (user.displayName || '').trim() ||
    (user.email || '').trim() ||
    'Staff Member'
  ).slice(0, 120);
  const safeEmail = (user.email || '').trim().slice(0, 254);

  const userProfileRef = doc(db, 'users', user.uid);
  const userPrivateRef = doc(db, 'users', user.uid, 'private', 'info');
  const workspaceRef = doc(db, 'workspaces', DEFAULT_WORKSPACE_ID);
  const memberRef = doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'members', user.uid);

  let resolvedRole: UserRole = isAdmin ? 'admin' : 'encoder';
  let resolvedBranch: BranchId = defaultBranchId;
  let resolvedName = safeDisplayName;
  let profileAlertRaw: Record<string, unknown> = {};
  let privateAlertEmail: string | undefined = undefined;

  // 1. User public profile
  let existingProfile;
  try {
    existingProfile = await getDoc(userProfileRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
  }

  if (!existingProfile.exists()) {
    try {
      await setDoc(userProfileRef, {
        uid: user.uid,
        displayName: safeDisplayName,
        role: isAdmin ? 'admin' : 'encoder',
        branchId: defaultBranchId,
        salesOrderAlertsEnabled: false,
        salesOrderEmailAlertsEnabled: true,
        salesOrderBrowserPushEnabled: false,
        salesOrderMonitorIntervalMinutes: 5,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
    }
  } else {
    const pData = existingProfile.data();
    if (pData.role) resolvedRole = pData.role as UserRole;
    if (pData.branchId) resolvedBranch = pData.branchId as BranchId;
    if (pData.displayName) resolvedName = String(pData.displayName);
    profileAlertRaw = pData;
  }

  // 2. Isolated user PII document
  let existingPii;
  try {
    existingPii = await getDoc(userPrivateRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${user.uid}/private/info`);
  }

  if (!existingPii.exists()) {
    try {
      await setDoc(userPrivateRef, {
        uid: user.uid,
        email: safeEmail,
        ...(user.phoneNumber ? { phoneNumber: user.phoneNumber.trim().slice(0, 40) } : {}),
        ...(safeEmail ? { alertRecipientEmail: safeEmail } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      privateAlertEmail = safeEmail || undefined;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/private/info`);
    }
  } else {
    const piiData = existingPii.data();
    if (typeof piiData?.alertRecipientEmail === 'string') {
      privateAlertEmail = piiData.alertRecipientEmail;
    }
    if (piiData?.email !== safeEmail && safeEmail) {
      try {
        await updateDoc(userPrivateRef, {
          email: safeEmail,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/private/info`);
      }
    }
  }

  const alertPreferences = normalizeOrderAlertPreferences(
    {
      salesOrderAlertsEnabled: profileAlertRaw.salesOrderAlertsEnabled,
      salesOrderEmailAlertsEnabled: profileAlertRaw.salesOrderEmailAlertsEnabled,
      salesOrderBrowserPushEnabled: profileAlertRaw.salesOrderBrowserPushEnabled,
      salesOrderMonitorIntervalMinutes: profileAlertRaw.salesOrderMonitorIntervalMinutes,
      alertRecipientEmail: privateAlertEmail,
    },
    safeEmail || BOOTSTRAP_ADMIN_EMAIL
  );

  // 3. Atomic Workspace + Bootstrap Admin Membership creation
  if (isAdmin) {
    try {
      const existingWs = await getDoc(workspaceRef);
      const existingMember = await getDoc(memberRef);

      if (!existingWs.exists()) {
        const batch = writeBatch(db);
        batch.set(workspaceRef, {
          id: DEFAULT_WORKSPACE_ID,
          name: WORKSPACE_DISPLAY_NAME,
          monitoredEmail: BOOTSTRAP_ADMIN_EMAIL,
          ownerUid: user.uid,
          ownerEmail: safeEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(memberRef, {
          uid: user.uid,
          workspaceId: DEFAULT_WORKSPACE_ID,
          displayName: safeDisplayName,
          role: 'admin',
          branchId: resolvedBranch,
          addedByUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } else if (!existingMember.exists()) {
        await setDoc(memberRef, {
          uid: user.uid,
          workspaceId: DEFAULT_WORKSPACE_ID,
          displayName: safeDisplayName,
          role: 'admin',
          branchId: resolvedBranch,
          addedByUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const mData = existingMember.data();
        if (mData?.role) resolvedRole = mData.role as UserRole;
        if (mData?.branchId) resolvedBranch = mData.branchId as BranchId;
      }

      return {
        isBootstrapAdmin: true,
        isMember: true,
        isSuspended: false,
        role: resolvedRole,
        branchId: resolvedBranch,
        displayName: resolvedName,
        alertPreferences,
      };
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `workspaces/${DEFAULT_WORKSPACE_ID}`
      );
    }
  }

  // 4. Non-admin membership check (allowed by isOwner(memberUid) rule)
  try {
    const memberSnap = await getDoc(memberRef);
    if (memberSnap.exists()) {
      const mData = memberSnap.data();
      const isSuspended = mData.status === 'suspended';
      return {
        isBootstrapAdmin: false,
        isMember: !isSuspended,
        isSuspended,
        role: (mData.role as UserRole) || resolvedRole,
        branchId: (mData.branchId as BranchId) || resolvedBranch,
        displayName: mData.displayName || resolvedName,
        territory: typeof mData.territory === 'string' ? mData.territory : undefined,
        employeeCode: typeof mData.employeeCode === 'string' ? mData.employeeCode : undefined,
        alertPreferences,
      };
    }
    return {
      isBootstrapAdmin: false,
      isMember: false,
      isSuspended: false,
      role: resolvedRole,
      branchId: resolvedBranch,
      displayName: resolvedName,
      alertPreferences,
    };
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.GET,
      `workspaces/${DEFAULT_WORKSPACE_ID}/members/${user.uid}`
    );
  }
}

export async function updateOwnUserPreferences(
  user: User,
  updates: { displayName?: string; branchId?: BranchId }
): Promise<void> {
  const profilePath = `users/${user.uid}`;
  const profileRef = doc(db, 'users', user.uid);
  const memberRef = doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'members', user.uid);

  const safeUpdates = stripUndefinedDeep({
    ...(updates.displayName ? { displayName: updates.displayName.slice(0, 120) } : {}),
    ...(updates.branchId ? { branchId: updates.branchId } : {}),
    updatedAt: serverTimestamp(),
  });

  try {
    await updateDoc(profileRef, safeUpdates);
    const memberSnap = await getDoc(memberRef);
    if (memberSnap.exists()) {
      await updateDoc(memberRef, safeUpdates);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, profilePath);
  }
}

/**
 * Persists user push-email alert preferences in Firestore.
 * Non-PII toggle flags are written to /users/{uid}; recipient email is isolated in /users/{uid}/private/info.
 */
export async function updateOwnOrderAlertPreferences(
  user: User,
  prefs: SalesOrderAlertPreferences
): Promise<SalesOrderAlertPreferences> {
  const normalized = normalizeOrderAlertPreferences(
    {
      salesOrderAlertsEnabled: prefs.enabled,
      salesOrderEmailAlertsEnabled: prefs.emailAlertsEnabled,
      salesOrderBrowserPushEnabled: prefs.browserPushEnabled,
      salesOrderMonitorIntervalMinutes: prefs.monitorIntervalMinutes,
      alertRecipientEmail: prefs.recipientEmail,
    },
    user.email || BOOTSTRAP_ADMIN_EMAIL
  );

  const profilePath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/info`;
  const profileRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'info');

  try {
    await updateDoc(profileRef, {
      salesOrderAlertsEnabled: normalized.enabled,
      salesOrderEmailAlertsEnabled: normalized.emailAlertsEnabled,
      salesOrderBrowserPushEnabled: normalized.browserPushEnabled,
      salesOrderMonitorIntervalMinutes: normalized.monitorIntervalMinutes,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, profilePath);
  }

  if (isValidAlertEmail(normalized.recipientEmail)) {
    try {
      await updateDoc(privateRef, {
        alertRecipientEmail: normalized.recipientEmail.slice(0, 254),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, privatePath);
    }
  }

  return normalized;
}

/**
 * Subscribes to all 10 workspace ERP subcollections in real time.
 * Non-admin members filter by ownerUid to satisfy Zero-Trust allow list rules.
 */
export function subscribeWorkspaceErpData(
  user: User,
  onUpdate: (partial: Partial<ErpCollectionsSnapshot>) => void,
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

  const subscribeCol = <K extends keyof ErpCollectionsSnapshot>(
    colName: string,
    stateKey: K,
    sortFn?: (a: any, b: any) => number,
    maxDocs?: number
  ) => {
    const colPath = `workspaces/${DEFAULT_WORKSPACE_ID}/${colName}`;
    return onSnapshot(
      makeQuery(colName, maxDocs),
      (snapshot) => {
        const items = snapshot.docs.map((d) =>
          serializeFirestoreDoc(d.id, d.data(), true, colName)
        );
        if (sortFn) items.sort(sortFn);
        onUpdate({ [stateKey]: items } as Partial<ErpCollectionsSnapshot>);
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

  const workspaceConfigUnsub = onSnapshot(
    doc(db, 'workspaces', DEFAULT_WORKSPACE_ID),
    (snap) => {
      if (snap.exists()) {
        onUpdate({
          governanceConfig: normalizeGovernanceConfig(snap.data() as Record<string, unknown>),
        });
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, `workspaces/${DEFAULT_WORKSPACE_ID}`);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  // Customers subscription: for non-admin members, merge owned + assignedAgentUid docs
  const subscribeCustomers = (): Unsubscribe => {
    const colPath = `workspaces/${DEFAULT_WORKSPACE_ID}/customers`;
    const sortCustomers = (items: CustomerRecord[]) =>
      items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    if (isAdmin) {
      return onSnapshot(
        wsCol('customers'),
        (snap) => {
          const items = snap.docs.map((d) =>
            serializeFirestoreDoc<CustomerRecord>(d.id, d.data(), true, 'customers')
          );
          onUpdate({ customers: sortCustomers(items) });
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

    const ownedMap = new Map<string, CustomerRecord>();
    const assignedMap = new Map<string, CustomerRecord>();
    const emitMerged = () => {
      const merged = new Map<string, CustomerRecord>();
      for (const [k, v] of ownedMap.entries()) merged.set(k, v);
      for (const [k, v] of assignedMap.entries()) merged.set(k, v);
      onUpdate({ customers: sortCustomers(Array.from(merged.values())) });
    };

    const unsubOwned = onSnapshot(
      query(wsCol('customers'), where('ownerUid', '==', user.uid)),
      (snap) => {
        ownedMap.clear();
        for (const d of snap.docs) {
          ownedMap.set(
            d.id,
            serializeFirestoreDoc<CustomerRecord>(d.id, d.data(), true, 'customers')
          );
        }
        emitMerged();
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, colPath);
        } catch (wrapped) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );

    const unsubAssigned = onSnapshot(
      query(wsCol('customers'), where('assignedAgentUid', '==', user.uid)),
      (snap) => {
        assignedMap.clear();
        for (const d of snap.docs) {
          assignedMap.set(
            d.id,
            serializeFirestoreDoc<CustomerRecord>(d.id, d.data(), true, 'customers')
          );
        }
        emitMerged();
      },
      () => {
        // Ignore secondary listener error if no assigned customers exist yet
      }
    );

    return () => {
      unsubOwned();
      unsubAssigned();
    };
  };

  const unsubscribers: Unsubscribe[] = [
    workspaceConfigUnsub,
    subscribeCol('salesOrders', 'salesOrders', (a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    ),
    subscribeCustomers(),
    subscribeCol('bankChecks', 'checks', (a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    ),
    subscribeCol('depositSlips', 'depositSlips', (a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    ),
    subscribeCol('settlementProposals', 'settlementProposals', (a, b) =>
      String(b.encodedAt || b.createdAt || '').localeCompare(
        String(a.encodedAt || a.createdAt || '')
      )
    ),
    subscribeCol('customerLedger', 'customerLedger', (a, b) =>
      String(b.date || '').localeCompare(String(a.date || ''))
    ),
    subscribeCol('legacySyncJobs', 'legacyJobs', (a, b) =>
      String(b.scheduledAt || '').localeCompare(String(a.scheduledAt || ''))
    ),
    subscribeCol('deliveryTrucks', 'trucks', (a, b) =>
      String(a.plateNumber || '').localeCompare(String(b.plateNumber || ''))
    ),
    subscribeCol('deliveryTrips', 'trips', (a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    ),
    subscribeCol('stockTransfers', 'transfers', (a, b) =>
      String(b.dispatchedAt || b.createdAt || '').localeCompare(
        String(a.dispatchedAt || a.createdAt || '')
      )
    ),
    subscribeCol(
      'inboundEmails',
      'inboundEmails',
      (a, b) => String(b.receivedAt || b.createdAt || '').localeCompare(String(a.receivedAt || a.createdAt || '')),
      200
    ),
    subscribeCol(
      'mappingRules',
      'mappingRules',
      (a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')),
      200
    ),
    subscribeCol(
      'aiAuditLogs',
      'aiAuditLogs',
      (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      300
    ),
  ];

  return () => {
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}

// --- SALES ORDERS ---

export function normalizeSalesOrderPayload(order: SalesOrder, docId: string) {
  const safeClientCompany = cleanRequiredString(
    order.clientCompany || order.clientName,
    'Commercial Client',
    200
  );
  const safeClientName = cleanRequiredString(order.clientName, safeClientCompany, 160);
  const branchId: BranchId = order.branchId === 'gensan' ? 'gensan' : 'davao_main';
  const safeLineItems = Array.isArray(order.lineItems)
    ? order.lineItems.slice(0, 100).map((item, idx) => ({
        id: cleanRequiredString(item?.id, `li_${idx + 1}`, 64),
        itemCode: cleanRequiredString(item?.itemCode, `ITEM-${String(idx + 1).padStart(3, '0')}`, 64),
        description: cleanRequiredString(item?.description, 'Commercial Goods', 300),
        quantity: cleanNonNegativeNumber(item?.quantity, 0),
        uom: cleanRequiredString(item?.uom, 'pcs', 32),
        unitPrice: cleanNonNegativeNumber(item?.unitPrice, 0),
        lineTotal: cleanNonNegativeNumber(item?.lineTotal, 0),
      }))
    : [];

  return stripUndefinedDeep({
    id: docId,
    orderNumber: cleanRequiredString(order.orderNumber, `SO-${Date.now()}`, 64),
    clientPoNumber: cleanOptionalNonEmptyString(order.clientPoNumber, 64),
    clientName: safeClientName,
    clientCompany: safeClientCompany,
    clientEmail: cleanOptionalNonEmptyString(order.clientEmail, 254),
    clientPhone: cleanOptionalNonEmptyString(order.clientPhone, 40),
    deliveryAddress: cleanOptionalNonEmptyString(order.deliveryAddress, 400),
    city: cleanOptionalNonEmptyString(order.city, 100),
    stateOrProvince: cleanOptionalNonEmptyString(order.stateOrProvince, 100),
    postalCode: cleanOptionalNonEmptyString(order.postalCode, 20),
    orderDate: cleanRequiredString(order.orderDate, new Date().toISOString().split('T')[0], 40),
    requestedDeliveryDate: cleanOptionalNonEmptyString(order.requestedDeliveryDate, 40),
    paymentTerms: cleanRequiredString(order.paymentTerms, '30 Days Net', 120),
    status: cleanEnum(order.status, VALID_SALES_ORDER_STATUSES, 'encoded'),
    sourceEmailId: cleanOptionalNonEmptyString(order.sourceEmailId, 128),
    sourceEmailSubject: cleanOptionalNonEmptyString(order.sourceEmailSubject, 300),
    sourceEmailFrom: cleanOptionalNonEmptyString(order.sourceEmailFrom, 254),
    sourceEmailDate: cleanOptionalNonEmptyString(order.sourceEmailDate, 64),
    emailSnippet: cleanOptionalNonEmptyString(order.emailSnippet, 1000),
    lineItems: safeLineItems,
    subtotal: cleanNonNegativeNumber(order.subtotal, 0),
    vatRate: cleanNonNegativeNumber(order.vatRate, 0.12),
    taxAmount: cleanNonNegativeNumber(order.taxAmount, 0),
    discountAmount: cleanNonNegativeNumber(order.discountAmount, 0),
    totalAmount: cleanNonNegativeNumber(order.totalAmount, 0),
    branchId,
    warehouseCode: cleanRequiredString(
      order.warehouseCode,
      BRANCHES[branchId].warehouseCode,
      32
    ),
    withholdingTaxRate: cleanOptionalNumber(order.withholdingTaxRate),
    withholdingTaxAmount: cleanOptionalNumber(order.withholdingTaxAmount),
    netReceivableAmount: cleanOptionalNumber(order.netReceivableAmount),
    bir2307Status: cleanOptionalNonEmptyString(order.bir2307Status, 40),
    bir2307CertificateNumber: cleanOptionalNonEmptyString(order.bir2307CertificateNumber, 100),
    bir2307ReceivedAt: cleanOptionalNonEmptyString(order.bir2307ReceivedAt, 64),
    version:
      typeof order.version === 'number' && Number.isFinite(order.version)
        ? Math.max(1, Math.min(999, Math.round(order.version)))
        : undefined,
    amendedFromOrderId: cleanOptionalNonEmptyString(order.amendedFromOrderId, 128),
    amendmentReason: cleanOptionalNonEmptyString(order.amendmentReason, 300),
    stockReservationExpiresAt: cleanOptionalNonEmptyString(order.stockReservationExpiresAt, 40),
    approvalRequiredTier: order.approvalRequiredTier
      ? cleanEnum(order.approvalRequiredTier, VALID_APPROVAL_TIERS, 'standard')
      : undefined,
    encodedBy: cleanOptionalNonEmptyString(order.encodedBy, 120),
    encodedByUid: cleanOptionalNonEmptyString(order.encodedByUid, 128),
    approvedBy: cleanOptionalNonEmptyString(order.approvedBy, 120),
    approvedByUid: cleanOptionalNonEmptyString(order.approvedByUid, 128),
    approvedAt: cleanOptionalNonEmptyString(order.approvedAt, 64),
    creditHoldReason: cleanOptionalNonEmptyString(order.creditHoldReason, 500),
    creditApprovedBy: cleanOptionalNonEmptyString(order.creditApprovedBy, 160),
    creditApprovedAt: cleanOptionalNonEmptyString(order.creditApprovedAt, 64),
    validationFlags: Array.isArray(order.validationFlags)
      ? order.validationFlags.slice(0, 20).map((f) => ({
          type: cleanRequiredString(f?.type, 'unusual_order', 64),
          severity:
            f?.severity === 'critical' || f?.severity === 'warning' || f?.severity === 'info'
              ? f.severity
              : 'warning',
          message: cleanRequiredString(f?.message, 'Order control alert', 300),
          ...(f?.details ? { details: cleanOptionalNonEmptyString(f.details, 400) } : {}),
        }))
      : undefined,
    statusHistory: Array.isArray(order.statusHistory)
      ? order.statusHistory.slice(-30).map((h) => ({
          status: cleanEnum(h?.status, VALID_SALES_ORDER_STATUSES, 'encoded'),
          changedBy: cleanRequiredString(h?.changedBy, 'Staff Member', 120),
          ...(h?.changedByUid ? { changedByUid: cleanOptionalNonEmptyString(h.changedByUid, 128) } : {}),
          branchId: h?.branchId === 'gensan' ? 'gensan' : 'davao_main',
          timestamp: cleanRequiredString(h?.timestamp, new Date().toISOString(), 64),
          ...(h?.reason ? { reason: cleanOptionalNonEmptyString(h.reason, 300) } : {}),
        }))
      : undefined,
    fieldConfidences:
      order.fieldConfidences && typeof order.fieldConfidences === 'object'
        ? Object.fromEntries(
            Object.entries(order.fieldConfidences as FieldConfidenceMap)
              .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
              .map(([k, v]) => [k, Math.max(0, Math.min(100, Math.round(v as number)))])
          )
        : undefined,
    legacySyncStatus: cleanOptionalNonEmptyString(order.legacySyncStatus, 40),
    legacyDocumentNumber: cleanOptionalNonEmptyString(order.legacyDocumentNumber, 64),
    legacyKeyedAt: cleanOptionalNonEmptyString(order.legacyKeyedAt, 64),
    legacyIdempotencyKey: cleanOptionalNonEmptyString(order.legacyIdempotencyKey, 160),
    amountCentavos: cleanOptionalNumber(order.amountCentavos),
    notes: cleanOptionalNonEmptyString(order.notes, 2000),
    encodedAt: cleanOptionalNonEmptyString(order.encodedAt, 64),
  });
}

export async function upsertSalesOrderInFirestore(
  user: User,
  order: SalesOrder,
  isUpdate: boolean
): Promise<SalesOrder> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(order.id, 'so');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/salesOrders/${docId}`;
  const normalized = normalizeSalesOrderPayload(order, docId);

  try {
    if (isUpdate) {
      const updatePayload = buildUpdatePayload(normalized, [
        'id',
        'workspaceId',
        'ownerUid',
        'createdAt',
        'sourceEmailId',
        'sourceEmailSubject',
        'sourceEmailFrom',
        'sourceEmailDate',
        'emailSnippet',
        'encodedAt',
      ]);
      await updateDoc(wsDoc('salesOrders', docId), updatePayload);
    } else {
      await setDoc(wsDoc('salesOrders', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...order, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function batchCreateSalesOrdersInFirestore(
  user: User,
  orders: SalesOrder[]
): Promise<SalesOrder[]> {
  const uid = currentUid(user);
  const chunkSize = 400;
  const saved: SalesOrder[] = [];

  try {
    for (let i = 0; i < orders.length; i += chunkSize) {
      const slice = orders.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const order of slice) {
        const docId = sanitizeFirestoreId(order.id, 'so');
        const normalized = normalizeSalesOrderPayload(order, docId);
        batch.set(wsDoc('salesOrders', docId), {
          ...normalized,
          workspaceId: DEFAULT_WORKSPACE_ID,
          ownerUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        saved.push({ ...order, id: docId });
      }
      await batch.commit();
    }
    return saved;
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `workspaces/${DEFAULT_WORKSPACE_ID}/salesOrders`
    );
  }
}

export async function deleteSalesOrderInFirestore(orderId: string): Promise<void> {
  const docId = sanitizeFirestoreId(orderId, 'so');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/salesOrders/${docId}`;
  try {
    await deleteDoc(wsDoc('salesOrders', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- CUSTOMERS ---

export function normalizeCustomerPayload(customer: CustomerRecord, docId: string) {
  const rawLimit = cleanOptionalNumber(customer.creditLimit);
  const safeCreditLimit = rawLimit !== undefined && rawLimit >= 0 ? rawLimit : undefined;
  const safeDomains = Array.isArray(customer.authorizedDomains)
    ? customer.authorizedDomains
        .map((d) => String(d || '').trim().toLowerCase().replace(/^@/, '').slice(0, 160))
        .filter((d) => d.length > 0)
        .slice(0, 20)
    : undefined;
  const safeContractPrices = Array.isArray(customer.contractPrices)
    ? customer.contractPrices
        .filter((cp) => cp && String(cp.sku || '').trim().length > 0)
        .slice(0, 100)
        .map((cp) => ({
          sku: cleanRequiredString(cp.sku, 'SKU', 64),
          ...(cp.description ? { description: cleanOptionalNonEmptyString(cp.description, 200) } : {}),
          uom: cleanRequiredString(cp.uom, 'pcs', 32),
          contractPrice: cleanNonNegativeNumber(cp.contractPrice, 0),
        }))
    : undefined;

  return stripUndefinedDeep({
    id: docId,
    fullName: cleanRequiredString(customer.fullName, 'Unnamed Customer', 200),
    email: cleanOptionalString(customer.email, 254),
    phone: cleanOptionalString(customer.phone, 40),
    streetAddress: cleanOptionalString(customer.streetAddress, 400),
    city: cleanOptionalString(customer.city, 100),
    stateOrProvince: cleanOptionalString(customer.stateOrProvince, 100),
    postalCode: cleanOptionalString(customer.postalCode, 20),
    idType: cleanOptionalString(customer.idType, 100),
    idNumber: cleanOptionalString(customer.idNumber, 100),
    dateOfBirth: cleanOptionalString(customer.dateOfBirth, 40),
    notes: cleanOptionalString(customer.notes, 2000),
    creditLimit: safeCreditLimit,
    authorizedDomains: safeDomains,
    contractPrices: safeContractPrices,
    confidenceScore: cleanOptionalNumber(customer.confidenceScore),
    documentSummary: cleanOptionalNonEmptyString(customer.documentSummary, 1000),
    sourceDocument:
      customer.sourceDocument && typeof customer.sourceDocument === 'object'
        ? customer.sourceDocument
        : undefined,
    assignedAgentUid: cleanOptionalString(customer.assignedAgentUid, 128),
    assignedAgentName: cleanOptionalString(customer.assignedAgentName, 120),
    assignedTerritory: cleanOptionalString(customer.assignedTerritory, 120),
    assignedBranchId:
      customer.assignedBranchId === 'gensan' || customer.assignedBranchId === 'davao_main'
        ? customer.assignedBranchId
        : undefined,
    collectionFrequency:
      customer.collectionFrequency &&
      (['weekly', 'biweekly', 'monthly', 'per_invoice'] as const).includes(
        customer.collectionFrequency
      )
        ? customer.collectionFrequency
        : undefined,
    assignedAt: cleanOptionalString(customer.assignedAt, 64),
  });
}

export async function upsertCustomerInFirestore(
  user: User,
  customer: CustomerRecord,
  isUpdate: boolean,
  options?: { isAssignedAgentOnly?: boolean }
): Promise<CustomerRecord> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(customer.id, 'cust');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/customers/${docId}`;
  const normalized = normalizeCustomerPayload(customer, docId);

  try {
    if (isUpdate) {
      if (options?.isAssignedAgentOnly && !isBootstrapAdminUser(user)) {
        // Tier 2 assigned-agent update: only allowed profile/contact fields
        const tier2Payload = stripUndefinedDeep({
          fullName: normalized.fullName,
          email: normalized.email,
          phone: normalized.phone,
          streetAddress: normalized.streetAddress,
          city: normalized.city,
          stateOrProvince: normalized.stateOrProvince,
          postalCode: normalized.postalCode,
          notes: normalized.notes,
          updatedAt: serverTimestamp(),
        });
        await updateDoc(wsDoc('customers', docId), tier2Payload);
      } else {
        const updatePayload = buildUpdatePayload(normalized, [
          'id',
          'workspaceId',
          'ownerUid',
          'createdAt',
        ]);
        await updateDoc(wsDoc('customers', docId), updatePayload);
      }
    } else {
      await setDoc(wsDoc('customers', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...customer, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function batchUpsertCustomersInFirestore(
  user: User,
  customers: CustomerRecord[]
): Promise<void> {
  const uid = currentUid(user);
  const chunkSize = 400;
  try {
    for (let i = 0; i < customers.length; i += chunkSize) {
      const slice = customers.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const cust of slice) {
        const docId = sanitizeFirestoreId(cust.id, 'cust');
        const normalized = normalizeCustomerPayload(cust, docId);
        batch.set(wsDoc('customers', docId), {
          ...normalized,
          workspaceId: DEFAULT_WORKSPACE_ID,
          ownerUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `workspaces/${DEFAULT_WORKSPACE_ID}/customers`
    );
  }
}

export async function deleteCustomerInFirestore(customerId: string): Promise<void> {
  const docId = sanitizeFirestoreId(customerId, 'cust');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/customers/${docId}`;
  try {
    await deleteDoc(wsDoc('customers', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- BANK CHECKS & DEPOSIT SLIPS ---

export function normalizeCheckPayload(check: BankCheckRecord, docId: string) {
  const rawAmount = Number(check.amount);
  const safeAmount = Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : 0.01;
  const branchId: BranchId | undefined =
    check.branchId === 'gensan' || check.branchId === 'davao_main' ? check.branchId : undefined;

  return stripUndefinedDeep({
    id: docId,
    bankName: cleanRequiredString(check.bankName, 'Unknown Bank', 160),
    branch: cleanOptionalString(check.branch, 160),
    checkNumber: cleanRequiredString(check.checkNumber, `CHK-${Date.now()}`, 64),
    accountNumber: cleanOptionalString(check.accountNumber, 64),
    checkDate: cleanRequiredString(check.checkDate, new Date().toISOString().split('T')[0], 40),
    payee: cleanRequiredString(check.payee, 'PRIME CHOICE MARKETING CORPORATION', 200),
    amount: safeAmount,
    amountInWords: cleanOptionalString(check.amountInWords, 300),
    issuerName: cleanOptionalString(check.issuerName, 200),
    status: cleanEnum(check.status, VALID_CHECK_STATUSES, 'undeposited'),
    depositSlipId: cleanOptionalNonEmptyString(check.depositSlipId, 128),
    depositDate: cleanOptionalNonEmptyString(check.depositDate, 40),
    remarks: cleanOptionalNonEmptyString(check.remarks, 1000),
    confidenceScore: cleanOptionalNumber(check.confidenceScore),
    branchId,
    custodyStatus: check.custodyStatus
      ? cleanEnum(check.custodyStatus, VALID_CUSTODY_STATUSES, 'cashier_vault')
      : undefined,
    collectedByAgentName: cleanOptionalNonEmptyString(check.collectedByAgentName, 160),
    matchedWithOrder:
      typeof check.matchedWithOrder === 'boolean' ? check.matchedWithOrder : undefined,
    matchedSalesOrderId: cleanOptionalNonEmptyString(check.matchedSalesOrderId, 128),
    sourceDocument:
      check.sourceDocument && typeof check.sourceDocument === 'object'
        ? check.sourceDocument
        : undefined,
  });
}

export async function upsertBankCheckInFirestore(
  user: User,
  check: BankCheckRecord,
  isUpdate: boolean
): Promise<BankCheckRecord> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(check.id, 'chk');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/bankChecks/${docId}`;
  const normalized = normalizeCheckPayload(check, docId);

  try {
    if (isUpdate) {
      const updatePayload = buildUpdatePayload(normalized, [
        'id',
        'workspaceId',
        'ownerUid',
        'createdAt',
      ]);
      await updateDoc(wsDoc('bankChecks', docId), updatePayload);
    } else {
      await setDoc(wsDoc('bankChecks', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...check, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteBankCheckInFirestore(checkId: string): Promise<void> {
  const docId = sanitizeFirestoreId(checkId, 'chk');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/bankChecks/${docId}`;
  try {
    await deleteDoc(wsDoc('bankChecks', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createDepositSlipAndMarkChecksInFirestore(
  user: User,
  slip: DepositSlipRecord,
  checkIds: string[]
): Promise<DepositSlipRecord> {
  const uid = currentUid(user);
  const slipDocId = sanitizeFirestoreId(slip.id, 'dep');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/depositSlips/${slipDocId}`;
  const safeChecks = Array.isArray(slip.checks) ? slip.checks.slice(0, 50) : [];

  const normalizedSlip = stripUndefinedDeep({
    id: slipDocId,
    slipNumber: cleanRequiredString(slip.slipNumber, slipDocId, 64),
    bankName: cleanRequiredString(slip.bankName, 'Metropolitan Bank & Trust Co.', 160),
    targetBranch: cleanOptionalString(slip.targetBranch, 160),
    accountName: cleanRequiredString(slip.accountName, WORKSPACE_DISPLAY_NAME, 200),
    accountNumber: cleanRequiredString(slip.accountNumber, '0000-0000-00', 64),
    accountType: cleanOptionalString(slip.accountType, 64),
    depositDate: cleanRequiredString(slip.depositDate, new Date().toISOString().split('T')[0], 40),
    currency: cleanOptionalString(slip.currency || 'PHP', 10),
    checks: safeChecks,
    checkCount: Math.max(1, safeChecks.length),
    totalChecksAmount: cleanNonNegativeNumber(slip.totalChecksAmount, 0),
    totalAmountInWords: cleanOptionalString(slip.totalAmountInWords, 300),
    depositorName: cleanOptionalString(slip.depositorName || user.displayName || '', 160),
    depositorPhone: cleanOptionalString(slip.depositorPhone, 40),
    status: cleanEnum(slip.status, VALID_DEPOSIT_SLIP_STATUSES, 'submitted'),
    workspaceId: DEFAULT_WORKSPACE_ID,
    ownerUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    const batch = writeBatch(db);
    batch.set(wsDoc('depositSlips', slipDocId), normalizedSlip);
    for (const rawCheckId of checkIds) {
      const cid = sanitizeFirestoreId(rawCheckId, 'chk');
      batch.update(wsDoc('bankChecks', cid), {
        status: 'deposited',
        custodyStatus: 'deposited',
        depositSlipId: slipDocId,
        depositDate: normalizedSlip.depositDate,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return { ...slip, id: slipDocId };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// --- AR SETTLEMENTS & LEDGER ---

function normalizeProposalPayload(proposal: PaymentMatchProposal, docId: string) {
  const branchId: BranchId = proposal.branchId === 'gensan' ? 'gensan' : 'davao_main';
  return stripUndefinedDeep({
    id: docId,
    paymentReference: cleanRequiredString(proposal.paymentReference, docId, 160),
    paymentMethod: cleanEnum(proposal.paymentMethod, VALID_PAYMENT_METHODS, 'check'),
    checkId: cleanOptionalNonEmptyString(proposal.checkId, 128),
    checkNumber: cleanOptionalNonEmptyString(proposal.checkNumber, 64),
    payerName: cleanRequiredString(proposal.payerName || proposal.payerCompany, 'Payer', 160),
    payerCompany: cleanRequiredString(
      proposal.payerCompany || proposal.payerName,
      'Client Company',
      200
    ),
    paymentAmount: cleanNonNegativeNumber(proposal.paymentAmount, 0),
    branchId,
    bankName: cleanOptionalNonEmptyString(proposal.bankName, 160),
    allocations: Array.isArray(proposal.allocations) ? proposal.allocations.slice(0, 30) : [],
    totalAppliedAmount: cleanNonNegativeNumber(proposal.totalAppliedAmount, 0),
    unappliedAmount: cleanNonNegativeNumber(proposal.unappliedAmount, 0),
    matchType: cleanEnum(proposal.matchType, VALID_MATCH_TYPES, 'exact_single'),
    matchConfidence: Math.min(100, cleanNonNegativeNumber(proposal.matchConfidence, 0)),
    matchReason: cleanOptionalNonEmptyString(proposal.matchReason, 1000),
    totalWithholdingTax: cleanNonNegativeNumber(proposal.totalWithholdingTax, 0),
    bir2307Status: cleanEnum(proposal.bir2307Status, VALID_BIR2307_STATUSES, 'not_applicable'),
    bir2307CertificateNumber: cleanOptionalNonEmptyString(proposal.bir2307CertificateNumber, 100),
    bir2307ReceivedDate: cleanOptionalNonEmptyString(proposal.bir2307ReceivedDate, 40),
    requiresFourEyesApproval: Boolean(proposal.requiresFourEyesApproval),
    status: cleanEnum(proposal.status, VALID_PROPOSAL_STATUSES, 'proposed'),
    encodedBy: cleanRequiredString(proposal.encodedBy, 'Staff Member', 160),
    encodedAt: cleanOptionalNonEmptyString(proposal.encodedAt, 64),
    firstApprover: cleanOptionalNonEmptyString(proposal.firstApprover, 160),
    firstApprovedAt: cleanOptionalNonEmptyString(proposal.firstApprovedAt, 64),
    secondApprover: cleanOptionalNonEmptyString(proposal.secondApprover, 160),
    secondApprovedAt: cleanOptionalNonEmptyString(proposal.secondApprovedAt, 64),
    reversalReason: cleanOptionalNonEmptyString(proposal.reversalReason, 500),
    reversedAt: cleanOptionalNonEmptyString(proposal.reversedAt, 64),
    notes: cleanOptionalNonEmptyString(proposal.notes, 1000),
  });
}

export async function upsertSettlementProposalInFirestore(
  user: User,
  proposal: PaymentMatchProposal,
  isUpdate: boolean
): Promise<PaymentMatchProposal> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(proposal.id, 'prop');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/settlementProposals/${docId}`;
  const normalized = normalizeProposalPayload(proposal, docId);

  try {
    if (isUpdate) {
      const updatePayload = buildUpdatePayload(normalized, [
        'id',
        'workspaceId',
        'ownerUid',
        'createdAt',
        'encodedBy',
        'encodedAt',
      ]);
      await updateDoc(wsDoc('settlementProposals', docId), updatePayload);
    } else {
      await setDoc(wsDoc('settlementProposals', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...proposal, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function atomicPostSettlementAndLedgerInFirestore(
  user: User,
  postedProposal: PaymentMatchProposal,
  newLedgerEntries: CustomerLedgerEntry[]
): Promise<void> {
  const uid = currentUid(user);
  const propId = sanitizeFirestoreId(postedProposal.id, 'prop');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/settlementProposals/${propId}`;

  try {
    const batch = writeBatch(db);
    const propUpdate = buildUpdatePayload(normalizeProposalPayload(postedProposal, propId), [
      'id',
      'workspaceId',
      'ownerUid',
      'createdAt',
      'encodedBy',
      'encodedAt',
    ]);
    batch.update(wsDoc('settlementProposals', propId), propUpdate);

    for (const entry of newLedgerEntries) {
      const entryId = sanitizeFirestoreId(entry.id, 'led');
      const entryBranch: BranchId = entry.branchId === 'gensan' ? 'gensan' : 'davao_main';
      batch.set(
        wsDoc('customerLedger', entryId),
        stripUndefinedDeep({
          id: entryId,
          customerId: cleanOptionalNonEmptyString(entry.customerId, 128),
          customerName: cleanRequiredString(entry.customerName || entry.companyName, 'Customer', 160),
          companyName: cleanRequiredString(entry.companyName || entry.customerName, 'Company', 200),
          branchId: entryBranch,
          date: cleanRequiredString(entry.date, new Date().toISOString().split('T')[0], 40),
          referenceNumber: cleanRequiredString(entry.referenceNumber, entryId, 128),
          entryType: cleanEnum(entry.entryType, VALID_LEDGER_ENTRY_TYPES, 'payment_check'),
          debit: cleanNonNegativeNumber(entry.debit, 0),
          credit: cleanNonNegativeNumber(entry.credit, 0),
          balance: cleanNonNegativeNumber(entry.balance, 0),
          description: cleanRequiredString(entry.description, 'AR Settlement Entry', 500),
          isReversed: typeof entry.isReversed === 'boolean' ? entry.isReversed : undefined,
          workspaceId: DEFAULT_WORKSPACE_ID,
          ownerUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// --- LEGACY BOT JOBS ---

export async function upsertLegacySyncJobInFirestore(
  user: User,
  job: LegacySyncJob,
  isUpdate: boolean
): Promise<LegacySyncJob> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(job.id, 'bot');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/legacySyncJobs/${docId}`;
  const branchId: BranchId = job.branchId === 'gensan' ? 'gensan' : 'davao_main';
  const normalized = stripUndefinedDeep({
    id: docId,
    salesOrderId: cleanRequiredString(job.salesOrderId, docId, 128),
    orderNumber: cleanRequiredString(job.orderNumber, docId, 64),
    clientPoNumber: cleanOptionalNonEmptyString(job.clientPoNumber, 64),
    clientCompany: cleanRequiredString(job.clientCompany, 'Client', 200),
    totalAmount: cleanNonNegativeNumber(job.totalAmount, 0),
    branchId,
    idempotencyKey: cleanRequiredString(job.idempotencyKey, docId, 160),
    status: cleanEnum(job.status, VALID_LEGACY_JOB_STATUSES, 'queued'),
    executionMode: job.executionMode === 'live_keying' ? 'live_keying' : 'dry_run',
    legacyDocumentNumber: cleanOptionalNonEmptyString(job.legacyDocumentNumber, 64),
    readbackOrderTotal: cleanOptionalNumber(job.readbackOrderTotal),
    totalsMatchVerified: Boolean(job.totalsMatchVerified),
    retryCount: cleanNonNegativeNumber(job.retryCount, 0),
    haltReason: cleanOptionalNonEmptyString(job.haltReason, 500),
    lastErrorMessage: cleanOptionalNonEmptyString(
      (job as unknown as { lastErrorMessage?: string }).lastErrorMessage,
      500
    ),
    scheduledAt: cleanOptionalNonEmptyString(job.scheduledAt, 64),
    startedAt: cleanOptionalNonEmptyString(job.startedAt, 64),
    completedAt: cleanOptionalNonEmptyString(job.completedAt, 64),
    stepLogs: Array.isArray(job.stepLogs) ? job.stepLogs.slice(-50) : [],
  });

  try {
    if (isUpdate) {
      const updatePayload = buildUpdatePayload(normalized, [
        'id',
        'workspaceId',
        'ownerUid',
        'createdAt',
        'salesOrderId',
        'orderNumber',
        'clientCompany',
        'totalAmount',
        'branchId',
        'idempotencyKey',
        'scheduledAt',
      ]);
      await updateDoc(wsDoc('legacySyncJobs', docId), updatePayload);
    } else {
      await setDoc(wsDoc('legacySyncJobs', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...job, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

// --- LOGISTICS: TRUCKS, TRIPS, STOCK TRANSFERS ---

export async function upsertDeliveryTruckInFirestore(
  user: User,
  truck: DeliveryTruck,
  isUpdate: boolean
): Promise<DeliveryTruck> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(truck.id, 'trk');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/deliveryTrucks/${docId}`;
  const assignedBranch: BranchId = truck.assignedBranch === 'gensan' ? 'gensan' : 'davao_main';
  const normalized = stripUndefinedDeep({
    id: docId,
    plateNumber: cleanRequiredString(truck.plateNumber, 'PLATE-TBD', 32),
    model: cleanRequiredString(truck.model, 'Delivery Truck', 120),
    maxWeightKg: Math.max(1, cleanNonNegativeNumber(truck.maxWeightKg, 1000)),
    maxVolumeCbm: Math.max(0.5, cleanNonNegativeNumber(truck.maxVolumeCbm, 5)),
    assignedBranch,
    driverName: cleanRequiredString(truck.driverName, 'Assigned Driver', 120),
    helperName: cleanOptionalString(truck.helperName, 120),
    status: cleanEnum(truck.status, VALID_TRUCK_STATUSES, 'available'),
  });

  try {
    if (isUpdate) {
      const updatePayload = buildUpdatePayload(normalized, [
        'id',
        'workspaceId',
        'ownerUid',
        'createdAt',
      ]);
      await updateDoc(wsDoc('deliveryTrucks', docId), updatePayload);
    } else {
      await setDoc(wsDoc('deliveryTrucks', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...truck, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function upsertDeliveryTripInFirestore(
  user: User,
  trip: DeliveryTrip,
  isUpdate: boolean
): Promise<DeliveryTrip> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(trip.id, 'trip');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/deliveryTrips/${docId}`;
  const branchId: BranchId = trip.branchId === 'gensan' ? 'gensan' : 'davao_main';
  const normalized = stripUndefinedDeep({
    id: docId,
    tripNumber: cleanRequiredString(trip.tripNumber, docId, 64),
    branchId,
    truckId: cleanRequiredString(trip.truckId, 'truck', 128),
    truckPlate: cleanRequiredString(trip.truckPlate, 'N/A', 32),
    truckModel: cleanRequiredString(trip.truckModel, 'Truck', 120),
    driverName: cleanRequiredString(trip.driverName, 'Driver', 120),
    helperName: cleanOptionalString(trip.helperName, 120),
    departureDate: cleanRequiredString(
      trip.departureDate,
      new Date().toISOString().split('T')[0],
      40
    ),
    status: cleanEnum(trip.status, VALID_TRIP_STATUSES, 'planned'),
    stops: Array.isArray(trip.stops) ? trip.stops.slice(0, 50) : [],
    totalCargoWeightKg: cleanNonNegativeNumber(trip.totalCargoWeightKg, 0),
    totalInvoiceAmount: cleanNonNegativeNumber(trip.totalInvoiceAmount, 0),
    totalCollectedCash: cleanNonNegativeNumber(trip.totalCollectedCash, 0),
    totalCollectedChecks: cleanNonNegativeNumber(trip.totalCollectedChecks, 0),
    isTripSettled: Boolean(trip.isTripSettled),
    settledAt: cleanOptionalNonEmptyString(trip.settledAt, 64),
    settledBy: cleanOptionalNonEmptyString(trip.settledBy, 160),
    notes: cleanOptionalNonEmptyString(trip.notes, 1000),
  });

  try {
    if (isUpdate) {
      const updatePayload = buildUpdatePayload(normalized, [
        'id',
        'workspaceId',
        'ownerUid',
        'createdAt',
        'tripNumber',
        'branchId',
        'truckId',
        'truckPlate',
        'truckModel',
        'driverName',
        'helperName',
        'departureDate',
        'totalCargoWeightKg',
        'totalInvoiceAmount',
      ]);
      await updateDoc(wsDoc('deliveryTrips', docId), updatePayload);
    } else {
      await setDoc(wsDoc('deliveryTrips', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...trip, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function upsertStockTransferInFirestore(
  user: User,
  transfer: StockTransferManifest,
  isUpdate: boolean
): Promise<StockTransferManifest> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(transfer.id, 'xfer');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/stockTransfers/${docId}`;
  const fromBranch: BranchId = transfer.fromBranch === 'gensan' ? 'gensan' : 'davao_main';
  const toBranch: BranchId = transfer.toBranch === 'gensan' ? 'gensan' : 'davao_main';
  const normalized = stripUndefinedDeep({
    id: docId,
    transferNumber: cleanRequiredString(transfer.transferNumber, docId, 64),
    fromBranch,
    toBranch,
    fromWarehouse: cleanRequiredString(
      transfer.fromWarehouse,
      BRANCHES[fromBranch].warehouseCode,
      32
    ),
    toWarehouse: cleanRequiredString(transfer.toWarehouse, BRANCHES[toBranch].warehouseCode, 32),
    itemCode: cleanRequiredString(transfer.itemCode, 'SKU-001', 64),
    description: cleanRequiredString(transfer.description, 'Commercial Stock', 300),
    quantity: Math.max(1, cleanNonNegativeNumber(transfer.quantity, 1)),
    uom: cleanRequiredString(transfer.uom, 'pcs', 32),
    status: cleanEnum(transfer.status, VALID_TRANSFER_STATUSES, 'draft'),
    dispatchedAt: cleanOptionalNonEmptyString(transfer.dispatchedAt, 64),
    dispatchedBy: cleanOptionalNonEmptyString(transfer.dispatchedBy, 160),
    receivedAt: cleanOptionalNonEmptyString(transfer.receivedAt, 64),
    receivedBy: cleanOptionalNonEmptyString(transfer.receivedBy, 160),
    driverName: cleanOptionalNonEmptyString(transfer.driverName, 120),
    truckPlate: cleanOptionalNonEmptyString(transfer.truckPlate, 32),
  });

  try {
    if (isUpdate) {
      const updatePayload = buildUpdatePayload(normalized, [
        'id',
        'workspaceId',
        'ownerUid',
        'createdAt',
        'transferNumber',
        'fromBranch',
        'toBranch',
        'fromWarehouse',
        'toWarehouse',
        'itemCode',
        'description',
        'quantity',
        'uom',
      ]);
      await updateDoc(wsDoc('stockTransfers', docId), updatePayload);
    } else {
      await setDoc(wsDoc('stockTransfers', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...transfer, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

// --- TEAM ACCESS MANAGEMENT & SELF-SERVICE REGISTRATION ---

function mapWorkspaceMemberDoc(id: string, data: Record<string, any>): WorkspaceMemberRecord {
  return {
    uid: data.uid || id,
    workspaceId: data.workspaceId || DEFAULT_WORKSPACE_ID,
    displayName: data.displayName || 'Staff Member',
    role: (data.role as UserRole) || 'encoder',
    branchId: (data.branchId as BranchId) || 'davao_main',
    territory: typeof data.territory === 'string' ? data.territory : undefined,
    employeeCode: typeof data.employeeCode === 'string' ? data.employeeCode : undefined,
    status: data.status === 'suspended' ? 'suspended' : 'active',
    addedByUid: data.addedByUid || '',
    createdAt: String(serializeTimestampValue(data.createdAt) || ''),
    updatedAt: String(serializeTimestampValue(data.updatedAt) || ''),
  };
}

export async function listWorkspaceMembers(): Promise<WorkspaceMemberRecord[]> {
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/members`;
  try {
    const snap = await getDocs(wsCol('members'));
    return snap.docs.map((d) => mapWorkspaceMemberDoc(d.id, d.data()));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export function subscribeWorkspaceMembers(
  user: User,
  onUpdate: (members: WorkspaceMemberRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const isAdmin = isBootstrapAdminUser(user);
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/members`;
  const q = isAdmin
    ? wsCol('members')
    : query(wsCol('members'), where('uid', '==', user.uid));

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapWorkspaceMemberDoc(d.id, d.data()))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
      onUpdate(list);
    },
    (error) => {
      if (onError) {
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch (wrapped) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    }
  );
}

export async function upsertWorkspaceMember(
  adminUser: User,
  member: {
    uid: string;
    displayName: string;
    role: UserRole;
    branchId: BranchId;
    territory?: string;
    employeeCode?: string;
    status?: 'active' | 'suspended';
  }
): Promise<void> {
  const memberUid = sanitizeFirestoreId(member.uid, '');
  if (!memberUid) {
    throw new Error('Valid Firebase User UID is required.');
  }
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/members/${memberUid}`;
  const memberRef = doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'members', memberUid);
  const safeName = member.displayName.trim().slice(0, 120) || 'Staff Member';
  const safeTerritory = cleanOptionalString(member.territory, 120);
  const safeEmpCode = cleanOptionalString(member.employeeCode, 40);
  const safeStatus: 'active' | 'suspended' =
    member.status === 'suspended' ? 'suspended' : 'active';

  try {
    const existing = await getDoc(memberRef);
    if (existing.exists()) {
      await updateDoc(
        memberRef,
        stripUndefinedDeep({
          displayName: safeName,
          role: member.role,
          branchId: member.branchId,
          territory: safeTerritory,
          employeeCode: safeEmpCode,
          status: safeStatus,
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      await setDoc(
        memberRef,
        stripUndefinedDeep({
          uid: memberUid,
          workspaceId: DEFAULT_WORKSPACE_ID,
          displayName: safeName,
          role: member.role,
          branchId: member.branchId,
          territory: safeTerritory,
          employeeCode: safeEmpCode,
          status: safeStatus,
          addedByUid: adminUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }

    // Also sync role/branchId onto /users/{memberUid} when profile already exists
    const userProfileRef = doc(db, 'users', memberUid);
    const userSnap = await getDoc(userProfileRef).catch(() => null);
    if (userSnap?.exists()) {
      await updateDoc(userProfileRef, {
        displayName: safeName,
        role: member.role,
        branchId: member.branchId,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function removeWorkspaceMember(memberUid: string): Promise<void> {
  const cleanedUid = sanitizeFirestoreId(memberUid, '');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/members/${cleanedUid}`;
  try {
    await deleteDoc(doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'members', cleanedUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

function mapAccessRequestDoc(id: string, data: Record<string, any>): AccessRequestRecord {
  return {
    id,
    uid: data.uid || id,
    displayName: data.displayName || 'Applicant',
    applicantEmail: data.applicantEmail || '',
    requestedRole: (data.requestedRole as UserRole) || 'agent',
    requestedBranchId: (data.requestedBranchId as BranchId) || 'davao_main',
    requestedTerritory:
      typeof data.requestedTerritory === 'string' ? data.requestedTerritory : undefined,
    employeeCode: typeof data.employeeCode === 'string' ? data.employeeCode : undefined,
    phoneNumber: typeof data.phoneNumber === 'string' ? data.phoneNumber : undefined,
    notes: typeof data.notes === 'string' ? data.notes : undefined,
    status:
      data.status === 'approved' || data.status === 'rejected' ? data.status : 'pending',
    reviewedBy: typeof data.reviewedBy === 'string' ? data.reviewedBy : undefined,
    reviewedByUid: typeof data.reviewedByUid === 'string' ? data.reviewedByUid : undefined,
    reviewedAt: typeof data.reviewedAt === 'string' ? data.reviewedAt : undefined,
    approvedRole: data.approvedRole as UserRole | undefined,
    approvedBranchId: data.approvedBranchId as BranchId | undefined,
    rejectionReason: typeof data.rejectionReason === 'string' ? data.rejectionReason : undefined,
    createdAt: String(serializeTimestampValue(data.createdAt) || ''),
    updatedAt: String(serializeTimestampValue(data.updatedAt) || ''),
  };
}

export async function submitAccessRequestInFirestore(
  user: User,
  payload: {
    displayName: string;
    requestedRole: UserRole;
    requestedBranchId: BranchId;
    requestedTerritory?: string;
    employeeCode?: string;
    phoneNumber?: string;
    notes?: string;
  }
): Promise<AccessRequestRecord> {
  const uid = currentUid(user);
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/accessRequests/${uid}`;
  const reqRef = wsDoc('accessRequests', uid);

  const safeName = cleanRequiredString(
    payload.displayName || user.displayName || user.email,
    'Staff Applicant',
    120
  );
  const safeEmail = cleanRequiredString(user.email, 'staff@primechoice.ph', 254);

  try {
    const existing = await getDoc(reqRef);
    const body = stripUndefinedDeep({
      displayName: safeName,
      applicantEmail: safeEmail,
      requestedRole: payload.requestedRole,
      requestedBranchId: payload.requestedBranchId,
      requestedTerritory: cleanOptionalNonEmptyString(payload.requestedTerritory, 120),
      employeeCode: cleanOptionalNonEmptyString(payload.employeeCode, 40),
      phoneNumber: cleanOptionalNonEmptyString(payload.phoneNumber, 40),
      notes: cleanOptionalNonEmptyString(payload.notes, 500),
      status: 'pending' as const,
      updatedAt: serverTimestamp(),
    });

    if (existing.exists()) {
      await updateDoc(reqRef, body);
    } else {
      await setDoc(reqRef, {
        id: uid,
        workspaceId: DEFAULT_WORKSPACE_ID,
        uid,
        ...body,
        createdAt: serverTimestamp(),
      });
    }

    const updated = await getDoc(reqRef);
    return mapAccessRequestDoc(uid, updated.data() || body);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeOwnAccessRequest(
  user: User,
  onUpdate: (req: AccessRequestRecord | null) => void
): Unsubscribe {
  const reqRef = wsDoc('accessRequests', user.uid);
  return onSnapshot(
    reqRef,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
      } else {
        onUpdate(mapAccessRequestDoc(snap.id, snap.data()));
      }
    },
    () => {
      onUpdate(null);
    }
  );
}

export function subscribeAccessRequests(
  user: User,
  onUpdate: (requests: AccessRequestRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const isAdmin = isBootstrapAdminUser(user);
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/accessRequests`;
  const q = isAdmin
    ? wsCol('accessRequests')
    : query(wsCol('accessRequests'), where('uid', '==', user.uid));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapAccessRequestDoc(d.id, d.data()))
        .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch (wrapped) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    }
  );
}

export async function approveAccessRequestInFirestore(
  adminUser: User,
  request: AccessRequestRecord,
  overrides: {
    role: UserRole;
    branchId: BranchId;
    territory?: string;
    employeeCode?: string;
    displayName?: string;
  }
): Promise<void> {
  const targetUid = sanitizeFirestoreId(request.uid, '');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/accessRequests/${targetUid}`;
  const reqRef = wsDoc('accessRequests', targetUid);
  const memberRef = doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'members', targetUid);
  const userProfileRef = doc(db, 'users', targetUid);
  const nowIso = new Date().toISOString();
  const safeName = cleanRequiredString(
    overrides.displayName || request.displayName,
    'Staff Member',
    120
  );

  try {
    const [existingMember, existingProfile] = await Promise.all([
      getDoc(memberRef),
      getDoc(userProfileRef).catch(() => null),
    ]);

    const batch = writeBatch(db);
    if (existingMember.exists()) {
      batch.update(
        memberRef,
        stripUndefinedDeep({
          displayName: safeName,
          role: overrides.role,
          branchId: overrides.branchId,
          territory: cleanOptionalString(overrides.territory ?? request.requestedTerritory, 120),
          employeeCode: cleanOptionalString(overrides.employeeCode ?? request.employeeCode, 40),
          status: 'active',
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      batch.set(
        memberRef,
        stripUndefinedDeep({
          uid: targetUid,
          workspaceId: DEFAULT_WORKSPACE_ID,
          displayName: safeName,
          role: overrides.role,
          branchId: overrides.branchId,
          territory: cleanOptionalString(overrides.territory ?? request.requestedTerritory, 120),
          employeeCode: cleanOptionalString(overrides.employeeCode ?? request.employeeCode, 40),
          status: 'active',
          addedByUid: adminUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }

    if (existingProfile?.exists()) {
      batch.update(userProfileRef, {
        displayName: safeName,
        role: overrides.role,
        branchId: overrides.branchId,
        updatedAt: serverTimestamp(),
      });
    }

    batch.update(
      reqRef,
      stripUndefinedDeep({
        status: 'approved',
        approvedRole: overrides.role,
        approvedBranchId: overrides.branchId,
        reviewedBy: cleanRequiredString(adminUser.displayName || adminUser.email, 'Admin', 120),
        reviewedByUid: adminUser.uid,
        reviewedAt: nowIso,
        updatedAt: serverTimestamp(),
      })
    );

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function rejectAccessRequestInFirestore(
  adminUser: User,
  requestUid: string,
  reason: string
): Promise<void> {
  const targetUid = sanitizeFirestoreId(requestUid, '');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/accessRequests/${targetUid}`;
  try {
    await updateDoc(
      wsDoc('accessRequests', targetUid),
      stripUndefinedDeep({
        status: 'rejected',
        rejectionReason: cleanRequiredString(
          reason,
          'Access request declined by administrator.',
          400
        ),
        reviewedBy: cleanRequiredString(adminUser.displayName || adminUser.email, 'Admin', 120),
        reviewedByUid: adminUser.uid,
        reviewedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- MILESTONE 1: WORKSPACE GOVERNANCE, INBOUND EMAIL ARCHIVE & LEARNED MAPPING RULES ---

export async function updateWorkspaceGovernanceConfigInFirestore(
  config: WorkspaceGovernanceConfig
): Promise<WorkspaceGovernanceConfig> {
  const normalized = normalizeGovernanceConfig(config as unknown as Record<string, unknown>);
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}`;
  try {
    await updateDoc(doc(db, 'workspaces', DEFAULT_WORKSPACE_ID), {
      managerApprovalThreshold: normalized.managerApprovalThreshold,
      executiveApprovalThreshold: normalized.executiveApprovalThreshold,
      priceVarianceTolerancePct: normalized.priceVarianceTolerancePct,
      stockReservationDays: normalized.stockReservationDays,
      showLogisticsModule: normalized.showLogisticsModule,
      showVoiceCopilot: normalized.showVoiceCopilot,
      aiModelConfig: normalized.aiModelConfig ?? {},
      updatedAt: serverTimestamp(),
    });
    return normalized;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function recordAiAuditLogInFirestore(
  entry: Omit<AiExecutionAuditRecord, 'id' | 'createdAt'>,
  user?: User | null
): Promise<void> {
  const uid = user?.uid || auth.currentUser?.uid;
  if (!uid) return;
  const docId = sanitizeFirestoreId(`ai_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, 'ai');
  try {
    await setDoc(
      wsDoc('aiAuditLogs', docId),
      stripUndefinedDeep({
        id: docId,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        task: entry.task,
        providerId: String(entry.providerId || 'unknown').slice(0, 60),
        modelUsed: String(entry.modelUsed || 'unknown').slice(0, 160),
        fileName: String(entry.fileName || 'document').slice(0, 260),
        confidenceScore: Math.max(0, Math.min(100, Math.round(Number(entry.confidenceScore) || 0))),
        promptTokens: Math.max(0, Math.round(Number(entry.promptTokens) || 0)),
        completionTokens: Math.max(0, Math.round(Number(entry.completionTokens) || 0)),
        totalTokens: Math.max(0, Math.round(Number(entry.totalTokens) || 0)),
        costUsd: Math.max(0, Number(entry.costUsd) || 0),
        costPhp: Math.max(0, Number(entry.costPhp) || 0),
        latencyMs: Math.max(0, Math.round(Number(entry.latencyMs) || 0)),
        status: entry.status === 'error' ? 'error' : 'success',
        errorMessage: entry.errorMessage ? String(entry.errorMessage).slice(0, 500) : undefined,
        triggeredByName: entry.triggeredByName ? String(entry.triggeredByName).slice(0, 120) : undefined,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    console.warn('Failed to persist AI audit log:', err);
  }
}

export function normalizeInboundEmailPayload(
  record: InboundEmailArchiveRecord,
  docId: string
) {
  const safeFromEmail = cleanRequiredString(record.fromEmail, 'unknown@sender.invalid', 254);
  const safeDomain = cleanRequiredString(
    record.senderDomain || (safeFromEmail.includes('@') ? safeFromEmail.split('@')[1] : 'unknown'),
    'unknown',
    160
  );
  const safeAttachmentNames = Array.isArray(record.attachmentNames)
    ? record.attachmentNames
        .map((n) => String(n || '').trim().slice(0, 160))
        .filter((n) => n.length > 0)
        .slice(0, 20)
    : undefined;
  const rawConfidence = cleanOptionalNumber(record.confidenceScore);
  const safeConfidence =
    rawConfidence !== undefined ? Math.max(0, Math.min(100, Math.round(rawConfidence))) : undefined;

  return stripUndefinedDeep({
    id: docId,
    gmailMessageId: cleanRequiredString(record.gmailMessageId, docId, 128),
    threadId: cleanOptionalNonEmptyString(record.threadId, 128),
    subject: cleanRequiredString(record.subject, '(No Subject)', 300),
    fromName: cleanRequiredString(record.fromName, safeFromEmail, 160),
    fromEmail: safeFromEmail,
    senderDomain: safeDomain,
    targetMailbox: cleanOptionalNonEmptyString(record.targetMailbox, 254),
    receivedAt: cleanRequiredString(record.receivedAt, new Date().toISOString(), 64),
    snippet: cleanOptionalNonEmptyString(record.snippet, 1000),
    bodyTextPreview: cleanOptionalNonEmptyString(record.bodyTextPreview, 4000),
    attachmentNames: safeAttachmentNames,
    senderTrustStatus: cleanEnum(
      record.senderTrustStatus,
      VALID_SENDER_TRUST_STATUSES,
      'unknown_sender'
    ),
    senderTrustReason: cleanOptionalNonEmptyString(record.senderTrustReason, 500),
    verifiedBy: cleanOptionalNonEmptyString(record.verifiedBy, 120),
    verifiedAt: cleanOptionalNonEmptyString(record.verifiedAt, 64),
    extractionStatus: cleanEnum(
      record.extractionStatus,
      VALID_EXTRACTION_STATUSES,
      'received'
    ),
    linkedSalesOrderId: cleanOptionalNonEmptyString(record.linkedSalesOrderId, 128),
    confidenceScore: safeConfidence,
  });
}

export async function upsertInboundEmailInFirestore(
  user: User,
  record: InboundEmailArchiveRecord,
  isUpdate: boolean
): Promise<InboundEmailArchiveRecord> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(record.id || `eml_${record.gmailMessageId}`, 'eml');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/inboundEmails/${docId}`;
  const normalized = normalizeInboundEmailPayload(record, docId);

  try {
    if (isUpdate) {
      const updatePayload = buildUpdatePayload(normalized, [
        'id',
        'workspaceId',
        'ownerUid',
        'createdAt',
        'gmailMessageId',
        'threadId',
        'subject',
        'fromName',
        'fromEmail',
        'senderDomain',
        'targetMailbox',
        'receivedAt',
        'snippet',
        'bodyTextPreview',
        'attachmentNames',
      ]);
      await updateDoc(wsDoc('inboundEmails', docId), updatePayload);
    } else {
      await setDoc(wsDoc('inboundEmails', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...record, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export function normalizeMappingRulePayload(rule: LearnedMappingRule, docId: string) {
  return stripUndefinedDeep({
    id: docId,
    clientCompany: cleanRequiredString(rule.clientCompany, 'Client', 200),
    clientCompanyKey: cleanRequiredString(rule.clientCompanyKey, 'client', 128),
    ruleType: cleanEnum(rule.ruleType, VALID_MAPPING_RULE_TYPES, 'sku'),
    sourceValue: cleanRequiredString(rule.sourceValue, 'SOURCE', 200),
    targetValue: cleanRequiredString(rule.targetValue, 'TARGET', 400),
    targetDescription: cleanOptionalNonEmptyString(rule.targetDescription, 300),
    timesApplied: cleanNonNegativeNumber(rule.timesApplied, 0),
    learnedBy: cleanOptionalNonEmptyString(rule.learnedBy, 120),
  });
}

export async function upsertMappingRuleInFirestore(
  user: User,
  rule: LearnedMappingRule,
  isUpdate: boolean
): Promise<LearnedMappingRule> {
  const uid = currentUid(user);
  const docId = sanitizeFirestoreId(rule.id, 'map');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/mappingRules/${docId}`;
  const normalized = normalizeMappingRulePayload(rule, docId);

  try {
    if (isUpdate) {
      const updatePayload = buildUpdatePayload(normalized, [
        'id',
        'workspaceId',
        'ownerUid',
        'createdAt',
        'clientCompany',
        'clientCompanyKey',
        'ruleType',
        'sourceValue',
      ]);
      await updateDoc(wsDoc('mappingRules', docId), updatePayload);
    } else {
      await setDoc(wsDoc('mappingRules', docId), {
        ...normalized,
        workspaceId: DEFAULT_WORKSPACE_ID,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ...rule, id: docId };
  } catch (err) {
    handleFirestoreError(err, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteMappingRuleInFirestore(ruleId: string): Promise<void> {
  const docId = sanitizeFirestoreId(ruleId, 'map');
  const path = `workspaces/${DEFAULT_WORKSPACE_ID}/mappingRules/${docId}`;
  try {
    await deleteDoc(wsDoc('mappingRules', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
