/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BranchId } from './branchesAndRoles';
import type { EmailAttachmentCategory } from '../utils/emailAttachmentUtils';

export interface OrderLineItem {
  id: string;
  itemCode: string;
  description: string;
  quantity: number;
  uom: string; // 'pcs' | 'boxes' | 'sets' | 'packs' | 'rolls' | 'units'
  unitPrice: number; // in PHP ₱
  lineTotal: number; // quantity * unitPrice
}

export type SalesOrderStatus =
  | 'pending_review'
  | 'encoded'
  | 'on_credit_hold'
  | 'approved'
  | 'queued_legacy'
  | 'keyed_confirmed'
  | 'dispatched'
  | 'delivered'
  | 'invoiced'
  | 'fulfilled'
  | 'rejected'
  | 'failed_keying'
  | 'cancelled';

export interface FieldConfidenceMap {
  poNumber?: number;
  clientCompany?: number;
  clientName?: number;
  deliveryAddress?: number;
  paymentTerms?: number;
  orderDate?: number;
  lineItems?: number;
}

export type SenderTrustStatus =
  | 'verified'
  | 'staff_approved'
  | 'lookalike_warning'
  | 'unknown_sender'
  | 'quarantined';

export interface SenderVerificationResult {
  status: SenderTrustStatus;
  senderEmail: string;
  senderDomain: string;
  matchedCustomerId?: string;
  matchedCustomerName?: string;
  suspectedImpersonatedDomain?: string;
  reason: string;
}

export type OrderValidationFlagType =
  | 'duplicate_po'
  | 'price_off_contract'
  | 'credit_limit_exceeded'
  | 'unusual_order'
  | 'low_confidence_fields';

export interface OrderValidationFlag {
  type: OrderValidationFlagType;
  severity: 'critical' | 'warning' | 'info';
  message: string;
  details?: string;
}

export interface OrderStatusHistoryEntry {
  status: SalesOrderStatus;
  changedBy: string;
  changedByUid?: string;
  branchId: BranchId;
  timestamp: string;
  reason?: string;
}

export type OrderApprovalTier = 'standard' | 'manager' | 'executive';

export interface AiModelRoutingConfig {
  parseDocument?: string; // e.g. "anthropic:claude-haiku-4-5-20251001" or "openrouter:deepseek/deepseek-chat"
  emailPo?: string;
  scanCheck?: string;
  scanCustomer?: string;
  customModels?: string[];
}

export interface AiExecutionAuditRecord {
  id: string;
  task: 'scan_customer' | 'scan_check' | 'parse_document' | 'email_po';
  providerId: string;
  modelUsed: string;
  fileName: string;
  confidenceScore: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  costPhp: number;
  latencyMs: number;
  status: 'success' | 'error';
  errorMessage?: string;
  triggeredByName?: string;
  createdAt?: string;
}

export interface WorkspaceGovernanceConfig {
  managerApprovalThreshold: number; // Default ₱50,000
  executiveApprovalThreshold: number; // Default ₱100,000
  priceVarianceTolerancePct: number; // Default 2%
  stockReservationDays: number; // Default 3 days
  showLogisticsModule: boolean; // Optional module visibility toggle (Q6)
  showVoiceCopilot: boolean; // Optional module visibility toggle (Q6)
  aiModelConfig?: AiModelRoutingConfig;
}

export const DEFAULT_WORKSPACE_GOVERNANCE: WorkspaceGovernanceConfig = {
  managerApprovalThreshold: 50000,
  executiveApprovalThreshold: 100000,
  priceVarianceTolerancePct: 2,
  stockReservationDays: 3,
  showLogisticsModule: true,
  showVoiceCopilot: true,
};

export interface InboundEmailArchiveRecord {
  id: string;
  gmailMessageId: string;
  threadId?: string;
  subject: string;
  fromName: string;
  fromEmail: string;
  senderDomain: string;
  targetMailbox?: string;
  receivedAt: string;
  snippet?: string;
  bodyTextPreview?: string;
  attachmentNames?: string[];
  senderTrustStatus: SenderTrustStatus;
  senderTrustReason?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  extractionStatus: 'received' | 'extracted' | 'encoded' | 'quarantined' | 'duplicate_skipped';
  linkedSalesOrderId?: string;
  confidenceScore?: number;
  createdAt: string;
  updatedAt: string;
}

export type MappingRuleType = 'sku' | 'uom' | 'ship_to';

