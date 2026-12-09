/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Mail,
  RefreshCw,
  Plus,
  FileCheck2,
  CheckCircle2,
  Clock,
  Download,
  Search,
  Filter,
  Eye,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  AlertCircle,
  AlertTriangle,
  Ban,
  TrendingUp,
  Package,
  Layers,
  Sparkles,
  LogIn,
  LogOut,
  Building,
  FileSpreadsheet,
  FileBarChart2,
  BellRing,
  BellOff,
  SlidersHorizontal,
  Send,
  X,
  ArrowLeftRight,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Archive,
  Wand2,
  Settings2,
} from 'lucide-react';
import { BranchId, BRANCHES, UserRole } from '../types/branchesAndRoles';
import {
  DEFAULT_WORKSPACE_GOVERNANCE,
  EmailAttachmentInfo,
  InboundEmailArchiveRecord,
  LearnedMappingRule,
  SalesOrder,
  IncomingSalesOrderEmail,
  WorkspaceGovernanceConfig,
} from '../types/salesOrder';
import { CustomerRecord } from '../types/customer';
import {
  fetchGmailSalesOrders,
  reanalyzeEmailAttachment,
  DEFAULT_MONITORED_MAILBOX_LABEL,
} from '../services/gmailSalesOrders';
import {
  formatAttachmentSize,
  SUPPORTED_ATTACHMENT_FORMATS_LABEL,
} from '../utils/emailAttachmentUtils';
import { exportSalesOrdersToCSV, exportSalesOrdersToJSON } from '../utils/salesOrderStorage';
import { evaluateSenderTrust } from '../utils/senderSecurity';
import { getOrderStatusMeta } from '../utils/orderValidationEngine';
import {
  ConnectedGmailMailbox,
  connectGmailMailboxAccount,
  disconnectGmailMailbox,
  getCachedAccessToken,
  getConnectedGmailMailbox,
  subscribeToGmailMailboxChanges,
  updateConnectedGmailMailboxEmail,
} from '../services/googleAuth';
import { OrderSummaryReportView } from './OrderSummaryReportView';
import { ConfirmAlertEmailModal } from './ConfirmAlertEmailModal';
import {
  buildSalesOrderAlertEmailPayload,
  DEFAULT_ORDER_ALERT_PREFERENCES,
  detectNewIncomingSalesOrders,
  resolveMonitoredMailboxLabel,
  SalesOrderAlertEmailPayload,
  SalesOrderAlertPreferences,
  triggerBrowserOrderNotification,
} from '../utils/orderAlertService';

interface SalesOrdersViewProps {
  salesOrders: SalesOrder[];
  customers?: CustomerRecord[];
  inboundEmails?: InboundEmailArchiveRecord[];
  mappingRules?: LearnedMappingRule[];
  governanceConfig?: WorkspaceGovernanceConfig;
  currentBranch?: BranchId;
  currentRole?: UserRole;
  isBootstrapAdmin?: boolean;
  currentUserName?: string;
  alertPreferences?: SalesOrderAlertPreferences;
  onQuickToggleAlerts?: (enabled: boolean) => Promise<void>;
  onOpenAlertSettings?: () => void;
  onOpenGovernanceSettings?: () => void;
  onArchiveInboundEmails?: (
    emails: IncomingSalesOrderEmail[],
    customers: CustomerRecord[]
  ) => void;
  onUpdateSenderTrust?: (
    email: { id: string; fromEmail: string; fromName: string; subject: string; receivedAt: string; snippet?: string; bodyText?: string; targetMailbox?: string; attachmentNames?: string[]; confidenceScore?: number },
    nextTrust: 'staff_approved' | 'quarantined'
  ) => void;
  onDeleteMappingRule?: (ruleId: string) => void;
  onAddSalesOrder: (order: SalesOrder) => void;
  onUpdateSalesOrder: (order: SalesOrder) => void;
  onDeleteSalesOrder: (orderId: string) => void;
  onOpenSplitVerify: (email: IncomingSalesOrderEmail) => void;
  onOpenOrderDetail: (order: SalesOrder) => void;
  onOpenManualCreate: () => void;
  onOpenBatchImport: () => void;
  onToast?: (message: string) => void;
}

type SalesOrdersSubView = 'intake_ledger' | 'email_archive' | 'mapping_rules' | 'summary_report';

