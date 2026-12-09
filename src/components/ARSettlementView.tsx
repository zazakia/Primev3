/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { 
  PaymentMatchProposal, 
  CustomerLedgerEntry 
} from '../types/settlement';
import { SalesOrder } from '../types/salesOrder';
import { BankCheckRecord } from '../types/check';
import { BranchId, BRANCHES, UserRole, USER_ROLES } from '../types/branchesAndRoles';
import { 
  postPaymentProposalToLedger, 
  generateProposalForCheck 
} from '../utils/settlementStorage';
import { 
  BadgeCheck, 
  AlertTriangle, 
  ShieldCheck, 
  FileText, 
  CheckCircle2, 
  Clock, 
  Search, 
  RotateCcw, 
  Building2, 
  Receipt, 
  ArrowRight,
  Filter,
  DollarSign,
  Info,
  Sparkles,
  UserCheck
} from 'lucide-react';

interface ARSettlementViewProps {
  proposals: PaymentMatchProposal[];
  ledgerEntries: CustomerLedgerEntry[];
  salesOrders: SalesOrder[];
  checks: BankCheckRecord[];
  currentBranch: BranchId;
  currentRole: UserRole;
  currentUserName: string;
  onSaveProposal: (proposal: PaymentMatchProposal, isNew: boolean) => Promise<void> | void;
  onPostProposalToLedger: (
    updatedProposal: PaymentMatchProposal,
    newLedgerEntries: CustomerLedgerEntry[]
  ) => Promise<void> | void;
  onToast: (msg: string) => void;
}

