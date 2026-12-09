/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BranchId, BRANCHES } from '../types/branchesAndRoles';
import { BankCheckRecord } from '../types/check';
import {
  BankCheckCategory,
  CheckClearingCategory,
  DetectedDocumentFormat,
  DocumentParseResult,
  MicrComponents,
  ParsableDocumentType,
  ParsedBankCheckData,
  ParsedPurchaseOrderData,
  ParserAuditCheck,
} from '../types/documentParser';
import { OrderLineItem, SalesOrder } from '../types/salesOrder';
import { numberToWordsPHP } from './checkStorage';
import { parseCsvRows } from './salesOrderImport';
import { calculateOrderTotals, generateOrderNumber } from './salesOrderStorage';

export interface BankRegistryEntry {
  shortCode: string;
  officialName: string;
  brstnPrefixes: string[];
  aliases: string[];
}

export const PHILIPPINE_BANK_REGISTRY: BankRegistryEntry[] = [
  {
    shortCode: 'MBTC',
    officialName: 'Metropolitan Bank and Trust Company (Metrobank)',
    brstnPrefixes: ['01026'],
    aliases: ['metrobank', 'metropolitan bank', 'mbtc'],
  },
  {
    shortCode: 'BDO',
    officialName: 'BDO Unibank, Inc.',
    brstnPrefixes: ['01053'],
    aliases: ['bdo', 'banco de oro', 'bdo unibank', 'bdo network'],
  },
  {
    shortCode: 'BPI',
    officialName: 'Bank of the Philippine Islands (BPI)',
    brstnPrefixes: ['01004'],
    aliases: ['bpi', 'bank of the philippine islands', 'bpi family'],
  },
  {
    shortCode: 'LBP',
    officialName: 'Land Bank of the Philippines (Landbank)',
    brstnPrefixes: ['01035'],
    aliases: ['landbank', 'land bank', 'lbp'],
  },
  {
    shortCode: 'SBC',
    officialName: 'Security Bank Corporation',
    brstnPrefixes: ['01014'],
    aliases: ['security bank', 'sbc'],
  },
  {
    shortCode: 'UBP',
    officialName: 'Union Bank of the Philippines (UnionBank)',
    brstnPrefixes: ['01041'],
    aliases: ['unionbank', 'union bank', 'ubp'],
  },
  {
    shortCode: 'RCBC',
    officialName: 'Rizal Commercial Banking Corporation (RCBC)',
    brstnPrefixes: ['01028'],
    aliases: ['rcbc', 'rizal commercial'],
  },
  {
    shortCode: 'PNB',
    officialName: 'Philippine National Bank (PNB)',
    brstnPrefixes: ['01008'],
    aliases: ['pnb', 'philippine national bank'],
  },
  {
    shortCode: 'CBC',
    officialName: 'China Banking Corporation (Chinabank)',
    brstnPrefixes: ['01010'],
    aliases: ['chinabank', 'china bank', 'china banking', 'cbc'],
  },
  {
    shortCode: 'EWBC',
    officialName: 'East West Banking Corporation (EastWest Bank)',
    brstnPrefixes: ['01062'],
    aliases: ['eastwest', 'east west', 'ewb', 'ewbc'],
  },
  {
    shortCode: 'PSB',
    officialName: 'Philippine Savings Bank (PSBank)',
    brstnPrefixes: ['01047'],
    aliases: ['psbank', 'philippine savings bank'],
  },
  {
    shortCode: 'AUB',
    officialName: 'Asia United Bank Corporation (AUB)',
    brstnPrefixes: ['01102'],
    aliases: ['asia united', 'aub'],
  },
  {
    shortCode: 'BOC',
    officialName: 'Bank of Commerce',
    brstnPrefixes: ['01044'],
    aliases: ['bank of commerce'],
  },
  {
    shortCode: 'PBCOM',
    officialName: 'Philippine Bank of Communications (PBCOM)',
    brstnPrefixes: ['01011'],
    aliases: ['pbcom', 'philippine bank of communications'],
  },
  {
    shortCode: 'MAYBANK',
    officialName: 'Maybank Philippines, Inc.',
    brstnPrefixes: ['01022'],
    aliases: ['maybank'],
  },
];

export const FORMAT_LABELS: Record<DetectedDocumentFormat, string> = {
  retail_tabular_po: 'Retail Chain / Structured Tabular PO',
  csv_spreadsheet_po: 'CSV / TSV Spreadsheet PO',
  json_edi_po: 'JSON / B2B EDI Purchase Order',
  email_narrative_po: 'Client Email / Unstructured Narrative PO',
  multimodal_scanned_po: 'Scanned PDF / Image Purchase Order',
  philippine_commercial_check: 'Commercial Corporate Bank Check',
  managers_cashiers_check: "Manager's / Cashier's Check",
  post_dated_check: 'Post-Dated Commercial Check (PDC)',
  micr_check_record: 'MICR / Bank Clearing Check Record',
  multimodal_scanned_check: 'Scanned Bank Check Image / PDF',
};

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

/**
 * Normalizes diverse date strings (YYYY-MM-DD, MM/DD/YYYY, DD-MMM-YYYY, Month DD, YYYY, MM DD YYYY)
 * into ISO YYYY-MM-DD. Returns empty string if unparseable.
 */
