/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  EmailAttachmentInfo,
  FieldConfidenceMap,
  IncomingSalesOrderEmail,
  OrderLineItem,
  SalesOrder,
} from '../types/salesOrder';
import { BranchId } from '../types/branchesAndRoles';
import { calculateOrderTotals, generateOrderNumber } from '../utils/salesOrderStorage';
import {
  encodeRfc2822MessageBase64Url,
  isValidAlertEmail,
  SalesOrderAlertEmailPayload,
} from '../utils/orderAlertService';
import {
  base64UrlToStandardBase64,
  buildAttachmentDataUrl,
  classifyEmailAttachment,
  hasPurchaseOrderSignalsInEmail,
} from '../utils/emailAttachmentUtils';
import { normalizePurchaseOrderData, parsePurchaseOrderText } from '../utils/documentParserEngine';
import type { ParsedPurchaseOrderData } from '../types/documentParser';
import { recordAiAuditLogInFirestore } from './firestoreErpService';

let configuredEmailPoChain: string | undefined;

export function setEmailPoPreferredChain(chain?: string): void {
  configuredEmailPoChain = chain?.trim() || undefined;
}

export const DEFAULT_MONITORED_MAILBOX_LABEL = 'Connected Google Account';

export const GMAIL_SALES_ORDER_QUERY =
  '(subject:(order OR "sales order" OR "purchase order" OR PO OR RFQ) OR has:attachment)';

const MAX_MESSAGES_PER_SYNC = 8;
const MAX_ATTACHMENTS_PER_EMAIL = 2;

// In-memory cache keyed by `${messageId}:${attachmentId}` so re-syncs never waste Gemini quota
const analyzedAttachmentCache = new Map<string, ServerEmailPoApiPayload>();

export function clearGmailAttachmentAnalysisCache(): void {
  analyzedAttachmentCache.clear();
}