export const ARSettlementView: React.FC<ARSettlementViewProps> = ({
  proposals,
  ledgerEntries,
  salesOrders,
  checks: _checks,
  currentBranch,
  currentRole,
  currentUserName,
  onSaveProposal,
  onPostProposalToLedger,
  onToast,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'proposals' | 'ledger' | 'bir2307'>('proposals');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'proposed' | 'approved' | 'posted'>('all');
  const [selectedProposal, setSelectedProposal] = useState<PaymentMatchProposal | null>(null);
  const [certInputNumber, setCertInputNumber] = useState('');
  const [isCertModalOpen, setIsCertModalOpen] = useState(false);

  const roleDef = USER_ROLES[currentRole];
  const canApprove = roleDef.canApprovePayments;

  // Filter proposals by branch and search
  const filteredProposals = useMemo(() => {
    return proposals.filter((p) => {
      const matchesBranch = !currentBranch || p.branchId === currentBranch;
      const matchesStatus = statusFilter === 'all' || p.status === statusFilter;
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        p.paymentReference.toLowerCase().includes(q) ||
        p.payerCompany.toLowerCase().includes(q) ||
        p.payerName.toLowerCase().includes(q) ||
        p.allocations.some((a) => a.orderNumber.toLowerCase().includes(q) || (a.clientPoNumber && a.clientPoNumber.toLowerCase().includes(q))) ||
        (p.bir2307CertificateNumber && p.bir2307CertificateNumber.toLowerCase().includes(q));

      return matchesBranch && matchesStatus && matchesSearch;
    });
  }, [proposals, currentBranch, statusFilter, searchQuery]);

  // Filter ledger
  const filteredLedger = useMemo(() => {
    return ledgerEntries.filter((e) => {
      const matchesBranch = !currentBranch || e.branchId === currentBranch;
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        e.companyName.toLowerCase().includes(q) ||
        e.customerName.toLowerCase().includes(q) ||
        e.referenceNumber.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q);

      return matchesBranch && matchesSearch;
    });
  }, [ledgerEntries, currentBranch, searchQuery]);

  // Aggregate stats
  const totalSettledToday = useMemo(() => {
    return proposals
      .filter((p) => p.status === 'posted')
      .reduce((sum, p) => sum + p.totalAppliedAmount, 0);
  }, [proposals]);

  const totalWithholdingTaxCredit = useMemo(() => {
    return proposals
      .filter((p) => p.status === 'posted')
      .reduce((sum, p) => sum + p.totalWithholdingTax, 0);
  }, [proposals]);

  const pendingApprovalCount = useMemo(() => {
    return proposals.filter((p) => p.status === 'proposed' || p.status === 'approved').length;
  }, [proposals]);

  const handleApprove = async (proposal: PaymentMatchProposal) => {
    if (!canApprove) {
      onToast(`Role "${roleDef.label}" is not authorized to approve payments (Separation of Duties).`);
      return;
    }

    const approverName = currentUserName || roleDef.label;

    // Separation of duty check: Encoder cannot self-approve if first approval is by same person/role
    if (
      proposal.encodedBy.toLowerCase() === approverName.toLowerCase() ||
      proposal.encodedBy.toLowerCase().includes('sales encoder')
    ) {
      if (proposal.encodedBy.toLowerCase().includes(roleDef.label.toLowerCase())) {
        onToast('Separation of duties violation: Encoder cannot approve their own payment entry.');
        return;
      }
    }

    const { updatedProposal, newLedgerEntries } = postPaymentProposalToLedger(
      proposal,
      approverName,
      roleDef.label,
      ledgerEntries
    );

    if (newLedgerEntries.length > 0) {
      await onPostProposalToLedger(updatedProposal, newLedgerEntries);
      onToast(`Payment atomically posted to AR Ledger! Relieved ₱${updatedProposal.totalAppliedAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })} balance.`);
    } else {
      await onSaveProposal(updatedProposal, false);
      onToast(`First approval logged for high-value transaction (₱${proposal.paymentAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}). Awaiting second Four-Eyes manager signature.`);
    }
  };

  const handleAttachBir2307 = async () => {
    if (!selectedProposal || !certInputNumber.trim()) return;

    const updated: PaymentMatchProposal = {
      ...selectedProposal,
      bir2307Status: 'certificate_received',
      bir2307CertificateNumber: certInputNumber.trim(),
      bir2307ReceivedDate: new Date().toISOString().slice(0, 10),
      matchReason: `${selectedProposal.matchReason} (BIR Form 2307 certificate #${certInputNumber.trim()} verified on file).`,
    };

    await onSaveProposal(updated, false);
    setIsCertModalOpen(false);
    setSelectedProposal(null);
    setCertInputNumber('');
    onToast(`BIR Form 2307 certificate "${certInputNumber.trim()}" successfully registered to payment reference!`);
  };

  // Generate proposal for undeposited checks not yet in queue
  const handleScanNewCheckMatch = async (check: BankCheckRecord) => {
    const encoderLabel = currentUserName
      ? `${currentUserName} (${roleDef.label})`
      : `${roleDef.label} (${BRANCHES[currentBranch].name})`;
    const newProposal = generateProposalForCheck(check, salesOrders, encoderLabel);
    await onSaveProposal(newProposal, true);
    onToast(`Generated AI settlement match proposal for Check #${check.checkNumber}!`);
  };
  void handleScanNewCheckMatch;

  return (
    <div className="space-y-6">
      {/* Top Banner & Branch Scope Header */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-6 text-white shadow-md relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-10 -translate-y-10 w-72 h-72 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                Module 5: Payment-to-Invoice AR Clearing
              </span>
              <span className="text-xs text-slate-400">
                {BRANCHES[currentBranch].name} ({BRANCHES[currentBranch].code})
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              Accounts Receivable &amp; BIR 2307 Settlement
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-2xl">
              Strict payment-to-invoice reconciliation. AI proposes allocations with confidence scores; humans approve every centavo. Automated Philippine BIR Form 2307 (1% EWT) tax credit tracking.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="bg-white/10 backdrop-blur-md px-4 py-2.5 rounded-xl border border-white/10 text-right">
              <div className="text-[11px] uppercase tracking-wider text-slate-300 font-semibold">Active Role</div>
              <div className="text-sm font-bold text-white flex items-center justify-end gap-1.5 mt-0.5">
                <UserCheck className="w-4 h-4 text-emerald-400" />
                <span>{roleDef.label}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Financial KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6 pt-5 border-t border-white/10">
          <div className="bg-white/5 rounded-xl p-3 border border-white/5">
            <div className="text-xs text-slate-400 font-medium">Pending Settlements</div>
            <div className="text-xl font-extrabold text-amber-300 mt-0.5">
              {pendingApprovalCount} <span className="text-xs font-normal text-slate-400">awaiting review</span>
            </div>
          </div>

          <div className="bg-white/5 rounded-xl p-3 border border-white/5">
            <div className="text-xs text-slate-400 font-medium">Settled AR Collections</div>
            <div className="text-xl font-extrabold text-emerald-400 mt-0.5">
              ₱{totalSettledToday.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
            </div>
          </div>

          <div className="bg-white/5 rounded-xl p-3 border border-white/5">
            <div className="text-xs text-slate-400 font-medium">BIR 2307 Withholding Credits</div>
            <div className="text-xl font-extrabold text-indigo-300 mt-0.5">
              ₱{totalWithholdingTaxCredit.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
            </div>
          </div>
        </div>
      </div>

      {/* Sub-Tabs and Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveSubTab('proposals')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all cursor-pointer flex items-center gap-2 ${
              activeSubTab === 'proposals'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Receipt className="w-4 h-4" />
            <span>Matching Proposals</span>
            {pendingApprovalCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-400 text-amber-950">
                {pendingApprovalCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveSubTab('ledger')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all cursor-pointer flex items-center gap-2 ${
              activeSubTab === 'ledger'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Customer AR Ledger ({filteredLedger.length})</span>
          </button>

          <button
            onClick={() => setActiveSubTab('bir2307')}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all cursor-pointer flex items-center gap-2 ${
              activeSubTab === 'bir2307'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>BIR Form 2307 Certificates</span>
          </button>
        </div>

        {/* Search & Filters */}
        <div className="flex items-center gap-2 flex-1 sm:max-w-md justify-end">
          <div className="relative w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search reference, company, order #, or cert #..."
              className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
              >
                ✕
              </button>
            )}
          </div>

          {activeSubTab === 'proposals' && (
            <select
              value={statusFilter}
              onChange={(e: any) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl text-slate-700 font-medium focus:outline-hidden"
            >
              <option value="all">All Statuses</option>
              <option value="proposed">Proposed (Pending)</option>
              <option value="approved">First Approved</option>
              <option value="posted">Posted to Ledger</option>
            </select>
          )}
        </div>
      </div>

      {/* Main Tab Content */}
      {activeSubTab === 'proposals' && (
        <div className="space-y-4">
          {filteredProposals.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
              <Receipt className="w-12 h-12 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-800">No payment proposals found</h3>
              <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto mt-1">
                All checks and cash payments are reconciled, or no payments match the current filter.
              </p>
            </div>
          ) : (
            filteredProposals.map((prop) => {
              const isHighValue = prop.requiresFourEyesApproval;
              const hasBir2307 = prop.totalWithholdingTax > 0;

              return (
                <div
                  key={prop.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs hover:border-blue-300 transition-all space-y-4"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0 font-bold">
                        ₱
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-base">
                            {prop.paymentReference}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                            {BRANCHES[prop.branchId]?.name}
                          </span>
                          {prop.matchType === 'withholding_2307' && (
                            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                              <Sparkles className="w-3 h-3" />
                              Net of 1% BIR 2307
                            </span>
                          )}
                          {isHighValue && (
                            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                              <ShieldCheck className="w-3 h-3" />
                              Four-Eyes Approval (≥ ₱100k)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          Payer: <strong className="text-slate-800">{prop.payerCompany}</strong> ({prop.payerName}) • Encoded by: {prop.encodedBy}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 text-right">
                      <div>
                        <div className="text-xs text-slate-400 font-medium">Payment Received</div>
                        <div className="text-lg font-extrabold text-blue-700">
                          ₱{prop.paymentAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                        </div>
                      </div>

                      <div className="pl-3 border-l border-slate-100">
                        <div className="text-xs text-slate-400 font-medium">Confidence</div>
                        <div className="text-sm font-bold text-emerald-600">
                          {prop.matchConfidence}% Match
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Plain Language Rationale */}
                  <div className="bg-slate-50 rounded-xl p-3 text-xs text-slate-700 flex items-start gap-2.5 border border-slate-100">
                    <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-slate-900">AI Matching Rationale:</strong> {prop.matchReason}
                    </div>
                  </div>

                  {/* Proposed Allocations to Open Invoices */}
                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden text-xs">
                    <div className="bg-slate-100/80 px-4 py-2 font-semibold text-slate-700 grid grid-cols-12 gap-2">
                      <div className="col-span-3">Target Sales Order</div>
                      <div className="col-span-3">Client PO #</div>
                      <div className="col-span-2 text-right">Gross Order Total</div>
                      <div className="col-span-2 text-right">BIR 2307 (1% EWT)</div>
                      <div className="col-span-2 text-right">Cash Applied</div>
                    </div>

                    {prop.allocations.map((alloc) => (
                      <div key={alloc.orderId} className="px-4 py-3 border-t border-slate-100 grid grid-cols-12 gap-2 items-center font-medium">
                        <div className="col-span-3 font-bold text-blue-600">
                          {alloc.orderNumber}
                        </div>
                        <div className="col-span-3 text-slate-600">
                          {alloc.clientPoNumber || 'Direct Account'}
                        </div>
                        <div className="col-span-2 text-right font-semibold text-slate-800">
                          ₱{alloc.grossAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                        </div>
                        <div className="col-span-2 text-right text-indigo-700 font-semibold">
                          ₱{alloc.withholdingTaxAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                        </div>
                        <div className="col-span-2 text-right font-bold text-emerald-700">
                          ₱{alloc.appliedCashAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* BIR 2307 Certificate Status & Approvals */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                    <div className="flex items-center gap-3">
                      {hasBir2307 && (
                        prop.bir2307Status === 'certificate_received' ? (
                          <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-semibold bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                            <BadgeCheck className="w-4 h-4 text-emerald-600" />
                            <span>BIR 2307 On File: {prop.bir2307CertificateNumber}</span>
                          </div>
                        ) : (
                          <button
                            onClick={() => {
                              setSelectedProposal(prop);
                              setIsCertModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 text-xs text-amber-700 font-semibold bg-amber-50 hover:bg-amber-100 px-2.5 py-1 rounded-lg border border-amber-200 transition-colors cursor-pointer"
                          >
                            <FileText className="w-4 h-4 text-amber-600" />
                            <span>Attach BIR 2307 Certificate</span>
                          </button>
                        )
                      )}

                      {prop.status === 'posted' ? (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Posted to AR Ledger (Settled)</span>
                        </div>
                      ) : prop.firstApprover ? (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
                          <Clock className="w-4 h-4" />
                          <span>1st Signed by {prop.firstApprover} • Awaiting 2nd Signature</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg">
                          <Clock className="w-3.5 h-3.5" />
                          <span>Pending AR Approval</span>
                        </div>
                      )}
                    </div>

                    {/* Action Buttons */}
                    {prop.status !== 'posted' && (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleApprove(prop)}
                          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold text-white transition-all cursor-pointer flex items-center gap-2 ${
                            canApprove
                              ? 'bg-emerald-600 hover:bg-emerald-700 shadow-sm'
                              : 'bg-slate-300 cursor-not-allowed text-slate-500'
                          }`}
                          title={canApprove ? 'Approve and post to ledger' : 'Role not authorized to approve'}
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>{isHighValue && prop.firstApprover ? 'Sign 2nd Four-Eyes Approval' : 'Approve Settlement'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Customer AR Ledger Tab */}
      {activeSubTab === 'ledger' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Official Prime Choice AR Ledger</h3>
              <p className="text-xs text-slate-500 mt-0.5">Append-only double entry ledger. Invoices increase AR; payments &amp; BIR 2307 tax credits relieve AR.</p>
            </div>
            <span className="text-xs font-bold text-slate-600 bg-slate-100 px-3 py-1 rounded-lg">
              {BRANCHES[currentBranch].name}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Reference #</th>
                  <th className="py-3 px-4">Account / Company</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4 text-right">Debit (₱ Invoiced)</th>
                  <th className="py-3 px-4 text-right">Credit (₱ Relieved)</th>
                  <th className="py-3 px-4 text-right">Outstanding AR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLedger.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-medium text-slate-700">{entry.date}</td>
                    <td className="py-3 px-4 font-bold text-blue-600">{entry.referenceNumber}</td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{entry.companyName}</td>
                    <td className="py-3 px-4 text-slate-600 max-w-xs truncate">{entry.description}</td>
                    <td className="py-3 px-4 text-right font-semibold text-amber-700">
                      {entry.debit > 0 ? `₱${entry.debit.toLocaleString('en-PH', { minimumFractionDigits: 2 })}` : '-'}
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-emerald-700">
                      {entry.credit > 0 ? `₱${entry.credit.toLocaleString('en-PH', { minimumFractionDigits: 2 })}` : '-'}
                    </td>
                    <td className="py-3 px-4 text-right font-extrabold text-slate-900">
                      ₱{entry.balance.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* BIR 2307 Management Tab */}
      {activeSubTab === 'bir2307' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <h3 className="font-bold text-slate-900 text-base">BIR Form 2307 (Creditable Withholding Tax at Source)</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-2xl">
                Philippine top 20,000 corporate clients withhold 1% on supply of goods. Our system holds this as an authorized tax credit receivable until the physical or electronic BIR 2307 certificate is logged.
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-400 font-semibold">Standard Philippine EWT Rate</div>
              <div className="text-lg font-extrabold text-indigo-700">1.0% (Goods) / 2.0% (Services)</div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {proposals.filter((p) => p.totalWithholdingTax > 0).map((p) => (
              <div key={p.id} className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-slate-900 text-sm">{p.payerCompany}</div>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                    p.bir2307Status === 'certificate_received'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}>
                    {p.bir2307Status === 'certificate_received' ? 'Certificate On File' : 'Certificate Pending'}
                  </span>
                </div>

                <div className="text-xs text-slate-600">
                  Payment Reference: <strong>{p.paymentReference}</strong>
                </div>

                <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-200">
                  <span className="text-slate-500">Withholding Tax (1%):</span>
                  <span className="font-bold text-indigo-700">
                    ₱{p.totalWithholdingTax.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </span>
                </div>

                {p.bir2307CertificateNumber ? (
                  <div className="text-xs text-slate-500 bg-white p-2 rounded-lg border border-slate-200">
                    Certificate Number: <strong className="text-slate-800">{p.bir2307CertificateNumber}</strong>
                  </div>
                ) : (
                  <button
                    onClick={() => {
                      setSelectedProposal(p);
                      setIsCertModalOpen(true);
                    }}
                    className="w-full mt-2 py-1.5 px-3 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
                  >
                    Enter Certificate #
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal: Attach BIR 2307 Certificate */}
      {isCertModalOpen && selectedProposal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-600" />
                <span>Register BIR Form 2307 Certificate</span>
              </h3>
              <button
                onClick={() => {
                  setIsCertModalOpen(false);
                  setSelectedProposal(null);
                }}
                className="text-slate-400 hover:text-slate-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100">
              Client: <strong>{selectedProposal.payerCompany}</strong><br />
              Withholding Tax Credit: <strong className="text-indigo-700">₱{selectedProposal.totalWithholdingTax.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</strong>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Certificate Number (e.g. 2307-SM-2026-0041)
              </label>
              <input
                type="text"
                value={certInputNumber}
                onChange={(e) => setCertInputNumber(e.target.value)}
                placeholder="Enter BIR Form 2307 serial number..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setIsCertModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleAttachBir2307}
                disabled={!certInputNumber.trim()}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-xl transition-colors cursor-pointer"
              >
                Save &amp; Confirm Certificate
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
