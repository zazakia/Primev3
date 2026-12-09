/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'crypto';
import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  classifyEmailAttachment,
  EmailAttachmentCategory,
  MAX_EMAIL_ATTACHMENT_BYTES,
} from '../src/utils/emailAttachmentUtils.ts';

export interface EmailAttachmentParseInput {
  emailSubject?: string;
  emailFrom?: string;
  emailBody?: string;
  attachment?: {
    fileName: string;
    mimeType?: string;
    base64Data: string;
  };
}

export interface EmailPoClassificationResponse {
  isPurchaseOrder: boolean;
  documentClassification:
    | 'purchase_order'
    | 'sales_order'
    | 'rfq'
    | 'invoice'
    | 'bank_check'
    | 'other';
  classificationReason: string;
  detectedFormatLabel: string;
  confidenceScore: number;
  fieldConfidences?: {
    poNumber?: number;
    clientCompany?: number;
    clientName?: number;
    deliveryAddress?: number;
    paymentTerms?: number;
    orderDate?: number;
    lineItems?: number;
  };
  summary: string;
  extractedTextPreview?: string;
  modelUsed?: string;
  purchaseOrder?: {
    poNumber?: string;
    clientCompany?: string;
    clientName?: string;
    clientEmail?: string;
    clientPhone?: string;
    clientTin?: string;
    deliveryAddress?: string;
    city?: string;
    stateOrProvince?: string;
    postalCode?: string;
    orderDate?: string;
    requestedDeliveryDate?: string;
    paymentTerms?: string;
    currency?: string;
    vatMode?: 'exclusive' | 'inclusive' | 'exempt';
    statedSubtotal?: number;
    statedTaxAmount?: number;
    statedDiscountAmount?: number;
    statedTotalAmount?: number;
    notes?: string;
    lineItems?: Array<{
      itemCode?: string;
      description: string;
      quantity: number;
      uom?: string;
      unitPrice: number;
      lineTotal?: number;
    }>;
  };
}

export class EmailAttachmentApiError extends Error {
  statusCode: number;
  quotaExceeded: boolean;

  constructor(message: string, statusCode = 502, quotaExceeded = false) {
    super(message);
    this.name = 'EmailAttachmentApiError';
    this.statusCode = statusCode;
    this.quotaExceeded = quotaExceeded;
  }
}

export interface BinaryValidationResult {
  valid: boolean;
  sniffedMime?: string;
  fallbackText?: string;
  reason?: string;
}

/**
 * Validates binary PDF / image attachment bytes using file magic headers before calling Gemini,
 * preventing 400 INVALID_ARGUMENT errors from empty, truncated, HTML-disguised, or unsupported files.
 */
export function validateAndSniffBinaryAttachment(
  buffer: Buffer,
  declaredMime: string,
  fileName: string
): BinaryValidationResult {
  if (!buffer || buffer.length < 32) {
    return {
      valid: false,
      reason: `Attachment "${fileName}" is empty or truncated (${buffer?.length ?? 0} bytes).`,
    };
  }

  // PDF magic bytes (%PDF-) may appear anywhere in first 1024 bytes per PDF spec
  const head1024 = buffer.subarray(0, Math.min(buffer.length, 1024));
  if (head1024.includes(Buffer.from('%PDF-'))) {
    return { valid: true, sniffedMime: 'application/pdf' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { valid: true, sniffedMime: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, sniffedMime: 'image/jpeg' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { valid: true, sniffedMime: 'image/webp' };
  }

  // HEIC / HEIF: ....ftypheic / ftypheix / ftypmif1 / ftypmsf1 / ftyphevc
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
      return {
        valid: true,
        sniffedMime: brand.startsWith('mif') || brand.startsWith('msf') ? 'image/heif' : 'image/heic',
      };
    }
  }

  // Explicitly detect binary image types not accepted by Gemini inlineData (GIF, BMP, TIFF)
  const ascii6 = buffer.subarray(0, 6).toString('ascii');
  if (ascii6 === 'GIF87a' || ascii6 === 'GIF89a') {
    return {
      valid: false,
      reason: `Skipped GIF attachment "${fileName}" (typically icons/animations; unsupported by multimodal OCR).`,
    };
  }
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return {
      valid: false,
      reason: `Skipped BMP image "${fileName}" (uncompressed BMP format is not supported by multimodal OCR).`,
    };
  }
  if (
    (buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00) ||
    (buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a)
  ) {
    return {
      valid: false,
      reason: `Skipped TIFF image "${fileName}" (TIFF format is not supported by multimodal OCR).`,
    };
  }

  // If a file declared as PDF/image is actually plain text or HTML (e.g. misnamed attachment), rescue text cleanly
  const sample = buffer.subarray(0, Math.min(buffer.length, 2048));
  let printableCount = 0;
  for (let i = 0; i < sample.length; i++) {
    const b = sample[i];
    if (b === 9 || b === 10 || b === 13 || (b >= 32 && b <= 126)) {
      printableCount++;
    }
  }
  if (sample.length >= 24 && printableCount / sample.length >= 0.9) {
    const rawText = buffer.toString('utf-8').trim();
    const cleaned = /<(?:html|body|table|div|p)\b/i.test(rawText)
      ? stripHtmlToText(rawText)
      : rawText;
    if (cleaned.length >= 20) {
      return {
        valid: true,
        fallbackText: cleaned,
      };
    }
  }

  return {
    valid: false,
    reason: `Skipped attachment "${fileName}" (${declaredMime || 'binary'}): file bytes do not match a valid PDF or supported image format.`,
  };
}

