/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BranchId, UserRole } from '../types/branchesAndRoles';
import { CustomerRecord } from '../types/customer';
import {
  DEFAULT_WORKSPACE_GOVERNANCE,
  FieldConfidenceMap,
  OrderApprovalTier,
  OrderStatusHistoryEntry,
  OrderValidationFlag,
  SalesOrder,
  SalesOrderStatus,
  WorkspaceGovernanceConfig,
} from '../types/salesOrder';
import { CustomerLedgerEntry } from '../types/settlement';

export const LOW_CONFIDENCE_THRESHOLD = 85;

export interface OrderValidationSummary {
  flags: OrderValidationFlag[];
  hasCriticalFlags: boolean;
  requiresCreditHold: boolean;
  creditHoldReason?: string;
  approvalRequiredTier: OrderApprovalTier;
  duplicateOrderNumber?: string;
  customerCreditLimit?: number;
  projectedCreditExposure?: number;
  customerHistoricalAvg?: number;
}

function normalizeText(val?: string): string {
  return String(val || '').trim().toLowerCase();
}

/**
 * Matches a SalesOrder to its CustomerRecord in the master customer directory.
 */
export function findMatchingCustomer(
  order: Pick<SalesOrder, 'clientCompany' | 'clientEmail' | 'clientName'>,
  customers: CustomerRecord[]
): CustomerRecord | undefined {
  const email = normalizeText(order.clientEmail);
  const company = normalizeText(order.clientCompany);
  const name = normalizeText(order.clientName);

  return customers.find((c) => {
    if (email && normalizeText(c.email) === email) return true;
    const custName = normalizeText(c.fullName);
    if (company && custName === company) return true;
    if (name && custName === name) return true;
    return false;
  });
}

/**
 * Computes customer's open AR balance from the double-entry ledger + active un-invoiced orders.
 */
export function computeCustomerCreditExposure(
  clientCompany: string,
  clientEmail: string,
  existingOrders: SalesOrder[],
  ledgerEntries: CustomerLedgerEntry[],
  excludeOrderId?: string
): number {
  const compKey = normalizeText(clientCompany);
  const emailKey = normalizeText(clientEmail);

  // Latest AR balance from customer ledger entries for this company
  const matchingLedger = ledgerEntries
    .filter((entry) => normalizeText(entry.companyName) === compKey || normalizeText(entry.customerName) === compKey)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  const ledgerOpenBalance =
    matchingLedger.length > 0 ? Math.max(0, Number(matchingLedger[0].balance) || 0) : 0;

  // Open pre-invoice orders already committed in pipeline (not cancelled/rejected/invoiced/fulfilled)
  const pipelineExposure = existingOrders
    .filter((o) => {
      if (excludeOrderId && o.id === excludeOrderId) return false;
      const sameClient =
        (compKey && normalizeText(o.clientCompany) === compKey) ||
        (emailKey && normalizeText(o.clientEmail) === emailKey);
      if (!sameClient) return false;
      return !['cancelled', 'rejected', 'invoiced', 'fulfilled'].includes(o.status);
    })
    .reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);

  return Math.round((ledgerOpenBalance + pipelineExposure) * 100) / 100;
}

/**
 * Determines required approval tier based on configurable workspace peso thresholds (Q5 / PRD Module G).
 */
export function determineApprovalTier(
  totalAmount: number,
  config: WorkspaceGovernanceConfig = DEFAULT_WORKSPACE_GOVERNANCE
): OrderApprovalTier {
  const execThreshold = Math.max(0, Number(config.executiveApprovalThreshold) || 100000);
  const mgrThreshold = Math.max(0, Number(config.managerApprovalThreshold) || 50000);

  if (totalAmount >= execThreshold) return 'executive';
  if (totalAmount >= mgrThreshold) return 'manager';
  return 'standard';
}

/**
 * Runs all Milestone 1 / PRD Section 2.1 + Module G pre-approval order controls:
 * 1. Duplicate PO Check
 * 2. Price-Off-Contract Check
 * 3. Credit-Limit Check (auto-triggers on_credit_hold)
 * 4. Unusual Order Check (> 2.5x customer historical average or extreme single-line quantity)
 * 5. Low-Confidence Extraction Check (< 85%)
 */
