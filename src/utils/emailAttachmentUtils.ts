/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type EmailAttachmentCategory =
  | 'image'
  | 'pdf'
  | 'spreadsheet'
  | 'word'
  | 'text'
  | 'structured'
  | 'unsupported';

export interface ClassifiedAttachmentMeta {
  category: EmailAttachmentCategory;
  normalizedMimeType: string;
  extension: string;
  formatLabel: string;
  isSupportedForPoCheck: boolean;
  skipReason?: string;
}

export const MAX_EMAIL_ATTACHMENT_BYTES = 12 * 1024 * 1024; // 12 MB
export const MIN_INLINE_IMAGE_BYTES = 8 * 1024; // 8 KB (filters tiny email signature logos/icons)

const EXTENSION_MIME_MAP: Record<string, { mime: string; category: EmailAttachmentCategory; label: string }> = {
  // PDF
  pdf: { mime: 'application/pdf', category: 'pdf', label: 'PDF Document' },

  // Images
  png: { mime: 'image/png', category: 'image', label: 'PNG Image' },
  jpg: { mime: 'image/jpeg', category: 'image', label: 'JPEG Image' },
  jpeg: { mime: 'image/jpeg', category: 'image', label: 'JPEG Image' },
  webp: { mime: 'image/webp', category: 'image', label: 'WebP Image' },
  gif: { mime: 'image/gif', category: 'image', label: 'GIF Image' },
  bmp: { mime: 'image/bmp', category: 'image', label: 'BMP Image' },
  tif: { mime: 'image/tiff', category: 'image', label: 'TIFF Image' },
  tiff: { mime: 'image/tiff', category: 'image', label: 'TIFF Image' },
  heic: { mime: 'image/heic', category: 'image', label: 'HEIC Image' },
  heif: { mime: 'image/heif', category: 'image', label: 'HEIF Image' },
  svg: { mime: 'image/svg+xml', category: 'text', label: 'SVG Graphic' },

  // Spreadsheets
  xlsx: {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    category: 'spreadsheet',
    label: 'Excel Workbook (.xlsx)',
  },
  xls: { mime: 'application/vnd.ms-excel', category: 'spreadsheet', label: 'Excel Workbook (.xls)' },
  xlsm: {
    mime: 'application/vnd.ms-excel.sheet.macroenabled.12',
    category: 'spreadsheet',
    label: 'Excel Macro Workbook (.xlsm)',
  },
  ods: {
    mime: 'application/vnd.oasis.opendocument.spreadsheet',
    category: 'spreadsheet',
    label: 'OpenDocument Spreadsheet (.ods)',
  },
  csv: { mime: 'text/csv', category: 'spreadsheet', label: 'CSV Spreadsheet' },
  tsv: { mime: 'text/tab-separated-values', category: 'spreadsheet', label: 'TSV Spreadsheet' },

  // Word / Rich Documents
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    category: 'word',
    label: 'Word Document (.docx)',
  },
  rtf: { mime: 'application/rtf', category: 'word', label: 'Rich Text Document (.rtf)' },

  // Structured / EDI / Text
  json: { mime: 'application/json', category: 'structured', label: 'JSON / EDI Document' },
  xml: { mime: 'application/xml', category: 'structured', label: 'XML / EDI Document' },
  txt: { mime: 'text/plain', category: 'text', label: 'Plain Text Document' },
  html: { mime: 'text/html', category: 'text', label: 'HTML Document' },
  htm: { mime: 'text/html', category: 'text', label: 'HTML Document' },
  eml: { mime: 'message/rfc822', category: 'text', label: 'Forwarded Email (.eml)' },
};

const IGNORED_EXTENSIONS = new Set([
  'ics',
  'vcs',
  'vcf',
  'p7s',
  'p7m',
  'asc',
  'sig',
  'exe',
  'msi',
  'bat',
  'sh',
  'dmg',
  'apk',
  'zip',
  'rar',
  '7z',
  'tar',
  'gz',
  'mp3',
  'wav',
  'm4a',
  'mp4',
  'mov',
  'avi',
  'webm',
  'ppt',
  'pptx',
]);

