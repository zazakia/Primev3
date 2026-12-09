/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { InventoryItem } from '../types/inventory';

export type BarcodeMatchKind = 'exact_barcode' | 'exact_sku' | 'normalized_sku' | 'partial' | 'none';

export interface BarcodeLookupResult {
  normalizedCode: string;
  detectedFormatHint: 'EAN-13' | 'EAN-8' | 'UPC-A' | 'SKU / Code-128';
  isValidCheckDigit?: boolean;
  matchKind: BarcodeMatchKind;
  exactItem: InventoryItem | null;
  suggestions: InventoryItem[];
}

/**
 * Strips invisible scanner control characters (CR/LF/TAB) and surrounding whitespace.
 */
export function normalizeBarcodeValue(raw: string): string {
  return String(raw || '')
    .replace(/[\r\n\t\x00-\x1F\x7F]+/g, '')
    .trim();
}

/**
 * Canonical alphanumeric-only uppercase key for flexible SKU comparisons
 * (e.g., "PCMCWHEY5LB" matches "PCMC-WHEY-5LB").
 */
export function compactCodeKey(value: string): string {
  return normalizeBarcodeValue(value)
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
}

/**
 * Validates standard GS1 EAN-13 / EAN-8 / UPC-A modulo-10 check digit.
 */
export function verifyGs1CheckDigit(digits: string): boolean {
  if (!/^\d{8}$|^\d{12}$|^\d{13}$/.test(digits)) return false;
  const nums = digits.split('').map((d) => Number(d));
  const checkDigit = nums[nums.length - 1];
  const body = nums.slice(0, -1);

  let sum = 0;
  // Walk right-to-left from body end: alternating weights 3, 1, 3, 1...
  for (let i = body.length - 1, posFromRight = 0; i >= 0; i--, posFromRight++) {
    sum += body[i] * (posFromRight % 2 === 0 ? 3 : 1);
  }
  const expected = (10 - (sum % 10)) % 10;
  return checkDigit === expected;
}

/**
 * Infers barcode symbology hint for display badges.
 */
export function detectBarcodeFormatHint(
  code: string
): 'EAN-13' | 'EAN-8' | 'UPC-A' | 'SKU / Code-128' {
  if (/^\d{13}$/.test(code)) return 'EAN-13';
  if (/^\d{12}$/.test(code)) return 'UPC-A';
  if (/^\d{8}$/.test(code)) return 'EAN-8';
  return 'SKU / Code-128';
}

/**
 * Checks whether two numeric retail barcodes are equivalent,
 * including UPC-A (12 digits) <-> EAN-13 ("0" + 12 digits) equivalence.
 */
export function areBarcodesEquivalent(scanned: string, stored: string): boolean {
  const a = normalizeBarcodeValue(scanned).replace(/\s+/g, '');
  const b = normalizeBarcodeValue(stored).replace(/\s+/g, '');
  if (!a || !b) return false;
  if (a.toUpperCase() === b.toUpperCase()) return true;

  if (/^\d{12}$/.test(a) && /^\d{13}$/.test(b) && `0${a}` === b) return true;
  if (/^\d{13}$/.test(a) && /^\d{12}$/.test(b) && a === `0${b}`) return true;
  return false;
}

/**
 * Performs deterministic SKU / EAN barcode lookup across the inventory catalog.
 * Priority:
 * 1. Exact barcode match (including UPC-A <-> EAN-13 leading-zero equivalence)
 * 2. Exact case-insensitive SKU match
 * 3. Compact alphanumeric SKU match (ignoring hyphens/spaces)
 * 4. Partial suggestions on barcode, SKU, or product name
 */
export function lookupInventoryByCode(
  rawCode: string,
  items: InventoryItem[]
): BarcodeLookupResult {
  const normalizedCode = normalizeBarcodeValue(rawCode);
  const detectedFormatHint = detectBarcodeFormatHint(normalizedCode);
  const isValidCheckDigit =
    detectedFormatHint === 'SKU / Code-128'
      ? undefined
      : verifyGs1CheckDigit(normalizedCode);

  if (!normalizedCode) {
    return {
      normalizedCode: '',
      detectedFormatHint,
      isValidCheckDigit,
      matchKind: 'none',
      exactItem: null,
      suggestions: [],
    };
  }

  // 1. Exact EAN / UPC / Barcode match
  const byBarcode = items.find(
    (item) => item.barcode && areBarcodesEquivalent(normalizedCode, item.barcode)
  );
  if (byBarcode) {
    return {
      normalizedCode,
      detectedFormatHint,
      isValidCheckDigit,
      matchKind: 'exact_barcode',
      exactItem: byBarcode,
      suggestions: [],
    };
  }

  const upperCode = normalizedCode.toUpperCase();

  // 2. Exact SKU match
  const byExactSku = items.find((item) => item.sku.trim().toUpperCase() === upperCode);
  if (byExactSku) {
    return {
      normalizedCode,
      detectedFormatHint,
      isValidCheckDigit,
      matchKind: 'exact_sku',
      exactItem: byExactSku,
      suggestions: [],
    };
  }

  // 3. Compact SKU match (e.g., barcode without dashes)
  const compact = compactCodeKey(normalizedCode);
  if (compact.length >= 4) {
    const byCompactSku = items.find((item) => compactCodeKey(item.sku) === compact);
    if (byCompactSku) {
      return {
        normalizedCode,
        detectedFormatHint,
        isValidCheckDigit,
        matchKind: 'normalized_sku',
        exactItem: byCompactSku,
        suggestions: [],
      };
    }
  }

  // 4. Partial suggestions
  const q = normalizedCode.toLowerCase();
  const suggestions = items
    .filter(
      (item) =>
        item.sku.toLowerCase().includes(q) ||
        (item.barcode && item.barcode.toLowerCase().includes(q)) ||
        item.name.toLowerCase().includes(q) ||
        (compact.length >= 3 && compactCodeKey(item.sku).includes(compact))
    )
    .slice(0, 6);

  return {
    normalizedCode,
    detectedFormatHint,
    isValidCheckDigit,
    matchKind: suggestions.length > 0 ? 'partial' : 'none',
    exactItem: null,
    suggestions,
  };
}
