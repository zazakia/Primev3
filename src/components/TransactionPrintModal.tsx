/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useRef, useState } from 'react';
import { Download, FileText, Printer, X } from 'lucide-react';
import {
  downloadPrintableDocumentPdf,
  generatePrintableDocumentHtml,
  PrintableDocumentPayload,
  PrintPaperSize,
} from '../utils/printTransactionForms';

interface TransactionPrintModalProps {
  isOpen: boolean;
  payload: PrintableDocumentPayload | null;
  defaultPaperSize?: PrintPaperSize;
  onClose: () => void;
  onPrinted?: () => void;
}

export const TransactionPrintModal: React.FC<TransactionPrintModalProps> = ({
  isOpen,
  payload,
  defaultPaperSize = 'a4',
  onClose,
  onPrinted,
}) => {
  const [paperSize, setPaperSize] = useState<PrintPaperSize>(defaultPaperSize);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const htmlDoc = useMemo(() => {
    if (!payload) return '';
    return generatePrintableDocumentHtml(payload, paperSize);
  }, [payload, paperSize]);

  if (!isOpen || !payload) return null;

  const handlePrint = () => {
    const win = iframeRef.current?.contentWindow;
    if (win) {
      win.focus();
      win.print();
      onPrinted?.();
    }
  };

  const handleDownloadPdf = () => {
    downloadPrintableDocumentPdf(payload, paperSize);
    onPrinted?.();
  };

  const titleText =
    payload.kind === 'inventory_tx'
      ? `Print Slip · ${payload.data.documentNumber}`
      : payload.kind === 'ap_voucher'
        ? `Print Check Voucher · ${payload.data.voucherNumber}`
        : payload.kind === 'journal_entry'
          ? `Print Journal Voucher · ${payload.data.entryNumber}`
          : payload.kind === 'ar_soa'
            ? `Statement of Account · ${payload.data.customerName}`
            : payload.kind === 'stock_card'
              ? `Stock Card · ${payload.data.sku} (${payload.data.warehouseCode})`
              : payload.kind === 'agent_collection_report'
                ? `Collection Report · ${payload.data.agentName}`
                : payload.kind === 'agent_remittance_slip'
                  ? `Remittance Turn-Over Slip · ${payload.data.remittance.remittanceNumber}`
                  : `Print Report · ${payload.data.reportTitle}`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden">
        {/* Header Bar */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-blue-600 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">{titleText}</h3>
              <p className="text-xs text-slate-500">
                Official Prime Choice form · Switch between A4 Full-Page and A5 Half-Page layouts
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {/* A4 / A5 Toggle */}
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200">
              <button
                type="button"
                onClick={() => setPaperSize('a4')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  paperSize === 'a4'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                A4 Full-Page
              </button>
              <button
                type="button"
                onClick={() => setPaperSize('a5')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  paperSize === 'a5'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                A5 Half-Page
              </button>
            </div>

            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print {paperSize.toUpperCase()}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close print preview"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Drafting Preview Surface */}
        <div className="flex-1 bg-slate-100 p-4 sm:p-6 overflow-auto flex justify-center">
          <div
            className={`bg-white shadow-lg border border-slate-300 transition-all duration-150 ${
              paperSize === 'a5' ? 'w-[790px] min-h-[550px]' : 'w-[820px] min-h-[1040px]'
            }`}
          >
            <iframe
              ref={iframeRef}
              title="Transaction Print Preview"
              srcDoc={htmlDoc}
              className="w-full h-full min-h-[72vh] border-0 bg-white"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
