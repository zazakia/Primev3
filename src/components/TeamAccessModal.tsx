/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Loader2,
  MapPin,
  Search,
  Settings2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  approveAccessRequestInFirestore,
  listWorkspaceMembers,
  rejectAccessRequestInFirestore,
  removeWorkspaceMember,
  upsertWorkspaceMember,
  WorkspaceMemberRecord,
} from '../services/firestoreErpService';
import { BRANCHES, BranchId, USER_ROLES, UserRole } from '../types/branchesAndRoles';
import { AccessRequestRecord } from '../types/agentPortal';
import {
  AiModelRoutingConfig,
  DEFAULT_WORKSPACE_GOVERNANCE,
  WorkspaceGovernanceConfig,
} from '../types/salesOrder';

export type TeamModalTab = 'requests' | 'members' | 'roles' | 'governance';

interface TeamAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  adminUser: User;
  onToast: (msg: string) => void;
  governanceConfig?: WorkspaceGovernanceConfig;
  onSaveGovernanceConfig?: (config: WorkspaceGovernanceConfig) => Promise<void>;
  initialTab?: TeamModalTab;
  accessRequests?: AccessRequestRecord[];
  workspaceMembers?: WorkspaceMemberRecord[];
  assignedCustomerCountsByUid?: Record<string, number>;
  onOpenAgentAssignments?: (agentUid: string) => void;
}

const ROLE_ORDER: UserRole[] = [
  'admin',
  'executive',
  'manager',
  'accountant',
  'cashier',
  'encoder',
  'agent',
];

const PERMISSION_ROWS: Array<{
  key: keyof (typeof USER_ROLES)['admin'];
  label: string;
}> = [
  { key: 'canEncodeOrders', label: 'Encode Sales Orders & Drafts' },
  { key: 'canApproveOrders', label: 'Approve Orders & Release Credit Holds' },
  { key: 'canScanChecks', label: 'Scan Bank Checks & Field Capture' },
  { key: 'canApprovePayments', label: 'Approve AR Settlements & Clearing' },
  { key: 'canKeyLegacyBot', label: 'Operate Legacy NOAH Sync Bot' },
  { key: 'canManageAgentAssignments', label: 'Assign Customers to Field Agents' },
  { key: 'canCollectPayments', label: 'Record Field Payment Collections' },
  { key: 'canVerifyRemittances', label: 'Verify & Post Agent Remittances' },
  { key: 'canViewExecutiveReports', label: 'View Executive & Financial Reports' },
  { key: 'canManageSettings', label: 'Manage Users, Roles & Workspace Controls' },
];