function decodeBase64UrlUtf8(encoded: string): string {
  try {
    const standard = base64UrlToStandardBase64(encoded);
    if (!standard) return '';
    const binary = atob(standard);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

export interface RawGmailAttachmentPart {
  attachmentId: string;
  inlineBase64Url?: string;
  fileName: string;
  mimeType: string;
  size: number;
  isInline: boolean;
}

export interface MimeExtraction {
  plainText: string;
  htmlText: string;
  attachments: string[];
  attachmentParts: RawGmailAttachmentPart[];
}

function getPartHeaderValue(part: any, headerName: string): string {
  if (!Array.isArray(part?.headers)) return '';
  const target = headerName.toLowerCase();
  const found = part.headers.find(
    (h: { name?: string; value?: string }) => String(h?.name || '').toLowerCase() === target
  );
  return found?.value ? String(found.value) : '';
}

export function extractMimeParts(part: any, acc: MimeExtraction): void {
  if (!part) return;

  const fileName = part.filename ? String(part.filename).trim() : '';
  const mimeType = String(part.mimeType || '').toLowerCase();
  const disposition = getPartHeaderValue(part, 'content-disposition').toLowerCase();
  const contentId = getPartHeaderValue(part, 'content-id');
  const isInline =
    disposition.startsWith('inline') ||
    (Boolean(contentId) && !disposition.includes('attachment'));

  if (fileName.length > 0 && (part.body?.attachmentId || part.body?.data)) {
    acc.attachments.push(fileName);
    acc.attachmentParts.push({
      attachmentId: part.body?.attachmentId ? String(part.body.attachmentId) : `inline_${acc.attachmentParts.length}`,
      inlineBase64Url: !part.body?.attachmentId && part.body?.data ? String(part.body.data) : undefined,
      fileName,
      mimeType: mimeType || 'application/octet-stream',
      size: Number(part.body?.size) || 0,
      isInline,
    });
  } else if (fileName.length > 0) {
    acc.attachments.push(fileName);
  }

  if (part.body?.data && !fileName) {
    const decoded = decodeBase64UrlUtf8(part.body.data);
    if (mimeType === 'text/plain' && !acc.plainText) {
      acc.plainText = decoded;
    } else if (mimeType === 'text/html' && !acc.htmlText) {
      acc.htmlText = decoded;
    } else if (!acc.plainText && mimeType.startsWith('text/')) {
      acc.plainText = decoded;
    }
  }

  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      extractMimeParts(child, acc);
    }
  }
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Parses raw email body and extracts Sales Order details and line items.
 */
export function parseSalesOrderFromEmailText(
  bodyText: string,
  subject = '',
  _fromEmail = ''
): Partial<SalesOrder> {
  const lineItems: OrderLineItem[] = [];

  const itemRegex =
    /(?:(\d+)\.\s*)?(?:(?:Item\s*Code:\s*)?([A-Z0-9-]+)\s*[-:]?\s*)?([^@\n]+?)\s*Qty:\s*(\d+)\s*([a-zA-Z]+)?\s*@\s*(?:PHP|₱)?\s*([\d,]+(?:\.\d{2})?)\s*(?:[=/]\s*(?:PHP|₱)?\s*([\d,]+(?:\.\d{2})?))?/gi;

  let match;
  let itemIndex = 1;
  while ((match = itemRegex.exec(bodyText)) !== null) {
    const rawCode = match[2]?.trim() || `PCMC-ITM-${String(itemIndex).padStart(3, '0')}`;
    const rawDesc = match[3]?.replace(/^[-:]\s*/, '').trim() || 'Commercial Merchandise Item';
    const qty = parseInt(match[4] || '1', 10);
    const uom = match[5]?.trim().toLowerCase() || 'pcs';
    const price = parseFloat((match[6] || '0').replace(/,/g, ''));
    const lineTotal = match[7] ? parseFloat(match[7].replace(/,/g, '')) : qty * price;

    if (qty > 0 && price > 0) {
      lineItems.push({
        id: `item_parsed_${itemIndex}_${Date.now()}`,
        itemCode: rawCode,
        description: rawDesc,
        quantity: qty,
        uom: uom || 'pcs',
        unitPrice: price,
        lineTotal: lineTotal || qty * price,
      });
      itemIndex++;
    }
  }

  const poMatch =
    bodyText.match(/(?:PO\s*#?|Purchase\s*Order\s*#?|PO\s*NUMBER:\s*)([A-Z0-9-]+)/i) ||
    subject.match(/(?:PO\s*#?|Purchase\s*Order\s*#?)([A-Z0-9-]+)/i);
  const clientPoNumber = poMatch ? poMatch[1].trim() : undefined;

  const companyMatch = bodyText.match(
    /(?:FROM:\s*([^,\n]+(?:Group|Inc|Corp|Corporation|Holdings|Supermalls|Malls|Company|Retail)?))/i
  );
  const clientCompany = companyMatch ? companyMatch[1].trim() : undefined;

  const addressMatch = bodyText.match(
    /(?:DELIVERY\s*ADDRESS|SHIP\s*TO|DELIVERY\s*POINT):\s*([^\n]+(?:\n[^\n]+)?)/i
  );
  const deliveryAddress = addressMatch
    ? addressMatch[1].replace(/\n/g, ', ').trim()
    : undefined;

  // Fallback to richer deterministic PO parser if body uses tabular/bullet/CSV style
  if (lineItems.length === 0 && bodyText.trim().length > 20) {
    const richParsed = parsePurchaseOrderText(bodyText, {
      fileName: 'email-body.txt',
    });
    if (richParsed.data.lineItems.length > 0) {
      return {
        clientPoNumber: richParsed.data.poNumber || clientPoNumber,
        clientCompany: richParsed.data.clientCompany || clientCompany,
        clientName: richParsed.data.clientName || undefined,
        clientPhone: richParsed.data.clientPhone || undefined,
        deliveryAddress: richParsed.data.deliveryAddress || deliveryAddress,
        city: richParsed.data.city || undefined,
        stateOrProvince: richParsed.data.stateOrProvince || undefined,
        postalCode: richParsed.data.postalCode || undefined,
        paymentTerms: richParsed.data.paymentTerms || undefined,
        requestedDeliveryDate: richParsed.data.requestedDeliveryDate || undefined,
        lineItems: richParsed.data.lineItems,
        subtotal: richParsed.data.computedSubtotal,
        vatRate: richParsed.data.vatMode === 'exempt' ? 0 : 0.12,
        taxAmount: richParsed.data.computedTaxAmount,
        discountAmount: richParsed.data.computedDiscountAmount,
        totalAmount: richParsed.data.computedTotalAmount,
      };
    }
  }

  const totals = calculateOrderTotals(lineItems);

  return {
    clientPoNumber,
    clientCompany,
    deliveryAddress,
    lineItems,
    subtotal: totals.subtotal,
    vatRate: 0.12,
    taxAmount: totals.taxAmount,
    discountAmount: 0,
    totalAmount: totals.totalAmount,
  };
}

/**
 * Downloads a single Gmail attachment binary payload using users/me/messages/{id}/attachments/{attachmentId}.
 */
export async function fetchGmailAttachmentBase64(
  accessToken: string,
  messageId: string,
  attachmentId: string
): Promise<{ standardBase64?: string; size?: number; error?: string }> {
  try {
    const res = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
        messageId
      )}/attachments/${encodeURIComponent(attachmentId)}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      return {
        error:
          errJson.error?.message ||
          `Failed to download Gmail attachment (HTTP ${res.status}).`,
      };
    }

    const data = await res.json();
    const standardBase64 = base64UrlToStandardBase64(data.data || '');
    if (!standardBase64) {
      return { error: 'Attachment payload returned empty data from Gmail.' };
    }

    return {
      standardBase64,
      size: Number(data.size) || Math.floor((standardBase64.length * 3) / 4),
    };
  } catch (error: unknown) {
    return {
      error:
        error instanceof Error ? error.message : 'Unable to download Gmail attachment.',
    };
  }
}

interface ServerEmailPoApiPayload {
  isPurchaseOrder: boolean;
  documentClassification?: string;
  classificationReason?: string;
  detectedFormatLabel?: string;
  confidenceScore?: number;
  fieldConfidences?: FieldConfidenceMap;
  summary?: string;
  extractedTextPreview?: string;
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
  purchaseOrder?: Partial<ParsedPurchaseOrderData>;
}

export function deriveFallbackFieldConfidences(
  suggested: Partial<SalesOrder>,
  overallConfidence: number
): FieldConfidenceMap {
  const high = Math.max(85, Math.min(99, Math.round(overallConfidence || 92)));
  return {
    poNumber: suggested.clientPoNumber ? high : 62,
    clientCompany: suggested.clientCompany ? high : 68,
    clientName: suggested.clientName ? high : 74,
    deliveryAddress: suggested.deliveryAddress ? Math.max(82, high - 3) : 58,
    paymentTerms: suggested.paymentTerms ? Math.max(84, high - 2) : 70,
    orderDate: suggested.orderDate ? high : 78,
    lineItems: suggested.lineItems && suggested.lineItems.length > 0 ? high : 50,
  };
}

/**
 * Sends a downloaded email attachment to the server-side multimodal PO classifier & extractor.
 */
async function analyzeAttachmentWithServer(params: {
  cacheKey?: string;
  bypassCache?: boolean;
  emailSubject: string;
  emailFrom: string;
  emailBody: string;
  fileName: string;
  mimeType: string;
  base64Data: string;
}): Promise<{ data?: ServerEmailPoApiPayload; error?: string; quotaExceeded?: boolean }> {
  if (params.cacheKey && !params.bypassCache) {
    const cached = analyzedAttachmentCache.get(params.cacheKey);
    if (cached) {
      return { data: cached };
    }
  }

  try {
    const response = await fetch('/api/parse-email-po', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emailSubject: params.emailSubject,
        emailFrom: params.emailFrom,
        emailBody: params.emailBody,
        preferredChain: configuredEmailPoChain,
        attachment: {
          fileName: params.fileName,
          mimeType: params.mimeType,
          base64Data: params.base64Data,
        },
      }),
    });

    const json = await response.json().catch(() => ({}));
    if (!response.ok || !json.success || !json.result) {
      const isQuota = response.status === 429 || Boolean(json.quotaExceeded);
      const errMsg = json.error || `Email PO analyzer failed (HTTP ${response.status}).`;
      void recordAiAuditLogInFirestore({
        task: 'email_po',
        providerId: 'gateway',
        modelUsed: configuredEmailPoChain || 'default',
        fileName: params.fileName,
        confidenceScore: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        costUsd: 0,
        costPhp: 0,
        latencyMs: 0,
        status: 'error',
        errorMessage: errMsg,
      });
      return {
        error: errMsg,
        quotaExceeded: isQuota,
      };
    }

    const resultData = json.result as ServerEmailPoApiPayload;
    if (resultData.modelUsed) {
      void recordAiAuditLogInFirestore({
        task: 'email_po',
        providerId: resultData.providerId || 'gemini',
        modelUsed: resultData.modelUsed,
        fileName: params.fileName,
        confidenceScore: Number(resultData.confidenceScore || 0),
        promptTokens: resultData.aiUsage?.promptTokens || 0,
        completionTokens: resultData.aiUsage?.completionTokens || 0,
        totalTokens: resultData.aiUsage?.totalTokens || 0,
        costUsd: resultData.aiUsage?.costUsd || 0,
        costPhp: resultData.aiUsage?.costPhp || 0,
        latencyMs: resultData.latencyMs || 0,
        status: 'success',
      });
    }
    if (params.cacheKey) {
      analyzedAttachmentCache.set(params.cacheKey, resultData);
    }
    return { data: resultData };
  } catch (error: unknown) {
    return {
      error:
        error instanceof Error
          ? error.message
          : 'Unable to reach server PO attachment analyzer.',
    };
  }
}

