/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BranchId, UserRole } from './branchesAndRoles';

export type CollectionPaymentMethod = 'cash' | 'check' | 'bank_transfer' | 'ewallet';

export type AgentCollectionStatus =
  | 'collected'
  | 'remitted'
  | 'verified_posted'
  | 'disputed'
  | 'voided';

export type RemittanceHandoverMethod = 'cashier_desk' | 'branch_vault' | 'bank_deposit';

export type AgentRemittanceStatus =
  | 'submitted'
  | 'verified_received'
  | 'discrepancy_flagged'
  | 'cancelled';

export type AccessRequestStatus = 'pending' | 'approved' | 'rejected';

export interface AccessRequestRecord {
  id: string;
  uid: string;
  displayName: string;
  applicantEmail: string;
  requestedRole: UserRole;
  requestedBranchId: BranchId;
  requestedTerritory?: string;
  employeeCode?: string;
  phoneNumber?: string;
  notes?: string;
  status: AccessRequestStatus;
  reviewedBy?: string;
  reviewedByUid?: string;
  reviewedAt?: string;
  approvedRole?: UserRole;
  approvedBranchId?: BranchId;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CashDenominationRow {
  denomination: number; // e.g., 1000, 500, 200, 100, 50, 20, 10, 5, 1
  count: number;
  subtotal: number;
}

export interface AgentCollectionRecord {
  id: string;
  receiptNumber: string; // e.g. PR-DVO-2026-0001
  agentUid: string;
  agentName: string;
  territory?: string;
  customerId: string;
  customerName: string;
  branchId: BranchId;
  collectionDate: string; // YYYY-MM-DD
  paymentMethod: CollectionPaymentMethod;
  amountCollected: number; // Cash/Check/Transfer PHP received
  withholdingTaxAmount: number; // Optional BIR 2307 CWT credit
  totalArCredit: number; // amountCollected + withholdingTaxAmount
  bankName?: string;
  checkNumber?: string;
  checkDate?: string;
  referenceNumber?: string; // GCash/Instapay/Bank transfer ref
  linkedCheckId?: string;
  linkedSalesOrderIds?: string[];
  linkedOrderNumbers?: string[];
  bir2307CertificateNumber?: string;
  status: AgentCollectionStatus;
  remittanceId?: string;
  remittanceNumber?: string;
  linkedLedgerEntryId?: string;
  linkedJournalEntryId?: string;
  notes?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  printCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AgentRemittanceBatch {
  id: string;
  remittanceNumber: string; // e.g. REM-DVO-2026-0001
  agentUid: string;
  agentName: string;
  territory?: string;
  branchId: BranchId;
  remittanceDate: string; // YYYY-MM-DD
  handoverMethod: RemittanceHandoverMethod;
  collectionIds: string[];
  collectionCount: number;
  totalCashAmount: number;
  totalCheckAmount: number;
  totalTransferAmount: number;
  totalWithholdingTax: number;
  totalRemittedAmount: number; // Cash + Check + Transfer handed over
  denominations?: CashDenominationRow[];
  bankDepositReference?: string;
  status: AgentRemittanceStatus;
  cashierReceiptNumber?: string;
  verifiedBy?: string;
  verifiedByUid?: string;
  verifiedAt?: string;
  discrepancyAmount?: number;
  discrepancyNotes?: string;
  linkedJournalEntryId?: string;
  notes?: string;
  printCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerArAgingSummary {
  customerId: string;
  customerName: string;
  assignedAgentUid?: string;
  assignedAgentName?: string;
  assignedTerritory?: string;
  creditLimit: number;
  openOrdersCount: number;
  totalInvoiced: number;
  totalSettledAndCollected: number;
  pendingUnverifiedCollections: number;
  outstandingArBalance: number;
  currentBucket: number; // 0-30 days
  days31To60Bucket: number;
  days61To90Bucket: number;
  over90Bucket: number;
  overdueAmount: number; // > 30 days
  creditUtilizationPct: number;
  lastCollectionDate?: string;
  openOrders: Array<{
    id: string;
    orderNumber: string;
    orderDate: string;
    totalAmount: number;
    ageDays: number;
    status: string;
  }>;
}

export interface AgentPortfolioSummary {
  agentUid: string;
  agentName: string;
  branchId: BranchId;
  territory: string;
  employeeCode: string;
  role: UserRole;
  assignedCustomerCount: number;
  totalPortfolioAr: number;
  overduePortfolioAr: number;
  mtdCollectedAmount: number;
  unremittedCashAmount: number;
  unremittedCheckAmount: number;
  unremittedTotalAmount: number;
  unremittedCount: number;
  pendingRemittanceBatchCount: number;
  verifiedRemittedTotal: number;
}

export const PH_CASH_DENOMINATIONS = [1000, 500, 200, 100, 50, 20, 10, 5, 1] as const;

export const COLLECTION_FREQUENCY_LABELS: Record<
  'weekly' | 'biweekly' | 'monthly' | 'per_invoice',
  string
> = {
  weekly: 'Weekly Route',
  biweekly: 'Bi-Weekly',
  monthly: 'Monthly SOA',
  per_invoice: 'Per Invoice Due',
};

export const PAYMENT_METHOD_LABELS: Record<CollectionPaymentMethod, string> = {
  cash: 'Cash',
  check: 'Bank Check / PDC',
  bank_transfer: 'Bank Transfer',
  ewallet: 'GCash / Maya',
};

export const HANDOVER_METHOD_LABELS: Record<RemittanceHandoverMethod, string> = {
  cashier_desk: 'Cashier Desk Turn-Over',
  branch_vault: 'Branch Safe / Vault Drop',
  bank_deposit: 'Direct Bank Deposit',
};