export function validateSalesOrderControls(
  candidate: Pick<
    SalesOrder,
    | 'id'
    | 'clientPoNumber'
    | 'clientCompany'
    | 'clientName'
    | 'clientEmail'
    | 'lineItems'
    | 'totalAmount'
    | 'amendedFromOrderId'
  >,
  existingOrders: SalesOrder[],
  customers: CustomerRecord[],
  ledgerEntries: CustomerLedgerEntry[],
  config: WorkspaceGovernanceConfig = DEFAULT_WORKSPACE_GOVERNANCE,
  fieldConfidences?: FieldConfidenceMap
): OrderValidationSummary {
  const flags: OrderValidationFlag[] = [];
  let duplicateOrderNumber: string | undefined;
  let requiresCreditHold = false;
  let creditHoldReason: string | undefined;

  const poKey = normalizeText(candidate.clientPoNumber);
  const compKey = normalizeText(candidate.clientCompany);

  // 1. Duplicate PO Check (ignores cancelled/rejected orders and explicit amendment parent)
  if (poKey) {
    const duplicate = existingOrders.find((o) => {
      if (o.id === candidate.id) return false;
      if (candidate.amendedFromOrderId && o.id === candidate.amendedFromOrderId) return false;
      if (o.status === 'cancelled' || o.status === 'rejected') return false;
      const samePo = normalizeText(o.clientPoNumber) === poKey;
      const sameComp = !compKey || normalizeText(o.clientCompany) === compKey;
      return samePo && sameComp;
    });

    if (duplicate) {
      duplicateOrderNumber = duplicate.orderNumber;
      flags.push({
        type: 'duplicate_po',
        severity: 'critical',
        message: `Duplicate PO # detected: "${candidate.clientPoNumber}" already exists on ${duplicate.orderNumber} (${duplicate.status}).`,
        details: 'Use Amend Order on the original record instead of encoding a duplicate.',
      });
    }
  }

  // 2. Price-Off-Contract Check against customer's contract price list
  const matchedCustomer = findMatchingCustomer(candidate, customers);
  const tolerancePct = Math.max(0, Number(config.priceVarianceTolerancePct) ?? 2);

  if (matchedCustomer?.contractPrices && matchedCustomer.contractPrices.length > 0) {
    const priceBySku = new Map(
      matchedCustomer.contractPrices.map((cp) => [normalizeText(cp.sku), cp])
    );

    for (const line of candidate.lineItems || []) {
      const contract = priceBySku.get(normalizeText(line.itemCode));
      if (!contract || contract.contractPrice <= 0) continue;

      const variancePct =
        (Math.abs(line.unitPrice - contract.contractPrice) / contract.contractPrice) * 100;
      if (variancePct > tolerancePct) {
        const dir = line.unitPrice < contract.contractPrice ? 'below' : 'above';
        flags.push({
          type: 'price_off_contract',
          severity: 'warning',
          message: `Price off contract on ${line.itemCode}: PO price ₱${line.unitPrice.toLocaleString('en-PH', { minimumFractionDigits: 2 })} is ${variancePct.toFixed(1)}% ${dir} contract ₱${contract.contractPrice.toLocaleString('en-PH', { minimumFractionDigits: 2 })}.`,
          details: `Allowed price variance tolerance is ±${tolerancePct}%.`,
        });
      }
    }
  }

  // 3. Credit-Limit Check
  let customerCreditLimit: number | undefined;
  let projectedCreditExposure: number | undefined;

  if (matchedCustomer && typeof matchedCustomer.creditLimit === 'number' && matchedCustomer.creditLimit > 0) {
    customerCreditLimit = matchedCustomer.creditLimit;
    const currentExposure = computeCustomerCreditExposure(
      candidate.clientCompany,
      candidate.clientEmail,
      existingOrders,
      ledgerEntries,
      candidate.id
    );
    projectedCreditExposure = Math.round((currentExposure + (Number(candidate.totalAmount) || 0)) * 100) / 100;

    if (projectedCreditExposure > customerCreditLimit) {
      requiresCreditHold = true;
      const excess = projectedCreditExposure - customerCreditLimit;
      creditHoldReason = `Credit limit exceeded by ₱${excess.toLocaleString('en-PH', { minimumFractionDigits: 2 })} (Projected exposure ₱${projectedCreditExposure.toLocaleString('en-PH', { minimumFractionDigits: 2 })} vs. limit ₱${customerCreditLimit.toLocaleString('en-PH', { minimumFractionDigits: 2 })}).`;
      flags.push({
        type: 'credit_limit_exceeded',
        severity: 'critical',
        message: creditHoldReason,
        details: 'Order will route to On Credit Hold until Manager or Admin releases it.',
      });
    }
  }

  // 4. Unusual Order Check (> 2.5x customer historical average order value, min 2 prior orders)
  const customerHistory = existingOrders.filter(
    (o) =>
      o.id !== candidate.id &&
      o.status !== 'cancelled' &&
      o.status !== 'rejected' &&
      normalizeText(o.clientCompany) === compKey &&
      o.totalAmount > 0
  );

  let customerHistoricalAvg: number | undefined;
  if (customerHistory.length >= 2) {
    customerHistoricalAvg =
      customerHistory.reduce((sum, o) => sum + o.totalAmount, 0) / customerHistory.length;
    if (candidate.totalAmount > customerHistoricalAvg * 2.5) {
      const ratio = (candidate.totalAmount / customerHistoricalAvg).toFixed(1);
      flags.push({
        type: 'unusual_order',
        severity: 'warning',
        message: `Unusual order volume: ₱${candidate.totalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })} is ${ratio}x this client's average order (₱${customerHistoricalAvg.toLocaleString('en-PH', { minimumFractionDigits: 0 })}).`,
        details: 'Double-check quantities and unit prices before approval.',
      });
    }
  } else {
    const hugeLine = (candidate.lineItems || []).find((li) => li.quantity >= 10000);
    if (hugeLine) {
      flags.push({
        type: 'unusual_order',
        severity: 'warning',
        message: `Unusually high line quantity (${hugeLine.quantity.toLocaleString('en-PH')} ${hugeLine.uom}) on ${hugeLine.itemCode}.`,
        details: 'Confirm unit of measure (pcs vs boxes/cases) against original PO.',
      });
    }
  }

  // 5. Low-Confidence AI Field Extraction Check (< 85%)
  if (fieldConfidences) {
    const lowFields = Object.entries(fieldConfidences)
      .filter(([, score]) => typeof score === 'number' && score < LOW_CONFIDENCE_THRESHOLD)
      .map(([field, score]) => `${field} (${score}%)`);

    if (lowFields.length > 0) {
      flags.push({
        type: 'low_confidence_fields',
        severity: 'info',
        message: `Low AI confidence (<${LOW_CONFIDENCE_THRESHOLD}%) detected on: ${lowFields.join(', ')}.`,
        details: 'Verify highlighted amber fields against the original PO attachment.',
      });
    }
  }

  const approvalRequiredTier = determineApprovalTier(candidate.totalAmount || 0, config);
  const hasCriticalFlags = flags.some((f) => f.severity === 'critical');

  return {
    flags,
    hasCriticalFlags,
    requiresCreditHold,
    creditHoldReason,
    approvalRequiredTier,
    duplicateOrderNumber,
    customerCreditLimit,
    projectedCreditExposure,
    customerHistoricalAvg,
  };
}

