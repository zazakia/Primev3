import React, { useMemo, useState } from 'react';
import {
  X,
  Mail,
  Phone,
  MapPin,
  CreditCard,
  Calendar,
  FileText,
  Clock,
  Sparkles,
  Trash2,
  Edit2,
  ExternalLink,
  Printer,
  ShieldCheck,
  Globe,
  Tag,
  Plus,
  UserCheck,
  Wallet,
  Building2,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { CustomerContractPrice, CustomerRecord } from '../types/customer';
import {
  COLLECTION_FREQUENCY_LABELS,
  CustomerArAgingSummary,
} from '../types/agentPortal';
import { BRANCHES, BranchId } from '../types/branchesAndRoles';
import { CustomerLedgerEntry } from '../types/settlement';
import { WorkspaceMemberRecord } from '../services/firestoreErpService';

interface CustomerDetailDrawerProps {
  customer: CustomerRecord | null;
  onClose: () => void;
  onUpdate: (id: string, updates: Partial<CustomerRecord>) => void;
  onDelete: (id: string) => void;
  onOpenDocumentPreview?: (dataUrl: string, fileName: string) => void;
  workspaceMembers?: WorkspaceMemberRecord[];
  customerArSummary?: CustomerArAgingSummary;
  customerLedger?: CustomerLedgerEntry[];
  canManageAssignments?: boolean;
  isAgentOnlyEditor?: boolean;
  onRecordCollectionForCustomer?: (customer: CustomerRecord) => void;
  onPrintCustomerSoa?: (customer: CustomerRecord) => void;
}

const formatPhp = (amount: number): string =>
  `₱${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const CustomerDetailDrawer: React.FC<CustomerDetailDrawerProps> = ({
  customer,
  onClose,
  onUpdate,
  onDelete,
  onOpenDocumentPreview,
  workspaceMembers = [],
  customerArSummary,
  customerLedger = [],
  canManageAssignments = false,
  isAgentOnlyEditor = false,
  onRecordCollectionForCustomer,
  onPrintCustomerSoa,
}) => {
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [formData, setFormData] = useState<Partial<CustomerRecord>>({});
  const [authorizedDomainsText, setAuthorizedDomainsText] = useState<string>('');
  const [contractPricesDraft, setContractPricesDraft] = useState<CustomerContractPrice[]>([]);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<boolean>(false);

  const assignableMembers = useMemo(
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

  const recentCustomerLedger = useMemo(() => {
    if (!customer) return [];
    const nameLower = customer.fullName.trim().toLowerCase();
    return customerLedger
      .filter(
        (entry) =>
          (entry.customerId && entry.customerId === customer.id) ||
          entry.customerName.trim().toLowerCase() === nameLower ||
          entry.companyName.trim().toLowerCase() === nameLower
      )
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
      .slice(0, 5);
  }, [customer, customerLedger]);

  if (!customer) return null;

  const handleStartEdit = () => {
    setFormData({
      fullName: customer.fullName,
      email: customer.email,
      phone: customer.phone,
      streetAddress: customer.streetAddress,
      city: customer.city,
      stateOrProvince: customer.stateOrProvince,
      postalCode: customer.postalCode,
      idType: customer.idType,
      idNumber: customer.idNumber,
      dateOfBirth: customer.dateOfBirth,
      notes: customer.notes,
      creditLimit: customer.creditLimit,
      assignedAgentUid: customer.assignedAgentUid || '',
      assignedAgentName: customer.assignedAgentName || '',
      assignedTerritory: customer.assignedTerritory || '',
      assignedBranchId: customer.assignedBranchId,
      collectionFrequency: customer.collectionFrequency,
    });
    setAuthorizedDomainsText((customer.authorizedDomains || []).join(', '));
    setContractPricesDraft((customer.contractPrices || []).map((cp) => ({ ...cp })));
    setIsEditing(true);
  };

  const handleSaveEdit = () => {
    if (isAgentOnlyEditor) {
      // Tier 2 field-agent update: strictly allowed contact/address/notes fields
      onUpdate(customer.id, {
        fullName: (formData.fullName || customer.fullName).trim(),
        email: (formData.email || '').trim(),
        phone: (formData.phone || '').trim(),
        streetAddress: (formData.streetAddress || '').trim(),
        city: (formData.city || '').trim(),
        stateOrProvince: (formData.stateOrProvince || '').trim(),
        postalCode: (formData.postalCode || '').trim(),
        notes: (formData.notes || '').trim(),
      });
      setIsEditing(false);
      return;
    }

    const parsedDomains = authorizedDomainsText
      .split(/[,;\s]+/)
      .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
      .filter((d) => d.length > 0 && d.includes('.'));

    const cleanedPrices = contractPricesDraft
      .map((cp) => ({
        sku: cp.sku.trim(),
        description: cp.description?.trim() || undefined,
        uom: cp.uom?.trim() || 'Unit',
        contractPrice: Math.max(0, Number(cp.contractPrice) || 0),
      }))
      .filter((cp) => cp.sku.length > 0 && cp.contractPrice > 0);

    const parsedLimit =
      formData.creditLimit !== undefined &&
      formData.creditLimit !== null &&
      Number(formData.creditLimit) > 0
        ? Number(formData.creditLimit)
        : undefined;

    const pickedMember = formData.assignedAgentUid
      ? assignableMembers.find((m) => m.uid === formData.assignedAgentUid)
      : undefined;

    const assignmentUpdates: Partial<CustomerRecord> = canManageAssignments
      ? {
          assignedAgentUid: formData.assignedAgentUid || '',
          assignedAgentName: pickedMember
            ? pickedMember.displayName
            : formData.assignedAgentUid
              ? formData.assignedAgentName || ''
              : '',
          assignedTerritory: (formData.assignedTerritory || '').trim(),
          assignedBranchId: formData.assignedBranchId,
          collectionFrequency: formData.collectionFrequency,
          assignedAt:
            formData.assignedAgentUid &&
            formData.assignedAgentUid !== customer.assignedAgentUid
              ? new Date().toISOString()
              : formData.assignedAgentUid
                ? customer.assignedAt || new Date().toISOString()
                : '',
        }
      : {};

    onUpdate(customer.id, {
      ...formData,
      ...assignmentUpdates,
      creditLimit: parsedLimit,
      authorizedDomains: parsedDomains,
      contractPrices: cleanedPrices,
    });
    setIsEditing(false);
  };

  const handlePrint = () => {
    window.print();
  };

  const assignedBranchName = customer.assignedBranchId
    ? BRANCHES[customer.assignedBranchId]?.name
    : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col border-l border-slate-200 overflow-hidden animate-slideIn">
        {/* Drawer Header */}
        <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono font-semibold text-slate-500">
                {customer.id}
              </span>
              <span className="text-slate-300">·</span>
              <span className="text-xs text-emerald-700 font-medium">Encoded Record</span>
            </div>
            <h2 className="font-display font-bold text-lg text-slate-900 mt-0.5">
              {customer.fullName}
            </h2>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handlePrint}
              title="Print Customer Card"
              aria-label="Print Customer Card"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close customer drawer"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Drawer Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Source Document Card (Audit Trail) */}
          {customer.sourceDocument && (
            <div className="p-4 bg-slate-900 text-white rounded-xl border border-slate-800">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded bg-indigo-500/20 text-indigo-400 flex items-center justify-center">
                    <Sparkles className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-xs font-semibold text-slate-200">
                    Source Document Audit
                  </span>
                </div>
                {customer.confidenceScore && (
                  <span className="text-xs font-mono font-bold text-emerald-400 tabular-nums">
                    {customer.confidenceScore}% confidence
                  </span>
                )}
              </div>

              {customer.sourceDocument.previewDataUrl && (
                <div className="relative aspect-[16/9] bg-slate-950 rounded-lg overflow-hidden mb-3 border border-slate-800 group">
                  <img
                    src={customer.sourceDocument.previewDataUrl}
                    alt={customer.sourceDocument.fileName}
                    className="w-full h-full object-contain"
                  />
                  {onOpenDocumentPreview && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenDocumentPreview(
                          customer.sourceDocument!.previewDataUrl!,
                          customer.sourceDocument!.fileName
                        )
                      }
                      className="absolute inset-0 bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      <ExternalLink className="w-4 h-4" />
                      View High-Res Scan
                    </button>
                  )}
                </div>
              )}

              <div className="text-xs text-slate-400 space-y-1">
                <div className="flex justify-between">
                  <span>File:</span>
                  <span className="font-medium text-slate-200 truncate max-w-[240px]">
                    {customer.sourceDocument.fileName}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Scanned at:</span>
                  <span className="font-mono text-slate-300">
                    {new Date(customer.sourceDocument.scannedAt).toLocaleString()}
                  </span>
                </div>
                {customer.documentSummary && (
                  <div className="pt-2 border-t border-slate-800 text-[11px] text-slate-300 italic">
                    "{customer.documentSummary}"
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Customer Details Form / View */}
          {!isEditing ? (
            <div className="space-y-4 text-sm">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Customer Profile &amp; Account Status
                </h3>
                <button
                  type="button"
                  onClick={handleStartEdit}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  Edit Details
                </button>
              </div>

              {/* Assigned Sales Agent & Route Card */}
              <div className="p-4 bg-teal-50/70 rounded-xl border border-teal-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-teal-900">
                    <UserCheck className="w-4 h-4 text-teal-600" />
                    <span>Assigned Field Agent &amp; Route</span>
                  </div>
                  {customer.collectionFrequency && (
                    <span className="px-2 py-0.5 text-[10px] font-bold bg-white border border-teal-200 text-teal-800 rounded-md">
                      {COLLECTION_FREQUENCY_LABELS[customer.collectionFrequency]}
                    </span>
                  )}
                </div>

                {customer.assignedAgentName ? (
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="text-[11px] text-teal-700/80">Sales Agent</div>
                      <div className="font-semibold text-slate-900 mt-0.5">
                        {customer.assignedAgentName}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-teal-700/80">Territory / Route</div>
                      <div className="font-medium text-slate-800 mt-0.5">
                        {customer.assignedTerritory || 'General Territory'}
                      </div>
                    </div>
                    {assignedBranchName && (
                      <div className="col-span-2 flex items-center gap-1.5 text-[11px] text-slate-600 pt-1 border-t border-teal-200/70">
                        <Building2 className="w-3.5 h-3.5 text-teal-600" />
                        <span>{assignedBranchName}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    No sales agent assigned yet. {canManageAssignments ? 'Click Edit Details or open the Agent Portal to assign.' : 'Ask a Manager or Admin to assign an agent.'}
                  </div>
                )}
              </div>

              {/* Accounts Receivable & Aging Card */}
              {customerArSummary && (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <Wallet className="w-4 h-4 text-emerald-600" />
                      <span>Accounts Receivable &amp; Aging</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {onPrintCustomerSoa && (
                        <button
                          type="button"
                          onClick={() => onPrintCustomerSoa(customer)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          Print SOA
                        </button>
                      )}
                      {onRecordCollectionForCustomer && (
                        <button
                          type="button"
                          onClick={() => onRecordCollectionForCustomer(customer)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                        >
                          <Wallet className="w-3 h-3" />
                          Record Collection
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-500">Outstanding AR</div>
                      <div className="font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                        {formatPhp(customerArSummary.outstandingArBalance)}
                      </div>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-500">Overdue (&gt;30d)</div>
                      <div
                        className={`font-mono font-bold mt-0.5 tabular-nums ${
                          customerArSummary.overdueAmount > 0 ? 'text-rose-600' : 'text-emerald-600'
                        }`}
                      >
                        {formatPhp(customerArSummary.overdueAmount)}
                      </div>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-500">Unverified Coll.</div>
                      <div className="font-mono font-bold text-amber-700 mt-0.5 tabular-nums">
                        {formatPhp(customerArSummary.pendingUnverifiedCollections)}
                      </div>
                    </div>
                  </div>

                  {/* Aging Buckets */}
                  <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono">
                    <div className="bg-white px-2 py-1.5 rounded border border-slate-200">
                      <div className="text-slate-400 font-sans">0-30d</div>
                      <div className="font-bold text-slate-800">{formatPhp(customerArSummary.currentBucket)}</div>
                    </div>
                    <div className="bg-white px-2 py-1.5 rounded border border-slate-200">
                      <div className="text-slate-400 font-sans">31-60d</div>
                      <div className="font-bold text-amber-700">{formatPhp(customerArSummary.days31To60Bucket)}</div>
                    </div>
                    <div className="bg-white px-2 py-1.5 rounded border border-slate-200">
                      <div className="text-slate-400 font-sans">61-90d</div>
                      <div className="font-bold text-orange-600">{formatPhp(customerArSummary.days61To90Bucket)}</div>
                    </div>
                    <div className="bg-white px-2 py-1.5 rounded border border-slate-200">
                      <div className="text-slate-400 font-sans">&gt;90d</div>
                      <div className="font-bold text-rose-600">{formatPhp(customerArSummary.over90Bucket)}</div>
                    </div>
                  </div>

                  {/* Credit Utilization Bar */}
                  {customerArSummary.creditLimit > 0 && (
                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="text-slate-600 font-medium">Credit Limit Utilization</span>
                        <span
                          className={`font-mono font-bold ${
                            customerArSummary.creditUtilizationPct >= 90
                              ? 'text-rose-600'
                              : customerArSummary.creditUtilizationPct >= 75
                                ? 'text-amber-600'
                                : 'text-emerald-700'
                          }`}
                        >
                          {customerArSummary.creditUtilizationPct}% of {formatPhp(customerArSummary.creditLimit)}
                        </span>
                      </div>
                      <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            customerArSummary.creditUtilizationPct >= 90
                              ? 'bg-rose-500'
                              : customerArSummary.creditUtilizationPct >= 75
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${Math.min(100, customerArSummary.creditUtilizationPct)}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Recent AR Ledger Entries */}
                  {recentCustomerLedger.length > 0 && (
                    <div className="pt-2 border-t border-slate-200">
                      <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                        Recent AR Ledger Activity
                      </div>
                      <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-100 text-[11px]">
                        {recentCustomerLedger.map((le) => (
                          <div key={le.id} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-mono font-semibold text-slate-800">{le.referenceNumber}</span>
                              <span className="text-slate-400 ml-1.5">{le.date}</span>
                            </div>
                            <span
                              className={`font-mono font-bold shrink-0 ${
                                le.credit > 0 ? 'text-emerald-700' : 'text-slate-900'
                              }`}
                            >
                              {le.credit > 0 ? `-${formatPhp(le.credit)}` : `+${formatPhp(le.debit)}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Identification details */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-start gap-3">
                  <CreditCard className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs text-slate-500">Identification Document</div>
                    <div className="font-medium text-slate-900">
                      {customer.idType || 'Standard ID'}{' '}
                      <span className="font-mono text-indigo-600 ml-1">
                        {customer.idNumber || 'N/A'}
                      </span>
                    </div>
                  </div>
                </div>

                {customer.dateOfBirth && (
                  <div className="flex items-start gap-3">
                    <Calendar className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-xs text-slate-500">Date of Birth</div>
                      <div className="font-mono text-slate-900">{customer.dateOfBirth}</div>
                    </div>
                  </div>
                )}
              </div>

              {/* Contact Information */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-start gap-3">
                  <Mail className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs text-slate-500">Email Address</div>
                    {customer.email ? (
                      <a
                        href={`mailto:${customer.email}`}
                        className="text-indigo-600 hover:underline font-medium"
                      >
                        {customer.email}
                      </a>
                    ) : (
                      <span className="text-slate-400 italic">Not provided</span>
                    )}
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Phone className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs text-slate-500">Phone Number</div>
                    {customer.phone ? (
                      <a
                        href={`tel:${customer.phone}`}
                        className="text-indigo-600 hover:underline font-mono"
                      >
                        {customer.phone}
                      </a>
                    ) : (
                      <span className="text-slate-400 italic">Not provided</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Physical Address */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs text-slate-500">Registered Address</div>
                    <div className="font-medium text-slate-900">
                      {customer.streetAddress || 'No street specified'}
                    </div>
                    <div className="text-slate-600 text-xs mt-0.5">
                      {[customer.city, customer.stateOrProvince, customer.postalCode]
                        .filter(Boolean)
                        .join(', ') || 'Location details pending'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Commercial Credit, Authorized Domains & Contract Price List */}
              <div className="p-4 bg-blue-50/60 rounded-xl border border-blue-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-blue-900">
                    <ShieldCheck className="w-4 h-4 text-blue-600" />
                    <span>Commercial Credit &amp; Order Controls</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-slate-900">
                    {typeof customer.creditLimit === 'number' && customer.creditLimit > 0
                      ? `Limit: ${formatPhp(customer.creditLimit)}`
                      : 'No Credit Limit Set'}
                  </span>
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-slate-600 flex items-center gap-1 mb-1">
                    <Globe className="w-3.5 h-3.5 text-slate-400" />
                    <span>Authorized Buyer Email Domains</span>
                  </div>
                  {customer.authorizedDomains && customer.authorizedDomains.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {customer.authorizedDomains.map((dom) => (
                        <span
                          key={dom}
                          className="px-2 py-0.5 bg-white border border-blue-200 rounded-md font-mono text-[11px] text-blue-800"
                        >
                          @{dom}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-500 italic">
                      Using primary email domain only
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-slate-600 flex items-center gap-1 mb-1">
                    <Tag className="w-3.5 h-3.5 text-slate-400" />
                    <span>
                      Contract Price List ({customer.contractPrices?.length || 0} SKUs)
                    </span>
                  </div>
                  {customer.contractPrices && customer.contractPrices.length > 0 ? (
                    <div className="bg-white rounded-lg border border-blue-200/70 divide-y divide-slate-100 text-[11px]">
                      {customer.contractPrices.map((cp, idx) => (
                        <div
                          key={`${cp.sku}-${idx}`}
                          className="px-2.5 py-1.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <span className="font-mono font-bold text-slate-900">{cp.sku}</span>
                            {cp.description && (
                              <span className="text-slate-600 ml-1.5 truncate">{cp.description}</span>
                            )}
                            {cp.uom && <span className="text-slate-400 ml-1">({cp.uom})</span>}
                          </div>
                          <span className="font-mono font-bold text-emerald-700 shrink-0">
                            {formatPhp(cp.contractPrice)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-500 italic">
                      No contract prices configured.
                    </div>
                  )}
                </div>
              </div>

              {/* Intake Notes */}
              {customer.notes && (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                  <div className="flex items-start gap-3">
                    <FileText className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-xs text-slate-500">Intake Notes &amp; Remarks</div>
                      <p className="text-slate-700 text-xs mt-1 leading-relaxed whitespace-pre-wrap">
                        {customer.notes}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Timestamps */}
              <div className="pt-2 text-xs text-slate-400 flex items-center justify-between border-t border-slate-200">
                <span className="flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> First Encoded:
                </span>
                <span className="font-mono">
                  {new Date(customer.createdAt).toLocaleDateString()}
                </span>
              </div>
            </div>
          ) : (
            /* Edit Mode */
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Edit Customer Information
                </h3>
              </div>

              {isAgentOnlyEditor && (
                <div className="p-3 bg-teal-50 border border-teal-200 rounded-xl text-xs text-teal-900 flex items-start gap-2">
                  <Lock className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>Field Agent Scope:</strong> You can update customer contact details,
                    address, and field notes. Credit limits, contract pricing, and agent
                    reassignment are locked to Manager/Admin roles.
                  </span>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  value={formData.fullName || ''}
                  onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
                />
              </div>

              {!isAgentOnlyEditor && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      ID Type
                    </label>
                    <input
                      type="text"
                      value={formData.idType || ''}
                      onChange={(e) => setFormData({ ...formData, idType: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      ID Number
                    </label>
                    <input
                      type="text"
                      value={formData.idNumber || ''}
                      onChange={(e) => setFormData({ ...formData, idNumber: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={formData.email || ''}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={formData.phone || ''}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:border-indigo-600 focus:outline-none"
                  />
                </div>
              </div>

              {!isAgentOnlyEditor && (
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Date of Birth
                  </label>
                  <input
                    type="text"
                    value={formData.dateOfBirth || ''}
                    onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Street Address
                </label>
                <input
                  type="text"
                  value={formData.streetAddress || ''}
                  onChange={(e) => setFormData({ ...formData, streetAddress: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">City</label>
                  <input
                    type="text"
                    value={formData.city || ''}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Province</label>
                  <input
                    type="text"
                    value={formData.stateOrProvince || ''}
                    onChange={(e) =>
                      setFormData({ ...formData, stateOrProvince: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Postal</label>
                  <input
                    type="text"
                    value={formData.postalCode || ''}
                    onChange={(e) => setFormData({ ...formData, postalCode: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-mono focus:border-indigo-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Sales Agent & Territory Assignment Editor (Manager/Admin) */}
              {canManageAssignments && !isAgentOnlyEditor && (
                <div className="p-3.5 bg-teal-50/70 border border-teal-200 rounded-xl space-y-3">
                  <div className="text-xs font-bold text-teal-900 flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-teal-600" />
                    <span>Sales Agent &amp; Route Assignment</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">
                        Assigned Sales Agent
                      </label>
                      <select
                        value={formData.assignedAgentUid || ''}
                        onChange={(e) => {
                          const uid = e.target.value;
                          const member = assignableMembers.find((m) => m.uid === uid);
                          setFormData({
                            ...formData,
                            assignedAgentUid: uid,
                            assignedAgentName: member?.displayName || '',
                            assignedTerritory:
                              member?.territory && !formData.assignedTerritory
                                ? member.territory
                                : formData.assignedTerritory,
                            assignedBranchId: member?.branchId || formData.assignedBranchId,
                          });
                        }}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:outline-none"
                      >
                        <option value="">Unassigned</option>
                        {assignableMembers.map((m) => (
                          <option key={m.uid} value={m.uid}>
                            {m.displayName} ({m.role})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">
                        Territory / Route
                      </label>
                      <input
                        type="text"
                        value={formData.assignedTerritory || ''}
                        onChange={(e) =>
                          setFormData({ ...formData, assignedTerritory: e.target.value })
                        }
                        placeholder="e.g. Davao North / Tagum Route"
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">
                        Assigned Branch
                      </label>
                      <select
                        value={formData.assignedBranchId || ''}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            assignedBranchId: (e.target.value || undefined) as BranchId | undefined,
                          })
                        }
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:outline-none"
                      >
                        <option value="">Default Branch</option>
                        <option value="davao_main">Davao Main Head Office</option>
                        <option value="gensan">General Santos City Branch</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">
                        Collection Frequency
                      </label>
                      <select
                        value={formData.collectionFrequency || ''}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            collectionFrequency: (e.target.value || undefined) as
                              | 'weekly'
                              | 'biweekly'
                              | 'monthly'
                              | 'per_invoice'
                              | undefined,
                          })
                        }
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:outline-none"
                      >
                        <option value="">Not specified</option>
                        <option value="weekly">Weekly Route</option>
                        <option value="biweekly">Bi-Weekly</option>
                        <option value="monthly">Monthly SOA</option>
                        <option value="per_invoice">Per Invoice Due</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Commercial Credit & Order Controls Editor (Tier 1 only) */}
              {!isAgentOnlyEditor && (
                <div className="p-3.5 bg-blue-50/60 border border-blue-200 rounded-xl space-y-3">
                  <div className="text-xs font-bold text-blue-900 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-blue-600" />
                    <span>Commercial Credit &amp; Order Controls</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">
                        Credit Limit (PHP ₱)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={formData.creditLimit ?? ''}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            creditLimit: e.target.value ? Number(e.target.value) : undefined,
                          })
                        }
                        placeholder="e.g. 250000"
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono focus:border-indigo-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">
                        Authorized Buyer Domains
                      </label>
                      <input
                        type="text"
                        value={authorizedDomainsText}
                        onChange={(e) => setAuthorizedDomainsText(e.target.value)}
                        placeholder="smretail.com, smmarkets.ph"
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono focus:border-indigo-600 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Contract Price List Rows */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-700">
                        Contract Price List (SKU Pricing)
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setContractPricesDraft((prev) => [
                            ...prev,
                            { sku: '', description: '', uom: 'Box', contractPrice: 0 },
                          ])
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 bg-white hover:bg-blue-100 border border-blue-200 text-blue-700 rounded-md text-[11px] font-bold cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add SKU Price</span>
                      </button>
                    </div>

                    {contractPricesDraft.map((cp, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-1.5 items-center bg-white p-2 rounded-lg border border-slate-200"
                      >
                        <input
                          type="text"
                          value={cp.sku}
                          onChange={(e) =>
                            setContractPricesDraft((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, sku: e.target.value } : row))
                            )
                          }
                          placeholder="SKU"
                          aria-label={`Contract SKU ${idx + 1}`}
                          className="col-span-3 px-2 py-1 text-[11px] font-mono border border-slate-300 rounded"
                        />
                        <input
                          type="text"
                          value={cp.description || ''}
                          onChange={(e) =>
                            setContractPricesDraft((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, description: e.target.value } : row
                              )
                            )
                          }
                          placeholder="Description"
                          aria-label={`Contract description ${idx + 1}`}
                          className="col-span-4 px-2 py-1 text-[11px] border border-slate-300 rounded"
                        />
                        <input
                          type="text"
                          value={cp.uom || ''}
                          onChange={(e) =>
                            setContractPricesDraft((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, uom: e.target.value } : row))
                            )
                          }
                          placeholder="UOM"
                          aria-label={`Contract UOM ${idx + 1}`}
                          className="col-span-2 px-2 py-1 text-[11px] border border-slate-300 rounded"
                        />
                        <input
                          type="number"
                          min={0}
                          step={0.01}
                          value={cp.contractPrice || ''}
                          onChange={(e) =>
                            setContractPricesDraft((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, contractPrice: Number(e.target.value) || 0 }
                                  : row
                              )
                            )
                          }
                          placeholder="₱ Price"
                          aria-label={`Contract price ${idx + 1}`}
                          className="col-span-2 px-2 py-1 text-[11px] font-mono border border-slate-300 rounded"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setContractPricesDraft((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label={`Remove contract SKU ${idx + 1}`}
                          className="col-span-1 p-1 text-slate-400 hover:text-rose-600 flex justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Intake &amp; Field Visit Notes
                </label>
                <textarea
                  rows={3}
                  value={formData.notes || ''}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Drawer Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          {!isAgentOnlyEditor ? (
            !showDeleteConfirm ? (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="text-xs text-rose-600 hover:text-rose-700 font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Record
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs text-rose-600 font-medium">Delete customer?</span>
                <button
                  type="button"
                  onClick={() => {
                    onDelete(customer.id);
                    onClose();
                  }}
                  className="px-2.5 py-1 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md cursor-pointer"
                >
                  Yes, Delete
                </button>
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )
          ) : (
            <span className="text-[11px] text-slate-500 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5 text-slate-400" />
              Assigned account view
            </span>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white border border-slate-300 rounded-lg shadow-sm cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