export function normalizeDateString(raw?: string | null): string {
  if (!raw) return '';
  const cleaned = String(raw).trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  // ISO YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = cleaned.match(/\b(20\d{2}|19\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Month DD, YYYY (e.g. "November 20, 2026" or "Nov. 20 2026")
  const namedFirst = cleaned.match(
    /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2}|19\d{2})\b/i
  );
  if (namedFirst) {
    const m = MONTH_MAP[namedFirst[1].toLowerCase()];
    const d = Number(namedFirst[2]);
    const y = Number(namedFirst[3]);
    if (m && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD-MMM-YYYY or DD Month YYYY (e.g. "20-Nov-2026" or "20 November 2026")
  const dayFirstNamed = cleaned.match(
    /\b(\d{1,2})[-\s]+([A-Za-z]{3,9})\.?[-\s,]+(20\d{2}|19\d{2})\b/i
  );
  if (dayFirstNamed) {
    const d = Number(dayFirstNamed[1]);
    const m = MONTH_MAP[dayFirstNamed[2].toLowerCase()];
    const y = Number(dayFirstNamed[3]);
    if (m && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // MM/DD/YYYY or MM-DD-YYYY or boxed MM DD YYYY (Philippine check standard)
  const slashMatch = cleaned.match(/\b(\d{1,2})[-/\s](\d{1,2})[-/\s](20\d{2}|19\d{2})\b/);
  if (slashMatch) {
    let a = Number(slashMatch[1]);
    let b = Number(slashMatch[2]);
    const y = Number(slashMatch[3]);
    // If first token > 12, treat as DD/MM/YYYY
    if (a > 12 && b <= 12) {
      const tmp = a;
      a = b;
      b = tmp;
    }
    if (a >= 1 && a <= 12 && b >= 1 && b <= 31) {
      return `${y}-${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}`;
    }
  }

  return '';
}

/**
 * Parses currency strings like "₱ 185,450.50", "PHP 42,000.00", "**125,000.00**" into a clean number.
 */
export function parseCurrencyNumber(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : 0;
  }
  if (!raw) return 0;
  const cleaned = String(raw)
    .replace(/[*₱$€£]/g, '')
    .replace(/\b(?:PHP|PhP|Php|PESOS?|USD)\b/gi, '')
    .replace(/[,\s]/g, '')
    .replace(/[^0-9.-]/g, '');
  const val = Number(cleaned);
  return Number.isFinite(val) ? Math.round(val * 100) / 100 : 0;
}

export function normalizeUom(raw?: string | null): string {
  const token = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  if (!token) return 'pcs';
  const map: Record<string, string> = {
    pc: 'pcs',
    pcs: 'pcs',
    piece: 'pcs',
    pieces: 'pcs',
    ea: 'pcs',
    each: 'pcs',
    box: 'boxes',
    boxes: 'boxes',
    bx: 'boxes',
    bxs: 'boxes',
    case: 'cases',
    cases: 'cases',
    cs: 'cases',
    ctn: 'cartons',
    ctns: 'cartons',
    carton: 'cartons',
    cartons: 'cartons',
    pack: 'packs',
    packs: 'packs',
    pk: 'packs',
    pks: 'packs',
    set: 'sets',
    sets: 'sets',
    roll: 'rolls',
    rolls: 'rolls',
    unit: 'units',
    units: 'units',
    bag: 'bags',
    bags: 'bags',
    sack: 'sacks',
    sacks: 'sacks',
    gal: 'gallons',
    gallon: 'gallons',
    gallons: 'gallons',
    btl: 'bottles',
    bottle: 'bottles',
    bottles: 'bottles',
    kg: 'kg',
    kgs: 'kg',
    liter: 'liters',
    liters: 'liters',
    l: 'liters',
    tray: 'trays',
    trays: 'trays',
    doz: 'dozens',
    dozen: 'dozens',
    ream: 'reams',
    reams: 'reams',
  };
  return map[token] || token;
}

/**
 * Resolves a Philippine bank from either free-form text (bank name/alias) or a 9-digit BRSTN code.
 */
export function resolveBankFromTextOrBrstn(
  bankText?: string,
  brstnCode?: string
): { officialName: string; shortCode: string; brstnPrefix: string } {
  const digits = String(brstnCode || '').replace(/\D/g, '');
  if (digits.length >= 5) {
    const prefix = digits.slice(0, 5);
    const byBrstn = PHILIPPINE_BANK_REGISTRY.find((b) =>
      b.brstnPrefixes.includes(prefix)
    );
    if (byBrstn) {
      return {
        officialName: byBrstn.officialName,
        shortCode: byBrstn.shortCode,
        brstnPrefix: prefix,
      };
    }
  }

  const lower = String(bankText || '').toLowerCase();
  if (lower) {
    const byAlias = PHILIPPINE_BANK_REGISTRY.find(
      (b) =>
        b.officialName.toLowerCase().includes(lower) ||
        b.aliases.some((alias) => lower.includes(alias))
    );
    if (byAlias) {
      return {
        officialName: byAlias.officialName,
        shortCode: byAlias.shortCode,
        brstnPrefix: byAlias.brstnPrefixes[0] || '',
      };
    }
  }

  const fallbackName = String(bankText || '').trim() || 'Unidentified Bank';
  const fallbackShort = fallbackName
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 5) || 'BANK';

  return {
    officialName: fallbackName,
    shortCode: fallbackShort,
    brstnPrefix: digits.slice(0, 5),
  };
}

/**
 * Decodes E-13B MICR check lines (Philippine PCHC layout: Check Serial | BRSTN | Account Number).
 * Accepts unicode MICR symbols (⑆ ⑈ ⑇ ⑉) or ASCII proxies (C, A, D, :, |, spaces).
 */
export function parseMicrLine(rawText: string): MicrComponents | null {
  if (!rawText) return null;

  // Look for explicit MICR line label or E-13B markers
  const explicitLine = rawText.match(/(?:MICR(?:\s*LINE)?\s*[:=-]\s*)(.+)/i);
  const symbolLine = rawText.match(/[^\n]*[⑆⑈⑇⑉][^\n]*/);
  const candidate = (explicitLine?.[1] || symbolLine?.[0] || '').trim();

  // Also allow raw standalone PCHC 3-group numeric sequence: e.g. "0004928104 01026-0014 007-482-910234"
  const fallbackNumeric =
    candidate ||
    rawText.match(
      /\b(\d{7,10})\s+([01]\d{3,4}[-\s]?\d{3,4})\s+(\d{2,4}[-\s]?\d{3,4}[-\s]?\d{3,6})\b/
    )?.[0] ||
    '';

  if (!fallbackNumeric) return null;

  // Extract token groups by splitting on MICR symbols / separators
  const segments = fallbackNumeric
    .replace(/[⑆⑈⑇⑉:|ACD]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  let checkSerialNumber = '';
  let brstnCode = '';
  let accountNumber = '';

  for (const seg of segments) {
    const digits = seg.replace(/\D/g, '');
    if (!digits) continue;
    // Philippine BRSTN is 9 digits starting with 01/02/03 (often hyphenated 01026-0014)
    if (!brstnCode && digits.length === 9 && /^0[1-9]/.test(digits)) {
      brstnCode = `${digits.slice(0, 5)}-${digits.slice(5)}`;
    } else if (!checkSerialNumber && digits.length >= 7 && digits.length <= 10) {
      checkSerialNumber = digits;
    } else if (!accountNumber && digits.length >= 8 && digits.length <= 16) {
      accountNumber = seg.replace(/[^0-9-]/g, '');
    }
  }

  // Fallback if 3 segments exist but didn't match strict lengths
  if (segments.length >= 3 && (!checkSerialNumber || !brstnCode || !accountNumber)) {
    const d0 = segments[0].replace(/\D/g, '');
    const d1 = segments[1].replace(/\D/g, '');
    const d2 = segments.slice(2).join('').replace(/[^0-9-]/g, '');
    if (!checkSerialNumber && d0.length >= 6) checkSerialNumber = d0;
    if (!brstnCode && d1.length >= 8) brstnCode = segments[1].replace(/[^0-9-]/g, '');
    if (!accountNumber && d2.replace(/\D/g, '').length >= 8) accountNumber = d2;
  }

  if (!checkSerialNumber && !brstnCode && !accountNumber) return null;

  const bank = brstnCode ? resolveBankFromTextOrBrstn('', brstnCode) : null;

  return {
    rawLine: fallbackNumeric,
    checkSerialNumber,
    brstnCode,
    accountNumber,
    resolvedBankName:
      bank && bank.officialName !== 'Unidentified Bank' ? bank.officialName : undefined,
  };
}

/**
 * Parses legal English check amount words into a numeric PHP amount for cross-verification.
 * Example: "One Hundred Eighty-Five Thousand Four Hundred Fifty Pesos and 50/100 Only" -> 185450.5
 */
export function parseWordsToAmountPHP(wordsRaw?: string | null): number | null {
  if (!wordsRaw) return null;
  let text = String(wordsRaw)
    .toLowerCase()
    .replace(/[*]/g, '')
    .replace(/[,]/g, ' ')
    .replace(/-/g, ' ')
    .trim();
  if (!text) return null;

  // Extract fractional centavos like "50/100" or "and 75/100"
  let cents = 0;
  const fractionMatch = text.match(/(\d{1,2})\s*\/\s*100/);
  if (fractionMatch) {
    cents = Number(fractionMatch[1]) / 100;
    text = text.replace(fractionMatch[0], ' ');
  }

  // Extract spelled centavos like "and fifty centavos"
  const centavosSplit = text.split(/\bpesos?\b|\bdollars?\b/i);
  const mainPart = centavosSplit[0] || text;
  const trailingPart = centavosSplit[1] || '';

  const smallNumbers: Record<string, number> = {
    zero: 0,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
    thirteen: 13,
    fourteen: 14,
    fifteen: 15,
    sixteen: 16,
    seventeen: 17,
    eighteen: 18,
    nineteen: 19,
    twenty: 20,
    thirty: 30,
    forty: 40,
    fourty: 40,
    fifty: 50,
    sixty: 60,
    seventy: 70,
    eighty: 80,
    ninety: 90,
  };

  const scales: Record<string, number> = {
    thousand: 1000,
    million: 1_000_000,
    billion: 1_000_000_000,
  };

  const parseIntegerWords = (phrase: string): number | null => {
    const tokens = phrase
      .replace(/[^a-z\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t && t !== 'and' && t !== 'only' && t !== 'php' && t !== 'centavos' && t !== 'cents');
    if (tokens.length === 0) return null;

    let total = 0;
    let current = 0;
    let matchedAny = false;

    for (const token of tokens) {
      if (token in smallNumbers) {
        current += smallNumbers[token];
        matchedAny = true;
      } else if (token === 'hundred') {
        current = (current === 0 ? 1 : current) * 100;
        matchedAny = true;
      } else if (token in scales) {
        total += (current === 0 ? 1 : current) * scales[token];
        current = 0;
        matchedAny = true;
      }
    }

    if (!matchedAny) return null;
    return total + current;
  };

  const wholeNumber = parseIntegerWords(mainPart);
  if (wholeNumber === null) return null;

  if (cents === 0 && /centavos?|cents?/i.test(trailingPart)) {
    const parsedCents = parseIntegerWords(trailingPart);
    if (parsedCents !== null && parsedCents < 100) {
      cents = parsedCents / 100;
    }
  }

  return Math.round((wholeNumber + cents) * 100) / 100;
}

/**
 * Evaluates check clearing category relative to a reference date (default today).
 * Philippine PCHC checks become stale after 180 calendar days (6 months).
 */
export function evaluateCheckClearingCategory(
  isoCheckDate: string,
  referenceDateIso = new Date().toISOString().slice(0, 10)
): CheckClearingCategory {
  if (!isoCheckDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoCheckDate)) {
    return 'unknown_date';
  }
  const checkMs = Date.parse(`${isoCheckDate}T00:00:00Z`);
  const refMs = Date.parse(`${referenceDateIso}T00:00:00Z`);
  if (!Number.isFinite(checkMs) || !Number.isFinite(refMs)) {
    return 'unknown_date';
  }
  const diffDays = Math.round((checkMs - refMs) / (1000 * 60 * 60 * 24));
  if (diffDays > 0) return 'post_dated';
  if (diffDays < -180) return 'stale';
  return 'current';
}

/**
 * Auto-classifies a document into 'purchase_order' or 'bank_check' with detected format family.
 */
export function classifyDocumentType(input: {
  rawText?: string;
  fileName?: string;
  mimeType?: string;
}): {
  documentType: ParsableDocumentType;
  detectedFormat: DetectedDocumentFormat;
  confidence: number;
} {
  const text = String(input.rawText || '');
  const lowerText = text.toLowerCase();
  const lowerName = String(input.fileName || '').toLowerCase();
  const lowerMime = String(input.mimeType || '').toLowerCase();

  let checkScore = 0;
  let poScore = 0;

  // Filename signals
  if (/(check|cheque|micr|pdc|metrobank|bdo|bpi|landbank|rcbc|security.?bank|unionbank)/i.test(lowerName)) {
    checkScore += 35;
  }
  if (/(po[\s_-]|purchase.?order|order|procurement|rfq|csv|edi)/i.test(lowerName)) {
    poScore += 35;
  }

  // Bank check lexical signals
  if (/pay\s+to\s+the\s+order\s+of/i.test(lowerText)) checkScore += 45;
  if (/\b(check\s*(no|number|#)|cheque\s*(no|#)|brstn|micr|a\/c\s*payee|account\s*payee|crossed\s*check|manager'?s\s*check|cashier'?s\s*check)\b/i.test(lowerText)) {
    checkScore += 30;
  }
  if (/[⑆⑈⑇⑉]/.test(text)) checkScore += 40;
  if (/\bpesos\b.*\b(only|\/\s*100)\b/i.test(lowerText)) checkScore += 25;
  if (PHILIPPINE_BANK_REGISTRY.some((b) => b.aliases.some((a) => lowerText.includes(a)))) {
    checkScore += 18;
  }

  // Purchase Order lexical signals
  if (/\b(purchase\s*order|p\.?\s*o\.?\s*(no|number|#)|po\s*#)\b/i.test(lowerText)) poScore += 45;
  if (/\b(ship\s*to|deliver\s*to|delivery\s*address|unit\s*price|unit\s*cost|line\s*items|sku|uom|qty|quantity|subtotal|12%\s*vat)\b/i.test(lowerText)) {
    poScore += 28;
  }
  if (/\b(please\s*(deliver|supply|process\s*our\s*order)|kindly\s*(deliver|supply|ship))\b/i.test(lowerText)) {
    poScore += 25;
  }

  const trimmed = text.trim();
  const looksJson =
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'));
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const looksCsv =
    !looksJson &&
    lines.length >= 2 &&
    ((lines[0].match(/,/g) || []).length >= 3 || (lines[0].match(/\t/g) || []).length >= 3);

  if (looksJson) {
    if (/(checkNumber|check_number|payee|brstn|micr)/i.test(text)) {
      checkScore += 30;
    } else {
      poScore += 30;
    }
  }
  if (looksCsv) {
    poScore += 35;
  }

  const isBinaryImageOrPdf =
    !trimmed &&
    (lowerMime.startsWith('image/') || lowerMime.includes('pdf'));

  if (checkScore > poScore) {
    let detectedFormat: DetectedDocumentFormat = isBinaryImageOrPdf
      ? 'multimodal_scanned_check'
      : 'philippine_commercial_check';

    if (/manager'?s\s*check|cashier'?s\s*check/i.test(lowerText)) {
      detectedFormat = 'managers_cashiers_check';
    } else if (/\bpdc\b|post[-\s]?dated/i.test(lowerText)) {
      detectedFormat = 'post_dated_check';
    } else if (/[⑆⑈⑇⑉]|micr\s*:/i.test(text) && !/pay\s+to\s+the\s+order\s+of/i.test(lowerText)) {
      detectedFormat = 'micr_check_record';
    }

    return {
      documentType: 'bank_check',
      detectedFormat,
      confidence: Math.min(99, Math.max(62, 55 + checkScore - poScore)),
    };
  }

  let detectedFormat: DetectedDocumentFormat = isBinaryImageOrPdf
    ? 'multimodal_scanned_po'
    : 'email_narrative_po';

  if (looksJson) {
    detectedFormat = 'json_edi_po';
  } else if (looksCsv || lowerName.endsWith('.csv') || lowerName.endsWith('.tsv')) {
    detectedFormat = 'csv_spreadsheet_po';
  } else if (
    /\|.+\|/.test(text) ||
    /(?:sku|item\s*code|part\s*#).*(?:qty|quantity).*(?:price|cost|amount)/i.test(text)
  ) {
    detectedFormat = 'retail_tabular_po';
  }

  return {
    documentType: 'purchase_order',
    detectedFormat,
    confidence: Math.min(99, Math.max(60, 55 + poScore - checkScore)),
  };
}

function detectBranchFromAddress(text: string, fallbackBranch: BranchId = 'davao_main'): BranchId {
  const lower = text.toLowerCase();
  if (
    lower.includes('general santos') ||
    lower.includes('gensan') ||
    lower.includes('wh-ges-02') ||
    lower.includes('south cotabato') ||
    lower.includes('koronadal') ||
    lower.includes('sarangani')
  ) {
    return 'gensan';
  }
  if (
    lower.includes('davao') ||
    lower.includes('wh-dvo-01') ||
    lower.includes('tagum') ||
    lower.includes('panabo') ||
    lower.includes('digos')
  ) {
    return 'davao_main';
  }
  return fallbackBranch;
}

function extractLabeledField(text: string, labels: string[]): string {
  for (const label of labels) {
    const regex = new RegExp(`(?:^|\\n)\\s*(?:${label})\\s*[:#=-]\\s*([^\\n]+)`, 'i');
    const match = text.match(regex);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  return '';
}

function buildLineItem(
  idx: number,
  itemCode: string,
  description: string,
  quantity: number,
  uom: string,
  unitPrice: number,
  explicitLineTotal?: number
): OrderLineItem {
  const qty = Math.max(1, Number(quantity) || 1);
  let price = Math.max(0, Number(unitPrice) || 0);
  let lineTotal = Math.round(qty * price * 100) / 100;

  if (explicitLineTotal && explicitLineTotal > 0) {
    if (price === 0) {
      price = Math.round((explicitLineTotal / qty) * 100) / 100;
      lineTotal = Math.round(explicitLineTotal * 100) / 100;
    } else if (Math.abs(lineTotal - explicitLineTotal) <= 0.05) {
      lineTotal = Math.round(explicitLineTotal * 100) / 100;
    }
  }

  return {
    id: `parsed_item_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`,
    itemCode: itemCode.trim() || `SKU-${String(idx + 1).padStart(3, '0')}`,
    description: description.trim() || 'Commercial Goods',
    quantity: qty,
    uom: normalizeUom(uom),
    unitPrice: price,
    lineTotal,
  };
}

function computePoTotalsByVatMode(
  items: OrderLineItem[],
  discountAmount: number,
  vatMode: 'exclusive' | 'inclusive' | 'exempt'
): {
  computedSubtotal: number;
  computedTaxAmount: number;
  computedDiscountAmount: number;
  computedTotalAmount: number;
} {
  const rawSum = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  const cleanDiscount = Math.min(rawSum, Math.max(0, Number(discountAmount) || 0));

  if (vatMode === 'exempt') {
    const net = Math.round((rawSum - cleanDiscount) * 100) / 100;
    return {
      computedSubtotal: Math.round(rawSum * 100) / 100,
      computedTaxAmount: 0,
      computedDiscountAmount: Math.round(cleanDiscount * 100) / 100,
      computedTotalAmount: net,
    };
  }

  if (vatMode === 'inclusive') {
    const grossAfterDiscount = Math.max(0, rawSum - cleanDiscount);
    const vatableSales = Math.round((grossAfterDiscount / 1.12) * 100) / 100;
    const taxAmount = Math.round((grossAfterDiscount - vatableSales) * 100) / 100;
    return {
      computedSubtotal: vatableSales,
      computedTaxAmount: taxAmount,
      computedDiscountAmount: Math.round(cleanDiscount * 100) / 100,
      computedTotalAmount: Math.round(grossAfterDiscount * 100) / 100,
    };
  }

  const calc = calculateOrderTotals(items, cleanDiscount, 0.12);
  return {
    computedSubtotal: calc.subtotal,
    computedTaxAmount: calc.taxAmount,
    computedDiscountAmount: calc.discountAmount,
    computedTotalAmount: calc.totalAmount,
  };
}

function parseJsonEdiPo(rawText: string, defaultBranch: BranchId): ParsedPurchaseOrderData | null {
  try {
    const parsed = JSON.parse(rawText);
    const root = Array.isArray(parsed) ? parsed[0] : parsed;
    if (!root || typeof root !== 'object') return null;

    const buyer = root.buyer || root.client || root.customer || root.billTo || {};
    const shipTo = root.shipTo || root.shipping || root.delivery || {};

    const poNumber = String(
      root.poNumber || root.po_number || root.purchaseOrderNumber || root.purchase_order_id || root.orderRef || ''
    ).trim();

    const clientCompany = String(
      root.clientCompany ||
        root.client_company ||
        root.company ||
        buyer.company ||
        buyer.name ||
        buyer.organization ||
        ''
    ).trim();

    const clientName = String(
      root.clientName ||
        root.contactName ||
        buyer.contactName ||
        buyer.contact ||
        buyer.attn ||
        clientCompany
    ).trim();

    const clientEmail = String(root.clientEmail || buyer.email || '').trim();
    const clientPhone = String(root.clientPhone || buyer.phone || buyer.mobile || '').trim();
    const clientTin = String(root.clientTin || root.tin || buyer.tin || '').trim();

    const deliveryAddress = String(
      root.deliveryAddress ||
        root.delivery_address ||
        shipTo.address ||
        shipTo.street ||
        buyer.address ||
        ''
    ).trim();

    const city = String(root.city || shipTo.city || buyer.city || BRANCHES[defaultBranch].city).trim();
    const stateOrProvince = String(
      root.stateOrProvince || shipTo.province || shipTo.region || buyer.province || ''
    ).trim();
    const postalCode = String(root.postalCode || shipTo.postalCode || shipTo.zip || '').trim();

    const rawItems =
      root.lineItems || root.line_items || root.items || root.lines || root.orderLines || [];
    const lineItems: OrderLineItem[] = Array.isArray(rawItems)
      ? rawItems.map((it: Record<string, unknown>, idx: number) =>
          buildLineItem(
            idx,
            String(it.itemCode || it.sku || it.skuCode || it.partNumber || it.code || ''),
            String(it.description || it.itemDescription || it.name || it.product || ''),
            Number(it.quantity ?? it.qty ?? it.orderQty ?? 1),
            String(it.uom || it.unit || 'pcs'),
            parseCurrencyNumber(
              (it.unitPrice ?? it.unit_price ?? it.unitCost ?? it.rate ?? it.price) as string | number
            ),
            parseCurrencyNumber((it.lineTotal ?? it.amount ?? it.extended) as string | number)
          )
        )
      : [];

    const vatModeRaw = String(root.vatMode || root.taxMode || '').toLowerCase();
    const vatMode: 'exclusive' | 'inclusive' | 'exempt' = vatModeRaw.includes('inclus')
      ? 'inclusive'
      : vatModeRaw.includes('exempt') || vatModeRaw.includes('zero')
      ? 'exempt'
      : 'exclusive';

    const statedSubtotal =
      root.subtotal !== undefined ? parseCurrencyNumber(root.subtotal) : undefined;
    const statedTaxAmount =
      root.taxAmount !== undefined || root.vat !== undefined
        ? parseCurrencyNumber(root.taxAmount ?? root.vat)
        : undefined;
    const statedDiscountAmount =
      root.discountAmount !== undefined || root.discount !== undefined
        ? parseCurrencyNumber(root.discountAmount ?? root.discount)
        : 0;
    const statedTotalAmount =
      root.totalAmount !== undefined || root.grandTotal !== undefined || root.total !== undefined
        ? parseCurrencyNumber(root.totalAmount ?? root.grandTotal ?? root.total)
        : undefined;

    const totals = computePoTotalsByVatMode(lineItems, statedDiscountAmount, vatMode);
    const branchId = detectBranchFromAddress(
      `${deliveryAddress} ${city} ${stateOrProvince} ${root.warehouse || ''}`,
      defaultBranch
    );

    return {
      poNumber,
      clientCompany,
      clientName,
      clientEmail,
      clientPhone,
      clientTin,
      deliveryAddress,
      city,
      stateOrProvince,
      postalCode,
      branchId,
      orderDate:
        normalizeDateString(root.orderDate || root.poDate || root.date) ||
        new Date().toISOString().slice(0, 10),
      requestedDeliveryDate: normalizeDateString(
        root.requestedDeliveryDate || root.deliveryDate || root.expectedDate
      ),
      paymentTerms: String(root.paymentTerms || root.terms || '30 Days Net').trim(),
      currency: String(root.currency || 'PHP').toUpperCase(),
      vatMode,
      lineItems,
      statedSubtotal,
      statedTaxAmount,
      statedDiscountAmount,
      statedTotalAmount,
      ...totals,
      notes: String(root.notes || root.remarks || root.specialInstructions || '').trim(),
    };
  } catch {
    return null;
  }
}

function parseCsvSpreadsheetPo(rawText: string, defaultBranch: BranchId): ParsedPurchaseOrderData | null {
  const isTsv = !rawText.includes(',') && rawText.includes('\t');
  const normalizedCsv = isTsv ? rawText.replace(/\t/g, ',') : rawText;
  const rows = parseCsvRows(normalizedCsv);
  if (rows.length < 2) return null;

  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  const findCol = (aliases: string[]): number =>
    headers.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));

  const colPo = findCol(['ponumber', 'pono', 'poref', 'orderref', 'purchaseorder']);
  const colCompany = findCol(['clientcompany', 'company', 'customer', 'buyer', 'accountname']);
  const colContact = findCol(['clientname', 'contact', 'attn', 'buyername']);
  const colEmail = findCol(['email', 'clientemail']);
  const colPhone = findCol(['phone', 'mobile', 'tel']);
  const colAddress = findCol(['deliveryaddress', 'shipto', 'address']);
  const colCity = findCol(['city', 'municipality']);
  const colProvince = findCol(['province', 'state', 'region']);
  const colTerms = findCol(['terms', 'paymentterms']);
  const colDate = findCol(['orderdate', 'podate', 'date']);
  const colDeliveryDate = findCol(['deliverydate', 'reqdate', 'expecteddate']);
  const colSku = findCol(['itemcode', 'skucode', 'sku', 'partno', 'partnumber', 'productcode', 'code']);
  const colDesc = findCol(['description', 'itemdesc', 'itemname', 'product', 'particulars']);
  const colQty = findCol(['quantity', 'orderqty', 'qty', 'count']);
  const colUom = findCol(['uom', 'unit', 'packunit']);
  const colPrice = findCol(['unitprice', 'unitcost', 'rate', 'price', 'cost']);
  const colTotal = findCol(['linetotal', 'extended', 'amount', 'subtotal']);
  const colNotes = findCol(['notes', 'remarks', 'instructions']);

  if (colDesc === -1 && colSku === -1 && colQty === -1) return null;

  const dataRows = rows.slice(1).filter((r) => r.some((cell) => cell.trim().length > 0));
  if (dataRows.length === 0) return null;

  const first = dataRows[0];
  const cell = (row: string[], idx: number) => (idx >= 0 && idx < row.length ? row[idx].trim() : '');

  const lineItems: OrderLineItem[] = dataRows.map((row, idx) =>
    buildLineItem(
      idx,
      cell(row, colSku),
      cell(row, colDesc) || cell(row, colSku),
      parseCurrencyNumber(cell(row, colQty)) || 1,
      cell(row, colUom) || 'pcs',
      parseCurrencyNumber(cell(row, colPrice)),
      parseCurrencyNumber(cell(row, colTotal))
    )
  );

  const address = cell(first, colAddress);
  const city = cell(first, colCity) || BRANCHES[defaultBranch].city;
  const province = cell(first, colProvince);
  const branchId = detectBranchFromAddress(`${address} ${city} ${province}`, defaultBranch);
  const totals = computePoTotalsByVatMode(lineItems, 0, 'exclusive');

  return {
    poNumber: cell(first, colPo),
    clientCompany: cell(first, colCompany) || 'Imported Client Account',
    clientName: cell(first, colContact) || cell(first, colCompany) || 'Purchasing Officer',
    clientEmail: cell(first, colEmail),
    clientPhone: cell(first, colPhone),
    clientTin: '',
    deliveryAddress: address,
    city,
    stateOrProvince: province,
    postalCode: '',
    branchId,
    orderDate: normalizeDateString(cell(first, colDate)) || new Date().toISOString().slice(0, 10),
    requestedDeliveryDate: normalizeDateString(cell(first, colDeliveryDate)),
    paymentTerms: cell(first, colTerms) || '30 Days Net',
    currency: 'PHP',
    vatMode: 'exclusive',
    lineItems,
    ...totals,
    notes: cell(first, colNotes),
  };
}

/**
 * Extracts line items from heterogeneous tabular, pipe-delimited, or natural-language email POs.
 */
function extractPoLineItemsFromFreeText(rawText: string): OrderLineItem[] {
  const items: OrderLineItem[] = [];
  const lines = rawText.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^[-=_|+]{3,}$/.test(line)) continue;
    // Skip table header rows
    if (/(?:sku|item\s*code|description|particulars).*(?:qty|quantity)/i.test(line)) continue;
    // Skip summary rows
    if (/^(?:sub[-\s]?total|vatable|12%\s*vat|vat\b|tax\b|discount|grand\s*total|total\s*(?:amount|due|php)?)\b/i.test(line)) {
      continue;
    }

    // Pattern 1: Pipe-delimited table row: "| SKU-101 | Cooking Oil 1L | 50 | cases | 1,450.00 | 72,500.00 |"
    if (line.includes('|')) {
      const cells = line
        .split('|')
        .map((c) => c.trim())
        .filter((c) => c.length > 0);
      if (cells.length >= 4) {
        // Identify qty & price columns from right side
        const numericCells = cells.map((c) => ({
          raw: c,
          val: parseCurrencyNumber(c),
          isNum: /^[\s₱$P*]*\d[\d,]*(?:\.\d+)?[\s*]*$/i.test(c.replace(/\bPHP\b/gi, '')),
        }));
        const qtyIdx = numericCells.findIndex((c, i) => i >= 1 && c.isNum && c.val > 0);
        if (qtyIdx >= 1) {
          const itemCode = qtyIdx >= 2 ? cells[0] : '';
          const description = qtyIdx >= 2 ? cells.slice(1, qtyIdx).join(' ') : cells[0];
          const quantity = numericCells[qtyIdx].val;
          const afterQty = cells.slice(qtyIdx + 1);
          let uom = 'pcs';
          const prices: number[] = [];
          for (const token of afterQty) {
            if (/^[A-Za-z.]+$/.test(token) && uom === 'pcs') {
              uom = token;
            } else {
              const p = parseCurrencyNumber(token);
              if (p > 0) prices.push(p);
            }
          }
          const unitPrice = prices[0] || 0;
          const lineTotal = prices.length >= 2 ? prices[prices.length - 1] : undefined;
          items.push(buildLineItem(items.length, itemCode, description, quantity, uom, unitPrice, lineTotal));
          continue;
        }
      }
    }

    // Pattern 2: Tab or 2+ spaces aligned columns: "PCMC-204   Premium Jasmine Rice 25kg   40   sacks   1,380.00   55,200.00"
    const spacedCols = line.split(/\t|\s{2,}/).map((c) => c.trim()).filter(Boolean);
    if (spacedCols.length >= 4) {
      const lastVal = parseCurrencyNumber(spacedCols[spacedCols.length - 1]);
      if (lastVal > 0) {
        // Find qty column (integer or small number before prices)
        let qtyIdx = -1;
        for (let i = 1; i < spacedCols.length - 1; i++) {
          if (/^\d+(?:\.\d+)?(?:\s*[A-Za-z]+)?$/.test(spacedCols[i])) {
            qtyIdx = i;
            break;
          }
        }
        if (qtyIdx >= 1) {
          const qtyMatch = spacedCols[qtyIdx].match(/^(\d+(?:\.\d+)?)\s*([A-Za-z]*)$/);
          const qty = qtyMatch ? Number(qtyMatch[1]) : parseCurrencyNumber(spacedCols[qtyIdx]);
          let uom = qtyMatch?.[2] || 'pcs';
          const itemCode = qtyIdx >= 2 ? spacedCols[0] : '';
          const desc = qtyIdx >= 2 ? spacedCols.slice(1, qtyIdx).join(' ') : spacedCols[0];
          const tail = spacedCols.slice(qtyIdx + 1);
          const prices: number[] = [];
          for (const t of tail) {
            if (/^[A-Za-z.]+$/.test(t) && uom === 'pcs') {
              uom = t;
            } else {
              const val = parseCurrencyNumber(t);
              if (val > 0) prices.push(val);
            }
          }
          if (qty > 0 && prices.length > 0) {
            items.push(
              buildLineItem(
                items.length,
                itemCode,
                desc,
                qty,
                uom,
                prices[0],
                prices.length >= 2 ? prices[prices.length - 1] : undefined
              )
            );
            continue;
          }
        }
      }
    }

    // Pattern 3: Email / Bullet / Narrative line item:
    // "- 50 boxes PCMC-OIL-01 Palm Cooking Oil 1L @ ₱1,250.00"
    // "1) 25 cases of Canned Sardines (SKU: SRD-155) - PHP 980/case"
    const narrativeMatch = line.match(
      /^(?:[-*•]|\d+[.)])?\s*(\d+(?:,\d{3})*)\s*(pcs|pieces|boxes|box|bx|cases|case|cs|cartons|carton|ctn|packs|pack|pk|sets|set|rolls|roll|units|unit|sacks|sack|bags|bag|gallons|gallon|gal|bottles|bottle|btl|trays|tray|reams|ream|kg|kgs|liters?)\s+(?:of\s+)?(.+?)(?:\s*(?:@|at\s+|-\s*|-?\s*(?:₱|PHP|Php))\s*(?:₱|PHP|Php|P)?\s*([\d,]+(?:\.\d{1,2})?)(?:\s*(?:\/|per\s*)[A-Za-z]+)?)?$/i
    );
    if (narrativeMatch) {
      const qty = parseCurrencyNumber(narrativeMatch[1]);
      const uom = narrativeMatch[2];
      let descPart = narrativeMatch[3].trim();
      const unitPrice = parseCurrencyNumber(narrativeMatch[4]);

      // Extract inline SKU code if present e.g. leading "PCMC-101 " or "(SKU: PCMC-101)"
      let itemCode = '';
      const leadingCode = descPart.match(/^([A-Z]{2,6}-[A-Z0-9-]{2,15})\s+(.+)$/);
      if (leadingCode) {
        itemCode = leadingCode[1];
        descPart = leadingCode[2].trim();
      } else {
        const skuInParens = descPart.match(
          /\((?:(?:sku|code|item)\s*[:#]?\s*([A-Z0-9-]{3,20})|([A-Z]{2,6}-[A-Z0-9-]{2,15}))\)/i
        );
        if (skuInParens) {
          itemCode = (skuInParens[1] || skuInParens[2] || '').trim();
          descPart = descPart.replace(skuInParens[0], '').trim();
        }
      }

      if (qty > 0 && descPart.length >= 3) {
        items.push(buildLineItem(items.length, itemCode, descPart, qty, uom, unitPrice));
        continue;
      }
    }
  }

  return items;
}

/**
 * Deterministic multi-format Purchase Order parser supporting:
 * - Retail Chain Tabular / Fixed-Width / Pipe-Delimited POs
 * - CSV / TSV Client Spreadsheets with diverse column names
 * - JSON / B2B EDI PO payloads
 * - Unstructured Client Emails / Narrative POs
 */
export function parsePurchaseOrderText(
  rawText: string,
  options: { fileName?: string; defaultBranch?: BranchId; ownMailboxEmail?: string } = {}
): {
  detectedFormat: DetectedDocumentFormat;
  data: ParsedPurchaseOrderData;
  confidenceScore: number;
  auditChecks: ParserAuditCheck[];
} {
  const defaultBranch = options.defaultBranch || 'davao_main';
  const classification = classifyDocumentType({
    rawText,
    fileName: options.fileName,
  });

  let poData: ParsedPurchaseOrderData | null = null;
  let detectedFormat: DetectedDocumentFormat =
    classification.documentType === 'purchase_order'
      ? classification.detectedFormat
      : 'email_narrative_po';

  const trimmed = rawText.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const jsonParsed = parseJsonEdiPo(trimmed, defaultBranch);
    if (jsonParsed) {
      poData = jsonParsed;
      detectedFormat = 'json_edi_po';
    }
  }

  if (!poData && (detectedFormat === 'csv_spreadsheet_po' || options.fileName?.toLowerCase().endsWith('.csv'))) {
    const csvParsed = parseCsvSpreadsheetPo(rawText, defaultBranch);
    if (csvParsed) {
      poData = csvParsed;
      detectedFormat = 'csv_spreadsheet_po';
    }
  }

  if (!poData) {
    const poNumber =
      extractLabeledField(rawText, [
        'p\\.?\\s*o\\.?\\s*no\\.?',
        'p\\.?\\s*o\\.?\\s*number',
        'purchase\\s*order\\s*(?:no\\.?|number|#)',
        'order\\s*ref(?:erence)?',
        'po\\s*#',
      ]) ||
      rawText.match(/\b(?:PO|P\.O\.)\s*[#:-]?\s*([A-Z0-9][A-Z0-9-]{3,24})\b/i)?.[1] ||
      '';

    const clientCompany =
      extractLabeledField(rawText, [
        'buyer(?:\\s*company)?',
        'client\\s*company',
        'bill\\s*to',
        'company(?:\\s*name)?',
        'customer(?:\\s*name)?',
        'organization',
        'from\\s*company',
      ]) ||
      rawText.match(/(?:from\s*:\s*[^<\n]*?)(?:@([a-z0-9-]+)\.)/i)?.[1]?.toUpperCase() ||
      '';

    const clientName =
      extractLabeledField(rawText, [
        'contact(?:\\s*person)?',
        'attention',
        'attn\\.?',
        'buyer\\s*contact',
        'requested\\s*by',
        'prepared\\s*by',
        'from',
      ]).replace(/<[^>]+>/g, '').trim() || clientCompany;

    const excludedEmail = options.ownMailboxEmail?.trim().toLowerCase() || '';
    const toHeaderEmails = new Set(
      Array.from(rawText.matchAll(/^To:\s*([^\n]+)$/gim))
        .flatMap((m) => m[1].match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [])
        .map((e) => e.toLowerCase())
    );
    const allEmailMatches = rawText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
    const fallbackClientEmail =
      allEmailMatches.find((addr) => {
        const lower = addr.toLowerCase();
        return lower !== excludedEmail && !toHeaderEmails.has(lower);
      }) || '';
    const clientEmail =
      extractLabeledField(rawText, ['email', 'client\\s*email', 'e-mail']).match(
        /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
      )?.[0] ||
      fallbackClientEmail ||
      '';

    const phoneMatch = rawText.match(/(?:\+63|0)\s*9\d{2}[-\s]?\d{3}[-\s]?\d{4}|\(\d{2,3}\)\s*\d{3,4}[-\s]?\d{4}/);
    const clientPhone =
      extractLabeledField(rawText, ['phone', 'mobile', 'tel(?:ephone)?', 'contact\\s*no\\.?']) ||
      phoneMatch?.[0] ||
      '';

    const clientTin =
      extractLabeledField(rawText, ['tin', 'tax\\s*id', 'buyer\\s*tin']) ||
      rawText.match(/\bTIN\s*[:#-]?\s*(\d{3}-\d{3}-\d{3}(?:-\d{3,5})?)/i)?.[1] ||
      '';

    const deliveryAddress =
      extractLabeledField(rawText, [
        'ship\\s*to',
        'deliver\\s*to',
        'delivery\\s*address',
        'shipping\\s*address',
        'warehouse\\s*address',
        'address',
      ]) || '';

    const rawOrderDate = extractLabeledField(rawText, [
      'p\\.?\\s*o\\.?\\s*date',
      'order\\s*date',
      'date\\s*issued',
      'date',
    ]);
    const rawDeliveryDate = extractLabeledField(rawText, [
      'delivery\\s*date',
      'requested\\s*delivery(?:\\s*date)?',
      'required\\s*date',
      'deliver\\s*by',
      'expected\\s*delivery',
    ]);

    const paymentTerms =
      extractLabeledField(rawText, ['payment\\s*terms', 'terms']) ||
      rawText.match(/\b(COD|Cash on Delivery|15 Days Net|30 Days Net|45 Days Net|60 Days Net|Net\s*\d+|Check Upon Delivery|Prepaid[^\n,]*)/i)?.[0] ||
      '30 Days Net';

    const notes =
      extractLabeledField(rawText, ['notes?', 'remarks?', 'special\\s*instructions?']) || '';

    const lineItems = extractPoLineItemsFromFreeText(rawText);

    const statedSubtotalRaw = rawText.match(/(?:sub[-\s]?total|vatable\s*sales)\s*[:=-]?\s*(?:₱|PHP|Php)?\s*([\d,]+\.\d{2})/i)?.[1];
    const statedTaxRaw = rawText.match(/(?:12%\s*vat|vat\s*\(12%\)|output\s*vat|tax\s*amount)\s*[:=-]?\s*(?:₱|PHP|Php)?\s*([\d,]+\.\d{2})/i)?.[1];
    const statedDiscountRaw = rawText.match(/(?:less\s*discount|discount)\s*[:=-]?\s*-?\s*(?:₱|PHP|Php)?\s*([\d,]+\.\d{2})/i)?.[1];
    const statedTotalRaw = rawText.match(/(?:grand\s*total|total\s*amount(?:\s*due)?|net\s*payable|total\s*po\s*amount)\s*[:=-]?\s*(?:₱|PHP|Php)?\s*([\d,]+\.\d{2})/i)?.[1];

    const statedSubtotal = statedSubtotalRaw ? parseCurrencyNumber(statedSubtotalRaw) : undefined;
    const statedTaxAmount = statedTaxRaw ? parseCurrencyNumber(statedTaxRaw) : undefined;
    const statedDiscountAmount = statedDiscountRaw ? parseCurrencyNumber(statedDiscountRaw) : 0;
    const statedTotalAmount = statedTotalRaw ? parseCurrencyNumber(statedTotalRaw) : undefined;

    let vatMode: 'exclusive' | 'inclusive' | 'exempt' = 'exclusive';
    if (/vat[-\s]?inclusive|inclusive\s*of\s*(?:12%\s*)?vat/i.test(rawText)) {
      vatMode = 'inclusive';
    } else if (/vat[-\s]?exempt|zero[-\s]?rated/i.test(rawText)) {
      vatMode = 'exempt';
    } else if (statedTotalAmount && lineItems.length > 0) {
      const rawLineSum = lineItems.reduce((s, it) => s + it.quantity * it.unitPrice, 0);
      if (Math.abs(rawLineSum - statedTotalAmount) < 1 && rawLineSum > 0) {
        vatMode = 'inclusive';
      }
    }

    const totals = computePoTotalsByVatMode(lineItems, statedDiscountAmount, vatMode);
    const branchId = detectBranchFromAddress(`${deliveryAddress} ${rawText}`, defaultBranch);
    const branchCity = BRANCHES[branchId].city;

    const cityMatch =
      deliveryAddress.match(/\b(Davao City|General Santos City|Tagum City|Panabo City|Digos City|Koronadal City|Cebu City|Makati City|Quezon City|Taguig City|Pasig City)\b/i)?.[1] ||
      branchCity;

    const provinceMatch =
      deliveryAddress.match(/\b(Davao del Sur|Davao del Norte|South Cotabato|Metro Manila|Cebu|Sarangani)\b/i)?.[1] ||
      (branchId === 'gensan' ? 'South Cotabato' : 'Davao del Sur');

    poData = {
      poNumber,
      clientCompany,
      clientName,
      clientEmail,
      clientPhone,
      clientTin,
      deliveryAddress,
      city: cityMatch,
      stateOrProvince: provinceMatch,
      postalCode: deliveryAddress.match(/\b(\d{4})\b/)?.[1] || '',
      branchId,
      orderDate: normalizeDateString(rawOrderDate) || new Date().toISOString().slice(0, 10),
      requestedDeliveryDate: normalizeDateString(rawDeliveryDate),
      paymentTerms,
      currency: 'PHP',
      vatMode,
      lineItems,
      statedSubtotal,
      statedTaxAmount,
      statedDiscountAmount,
      statedTotalAmount,
      ...totals,
      notes,
    };

    if (detectedFormat !== 'retail_tabular_po' && (/\|.+\|/.test(rawText) || /PURCHASE ORDER/i.test(rawText))) {
      detectedFormat = 'retail_tabular_po';
    }
  }

  const auditChecks = validateParsedPurchaseOrder(poData);
  const errorCount = auditChecks.filter((c) => c.severity === 'error').length;
  const warningCount = auditChecks.filter((c) => c.severity === 'warning').length;
  const confidenceScore = Math.max(
    45,
    Math.min(98, 96 - errorCount * 16 - warningCount * 5)
  );

  return {
    detectedFormat,
    data: poData,
    confidenceScore,
    auditChecks,
  };
}

/**
 * Validates normalized Purchase Order data (required metadata, line-item math, stated vs computed totals).
 */
export function validateParsedPurchaseOrder(po: ParsedPurchaseOrderData): ParserAuditCheck[] {
  const checks: ParserAuditCheck[] = [];

  if (po.poNumber && po.poNumber.trim().length >= 3) {
    checks.push({
      id: 'po_number',
      label: 'Client PO Reference',
      severity: 'pass',
      detail: `Captured reference ${po.poNumber}`,
    });
  } else {
    checks.push({
      id: 'po_number',
      label: 'Client PO Reference',
      severity: 'warning',
      detail: 'No client PO number detected; verify before encoding.',
    });
  }

  if (po.clientCompany && po.clientCompany.trim().length >= 2) {
    checks.push({
      id: 'client_company',
      label: 'Buyer Organization',
      severity: 'pass',
      detail: `${po.clientCompany} (${po.branchId === 'gensan' ? 'GenSan WH-GES-02' : 'Davao WH-DVO-01'})`,
    });
  } else {
    checks.push({
      id: 'client_company',
      label: 'Buyer Organization',
      severity: 'error',
      detail: 'Missing client company name.',
    });
  }

  if (po.lineItems.length > 0) {
    const missingPrices = po.lineItems.filter((it) => it.unitPrice <= 0).length;
    checks.push({
      id: 'line_items',
      label: 'Line Items Extraction',
      severity: missingPrices > 0 ? 'warning' : 'pass',
      detail:
        missingPrices > 0
          ? `${po.lineItems.length} item(s) parsed, ${missingPrices} missing unit price.`
          : `${po.lineItems.length} SKU line item(s) parsed cleanly.`,
    });
  } else {
    checks.push({
      id: 'line_items',
      label: 'Line Items Extraction',
      severity: 'error',
      detail: 'No order line items detected. Add items manually or use AI Hybrid mode.',
    });
  }

  // Reconcile stated total vs computed total
  if (po.statedTotalAmount !== undefined && po.statedTotalAmount > 0) {
    const diff = Math.round((po.computedTotalAmount - po.statedTotalAmount) * 100) / 100;
    if (Math.abs(diff) <= 1.0) {
      checks.push({
        id: 'total_reconciliation',
        label: 'Arithmetic & 12% VAT Audit',
        severity: 'pass',
        detail: `Computed ₱${po.computedTotalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })} matches stated PO total.`,
      });
    } else {
      checks.push({
        id: 'total_reconciliation',
        label: 'Arithmetic & 12% VAT Audit',
        severity: 'warning',
        detail: `Variance of ₱${Math.abs(diff).toLocaleString('en-PH', { minimumFractionDigits: 2 })} vs stated total ₱${po.statedTotalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}. Check VAT mode (${po.vatMode}).`,
      });
    }
  } else {
    checks.push({
      id: 'total_reconciliation',
      label: '12% VAT Calculation',
      severity: 'pass',
      detail: `Computed subtotal ₱${po.computedSubtotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })} + VAT ₱${po.computedTaxAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })} = ₱${po.computedTotalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}.`,
    });
  }

  return checks;
}

/**
 * Deterministic multi-bank check parser supporting Metrobank, BDO, BPI, Landbank, Security Bank,
 * UnionBank, RCBC, PNB, Chinabank, EastWest, PSBank, AUB, and raw MICR strings.
 */
export function parseBankCheckText(
  rawText: string,
  options: { referenceDateIso?: string } = {}
): {
  detectedFormat: DetectedDocumentFormat;
  data: ParsedBankCheckData;
  confidenceScore: number;
  auditChecks: ParserAuditCheck[];
} {
  const micr = parseMicrLine(rawText);

  const explicitBank = extractLabeledField(rawText, [
    'bank(?:\\s*name)?',
    'issuing\\s*bank',
    'drawee\\s*bank',
  ]);
  const explicitBrstn =
    extractLabeledField(rawText, ['brstn', 'routing(?:\\s*no\\.?)?', 'bank\\s*code']) ||
    rawText.match(/\bBRSTN\s*[:#-]?\s*(\d{5}[-\s]?\d{4})\b/i)?.[1] ||
    micr?.brstnCode ||
    '';

  const resolvedBank = resolveBankFromTextOrBrstn(explicitBank || rawText, explicitBrstn);

  const branch =
    extractLabeledField(rawText, ['branch', 'bank\\s*branch', 'issuing\\s*branch']) ||
    rawText.match(/\b([A-Za-z0-9\s.-]{3,35}\s+Branch)\b/i)?.[1]?.trim() ||
    '';

  const checkNumber =
    extractLabeledField(rawText, [
      'check\\s*(?:no\\.?|number|#)',
      'cheque\\s*(?:no\\.?|number|#)',
      'serial\\s*(?:no\\.?|number)',
    ]) ||
    rawText.match(/\b(?:CHECK|CHEQUE)\s*(?:NO\.?|#)\s*[:=-]?\s*(\d{6,12})\b/i)?.[1] ||
    micr?.checkSerialNumber ||
    '';

  const accountNumber =
    extractLabeledField(rawText, [
      'account\\s*(?:no\\.?|number|#)',
      'acct\\.?\\s*(?:no\\.?|#)',
      'drawer\\s*account',
    ]) ||
    micr?.accountNumber ||
    '';

  const rawDate =
    extractLabeledField(rawText, ['check\\s*date', 'date\\s*of\\s*check', 'date']) ||
    rawText.match(
      /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2},?\s+20\d{2}\b/i
    )?.[0] ||
    rawText.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] ||
    rawText.match(/\b\d{1,2}[/-]\d{1,2}[/-]20\d{2}\b/)?.[0] ||
    '';

  const checkDate = normalizeDateString(rawDate);

  const payee =
    extractLabeledField(rawText, [
      'pay\\s*to\\s*the\\s*order\\s*of',
      'payee',
      'payable\\s*to',
    ]) ||
    rawText.match(/PAY\s+TO\s+THE\s+ORDER\s+OF\s+([^\n₱*]+)/i)?.[1]?.trim() ||
    '';

  const amountStr =
    extractLabeledField(rawText, ['amount(?:\\s*in\\s*figures)?', 'php', 'pesos\\s*amount']) ||
    rawText.match(/(?:₱|PHP|Php|\*\*)\s*([\d,]+\.\d{2})\s*(?:\*\*)?/)?.[1] ||
    '';
  const amount = parseCurrencyNumber(amountStr);

  const amountInWords =
    extractLabeledField(rawText, ['amount\\s*in\\s*words', 'pesos', 'in\\s*words']) ||
    rawText.match(/^[^\n]*\bPesos(?:\s+and\s+\d{1,2}\/100|\s+Only)?[^\n]*$/im)?.[0]?.trim() ||
    (amount > 0 ? numberToWordsPHP(amount) : '');

  const issuerName =
    extractLabeledField(rawText, [
      'issuer(?:\\s*name)?',
      'drawer(?:\\s*name)?',
      'account\\s*name',
      'account\\s*holder',
      'issued\\s*by',
    ]) || '';

  const signatories =
    extractLabeledField(rawText, ['signator(?:y|ies)', 'authorized\\s*signator(?:y|ies)', 'signed\\s*by']) ||
    '';

  const remarks =
    extractLabeledField(rawText, ['memo', 'remarks?', 'reference', 'particulars', 'for']) || '';

  const isCrossed = /a\/c\s*payee|account\s*payee|crossed\s*check|for\s*deposit\s*only/i.test(
    rawText
  );

  let checkType: BankCheckCategory = 'corporate_check';
  if (/manager'?s\s*check|\bmc\b/i.test(rawText)) {
    checkType = 'managers_check';
  } else if (/cashier'?s\s*check|\bcc\b/i.test(rawText)) {
    checkType = 'cashiers_check';
  } else if (/treasury|government|mds\s*check/i.test(rawText)) {
    checkType = 'government_check';
  } else if (/personal\s*check/i.test(rawText)) {
    checkType = 'personal_check';
  }

  const normalized = normalizeBankCheckData(
    {
      bankName: resolvedBank.officialName,
      bankShortCode: resolvedBank.shortCode,
      branch,
      brstnCode: explicitBrstn,
      checkType,
      checkNumber,
      accountNumber,
      checkDate,
      payee,
      amount,
      amountInWords,
      currency: 'PHP',
      issuerName,
      signatories,
      isCrossed,
      micrLine: micr?.rawLine || '',
      micr,
      remarks,
    },
    options.referenceDateIso
  );

  let detectedFormat: DetectedDocumentFormat = 'philippine_commercial_check';
  if (normalized.checkType === 'managers_check' || normalized.checkType === 'cashiers_check') {
    detectedFormat = 'managers_cashiers_check';
  } else if (normalized.clearingCategory === 'post_dated') {
    detectedFormat = 'post_dated_check';
  } else if (micr && !payee) {
    detectedFormat = 'micr_check_record';
  }

  const auditChecks = validateParsedBankCheck(normalized);
  const errorCount = auditChecks.filter((c) => c.severity === 'error').length;
  const warningCount = auditChecks.filter((c) => c.severity === 'warning').length;
  const confidenceScore = Math.max(
    45,
    Math.min(99, 97 - errorCount * 18 - warningCount * 6)
  );

  return {
    detectedFormat,
    data: normalized,
    confidenceScore,
    auditChecks,
  };
}

/**
 * Normalizes bank check data (whether from local deterministic parser or Gemini Vision extraction).
 */
export function normalizeBankCheckData(
  raw: Partial<ParsedBankCheckData>,
  referenceDateIso?: string
): ParsedBankCheckData {
  const micr = raw.micr ?? (raw.micrLine ? parseMicrLine(raw.micrLine) : null);
  const brstnCode = String(raw.brstnCode || micr?.brstnCode || '').trim();
  const bankResolved = resolveBankFromTextOrBrstn(raw.bankName, brstnCode);
  const normalizedDate = normalizeDateString(raw.checkDate);
  const clearingCategory = evaluateCheckClearingCategory(normalizedDate, referenceDateIso);
  const numericAmount = parseCurrencyNumber(raw.amount);
  const words = String(raw.amountInWords || '').trim();
  const wordsParsedAmount = parseWordsToAmountPHP(words);

  return {
    bankName: bankResolved.officialName,
    bankShortCode: raw.bankShortCode || bankResolved.shortCode,
    branch: String(raw.branch || '').trim(),
    brstnCode,
    checkType: raw.checkType || 'corporate_check',
    checkNumber: String(raw.checkNumber || micr?.checkSerialNumber || '').replace(/[^0-9A-Za-z-]/g, ''),
    accountNumber: String(raw.accountNumber || micr?.accountNumber || '').trim(),
    checkDate: normalizedDate || String(raw.checkDate || '').trim(),
    clearingCategory,
    payee: String(raw.payee || '').replace(/^\*+|\*+$/g, '').trim(),
    amount: numericAmount,
    amountInWords: words || (numericAmount > 0 ? numberToWordsPHP(numericAmount) : ''),
    wordsParsedAmount,
    currency: String(raw.currency || 'PHP').toUpperCase(),
    issuerName: String(raw.issuerName || '').trim(),
    signatories: String(raw.signatories || '').trim(),
    isCrossed: Boolean(raw.isCrossed),
    micrLine: String(raw.micrLine || micr?.rawLine || '').trim(),
    micr,
    remarks: String(raw.remarks || '').trim(),
  };
}

/**
 * Runs PCHC banking & fraud validation rules on a parsed bank check:
 * 1. Bank & BRSTN identity check
 * 2. Check serial number presence
 * 3. Words-to-Figures reconciliation
 * 4. Clearing date status (Current / Post-Dated PDC / Stale > 180 days)
 * 5. Payee alignment with Prime Choice Marketing Corporation
 */
export function validateParsedBankCheck(check: ParsedBankCheckData): ParserAuditCheck[] {
  const checks: ParserAuditCheck[] = [];

  if (check.bankName && check.bankName !== 'Unidentified Bank') {
    checks.push({
      id: 'bank_identity',
      label: 'Issuing Bank & BRSTN',
      severity: 'pass',
      detail: check.brstnCode
        ? `${check.bankName} · BRSTN ${check.brstnCode}`
        : check.bankName,
    });
  } else {
    checks.push({
      id: 'bank_identity',
      label: 'Issuing Bank & BRSTN',
      severity: 'warning',
      detail: 'Bank could not be matched to Philippine bank registry.',
    });
  }

  if (check.checkNumber && check.checkNumber.replace(/\D/g, '').length >= 6) {
    checks.push({
      id: 'check_serial',
      label: 'Check Serial Number',
      severity: 'pass',
      detail: `Serial #${check.checkNumber}${check.accountNumber ? ` · Acct ${check.accountNumber}` : ''}`,
    });
  } else {
    checks.push({
      id: 'check_serial',
      label: 'Check Serial Number',
      severity: 'error',
      detail: 'Missing or incomplete check number (expected 6–10 digits).',
    });
  }

  // Words-to-figures reconciliation
  if (check.amount <= 0) {
    checks.push({
      id: 'amount_reconciliation',
      label: 'Words-to-Figures Audit',
      severity: 'error',
      detail: 'Numeric check amount is missing or zero.',
    });
  } else if (check.wordsParsedAmount !== null && check.wordsParsedAmount !== undefined) {
    const diff = Math.abs(check.amount - check.wordsParsedAmount);
    if (diff <= 0.01) {
      checks.push({
        id: 'amount_reconciliation',
        label: 'Words-to-Figures Audit',
        severity: 'pass',
        detail: `Legal words match courtesy figure ₱${check.amount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}.`,
      });
    } else {
      checks.push({
        id: 'amount_reconciliation',
        label: 'Words-to-Figures Audit',
        severity: 'error',
        detail: `DISCREPANCY: Figures show ₱${check.amount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}, but written words parse to ₱${check.wordsParsedAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}. Bank clearing rejects mismatched checks.`,
      });
    }
  } else {
    checks.push({
      id: 'amount_reconciliation',
      label: 'Words-to-Figures Audit',
      severity: 'warning',
      detail: 'Amount in words could not be parsed automatically; verify manually against figures.',
    });
  }

  // Date & clearing status
  if (check.clearingCategory === 'current') {
    checks.push({
      id: 'clearing_window',
      label: 'PCHC Clearing Window',
      severity: 'pass',
      detail: `Dated ${check.checkDate} — eligible for immediate clearing deposit.`,
    });
  } else if (check.clearingCategory === 'post_dated') {
    checks.push({
      id: 'clearing_window',
      label: 'PCHC Clearing Window',
      severity: 'warning',
      detail: `Post-Dated Check (PDC) dated ${check.checkDate} — hold in cashier vault until maturity date.`,
    });
  } else if (check.clearingCategory === 'stale') {
    checks.push({
      id: 'clearing_window',
      label: 'PCHC Clearing Window',
      severity: 'error',
      detail: `STALE CHECK (${check.checkDate} exceeds 180-day PCHC validity). Request replacement check from drawer.`,
    });
  } else {
    checks.push({
      id: 'clearing_window',
      label: 'PCHC Clearing Window',
      severity: 'warning',
      detail: 'Check date missing or invalid format.',
    });
  }

  // Payee verification
  const payeeLower = check.payee.toLowerCase();
  if (payeeLower.includes('prime choice')) {
    checks.push({
      id: 'payee_verification',
      label: 'Payee Alignment',
      severity: 'pass',
      detail: `Payable to ${check.payee}${check.isCrossed ? ' (Crossed · A/C Payee Only)' : ''}.`,
    });
  } else if (!check.payee) {
    checks.push({
      id: 'payee_verification',
      label: 'Payee Alignment',
      severity: 'error',
      detail: 'Payee line is blank.',
    });
  } else {
    checks.push({
      id: 'payee_verification',
      label: 'Payee Alignment',
      severity: 'warning',
      detail: `Payee "${check.payee}" does not match "Prime Choice Marketing Corporation". Verify endorsement.`,
    });
  }

  return checks;
}

/**
 * Re-normalizes and re-audits a ParsedPurchaseOrderData object after user edits or Gemini API output.
 */
export function normalizePurchaseOrderData(
  raw: Partial<ParsedPurchaseOrderData>,
  defaultBranch: BranchId = 'davao_main'
): ParsedPurchaseOrderData {
  const lineItems: OrderLineItem[] = Array.isArray(raw.lineItems)
    ? raw.lineItems.map((it, idx) =>
        buildLineItem(
          idx,
          String(it.itemCode || ''),
          String(it.description || ''),
          Number(it.quantity) || 1,
          String(it.uom || 'pcs'),
          parseCurrencyNumber(it.unitPrice),
          parseCurrencyNumber(it.lineTotal)
        )
      )
    : [];

  const vatMode = raw.vatMode || 'exclusive';
  const discount = parseCurrencyNumber(raw.statedDiscountAmount ?? raw.computedDiscountAmount ?? 0);
  const totals = computePoTotalsByVatMode(lineItems, discount, vatMode);

  const address = String(raw.deliveryAddress || '').trim();
  const city = String(raw.city || '').trim();
  const province = String(raw.stateOrProvince || '').trim();
  const branchId = raw.branchId || detectBranchFromAddress(`${address} ${city} ${province}`, defaultBranch);

  return {
    poNumber: String(raw.poNumber || '').trim(),
    clientCompany: String(raw.clientCompany || '').trim(),
    clientName: String(raw.clientName || '').trim(),
    clientEmail: String(raw.clientEmail || '').trim(),
    clientPhone: String(raw.clientPhone || '').trim(),
    clientTin: String(raw.clientTin || '').trim(),
    deliveryAddress: address,
    city: city || BRANCHES[branchId].city,
    stateOrProvince: province || (branchId === 'gensan' ? 'South Cotabato' : 'Davao del Sur'),
    postalCode: String(raw.postalCode || '').trim(),
    branchId,
    orderDate: normalizeDateString(raw.orderDate) || new Date().toISOString().slice(0, 10),
    requestedDeliveryDate: normalizeDateString(raw.requestedDeliveryDate),
    paymentTerms: String(raw.paymentTerms || '30 Days Net').trim(),
    currency: String(raw.currency || 'PHP').toUpperCase(),
    vatMode,
    lineItems,
    statedSubtotal:
      raw.statedSubtotal !== undefined ? parseCurrencyNumber(raw.statedSubtotal) : undefined,
    statedTaxAmount:
      raw.statedTaxAmount !== undefined ? parseCurrencyNumber(raw.statedTaxAmount) : undefined,
    statedDiscountAmount: discount,
    statedTotalAmount:
      raw.statedTotalAmount !== undefined ? parseCurrencyNumber(raw.statedTotalAmount) : undefined,
    ...totals,
    notes: String(raw.notes || '').trim(),
  };
}

/**
 * Runs deterministic local parsing for text-based documents (POs and Bank Checks).
 */
export function runLocalDocumentParser(input: {
  rawText: string;
  fileName?: string;
  mimeType?: string;
  forcedType?: ParsableDocumentType;
  defaultBranch?: BranchId;
  referenceDateIso?: string;
}): DocumentParseResult {
  const fileName = input.fileName || 'pasted-document.txt';
  const mimeType = input.mimeType || 'text/plain';
  const classification = classifyDocumentType({
    rawText: input.rawText,
    fileName,
    mimeType,
  });

  const documentType = input.forcedType || classification.documentType;
  const parsedAt = new Date().toISOString();
  const id = `parse_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (documentType === 'bank_check') {
    const checkOut = parseBankCheckText(input.rawText, {
      referenceDateIso: input.referenceDateIso,
    });
    return {
      id,
      documentType: 'bank_check',
      detectedFormat: checkOut.detectedFormat,
      formatLabel: FORMAT_LABELS[checkOut.detectedFormat],
      engineUsed: 'deterministic_local',
      confidenceScore: checkOut.confidenceScore,
      sourceFileName: fileName,
      sourceMimeType: mimeType,
      rawTextExcerpt: input.rawText.slice(0, 500),
      parsedAt,
      summary: `${checkOut.data.bankName} Check #${checkOut.data.checkNumber || 'Unknown'} · ₱${checkOut.data.amount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
      auditChecks: checkOut.auditChecks,
      bankCheck: checkOut.data,
    };
  }

  const poOut = parsePurchaseOrderText(input.rawText, {
    fileName,
    defaultBranch: input.defaultBranch,
  });

  return {
    id,
    documentType: 'purchase_order',
    detectedFormat: poOut.detectedFormat,
    formatLabel: FORMAT_LABELS[poOut.detectedFormat],
    engineUsed: 'deterministic_local',
    confidenceScore: poOut.confidenceScore,
    sourceFileName: fileName,
    sourceMimeType: mimeType,
    rawTextExcerpt: input.rawText.slice(0, 500),
    parsedAt,
    summary: `${poOut.data.clientCompany || 'Client PO'} (${poOut.data.poNumber || 'No PO#'}) · ${poOut.data.lineItems.length} item(s) · ₱${poOut.data.computedTotalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
    auditChecks: poOut.auditChecks,
    purchaseOrder: poOut.data,
  };
}

/**
 * Converts a verified ParsedPurchaseOrderData into a Firestore-ready SalesOrder record.
 */
export function convertParsedPoToSalesOrder(
  po: ParsedPurchaseOrderData,
  existingOrderCount: number,
  sourceFileName?: string
): SalesOrder {
  const nowIso = new Date().toISOString();
  const branch = BRANCHES[po.branchId] || BRANCHES.davao_main;
  const orderNumber = generateOrderNumber(existingOrderCount);
  const withholdingTaxRate = 0.01;
  const withholdingTaxAmount =
    Math.round(po.computedSubtotal * withholdingTaxRate * 100) / 100;
  const netReceivableAmount =
    Math.round((po.computedTotalAmount - withholdingTaxAmount) * 100) / 100;

  return {
    id: `so_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    orderNumber,
    clientPoNumber: po.poNumber || undefined,
    clientName: po.clientName || po.clientCompany || 'Purchasing Officer',
    clientCompany: po.clientCompany || 'Commercial Account',
    clientEmail: po.clientEmail || '',
    clientPhone: po.clientPhone || '',
    deliveryAddress: po.deliveryAddress || branch.streetAddress,
    city: po.city || branch.city,
    stateOrProvince: po.stateOrProvince || (po.branchId === 'gensan' ? 'South Cotabato' : 'Davao del Sur'),
    postalCode: po.postalCode || '',
    orderDate: po.orderDate || nowIso.slice(0, 10),
    requestedDeliveryDate: po.requestedDeliveryDate || undefined,
    paymentTerms: po.paymentTerms || '30 Days Net',
    status: 'encoded',
    lineItems: po.lineItems,
    subtotal: po.computedSubtotal,
    vatRate: po.vatMode === 'exempt' ? 0 : 0.12,
    taxAmount: po.computedTaxAmount,
    discountAmount: po.computedDiscountAmount,
    totalAmount: po.computedTotalAmount,
    branchId: po.branchId,
    warehouseCode: branch.warehouseCode,
    withholdingTaxRate,
    withholdingTaxAmount,
    netReceivableAmount,
    bir2307Status: 'pending_certificate',
    amountCentavos: Math.round(po.computedTotalAmount * 100),
    notes: [
      po.notes,
      po.clientTin ? `TIN: ${po.clientTin}` : '',
      sourceFileName ? `Parsed via Document Engine from ${sourceFileName}` : '',
    ]
      .filter(Boolean)
      .join(' | '),
    encodedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Converts a verified ParsedBankCheckData into a Firestore-ready BankCheckRecord payload.
 */
export function convertParsedCheckToBankCheck(
  check: ParsedBankCheckData,
  branchId: BranchId,
  sourceMeta?: {
    fileName: string;
    fileType: string;
    previewDataUrl?: string;
  },
  confidenceScore?: number
): Omit<BankCheckRecord, 'id' | 'createdAt' | 'updatedAt'> {
  const extraRemarks = [
    check.remarks,
    check.brstnCode ? `BRSTN: ${check.brstnCode}` : '',
    check.isCrossed ? 'Crossed (A/C Payee Only)' : '',
    check.clearingCategory === 'post_dated' ? 'Post-Dated Check (PDC)' : '',
    check.clearingCategory === 'stale' ? 'WARNING: Stale Check (>180 days)' : '',
    check.signatories ? `Signatories: ${check.signatories}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  return {
    bankName: check.bankName || 'Metropolitan Bank and Trust Company (Metrobank)',
    branch: check.branch || 'Head Office Branch',
    checkNumber: check.checkNumber || `CHK-${Date.now().toString().slice(-6)}`,
    accountNumber: check.accountNumber || '',
    checkDate: check.checkDate || new Date().toISOString().slice(0, 10),
    payee: check.payee || 'Prime Choice Marketing Corporation',
    amount: check.amount,
    amountInWords: check.amountInWords || numberToWordsPHP(check.amount),
    issuerName: check.issuerName || 'Commercial Drawer',
    status: 'undeposited',
    branchId,
    custodyStatus: 'cashier_vault',
    remarks: extraRemarks,
    confidenceScore: confidenceScore ?? 95,
    sourceDocument: sourceMeta
      ? {
          fileName: sourceMeta.fileName,
          fileType: sourceMeta.fileType,
          previewDataUrl: sourceMeta.previewDataUrl,
          scannedAt: new Date().toISOString(),
        }
      : undefined,
  };
}