export interface LearnedMappingRule {
  id: string;
  clientCompany: string;
  clientCompanyKey: string;
  ruleType: MappingRuleType;
  sourceValue: string;
  targetValue: string;
  targetDescription?: string;
  timesApplied: number;
  learnedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrder {
  id: string;
  orderNumber: string; // e.g. "SO-PCMC-2026-0104"
  clientPoNumber?: string; // e.g. "PO-SM-88492"
  clientName: string;
  clientCompany: string;
  clientEmail: string;
  clientPhone: string;
  deliveryAddress: string;
  city: string;
  stateOrProvince: string;
  postalCode?: string;
  orderDate: string;
  requestedDeliveryDate?: string;
  paymentTerms: string; // '30 Days Net' | 'COD' | 'Check Upon Delivery (Metrobank)' | 'Prepaid Bank Transfer'
  status: SalesOrderStatus;
  sourceEmailId?: string;
  sourceEmailSubject?: string;
  sourceEmailFrom?: string;
  sourceEmailDate?: string;
  emailSnippet?: string;
  lineItems: OrderLineItem[];
  subtotal: number;
  vatRate: number; // 0.12 (12% VAT in Philippines)
  taxAmount: number; // subtotal * 0.12
  discountAmount: number;
  totalAmount: number; // subtotal + taxAmount - discountAmount

  // Philippine Regional & Multi-Branch Management
  branchId?: BranchId; // 'davao_main' | 'gensan'
  warehouseCode?: string; // 'WH-DVO-01' | 'WH-GES-02'

  // BIR Form 2307 Creditable Withholding Tax (EWT)
  withholdingTaxRate?: number; // 0.01 (1% for goods) or 0.02 (2% for services)
  withholdingTaxAmount?: number; // totalAmount * withholdingTaxRate
  netReceivableAmount?: number; // totalAmount - withholdingTaxAmount
  bir2307Status?: 'pending_certificate' | 'certificate_received' | 'not_applicable';
  bir2307CertificateNumber?: string;
  bir2307ReceivedAt?: string;

  // Milestone 1: Approval Gate 1, Credit Hold, Versioning & Audit History
  version?: number;
  amendedFromOrderId?: string;
  amendmentReason?: string;
  stockReservationExpiresAt?: string;
  approvalRequiredTier?: OrderApprovalTier;
  encodedBy?: string;
  encodedByUid?: string;
  approvedBy?: string;
  approvedByUid?: string;
  approvedAt?: string;
  creditHoldReason?: string;
  creditApprovedBy?: string;
  creditApprovedAt?: string;
  validationFlags?: OrderValidationFlag[];
  statusHistory?: OrderStatusHistoryEntry[];
  fieldConfidences?: FieldConfidenceMap;

  // Legacy ERP Sync Tracking (Module 3 / NOAH)
  legacyDocumentNumber?: string; // e.g. "ERP-DOC-2026-8819"
  legacyKeyedAt?: string;
  legacySyncStatus?: 'not_queued' | 'queued' | 'dry_run_verified' | 'synced' | 'failed';
  legacyIdempotencyKey?: string;

  // Money stored in integer centavos for zero-drift ledger reconciliation
  amountCentavos?: number;

  notes?: string;
  encodedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailAttachmentInfo {
  attachmentId: string;
  fileName: string;
  mimeType: string;
  size: number;
  category: EmailAttachmentCategory;
  formatLabel: string;
  isInline?: boolean;
  /** Browser-renderable data URL for image and PDF attachments (in-memory only, never stored in Firestore). */
  dataUrl?: string;
  /** Extracted readable text/table content for Excel, CSV, Word, JSON, XML, or TXT attachments (in-memory only). */
  extractedText?: string;
  isPurchaseOrder?: boolean;
  documentClassification?: string;
  classificationReason?: string;
  detectedFormatLabel?: string;
  confidenceScore?: number;
  fieldConfidences?: FieldConfidenceMap;
  parseStatus: 'pending' | 'parsed_po' | 'not_po' | 'skipped' | 'error';
  parseError?: string;
}

export interface IncomingSalesOrderEmail {
  id: string;
  threadId: string;
  subject: string;
  fromName: string;
  fromEmail: string;
  date: string;
  receivedAt: string;
  snippet: string;
  bodyText: string;
  hasAttachment: boolean;
  attachmentName?: string;
  /** Detailed attachment list with previews and PO classification results (in-memory only). */
  attachments?: EmailAttachmentInfo[];
  /** Primary attachment confirmed as a Purchase Order (if any). */
  primaryPoAttachment?: EmailAttachmentInfo;
  extractionSource?: 'attachment' | 'email_body' | 'combined';
  detectedFormatLabel?: string;
  classificationReason?: string;
  isSalesOrder: boolean;
  confidenceScore: number;
  fieldConfidences?: FieldConfidenceMap;
  senderVerification?: SenderVerificationResult;
  appliedMappingsCount?: number;
  appliedMappingsSummary?: string[];
  suggestedOrder: Partial<SalesOrder>;
  targetMailbox?: string;
  status: 'new' | 'encoded' | 'archived' | 'quarantined';
}