function mergeParsedPoIntoSuggestedOrder(
  poRaw: Partial<ParsedPurchaseOrderData>,
  fallbackEmail: {
    fromName: string;
    fromEmail: string;
    bodySuggested: Partial<SalesOrder>;
  },
  defaultBranch: BranchId = 'davao_main'
): Partial<SalesOrder> {
  const normalized = normalizePurchaseOrderData(poRaw, defaultBranch);
  const bodySug = fallbackEmail.bodySuggested || {};
  const lineItems =
    normalized.lineItems.length > 0 ? normalized.lineItems : bodySug.lineItems || [];
  const discount = normalized.computedDiscountAmount || bodySug.discountAmount || 0;
  const vatRate = normalized.vatMode === 'exempt' ? 0 : 0.12;

  const totals =
    normalized.lineItems.length > 0
      ? {
          subtotal: normalized.computedSubtotal,
          taxAmount: normalized.computedTaxAmount,
          discountAmount: normalized.computedDiscountAmount,
          totalAmount: normalized.computedTotalAmount,
        }
      : calculateOrderTotals(lineItems, discount, vatRate);

  return {
    clientPoNumber: normalized.poNumber || bodySug.clientPoNumber,
    clientCompany:
      normalized.clientCompany || bodySug.clientCompany || fallbackEmail.fromName,
    clientName:
      normalized.clientName || bodySug.clientName || fallbackEmail.fromName,
    clientEmail:
      normalized.clientEmail || bodySug.clientEmail || fallbackEmail.fromEmail,
    clientPhone: normalized.clientPhone || bodySug.clientPhone || '',
    deliveryAddress: normalized.deliveryAddress || bodySug.deliveryAddress || '',
    city: normalized.city || bodySug.city || '',
    stateOrProvince: normalized.stateOrProvince || bodySug.stateOrProvince || '',
    postalCode: normalized.postalCode || bodySug.postalCode || '',
    orderDate: normalized.orderDate || bodySug.orderDate,
    requestedDeliveryDate:
      normalized.requestedDeliveryDate || bodySug.requestedDeliveryDate,
    paymentTerms:
      normalized.paymentTerms || bodySug.paymentTerms || 'Check Upon Delivery (Metrobank)',
    branchId: normalized.branchId || bodySug.branchId,
    lineItems,
    subtotal: totals.subtotal,
    vatRate,
    taxAmount: totals.taxAmount,
    discountAmount: totals.discountAmount,
    totalAmount: totals.totalAmount,
    notes: normalized.notes || bodySug.notes,
  };
}

