import React, { useState } from 'react';
import {
  X,
  User,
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
  Check,
  ExternalLink,
  Printer,
  ShieldCheck,
  Globe,
  Tag,
  Plus,
} from 'lucide-react';
import { CustomerContractPrice, CustomerRecord } from '../types/customer';

interface CustomerDetailDrawerProps {
  customer: CustomerRecord | null;
  onClose: () => void;
  onUpdate: (id: string, updates: Partial<CustomerRecord>) => void;
  onDelete: (id: string) => void;
  onOpenDocumentPreview?: (dataUrl: string, fileName: string) => void;
}

export const CustomerDetailDrawer: React.FC<CustomerDetailDrawerProps> = ({
  customer,
  onClose,
  onUpdate,
  onDelete,
  onOpenDocumentPreview,
}) => {
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [formData, setFormData] = useState<Partial<CustomerRecord>>({});
  const [authorizedDomainsText, setAuthorizedDomainsText] = useState<string>('');
  const [contractPricesDraft, setContractPricesDraft] = useState<CustomerContractPrice[]>([]);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<boolean>(false);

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
    });
    setAuthorizedDomainsText((customer.authorizedDomains || []).join(', '));
    setContractPricesDraft(
      (customer.contractPrices || []).map((cp) => ({ ...cp }))
    );
    setIsEditing(true);
  };

  const handleSaveEdit = () => {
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
      formData.creditLimit !== undefined && formData.creditLimit !== null && Number(formData.creditLimit) > 0
        ? Number(formData.creditLimit)
        : undefined;

    onUpdate(customer.id, {
      ...formData,
      creditLimit: parsedLimit,
      authorizedDomains: parsedDomains,
      contractPrices: cleanedPrices,
    });
    setIsEditing(false);
  };

  const handlePrint = () => {
    window.print();
  };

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
              onClick={handlePrint}
              title="Print Customer Card"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-200 rounded-lg transition-colors"
            >
              <Printer className="w-4 h-4" />
            </button>
            <button
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-200 rounded-lg transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Drawer Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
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

              {/* Document thumbnail / preview if available */}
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
                      className="absolute inset-0 bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-xs font-semibold text-white"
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
                  Customer Profile
                </h3>
                <button
                  type="button"
                  onClick={handleStartEdit}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 bg-indigo-50 rounded-lg transition-colors"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  Edit Details
                </button>
              </div>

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

              {/* Commercial Credit, Authorized Domains & Contract Price List (Milestone 1) */}
              <div className="p-4 bg-blue-50/60 rounded-xl border border-blue-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-blue-900">
                    <ShieldCheck className="w-4 h-4 text-blue-600" />
                    <span>Commercial Credit &amp; Order Controls</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-slate-900">
                    {typeof customer.creditLimit === 'number' && customer.creditLimit > 0
                      ? `Limit: ₱${customer.creditLimit.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`
                      : 'No Credit Limit Set'}
                  </span>
                </div>

                {/* Authorized Email Domains */}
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

                {/* Contract Price List */}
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
                            {cp.uom && (
                              <span className="text-slate-400 ml-1">({cp.uom})</span>
                            )}
                          </div>
                          <span className="font-mono font-bold text-emerald-700 shrink-0">
                            ₱{cp.contractPrice.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-500 italic">
                      No contract prices configured — click Edit Details to add SKUs.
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
                  <label className="text-xs font-semibold text-slate-700 block mb-1">State</label>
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

              {/* Commercial Credit & Order Controls Editor */}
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

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Intake Notes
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
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
                >
                  Save Changes
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Drawer Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          {!showDeleteConfirm ? (
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              className="text-xs text-rose-600 hover:text-rose-700 font-medium inline-flex items-center gap-1.5"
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
