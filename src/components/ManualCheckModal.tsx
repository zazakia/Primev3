import React, { useState } from 'react';
import { X, CreditCard, Building2, Check } from 'lucide-react';
import { BankCheckRecord } from '../types/check';
import { numberToWordsPHP } from '../utils/checkStorage';

interface ManualCheckModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: Omit<BankCheckRecord, 'id' | 'createdAt' | 'updatedAt'>) => void;
}

export const ManualCheckModal: React.FC<ManualCheckModalProps> = ({
  isOpen,
  onClose,
  onSave,
}) => {
  const [bankName, setBankName] = useState<string>('Metropolitan Bank and Trust Company (Metrobank)');
  const [branch, setBranch] = useState<string>('Makati Main Branch');
  const [checkNumber, setCheckNumber] = useState<string>('');
  const [accountNumber, setAccountNumber] = useState<string>('');
  const [checkDate, setCheckDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [payee, setPayee] = useState<string>('PRIME CHOICE MARKETING CORPORATION');
  const [amount, setAmount] = useState<string>('');
  const [amountInWords, setAmountInWords] = useState<string>('');
  const [issuerName, setIssuerName] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');
  const [error, setError] = useState<string>('');

  if (!isOpen) return null;

  const handleAmountChange = (val: string) => {
    setAmount(val);
    const num = parseFloat(val);
    if (!isNaN(num) && num > 0) {
      setAmountInWords(numberToWordsPHP(num));
    } else {
      setAmountInWords('');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkNumber.trim()) {
      setError('Check number is required.');
      return;
    }
    const num = parseFloat(amount);
    if (isNaN(num) || num <= 0) {
      setError('Please provide a valid check amount.');
      return;
    }
    if (!payee.trim()) {
      setError('Payee name is required.');
      return;
    }

    onSave({
      bankName: bankName.trim(),
      branch: branch.trim(),
      checkNumber: checkNumber.trim(),
      accountNumber: accountNumber.trim(),
      checkDate,
      payee: payee.trim(),
      amount: num,
      amountInWords: amountInWords || numberToWordsPHP(num),
      issuerName: issuerName.trim() || 'Account Drawer',
      status: 'undeposited',
      remarks: remarks.trim(),
    });

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fadeIn">
      <div className="bg-white rounded-2xl w-full max-w-xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-900 text-white flex items-center justify-center font-bold text-xs">
              MB
            </div>
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-900">
                Manual Bank Check Entry
              </h3>
              <p className="text-xs text-slate-500">
                Record an incoming commercial check into the check ledger
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && <p className="text-xs text-rose-500">{error}</p>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Issuing Bank <span className="text-rose-500">*</span>
              </label>
              <select
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:border-blue-900 focus:outline-none"
              >
                <option value="Metropolitan Bank and Trust Company (Metrobank)">
                  Metropolitan Bank and Trust Company (Metrobank)
                </option>
                <option value="BDO Unibank, Inc.">BDO Unibank, Inc.</option>
                <option value="Bank of the Philippine Islands (BPI)">
                  Bank of the Philippine Islands (BPI)
                </option>
                <option value="Land Bank of the Philippines">Land Bank of the Philippines</option>
                <option value="Security Bank Corporation">Security Bank Corporation</option>
                <option value="UnionBank of the Philippines">UnionBank of the Philippines</option>
                <option value="China Banking Corporation (Chinabank)">China Banking Corporation</option>
                <option value="RCBC (Rizal Commercial Banking Corp)">RCBC</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">Bank Branch</label>
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="e.g. Makati Main Branch"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:border-blue-900 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Check Number <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={checkNumber}
                onChange={(e) => setCheckNumber(e.target.value)}
                placeholder="0004928104"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono focus:border-blue-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Check Date
              </label>
              <input
                type="date"
                value={checkDate}
                onChange={(e) => setCheckDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono focus:border-blue-900 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Amount (PHP ₱) <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={amount}
                onChange={(e) => handleAmountChange(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono font-bold focus:border-blue-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Drawer Account Number
              </label>
              <input
                type="text"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="007-3-00754821-9"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono focus:border-blue-900 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">
              Amount in Words
            </label>
            <input
              type="text"
              value={amountInWords}
              onChange={(e) => setAmountInWords(e.target.value)}
              placeholder="e.g. One Hundred Eighty-Five Thousand Pesos Only"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:border-blue-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">
              Pay to the Order of (Payee) <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={payee}
              onChange={(e) => setPayee(e.target.value)}
              placeholder="e.g. ACME INDUSTRIAL HARDWARE CORP."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:border-blue-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">
              Issuer / Account Drawer Name
            </label>
            <input
              type="text"
              value={issuerName}
              onChange={(e) => setIssuerName(e.target.value)}
              placeholder="e.g. PACIFIC LOGISTICS CORP."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:border-blue-900 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">
              Remarks &amp; Memo
            </label>
            <textarea
              rows={2}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Invoice reference, PO number, or purpose of payment..."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:border-blue-900 focus:outline-none resize-none"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-lg shadow-sm"
            >
              Save Bank Check
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