/**
 * Re-analyzes a single attachment on an already-fetched email (e.g. retry after transient error).
 */
export async function reanalyzeEmailAttachment(
  accessToken: string | null,
  email: IncomingSalesOrderEmail,
  attachment: EmailAttachmentInfo,
  defaultBranch: BranchId = 'davao_main'
): Promise<{ updatedEmail: IncomingSalesOrderEmail; error?: string }> {
  if (!accessToken) {
    return {
      updatedEmail: email,
      error: 'Connect a Google account to download and re-analyze this attachment.',
    };
  }

  let standardBase64 = '';
  if (attachment.dataUrl && attachment.dataUrl.includes(',')) {
    standardBase64 = attachment.dataUrl.split(',')[1] || '';
  } else {
    const dl = await fetchGmailAttachmentBase64(accessToken, email.id, attachment.attachmentId);
    if (!dl.standardBase64) {
      return {
        updatedEmail: email,
        error: dl.error || 'Could not download attachment from Gmail.',
      };
    }
    standardBase64 = dl.standardBase64;
  }

  const analyzed = await analyzeAttachmentWithServer({
    cacheKey: `${email.id}:${attachment.attachmentId}`,
    bypassCache: true,
    emailSubject: email.subject,
    emailFrom: `${email.fromName} <${email.fromEmail}>`,
    emailBody: email.bodyText,
    fileName: attachment.fileName,
    mimeType: attachment.mimeType,
    base64Data: standardBase64,
  });

  if (analyzed.error || !analyzed.data) {
    const updatedAttachments = (email.attachments || []).map((att) =>
      att.attachmentId === attachment.attachmentId
        ? { ...att, parseStatus: 'error' as const, parseError: analyzed.error }
        : att
    );
    return {
      updatedEmail: { ...email, attachments: updatedAttachments },
      error: analyzed.error || 'Attachment analysis failed.',
    };
  }

  const res = analyzed.data;
  const updatedAtt: EmailAttachmentInfo = {
    ...attachment,
    dataUrl:
      attachment.dataUrl ||
      (attachment.category === 'image' || attachment.category === 'pdf'
        ? buildAttachmentDataUrl(attachment.mimeType, standardBase64)
        : undefined),
    extractedText: res.extractedTextPreview || attachment.extractedText,
    isPurchaseOrder: Boolean(res.isPurchaseOrder),
    documentClassification: res.documentClassification,
    classificationReason: res.classificationReason,
    detectedFormatLabel: res.detectedFormatLabel || attachment.formatLabel,
    confidenceScore: res.confidenceScore,
    fieldConfidences: res.fieldConfidences,
    parseStatus: res.isPurchaseOrder ? 'parsed_po' : 'not_po',
    parseError: undefined,
  };

  const updatedAttachments = (email.attachments || []).map((att) =>
    att.attachmentId === attachment.attachmentId ? updatedAtt : att
  );

  let suggestedOrder = email.suggestedOrder;
  let primaryPoAttachment = email.primaryPoAttachment;
  let extractionSource = email.extractionSource;
  let confidenceScore = email.confidenceScore;
  let fieldConfidences = email.fieldConfidences;

  if (res.isPurchaseOrder && res.purchaseOrder) {
    suggestedOrder = mergeParsedPoIntoSuggestedOrder(
      res.purchaseOrder,
      {
        fromName: email.fromName,
        fromEmail: email.fromEmail,
        bodySuggested: email.suggestedOrder,
      },
      defaultBranch
    );
    primaryPoAttachment = updatedAtt;
    extractionSource = 'attachment';
    confidenceScore = res.confidenceScore ?? 94;
    fieldConfidences =
      res.fieldConfidences || deriveFallbackFieldConfidences(suggestedOrder, confidenceScore);
  }

  return {
    updatedEmail: {
      ...email,
      attachments: updatedAttachments,
      primaryPoAttachment,
      extractionSource,
      detectedFormatLabel: updatedAtt.detectedFormatLabel || email.detectedFormatLabel,
      classificationReason: updatedAtt.classificationReason || email.classificationReason,
      confidenceScore,
      fieldConfidences,
      suggestedOrder,
    },
  };
}

