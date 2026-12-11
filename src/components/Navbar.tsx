/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { 
  Building2, 
  ShoppingCart, 
  Users, 
  CreditCard, 
  ClipboardList, 
  Download, 
  Plus, 
  ChevronDown, 
  FileText,
  Mail,
  Sparkles,
  FileSpreadsheet,
  Receipt,
  Bot,
  Truck,
  MapPin,
  UserCheck,
  Mic,
  LogOut,
  ShieldCheck,
  BellRing,
  BellOff,
  ScanLine,
  ScanBarcode,
  Boxes,
  BookOpen,
  Briefcase,
  Wallet
} from 'lucide-react';
import { BranchId, BRANCHES, UserRole, USER_ROLES } from '../types/branchesAndRoles';
import { PWAInstallButton } from './PWAInstallButton';

export type AppNavTab = 
  | 'sales_orders' 
  | 'doc_parser'
  | 'customers' 
  | 'agent_portal'
  | 'checks' 
  | 'inventory'
  | 'accounting'
  | 'settlement' 
  | 'legacy_bot' 
  | 'logistics'
  | 'audit' 
  | 'export';

interface NavbarProps {
  activeTab: AppNavTab;
  setActiveTab: (tab: AppNavTab) => void;
  onOpenScanCustomer: () => void;
  onOpenScanCheck: () => void;
  onOpenManualSalesOrder: () => void;
  onOpenBatchImport?: () => void;
  onOpenBarcodeScanner?: () => void;
  onOpenRecordCollection?: () => void;
  customerCount: number;
  undepositedCheckCount: number;
  salesOrderCount: number;
  inventoryAlertCount?: number;
  openApBillCount?: number;
  pendingSettlementCount?: number;
  pendingRemittanceCount?: number;
  pendingAccessRequestCount?: number;
  queuedBotJobsCount?: number;
  selectedBranch: BranchId;
  onSelectBranch: (branch: BranchId) => void;
  currentRole: UserRole;
  onSelectRole: (role: UserRole) => void;
  isBootstrapAdmin?: boolean;
  userDisplayName?: string;
  userEmail?: string;
  connectedMailboxEmail?: string;
  onOpenTeamAccess?: () => void;
  onSignOut?: () => void;
  onOpenVoiceCopilot?: () => void;
  orderAlertsEnabled?: boolean;
  onOpenOrderAlertSettings?: () => void;
  showLogisticsModule?: boolean;
  showVoiceCopilot?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  onOpenScanCustomer,
  onOpenScanCheck,
  onOpenManualSalesOrder,
  onOpenBatchImport,
  onOpenBarcodeScanner,
  onOpenRecordCollection,
  customerCount,
  undepositedCheckCount,
  salesOrderCount,
  inventoryAlertCount = 0,
  openApBillCount = 0,
  pendingSettlementCount = 0,
  pendingRemittanceCount = 0,
  pendingAccessRequestCount = 0,
  queuedBotJobsCount = 0,
  selectedBranch,
  onSelectBranch,
  currentRole,
  onSelectRole,
  isBootstrapAdmin = false,
  userDisplayName,
  userEmail,
  connectedMailboxEmail,
  onOpenTeamAccess,
  onSignOut,
  onOpenVoiceCopilot,
  orderAlertsEnabled = false,
  onOpenOrderAlertSettings,
  showLogisticsModule = true,
  showVoiceCopilot = true,
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState<boolean>(false);
  const [isBranchMenuOpen, setIsBranchMenuOpen] = useState<boolean>(false);
  const [isRoleMenuOpen, setIsRoleMenuOpen] = useState<boolean>(false);

  const menuRef = useRef<HTMLDivElement>(null);
  const branchRef = useRef<HTMLDivElement>(null);
  const roleRef = useRef<HTMLDivElement>(null);

