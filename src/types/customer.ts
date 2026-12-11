export interface CustomerContractPrice {
  sku: string;
  description?: string;
  uom: string;
  contractPrice: number;
}

export interface CustomerRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  streetAddress: string;
  city: string;
  stateOrProvince: string;
  postalCode: string;
  idType: string;
  idNumber: string;
  dateOfBirth?: string;
  notes?: string;
  /** Optional customer credit limit in PHP for automated pre-approval credit-hold controls. */
  creditLimit?: number;
  /** Optional allowlisted buyer email domains (e.g. ["smretail.com"]) for sender fraud verification. */
  authorizedDomains?: string[];
  /** Optional contract unit price list by SKU for automated price-off-contract checks. */
  contractPrices?: CustomerContractPrice[];
  /** Assigned field sales / collection agent UID (links to workspace member). */
  assignedAgentUid?: string;
  /** Display name of assigned sales / collection agent. */
  assignedAgentName?: string;
  /** Territory / route area covered for this account (e.g., Davao North / Bajada). */
  assignedTerritory?: string;
  /** Primary servicing branch for this customer account. */
  assignedBranchId?: 'davao_main' | 'gensan';
  /** Scheduled collection follow-up cadence. */
  collectionFrequency?: 'weekly' | 'biweekly' | 'monthly' | 'per_invoice';
  /** ISO timestamp when the account was assigned to the current agent. */
  assignedAt?: string;
  confidenceScore?: number;
  documentSummary?: string;
  createdAt: string;
  updatedAt: string;
  sourceDocument?: {
    fileName: string;
    fileType: string;
    fileSize?: number;
    previewDataUrl?: string;
    scannedAt: string;
  };
}

export interface ExtractedCustomerData {
  fullName: string;
  email: string;
  phone: string;
  streetAddress: string;
  city: string;
  stateOrProvince: string;
  postalCode: string;
  idType: string;
  idNumber: string;
  dateOfBirth: string;
  notes: string;
  confidenceScore?: number;
  summary?: string;
}

export type ScanStep = 'select_source' | 'scanning' | 'verify_split';

export type FilterStatus = 'all' | 'verified_id' | 'recent_7_days';