// Module-level quota cooldown tracker & short-TTL result cache to avoid hammering rate-limited models
const modelCooldownUntil = new Map<string, number>();
const attachmentResultCache = new Map<
  string,
  { value: EmailPoClassificationResponse; expiresAt: number }
>();
const RESULT_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_RESULT_CACHE_ENTRIES = 200;

export function isQuotaExhaustedErrorMessage(msg: string): boolean {
  return /429|RESOURCE_EXHAUSTED|quota\s*exceeded|rate.?limit/i.test(msg);
}

export function isInvalidMediaErrorMessage(msg: string): boolean {
  return /INVALID_ARGUMENT|empty,\s*corrupted,\s*or\s*malformed|Unable to process input|Request contains an invalid argument/i.test(
    msg
  );
}

export function parseRetryDelayMs(msg: string): number {
  const secMatch = msg.match(/"retryDelay"\s*:\s*"(\d+)s"/i) || msg.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  if (secMatch) {
    const parsedSec = Math.ceil(Number(secMatch[1]));
    if (Number.isFinite(parsedSec) && parsedSec > 0) {
      // Cap cooldown in memory to 30 minutes so server recovers cleanly if billing/quota updates
      return Math.min(30 * 60 * 1000, Math.max(60 * 1000, parsedSec * 1000));
    }
  }
  return 15 * 60 * 1000; // Default 15-minute cooldown when 429 occurs without explicit seconds
}

export function clearAttachmentParserCaches(): void {
  modelCooldownUntil.clear();
  attachmentResultCache.clear();
}

function getCachedResult(cacheKey: string): EmailPoClassificationResponse | null {
  const entry = attachmentResultCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    attachmentResultCache.delete(cacheKey);
    return null;
  }
  return entry.value;
}

function setCachedResult(cacheKey: string, value: EmailPoClassificationResponse): void {
  if (attachmentResultCache.size >= MAX_RESULT_CACHE_ENTRIES) {
    const firstKey = attachmentResultCache.keys().next().value;
    if (firstKey) attachmentResultCache.delete(firstKey);
  }
  attachmentResultCache.set(cacheKey, {
    value,
    expiresAt: Date.now() + RESULT_CACHE_TTL_MS,
  });
}

/**
 * Strips RTF control sequences into readable plain text.
 */
function stripRtfToText(rtf: string): string {
  return rtf
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\tab/g, '\t')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Strips HTML markup into readable structured plain text preserving table rows & paragraphs.
 */
function stripHtmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/td>\s*<td[^>]*>/gi, ' | ')
    .replace(/<\/th>\s*<th[^>]*>/gi, ' | ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|table)>/gi, '\n')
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
 * Converts binary Office documents (.xlsx, .xls, .ods, .docx, .rtf) or text-based files
 * (.csv, .tsv, .txt, .json, .xml, .html, .svg, .eml) into clean UTF-8 text for
 * Gemini extraction and split-screen human verification.
 */
export async function convertOfficeOrTextBufferToText(
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<{ text: string; category: EmailAttachmentCategory; formatLabel: string }> {
  const classified = classifyEmailAttachment(fileName, mimeType, buffer.length, false);
  const ext = classified.extension;

  // Spreadsheets: Excel (.xlsx/.xls/.xlsm/.ods) vs plain CSV/TSV
  if (classified.category === 'spreadsheet') {
    if (
      ext === 'csv' ||
      ext === 'tsv' ||
      classified.normalizedMimeType === 'text/csv' ||
      classified.normalizedMimeType === 'text/tab-separated-values'
    ) {
      return {
        text: buffer.toString('utf-8').trim(),
        category: classified.category,
        formatLabel: classified.formatLabel,
      };
    }

    const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
    const sheetTexts: string[] = [];
    for (const sheetName of workbook.SheetNames.slice(0, 8)) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;
      const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false }).trim();
      if (csv) {
        sheetTexts.push(`=== Sheet: ${sheetName} ===\n${csv}`);
      }
    }
    return {
      text: sheetTexts.join('\n\n').trim(),
      category: classified.category,
      formatLabel: classified.formatLabel,
    };
  }

  // Word / Rich Text Documents
  if (classified.category === 'word') {
    if (ext === 'rtf' || classified.normalizedMimeType.includes('rtf')) {
      return {
        text: stripRtfToText(buffer.toString('utf-8')),
        category: classified.category,
        formatLabel: classified.formatLabel,
      };
    }

    const result = await mammoth.extractRawText({ buffer });
    return {
      text: (result.value || '').trim(),
      category: classified.category,
      formatLabel: classified.formatLabel,
    };
  }

  // Structured / Text / HTML / SVG / EML
  if (classified.category === 'structured' || classified.category === 'text') {
    const raw = buffer.toString('utf-8');
    if (ext === 'html' || ext === 'htm' || classified.normalizedMimeType === 'text/html') {
      return {
        text: stripHtmlToText(raw),
        category: classified.category,
        formatLabel: classified.formatLabel,
      };
    }
    return {
      text: raw.trim(),
      category: classified.category,
      formatLabel: classified.formatLabel,
    };
  }

  return {
    text: '',
    category: classified.category,
    formatLabel: classified.formatLabel,
  };
}

/**
 * Parses and classifies an email + attached file (Image, PDF, Excel, CSV, Word, JSON, XML, TXT)
 * using server-side Gemini multimodal models to decide if it is a Purchase Order and extract all fields.
 */
