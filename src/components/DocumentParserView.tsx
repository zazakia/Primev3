/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Code2,
  CreditCard,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Landmark,
  Loader2,
  Plus,
  RefreshCw,
  ScanLine,
  ShoppingCart,
  Trash2,
  Upload,
} from 'lucide-react';
import { BranchId, BRANCHES } from '../types/branchesAndRoles';
import { BankCheckRecord } from '../types/check';
import {
  BankCheckCategory,
  DocumentParseResult,
  ParsedBankCheckData,
  ParsedPurchaseOrderData,
  ParserModeSelection,
} from '../types/documentParser';
import { AiModelRoutingConfig, OrderLineItem, SalesOrder } from '../types/salesOrder';
import {
  parseDocumentUnified,
  ParserExecutionStrategy,
} from '../services/documentParserApi';
import { numberToWordsPHP } from '../utils/checkStorage';
import {
  convertParsedCheckToBankCheck,
  convertParsedPoToSalesOrder,
  normalizeBankCheckData,
  normalizePurchaseOrderData,
  PHILIPPINE_BANK_REGISTRY,
  validateParsedBankCheck,
  validateParsedPurchaseOrder,
} from '../utils/documentParserEngine';
import { SAMPLE_DOCUMENT_PRESETS } from '../utils/documentParserSamples';
import { compressDocumentPreviewForFirestore } from '../utils/imageCompression';

interface DocumentParserViewProps {
  currentBranch: BranchId;
  existingSalesOrderCount: number;
  onCommitSalesOrder: (order: SalesOrder) => Promise<void> | void;
  onCommitBankCheck: (
    check: Omit<BankCheckRecord, 'id' | 'createdAt' | 'updatedAt'>
  ) => Promise<void> | void;
  onNavigateToSalesOrders: () => void;
  onNavigateToBankChecks: () => void;
  onToast: (message: string) => void;
  aiModelConfig?: AiModelRoutingConfig;
  triggeredByName?: string;
}

type InputPaneTab = 'upload' | 'paste' | 'samples';

const TEXT_EXTENSIONS = ['.txt', '.csv', '.tsv', '.json', '.eml', '.md', '.xml', '.edi'];

function isTextFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  if (TEXT_EXTENSIONS.some((ext) => lower.endsWith(ext))) return true;
  return (
    file.type.startsWith('text/') ||
    file.type === 'application/json' ||
    file.type === 'application/xml'
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}`));
    reader.readAsText(file);
  });
}

export const DocumentParserView: React.FC<DocumentParserViewProps> = ({
  currentBranch,
  existingSalesOrderCount,
  onCommitSalesOrder,
  onCommitBankCheck,
  onNavigateToSalesOrders,
  onNavigateToBankChecks,
  onToast,
  aiModelConfig,
  triggeredByName,
}) => {
  const [mode, setMode] = useState<ParserModeSelection>('auto');
  const [strategy, setStrategy] = useState<ParserExecutionStrategy>('auto_hybrid');
  const [inputTab, setInputTab] = useState<InputPaneTab>('samples');
  const [rawTextInput, setRawTextInput] = useState<string>('');
  const [rawFileName, setRawFileName] = useState<string>('pasted-document.txt');
  const [clientFormatHint, setClientFormatHint] = useState<string>('');
  const [isParsing, setIsParsing] = useState<boolean>(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [showRawJson, setShowRawJson] = useState<boolean>(false);
  const [isCommitting, setIsCommitting] = useState<boolean>(false);

  const [parsedQueue, setParsedQueue] = useState<DocumentParseResult[]>([]);
  const [activeResultId, setActiveResultId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeResult = parsedQueue.find((r) => r.id === activeResultId) || parsedQueue[0] || null;

  const pushParseResult = (result: DocumentParseResult) => {
    setParsedQueue((prev) => [result, ...prev]);
    setActiveResultId(result.id);
  };

  const updateActiveResult = (updater: (current: DocumentParseResult) => DocumentParseResult) => {
    if (!activeResult) return;
    setParsedQueue((prev) =>
      prev.map((item) => (item.id === activeResult.id ? updater(item) : item))
    );
  };

  const handleFilesSelected = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    setIsParsing(true);
    setParseError(null);
    let successCount = 0;

    try {
      for (const file of fileArray) {
        if (isTextFile(file)) {
          const text = await readFileAsText(file);
          const result = await parseDocumentUnified({
            mode,
            strategy,
            fileName: file.name,
            mimeType: file.type || 'text/plain',
            rawText: text,
            clientFormatHint,
            defaultBranch: currentBranch,
            preferredChain: aiModelConfig?.parseDocument,
            triggeredByName,
          });
          pushParseResult(result);
          successCount++;
        } else {
          let dataUrl = await readFileAsDataUrl(file);
          let finalMime = file.type || 'image/jpeg';
          if (finalMime.startsWith('image/') && !finalMime.includes('svg')) {
            try {
              const compressed = await compressDocumentPreviewForFirestore(dataUrl, finalMime);
              if (compressed) {
                dataUrl = compressed;
                finalMime = 'image/jpeg';
              }
            } catch {
              // Keep original data URL if compression fails
            }
          }
          const result = await parseDocumentUnified({
            mode,
            strategy: strategy === 'local_deterministic' ? 'ai_multimodal' : strategy,
            fileName: file.name,
            mimeType: finalMime,
            fileBase64: dataUrl,
            clientFormatHint,
            defaultBranch: currentBranch,
            preferredChain: aiModelConfig?.parseDocument,
            triggeredByName,
          });
          pushParseResult(result);
          successCount++;
        }
      }
      if (successCount > 0) {
        onToast(
          successCount === 1
            ? `Parsed "${fileArray[0].name}" successfully.`
            : `Parsed ${successCount} documents into the review queue.`
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to parse selected file(s).';
      setParseError(msg);
    } finally {
      setIsParsing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleParsePastedText = async () => {
    if (!rawTextInput.trim()) {
      setParseError('Paste Purchase Order text, CSV, JSON, email body, or Bank Check / MICR text first.');
      return;
    }
    setIsParsing(true);
    setParseError(null);
    try {
      const result = await parseDocumentUnified({
        mode,
        strategy,
        fileName: rawFileName.trim() || 'pasted-document.txt',
        mimeType: rawTextInput.trim().startsWith('{')
          ? 'application/json'
          : rawFileName.toLowerCase().endsWith('.csv')
          ? 'text/csv'
          : 'text/plain',
        rawText: rawTextInput,
        clientFormatHint,
        defaultBranch: currentBranch,
        preferredChain: aiModelConfig?.parseDocument,
        triggeredByName,
      });
      pushParseResult(result);
      onToast(`Parsed ${result.documentType === 'purchase_order' ? 'Purchase Order' : 'Bank Check'}: ${result.formatLabel}`);
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : 'Failed to parse document text.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleRunSamplePreset = async (presetId: string) => {
    const preset = SAMPLE_DOCUMENT_PRESETS.find((s) => s.id === presetId);
    if (!preset) return;
    setIsParsing(true);
    setParseError(null);
    setRawTextInput(preset.rawText);
    setRawFileName(preset.fileName);
    try {
      const result = await parseDocumentUnified({
        mode: 'auto',
        strategy: strategy === 'ai_multimodal' ? 'ai_multimodal' : 'local_deterministic',
        fileName: preset.fileName,
        mimeType: preset.mimeType,
        rawText: preset.rawText,
        clientFormatHint,
        defaultBranch: currentBranch,
      });
      pushParseResult(result);
      onToast(`Parsed sample "${preset.title}" (${result.formatLabel}).`);
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : 'Failed to parse sample document.');
    } finally {
      setIsParsing(false);
    }
  };

  // --- Live PO Editing Handlers ---
  const updatePoField = (updates: Partial<ParsedPurchaseOrderData>) => {
    updateActiveResult((curr) => {
      if (!curr.purchaseOrder) return curr;
      const merged = normalizePurchaseOrderData(
        { ...curr.purchaseOrder, ...updates },
        currentBranch
      );
      const auditChecks = validateParsedPurchaseOrder(merged);
      return {
        ...curr,
        purchaseOrder: merged,
        auditChecks,
        summary: `${merged.clientCompany || 'Client PO'} (${merged.poNumber || 'No PO#'}) · ${merged.lineItems.length} item(s) · ₱${merged.computedTotalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
      };
    });
  };

  const updatePoLineItem = (idx: number, patch: Partial<OrderLineItem>) => {
    if (!activeResult?.purchaseOrder) return;
    const nextItems = activeResult.purchaseOrder.lineItems.map((it, i) => {
      if (i !== idx) return it;
      const qty = patch.quantity !== undefined ? Number(patch.quantity) || 0 : it.quantity;
      const price = patch.unitPrice !== undefined ? Number(patch.unitPrice) || 0 : it.unitPrice;
      return {
        ...it,
        ...patch,
        quantity: qty,
        unitPrice: price,
        lineTotal: Math.round(qty * price * 100) / 100,
      };
    });
    updatePoField({ lineItems: nextItems });
  };

  const addPoLineItem = () => {
    if (!activeResult?.purchaseOrder) return;
    const nextIdx = activeResult.purchaseOrder.lineItems.length + 1;
    const nextItems: OrderLineItem[] = [
      ...activeResult.purchaseOrder.lineItems,
      {
        id: `manual_item_${Date.now()}`,
        itemCode: `SKU-${String(nextIdx).padStart(3, '0')}`,
        description: '',
        quantity: 1,
        uom: 'boxes',
        unitPrice: 0,
        lineTotal: 0,
      },
    ];
    updatePoField({ lineItems: nextItems });
  };

  const removePoLineItem = (idx: number) => {
    if (!activeResult?.purchaseOrder) return;
    const nextItems = activeResult.purchaseOrder.lineItems.filter((_, i) => i !== idx);
    updatePoField({ lineItems: nextItems });
  };

  // --- Live Bank Check Editing Handlers ---
  const updateCheckField = (updates: Partial<ParsedBankCheckData>) => {
    updateActiveResult((curr) => {
      if (!curr.bankCheck) return curr;
      const merged = normalizeBankCheckData({ ...curr.bankCheck, ...updates });
      const auditChecks = validateParsedBankCheck(merged);
      return {
        ...curr,
        bankCheck: merged,
        auditChecks,
        summary: `${merged.bankName} Check #${merged.checkNumber || 'Unknown'} · ₱${merged.amount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
      };
    });
  };

  const handleCommitToErp = async () => {
    if (!activeResult) return;
    setIsCommitting(true);
    try {
      if (activeResult.documentType === 'purchase_order' && activeResult.purchaseOrder) {
        const order = convertParsedPoToSalesOrder(
          activeResult.purchaseOrder,
          existingSalesOrderCount,
          activeResult.sourceFileName
        );
        await onCommitSalesOrder(order);
        updateActiveResult((curr) => ({
          ...curr,
          committedRecordId: order.id,
          committedRecordLabel: order.orderNumber,
        }));
      } else if (activeResult.documentType === 'bank_check' && activeResult.bankCheck) {
        const checkPayload = convertParsedCheckToBankCheck(
          activeResult.bankCheck,
          currentBranch,
          {
            fileName: activeResult.sourceFileName,
            fileType: activeResult.sourceMimeType,
            previewDataUrl: activeResult.sourcePreviewUrl,
          },
          activeResult.confidenceScore
        );
        await onCommitBankCheck(checkPayload);
        updateActiveResult((curr) => ({
          ...curr,
          committedRecordId: checkPayload.checkNumber,
          committedRecordLabel: `Check #${checkPayload.checkNumber}`,
        }));
      }
    } finally {
      setIsCommitting(false);
    }
  };

  const handleExportActiveJson = () => {
    if (!activeResult) return;
    const payload = {
      documentType: activeResult.documentType,
      detectedFormat: activeResult.detectedFormat,
      formatLabel: activeResult.formatLabel,
      engineUsed: activeResult.engineUsed,
      modelUsed: activeResult.modelUsed,
      confidenceScore: activeResult.confidenceScore,
      sourceFileName: activeResult.sourceFileName,
      parsedAt: activeResult.parsedAt,
      auditChecks: activeResult.auditChecks,
      data:
        activeResult.documentType === 'purchase_order'
          ? activeResult.purchaseOrder
          : activeResult.bankCheck,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `parsed_${activeResult.documentType}_${Date.now()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onToast('Exported normalized JSON output.');
  };

  const errorCount = activeResult
    ? activeResult.auditChecks.filter((c) => c.severity === 'error').length
    : 0;
  const warningCount = activeResult
    ? activeResult.auditChecks.filter((c) => c.severity === 'warning').length
    : 0;

  return (
    <div className="space-y-6">
      {/* Parser Controls Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label="Document parsing mode">
            {(
              [
                { id: 'auto', label: 'Auto-Detect' },
                { id: 'purchase_order', label: 'Purchase Orders' },
                { id: 'bank_check', label: 'Bank Checks' },
              ] as Array<{ id: ParserModeSelection; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  mode === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600">
            <label htmlFor="parser-strategy-select" className="font-medium text-slate-500 whitespace-nowrap">
              Engine Strategy
            </label>
            <select
              id="parser-strategy-select"
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as ParserExecutionStrategy)}
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            >
              <option value="auto_hybrid">Auto Hybrid (Local + Gemini Vision)</option>
              <option value="local_deterministic">Instant Local Parser (Text / CSV / JSON / MICR)</option>
              <option value="ai_multimodal">AI Multimodal (Gemini Vision + Schema)</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums">
          <span>{parsedQueue.length} document{parsedQueue.length === 1 ? '' : 's'} parsed</span>
          <span aria-hidden="true">·</span>
          <span>15 Philippine banks + BRSTN registry</span>
          <span aria-hidden="true">·</span>
          <span>Branch: {BRANCHES[currentBranch].warehouseCode}</span>
        </div>
      </div>

      {/* Main 2-Column Parsing Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (5 cols): Ingestion + Format Samples + Session Queue */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Input Method Tabs */}
            <div className="flex border-b border-slate-200 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setInputTab('upload')}
                className={`flex-1 px-3 py-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  inputTab === 'upload'
                    ? 'border-blue-600 text-blue-700 bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Files</span>
              </button>
              <button
                type="button"
                onClick={() => setInputTab('paste')}
                className={`flex-1 px-3 py-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  inputTab === 'paste'
                    ? 'border-blue-600 text-blue-700 bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5" />
                <span>Paste Text / CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setInputTab('samples')}
                className={`flex-1 px-3 py-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  inputTab === 'samples'
                    ? 'border-blue-600 text-blue-700 bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Sample Formats</span>
              </button>
            </div>

            <div className="p-5 space-y-4">
              {inputTab === 'upload' && (
                <div className="space-y-4">
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      if (e.dataTransfer.files?.length) {
                        void handleFilesSelected(e.dataTransfer.files);
                      }
                    }}
                    className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
                      isDragging
                        ? 'border-blue-500 bg-blue-50/60'
                        : 'border-slate-300 bg-slate-50/50 hover:border-slate-400'
                    }`}
                  >
                    <ScanLine className="w-8 h-8 text-blue-600 mx-auto mb-2.5" />
                    <p className="text-sm font-semibold text-slate-900">
                      Drop Purchase Orders or Bank Checks here
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      PDF, PNG, JPG, WEBP, SVG, CSV, TSV, JSON, EML, or TXT · Multi-file batch supported
                    </p>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.svg,.csv,.tsv,.json,.txt,.eml,.xml"
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          void handleFilesSelected(e.target.files);
                        }
                      }}
                      className="hidden"
                      aria-label="Upload purchase orders or bank checks"
                    />
                    <button
                      type="button"
                      disabled={isParsing}
                      onClick={() => fileInputRef.current?.click()}
                      className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                    >
                      {isParsing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Upload className="w-4 h-4" />
                      )}
                      <span>{isParsing ? 'Parsing Document...' : 'Select Document Files'}</span>
                    </button>
                  </div>
                </div>
              )}

              {inputTab === 'paste' && (
                <div className="space-y-3">
                  <div>
                    <label htmlFor="parser-filename-input" className="block text-xs font-semibold text-slate-700 mb-1">
                      Source Reference Name
                    </label>
                    <input
                      id="parser-filename-input"
                      type="text"
                      value={rawFileName}
                      onChange={(e) => setRawFileName(e.target.value)}
                      placeholder="e.g. sm_retail_po_2026.csv or bdo_check.txt"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="parser-raw-text" className="block text-xs font-semibold text-slate-700 mb-1">
                      Raw PO Text, Email Body, CSV, JSON, or Check / MICR Data
                    </label>
                    <textarea
                      id="parser-raw-text"
                      rows={10}
                      value={rawTextInput}
                      onChange={(e) => setRawTextInput(e.target.value)}
                      placeholder="Paste any client Purchase Order (email, tabular text, CSV, JSON) or bank check text & MICR line..."
                      className="w-full px-3 py-2.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setRawTextInput('')}
                      className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      disabled={isParsing || !rawTextInput.trim()}
                      onClick={() => void handleParsePastedText()}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                    >
                      {isParsing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ScanLine className="w-3.5 h-3.5" />
                      )}
                      <span>{isParsing ? 'Parsing...' : 'Parse Document'}</span>
                    </button>
                  </div>
                </div>
              )}

              {inputTab === 'samples' && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 mb-2">
                      Purchase Order Client Formats
                    </h3>
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                      {SAMPLE_DOCUMENT_PRESETS.filter((s) => s.documentType === 'purchase_order').map(
                        (preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            disabled={isParsing}
                            onClick={() => void handleRunSamplePreset(preset.id)}
                            className="w-full px-3.5 py-2.5 text-left bg-white hover:bg-blue-50/50 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {preset.title}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                {preset.formatTag} · {preset.subtitle}
                              </div>
                            </div>
                            <span className="text-xs font-semibold text-blue-600 shrink-0">
                              Parse
                            </span>
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 mb-2">
                      Bank Check Formats &amp; Clearing Audits
                    </h3>
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                      {SAMPLE_DOCUMENT_PRESETS.filter((s) => s.documentType === 'bank_check').map(
                        (preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            disabled={isParsing}
                            onClick={() => void handleRunSamplePreset(preset.id)}
                            className="w-full px-3.5 py-2.5 text-left bg-white hover:bg-amber-50/50 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {preset.title}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                {preset.formatTag} · {preset.subtitle}
                              </div>
                            </div>
                            <span className="text-xs font-semibold text-blue-600 shrink-0">
                              Parse
                            </span>
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Optional Client / Bank Format Hint */}
              <div className="pt-3 border-t border-slate-100">
                <label
                  htmlFor="parser-format-hint"
                  className="block text-xs font-medium text-slate-600 mb-1"
                >
                  Optional Client or Bank Template Hint
                </label>
                <input
                  id="parser-format-hint"
                  type="text"
                  value={clientFormatHint}
                  onChange={(e) => setClientFormatHint(e.target.value)}
                  placeholder="e.g. Client unit prices include 12% VAT; check date is DD/MM/YYYY"
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              {parseError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{parseError}</span>
                </div>
              )}
            </div>
          </section>

          {/* Session Parsed Queue */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-900">
                Parsed Document Queue ({parsedQueue.length})
              </h2>
              {parsedQueue.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setParsedQueue([]);
                    setActiveResultId(null);
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-rose-600 cursor-pointer"
                >
                  Clear Queue
                </button>
              )}
            </div>

            {parsedQueue.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Upload a Purchase Order or Bank Check, or click any sample format above to run the engine.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {parsedQueue.map((item) => {
                  const isSelected = activeResult?.id === item.id;
                  const errs = item.auditChecks.filter((c) => c.severity === 'error').length;
                  const warns = item.auditChecks.filter((c) => c.severity === 'warning').length;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveResultId(item.id)}
                      className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                        isSelected ? 'bg-blue-50/70' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          {item.sourceFileName}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                          {item.confidenceScore}%
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 truncate mt-0.5">
                        {item.summary}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-1">
                        <span>
                          {item.documentType === 'purchase_order' ? 'Purchase Order' : 'Bank Check'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{item.formatLabel}</span>
                        {item.committedRecordLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-700 font-semibold">
                              Saved ({item.committedRecordLabel})
                            </span>
                          </>
                        )}
                        {errs > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-rose-700 font-semibold">{errs} flag(s)</span>
                          </>
                        )}
                        {errs === 0 && warns > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 font-semibold">{warns} notice(s)</span>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN (7 cols): Structured Output, Audit Checks & Editable Commit Form */}
        <div className="lg:col-span-7">
          {!activeResult ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
              <FileText className="w-10 h-10 text-slate-300 mx-auto" />
              <h2 className="text-base font-semibold text-slate-900">
                Multi-Format Document Parser Ready
              </h2>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                Ingest client Purchase Orders (tabular PDFs, spreadsheets, emails, JSON/EDI) or Bank Checks from Metrobank, BDO, BPI, Security Bank, Landbank, and more. Every extraction is normalized, audited, and ready to commit straight to Cloud Firestore.
              </p>
              <div className="pt-2 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleRunSamplePreset('po_retail_tabular')}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
                >
                  Try Retail PO Sample
                </button>
                <button
                  type="button"
                  onClick={() => void handleRunSamplePreset('check_metrobank_corp')}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  Try Metrobank Check Sample
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {/* Parsed Header Bar */}
              <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-blue-700">
                      {activeResult.documentType === 'purchase_order'
                        ? 'Purchase Order'
                        : 'Bank Check'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{activeResult.formatLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {activeResult.engineUsed === 'deterministic_local'
                        ? 'Local Deterministic Engine'
                        : `${activeResult.providerId || 'gemini'} / ${activeResult.modelUsed || 'gemini-4-hydrogen'}`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Confidence {activeResult.confidenceScore}%
                    </span>
                    {activeResult.aiUsage && activeResult.aiUsage.totalTokens > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-emerald-700">
                          {activeResult.aiUsage.totalTokens.toLocaleString()} tok · ₱{activeResult.aiUsage.costPhp.toFixed(4)}
                        </span>
                      </>
                    )}
                  </div>
                  <h2 className="text-base font-bold text-slate-900 mt-1 truncate">
                    {activeResult.sourceFileName}
                  </h2>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowRawJson((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>{showRawJson ? 'Edit Form' : 'Inspect JSON'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportActiveJson}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export JSON</span>
                  </button>
                </div>
              </div>

              {/* Automated Audit & Verification Checklist */}
              <div className="px-5 py-3.5 bg-slate-50/70 border-b border-slate-200 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    Automated Verification &amp; Audit Rules
                  </span>
                  <span className="text-slate-500 tabular-nums">
                    {errorCount === 0 && warningCount === 0
                      ? 'All checks passed'
                      : `${errorCount} error(s) · ${warningCount} warning(s)`}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {activeResult.auditChecks.map((chk) => (
                    <div
                      key={chk.id}
                      className={`px-3 py-2 rounded-lg border text-xs flex items-start gap-2 ${
                        chk.severity === 'error'
                          ? 'bg-rose-50/80 border-rose-200 text-rose-900'
                          : chk.severity === 'warning'
                          ? 'bg-amber-50/80 border-amber-200 text-amber-900'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {chk.severity === 'error' ? (
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      ) : chk.severity === 'warning' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold">{chk.label}</div>
                        <div className="text-[11px] opacity-90 leading-snug mt-0.5">
                          {chk.detail}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Source Image Preview (if scanned image) */}
              {activeResult.sourcePreviewUrl &&
                activeResult.sourceMimeType.startsWith('image/') && (
                  <div className="px-5 py-3 border-b border-slate-200 bg-slate-50">
                    <img
                      src={activeResult.sourcePreviewUrl}
                      alt={`Scanned preview of ${activeResult.sourceFileName}`}
                      referrerPolicy="no-referrer"
                      className="max-h-52 mx-auto rounded-lg border border-slate-200 object-contain"
                    />
                  </div>
                )}

              {/* Raw JSON Inspector OR Structured Form */}
              {showRawJson ? (
                <div className="p-5">
                  <pre className="p-4 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto max-h-[540px] leading-relaxed">
                    {JSON.stringify(
                      activeResult.documentType === 'purchase_order'
                        ? activeResult.purchaseOrder
                        : activeResult.bankCheck,
                      null,
                      2
                    )}
                  </pre>
                </div>
              ) : activeResult.documentType === 'purchase_order' && activeResult.purchaseOrder ? (
                /* PURCHASE ORDER STRUCTURED EDITOR */
                <div className="p-5 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div>
                      <label htmlFor="po-number-field" className="block text-xs font-medium text-slate-600 mb-1">
                        Client PO Number
                      </label>
                      <input
                        id="po-number-field"
                        type="text"
                        value={activeResult.purchaseOrder.poNumber}
                        onChange={(e) => updatePoField({ poNumber: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="po-company-field" className="block text-xs font-medium text-slate-600 mb-1">
                        Client Company
                      </label>
                      <input
                        id="po-company-field"
                        type="text"
                        value={activeResult.purchaseOrder.clientCompany}
                        onChange={(e) => updatePoField({ clientCompany: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 font-medium"
                      />
                    </div>
                    <div>
                      <label htmlFor="po-contact-field" className="block text-xs font-medium text-slate-600 mb-1">
                        Contact Person
                      </label>
                      <input
                        id="po-contact-field"
                        type="text"
                        value={activeResult.purchaseOrder.clientName}
                        onChange={(e) => updatePoField({ clientName: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="po-email-field" className="block text-xs font-medium text-slate-600 mb-1">
                        Client Email
                      </label>
                      <input
                        id="po-email-field"
                        type="email"
                        value={activeResult.purchaseOrder.clientEmail}
                        onChange={(e) => updatePoField({ clientEmail: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="po-tin-field" className="block text-xs font-medium text-slate-600 mb-1">
                        Client TIN
                      </label>
                      <input
                        id="po-tin-field"
                        type="text"
                        value={activeResult.purchaseOrder.clientTin}
                        onChange={(e) => updatePoField({ clientTin: e.target.value })}
                        placeholder="000-000-000-000"
                        className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="po-order-date" className="block text-xs font-medium text-slate-600 mb-1">
                        Order Date
                      </label>
                      <input
                        id="po-order-date"
                        type="date"
                        value={activeResult.purchaseOrder.orderDate}
                        onChange={(e) => updatePoField({ orderDate: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="po-delivery-date" className="block text-xs font-medium text-slate-600 mb-1">
                        Requested Delivery
                      </label>
                      <input
                        id="po-delivery-date"
                        type="date"
                        value={activeResult.purchaseOrder.requestedDeliveryDate}
                        onChange={(e) => updatePoField({ requestedDeliveryDate: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="po-branch-field" className="block text-xs font-medium text-slate-600 mb-1">
                        Fulfillment Branch
                      </label>
                      <select
                        id="po-branch-field"
                        value={activeResult.purchaseOrder.branchId}
                        onChange={(e) => updatePoField({ branchId: e.target.value as BranchId })}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      >
                        <option value="davao_main">Davao Main (WH-DVO-01)</option>
                        <option value="gensan">General Santos (WH-GES-02)</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="po-address-field" className="block text-xs font-medium text-slate-600 mb-1">
                        Delivery Address
                      </label>
                      <input
                        id="po-address-field"
                        type="text"
                        value={activeResult.purchaseOrder.deliveryAddress}
                        onChange={(e) => updatePoField({ deliveryAddress: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="po-vat-mode" className="block text-xs font-medium text-slate-600 mb-1">
                        Pricing VAT Mode
                      </label>
                      <select
                        id="po-vat-mode"
                        value={activeResult.purchaseOrder.vatMode}
                        onChange={(e) =>
                          updatePoField({
                            vatMode: e.target.value as 'exclusive' | 'inclusive' | 'exempt',
                          })
                        }
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      >
                        <option value="exclusive">VAT-Exclusive (+12% VAT)</option>
                        <option value="inclusive">VAT-Inclusive (12% included)</option>
                        <option value="exempt">VAT-Exempt / Zero-Rated</option>
                      </select>
                    </div>
                  </div>

                  {/* Line Items Table */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-slate-900">
                        Parsed Line Items ({activeResult.purchaseOrder.lineItems.length})
                      </h3>
                      <button
                        type="button"
                        onClick={addPoLineItem}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Line</span>
                      </button>
                    </div>

                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                            <th className="px-2.5 py-2">SKU</th>
                            <th className="px-2.5 py-2">Description</th>
                            <th className="px-2.5 py-2 text-right">Qty</th>
                            <th className="px-2.5 py-2">UOM</th>
                            <th className="px-2.5 py-2 text-right">Unit Price</th>
                            <th className="px-2.5 py-2 text-right">Line Total</th>
                            <th className="px-2 py-2 w-8" aria-label="Remove item" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {activeResult.purchaseOrder.lineItems.map((item, idx) => (
                            <tr key={item.id} className="hover:bg-slate-50/50">
                              <td className="px-2 py-1.5 w-28">
                                <input
                                  type="text"
                                  aria-label={`Line ${idx + 1} SKU`}
                                  value={item.itemCode}
                                  onChange={(e) =>
                                    updatePoLineItem(idx, { itemCode: e.target.value })
                                  }
                                  className="w-full px-2 py-1 text-xs font-mono border border-slate-200 rounded bg-white"
                                />
                              </td>
                              <td className="px-2 py-1.5 min-w-[170px]">
                                <input
                                  type="text"
                                  aria-label={`Line ${idx + 1} description`}
                                  value={item.description}
                                  onChange={(e) =>
                                    updatePoLineItem(idx, { description: e.target.value })
                                  }
                                  className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                                />
                              </td>
                              <td className="px-2 py-1.5 w-16">
                                <input
                                  type="number"
                                  min={0}
                                  aria-label={`Line ${idx + 1} quantity`}
                                  value={item.quantity}
                                  onChange={(e) =>
                                    updatePoLineItem(idx, { quantity: Number(e.target.value) })
                                  }
                                  className="w-full px-2 py-1 text-xs font-mono tabular-nums text-right border border-slate-200 rounded bg-white"
                                />
                              </td>
                              <td className="px-2 py-1.5 w-20">
                                <input
                                  type="text"
                                  aria-label={`Line ${idx + 1} UOM`}
                                  value={item.uom}
                                  onChange={(e) => updatePoLineItem(idx, { uom: e.target.value })}
                                  className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                                />
                              </td>
                              <td className="px-2 py-1.5 w-28">
                                <input
                                  type="number"
                                  step="0.01"
                                  min={0}
                                  aria-label={`Line ${idx + 1} unit price`}
                                  value={item.unitPrice}
                                  onChange={(e) =>
                                    updatePoLineItem(idx, { unitPrice: Number(e.target.value) })
                                  }
                                  className="w-full px-2 py-1 text-xs font-mono tabular-nums text-right border border-slate-200 rounded bg-white"
                                />
                              </td>
                              <td className="px-2.5 py-1.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                                ₱{item.lineTotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                              </td>
                              <td className="px-1.5 py-1.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => removePoLineItem(idx)}
                                  aria-label={`Remove line item ${idx + 1}`}
                                  className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Totals Summary */}
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2 border-t border-slate-100">
                      <div className="text-xs text-slate-500">
                        Payment Terms: <strong className="text-slate-800">{activeResult.purchaseOrder.paymentTerms}</strong>
                        {activeResult.purchaseOrder.notes && (
                          <div className="mt-1 text-[11px] text-slate-500">
                            Notes: {activeResult.purchaseOrder.notes}
                          </div>
                        )}
                      </div>
                      <div className="text-xs space-y-1 min-w-[230px] font-mono tabular-nums">
                        <div className="flex justify-between text-slate-600">
                          <span>Vatable Subtotal</span>
                          <span>
                            ₱{activeResult.purchaseOrder.computedSubtotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>12% Philippine VAT</span>
                          <span>
                            ₱{activeResult.purchaseOrder.computedTaxAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-200">
                          <span>Grand Total</span>
                          <span>
                            ₱{activeResult.purchaseOrder.computedTotalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : activeResult.documentType === 'bank_check' && activeResult.bankCheck ? (
                /* BANK CHECK STRUCTURED EDITOR */
                <div className="p-5 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div className="sm:col-span-2">
                      <label htmlFor="chk-bank-name" className="block text-xs font-medium text-slate-600 mb-1">
                        Issuing Bank
                      </label>
                      <input
                        id="chk-bank-name"
                        list="ph-banks-datalist"
                        type="text"
                        value={activeResult.bankCheck.bankName}
                        onChange={(e) => updateCheckField({ bankName: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                      <datalist id="ph-banks-datalist">
                        {PHILIPPINE_BANK_REGISTRY.map((b) => (
                          <option key={b.shortCode} value={b.officialName} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label htmlFor="chk-type" className="block text-xs font-medium text-slate-600 mb-1">
                        Check Category
                      </label>
                      <select
                        id="chk-type"
                        value={activeResult.bankCheck.checkType}
                        onChange={(e) =>
                          updateCheckField({ checkType: e.target.value as BankCheckCategory })
                        }
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      >
                        <option value="corporate_check">Corporate Commercial Check</option>
                        <option value="managers_check">Manager&apos;s Check (MC)</option>
                        <option value="cashiers_check">Cashier&apos;s Check (CC)</option>
                        <option value="personal_check">Personal Check</option>
                        <option value="government_check">Government / MDS Check</option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="chk-number" className="block text-xs font-medium text-slate-600 mb-1">
                        Check Number
                      </label>
                      <input
                        id="chk-number"
                        type="text"
                        value={activeResult.bankCheck.checkNumber}
                        onChange={(e) => updateCheckField({ checkNumber: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="chk-brstn" className="block text-xs font-medium text-slate-600 mb-1">
                        BRSTN Routing Code
                      </label>
                      <input
                        id="chk-brstn"
                        type="text"
                        value={activeResult.bankCheck.brstnCode}
                        onChange={(e) => updateCheckField({ brstnCode: e.target.value })}
                        placeholder="01026-0014"
                        className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="chk-account" className="block text-xs font-medium text-slate-600 mb-1">
                        Drawer Account #
                      </label>
                      <input
                        id="chk-account"
                        type="text"
                        value={activeResult.bankCheck.accountNumber}
                        onChange={(e) => updateCheckField({ accountNumber: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>

                    <div>
                      <label htmlFor="chk-date" className="block text-xs font-medium text-slate-600 mb-1">
                        Check Date
                      </label>
                      <input
                        id="chk-date"
                        type="date"
                        value={activeResult.bankCheck.checkDate}
                        onChange={(e) => updateCheckField({ checkDate: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="chk-branch" className="block text-xs font-medium text-slate-600 mb-1">
                        Issuing Branch
                      </label>
                      <input
                        id="chk-branch"
                        type="text"
                        value={activeResult.bankCheck.branch}
                        onChange={(e) => updateCheckField({ branch: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="chk-amount" className="block text-xs font-medium text-slate-600 mb-1">
                        Amount in Figures (PHP)
                      </label>
                      <input
                        id="chk-amount"
                        type="number"
                        step="0.01"
                        min={0}
                        value={activeResult.bankCheck.amount}
                        onChange={(e) =>
                          updateCheckField({ amount: Number(e.target.value) || 0 })
                        }
                        className="w-full px-3 py-1.5 text-xs font-mono tabular-nums font-bold bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label htmlFor="chk-payee" className="block text-xs font-medium text-slate-600 mb-1">
                        Pay to the Order Of (Payee)
                      </label>
                      <input
                        id="chk-payee"
                        type="text"
                        value={activeResult.bankCheck.payee}
                        onChange={(e) => updateCheckField({ payee: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 font-medium"
                      />
                    </div>
                    <div>
                      <label htmlFor="chk-issuer" className="block text-xs font-medium text-slate-600 mb-1">
                        Drawer / Issuer Name
                      </label>
                      <input
                        id="chk-issuer"
                        type="text"
                        value={activeResult.bankCheck.issuerName}
                        onChange={(e) => updateCheckField({ issuerName: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="chk-words" className="block text-xs font-medium text-slate-600">
                          Amount in Words (Legal Tender Line)
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            updateCheckField({
                              amountInWords: numberToWordsPHP(activeResult.bankCheck!.amount),
                            })
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Sync Words from Figures</span>
                        </button>
                      </div>
                      <input
                        id="chk-words"
                        type="text"
                        value={activeResult.bankCheck.amountInWords}
                        onChange={(e) => updateCheckField({ amountInWords: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label htmlFor="chk-micr" className="block text-xs font-medium text-slate-600 mb-1">
                        E-13B MICR Line
                      </label>
                      <input
                        id="chk-micr"
                        type="text"
                        value={activeResult.bankCheck.micrLine}
                        onChange={(e) => updateCheckField({ micrLine: e.target.value })}
                        placeholder="⑈0004928104⑈ ⑆01026-0014⑆ 007-482-910234⑈"
                        className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
                      />
                    </div>
                    <div className="flex items-end pb-1.5">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activeResult.bankCheck.isCrossed}
                          onChange={(e) => updateCheckField({ isCrossed: e.target.checked })}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span>Crossed Check (A/C Payee Only)</span>
                      </label>
                    </div>

                    <div className="sm:col-span-3">
                      <label htmlFor="chk-remarks" className="block text-xs font-medium text-slate-600 mb-1">
                        Memo / Clearing Remarks
                      </label>
                      <input
                        id="chk-remarks"
                        type="text"
                        value={activeResult.bankCheck.remarks}
                        onChange={(e) => updateCheckField({ remarks: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Footer Commit Bar */}
              <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-500 flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-slate-400" />
                  <span>
                    {activeResult.committedRecordLabel
                      ? `Committed to Cloud Firestore as ${activeResult.committedRecordLabel}`
                      : activeResult.documentType === 'purchase_order'
                      ? 'Saves into Sales Orders ledger & auto-syncs client directory'
                      : 'Saves into Bank Checks clearing vault for deposit slip batching'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {activeResult.committedRecordLabel ? (
                    <button
                      type="button"
                      onClick={
                        activeResult.documentType === 'purchase_order'
                          ? onNavigateToSalesOrders
                          : onNavigateToBankChecks
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer"
                    >
                      <span>
                        Open in{' '}
                        {activeResult.documentType === 'purchase_order'
                          ? 'Sales Orders'
                          : 'Bank Checks'}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isCommitting}
                      onClick={() => void handleCommitToErp()}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                    >
                      {isCommitting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : activeResult.documentType === 'purchase_order' ? (
                        <ShoppingCart className="w-3.5 h-3.5" />
                      ) : (
                        <CreditCard className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isCommitting
                          ? 'Saving to Firestore...'
                          : activeResult.documentType === 'purchase_order'
                          ? 'Commit to Sales Orders'
                          : 'Commit to Bank Checks'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
