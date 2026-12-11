import React, { useState, useMemo } from 'react';
import {
  Search,
  Plus,
  Download,
  Filter,
  FileText,
  Trash2,
  Eye,
  Mail,
  Phone,
  CreditCard,
  Sparkles,
  ArrowUpDown,
  Calendar,
  X,
  RotateCcw,
  UserCheck,
  Wallet,
  Briefcase,
  AlertTriangle,
} from 'lucide-react';
import { CustomerRecord } from '../types/customer';
import { CustomerArAgingSummary, COLLECTION_FREQUENCY_LABELS } from '../types/agentPortal';
import { WorkspaceMemberRecord } from '../services/firestoreErpService';

interface CustomerTableProps {
  customers: CustomerRecord[];
  onSelectCustomer: (customer: CustomerRecord) => void;
  onDeleteCustomer: (id: string) => void;
  onOpenScan: () => void;
  onOpenManualModal: () => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  workspaceMembers?: WorkspaceMemberRecord[];
  customerArMap?: Record<string, CustomerArAgingSummary>;
  canManageAssignments?: boolean;
  canDeleteCustomers?: boolean;
  onQuickAssignAgent?: (customer: CustomerRecord, agentUid: string) => void;
  onOpenAgentPortal?: (agentUid?: string) => void;
  onRecordCollectionForCustomer?: (customer: CustomerRecord) => void;
}

type DateFilterOption = 'all' | 'today' | 'last_7_days' | 'last_30_days' | 'custom';
type SortOption = 'date_desc' | 'date_asc' | 'name_asc' | 'name_desc' | 'ar_desc';

