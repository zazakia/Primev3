import React, { useState, useMemo } from 'react';
import {
  CreditCard,
  Plus,
  Search,
  Filter,
  Download,
  Calendar,
  Building2,
  CheckCircle2,
  Clock,
  Printer,
  Sparkles,
  Eye,
  Trash2,
  ExternalLink,
  ArrowUpDown,
  X,
  FileCheck2,
} from 'lucide-react';
import { BankCheckRecord } from '../types/check';

interface CheckManagementViewProps {
  checks: BankCheckRecord[];
  onOpenScanCheck: () => void;
  onOpenDepositSlip: (selectedCheckIds?: string[]) => void;
  onSelectCheck: (check: BankCheckRecord) => void;
  onUpdateCheckStatus: (id: string, status: BankCheckRecord['status']) => void;
  onDeleteCheck: (id: string) => void;
  onOpenManualCheckModal: () => void;
}

export const CheckManagementView: React.FC<CheckManagementViewProps> = ({
  checks,
  onOpenScanCheck,
  onOpenDepositSlip,
  onSelectCheck,
  onUpdateCheckStatus,
  onDeleteCheck,
  onOpenManualCheckModal,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'undeposited' | 'deposited' | 'cleared' | 'bounced'>('all');
  const [bankFilter, setBankFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');
  const [selectedCheckIds, setSelectedCheckIds] = useState<string[]>([]);

  // Unique bank names for filter
  const uniqueBanks = useMemo(() => {
    const set = new Set<string>();
    checks.forEach((c) => {
      if (c.bankName) set.add(c.bankName);
    });
    return Array.from(set);
  }, [checks]);

  // Calculations for summary tiles
  const metrics = useMemo(() => {
    const undeposited = checks.filter((c) => c.status === 'undeposited');
    const deposited = checks.filter((c) => c.status === 'deposited');
    const cleared = checks.filter((c) => c.status === 'cleared');

    const undepositedTotal = undeposited.reduce((sum, c) => sum + (c.amount || 0), 0);
    const depositedTotal = deposited.reduce((sum, c) => sum + (c.amount || 0), 0);
    const clearedTotal = cleared.reduce((sum, c) => sum + (c.amount || 0), 0);

    return {
      undepositedCount: undeposited.length,
      undepositedTotal,
      depositedCount: deposited.length,
      depositedTotal,
      clearedTotal,
      grandTotal: checks.reduce((sum, c) => sum + (c.amount || 0), 0),
    };
  }, [checks]);

  // Filtered checks list
  const filteredChecks = useMemo(() => {
    return checks
      .filter((c) => {
        const q = searchQuery.toLowerCase().trim();
        const matchesQuery =
          !q ||
          c.checkNumber.toLowerCase().includes(q) ||
          (c.accountNumber && c.accountNumber.toLowerCase().includes(q)) ||
          c.payee.toLowerCase().includes(q) ||
          c.issuerName.toLowerCase().includes(q) ||
          c.bankName.toLowerCase().includes(q) ||
          c.branch.toLowerCase().includes(q) ||
          (c.remarks && c.remarks.toLowerCase().includes(q)) ||
          (c.amountInWords && c.amountInWords.toLowerCase().includes(q)) ||
          c.amount.toString().includes(q) ||
          c.checkDate.includes(q);

        const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
        const matchesBank = bankFilter === 'all' || c.bankName.toLowerCase() === bankFilter.toLowerCase();

        return matchesQuery && matchesStatus && matchesBank;
      })
      .sort((a, b) => {
        if (sortBy === 'date_desc') {
          return new Date(b.checkDate).getTime() - new Date(a.checkDate).getTime();
        }
        if (sortBy === 'date_asc') {
          return new Date(a.checkDate).getTime() - new Date(b.checkDate).getTime();
        }
        if (sortBy === 'amount_desc') {
          return b.amount - a.amount;
        }
        if (sortBy === 'amount_asc') {
          return a.amount - b.amount;
        }
        return 0;
      });
  }, [checks, searchQuery, statusFilter, bankFilter, sortBy]);

  // Bulk check selection
  const handleSelectCheck = (id: string) => {
    setSelectedCheckIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleSelectAllFiltered = () => {
    const ids = filteredChecks.map((c) => c.id);
    setSelectedCheckIds(ids);
  };

  const handleClearSelection = () => {
    setSelectedCheckIds([]);
  };

  return (
    <div className="space-y-6">
      {/* Top Search Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search checks by drawer name, company, payee, check #, account #, or bank..."
              className="w-full pl-10 pr-9 py-2.5 text-xs sm:text-sm bg-slate-50 hover:bg-white focus:bg-white border border-slate-300 focus:border-blue-900 rounded-xl transition-all outline-none focus:ring-2 focus:ring-blue-900/15 text-slate-900 placeholder:text-slate-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded-md cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* Status Filter */}
            <div className="flex items-center gap-1.5 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-medium text-slate-500">Status:</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="bg-transparent font-semibold text-slate-800 outline-none cursor-pointer"
              >
                <option value="all">All Statuses ({checks.length})</option>
                <option value="undeposited">Undeposited ({metrics.undepositedCount})</option>
                <option value="deposited">Deposited ({metrics.depositedCount})</option>
                <option value="cleared">Cleared</option>
                <option value="bounced">Bounced</option>
              </select>
            </div>

            {/* Bank Filter */}
            {uniqueBanks.length > 0 && (
              <div className="flex items-center gap-1.5 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                <span className="font-medium text-slate-500">Bank:</span>
                <select
                  value={bankFilter}
                  onChange={(e) => setBankFilter(e.target.value)}
                  className="bg-transparent font-semibold text-slate-800 outline-none cursor-pointer max-w-[140px] truncate"
                >
                  <option value="all">All Banks</option>
                  {uniqueBanks.map((bank) => (
                    <option key={bank} value={bank}>{bank}</option>
                  ))}
                </select>
              </div>
            )}

            {searchQuery && (
              <span className="px-2.5 py-1.5 bg-blue-50 text-blue-900 text-xs font-semibold rounded-lg border border-blue-100 whitespace-nowrap">
                {filteredChecks.length} {filteredChecks.length === 1 ? 'check' : 'checks'} found
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Top Banner & KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Undeposited Checks Box (Primary Focus) */}
        <div className="p-5 bg-gradient-to-br from-amber-50 to-orange-50/50 rounded-2xl border border-amber-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-amber-800">
              <span className="flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-amber-600" />
                Undeposited Checks
              </span>
              <span className="bg-amber-200 text-amber-900 px-2 py-0.5 rounded-full text-[11px] font-mono">
                {metrics.undepositedCount}
              </span>
            </div>
            <div className="text-2xl font-bold font-mono text-amber-950 mt-2 tabular-nums">
              ₱{metrics.undepositedTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <p className="text-xs text-amber-700/90 mt-1">
              Awaiting Metrobank deposit slip clearing
            </p>
          </div>

          <button
            type="button"
            onClick={() => onOpenDepositSlip(selectedCheckIds.length > 0 ? selectedCheckIds : undefined)}
            disabled={metrics.undepositedCount === 0}
            className="mt-4 w-full py-2 px-3 text-xs font-bold text-white bg-blue-900 hover:bg-blue-800 active:bg-blue-950 rounded-xl shadow-sm transition-colors flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            <Printer className="w-3.5 h-3.5" />
            Create Deposit Slip
          </button>
        </div>

        {/* Deposited Checks */}
        <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-blue-600" />
              Deposited (In Clearing)
            </div>
            <div className="text-2xl font-bold font-mono text-slate-900 mt-2 tabular-nums">
              ₱{metrics.depositedTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {metrics.depositedCount} checks submitted to bank
            </p>
          </div>
          <div className="text-xs font-medium text-blue-700 mt-4 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
            Subject to 1-2 banking clearing days
          </div>
        </div>

        {/* Total Checks Processed */}
        <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <CreditCard className="w-4 h-4 text-indigo-600" />
              Total Check Volume
            </div>
            <div className="text-2xl font-bold font-mono text-indigo-950 mt-2 tabular-nums">
              ₱{metrics.grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Across all {checks.length} recorded bank checks
            </p>
          </div>
          <div className="text-xs text-slate-500 mt-4 font-mono">
            Avg Check: ₱{checks.length ? Math.round(metrics.grandTotal / checks.length).toLocaleString() : '0'}
          </div>
        </div>

        {/* Fast Action Capture Card */}
        <div className="p-5 bg-blue-900 text-white rounded-2xl shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-200">
              <Sparkles className="w-4 h-4 text-amber-300" />
              AI Check Scanner
            </div>
            <h3 className="font-display font-bold text-lg text-white mt-1">
              Capture Bank Check
            </h3>
            <p className="text-xs text-blue-200/90 mt-1 leading-relaxed">
              Scan written or printed checks from Metrobank, BDO, BPI, and Philippine banks.
            </p>
          </div>

          <div className="flex items-center gap-2 mt-4">
            <button
              onClick={onOpenScanCheck}
              className="flex-1 py-2 px-3 text-xs font-bold text-blue-950 bg-white hover:bg-blue-50 rounded-xl shadow-xs transition-colors flex items-center justify-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-900" />
              Scan Check
            </button>
            <button
              onClick={onOpenManualCheckModal}
              title="Add manual check entry"
              className="py-2 px-3 text-xs font-semibold text-blue-100 hover:text-white bg-blue-800/80 hover:bg-blue-800 rounded-xl transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Check Ledger Table Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Table Controls Bar */}
        <div className="p-4 border-b border-slate-200 bg-slate-50/60 space-y-3">
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            {/* Search Box */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search check #, payee, drawer, or drawee bank..."
                className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-900 focus:ring-2 focus:ring-blue-900/15"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filter Dropdowns */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Bank Filter */}
              {uniqueBanks.length > 0 && (
                <select
                  value={bankFilter}
                  onChange={(e) => setBankFilter(e.target.value)}
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-blue-900"
                >
                  <option value="all">All Drawee Banks</option>
                  {uniqueBanks.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              )}

              {/* Sort By Dropdown */}
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-blue-900"
              >
                <option value="date_desc">Check Date: Newest</option>
                <option value="date_asc">Check Date: Oldest</option>
                <option value="amount_desc">Amount: Highest First</option>
                <option value="amount_asc">Amount: Lowest First</option>
              </select>

              {/* Action Buttons */}
              <button
                type="button"
                onClick={() => onOpenDepositSlip(selectedCheckIds.length > 0 ? selectedCheckIds : undefined)}
                className="px-3.5 py-2 text-xs font-bold text-white bg-[#002b66] hover:bg-[#003882] rounded-lg shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-orange-300" />
                <span>Print Deposit Slip</span>
              </button>
            </div>
          </div>

          {/* Status Tabs Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-200/60 text-xs">
            <div className="flex items-center gap-1">
              <button
                onClick={() => setStatusFilter('all')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  statusFilter === 'all'
                    ? 'bg-blue-900 text-white font-semibold'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                All Checks ({checks.length})
              </button>
              <button
                onClick={() => setStatusFilter('undeposited')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 ${
                  statusFilter === 'undeposited'
                    ? 'bg-amber-500 text-white font-bold'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                <span>Undeposited</span>
                <span className="text-[10px] bg-amber-100 text-amber-900 px-1.5 py-0.2 rounded-full font-bold">
                  {metrics.undepositedCount}
                </span>
              </button>
              <button
                onClick={() => setStatusFilter('deposited')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  statusFilter === 'deposited'
                    ? 'bg-blue-900 text-white font-semibold'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                Deposited ({metrics.depositedCount})
              </button>
              <button
                onClick={() => setStatusFilter('cleared')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  statusFilter === 'cleared'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                Cleared
              </button>
            </div>

            {/* Bulk Selection Actions */}
            <div className="flex items-center gap-2 text-slate-500">
              {selectedCheckIds.length > 0 ? (
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-blue-900 font-mono text-xs">
                    {selectedCheckIds.length} checks selected
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenDepositSlip(selectedCheckIds)}
                    className="px-2.5 py-1 text-xs font-bold text-white bg-[#002b66] hover:bg-blue-800 rounded-md transition-colors inline-flex items-center gap-1 shadow-2xs cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-orange-300" />
                    <span>Print Deposit Slip ({selectedCheckIds.length})</span>
                  </button>
                  <button
                    onClick={handleClearSelection}
                    className="text-xs text-slate-400 hover:text-slate-700 underline ml-1"
                  >
                    Clear
                  </button>
                </div>
              ) : (
                <button
                  onClick={handleSelectAllFiltered}
                  className="text-xs text-slate-500 hover:text-slate-900"
                >
                  Select all ({filteredChecks.length})
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Checks Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[10px] tracking-wider">
                <th className="py-3 px-4 w-10 text-center">
                  <input
                    type="checkbox"
                    checked={
                      filteredChecks.length > 0 &&
                      filteredChecks.every((c) => selectedCheckIds.includes(c.id))
                    }
                    onChange={(e) => {
                      if (e.target.checked) handleSelectAllFiltered();
                      else handleClearSelection();
                    }}
                    className="rounded text-blue-900 focus:ring-blue-900 cursor-pointer"
                  />
                </th>
                <th className="py-3 px-4">Check Number &amp; Bank</th>
                <th className="py-3 px-4">Payee &amp; Issuer</th>
                <th className="py-3 px-4 text-right">Amount (PHP ₱)</th>
                <th className="py-3 px-4">Check Date</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredChecks.length > 0 ? (
                filteredChecks.map((check) => {
                  const isSelected = selectedCheckIds.includes(check.id);
                  return (
                    <tr
                      key={check.id}
                      onClick={() => onSelectCheck(check)}
                      className={`hover:bg-blue-50/40 cursor-pointer transition-colors group ${
                        isSelected ? 'bg-blue-50/20' : ''
                      }`}
                    >
                      {/* Checkbox */}
                      <td
                        className="py-3.5 px-4 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleSelectCheck(check.id)}
                          className="rounded text-blue-900 focus:ring-blue-900 cursor-pointer"
                        />
                      </td>

                      {/* Check Number & Bank */}
                      <td className="py-3.5 px-4">
                        <div className="font-mono font-bold text-sm text-slate-900 group-hover:text-blue-900 transition-colors">
                          {check.checkNumber}
                        </div>
                        <div className="text-slate-600 text-[11px] font-medium flex items-center gap-1 mt-0.5">
                          <Building2 className="w-3 h-3 text-slate-400" />
                          <span>{check.bankName}</span>
                        </div>
                        {check.branch && (
                          <div className="text-slate-400 text-[10px] truncate max-w-[200px]">
                            {check.branch}
                          </div>
                        )}
                      </td>

                      {/* Payee & Issuer */}
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900 truncate max-w-[220px]">
                          {check.payee}
                        </div>
                        <div className="text-slate-500 text-[11px] truncate max-w-[220px] mt-0.5">
                          From: <span className="font-medium text-slate-700">{check.issuerName}</span>
                        </div>
                        {check.remarks && (
                          <div className="text-slate-400 text-[10px] italic truncate max-w-[220px]">
                            "{check.remarks}"
                          </div>
                        )}
                      </td>

                      {/* Amount in PHP */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                          ₱{check.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">PHP (Philippine Peso)</div>
                      </td>

                      {/* Check Date */}
                      <td className="py-3.5 px-4">
                        <div className="font-mono font-medium text-slate-800">
                          {check.checkDate}
                        </div>
                        <div className="text-slate-400 text-[10px]">
                          Rec: {new Date(check.createdAt).toLocaleDateString()}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4">
                        {check.status === 'undeposited' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                            <Clock className="w-3 h-3 text-amber-600" />
                            Undeposited
                          </span>
                        )}
                        {check.status === 'deposited' && (
                          <div>
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-900 border border-blue-200">
                              <Building2 className="w-3 h-3 text-blue-700" />
                              Deposited
                            </span>
                            {check.depositDate && (
                              <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                                {check.depositDate}
                              </div>
                            )}
                          </div>
                        )}
                        {check.status === 'cleared' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            Cleared
                          </span>
                        )}
                        {check.status === 'bounced' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                            Bounced / Void
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          {check.status === 'undeposited' ? (
                            <button
                              type="button"
                              onClick={() => onOpenDepositSlip([check.id])}
                              className="px-2.5 py-1 text-[11px] font-bold text-[#002b66] hover:text-white bg-blue-50 hover:bg-[#002b66] border border-blue-200 rounded-md transition-colors inline-flex items-center gap-1 cursor-pointer"
                              title="Create and print Metrobank deposit slip for this check"
                            >
                              <Printer className="w-3 h-3 text-[#002b66]" />
                              <span>Deposit Slip</span>
                            </button>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onOpenDepositSlip([check.id])}
                                className="px-2 py-1 text-[11px] font-medium text-slate-700 hover:text-blue-900 hover:bg-blue-50 border border-slate-200 rounded-md transition-colors inline-flex items-center gap-1 cursor-pointer"
                                title="View or reprint deposit slip"
                              >
                                <Printer className="w-3 h-3 text-slate-500" />
                                <span>Slip</span>
                              </button>
                              {check.status === 'deposited' && (
                                <button
                                  type="button"
                                  onClick={() => onUpdateCheckStatus(check.id, 'cleared')}
                                  className="px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 rounded"
                                  title="Mark as cleared by bank"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => onSelectCheck(check)}
                            className="p-1.5 text-slate-400 hover:text-blue-900 rounded"
                            title="View check details & image"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => onDeleteCheck(check.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded"
                            title="Delete check"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    <CreditCard className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                    <h4 className="font-semibold text-slate-800 text-sm mb-1">
                      No bank checks match your search or filter
                    </h4>
                    <p className="text-xs text-slate-400 max-w-sm mx-auto mb-4">
                      Scan a bank check (Metrobank, BDO, BPI) or add a manual check entry.
                    </p>
                    <button
                      onClick={onOpenScanCheck}
                      className="px-4 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-xl transition-colors inline-flex items-center gap-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Scan Bank Check Now
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 text-slate-500 text-xs flex items-center justify-between">
          <span>
            Showing <strong className="text-slate-800">{filteredChecks.length}</strong> of{' '}
            <strong className="text-slate-800">{checks.length}</strong> bank checks
          </span>
          <span className="text-[11px] text-slate-400">
            Select checks and click "Metrobank Deposit Slip" to batch into Philippine clearing slips
          </span>
        </div>
      </div>
    </div>
  );
};
