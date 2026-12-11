import React, { useMemo, useState } from 'react';
import { X, User, Plus, Trash2, ShieldCheck, UserCheck } from 'lucide-react';
import { CustomerContractPrice, CustomerRecord } from '../types/customer';
import { BranchId } from '../types/branchesAndRoles';
import { WorkspaceMemberRecord } from '../services/firestoreErpService';

interface ManualCustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: Omit<CustomerRecord, 'id' | 'createdAt' | 'updatedAt'>) => void;
  workspaceMembers?: WorkspaceMemberRecord[];
  defaultAgentUid?: string;
}

export const ManualCustomerModal: React.FC<ManualCustomerModalProps> = ({
  isOpen,
  onClose,
  onSave,
  workspaceMembers = [],
  defaultAgentUid = '',
}) => {
  const [fullName, setFullName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [streetAddress, setStreetAddress] = useState<string>('');
  const [city, setCity] = useState<string>('');
  const [stateOrProvince, setStateOrProvince] = useState<string>('');
  const [postalCode, setPostalCode] = useState<string>('');
  const [idType, setIdType] = useState<string>("Driver's License");
  const [idNumber, setIdNumber] = useState<string>('');
  const [dateOfBirth, setDateOfBirth] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [creditLimitInput, setCreditLimitInput] = useState<string>('');
  const [authorizedDomainsText, setAuthorizedDomainsText] = useState<string>('');
  const [contractPrices, setContractPrices] = useState<CustomerContractPrice[]>([]);
  const [assignedAgentUid, setAssignedAgentUid] = useState<string>(defaultAgentUid);
  const [assignedTerritory, setAssignedTerritory] = useState<string>('');
  const [assignedBranchId, setAssignedBranchId] = useState<BranchId | ''>('');
  const [collectionFrequency, setCollectionFrequency] = useState<
    'weekly' | 'biweekly' | 'monthly' | 'per_invoice' | ''
  >('');
  const [error, setError] = useState<string>('');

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

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setError('Customer full name is required.');
      return;
    }

    const parsedLimit = Number(creditLimitInput);
    const parsedDomains = authorizedDomainsText
      .split(/[,;\s]+/)
      .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
      .filter((d) => d.length > 0 && d.includes('.'));
    const cleanedPrices = contractPrices
      .map((cp) => ({
        sku: cp.sku.trim(),
        description: cp.description?.trim() || undefined,
        uom: cp.uom?.trim() || 'Unit',
        contractPrice: Math.max(0, Number(cp.contractPrice) || 0),
      }))
      .filter((cp) => cp.sku.length > 0 && cp.contractPrice > 0);

    const pickedAgent = assignedAgentUid
      ? assignableMembers.find((m) => m.uid === assignedAgentUid)
      : undefined;

    onSave({
      fullName: fullName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      streetAddress: streetAddress.trim(),
      city: city.trim(),
      stateOrProvince: stateOrProvince.trim(),
      postalCode: postalCode.trim(),
      idType: idType.trim(),
      idNumber: idNumber.trim(),
      dateOfBirth: dateOfBirth.trim(),
      notes: notes.trim(),
      creditLimit: Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : undefined,
      authorizedDomains: parsedDomains.length > 0 ? parsedDomains : undefined,
      contractPrices: cleanedPrices.length > 0 ? cleanedPrices : undefined,
      assignedAgentUid: assignedAgentUid || undefined,
      assignedAgentName: pickedAgent?.displayName || undefined,
      assignedTerritory: assignedTerritory.trim() || pickedAgent?.territory || undefined,
      assignedBranchId: (assignedBranchId || pickedAgent?.branchId || undefined) as BranchId | undefined,
      collectionFrequency: collectionFrequency || undefined,
      assignedAt: assignedAgentUid ? new Date().toISOString() : undefined,
    });

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fadeIn">
      <div className="bg-white rounded-2xl w-full max-w-xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <User className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-sm text-slate-900">
                Manual Customer Encoding
              </h3>
              <p className="text-xs text-slate-500">
                Create record directly without document scanner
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

          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">
              Full Legal Name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                setError('');
              }}
              placeholder="e.g. Robert Smith"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">ID Type</label>
              <input
                type="text"
                value={idType}
                onChange={(e) => setIdType(e.target.value)}
                placeholder="Driver's License / Passport"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">ID Number</label>
              <input
                type="text"
                value={idNumber}
                onChange={(e) => setIdNumber(e.target.value)}
                placeholder="e.g. DL-4019283"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:border-indigo-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="client@example.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">Phone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 (555) 0123"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:border-indigo-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">Date of Birth</label>
            <input
              type="text"
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              placeholder="YYYY-MM-DD"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">
              Street Address
            </label>
            <input
              type="text"
              value={streetAddress}
              onChange={(e) => setStreetAddress(e.target.value)}
              placeholder="123 Main St, Apt 2"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="New York"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">State</label>
              <input
                type="text"
                value={stateOrProvince}
                onChange={(e) => setStateOrProvince(e.target.value)}
                placeholder="NY"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">Postal</label>
              <input
                type="text"
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                placeholder="10001"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-mono focus:border-indigo-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Sales Agent & Territory Assignment */}
          <div className="p-3.5 bg-teal-50/70 border border-teal-200 rounded-xl space-y-3">
            <div className="text-xs font-bold text-teal-900 flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-teal-600" />
              <span>Sales Agent &amp; Route Assignment (Optional)</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Assigned Sales Agent
                </label>
                <select
                  value={assignedAgentUid}
                  onChange={(e) => {
                    const uid = e.target.value;
                    setAssignedAgentUid(uid);
                    const member = assignableMembers.find((m) => m.uid === uid);
                    if (member?.territory && !assignedTerritory) {
                      setAssignedTerritory(member.territory);
                    }
                    if (member?.branchId && !assignedBranchId) {
                      setAssignedBranchId(member.branchId);
                    }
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
                  value={assignedTerritory}
                  onChange={(e) => setAssignedTerritory(e.target.value)}
                  placeholder="e.g. Davao Downtown / Matina"
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Assigned Branch
                </label>
                <select
                  value={assignedBranchId}
                  onChange={(e) => setAssignedBranchId(e.target.value as BranchId | '')}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:outline-none"
                >
                  <option value="">Default Branch</option>
                  <option value="davao_main">Davao Main Head Office</option>
                  <option value="gensan">General Santos City Branch</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Collection Cadence
                </label>
                <select
                  value={collectionFrequency}
                  onChange={(e) =>
                    setCollectionFrequency(
                      e.target.value as 'weekly' | 'biweekly' | 'monthly' | 'per_invoice' | ''
                    )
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

          {/* Commercial Credit & Order Controls (Milestone 1) */}
          <div className="p-3.5 bg-blue-50/60 border border-blue-200 rounded-xl space-y-3">
            <div className="text-xs font-bold text-blue-900 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              <span>Commercial Credit &amp; Sender Controls (Optional)</span>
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
                  value={creditLimitInput}
                  onChange={(e) => setCreditLimitInput(e.target.value)}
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

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Contract Price List ({contractPrices.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setContractPrices((prev) => [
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
              {contractPrices.map((cp, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-1.5 items-center bg-white p-2 rounded-lg border border-slate-200"
                >
                  <input
                    type="text"
                    value={cp.sku}
                    onChange={(e) =>
                      setContractPrices((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, sku: e.target.value } : row))
                      )
                    }
                    placeholder="SKU"
                    className="col-span-3 px-2 py-1 text-[11px] font-mono border border-slate-300 rounded"
                  />
                  <input
                    type="text"
                    value={cp.description || ''}
                    onChange={(e) =>
                      setContractPrices((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, description: e.target.value } : row
                        )
                      )
                    }
                    placeholder="Description"
                    className="col-span-4 px-2 py-1 text-[11px] border border-slate-300 rounded"
                  />
                  <input
                    type="text"
                    value={cp.uom || ''}
                    onChange={(e) =>
                      setContractPrices((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, uom: e.target.value } : row))
                      )
                    }
                    placeholder="UOM"
                    className="col-span-2 px-2 py-1 text-[11px] border border-slate-300 rounded"
                  />
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={cp.contractPrice || ''}
                    onChange={(e) =>
                      setContractPrices((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, contractPrice: Number(e.target.value) || 0 } : row
                        )
                      )
                    }
                    placeholder="₱ Price"
                    className="col-span-2 px-2 py-1 text-[11px] font-mono border border-slate-300 rounded"
                  />
                  <button
                    type="button"
                    onClick={() => setContractPrices((prev) => prev.filter((_, i) => i !== idx))}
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
              Remarks &amp; Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes or account preferences..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-indigo-600 focus:outline-none resize-none"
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
              className="px-5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm"
            >
              Save Customer Record
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
