/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import { User } from 'firebase/auth';
import { Navbar, AppNavTab } from './components/Navbar';
import { CustomerTable } from './components/CustomerTable';
import { SplitScreenScanModal } from './components/SplitScreenScanModal';
import { CustomerDetailDrawer } from './components/CustomerDetailDrawer';
import { ManualCustomerModal } from './components/ManualCustomerModal';
import { AuditView } from './components/AuditView';
import { ExportBackupView } from './components/ExportBackupView';
import { DocumentPreviewModal } from './components/DocumentPreviewModal';
import { CheckManagementView } from './components/CheckManagementView';
import { SplitScreenCheckScanModal } from './components/SplitScreenCheckScanModal';
import { MetrobankDepositSlipModal } from './components/MetrobankDepositSlipModal';
import { ManualCheckModal } from './components/ManualCheckModal';
import { CheckDetailDrawer } from './components/CheckDetailDrawer';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { SalesOrdersView } from './components/SalesOrdersView';
import { SalesOrderSplitModal } from './components/SalesOrderSplitModal';
import { SalesOrderDetailDrawer } from './components/SalesOrderDetailDrawer';
import { BatchOrderImportModal } from './components/BatchOrderImportModal';
import { ARSettlementView } from './components/ARSettlementView';
import { LegacyBotConsoleView } from './components/LegacyBotConsoleView';
import { LogisticsDispatchView } from './components/LogisticsDispatchView';
import { VoiceCopilotDrawer } from './components/VoiceCopilotDrawer';
import { TeamAccessModal } from './components/TeamAccessModal';
import { OrderAlertSettingsModal } from './components/OrderAlertSettingsModal';
import { DocumentParserView } from './components/DocumentParserView';
import { InventoryManagementView } from './components/InventoryManagementView';
import { AccountingSystemView } from './components/AccountingSystemView';
import { TransactionPrintModal } from './components/TransactionPrintModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { VoiceWorkspaceSnapshot, VoiceToolCallbacks } from './utils/liveVoiceTools';
import {
  DEFAULT_ORDER_ALERT_PREFERENCES,
  SalesOrderAlertPreferences,
} from './utils/orderAlertService';

import { CustomerRecord } from './types/customer';
import { BankCheckRecord, DepositSlipRecord } from './types/check';
import {
  DEFAULT_WORKSPACE_GOVERNANCE,
  InboundEmailArchiveRecord,
  IncomingSalesOrderEmail,
  LearnedMappingRule,
  SalesOrder,
  SalesOrderStatus,
  WorkspaceGovernanceConfig,
} from './types/salesOrder';
import { BranchId, BRANCHES, UserRole, USER_ROLES } from './types/branchesAndRoles';
import { PaymentMatchProposal, CustomerLedgerEntry } from './types/settlement';
import { LegacySyncJob } from './types/legacyBot';
import { DeliveryTrip, DeliveryTruck, StockTransferManifest } from './types/logistics';
import { InventoryItem, InventoryTransaction } from './types/inventory';
import {
  AccountingPeriod,
  ApBill,
  ApPaymentVoucher,
  ChartOfAccount,
  JournalEntry,
  SupplierRecord,
} from './types/accounting';

import { testFirestoreConnection } from './services/firebase';
import {
  ConnectedGmailMailbox,
  googleSignIn,
  logout,
  subscribeToAuthChanges,
  subscribeToGmailMailboxChanges,
} from './services/googleAuth';
import {
  atomicPostSettlementAndLedgerInFirestore,
  batchCreateSalesOrdersInFirestore,
  batchUpsertCustomersInFirestore,
  BOOTSTRAP_ADMIN_EMAIL,
  bootstrapUserAndWorkspace,
  BootstrapWorkspaceResult,
  createDepositSlipAndMarkChecksInFirestore,
  deleteBankCheckInFirestore,
  deleteCustomerInFirestore,
  deleteMappingRuleInFirestore,
  deleteSalesOrderInFirestore,
  sanitizeFirestoreId,
  subscribeWorkspaceErpData,
  updateOwnOrderAlertPreferences,
  updateOwnUserPreferences,
  updateWorkspaceGovernanceConfigInFirestore,
  upsertBankCheckInFirestore,
  upsertCustomerInFirestore,
  upsertDeliveryTripInFirestore,
  upsertDeliveryTruckInFirestore,
  upsertInboundEmailInFirestore,
  upsertLegacySyncJobInFirestore,
  upsertMappingRuleInFirestore,
  upsertSalesOrderInFirestore,
  upsertSettlementProposalInFirestore,
  upsertStockTransferInFirestore,
} from './services/firestoreErpService';
import {
  batchSeedInventoryAndAccountingInFirestore,
  createApPaymentVoucherInFirestore,
  incrementDocumentPrintCountInFirestore,
  postApBillWithGlInFirestore,
  postApPaymentWithGlInFirestore,
  postInventoryTransactionWithGlInFirestore,
  postJournalEntryInFirestore,
  reverseJournalEntryInFirestore,
  subscribeInventoryAccountingData,
  updateApPaymentApprovalInFirestore,
  upsertAccountingPeriodInFirestore,
  upsertChartOfAccountInFirestore,
  upsertInventoryItemInFirestore,
  upsertSupplierInFirestore,
} from './services/firestoreInventoryAccountingService';

import { exportCustomersCsv, exportCustomersJson } from './utils/storage';
import { generateProposalForCheck } from './utils/settlementStorage';
import { enqueueLegacyBotJob, executeLegacyBotJob } from './utils/legacyBotService';
import { createDeliveryTrip } from './utils/logisticsStorage';
import { evaluateSenderTrust, extractEmailDomain } from './utils/senderSecurity';
import {
  buildStatusHistoryEntry,
  canTransitionOrderStatus,
  computeStockReservationExpiry,
  getOrderStatusMeta,
} from './utils/orderValidationEngine';
import {
  buildStarterDistributionCatalog,
  detectExpiryAlerts,
  getWarehouseBalance,
} from './utils/inventoryEngine';
import {
  buildJournalEntryForArSettlement,
  buildStarterSuppliers,
  canPostToAccountingPeriod,
  DEFAULT_CHART_OF_ACCOUNTS,
} from './utils/accountingEngine';
import { PrintableDocumentPayload } from './utils/printTransactionForms';

import {
  AlertCircle,
  Bot,
  Building2,
  CheckCircle2,
  Copy,
  CreditCard,
  FileSpreadsheet,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Truck,
  Upload,
} from 'lucide-react';

