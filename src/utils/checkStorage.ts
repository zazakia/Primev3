import { BankCheckRecord, DepositSlipRecord } from '../types/check';

const CHECKS_STORAGE_KEY = 'docuencode_bank_checks_v1';
const DEPOSIT_SLIPS_STORAGE_KEY = 'docuencode_deposit_slips_v1';

export function getStoredChecks(): BankCheckRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CHECKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to read bank checks from storage:', e);
    return [];
  }
}

export function saveStoredChecks(checks: BankCheckRecord[]): void {
  try {
    localStorage.setItem(CHECKS_STORAGE_KEY, JSON.stringify(checks));
  } catch (e) {
    console.error('Failed to save bank checks to storage:', e);
  }
}

export function addStoredCheck(
  data: Omit<BankCheckRecord, 'id' | 'createdAt' | 'updatedAt'>
): BankCheckRecord {
  const checks = getStoredChecks();
  const newRecord: BankCheckRecord = {
    ...data,
    id: 'chk_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now().toString(36),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const updated = [newRecord, ...checks];
  saveStoredChecks(updated);
  return newRecord;
}

export function updateStoredCheck(
  id: string,
  updates: Partial<BankCheckRecord>
): BankCheckRecord | null {
  const checks = getStoredChecks();
  let updatedRecord: BankCheckRecord | null = null;
  const nextList = checks.map((c) => {
    if (c.id === id) {
      updatedRecord = {
        ...c,
        ...updates,
        updatedAt: new Date().toISOString(),
      };
      return updatedRecord;
    }
    return c;
  });

  if (updatedRecord) {
    saveStoredChecks(nextList);
  }
  return updatedRecord;
}

export function deleteStoredCheck(id: string): void {
  const checks = getStoredChecks();
  const nextList = checks.filter((c) => c.id !== id);
  saveStoredChecks(nextList);
}

export function markChecksAsDeposited(
  checkIds: string[],
  depositSlipId: string,
  depositDate: string
): void {
  const checks = getStoredChecks();
  const nextList = checks.map((c) => {
    if (checkIds.includes(c.id)) {
      return {
        ...c,
        status: 'deposited' as const,
        depositSlipId,
        depositDate,
        updatedAt: new Date().toISOString(),
      };
    }
    return c;
  });
  saveStoredChecks(nextList);
}

export function getStoredDepositSlips(): DepositSlipRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DEPOSIT_SLIPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to read deposit slips from storage:', e);
    return [];
  }
}

export function saveStoredDepositSlip(slip: DepositSlipRecord): void {
  try {
    const existing = getStoredDepositSlips();
    const updated = [slip, ...existing.filter((s) => s.id !== slip.id)];
    localStorage.setItem(DEPOSIT_SLIPS_STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('Failed to save deposit slip to storage:', e);
  }
}

export function getDepositSlipById(id: string): DepositSlipRecord | null {
  const slips = getStoredDepositSlips();
  return slips.find((s) => s.id === id || s.slipNumber === id) || null;
}


/**
 * Utility to convert numbers into English words for Philippine Peso amounts
 */
export function numberToWordsPHP(amount: number): string {
  if (isNaN(amount) || amount === 0) return 'Zero Pesos Only';

  const units = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
  const teens = ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const scales = ['', 'Thousand', 'Million', 'Billion'];

  function convertGroup(n: number): string {
    let result = '';
    const h = Math.floor(n / 100);
    const r = n % 100;

    if (h > 0) {
      result += units[h] + ' Hundred';
      if (r > 0) result += ' ';
    }

    if (r > 0) {
      if (r < 10) {
        result += units[r];
      } else if (r < 20) {
        result += teens[r - 10];
      } else {
        const t = Math.floor(r / 10);
        const u = r % 10;
        result += tens[t];
        if (u > 0) result += '-' + units[u];
      }
    }

    return result;
  }

  const integerPart = Math.floor(amount);
  const cents = Math.round((amount - integerPart) * 100);

  let num = integerPart;
  const chunks: number[] = [];
  while (num > 0) {
    chunks.push(num % 1000);
    num = Math.floor(num / 1000);
  }

  const wordsParts: string[] = [];
  for (let i = chunks.length - 1; i >= 0; i--) {
    const chunk = chunks[i];
    if (chunk > 0) {
      const chunkWords = convertGroup(chunk);
      if (scales[i]) {
        wordsParts.push(chunkWords + ' ' + scales[i]);
      } else {
        wordsParts.push(chunkWords);
      }
    }
  }

  let finalWords = wordsParts.join(' ') + ' Pesos';
  if (cents > 0) {
    finalWords += ` and ${cents}/100`;
  } else {
    finalWords += ' Only';
  }

  return finalWords;
}
