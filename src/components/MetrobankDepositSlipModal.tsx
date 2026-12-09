import React, { useState } from 'react';
import {
  X,
  Printer,
  CheckCircle2,
  Building2,
  Calendar,
  CreditCard,
  User,
  ArrowRight,
  Sparkles,
  Download,
  AlertCircle,
  FileText,
  Eye,
} from 'lucide-react';
import { BankCheckRecord, DepositSlipRecord } from '../types/check';
import { numberToWordsPHP } from '../utils/checkStorage';
import {
  printMetrobankDepositSlip,
  downloadMetrobankDepositSlip,
  PrintDepositSlipData,
} from '../utils/printDepositSlip';

interface MetrobankDepositSlipModalProps {
  isOpen: boolean;
  onClose: () => void;
  availableChecks: BankCheckRecord[];
  initialCheckIds?: string[];
  defaultDepositorName?: string;
  defaultDepositorPhone?: string;
  onCommitDeposit: (depositSlip: DepositSlipRecord, checkIds: string[]) => void;
}

export const MetrobankDepositSlipModal: React.FC<MetrobankDepositSlipModalProps> = ({
  isOpen,
  onClose,
  availableChecks,
  initialCheckIds,
  defaultDepositorName,
  defaultDepositorPhone,
  onCommitDeposit,
}) => {
  // Pre-select all undeposited checks or requested initialCheckIds
  const [selectedCheckIds, setSelectedCheckIds] = useState<string[]>(() =>
    initialCheckIds && initialCheckIds.length > 0
      ? initialCheckIds
      : availableChecks.filter((c) => c.status === 'undeposited').map((c) => c.id)
  );

  // Sync selectedCheckIds when opened or initialCheckIds change
  React.useEffect(() => {
    if (isOpen) {
      if (initialCheckIds && initialCheckIds.length > 0) {
        setSelectedCheckIds(initialCheckIds);
      } else {
        setSelectedCheckIds(
          availableChecks.filter((c) => c.status === 'undeposited').map((c) => c.id)
        );
      }
      if (!depositorName && defaultDepositorName) {
        setDepositorName(defaultDepositorName);
      }
      setIsCommitted(false);
      setPrintStatus(null);
    }
  }, [isOpen, initialCheckIds, availableChecks, defaultDepositorName]);

  // Metrobank Target Deposit Account Details
  const [accountName, setAccountName] = useState<string>('PRIME CHOICE MARKETING CORPORATION');
  const [accountNumber, setAccountNumber] = useState<string>('007-3-00754821-9');
  const [targetBranch, setTargetBranch] = useState<string>('Metrobank Davao Main Branch');
  const [accountType, setAccountType] = useState<'Current Account' | 'Savings Account'>('Current Account');
  const [depositDate, setDepositDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [depositorName, setDepositorName] = useState<string>(defaultDepositorName || '');
  const [depositorPhone, setDepositorPhone] = useState<string>(defaultDepositorPhone || '');
  const [isCommitted, setIsCommitted] = useState<boolean>(false);
  const [printStatus, setPrintStatus] = useState<string | null>(null);

  if (!isOpen) return null;

  const checksToDeposit = availableChecks.filter((c) => selectedCheckIds.includes(c.id));
  const totalAmount = checksToDeposit.reduce((sum, c) => sum + (c.amount || 0), 0);
  const totalWords = numberToWordsPHP(totalAmount);
  const slipNumber = `DEP-MBTC-${depositDate.replace(/-/g, '')}-${(checksToDeposit.length).toString().padStart(2, '0')}`;

  const toggleCheck = (id: string) => {
    setSelectedCheckIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    const allUndeposited = availableChecks.filter((c) => c.status === 'undeposited').map((c) => c.id);
    setSelectedCheckIds(allUndeposited);
  };

  const handleDeselectAll = () => {
    setSelectedCheckIds([]);
  };

  const getSlipData = (): PrintDepositSlipData => {
    return {
      slipNumber,
      depositDate,
      accountName,
      accountNumber,
      accountType,
      targetBranch,
      depositorName,
      depositorPhone,
      checks: checksToDeposit.map((c) => ({
        id: c.id,
        checkNumber: c.checkNumber,
        bankName: c.bankName,
        branch: c.branch,
        issuerName: c.issuerName,
        amount: c.amount,
      })),
      totalAmount,
    };
  };

  const handlePrint = () => {
    if (checksToDeposit.length === 0) return;
    setPrintStatus('Triggering official Metrobank deposit slip print dialog...');
    setTimeout(() => {
      setPrintStatus('Print dialog active. Choose "Save as PDF" or select your printer.');
    }, 400);
    setTimeout(() => {
      setPrintStatus(null);
    }, 5000);

    printMetrobankDepositSlip(getSlipData());
  };

  const handleDownload = () => {
    if (checksToDeposit.length === 0) return;
    setPrintStatus('Downloading printable Metrobank deposit slip HTML file...');
    setTimeout(() => {
      setPrintStatus(null);
    }, 3500);

    downloadMetrobankDepositSlip(getSlipData());
  };

  const handleCommit = () => {
    if (checksToDeposit.length === 0) return;

    const newSlip: DepositSlipRecord = {
      id: slipNumber,
      slipNumber,
      bankName: 'Metropolitan Bank and Trust Company (Metrobank)',
      targetBranch,
      accountName,
      accountNumber,
      accountType,
      depositDate,
      currency: 'PHP',
      checks: checksToDeposit.map((c) => ({
        checkId: c.id,
        checkNumber: c.checkNumber,
        bankName: c.bankName,
        branch: c.branch,
        issuerName: c.issuerName,
        amount: c.amount,
      })),
      totalChecksAmount: totalAmount,
      totalAmountInWords: totalWords,
      checkCount: checksToDeposit.length,
      depositorName,
      depositorPhone,
      status: 'submitted',
      createdAt: new Date().toISOString(),
    };

    onCommitDeposit(newSlip, selectedCheckIds);
    setIsCommitted(true);
  };

  // Digits for the 13-digit box display
  const cleanDigits = accountNumber.replace(/[^0-9]/g, '').split('');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-sm animate-fadeIn">
      <div className="bg-white rounded-2xl w-full max-w-5xl max-h-[94vh] flex flex-col border border-slate-200 shadow-2xl overflow-hidden">
        {/* Top Header - Controls */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0 print:hidden">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#002b66] text-white flex items-center justify-center font-bold font-display shadow-sm border border-orange-400">
              MB
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display font-bold text-base text-slate-900">
                  Metrobank Check Deposit Slip
                </h2>
                <span className="text-[11px] font-semibold text-blue-800 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                  Philippine Banking Standard (PCHC)
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Official Metropolitan Bank &amp; Trust Company check deposit slip generator &amp; print clearing system.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownload}
              disabled={checksToDeposit.length === 0}
              className="px-3 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 shadow-xs transition-colors inline-flex items-center gap-1.5 disabled:opacity-40"
              title="Download standalone HTML deposit slip"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span>Download Slip</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={checksToDeposit.length === 0}
              className="px-4 py-2 text-xs font-bold text-white bg-[#002b66] hover:bg-[#003882] active:bg-[#001e47] rounded-lg shadow-sm transition-colors inline-flex items-center gap-2 disabled:opacity-40 cursor-pointer"
              title="Print Deposit Slip"
            >
              <Printer className="w-4 h-4 text-orange-300" />
              <span>Print Deposit Slip</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200 transition-colors ml-1"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Print Feedback Notice */}
        {printStatus && (
          <div className="px-6 py-2.5 bg-blue-50 border-b border-blue-200 text-blue-900 text-xs flex items-center justify-between gap-3 animate-fadeIn shrink-0 print:hidden">
            <div className="flex items-center gap-2">
              <Printer className="w-4 h-4 text-blue-700 animate-pulse shrink-0" />
              <span className="font-medium">{printStatus}</span>
            </div>
            <span className="text-[11px] text-blue-700">Tip: Select "Save as PDF" destination in print dialog for digital file</span>
          </div>
        )}

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {/* Check Selection Bar (Hidden when printing) */}
          <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3 print:hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-800 flex items-center gap-2">
                <span>Select Checks to Include in Deposit:</span>
                <span className="text-blue-900 font-mono font-bold">
                  ({checksToDeposit.length} of {availableChecks.filter((c) => c.status === 'undeposited').length} undeposited checks selected)
                </span>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="text-blue-700 hover:text-blue-900 font-semibold"
                >
                  Select All Undeposited
                </button>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={handleDeselectAll}
                  className="text-slate-500 hover:text-slate-700 font-medium"
                >
                  Deselect All
                </button>
              </div>
            </div>

            {/* Check Cards Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pt-1 max-h-36 overflow-y-auto">
              {availableChecks.map((chk) => {
                const isSelected = selectedCheckIds.includes(chk.id);
                return (
                  <label
                    key={chk.id}
                    onClick={() => toggleCheck(chk.id)}
                    className={`flex items-start gap-2.5 p-2 rounded-lg border text-xs cursor-pointer transition-all ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/80 text-blue-950 font-medium shadow-2xs'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => {}}
                      className="mt-0.5 rounded text-blue-900 focus:ring-blue-900"
                    />
                    <div className="flex-1 truncate">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-900">{chk.checkNumber}</span>
                        <span className="font-mono font-bold text-blue-900">
                          ₱{chk.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {chk.bankName} · {chk.issuerName}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Account & Depositor Settings Bar (Hidden when printing) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 bg-white p-4 rounded-xl border border-slate-200 print:hidden text-xs">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Deposit Date</label>
              <input
                type="date"
                value={depositDate}
                onChange={(e) => setDepositDate(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-900 font-mono"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Account Number (13 digits)</label>
              <input
                type="text"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="007-3-00754821-9"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-900 font-mono font-bold text-blue-900"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Account Title / Name</label>
              <input
                type="text"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-900 truncate"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Depositor Name</label>
              <input
                type="text"
                value={depositorName}
                onChange={(e) => setDepositorName(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-900 truncate"
              />
            </div>
          </div>

          {/* ========================================================================= */}
          {/* OFFICIAL METROBANK DEPOSIT SLIP CONTAINER (PRINT READY) */}
          {/* ========================================================================= */}
          <div
            id="printable-metrobank-slip"
            className="bg-white border-2 border-[#002b66] rounded-xl p-6 sm:p-8 shadow-sm space-y-6 text-slate-900"
          >
            {/* Metrobank Deposit Slip Header */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-[#002b66] pb-4">
              <div className="flex items-center gap-3">
                {/* Metrobank Blue Icon & Brand */}
                <div className="w-12 h-12 rounded bg-[#002b66] flex items-center justify-center shrink-0 border-2 border-orange-400 shadow-xs">
                  <div className="text-white font-black text-xl tracking-tight">
                    M
                  </div>
                </div>
                <div>
                  <h1 className="font-display font-extrabold text-2xl text-[#002b66] tracking-tight leading-none">
                    Metrobank
                  </h1>
                  <p className="text-[10px] font-bold tracking-wider text-slate-700 uppercase mt-1">
                    METROPOLITAN BANK &amp; TRUST COMPANY · PHILIPPINES
                  </p>
                  <p className="text-[9px] text-slate-400">
                    MEMBER: PDIC · MAXIMUM DEPOSIT INSURANCE FOR EACH DEPOSITOR ₱500,000
                  </p>
                </div>
              </div>

              <div className="text-left sm:text-right">
                <div className="inline-block bg-[#002b66] text-white font-extrabold text-xs sm:text-sm px-4 py-1.5 rounded tracking-wide shadow-xs">
                  CHECK DEPOSIT SLIP
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-1">
                  SLIP REF: <span className="font-bold text-slate-800">{slipNumber}</span>
                </div>
                <div className="text-[11px] font-semibold text-slate-700">
                  CURRENCY: <span className="text-[#002b66] font-extrabold">PHP (PHILIPPINE PESO ₱)</span>
                </div>
              </div>
            </div>

            {/* Account Information Top Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50 p-4 rounded-lg border border-slate-200 text-xs">
              <div>
                <span className="font-bold text-slate-600 uppercase text-[10px] block">
                  DATE OF DEPOSIT
                </span>
                <span className="font-mono text-sm font-bold text-slate-900">
                  {new Date(depositDate).toLocaleDateString('en-US', {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                  })}
                </span>
                <div className="text-[10px] text-slate-400 mt-0.5">PCHC Clearing Cycle Cut-off</div>
              </div>

              <div>
                <span className="font-bold text-slate-600 uppercase text-[10px] block">
                  ACCOUNT NAME / DEPOSITOR
                </span>
                <span className="font-bold text-sm text-slate-900 uppercase truncate block">
                  {accountName}
                </span>
                <span className="text-[10px] text-[#002b66] font-semibold">{accountType}</span>
              </div>

              <div>
                <span className="font-bold text-slate-600 uppercase text-[10px] block">
                  METROBANK ACCOUNT NUMBER (13 DIGITS)
                </span>
                {/* Digit Boxes Display */}
                <div className="flex items-center gap-1 flex-wrap mt-1">
                  {cleanDigits.map((digit, idx) => (
                    <span
                      key={idx}
                      className={`inline-flex items-center justify-center w-6 h-7 border-2 border-[#002b66] bg-white font-mono font-extrabold text-xs text-[#002b66] rounded-xs shadow-2xs ${
                        idx === 2 || idx === 3 || idx === 11 ? 'mr-1.5' : ''
                      }`}
                    >
                      {digit}
                    </span>
                  ))}
                </div>
                <span className="text-[10px] text-slate-500 block mt-1">{targetBranch}</span>
              </div>
            </div>

            {/* Breakdown Table of Checks */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#002b66]">
                  CHECKS BREAKDOWN FOR DEPOSIT (PHILIPPINE CLEARING)
                </span>
                <span className="text-xs text-slate-500 font-medium font-mono">
                  {checksToDeposit.length} {checksToDeposit.length === 1 ? 'Check' : 'Checks'} Attached
                </span>
              </div>

              <table className="w-full text-left text-xs border border-slate-300 border-collapse">
                <thead>
                  <tr className="bg-[#002b66] text-white font-bold text-[10px] uppercase tracking-wider">
                    <th className="py-2.5 px-3 border border-[#002b66] w-12 text-center">ITEM</th>
                    <th className="py-2.5 px-3 border border-[#002b66]">DRAWEE BANK &amp; BRANCH</th>
                    <th className="py-2.5 px-3 border border-[#002b66] w-36">CHECK NUMBER</th>
                    <th className="py-2.5 px-3 border border-[#002b66]">DRAWER / ISSUER NAME</th>
                    <th className="py-2.5 px-3 border border-[#002b66] text-right w-44">AMOUNT (PHP ₱)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {checksToDeposit.length > 0 ? (
                    checksToDeposit.map((c, index) => (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3 border border-slate-200 text-center font-mono font-semibold">
                          {(index + 1).toString().padStart(2, '0')}
                        </td>
                        <td className="py-2 px-3 border border-slate-200 font-semibold text-slate-800">
                          {c.bankName}
                          {c.branch && <span className="block text-[10px] font-normal text-slate-500">{c.branch}</span>}
                        </td>
                        <td className="py-2 px-3 border border-slate-200 font-mono font-bold text-[#002b66]">
                          {c.checkNumber}
                        </td>
                        <td className="py-2 px-3 border border-slate-200 text-slate-700 truncate max-w-[200px]">
                          {c.issuerName}
                        </td>
                        <td className="py-2 px-3 border border-slate-200 text-right font-mono font-extrabold text-slate-900 tabular-nums">
                          ₱{c.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400 italic">
                        No checks selected for this deposit slip. Please select checks above.
                      </td>
                    </tr>
                  )}

                  {/* Empty rows if few checks to simulate bank slip look */}
                  {Array.from({ length: Math.max(0, 4 - checksToDeposit.length) }).map((_, i) => (
                    <tr key={`blank_${i}`} className="text-slate-300">
                      <td className="py-2 px-3 border border-slate-200 text-center font-mono text-[11px]">
                        {(checksToDeposit.length + i + 1).toString().padStart(2, '0')}
                      </td>
                      <td className="py-2 px-3 border border-slate-200">-</td>
                      <td className="py-2 px-3 border border-slate-200 font-mono">-</td>
                      <td className="py-2 px-3 border border-slate-200">-</td>
                      <td className="py-2 px-3 border border-slate-200 text-right font-mono">₱0.00</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-extrabold text-sm border-t-2 border-[#002b66]">
                    <td colSpan={4} className="py-3 px-4 text-right text-[#002b66] uppercase tracking-wider">
                      TOTAL CHECKS AMOUNT:
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-base font-extrabold text-[#002b66] tabular-nums border border-slate-300">
                      ₱{totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Total Amount in Words */}
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
              <span className="font-bold text-slate-600 uppercase text-[10px] block">
                TOTAL AMOUNT IN WORDS:
              </span>
              <span className="font-semibold text-[#002b66] uppercase text-xs leading-relaxed">
                {totalWords}
              </span>
            </div>

            {/* Bottom Signatures & Bank Machine Validation Section */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
              {/* Depositor Signature Box */}
              <div className="border border-slate-300 rounded-lg p-4 flex flex-col justify-between space-y-4">
                <div>
                  <span className="font-bold text-[10px] uppercase text-slate-500 tracking-wider">
                    DEPOSITOR'S DECLARATION &amp; SIGNATURE
                  </span>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Checks are accepted subject to final clearing and verification per Philippine Clearing House rules.
                  </p>
                </div>

                <div className="pt-8">
                  <div className="border-b border-slate-800 w-3/4 mx-auto mb-1" />
                  <div className="text-center font-bold text-xs uppercase text-slate-900">
                    {depositorName}
                  </div>
                  <div className="text-center text-[10px] text-slate-500">
                    SIGNATURE OVER PRINTED NAME · TEL: {depositorPhone}
                  </div>
                </div>
              </div>

              {/* Bank Teller & Machine Validation Simulation */}
              <div className="border border-dashed border-[#002b66] rounded-lg p-4 bg-slate-50/50 flex flex-col justify-between">
                <div>
                  <span className="font-bold text-[10px] uppercase text-slate-500 tracking-wider">
                    FOR METROBANK TELLER &amp; MACHINE VALIDATION USE ONLY
                  </span>
                </div>

                <div className="font-mono text-[11px] text-[#002b66] bg-white p-3 rounded border border-blue-200 text-center leading-relaxed font-bold tracking-tight">
                  <div>* MBTC PHILIPPINES VALIDATION *</div>
                  <div>DATE: {depositDate} · {slipNumber}</div>
                  <div>CHK CT: {checksToDeposit.length} · REF: {String(Math.round(totalAmount) % 900000 + 100000)}</div>
                  <div className="text-[#002b66] text-xs font-black">
                    CR: PHP ₱{totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </div>
                </div>
              </div>
            </div>

            {/* Microprint Footer */}
            <div className="text-[9px] text-slate-400 text-center border-t border-slate-200 pt-3">
              METROPOLITAN BANK &amp; TRUST COMPANY (METROBANK) · REGULATED BY THE BANGKO SENTRAL NG PILIPINAS (BSP) · PCHC FORM MBTC-DS-2026
            </div>
          </div>
        </div>

        {/* Modal Footer Controls (Hidden when printing) */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0 print:hidden">
          <div className="text-xs text-slate-500">
            {isCommitted ? (
              <span className="text-emerald-700 font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> Deposit slip recorded and checks marked as deposited!
              </span>
            ) : (
              <span>
                Total <strong className="text-slate-800">{checksToDeposit.length} checks</strong> amounting to{' '}
                <strong className="text-[#002b66] font-mono">
                  ₱{totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </strong>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownload}
              disabled={checksToDeposit.length === 0}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 shadow-2xs disabled:opacity-40"
            >
              <Download className="w-4 h-4 text-slate-500" />
              Download Slip
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={checksToDeposit.length === 0}
              className="px-4 py-2 text-xs font-bold text-white bg-[#002b66] hover:bg-[#003882] active:bg-[#001e47] rounded-lg transition-colors inline-flex items-center gap-2 shadow-sm disabled:opacity-40 cursor-pointer"
            >
              <Printer className="w-4 h-4 text-orange-300" />
              Print Deposit Slip
            </button>

            {!isCommitted ? (
              <button
                type="button"
                onClick={handleCommit}
                disabled={checksToDeposit.length === 0}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 rounded-lg shadow-sm transition-colors inline-flex items-center gap-1.5 disabled:opacity-40"
              >
                <CheckCircle2 className="w-4 h-4" />
                Commit &amp; Mark as Deposited
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm transition-colors"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