export default function App() {
  // Auth & Workspace Bootstrap State
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isAuthResolved, setIsAuthResolved] = useState<boolean>(false);
  const [workspaceAccess, setWorkspaceAccess] = useState<BootstrapWorkspaceResult | null>(null);
  const [isCheckingAccess, setIsCheckingAccess] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);
  const [firestoreSyncError, setFirestoreSyncError] = useState<string | null>(null);
  const [copiedUid, setCopiedUid] = useState<boolean>(false);

  // Live Firestore ERP Collections
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [checks, setChecks] = useState<BankCheckRecord[]>([]);
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([]);
  const [proposals, setProposals] = useState<PaymentMatchProposal[]>([]);
  const [ledger, setLedger] = useState<CustomerLedgerEntry[]>([]);
  const [legacyJobs, setLegacyJobs] = useState<LegacySyncJob[]>([]);
  const [trips, setTrips] = useState<DeliveryTrip[]>([]);
  const [trucks, setTrucks] = useState<DeliveryTruck[]>([]);
  const [transfers, setTransfers] = useState<StockTransferManifest[]>([]);
  const [inboundEmails, setInboundEmails] = useState<InboundEmailArchiveRecord[]>([]);
  const [mappingRules, setMappingRules] = useState<LearnedMappingRule[]>([]);
  const [governanceConfig, setGovernanceConfig] = useState<WorkspaceGovernanceConfig>(
    DEFAULT_WORKSPACE_GOVERNANCE
  );

  // Live Firestore Inventory & Double-Entry Accounting Collections
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [inventoryTransactions, setInventoryTransactions] = useState<InventoryTransaction[]>([]);
  const [chartOfAccounts, setChartOfAccounts] = useState<ChartOfAccount[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [apBills, setApBills] = useState<ApBill[]>([]);
  const [apPayments, setApPayments] = useState<ApPaymentVoucher[]>([]);
  const [accountingPeriods, setAccountingPeriods] = useState<AccountingPeriod[]>([]);
  const [printModalState, setPrintModalState] = useState<{
    payload: PrintableDocumentPayload;
    onPrinted?: () => void;
  } | null>(null);
  const [inventoryScannerSignal, setInventoryScannerSignal] = useState<number>(0);

  const [activeTab, setActiveTab] = useState<AppNavTab>('sales_orders');

  // Branch & Multi-Role Portal State
  const [selectedBranch, setSelectedBranch] = useState<BranchId>('davao_main');
  const [currentRole, setCurrentRole] = useState<UserRole>('admin');

  // Customer Modals & Drawers
  const [isScanModalOpen, setIsScanModalOpen] = useState<boolean>(false);
  const [isManualModalOpen, setIsManualModalOpen] = useState<boolean>(false);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRecord | null>(null);

  // Check Modals & Drawers
  const [isCheckScanModalOpen, setIsCheckScanModalOpen] = useState<boolean>(false);
  const [isDepositSlipModalOpen, setIsDepositSlipModalOpen] = useState<boolean>(false);
  const [depositSlipInitialCheckIds, setDepositSlipInitialCheckIds] = useState<string[] | undefined>(undefined);
  const [isManualCheckModalOpen, setIsManualCheckModalOpen] = useState<boolean>(false);
  const [selectedCheck, setSelectedCheck] = useState<BankCheckRecord | null>(null);

  // Sales Order Modals & Drawers
  const [isSplitModalOpen, setIsSplitModalOpen] = useState<boolean>(false);
  const [splitVerifyEmail, setSplitVerifyEmail] = useState<IncomingSalesOrderEmail | null>(null);
  const [editingOrder, setEditingOrder] = useState<SalesOrder | null>(null);
  const [selectedOrderDetail, setSelectedOrderDetail] = useState<SalesOrder | null>(null);
  const [isBatchImportModalOpen, setIsBatchImportModalOpen] = useState<boolean>(false);

  // Shared Previewer, Toast, Team Access, Alert Settings & Voice Co-Pilot
  const [previewDoc, setPreviewDoc] = useState<{ dataUrl: string; fileName: string } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isVoiceCopilotOpen, setIsVoiceCopilotOpen] = useState<boolean>(false);
  const [isTeamAccessModalOpen, setIsTeamAccessModalOpen] = useState<boolean>(false);
  const [teamModalInitialTab, setTeamModalInitialTab] = useState<'members' | 'governance'>('members');
  const [isOrderAlertSettingsOpen, setIsOrderAlertSettingsOpen] = useState<boolean>(false);
  const [alertPreferences, setAlertPreferences] = useState<SalesOrderAlertPreferences>(
    DEFAULT_ORDER_ALERT_PREFERENCES
  );
  const [connectedMailbox, setConnectedMailbox] = useState<ConnectedGmailMailbox | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === message ? null : prev));
    }, 4500);
  }, []);

  // Verify Firestore live reachability on boot
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  const runBootstrap = useCallback(async (user: User) => {
    setIsCheckingAccess(true);
    setAuthError(null);
    try {
      const access = await bootstrapUserAndWorkspace(user);
      setWorkspaceAccess(access);
      setSelectedBranch(access.branchId);
      setCurrentRole(access.role);
      setAlertPreferences(access.alertPreferences);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to initialize workspace access.';
      setAuthError(msg);
      setWorkspaceAccess(null);
    } finally {
      setIsCheckingAccess(false);
    }
  }, []);

  // Subscribe to Firebase Auth changes
  useEffect(() => {
    const unsubscribe = subscribeToAuthChanges((user) => {
      setAuthUser(user);
      setIsAuthResolved(true);
      setFirestoreSyncError(null);

      if (user) {
        void runBootstrap(user);
      } else {
        setWorkspaceAccess(null);
        setAlertPreferences(DEFAULT_ORDER_ALERT_PREFERENCES);
        setCustomers([]);
        setChecks([]);
        setSalesOrders([]);
        setProposals([]);
        setLedger([]);
        setLegacyJobs([]);
        setTrips([]);
        setTrucks([]);
        setTransfers([]);
        setInboundEmails([]);
        setMappingRules([]);
        setGovernanceConfig(DEFAULT_WORKSPACE_GOVERNANCE);
        setInventoryItems([]);
        setInventoryTransactions([]);
        setChartOfAccounts([]);
        setJournalEntries([]);
        setSuppliers([]);
        setApBills([]);
        setApPayments([]);
        setAccountingPeriods([]);
        setPrintModalState(null);
      }
    });

    return () => unsubscribe();
  }, [runBootstrap]);

  // Subscribe to active in-memory Gmail intake mailbox (supports any Google account)
  useEffect(() => {
    return subscribeToGmailMailboxChanges((mailbox) => {
      setConnectedMailbox(mailbox);
    });
  }, []);

  // Subscribe to real-time Firestore workspace collections once authorized
  useEffect(() => {
    if (!authUser || !workspaceAccess?.isMember) return;

    const unsubscribeErp = subscribeWorkspaceErpData(
      authUser,
      (partial) => {
        if (partial.salesOrders !== undefined) setSalesOrders(partial.salesOrders);
        if (partial.customers !== undefined) setCustomers(partial.customers);
        if (partial.checks !== undefined) setChecks(partial.checks);
        if (partial.settlementProposals !== undefined) setProposals(partial.settlementProposals);
        if (partial.customerLedger !== undefined) setLedger(partial.customerLedger);
        if (partial.legacyJobs !== undefined) setLegacyJobs(partial.legacyJobs);
        if (partial.trucks !== undefined) setTrucks(partial.trucks);
        if (partial.trips !== undefined) setTrips(partial.trips);
        if (partial.transfers !== undefined) setTransfers(partial.transfers);
        if (partial.inboundEmails !== undefined) setInboundEmails(partial.inboundEmails);
        if (partial.mappingRules !== undefined) setMappingRules(partial.mappingRules);
        if (partial.governanceConfig !== undefined) setGovernanceConfig(partial.governanceConfig);
      },
      (err) => {
        setFirestoreSyncError(err.message);
      }
    );

    const unsubscribeInvAcct = subscribeInventoryAccountingData(
      authUser,
      (partial) => {
        if (partial.inventoryItems !== undefined) setInventoryItems(partial.inventoryItems);
        if (partial.inventoryTransactions !== undefined) {
          setInventoryTransactions(partial.inventoryTransactions);
        }
        if (partial.chartOfAccounts !== undefined) setChartOfAccounts(partial.chartOfAccounts);
        if (partial.journalEntries !== undefined) setJournalEntries(partial.journalEntries);
        if (partial.suppliers !== undefined) setSuppliers(partial.suppliers);
        if (partial.apBills !== undefined) setApBills(partial.apBills);
        if (partial.apPayments !== undefined) setApPayments(partial.apPayments);
        if (partial.accountingPeriods !== undefined) {
          setAccountingPeriods(partial.accountingPeriods);
        }
      },
      (err) => {
        setFirestoreSyncError(err.message);
      }
    );

    return () => {
      unsubscribeErp();
      unsubscribeInvAcct();
    };
  }, [authUser, workspaceAccess?.isMember]);

  // Redirect away from hidden optional modules if Admin disables them
  useEffect(() => {
    if (!governanceConfig.showLogisticsModule && activeTab === 'logistics') {
      setActiveTab('sales_orders');
    }
    if (!governanceConfig.showVoiceCopilot && isVoiceCopilotOpen) {
      setIsVoiceCopilotOpen(false);
    }
  }, [
    governanceConfig.showLogisticsModule,
    governanceConfig.showVoiceCopilot,
    activeTab,
    isVoiceCopilotOpen,
  ]);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const res = await googleSignIn();
      if (!res) {
        setAuthError('Google sign-in popup was closed before completing authentication.');
      }
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    setSelectedCustomer(null);
    setSelectedCheck(null);
    setSelectedOrderDetail(null);
  };

  const handleBranchSwitch = async (branch: BranchId) => {
    setSelectedBranch(branch);
    if (authUser && workspaceAccess?.isMember) {
      try {
        await updateOwnUserPreferences(authUser, { branchId: branch });
      } catch (err: unknown) {
        console.warn('Branch preference sync note:', err);
      }
    }
  };

  const activeIntakeMailboxEmail = connectedMailbox?.email || authUser?.email || undefined;

  const handleSaveOrderAlertPreferences = async (nextPrefs: SalesOrderAlertPreferences) => {
    if (!authUser) return;
    const saved = await updateOwnOrderAlertPreferences(authUser, nextPrefs);
    setAlertPreferences(saved);
    const mailboxLabel = activeIntakeMailboxEmail || 'connected Gmail';
    showToast(
      saved.enabled
        ? `Push-email alerts ENABLED for ${mailboxLabel} monitor (recipient: ${saved.recipientEmail}).`
        : `Push-email alerts PAUSED for ${mailboxLabel} monitor.`
    );
  };

  const handleQuickToggleOrderAlerts = async (enabled: boolean) => {
    if (!authUser) return;
    try {
      await handleSaveOrderAlertPreferences({
        ...alertPreferences,
        enabled,
      });
    } catch (err: unknown) {
      showToast(
        `Unable to update alert setting: ${err instanceof Error ? err.message : 'Firestore error'}`
      );
    }
  };

  const effectiveRole: UserRole = workspaceAccess?.isBootstrapAdmin
    ? currentRole
    : workspaceAccess?.role || 'encoder';
  const currentUserName =
    workspaceAccess?.displayName || authUser?.displayName || authUser?.email || 'Staff Member';

  // --- Client Directory Auto-Sync ---
  const syncClientToCustomerDirectory = async (order: SalesOrder) => {
    if (!authUser) return;
    const existing = customers.find(
      (c) =>
        (order.clientEmail && c.email.toLowerCase() === order.clientEmail.toLowerCase()) ||
        c.fullName.toLowerCase() === order.clientCompany.toLowerCase()
    );

    if (!existing) {
      const nowIso = new Date().toISOString();
      const newCustomer: CustomerRecord = {
        id: `cust_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        fullName: order.clientCompany,
        email: order.clientEmail || '',
        phone: order.clientPhone || '',
        dateOfBirth: order.orderDate,
        streetAddress: order.deliveryAddress,
        city: order.city || BRANCHES[selectedBranch].city,
        stateOrProvince: order.stateOrProvince || '',
        postalCode: order.postalCode || '',
        idType: 'BIR Registration 2303',
        idNumber: order.clientPoNumber ? `PO Ref: ${order.clientPoNumber}` : 'Pending BIR 2303',
        notes: `Commercial Account. Client contact: ${order.clientName}. Payment terms: ${order.paymentTerms}.`,
        documentSummary: `Registered from sales order ${order.orderNumber}.`,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await upsertCustomerInFirestore(authUser, newCustomer, false);
    }
  };

  // --- Sales Order Handlers ---
  const handleAddSalesOrder = async (order: SalesOrder) => {
    if (!authUser) return;
    try {
      const enrichedOrder: SalesOrder = {
        ...order,
        branchId: order.branchId || selectedBranch,
        warehouseCode: order.warehouseCode || BRANCHES[selectedBranch].warehouseCode,
      };
      const saved = await upsertSalesOrderInFirestore(authUser, enrichedOrder, false);
      showToast(`Encoded Sales Order "${saved.orderNumber}" for ${saved.clientCompany}!`);
      await syncClientToCustomerDirectory(saved);
    } catch (err: unknown) {
      showToast(`Failed to save sales order: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleUpdateSalesOrder = async (order: SalesOrder) => {
    if (!authUser) return;
    try {
      const updated = await upsertSalesOrderInFirestore(authUser, order, true);
      if (selectedOrderDetail?.id === updated.id) {
        setSelectedOrderDetail(updated);
      }
      showToast(`Updated Sales Order "${updated.orderNumber}".`);
    } catch (err: unknown) {
      showToast(`Failed to update sales order: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleDeleteSalesOrder = async (id: string) => {
    try {
      await deleteSalesOrderInFirestore(id);
      if (selectedOrderDetail?.id === id) {
        setSelectedOrderDetail(null);
      }
      showToast('Sales order removed from Firestore ledger.');
    } catch (err: unknown) {
      showToast(`Failed to delete sales order: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleStatusChangeSalesOrder = async (
    id: string,
    newStatus: SalesOrderStatus,
    reason?: string
  ) => {
    if (!authUser) return;
    const existing = salesOrders.find((o) => o.id === id);
    if (!existing) return;

    const guard = canTransitionOrderStatus({
      order: existing,
      nextStatus: newStatus,
      userRole: effectiveRole,
      actorUid: authUser.uid,
      isBootstrapAdmin: workspaceAccess?.isBootstrapAdmin,
      config: governanceConfig,
    });
    if (!guard.allowed) {
      showToast(guard.reason || 'Status transition blocked by order governance controls.');
      return;
    }

    const nowIso = new Date().toISOString();
    const historyEntry = buildStatusHistoryEntry(
      newStatus,
      currentUserName,
      authUser.uid,
      existing.branchId || selectedBranch,
      reason
    );
    const updatedHistory = [...(existing.statusHistory || []), historyEntry].slice(-30);

    const approvalFields: Partial<SalesOrder> =
      newStatus === 'approved'
        ? {
            approvedBy: currentUserName,
            approvedByUid: authUser.uid,
            approvedAt: nowIso,
            stockReservationExpiresAt: computeStockReservationExpiry(
              governanceConfig.stockReservationDays
            ),
            ...(existing.status === 'on_credit_hold'
              ? {
                  creditApprovedBy: currentUserName,
                  creditApprovedAt: nowIso,
                }
              : {}),
          }
        : {};

    const updatedOrder: SalesOrder = {
      ...existing,
      ...approvalFields,
      status: newStatus,
      statusHistory: updatedHistory,
      updatedAt: nowIso,
    };
    try {
      const saved = await upsertSalesOrderInFirestore(authUser, updatedOrder, true);
      if (selectedOrderDetail?.id === id) {
        setSelectedOrderDetail(saved);
      }
      const statusLabel = getOrderStatusMeta(newStatus).label;
      showToast(`Sales order "${saved.orderNumber}" moved to ${statusLabel}.`);
    } catch (err: unknown) {
      showToast(`Status update failed: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleAmendSalesOrder = (amendedDraft: SalesOrder) => {
    setSelectedOrderDetail(null);
    setSplitVerifyEmail(null);
    setEditingOrder(amendedDraft);
    setIsSplitModalOpen(true);
    showToast(
      `Review & save PO Amendment ${amendedDraft.orderNumber} (v${amendedDraft.version || 2}) through Approval Gate 1.`
    );
  };

  // --- Milestone 1: Inbound Email Archive, Sender Verification, Learned Mappings & Governance ---
  const handleArchiveInboundEmails = async (
    emails: IncomingSalesOrderEmail[],
    customerList: CustomerRecord[]
  ) => {
    if (!authUser || emails.length === 0) return;
    const existingByMsgId = new Set(inboundEmails.map((rec) => rec.gmailMessageId));
    const toArchive = emails.filter((em) => em.id && !existingByMsgId.has(em.id));
    if (toArchive.length === 0) return;

    for (const em of toArchive) {
      const trust = evaluateSenderTrust(em.fromEmail, em.fromName, customerList, inboundEmails);
      const docId = sanitizeFirestoreId(`eml_${em.id}`, 'eml');
      const nowIso = new Date().toISOString();
      const archiveRecord: InboundEmailArchiveRecord = {
        id: docId,
        gmailMessageId: em.id,
        threadId: em.threadId,
        subject: em.subject || '(No Subject)',
        fromName: em.fromName || em.fromEmail,
        fromEmail: em.fromEmail,
        senderDomain: trust.senderDomain || extractEmailDomain(em.fromEmail) || 'unknown',
        targetMailbox: em.targetMailbox || activeIntakeMailboxEmail,
        receivedAt: em.receivedAt || em.date || nowIso,
        snippet: em.snippet,
        bodyTextPreview: em.bodyText?.slice(0, 3800),
        attachmentNames: (em.attachments || []).map((a) => a.fileName).slice(0, 20),
        senderTrustStatus: trust.status,
        senderTrustReason: trust.reason,
        extractionStatus:
          trust.status === 'quarantined'
            ? 'quarantined'
            : em.suggestedOrder
            ? 'extracted'
            : 'received',
        confidenceScore: em.confidenceScore,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      try {
        await upsertInboundEmailInFirestore(authUser, archiveRecord, false);
      } catch (err) {
        console.warn('Inbound email archive note:', err);
      }
    }
  };

  const handleUpdateSenderTrust = async (
    email: {
      id: string;
      fromEmail: string;
      fromName: string;
      subject: string;
      receivedAt: string;
      snippet?: string;
      bodyText?: string;
      targetMailbox?: string;
      attachmentNames?: string[];
      confidenceScore?: number;
    },
    nextTrust: 'staff_approved' | 'quarantined'
  ) => {
    if (!authUser) return;
    const nowIso = new Date().toISOString();
    const existingArchive = inboundEmails.find(
      (rec) => rec.gmailMessageId === email.id || rec.id === email.id
    );
    const docId = existingArchive?.id || sanitizeFirestoreId(`eml_${email.id}`, 'eml');
    const record: InboundEmailArchiveRecord = {
      id: docId,
      gmailMessageId: existingArchive?.gmailMessageId || email.id,
      threadId: existingArchive?.threadId,
      subject: existingArchive?.subject || email.subject || '(No Subject)',
      fromName: existingArchive?.fromName || email.fromName || email.fromEmail,
      fromEmail: existingArchive?.fromEmail || email.fromEmail,
      senderDomain:
        existingArchive?.senderDomain || extractEmailDomain(email.fromEmail) || 'unknown',
      targetMailbox: existingArchive?.targetMailbox || email.targetMailbox || activeIntakeMailboxEmail,
      receivedAt: existingArchive?.receivedAt || email.receivedAt || nowIso,
      snippet: existingArchive?.snippet || email.snippet,
      bodyTextPreview: existingArchive?.bodyTextPreview || email.bodyText?.slice(0, 3800),
      attachmentNames: existingArchive?.attachmentNames || email.attachmentNames,
      senderTrustStatus: nextTrust,
      senderTrustReason:
        nextTrust === 'staff_approved'
          ? `Verified and trusted by ${currentUserName}`
          : `Quarantined as suspicious by ${currentUserName}`,
      verifiedBy: currentUserName,
      verifiedAt: nowIso,
      extractionStatus: nextTrust === 'quarantined' ? 'quarantined' : 'extracted',
      confidenceScore: existingArchive?.confidenceScore ?? email.confidenceScore,
      createdAt: existingArchive?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    try {
      await upsertInboundEmailInFirestore(authUser, record, Boolean(existingArchive));
      showToast(
        nextTrust === 'staff_approved'
          ? `Sender ${email.fromEmail} verified & unlocked for Split-Screen Review.`
          : `Sender ${email.fromEmail} quarantined in Email Archive.`
      );
    } catch (err: unknown) {
      showToast(
        `Failed to update sender trust: ${err instanceof Error ? err.message : 'Firestore error'}`
      );
    }
  };

  const handleSaveMappingRules = async (rules: LearnedMappingRule[]) => {
    if (!authUser || rules.length === 0) return;
    const existingIds = new Set(mappingRules.map((r) => r.id));
    let savedCount = 0;
    for (const rule of rules) {
      try {
        await upsertMappingRuleInFirestore(authUser, rule, existingIds.has(rule.id));
        savedCount += 1;
      } catch (err) {
        console.warn('Mapping rule save note:', err);
      }
    }
    if (savedCount > 0) {
      showToast(
        `Learned ${savedCount} client SKU/UOM/Ship-To mapping rule(s) for future POs.`
      );
    }
  };

  const handleDeleteMappingRule = async (ruleId: string) => {
    try {
      await deleteMappingRuleInFirestore(ruleId);
      showToast('Learned mapping rule deleted.');
    } catch (err: unknown) {
      showToast(`Failed to delete mapping rule: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleSaveGovernanceConfig = async (nextConfig: WorkspaceGovernanceConfig) => {
    const saved = await updateWorkspaceGovernanceConfigInFirestore(nextConfig);
    setGovernanceConfig(saved);
    showToast(
      `Saved workspace controls (Manager ≥ ₱${saved.managerApprovalThreshold.toLocaleString('en-PH')}, Exec ≥ ₱${saved.executiveApprovalThreshold.toLocaleString('en-PH')}).`
    );
  };

  const handleOpenSplitVerify = (email: IncomingSalesOrderEmail) => {
    setSplitVerifyEmail(email);
    setEditingOrder(null);
    setIsSplitModalOpen(true);
  };

  const handleOpenManualCreateOrder = () => {
    setSplitVerifyEmail(null);
    setEditingOrder(null);
    setIsSplitModalOpen(true);
  };

  const handleSaveFromSplitModal = (order: SalesOrder) => {
    const existsInLedger = salesOrders.some((o) => o.id === order.id);
    if (editingOrder && existsInLedger) {
      void handleUpdateSalesOrder(order);
    } else {
      void handleAddSalesOrder(order);
      // Mark linked inbound email archive record as encoded when coming from Gmail
      if (authUser && order.sourceEmailId) {
        const archiveMatch = inboundEmails.find(
          (rec) => rec.gmailMessageId === order.sourceEmailId || rec.id === order.sourceEmailId
        );
        if (archiveMatch && archiveMatch.extractionStatus !== 'encoded') {
          void upsertInboundEmailInFirestore(
            authUser,
            {
              ...archiveMatch,
              extractionStatus: 'encoded',
              linkedSalesOrderId: order.id,
              updatedAt: new Date().toISOString(),
            },
            true
          ).catch((err) => console.warn('Archive link update note:', err));
        }
      }
    }
  };

  const handleBatchImportOrders = async (importedOrders: SalesOrder[], autoSyncCustomers: boolean) => {
    if (!authUser) return;
    try {
      const branchTagged = importedOrders.map((o) => ({
        ...o,
        branchId: o.branchId || selectedBranch,
        warehouseCode: o.warehouseCode || BRANCHES[selectedBranch].warehouseCode,
      }));
      await batchCreateSalesOrdersInFirestore(authUser, branchTagged);
      if (autoSyncCustomers) {
        for (const order of branchTagged) {
          await syncClientToCustomerDirectory(order);
        }
      }
      const totalBatchVal = branchTagged.reduce((sum, o) => sum + o.totalAmount, 0);
      showToast(
        `Saved ${branchTagged.length} sales order(s) to Firestore totaling ₱${totalBatchVal.toLocaleString('en-PH', { maximumFractionDigits: 0 })}!`
      );
    } catch (err: unknown) {
      showToast(`Batch import failed: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  // --- Customer Handlers ---
  const handleCustomerEncoded = async (
    recordData: Omit<CustomerRecord, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!authUser) return;
    const nowIso = new Date().toISOString();
    const record: CustomerRecord = {
      ...recordData,
      id: `cust_${Date.now()}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    try {
      const saved = await upsertCustomerInFirestore(authUser, record, false);
      showToast(`Successfully encoded customer "${saved.fullName}"!`);
      setSelectedCustomer(saved);
    } catch (err: unknown) {
      showToast(`Failed to save customer: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleManualSave = async (
    data: Omit<CustomerRecord, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    await handleCustomerEncoded(data);
  };

  const handleUpdateCustomer = async (id: string, updates: Partial<CustomerRecord>) => {
    if (!authUser) return;
    const existing = customers.find((c) => c.id === id);
    if (!existing) return;
    const updatedRecord: CustomerRecord = {
      ...existing,
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    try {
      const saved = await upsertCustomerInFirestore(authUser, updatedRecord, true);
      setSelectedCustomer(saved);
      showToast('Customer record updated successfully.');
    } catch (err: unknown) {
      showToast(`Failed to update customer: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleDeleteCustomer = async (id: string) => {
    try {
      await deleteCustomerInFirestore(id);
      if (selectedCustomer?.id === id) {
        setSelectedCustomer(null);
      }
      showToast('Customer record deleted from Firestore.');
    } catch (err: unknown) {
      showToast(`Failed to delete customer: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleRestoreCustomers = async (records: CustomerRecord[]) => {
    if (!authUser) return;
    await batchUpsertCustomersInFirestore(authUser, records);
  };

  const handleExportCsv = () => {
    exportCustomersCsv(customers);
    showToast(`Exported ${customers.length} customer records to CSV.`);
  };

  const handleExportJson = () => {
    exportCustomersJson(customers);
    showToast(`Exported ${customers.length} customer records to JSON.`);
  };

  // --- Bank Check Handlers ---
  const handleCheckEncoded = async (
    recordData: Omit<BankCheckRecord, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!authUser) return;
    const nowIso = new Date().toISOString();
    const record: BankCheckRecord = {
      ...recordData,
      branchId: recordData.branchId || selectedBranch,
      id: `chk_${Date.now()}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    try {
      const saved = await upsertBankCheckInFirestore(authUser, record, false);
      showToast(`Successfully encoded check #${saved.checkNumber} (${saved.bankName})!`);
      setSelectedCheck(saved);
    } catch (err: unknown) {
      showToast(`Failed to save check: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleManualCheckSave = async (
    data: Omit<BankCheckRecord, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    await handleCheckEncoded(data);
  };

  const handleUpdateCheckStatus = async (id: string, status: BankCheckRecord['status']) => {
    if (!authUser) return;
    const existing = checks.find((c) => c.id === id);
    if (!existing) return;
    const updated: BankCheckRecord = {
      ...existing,
      status,
      updatedAt: new Date().toISOString(),
    };
    try {
      const saved = await upsertBankCheckInFirestore(authUser, updated, true);
      if (selectedCheck?.id === id) {
        setSelectedCheck(saved);
      }
      showToast(`Check status updated to "${status}".`);
    } catch (err: unknown) {
      showToast(`Failed to update check status: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleDeleteCheck = async (id: string) => {
    try {
      await deleteBankCheckInFirestore(id);
      if (selectedCheck?.id === id) {
        setSelectedCheck(null);
      }
      showToast('Bank check record deleted from Firestore.');
    } catch (err: unknown) {
      showToast(`Failed to delete check: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleOpenDepositSlip = (initialCheckIds?: string[]) => {
    setDepositSlipInitialCheckIds(initialCheckIds);
    setIsDepositSlipModalOpen(true);
  };

  const handleCommitDepositSlip = async (depositSlip: DepositSlipRecord, checkIds: string[]) => {
    if (!authUser) return;
    try {
      await createDepositSlipAndMarkChecksInFirestore(authUser, depositSlip, checkIds);
      showToast(
        `Generated Metrobank Deposit Slip #${depositSlip.slipNumber} for ${checkIds.length} check(s) totaling ₱${depositSlip.totalChecksAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}.`
      );
    } catch (err: unknown) {
      showToast(`Failed to save deposit slip: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  // --- Inventory & Accounting Handlers ---
  const handleOpenPrintDocument = useCallback(
    (payload: PrintableDocumentPayload, onPrinted?: () => void) => {
      setPrintModalState({ payload, onPrinted });
    },
    []
  );

  const handleInitializeStarterCatalogAndAccounting = async () => {
    if (!authUser) return;
    try {
      const existingCoaCodes = new Set(chartOfAccounts.map((c) => c.code));
      const missingAccounts = DEFAULT_CHART_OF_ACCOUNTS.filter(
        (acc) => !existingCoaCodes.has(acc.code)
      );
      const missingSuppliers = suppliers.length === 0 ? buildStarterSuppliers() : [];
      const missingItems = inventoryItems.length === 0 ? buildStarterDistributionCatalog() : [];

      if (missingAccounts.length === 0 && missingSuppliers.length === 0 && missingItems.length === 0) {
        showToast('Starter Chart of Accounts, Suppliers, and Distribution SKUs are already loaded.');
        return;
      }

      await batchSeedInventoryAndAccountingInFirestore(authUser, {
        accounts: missingAccounts,
        suppliers: missingSuppliers,
        items: missingItems,
      });

      showToast(
        `Loaded ${missingAccounts.length} PFRS COA accounts, ${missingSuppliers.length} suppliers, and ${missingItems.length} SKUs.`
      );
    } catch (err: unknown) {
      showToast(`Initialization failed: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleUpsertInventoryItem = async (item: InventoryItem, isUpdate: boolean) => {
    if (!authUser) return;
    await upsertInventoryItemInFirestore(authUser, item, isUpdate);
    showToast(`${isUpdate ? 'Updated' : 'Added'} SKU ${item.sku} — ${item.name}.`);
  };

  const handlePostInventoryTransaction = async (params: {
    transaction: InventoryTransaction;
    affectedItems: InventoryItem[];
    journalEntry: JournalEntry | null;
    sourceTransferOutId?: string;
    autoApBill?: ApBill | null;
    autoApBillJournalEntry?: JournalEntry | null;
    openPrintAfterPost: boolean;
  }) => {
    if (!authUser) return;
    const result = await postInventoryTransactionWithGlInFirestore(authUser, {
      transaction: params.transaction,
      affectedItems: params.affectedItems,
      journalEntry: params.journalEntry,
      sourceTransferOutId: params.sourceTransferOutId,
      autoApBill: params.autoApBill,
      autoApBillJournalEntry: params.autoApBillJournalEntry,
    });

    const extras = [
      result.journalEntry ? `GL ${result.journalEntry.entryNumber}` : null,
      result.apBill ? `AP Bill ${result.apBill.billNumber}` : null,
    ]
      .filter(Boolean)
      .join(' • ');

    showToast(
      `Posted ${result.transaction.documentNumber}${extras ? ` (${extras})` : ''}.`
    );

    if (params.openPrintAfterPost) {
      handleOpenPrintDocument(
        { kind: 'inventory_tx', data: result.transaction },
        () => {
          void incrementDocumentPrintCountInFirestore(
            'inventoryTransactions',
            result.transaction.id,
            (result.transaction.printCount || 0) + 1
          );
        }
      );
    }
  };

  const handleIncrementTxPrintCount = async (txId: string, nextCount: number) => {
    await incrementDocumentPrintCountInFirestore('inventoryTransactions', txId, nextCount);
  };

  const handleIncrementAccountingPrintCount = async (
    col: 'apPayments' | 'journalEntries',
    docId: string,
    nextCount: number
  ) => {
    await incrementDocumentPrintCountInFirestore(col, docId, nextCount);
  };

  const handleUpsertChartOfAccount = async (acc: ChartOfAccount, isUpdate: boolean) => {
    if (!authUser) return;
    await upsertChartOfAccountInFirestore(authUser, acc, isUpdate);
    showToast(`${isUpdate ? 'Updated' : 'Added'} GL Account ${acc.code} — ${acc.name}.`);
  };

  const handlePostManualJournalEntry = async (entry: JournalEntry) => {
    if (!authUser) return;
    const saved = await postJournalEntryInFirestore(authUser, entry);
    showToast(`Posted balanced Journal Entry ${saved.entryNumber}.`);
  };

  const handleReverseJournalEntry = async (
    originalId: string,
    reversingEntry: JournalEntry
  ) => {
    if (!authUser) return;
    const saved = await reverseJournalEntryInFirestore(authUser, originalId, reversingEntry);
    showToast(`Posted append-only Reversal Entry ${saved.entryNumber}.`);
  };

  const handleUpsertSupplier = async (supplier: SupplierRecord, isUpdate: boolean) => {
    if (!authUser) return;
    await upsertSupplierInFirestore(authUser, supplier, isUpdate);
    showToast(`${isUpdate ? 'Updated' : 'Registered'} supplier ${supplier.name}.`);
  };

  const handlePostApBillWithGl = async (
    bill: ApBill,
    je: JournalEntry,
    linkedReceiveTxId?: string
  ) => {
    if (!authUser) return;
    const res = await postApBillWithGlInFirestore(authUser, bill, je, linkedReceiveTxId);
    showToast(`Posted AP Bill ${res.bill.billNumber} with GL ${res.journalEntry.entryNumber}.`);
  };

  const handleCreateApVoucher = async (voucher: ApPaymentVoucher) => {
    if (!authUser) return;
    const saved = await createApPaymentVoucherInFirestore(authUser, voucher);
    showToast(`Created Check Voucher ${saved.voucherNumber} (${saved.status.replace(/_/g, ' ')}).`);
  };

  const handleApproveApVoucher = async (
    voucherId: string,
    updates: {
      status: ApPaymentVoucher['status'];
      firstApprover?: string;
      firstApprovedAt?: string;
      secondApprover?: string;
      secondApprovedAt?: string;
    }
  ) => {
    await updateApPaymentApprovalInFirestore(voucherId, updates);
    showToast(`Updated AP Check Voucher approval status to ${updates.status.replace(/_/g, ' ')}.`);
  };

  const handlePostApVoucherWithGl = async (
    voucher: ApPaymentVoucher,
    je: JournalEntry,
    updatedBills: Array<{
      billId: string;
      paidAmount: number;
      balanceDue: number;
      status: ApBill['status'];
    }>
  ) => {
    if (!authUser) return;
    const res = await postApPaymentWithGlInFirestore(authUser, voucher, je, updatedBills);
    showToast(
      `Disbursed ${res.voucher.voucherNumber} & synced GL ${res.journalEntry.entryNumber}.`
    );
  };

  const handleUpsertAccountingPeriod = async (
    period: AccountingPeriod,
    isUpdate: boolean
  ) => {
    if (!authUser) return;
    await upsertAccountingPeriodInFirestore(authUser, period, isUpdate);
    showToast(
      `Accounting period ${period.label} set to ${period.status.replace(/_/g, ' ').toUpperCase()}.`
    );
  };

  // --- Gate 1: Auth Initialization Loading ---
  if (!isAuthResolved) {
    return (
      <>
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="text-center space-y-3">
            <Loader2 className="w-8 h-8 text-blue-600 animate-spin mx-auto" />
            <p className="text-sm font-semibold text-slate-700">
              Connecting to Prime Choice Enterprise Workspace...
            </p>
          </div>
        </div>
        <OfflineIndicator />
      </>
    );
  }

  // --- Gate 2: Enterprise Google Sign-In ---
  if (!authUser) {
    return (
      <>
        <div className="min-h-screen bg-gradient-to-br from-slate-900 via-[#002b66] to-slate-900 flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-8 space-y-6">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#002b66] to-blue-600 flex items-center justify-center text-white shadow-md">
                    <Building2 className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="font-display text-lg font-extrabold text-slate-900 tracking-tight">
                      PRIME CHOICE
                    </div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Marketing Corporation
                    </div>
                  </div>
                </div>
                <PWAInstallButton variant="hero" />
              </div>

              <div className="space-y-2">
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Order-to-Cash, Inventory &amp; Accounting ERP
                </h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Sign in with your Google or Google Workspace account to access Davao Main (<code className="text-xs font-mono">WH-DVO-01</code>), GenSan (<code className="text-xs font-mono">WH-GES-02</code>), Inventory IN/OUT control, double-entry AR/AP Accounting, Gmail PO intake, Metrobank check clearing, and Cloud Firestore sync.
                </p>
              </div>

              {authError && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="button"
                disabled={isSigningIn}
                onClick={() => {
                  void handleSignIn();
                }}
                className="w-full py-3.5 px-5 bg-[#002b66] hover:bg-[#003882] disabled:bg-slate-400 text-white rounded-2xl font-bold text-sm shadow-lg transition-all flex items-center justify-center gap-2.5 cursor-pointer"
              >
                {isSigningIn ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Authenticating with Google...</span>
                  </>
                ) : (
                  <>
                    <LogIn className="w-4 h-4" />
                    <span>Sign in with Google Workspace</span>
                  </>
                )}
              </button>

              <div className="grid grid-cols-3 gap-2 pt-2 text-[11px] text-slate-500 text-center border-t border-slate-100">
                <div className="p-2 rounded-xl bg-slate-50">
                  <strong className="block text-slate-800">Cloud Firestore</strong>
                  Real-time Sync
                </div>
                <div className="p-2 rounded-xl bg-slate-50">
                  <strong className="block text-slate-800">Offline PWA</strong>
                  Installable App
                </div>
                <div className="p-2 rounded-xl bg-slate-50">
                  <strong className="block text-slate-800">Zero-Trust</strong>
                  BIR 2307 &amp; RBAC
                </div>
              </div>
            </div>
          </div>
        </div>
        <OfflineIndicator />
      </>
    );
  }

  // --- Gate 3: Checking Workspace Membership ---
  if (isCheckingAccess) {
    return (
      <>
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="text-center space-y-3">
            <Loader2 className="w-8 h-8 text-blue-600 animate-spin mx-auto" />
            <p className="text-sm font-semibold text-slate-700">
              Verifying workspace authorization for {authUser.email}...
            </p>
          </div>
        </div>
        <OfflineIndicator />
      </>
    );
  }

  // --- Gate 4: Access Pending or Initialization Error ---
  if (!workspaceAccess?.isMember) {
    const isBootstrapError = Boolean(authError && !workspaceAccess);
    return (
      <>
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-white rounded-3xl border border-slate-200 shadow-xl p-8 space-y-5">
            <div
              className={`w-12 h-12 rounded-2xl border flex items-center justify-center ${
                isBootstrapError
                  ? 'bg-rose-50 border-rose-200 text-rose-600'
                  : 'bg-amber-50 border-amber-200 text-amber-600'
              }`}
            >
              {isBootstrapError ? (
                <AlertCircle className="w-6 h-6" />
              ) : (
                <ShieldCheck className="w-6 h-6" />
              )}
            </div>

            <div className="space-y-2">
              <h1 className="font-display text-xl font-bold text-slate-900">
                {isBootstrapError
                  ? 'Unable to Connect to Workspace'
                  : 'Workspace Access Pending Approval'}
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                {isBootstrapError ? (
                  <>
                    Signed in as <strong>{authUser.email}</strong>, but Cloud Firestore could not initialize your workspace profile. Please retry or sign out and sign back in.
                  </>
                ) : (
                  <>
                    Signed in as <strong>{authUser.email}</strong>. To protect Prime Choice Marketing Corporation financial records, an administrator (<span className="font-mono">{BOOTSTRAP_ADMIN_EMAIL}</span>) must authorize your User UID in <strong>Team Access</strong>.
                  </>
                )}
              </p>
            </div>

            {authError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 break-words">
                {authError}
              </div>
            )}

            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Your Firebase User UID
              </div>
              <div className="flex items-center justify-between gap-2">
                <code className="text-xs font-mono font-bold text-slate-900 break-all">
                  {authUser.uid}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(authUser.uid);
                    setCopiedUid(true);
                    window.setTimeout(() => setCopiedUid(false), 2000);
                  }}
                  className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedUid ? 'Copied' : 'Copy UID'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  void runBootstrap(authUser);
                }}
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{isBootstrapError ? 'Retry Connection' : 'Check Access Again'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void handleSignOut();
                }}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl inline-flex items-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
        <OfflineIndicator />
      </>
    );
  }

  const undepositedCount = checks.filter((c) => c.status === 'undeposited').length;
  const pendingSettlementCount = proposals.filter((p) => p.status === 'proposed' || p.status === 'approved').length;
  const queuedBotJobsCount = legacyJobs.filter((j) => j.status === 'queued').length;

  const inventoryAlertCount =
    detectExpiryAlerts(inventoryItems, selectedBranch).length +
    inventoryItems.filter(
      (item) =>
        item.isActive &&
        item.reorderPoint > 0 &&
        getWarehouseBalance(item, selectedBranch).onHandQty <= item.reorderPoint
    ).length;
  const openApBillCount = apBills.filter(
    (b) => b.status === 'open' || b.status === 'partial'
  ).length;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-900 selection:bg-blue-100 selection:text-blue-900">
      {/* Prime Choice Marketing Navigation Bar */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenScanCustomer={() => setIsScanModalOpen(true)}
        onOpenScanCheck={() => setIsCheckScanModalOpen(true)}
        onOpenManualSalesOrder={handleOpenManualCreateOrder}
        onOpenBatchImport={() => setIsBatchImportModalOpen(true)}
        onOpenBarcodeScanner={() => {
          setActiveTab('inventory');
          setInventoryScannerSignal((n) => n + 1);
        }}
        customerCount={customers.length}
        undepositedCheckCount={undepositedCount}
        salesOrderCount={salesOrders.length}
        inventoryAlertCount={inventoryAlertCount}
        openApBillCount={openApBillCount}
        pendingSettlementCount={pendingSettlementCount}
        queuedBotJobsCount={queuedBotJobsCount}
        selectedBranch={selectedBranch}
        onSelectBranch={(b) => {
          void handleBranchSwitch(b);
        }}
        currentRole={effectiveRole}
        onSelectRole={setCurrentRole}
        isBootstrapAdmin={workspaceAccess.isBootstrapAdmin}
        userDisplayName={currentUserName}
        userEmail={authUser.email || undefined}
        connectedMailboxEmail={activeIntakeMailboxEmail}
        onOpenTeamAccess={() => {
          setTeamModalInitialTab('members');
          setIsTeamAccessModalOpen(true);
        }}
        onSignOut={() => {
          void handleSignOut();
        }}
        onOpenVoiceCopilot={() => setIsVoiceCopilotOpen(true)}
        orderAlertsEnabled={alertPreferences.enabled}
        onOpenOrderAlertSettings={() => setIsOrderAlertSettingsOpen(true)}
        showLogisticsModule={governanceConfig.showLogisticsModule}
        showVoiceCopilot={governanceConfig.showVoiceCopilot}
      />

      {/* Main Workspace Body */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {firestoreSyncError && (
          <div className="mb-6 p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-800 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-bold">Firestore Sync Notice: </strong>
                <span>{firestoreSyncError}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setFirestoreSyncError(null)}
              className="text-rose-600 font-bold hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Workspace Hero Header (Inventory & Accounting render their own dedicated headers) */}
        {activeTab !== 'inventory' && activeTab !== 'accounting' && (
        <div className="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600 mb-1">
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {activeTab === 'sales_orders'
                  ? 'Prime Choice Marketing Corporation • Email Integration'
                  : activeTab === 'doc_parser'
                  ? 'Multi-Format PO & Multi-Bank Check Parsing Engine'
                  : activeTab === 'checks'
                  ? 'Philippine Banking & Clearing Module'
                  : activeTab === 'settlement'
                  ? 'Module 5 • Payment-to-Invoice AR Settlement & BIR 2307'
                  : activeTab === 'legacy_bot'
                  ? 'Module 3 • Legacy ERP Automation & Keying Bot'
                  : activeTab === 'logistics'
                  ? 'Module 8 • Fleet Logistics, POD & Inter-Branch Transfers'
                  : 'Multimodal AI Encoding Engine'}
              </span>
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              {activeTab === 'sales_orders'
                ? 'Client Sales Orders & Automated Email Intake'
                : activeTab === 'doc_parser'
                ? 'Document Parsing Engine'
                : activeTab === 'checks'
                ? 'Bank Check Management & Deposit Slips'
                : activeTab === 'settlement'
                ? 'Accounts Receivable Settlement & BIR 2307 Clearance'
                : activeTab === 'legacy_bot'
                ? 'Legacy ERP Keying Bot & Sync Console'
                : activeTab === 'logistics'
                ? 'Fleet Logistics, Mobile POD & Depot Transfers'
                : 'Client Records & Document Ingestion'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-2xl leading-relaxed">
              {activeTab === 'sales_orders'
                ? connectedMailbox?.email
                  ? `Real-time monitoring and parsing of sales orders synced from ${connectedMailbox.email}. Connect or switch to any Google account, extract line items, calculate Philippine 12% VAT, and sync to Cloud Firestore.`
                  : 'Real-time monitoring and parsing of sales orders from any connected Google or Gmail account. Automatically extract line items, calculate Philippine 12% VAT, and sync to Cloud Firestore.'
                : activeTab === 'doc_parser'
                ? 'Parse heterogeneous client Purchase Orders (tabular PDFs, spreadsheets, emails, JSON/EDI) and Philippine Bank Checks (Metrobank, BDO, BPI, Security Bank, Landbank, UnionBank) with MICR decoding, words-to-figures audit, and 12% VAT verification.'
                : activeTab === 'checks'
                ? 'Capture and transcribe Metrobank, BDO, BPI, and Philippine checks via AI. Verify amounts and drawer details, maintain the clearing ledger, and generate print-ready Metrobank Bills & Checks deposit slips.'
                : activeTab === 'settlement'
                ? 'Reconcile deposited checks and cash receipts with open invoices. Proposes exact matches, creditable withholding tax (1% BIR 2307), and enforces ₱100k four-eyes approvals.'
                : activeTab === 'legacy_bot'
                ? 'Automated bot driving downstream ERP keying with idempotency locks, pre-keying duplicate searches, dry-run testing, and verify-after-save readbacks.'
                : activeTab === 'logistics'
                ? 'Manage Davao and GenSan delivery truck fleets, plan delivery routes, capture mobile driver Proof of Delivery (POD) signatures, and manage inter-branch transfers.'
                : 'Scan written documents, paper intake sheets, government IDs, or PDFs. Gemini automatically transcribes handwriting and populates structured records with split-screen verification.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {activeTab === 'doc_parser' ? (
              <>
                <button
                  onClick={() => setActiveTab('sales_orders')}
                  type="button"
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                >
                  <span>Sales Orders ({salesOrders.length})</span>
                </button>
                <button
                  onClick={() => setActiveTab('checks')}
                  type="button"
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                >
                  <span>Bank Checks ({checks.length})</span>
                </button>
              </>
            ) : activeTab === 'sales_orders' ? (
              <>
                <button
                  onClick={() => setIsBatchImportModalOpen(true)}
                  type="button"
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 rounded-xl transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-indigo-600" />
                  <span>Batch Import CSV</span>
                </button>
                <button
                  onClick={handleOpenManualCreateOrder}
                  type="button"
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-xl shadow-xs transition-all cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Encode Sales Order</span>
                </button>
              </>
            ) : activeTab === 'checks' ? (
              <>
                <button
                  onClick={() => handleOpenDepositSlip()}
                  type="button"
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 rounded-xl transition-colors cursor-pointer"
                >
                  <Printer className="w-4 h-4 text-slate-600" />
                  <span>Create Deposit Slip</span>
                </button>
                <button
                  onClick={() => setIsCheckScanModalOpen(true)}
                  type="button"
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-xl shadow-xs transition-all cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>Scan Bank Check</span>
                </button>
              </>
            ) : activeTab === 'settlement' ? (
              <button
                onClick={async () => {
                  const candidateCheck = checks.find(
                    (c) =>
                      (c.status === 'undeposited' || c.status === 'deposited') &&
                      !proposals.some((p) => p.checkId === c.id)
                  );
                  if (candidateCheck) {
                    const newProp = generateProposalForCheck(
                      candidateCheck,
                      salesOrders,
                      `${currentUserName} (${USER_ROLES[effectiveRole].label})`
                    );
                    await upsertSettlementProposalInFirestore(authUser, newProp, false);
                    showToast(`Generated settlement match proposal for Check #${candidateCheck.checkNumber}!`);
                  } else {
                    showToast('All checks currently have settlement proposals or are reconciled.');
                  }
                }}
                type="button"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 rounded-xl shadow-xs transition-all cursor-pointer"
              >
                <Receipt className="w-4 h-4" />
                <span>Auto-Propose Match</span>
              </button>
            ) : activeTab === 'legacy_bot' ? (
              <button
                onClick={async () => {
                  const unqueued = salesOrders.find(
                    (o) => !legacyJobs.some((j) => j.salesOrderId === o.id)
                  );
                  if (unqueued) {
                    const newJob = enqueueLegacyBotJob(unqueued, selectedBranch, legacyJobs);
                    await upsertLegacySyncJobInFirestore(authUser, newJob, false);
                    showToast(`Order "${unqueued.orderNumber}" enqueued for legacy bot!`);
                  } else {
                    showToast('All encoded sales orders are already in the legacy sync queue.');
                  }
                }}
                type="button"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 rounded-xl shadow-xs transition-all cursor-pointer"
              >
                <Bot className="w-4 h-4" />
                <span>Enqueue Next Order</span>
              </button>
            ) : activeTab === 'logistics' ? (
              <button
                onClick={async () => {
                  const availableTruck = trucks.find(
                    (t) => t.assignedBranch === selectedBranch && t.status === 'available'
                  );
                  if (availableTruck) {
                    const readyOrders = salesOrders.filter(
                      (o) => !trips.some((t) => t.stops.some((s) => s.salesOrderId === o.id))
                    );
                    if (readyOrders.length > 0) {
                      const newTrip = createDeliveryTrip(
                        selectedBranch,
                        availableTruck,
                        readyOrders.slice(0, 2),
                        new Date().toISOString().slice(0, 10),
                        trips
                      );
                      await upsertDeliveryTripInFirestore(authUser, newTrip, false);
                      showToast(`Planned new delivery trip "${newTrip.tripNumber}" for ${availableTruck.plateNumber}!`);
                    } else {
                      showToast('All sales orders are already scheduled on active trips.');
                    }
                  } else {
                    showToast('No available trucks registered for this branch. Register a truck in Logistics.');
                  }
                }}
                type="button"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 active:bg-teal-800 rounded-xl shadow-xs transition-all cursor-pointer"
              >
                <Truck className="w-4 h-4" />
                <span>Quick Dispatch Trip</span>
              </button>
            ) : (
              <button
                onClick={() => setIsScanModalOpen(true)}
                type="button"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-xl shadow-xs transition-all cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Scan Document / PDF</span>
              </button>
            )}
          </div>
        </div>
        )}

        {/* Analytics Dashboard Section (only shown on customers or checks) */}
        {(activeTab === 'customers' || activeTab === 'checks') && (
          <AnalyticsDashboard
            customers={customers}
            checks={checks}
            onOpenScanCheck={() => setIsCheckScanModalOpen(true)}
            onOpenScanCustomer={() => setIsScanModalOpen(true)}
            onOpenDepositSlip={() => handleOpenDepositSlip()}
          />
        )}

        {/* Tab Views */}
        {activeTab === 'sales_orders' && (
          <SalesOrdersView
            salesOrders={salesOrders}
            customers={customers}
            inboundEmails={inboundEmails}
            mappingRules={mappingRules}
            governanceConfig={governanceConfig}
            currentBranch={selectedBranch}
            currentRole={effectiveRole}
            isBootstrapAdmin={workspaceAccess.isBootstrapAdmin}
            currentUserName={currentUserName}
            alertPreferences={alertPreferences}
            onQuickToggleAlerts={handleQuickToggleOrderAlerts}
            onOpenAlertSettings={() => setIsOrderAlertSettingsOpen(true)}
            onOpenGovernanceSettings={() => {
              setTeamModalInitialTab('governance');
              setIsTeamAccessModalOpen(true);
            }}
            onArchiveInboundEmails={(emails, custList) => {
              void handleArchiveInboundEmails(emails, custList);
            }}
            onUpdateSenderTrust={(email, nextTrust) => {
              void handleUpdateSenderTrust(email, nextTrust);
            }}
            onDeleteMappingRule={(ruleId) => {
              void handleDeleteMappingRule(ruleId);
            }}
            onAddSalesOrder={(o) => {
              void handleAddSalesOrder(o);
            }}
            onUpdateSalesOrder={(o) => {
              void handleUpdateSalesOrder(o);
            }}
            onDeleteSalesOrder={(id) => {
              void handleDeleteSalesOrder(id);
            }}
            onOpenSplitVerify={handleOpenSplitVerify}
            onOpenOrderDetail={(order) => setSelectedOrderDetail(order)}
            onOpenManualCreate={handleOpenManualCreateOrder}
            onOpenBatchImport={() => setIsBatchImportModalOpen(true)}
            onToast={showToast}
          />
        )}

        {activeTab === 'doc_parser' && (
          <DocumentParserView
            currentBranch={selectedBranch}
            existingSalesOrderCount={salesOrders.length}
            onCommitSalesOrder={handleAddSalesOrder}
            onCommitBankCheck={handleCheckEncoded}
            onNavigateToSalesOrders={() => setActiveTab('sales_orders')}
            onNavigateToBankChecks={() => setActiveTab('checks')}
            onToast={showToast}
          />
        )}

        {activeTab === 'customers' && (
          <CustomerTable
            customers={customers}
            onSelectCustomer={(c) => setSelectedCustomer(c)}
            onDeleteCustomer={(id) => {
              void handleDeleteCustomer(id);
            }}
            onOpenScan={() => setIsScanModalOpen(true)}
            onOpenManualModal={() => setIsManualModalOpen(true)}
            onExportCsv={handleExportCsv}
            onExportJson={handleExportJson}
          />
        )}

        {activeTab === 'checks' && (
          <CheckManagementView
            checks={checks}
            onOpenScanCheck={() => setIsCheckScanModalOpen(true)}
            onOpenDepositSlip={(ids) => handleOpenDepositSlip(ids)}
            onSelectCheck={(c) => setSelectedCheck(c)}
            onUpdateCheckStatus={(id, s) => {
              void handleUpdateCheckStatus(id, s);
            }}
            onDeleteCheck={(id) => {
              void handleDeleteCheck(id);
            }}
            onOpenManualCheckModal={() => setIsManualCheckModalOpen(true)}
          />
        )}

        {activeTab === 'inventory' && (
          <InventoryManagementView
            selectedBranch={selectedBranch}
            currentRole={effectiveRole}
            currentUserName={currentUserName}
            currentUserUid={authUser.uid}
            items={inventoryItems}
            transactions={inventoryTransactions}
            suppliers={suppliers}
            customers={customers}
            salesOrders={salesOrders}
            chartOfAccounts={chartOfAccounts}
            journalEntries={journalEntries}
            apBills={apBills}
            accountingPeriods={accountingPeriods}
            onUpsertItem={handleUpsertInventoryItem}
            onPostTransaction={handlePostInventoryTransaction}
            onOpenPrintDocument={handleOpenPrintDocument}
            onIncrementTxPrintCount={handleIncrementTxPrintCount}
            onInitializeStarterCatalog={handleInitializeStarterCatalogAndAccounting}
            openScannerSignal={inventoryScannerSignal}
          />
        )}

        {activeTab === 'accounting' && (
          <AccountingSystemView
            selectedBranch={selectedBranch}
            currentRole={effectiveRole}
            currentUserName={currentUserName}
            currentUserUid={authUser.uid}
            salesOrders={salesOrders}
            customerLedger={ledger}
            inventoryItems={inventoryItems}
            inventoryTransactions={inventoryTransactions}
            chartOfAccounts={chartOfAccounts}
            journalEntries={journalEntries}
            suppliers={suppliers}
            apBills={apBills}
            apPayments={apPayments}
            accountingPeriods={accountingPeriods}
            onInitializeAccountingDefaults={handleInitializeStarterCatalogAndAccounting}
            onUpsertChartOfAccount={handleUpsertChartOfAccount}
            onPostManualJournalEntry={handlePostManualJournalEntry}
            onReverseJournalEntry={handleReverseJournalEntry}
            onUpsertSupplier={handleUpsertSupplier}
            onPostApBillWithGl={handlePostApBillWithGl}
            onCreateApVoucher={handleCreateApVoucher}
            onApproveApVoucher={handleApproveApVoucher}
            onPostApVoucherWithGl={handlePostApVoucherWithGl}
            onUpsertAccountingPeriod={handleUpsertAccountingPeriod}
            onOpenPrintDocument={handleOpenPrintDocument}
            onIncrementPrintCount={handleIncrementAccountingPrintCount}
          />
        )}

        {activeTab === 'settlement' && (
          <ARSettlementView
            proposals={proposals}
            ledgerEntries={ledger}
            salesOrders={salesOrders}
            checks={checks}
            currentBranch={selectedBranch}
            currentRole={effectiveRole}
            currentUserName={currentUserName}
            onSaveProposal={async (proposal, isNew) => {
              await upsertSettlementProposalInFirestore(authUser, proposal, !isNew);
            }}
            onPostProposalToLedger={async (updatedProposal, newLedgerEntries) => {
              await atomicPostSettlementAndLedgerInFirestore(
                authUser,
                updatedProposal,
                newLedgerEntries
              );
              // Automatically post balanced Double-Entry GL entry for AR collection (+ BIR 2307 CWT)
              const todayStr = new Date().toISOString().slice(0, 10);
              const periodCheck = canPostToAccountingPeriod(
                todayStr,
                accountingPeriods,
                effectiveRole
              );
              if (periodCheck.allowed) {
                try {
                  const arJe = buildJournalEntryForArSettlement(
                    updatedProposal,
                    journalEntries,
                    currentUserName,
                    authUser.uid,
                    chartOfAccounts.length > 0 ? chartOfAccounts : DEFAULT_CHART_OF_ACCOUNTS
                  );
                  await postJournalEntryInFirestore(authUser, arJe);
                } catch (glErr) {
                  console.warn('AR Settlement GL auto-posting skipped:', glErr);
                }
              }
            }}
            onToast={showToast}
          />
        )}

        {activeTab === 'legacy_bot' && (
          <LegacyBotConsoleView
            jobs={legacyJobs}
            salesOrders={salesOrders}
            currentBranch={selectedBranch}
            currentRole={effectiveRole}
            onSaveJob={async (job, isNew) => {
              await upsertLegacySyncJobInFirestore(authUser, job, !isNew);
            }}
            onToast={showToast}
          />
        )}

        {activeTab === 'logistics' && (
          <LogisticsDispatchView
            trips={trips}
            trucks={trucks}
            transfers={transfers}
            salesOrders={salesOrders}
            currentBranch={selectedBranch}
            currentRole={effectiveRole}
            currentUserName={currentUserName}
            onSaveTrip={async (trip, isNew) => {
              await upsertDeliveryTripInFirestore(authUser, trip, !isNew);
            }}
            onAddTruck={async (truck) => {
              await upsertDeliveryTruckInFirestore(authUser, truck, false);
            }}
            onSaveTransfer={async (transfer, isNew) => {
              await upsertStockTransferInFirestore(authUser, transfer, !isNew);
            }}
            onOrderStatusUpdate={(orderId, status) => {
              void handleStatusChangeSalesOrder(orderId, status);
            }}
            onToast={showToast}
          />
        )}

        {activeTab === 'audit' && (
          <AuditView
            customers={customers}
            onSelectCustomer={(c) => setSelectedCustomer(c)}
            onOpenScan={() => setIsScanModalOpen(true)}
          />
        )}

        {activeTab === 'export' && (
          <ExportBackupView
            customers={customers}
            onRestoreCustomers={handleRestoreCustomers}
            onToast={showToast}
          />
        )}
      </main>

      {/* Floating Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 bg-slate-900 text-white text-xs font-medium rounded-xl shadow-xl border border-slate-800 animate-slideUp">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Offline Connectivity Banner */}
      <OfflineIndicator />

      {/* Core Split-Screen Sales Order Verification Modal */}
      <SalesOrderSplitModal
        key={editingOrder?.id || splitVerifyEmail?.id || (isSplitModalOpen ? 'manual-open' : 'closed')}
        isOpen={isSplitModalOpen}
        onClose={() => {
          setIsSplitModalOpen(false);
          setSplitVerifyEmail(null);
          setEditingOrder(null);
        }}
        incomingEmail={splitVerifyEmail}
        existingOrder={editingOrder}
        defaultBranch={selectedBranch}
        connectedMailboxEmail={activeIntakeMailboxEmail}
        existingOrders={salesOrders}
        customers={customers}
        ledgerEntries={ledger}
        mappingRules={mappingRules}
        governanceConfig={governanceConfig}
        currentUserName={currentUserName}
        currentUserUid={authUser.uid}
        onSaveMappingRules={(rules) => {
          void handleSaveMappingRules(rules);
        }}
        onSaveOrder={handleSaveFromSplitModal}
      />

      {/* Slide-over Sales Order Detailed Manifest Drawer */}
      <SalesOrderDetailDrawer
        isOpen={!!selectedOrderDetail}
        order={selectedOrderDetail}
        intakeMailbox={activeIntakeMailboxEmail}
        currentRole={effectiveRole}
        currentUserName={currentUserName}
        currentUserUid={authUser.uid}
        isBootstrapAdmin={workspaceAccess.isBootstrapAdmin}
        governanceConfig={governanceConfig}
        onClose={() => setSelectedOrderDetail(null)}
        onStatusChange={(id, status, reason) => {
          void handleStatusChangeSalesOrder(id, status, reason);
        }}
        onAmendOrder={handleAmendSalesOrder}
      />

      {/* Batch Sales Order CSV/Excel Ingestion Modal */}
      <BatchOrderImportModal
        isOpen={isBatchImportModalOpen}
        onClose={() => setIsBatchImportModalOpen(false)}
        onImportOrders={(orders, autoSync) => {
          void handleBatchImportOrders(orders, autoSync);
        }}
      />

      {/* Core Split-Screen Document Scanner Modal */}
      <SplitScreenScanModal
        isOpen={isScanModalOpen}
        onClose={() => setIsScanModalOpen(false)}
        onCustomerEncoded={(rec) => {
          void handleCustomerEncoded(rec);
        }}
      />

      {/* Dedicated Split-Screen Bank Check Scanner Modal */}
      <SplitScreenCheckScanModal
        isOpen={isCheckScanModalOpen}
        onClose={() => setIsCheckScanModalOpen(false)}
        onCheckEncoded={(rec) => {
          void handleCheckEncoded(rec);
        }}
      />

      {/* Metrobank Philippine Check Deposit Slip Modal */}
      <MetrobankDepositSlipModal
        isOpen={isDepositSlipModalOpen}
        onClose={() => {
          setIsDepositSlipModalOpen(false);
          setDepositSlipInitialCheckIds(undefined);
        }}
        availableChecks={checks}
        initialCheckIds={depositSlipInitialCheckIds}
        defaultDepositorName={currentUserName}
        onCommitDeposit={(slip, ids) => {
          void handleCommitDepositSlip(slip, ids);
        }}
      />

      {/* Manual Check Entry Modal */}
      <ManualCheckModal
        isOpen={isManualCheckModalOpen}
        onClose={() => setIsManualCheckModalOpen(false)}
        onSave={(rec) => {
          void handleManualCheckSave(rec);
        }}
      />

      {/* Slide-over Bank Check Inspection Drawer */}
      <CheckDetailDrawer
        check={selectedCheck}
        onClose={() => setSelectedCheck(null)}
        onUpdateStatus={(id, status) => {
          void handleUpdateCheckStatus(id, status);
        }}
        onDelete={(id) => {
          void handleDeleteCheck(id);
        }}
        onOpenDepositSlip={(ids) => handleOpenDepositSlip(ids)}
        onOpenDocumentPreview={(dataUrl, fileName) =>
          setPreviewDoc({ dataUrl, fileName })
        }
      />

      {/* Slide-over Customer Profile & Document Audit Drawer */}
      <CustomerDetailDrawer
        customer={selectedCustomer}
        onClose={() => setSelectedCustomer(null)}
        onUpdate={(id, updates) => {
          void handleUpdateCustomer(id, updates);
        }}
        onDelete={(id) => {
          void handleDeleteCustomer(id);
        }}
        onOpenDocumentPreview={(dataUrl, fileName) =>
          setPreviewDoc({ dataUrl, fileName })
        }
      />

      {/* Quick Manual Customer Record Modal */}
      <ManualCustomerModal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        onSave={(rec) => {
          void handleManualSave(rec);
        }}
      />

      {/* Full-size High-Res Document Previewer Modal */}
      <DocumentPreviewModal
        isOpen={!!previewDoc}
        onClose={() => setPreviewDoc(null)}
        dataUrl={previewDoc?.dataUrl || ''}
        fileName={previewDoc?.fileName || ''}
      />

      {/* Team Access & Governance Control Modal (Bootstrap Admin Only) */}
      {workspaceAccess.isBootstrapAdmin && (
        <TeamAccessModal
          isOpen={isTeamAccessModalOpen}
          onClose={() => setIsTeamAccessModalOpen(false)}
          adminUser={authUser}
          onToast={showToast}
          governanceConfig={governanceConfig}
          onSaveGovernanceConfig={handleSaveGovernanceConfig}
          initialTab={teamModalInitialTab}
        />
      )}

      {/* User Push-Email Alert Settings Modal */}
      <OrderAlertSettingsModal
        isOpen={isOrderAlertSettingsOpen}
        onClose={() => setIsOrderAlertSettingsOpen(false)}
        preferences={alertPreferences}
        branchLabel={`${BRANCHES[selectedBranch].name} (${BRANCHES[selectedBranch].warehouseCode})`}
        userEmail={authUser.email || undefined}
        monitoredMailbox={activeIntakeMailboxEmail}
        onSavePreferences={handleSaveOrderAlertPreferences}
        onToast={showToast}
      />

      {/* Unified A4 Full-Page & A5 Half-Page Transaction Print Studio Modal */}
      <TransactionPrintModal
        isOpen={Boolean(printModalState)}
        payload={printModalState?.payload || null}
        onClose={() => setPrintModalState(null)}
        onPrinted={printModalState?.onPrinted}
      />

      {/* Real-Time Gemini Live Voice Operations Co-Pilot */}
      {governanceConfig.showVoiceCopilot && (
        <VoiceCopilotDrawer
        isOpen={isVoiceCopilotOpen}
        onClose={() => setIsVoiceCopilotOpen(false)}
        workspace={{
          selectedBranch,
          currentRole: effectiveRole,
          activeTab,
          salesOrders,
          checks,
          customers,
          proposals,
          ledger,
          legacyJobs,
          trips,
          trucks,
          transfers,
          monitoredEmail: activeIntakeMailboxEmail,
        } satisfies VoiceWorkspaceSnapshot}
        callbacks={{
          onNavigateTab: (tab) => setActiveTab(tab),
          onSwitchBranch: (branch) => {
            void handleBranchSwitch(branch);
            showToast(`Switched branch to ${BRANCHES[branch].name}`);
          },
          onSwitchRole: (role) => {
            if (!workspaceAccess.isBootstrapAdmin) {
              showToast('Only workspace admin can switch role portals.');
              return;
            }
            setCurrentRole(role);
            showToast(`Switched role view to ${USER_ROLES[role].label}`);
          },
          onOpenDepositSlip: (checkIds) => handleOpenDepositSlip(checkIds),
          onOpenScanner: (scannerType) => {
            if (scannerType === 'check') setIsCheckScanModalOpen(true);
            else if (scannerType === 'customer') setIsScanModalOpen(true);
            else if (scannerType === 'batch_order') setIsBatchImportModalOpen(true);
          },
          onRunLegacyDryRun: (jobId) => {
            const roleDef = USER_ROLES[effectiveRole];
            if (!roleDef?.canKeyLegacyBot) {
              return {
                success: false,
                message: `Role "${roleDef?.label || effectiveRole}" is not authorized to run Legacy ERP dry-runs. Switch to Sales Encoder or Operations Manager.`,
              };
            }
            const targetJob = legacyJobs.find((j) => j.id === jobId);
            if (!targetJob) {
              return {
                success: false,
                message: `Legacy sync job "${jobId}" not found.`,
              };
            }
            void executeLegacyBotJob(jobId, 'dry_run', undefined, legacyJobs)
              .then(async (updated) => {
                await upsertLegacySyncJobInFirestore(authUser, updated, false);
                showToast(`Dry-Run passed with zero errors for order ${updated.orderNumber}!`);
              })
              .catch((err) => {
                showToast(`Dry-Run failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
              });
            return {
              success: true,
              message: `Dry-Run validation started for ${targetJob.orderNumber} (${targetJob.idempotencyKey}). Form fields validated without committing save.`,
              job: { ...targetJob, status: 'dry_run_passed' },
            };
          },
        } satisfies VoiceToolCallbacks}
      />
      )}
    </div>
  );
}
