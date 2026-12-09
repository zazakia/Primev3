import React, { useState } from 'react';
import {
  X,
  CreditCard,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Printer,
  Trash2,
  Edit2,
  Check,
  ExternalLink,
  DollarSign,
  FileText,
  User,
} from 'lucide-react';
import { BankCheckRecord } from '../types/check';

interface CheckDetailDrawerProps {
  check: BankCheckRecord | null;
  onClose: () => void;
  onUpdateStatus: (id: string, status: BankCheckRecord['status']) => void;
  onDelete: (id: string) => void;
  onOpenDepositSlip: (checkIds: string[]) => void;
  onOpenDocumentPreview?: (dataUrl: string, fileName: string) => void;
}

export const CheckDetailDrawer: React.FC<CheckDetailDrawerProps> = ({
  check,
  onClose,
  onUpdateStatus,
  onDelete,
  onOpenDepositSlip,
  onOpenDocumentPreview,
}) => {
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<boolean>(false);

  if (!check) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col border-l border-slate-200 overflow-hidden animate-slideIn">
        {/* Drawer Header */}
        <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono font-bold text-blue-900 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                CHECK #{check.checkNumber}
              </span>
              <span className="text-slate-300">·</span>
              <span className="text-xs text-slate-500 font-medium">Philippine Commercial Check</span>
            </div>
            <h2 className="font-display font-bold text-lg text-slate-900 mt-1">
              ₱{check.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </h2>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => {
                onClose();
                onOpenDepositSlip([check.id]);
              }}
              title="Print Metrobank Deposit Slip"
              className="px-2.5 py-1.5 text-blue-900 hover:bg-blue-50 border border-blue-200 rounded-lg transition-colors inline-flex items-center gap-1 text-xs font-semibold"
            >
              <Printer className="w-4 h-4 text-blue-800" />
              <span>Deposit Slip</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-200 rounded-lg transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Status Alert Bar */}
          <div className="flex items-center justify-between p-4 rounded-xl border bg-slate-50">
            <div>
              <span className="text-xs font-bold uppercase text-slate-500 block">Check Status</span>
              <div className="mt-1 flex items-center gap-2">
                {check.status === 'undeposited' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
                    <Clock className="w-3.5 h-3.5 text-amber-700" />
                    Undeposited
                  </span>
                )}
                {check.status === 'deposited' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-900 border border-blue-300">
                    <Building2 className="w-3.5 h-3.5 text-blue-700" />
                    Deposited (In Clearing)
                  </span>
                )}
                {check.status === 'cleared' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-900 border border-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    Cleared by Bank
                  </span>
                )}
                {check.status === 'bounced' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-900 border border-rose-300">
                    Bounced / Void
                  </span>
                )}
              </div>
            </div>

            {/* Quick Transition Controls */}
            <div className="flex items-center gap-1.5">
              {check.status === 'undeposited' && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDepositSlip([check.id]);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-lg shadow-sm"
                >
                  Generate Deposit Slip
                </button>
              )}
              {check.status === 'deposited' && (
                <button
                  type="button"
                  onClick={() => onUpdateStatus(check.id, 'cleared')}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                >
                  Mark Cleared
                </button>
              )}
              {check.status !== 'undeposited' && (
                <button
                  type="button"
                  onClick={() => onUpdateStatus(check.id, 'undeposited')}
                  className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-300 rounded"
                >
                  Revert to Undeposited
                </button>
              )}
            </div>
          </div>

          {/* Attached Check Scan Preview */}
          {check.sourceDocument && (
            <div className="p-4 bg-slate-900 text-white rounded-xl border border-slate-800">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-blue-400" />
                  Original Check Scan Audit
                </span>
                {check.confidenceScore && (
                  <span className="text-xs font-mono font-bold text-emerald-400">
                    {check.confidenceScore}% OCR certainty
                  </span>
                )}
              </div>

              {check.sourceDocument.previewDataUrl && (
                <div className="relative aspect-[16/7] bg-slate-950 rounded-lg overflow-hidden mb-3 border border-slate-800 group">
                  <img
                    src={check.sourceDocument.previewDataUrl}
                    alt={check.sourceDocument.fileName}
                    className="w-full h-full object-contain"
                  />
                  {onOpenDocumentPreview && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenDocumentPreview(
                          check.sourceDocument!.previewDataUrl!,
                          check.sourceDocument!.fileName
                        )
                      }
                      className="absolute inset-0 bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-xs font-semibold text-white"
                    >
                      <ExternalLink className="w-4 h-4" />
                      View High-Resolution Check
                    </button>
                  )}
                </div>
              )}

              <div className="text-xs text-slate-400 flex items-center justify-between font-mono text-[11px]">
                <span className="truncate max-w-[200px]">{check.sourceDocument.fileName}</span>
                <span>{new Date(check.sourceDocument.scannedAt).toLocaleDateString()}</span>
              </div>
            </div>
          )}

          {/* Complete Check Breakdown Details */}
          <div className="space-y-4 text-xs">
            <h3 className="font-bold uppercase tracking-wider text-slate-500">
              Check Specifications
            </h3>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
              <div>
                <span className="text-slate-500 block">Drawee Bank &amp; Branch</span>
                <span className="font-bold text-slate-900 text-sm">{check.bankName}</span>
                {check.branch && (
                  <span className="text-slate-600 block text-xs mt-0.5">{check.branch}</span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                <div>
                  <span className="text-slate-500 block">Check Number</span>
                  <span className="font-mono font-bold text-blue-900 text-sm">
                    {check.checkNumber}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Check Date</span>
                  <span className="font-mono font-bold text-slate-800">{check.checkDate}</span>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200">
                <span className="text-slate-500 block">Drawer Account Number</span>
                <span className="font-mono text-slate-900 font-semibold">
                  {check.accountNumber || 'N/A'}
                </span>
              </div>
            </div>

            {/* Financial Details */}
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
              <div>
                <span className="text-slate-500 block">Check Amount</span>
                <span className="font-mono text-xl font-extrabold text-blue-900">
                  ₱{check.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <div className="text-slate-700 italic text-[11px] mt-1 bg-white p-2 rounded border border-slate-200">
                  "{check.amountInWords}"
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200">
                <span className="text-slate-500 block">Pay to the Order of (Payee)</span>
                <span className="font-bold text-slate-900">{check.payee}</span>
              </div>

              <div className="pt-2 border-t border-slate-200">
                <span className="text-slate-500 block">Drawer / Signatory</span>
                <span className="font-semibold text-slate-900">{check.issuerName}</span>
              </div>

              {check.remarks && (
                <div className="pt-2 border-t border-slate-200">
                  <span className="text-slate-500 block">Memo / Notation</span>
                  <p className="text-slate-800 italic mt-0.5">{check.remarks}</p>
                </div>
              )}
            </div>

            {/* Deposit Slip Link if Deposited */}
            {check.depositSlipId && (
              <div className="p-3 bg-blue-50 text-blue-900 rounded-xl border border-blue-200 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider block text-blue-800">
                    Linked Deposit Slip Reference
                  </span>
                  <span className="font-mono font-bold">{check.depositSlipId}</span>
                </div>
                {check.depositDate && (
                  <span className="font-mono text-[11px] text-blue-700">
                    Deposited on {check.depositDate}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          {!showDeleteConfirm ? (
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              className="text-xs text-rose-600 hover:text-rose-700 font-medium inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Check
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-xs text-rose-600 font-medium">Delete this check?</span>
              <button
                type="button"
                onClick={() => {
                  onDelete(check.id);
                  onClose();
                }}
                className="px-2.5 py-1 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md"
              >
                Yes, Delete
              </button>
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white border border-slate-300 rounded-lg shadow-sm"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