export function getFileExtension(fileName: string): string {
  const clean = String(fileName || '').trim().toLowerCase();
  const lastDot = clean.lastIndexOf('.');
  if (lastDot === -1 || lastDot === clean.length - 1) return '';
  return clean.slice(lastDot + 1).replace(/[^a-z0-9]/g, '');
}

/**
 * Classifies an email attachment by filename, MIME type, size, and inline disposition
 * to decide whether it should be inspected as a Purchase Order candidate.
 */
export function classifyEmailAttachment(
  fileName: string,
  rawMimeType = '',
  sizeBytes = 0,
  isInline = false
): ClassifiedAttachmentMeta {
  const ext = getFileExtension(fileName);
  const lowerMime = String(rawMimeType || '').toLowerCase().split(';')[0].trim();

  if (ext && IGNORED_EXTENSIONS.has(ext)) {
    return {
      category: 'unsupported',
      normalizedMimeType: lowerMime || 'application/octet-stream',
      extension: ext,
      formatLabel: ext.toUpperCase(),
      isSupportedForPoCheck: false,
      skipReason: `Unsupported or non-document file type (.${ext})`,
    };
  }

  let matched = ext ? EXTENSION_MIME_MAP[ext] : undefined;

  if (!matched && lowerMime) {
    if (lowerMime === 'application/pdf') {
      matched = EXTENSION_MIME_MAP.pdf;
    } else if (lowerMime === 'image/svg+xml') {
      matched = EXTENSION_MIME_MAP.svg;
    } else if (lowerMime.startsWith('image/')) {
      const sub = lowerMime.replace('image/', '').toUpperCase();
      matched = { mime: lowerMime, category: 'image', label: `${sub} Image` };
    } else if (
      lowerMime.includes('spreadsheetml') ||
      lowerMime === 'application/vnd.ms-excel' ||
      lowerMime.includes('opendocument.spreadsheet')
    ) {
      matched = { mime: lowerMime, category: 'spreadsheet', label: 'Excel Spreadsheet' };
    } else if (lowerMime === 'text/csv' || lowerMime === 'application/csv') {
      matched = EXTENSION_MIME_MAP.csv;
    } else if (lowerMime === 'text/tab-separated-values') {
      matched = EXTENSION_MIME_MAP.tsv;
    } else if (lowerMime.includes('wordprocessingml')) {
      matched = EXTENSION_MIME_MAP.docx;
    } else if (lowerMime === 'application/rtf' || lowerMime === 'text/rtf') {
      matched = EXTENSION_MIME_MAP.rtf;
    } else if (lowerMime === 'application/json' || lowerMime.endsWith('+json')) {
      matched = EXTENSION_MIME_MAP.json;
    } else if (lowerMime === 'application/xml' || lowerMime === 'text/xml' || lowerMime.endsWith('+xml')) {
      matched = EXTENSION_MIME_MAP.xml;
    } else if (lowerMime === 'text/plain') {
      matched = EXTENSION_MIME_MAP.txt;
    } else if (lowerMime === 'text/html') {
      matched = EXTENSION_MIME_MAP.html;
    }
  }

  if (!matched) {
    return {
      category: 'unsupported',
      normalizedMimeType: lowerMime || 'application/octet-stream',
      extension: ext,
      formatLabel: ext ? `.${ext.toUpperCase()} File` : 'Unknown File',
      isSupportedForPoCheck: false,
      skipReason: 'Unsupported attachment format for PO extraction',
    };
  }

  if (sizeBytes > MAX_EMAIL_ATTACHMENT_BYTES) {
    return {
      category: matched.category,
      normalizedMimeType: matched.mime,
      extension: ext,
      formatLabel: matched.label,
      isSupportedForPoCheck: false,
      skipReason: `Attachment exceeds ${Math.round(MAX_EMAIL_ATTACHMENT_BYTES / (1024 * 1024))} MB limit`,
    };
  }

  // Skip tiny inline signature logos / social icons (e.g., image001.png < 8 KB)
  if (
    isInline &&
    matched.category === 'image' &&
    sizeBytes > 0 &&
    sizeBytes < MIN_INLINE_IMAGE_BYTES
  ) {
    return {
      category: matched.category,
      normalizedMimeType: matched.mime,
      extension: ext,
      formatLabel: matched.label,
      isSupportedForPoCheck: false,
      skipReason: 'Small inline image (likely email signature or logo)',
    };
  }

  // Skip generic tiny inline logos named like image001.png / outlook signature when inline & < 16 KB
  if (
    isInline &&
    matched.category === 'image' &&
    /^(?:image\d+|logo|icon|sig|banner)\.[a-z0-9]+$/i.test(fileName.trim()) &&
    sizeBytes > 0 &&
    sizeBytes < 16 * 1024
  ) {
    return {
      category: matched.category,
      normalizedMimeType: matched.mime,
      extension: ext,
      formatLabel: matched.label,
      isSupportedForPoCheck: false,
      skipReason: 'Inline email signature graphic',
    };
  }

  return {
    category: matched.category,
    normalizedMimeType: matched.mime,
    extension: ext,
    formatLabel: matched.label,
    isSupportedForPoCheck: true,
  };
}