const formatPhp = (amount: number): string =>
  `₱${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const CustomerTable: React.FC<CustomerTableProps> = ({
  customers,
  onSelectCustomer,
  onDeleteCustomer,
  onOpenScan,
  onOpenManualModal,
  onExportCsv,
  onExportJson,
  workspaceMembers = [],
  customerArMap = {},
  canManageAssignments = false,
  canDeleteCustomers = true,
  onQuickAssignAgent,
  onOpenAgentPortal,
  onRecordCollectionForCustomer,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dateFilter, setDateFilter] = useState<DateFilterOption>('all');
  const [customDate, setCustomDate] = useState<string>('');
  const [selectedIdType, setSelectedIdType] = useState<string>('all');
  const [selectedAgentFilter, setSelectedAgentFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');

  const assignableMembers = useMemo(() => {
    return workspaceMembers
      .filter((m) => m.status !== 'suspended')
      .sort((a, b) => {
        if (a.role === 'agent' && b.role !== 'agent') return -1;
        if (a.role !== 'agent' && b.role === 'agent') return 1;
        return a.displayName.localeCompare(b.displayName);
      });
  }, [workspaceMembers]);

  // Derive unique ID types from records
  const availableIdTypes = useMemo(() => {
    const types = new Set<string>();
    customers.forEach((c) => {
      if (c.idType) types.add(c.idType);
    });
    return Array.from(types);
  }, [customers]);

  // Date match checker
  const checkDateMatch = (createdAtStr: string): boolean => {
    if (dateFilter === 'all') return true;
    const recordDate = new Date(createdAtStr);
    const now = new Date();

    if (dateFilter === 'today') {
      return (
        recordDate.getFullYear() === now.getFullYear() &&
        recordDate.getMonth() === now.getMonth() &&
        recordDate.getDate() === now.getDate()
      );
    }

    if (dateFilter === 'last_7_days') {
      const sevenDaysAgo = new Date(now.getTime() - 7 * 86400000);
      sevenDaysAgo.setHours(0, 0, 0, 0);
      return recordDate >= sevenDaysAgo;
    }

    if (dateFilter === 'last_30_days') {
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400000);
      thirtyDaysAgo.setHours(0, 0, 0, 0);
      return recordDate >= thirtyDaysAgo;
    }

    if (dateFilter === 'custom' && customDate) {
      const recordYmd = new Date(recordDate.getTime() - recordDate.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10);
      return recordYmd === customDate;
    }

    return true;
  };

  // Filter and sort customers
  const filteredCustomers = useMemo(() => {
    return customers
      .filter((c) => {
        const query = searchQuery.toLowerCase().trim();
        const matchesQuery =
          !query ||
          c.fullName.toLowerCase().includes(query) ||
          c.email.toLowerCase().includes(query) ||
          c.phone.toLowerCase().includes(query) ||
          c.idNumber.toLowerCase().includes(query) ||
          (c.idType && c.idType.toLowerCase().includes(query)) ||
          c.city.toLowerCase().includes(query) ||
          c.streetAddress.toLowerCase().includes(query) ||
          (c.assignedAgentName && c.assignedAgentName.toLowerCase().includes(query)) ||
          (c.assignedTerritory && c.assignedTerritory.toLowerCase().includes(query)) ||
          (c.notes && c.notes.toLowerCase().includes(query)) ||
          (c.documentSummary && c.documentSummary.toLowerCase().includes(query)) ||
          (c.dateOfBirth && c.dateOfBirth.toLowerCase().includes(query)) ||
          new Date(c.createdAt).toLocaleDateString().toLowerCase().includes(query);

        const matchesDate = checkDateMatch(c.createdAt);

        const matchesType =
          selectedIdType === 'all' ||
          (c.idType && c.idType.toLowerCase() === selectedIdType.toLowerCase());

        const matchesAgent =
          selectedAgentFilter === 'all' ||
          (selectedAgentFilter === 'unassigned'
            ? !c.assignedAgentUid
            : c.assignedAgentUid === selectedAgentFilter);

        return matchesQuery && matchesDate && matchesType && matchesAgent;
      })
      .sort((a, b) => {
        if (sortBy === 'date_desc') {
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        } else if (sortBy === 'date_asc') {
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        } else if (sortBy === 'name_asc') {
          return a.fullName.localeCompare(b.fullName);
        } else if (sortBy === 'name_desc') {
          return b.fullName.localeCompare(a.fullName);
        } else if (sortBy === 'ar_desc') {
          const arA = customerArMap[a.id]?.outstandingArBalance || 0;
          const arB = customerArMap[b.id]?.outstandingArBalance || 0;
          return arB - arA;
        }
        return 0;
      });
  }, [customers, searchQuery, dateFilter, customDate, selectedIdType, selectedAgentFilter, sortBy, customerArMap]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    dateFilter !== 'all' ||
    customDate !== '' ||
    selectedIdType !== 'all' ||
    selectedAgentFilter !== 'all';

  const handleClearFilters = () => {
    setSearchQuery('');
    setDateFilter('all');
    setCustomDate('');
    setSelectedIdType('all');
    setSelectedAgentFilter('all');
    setSortBy('date_desc');
  };

  const avgConfidence = useMemo(() => {
    const scored = customers.filter((c) => typeof c.confidenceScore === 'number');
    if (scored.length === 0) return null;
    const total = scored.reduce((sum, c) => sum + (c.confidenceScore || 0), 0);
    return Math.round(total / scored.length);
  }, [customers]);

  const assignmentStats = useMemo(() => {
    let assigned = 0;
    let totalAr = 0;
    let overdueAr = 0;
    for (const c of customers) {
      if (c.assignedAgentUid) assigned += 1;
      const summary = customerArMap[c.id];
      if (summary) {
        totalAr += summary.outstandingArBalance;
        overdueAr += summary.overdueAmount;
      }
    }
    return {
      assigned,
      unassigned: customers.length - assigned,
      totalAr,
      overdueAr,
    };
  }, [customers, customerArMap]);

  return (
    <div className="space-y-4">
      {/* Top Search & Quick Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search clients by name, company, assigned agent, territory, TIN / ID #, email, or phone..."
              className="w-full pl-10 pr-9 py-2.5 text-xs sm:text-sm bg-slate-50 hover:bg-white focus:bg-white border border-slate-300 focus:border-indigo-600 rounded-xl transition-all outline-none focus:ring-2 focus:ring-indigo-500/20 text-slate-900 placeholder:text-slate-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded-md cursor-pointer"
                title="Clear search"
                aria-label="Clear customer search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* Assigned Agent Filter */}
            <div className="flex items-center gap-1.5 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
              <UserCheck className="w-3.5 h-3.5 text-teal-600" />
              <span className="font-medium text-slate-500">Agent:</span>
              <select
                value={selectedAgentFilter}
                onChange={(e) => setSelectedAgentFilter(e.target.value)}
                aria-label="Filter by assigned agent"
                className="bg-transparent font-semibold text-slate-800 outline-none cursor-pointer max-w-[160px] truncate"
              >
                <option value="all">All Accounts</option>
                <option value="unassigned">Unassigned ({assignmentStats.unassigned})</option>
                {assignableMembers.map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.displayName} {m.territory ? `· ${m.territory}` : ''}
                  </option>
                ))}
              </select>
            </div>

            {onOpenAgentPortal && (
              <button
                type="button"
                onClick={() => onOpenAgentPortal(selectedAgentFilter !== 'all' && selectedAgentFilter !== 'unassigned' ? selectedAgentFilter : undefined)}
                className="px-3.5 py-2 text-xs font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Briefcase className="w-3.5 h-3.5" />
                Agent Portal &amp; Assignments
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 bg-white rounded-xl border border-slate-200">
          <div className="text-xs font-medium text-slate-500">Total Customer Accounts</div>
          <div className="text-2xl font-bold font-display text-slate-900 mt-1 tabular-nums">
            {customers.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            <span className="font-semibold text-teal-700">{assignmentStats.assigned} assigned</span>
            {' · '}
            <span className={assignmentStats.unassigned > 0 ? 'font-semibold text-amber-600' : ''}>
              {assignmentStats.unassigned} unassigned
            </span>
          </div>
        </div>

        <div className="p-4 bg-white rounded-xl border border-slate-200">
          <div className="text-xs font-medium text-slate-500">Total Customer AR Balance</div>
          <div className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
            {formatPhp(assignmentStats.totalAr)}
          </div>
          <div className="text-xs mt-1">
            {assignmentStats.overdueAr > 0 ? (
              <span className="text-rose-600 font-semibold">
                {formatPhp(assignmentStats.overdueAr)} overdue (&gt;30d)
              </span>
            ) : (
              <span className="text-emerald-600 font-medium">All accounts current</span>
            )}
          </div>
        </div>

        <div className="p-4 bg-white rounded-xl border border-slate-200">
          <div className="text-xs font-medium text-slate-500">OCR Extraction Accuracy</div>
          <div className="text-2xl font-bold font-mono text-emerald-600 mt-1 tabular-nums">
            {avgConfidence !== null ? `${avgConfidence}%` : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-1">Average confidence across scans</div>
        </div>

        <div className="p-4 bg-white rounded-xl border border-slate-200 flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-medium text-slate-500">Document Ingestion</div>
            <div className="text-lg font-bold font-display text-indigo-600 mt-1">
              AI Intake Scan
            </div>
            <div className="text-xs text-slate-500 mt-0.5">Scan IDs &amp; client forms</div>
          </div>
          <button
            type="button"
            onClick={onOpenScan}
            className="px-3 py-2 text-xs font-semibold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            New Scan
          </button>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
        {/* Table Controls Bar */}
        <div className="p-4 border-b border-slate-200 flex flex-col gap-3 bg-slate-50/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Filter Dropdowns */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <div className="relative">
                  <select
                    value={dateFilter}
                    onChange={(e) => {
                      const val = e.target.value as DateFilterOption;
                      setDateFilter(val);
                      if (val !== 'custom') setCustomDate('');
                    }}
                    aria-label="Filter by date added"
                    className={`pl-8 pr-7 py-2 text-xs bg-white border rounded-lg text-slate-700 focus:outline-none focus:border-indigo-600 appearance-none font-medium cursor-pointer ${
                      dateFilter !== 'all' ? 'border-indigo-400 ring-1 ring-indigo-400/20 text-indigo-900 bg-indigo-50/30' : 'border-slate-300'
                    }`}
                  >
                    <option value="all">All Dates</option>
                    <option value="today">Added Today</option>
                    <option value="last_7_days">Past 7 Days</option>
                    <option value="last_30_days">Past 30 Days</option>
                    <option value="custom">Specific Date...</option>
                  </select>
                  <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <span className="text-[10px] text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">▼</span>
                </div>

                {dateFilter === 'custom' && (
                  <div className="relative flex items-center">
                    <input
                      type="date"
                      value={customDate}
                      onChange={(e) => setCustomDate(e.target.value)}
                      className="px-2.5 py-1.5 text-xs bg-white border border-indigo-400 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono"
                    />
                    {customDate && (
                      <button
                        type="button"
                        onClick={() => setCustomDate('')}
                        className="ml-1 p-1 text-slate-400 hover:text-slate-600 rounded"
                        title="Clear date"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {availableIdTypes.length > 0 && (
                <div className="relative">
                  <select
                    value={selectedIdType}
                    onChange={(e) => setSelectedIdType(e.target.value)}
                    aria-label="Filter by document type"
                    className={`pl-8 pr-7 py-2 text-xs bg-white border rounded-lg text-slate-700 focus:outline-none focus:border-indigo-600 appearance-none font-medium cursor-pointer ${
                      selectedIdType !== 'all' ? 'border-indigo-400 ring-1 ring-indigo-400/20 text-indigo-900 bg-indigo-50/30' : 'border-slate-300'
                    }`}
                  >
                    <option value="all">All Document Types</option>
                    {availableIdTypes.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <span className="text-[10px] text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">▼</span>
                </div>
              )}

              <div className="relative">
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  aria-label="Sort customers"
                  className="pl-8 pr-7 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-indigo-600 appearance-none font-medium cursor-pointer"
                >
                  <option value="date_desc">Date: Newest First</option>
                  <option value="date_asc">Date: Oldest First</option>
                  <option value="ar_desc">AR Balance: Highest First</option>
                  <option value="name_asc">Name: A → Z</option>
                  <option value="name_desc">Name: Z → A</option>
                </select>
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <span className="text-[10px] text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">▼</span>
              </div>
            </div>

            {/* Export & Manual Entry Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onExportCsv}
                title="Download customer data as CSV spreadsheet"
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                CSV
              </button>
              <button
                type="button"
                onClick={onExportJson}
                title="Download customer data as JSON"
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                JSON
              </button>
              <button
                type="button"
                onClick={onOpenManualModal}
                className="px-3 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Manual Entry
              </button>
            </div>
          </div>

          {/* Active Filters Summary Bar */}
          {hasActiveFilters && (
            <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-200/60 text-slate-600">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-slate-700">Active filters:</span>
                {searchQuery && (
                  <span className="inline-flex items-center gap-1 bg-white px-2 py-0.5 rounded border border-slate-200 text-slate-800">
                    Query: "{searchQuery}"
                    <button type="button" onClick={() => setSearchQuery('')} className="hover:text-rose-500 ml-0.5">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {selectedAgentFilter !== 'all' && (
                  <span className="inline-flex items-center gap-1 bg-white px-2 py-0.5 rounded border border-teal-200 text-teal-800">
                    Agent:{' '}
                    {selectedAgentFilter === 'unassigned'
                      ? 'Unassigned'
                      : assignableMembers.find((m) => m.uid === selectedAgentFilter)?.displayName || selectedAgentFilter}
                    <button type="button" onClick={() => setSelectedAgentFilter('all')} className="hover:text-rose-500 ml-0.5">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {dateFilter !== 'all' && (
                  <span className="inline-flex items-center gap-1 bg-white px-2 py-0.5 rounded border border-slate-200 text-slate-800">
                    Date: {dateFilter === 'today' ? 'Today' : dateFilter === 'last_7_days' ? 'Past 7 Days' : dateFilter === 'last_30_days' ? 'Past 30 Days' : customDate || 'Selected Day'}
                    <button type="button" onClick={() => { setDateFilter('all'); setCustomDate(''); }} className="hover:text-rose-500 ml-0.5">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {selectedIdType !== 'all' && (
                  <span className="inline-flex items-center gap-1 bg-white px-2 py-0.5 rounded border border-slate-200 text-slate-800">
                    Type: {selectedIdType}
                    <button type="button" onClick={() => setSelectedIdType('all')} className="hover:text-rose-500 ml-0.5">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                <span className="text-slate-400">·</span>
                <span className="font-semibold text-indigo-600">
                  {filteredCustomers.length} {filteredCustomers.length === 1 ? 'match' : 'matches'}
                </span>
              </div>

              <button
                type="button"
                onClick={handleClearFilters}
                className="text-xs text-indigo-600 hover:text-indigo-800 font-medium inline-flex items-center gap-1 hover:underline ml-auto cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Clear all filters
              </button>
            </div>
          )}
        </div>

        {/* Customer Data Grid */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[10px] tracking-wider">
                <th className="px-4 py-3">Customer &amp; ID</th>
                <th className="px-4 py-3">Assigned Agent &amp; Route</th>
                <th className="px-4 py-3 text-right">Live AR Balance</th>
                <th className="px-4 py-3">Contact Details</th>
                <th className="px-4 py-3">Address</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCustomers.length > 0 ? (
                filteredCustomers.map((customer) => {
                  const arSummary = customerArMap[customer.id];
                  const arBalance = arSummary?.outstandingArBalance || 0;
                  const overdue = arSummary?.overdueAmount || 0;

                  return (
                    <tr
                      key={customer.id}
                      onClick={() => onSelectCustomer(customer)}
                      className="hover:bg-indigo-50/40 cursor-pointer transition-colors group"
                    >
                      {/* Customer Name & Document */}
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-slate-900 text-sm group-hover:text-indigo-600 transition-colors">
                          {customer.fullName}
                        </div>
                        <div className="text-slate-500 text-[11px] flex items-center gap-1.5 mt-0.5">
                          <CreditCard className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{customer.idType || 'Standard ID'}</span>
                          {customer.idNumber && (
                            <span className="font-mono text-slate-700 bg-slate-100 px-1.5 py-0.2 rounded">
                              {customer.idNumber}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Assigned Agent & Territory */}
                      <td
                        className="px-4 py-3.5"
                        onClick={(e) => {
                          if (canManageAssignments && onQuickAssignAgent) e.stopPropagation();
                        }}
                      >
                        {canManageAssignments && onQuickAssignAgent ? (
                          <div className="space-y-1 max-w-[200px]">
                            <select
                              value={customer.assignedAgentUid || ''}
                              onChange={(e) => onQuickAssignAgent(customer, e.target.value)}
                              aria-label={`Assign agent for ${customer.fullName}`}
                              className={`w-full px-2 py-1 text-xs rounded-lg border font-medium outline-none cursor-pointer ${
                                customer.assignedAgentUid
                                  ? 'bg-teal-50/70 border-teal-200 text-teal-900'
                                  : 'bg-amber-50/70 border-amber-200 text-amber-800'
                              }`}
                            >
                              <option value="">Unassigned</option>
                              {assignableMembers.map((m) => (
                                <option key={m.uid} value={m.uid}>
                                  {m.displayName}
                                </option>
                              ))}
                            </select>
                            {(customer.assignedTerritory || customer.collectionFrequency) && (
                              <div className="text-[10px] text-slate-500 truncate">
                                {[
                                  customer.assignedTerritory,
                                  customer.collectionFrequency
                                    ? COLLECTION_FREQUENCY_LABELS[customer.collectionFrequency]
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )}
                          </div>
                        ) : customer.assignedAgentName ? (
                          <div>
                            <div className="inline-flex items-center gap-1 font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-md text-[11px]">
                              <UserCheck className="w-3 h-3 text-teal-600" />
                              <span>{customer.assignedAgentName}</span>
                            </div>
                            {customer.assignedTerritory && (
                              <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[180px]">
                                {customer.assignedTerritory}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                            Unassigned
                          </span>
                        )}
                      </td>

                      {/* Live AR Balance */}
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className={`font-mono font-bold text-xs tabular-nums ${arBalance > 0 ? 'text-slate-900' : 'text-emerald-700'}`}>
                          {formatPhp(arBalance)}
                        </div>
                        {overdue > 0 ? (
                          <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-600 mt-0.5">
                            <AlertTriangle className="w-3 h-3" />
                            <span>{formatPhp(overdue)} overdue</span>
                          </div>
                        ) : arSummary && arSummary.pendingUnverifiedCollections > 0 ? (
                          <div className="text-[10px] text-amber-600 font-medium mt-0.5">
                            {formatPhp(arSummary.pendingUnverifiedCollections)} pending remit
                          </div>
                        ) : (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {arSummary?.openOrdersCount || 0} open SO
                          </div>
                        )}
                      </td>

                      {/* Contact Details */}
                      <td className="px-4 py-3.5">
                        {customer.email ? (
                          <div className="text-slate-800 flex items-center gap-1.5">
                            <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate max-w-[170px]">{customer.email}</span>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">No email</span>
                        )}
                        {customer.phone && (
                          <div className="text-slate-500 font-mono text-[11px] flex items-center gap-1.5 mt-0.5">
                            <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>{customer.phone}</span>
                          </div>
                        )}
                      </td>

                      {/* Address */}
                      <td className="px-4 py-3.5">
                        <div className="text-slate-800 truncate max-w-[180px]">
                          {customer.streetAddress || 'No street listed'}
                        </div>
                        <div className="text-slate-500 text-[11px] truncate max-w-[180px]">
                          {[customer.city, customer.stateOrProvince, customer.postalCode]
                            .filter(Boolean)
                            .join(', ') || 'Location pending'}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div
                          className="inline-flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {onRecordCollectionForCustomer && (
                            <button
                              type="button"
                              onClick={() => onRecordCollectionForCustomer(customer)}
                              className="p-1.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                              title={`Record payment collection for ${customer.fullName}`}
                              aria-label={`Record payment collection for ${customer.fullName}`}
                            >
                              <Wallet className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectCustomer(customer)}
                            className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                            title={`View details for ${customer.fullName}`}
                            aria-label={`View details for ${customer.fullName}`}
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {canDeleteCustomers && (
                            <button
                              type="button"
                              onClick={() => onDeleteCustomer(customer.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                              title={`Delete ${customer.fullName}`}
                              aria-label={`Delete ${customer.fullName}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center">
                    <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                      <FileText className="w-6 h-6" />
                    </div>
                    <h4 className="font-semibold text-slate-900 text-sm mb-1">
                      {hasActiveFilters
                        ? 'No customers match your filters'
                        : 'No customer records found'}
                    </h4>
                    <p className="text-xs text-slate-500 mb-4 max-w-sm mx-auto">
                      {hasActiveFilters
                        ? 'Try clearing your search query, agent filter, or date range.'
                        : 'Scan a written document, intake sheet, or photo ID to convert and encode customer data.'}
                    </p>
                    {hasActiveFilters ? (
                      <button
                        type="button"
                        onClick={handleClearFilters}
                        className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset All Filters
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onOpenScan}
                        className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Scan Document Now
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Info */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 text-slate-500 text-xs flex items-center justify-between">
          <span>
            Showing <strong className="text-slate-800">{filteredCustomers.length}</strong> of{' '}
            <strong className="text-slate-800">{customers.length}</strong> customers
            {hasActiveFilters && ' (filtered)'}
          </span>
          <span className="text-[11px] text-slate-400">
            Click any row to view profile, AR aging, and agent route
          </span>
        </div>
      </div>
    </div>
  );
};