  const branchInfo = BRANCHES[selectedBranch] || BRANCHES.davao_main;
  const roleInfo = USER_ROLES[currentRole] || USER_ROLES.accountant;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
      if (branchRef.current && !branchRef.current.contains(e.target as Node)) {
        setIsBranchMenuOpen(false);
      }
      if (roleRef.current && !roleRef.current.contains(e.target as Node)) {
        setIsRoleMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header className="sticky top-0 z-40 bg-white border-b border-slate-200 shadow-xs">
      {/* Top Utilities & Separation of Duty Bar */}
      <div className="bg-slate-900 text-slate-300 text-xs px-4 sm:px-6 lg:px-8 py-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-slate-200 font-semibold">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>Prime Choice Marketing Corporation</span>
          </div>
          {userEmail && (
            <>
              <span className="text-slate-600 hidden md:inline">•</span>
              <div className="text-slate-400 hidden md:inline truncate max-w-[260px]">
                {userDisplayName ? `${userDisplayName} (${userEmail})` : userEmail}
              </div>
            </>
          )}
        </div>

        {/* Utilities: PWA Install, Voice Co-Pilot, Team Access, Branch, Role Portal, Sign Out */}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <PWAInstallButton variant="navbar" />

          {showVoiceCopilot && onOpenVoiceCopilot && (
            <button
              type="button"
              onClick={onOpenVoiceCopilot}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-semibold text-[11px] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
              title="Open Gemini Live Voice Operations Co-Pilot"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Voice Co-Pilot</span>
            </button>
          )}

          {onOpenOrderAlertSettings && (
            <button
              type="button"
              onClick={onOpenOrderAlertSettings}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold text-[11px] transition-colors cursor-pointer ${
                orderAlertsEnabled
                  ? 'bg-emerald-700 hover:bg-emerald-600 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700'
              }`}
              title={`Configure push-email alerts for incoming sales orders on ${connectedMailboxEmail || userEmail || 'your connected Google account'}`}
            >
              {orderAlertsEnabled ? (
                <BellRing className="w-3.5 h-3.5 text-emerald-200" />
              ) : (
                <BellOff className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>Order Alerts: {orderAlertsEnabled ? 'ON' : 'OFF'}</span>
            </button>
          )}

          {isBootstrapAdmin && onOpenTeamAccess && (
            <button
              type="button"
              onClick={onOpenTeamAccess}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-[11px] transition-colors cursor-pointer"
              title="Manage authorized staff members, pending registrations, and role permissions"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Team Access</span>
              {pendingAccessRequestCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded bg-amber-400 text-slate-950 font-extrabold text-[10px] tabular-nums">
                  {pendingAccessRequestCount}
                </span>
              )}
            </button>
          )}

          {/* Branch Selector */}
          <div className="relative" ref={branchRef}>
            <button
              type="button"
              onClick={() => setIsBranchMenuOpen((prev) => !prev)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-white font-medium text-[11px] transition-colors cursor-pointer"
              title="Select Operating Branch"
            >
              <MapPin className="w-3.5 h-3.5 text-blue-400" />
              <span>{branchInfo.name}</span>
              <span className="px-1 py-0.2 bg-blue-600 text-white font-bold rounded text-[9px]">
                {branchInfo.code}
              </span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {isBranchMenuOpen && (
              <div className="absolute right-0 top-full mt-1 w-64 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 text-slate-800 text-xs">
                <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Operating Branch Scope
                </div>
                {(Object.keys(BRANCHES) as BranchId[]).map((bId) => {
                  const b = BRANCHES[bId];
                  const isSelected = bId === selectedBranch;
                  return (
                    <button
                      type="button"
                      key={bId}
                      onClick={() => {
                        onSelectBranch(bId);
                        setIsBranchMenuOpen(false);
                      }}
                      className={`w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center justify-between transition-colors cursor-pointer ${
                        isSelected ? 'bg-blue-50/70 font-bold text-blue-700' : 'text-slate-700'
                      }`}
                    >
                      <div>
                        <div>{b.name}</div>
                        <div className="text-[10px] text-slate-400 font-normal">{b.city} • {b.warehouseCode}</div>
                      </div>
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-100 text-slate-600 font-bold">
                        {b.code}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Role Indicator (Admin can switch simulation portals; staff see assigned Firestore role) */}
          <div className="relative" ref={roleRef}>
            {isBootstrapAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() => setIsRoleMenuOpen((prev) => !prev)}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-white font-medium text-[11px] transition-colors cursor-pointer"
                  title="Switch Active Role Scope (Module 7 RBAC)"
                >
                  <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Role: <strong className="text-emerald-300">{roleInfo.label}</strong></span>
                  <ChevronDown className="w-3 h-3 text-slate-400" />
                </button>

                {isRoleMenuOpen && (
                  <div className="absolute right-0 top-full mt-1 w-72 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 text-slate-800 text-xs">
                    <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Admin Role View Switcher
                    </div>
                    {(Object.keys(USER_ROLES) as UserRole[]).map((rId) => {
                      const r = USER_ROLES[rId];
                      const isSelected = rId === currentRole;
                      return (
                        <button
                          type="button"
                          key={rId}
                          onClick={() => {
                            onSelectRole(rId);
                            setIsRoleMenuOpen(false);
                          }}
                          className={`w-full px-3 py-2 text-left hover:bg-slate-50 transition-colors cursor-pointer ${
                            isSelected ? 'bg-blue-50/70 font-bold text-blue-700' : 'text-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span>{r.label}</span>
                            {isSelected && <span className="text-[10px] text-blue-600 font-bold">Active</span>}
                          </div>
                          <div className="text-[10px] text-slate-500 font-normal mt-0.5">{r.shortDesc}</div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-800 text-white font-medium text-[11px]">
                <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Role: <strong className="text-emerald-300">{roleInfo.label}</strong></span>
              </div>
            )}
          </div>

          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-rose-900/70 text-slate-300 hover:text-white text-[11px] font-medium transition-colors cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Navbar */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        {/* Zone 1: Prime Choice Brand */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-700 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-600/20">
            <Building2 className="w-5 h-5" />
          </div>
          <button
            onClick={() => setActiveTab('sales_orders')}
            className="text-left group cursor-pointer"
          >
            <div className="font-display text-base font-extrabold tracking-tight text-slate-900 group-hover:text-blue-600 transition-colors leading-tight">
              PRIME CHOICE
            </div>
            <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase -mt-0.5">
              Marketing Corporation
            </div>
          </button>
        </div>

        {/* Zone 2: Navigation Links */}
        <nav className="hidden lg:flex items-center gap-3.5 text-[13px] font-medium text-slate-600 min-w-0 overflow-x-auto scrollbar-none py-1">
          <button
            onClick={() => setActiveTab('sales_orders')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'sales_orders'
                ? 'text-blue-600 font-semibold border-b-2 border-blue-600'
                : 'hover:text-slate-900'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>Orders</span>
            {salesOrderCount > 0 && (
              <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums ${
                activeTab === 'sales_orders' ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-700'
              }`}>
                {salesOrderCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('doc_parser')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'doc_parser'
                ? 'text-blue-600 font-semibold border-b-2 border-blue-600'
                : 'hover:text-slate-900'
            }`}
          >
            <ScanLine className="w-3.5 h-3.5" />
            <span>Parser</span>
          </button>

          <button
            onClick={() => setActiveTab('customers')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'customers'
                ? 'text-blue-600 font-semibold border-b-2 border-blue-600'
                : 'hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Clients</span>
            {customerCount > 0 && (
              <span className="text-[11px] text-slate-400 tabular-nums">({customerCount})</span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('agent_portal')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'agent_portal'
                ? 'text-blue-600 font-semibold border-b-2 border-blue-600'
                : 'hover:text-slate-900'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            <span>Agents</span>
            {pendingRemittanceCount > 0 && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 tabular-nums">
                {pendingRemittanceCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('checks')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'checks'
                ? 'text-blue-600 font-semibold border-b-2 border-blue-600'
                : 'hover:text-slate-900'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>Checks</span>
            {undepositedCheckCount > 0 && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 tabular-nums">
                {undepositedCheckCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('inventory')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'inventory'
                ? 'text-blue-600 font-semibold border-b-2 border-blue-600'
                : 'hover:text-slate-900'
            }`}
          >
            <Boxes className="w-3.5 h-3.5" />
            <span>Inventory</span>
            {inventoryAlertCount > 0 && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 tabular-nums">
                {inventoryAlertCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('accounting')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'accounting'
                ? 'text-blue-600 font-semibold border-b-2 border-blue-600'
                : 'hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Accounting</span>
            {openApBillCount > 0 && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 tabular-nums">
                {openApBillCount}
              </span>
            )}
          </button>

          {/* Module 5: AR Settlement */}
          <button
            onClick={() => setActiveTab('settlement')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'settlement'
                ? 'text-blue-600 font-semibold border-b-2 border-blue-600'
                : 'hover:text-slate-900'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>AR Match</span>
            {pendingSettlementCount > 0 && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 tabular-nums">
                {pendingSettlementCount}
              </span>
            )}
          </button>

          {/* Module 3: Legacy Bot */}
          <button
            onClick={() => setActiveTab('legacy_bot')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'legacy_bot'
                ? 'text-blue-600 font-semibold border-b-2 border-blue-600'
                : 'hover:text-slate-900'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            <span>Bot</span>
            {queuedBotJobsCount > 0 && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-800 tabular-nums">
                {queuedBotJobsCount}
              </span>
            )}
          </button>

          {/* Module 8: Logistics & Fleet (Admin toggleable) */}
          {showLogisticsModule && (
            <button
              onClick={() => setActiveTab('logistics')}
              className={`whitespace-nowrap shrink-0 transition-colors py-1 flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'logistics'
                  ? 'text-blue-600 font-semibold border-b-2 border-blue-600'
                  : 'hover:text-slate-900'
              }`}
            >
              <Truck className="w-3.5 h-3.5" />
              <span>Logistics</span>
            </button>
          )}

          <button
            onClick={() => setActiveTab('audit')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'audit'
                ? 'text-blue-600 font-semibold border-b-2 border-blue-600'
                : 'hover:text-slate-900'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>Audit</span>
          </button>

          <button
            onClick={() => setActiveTab('export')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'export'
                ? 'text-blue-600 font-semibold border-b-2 border-blue-600'
                : 'hover:text-slate-900'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Backup</span>
          </button>
        </nav>

        {/* Zone 3: Primary Action with Dropdown */}
        <div className="flex items-center gap-2 shrink-0 relative" ref={menuRef}>
          {activeTab === 'sales_orders' ? (
            <div className="inline-flex rounded-lg shadow-sm">
              <button
                onClick={onOpenManualSalesOrder}
                type="button"
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 rounded-l-lg hover:bg-blue-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Encode Sales Order</span>
              </button>
              <button
                onClick={() => setIsMenuOpen((prev) => !prev)}
                type="button"
                className="inline-flex items-center px-2 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-r-lg border-l border-blue-500 transition-colors cursor-pointer"
                title="More intake options"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          ) : activeTab === 'checks' ? (
            <div className="inline-flex rounded-lg shadow-sm">
              <button
                onClick={onOpenScanCheck}
                type="button"
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 rounded-l-lg hover:bg-blue-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <CreditCard className="w-4 h-4" />
                <span>Scan Bank Check</span>
              </button>
              <button
                onClick={() => setIsMenuOpen((prev) => !prev)}
                type="button"
                className="inline-flex items-center px-2 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-r-lg border-l border-blue-500 transition-colors cursor-pointer"
                title="More intake options"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          ) : activeTab === 'agent_portal' && onOpenRecordCollection ? (
            <div className="inline-flex rounded-lg shadow-sm">
              <button
                onClick={onOpenRecordCollection}
                type="button"
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-600 rounded-l-lg hover:bg-emerald-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Wallet className="w-4 h-4" />
                <span>Record Collection</span>
              </button>
              <button
                onClick={() => setIsMenuOpen((prev) => !prev)}
                type="button"
                className="inline-flex items-center px-2 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-r-lg border-l border-emerald-500 transition-colors cursor-pointer"
                title="More intake options"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          ) : activeTab === 'inventory' && onOpenBarcodeScanner ? (
            <div className="inline-flex rounded-lg shadow-sm">
              <button
                onClick={onOpenBarcodeScanner}
                type="button"
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 rounded-l-lg hover:bg-blue-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <ScanBarcode className="w-4 h-4" />
                <span>Scan Barcode</span>
              </button>
              <button
                onClick={() => setIsMenuOpen((prev) => !prev)}
                type="button"
                className="inline-flex items-center px-2 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-r-lg border-l border-blue-500 transition-colors cursor-pointer"
                title="More intake options"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="inline-flex rounded-lg shadow-sm">
              <button
                onClick={onOpenScanCustomer}
                type="button"
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 rounded-l-lg hover:bg-blue-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Scan Client Doc</span>
              </button>
              <button
                onClick={() => setIsMenuOpen((prev) => !prev)}
                type="button"
                className="inline-flex items-center px-2 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-r-lg border-l border-blue-500 transition-colors cursor-pointer"
                title="More intake options"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Quick Menu Dropdown */}
          {isMenuOpen && (
            <div className="absolute right-0 top-full mt-2 w-72 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 animate-fadeIn">
              <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                Prime Choice Intake Modules
              </div>
              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  setActiveTab('doc_parser');
                }}
                type="button"
                className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors font-medium cursor-pointer"
              >
                <div className="w-7 h-7 rounded bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <ScanLine className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-slate-900 font-semibold">Document Parsing Engine</div>
                  <div className="text-[11px] text-slate-500">Multi-format POs &amp; Philippine bank checks</div>
                </div>
              </button>

              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  onOpenManualSalesOrder();
                }}
                type="button"
                className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors font-medium cursor-pointer"
              >
                <div className="w-7 h-7 rounded bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <ShoppingCart className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-slate-900 font-semibold">Encode Client Sales Order</div>
                  <div className="text-[11px] text-slate-500">Capture from email or enter items manually</div>
                </div>
              </button>

              {onOpenBatchImport && (
                <button
                  onClick={() => {
                    setIsMenuOpen(false);
                    onOpenBatchImport();
                  }}
                  type="button"
                  className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors font-medium border-t border-slate-100 cursor-pointer"
                >
                  <div className="w-7 h-7 rounded bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-slate-900 font-semibold">Batch Import Orders (CSV)</div>
                    <div className="text-[11px] text-slate-500">Bulk ingest POs with client &amp; item validation</div>
                  </div>
                </button>
              )}

              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  onOpenScanCheck();
                }}
                type="button"
                className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors font-medium border-t border-slate-100 cursor-pointer"
              >
                <div className="w-7 h-7 rounded bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-slate-900 font-semibold">Scan Bank Check</div>
                  <div className="text-[11px] text-slate-500">Metrobank, BDO, BPI check clearing</div>
                </div>
              </button>

              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  onOpenScanCustomer();
                }}
                type="button"
                className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors font-medium border-t border-slate-100 cursor-pointer"
              >
                <div className="w-7 h-7 rounded bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-slate-900 font-semibold">Scan Client Document</div>
                  <div className="text-[11px] text-slate-500">Customer application, TIN, BIR 2303, DTI</div>
                </div>
              </button>

              {onOpenBarcodeScanner && (
                <button
                  onClick={() => {
                    setIsMenuOpen(false);
                    onOpenBarcodeScanner();
                  }}
                  type="button"
                  className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors font-medium border-t border-slate-100 cursor-pointer"
                >
                  <div className="w-7 h-7 rounded bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                    <ScanBarcode className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-slate-900 font-semibold">Scan Inventory Barcode</div>
                    <div className="text-[11px] text-slate-500">Camera SKU / EAN lookup &amp; instant stockcard</div>
                  </div>
                </button>
              )}

              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  setActiveTab('agent_portal');
                }}
                type="button"
                className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors font-medium border-t border-slate-100 cursor-pointer"
              >
                <div className="w-7 h-7 rounded bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <Briefcase className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-slate-900 font-semibold">Sales Agent &amp; Collections Portal</div>
                  <div className="text-[11px] text-slate-500">Customer assignments, AR aging &amp; cash remittances</div>
                </div>
              </button>

              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  setActiveTab('inventory');
                }}
                type="button"
                className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors font-medium border-t border-slate-100 cursor-pointer"
              >
                <div className="w-7 h-7 rounded bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                  <Boxes className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-slate-900 font-semibold">Inventory IN / OUT &amp; Slips</div>
                  <div className="text-[11px] text-slate-500">8 movement types, Moving Avg &amp; A4/A5 printing</div>
                </div>
              </button>

              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  setActiveTab('accounting');
                }}
                type="button"
                className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors font-medium border-t border-slate-100 cursor-pointer"
              >
                <div className="w-7 h-7 rounded bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                  <BookOpen className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-slate-900 font-semibold">Accounting, AR, AP &amp; BIR Reports</div>
                  <div className="text-[11px] text-slate-500">Double-entry GL, P&amp;L, Balance Sheet &amp; locks</div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Navigation Sub-bar */}
      <div className="flex lg:hidden border-t border-slate-200/80 bg-slate-50/90 overflow-x-auto px-4 py-2 gap-2 text-xs font-medium scrollbar-none">
        <button
          onClick={() => setActiveTab('sales_orders')}
          type="button"
          className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors shrink-0 flex items-center gap-1.5 ${
            activeTab === 'sales_orders'
              ? 'bg-blue-600 text-white font-semibold shadow-xs'
              : 'text-slate-600 hover:text-slate-900 bg-white/80 border border-slate-200/60'
          }`}
        >
          <ShoppingCart className="w-3.5 h-3.5" />
          <span>Sales Orders</span>
          {salesOrderCount > 0 && (
            <span className={`px-1 rounded text-[10px] font-bold ${
              activeTab === 'sales_orders' ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'
            }`}>
              {salesOrderCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('doc_parser')}
          type="button"
          className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors shrink-0 flex items-center gap-1.5 ${
            activeTab === 'doc_parser'
              ? 'bg-blue-600 text-white font-semibold shadow-xs'
              : 'text-slate-600 hover:text-slate-900 bg-white/80 border border-slate-200/60'
          }`}
        >
          <ScanLine className="w-3.5 h-3.5" />
          <span>Doc Parser</span>
        </button>

        <button
          onClick={() => setActiveTab('customers')}
          type="button"
          className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors shrink-0 flex items-center gap-1.5 ${
            activeTab === 'customers'
              ? 'bg-blue-600 text-white font-semibold shadow-xs'
              : 'text-slate-600 hover:text-slate-900 bg-white/80 border border-slate-200/60'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Clients</span>
        </button>

        <button
          onClick={() => setActiveTab('agent_portal')}
          type="button"
          className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors shrink-0 flex items-center gap-1.5 ${
            activeTab === 'agent_portal'
              ? 'bg-blue-600 text-white font-semibold shadow-xs'
              : 'text-slate-600 hover:text-slate-900 bg-white/80 border border-slate-200/60'
          }`}
        >
          <Briefcase className="w-3.5 h-3.5" />
          <span>Agents</span>
          {pendingRemittanceCount > 0 && (
            <span className={`px-1 rounded text-[10px] font-bold ${
              activeTab === 'agent_portal' ? 'bg-blue-700 text-white' : 'bg-amber-100 text-amber-800'
            }`}>
              {pendingRemittanceCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('checks')}
          type="button"
          className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors shrink-0 flex items-center gap-1.5 ${
            activeTab === 'checks'
              ? 'bg-blue-600 text-white font-semibold shadow-xs'
              : 'text-slate-600 hover:text-slate-900 bg-white/80 border border-slate-200/60'
          }`}
        >
          <CreditCard className="w-3.5 h-3.5" />
          <span>Checks ({undepositedCheckCount})</span>
        </button>

        <button
          onClick={() => setActiveTab('inventory')}
          type="button"
          className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors shrink-0 flex items-center gap-1.5 ${
            activeTab === 'inventory'
              ? 'bg-blue-600 text-white font-semibold shadow-xs'
              : 'text-slate-600 hover:text-slate-900 bg-white/80 border border-slate-200/60'
          }`}
        >
          <Boxes className="w-3.5 h-3.5" />
          <span>Inventory</span>
          {inventoryAlertCount > 0 && (
            <span className={`px-1 rounded text-[10px] font-bold ${
              activeTab === 'inventory' ? 'bg-blue-700 text-white' : 'bg-amber-100 text-amber-800'
            }`}>
              {inventoryAlertCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('accounting')}
          type="button"
          className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors shrink-0 flex items-center gap-1.5 ${
            activeTab === 'accounting'
              ? 'bg-blue-600 text-white font-semibold shadow-xs'
              : 'text-slate-600 hover:text-slate-900 bg-white/80 border border-slate-200/60'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Accounting</span>
          {openApBillCount > 0 && (
            <span className={`px-1 rounded text-[10px] font-bold ${
              activeTab === 'accounting' ? 'bg-blue-700 text-white' : 'bg-blue-100 text-blue-800'
            }`}>
              {openApBillCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('settlement')}
          type="button"
          className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors shrink-0 flex items-center gap-1.5 ${
            activeTab === 'settlement'
              ? 'bg-blue-600 text-white font-semibold shadow-xs'
              : 'text-slate-600 hover:text-slate-900 bg-white/80 border border-slate-200/60'
          }`}
        >
          <Receipt className="w-3.5 h-3.5" />
          <span>AR Settlement</span>
        </button>

        <button
          onClick={() => setActiveTab('legacy_bot')}
          type="button"
          className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors shrink-0 flex items-center gap-1.5 ${
            activeTab === 'legacy_bot'
              ? 'bg-blue-600 text-white font-semibold shadow-xs'
              : 'text-slate-600 hover:text-slate-900 bg-white/80 border border-slate-200/60'
          }`}
        >
          <Bot className="w-3.5 h-3.5" />
          <span>Legacy Bot</span>
        </button>

        {showLogisticsModule && (
          <button
            onClick={() => setActiveTab('logistics')}
            type="button"
            className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors shrink-0 flex items-center gap-1.5 ${
              activeTab === 'logistics'
                ? 'bg-blue-600 text-white font-semibold shadow-xs'
                : 'text-slate-600 hover:text-slate-900 bg-white/80 border border-slate-200/60'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            <span>Logistics</span>
          </button>
        )}

        <button
          onClick={() => setActiveTab('audit')}
          type="button"
          className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors shrink-0 ${
            activeTab === 'audit'
              ? 'bg-blue-600 text-white font-semibold shadow-xs'
              : 'text-slate-600 hover:text-slate-900 bg-white/80 border border-slate-200/60'
          }`}
        >
          Audit
        </button>

        <button
          onClick={() => setActiveTab('export')}
          type="button"
          className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors shrink-0 ${
            activeTab === 'export'
              ? 'bg-blue-600 text-white font-semibold shadow-xs'
              : 'text-slate-600 hover:text-slate-900 bg-white/80 border border-slate-200/60'
          }`}
        >
          Export
        </button>
      </div>
    </header>
  );
};
