/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  Users,
  Wallet,
  ArrowUpRight,
  Search,
  Printer,
  Download,
  CheckCircle2,
  AlertTriangle,
  Eye,
  UserCheck,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Flag,
  FileSpreadsheet,
  Lock,
  Building2,
} from 'lucide-react';
import { CustomerRecord } from '../types/customer';
import {
  AgentCollectionRecord,
  AgentPortfolioSummary,
  AgentRemittanceBatch,
  COLLECTION_FREQUENCY_LABELS,
  CustomerArAgingSummary,
  HANDOVER_METHOD_LABELS,
  PAYMENT_METHOD_LABELS,
} from '../types/agentPortal';
import { BRANCHES, BranchId, USER_ROLES, UserRole } from '../types/branchesAndRoles';
import { WorkspaceMemberRecord } from '../services/firestoreErpService';
import {
  canVerifyRemittance,
  computeAgentPortfolioSummaries,
  exportAgentCollectionsCsv,
} from '../utils/agentPortalEngine';

export type AgentPortalSubTab = 'portfolio' | 'assignments' | 'collections' | 'remittances';

interface AgentPortalViewProps {
  customers: CustomerRecord[];
  customerArSummaries: CustomerArAgingSummary[];
  customerArMap: Record<string, CustomerArAgingSummary>;
  agentCollections: AgentCollectionRecord[];
  agentRemittances: AgentRemittanceBatch[];
  workspaceMembers: WorkspaceMemberRecord[];
  currentUserUid: string;
  currentUserName: string;
  currentUserRole: UserRole;
  isBootstrapAdmin: boolean;
  activeBranchId: BranchId;
  initialSubTab?: AgentPortalSubTab;
  initialAgentFilterUid?: string;
  onSelectCustomer: (customer: CustomerRecord) => void;
  onPrintCustomerSoa: (customer: CustomerRecord) => void;
  onOpenRecordCollection: (customerId?: string) => void;
  onOpenSubmitRemittance: (agentUid?: string) => void;
  onBulkAssignCustomers: (params: {
    customerIds: string[];
    agentUid: string;
    agentName: string;
    territory: string;
    branchId?: BranchId;
    collectionFrequency?: 'weekly' | 'biweekly' | 'monthly' | 'per_invoice';
  }) => Promise<void> | void;
  onQuickAssignAgent: (customer: CustomerRecord, agentUid: string) => Promise<void> | void;
  onVerifyRemittance: (params: {
    remittance: AgentRemittanceBatch;
    cashierReceiptNumber: string;
  }) => Promise<void> | void;
  onFlagRemittanceDiscrepancy: (params: {
    remittance: AgentRemittanceBatch;
    discrepancyAmount: number;
    discrepancyNotes: string;
  }) => Promise<void> | void;
  onPrintCollectionReport: (params: {
    title: string;
    agentName: string;
    dateRangeLabel: string;
    collections: AgentCollectionRecord[];
  }) => void;
  onPrintRemittanceSlip: (
    remittance: AgentRemittanceBatch,
    batchCollections: AgentCollectionRecord[]
  ) => void;
}