/**
 * Reads the authenticated Google account's Gmail address using users/me/profile.
 */
export async function fetchGmailProfile(
  accessToken: string | null
): Promise<{ emailAddress?: string; error?: string }> {
  if (!accessToken) {
    return { error: 'Missing Google OAuth access token.' };
  }

  try {
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      return {
        error: errJson.error?.message || `Gmail profile request failed (HTTP ${res.status}).`,
      };
    }
    const data = await res.json();
    const emailAddress =
      typeof data.emailAddress === 'string' && data.emailAddress.trim().length > 0
        ? data.emailAddress.trim()
        : undefined;
    return { emailAddress };
  } catch (error: unknown) {
    return {
      error: error instanceof Error ? error.message : 'Unable to read Gmail profile.',
    };
  }
}

export interface FetchGmailSalesOrdersResult {
  emails: IncomingSalesOrderEmail[];
  isLive: boolean;
  connectedEmail?: string;
  attachmentPoCount?: number;
  skippedNonPoCount?: number;
  quotaWarning?: string;
  error?: string;
}

/**
 * Fetches live Gmail messages from whichever Google / Gmail account is authenticated,
 * inspects email bodies AND attached files (Images, PDFs, Excel, CSV, Word, JSON/XML, Text),
 * classifies whether attachments are Purchase Orders, and returns verified PO candidates ready
 * for Split-Screen Verification and Auto-Encode Order.
 */