export const SalesOrdersView: React.FC<SalesOrdersViewProps> = ({
  salesOrders,
  customers = [],
  inboundEmails = [],
  mappingRules = [],
  governanceConfig = DEFAULT_WORKSPACE_GOVERNANCE,
  currentBranch = 'davao_main',
  currentRole = 'encoder',
  isBootstrapAdmin = false,
  currentUserName,
  alertPreferences = DEFAULT_ORDER_ALERT_PREFERENCES,
  onQuickToggleAlerts,
  onOpenAlertSettings,
  onOpenGovernanceSettings,
  onArchiveInboundEmails,
  onUpdateSenderTrust,
  onDeleteMappingRule,
  onDeleteSalesOrder,
  onOpenSplitVerify,
  onOpenOrderDetail,
  onOpenManualCreate,
  onOpenBatchImport,
  onToast,
}) => {
  const [subView, setSubView] = useState<SalesOrdersSubView>('intake_ledger');
  const [incomingEmails, setIncomingEmails] = useState<IncomingSalesOrderEmail[]>([]);
  const [isLoadingEmails, setIsLoadingEmails] = useState(false);
  const [connectedMailbox, setConnectedMailbox] = useState<ConnectedGmailMailbox | null>(
    () => getConnectedGmailMailbox()
  );
  const [isLiveConnection, setIsLiveConnection] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [isTogglingAlerts, setIsTogglingAlerts] = useState(false);
  const [pendingAlertOrders, setPendingAlertOrders] = useState<IncomingSalesOrderEmail[]>([]);
  const [confirmEmailAlertPayload, setConfirmEmailAlertPayload] =
    useState<SalesOrderAlertEmailPayload | null>(null);
  const [confirmEmailAlertOrders, setConfirmEmailAlertOrders] = useState<IncomingSalesOrderEmail[]>(
    []
  );

  // Filters for the Encoded Orders Ledger
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [encodedEmailIds, setEncodedEmailIds] = useState<Set<string>>(new Set());
  const [reanalyzingKey, setReanalyzingKey] = useState<string | null>(null);

  // Baseline tracker so only newly captured incoming orders trigger alerts
  const hasBaselineSyncRef = useRef<boolean>(false);
  const seenEmailIdsRef = useRef<Set<string>>(new Set());
  const encodedEmailIdsRef = useRef<Set<string>>(new Set());
  const alertPrefsRef = useRef<SalesOrderAlertPreferences>(alertPreferences);
  const currentBranchRef = useRef<BranchId>(currentBranch);
  const connectedMailboxEmailRef = useRef<string>(connectedMailbox?.email || '');
  const lastSyncedMailboxEmailRef = useRef<string>('');
  const customersRef = useRef<CustomerRecord[]>(customers);
  const onArchiveInboundEmailsRef = useRef(onArchiveInboundEmails);

  const activeMailboxEmail = connectedMailbox?.email || '';
  const activeMailboxLabel = activeMailboxEmail || DEFAULT_MONITORED_MAILBOX_LABEL;

  useEffect(() => {
    alertPrefsRef.current = alertPreferences;
  }, [alertPreferences]);

  useEffect(() => {
    currentBranchRef.current = currentBranch;
  }, [currentBranch]);

  useEffect(() => {
    connectedMailboxEmailRef.current = connectedMailbox?.email || '';
  }, [connectedMailbox]);

  useEffect(() => {
    customersRef.current = customers;
  }, [customers]);

  useEffect(() => {
    onArchiveInboundEmailsRef.current = onArchiveInboundEmails;
  }, [onArchiveInboundEmails]);

  // Sync encoded status with existing orders
  useEffect(() => {
    const ids = new Set<string>();
    salesOrders.forEach((so) => {
      if (so.sourceEmailId) ids.add(so.sourceEmailId);
    });
    encodedEmailIdsRef.current = ids;
    setEncodedEmailIds(ids);
  }, [salesOrders]);

  const openConfirmAlertForOrders = useCallback(
    (ordersToAlert: IncomingSalesOrderEmail[]) => {
      if (ordersToAlert.length === 0) return;
      const branch = BRANCHES[currentBranchRef.current];
      const mailboxForAlert = resolveMonitoredMailboxLabel(
        ordersToAlert[0]?.targetMailbox || connectedMailboxEmailRef.current
      );
      const payload = buildSalesOrderAlertEmailPayload(
        alertPrefsRef.current.recipientEmail || connectedMailboxEmailRef.current,
        ordersToAlert,
        {
          monitoredMailbox: mailboxForAlert,
          branchLabel: `${branch.name} (${branch.warehouseCode})`,
        }
      );
      setConfirmEmailAlertOrders(ordersToAlert);
      setConfirmEmailAlertPayload(payload);
    },
    []
  );

  const handleRefreshEmails = useCallback(async (isAutoPoll = false) => {
    if (!isAutoPoll) {
      setIsLoadingEmails(true);
      setSyncMessage(null);
    }
    try {
      const mailbox = getConnectedGmailMailbox();
      const token = mailbox?.accessToken || getCachedAccessToken();
      if (!token) {
        setIncomingEmails([]);
        setIsLiveConnection(false);
        if (!isAutoPoll) {
          setSyncMessage(
            'Click "Connect Google Account" to authorize any Gmail or Google Workspace inbox for live PO sync.'
          );
        }
        return;
      }

      const res = await fetchGmailSalesOrders(token, mailbox?.email, {
        defaultBranch: currentBranchRef.current,
      });
      const resolvedEmail = res.connectedEmail || mailbox?.email || '';
      if (resolvedEmail) {
        updateConnectedGmailMailboxEmail(resolvedEmail);
      }

      // If switched to a different Google account, reset the baseline tracker cleanly
      if (
        resolvedEmail &&
        lastSyncedMailboxEmailRef.current &&
        lastSyncedMailboxEmailRef.current.toLowerCase() !== resolvedEmail.toLowerCase()
      ) {
        hasBaselineSyncRef.current = false;
        seenEmailIdsRef.current.clear();
        setPendingAlertOrders([]);
      }
      if (resolvedEmail) {
        lastSyncedMailboxEmailRef.current = resolvedEmail;
      }

      const displayMailbox = resolvedEmail || DEFAULT_MONITORED_MAILBOX_LABEL;
      setIncomingEmails(res.emails);
      setIsLiveConnection(res.isLive);

      if (res.isLive && res.emails.length > 0) {
        onArchiveInboundEmailsRef.current?.(res.emails, customersRef.current);
      }

      if (res.isLive) {
        if (!hasBaselineSyncRef.current) {
          // Initialize baseline on first sync so historic messages don't fire false alerts
          res.emails.forEach((em) => seenEmailIdsRef.current.add(em.id));
          hasBaselineSyncRef.current = true;
        } else {
          const newlyCaptured = detectNewIncomingSalesOrders(
            seenEmailIdsRef.current,
            res.emails,
            encodedEmailIdsRef.current
          );
          res.emails.forEach((em) => seenEmailIdsRef.current.add(em.id));

          if (newlyCaptured.length > 0 && alertPrefsRef.current.enabled) {
            if (alertPrefsRef.current.browserPushEnabled) {
              triggerBrowserOrderNotification(newlyCaptured, displayMailbox);
            }
            if (alertPrefsRef.current.emailAlertsEnabled) {
              setPendingAlertOrders((prev) => {
                const existingIds = new Set(prev.map((o) => o.id));
                const merged = [...prev];
                for (const order of newlyCaptured) {
                  if (!existingIds.has(order.id)) merged.push(order);
                }
                return merged;
              });
              openConfirmAlertForOrders(newlyCaptured);
            }
            onToast?.(
              `Captured ${newlyCaptured.length} new incoming sales ${
                newlyCaptured.length === 1 ? 'order' : 'orders'
              } from ${displayMailbox}.`
            );
          }
        }
      }

      if (res.error) {
        setSyncMessage(res.error);
      } else if (res.isLive && !isAutoPoll) {
        const attachmentPart =
          res.attachmentPoCount && res.attachmentPoCount > 0
            ? ` (${res.attachmentPoCount} extracted from PO ${
                res.attachmentPoCount === 1 ? 'attachment' : 'attachments'
              })`
            : '';
        const skippedPart =
          res.skippedNonPoCount && res.skippedNonPoCount > 0
            ? ` · ${res.skippedNonPoCount} non-PO ${
                res.skippedNonPoCount === 1 ? 'email' : 'emails'
              } filtered out`
            : '';
        const quotaPart = res.quotaWarning ? ` Note: ${res.quotaWarning}` : '';
        setSyncMessage(
          `Synced ${res.emails.length} Purchase Order ${
            res.emails.length === 1 ? 'email' : 'emails'
          }${attachmentPart} from ${displayMailbox}${skippedPart}.${quotaPart}`
        );
      }
    } catch (err: any) {
      console.error('Error refreshing emails:', err);
      if (!isAutoPoll) {
        setIncomingEmails([]);
        setIsLiveConnection(false);
        setSyncMessage(err?.message || 'Failed to refresh live Gmail inbox.');
      }
    } finally {
      if (!isAutoPoll) {
        setIsLoadingEmails(false);
      }
    }
  }, [onToast, openConfirmAlertForOrders]);

  // Listen for connected Gmail mailbox changes (any Google account)
  useEffect(() => {
    let previousToken: string | null = null;
    const unsubscribe = subscribeToGmailMailboxChanges((mailbox) => {
      setConnectedMailbox(mailbox);
      const nextToken = mailbox?.accessToken || null;
      if (nextToken && nextToken !== previousToken) {
        previousToken = nextToken;
        void handleRefreshEmails(false);
      } else if (!nextToken) {
        previousToken = null;
        setIsLiveConnection(false);
        setIncomingEmails([]);
        hasBaselineSyncRef.current = false;
        seenEmailIdsRef.current.clear();
        lastSyncedMailboxEmailRef.current = '';
        setPendingAlertOrders([]);
      }
    });
    return () => unsubscribe();
  }, [handleRefreshEmails]);

  // Automatic background polling for incoming sales orders when push-email alerts are active
  useEffect(() => {
    if (
      !isLiveConnection ||
      !alertPreferences.enabled ||
      alertPreferences.monitorIntervalMinutes <= 0
    ) {
      return;
    }

    const intervalMs = alertPreferences.monitorIntervalMinutes * 60 * 1000;
    const timer = window.setInterval(() => {
      if (getCachedAccessToken()) {
        void handleRefreshEmails(true);
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [
    isLiveConnection,
    alertPreferences.enabled,
    alertPreferences.monitorIntervalMinutes,
    handleRefreshEmails,
  ]);

  const handleToggleAlertsInline = async () => {
    if (!onQuickToggleAlerts || isTogglingAlerts) return;
    setIsTogglingAlerts(true);
    try {
      await onQuickToggleAlerts(!alertPreferences.enabled);
    } finally {
      setIsTogglingAlerts(false);
    }
  };

  const handleConnectGoogleMailbox = async () => {
    try {
      setIsLoadingEmails(true);
      const res = await connectGmailMailboxAccount();
      if (res) {
        hasBaselineSyncRef.current = false;
        seenEmailIdsRef.current.clear();
        setPendingAlertOrders([]);
        setSyncMessage(
          `Connected to ${res.email || DEFAULT_MONITORED_MAILBOX_LABEL}. Live Gmail intake active.`
        );
      } else {
        setSyncMessage(
          'Google account picker was closed. Click "Connect Google Account" when ready to sync any Gmail inbox.'
        );
      }
    } catch (err: any) {
      const msg = err?.message || 'Google account connection could not be completed.';
      console.warn('Gmail mailbox connection notice:', msg);
      setSyncMessage(msg);
    } finally {
      setIsLoadingEmails(false);
    }
  };

  const handleDisconnectMailbox = () => {
    disconnectGmailMailbox();
    setIsLiveConnection(false);
    setIncomingEmails([]);
    setPendingAlertOrders([]);
    setSyncMessage(
      'Disconnected Gmail intake mailbox. Click "Connect Google Account" to link any Google inbox.'
    );
  };

  const handleRetryAttachmentScan = async (
    email: IncomingSalesOrderEmail,
    attachment: EmailAttachmentInfo
  ) => {
    const key = `${email.id}:${attachment.attachmentId}`;
    if (reanalyzingKey) return;
    setReanalyzingKey(key);
    try {
      const mailbox = getConnectedGmailMailbox();
      const token = mailbox?.accessToken || getCachedAccessToken();
      const result = await reanalyzeEmailAttachment(
        token,
        email,
        attachment,
        currentBranchRef.current
      );
      setIncomingEmails((prev) =>
        prev.map((item) => (item.id === email.id ? result.updatedEmail : item))
      );
      if (result.error) {
        onToast?.(result.error);
      } else if (result.updatedEmail.primaryPoAttachment?.attachmentId === attachment.attachmentId) {
        onToast?.(
          `Extracted Purchase Order from "${attachment.fileName}". Ready for Split-Screen Review (Gate 1).`
        );
      } else {
        onToast?.(
          `"${attachment.fileName}" was analyzed and classified as non-Purchase Order.`
        );
      }
    } finally {
      setReanalyzingKey(null);
    }
  };

  // Filtered orders (by name, company, transaction number, SKU, or notes)
  const filteredOrders = salesOrders.filter((order) => {
    const matchesStatus = statusFilter === 'all' || order.status === statusFilter;
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      order.orderNumber.toLowerCase().includes(q) ||
      (order.clientPoNumber && order.clientPoNumber.toLowerCase().includes(q)) ||
      order.clientCompany.toLowerCase().includes(q) ||
      order.clientName.toLowerCase().includes(q) ||
      order.clientEmail.toLowerCase().includes(q) ||
      (order.clientPhone && order.clientPhone.toLowerCase().includes(q)) ||
      (order.paymentTerms && order.paymentTerms.toLowerCase().includes(q)) ||
      (order.deliveryAddress && order.deliveryAddress.toLowerCase().includes(q)) ||
      (order.city && order.city.toLowerCase().includes(q)) ||
      (order.notes && order.notes.toLowerCase().includes(q)) ||
      order.totalAmount.toString().includes(q) ||
      order.lineItems.some((item) =>
        item.itemCode.toLowerCase().includes(q) || item.description.toLowerCase().includes(q)
      );
    return matchesStatus && matchesSearch;
  });

  // Filtered inbound emails (by name, company, PO#, or body)
  const filteredIncomingEmails = useMemo(() => {
    if (!searchQuery.trim()) return incomingEmails;
    const q = searchQuery.toLowerCase().trim();
    return incomingEmails.filter((email) => {
      const suggested = email.suggestedOrder || {};
      return (
        email.fromName.toLowerCase().includes(q) ||
        email.fromEmail.toLowerCase().includes(q) ||
        email.subject.toLowerCase().includes(q) ||
        (email.snippet && email.snippet.toLowerCase().includes(q)) ||
        (email.bodyText && email.bodyText.toLowerCase().includes(q)) ||
        (email.attachmentName && email.attachmentName.toLowerCase().includes(q)) ||
        (email.attachments &&
          email.attachments.some((att) => att.fileName.toLowerCase().includes(q))) ||
        (suggested.clientCompany && suggested.clientCompany.toLowerCase().includes(q)) ||
        (suggested.clientName && suggested.clientName.toLowerCase().includes(q)) ||
        (suggested.clientPoNumber && suggested.clientPoNumber.toLowerCase().includes(q)) ||
        (suggested.lineItems &&
          suggested.lineItems.some(
            (item) => item.itemCode.toLowerCase().includes(q) || item.description.toLowerCase().includes(q)
          ))
      );
    });
  }, [incomingEmails, searchQuery]);

  // Evaluate sender fraud / domain trust for every incoming email
  const senderTrustMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateSenderTrust>>();
    for (const em of incomingEmails) {
      map.set(em.id, evaluateSenderTrust(em.fromEmail, em.fromName, customers, inboundEmails));
    }
    return map;
  }, [incomingEmails, customers, inboundEmails]);

  // Calculate Metrics
  const totalOrdersCount = salesOrders.length;
  const totalRevenue = salesOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
  const pendingOrdersCount = salesOrders.filter(
    (o) => o.status === 'pending_review' || o.status === 'encoded' || o.status === 'on_credit_hold'
  ).length;
  const avgOrderValue = totalOrdersCount > 0 ? totalRevenue / totalOrdersCount : 0;
  const canEditGovernance =
    isBootstrapAdmin || currentRole === 'admin' || currentRole === 'manager' || currentRole === 'executive';

  const statusFilterOptions = (
    <>
      <option value="all">All Statuses ({salesOrders.length})</option>
      <option value="pending_review">In Review (Gate 1)</option>
      <option value="encoded">Encoded (Awaiting Approval)</option>
      <option value="on_credit_hold">On Credit Hold</option>
      <option value="approved">Approved (Stock Reserved)</option>
      <option value="queued_legacy">Queued for NOAH</option>
      <option value="keyed_confirmed">Keyed &amp; Confirmed (NOAH)</option>
      <option value="failed_keying">Failed Keying</option>
      <option value="dispatched">Picked &amp; Dispatched</option>
      <option value="delivered">Delivered (POD)</option>
      <option value="invoiced">Invoiced (AR Posted)</option>
      <option value="fulfilled">Paid &amp; Closed</option>
      <option value="rejected">Rejected</option>
      <option value="cancelled">Cancelled</option>
    </>
  );

  return (
    <div className="space-y-6">
      {/* Sub-view Switcher within Sales Orders Tab */}
      <div className="bg-white rounded-2xl border border-slate-200 p-2 sm:px-4 sm:py-2.5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Sales Orders Views"
          className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-xl border border-slate-200 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'intake_ledger'}
            onClick={() => setSubView('intake_ledger')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              subView === 'intake_ledger'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileCheck2 className="w-4 h-4 text-blue-600" />
            <span>Intake &amp; Orders Ledger</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subView === 'email_archive'}
            onClick={() => setSubView('email_archive')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              subView === 'email_archive'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Archive className="w-4 h-4 text-indigo-600" />
            <span>Email Archive ({inboundEmails.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subView === 'mapping_rules'}
            onClick={() => setSubView('mapping_rules')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              subView === 'mapping_rules'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Wand2 className="w-4 h-4 text-purple-600" />
            <span>Learned Mappings ({mappingRules.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subView === 'summary_report'}
            onClick={() => setSubView('summary_report')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              subView === 'summary_report'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileBarChart2 className="w-4 h-4 text-emerald-600" />
            <span>Order Summary Report</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 px-2 text-xs text-slate-500">
          {canEditGovernance && onOpenGovernanceSettings && (
            <button
              type="button"
              onClick={onOpenGovernanceSettings}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 font-semibold text-xs transition-colors cursor-pointer"
              title="Configure Peso Approval Thresholds, Price Tolerance & Module Visibility"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>
                Rules: Mgr ₱{(governanceConfig.managerApprovalThreshold / 1000).toFixed(0)}k / Exec ₱
                {(governanceConfig.executiveApprovalThreshold / 1000).toFixed(0)}k
              </span>
            </button>
          )}
          <div className="flex items-center gap-1.5">
            <Building className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="font-semibold text-slate-800">
              {BRANCHES[currentBranch].name} ({BRANCHES[currentBranch].warehouseCode})
            </span>
          </div>
        </div>
      </div>

      {subView === 'summary_report' ? (
        <OrderSummaryReportView
          salesOrders={salesOrders}
          currentBranch={currentBranch}
          currentUserName={currentUserName}
          onOpenOrderDetail={onOpenOrderDetail}
          onToast={onToast}
        />
      ) : subView === 'email_archive' ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-6 border-b border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Archive className="w-5 h-5 text-indigo-600" />
                <h2 className="text-lg font-bold text-slate-900">Raw Inbound Email Audit Archive</h2>
                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-indigo-100 text-indigo-800">
                  {inboundEmails.length} Archived
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Every synced PO email is persisted to Firestore before encoding so nothing is lost, duplicates are caught, and sender trust decisions are audited.
              </p>
            </div>
          </div>
          {inboundEmails.length === 0 ? (
            <div className="p-10 text-center text-slate-500 text-xs space-y-2">
              <Archive className="w-8 h-8 mx-auto text-slate-300" />
              <p className="font-medium">No inbound PO emails archived yet.</p>
              <p className="text-slate-400">Sync a connected Gmail mailbox to automatically archive incoming PO emails.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Received</th>
                    <th className="py-3 px-4">Sender &amp; Domain</th>
                    <th className="py-3 px-4">Subject &amp; Attachments</th>
                    <th className="py-3 px-4">Sender Trust</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inboundEmails.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {new Date(rec.receivedAt).toLocaleString('en-PH', {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{rec.fromName}</div>
                        <div className="text-[11px] font-mono text-slate-500">{rec.fromEmail}</div>
                      </td>
                      <td className="py-3 px-4 max-w-sm">
                        <div className="font-medium text-slate-800 truncate">{rec.subject}</div>
                        {rec.attachmentNames && rec.attachmentNames.length > 0 && (
                          <div className="text-[11px] text-indigo-600 mt-0.5 truncate">
                            Files: {rec.attachmentNames.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                            rec.senderTrustStatus === 'verified'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : rec.senderTrustStatus === 'staff_approved'
                              ? 'bg-blue-50 text-blue-800 border-blue-200'
                              : rec.senderTrustStatus === 'lookalike_warning'
                              ? 'bg-rose-50 text-rose-800 border-rose-200'
                              : rec.senderTrustStatus === 'quarantined'
                              ? 'bg-slate-200 text-slate-700 border-slate-300'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {rec.senderTrustStatus.replace(/_/g, ' ')}
                        </span>
                        {rec.verifiedBy && (
                          <div className="text-[10px] text-slate-400 mt-0.5">by {rec.verifiedBy}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium text-[11px]">
                          {rec.extractionStatus}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {onUpdateSenderTrust && (
                          <div className="inline-flex items-center gap-1.5">
                            {rec.senderTrustStatus !== 'staff_approved' && rec.senderTrustStatus !== 'verified' && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateSenderTrust(
                                    {
                                      id: rec.gmailMessageId,
                                      fromEmail: rec.fromEmail,
                                      fromName: rec.fromName,
                                      subject: rec.subject,
                                      receivedAt: rec.receivedAt,
                                      snippet: rec.snippet,
                                      bodyText: rec.bodyTextPreview,
                                      targetMailbox: rec.targetMailbox,
                                      attachmentNames: rec.attachmentNames,
                                      confidenceScore: rec.confidenceScore,
                                    },
                                    'staff_approved'
                                  )
                                }
                                className="px-2 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-semibold text-[11px] cursor-pointer"
                              >
                                Trust Sender
                              </button>
                            )}
                            {rec.senderTrustStatus !== 'quarantined' && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateSenderTrust(
                                    {
                                      id: rec.gmailMessageId,
                                      fromEmail: rec.fromEmail,
                                      fromName: rec.fromName,
                                      subject: rec.subject,
                                      receivedAt: rec.receivedAt,
                                      snippet: rec.snippet,
                                      bodyText: rec.bodyTextPreview,
                                      targetMailbox: rec.targetMailbox,
                                      attachmentNames: rec.attachmentNames,
                                      confidenceScore: rec.confidenceScore,
                                    },
                                    'quarantined'
                                  )
                                }
                                className="px-2 py-1 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-[11px] cursor-pointer"
                              >
                                Quarantine
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : subView === 'mapping_rules' ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-6 border-b border-slate-200 bg-slate-50/50">
            <div className="flex items-center gap-2">
              <Wand2 className="w-5 h-5 text-purple-600" />
              <h2 className="text-lg font-bold text-slate-900">Learned SKU, UOM &amp; Ship-To Mappings</h2>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-purple-100 text-purple-800">
                {mappingRules.length} Rules
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Automatically learned whenever staff correct a client&apos;s raw SKU code, unit of measure, or delivery address during Split-Screen Verification. Future POs from the same client auto-apply these rules.
            </p>
          </div>
          {mappingRules.length === 0 ? (
            <div className="p-10 text-center text-slate-500 text-xs space-y-2">
              <Wand2 className="w-8 h-8 mx-auto text-slate-300" />
              <p className="font-medium">No learned mapping rules yet.</p>
              <p className="text-slate-400">
                Edit a SKU, UOM, or ship-to address in Split-Screen Verification and save — PrimeFlow will remember it for the next PO.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Client Company</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Client Raw Value</th>
                    <th className="py-3 px-4">Mapped PCMC Value</th>
                    <th className="py-3 px-4">Learned By</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {mappingRules.map((rule) => (
                    <tr key={rule.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-semibold text-slate-900">{rule.clientCompany}</td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold uppercase bg-purple-50 text-purple-800 border border-purple-200">
                          {rule.ruleType.replace('_', '-')}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">{rule.sourceValue}</td>
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold text-emerald-700">{rule.targetValue}</div>
                        {rule.targetDescription && (
                          <div className="text-[11px] text-slate-500">{rule.targetDescription}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-500">{rule.learnedBy || 'Staff'}</td>
                      <td className="py-3 px-4 text-right">
                        {onDeleteMappingRule && (
                          <button
                            type="button"
                            onClick={() => onDeleteMappingRule(rule.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                            title="Delete learned mapping rule"
                            aria-label={`Delete mapping ${rule.sourceValue}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <>
      {/* Top Search Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search sales orders by client name, company, SO #, PO #, SKU, or transaction..."
              className="w-full pl-10 pr-9 py-2.5 text-xs sm:text-sm bg-slate-50 hover:bg-white focus:bg-white border border-slate-300 focus:border-blue-600 rounded-xl transition-all outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-900 placeholder:text-slate-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded-md cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* Status Filter */}
            <div className="flex items-center gap-1.5 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-medium text-slate-500">Status:</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-transparent font-semibold text-slate-800 outline-none cursor-pointer"
              >
                {statusFilterOptions}
              </select>
            </div>

            {searchQuery && (
              <span className="px-2.5 py-1.5 bg-blue-50 text-blue-700 text-xs font-semibold rounded-lg border border-blue-100 whitespace-nowrap">
                {filteredOrders.length} {filteredOrders.length === 1 ? 'order' : 'orders'} found
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Prime Choice Marketing Header & Integration Controls */}
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white rounded-2xl p-6 sm:p-8 shadow-xl border border-slate-800">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                Prime Choice Marketing Corporation
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> Auto-Capture Engine Active
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Sales Order Intake & Email Encoding
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              {activeMailboxEmail ? (
                <>
                  Automated ingestion of client Purchase Orders sent to{' '}
                  <strong className="text-white underline decoration-blue-400 font-mono">
                    {activeMailboxEmail}
                  </strong>
                  . Inspects both email bodies and attached files ({SUPPORTED_ATTACHMENT_FORMATS_LABEL}) to extract line items, quantities, and 12% VAT into verified Sales Orders.
                </>
              ) : (
                <>
                  Automated ingestion of client Purchase Orders from{' '}
                  <strong className="text-white underline decoration-blue-400">
                    any connected Google or Gmail account
                  </strong>
                  . Inspects email bodies and attached files ({SUPPORTED_ATTACHMENT_FORMATS_LABEL}) for split-screen verification and auto-encoding.
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {connectedMailbox ? (
              <div className="flex items-center gap-2 bg-slate-800/80 px-3.5 py-2 rounded-xl border border-slate-700">
                <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></div>
                <div className="text-xs">
                  <div className="font-semibold text-white">{connectedMailbox.displayName || 'Connected Mailbox'}</div>
                  <div className="text-slate-300 text-[11px] font-mono">{activeMailboxLabel}</div>
                </div>
                <button
                  onClick={handleConnectGoogleMailbox}
                  disabled={isLoadingEmails}
                  type="button"
                  className="ml-2 px-2.5 py-1 text-[11px] font-semibold bg-slate-700 hover:bg-blue-600 text-slate-100 rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  title="Switch to a different Google / Gmail account for Email Intake"
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  <span>Switch Account</span>
                </button>
                <button
                  onClick={handleDisconnectMailbox}
                  type="button"
                  className="p-1 text-slate-400 hover:text-rose-400 rounded transition-colors cursor-pointer"
                  title="Disconnect Gmail intake mailbox (keeps ERP session signed in)"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                onClick={handleConnectGoogleMailbox}
                disabled={isLoadingEmails}
                type="button"
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-medium text-xs flex items-center gap-2 shadow-lg shadow-blue-600/30 transition-all cursor-pointer disabled:opacity-50"
              >
                <LogIn className="w-4 h-4" />
                <span>Connect Google Account</span>
              </button>
            )}

            <button
              onClick={() => handleRefreshEmails()}
              disabled={isLoadingEmails}
              type="button"
              className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-medium text-xs flex items-center gap-2 border border-slate-700 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isLoadingEmails ? 'animate-spin text-blue-400' : ''}`} />
              <span>{isLoadingEmails ? 'Syncing...' : 'Sync Inbox'}</span>
            </button>

            <button
              onClick={onOpenBatchImport}
              type="button"
              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-medium text-xs flex items-center gap-2 shadow-lg shadow-blue-600/30 transition-all cursor-pointer"
              title="Batch import multiple sales orders from CSV or Excel exports"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Batch Import CSV</span>
            </button>

            <button
              onClick={onOpenManualCreate}
              type="button"
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-medium text-xs flex items-center gap-2 shadow-lg shadow-emerald-600/30 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Encode Order Manually</span>
            </button>
          </div>
        </div>

        {/* Sync message banner */}
        {syncMessage && (
          <div className="mt-4 px-3.5 py-2 bg-slate-800/60 border border-slate-700/60 rounded-lg text-xs text-slate-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-blue-400 shrink-0" />
            <span>{syncMessage}</span>
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Sales Orders</p>
            <p className="text-2xl font-bold text-slate-900 mt-1">{totalOrdersCount}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Recorded in Prime Choice Ledger</p>
          </div>
          <div className="p-3 bg-blue-50 text-blue-600 rounded-xl">
            <Layers className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Order Volume</p>
            <p className="text-2xl font-bold text-slate-900 mt-1 font-mono">
              ₱{totalRevenue.toLocaleString('en-PH', { maximumFractionDigits: 0 })}
            </p>
            <p className="text-[11px] text-emerald-600 font-medium mt-0.5">Includes 12% Philippine VAT</p>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
            <TrendingUp className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Orders In Pipeline</p>
            <p className="text-2xl font-bold text-amber-600 mt-1">{pendingOrdersCount}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Awaiting dispatch or invoicing</p>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
            <Clock className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Avg Commercial Order</p>
            <p className="text-2xl font-bold text-slate-900 mt-1 font-mono">
              ₱{avgOrderValue.toLocaleString('en-PH', { maximumFractionDigits: 0 })}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Across retail & mall clients</p>
          </div>
          <div className="p-3 bg-purple-50 text-purple-600 rounded-xl">
            <Package className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* SECTION 1: INBOUND SALES ORDER EMAILS FROM CLIENTS */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50/50">
          <div>
            <div className="flex items-center gap-2">
              <Mail className="w-5 h-5 text-blue-600" />
              <h2 className="text-lg font-bold text-slate-900">Inbound Sales Order Emails</h2>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800">
                {filteredIncomingEmails.length} {filteredIncomingEmails.length === 1 ? 'Email' : 'Emails'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {activeMailboxEmail ? (
                <>
                  Syncing <strong className="text-slate-700 font-mono">{activeMailboxEmail}</strong>. Every PO passes sender verification and Split-Screen Human Review (Approval Gate 1) before entering the ledger.
                </>
              ) : (
                <>
                  Connect any Google or Gmail account to monitor incoming purchase order emails. Every PO passes sender verification and Split-Screen Human Review (Approval Gate 1).
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Inline Push-Email Alerts Toggle */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-slate-200 shadow-2xs">
              {alertPreferences.enabled ? (
                <BellRing className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              ) : (
                <BellOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
              <span className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                Push-Email Alerts
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={alertPreferences.enabled}
                aria-label={`Toggle push-email alerts for ${activeMailboxLabel} monitor`}
                disabled={isTogglingAlerts || !onQuickToggleAlerts}
                onClick={() => {
                  void handleToggleAlertsInline();
                }}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                  alertPreferences.enabled ? 'bg-emerald-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                    alertPreferences.enabled ? 'translate-x-4.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
              {onOpenAlertSettings && (
                <button
                  type="button"
                  onClick={onOpenAlertSettings}
                  className="p-1 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
                  title="Configure push-email alert recipient, polling interval & browser notifications"
                  aria-label="Configure push-email alert settings"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <span className="text-xs text-slate-500">
              {isLiveConnection ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                  <span className="w-2 h-2 rounded-full bg-emerald-500"></span> Live Gmail Synced
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleConnectGoogleMailbox}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-semibold text-xs transition-colors cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{getCachedAccessToken() ? 'Switch / Sync Gmail' : 'Connect Google Account'}</span>
                </button>
              )}
            </span>
          </div>
        </div>

        {/* Pending Captured Orders Alert Dispatch Banner */}
        {pendingAlertOrders.length > 0 && alertPreferences.enabled && (
          <div className="px-6 py-3 bg-emerald-50 border-b border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-emerald-900">
              <BellRing className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                <strong>
                  {pendingAlertOrders.length} new incoming sales{' '}
                  {pendingAlertOrders.length === 1 ? 'order' : 'orders'}
                </strong>{' '}
                captured from <span className="font-mono">{activeMailboxLabel}</span>. Ready to
                dispatch push-email alert to{' '}
                <strong className="font-mono">
                  {alertPreferences.recipientEmail || activeMailboxLabel}
                </strong>
                .
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openConfirmAlertForOrders(pendingAlertOrders)}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Review &amp; Send Email Alert</span>
              </button>
              <button
                type="button"
                onClick={() => setPendingAlertOrders([])}
                className="px-2.5 py-1.5 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg font-medium cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Email Cards Grid */}
        <div className="divide-y divide-slate-100">
          {filteredIncomingEmails.length === 0 ? (
            <div className="p-8 text-center text-slate-500 space-y-3">
              <Mail className="w-8 h-8 mx-auto text-slate-300" />
              <p className="text-xs font-medium">
                {searchQuery.trim()
                  ? `No inbound sales order emails match "${searchQuery}".`
                  : isLiveConnection
                  ? `No purchase order emails found in ${activeMailboxLabel} yet.`
                  : 'Connect any Google or Gmail account with Gmail read permission to fetch live purchase order emails.'}
              </p>
              {!isLiveConnection && !searchQuery.trim() && (
                <button
                  type="button"
                  onClick={handleConnectGoogleMailbox}
                  disabled={isLoadingEmails}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  Connect Google Account
                </button>
              )}
            </div>
          ) : (
            filteredIncomingEmails.map((email) => {
              const isAlreadyEncoded = encodedEmailIds.has(email.id);
              const suggested = email.suggestedOrder || {};
              const itemsCount = suggested.lineItems?.length || 0;
              const estimatedTotal = suggested.totalAmount || 0;
              const trust = senderTrustMap.get(email.id);
              const isSenderVerified =
                trust?.status === 'verified' || trust?.status === 'staff_approved';
              const isQuarantined = trust?.status === 'quarantined';
              const emailTrustPayload = {
                id: email.id,
                fromEmail: email.fromEmail,
                fromName: email.fromName,
                subject: email.subject,
                receivedAt: email.receivedAt,
                snippet: email.snippet,
                bodyText: email.bodyText,
                targetMailbox: email.targetMailbox || activeMailboxEmail || undefined,
                attachmentNames: email.attachments?.map((a) => a.fileName) || (email.attachmentName ? [email.attachmentName] : []),
                confidenceScore: email.confidenceScore,
              };

              return (
                <div
                  key={email.id}
                  className={`p-5 transition-colors ${
                    isQuarantined
                      ? 'bg-rose-50/30 opacity-75'
                      : isAlreadyEncoded
                      ? 'bg-slate-50/70 opacity-80'
                      : 'hover:bg-blue-50/30'
                  }`}
                >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Left Column: Email Subject, Sender, Trust Badge, Snippet */}
                  <div className="space-y-1.5 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-slate-900">
                        {email.fromName}
                      </span>
                      <span className="text-xs text-slate-400 font-mono">
                        &lt;{email.fromEmail}&gt;
                      </span>
                      {/* Sender Fraud / Trust Verification Badge */}
                      {trust && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border inline-flex items-center gap-1 ${
                            trust.status === 'verified'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : trust.status === 'staff_approved'
                              ? 'bg-blue-50 text-blue-800 border-blue-200'
                              : trust.status === 'lookalike_warning'
                              ? 'bg-rose-100 text-rose-900 border-rose-300'
                              : trust.status === 'quarantined'
                              ? 'bg-slate-200 text-slate-700 border-slate-300'
                              : 'bg-amber-50 text-amber-900 border-amber-300'
                          }`}
                        >
                          {trust.status === 'verified' || trust.status === 'staff_approved' ? (
                            <ShieldCheck className="w-3 h-3" />
                          ) : trust.status === 'lookalike_warning' ? (
                            <ShieldAlert className="w-3 h-3" />
                          ) : trust.status === 'quarantined' ? (
                            <Ban className="w-3 h-3" />
                          ) : (
                            <AlertTriangle className="w-3 h-3" />
                          )}
                          <span>
                            {trust.status === 'verified'
                              ? 'Verified Sender'
                              : trust.status === 'staff_approved'
                              ? 'Staff Approved'
                              : trust.status === 'lookalike_warning'
                              ? 'Look-Alike Domain Alert'
                              : trust.status === 'quarantined'
                              ? 'Quarantined'
                              : 'Unknown Sender'}
                          </span>
                        </span>
                      )}
                      {suggested.clientPoNumber && (
                        <span className="px-2 py-0.5 rounded text-[11px] font-mono font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                          {suggested.clientPoNumber}
                        </span>
                      )}
                      {(email.extractionSource === 'attachment' ||
                        email.extractionSource === 'combined') &&
                        email.primaryPoAttachment && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 inline-flex items-center gap-1">
                            {email.primaryPoAttachment.category === 'image' ? (
                              <ImageIcon className="w-3 h-3" />
                            ) : email.primaryPoAttachment.category === 'spreadsheet' ? (
                              <FileSpreadsheet className="w-3 h-3" />
                            ) : (
                              <FileText className="w-3 h-3" />
                            )}
                            <span>
                              PO Attachment: {email.primaryPoAttachment.fileName}
                              {email.primaryPoAttachment.size > 0
                                ? ` (${formatAttachmentSize(email.primaryPoAttachment.size)})`
                                : ''}
                            </span>
                          </span>
                        )}
                      {email.hasAttachment && !email.primaryPoAttachment && (
                        <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 inline-flex items-center gap-1">
                          <Paperclip className="w-3 h-3" />
                          <span>Attachment: {email.attachmentName}</span>
                        </span>
                      )}
                      {isAlreadyEncoded && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Encoded in Ledger
                        </span>
                      )}
                    </div>

                    <h3 className="font-semibold text-slate-800 text-sm">{email.subject}</h3>
                    <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {email.classificationReason ||
                        email.snippet ||
                        email.bodyText.slice(0, 160)}
                    </p>

                    {/* Sender Verification Gate Callout (for look-alike or unknown senders) */}
                    {trust && !isSenderVerified && !isQuarantined && (
                      <div
                        className={`mt-2 p-2.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                          trust.status === 'lookalike_warning'
                            ? 'bg-rose-50 border-rose-200 text-rose-900'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{trust.reason}</span>
                        </div>
                        {onUpdateSenderTrust && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onUpdateSenderTrust(emailTrustPayload, 'staff_approved')}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] cursor-pointer"
                            >
                              Verify &amp; Trust Sender
                            </button>
                            <button
                              type="button"
                              onClick={() => onUpdateSenderTrust(emailTrustPayload, 'quarantined')}
                              className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-100 text-rose-700 border border-rose-300 font-semibold text-[11px] cursor-pointer"
                            >
                              Quarantine
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Retry chip if any attachment had a transient parse error */}
                    {email.attachments &&
                      email.attachments.some((att) => att.parseStatus === 'error') && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {email.attachments
                            .filter((att) => att.parseStatus === 'error')
                            .map((att) => {
                              const retryKey = `${email.id}:${att.attachmentId}`;
                              const isRetrying = reanalyzingKey === retryKey;
                              return (
                                <button
                                  key={att.attachmentId}
                                  type="button"
                                  disabled={Boolean(reanalyzingKey)}
                                  onClick={() => {
                                    void handleRetryAttachmentScan(email, att);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-colors cursor-pointer disabled:opacity-50"
                                  title={att.parseError || 'Retry attachment PO scan'}
                                >
                                  <RefreshCw
                                    className={`w-3 h-3 ${isRetrying ? 'animate-spin' : ''}`}
                                  />
                                  <span>
                                    {isRetrying
                                      ? `Scanning ${att.fileName}...`
                                      : `Retry Attachment Scan (${att.fileName})`}
                                  </span>
                                </button>
                              );
                            })}
                        </div>
                      )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400 pt-0.5">
                      <span>
                        Received:{' '}
                        {new Date(email.receivedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        ({new Date(email.receivedAt).toLocaleDateString()})
                      </span>
                      <span>Mailbox: {email.targetMailbox || activeMailboxLabel}</span>
                      {email.detectedFormatLabel && (
                        <span className="text-indigo-600 font-medium">
                          Source: {email.detectedFormatLabel}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Middle / Right: Line items preview & Strict Gate 1 Review Action */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-4 lg:text-right">
                    <div className="bg-slate-50 sm:bg-transparent p-3 sm:p-0 rounded-lg border sm:border-none border-slate-200">
                      <div className="text-xs text-slate-500">Detected Order Value</div>
                      <div className="text-base font-bold font-mono text-slate-900">
                        ₱{estimatedTotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                      </div>
                      <div className="text-[11px] text-blue-600 font-medium">
                        {itemsCount} item lines extracted
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {alertPreferences.enabled && alertPreferences.emailAlertsEnabled && !isQuarantined && (
                        <button
                          onClick={() => openConfirmAlertForOrders([email])}
                          type="button"
                          className="px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors flex items-center gap-1.5 cursor-pointer"
                          title={`Send push-email alert for this PO to ${alertPreferences.recipientEmail}`}
                        >
                          <Send className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Email Alert</span>
                        </button>
                      )}

                      {isQuarantined ? (
                        onUpdateSenderTrust && (
                          <button
                            type="button"
                            onClick={() => onUpdateSenderTrust(emailTrustPayload, 'staff_approved')}
                            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 transition-colors cursor-pointer"
                          >
                            Restore &amp; Trust Sender
                          </button>
                        )
                      ) : (
                        <button
                          onClick={() => onOpenSplitVerify(email)}
                          disabled={!isSenderVerified}
                          type="button"
                          className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                            !isSenderVerified
                              ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                              : isAlreadyEncoded
                              ? 'bg-slate-200 text-slate-700 hover:bg-slate-300 cursor-pointer'
                              : 'bg-blue-600 hover:bg-blue-500 text-white shadow-md shadow-blue-600/20 cursor-pointer'
                          }`}
                          title={
                            isSenderVerified
                              ? 'Open Split-Screen Review to inspect original PO and confirm (Approval Gate 1)'
                              : 'Verify & trust sender before opening PO review'
                          }
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>
                            {!isSenderVerified
                              ? 'Verify Sender First'
                              : isAlreadyEncoded
                              ? 'Review Again (Gate 1)'
                              : 'Review & Encode (Gate 1)'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          }))}
        </div>
      </div>

      {/* SECTION 2: ENCODED SALES ORDERS LEDGER */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-6 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-emerald-600" />
              <h2 className="text-lg font-bold text-slate-900">Encoded Sales Orders Ledger</h2>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-800">
                {salesOrders.length} Records
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Prime Choice Marketing Corporation official sales order master records and delivery commitments.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={onOpenBatchImport}
              type="button"
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition-colors flex items-center gap-1.5 cursor-pointer"
              title="Batch import sales orders from CSV"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Batch Import CSV</span>
            </button>
            <button
              onClick={() => exportSalesOrdersToCSV(filteredOrders)}
              type="button"
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              onClick={() => exportSalesOrdersToJSON(filteredOrders)}
              type="button"
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 transition-colors flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div className="p-4 bg-slate-50/70 border-b border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search by SO#, PO#, client, or SKU..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Filter className="w-4 h-4 text-slate-400" />
            <span className="text-slate-500 font-medium">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-700 font-medium focus:outline-hidden focus:ring-2 focus:ring-blue-500"
            >
              {statusFilterOptions}
            </select>
          </div>
        </div>

        {/* Master Ledger Table */}
        <div className="overflow-x-auto">
          {filteredOrders.length === 0 ? (
            <div className="py-12 text-center text-slate-500 space-y-3">
              <Package className="w-10 h-10 mx-auto text-slate-300" />
              <p className="text-sm font-medium">No sales orders match your search or filter.</p>
              <button
                onClick={onOpenManualCreate}
                type="button"
                className="px-3.5 py-2 bg-blue-600 text-white rounded-lg text-xs font-semibold hover:bg-blue-500 transition-colors"
              >
                Create New Sales Order
              </button>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Order No. & Date</th>
                  <th className="py-3 px-4">Client & PO Reference</th>
                  <th className="py-3 px-4">Line Items</th>
                  <th className="py-3 px-4">Payment Terms</th>
                  <th className="py-3 px-4 text-right">Total Amount (₱)</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map((order) => {
                  const statusMeta = getOrderStatusMeta(order.status);
                  const flagCount = order.validationFlags?.length || 0;
                  return (
                  <tr key={order.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold font-mono text-slate-900">{order.orderNumber}</span>
                        {(order.version || 1) > 1 && (
                          <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-indigo-100 text-indigo-700">
                            v{order.version}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500">{order.orderDate}</div>
                    </td>

                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-800">{order.clientCompany}</div>
                      <div className="text-[11px] text-slate-500">
                        {order.clientName}
                        {order.clientPoNumber && (
                          <span className="ml-1.5 font-mono text-slate-700 font-semibold bg-slate-100 px-1 py-0.2 rounded">
                            {order.clientPoNumber}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <div className="text-slate-800 font-medium">
                        {order.lineItems.length} {order.lineItems.length === 1 ? 'line item' : 'line items'}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono line-clamp-1 max-w-xs">
                        {order.lineItems.map((i) => `${i.quantity}x ${i.itemCode}`).join(', ')}
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <span className="inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/60">
                        {order.paymentTerms}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                      ₱{order.totalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>

                    <td className="py-3 px-4 text-center">
                      <div className="inline-flex flex-col items-center gap-1">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
                        {flagCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700">
                            <AlertTriangle className="w-3 h-3" />
                            {flagCount} {flagCount === 1 ? 'control flag' : 'control flags'}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => onOpenOrderDetail(order)}
                          type="button"
                          className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors cursor-pointer"
                          title="View printable sales order slip & detail drawer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {confirmDeleteOrderId === order.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteSalesOrder(order.id);
                                setConfirmDeleteOrderId(null);
                              }}
                              className="px-2 py-1 text-[11px] font-bold bg-rose-600 text-white rounded hover:bg-rose-700 cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteOrderId(null)}
                              className="px-2 py-1 text-[11px] font-medium bg-slate-100 text-slate-700 rounded hover:bg-slate-200 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteOrderId(order.id)}
                            type="button"
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                            title="Delete from ledger"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
        </>
      )}

      {/* Explicit Confirmation Modal before Gmail Alert Email Send */}
      <ConfirmAlertEmailModal
        isOpen={Boolean(confirmEmailAlertPayload)}
        payload={confirmEmailAlertPayload}
        orders={confirmEmailAlertOrders}
        monitoredMailbox={activeMailboxEmail || undefined}
        onClose={() => {
          setConfirmEmailAlertPayload(null);
          setConfirmEmailAlertOrders([]);
        }}
        onSent={() => {
          const sentIds = new Set(confirmEmailAlertOrders.map((o) => o.id));
          setPendingAlertOrders((prev) => prev.filter((o) => !sentIds.has(o.id)));
          onToast?.(
            `Push-email alert sent to ${
              confirmEmailAlertPayload?.to || alertPreferences.recipientEmail
            } for ${confirmEmailAlertOrders.length} sales ${
              confirmEmailAlertOrders.length === 1 ? 'order' : 'orders'
            }.`
          );
        }}
      />
    </div>
  );
};