/**
 * Valid PRD Section 2.1 Order Lifecycle transition map.
 */
export const ORDER_LIFECYCLE_TRANSITIONS: Record<SalesOrderStatus, SalesOrderStatus[]> = {
  pending_review: ['encoded', 'on_credit_hold', 'approved', 'rejected', 'cancelled'],
  encoded: ['pending_review', 'on_credit_hold', 'approved', 'rejected', 'cancelled'],
  on_credit_hold: ['approved', 'rejected', 'cancelled'],
  approved: ['queued_legacy', 'dispatched', 'invoiced', 'cancelled'],
  queued_legacy: ['keyed_confirmed', 'failed_keying', 'cancelled'],
  failed_keying: ['queued_legacy', 'pending_review', 'cancelled'],
  keyed_confirmed: ['dispatched', 'invoiced', 'cancelled'],
  dispatched: ['delivered', 'cancelled'],
  delivered: ['invoiced', 'fulfilled'],
  invoiced: ['fulfilled'],
  fulfilled: [],
  rejected: ['pending_review'],
  cancelled: [],
};

export interface TransitionGuardResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Validates role-based access, Separation of Duties (no self-approval), credit hold release
 * permissions, and approval matrix tier thresholds on order status transitions.
 */
export function canTransitionOrderStatus(params: {
  order: SalesOrder;
  nextStatus: SalesOrderStatus;
  userRole: UserRole;
  actorUid?: string;
  isBootstrapAdmin?: boolean;
  config?: WorkspaceGovernanceConfig;
}): TransitionGuardResult {
  const { order, nextStatus, userRole, actorUid, isBootstrapAdmin, config } = params;

  if (order.status === nextStatus) {
    return { allowed: true };
  }

  const allowedTargets = ORDER_LIFECYCLE_TRANSITIONS[order.status] || [];
  if (!isBootstrapAdmin && !allowedTargets.includes(nextStatus)) {
    return {
      allowed: false,
      reason: `Cannot move order directly from "${order.status}" to "${nextStatus}".`,
    };
  }

  // Releasing a credit hold strictly requires Manager, Executive, or Admin
  if (order.status === 'on_credit_hold' && nextStatus === 'approved') {
    if (!isBootstrapAdmin && !['manager', 'executive', 'admin'].includes(userRole)) {
      return {
        allowed: false,
        reason: 'Only Operations Manager, Executive, or Admin can release an order on Credit Hold.',
      };
    }
  }

  // Approval Gate 1 checks: no self-approval (except bootstrap admin testing/override) + tier thresholds
  if (nextStatus === 'approved') {
    if (!isBootstrapAdmin && userRole === 'encoder') {
      return {
        allowed: false,
        reason: 'Sales Encoders cannot approve orders (Separation of Duties). Route to Manager or Accountant.',
      };
    }

    if (
      !isBootstrapAdmin &&
      actorUid &&
      order.encodedByUid &&
      order.encodedByUid === actorUid
    ) {
      return {
        allowed: false,
        reason: 'No self-approval: the person who encoded this order cannot approve it.',
      };
    }

    const tier =
      order.approvalRequiredTier ||
      determineApprovalTier(order.totalAmount, config || DEFAULT_WORKSPACE_GOVERNANCE);

    if (tier === 'executive' && !isBootstrapAdmin && !['executive', 'admin'].includes(userRole)) {
      return {
        allowed: false,
        reason: `Orders ≥ ₱${(config?.executiveApprovalThreshold ?? DEFAULT_WORKSPACE_GOVERNANCE.executiveApprovalThreshold).toLocaleString('en-PH')} require Executive / Admin approval.`,
      };
    }

    if (
      tier === 'manager' &&
      !isBootstrapAdmin &&
      !['manager', 'executive', 'admin'].includes(userRole)
    ) {
      return {
        allowed: false,
        reason: `Orders ≥ ₱${(config?.managerApprovalThreshold ?? DEFAULT_WORKSPACE_GOVERNANCE.managerApprovalThreshold).toLocaleString('en-PH')} require Manager or Executive approval.`,
      };
    }
  }

  return { allowed: true };
}