export const TeamAccessModal: React.FC<TeamAccessModalProps> = ({
  isOpen,
  onClose,
  adminUser,
  onToast,
  governanceConfig = DEFAULT_WORKSPACE_GOVERNANCE,
  onSaveGovernanceConfig,
  initialTab = 'members',
  accessRequests = [],
  workspaceMembers,
  assignedCustomerCountsByUid = {},
  onOpenAgentAssignments,
}) => {
  const [activeTab, setActiveTab] = useState<TeamModalTab>(initialTab);
  const [members, setMembers] = useState<WorkspaceMemberRecord[]>(workspaceMembers || []);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Manual UID pre-provision form
  const [showManualForm, setShowManualForm] = useState(false);
  const [memberUid, setMemberUid] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('agent');
  const [branchId, setBranchId] = useState<BranchId>('davao_main');
  const [territory, setTerritory] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');

  // Member list search & inline editing
  const [memberSearch, setMemberSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    displayName: string;
    role: UserRole;
    branchId: BranchId;
    territory: string;
    employeeCode: string;
    status: 'active' | 'suspended';
  } | null>(null);
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);

  // Pending access request overrides & rejection state
  const [requestOverrides, setRequestOverrides] = useState<
    Record<
      string,
      { role: UserRole; branchId: BranchId; territory: string; employeeCode: string }
    >
  >({});
  const [rejectingUid, setRejectingUid] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busyRequestUid, setBusyRequestUid] = useState<string | null>(null);

  // Governance draft state
  const [managerThreshold, setManagerThreshold] = useState<number>(
    governanceConfig.managerApprovalThreshold
  );
  const [executiveThreshold, setExecutiveThreshold] = useState<number>(
    governanceConfig.executiveApprovalThreshold
  );
  const [priceVariancePct, setPriceVariancePct] = useState<number>(
    governanceConfig.priceVarianceTolerancePct
  );
  const [stockReservationDays, setStockReservationDays] = useState<number>(
    governanceConfig.stockReservationDays
  );
  const [showLogisticsModule, setShowLogisticsModule] = useState<boolean>(
    governanceConfig.showLogisticsModule
  );
  const [showVoiceCopilot, setShowVoiceCopilot] = useState<boolean>(
    governanceConfig.showVoiceCopilot
  );
  const [aiParseDoc, setAiParseDoc] = useState<string>(
    governanceConfig.aiModelConfig?.parseDocument || ''
  );
  const [aiEmailPo, setAiEmailPo] = useState<string>(
    governanceConfig.aiModelConfig?.emailPo || ''
  );
  const [aiScanCheck, setAiScanCheck] = useState<string>(
    governanceConfig.aiModelConfig?.scanCheck || ''
  );
  const [aiScanCustomer, setAiScanCustomer] = useState<string>(
    governanceConfig.aiModelConfig?.scanCustomer || ''
  );
  const [customModels, setCustomModels] = useState<string[]>(
    governanceConfig.aiModelConfig?.customModels || []
  );
  const [newCustomModel, setNewCustomModel] = useState<string>('');
  const [providerStatus, setProviderStatus] = useState<
    Array<{ id: string; label: string; region: string; configured: boolean }>
  >([]);
  const [modelCatalog, setModelCatalog] = useState<
    Array<{ spec: string; providerId: string; label: string; region: string; inputPerMillionUsd: number; outputPerMillionUsd: number }>
  >([]);
  const [isSavingGovernance, setIsSavingGovernance] = useState<boolean>(false);

  const pendingRequests = useMemo(
    () => accessRequests.filter((r) => r.status === 'pending'),
    [accessRequests]
  );
  const reviewedRequests = useMemo(
    () => accessRequests.filter((r) => r.status !== 'pending'),
    [accessRequests]
  );

  const fetchMembers = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const list = await listWorkspaceMembers();
      setMembers(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load workspace members.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (workspaceMembers && workspaceMembers.length > 0) {
      setMembers(workspaceMembers);
    }
  }, [workspaceMembers]);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setManagerThreshold(governanceConfig.managerApprovalThreshold);
      setExecutiveThreshold(governanceConfig.executiveApprovalThreshold);
      setPriceVariancePct(governanceConfig.priceVarianceTolerancePct);
      setStockReservationDays(governanceConfig.stockReservationDays);
      setShowLogisticsModule(governanceConfig.showLogisticsModule);
      setShowVoiceCopilot(governanceConfig.showVoiceCopilot);
      setAiParseDoc(governanceConfig.aiModelConfig?.parseDocument || '');
      setAiEmailPo(governanceConfig.aiModelConfig?.emailPo || '');
      setAiScanCheck(governanceConfig.aiModelConfig?.scanCheck || '');
      setAiScanCustomer(governanceConfig.aiModelConfig?.scanCustomer || '');
      setCustomModels(governanceConfig.aiModelConfig?.customModels || []);
      void fetch('/api/ai/providers')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.providers) setProviderStatus(data.providers);
          if (data?.catalog) setModelCatalog(data.catalog);
        })
        .catch(() => {});
      void fetchMembers();
    }
  }, [
    isOpen,
    initialTab,
    governanceConfig.managerApprovalThreshold,
    governanceConfig.executiveApprovalThreshold,
    governanceConfig.priceVarianceTolerancePct,
    governanceConfig.stockReservationDays,
    governanceConfig.showLogisticsModule,
    governanceConfig.showVoiceCopilot,
    governanceConfig.aiModelConfig,
  ]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        m.uid.toLowerCase().includes(q) ||
        (m.territory || '').toLowerCase().includes(q) ||
        (m.employeeCode || '').toLowerCase().includes(q) ||
        (USER_ROLES[m.role]?.label || '').toLowerCase().includes(q)
      );
    });
  }, [members, memberSearch, roleFilter]);

  if (!isOpen) return null;

  const getReqOverride = (req: AccessRequestRecord) =>
    requestOverrides[req.uid] || {
      role: req.requestedRole,
      branchId: req.requestedBranchId,
      territory: req.requestedTerritory || '',
      employeeCode: req.employeeCode || '',
    };

  const updateReqOverride = (
    req: AccessRequestRecord,
    patch: Partial<{
      role: UserRole;
      branchId: BranchId;
      territory: string;
      employeeCode: string;
    }>
  ) => {
    const base = getReqOverride(req);
    setRequestOverrides((prev) => ({
      ...prev,
      [req.uid]: { ...base, ...patch },
    }));
  };

  const handleApproveRequest = async (req: AccessRequestRecord) => {
    const ov = getReqOverride(req);
    setBusyRequestUid(req.uid);
    setError(null);
    try {
      await approveAccessRequestInFirestore(adminUser, req, {
        role: ov.role,
        branchId: ov.branchId,
        territory: ov.territory,
        employeeCode: ov.employeeCode,
        displayName: req.displayName,
      });
      await fetchMembers();
      onToast(
        `Approved ${req.displayName} as ${USER_ROLES[ov.role].label} (${BRANCHES[ov.branchId].name}).`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to approve access request.');
    } finally {
      setBusyRequestUid(null);
    }
  };

  const handleRejectRequest = async (req: AccessRequestRecord) => {
    setBusyRequestUid(req.uid);
    setError(null);
    try {
      await rejectAccessRequestInFirestore(
        adminUser,
        req.uid,
        rejectReason.trim() || 'Request declined by administrator.'
      );
      setRejectingUid(null);
      setRejectReason('');
      onToast(`Declined access request from ${req.displayName}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to decline access request.');
    } finally {
      setBusyRequestUid(null);
    }
  };

  const handleSaveManualMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberUid.trim() || !displayName.trim()) return;

    setIsSaving(true);
    setError(null);
    try {
      await upsertWorkspaceMember(adminUser, {
        uid: memberUid.trim(),
        displayName: displayName.trim(),
        role,
        branchId,
        territory: territory.trim(),
        employeeCode: employeeCode.trim(),
        status: 'active',
      });
      setMemberUid('');
      setDisplayName('');
      setTerritory('');
      setEmployeeCode('');
      setShowManualForm(false);
      await fetchMembers();
      onToast(`Authorized ${displayName.trim()} (${USER_ROLES[role].label}).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to authorize member.');
    } finally {
      setIsSaving(false);
    }
  };

  const startEditMember = (m: WorkspaceMemberRecord) => {
    setEditingUid(m.uid);
    setEditDraft({
      displayName: m.displayName,
      role: m.role,
      branchId: m.branchId,
      territory: m.territory || '',
      employeeCode: m.employeeCode || '',
      status: m.status === 'suspended' ? 'suspended' : 'active',
    });
  };

  const handleSaveInlineEdit = async (uid: string) => {
    if (!editDraft) return;
    setIsSaving(true);
    setError(null);
    try {
      await upsertWorkspaceMember(adminUser, {
        uid,
        displayName: editDraft.displayName.trim() || 'Staff Member',
        role: uid === adminUser.uid ? 'admin' : editDraft.role,
        branchId: editDraft.branchId,
        territory: editDraft.territory.trim(),
        employeeCode: editDraft.employeeCode.trim(),
        status: uid === adminUser.uid ? 'active' : editDraft.status,
      });
      setEditingUid(null);
      setEditDraft(null);
      await fetchMembers();
      onToast(`Updated role & assignment for ${editDraft.displayName.trim()}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update staff member.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async (uid: string) => {
    if (uid === adminUser.uid) {
      onToast('Cannot remove bootstrap workspace administrator.');
      return;
    }
    try {
      await removeWorkspaceMember(uid);
      setConfirmRemoveUid(null);
      await fetchMembers();
      onToast('Member access revoked.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to remove member.');
    }
  };

  const handleSaveGovernance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveGovernanceConfig) return;
    if (executiveThreshold < managerThreshold) {
      setError(
        'Executive approval threshold must be greater than or equal to Manager threshold.'
      );
      return;
    }

    setIsSavingGovernance(true);
    setError(null);
    try {
      const nextAiConfig: AiModelRoutingConfig | undefined =
        aiParseDoc || aiEmailPo || aiScanCheck || aiScanCustomer || customModels.length > 0
          ? {
              parseDocument: aiParseDoc || undefined,
              emailPo: aiEmailPo || undefined,
              scanCheck: aiScanCheck || undefined,
              scanCustomer: aiScanCustomer || undefined,
              customModels: customModels.length > 0 ? customModels : undefined,
            }
          : undefined;

      await onSaveGovernanceConfig({
        managerApprovalThreshold: Math.max(0, Math.round(managerThreshold)),
        executiveApprovalThreshold: Math.max(0, Math.round(executiveThreshold)),
        priceVarianceTolerancePct: Math.max(0, Math.min(100, Number(priceVariancePct) || 0)),
        stockReservationDays: Math.max(1, Math.min(30, Math.round(stockReservationDays) || 3)),
        showLogisticsModule,
        showVoiceCopilot,
        aiModelConfig: nextAiConfig,
      });
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to save workspace governance settings.'
      );
    } finally {
      setIsSavingGovernance(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center shrink-0">
              {activeTab === 'governance' ? (
                <Settings2 className="w-5 h-5" />
              ) : activeTab === 'roles' ? (
                <Shield className="w-5 h-5" />
              ) : (
                <Users className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="font-bold text-base">
                Users, Staff Registrations &amp; Role Governance
              </h2>
              <p className="text-xs text-slate-300">
                Approve staff onboarding, assign roles &amp; territories, inspect permissions, and
                set ERP controls
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close governance modal"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 4-Tab Bar */}
        <div className="px-4 sm:px-6 pt-3 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => {
              setActiveTab('requests');
              setError(null);
            }}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'requests'
                ? 'border-blue-600 text-blue-700 bg-white rounded-t-lg'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Pending Registrations</span>
            {pendingRequests.length > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[10px] font-bold tabular-nums">
                {pendingRequests.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('members');
              setError(null);
            }}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'members'
                ? 'border-blue-600 text-blue-700 bg-white rounded-t-lg'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Active Users &amp; Assignments ({members.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('roles');
              setError(null);
            }}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'roles'
                ? 'border-blue-600 text-blue-700 bg-white rounded-t-lg'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Role Permissions Matrix</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('governance');
              setError(null);
            }}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'governance'
                ? 'border-blue-600 text-blue-700 bg-white rounded-t-lg'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Order Controls &amp; Modules</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* TAB 1: PENDING REGISTRATIONS */}
          {activeTab === 'requests' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Self-Service Staff Registration Queue
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Review incoming Google-verified staff requests, adjust role/branch/territory if
                    needed, and approve in one click.
                  </p>
                </div>
              </div>

              {pendingRequests.length === 0 ? (
                <div className="py-10 px-6 text-center bg-slate-50 border border-dashed border-slate-200 rounded-xl space-y-2">
                  <UserCheck className="w-8 h-8 text-slate-300 mx-auto" />
                  <div className="text-sm font-bold text-slate-700">
                    No pending staff registrations
                  </div>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    When new Field Agents, Cashiers, Encoders, or Accountants register from the
                    sign-in portal, their requests appear here automatically.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {pendingRequests.map((req) => {
                    const ov = getReqOverride(req);
                    const isBusy = busyRequestUid === req.uid;
                    const isRejecting = rejectingUid === req.uid;

                    return (
                      <div
                        key={req.uid}
                        className="p-4 rounded-xl border border-amber-200 bg-amber-50/40 space-y-3.5"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-sm text-slate-900">
                                {req.displayName}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold uppercase">
                                Pending Approval
                              </span>
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5">
                              {req.applicantEmail}
                              {req.phoneNumber ? ` · ${req.phoneNumber}` : ''}
                            </div>
                            {req.notes && (
                              <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 mt-2">
                                &ldquo;{req.notes}&rdquo;
                              </p>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 shrink-0">
                            UID: {req.uid.slice(0, 14)}…
                          </div>
                        </div>

                        {/* Override controls before approving */}
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs bg-white p-3 rounded-xl border border-slate-200">
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Assign Role
                            </label>
                            <select
                              value={ov.role}
                              onChange={(e) =>
                                updateReqOverride(req, { role: e.target.value as UserRole })
                              }
                              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                            >
                              {ROLE_ORDER.map((rKey) => (
                                <option key={rKey} value={rKey}>
                                  {USER_ROLES[rKey].label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Branch
                            </label>
                            <select
                              value={ov.branchId}
                              onChange={(e) =>
                                updateReqOverride(req, { branchId: e.target.value as BranchId })
                              }
                              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                            >
                              {(Object.keys(BRANCHES) as BranchId[]).map((bKey) => (
                                <option key={bKey} value={bKey}>
                                  {BRANCHES[bKey].name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Territory / Route
                            </label>
                            <input
                              type="text"
                              value={ov.territory}
                              onChange={(e) =>
                                updateReqOverride(req, { territory: e.target.value })
                              }
                              placeholder="e.g., Davao North"
                              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                              Employee Code
                            </label>
                            <input
                              type="text"
                              value={ov.employeeCode}
                              onChange={(e) =>
                                updateReqOverride(req, { employeeCode: e.target.value })
                              }
                              placeholder="AGT-001"
                              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono text-xs"
                            />
                          </div>
                        </div>

                        {isRejecting ? (
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <input
                              type="text"
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value)}
                              placeholder="Reason for declining (shown to applicant)..."
                              className="flex-1 px-3 py-2 bg-white border border-rose-300 rounded-lg text-xs"
                            />
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleRejectRequest(req)}
                                className="px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold cursor-pointer"
                              >
                                Confirm Decline
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectingUid(null);
                                  setRejectReason('');
                                }}
                                className="px-3 py-2 bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectingUid(req.uid);
                                setRejectReason('');
                              }}
                              className="px-3.5 py-2 bg-white border border-slate-300 hover:border-rose-300 hover:text-rose-700 text-slate-700 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Decline</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleApproveRequest(req)}
                              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              <span>Approve &amp; Activate</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {reviewedRequests.length > 0 && (
                <div className="pt-2 space-y-2">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Recent Registration Decisions ({reviewedRequests.length})
                  </h4>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs">
                    {reviewedRequests.slice(0, 8).map((r) => (
                      <div
                        key={r.uid}
                        className="px-3.5 py-2.5 bg-white flex items-center justify-between gap-3"
                      >
                        <div>
                          <span className="font-bold text-slate-800">{r.displayName}</span>
                          <span className="text-slate-400 mx-1.5">·</span>
                          <span className="text-slate-500">{r.applicantEmail}</span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            r.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {r.status}
                          {r.approvedRole ? ` (${USER_ROLES[r.approvedRole]?.label})` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ACTIVE USERS & ASSIGNMENTS */}
          {activeTab === 'members' && (
            <div className="space-y-4">
              {/* Top Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex flex-1 items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="Search name, territory, employee code, or UID..."
                      className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                    />
                  </div>
                  <select
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
                    className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
                  >
                    <option value="all">All Roles</option>
                    {ROLE_ORDER.map((rKey) => (
                      <option key={rKey} value={rKey}>
                        {USER_ROLES[rKey].label}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setShowManualForm((v) => !v)}
                  className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{showManualForm ? 'Close Form' : 'Pre-Provision User by UID'}</span>
                </button>
              </div>

              {/* Collapsible Manual Pre-Provision Form */}
              {showManualForm && (
                <form
                  onSubmit={handleSaveManualMember}
                  className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3 text-xs"
                >
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <UserPlus className="w-4 h-4 text-blue-600" />
                    <span>Pre-Provision Staff Member by Firebase UID</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Firebase User UID *
                      </label>
                      <input
                        type="text"
                        required
                        value={memberUid}
                        onChange={(e) => setMemberUid(e.target.value)}
                        placeholder="Paste UID..."
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Display Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Full name"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Operational Role
                      </label>
                      <select
                        value={role}
                        onChange={(e) => setRole(e.target.value as UserRole)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                      >
                        {ROLE_ORDER.map((rKey) => (
                          <option key={rKey} value={rKey}>
                            {USER_ROLES[rKey].label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Branch</label>
                      <select
                        value={branchId}
                        onChange={(e) => setBranchId(e.target.value as BranchId)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                      >
                        {(Object.keys(BRANCHES) as BranchId[]).map((bKey) => (
                          <option key={bKey} value={bKey}>
                            {BRANCHES[bKey].name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Territory / Route
                      </label>
                      <input
                        type="text"
                        value={territory}
                        onChange={(e) => setTerritory(e.target.value)}
                        placeholder="e.g., Davao South"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Employee Code
                      </label>
                      <input
                        type="text"
                        value={employeeCode}
                        onChange={(e) => setEmployeeCode(e.target.value)}
                        placeholder="e.g., AGT-001"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isSaving || !memberUid.trim() || !displayName.trim()}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {isSaving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      <span>Save Staff Access</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Members Table / Cards */}
              {isLoading ? (
                <div className="py-10 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading authorized staff directory...</span>
                </div>
              ) : filteredMembers.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                  No staff members match the current search filter.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs">
                  {filteredMembers.map((m) => {
                    const isSelf = m.uid === adminUser.uid;
                    const isEditing = editingUid === m.uid && editDraft;
                    const assignedCount = assignedCustomerCountsByUid[m.uid] || 0;
                    const isSuspendedMember = m.status === 'suspended';

                    if (isEditing && editDraft) {
                      return (
                        <div key={m.uid} className="p-4 bg-blue-50/40 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Display Name
                              </label>
                              <input
                                type="text"
                                value={editDraft.displayName}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, displayName: e.target.value })
                                }
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Role
                              </label>
                              <select
                                disabled={isSelf}
                                value={editDraft.role}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    role: e.target.value as UserRole,
                                  })
                                }
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs disabled:bg-slate-100"
                              >
                                {ROLE_ORDER.map((rKey) => (
                                  <option key={rKey} value={rKey}>
                                    {USER_ROLES[rKey].label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Branch
                              </label>
                              <select
                                value={editDraft.branchId}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    branchId: e.target.value as BranchId,
                                  })
                                }
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                              >
                                {(Object.keys(BRANCHES) as BranchId[]).map((bKey) => (
                                  <option key={bKey} value={bKey}>
                                    {BRANCHES[bKey].name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Territory / Route
                              </label>
                              <input
                                type="text"
                                value={editDraft.territory}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, territory: e.target.value })
                                }
                                placeholder="e.g., Davao North"
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Employee Code
                              </label>
                              <input
                                type="text"
                                value={editDraft.employeeCode}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, employeeCode: e.target.value })
                                }
                                placeholder="AGT-001"
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Account Status
                              </label>
                              <select
                                disabled={isSelf}
                                value={editDraft.status}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    status: e.target.value as 'active' | 'suspended',
                                  })
                                }
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs disabled:bg-slate-100"
                              >
                                <option value="active">Active</option>
                                <option value="suspended">Suspended</option>
                              </select>
                            </div>
                          </div>

                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingUid(null);
                                setEditDraft(null);
                              }}
                              className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => void handleSaveInlineEdit(m.uid)}
                              className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              {isSaving ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Check className="w-3.5 h-3.5" />
                              )}
                              <span>Save Changes</span>
                            </button>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={m.uid}
                        className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900">{m.displayName}</span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                              {USER_ROLES[m.role]?.label || m.role}
                            </span>
                            {isSelf && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                Owner Admin
                              </span>
                            )}
                            {isSuspendedMember && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                                Suspended
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                            <span>
                              Branch:{' '}
                              <strong className="text-slate-700">
                                {BRANCHES[m.branchId]?.name || m.branchId}
                              </strong>
                            </span>
                            {m.territory && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-slate-400" />
                                <span>{m.territory}</span>
                              </span>
                            )}
                            {m.employeeCode && (
                              <span className="font-mono text-slate-600">{m.employeeCode}</span>
                            )}
                            <span className="inline-flex items-center gap-1 text-blue-700 font-semibold tabular-nums">
                              <Briefcase className="w-3 h-3" />
                              <span>{assignedCount} assigned customers</span>
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">UID: {m.uid}</div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {onOpenAgentAssignments && (
                            <button
                              type="button"
                              onClick={() => {
                                onOpenAgentAssignments(m.uid);
                                onClose();
                              }}
                              className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-bold cursor-pointer"
                            >
                              Assign Accounts
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => startEditMember(m)}
                            className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg cursor-pointer"
                            title="Edit role, branch, territory, or status"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>

                          {!isSelf &&
                            (confirmRemoveUid === m.uid ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleRemove(m.uid)}
                                  className="px-2 py-1 bg-rose-600 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                                >
                                  Revoke
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemoveUid(null)}
                                  className="px-2 py-1 bg-slate-100 text-slate-700 rounded-lg text-[11px] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveUid(m.uid)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                                title="Revoke access"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: ROLE PERMISSIONS MATRIX */}
          {activeTab === 'roles' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  ERP Operational Roles &amp; Separation-of-Duties Matrix
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Permissions are enforced by role across Orders, Customers, Field Collections,
                  Remittance Verification, and General Ledger posting.
                </p>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200">
                      <th className="py-2.5 px-3 font-bold text-slate-700">Capability</th>
                      {ROLE_ORDER.map((rKey) => (
                        <th
                          key={rKey}
                          className="py-2.5 px-2 font-bold text-slate-700 text-center whitespace-nowrap"
                        >
                          {USER_ROLES[rKey].label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {PERMISSION_ROWS.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-medium text-slate-800">{row.label}</td>
                        {ROLE_ORDER.map((rKey) => {
                          const allowed = Boolean(USER_ROLES[rKey][row.key]);
                          return (
                            <td key={rKey} className="py-2.5 px-2 text-center">
                              {allowed ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 mx-auto" />
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3 text-xs">
                <ShieldAlert className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <div className="space-y-1 text-slate-600">
                  <div className="font-bold text-slate-900">
                    Internal Control &amp; Separation of Duties
                  </div>
                  <p>
                    Field Sales Agents can edit contact details on their assigned customer accounts
                    and log provisional payment collections, but cannot alter customer credit limits
                    or self-verify their own remittance handovers. Remittances require independent
                    Cashier, Accountant, or Manager verification before clearing AR and posting to
                    the General Ledger.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: ORDER CONTROLS & MODULES */}
          {activeTab === 'governance' && (
            <form onSubmit={handleSaveGovernance} className="space-y-5 text-xs">
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Order Approval Matrix &amp; Control Thresholds
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Orders below Manager threshold can be approved by Accountant/Manager; higher
                    amounts enforce role-based four-eyes approval.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="mgr-threshold"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      Manager Approval Threshold (PHP ₱)
                    </label>
                    <input
                      id="mgr-threshold"
                      type="number"
                      min={0}
                      step={1000}
                      value={managerThreshold}
                      onChange={(e) => setManagerThreshold(Number(e.target.value) || 0)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="exec-threshold"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      Executive / CEO Approval Threshold (PHP ₱)
                    </label>
                    <input
                      id="exec-threshold"
                      type="number"
                      min={0}
                      step={1000}
                      value={executiveThreshold}
                      onChange={(e) => setExecutiveThreshold(Number(e.target.value) || 0)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="price-tolerance"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      Price-Off-Contract Tolerance (%)
                    </label>
                    <input
                      id="price-tolerance"
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={priceVariancePct}
                      onChange={(e) => setPriceVariancePct(Number(e.target.value) || 0)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="stock-hold-days"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      Stock Reservation Hold (Days)
                    </label>
                    <input
                      id="stock-hold-days"
                      type="number"
                      min={1}
                      max={30}
                      value={stockReservationDays}
                      onChange={(e) => setStockReservationDays(Number(e.target.value) || 3)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Workspace Module Visibility</h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Show or hide optional bonus modules from the navigation bar across the
                    workspace.
                  </p>
                </div>

                <label className="flex items-center justify-between gap-3 p-3 bg-white border border-slate-200 rounded-xl cursor-pointer">
                  <div>
                    <div className="font-bold text-slate-800">
                      Logistics &amp; Fleet Dispatch Module
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Truck fleet planning, mobile POD capture, and inter-branch stock transfers.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={showLogisticsModule}
                    onChange={(e) => setShowLogisticsModule(e.target.checked)}
                    className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 p-3 bg-white border border-slate-200 rounded-xl cursor-pointer">
                  <div>
                    <div className="font-bold text-slate-800">Voice Co-Pilot Drawer</div>
                    <div className="text-[11px] text-slate-500">
                      Hands-free Gemini Live voice assistant button in the top utility bar.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={showVoiceCopilot}
                    onChange={(e) => setShowVoiceCopilot(e.target.checked)}
                    className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                  />
                </label>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-slate-800">
                      Multi-LLM AI Model Routing (US · Chinese · OpenRouter · Custom)
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Pick the primary model per AI job. If a provider fails or lacks vision/PDF support, it falls back automatically.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {providerStatus
                      .filter((p) => p.configured)
                      .map((p) => (
                        <span
                          key={p.id}
                          className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[10px] font-bold uppercase"
                        >
                          {p.id} ready
                        </span>
                      ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    { label: 'Document Parser (PO & Checks)', value: aiParseDoc, setter: setAiParseDoc },
                    { label: 'Email PO Attachment Scanner', value: aiEmailPo, setter: setAiEmailPo },
                    { label: 'Bank Check OCR Modal', value: aiScanCheck, setter: setAiScanCheck },
                    { label: 'Customer / ID OCR Modal', value: aiScanCustomer, setter: setAiScanCustomer },
                  ].map((field) => {
                    const configuredSet = new Set(
                      providerStatus.filter((p) => p.configured).map((p) => p.id)
                    );
                    return (
                      <label key={field.label} className="block space-y-1">
                        <span className="font-semibold text-slate-700">{field.label}</span>
                        <select
                          value={field.value}
                          onChange={(e) => field.setter(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
                        >
                          <option value="">Server Default (Env / Gemini)</option>
                          {modelCatalog.map((m) => (
                            <option key={m.spec} value={m.spec}>
                              {m.label} ({configuredSet.has(m.providerId) ? 'Key Ready' : 'No Key'}) — ${m.inputPerMillionUsd}/${m.outputPerMillionUsd}/1M
                            </option>
                          ))}
                          {customModels.map((cm) => (
                            <option key={cm} value={cm}>
                              Custom: {cm}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newCustomModel}
                    onChange={(e) => setNewCustomModel(e.target.value)}
                    placeholder="Add any future model (e.g. openrouter:qwen/qwen3-vl-32b or deepseek:deepseek-chat)"
                    className="flex-1 min-w-[220px] px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = newCustomModel.trim();
                      if (!trimmed) return;
                      if (!customModels.includes(trimmed)) {
                        setCustomModels((prev) => [...prev, trimmed]);
                      }
                      setNewCustomModel('');
                    }}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white font-semibold rounded-lg text-xs cursor-pointer"
                  >
                    + Add Custom Model
                  </button>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSavingGovernance || !onSaveGovernanceConfig}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isSavingGovernance ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>Save Order Controls &amp; Modules</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
