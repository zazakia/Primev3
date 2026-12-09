export interface BankCheckRecord {
  id: string;
  bankName: string;
  branch: string;
  checkNumber: string;
  accountNumber: string;
  checkDate: string;
  payee: string;
  amount: number;
  amountInWords: string;
  issuerName: string;
  status: 'undeposited' | 'deposited' | 'cleared' | 'bounced';
  depositSlipId?: string;
  depositDate?: string;
  branchId?: 'davao_main' | 'gensan';
  custodyStatus?: 'agent_collected' | 'cashier_vault' | 'bank_transit' | 'deposited';
  collectedByAgentName?: string;
  matchedWithOrder?: boolean;
  matchedSalesOrderId?: string;
  remarks?: string;
  confidenceScore?: number;
  sourceDocument?: {
    fileName: string;
    fileType: string;
    fileSize?: number;
    previewDataUrl?: string;
    scannedAt: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ExtractedCheckData {
  bankName: string;
  branch: string;
  checkNumber: string;
  accountNumber: string;
  checkDate: string;
  payee: string;
  amount: number;
  amountInWords: string;
  issuerName: string;
  remarks: string;
  confidenceScore?: number;
  summary?: string;
}

export interface DepositSlipRecord {
  id: string;
  slipNumber: string;
  bankName: string; // e.g. "Metropolitan Bank and Trust Company (Metrobank)"
  targetBranch: string;
  accountName: string;
  accountNumber: string;
  accountType: 'Current Account' | 'Savings Account';
  depositDate: string;
  currency: 'PHP';
  checks: Array<{
    checkId: string;
    checkNumber: string;
    bankName: string;
    branch: string;
    issuerName: string;
    amount: number;
  }>;
  totalChecksAmount: number;
  totalAmountInWords: string;
  checkCount: number;
  depositorName: string;
  depositorPhone: string;
  status: 'draft' | 'submitted' | 'cleared';
  createdAt: string;
}
