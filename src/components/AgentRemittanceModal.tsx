/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Banknote,
  CheckCircle2,
  AlertTriangle,
  ArrowUpRight,
  Calculator,
  Building2,
} from 'lucide-react';
import {
  AgentCollectionRecord,
  AgentRemittanceBatch,
  CashDenominationRow,
  HANDOVER_METHOD_LABELS,
  PAYMENT_METHOD_LABELS,
  PH_CASH_DENOMINATIONS,
  RemittanceHandoverMethod,
} from '../types/agentPortal';
import { BRANCHES, BranchId } from '../types/branchesAndRoles';
import {
  buildNextRemittanceNumber,
  buildRemittanceTotals,
  computeDenominationTotal,
  createEmptyDenominationRows,
} from '../utils/agentPortalEngine';

interface AgentRemittanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  unremittedCollections: AgentCollectionRecord[];
  existingRemittances: AgentRemittanceBatch[];
  agentUid: string;
  agentName: string;
  territory?: string;
  branchId: BranchId;
  onSubmit: (batch: AgentRemittanceBatch) => Promise<void> | void;
}

const formatPhp = (amount: number): string =>
  `₱${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const AgentRemittanceModal: React.FC<AgentRemittanceModalProps> = ({
  isOpen,
  onClose,
  unremittedCollections,
  existingRemittances,
  agentUid,
  agentName,
  territory,
  branchId,
  onSubmit,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [remittanceDate, setRemittanceDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [selectedBranchId, setSelectedBranchId] = useState<BranchId>(branchId);
  const [handoverMethod, setHandoverMethod] = useState<RemittanceHandoverMethod>('cashier_desk');
  const [bankDepositReference, setBankDepositReference] = useState<string>('');
  const [denominations, setDenominations] = useState<CashDenominationRow[]>(
    createEmptyDenominationRows()
  );
  const [notes, setNotes] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIds(unremittedCollections.map((c) => c.id));
    setRemittanceDate(new Date().toISOString().slice(0, 10));
    setSelectedBranchId(branchId);
    setHandoverMethod('cashier_desk');
    setBankDepositReference('');
    setDenominations(createEmptyDenominationRows());
    setNotes('');
    setError('');
    setIsSubmitting(false);
  }, [isOpen, unremittedCollections, branchId]);

  const selectedCollections = useMemo(
    () => unremittedCollections.filter((c) => selectedIds.includes(c.id)),
    [unremittedCollections, selectedIds]
  );

  const totals = useMemo(
    () => buildRemittanceTotals(selectedCollections),
    [selectedCollections]
  );

  const denomResult = useMemo(
    () => computeDenominationTotal(denominations),
    [denominations]
  );

  const nextRemittanceNumber = useMemo(
    () => buildNextRemittanceNumber(existingRemittances, selectedBranchId),
    [existingRemittances, selectedBranchId]
  );

  const cashVariance =
    Math.round((denomResult.totalPhp - totals.totalCashAmount) * 100) / 100;

  if (!isOpen) return null;

  const toggleCollection = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const updateDenomCount = (denomination: number, rawVal: string) => {
    const count = Math.max(0, Math.floor(Number(rawVal) || 0));
    setDenominations((prev) =>
      prev.map((row) =>
        row.denomination === denomination
          ? { ...row, count, subtotal: Math.round(denomination * count * 100) / 100 }
          : row
      )
    );
  };

  const handleAutoFillDenominations = () => {
    let remaining = Math.floor(totals.totalCashAmount);
    const filled: CashDenominationRow[] = PH_CASH_DENOMINATIONS.map((denom) => {
      const count = Math.floor(remaining / denom);
      remaining -= count * denom;
      return {
        denomination: denom,
        count,
        subtotal: denom * count,
      };
    });
    setDenominations(filled);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (selectedCollections.length === 0) {
      setError('Select at least one unremitted receipt to include in this remittance batch.');
      return;
    }
    if (handoverMethod === 'bank_deposit' && !bankDepositReference.trim()) {
      setError('Please enter the validated bank deposit slip / reference number.');
      return;
    }

    // Use the owning agent of the selected collections if all match, otherwise active agent
    const primaryCol = selectedCollections[0];
    const resolvedAgentUid = primaryCol?.agentUid || agentUid;
    const resolvedAgentName = primaryCol?.agentName || agentName;
    const resolvedTerritory = primaryCol?.territory || territory;

    const nonZeroDenoms = denomResult.normalizedRows.filter((r) => r.count > 0);
    const nowIso = new Date().toISOString();

    const batch: AgentRemittanceBatch = {
      id: `rem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      remittanceNumber: nextRemittanceNumber,
      agentUid: resolvedAgentUid,
      agentName: resolvedAgentName,
      territory: resolvedTerritory || undefined,
      branchId: selectedBranchId,
      remittanceDate,
      handoverMethod,
      collectionIds: selectedCollections.map((c) => c.id),
      collectionCount: selectedCollections.length,
      totalCashAmount: totals.totalCashAmount,
      totalCheckAmount: totals.totalCheckAmount,
      totalTransferAmount: totals.totalTransferAmount,
      totalWithholdingTax: totals.totalWithholdingTax,
      totalRemittedAmount: totals.totalRemittedAmount,
      denominations:
        totals.totalCashAmount > 0 && nonZeroDenoms.length > 0 ? nonZeroDenoms : undefined,
      bankDepositReference:
        handoverMethod === 'bank_deposit' ? bankDepositReference.trim() : undefined,
      status: 'submitted',
      notes: notes.trim() || undefined,
      printCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      setIsSubmitting(true);
      await onSubmit(batch);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit remittance batch.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fadeIn">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="submit-remittance-title"
        className="bg-white rounded-2xl w-full max-w-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center">
              <ArrowUpRight className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3
                id="submit-remittance-title"
                className="font-display font-bold text-sm text-slate-900"
              >
                Submit Cash &amp; Check Remittance Turn-Over
              </h3>
              <p className="text-xs text-slate-500">
                Batch{' '}
                <span className="font-mono font-bold text-teal-700">{nextRemittanceNumber}</span>
                {' · '}
                {agentName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close remittance modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Unremitted Receipts Picker */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-800">
                Select Unremitted Field Receipts ({selectedIds.length} of{' '}
                {unremittedCollections.length})
              </span>
              {unremittedCollections.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.length === unremittedCollections.length
                        ? []
                        : unremittedCollections.map((c) => c.id)
                    )
                  }
                  className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                >
                  {selectedIds.length === unremittedCollections.length
                    ? 'Deselect All'
                    : 'Select All'}
                </button>
              )}
            </div>

            {unremittedCollections.length === 0 ? (
              <div className="p-6 text-center bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-500">
                No unremitted field receipts available. Record a collection first before submitting
                a remittance batch.
              </div>
            ) : (
              <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                {unremittedCollections.map((col) => {
                  const checked = selectedIds.includes(col.id);
                  return (
                    <label
                      key={col.id}
                      className={`px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs cursor-pointer transition-colors ${
                        checked ? 'bg-teal-50/40' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCollection(col.id)}
                          className="rounded border-slate-300 text-teal-600"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-900">
                              {col.receiptNumber}
                            </span>
                            <span className="text-slate-600 font-medium truncate">
                              {col.customerName}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {col.collectionDate} · {PAYMENT_METHOD_LABELS[col.paymentMethod]}
                            {col.checkNumber ? ` · Check #${col.checkNumber}` : ''}
                            {col.referenceNumber ? ` · Ref ${col.referenceNumber}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-bold text-slate-900 tabular-nums">
                          {formatPhp(col.amountCollected)}
                        </div>
                        {col.withholdingTaxAmount > 0 && (
                          <div className="text-[10px] font-mono text-indigo-600">
                            +{formatPhp(col.withholdingTaxAmount)} WHT
                          </div>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Remittance Breakdown Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <div className="text-[10px] text-slate-500">Cash</div>
              <div className="font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                {formatPhp(totals.totalCashAmount)}
              </div>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <div className="text-[10px] text-slate-500">Checks / PDC</div>
              <div className="font-mono font-bold text-blue-700 mt-0.5 tabular-nums">
                {formatPhp(totals.totalCheckAmount)}
              </div>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <div className="text-[10px] text-slate-500">Bank / E-Wallet</div>
              <div className="font-mono font-bold text-indigo-700 mt-0.5 tabular-nums">
                {formatPhp(totals.totalTransferAmount)}
              </div>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <div className="text-[10px] text-slate-500">BIR 2307 WHT</div>
              <div className="font-mono font-bold text-slate-700 mt-0.5 tabular-nums">
                {formatPhp(totals.totalWithholdingTax)}
              </div>
            </div>
            <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl col-span-2 sm:col-span-1">
              <div className="text-[10px] font-semibold text-teal-700">Total Turn-Over</div>
              <div className="font-mono font-bold text-teal-900 mt-0.5 tabular-nums">
                {formatPhp(totals.totalRemittedAmount)}
              </div>
            </div>
          </div>

          {/* Handover Details */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="rem-date"
                className="text-xs font-semibold text-slate-700 block mb-1"
              >
                Remittance Date
              </label>
              <input
                id="rem-date"
                type="date"
                required
                value={remittanceDate}
                onChange={(e) => setRemittanceDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-xl focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="rem-method"
                className="text-xs font-semibold text-slate-700 block mb-1"
              >
                Handover Channel
              </label>
              <select
                id="rem-method"
                value={handoverMethod}
                onChange={(e) => setHandoverMethod(e.target.value as RemittanceHandoverMethod)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:border-teal-600 focus:outline-none"
              >
                {(Object.keys(HANDOVER_METHOD_LABELS) as RemittanceHandoverMethod[]).map((m) => (
                  <option key={m} value={m}>
                    {HANDOVER_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="rem-branch"
                className="text-xs font-semibold text-slate-700 block mb-1"
              >
                Receiving Branch
              </label>
              <select
                id="rem-branch"
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value as BranchId)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:border-teal-600 focus:outline-none"
              >
                {(Object.keys(BRANCHES) as BranchId[]).map((bId) => (
                  <option key={bId} value={bId}>
                    {BRANCHES[bId].name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {handoverMethod === 'bank_deposit' && (
            <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl">
              <label
                htmlFor="rem-bank-ref"
                className="text-xs font-semibold text-blue-900 flex items-center gap-1.5 mb-1.5"
              >
                <Building2 className="w-3.5 h-3.5 text-blue-600" />
                <span>Validated Bank Deposit Slip Reference # *</span>
              </label>
              <input
                id="rem-bank-ref"
                type="text"
                required
                value={bankDepositReference}
                onChange={(e) => setBankDepositReference(e.target.value)}
                placeholder="e.g. MBTC-DVO-20260410-8831"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-blue-200 rounded-lg focus:border-blue-600 focus:outline-none"
              />
            </div>
          )}

          {/* PHP Cash Denomination Counter (shown when cash > 0) */}
          {totals.totalCashAmount > 0 && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  <Banknote className="w-4 h-4 text-emerald-600" />
                  <span>PHP Cash Denomination Count</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAutoFillDenominations}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg cursor-pointer"
                  >
                    <Calculator className="w-3 h-3" />
                    Auto-Fill Bills
                  </button>
                  <span
                    className={`text-xs font-mono font-bold px-2.5 py-1 rounded-lg ${
                      Math.abs(cashVariance) < 0.01
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    Counted: {formatPhp(denomResult.totalPhp)}
                    {Math.abs(cashVariance) >= 0.01
                      ? ` (${cashVariance > 0 ? '+' : ''}${formatPhp(cashVariance)})`
                      : ' · Matched'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {denominations.map((row) => (
                  <div
                    key={row.denomination}
                    className="bg-white border border-slate-200 rounded-lg p-2 text-xs"
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono font-bold text-slate-700">
                        ₱{row.denomination}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {row.subtotal > 0 ? formatPhp(row.subtotal) : '—'}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      aria-label={`Count of PHP ${row.denomination} bills or coins`}
                      value={row.count || ''}
                      onChange={(e) => updateDenomCount(row.denomination, e.target.value)}
                      placeholder="0"
                      className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Notes */}
          <div>
            <label htmlFor="rem-notes" className="text-xs font-semibold text-slate-700 block mb-1">
              Turn-Over Notes for Cashier
            </label>
            <textarea
              id="rem-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Sealed envelope count, attached BIR 2307 originals, check vault notes..."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:border-teal-600 focus:outline-none resize-none"
            />
          </div>

          {/* Actions */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || selectedCollections.length === 0}
              className="px-5 py-2.5 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-50 rounded-xl shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              {isSubmitting
                ? 'Submitting Batch...'
                : `Submit Remittance (${formatPhp(totals.totalRemittedAmount)})`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