export async function fetchGmailSalesOrders(
  accessToken: string | null,
  connectedEmailHint?: string,
  options: { defaultBranch?: BranchId; maxMessages?: number } = {}
): Promise<FetchGmailSalesOrdersResult> {
  if (!accessToken) {
    return {
      emails: [],
      isLive: false,
      error: 'Connect any Google account with Gmail read access to load live incoming PO emails.',
    };
  }

  const defaultBranch = options.defaultBranch || 'davao_main';
  const maxMessages = options.maxMessages || MAX_MESSAGES_PER_SYNC;

  try {
    const query = encodeURIComponent(GMAIL_SALES_ORDER_QUERY);
    const [profileResult, listRes] = await Promise.all([
      fetchGmailProfile(accessToken).catch(() => ({ emailAddress: undefined })),
      fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${query}&maxResults=${maxMessages}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      ),
    ]);

    const connectedEmail =
      profileResult.emailAddress ||
      (connectedEmailHint && connectedEmailHint.trim().length > 0
        ? connectedEmailHint.trim()
        : undefined);

    if (!listRes.ok) {
      const errJson = await listRes.json().catch(() => ({}));
      const msg =
        errJson.error?.message ||
        `Gmail API returned HTTP ${listRes.status}. Reconnect Gmail OAuth to refresh permissions.`;
      return {
        emails: [],
        isLive: false,
        connectedEmail,
        error: msg,
      };
    }

    const listData = await listRes.json();
    const messageSummaries = listData.messages || [];

    if (messageSummaries.length === 0) {
      return {
        emails: [],
        isLive: true,
        connectedEmail,
        attachmentPoCount: 0,
        skippedNonPoCount: 0,
      };
    }

    const fetchedEmails: IncomingSalesOrderEmail[] = [];
    let attachmentPoCount = 0;
    let skippedNonPoCount = 0;
    let quotaWarning: string | undefined;

    for (const msg of messageSummaries.slice(0, maxMessages)) {
      try {
        const detailRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=full`,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          }
        );
        if (!detailRes.ok) continue;

        const detail = await detailRes.json();
        const headers: Record<string, string> = {};
        (detail.payload?.headers || []).forEach((h: { name: string; value: string }) => {
          headers[h.name.toLowerCase()] = h.value;
        });

        const subject = headers['subject'] || 'No Subject';
        const fromHeader = headers['from'] || 'Unknown Sender';
        const dateHeader = headers['date'] || new Date().toISOString();

        let fromName = fromHeader;
        let fromEmail = fromHeader;
        const fromMatch = fromHeader.match(/^(.*?)\s*<(.+?)>$/);
        if (fromMatch) {
          fromName = fromMatch[1].replace(/"/g, '').trim() || fromMatch[2];
          fromEmail = fromMatch[2].trim();
        }

        const extraction: MimeExtraction = {
          plainText: '',
          htmlText: '',
          attachments: [],
          attachmentParts: [],
        };
        extractMimeParts(detail.payload, extraction);

        const bodyText =
          extraction.plainText ||
          (extraction.htmlText ? stripHtmlTags(extraction.htmlText) : '') ||
          detail.snippet ||
          '';

        const bodyParsed = parseSalesOrderFromEmailText(bodyText, subject, fromEmail);
        const bodyHasPoSignals = hasPurchaseOrderSignalsInEmail(
          subject,
          bodyText,
          bodyParsed.lineItems?.length || 0
        );

        // Classify and inspect supported attachments (PDF, Images, Excel/CSV, Word, JSON/XML, TXT)
        const inspectedAttachments: EmailAttachmentInfo[] = [];
        let primaryPoAttachment: EmailAttachmentInfo | undefined;
        let bestAttachmentPoPayload: Partial<ParsedPurchaseOrderData> | undefined;
        let bestAttachmentConfidence = 0;
        let analyzedCount = 0;

        for (const rawAtt of extraction.attachmentParts) {
          const classified = classifyEmailAttachment(
            rawAtt.fileName,
            rawAtt.mimeType,
            rawAtt.size,
            rawAtt.isInline
          );

          if (!classified.isSupportedForPoCheck || analyzedCount >= MAX_ATTACHMENTS_PER_EMAIL) {
            inspectedAttachments.push({
              attachmentId: rawAtt.attachmentId,
              fileName: rawAtt.fileName,
              mimeType: classified.normalizedMimeType,
              size: rawAtt.size,
              category: classified.category,
              formatLabel: classified.formatLabel,
              isInline: rawAtt.isInline,
              parseStatus: 'skipped',
              classificationReason:
                classified.skipReason || 'Skipped (per-email attachment inspection limit reached)',
            });
            continue;
          }

          const cacheKey = `${detail.id}:${rawAtt.attachmentId}`;
          const alreadyCached = analyzedAttachmentCache.has(cacheKey);

          // If quota was hit earlier in this sync pass and this attachment isn't cached, stop hammering API
          if (quotaWarning && !alreadyCached) {
            inspectedAttachments.push({
              attachmentId: rawAtt.attachmentId,
              fileName: rawAtt.fileName,
              mimeType: classified.normalizedMimeType,
              size: rawAtt.size,
              category: classified.category,
              formatLabel: classified.formatLabel,
              isInline: rawAtt.isInline,
              parseStatus: 'error',
              parseError: quotaWarning,
            });
            continue;
          }

          analyzedCount++;

          let standardBase64 = rawAtt.inlineBase64Url
            ? base64UrlToStandardBase64(rawAtt.inlineBase64Url)
            : '';
          let actualSize = rawAtt.size;
          let downloadError: string | undefined;

          if (!standardBase64) {
            const downloaded = await fetchGmailAttachmentBase64(
              accessToken,
              detail.id,
              rawAtt.attachmentId
            );
            if (downloaded.standardBase64) {
              standardBase64 = downloaded.standardBase64;
              actualSize = downloaded.size || rawAtt.size;
            } else {
              downloadError = downloaded.error;
            }
          }

          if (!standardBase64) {
            inspectedAttachments.push({
              attachmentId: rawAtt.attachmentId,
              fileName: rawAtt.fileName,
              mimeType: classified.normalizedMimeType,
              size: actualSize,
              category: classified.category,
              formatLabel: classified.formatLabel,
              isInline: rawAtt.isInline,
              parseStatus: 'error',
              parseError: downloadError || 'Unable to download attachment bytes.',
            });
            continue;
          }

          const previewDataUrl =
            classified.category === 'image' || classified.category === 'pdf'
              ? buildAttachmentDataUrl(classified.normalizedMimeType, standardBase64)
              : undefined;

          const analyzed = await analyzeAttachmentWithServer({
            cacheKey,
            emailSubject: subject,
            emailFrom: fromHeader,
            emailBody: bodyText,
            fileName: rawAtt.fileName,
            mimeType: classified.normalizedMimeType,
            base64Data: standardBase64,
          });

          if (analyzed.error || !analyzed.data) {
            if (analyzed.quotaExceeded) {
              quotaWarning = analyzed.error;
            }
            inspectedAttachments.push({
              attachmentId: rawAtt.attachmentId,
              fileName: rawAtt.fileName,
              mimeType: classified.normalizedMimeType,
              size: actualSize,
              category: classified.category,
              formatLabel: classified.formatLabel,
              isInline: rawAtt.isInline,
              dataUrl: previewDataUrl,
              parseStatus: 'error',
              parseError: analyzed.error || 'Attachment PO classification failed.',
            });
            continue;
          }

          const aiResult = analyzed.data;
          const isPo = Boolean(aiResult.isPurchaseOrder);
          const confidence =
            typeof aiResult.confidenceScore === 'number'
              ? aiResult.confidenceScore
              : isPo
              ? 92
              : 85;

          const attInfo: EmailAttachmentInfo = {
            attachmentId: rawAtt.attachmentId,
            fileName: rawAtt.fileName,
            mimeType: classified.normalizedMimeType,
            size: actualSize,
            category: classified.category,
            formatLabel: classified.formatLabel,
            isInline: rawAtt.isInline,
            dataUrl: previewDataUrl,
            extractedText: aiResult.extractedTextPreview,
            isPurchaseOrder: isPo,
            documentClassification: aiResult.documentClassification,
            classificationReason: aiResult.classificationReason,
            detectedFormatLabel: aiResult.detectedFormatLabel || classified.formatLabel,
            confidenceScore: confidence,
            fieldConfidences: aiResult.fieldConfidences,
            parseStatus: isPo ? 'parsed_po' : 'not_po',
          };

          inspectedAttachments.push(attInfo);

          if (isPo && confidence >= bestAttachmentConfidence) {
            bestAttachmentConfidence = confidence;
            primaryPoAttachment = attInfo;
            bestAttachmentPoPayload = aiResult.purchaseOrder;
          }
        }

        // Gate: Only keep emails where an attachment is a confirmed PO OR the email body has genuine PO signals
        const hasConfirmedPoAttachment = Boolean(primaryPoAttachment);
        if (!hasConfirmedPoAttachment && !bodyHasPoSignals) {
          skippedNonPoCount++;
          continue;
        }

        if (hasConfirmedPoAttachment) {
          attachmentPoCount++;
        }

        const baseSuggested: Partial<SalesOrder> = {
          clientName: bodyParsed.clientName || fromName,
          clientCompany: bodyParsed.clientCompany || fromName,
          clientEmail: fromEmail,
          clientPhone: bodyParsed.clientPhone || '',
          clientPoNumber: bodyParsed.clientPoNumber,
          deliveryAddress: bodyParsed.deliveryAddress || '',
          city: bodyParsed.city || '',
          stateOrProvince: bodyParsed.stateOrProvince || '',
          postalCode: bodyParsed.postalCode || '',
          paymentTerms: bodyParsed.paymentTerms,
          requestedDeliveryDate: bodyParsed.requestedDeliveryDate,
          lineItems: bodyParsed.lineItems || [],
          subtotal: bodyParsed.subtotal || 0,
          vatRate: bodyParsed.vatRate ?? 0.12,
          taxAmount: bodyParsed.taxAmount || 0,
          discountAmount: bodyParsed.discountAmount || 0,
          totalAmount: bodyParsed.totalAmount || 0,
        };

        const finalSuggested =
          hasConfirmedPoAttachment && bestAttachmentPoPayload
            ? mergeParsedPoIntoSuggestedOrder(
                bestAttachmentPoPayload,
                {
                  fromName,
                  fromEmail,
                  bodySuggested: baseSuggested,
                },
                defaultBranch
              )
            : baseSuggested;

        const extractionSource: IncomingSalesOrderEmail['extractionSource'] =
          hasConfirmedPoAttachment
            ? bodyParsed.lineItems && bodyParsed.lineItems.length > 0
              ? 'combined'
              : 'attachment'
            : 'email_body';

        const visibleAttachments = inspectedAttachments.filter(
          (att) => !(att.isInline && att.parseStatus === 'skipped')
        );

        const primaryDisplayAttachment =
          primaryPoAttachment ||
          visibleAttachments[0];

        const overallConfidence = hasConfirmedPoAttachment
          ? bestAttachmentConfidence || 94
          : finalSuggested.lineItems && finalSuggested.lineItems.length > 0
          ? 94
          : 78;

        const fieldConfidences =
          primaryPoAttachment?.fieldConfidences ||
          deriveFallbackFieldConfidences(finalSuggested, overallConfidence);

        fetchedEmails.push({
          id: detail.id,
          threadId: detail.threadId,
          subject,
          fromName,
          fromEmail,
          date: dateHeader,
          receivedAt: new Date(parseInt(detail.internalDate, 10) || Date.now()).toISOString(),
          snippet: detail.snippet || '',
          bodyText,
          hasAttachment: visibleAttachments.length > 0 || extraction.attachments.length > 0,
          attachmentName: primaryDisplayAttachment?.fileName || extraction.attachments[0],
          attachments: visibleAttachments.length > 0 ? visibleAttachments : undefined,
          primaryPoAttachment,
          extractionSource,
          detectedFormatLabel:
            primaryPoAttachment?.detectedFormatLabel ||
            (extractionSource === 'email_body' ? 'Email Body Purchase Order' : undefined),
          classificationReason: primaryPoAttachment?.classificationReason,
          isSalesOrder: true,
          confidenceScore: overallConfidence,
          fieldConfidences,
          suggestedOrder: finalSuggested,
          targetMailbox: connectedEmail,
          status: 'new',
        });
      } catch (e) {
        console.warn('Failed to parse single Gmail message detail:', e);
      }
    }

    return {
      emails: fetchedEmails,
      isLive: true,
      connectedEmail,
      attachmentPoCount,
      skippedNonPoCount,
      quotaWarning,
    };
  } catch (error: any) {
    console.error('fetchGmailSalesOrders error:', error);
    return {
      emails: [],
      isLive: false,
      error: error instanceof Error ? error.message : 'Failed to fetch live emails from Gmail.',
    };
  }
}

/**
 * Converts an incoming email (with body or attachment-extracted PO items) into a committed Firestore-safe SalesOrder record.
 */
export function buildSalesOrderFromEmail(
  email: IncomingSalesOrderEmail,
  orderNumberOverride?: string
): SalesOrder {
  const suggested = email.suggestedOrder || {};
  const lineItems: OrderLineItem[] =
    suggested.lineItems && suggested.lineItems.length > 0 ? suggested.lineItems : [];

  const vatRate = suggested.vatRate ?? 0.12;
  const totals = calculateOrderTotals(lineItems, suggested.discountAmount || 0, vatRate);
  const mailboxSuffix = email.targetMailbox ? ` (${email.targetMailbox})` : '';
  const attachmentSuffix = email.primaryPoAttachment?.fileName
    ? ` [PO Attachment: ${email.primaryPoAttachment.fileName}]`
    : email.attachmentName
    ? ` [Attachment: ${email.attachmentName}]`
    : '';

  const defaultNotes = `Captured from Gmail${mailboxSuffix}${attachmentSuffix}: "${email.subject}"`;
  const combinedNotes = suggested.notes
    ? `${suggested.notes} | ${defaultNotes}`.slice(0, 2000)
    : defaultNotes.slice(0, 2000);

  return {
    id: `so_email_${email.id}_${Date.now()}`,
    orderNumber: orderNumberOverride || generateOrderNumber(),
    clientPoNumber: suggested.clientPoNumber || `PO-${email.id.slice(-6).toUpperCase()}`,
    clientName: suggested.clientName || email.fromName,
    clientCompany: suggested.clientCompany || email.fromName,
    clientEmail: suggested.clientEmail || email.fromEmail,
    clientPhone: suggested.clientPhone || '',
    deliveryAddress: suggested.deliveryAddress || '',
    city: suggested.city || '',
    stateOrProvince: suggested.stateOrProvince || '',
    postalCode: suggested.postalCode || '',
    orderDate: suggested.orderDate || new Date().toISOString().slice(0, 10),
    requestedDeliveryDate: suggested.requestedDeliveryDate,
    paymentTerms: suggested.paymentTerms || 'Check Upon Delivery (Metrobank)',
    status: 'encoded',
    sourceEmailId: email.id,
    sourceEmailSubject: email.subject,
    sourceEmailFrom: email.fromEmail,
    sourceEmailDate: email.date,
    emailSnippet: email.snippet,
    lineItems,
    subtotal: totals.subtotal,
    vatRate,
    taxAmount: totals.taxAmount,
    discountAmount: totals.discountAmount,
    totalAmount: totals.totalAmount,
    notes: combinedNotes,
    encodedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export interface SendAlertEmailResult {
  success: boolean;
  messageId?: string;
  needsReconnect?: boolean;
  error?: string;
}

/**
 * Sends a push-email alert via Gmail API (users.messages.send) after explicit user confirmation.
 */
export async function sendSalesOrderAlertEmail(
  accessToken: string | null,
  payload: SalesOrderAlertEmailPayload
): Promise<SendAlertEmailResult> {
  if (!accessToken) {
    return {
      success: false,
      needsReconnect: true,
      error: 'Active Google session token required. Click "Reconnect Gmail" to authorize Gmail send permission.',
    };
  }

  if (!isValidAlertEmail(payload.to)) {
    return {
      success: false,
      error: 'Enter a valid recipient email address before sending the alert.',
    };
  }

  try {
    const raw = encodeRfc2822MessageBase64Url({
      to: payload.to,
      subject: payload.subject,
      body: payload.textBody,
    });

    const response = await fetch(
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ raw }),
      }
    );

    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      const rawMsg =
        errJson.error?.message || `Gmail API returned HTTP ${response.status}.`;
      const needsReconnect = response.status === 401 || response.status === 403;
      return {
        success: false,
        needsReconnect,
        error: needsReconnect
          ? `${rawMsg} Reconnect your Google account to grant Gmail send permission.`
          : rawMsg,
      };
    }

    const data = await response.json();
    return {
      success: true,
      messageId: data.id,
    };
  } catch (error: unknown) {
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : 'Failed to dispatch push-email alert via Gmail.',
    };
  }
}