/**
 * Builds an immutable who/when/where status history entry per PRD Section 2.1.
 */
export function buildStatusHistoryEntry(
  status: SalesOrderStatus,
  actorName: string,
  actorUid: string | undefined,
  branchId: BranchId,
  reason?: string
): OrderStatusHistoryEntry {
  return {
    status,
    changedBy: actorName.slice(0, 120),
    changedByUid: actorUid?.slice(0, 128),
    branchId,
    timestamp: new Date().toISOString(),
    reason: reason?.trim().slice(0, 300) || undefined,
  };
}

/**
 * Computes stock reservation expiry date (YYYY-MM-DD) when an order transitions to Approved.
 */
export function computeStockReservationExpiry(days = 3): string {
  const safeDays = Math.max(1, Math.min(30, Math.floor(days) || 3));
  const target = new Date(Date.now() + safeDays * 86400000);
  return target.toISOString().slice(0, 10);
}

/**
 * Creates a new versioned PO Amendment draft from an existing Sales Order.
 * Resets status to pending_review so it must pass Approval Gate 1 again and flags NOAH re-sync.
 */
export function createAmendedOrderDraft(
  originalOrder: SalesOrder,
  amendmentReason: string,
  actorName: string,
  actorUid: string | undefined,
  branchId: BranchId
): SalesOrder {
  const nowIso = new Date().toISOString();
  const nextVersion = (originalOrder.version || 1) + 1;
  const cleanReason = amendmentReason.trim() || 'Client revised purchase order details';

  const baseOrderNumber = originalOrder.orderNumber.replace(/-R\d+$/, '');
  const versionedOrderNumber = `${baseOrderNumber}-R${nextVersion}`.slice(0, 64);

  const historyEntry = buildStatusHistoryEntry(
    'pending_review',
    actorName,
    actorUid,
    branchId,
    `PO Amendment v${nextVersion} created from ${originalOrder.orderNumber}: ${cleanReason}`
  );

  const existingHistory = Array.isArray(originalOrder.statusHistory)
    ? originalOrder.statusHistory
    : [];

  return {
    ...originalOrder,
    id: `so_amend_${Date.now()}`,
    orderNumber: versionedOrderNumber,
    status: 'pending_review',
    version: nextVersion,
    amendedFromOrderId: originalOrder.id,
    amendmentReason: cleanReason.slice(0, 300),
    approvedBy: undefined,
    approvedByUid: undefined,
    approvedAt: undefined,
    stockReservationExpiresAt: undefined,
    legacySyncStatus: originalOrder.legacyDocumentNumber ? 'queued' : 'not_queued',
    legacyDocumentNumber: undefined,
    legacyKeyedAt: undefined,
    encodedBy: actorName.slice(0, 120),
    encodedByUid: actorUid?.slice(0, 128),
    statusHistory: [...existingHistory.slice(-19), historyEntry],
    notes: `${originalOrder.notes ? `${originalOrder.notes} | ` : ''}Amended v${nextVersion} (${cleanReason})${
      originalOrder.legacyDocumentNumber
        ? ` — Supersedes NOAH Doc ${originalOrder.legacyDocumentNumber}`
        : ''
    }`.slice(0, 2000),
    encodedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function getOrderStatusMeta(status: SalesOrderStatus): {
  label: string;
  badgeClass: string;
  toneClass: string;
} {
  switch (status) {
    case 'pending_review':
      return {
        label: 'In Review (Gate 1)',
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
        toneClass: 'text-amber-300',
      };
    case 'encoded':
      return {
        label: 'Encoded (Awaiting Approval)',
        badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
        toneClass: 'text-sky-300',
      };
    case 'on_credit_hold':
      return {
        label: 'On Credit Hold',
        badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
        toneClass: 'text-rose-300',
      };
    case 'approved':
      return {
        label: 'Approved (Stock Reserved)',
        badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        toneClass: 'text-emerald-300',
      };
    case 'queued_legacy':
      return {
        label: 'Queued for NOAH',
        badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
        toneClass: 'text-indigo-300',
      };
    case 'keyed_confirmed':
      return {
        label: 'Keyed & Confirmed (NOAH)',
        badgeClass: 'bg-violet-100 text-violet-800 border-violet-200',
        toneClass: 'text-violet-300',
      };
    case 'failed_keying':
      return {
        label: 'Failed Keying (Needs Human)',
        badgeClass: 'bg-orange-100 text-orange-800 border-orange-300',
        toneClass: 'text-orange-300',
      };
    case 'dispatched':
      return {
        label: 'Picked & Dispatched',
        badgeClass: 'bg-cyan-100 text-cyan-800 border-cyan-200',
        toneClass: 'text-cyan-300',
      };
    case 'delivered':
      return {
        label: 'Delivered (POD)',
        badgeClass: 'bg-teal-100 text-teal-800 border-teal-200',
        toneClass: 'text-teal-300',
      };
    case 'invoiced':
      return {
        label: 'Invoiced (AR Posted)',
        badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
        toneClass: 'text-blue-300',
      };
    case 'fulfilled':
      return {
        label: 'Paid & Closed',
        badgeClass: 'bg-emerald-200 text-emerald-900 border-emerald-300',
        toneClass: 'text-emerald-200',
      };
    case 'rejected':
      return {
        label: 'Rejected',
        badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
        toneClass: 'text-rose-300',
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        badgeClass: 'bg-slate-200 text-slate-700 border-slate-300',
        toneClass: 'text-slate-300',
      };
    default:
      return {
        label: status,
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
        toneClass: 'text-slate-300',
      };
  }
}
