/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BranchId } from '../types/branchesAndRoles';
import {
  DocumentParseResult,
  ParsableDocumentType,
  ParserModeSelection,
} from '../types/documentParser';
import { recordAiAuditLogInFirestore } from './firestoreErpService';
import {
  FORMAT_LABELS,
  normalizeBankCheckData,
  normalizePurchaseOrderData,
  runLocalDocumentParser,
  validateParsedBankCheck,
  validateParsedPurchaseOrder,
} from '../utils/documentParserEngine';

export type ParserExecutionStrategy = 'auto_hybrid' | 'local_deterministic' | 'ai_multimodal';

export interface UnifiedParseRequest {
  mode: ParserModeSelection;
  strategy: ParserExecutionStrategy;
  fileName: string;
  mimeType: string;
  fileBase64?: string;
  rawText?: string;
  clientFormatHint?: string;
  defaultBranch: BranchId;
  preferredChain?: string;
  triggeredByName?: string;
}

/**
 * Orchestrates local deterministic parsing (instant, zero-cost, offline-capable for CSV/JSON/text/MICR)
 * and server-side Gemini multimodal parsing (images, PDFs, scanned checks, complex/ambiguous PO layouts),
 * always applying deterministic PCHC banking & 12% VAT audit rules to the normalized output.
 */
export async function parseDocumentUnified(
  request: UnifiedParseRequest
): Promise<DocumentParseResult> {
  const hasBinaryMedia = Boolean(
    request.fileBase64 &&
      (request.mimeType.startsWith('image/') || request.mimeType.includes('pdf'))
  );
  const hasText = Boolean(request.rawText && request.rawText.trim().length > 0);
  const forcedType: ParsableDocumentType | undefined =
    request.mode === 'auto' ? undefined : request.mode;

  // Use instant deterministic parser when explicitly selected OR in auto_hybrid for text-only documents
  if (
    request.strategy === 'local_deterministic' ||
    (request.strategy === 'auto_hybrid' && !hasBinaryMedia && hasText && !request.clientFormatHint?.trim())
  ) {
    if (!hasText) {
      throw new Error(
        'Instant Local Parser requires text, CSV, JSON, or EML content. Switch to AI Multimodal Hybrid for scanned images or PDFs.'
      );
    }
    return runLocalDocumentParser({
      rawText: request.rawText || '',
      fileName: request.fileName,
      mimeType: request.mimeType,
      forcedType,
      defaultBranch: request.defaultBranch,
    });
  }

  // Multimodal AI Hybrid via server-side /api/parse-document
  const response = await fetch('/api/parse-document', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: request.mode,
      fileBase64: request.fileBase64,
      mimeType: request.mimeType,
      rawText: request.rawText,
      fileName: request.fileName,
      clientFormatHint: request.clientFormatHint,
      preferredChain: request.preferredChain,
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.success || !payload?.result) {
    const errMsg = payload?.error || `Document parsing request failed (HTTP ${response.status}).`;
    void recordAiAuditLogInFirestore({
      task: 'parse_document',
      providerId: payload?.providerId || 'gateway',
      modelUsed: payload?.modelUsed || request.preferredChain || 'default',
      fileName: request.fileName,
      confidenceScore: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      costUsd: 0,
      costPhp: 0,
      latencyMs: 0,
      status: 'error',
      errorMessage: errMsg,
      triggeredByName: request.triggeredByName,
    });
    throw new Error(errMsg);
  }

  const aiResult = payload.result;
  const resolvedType: ParsableDocumentType =
    aiResult.documentType === 'bank_check' ? 'bank_check' : 'purchase_order';
  const id = `parse_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const parsedAt = new Date().toISOString();
  const confidenceScore = Math.max(0, Math.min(100, Number(aiResult.confidenceScore) || 92));
  const providerId = String(payload.providerId || 'gemini');
  const modelUsed = String(payload.modelUsed || 'gemini-4-hydrogen');
  const aiUsage = payload.usage;
  const latencyMs = typeof payload.latencyMs === 'number' ? payload.latencyMs : undefined;

  void recordAiAuditLogInFirestore({
    task: 'parse_document',
    providerId,
    modelUsed,
    fileName: request.fileName,
    confidenceScore,
    promptTokens: aiUsage?.promptTokens || 0,
    completionTokens: aiUsage?.completionTokens || 0,
    totalTokens: aiUsage?.totalTokens || 0,
    costUsd: aiUsage?.costUsd || 0,
    costPhp: aiUsage?.costPhp || 0,
    latencyMs: latencyMs || 0,
    status: 'success',
    triggeredByName: request.triggeredByName,
  });

  if (resolvedType === 'bank_check') {
    const normalizedCheck = normalizeBankCheckData(aiResult.bankCheck || {});
    const auditChecks = validateParsedBankCheck(normalizedCheck);
    const detectedFormat = hasBinaryMedia
      ? 'multimodal_scanned_check'
      : normalizedCheck.checkType === 'managers_check' ||
        normalizedCheck.checkType === 'cashiers_check'
      ? 'managers_cashiers_check'
      : normalizedCheck.clearingCategory === 'post_dated'
      ? 'post_dated_check'
      : 'philippine_commercial_check';

    return {
      id,
      documentType: 'bank_check',
      detectedFormat,
      formatLabel: aiResult.detectedFormatLabel || FORMAT_LABELS[detectedFormat],
      engineUsed: 'gemini_multimodal_hybrid',
      providerId,
      modelUsed,
      aiUsage,
      latencyMs,
      confidenceScore,
      sourceFileName: request.fileName,
      sourceMimeType: request.mimeType,
      sourcePreviewUrl: hasBinaryMedia ? request.fileBase64 : undefined,
      rawTextExcerpt: request.rawText ? request.rawText.slice(0, 500) : undefined,
      parsedAt,
      summary:
        aiResult.summary ||
        `${normalizedCheck.bankName} Check #${normalizedCheck.checkNumber || 'Unknown'} · ₱${normalizedCheck.amount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
      auditChecks,
      bankCheck: normalizedCheck,
    };
  }

  const normalizedPo = normalizePurchaseOrderData(
    aiResult.purchaseOrder || {},
    request.defaultBranch
  );
  const auditChecks = validateParsedPurchaseOrder(normalizedPo);
  const detectedFormat = hasBinaryMedia ? 'multimodal_scanned_po' : 'retail_tabular_po';

  return {
    id,
    documentType: 'purchase_order',
    detectedFormat,
    formatLabel: aiResult.detectedFormatLabel || FORMAT_LABELS[detectedFormat],
    engineUsed: 'gemini_multimodal_hybrid',
    providerId,
    modelUsed,
    aiUsage,
    latencyMs,
    confidenceScore,
    sourceFileName: request.fileName,
    sourceMimeType: request.mimeType,
    sourcePreviewUrl: hasBinaryMedia ? request.fileBase64 : undefined,
    rawTextExcerpt: request.rawText ? request.rawText.slice(0, 500) : undefined,
    parsedAt,
    summary:
      aiResult.summary ||
      `${normalizedPo.clientCompany || 'Client PO'} (${normalizedPo.poNumber || 'No PO#'}) · ${normalizedPo.lineItems.length} item(s) · ₱${normalizedPo.computedTotalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
    auditChecks,
    purchaseOrder: normalizedPo,
  };
}
