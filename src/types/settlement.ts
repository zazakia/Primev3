/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BranchId } from './branchesAndRoles';

export type PaymentMatchType =
  | 'exact_single'
  | 'withholding_2307'
  | 'multi_invoice'
  | 'historical_pattern'
  | 'partial_payment'
  | 'short_pay_dispute';

export type PaymentProposalStatus =
  | 'proposed'
  | 'approved'
  | 'posted'
  | 'reversed'
  | 'rejected';

export interface ProposedInvoiceAllocation {
  orderId: string;
  orderNumber: string;
  clientPoNumber?: string;
  invoiceDate: string;
  grossAmount: number;
  withholdingTaxAmount: number; // e.g. 1% BIR 2307
  appliedCashAmount: number;
  remainingOrderBalance: number;
}

export interface PaymentMatchProposal {
  id: string;
  paymentReference: string; // e.g. "Check #0004928104" or "Cash Slip #CR-2026-0042"
  paymentMethod: 'check' | 'cash' | 'bank_transfer';
  checkId?: string;
  checkNumber?: string;
  payerName: string;
  payerCompany: string;
  paymentAmount: number; // Received cash/check amount in PHP
  branchId: BranchId;
  bankName?: string;
  
  // Proposed allocations to open sales orders / invoices
  allocations: ProposedInvoiceAllocation[];
  totalAppliedAmount: number;
  unappliedAmount: number;

  // Matching rationale
  matchType: PaymentMatchType;
  matchConfidence: number; // 0 to 100
  matchReason: string;

  // BIR Form 2307 Withholding Tax Tracking
  totalWithholdingTax: number;
  bir2307Status: 'certificate_received' | 'pending_certificate' | 'exempt';
  bir2307CertificateNumber?: string;
  bir2307ReceivedDate?: string;

  // Approval matrix & Separation of Duties
  requiresFourEyesApproval: boolean; // Mandatory for >= ₱100,000
  status: PaymentProposalStatus;
  encodedBy: string; // Role: Cashier or Encoder
  encodedAt: string;
  firstApprover?: string; // Role: AR Accountant
  firstApprovedAt?: string;
  secondApprover?: string; // Role: Operations Manager or Owner (for >= ₱100k)
  secondApprovedAt?: string;
  reversalReason?: string;
  reversedAt?: string;
  notes?: string;
}

export interface CustomerLedgerEntry {
  id: string;
  customerId?: string;
  customerName: string;
  companyName: string;
  branchId: BranchId;
  date: string;
  referenceNumber: string; // e.g. "SO-PCMC-2026-0101", "PMT-CHK-0004928104", "REV-0002"
  entryType: 'invoice' | 'payment_check' | 'payment_cash' | 'withholding_2307' | 'reversal' | 'credit_memo';
  debit: number; // Increases AR (Invoices)
  credit: number; // Decreases AR (Payments, 2307 Tax Credit)
  balance: number;
  description: string;
  isReversed?: boolean;
}