/**
 * Converts Gmail's Base64URL encoding into standard Base64 with proper '=' padding.
 */
export function base64UrlToStandardBase64(b64url: string): string {
  const clean = String(b64url || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!clean) return '';
  const pad = clean.length % 4;
  return pad === 0 ? clean : clean + '='.repeat(4 - pad);
}

/**
 * Builds a browser-safe data URL for inline image / PDF previews in Split-Screen Verification.
 */
export function buildAttachmentDataUrl(mimeType: string, standardBase64: string): string {
  if (!standardBase64) return '';
  const cleanMime = String(mimeType || 'application/octet-stream').split(';')[0].trim();
  return `data:${cleanMime};base64,${standardBase64}`;
}

/**
 * Human-readable attachment file size label.
 */
export function formatAttachmentSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Determines whether raw email subject + body text contains genuine Purchase Order / Sales Order signals.
 * Used so non-PO emails (newsletters, flyers, random attachments) don't pollute the PO intake queue.
 */
export function hasPurchaseOrderSignalsInEmail(
  subject: string,
  bodyText: string,
  extractedLineItemCount = 0
): boolean {
  if (extractedLineItemCount > 0) return true;

  const combined = `${subject}\n${bodyText}`;
  const lower = combined.toLowerCase();

  // Explicit PO / Sales Order / RFQ keywords
  const strongSubjectOrBody =
    /\b(purchase\s*order|sales\s*order|p\.?\s*o\.?\s*(?:no\.?|number|#)\s*[a-z0-9-]*|\bpo\s*#\s*[a-z0-9-]+|\bpo[-_]\d{2,}|request\s*for\s*quotation|\brfq\b)\b/i.test(
      combined
    );

  // Commercial order fulfillment cues
  const commercialCues = [
    /\b(unit\s*price|unit\s*cost|line\s*total|subtotal|12%\s*vat|vatable)\b/i,
    /\b(ship\s*to|deliver\s*to|delivery\s*address|warehouse\s*receiving)\b/i,
    /\b(qty|quantity)\s*[:=-]?\s*\d+/i,
    /\b(please\s*(?:deliver|supply|process\s*our\s*order)|kindly\s*(?:deliver|supply|process))\b/i,
    /\b(sku|item\s*code|uom|boxes|cases|cartons|sacks|pcs)\b.*\b(?:₱|php)\s*[\d,]+/i,
  ].filter((rx) => rx.test(combined)).length;

  // Exclude obvious promotional / automated non-PO mail unless strong PO cues exist
  const looksPromoOrSystem =
    /\b(unsubscribe|view\s+in\s+browser|security\s+alert|one-time\s+password|\botp\b|newsletter|weekly\s+digest)\b/i.test(
      lower
    );

  if (looksPromoOrSystem && !strongSubjectOrBody) {
    return false;
  }

  return strongSubjectOrBody || commercialCues >= 2;
}

export const SUPPORTED_ATTACHMENT_FORMATS_LABEL =
  'PDF, Images (PNG/JPG/WEBP/TIFF/HEIC), Excel (.xlsx/.xls/.csv), Word (.docx/.rtf), JSON/XML & Text';
