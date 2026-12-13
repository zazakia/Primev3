/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BranchId } from './branchesAndRoles';
import { OrderLineItem } from './salesOrder';

export type ParsableDocumentType = 'purchase_order' | 'bank_check';

export type ParserModeSelection = 'auto' | ParsableDocumentType;

export type DetectedDocumentFormat =
  | 'retail_tabular_po'
  | 'csv_spreadsheet_po'
  | 'json_edi_po'
  | 'email_narrative_po'
  | 'multimodal_scanned_po'
  | 'philippine_commercial_check'
  | 'managers_cashiers_check'
  | 'post_dated_check'
  | 'micr_check_record'
  | 'multimodal_scanned_check';

export type ValidationSeverity = 'pass' | 'warning' | 'error';

export interface ParserAuditCheck {
  id: string;
  label: string;
  severity: ValidationSeverity;
  detail: string;
}

export interface ParsedPurchaseOrderData {
  poNumber: string;
  clientCompany: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  clientTin: string;
  deliveryAddress: string;
  city: string;
  stateOrProvince: string;
  postalCode: string;
  branchId: BranchId;
  orderDate: string;
  requestedDeliveryDate: string;
  paymentTerms: string;
  currency: string;
  vatMode: 'exclusive' | 'inclusive' | 'exempt';
  lineItems: OrderLineItem[];
  statedSubtotal?: number;
  statedTaxAmount?: number;
  statedDiscountAmount?: number;
  statedTotalAmount?: number;
  computedSubtotal: number;
  computedTaxAmount: number;
  computedDiscountAmount: number;
  computedTotalAmount: number;
  notes: string;
}

export interface MicrComponents {
  rawLine: string;
  checkSerialNumber: string;
  brstnCode: string;
  accountNumber: string;
  resolvedBankName?: string;
}

export type CheckClearingCategory = 'current' | 'post_dated' | 'stale' | 'unknown_date';

export type BankCheckCategory =
  | 'corporate_check'
  | 'managers_check'
  | 'cashiers_check'
  | 'personal_check'
  | 'government_check';

export interface ParsedBankCheckData {
  bankName: string;
  bankShortCode: string;
  branch: string;
  brstnCode: string;
  checkType: BankCheckCategory;
  checkNumber: string;
  accountNumber: string;
  checkDate: string;
  clearingCategory: CheckClearingCategory;
  payee: string;
  amount: number;
  amountInWords: string;
  wordsParsedAmount?: number | null;
  currency: string;
  issuerName: string;
  signatories: string;
  isCrossed: boolean;
  micrLine: string;
  micr?: MicrComponents | null;
  remarks: string;
}

export interface DocumentParseResult {
  id: string;
  documentType: ParsableDocumentType;
  detectedFormat: DetectedDocumentFormat;
  formatLabel: string;
  engineUsed: 'deterministic_local' | 'gemini_multimodal_hybrid';
  providerId?: string;
  modelUsed?: string;
  aiUsage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    costUsd: number;
    costPhp: number;
    pricingKnown: boolean;
  };
  latencyMs?: number;
  confidenceScore: number;
  sourceFileName: string;
  sourceMimeType: string;
  sourcePreviewUrl?: string;
  rawTextExcerpt?: string;
  parsedAt: string;
  summary: string;
  auditChecks: ParserAuditCheck[];
  purchaseOrder?: ParsedPurchaseOrderData;
  bankCheck?: ParsedBankCheckData;
  committedRecordId?: string;
  committedRecordLabel?: string;
}

export interface SampleDocumentPreset {
  id: string;
  title: string;
  subtitle: string;
  documentType: ParsableDocumentType;
  formatTag: string;
  fileName: string;
  mimeType: string;
  rawText: string;
}
