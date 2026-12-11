/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  Loader2,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { BRANCHES, BranchId, USER_ROLES, UserRole } from '../types/branchesAndRoles';
import { AccessRequestRecord } from '../types/agentPortal';

export interface PendingRegistrationDraft {
  displayName: string;
  requestedRole: UserRole;
  requestedBranchId: BranchId;
  requestedTerritory: string;
  employeeCode: string;
  phoneNumber: string;
  notes: string;
}

interface AuthPortalScreenProps {
  mode: 'auth' | 'onboarding';
  authUser?: User | null;
  authError: string | null;
  isSigningIn: boolean;
  isSuspended?: boolean;
  ownAccessRequest?: AccessRequestRecord | null;
  onSignInWithGoogle: (registrationDraft?: PendingRegistrationDraft) => Promise<void>;
  onSubmitAccessRequest?: (draft: PendingRegistrationDraft) => Promise<void>;
  onRefreshMembership?: () => Promise<void>;
  onSignOut?: () => Promise<void>;
  onCopyUid?: (uid: string) => void;
}

const REQUESTABLE_ROLES: UserRole[] = [
  'agent',
  'encoder',
  'cashier',
  'accountant',
  'manager',
  'executive',
];

export const AuthPortalScreen: React.FC<AuthPortalScreenProps> = ({
  mode,
  authUser,
  authError,
  isSigningIn,
  isSuspended = false,
  ownAccessRequest,
  onSignInWithGoogle,
  onSubmitAccessRequest,
  onRefreshMembership,
  onSignOut,
  onCopyUid,
}) => {
  const [authTab, setAuthTab] = useState<'signin' | 'register'>('signin');
  const [displayName, setDisplayName] = useState(
    ownAccessRequest?.displayName || authUser?.displayName || ''
  );
  const [requestedRole, setRequestedRole] = useState<UserRole>(
    ownAccessRequest?.requestedRole || 'agent'
  );
  const [requestedBranchId, setRequestedBranchId] = useState<BranchId>(
    ownAccessRequest?.requestedBranchId || 'davao_main'
  );
  const [requestedTerritory, setRequestedTerritory] = useState(
    ownAccessRequest?.requestedTerritory || ''
  );
  const [employeeCode, setEmployeeCode] = useState(ownAccessRequest?.employeeCode || '');
  const [phoneNumber, setPhoneNumber] = useState(ownAccessRequest?.phoneNumber || '');
  const [notes, setNotes] = useState(ownAccessRequest?.notes || '');

  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [isEditingRequest, setIsEditingRequest] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [showUidFallback, setShowUidFallback] = useState(false);

  const buildDraft = (): PendingRegistrationDraft => ({
    displayName: displayName.trim(),
    requestedRole,
    requestedBranchId,
    requestedTerritory: requestedTerritory.trim(),
    employeeCode: employeeCode.trim(),
    phoneNumber: phoneNumber.trim(),
    notes: notes.trim(),
  });

  const handleRegisterWithGoogle = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!displayName.trim()) {
      setLocalError('Please enter your full name so the administrator can verify your identity.');
      return;
    }
    await onSignInWithGoogle(buildDraft());
  };

  const handleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmitAccessRequest) return;
    setLocalError(null);
    if (!displayName.trim()) {
      setLocalError('Full name is required.');
      return;
    }
    setIsSubmittingRequest(true);
    try {
      await onSubmitAccessRequest(buildDraft());
      setIsEditingRequest(false);
    } catch (err: unknown) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to submit access request. Please try again.'
      );
    } finally {
      setIsSubmittingRequest(false);
    }
  };

  const handleRefresh = async () => {
    if (!onRefreshMembership) return;
    setIsCheckingStatus(true);
    try {
      await onRefreshMembership();
    } finally {
      setIsCheckingStatus(false);
    }
  };

  const activeError = localError || authError;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-900 flex flex-col lg:flex-row">
      {/* Left Brand & Operational Overview Panel (below auth card on mobile for immediate sign-in access) */}
      <aside className="order-2 lg:order-1 lg:w-[46%] xl:w-[44%] bg-slate-900 text-white p-8 sm:p-12 flex flex-col justify-between border-t lg:border-t-0 lg:border-r border-slate-800">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-blue-600 flex items-center justify-center shadow-lg shadow-blue-900/40 shrink-0">
              <Building2 className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-blue-400">
                PrimeFlow Enterprise ERP
              </div>
              <div className="text-base font-bold text-white tracking-tight">
                Prime Choice Marketing Corp.
              </div>
            </div>
          </div>

          <div className="mt-10 space-y-4">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white leading-[1.15]">
              Order-to-Cash, Field Collections &amp; General Ledger in one workspace.
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed max-w-md">
              Built for Davao and General Santos distribution operations—unifying PO intake,
              perpetual inventory, field agent customer AR portfolios, remittance handovers, and
              automated double-entry accounting.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-w-lg">
            <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/80">
              <div className="text-xs font-bold text-white">Field Agent Portal</div>
              <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                Assigned customer portfolios, live AR aging, payment collection receipts, and PHP
                denomination remittance batches.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/80">
              <div className="text-xs font-bold text-white">Role-Based Governance</div>
              <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                7 operational roles with four-eyes approval controls and cashier-accountant
                separation of duties.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/80">
              <div className="text-xs font-bold text-white">Inventory &amp; Stockcards</div>
              <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                Moving Weighted Average costing across WH-DVO-01 &amp; WH-GES-02 with barcode
                lookup and A4/A5 slips.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/80">
              <div className="text-xs font-bold text-white">BIR &amp; PFRS Ledger</div>
              <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                12% VAT, BIR 2307 CWT tracking, Trial Balance, Income Statement, and period-close
                locks.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-400">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Verified Google Identity &amp; Role-Scoped Firestore Access</span>
          </div>
          <span className="font-mono text-slate-500">DVO · GES</span>
        </div>
      </aside>

      {/* Right Authentication / Onboarding Panel */}
      <main className="order-1 lg:order-2 flex-1 bg-slate-50 flex flex-col items-center justify-center p-4 sm:p-10">
        {/* Compact Mobile Brand Header */}
        <div className="lg:hidden w-full max-w-lg mb-4 flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center shadow-sm shrink-0">
              <Building2 className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-blue-600">
                PrimeFlow ERP
              </div>
              <div className="text-sm font-extrabold text-slate-900 leading-tight">
                Prime Choice Marketing Corp.
              </div>
            </div>
          </div>
          <span className="text-[10px] font-mono font-semibold text-slate-500 bg-white border border-slate-200 px-2 py-1 rounded-md">
            DVO · GES
          </span>
        </div>

        <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
          {mode === 'auth' ? (
            <>
              {/* Auth Tabs */}
              <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('signin');
                    setLocalError(null);
                  }}
                  className={`py-4 px-4 text-xs font-bold flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
                    authTab === 'signin'
                      ? 'border-blue-600 text-blue-700 bg-white'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <KeyRound className="w-4 h-4" />
                  <span>Staff Sign In</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('register');
                    setLocalError(null);
                  }}
                  className={`py-4 px-4 text-xs font-bold flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
                    authTab === 'register'
                      ? 'border-blue-600 text-blue-700 bg-white'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Register Staff Account</span>
                </button>
              </div>

              <div className="p-7 sm:p-8 space-y-6">
                {activeError && (
                  <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{activeError}</span>
                  </div>
                )}

                {authTab === 'signin' ? (
                  <div className="space-y-6">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900">
                        Sign in to PrimeFlow ERP
                      </h2>
                      <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                        Use your verified Google account to enter your assigned role workspace.
                        Field Sales Agents are routed directly to their Customer AR &amp; Remittance
                        Portal.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setLocalError(null);
                        void onSignInWithGoogle();
                      }}
                      disabled={isSigningIn}
                      className="w-full py-3.5 px-5 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-3 shadow-sm transition-colors cursor-pointer"
                    >
                      {isSigningIn ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-4 h-4 text-blue-400" />
                      )}
                      <span>
                        {isSigningIn ? 'Authenticating with Google...' : 'Continue with Google'}
                      </span>
                      {!isSigningIn && <ArrowRight className="w-4 h-4 text-slate-400" />}
                    </button>

                    <div className="pt-4 border-t border-slate-100 space-y-3">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Access Directory Policy
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px] text-slate-600">
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                          <div className="font-bold text-slate-800">Existing Staff</div>
                          <p className="mt-0.5 text-slate-500">
                            Authorized accounts open immediately with assigned branch &amp; role
                            permissions.
                          </p>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                          <div className="font-bold text-slate-800">New Staff / Agents</div>
                          <p className="mt-0.5 text-slate-500">
                            Switch to{' '}
                            <button
                              type="button"
                              onClick={() => setAuthTab('register')}
                              className="text-blue-600 font-bold hover:underline cursor-pointer"
                            >
                              Register Staff Account
                            </button>{' '}
                            to request a role &amp; territory.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleRegisterWithGoogle} noValidate className="space-y-4">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900">
                        Request Staff Workspace Access
                      </h2>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        Complete your operational details below, then authenticate with Google. Your
                        registration will appear live in the Administrator&apos;s approval queue.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                      <div className="sm:col-span-2">
                        <label
                          htmlFor="reg-full-name"
                          className="block font-semibold text-slate-700 mb-1"
                        >
                          Full Name *
                        </label>
                        <input
                          id="reg-full-name"
                          type="text"
                          required
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="e.g., Marco Reyes"
                          className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="reg-role"
                          className="block font-semibold text-slate-700 mb-1"
                        >
                          Requested Role *
                        </label>
                        <select
                          id="reg-role"
                          value={requestedRole}
                          onChange={(e) => setRequestedRole(e.target.value as UserRole)}
                          className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        >
                          {REQUESTABLE_ROLES.map((rKey) => (
                            <option key={rKey} value={rKey}>
                              {USER_ROLES[rKey].label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="reg-branch"
                          className="block font-semibold text-slate-700 mb-1"
                        >
                          Assigned Branch *
                        </label>
                        <select
                          id="reg-branch"
                          value={requestedBranchId}
                          onChange={(e) => setRequestedBranchId(e.target.value as BranchId)}
                          className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        >
                          {(Object.keys(BRANCHES) as BranchId[]).map((bKey) => (
                            <option key={bKey} value={bKey}>
                              {BRANCHES[bKey].name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="reg-territory"
                          className="block font-semibold text-slate-700 mb-1"
                        >
                          Sales Territory / Route
                        </label>
                        <input
                          id="reg-territory"
                          type="text"
                          value={requestedTerritory}
                          onChange={(e) => setRequestedTerritory(e.target.value)}
                          placeholder="e.g., Davao North / Tagum"
                          className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="reg-emp-code"
                          className="block font-semibold text-slate-700 mb-1"
                        >
                          Employee / Agent Code
                        </label>
                        <input
                          id="reg-emp-code"
                          type="text"
                          value={employeeCode}
                          onChange={(e) => setEmployeeCode(e.target.value)}
                          placeholder="e.g., AGT-DVO-04"
                          className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor="reg-phone"
                          className="block font-semibold text-slate-700 mb-1"
                        >
                          Mobile Number
                        </label>
                        <input
                          id="reg-phone"
                          type="tel"
                          value={phoneNumber}
                          onChange={(e) => setPhoneNumber(e.target.value)}
                          placeholder="09XX-XXX-XXXX"
                          className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor="reg-notes"
                          className="block font-semibold text-slate-700 mb-1"
                        >
                          Notes for Administrator (Optional)
                        </label>
                        <textarea
                          id="reg-notes"
                          rows={2}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Supervisor name, route coverage, or branch assignment notes..."
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200/80 text-[11px] text-blue-900">
                      <span className="font-bold">{USER_ROLES[requestedRole].label}:</span>{' '}
                      {USER_ROLES[requestedRole].shortDesc}
                    </div>

                    <button
                      type="submit"
                      disabled={isSigningIn}
                      className="w-full py-3.5 px-5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2.5 shadow-sm transition-colors cursor-pointer"
                    >
                      {isSigningIn ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <UserCheck className="w-4 h-4" />
                      )}
                      <span>
                        {isSigningIn
                          ? 'Connecting Google Account...'
                          : 'Continue with Google & Submit Request'}
                      </span>
                    </button>
                  </form>
                )}
              </div>
            </>
          ) : (
            /* Authenticated Onboarding / Pending / Suspended Status Screen */
            <div className="p-7 sm:p-8 space-y-5">
              {/* Signed-in Identity Bar */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">
                    {authUser?.displayName || 'Signed-in Google Account'}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">{authUser?.email}</div>
                </div>
                {onSignOut && (
                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-rose-700 bg-white border border-slate-200 rounded-lg inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                )}
              </div>

              {activeError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{activeError}</span>
                </div>
              )}

              {isSuspended ? (
                <div className="space-y-4">
                  <div className="p-5 rounded-xl bg-rose-50 border border-rose-200 space-y-2">
                    <div className="flex items-center gap-2 text-rose-800 font-bold text-sm">
                      <XCircle className="w-5 h-5" />
                      <span>Workspace Access Suspended</span>
                    </div>
                    <p className="text-xs text-rose-700 leading-relaxed">
                      Your Prime Choice Marketing Corp. ERP account is currently suspended by the
                      Workspace Administrator. Please contact your branch manager or system
                      administrator to reactivate access.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRefresh()}
                    disabled={isCheckingStatus}
                    className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isCheckingStatus ? 'animate-spin' : ''}`} />
                    <span>Re-check Account Status</span>
                  </button>
                </div>
              ) : ownAccessRequest && ownAccessRequest.status === 'pending' && !isEditingRequest ? (
                <div className="space-y-4">
                  <div className="p-5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                    <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
                      <Clock className="w-5 h-5 text-amber-600" />
                      <span>Staff Access Request Pending Review</span>
                    </div>
                    <p className="text-xs text-amber-800 leading-relaxed">
                      Your onboarding request is in the Workspace Administrator&apos;s live queue.
                      Once approved, click <strong>Check Approval Status</strong> to enter your
                      assigned workspace.
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-400">
                        Applicant Name
                      </div>
                      <div className="font-bold text-slate-900 mt-0.5">
                        {ownAccessRequest.displayName}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-400">
                        Requested Role
                      </div>
                      <div className="font-bold text-blue-700 mt-0.5">
                        {USER_ROLES[ownAccessRequest.requestedRole]?.label ||
                          ownAccessRequest.requestedRole}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-400">Branch</div>
                      <div className="font-semibold text-slate-800 mt-0.5">
                        {BRANCHES[ownAccessRequest.requestedBranchId]?.name ||
                          ownAccessRequest.requestedBranchId}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-400">
                        Territory / Code
                      </div>
                      <div className="font-semibold text-slate-800 mt-0.5 flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-slate-400" />
                        <span>
                          {ownAccessRequest.requestedTerritory || 'General'}
                          {ownAccessRequest.employeeCode
                            ? ` · ${ownAccessRequest.employeeCode}`
                            : ''}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <button
                      type="button"
                      onClick={() => void handleRefresh()}
                      disabled={isCheckingStatus}
                      className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isCheckingStatus ? 'animate-spin' : ''}`}
                      />
                      <span>Check Approval Status</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingRequest(true)}
                      className="py-2.5 px-4 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Edit Request
                    </button>
                  </div>
                </div>
              ) : (
                /* No request yet, rejected request, or editing pending request */
                <form onSubmit={handleOnboardingSubmit} className="space-y-4">
                  {ownAccessRequest?.status === 'rejected' && (
                    <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-1">
                      <div className="text-xs font-bold text-rose-800 flex items-center gap-1.5">
                        <XCircle className="w-4 h-4" />
                        <span>Previous Request Declined</span>
                      </div>
                      <p className="text-xs text-rose-700">
                        {ownAccessRequest.rejectionReason ||
                          'Please update your role or branch details and resubmit.'}
                      </p>
                    </div>
                  )}

                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {ownAccessRequest
                        ? 'Update & Resubmit Access Request'
                        : 'Complete Your Staff Access Request'}
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Tell the administrator your role, branch depot, and territory so they can
                      activate your workspace access in one click.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
                      <input
                        type="text"
                        required
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Full name"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Requested Role *
                      </label>
                      <select
                        value={requestedRole}
                        onChange={(e) => setRequestedRole(e.target.value as UserRole)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs"
                      >
                        {REQUESTABLE_ROLES.map((rKey) => (
                          <option key={rKey} value={rKey}>
                            {USER_ROLES[rKey].label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Assigned Branch *
                      </label>
                      <select
                        value={requestedBranchId}
                        onChange={(e) => setRequestedBranchId(e.target.value as BranchId)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs"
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
                        Sales Territory / Route
                      </label>
                      <input
                        type="text"
                        value={requestedTerritory}
                        onChange={(e) => setRequestedTerritory(e.target.value)}
                        placeholder="e.g., Davao South / GenSan"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs"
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
                        placeholder="e.g., AGT-012"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-slate-700 mb-1">
                        Phone Number
                      </label>
                      <input
                        type="tel"
                        value={phoneNumber}
                        onChange={(e) => setPhoneNumber(e.target.value)}
                        placeholder="09XX-XXX-XXXX"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-slate-700 mb-1">Notes</label>
                      <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Branch supervisor or assignment notes..."
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="submit"
                      disabled={isSubmittingRequest}
                      className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {isSubmittingRequest ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>Submit Staff Access Request</span>
                    </button>
                    {isEditingRequest && (
                      <button
                        type="button"
                        onClick={() => setIsEditingRequest(false)}
                        className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              )}

              {/* Optional UID Fallback Accordion */}
              {authUser && (
                <div className="pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowUidFallback((v) => !v)}
                    className="text-[11px] font-semibold text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showUidFallback
                      ? 'Hide Manual Provisioning UID'
                      : 'Need manual provisioning? Show User UID'}
                  </button>
                  {showUidFallback && (
                    <div className="mt-2 p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2">
                      <code className="text-[11px] font-mono text-slate-700 break-all">
                        {authUser.uid}
                      </code>
                      <button
                        type="button"
                        onClick={() => onCopyUid?.(authUser.uid)}
                        className="px-2.5 py-1 bg-white border border-slate-300 hover:bg-slate-100 rounded-md text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
