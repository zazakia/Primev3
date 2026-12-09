/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useRef, useState } from 'react';
import {
  X,
  CheckCircle2,
  Mail,
  FileText,
  FileSpreadsheet,
  Image as ImageIcon,
  Paperclip,
  Plus,
  Trash2,
  AlertCircle,
  AlertTriangle,
  ShieldAlert,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  DEFAULT_WORKSPACE_GOVERNANCE,
  EmailAttachmentInfo,
  FieldConfidenceMap,
  IncomingSalesOrderEmail,
  LearnedMappingRule,
  SalesOrder,
  SalesOrderStatus,
  OrderLineItem,
  WorkspaceGovernanceConfig,
} from '../types/salesOrder';
import { CustomerRecord } from '../types/customer';
import { CustomerLedgerEntry } from '../types/settlement';
import { BranchId, BRANCHES } from '../types/branchesAndRoles';
import { calculateOrderTotals, generateOrderNumber } from '../utils/salesOrderStorage';
import { formatAttachmentSize } from '../utils/emailAttachmentUtils';
import { applyLearnedMappings, extractMappingCorrections } from '../utils/mappingLearner';
import {
  buildStatusHistoryEntry,
  LOW_CONFIDENCE_THRESHOLD,
  validateSalesOrderControls,
} from '../utils/orderValidationEngine';
import { DocumentViewer } from './DocumentViewer';

interface SalesOrderSplitModalProps {
  isOpen: boolean;
  onClose: () => void;
  email?: IncomingSalesOrderEmail | null;
  incomingEmail?: IncomingSalesOrderEmail | null;
  existingOrder?: SalesOrder | null;
  defaultBranch?: BranchId;
  connectedMailboxEmail?: string;
  existingOrders?: SalesOrder[];
  customers?: CustomerRecord[];
  ledgerEntries?: CustomerLedgerEntry[];
  mappingRules?: LearnedMappingRule[];
  governanceConfig?: WorkspaceGovernanceConfig;
  currentUserName?: string;
  currentUserUid?: string;
  onSaveMappingRules?: (rules: LearnedMappingRule[]) => void;
  onSaveOrder: (order: SalesOrder) => void;
}

export const SalesOrderSplitModal: React.FC<SalesOrderSplitModalProps> = (props) => {
  if (!props.isOpen) return null;
  return <SalesOrderSplitModalContent {...props} />;
};