export async function analyzeEmailAttachmentWithGemini(
  input: EmailAttachmentParseInput,
  apiKey: string
): Promise<EmailPoClassificationResponse> {
  const emailSubject = String(input.emailSubject || '').slice(0, 500);
  const emailFrom = String(input.emailFrom || '').slice(0, 300);
  const emailBody = String(input.emailBody || '').slice(0, 12000);

  const hash = crypto.createHash('sha256');
  hash.update(emailSubject);
  hash.update('|');
  hash.update(input.attachment?.fileName || '');
  hash.update('|');
  hash.update(input.attachment?.base64Data || emailBody);
  const cacheKey = hash.digest('hex');

  const cached = getCachedResult(cacheKey);
  if (cached) {
    return cached;
  }

  const partsContent: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  let extractedTextPreview: string | undefined;
  let attachmentLabel = 'Email Body';
  let attachmentFileName = '';

  if (input.attachment?.base64Data) {
    const fileName = String(input.attachment.fileName || 'attachment').slice(0, 260);
    attachmentFileName = fileName;
    let cleanBase64 = String(input.attachment.base64Data).trim();
    let incomingMime = String(input.attachment.mimeType || '').trim();

    if (cleanBase64.startsWith('data:')) {
      const commaIdx = cleanBase64.indexOf(',');
      if (commaIdx !== -1) {
        const header = cleanBase64.slice(0, commaIdx);
        const mimeMatch = header.match(/^data:([^;,]+)/);
        if (mimeMatch?.[1]) {
          incomingMime = mimeMatch[1].trim();
        }
        cleanBase64 = cleanBase64.slice(commaIdx + 1).trim();
      }
    }

    // Normalize any lingering URL-safe base64 characters and whitespace
    cleanBase64 = cleanBase64.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = cleanBase64.length % 4;
    if (pad !== 0) {
      cleanBase64 += '='.repeat(4 - pad);
    }

    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length > MAX_EMAIL_ATTACHMENT_BYTES) {
      throw new EmailAttachmentApiError(
        `Attachment "${fileName}" exceeds maximum size limit of ${Math.round(
          MAX_EMAIL_ATTACHMENT_BYTES / (1024 * 1024)
        )} MB.`,
        400,
        false
      );
    }

    const classified = classifyEmailAttachment(fileName, incomingMime, buffer.length, false);
    if (!classified.isSupportedForPoCheck) {
      const skipped: EmailPoClassificationResponse = {
        isPurchaseOrder: false,
        documentClassification: 'other',
        classificationReason: classified.skipReason || 'Unsupported attachment format.',
        detectedFormatLabel: classified.formatLabel,
        confidenceScore: 100,
        summary: `Skipped non-PO attachment "${fileName}" (${classified.formatLabel}).`,
      };
      setCachedResult(cacheKey, skipped);
      return skipped;
    }

    attachmentLabel = classified.formatLabel;

    if (classified.category === 'image' || classified.category === 'pdf') {
      const binaryCheck = validateAndSniffBinaryAttachment(
        buffer,
        classified.normalizedMimeType,
        fileName
      );
      if (!binaryCheck.valid) {
        const invalidRes: EmailPoClassificationResponse = {
          isPurchaseOrder: false,
          documentClassification: 'other',
          classificationReason:
            binaryCheck.reason || `Skipped unreadable attachment "${fileName}".`,
          detectedFormatLabel: classified.formatLabel,
          confidenceScore: 95,
          summary: `Skipped unreadable or unsupported media attachment "${fileName}".`,
        };
        setCachedResult(cacheKey, invalidRes);
        return invalidRes;
      }

      if (binaryCheck.fallbackText) {
        extractedTextPreview = binaryCheck.fallbackText.slice(0, 30000);
        partsContent.push({
          text: `Attached File (${fileName} · Decoded Text):\n${binaryCheck.fallbackText.slice(
            0,
            40000
          )}`,
        });
      } else {
        partsContent.push({
          inlineData: {
            mimeType: binaryCheck.sniffedMime || classified.normalizedMimeType,
            data: cleanBase64,
          },
        });
      }
    } else {
      let converted: { text: string; category: EmailAttachmentCategory; formatLabel: string };
      try {
        converted = await convertOfficeOrTextBufferToText(
          buffer,
          fileName,
          classified.normalizedMimeType
        );
      } catch (decodeErr: unknown) {
        const decodeMsg = decodeErr instanceof Error ? decodeErr.message : 'unreadable file';
        const corruptOfficeRes: EmailPoClassificationResponse = {
          isPurchaseOrder: false,
          documentClassification: 'other',
          classificationReason: `Attachment "${fileName}" could not be decoded (${decodeMsg}).`,
          detectedFormatLabel: classified.formatLabel,
          confidenceScore: 90,
          summary: `Skipped unreadable Office/text attachment "${fileName}".`,
        };
        setCachedResult(cacheKey, corruptOfficeRes);
        return corruptOfficeRes;
      }

      if (!converted.text) {
        const emptyRes: EmailPoClassificationResponse = {
          isPurchaseOrder: false,
          documentClassification: 'other',
          classificationReason: `No readable text content found inside "${fileName}".`,
          detectedFormatLabel: classified.formatLabel,
          confidenceScore: 90,
          summary: `Attachment "${fileName}" contained no readable PO text.`,
        };
        setCachedResult(cacheKey, emptyRes);
        return emptyRes;
      }
      extractedTextPreview = converted.text.slice(0, 30000);
      partsContent.push({
        text: `Attached File (${fileName} · ${classified.formatLabel}):\n${converted.text.slice(
          0,
          40000
        )}`,
      });
    }
  }

  const promptText = `You are a precision Purchase Order classification and extraction engine for Prime Choice Marketing Corporation (Philippines).

Inspect the attached document (if provided) together with the email context below:
- Email Subject: ${emailSubject || '(none)'}
- Email From: ${emailFrom || '(unknown)'}
- Attachment Format: ${attachmentLabel}
${emailBody ? `- Email Body Context:\n${emailBody.slice(0, 4000)}` : ''}

TASK 1 — STRICT PURCHASE ORDER CLASSIFICATION:
Decide honestly whether the attached document (or email) is an actual client Purchase Order, Sales Order request, or orderable RFQ intended to buy goods/merchandise:
- Set isPurchaseOrder = true ONLY if it is a genuine Purchase Order, Sales Order request, or itemized order list (documentClassification: "purchase_order" | "sales_order" | "rfq").
- Set isPurchaseOrder = false if it is a bank check ("bank_check"), promotional brochure/flyer, newsletter, receipt/payment proof, resume, random photo, ID card, meeting invite, statement of account, or unrelated document ("invoice" | "bank_check" | "other").
- Provide a concise 1-sentence classificationReason explaining your decision.

TASK 2 — FULL PURCHASE ORDER EXTRACTION (when isPurchaseOrder = true):
Extract EVERY visible header field and EVERY line item accurately without hallucinating:
- poNumber, clientCompany, clientName, clientEmail, clientPhone, clientTin
- deliveryAddress, city, stateOrProvince, postalCode
- orderDate (YYYY-MM-DD), requestedDeliveryDate (YYYY-MM-DD), paymentTerms, currency (default PHP)
- vatMode ("exclusive" | "inclusive" | "exempt")
- statedSubtotal, statedTaxAmount, statedDiscountAmount, statedTotalAmount, notes
- lineItems: array of { itemCode, description, quantity, uom, unitPrice, lineTotal }
  - If a line only shows total amount and quantity, compute unitPrice = lineTotal / quantity.
  - Never invent items or numbers that are not present in the attachment or email.
- Also populate fieldConfidences with honest 0-100 integer confidence scores for each extracted area: poNumber, clientCompany, clientName, deliveryAddress, paymentTerms, orderDate, and lineItems (score below 85 whenever a field is inferred, partially illegible, blurry, or missing).
- If isPurchaseOrder = false, set purchaseOrder.poNumber = "", purchaseOrder.clientCompany = "", purchaseOrder.lineItems = [].`;

  partsContent.push({ text: promptText });

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      isPurchaseOrder: {
        type: Type.BOOLEAN,
        description:
          'True only if this attachment/email is a genuine Purchase Order, Sales Order, or itemized RFQ.',
      },
      documentClassification: {
        type: Type.STRING,
        description:
          'One of: "purchase_order", "sales_order", "rfq", "invoice", "bank_check", "other"',
      },
      classificationReason: {
        type: Type.STRING,
        description: 'Short explanation of why this is or is not a Purchase Order.',
      },
      detectedFormatLabel: {
        type: Type.STRING,
        description:
          'Human-readable format label, e.g. "PDF Purchase Order", "Excel Spreadsheet PO", "Scanned Image PO".',
      },
      confidenceScore: {
        type: Type.INTEGER,
        description: 'Confidence score from 0 to 100.',
      },
      fieldConfidences: {
        type: Type.OBJECT,
        description: 'Per-field extraction confidence scores from 0 to 100.',
        properties: {
          poNumber: { type: Type.INTEGER },
          clientCompany: { type: Type.INTEGER },
          clientName: { type: Type.INTEGER },
          deliveryAddress: { type: Type.INTEGER },
          paymentTerms: { type: Type.INTEGER },
          orderDate: { type: Type.INTEGER },
          lineItems: { type: Type.INTEGER },
        },
      },
      summary: {
        type: Type.STRING,
        description: 'Brief 1-sentence summary of the analyzed attachment/email.',
      },
      purchaseOrder: {
        type: Type.OBJECT,
        properties: {
          poNumber: { type: Type.STRING },
          clientCompany: { type: Type.STRING },
          clientName: { type: Type.STRING },
          clientEmail: { type: Type.STRING },
          clientPhone: { type: Type.STRING },
          clientTin: { type: Type.STRING },
          deliveryAddress: { type: Type.STRING },
          city: { type: Type.STRING },
          stateOrProvince: { type: Type.STRING },
          postalCode: { type: Type.STRING },
          orderDate: { type: Type.STRING },
          requestedDeliveryDate: { type: Type.STRING },
          paymentTerms: { type: Type.STRING },
          currency: { type: Type.STRING },
          vatMode: { type: Type.STRING },
          statedSubtotal: { type: Type.NUMBER },
          statedTaxAmount: { type: Type.NUMBER },
          statedDiscountAmount: { type: Type.NUMBER },
          statedTotalAmount: { type: Type.NUMBER },
          notes: { type: Type.STRING },
          lineItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                itemCode: { type: Type.STRING },
                description: { type: Type.STRING },
                quantity: { type: Type.NUMBER },
                uom: { type: Type.STRING },
                unitPrice: { type: Type.NUMBER },
                lineTotal: { type: Type.NUMBER },
              },
              required: ['itemCode', 'description', 'quantity', 'uom', 'unitPrice'],
            },
          },
        },
        required: ['poNumber', 'clientCompany', 'lineItems'],
      },
    },
    required: [
      'isPurchaseOrder',
      'documentClassification',
      'classificationReason',
      'detectedFormatLabel',
      'confidenceScore',
      'summary',
    ],
  };

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  // Prioritize high-quota Flash Lite for inbox attachment scanning; fallback to Gemini 4 Flash only if needed
  const candidateModels = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
  let response: any = null;
  let modelUsed = '';
  let lastErrorMessage = '';
  let allQuotaExhausted = true;
  let triedAnyModel = false;

  for (const modelName of candidateModels) {
    const cooldownEnd = modelCooldownUntil.get(modelName) || 0;
    if (Date.now() < cooldownEnd) {
      lastErrorMessage = `Model ${modelName} is currently in quota cooldown.`;
      continue;
    }

    triedAnyModel = true;
    try {
      const timeoutMs = modelName === 'gemini-3.1-flash-lite' ? 20000 : 25000;
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error(`Email PO analysis timeout after ${timeoutMs / 1000}s`)),
          timeoutMs
        )
      );
      const callPromise = ai.models.generateContent({
        model: modelName,
        contents: { parts: partsContent },
        config: {
          responseMimeType: 'application/json',
          responseSchema,
          ...(modelName === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      });
      response = await Promise.race([callPromise, timeoutPromise]);
      if (response && response.text) {
        modelUsed = modelName;
        allQuotaExhausted = false;
        break;
      }
    } catch (err: unknown) {
      lastErrorMessage = err instanceof Error ? err.message : String(err);

      // If Gemini rejects the attachment payload as empty/corrupted/encrypted media, handle gracefully without retrying
      if (isInvalidMediaErrorMessage(lastErrorMessage)) {
        const corruptedMediaRes: EmailPoClassificationResponse = {
          isPurchaseOrder: false,
          documentClassification: 'other',
          classificationReason: `Skipped attachment "${
            attachmentFileName || 'file'
          }": document appears encrypted, password-protected, or unreadable by OCR.`,
          detectedFormatLabel: attachmentLabel,
          confidenceScore: 95,
          summary: `Skipped unreadable media attachment "${attachmentFileName || 'file'}".`,
        };
        setCachedResult(cacheKey, corruptedMediaRes);
        return corruptedMediaRes;
      }

      if (isQuotaExhaustedErrorMessage(lastErrorMessage)) {
        const cooldownMs = parseRetryDelayMs(lastErrorMessage);
        modelCooldownUntil.set(modelName, Date.now() + cooldownMs);
        console.warn(
          `Email PO classifier model ${modelName} hit quota limit (429); cooling down for ${Math.round(
            cooldownMs / 60000
          )}m.`
        );
      } else {
        allQuotaExhausted = false;
        console.warn(`Email PO classifier model ${modelName} failed:`, lastErrorMessage);
      }
    }
  }

  if (!response || !response.text) {
    if (allQuotaExhausted || !triedAnyModel) {
      throw new EmailAttachmentApiError(
        'Gemini API free-tier quota was reached for attachment scanning. Select a billing-enabled API key in Settings > Secrets for higher daily volume, or retry later.',
        429,
        true
      );
    }
    throw new EmailAttachmentApiError(
      lastErrorMessage || 'Gemini email attachment parser did not return a structured classification.',
      502,
      false
    );
  }

  let cleanedJson = response.text.trim();
  if (cleanedJson.startsWith('```')) {
    cleanedJson = cleanedJson.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
  }
  const parsed = JSON.parse(cleanedJson) as EmailPoClassificationResponse;

  const finalResult: EmailPoClassificationResponse = {
    ...parsed,
    extractedTextPreview,
    modelUsed,
  };

  setCachedResult(cacheKey, finalResult);
  return finalResult;
}
