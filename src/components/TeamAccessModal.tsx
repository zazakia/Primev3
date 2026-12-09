/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
  Loader2,
  AlertCircle,
  Settings2,
  Sliders,
  CheckCircle2,
} from 'lucide-react';
import {
  listWorkspaceMembers,
  removeWorkspaceMember,
  upsertWorkspaceMember,
  WorkspaceMemberRecord,
} from '../services/firestoreErpService';
import { BranchId, BRANCHES, UserRole, USER_ROLES } from '../types/branchesAndRoles';
import {
  DEFAULT_WORKSPACE_GOVERNANCE,
  WorkspaceGovernanceConfig,
} from '../types/salesOrder';

interface TeamAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  adminUser: User;
  onToast: (msg: string) => void;
  governanceConfig?: WorkspaceGovernanceConfig;
  onSaveGovernanceConfig?: (config: WorkspaceGovernanceConfig) => Promise<void>;
  initialTab?: 'members' | 'governance';
}

export const TeamAccessModal: React.FC<TeamAccessModalProps> = ({
  isOpen,
  onClose,
  adminUser,
  onToast,
  governanceConfig = DEFAULT_WORKSPACE_GOVERNANCE,
  onSaveGovernanceConfig,
  initialTab = 'members',
}) => {
  const [activeTab, setActiveTab] = useState<'members' | 'governance'>(initialTab);
  const [members, setMembers] = useState<WorkspaceMemberRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [memberUid, setMemberUid] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('encoder');
  const [branchId, setBranchId] = useState<BranchId>('davao_main');
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);

  // Governance & Optional Module Visibility draft state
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
  const [isSavingGovernance, setIsSavingGovernance] = useState<boolean>(false);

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
    if (isOpen) {
      setActiveTab(initialTab);
      setManagerThreshold(governanceConfig.managerApprovalThreshold);
      setExecutiveThreshold(governanceConfig.executiveApprovalThreshold);
      setPriceVariancePct(governanceConfig.priceVarianceTolerancePct);
      setStockReservationDays(governanceConfig.stockReservationDays);
      setShowLogisticsModule(governanceConfig.showLogisticsModule);
      setShowVoiceCopilot(governanceConfig.showVoiceCopilot);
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
  ]);

  if (!isOpen) return null;

  const handleSaveMember = async (e: React.FormEvent) => {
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
      });
      setMemberUid('');
      setDisplayName('');
      await fetchMembers();
      onToast(`Authorized staff access for ${displayName.trim()} (${USER_ROLES[role].label}).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to authorize member.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveGovernance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveGovernanceConfig) return;
    if (executiveThreshold < managerThreshold) {
      setError('Executive approval threshold must be greater than or equal to Manager threshold.');
      return;
    }

    setIsSavingGovernance(true);
    setError(null);
    try {
      await onSaveGovernanceConfig({
        managerApprovalThreshold: Math.max(0, Math.round(managerThreshold)),
        executiveApprovalThreshold: Math.max(0, Math.round(executiveThreshold)),
        priceVarianceTolerancePct: Math.max(0, Math.min(100, Number(priceVariancePct) || 0)),
        stockReservationDays: Math.max(1, Math.min(30, Math.round(stockReservationDays) || 3)),
        showLogisticsModule,
        showVoiceCopilot,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save workspace governance settings.');
    } finally {
      setIsSavingGovernance(false);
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

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center">
              {activeTab === 'members' ? (
                <Users className="w-5 h-5" />
              ) : (
                <Settings2 className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="font-bold text-base">Prime Choice Governance &amp; Access Control</h2>
              <p className="text-xs text-slate-300">
                Manage staff RBAC roles, peso approval thresholds, and optional module visibility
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

        {/* Tab Bar */}
        <div className="px-6 pt-3 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab('members');
              setError(null);
            }}
            className={`px-4 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'members'
                ? 'border-blue-600 text-blue-700 bg-white rounded-t-lg'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Team Members ({members.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('governance');
              setError(null);
            }}
            className={`px-4 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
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
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {activeTab === 'governance' ? (
            <form onSubmit={handleSaveGovernance} className="space-y-5 text-xs">
              {/* Approval Matrix Peso Thresholds */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Order Approval Matrix &amp; Control Thresholds
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Orders below Manager threshold can be approved by Accountant/Manager; higher amounts enforce role-based four-eyes approval.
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
                    <p className="text-[10px] text-slate-500 mt-1">
                      Flags PO line prices deviating beyond ±{priceVariancePct}% from the customer contract price list.
                    </p>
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
                    <p className="text-[10px] text-slate-500 mt-1">
                      Automatically stamps reservation expiry date when an order is Approved.
                    </p>
                  </div>
                </div>
              </div>

              {/* Optional Bonus Module Visibility Toggles */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Workspace Module Visibility
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Show or hide optional bonus modules from the navigation bar across the workspace.
                  </p>
                </div>

                <label className="flex items-center justify-between gap-3 p-3 bg-white border border-slate-200 rounded-xl cursor-pointer">
                  <div>
                    <div className="font-bold text-slate-800">Logistics &amp; Fleet Dispatch Module</div>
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
          ) : (
            <>

          {/* Add / Update Member Form */}
          <form onSubmit={handleSaveMember} className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3 text-xs">
            <div className="font-bold text-slate-800 flex items-center gap-1.5">
              <UserPlus className="w-4 h-4 text-blue-600" />
              <span>Authorize or Update Staff Member</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Firebase User UID *</label>
                <input
                  type="text"
                  required
                  value={memberUid}
                  onChange={(e) => setMemberUid(e.target.value)}
                  placeholder="Paste user's UID from Access Pending screen..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-xs"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Staff Display Name *</label>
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
                <label className="block font-semibold text-slate-700 mb-1">Operational Role</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                >
                  {(Object.keys(USER_ROLES) as UserRole[]).map((rKey) => (
                    <option key={rKey} value={rKey}>
                      {USER_ROLES[rKey].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Assigned Branch</label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value as BranchId)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                >
                  {(Object.keys(BRANCHES) as BranchId[]).map((bKey) => (
                    <option key={bKey} value={bKey}>
                      {BRANCHES[bKey].name} ({BRANCHES[bKey].warehouseCode})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSaving || !memberUid.trim() || !displayName.trim()}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                <span>Save Member Access</span>
              </button>
            </div>
          </form>

          {/* Authorized Members List */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Authorized Workspace Members ({members.length})
              </h3>
              <button
                type="button"
                onClick={() => {
                  void fetchMembers();
                }}
                className="text-xs text-blue-600 hover:underline font-semibold cursor-pointer"
              >
                Refresh
              </button>
            </div>

            {isLoading ? (
              <div className="py-8 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading authorized members...</span>
              </div>
            ) : members.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                No additional members configured yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs">
                {members.map((m) => (
                  <div key={m.uid} className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900 flex items-center gap-2">
                        <span>{m.displayName}</span>
                        {m.uid === adminUser.uid && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            Owner Admin
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">UID: {m.uid}</div>
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        Role: <strong>{USER_ROLES[m.role]?.label || m.role}</strong> • Branch:{' '}
                        <strong>{BRANCHES[m.branchId]?.name || m.branchId}</strong>
                      </div>
                    </div>

                    {m.uid !== adminUser.uid && (
                      <div>
                        {confirmRemoveUid === m.uid ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                void handleRemove(m.uid);
                              }}
                              className="px-2.5 py-1 bg-rose-600 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                            >
                              Revoke
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveUid(null)}
                              className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded-lg text-[11px] font-medium cursor-pointer"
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
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