const SalesOrderSplitModalContent: React.FC<SalesOrderSplitModalProps> = ({
  onClose,
  email,
  incomingEmail,
  existingOrder,
  defaultBranch = 'davao_main',
  connectedMailboxEmail,
  existingOrders = [],
  customers = [],
  ledgerEntries = [],
  mappingRules = [],
  governanceConfig = DEFAULT_WORKSPACE_GOVERNANCE,
  currentUserName = 'Sales Staff',
  currentUserUid,
  onSaveMappingRules,
  onSaveOrder,
}) => {
  const activeEmail: IncomingSalesOrderEmail = email || incomingEmail || {
    id: existingOrder?.sourceEmailId || `manual_order_${Date.now()}`,
    threadId: 'th_manual',
    subject: existingOrder?.sourceEmailSubject || 'Manual Sales Order Entry - Prime Choice Marketing Corporation',
    fromName: existingOrder?.clientName || '',
    fromEmail: existingOrder?.clientEmail || '',
    date: existingOrder?.orderDate || new Date().toISOString(),
    receivedAt: new Date().toISOString(),
    snippet: existingOrder?.notes || 'Direct sales order encoded through Prime Choice Marketing Corporation intake.',
    bodyText: existingOrder?.notes || 'Prime Choice Marketing Corporation sales order itemization and delivery commitment.',
    hasAttachment: false,
    isSalesOrder: true,
    confidenceScore: 100,
    status: 'new',
    suggestedOrder: existingOrder || {},
  };

  const rawSuggestedRef = useRef<Partial<SalesOrder>>(
    existingOrder ? {} : activeEmail.suggestedOrder || {}
  );

  const initialMappingResult = useMemo(() => {
    if (existingOrder) {
      return { mappedOrder: existingOrder as Partial<SalesOrder>, appliedSummaries: [] as string[] };
    }
    return applyLearnedMappings(activeEmail.suggestedOrder || {}, mappingRules);
  }, [existingOrder, activeEmail.suggestedOrder, mappingRules]);

  const initialSuggested = existingOrder || initialMappingResult.mappedOrder || {};
  const [appliedMappingNotes] = useState<string[]>(initialMappingResult.appliedSummaries);

  const fieldConfidences: FieldConfidenceMap | undefined =
    existingOrder?.fieldConfidences ||
    activeEmail.fieldConfidences ||
    activeEmail.primaryPoAttachment?.fieldConfidences;

  const getLowConfidence = (key: keyof FieldConfidenceMap): number | undefined => {
    const score = fieldConfidences?.[key];
    return typeof score === 'number' && score < LOW_CONFIDENCE_THRESHOLD ? score : undefined;
  };

  const resolvedBranch: BranchId =
    existingOrder?.branchId || initialSuggested.branchId || defaultBranch;
  const branchMeta = BRANCHES[resolvedBranch] || BRANCHES.davao_main;

  const [clientCompany, setClientCompany] = useState(
    initialSuggested.clientCompany || activeEmail.fromName || ''
  );
  const [clientName, setClientName] = useState(
    initialSuggested.clientName || activeEmail.fromName || ''
  );
  const [clientEmail, setClientEmail] = useState(
    initialSuggested.clientEmail || activeEmail.fromEmail || ''
  );
  const [clientPhone, setClientPhone] = useState(initialSuggested.clientPhone || '');
  const [clientPoNumber, setClientPoNumber] = useState(
    initialSuggested.clientPoNumber || existingOrder?.clientPoNumber || ''
  );
  const [deliveryAddress, setDeliveryAddress] = useState(
    initialSuggested.deliveryAddress || ''
  );
  const [city, setCity] = useState(initialSuggested.city || branchMeta.city);
  const [stateOrProvince, setStateOrProvince] = useState(
    initialSuggested.stateOrProvince || (resolvedBranch === 'gensan' ? 'South Cotabato' : 'Davao del Sur')
  );
  const [paymentTerms, setPaymentTerms] = useState(
    initialSuggested.paymentTerms || 'Check Upon Delivery (Metrobank)'
  );
  const [requestedDeliveryDate, setRequestedDeliveryDate] = useState(
    initialSuggested.requestedDeliveryDate || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );

  const [lineItems, setLineItems] = useState<OrderLineItem[]>(
    initialSuggested.lineItems && initialSuggested.lineItems.length > 0
      ? initialSuggested.lineItems
      : [
          {
            id: 'li_init_1',
            itemCode: '',
            description: '',
            quantity: 1,
            uom: 'pcs',
            unitPrice: 0,
            lineTotal: 0,
          },
        ]
  );

  const [discountAmount] = useState<number>(initialSuggested.discountAmount || 0);
  const [overrideDuplicatePo, setOverrideDuplicatePo] = useState(false);

  const availableAttachments: EmailAttachmentInfo[] = activeEmail.attachments || [];
  const defaultAttachment: EmailAttachmentInfo | null =
    activeEmail.primaryPoAttachment ||
    availableAttachments.find((att) => att.dataUrl || att.extractedText) ||
    availableAttachments[0] ||
    null;

  const [selectedAttachmentId, setSelectedAttachmentId] = useState<string>(
    defaultAttachment?.attachmentId || ''
  );
  const [leftPaneTab, setLeftPaneTab] = useState<'attachment' | 'email'>(
    defaultAttachment && (defaultAttachment.dataUrl || defaultAttachment.extractedText)
      ? 'attachment'
      : 'email'
  );

  const selectedAttachment =
    availableAttachments.find((att) => att.attachmentId === selectedAttachmentId) ||
    defaultAttachment;

  // Recalculate totals
  const totals = calculateOrderTotals(lineItems, discountAmount, 0.12);

  // Live Milestone 1 Order Validation Controls
  const validation = useMemo(
    () =>
      validateSalesOrderControls(
        {
          id: existingOrder?.id || 'draft_preview',
          clientPoNumber: clientPoNumber.trim() || undefined,
          clientCompany: clientCompany.trim() || clientName.trim(),
          clientName: clientName.trim(),
          clientEmail: clientEmail.trim(),
          lineItems,
          totalAmount: totals.totalAmount,
          amendedFromOrderId: existingOrder?.amendedFromOrderId,
        },
        existingOrders,
        customers,
        ledgerEntries,
        governanceConfig,
        fieldConfidences
      ),
    [
      existingOrder?.id,
      existingOrder?.amendedFromOrderId,
      clientPoNumber,
      clientCompany,
      clientName,
      clientEmail,
      lineItems,
      totals.totalAmount,
      existingOrders,
      customers,
      ledgerEntries,
      governanceConfig,
      fieldConfidences,
    ]
  );

  const isDuplicateBlocked = Boolean(validation.duplicateOrderNumber) && !overrideDuplicatePo;

  const handleUpdateItem = (id: string, field: keyof OrderLineItem, val: string) => {
    setLineItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const updated = { ...item, [field]: val };
        if (field === 'quantity' || field === 'unitPrice') {
          const qty = field === 'quantity' ? Math.max(0, Number(val) || 0) : item.quantity;
          const price = field === 'unitPrice' ? Math.max(0, Number(val) || 0) : item.unitPrice;
          updated.quantity = qty;
          updated.unitPrice = price;
          updated.lineTotal = qty * price;
        }
        return updated;
      })
    );
  };

  const handleAddItem = () => {
    const newItem: OrderLineItem = {
      id: `li_${Date.now()}`,
      itemCode: `PCMC-${String(lineItems.length + 1).padStart(3, '0')}`,
      description: '',
      quantity: 1,
      uom: 'pcs',
      unitPrice: 0,
      lineTotal: 0,
    };
    setLineItems([...lineItems, newItem]);
  };

  const handleRemoveItem = (id: string) => {
    if (lineItems.length <= 1) return;
    setLineItems(lineItems.filter((i) => i.id !== id));
  };

  const handleCommitOrder = () => {
    if (isDuplicateBlocked) return;
    const cleanCompany = (clientCompany.trim() || clientName.trim() || 'Commercial Client').slice(0, 200);
    const cleanName = (clientName.trim() || cleanCompany).slice(0, 160);
    const parsedSourceDate = Date.parse(activeEmail.date);
    const safeSourceDate = Number.isFinite(parsedSourceDate)
      ? new Date(parsedSourceDate).toISOString()
      : String(activeEmail.date || '').slice(0, 64);

    const resolvedStatus: SalesOrderStatus = validation.requiresCreditHold
      ? 'on_credit_hold'
      : existingOrder?.status || 'encoded';

    const historyEntry = buildStatusHistoryEntry(
      resolvedStatus,
      currentUserName,
      currentUserUid,
      resolvedBranch,
      validation.requiresCreditHold
        ? validation.creditHoldReason || 'Auto-routed to Credit Hold during Gate 1 encoding'
        : existingOrder?.amendedFromOrderId
        ? `PO Amendment v${existingOrder.version || 2} verified in Split-Screen review`
        : existingOrder
        ? 'Updated via Split-Screen review'
        : 'Encoded & verified via Split-Screen review (Approval Gate 1)'
    );

    const existingHistory = Array.isArray(existingOrder?.statusHistory)
      ? existingOrder.statusHistory
      : [];

    const newOrder: SalesOrder = {
      id: existingOrder?.id || `so_${Date.now()}`,
      orderNumber: existingOrder?.orderNumber || generateOrderNumber(),
      clientPoNumber: clientPoNumber.trim().slice(0, 64) || undefined,
      clientName: cleanName,
      clientCompany: cleanCompany,
      clientEmail: clientEmail.trim().slice(0, 254),
      clientPhone: clientPhone.trim().slice(0, 40),
      deliveryAddress: (deliveryAddress.trim() || branchMeta.city).slice(0, 400),
      city: (city.trim() || branchMeta.city).slice(0, 100),
      stateOrProvince: stateOrProvince.trim().slice(0, 100),
      postalCode: String(initialSuggested.postalCode || '8000').trim().slice(0, 20),
      orderDate: existingOrder?.orderDate || new Date().toISOString().slice(0, 10),
      requestedDeliveryDate: requestedDeliveryDate.trim().slice(0, 40),
      paymentTerms: (paymentTerms || 'Check Upon Delivery (Metrobank)').slice(0, 120),
      branchId: resolvedBranch,
      warehouseCode: branchMeta.warehouseCode,
      status: resolvedStatus,
      sourceEmailId: String(activeEmail.id || '').slice(0, 128),
      sourceEmailSubject: String(activeEmail.subject || '').slice(0, 300),
      sourceEmailFrom: String(activeEmail.fromEmail || '').slice(0, 254),
      sourceEmailDate: safeSourceDate.slice(0, 64),
      emailSnippet: String(activeEmail.snippet || '').slice(0, 1000),
      lineItems: lineItems.slice(0, 100).map((item) => ({
        ...item,
        itemCode: (item.itemCode.trim() || 'ITEM-001').slice(0, 64),
        description: (item.description.trim() || 'Commercial Goods').slice(0, 300),
      })),
      subtotal: totals.subtotal,
      vatRate: 0.12,
      taxAmount: totals.taxAmount,
      discountAmount: totals.discountAmount,
      totalAmount: totals.totalAmount,
      version: existingOrder?.version || 1,
      amendedFromOrderId: existingOrder?.amendedFromOrderId,
      amendmentReason: existingOrder?.amendmentReason,
      approvalRequiredTier: validation.approvalRequiredTier,
      encodedBy: existingOrder?.encodedBy || currentUserName.slice(0, 120),
      encodedByUid: existingOrder?.encodedByUid || currentUserUid,
      creditHoldReason: validation.requiresCreditHold
        ? validation.creditHoldReason
        : existingOrder?.creditHoldReason,
      validationFlags: validation.flags.slice(0, 20),
      statusHistory: [...existingHistory.slice(-29), historyEntry],
      fieldConfidences,
      notes: (
        existingOrder?.notes ||
        `Encoded for ${branchMeta.name}.${
          activeEmail.primaryPoAttachment?.fileName
            ? ` PO Attachment: "${activeEmail.primaryPoAttachment.fileName}".`
            : activeEmail.attachmentName
            ? ` Attachment: "${activeEmail.attachmentName}".`
            : ''
        } Subject: "${String(activeEmail.subject || '').slice(0, 220)}".`
      ).slice(0, 2000),
      encodedAt: existingOrder?.encodedAt || new Date().toISOString(),
      createdAt: existingOrder?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Learn any SKU / UOM / Ship-To mapping corrections made by staff
    if (!existingOrder && onSaveMappingRules) {
      const learned = extractMappingCorrections(
        rawSuggestedRef.current,
        newOrder,
        mappingRules,
        currentUserName
      );
      if (learned.length > 0) {
        onSaveMappingRules(learned);
      }
    }

    onSaveOrder(newOrder);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/70 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-6xl max-h-[92vh] bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-slate-200 animate-fadeIn my-auto">
        {/* Header Bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-900 text-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-sm shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display font-bold text-base tracking-tight text-white">
                  Prime Choice Marketing Corporation
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-indigo-500/30 text-indigo-200 border border-indigo-400/30">
                  <Sparkles className="w-3 h-3 text-amber-300" />
                  AI Split-Screen Encoder
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Incoming Client Email Verification: <span className="font-semibold text-white">{activeEmail.fromName}</span> ({activeEmail.fromEmail})
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2-Column Split Body */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-y-auto">
          {/* Left Column (5 Cols): Attached PO Document Viewer & Original Client Email */}
          <div className="lg:col-span-5 bg-slate-50 p-5 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col gap-3.5 overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                {selectedAttachment && leftPaneTab === 'attachment' ? (
                  <Paperclip className="w-3.5 h-3.5 text-indigo-600" />
                ) : (
                  <Mail className="w-3.5 h-3.5 text-indigo-600" />
                )}
                {selectedAttachment && leftPaneTab === 'attachment'
                  ? 'Attached PO Document'
                  : 'Raw Client Email Intake'}
              </span>
              <span className="text-[11px] font-mono text-slate-500 truncate max-w-[200px]">
                {activeEmail.targetMailbox || connectedMailboxEmail || 'Connected Google Mailbox'}
              </span>
            </div>

            {/* Source View Switcher (when attachments exist) */}
            {availableAttachments.length > 0 && (
              <div
                role="tablist"
                aria-label="Source Verification View"
                className="inline-flex items-center p-1 bg-slate-200/80 rounded-xl border border-slate-200 self-start"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={leftPaneTab === 'attachment'}
                  onClick={() => setLeftPaneTab('attachment')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                    leftPaneTab === 'attachment'
                      ? 'bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Attached File ({availableAttachments.length})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={leftPaneTab === 'email'}
                  onClick={() => setLeftPaneTab('email')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                    leftPaneTab === 'email'
                      ? 'bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Original Email Body</span>
                </button>
              </div>
            )}

            {/* Attachment selector if multiple files are attached */}
            {leftPaneTab === 'attachment' && availableAttachments.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {availableAttachments.map((att) => {
                  const isSelected = selectedAttachment?.attachmentId === att.attachmentId;
                  return (
                    <button
                      key={att.attachmentId}
                      type="button"
                      onClick={() => setSelectedAttachmentId(att.attachmentId)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                        isSelected
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {att.category === 'image' ? (
                        <ImageIcon className="w-3 h-3" />
                      ) : att.category === 'spreadsheet' ? (
                        <FileSpreadsheet className="w-3 h-3" />
                      ) : (
                        <FileText className="w-3 h-3" />
                      )}
                      <span className="truncate max-w-[150px]">{att.fileName}</span>
                      {att.isPurchaseOrder && (
                        <span
                          className={`px-1 py-0.2 rounded text-[9px] font-bold ${
                            isSelected
                              ? 'bg-emerald-400/20 text-emerald-100'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          PO
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Compact Email Header Card */}
            <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-2xs space-y-1.5 text-xs">
              <div>
                <span className="text-slate-400 font-medium">Subject: </span>
                <span className="font-semibold text-slate-900">{activeEmail.subject}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-slate-600">
                <div className="truncate">
                  <span className="text-slate-400">From: </span>
                  <span className="font-medium text-slate-800">{activeEmail.fromName}</span>
                </div>
                <div className="text-[11px] text-slate-500 shrink-0">
                  {new Date(activeEmail.date).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
              </div>
              {activeEmail.hasAttachment && (
                <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2 text-indigo-700 font-medium text-[11px]">
                  <span className="flex items-center gap-1 truncate">
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {selectedAttachment?.fileName || activeEmail.attachmentName || 'Client_Purchase_Order'}
                    </span>
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 font-bold shrink-0">
                    {selectedAttachment?.detectedFormatLabel ||
                      selectedAttachment?.formatLabel ||
                      activeEmail.detectedFormatLabel ||
                      'Attachment'}
                  </span>
                </div>
              )}
            </div>

            {/* Left Main Content: Document Viewer / Extracted Attachment Text / Raw Email Body */}
            {leftPaneTab === 'attachment' && selectedAttachment ? (
              <div className="flex-1 flex flex-col min-h-[340px]">
                {selectedAttachment.dataUrl &&
                (selectedAttachment.category === 'image' ||
                  selectedAttachment.category === 'pdf') ? (
                  <div className="h-[420px] min-h-[340px] rounded-xl overflow-hidden border border-slate-300 shadow-2xs">
                    <DocumentViewer
                      dataUrl={selectedAttachment.dataUrl}
                      mimeType={selectedAttachment.mimeType}
                      fileName={selectedAttachment.fileName}
                      fileSize={selectedAttachment.size}
                    />
                  </div>
                ) : selectedAttachment.extractedText ? (
                  <div className="flex-1 flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
                    <div className="px-3.5 py-2 bg-slate-900 text-slate-200 flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold truncate flex items-center gap-1.5">
                        {selectedAttachment.category === 'spreadsheet' ? (
                          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        )}
                        <span className="truncate">{selectedAttachment.fileName}</span>
                      </span>
                      <span className="text-slate-400 font-mono shrink-0">
                        {selectedAttachment.formatLabel}
                        {selectedAttachment.size > 0
                          ? ` · ${formatAttachmentSize(selectedAttachment.size)}`
                          : ''}
                      </span>
                    </div>
                    <div className="flex-1 p-3.5 text-[11px] font-mono text-slate-700 whitespace-pre-wrap leading-relaxed overflow-auto max-h-[380px]">
                      {selectedAttachment.extractedText}
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 bg-white p-5 rounded-xl border border-slate-200 flex flex-col items-center justify-center text-center gap-2 text-xs text-slate-600">
                    <Paperclip className="w-6 h-6 text-slate-400" />
                    <div className="font-semibold text-slate-800">{selectedAttachment.fileName}</div>
                    <p className="text-[11px] text-slate-500 max-w-xs">
                      {selectedAttachment.parseError ||
                        selectedAttachment.classificationReason ||
                        'Preview is unavailable for this attachment format. Switch to Original Email Body or review extracted fields on the right.'}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col min-h-[220px]">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  Client Message Content
                </span>
                <div className="flex-1 bg-white p-4 rounded-xl border border-slate-200 text-xs font-mono text-slate-700 whitespace-pre-wrap leading-relaxed overflow-y-auto max-h-[360px] shadow-inner">
                  {activeEmail.bodyText}
                </div>
              </div>
            )}

            <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">
                  {activeEmail.extractionSource === 'attachment' ||
                  activeEmail.extractionSource === 'combined'
                    ? `Attachment PO Extracted (${activeEmail.confidenceScore}% Confidence):`
                    : 'Automated Parsing Check:'}
                </span>{' '}
                {activeEmail.classificationReason ||
                  'Review parsed line items on the right. You can adjust quantities, unit prices, or append lines before committing to the Sales Order ledger.'}
              </div>
            </div>
          </div>

          {/* Right Column (7 Cols): Editable Order Data & Interactive Line Items */}
          <div className="lg:col-span-7 p-6 flex flex-col gap-5 overflow-y-auto bg-white">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-display font-bold text-base text-slate-900">
                  Sales Order Verification &amp; Encoding
                </h3>
                <p className="text-xs text-slate-500">
                  Encoding to Prime Choice Marketing Corporation Commercial Register
                </p>
              </div>
              <div className="text-right">
                <label
                  htmlFor="split-modal-po-number"
                  className="flex items-center justify-end gap-1.5 text-[10px] font-bold text-slate-400 uppercase mb-0.5"
                >
                  <span>Target PO Ref</span>
                  {getLowConfidence('poNumber') !== undefined && (
                    <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 normal-case font-semibold">
                      {getLowConfidence('poNumber')}% — Verify
                    </span>
                  )}
                </label>
                <input
                  id="split-modal-po-number"
                  type="text"
                  value={clientPoNumber}
                  onChange={(e) => setClientPoNumber(e.target.value)}
                  placeholder="PO-YYYY-0001"
                  className={`w-44 px-2.5 py-1 text-xs font-mono font-bold rounded-lg text-right focus:bg-white focus:outline-hidden ${
                    getLowConfidence('poNumber') !== undefined
                      ? 'bg-amber-50 border border-amber-400 text-amber-900 focus:border-amber-500'
                      : 'text-indigo-700 bg-indigo-50/70 border border-indigo-200 focus:border-indigo-500'
                  }`}
                />
              </div>
            </div>

            {/* Learned Client Mappings Auto-Applied Banner */}
            {appliedMappingNotes.length > 0 && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2">
                <Wand2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    Learned Client Mappings Auto-Applied ({appliedMappingNotes.length})
                  </div>
                  <div className="text-[11px] text-emerald-800 mt-0.5">
                    {appliedMappingNotes.join(' · ')}
                  </div>
                </div>
              </div>
            )}

            {/* Client & Delivery Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                  <span>Client Enterprise / Company Name</span>
                  {getLowConfidence('clientCompany') !== undefined && (
                    <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                      {getLowConfidence('clientCompany')}% — Verify
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  value={clientCompany}
                  onChange={(e) => setClientCompany(e.target.value)}
                  className={`w-full px-3 py-2 border rounded-lg focus:bg-white focus:outline-hidden font-medium text-slate-900 ${
                    getLowConfidence('clientCompany') !== undefined
                      ? 'bg-amber-50 border-amber-400 focus:border-amber-500'
                      : 'bg-slate-50 border-slate-200 focus:border-indigo-500'
                  }`}
                />
              </div>

              <div>
                <label className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                  <span>Contact Person</span>
                  {getLowConfidence('clientName') !== undefined && (
                    <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                      {getLowConfidence('clientName')}% — Verify
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  className={`w-full px-3 py-2 border rounded-lg focus:bg-white focus:outline-hidden font-medium text-slate-900 ${
                    getLowConfidence('clientName') !== undefined
                      ? 'bg-amber-50 border-amber-400 focus:border-amber-500'
                      : 'bg-slate-50 border-slate-200 focus:border-indigo-500'
                  }`}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Client Email Address
                </label>
                <input
                  type="email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-indigo-500 focus:outline-hidden font-medium text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Client Contact Number
                </label>
                <input
                  type="text"
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-indigo-500 focus:outline-hidden font-medium text-slate-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                  <span>Delivery Destination / Warehouse Receiving Address</span>
                  {getLowConfidence('deliveryAddress') !== undefined && (
                    <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                      {getLowConfidence('deliveryAddress')}% — Verify
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  className={`w-full px-3 py-2 border rounded-lg focus:bg-white focus:outline-hidden font-medium text-slate-900 ${
                    getLowConfidence('deliveryAddress') !== undefined
                      ? 'bg-amber-50 border-amber-400 focus:border-amber-500'
                      : 'bg-slate-50 border-slate-200 focus:border-indigo-500'
                  }`}
                />
              </div>

              <div>
                <label className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
                  <span>Payment Terms</span>
                  {getLowConfidence('paymentTerms') !== undefined && (
                    <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                      {getLowConfidence('paymentTerms')}% — Verify
                    </span>
                  )}
                </label>
                <select
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  className={`w-full px-3 py-2 border rounded-lg focus:bg-white focus:outline-hidden font-medium text-slate-900 ${
                    getLowConfidence('paymentTerms') !== undefined
                      ? 'bg-amber-50 border-amber-400 focus:border-amber-500'
                      : 'bg-slate-50 border-slate-200 focus:border-indigo-500'
                  }`}
                >
                  <option value="Check Upon Delivery (Metrobank)">Check Upon Delivery (Metrobank)</option>
                  <option value="30 Days Net">30 Days Net</option>
                  <option value="COD (Cash / Certified Check)">COD (Cash / Certified Check)</option>
                  <option value="Prepaid Bank Transfer (BDO / BPI)">Prepaid Bank Transfer (BDO / BPI)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Requested Delivery Target Date
                </label>
                <input
                  type="date"
                  value={requestedDeliveryDate}
                  onChange={(e) => setRequestedDeliveryDate(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-indigo-500 focus:outline-hidden font-medium text-slate-900"
                />
              </div>
            </div>

            {/* Line Items Table */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-indigo-600" />
                  Encoded Line Items &amp; Pricing ({lineItems.length})
                  {getLowConfidence('lineItems') !== undefined && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] normal-case font-semibold">
                      AI Confidence {getLowConfidence('lineItems')}% — Verify Rows
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={handleAddItem}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Item
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">Item Code</th>
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3 w-16 text-right">Qty</th>
                      <th className="py-2.5 px-3 w-16">UOM</th>
                      <th className="py-2.5 px-3 w-24 text-right">Unit Price (₱)</th>
                      <th className="py-2.5 px-3 w-28 text-right">Total (₱)</th>
                      <th className="py-2.5 px-2 w-10 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {lineItems.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={item.itemCode}
                            onChange={(e) => handleUpdateItem(item.id, 'itemCode', e.target.value)}
                            className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-mono font-bold text-slate-900"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) => handleUpdateItem(item.id, 'description', e.target.value)}
                            className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs text-slate-800"
                          />
                        </td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) => handleUpdateItem(item.id, 'quantity', e.target.value)}
                            className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-bold text-right text-slate-900"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <select
                            value={item.uom}
                            onChange={(e) => handleUpdateItem(item.id, 'uom', e.target.value)}
                            className="w-full px-1.5 py-1 bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-700"
                          >
                            <option value="pcs">pcs</option>
                            <option value="sets">sets</option>
                            <option value="boxes">boxes</option>
                            <option value="units">units</option>
                            <option value="packs">packs</option>
                          </select>
                        </td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="number"
                            step="0.01"
                            value={item.unitPrice}
                            onChange={(e) => handleUpdateItem(item.id, 'unitPrice', e.target.value)}
                            className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-mono text-right text-slate-900"
                          />
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                          ₱{item.lineTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-2 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            disabled={lineItems.length <= 1}
                            className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-20 transition-colors"
                            title="Remove item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Live Milestone 1 Order Controls & Approval Gate 1 Matrix */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-indigo-600" />
                  Order Controls &amp; Approval Gate 1
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                    validation.approvalRequiredTier === 'executive'
                      ? 'bg-purple-100 text-purple-800 border-purple-200'
                      : validation.approvalRequiredTier === 'manager'
                      ? 'bg-amber-100 text-amber-800 border-amber-200'
                      : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                  }`}
                >
                  {validation.approvalRequiredTier === 'executive'
                    ? `Executive Approval Required (≥ ₱${governanceConfig.executiveApprovalThreshold.toLocaleString('en-PH')})`
                    : validation.approvalRequiredTier === 'manager'
                    ? `Manager Approval Required (≥ ₱${governanceConfig.managerApprovalThreshold.toLocaleString('en-PH')})`
                    : 'Standard Gate 1 Approval'}
                </span>
              </div>

              {validation.customerCreditLimit !== undefined &&
                validation.projectedCreditExposure !== undefined && (
                  <div className="flex items-center justify-between text-[11px] bg-white px-3 py-2 rounded-lg border border-slate-200">
                    <span className="text-slate-600">
                      Customer Credit Exposure (AR + Pipeline + This Order):
                    </span>
                    <span
                      className={`font-mono font-bold ${
                        validation.requiresCreditHold ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      ₱{validation.projectedCreditExposure.toLocaleString('en-PH', { minimumFractionDigits: 2 })}{' '}
                      / ₱{validation.customerCreditLimit.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                )}

              {validation.flags.length === 0 ? (
                <div className="flex items-center gap-2 text-emerald-700 font-medium text-[11px]">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    All pre-approval checks passed (no duplicate PO, within contract price tolerance &amp; credit limit).
                  </span>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {validation.flags.map((flag, idx) => (
                    <div
                      key={`${flag.type}_${idx}`}
                      className={`p-2.5 rounded-lg border text-[11px] flex items-start gap-2 ${
                        flag.severity === 'critical'
                          ? 'bg-rose-50 border-rose-200 text-rose-900'
                          : flag.severity === 'warning'
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-sky-50 border-sky-200 text-sky-900'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">{flag.message}</div>
                        {flag.details && <div className="opacity-80 mt-0.5">{flag.details}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {validation.duplicateOrderNumber && (
                <label className="flex items-center gap-2 pt-1 text-[11px] font-semibold text-rose-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overrideDuplicatePo}
                    onChange={(e) => setOverrideDuplicatePo(e.target.checked)}
                    className="rounded border-rose-400 text-rose-600 focus:ring-rose-500"
                  />
                  <span>
                    Override duplicate PO warning — I verified this is a distinct order and not a duplicate of{' '}
                    {validation.duplicateOrderNumber}.
                  </span>
                </label>
              )}
            </div>

            {/* Financial Summary Card */}
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal ({lineItems.length} lines):</span>
                <span className="font-mono font-semibold">
                  ₱{totals.subtotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Value-Added Tax (12% VAT Philippines):</span>
                <span className="font-mono font-semibold">
                  ₱{totals.taxAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between text-slate-900 font-bold text-sm">
                <span>Grand Total (PHP ₱):</span>
                <span className="font-mono text-indigo-700 text-base">
                  ₱{totals.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-100 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500">
            Source:{' '}
            <span className="font-semibold text-slate-800">
              {activeEmail.targetMailbox || connectedMailboxEmail || 'Connected Google Mailbox'}
            </span>{' '}
            · Learns SKU/UOM/Ship-To edits &amp; syncs Customer Ledger
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCommitOrder}
              disabled={isDuplicateBlocked}
              className={`inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white rounded-xl shadow-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                validation.requiresCreditHold
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {validation.requiresCreditHold
                  ? 'Save & Route to Credit Hold'
                  : 'Confirm & Save Order (Gate 1)'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
