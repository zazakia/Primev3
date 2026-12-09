/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef } from 'react';
import {
  X,
  Upload,
  FileSpreadsheet,
  Download,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  FileText,
  ChevronDown,
  ChevronUp,
  Sparkles,
  RefreshCw,
  Plus,
  Trash2,
  Building2,
  Mail,
  MapPin,
  Calendar,
  Layers,
  ArrowRight
} from 'lucide-react';
import { SalesOrder } from '../types/salesOrder';
import {
  processBatchCsv,
  downloadSampleSalesOrderCsvTemplate,
  ParsedBatchImportResult,
  ValidatedSalesOrderImport,
} from '../utils/salesOrderImport';

interface BatchOrderImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportOrders: (orders: SalesOrder[], autoSyncCustomers: boolean) => void;
}

export const BatchOrderImportModal: React.FC<BatchOrderImportModalProps> = ({
  isOpen,
  onClose,
  onImportOrders,
}) => {
  const [csvContent, setCsvContent] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [batchResult, setBatchResult] = useState<ParsedBatchImportResult | null>(null);
  const [activeFilter, setActiveFilter] = useState<'all' | 'valid' | 'invalid'>('all');
  const [expandedOrders, setExpandedOrders] = useState<Set<string>>(new Set());
  const [autoSyncCustomers, setAutoSyncCustomers] = useState<boolean>(true);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isRawTextOpen, setIsRawTextOpen] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleProcessText = (text: string, name = 'pasted_orders.csv') => {
    setCsvContent(text);
    setFileName(name);
    const result = processBatchCsv(text);
    setBatchResult(result);
    // Expand invalid orders by default so user sees errors immediately
    const toExpand = new Set<string>();
    result.orders.forEach((o) => {
      if (!o.isValid) toExpand.add(o.tempId);
    });
    // If all valid, expand first order as a preview
    if (toExpand.size === 0 && result.orders.length > 0) {
      toExpand.add(result.orders[0].tempId);
    }
    setExpandedOrders(toExpand);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    readUploadedFile(file);
  };

  const readUploadedFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        handleProcessText(content, file.name);
      }
    };
    reader.readAsText(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      readUploadedFile(file);
    }
  };

  const handleReset = () => {
    setCsvContent('');
    setFileName('');
    setBatchResult(null);
    setExpandedOrders(new Set());
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const toggleExpand = (tempId: string) => {
    setExpandedOrders((prev) => {
      const next = new Set(prev);
      if (next.has(tempId)) {
        next.delete(tempId);
      } else {
        next.add(tempId);
      }
      return next;
    });
  };

  const handleCommitImport = () => {
    if (!batchResult) return;
    const validOrdersToImport = batchResult.orders
      .filter((o) => o.isValid)
      .map((o) => o.order);

    if (validOrdersToImport.length === 0) return;

    onImportOrders(validOrdersToImport, autoSyncCustomers);
    handleReset();
    onClose();
  };

  const filteredOrders = (batchResult?.orders || []).filter((o) => {
    if (activeFilter === 'valid') return o.isValid;
    if (activeFilter === 'invalid') return !o.isValid;
    return true;
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/70 backdrop-blur-xs overflow-y-auto animate-fadeIn">
      <div 
        className="relative w-full max-w-5xl max-h-[92vh] bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-slate-200 my-auto"
        role="dialog"
        aria-modal="true"
      >
        {/* Top Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-600 rounded-xl text-white shadow-sm">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold font-display tracking-tight text-white">
                  Batch Sales Order Import
                </h2>
                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                  CSV / Excel Pipeline
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Bulk ingestion for Prime Choice Marketing Corporation with multi-line PO grouping &amp; validation
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={downloadSampleSalesOrderCsvTemplate}
              type="button"
              className="px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg transition-colors flex items-center gap-1.5 border border-slate-700"
              title="Download official CSV template with Prime Choice SKU codes"
            >
              <Download className="w-3.5 h-3.5 text-blue-400" />
              <span>Download Template</span>
            </button>
            <button
              onClick={onClose}
              type="button"
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-slate-50">
          {/* UPLOAD VIEW (When no batch result yet) */}
          {!batchResult ? (
            <div className="space-y-6">
              {/* Dropzone */}
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`p-8 sm:p-12 border-2 border-dashed rounded-2xl text-center cursor-pointer transition-all ${
                  isDragging
                    ? 'border-blue-600 bg-blue-50/80 scale-[1.01]'
                    : 'border-slate-300 bg-white hover:border-blue-500 hover:bg-blue-50/20'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shadow-xs">
                  <Upload className="w-7 h-7" />
                </div>
                <h3 className="text-base font-bold text-slate-900">
                  Drop your Sales Orders CSV or spreadsheet export here
                </h3>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Accepts CSV, TSV, or tab-delimited exports from Excel. Supports multiple lines grouped automatically by Client PO Number.
                </p>
                <div className="mt-5 inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold shadow-md shadow-blue-600/20 transition-all">
                  <span>Browse File on Computer</span>
                </div>
              </div>

              {/* Manual Paste CSV / Template Options */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h4 className="text-xs font-bold text-slate-800">Paste Spreadsheet Rows Directly</h4>
                  <p className="text-[11px] text-slate-500">
                    Copy rows from Excel or Google Sheets with header columns, or download the CSV template above.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => setIsRawTextOpen((prev) => !prev)}
                    type="button"
                    className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-medium rounded-xl transition-colors cursor-pointer"
                  >
                    {isRawTextOpen ? 'Hide Text Area' : 'Paste CSV Raw'}
                  </button>
                </div>
              </div>

              {/* Paste Raw CSV Area */}
              {isRawTextOpen && (
                <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3 animate-fadeIn">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Paste Raw CSV / TSV Text
                    </label>
                    <span className="text-[11px] text-slate-400">Include header row</span>
                  </div>
                  <textarea
                    rows={6}
                    placeholder="PO Number,Client Company,Email,Delivery Address,Order Date,Item Code,Item Description,Quantity,UOM,Unit Price&#10;PO-SM-901,SM Supermalls,orders@sm.com,Las Pinas,2026-11-09,PCMC-DSP-502,Displays,10,sets,4800"
                    value={csvContent}
                    onChange={(e) => setCsvContent(e.target.value)}
                    className="w-full p-3 font-mono text-xs border border-slate-300 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-blue-500 bg-slate-50"
                  />
                  <div className="flex justify-end">
                    <button
                      onClick={() => handleProcessText(csvContent, 'manual_paste.csv')}
                      disabled={!csvContent.trim()}
                      type="button"
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-xl transition-all disabled:opacity-40 cursor-pointer"
                    >
                      Parse &amp; Validate CSV Text
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* VALIDATION & REVIEW DASHBOARD */
            <div className="space-y-6">
              {/* Batch KPI Overview Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Total Orders</div>
                  <div className="text-2xl font-bold text-slate-900 mt-0.5">{batchResult.orders.length}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{batchResult.totalRowsProcessed} raw lines processed</div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-emerald-200 bg-emerald-50/20 shadow-2xs">
                  <div className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wider flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Ready to Import
                  </div>
                  <div className="text-2xl font-bold text-emerald-800 mt-0.5">{batchResult.validOrdersCount}</div>
                  <div className="text-[11px] text-emerald-600 mt-0.5">Passed client &amp; item validation</div>
                </div>

                <div className={`bg-white p-4 rounded-xl border shadow-2xs ${
                  batchResult.invalidOrdersCount > 0
                    ? 'border-rose-200 bg-rose-50/20'
                    : 'border-slate-200'
                }`}>
                  <div className="text-[11px] font-semibold text-rose-700 uppercase tracking-wider flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600" /> Requires Review
                  </div>
                  <div className="text-2xl font-bold text-rose-800 mt-0.5">{batchResult.invalidOrdersCount}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Missing required client data</div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Batch Total Value</div>
                  <div className="text-xl font-bold font-mono text-blue-700 mt-0.5">
                    ₱{batchResult.totalBatchAmount.toLocaleString('en-PH', { maximumFractionDigits: 0 })}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">12% Philippine VAT included</div>
                </div>
              </div>

              {/* Filter Tabs & Re-upload Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200">
                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    onClick={() => setActiveFilter('all')}
                    type="button"
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                      activeFilter === 'all'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    All Orders ({batchResult.orders.length})
                  </button>
                  <button
                    onClick={() => setActiveFilter('valid')}
                    type="button"
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                      activeFilter === 'valid'
                        ? 'bg-emerald-600 text-white'
                        : 'text-emerald-700 hover:bg-emerald-50'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Valid ({batchResult.validOrdersCount})</span>
                  </button>
                  <button
                    onClick={() => setActiveFilter('invalid')}
                    type="button"
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                      activeFilter === 'invalid'
                        ? 'bg-rose-600 text-white'
                        : 'text-rose-700 hover:bg-rose-50'
                    }`}
                  >
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>Errors ({batchResult.invalidOrdersCount})</span>
                  </button>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-400 font-mono text-[11px] truncate max-w-[200px]" title={fileName}>
                    {fileName}
                  </span>
                  <button
                    onClick={handleReset}
                    type="button"
                    className="px-2.5 py-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Change File</span>
                  </button>
                </div>
              </div>

              {/* Grouped Orders Cards List */}
              <div className="space-y-3">
                {filteredOrders.length === 0 ? (
                  <div className="bg-white py-12 text-center text-slate-500 rounded-xl border border-slate-200">
                    <p className="text-xs font-semibold">No orders match the selected filter.</p>
                  </div>
                ) : (
                  filteredOrders.map((item, index) => {
                    const isExpanded = expandedOrders.has(item.tempId);
                    const { order, isValid, errors, warnings } = item;

                    return (
                      <div
                        key={item.tempId}
                        className={`bg-white rounded-xl border transition-all ${
                          isValid
                            ? 'border-slate-200 hover:border-blue-300'
                            : 'border-rose-300 bg-rose-50/10'
                        }`}
                      >
                        {/* Order Summary Line */}
                        <div
                          onClick={() => toggleExpand(item.tempId)}
                          className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/60 rounded-xl"
                        >
                          <div className="flex items-start gap-3">
                            <div className="mt-0.5">
                              {isValid ? (
                                <div className="p-1.5 bg-emerald-100 text-emerald-700 rounded-lg">
                                  <CheckCircle2 className="w-4 h-4" />
                                </div>
                              ) : (
                                <div className="p-1.5 bg-rose-100 text-rose-700 rounded-lg">
                                  <AlertCircle className="w-4 h-4" />
                                </div>
                              )}
                            </div>

                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-sm text-slate-900">
                                  {order.clientCompany || 'Missing Company Name'}
                                </span>
                                {order.clientPoNumber && (
                                  <span className="px-2 py-0.5 font-mono text-xs font-semibold rounded bg-slate-100 text-slate-700 border border-slate-200">
                                    {order.clientPoNumber}
                                  </span>
                                )}
                                {isValid ? (
                                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                                    Valid Order
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-800">
                                    {errors.length} Required Field {errors.length === 1 ? 'Error' : 'Errors'}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 pt-0.5">
                                <span className="flex items-center gap-1">
                                  <Mail className="w-3 h-3 text-slate-400" />
                                  <span className={!order.clientEmail ? 'text-rose-600 font-semibold' : ''}>
                                    {order.clientEmail || 'No email provided'}
                                  </span>
                                </span>
                                <span className="flex items-center gap-1">
                                  <Calendar className="w-3 h-3 text-slate-400" />
                                  <span>Order Date: {order.orderDate}</span>
                                </span>
                                <span>
                                  {order.lineItems.length} {order.lineItems.length === 1 ? 'item line' : 'item lines'} (CSV lines: {item.sourceRows.join(', ')})
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-4 text-right">
                            <div>
                              <div className="text-xs text-slate-400">Total with 12% VAT</div>
                              <div className="font-bold font-mono text-sm sm:text-base text-slate-900">
                                ₱{order.totalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                              </div>
                            </div>

                            <div className="p-1 text-slate-400 hover:text-slate-600">
                              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </div>
                          </div>
                        </div>

                        {/* Collapsible Details Pane */}
                        {isExpanded && (
                          <div className="px-4 pb-4 pt-1 border-t border-slate-100 space-y-4">
                            {/* Validation Errors / Warnings Callouts */}
                            {errors.length > 0 && (
                              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs space-y-1 text-rose-800">
                                <div className="font-bold flex items-center gap-1.5">
                                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                                  <span>Required data missing for this order:</span>
                                </div>
                                <ul className="list-disc pl-5 space-y-0.5">
                                  {errors.map((err, i) => (
                                    <li key={i}>{err}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {warnings.length > 0 && (
                              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs space-y-1 text-amber-800">
                                <div className="font-semibold flex items-center gap-1.5">
                                  <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                                  <span>Warnings:</span>
                                </div>
                                <ul className="list-disc pl-5 space-y-0.5">
                                  {warnings.map((w, i) => (
                                    <li key={i}>{w}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {/* Client & Shipping Metadata Preview */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50 p-3 rounded-lg border border-slate-200/70">
                              <div>
                                <span className="font-semibold text-slate-500 uppercase text-[10px] block">Client Contact</span>
                                <div className="font-bold text-slate-900 mt-0.5">{order.clientName || 'Same as company'}</div>
                                <div className="text-slate-500">{order.clientPhone}</div>
                              </div>
                              <div>
                                <span className="font-semibold text-slate-500 uppercase text-[10px] block">Shipping Address</span>
                                <div className="font-medium text-slate-800 mt-0.5">
                                  {order.deliveryAddress || <span className="text-rose-600 font-semibold italic">Missing address</span>}
                                </div>
                                <div className="text-slate-500">{order.city}, {order.stateOrProvince}</div>
                              </div>
                              <div>
                                <span className="font-semibold text-slate-500 uppercase text-[10px] block">Payment &amp; Terms</span>
                                <div className="font-semibold text-blue-700 mt-0.5">{order.paymentTerms}</div>
                                {order.requestedDeliveryDate && (
                                  <div className="text-slate-500">Target Delivery: {order.requestedDeliveryDate}</div>
                                )}
                              </div>
                            </div>

                            {/* Line Items Table */}
                            <div>
                              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                                Grouped Line Items ({order.lineItems.length})
                              </div>
                              <div className="border border-slate-200 rounded-lg overflow-hidden">
                                <table className="w-full text-left text-xs">
                                  <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                                    <tr>
                                      <th className="py-2 px-3 w-10 text-center">#</th>
                                      <th className="py-2 px-3 w-32">SKU / Code</th>
                                      <th className="py-2 px-3">Description</th>
                                      <th className="py-2 px-3 text-right w-20">Qty</th>
                                      <th className="py-2 px-3 text-right w-24">Unit Price</th>
                                      <th className="py-2 px-3 text-right w-28">Total</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {order.lineItems.map((item, idx) => (
                                      <tr key={item.id || idx} className="hover:bg-slate-50/50">
                                        <td className="py-2 px-3 text-center text-slate-400 font-mono">{idx + 1}</td>
                                        <td className="py-2 px-3 font-mono font-medium text-slate-800">{item.itemCode}</td>
                                        <td className="py-2 px-3 text-slate-700">
                                          {item.description}
                                          <span className="ml-2 text-[10px] text-slate-400 uppercase">({item.uom})</span>
                                        </td>
                                        <td className="py-2 px-3 text-right font-semibold text-slate-800">
                                          {item.quantity}
                                        </td>
                                        <td className="py-2 px-3 text-right font-mono text-slate-600">
                                          ₱{item.unitPrice.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                                        </td>
                                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                                          ₱{item.lineTotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                  <tfoot className="bg-slate-50 font-semibold border-t border-slate-200">
                                    <tr>
                                      <td colSpan={5} className="py-2 px-3 text-right text-slate-600">
                                        Subtotal: ₱{order.subtotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })} | 12% VAT: ₱{order.taxAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })} | <strong className="text-slate-900">Total:</strong>
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono font-bold text-blue-700">
                                        ₱{order.totalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                                      </td>
                                    </tr>
                                  </tfoot>
                                </table>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Actions Footer */}
        {batchResult && (
          <div className="px-6 py-4 bg-white border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-2">
              <input
                id="auto-sync-cust"
                type="checkbox"
                checked={autoSyncCustomers}
                onChange={(e) => setAutoSyncCustomers(e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
              />
              <label htmlFor="auto-sync-cust" className="text-xs text-slate-700 font-medium cursor-pointer">
                Automatically register new client enterprises in Customer Directory
              </label>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <button
                onClick={onClose}
                type="button"
                className="px-4 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleCommitImport}
                disabled={batchResult.validOrdersCount === 0}
                type="button"
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-blue-600/30 transition-all flex items-center gap-2 disabled:opacity-40 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  Commit &amp; Import {batchResult.validOrdersCount} Valid {batchResult.validOrdersCount === 1 ? 'Order' : 'Orders'} (₱{batchResult.totalBatchAmount.toLocaleString('en-PH', { maximumFractionDigits: 0 })})
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
