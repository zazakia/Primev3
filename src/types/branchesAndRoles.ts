/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type BranchId = 'davao_main' | 'gensan';

export interface BranchInfo {
  id: BranchId;
  code: string;
  name: string;
  city: string;
  region: string;
  streetAddress: string;
  phone: string;
  warehouseCode: string;
  warehouseName: string;
  defaultBank: string;
  defaultBankAccount: string;
  managerName: string;
  isHeadOffice: boolean;
}

export const BRANCHES: Record<BranchId, BranchInfo> = {
  davao_main: {
    id: 'davao_main',
    code: 'DVO',
    name: 'Davao Main Head Office',
    city: 'Davao City',
    region: 'Davao del Sur',
    streetAddress: 'Prime Choice Bldg., J.P. Laurel Avenue, Bajada',
    phone: '+63 82 221 8900',
    warehouseCode: 'WH-DVO-01',
    warehouseName: 'Davao Central Logistics Hub',
    defaultBank: 'Metropolitan Bank & Trust Co.',
    defaultBankAccount: '007-3-00482-1',
    managerName: 'Roberto M. Tan',
    isHeadOffice: true,
  },
  gensan: {
    id: 'gensan',
    code: 'GES',
    name: 'General Santos City Branch',
    city: 'General Santos City',
    region: 'South Cotabato',
    streetAddress: 'Unit 4-B, National Highway cor. Santiago Blvd.',
    phone: '+63 83 552 4430',
    warehouseCode: 'WH-GES-02',
    warehouseName: 'Soccsksargen Regional Depot',
    defaultBank: 'Metropolitan Bank & Trust Co.',
    defaultBankAccount: '007-3-00918-4',
    managerName: 'Ma. Teresa Alcantara',
    isHeadOffice: false,
  },
};

export type UserRole =
  | 'executive'
  | 'manager'
  | 'encoder'
  | 'cashier'
  | 'accountant'
  | 'agent'
  | 'admin';

export interface RoleDefinition {
  id: UserRole;
  label: string;
  shortDesc: string;
  portalTitle: string;
  canApproveOrders: boolean;
  canApprovePayments: boolean;
  canKeyLegacyBot: boolean;
  canScanChecks: boolean;
  canEncodeOrders: boolean;
  canViewExecutiveReports: boolean;
  canManageSettings: boolean;
  canManageAgentAssignments: boolean;
  canCollectPayments: boolean;
  canVerifyRemittances: boolean;
  separationDutyNote: string;
  colorClass: string;
}

export const USER_ROLES: Record<UserRole, RoleDefinition> = {
  executive: {
    id: 'executive',
    label: 'Owner / CEO',
    shortDesc: 'Executive Oversight & High-Value Approvals',
    portalTitle: 'Executive Command Portal',
    canApproveOrders: true,
    canApprovePayments: true,
    canKeyLegacyBot: false,
    canScanChecks: false,
    canEncodeOrders: false,
    canViewExecutiveReports: true,
    canManageSettings: true,
    canManageAgentAssignments: true,
    canCollectPayments: false,
    canVerifyRemittances: true,
    separationDutyNote: 'Executive financial oversight; high-threshold (₱100k+) four-eyes approvals.',
    colorClass: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  manager: {
    id: 'manager',
    label: 'Operations Manager',
    shortDesc: 'Order Approvals, Agent Assignments & Credit Releases',
    portalTitle: 'Operations & Approvals Portal',
    canApproveOrders: true,
    canApprovePayments: true,
    canKeyLegacyBot: true,
    canScanChecks: true,
    canEncodeOrders: false,
    canViewExecutiveReports: true,
    canManageSettings: false,
    canManageAgentAssignments: true,
    canCollectPayments: true,
    canVerifyRemittances: true,
    separationDutyNote: 'Assigns agents to accounts, releases credit holds, and verifies remittances; cannot self-approve.',
    colorClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  encoder: {
    id: 'encoder',
    label: 'Order Encoder',
    shortDesc: 'AI Extraction Review, Line-Item Keying & Drafts',
    portalTitle: 'Order Review & Intake Queue',
    canApproveOrders: false,
    canApprovePayments: false,
    canKeyLegacyBot: true,
    canScanChecks: false,
    canEncodeOrders: true,
    canViewExecutiveReports: false,
    canManageSettings: false,
    canManageAgentAssignments: false,
    canCollectPayments: false,
    canVerifyRemittances: false,
    separationDutyNote: 'Builds drafts from email/CSV; strictly prohibited from approving own orders.',
    colorClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  cashier: {
    id: 'cashier',
    label: 'Cashier Desk',
    shortDesc: 'Check Scans, Remittance Receiving & Deposit Batches',
    portalTitle: 'Cashier Collections & Deposit Desk',
    canApproveOrders: false,
    canApprovePayments: false,
    canKeyLegacyBot: false,
    canScanChecks: true,
    canEncodeOrders: false,
    canViewExecutiveReports: false,
    canManageSettings: false,
    canManageAgentAssignments: false,
    canCollectPayments: true,
    canVerifyRemittances: true,
    separationDutyNote: 'Receives & verifies agent remittances and bank deposits; cannot self-clear AR ledger.',
    colorClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  accountant: {
    id: 'accountant',
    label: 'AR Accountant',
    shortDesc: 'Payment-to-Invoice Matching, Remittance Posting & BIR 2307',
    portalTitle: 'Accounts Receivable & Settlement Workspace',
    canApproveOrders: false,
    canApprovePayments: true,
    canKeyLegacyBot: false,
    canScanChecks: false,
    canEncodeOrders: false,
    canViewExecutiveReports: true,
    canManageSettings: false,
    canManageAgentAssignments: false,
    canCollectPayments: false,
    canVerifyRemittances: true,
    separationDutyNote: 'Clears customer AR upon remittance verification; reconciles BIR 2307 withholding certificates.',
    colorClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  agent: {
    id: 'agent',
    label: 'Sales Agent (Field)',
    shortDesc: 'Assigned Customers, AR Follow-Up, Collections & Remittance',
    portalTitle: 'Field Sales & Collections Portal',
    canApproveOrders: false,
    canApprovePayments: false,
    canKeyLegacyBot: false,
    canScanChecks: true,
    canEncodeOrders: true,
    canViewExecutiveReports: false,
    canManageSettings: false,
    canManageAgentAssignments: false,
    canCollectPayments: true,
    canVerifyRemittances: false,
    separationDutyNote: 'Manages assigned customer profiles and logs field collections; cannot self-verify remittances.',
    colorClass: 'bg-teal-50 text-teal-700 border-teal-200',
  },
  admin: {
    id: 'admin',
    label: 'System Admin',
    shortDesc: 'User Roles, Registrations, Master Data & Governance',
    portalTitle: 'System Administration Console',
    canApproveOrders: true,
    canApprovePayments: true,
    canKeyLegacyBot: true,
    canScanChecks: true,
    canEncodeOrders: true,
    canViewExecutiveReports: true,
    canManageSettings: true,
    canManageAgentAssignments: true,
    canCollectPayments: true,
    canVerifyRemittances: true,
    separationDutyNote: 'Full system governance, user role approvals, and audit log inspector.',
    colorClass: 'bg-slate-100 text-slate-800 border-slate-300',
  },
};