const formatPhp = (amount: number): string =>
  `₱${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const COLLECTION_STATUS_BADGE: Record<
  AgentCollectionRecord['status'],
  { label: string; cls: string }
> = {
  collected: { label: 'Unremitted', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  remitted: { label: 'Pending Cashier', cls: 'bg-blue-50 text-blue-800 border-blue-200' },
  verified_posted: {
    label: 'Verified & Posted',
    cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  disputed: { label: 'Discrepancy', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  voided: { label: 'Voided', cls: 'bg-slate-100 text-slate-500 border-slate-200' },
};

const REMITTANCE_STATUS_BADGE: Record<
  AgentRemittanceBatch['status'],
  { label: string; cls: string }
> = {
  submitted: { label: 'Awaiting Verification', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  verified_received: {
    label: 'Verified & Posted to GL',
    cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  discrepancy_flagged: {
    label: 'Discrepancy Flagged',
    cls: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  cancelled: { label: 'Cancelled', cls: 'bg-slate-100 text-slate-500 border-slate-200' },
};

export const AgentPortalView: React.FC<AgentPortalViewProps> = ({
  customers,
  customerArSummaries,
  customerArMap,
  agentCollections,
  agentRemittances,
  workspaceMembers,
  currentUserUid,
  currentUserName,
  currentUserRole,
  isBootstrapAdmin,
  initialSubTab = 'portfolio',
  initialAgentFilterUid,
  onSelectCustomer,
  onPrintCustomerSoa,
  onOpenRecordCollection,
  onOpenSubmitRemittance,
  onBulkAssignCustomers,
  onQuickAssignAgent,
  onVerifyRemittance,
  onFlagRemittanceDiscrepancy,
  onPrintCollectionReport,
  onPrintRemittanceSlip,
}) => {
  const roleDef = USER_ROLES[currentUserRole];
  const canManageAssignments = isBootstrapAdmin || Boolean(roleDef?.canManageAgentAssignments);
  const canInspectAllAgents =
    isBootstrapAdmin ||
    currentUserRole === 'executive' ||
    currentUserRole === 'manager' ||
    currentUserRole === 'accountant' ||
    currentUserRole === 'cashier' ||
    currentUserRole === 'admin';
  const canCollect = isBootstrapAdmin || Boolean(roleDef?.canCollectPayments);

  const [activeSubTab, setActiveSubTab] = useState<AgentPortalSubTab>(initialSubTab);
  const [selectedAgentUid, setSelectedAgentUid] = useState<string>(
    initialAgentFilterUid || (canInspectAllAgents ? 'all' : currentUserUid)
  );

  // Portfolio search & filters
  const [portfolioSearch, setPortfolioSearch] = useState<string>('');
  const [portfolioArFilter, setPortfolioArFilter] = useState<'all' | 'with_ar' | 'overdue'>('all');

  // Assignment board state
  const [assignSearch, setAssignSearch] = useState<string>('');
  const [showUnassignedOnly, setShowUnassignedOnly] = useState<boolean>(false);
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<string[]>([]);
  const [bulkAgentUid, setBulkAgentUid] = useState<string>('');
  const [bulkTerritory, setBulkTerritory] = useState<string>('');
  const [bulkBranchId, setBulkBranchId] = useState<BranchId | ''>('');
  const [bulkFrequency, setBulkFrequency] = useState<
    'weekly' | 'biweekly' | 'monthly' | 'per_invoice' | ''
  >('');
  const [isAssigning, setIsAssigning] = useState<boolean>(false);

  // Collections filters
  const [colSearch, setColSearch] = useState<string>('');
  const [colMethodFilter, setColMethodFilter] = useState<string>('all');
  const [colStatusFilter, setColStatusFilter] = useState<string>('all');
  const [colDateFrom, setColDateFrom] = useState<string>('');
  const [colDateTo, setColDateTo] = useState<string>('');

  // Remittances state
  const [remStatusFilter, setRemStatusFilter] = useState<string>('all');
  const [expandedRemId, setExpandedRemId] = useState<string | null>(null);
  const [verifyingRemId, setVerifyingRemId] = useState<string | null>(null);
  const [cashierOrInput, setCashierOrInput] = useState<string>('');
  const [flaggingRemId, setFlaggingRemId] = useState<string | null>(null);
  const [discrepancyAmtInput, setDiscrepancyAmtInput] = useState<string>('');
  const [discrepancyNotesInput, setDiscrepancyNotesInput] = useState<string>('');
  const [remActionBusyId, setRemActionBusyId] = useState<string | null>(null);

  const assignableMembers = useMemo(
    () =>
      workspaceMembers
        .filter((m) => m.status !== 'suspended')
        .sort((a, b) => {
          if (a.role === 'agent' && b.role !== 'agent') return -1;
          if (a.role !== 'agent' && b.role === 'agent') return 1;
          return a.displayName.localeCompare(b.displayName);
        }),
    [workspaceMembers]
  );

  const agentPortfolioSummaries: AgentPortfolioSummary[] = useMemo(
    () =>
      computeAgentPortfolioSummaries(
        assignableMembers,
        customerArSummaries,
        agentCollections,
        agentRemittances
      ),
    [assignableMembers, customerArSummaries, agentCollections, agentRemittances]
  );

  // Scope customers, collections, remittances by selectedAgentUid
  const scopedCustomers = useMemo(() => {
    if (selectedAgentUid === 'all') return customers;
    return customers.filter((c) => c.assignedAgentUid === selectedAgentUid);
  }, [customers, selectedAgentUid]);

  const scopedCollections = useMemo(() => {
    if (selectedAgentUid === 'all') return agentCollections;
    return agentCollections.filter((c) => c.agentUid === selectedAgentUid);
  }, [agentCollections, selectedAgentUid]);

  const scopedRemittances = useMemo(() => {
    if (selectedAgentUid === 'all') return agentRemittances;
    return agentRemittances.filter((r) => r.agentUid === selectedAgentUid);
  }, [agentRemittances, selectedAgentUid]);

  // Top KPI totals
  const kpis = useMemo(() => {
    let totalAr = 0;
    let overdueAr = 0;
    for (const c of scopedCustomers) {
      const s = customerArMap[c.id];
      if (s) {
        totalAr += s.outstandingArBalance;
        overdueAr += s.overdueAmount;
      }
    }
    const unremitted = scopedCollections.filter((c) => c.status === 'collected');
    const unremittedTotal = unremitted.reduce((s, c) => s + c.amountCollected, 0);
    const pendingRemittances = scopedRemittances.filter(
      (r) => r.status === 'submitted' || r.status === 'discrepancy_flagged'
    ).length;

    return {
      assignedAccounts: scopedCustomers.length,
      totalAr,
      overdueAr,
      unremittedCount: unremitted.length,
      unremittedTotal,
      pendingRemittances,
    };
  }, [scopedCustomers, customerArMap, scopedCollections, scopedRemittances]);

  // Filtered Portfolio rows
  const filteredPortfolioRows = useMemo(() => {
    const q = portfolioSearch.trim().toLowerCase();
    return scopedCustomers
      .map((customer) => ({
        customer,
        ar: customerArMap[customer.id],
      }))
      .filter(({ customer, ar }) => {
        if (portfolioArFilter === 'with_ar' && (ar?.outstandingArBalance || 0) <= 0) return false;
        if (portfolioArFilter === 'overdue' && (ar?.overdueAmount || 0) <= 0) return false;
        if (!q) return true;
        return (
          customer.fullName.toLowerCase().includes(q) ||
          (customer.assignedAgentName || '').toLowerCase().includes(q) ||
          (customer.assignedTerritory || '').toLowerCase().includes(q) ||
          customer.phone.toLowerCase().includes(q) ||
          customer.city.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.ar?.outstandingArBalance || 0) - (a.ar?.outstandingArBalance || 0));
  }, [scopedCustomers, customerArMap, portfolioSearch, portfolioArFilter]);

  // Filtered Assignment Board rows
  const filteredAssignmentCustomers = useMemo(() => {
    const q = assignSearch.trim().toLowerCase();
    return customers.filter((c) => {
      if (showUnassignedOnly && c.assignedAgentUid) return false;
      if (
        selectedAgentUid !== 'all' &&
        !showUnassignedOnly &&
        c.assignedAgentUid !== selectedAgentUid
      ) {
        return false;
      }
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        (c.assignedAgentName || '').toLowerCase().includes(q) ||
        (c.assignedTerritory || '').toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q)
      );
    });
  }, [customers, assignSearch, showUnassignedOnly, selectedAgentUid]);

  // Filtered Collections rows
  const filteredCollections = useMemo(() => {
    const q = colSearch.trim().toLowerCase();
    return scopedCollections.filter((c) => {
      if (colMethodFilter !== 'all' && c.paymentMethod !== colMethodFilter) return false;
      if (colStatusFilter !== 'all' && c.status !== colStatusFilter) return false;
      if (colDateFrom && c.collectionDate < colDateFrom) return false;
      if (colDateTo && c.collectionDate > colDateTo) return false;
      if (!q) return true;
      return (
        c.receiptNumber.toLowerCase().includes(q) ||
        c.customerName.toLowerCase().includes(q) ||
        c.agentName.toLowerCase().includes(q) ||
        (c.checkNumber || '').toLowerCase().includes(q) ||
        (c.referenceNumber || '').toLowerCase().includes(q)
      );
    });
  }, [scopedCollections, colSearch, colMethodFilter, colStatusFilter, colDateFrom, colDateTo]);

  const filteredCollectionsTotals = useMemo(() => {
    return filteredCollections.reduce(
      (acc, c) => ({
        collected: acc.collected + c.amountCollected,
        wht: acc.wht + c.withholdingTaxAmount,
        arCredit: acc.arCredit + c.totalArCredit,
      }),
      { collected: 0, wht: 0, arCredit: 0 }
    );
  }, [filteredCollections]);

  // Filtered Remittances
  const filteredRemittances = useMemo(() => {
    return scopedRemittances.filter(
      (r) => remStatusFilter === 'all' || r.status === remStatusFilter
    );
  }, [scopedRemittances, remStatusFilter]);

  const selectedScopeLabel = useMemo(() => {
    if (selectedAgentUid === 'all') return 'All Field Agents';
    return (
      assignableMembers.find((m) => m.uid === selectedAgentUid)?.displayName || currentUserName
    );
  }, [selectedAgentUid, assignableMembers, currentUserName]);

  const handleBulkAssignSubmit = async () => {
    if (selectedCustomerIds.length === 0) return;
    const member = assignableMembers.find((m) => m.uid === bulkAgentUid);
    setIsAssigning(true);
    try {
      await onBulkAssignCustomers({
        customerIds: selectedCustomerIds,
        agentUid: bulkAgentUid,
        agentName: member?.displayName || '',
        territory: bulkTerritory.trim() || member?.territory || '',
        branchId: (bulkBranchId || member?.branchId || undefined) as BranchId | undefined,
        collectionFrequency: bulkFrequency || undefined,
      });
      setSelectedCustomerIds([]);
    } finally {
      setIsAssigning(false);
    }
  };

  const handleBulkUnassign = async () => {
    if (selectedCustomerIds.length === 0) return;
    setIsAssigning(true);
    try {
      await onBulkAssignCustomers({
        customerIds: selectedCustomerIds,
        agentUid: '',
        agentName: '',
        territory: '',
      });
      setSelectedCustomerIds([]);
    } finally {
      setIsAssigning(false);
    }
  };

  const handleExportCollectionsCsv = () => {
    const csv = exportAgentCollectionsCsv(filteredCollections);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `primeflow-agent-collections-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmVerify = async (remittance: AgentRemittanceBatch) => {
    if (!cashierOrInput.trim()) return;
    setRemActionBusyId(remittance.id);
    try {
      await onVerifyRemittance({
        remittance,
        cashierReceiptNumber: cashierOrInput.trim(),
      });
      setVerifyingRemId(null);
      setCashierOrInput('');
    } finally {
      setRemActionBusyId(null);
    }
  };

  const handleConfirmDiscrepancy = async (remittance: AgentRemittanceBatch) => {
    if (!discrepancyNotesInput.trim()) return;
    setRemActionBusyId(remittance.id);
    try {
      await onFlagRemittanceDiscrepancy({
        remittance,
        discrepancyAmount: Number(discrepancyAmtInput) || 0,
        discrepancyNotes: discrepancyNotesInput.trim(),
      });
      setFlaggingRemId(null);
      setDiscrepancyAmtInput('');
      setDiscrepancyNotesInput('');
    } finally {
      setRemActionBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Portal Header & Primary Actions */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Briefcase className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display font-bold text-lg sm:text-xl text-slate-900">
                  Sales Agent &amp; Collections Portal
                </h1>
                <span className="px-2.5 py-0.5 text-[11px] font-bold bg-teal-50 text-teal-800 border border-teal-200 rounded-md">
                  {selectedScopeLabel}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Manage assigned customer territories, live per-customer AR aging, field payment
                collections, and Cashier remittance turn-overs.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {canInspectAllAgents && (
              <div className="flex items-center gap-1.5 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                <UserCheck className="w-3.5 h-3.5 text-teal-600" />
                <span className="text-slate-500 font-medium">Scope:</span>
                <select
                  value={selectedAgentUid}
                  onChange={(e) => setSelectedAgentUid(e.target.value)}
                  aria-label="Select sales agent scope"
                  className="bg-transparent font-semibold text-slate-900 outline-none cursor-pointer max-w-[180px] truncate"
                >
                  <option value="all">All Field Agents</option>
                  {assignableMembers.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.displayName} {m.territory ? `(${m.territory})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {canCollect && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenRecordCollection()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Wallet className="w-4 h-4" />
                  Record Collection
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onOpenSubmitRemittance(
                      selectedAgentUid !== 'all' ? selectedAgentUid : currentUserUid
                    )
                  }
                  className="px-4 py-2 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  Submit Remittance
                  {kpis.unremittedCount > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.5 text-[10px] font-bold bg-teal-600 text-white rounded-md">
                      {kpis.unremittedCount}
                    </span>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="p-4 bg-white rounded-xl border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500">Assigned Customers</div>
          <div className="text-2xl font-bold font-display text-slate-900 mt-1 tabular-nums">
            {kpis.assignedAccounts}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Active territory accounts</div>
        </div>

        <div className="p-4 bg-white rounded-xl border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500">Portfolio AR Balance</div>
          <div className="text-xl sm:text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
            {formatPhp(kpis.totalAr)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Open customer receivables</div>
        </div>

        <div className="p-4 bg-white rounded-xl border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500">Overdue AR (&gt;30 Days)</div>
          <div
            className={`text-xl sm:text-2xl font-bold font-mono mt-1 tabular-nums ${
              kpis.overdueAr > 0 ? 'text-rose-600' : 'text-emerald-600'
            }`}
          >
            {formatPhp(kpis.overdueAr)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Priority follow-up accounts</div>
        </div>

        <div className="p-4 bg-white rounded-xl border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500">Unremitted Field Cash/Checks</div>
          <div
            className={`text-xl sm:text-2xl font-bold font-mono mt-1 tabular-nums ${
              kpis.unremittedTotal > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {formatPhp(kpis.unremittedTotal)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {kpis.unremittedCount} receipt{kpis.unremittedCount === 1 ? '' : 's'} on hand
          </div>
        </div>

        <div className="p-4 bg-white rounded-xl border border-slate-200 col-span-2 lg:col-span-1">
          <div className="text-[11px] font-semibold text-slate-500">Pending Remittance Batches</div>
          <div
            className={`text-2xl font-bold font-display mt-1 tabular-nums ${
              kpis.pendingRemittances > 0 ? 'text-indigo-700' : 'text-emerald-700'
            }`}
          >
            {kpis.pendingRemittances}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Awaiting cashier verification</div>
        </div>
      </div>

      {/* Sub-Tabs Navigation */}
      <div
        role="tablist"
        aria-label="Agent Portal Sections"
        className="flex items-center gap-1.5 overflow-x-auto bg-white p-1.5 rounded-xl border border-slate-200"
      >
        {(
          [
            {
              id: 'portfolio',
              label: 'Portfolio & Customer AR',
              icon: <Users className="w-4 h-4" />,
              count: scopedCustomers.length,
            },
            {
              id: 'assignments',
              label: 'Customer Assignment Board',
              icon: <UserCheck className="w-4 h-4" />,
              count: customers.filter((c) => !c.assignedAgentUid).length,
            },
            {
              id: 'collections',
              label: 'Payment Collections & Reporting',
              icon: <Wallet className="w-4 h-4" />,
              count: scopedCollections.length,
            },
            {
              id: 'remittances',
              label: 'Remittance & Cashier Handover',
              icon: <ArrowUpRight className="w-4 h-4" />,
              count: kpis.pendingRemittances,
            },
          ] as const
        ).map((tab) => {
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSubTab(tab.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.count > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PORTFOLIO & CUSTOMER AR */}
      {activeSubTab === 'portfolio' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={portfolioSearch}
                onChange={(e) => setPortfolioSearch(e.target.value)}
                placeholder="Search customer, agent, territory, or city..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Accounts' },
                  { id: 'with_ar', label: 'With Open AR' },
                  { id: 'overdue', label: 'Overdue >30d' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setPortfolioArFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    portfolioArFilter === f.id
                      ? 'bg-teal-600 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[10px] tracking-wider">
                  <th className="px-4 py-3">Customer &amp; Territory</th>
                  <th className="px-4 py-3">Assigned Agent</th>
                  <th className="px-4 py-3 text-right">Outstanding AR</th>
                  <th className="px-4 py-3 text-right">Current (0-30d)</th>
                  <th className="px-4 py-3 text-right">Overdue (&gt;30d)</th>
                  <th className="px-4 py-3 text-right">Credit Usage</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPortfolioRows.length > 0 ? (
                  filteredPortfolioRows.map(({ customer, ar }) => {
                    const balance = ar?.outstandingArBalance || 0;
                    const overdue = ar?.overdueAmount || 0;
                    const current = ar?.currentBucket || 0;
                    const util = ar?.creditUtilizationPct || 0;

                    return (
                      <tr key={customer.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => onSelectCustomer(customer)}
                            className="font-semibold text-slate-900 hover:text-indigo-600 text-left cursor-pointer"
                          >
                            {customer.fullName}
                          </button>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {customer.assignedTerritory || customer.city || 'No route set'}
                            {customer.collectionFrequency
                              ? ` · ${COLLECTION_FREQUENCY_LABELS[customer.collectionFrequency]}`
                              : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {customer.assignedAgentName ? (
                            <span className="font-medium text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-md text-[11px]">
                              {customer.assignedAgentName}
                            </span>
                          ) : (
                            <span className="text-amber-700 text-[11px] italic">Unassigned</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {formatPhp(balance)}
                          {ar && ar.pendingUnverifiedCollections > 0 && (
                            <div className="text-[10px] font-normal text-amber-600">
                              -{formatPhp(ar.pendingUnverifiedCollections)} pending
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                          {formatPhp(current)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">
                          <span className={overdue > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                            {formatPhp(overdue)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {ar && ar.creditLimit > 0 ? (
                            <div className="inline-flex flex-col items-end">
                              <span
                                className={`font-mono font-bold text-[11px] ${
                                  util >= 90
                                    ? 'text-rose-600'
                                    : util >= 75
                                      ? 'text-amber-600'
                                      : 'text-emerald-700'
                                }`}
                              >
                                {util}%
                              </span>
                              <span className="text-[10px] text-slate-400 font-mono">
                                / {formatPhp(ar.creditLimit)}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400 text-[11px]">No limit</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onSelectCustomer(customer)}
                              className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              Manage
                            </button>
                            <button
                              type="button"
                              onClick={() => onPrintCustomerSoa(customer)}
                              className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md inline-flex items-center gap-1 cursor-pointer"
                              title={`Print Statement of Account for ${customer.fullName}`}
                            >
                              <Printer className="w-3 h-3" />
                              SOA
                            </button>
                            {canCollect && (
                              <button
                                type="button"
                                onClick={() => onOpenRecordCollection(customer.id)}
                                className="px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Wallet className="w-3 h-3" />
                                Collect
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-slate-500">
                      No customer accounts match the current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CUSTOMER ASSIGNMENT BOARD */}
      {activeSubTab === 'assignments' && (
        <div className="space-y-4">
          {/* Agent Workload Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {agentPortfolioSummaries.map((agent) => {
              const isSelected = selectedAgentUid === agent.agentUid;
              return (
                <button
                  key={agent.agentUid}
                  type="button"
                  onClick={() =>
                    setSelectedAgentUid(isSelected ? 'all' : agent.agentUid)
                  }
                  className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-teal-50/70 border-teal-500 ring-1 ring-teal-500/20'
                      : 'bg-white border-slate-200 hover:border-teal-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm text-slate-900">{agent.agentName}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {USER_ROLES[agent.role]?.label} · {agent.territory}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 text-[10px] font-mono font-bold bg-slate-100 text-slate-700 rounded-md">
                      {agent.assignedCustomerCount} accts
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-100 text-[11px]">
                    <div>
                      <div className="text-slate-400">Portfolio AR</div>
                      <div className="font-mono font-bold text-slate-900">
                        {formatPhp(agent.totalPortfolioAr)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">MTD Coll.</div>
                      <div className="font-mono font-bold text-emerald-700">
                        {formatPhp(agent.mtdCollectedAmount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">On Hand</div>
                      <div className="font-mono font-bold text-amber-700">
                        {formatPhp(agent.unremittedTotalAmount)}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Bulk Assignment Controls */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-200 bg-slate-50/70 space-y-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={assignSearch}
                    onChange={(e) => setAssignSearch(e.target.value)}
                    placeholder="Search customers to assign or reassign..."
                    className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showUnassignedOnly}
                    onChange={(e) => setShowUnassignedOnly(e.target.checked)}
                    className="rounded border-slate-300 text-teal-600"
                  />
                  <span>Show Unassigned Only</span>
                </label>
              </div>

              {canManageAssignments ? (
                <div className="p-3 bg-teal-50/70 border border-teal-200 rounded-xl flex flex-wrap items-center gap-2.5 text-xs">
                  <span className="font-bold text-teal-900">
                    Bulk Assign ({selectedCustomerIds.length} selected):
                  </span>
                  <select
                    value={bulkAgentUid}
                    onChange={(e) => {
                      const uid = e.target.value;
                      setBulkAgentUid(uid);
                      const m = assignableMembers.find((item) => item.uid === uid);
                      if (m?.territory) setBulkTerritory(m.territory);
                      if (m?.branchId) setBulkBranchId(m.branchId);
                    }}
                    aria-label="Target agent for bulk assignment"
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium"
                  >
                    <option value="">Choose Agent...</option>
                    {assignableMembers.map((m) => (
                      <option key={m.uid} value={m.uid}>
                        {m.displayName} ({USER_ROLES[m.role]?.label})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={bulkTerritory}
                    onChange={(e) => setBulkTerritory(e.target.value)}
                    placeholder="Territory / Route"
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs w-40"
                  />
                  <select
                    value={bulkFrequency}
                    onChange={(e) =>
                      setBulkFrequency(
                        e.target.value as 'weekly' | 'biweekly' | 'monthly' | 'per_invoice' | ''
                      )
                    }
                    aria-label="Collection cadence for bulk assignment"
                    className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                  >
                    <option value="">Cadence...</option>
                    <option value="weekly">Weekly Route</option>
                    <option value="biweekly">Bi-Weekly</option>
                    <option value="monthly">Monthly SOA</option>
                    <option value="per_invoice">Per Invoice</option>
                  </select>
                  <button
                    type="button"
                    disabled={isAssigning || selectedCustomerIds.length === 0 || !bulkAgentUid}
                    onClick={handleBulkAssignSubmit}
                    className="px-3.5 py-1.5 font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-40 rounded-lg cursor-pointer"
                  >
                    {isAssigning ? 'Assigning...' : 'Assign Selected'}
                  </button>
                  <button
                    type="button"
                    disabled={isAssigning || selectedCustomerIds.length === 0}
                    onClick={handleBulkUnassign}
                    className="px-3 py-1.5 font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 disabled:opacity-40 rounded-lg cursor-pointer"
                  >
                    Unassign
                  </button>
                </div>
              ) : (
                <div className="p-2.5 bg-slate-100 border border-slate-200 rounded-lg text-xs text-slate-600 flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                  <span>
                    Customer territory reassignments are restricted to Operations Managers,
                    Executives, and System Admins.
                  </span>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[10px] tracking-wider">
                    {canManageAssignments && (
                      <th className="px-4 py-3 w-10">
                        <input
                          type="checkbox"
                          aria-label="Select all customers in assignment board"
                          checked={
                            filteredAssignmentCustomers.length > 0 &&
                            filteredAssignmentCustomers.every((c) =>
                              selectedCustomerIds.includes(c.id)
                            )
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedCustomerIds(filteredAssignmentCustomers.map((c) => c.id));
                            } else {
                              setSelectedCustomerIds([]);
                            }
                          }}
                          className="rounded border-slate-300 text-teal-600"
                        />
                      </th>
                    )}
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">City / Territory</th>
                    <th className="px-4 py-3">Assigned Agent</th>
                    <th className="px-4 py-3 text-right">AR Balance</th>
                    <th className="px-4 py-3 text-right">Cadence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAssignmentCustomers.map((customer) => {
                    const ar = customerArMap[customer.id]?.outstandingArBalance || 0;
                    const checked = selectedCustomerIds.includes(customer.id);
                    return (
                      <tr key={customer.id} className={checked ? 'bg-teal-50/40' : 'hover:bg-slate-50'}>
                        {canManageAssignments && (
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              aria-label={`Select ${customer.fullName}`}
                              checked={checked}
                              onChange={() =>
                                setSelectedCustomerIds((prev) =>
                                  prev.includes(customer.id)
                                    ? prev.filter((id) => id !== customer.id)
                                    : [...prev, customer.id]
                                )
                              }
                              className="rounded border-slate-300 text-teal-600"
                            />
                          </td>
                        )}
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => onSelectCustomer(customer)}
                            className="font-semibold text-slate-900 hover:text-indigo-600 cursor-pointer"
                          >
                            {customer.fullName}
                          </button>
                          <div className="text-[11px] text-slate-500">{customer.phone || customer.email || '—'}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {customer.assignedTerritory || customer.city || '—'}
                        </td>
                        <td className="px-4 py-3">
                          {canManageAssignments ? (
                            <select
                              value={customer.assignedAgentUid || ''}
                              onChange={(e) => onQuickAssignAgent(customer, e.target.value)}
                              aria-label={`Quick assign agent for ${customer.fullName}`}
                              className="px-2 py-1 text-xs bg-white border border-slate-300 rounded-lg font-medium"
                            >
                              <option value="">Unassigned</option>
                              {assignableMembers.map((m) => (
                                <option key={m.uid} value={m.uid}>
                                  {m.displayName}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="font-medium text-slate-800">
                              {customer.assignedAgentName || 'Unassigned'}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {formatPhp(ar)}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-600">
                          {customer.collectionFrequency
                            ? COLLECTION_FREQUENCY_LABELS[customer.collectionFrequency]
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredAssignmentCustomers.length === 0 && (
                    <tr>
                      <td colSpan={canManageAssignments ? 6 : 5} className="px-5 py-10 text-center text-slate-500">
                        No customers match your filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PAYMENT COLLECTIONS & REPORTING */}
      {activeSubTab === 'collections' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-200 bg-slate-50/70 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative min-w-[200px] flex-1 max-w-xs">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={colSearch}
                    onChange={(e) => setColSearch(e.target.value)}
                    placeholder="Search PR #, customer, check #, ref..."
                    className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <select
                  value={colMethodFilter}
                  onChange={(e) => setColMethodFilter(e.target.value)}
                  aria-label="Filter collections by method"
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="all">All Methods</option>
                  <option value="cash">Cash</option>
                  <option value="check">Check / PDC</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="ewallet">GCash / Maya</option>
                </select>
                <select
                  value={colStatusFilter}
                  onChange={(e) => setColStatusFilter(e.target.value)}
                  aria-label="Filter collections by status"
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="all">All Statuses</option>
                  <option value="collected">Unremitted</option>
                  <option value="remitted">Pending Cashier</option>
                  <option value="verified_posted">Verified &amp; Posted</option>
                  <option value="disputed">Discrepancy</option>
                </select>
                <input
                  type="date"
                  value={colDateFrom}
                  onChange={(e) => setColDateFrom(e.target.value)}
                  aria-label="Collection date from"
                  className="px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
                <input
                  type="date"
                  value={colDateTo}
                  onChange={(e) => setColDateTo(e.target.value)}
                  aria-label="Collection date to"
                  className="px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCollectionsCsv}
                  disabled={filteredCollections.length === 0}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 disabled:opacity-40 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
                <button
                  type="button"
                  disabled={filteredCollections.length === 0}
                  onClick={() =>
                    onPrintCollectionReport({
                      title: 'Field Agent Payment Collection Report',
                      agentName: selectedScopeLabel,
                      dateRangeLabel:
                        colDateFrom || colDateTo
                          ? `${colDateFrom || 'Start'} to ${colDateTo || 'Present'}`
                          : 'All Recorded Dates',
                      collections: filteredCollections,
                    })
                  }
                  className="px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 disabled:opacity-40 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Report (A4/A5)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs pt-2 border-t border-slate-200/70">
              <span>
                Receipts: <strong className="font-mono">{filteredCollections.length}</strong>
              </span>
              <span>
                Collected:{' '}
                <strong className="font-mono text-emerald-700">
                  {formatPhp(filteredCollectionsTotals.collected)}
                </strong>
              </span>
              <span>
                BIR 2307 WHT:{' '}
                <strong className="font-mono text-indigo-700">
                  {formatPhp(filteredCollectionsTotals.wht)}
                </strong>
              </span>
              <span>
                Total AR Credit:{' '}
                <strong className="font-mono text-slate-900">
                  {formatPhp(filteredCollectionsTotals.arCredit)}
                </strong>
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[10px] tracking-wider">
                  <th className="px-4 py-3">Receipt # &amp; Date</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Agent</th>
                  <th className="px-4 py-3">Method &amp; Ref</th>
                  <th className="px-4 py-3 text-right">Collected</th>
                  <th className="px-4 py-3 text-right">BIR 2307</th>
                  <th className="px-4 py-3">Status &amp; Batch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCollections.map((col) => {
                  const badge = COLLECTION_STATUS_BADGE[col.status];
                  return (
                    <tr key={col.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-mono font-bold text-slate-900">{col.receiptNumber}</div>
                        <div className="text-[11px] font-mono text-slate-500">{col.collectionDate}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{col.customerName}</div>
                        {col.linkedOrderNumbers && col.linkedOrderNumbers.length > 0 && (
                          <div className="text-[10px] font-mono text-indigo-600">
                            SO: {col.linkedOrderNumbers.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <div>{col.agentName}</div>
                        {col.territory && (
                          <div className="text-[10px] text-slate-400">{col.territory}</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">
                          {PAYMENT_METHOD_LABELS[col.paymentMethod]}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">
                          {col.checkNumber
                            ? `${col.bankName || 'Bank'} #${col.checkNumber}`
                            : col.referenceNumber || 'Direct Cash'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {formatPhp(col.amountCollected)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-indigo-700 tabular-nums">
                        {col.withholdingTaxAmount > 0 ? formatPhp(col.withholdingTaxAmount) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2 py-0.5 text-[10px] font-bold rounded-md border ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        {col.remittanceNumber && (
                          <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                            {col.remittanceNumber}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredCollections.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-12 text-center text-slate-500">
                      <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                      No payment collections logged yet for this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: REMITTANCE & CASHIER HANDOVER */}
      {activeSubTab === 'remittances' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Batches' },
                  { id: 'submitted', label: 'Awaiting Cashier Verification' },
                  { id: 'verified_received', label: 'Verified & Posted to GL' },
                  { id: 'discrepancy_flagged', label: 'Discrepancy Flagged' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRemStatusFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    remStatusFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {canCollect && (
              <button
                type="button"
                onClick={() =>
                  onOpenSubmitRemittance(
                    selectedAgentUid !== 'all' ? selectedAgentUid : currentUserUid
                  )
                }
                className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4" />
                New Remittance Batch
              </button>
            )}
          </div>

          {filteredRemittances.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-xs text-slate-500">
              No remittance batches match this status filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredRemittances.map((rem) => {
                const badge = REMITTANCE_STATUS_BADGE[rem.status];
                const isExpanded = expandedRemId === rem.id;
                const batchCols = agentCollections.filter((c) => rem.collectionIds.includes(c.id));
                const verifyCheck = canVerifyRemittance({
                  remittance: rem,
                  verifierRole: currentUserRole,
                  verifierUid: currentUserUid,
                  isBootstrapAdmin,
                });

                return (
                  <div
                    key={rem.id}
                    className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs"
                  >
                    <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-sm text-slate-900">
                            {rem.remittanceNumber}
                          </span>
                          <span
                            className={`px-2 py-0.5 text-[10px] font-bold rounded-md border ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          <span className="text-xs text-slate-500 font-mono">
                            {rem.remittanceDate}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-800">{rem.agentName}</span>
                          <span>·</span>
                          <span>{HANDOVER_METHOD_LABELS[rem.handoverMethod]}</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Building2 className="w-3 h-3 text-slate-400" />
                            {BRANCHES[rem.branchId]?.name || rem.branchId}
                          </span>
                          <span>·</span>
                          <span>{rem.collectionCount} receipts</span>
                        </div>
                        {rem.cashierReceiptNumber && (
                          <div className="text-[11px] text-emerald-700 font-medium">
                            Cashier OR #{rem.cashierReceiptNumber} · Verified by {rem.verifiedBy}
                          </div>
                        )}
                        {rem.discrepancyNotes && (
                          <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-2.5 py-1 mt-1 inline-block">
                            <strong>Discrepancy ({formatPhp(rem.discrepancyAmount || 0)}):</strong>{' '}
                            {rem.discrepancyNotes}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <div className="text-right">
                          <div className="text-[10px] text-slate-500">Total Remitted</div>
                          <div className="font-mono font-bold text-base text-slate-900 tabular-nums">
                            {formatPhp(rem.totalRemittedAmount)}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500">
                            Cash {formatPhp(rem.totalCashAmount)} · Check{' '}
                            {formatPhp(rem.totalCheckAmount)}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onPrintRemittanceSlip(rem, batchCols)}
                            className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Slip
                          </button>

                          {verifyCheck.allowed && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setVerifyingRemId(verifyingRemId === rem.id ? null : rem.id);
                                  setFlaggingRemId(null);
                                  setCashierOrInput(`OR-${BRANCHES[rem.branchId]?.code || 'DVO'}-${Date.now().toString().slice(-4)}`);
                                }}
                                className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                Verify &amp; Post
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setFlaggingRemId(flaggingRemId === rem.id ? null : rem.id);
                                  setVerifyingRemId(null);
                                }}
                                className="px-2.5 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Flag className="w-3.5 h-3.5" />
                                Flag
                              </button>
                            </>
                          )}

                          {!verifyCheck.allowed && rem.status === 'submitted' && verifyCheck.reason && (
                            <span
                              title={verifyCheck.reason}
                              className="px-2.5 py-1.5 text-[11px] font-medium text-slate-500 bg-slate-100 border border-slate-200 rounded-lg inline-flex items-center gap-1"
                            >
                              <Lock className="w-3 h-3" />
                              Cashier Verify Required
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => setExpandedRemId(isExpanded ? null : rem.id)}
                            aria-label={`Toggle details for ${rem.remittanceNumber}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Inline Verify & Post Panel */}
                    {verifyingRemId === rem.id && (
                      <div className="px-4 py-3 bg-emerald-50 border-t border-emerald-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                          <span className="font-semibold text-emerald-900">
                            Cashier Verification &amp; GL Posting:
                          </span>
                          <input
                            type="text"
                            value={cashierOrInput}
                            onChange={(e) => setCashierOrInput(e.target.value)}
                            placeholder="Cashier OR / Turn-Over #"
                            aria-label="Cashier Official Receipt Number"
                            className="px-2.5 py-1.5 bg-white border border-emerald-300 rounded-lg font-mono text-xs w-48"
                          />
                          <span className="text-[11px] text-emerald-800">
                            Posts AR credits, moves checks to Cashier Vault, and creates balanced GL entry.
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setVerifyingRemId(null)}
                            className="px-3 py-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={remActionBusyId === rem.id || !cashierOrInput.trim()}
                            onClick={() => handleConfirmVerify(rem)}
                            className="px-4 py-1.5 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer"
                          >
                            {remActionBusyId === rem.id ? 'Posting...' : 'Confirm & Post to AR/GL'}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Inline Flag Discrepancy Panel */}
                    {flaggingRemId === rem.id && (
                      <div className="px-4 py-3 bg-rose-50 border-t border-rose-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex flex-wrap items-center gap-2 flex-1">
                          <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
                          <input
                            type="number"
                            step={0.01}
                            value={discrepancyAmtInput}
                            onChange={(e) => setDiscrepancyAmtInput(e.target.value)}
                            placeholder="Variance PHP (e.g. -500)"
                            aria-label="Discrepancy amount in PHP"
                            className="px-2.5 py-1.5 bg-white border border-rose-300 rounded-lg font-mono text-xs w-44"
                          />
                          <input
                            type="text"
                            value={discrepancyNotesInput}
                            onChange={(e) => setDiscrepancyNotesInput(e.target.value)}
                            placeholder="Reason for cash shortage, missing check, or BIR 2307 issue..."
                            aria-label="Discrepancy notes"
                            className="px-2.5 py-1.5 bg-white border border-rose-300 rounded-lg text-xs flex-1 min-w-[220px]"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setFlaggingRemId(null)}
                            className="px-3 py-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={remActionBusyId === rem.id || !discrepancyNotesInput.trim()}
                            onClick={() => handleConfirmDiscrepancy(rem)}
                            className="px-4 py-1.5 font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg cursor-pointer"
                          >
                            {remActionBusyId === rem.id ? 'Flagging...' : 'Flag Discrepancy'}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Expanded Batch Breakdown */}
                    {isExpanded && (
                      <div className="px-4 py-4 bg-slate-50 border-t border-slate-200 space-y-3 text-xs">
                        {rem.denominations && rem.denominations.length > 0 && (
                          <div>
                            <div className="text-[11px] font-bold text-slate-600 mb-1.5">
                              PHP Cash Denomination Breakdown
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {rem.denominations.map((d) => (
                                <span
                                  key={d.denomination}
                                  className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg font-mono text-[11px]"
                                >
                                  ₱{d.denomination} × {d.count} ={' '}
                                  <strong>{formatPhp(d.subtotal)}</strong>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        <div>
                          <div className="text-[11px] font-bold text-slate-600 mb-1.5">
                            Included Provisional Receipts ({batchCols.length})
                          </div>
                          <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-100">
                            {batchCols.map((c) => (
                              <div
                                key={c.id}
                                className="px-3 py-2 flex items-center justify-between gap-2"
                              >
                                <div>
                                  <span className="font-mono font-bold text-slate-900">
                                    {c.receiptNumber}
                                  </span>
                                  <span className="text-slate-600 ml-2">{c.customerName}</span>
                                  <span className="text-slate-400 ml-2 text-[11px]">
                                    {PAYMENT_METHOD_LABELS[c.paymentMethod]}
                                    {c.checkNumber ? ` · #${c.checkNumber}` : ''}
                                  </span>
                                </div>
                                <span className="font-mono font-bold text-slate-900">
                                  {formatPhp(c.amountCollected)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
