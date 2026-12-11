/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Wallet,
  Banknote,
  FileCheck2,
  Building2,
  Smartphone,
  CheckCircle2,
  AlertCircle,
  Receipt,
} from 'lucide-react';
import { CustomerRecord } from '../types/customer';
import {
  AgentCollectionRecord,
  CollectionPaymentMethod,
  CustomerArAgingSummary,
  PAYMENT_METHOD_LABELS,
} from '../types/agentPortal';
import { BRANCHES, BranchId } from '../types/branchesAndRoles';
import { WorkspaceMemberRecord } from '../services/firestoreErpService';
import { buildNextReceiptNumber } from '../utils/agentPortalEngine';

interface AgentCollectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  customers: CustomerRecord[];
  customerArMap: Record<string, CustomerArAgingSummary>;
  existingCollections: AgentCollectionRecord[];
  workspaceMembers: WorkspaceMemberRecord[];
  currentAgentUid: string;
  currentAgentName: string;
  currentTerritory?: string;
  activeBranchId: BranchId;
  canChooseAgent?: boolean;
  preselectedCustomerId?: string | null;
  onSubmit: (record: AgentCollectionRecord) => Promise<void> | void;
}

const formatPhp = (amount: number): string =>
  `₱${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const AgentCollectionModal: React.FC<AgentCollectionModalProps> = ({
  isOpen,
  onClose,
  customers,
  customerArMap,
  existingCollections,
  workspaceMembers,
  currentAgentUid,
  currentAgentName,
  currentTerritory,
  activeBranchId,
  canChooseAgent = false,
  preselectedCustomerId = null,
  onSubmit,
}) => {
  const [customerId, setCustomerId] = useState<string>('');
  const [agentUid, setAgentUid] = useState<string>(currentAgentUid);
  const [branchId, setBranchId] = useState<BranchId>(activeBranchId);
  const [collectionDate, setCollectionDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [paymentMethod, setPaymentMethod] = useState<CollectionPaymentMethod>('cash');
  const [amountInput, setAmountInput] = useState<string>('');
  const [whtInput, setWhtInput] = useState<string>('');
  const [bir2307Cert, setBir2307Cert] = useState<string>('');
  const [bankName, setBankName] = useState<string>('');
  const [checkNumber, setCheckNumber] = useState<string>('');
  const [checkDate, setCheckDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [referenceNumber, setReferenceNumber] = useState<string>('');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [notes, setNotes] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    const initialCustomerId =
      preselectedCustomerId || (customers.length === 1 ? customers[0].id : '');
    setCustomerId(initialCustomerId);
    setAgentUid(currentAgentUid);
    const pickedCust = customers.find((c) => c.id === initialCustomerId);
    setBranchId(pickedCust?.assignedBranchId || activeBranchId);
    setCollectionDate(new Date().toISOString().slice(0, 10));
    setPaymentMethod('cash');
    setAmountInput('');
    setWhtInput('');
    setBir2307Cert('');
    setBankName('');
    setCheckNumber('');
    setCheckDate(new Date().toISOString().slice(0, 10));
    setReferenceNumber('');
    setSelectedOrderIds([]);
    setNotes('');
    setError('');
    setIsSaving(false);
  }, [isOpen, preselectedCustomerId, customers, currentAgentUid, activeBranchId]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === customerId) || null,
    [customers, customerId]
  );

  const selectedArSummary = selectedCustomer ? customerArMap[selectedCustomer.id] : undefined;

  const activeAgents = useMemo(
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

  const resolvedAgent = useMemo(() => {
    const member = activeAgents.find((m) => m.uid === agentUid);
    return {
      uid: member?.uid || currentAgentUid,
      name: member?.displayName || currentAgentName,
      territory: member?.territory || currentTerritory || selectedCustomer?.assignedTerritory || '',
    };
  }, [activeAgents, agentUid, currentAgentUid, currentAgentName, currentTerritory, selectedCustomer]);

  const nextReceiptNumber = useMemo(
    () => buildNextReceiptNumber(existingCollections, branchId),
    [existingCollections, branchId]
  );

  const amountNum = Math.max(0, Number(amountInput) || 0);
  const whtNum = Math.max(0, Number(whtInput) || 0);
  const totalArCredit = Math.round((amountNum + whtNum) * 100) / 100;

  if (!isOpen) return null;

  const toggleOrderId = (orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  };

  const handleApplySelectedOrdersTotal = () => {
    if (!selectedArSummary) return;
    const sum = selectedArSummary.openOrders
      .filter((o) => selectedOrderIds.includes(o.id))
      .reduce((acc, o) => acc + o.totalAmount, 0);
    if (sum > 0) {
      setAmountInput(sum.toFixed(2));
      setError('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!selectedCustomer) {
      setError('Please select a customer account.');
      return;
    }
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setError('Amount collected must be greater than ₱0.00.');
      return;
    }
    if (paymentMethod === 'check') {
      if (!bankName.trim() || !checkNumber.trim()) {
        setError('Bank Name and Check Number are required for check collections.');
        return;
      }
    }
    if ((paymentMethod === 'bank_transfer' || paymentMethod === 'ewallet') && !referenceNumber.trim()) {
      setError('Please enter the bank transfer or e-wallet transaction reference number.');
      return;
    }

    const linkedOrderNumbers = (selectedArSummary?.openOrders || [])
      .filter((o) => selectedOrderIds.includes(o.id))
      .map((o) => o.orderNumber);

    const nowIso = new Date().toISOString();
    const record: AgentCollectionRecord = {
      id: `col_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      receiptNumber: nextReceiptNumber,
      agentUid: resolvedAgent.uid,
      agentName: resolvedAgent.name,
      territory: resolvedAgent.territory || undefined,
      customerId: selectedCustomer.id,
      customerName: selectedCustomer.fullName,
      branchId,
      collectionDate,
      paymentMethod,
      amountCollected: Math.round(amountNum * 100) / 100,
      withholdingTaxAmount: Math.round(whtNum * 100) / 100,
      totalArCredit,
      bankName: paymentMethod === 'check' || paymentMethod === 'bank_transfer' ? bankName.trim() || undefined : undefined,
      checkNumber: paymentMethod === 'check' ? checkNumber.trim() : undefined,
      checkDate: paymentMethod === 'check' ? checkDate || collectionDate : undefined,
      referenceNumber:
        paymentMethod === 'bank_transfer' || paymentMethod === 'ewallet'
          ? referenceNumber.trim()
          : undefined,
      linkedSalesOrderIds: selectedOrderIds.length > 0 ? selectedOrderIds : undefined,
      linkedOrderNumbers: linkedOrderNumbers.length > 0 ? linkedOrderNumbers : undefined,
      bir2307CertificateNumber: bir2307Cert.trim() || undefined,
      status: 'collected',
      notes: notes.trim() || undefined,
      printCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      setIsSaving(true);
      await onSubmit(record);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save payment collection.');
    } finally {
      setIsSaving(false);
    }
  };

  const methodOptions: Array<{
    id: CollectionPaymentMethod;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'cash', label: 'Cash', icon: <Banknote className="w-4 h-4" /> },
    { id: 'check', label: 'Check / PDC', icon: <FileCheck2 className="w-4 h-4" /> },
    { id: 'bank_transfer', label: 'Bank Transfer', icon: <Building2 className="w-4 h-4" /> },
    { id: 'ewallet', label: 'GCash / Maya', icon: <Smartphone className="w-4 h-4" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fadeIn">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="record-collection-title"
        className="bg-white rounded-2xl w-full max-w-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
              <Wallet className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3
                id="record-collection-title"
                className="font-display font-bold text-sm text-slate-900"
              >
                Record Field Payment Collection
              </h3>
              <p className="text-xs text-slate-500">
                Provisional Receipt{' '}
                <span className="font-mono font-bold text-emerald-700">{nextReceiptNumber}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close collection modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Customer & Agent Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="col-customer-select"
                className="text-xs font-semibold text-slate-700 block mb-1"
              >
                Customer Account <span className="text-rose-500">*</span>
              </label>
              <select
                id="col-customer-select"
                required
                value={customerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setCustomerId(id);
                  setSelectedOrderIds([]);
                  const c = customers.find((item) => item.id === id);
                  if (c?.assignedBranchId) setBranchId(c.assignedBranchId);
                }}
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:border-emerald-600 focus:outline-none"
              >
                <option value="">Select customer...</option>
                {customers.map((c) => {
                  const ar = customerArMap[c.id]?.outstandingArBalance || 0;
                  return (
                    <option key={c.id} value={c.id}>
                      {c.fullName} {ar > 0 ? `(AR: ${formatPhp(ar)})` : '(Clear)'}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label
                htmlFor="col-date-input"
                className="text-xs font-semibold text-slate-700 block mb-1"
              >
                Collection Date <span className="text-rose-500">*</span>
              </label>
              <input
                id="col-date-input"
                type="date"
                required
                value={collectionDate}
                onChange={(e) => setCollectionDate(e.target.value)}
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl font-mono focus:border-emerald-600 focus:outline-none"
              />
            </div>

            {canChooseAgent && (
              <div>
                <label
                  htmlFor="col-agent-select"
                  className="text-xs font-semibold text-slate-700 block mb-1"
                >
                  Collecting Sales Agent
                </label>
                <select
                  id="col-agent-select"
                  value={agentUid}
                  onChange={(e) => setAgentUid(e.target.value)}
                  className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:border-emerald-600 focus:outline-none"
                >
                  {activeAgents.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.displayName} ({m.role})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label
                htmlFor="col-branch-select"
                className="text-xs font-semibold text-slate-700 block mb-1"
              >
                Branch / Hub
              </label>
              <select
                id="col-branch-select"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value as BranchId)}
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:border-emerald-600 focus:outline-none"
              >
                {(Object.keys(BRANCHES) as BranchId[]).map((bId) => (
                  <option key={bId} value={bId}>
                    {BRANCHES[bId].name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Live Customer AR Snapshot + Open Orders Selector */}
          {selectedCustomer && selectedArSummary && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-slate-500">Outstanding AR: </span>
                  <span className="font-mono font-bold text-slate-900">
                    {formatPhp(selectedArSummary.outstandingArBalance)}
                  </span>
                  {selectedArSummary.overdueAmount > 0 && (
                    <span className="ml-2 text-rose-600 font-semibold">
                      ({formatPhp(selectedArSummary.overdueAmount)} overdue)
                    </span>
                  )}
                </div>
                {selectedArSummary.outstandingArBalance > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmountInput(selectedArSummary.outstandingArBalance.toFixed(2))}
                    className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                  >
                    Fill Full AR Balance
                  </button>
                )}
              </div>

              {selectedArSummary.openOrders.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Link Open Invoices / Sales Orders (Optional)
                    </span>
                    {selectedOrderIds.length > 0 && (
                      <button
                        type="button"
                        onClick={handleApplySelectedOrdersTotal}
                        className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                      >
                        Use Selected Total ({selectedOrderIds.length})
                      </button>
                    )}
                  </div>
                  <div className="max-h-32 overflow-y-auto divide-y divide-slate-200 bg-white rounded-lg border border-slate-200">
                    {selectedArSummary.openOrders.map((o) => {
                      const checked = selectedOrderIds.includes(o.id);
                      return (
                        <label
                          key={o.id}
                          className="px-3 py-1.5 flex items-center justify-between text-xs hover:bg-slate-50 cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleOrderId(o.id)}
                              className="rounded border-slate-300 text-emerald-600"
                            />
                            <span className="font-mono font-semibold text-slate-800">
                              {o.orderNumber}
                            </span>
                            <span className="text-slate-400 text-[11px]">{o.orderDate}</span>
                            {o.ageDays > 30 && (
                              <span className="text-[10px] font-semibold text-rose-600">
                                {o.ageDays}d
                              </span>
                            )}
                          </div>
                          <span className="font-mono font-bold text-slate-900 shrink-0">
                            {formatPhp(o.totalAmount)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Payment Method Selector */}
          <div>
            <span className="text-xs font-semibold text-slate-700 block mb-2">
              Payment Method <span className="text-rose-500">*</span>
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {methodOptions.map((opt) => {
                const active = paymentMethod === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPaymentMethod(opt.id)}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      active
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-900 ring-1 ring-emerald-500/30'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Amounts & BIR 2307 */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="col-amount-input"
                className="text-xs font-semibold text-slate-700 block mb-1"
              >
                Amount Collected (PHP ₱) <span className="text-rose-500">*</span>
              </label>
              <input
                id="col-amount-input"
                type="number"
                required
                min={0.01}
                step={0.01}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-2 text-sm font-mono font-bold bg-white border border-slate-300 rounded-xl focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="col-wht-input"
                className="text-xs font-semibold text-slate-700 block mb-1"
              >
                BIR 2307 WHT (Optional)
              </label>
              <input
                id="col-wht-input"
                type="number"
                min={0}
                step={0.01}
                value={whtInput}
                onChange={(e) => setWhtInput(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="col-2307-cert"
                className="text-xs font-semibold text-slate-700 block mb-1"
              >
                BIR 2307 Cert #
              </label>
              <input
                id="col-2307-cert"
                type="text"
                value={bir2307Cert}
                onChange={(e) => setBir2307Cert(e.target.value)}
                placeholder="e.g. CWT-2026-0812"
                className="w-full px-3 py-2 text-xs sm:text-sm font-mono bg-white border border-slate-300 rounded-xl focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Method-Specific Details */}
          {paymentMethod === 'check' && (
            <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-xl space-y-3">
              <div className="text-xs font-bold text-blue-900 flex items-center gap-1.5">
                <FileCheck2 className="w-4 h-4 text-blue-600" />
                <span>Check Details (Auto-Logs to Bank Checks Ledger under Agent Custody)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Issuing Bank <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="BDO / BPI / Metrobank"
                    className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Check Number <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={checkNumber}
                    onChange={(e) => setCheckNumber(e.target.value)}
                    placeholder="e.g. 0004829104"
                    className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Check / PDC Date
                  </label>
                  <input
                    type="date"
                    value={checkDate}
                    onChange={(e) => setCheckDate(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {(paymentMethod === 'bank_transfer' || paymentMethod === 'ewallet') && (
            <div className="p-4 bg-indigo-50/70 border border-indigo-200 rounded-xl grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  {paymentMethod === 'bank_transfer' ? 'Receiving Bank' : 'E-Wallet Provider'}
                </label>
                <input
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder={paymentMethod === 'bank_transfer' ? 'Metrobank / BDO' : 'GCash / Maya'}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Transaction Reference # <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Instapay / PESONet / Ref No."
                  className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Notes */}
          <div>
            <label htmlFor="col-notes" className="text-xs font-semibold text-slate-700 block mb-1">
              Collection Remarks &amp; Field Notes
            </label>
            <textarea
              id="col-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Counter receipt #, store contact person, partial payment notes..."
              className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-xl focus:border-emerald-600 focus:outline-none resize-none"
            />
          </div>

          {/* Computed AR Credit Summary Strip */}
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-emerald-900">
              <Receipt className="w-4 h-4 text-emerald-600" />
              <span>
                Total AR Credit ({PAYMENT_METHOD_LABELS[paymentMethod]} + BIR 2307)
              </span>
            </div>
            <span className="font-mono font-bold text-base text-emerald-800 tabular-nums">
              {formatPhp(totalArCredit)}
            </span>
          </div>

          {/* Actions */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              {isSaving ? 'Saving Receipt...' : `Issue Receipt ${nextReceiptNumber}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
