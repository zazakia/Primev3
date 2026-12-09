import { BranchId, BRANCHES, UserRole, USER_ROLES } from '../types/branchesAndRoles';
import { BankCheckRecord } from '../types/check';
import { CustomerRecord } from '../types/customer';
import { LegacySyncJob } from '../types/legacyBot';
import { DeliveryTrip, DeliveryTruck, StockTransferManifest } from '../types/logistics';
import { SalesOrder } from '../types/salesOrder';
import { CustomerLedgerEntry, PaymentMatchProposal } from '../types/settlement';
import type { AppNavTab } from '../components/Navbar';

export interface VoiceWorkspaceSnapshot {
  selectedBranch: BranchId;
  currentRole: UserRole;
  activeTab: AppNavTab;
  salesOrders: SalesOrder[];
  checks: BankCheckRecord[];
  customers: CustomerRecord[];
  proposals: PaymentMatchProposal[];
  ledger: CustomerLedgerEntry[];
  legacyJobs: LegacySyncJob[];
  trips: DeliveryTrip[];
  trucks: DeliveryTruck[];
  transfers: StockTransferManifest[];
  monitoredEmail?: string;
}

export interface VoiceToolCallbacks {
  onNavigateTab: (tab: AppNavTab) => void;
  onSwitchBranch: (branch: BranchId) => void;
  onSwitchRole: (role: UserRole) => void;
  onOpenDepositSlip: (checkIds?: string[]) => void;
  onOpenScanner: (scannerType: 'check' | 'customer' | 'batch_order') => void;
  onRunLegacyDryRun: (jobId: string) => { success: boolean; message: string; job?: LegacySyncJob };
}

export interface VoiceToolExecutionResult {
  ok: boolean;
  actionSummary?: string;
  payload: Record<string, unknown>;
}

const VALID_TABS: AppNavTab[] = [
  'sales_orders',
  'doc_parser',
  'customers',
  'checks',
  'inventory',
  'accounting',
  'settlement',
  'legacy_bot',
  'logistics',
  'audit',
  'export',
];

const VALID_BRANCHES: BranchId[] = ['davao_main', 'gensan'];
const VALID_ROLES: UserRole[] = [
  'executive',
  'manager',
  'encoder',
  'cashier',
  'accountant',
  'agent',
  'admin',
];

export function buildWorkspaceContextSummary(workspace: VoiceWorkspaceSnapshot): string {
  const branch = BRANCHES[workspace.selectedBranch] || BRANCHES.davao_main;
  const role = USER_ROLES[workspace.currentRole] || USER_ROLES.accountant;

  const undepositedChecks = workspace.checks.filter((c) => c.status === 'undeposited');
  const undepositedTotal = undepositedChecks.reduce((sum, c) => sum + (c.amount || 0), 0);
  const pendingOrders = workspace.salesOrders.filter((o) => o.status === 'pending_review');
  const pendingProposals = workspace.proposals.filter(
    (p) => p.status === 'proposed' || p.status === 'approved'
  );
  const queuedJobs = workspace.legacyJobs.filter((j) => j.status === 'queued');
  const activeTrips = workspace.trips.filter((t) => t.status !== 'settled');

  return [
    `Active Branch: ${branch.name} (${branch.code}, Warehouse ${branch.warehouseCode})`,
    `Active Portal Role: ${role.label} — Permissions: ${role.shortDesc}`,
    `Current Screen: ${workspace.activeTab}`,
    `Sales Orders: ${workspace.salesOrders.length} total (${pendingOrders.length} pending review)`,
    `Bank Checks: ${workspace.checks.length} total (${undepositedChecks.length} undeposited totaling PHP ${undepositedTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })})`,
    `AR Settlement Proposals: ${pendingProposals.length} pending review`,
    `Legacy Bot Queue: ${queuedJobs.length} queued job(s)`,
    `Delivery Trips: ${activeTrips.length} active, ${workspace.transfers.length} stock transfer(s)`,
    `Customers: ${workspace.customers.length} onboarded`,
  ].join(' | ');
}

export function executeVoiceToolCall(
  name: string,
  args: Record<string, unknown> = {},
  workspace: VoiceWorkspaceSnapshot,
  callbacks: VoiceToolCallbacks
): VoiceToolExecutionResult {
  switch (name) {
    case 'get_workspace_overview': {
      const branch = BRANCHES[workspace.selectedBranch] || BRANCHES.davao_main;
      const role = USER_ROLES[workspace.currentRole] || USER_ROLES.accountant;
      const undeposited = workspace.checks.filter((c) => c.status === 'undeposited');
      const undepositedTotal = undeposited.reduce((s, c) => s + (c.amount || 0), 0);
      const salesOrderTotal = workspace.salesOrders.reduce((s, o) => s + (o.totalAmount || 0), 0);
      const pendingProposals = workspace.proposals.filter(
        (p) => p.status === 'proposed' || p.status === 'approved'
      );
      const fourEyesCount = pendingProposals.filter((p) => p.requiresFourEyesApproval).length;

      return {
        ok: true,
        actionSummary: `Checked ${branch.code} workspace totals`,
        payload: {
          company: 'Prime Choice Marketing Corporation',
          monitoredEmail: workspace.monitoredEmail || 'Connected Google Mailbox',
          branch: { id: branch.id, name: branch.name, code: branch.code, warehouse: branch.warehouseCode },
          role: {
            id: role.id,
            label: role.label,
            canApprovePayments: role.canApprovePayments,
            canApproveOrders: role.canApproveOrders,
            canKeyLegacyBot: role.canKeyLegacyBot,
          },
          salesOrders: {
            count: workspace.salesOrders.length,
            totalPHP: salesOrderTotal,
            pendingReviewCount: workspace.salesOrders.filter((o) => o.status === 'pending_review').length,
          },
          checks: {
            totalCount: workspace.checks.length,
            undepositedCount: undeposited.length,
            undepositedTotalPHP: undepositedTotal,
          },
          arSettlement: {
            pendingCount: pendingProposals.length,
            fourEyesRequiredCount: fourEyesCount,
            ledgerEntriesCount: workspace.ledger.length,
          },
          legacyBot: {
            queuedCount: workspace.legacyJobs.filter((j) => j.status === 'queued').length,
            completedCount: workspace.legacyJobs.filter((j) => j.status === 'completed').length,
          },
          logistics: {
            activeTripsCount: workspace.trips.filter((t) => t.status !== 'settled').length,
            trucksCount: workspace.trucks.length,
            transfersCount: workspace.transfers.length,
          },
          customersCount: workspace.customers.length,
        },
      };
    }

    case 'search_records': {
      const category = String(args.category || 'sales_orders').toLowerCase();
      const query = String(args.query || '').toLowerCase().trim();

      if (category === 'checks') {
        const matches = workspace.checks.filter((c) => {
          if (!query) return true;
          return (
            c.checkNumber.toLowerCase().includes(query) ||
            c.bankName.toLowerCase().includes(query) ||
            c.issuerName.toLowerCase().includes(query) ||
            c.payee.toLowerCase().includes(query) ||
            (c.remarks && c.remarks.toLowerCase().includes(query))
          );
        });
        return {
          ok: true,
          actionSummary: `Searched checks (${matches.length} match${matches.length === 1 ? '' : 'es'})`,
          payload: {
            category: 'checks',
            count: matches.length,
            results: matches.slice(0, 8).map((c) => ({
              id: c.id,
              checkNumber: c.checkNumber,
              bankName: c.bankName,
              issuerName: c.issuerName,
              amountPHP: c.amount,
              amountInWords: c.amountInWords,
              checkDate: c.checkDate,
              status: c.status,
              remarks: c.remarks,
            })),
          },
        };
      }

      if (category === 'customers') {
        const matches = workspace.customers.filter((cust) => {
          if (!query) return true;
          return (
            cust.fullName.toLowerCase().includes(query) ||
            cust.email.toLowerCase().includes(query) ||
            cust.idNumber.toLowerCase().includes(query) ||
            cust.city.toLowerCase().includes(query)
          );
        });
        return {
          ok: true,
          actionSummary: `Searched customers (${matches.length} match${matches.length === 1 ? '' : 'es'})`,
          payload: {
            category: 'customers',
            count: matches.length,
            results: matches.slice(0, 8).map((cust) => ({
              id: cust.id,
              fullName: cust.fullName,
              email: cust.email,
              phone: cust.phone,
              idNumber: cust.idNumber,
              city: cust.city,
            })),
          },
        };
      }

      if (category === 'settlements') {
        const matches = workspace.proposals.filter((p) => {
          if (!query) return true;
          return (
            p.payerCompany.toLowerCase().includes(query) ||
            p.payerName.toLowerCase().includes(query) ||
            p.paymentReference.toLowerCase().includes(query) ||
            p.matchReason.toLowerCase().includes(query)
          );
        });
        return {
          ok: true,
          actionSummary: `Searched AR settlements (${matches.length} match${matches.length === 1 ? '' : 'es'})`,
          payload: {
            category: 'settlements',
            count: matches.length,
            results: matches.slice(0, 6).map((p) => ({
              id: p.id,
              paymentReference: p.paymentReference,
              payerCompany: p.payerCompany,
              paymentAmountPHP: p.paymentAmount,
              withholdingTaxPHP: p.totalWithholdingTax,
              requiresFourEyesApproval: p.requiresFourEyesApproval,
              confidenceScore: p.matchConfidence,
              status: p.status,
              reasoning: p.matchReason,
            })),
          },
        };
      }

      // Default: sales_orders
      const matches = workspace.salesOrders.filter((so) => {
        if (!query) return true;
        return (
          so.orderNumber.toLowerCase().includes(query) ||
          so.clientCompany.toLowerCase().includes(query) ||
          so.clientName.toLowerCase().includes(query) ||
          (so.clientPoNumber && so.clientPoNumber.toLowerCase().includes(query)) ||
          so.lineItems.some(
            (item) =>
              item.itemCode.toLowerCase().includes(query) ||
              item.description.toLowerCase().includes(query)
          )
        );
      });
      return {
        ok: true,
        actionSummary: `Searched sales orders (${matches.length} match${matches.length === 1 ? '' : 'es'})`,
        payload: {
          category: 'sales_orders',
          count: matches.length,
          results: matches.slice(0, 8).map((so) => ({
            id: so.id,
            orderNumber: so.orderNumber,
            clientPoNumber: so.clientPoNumber,
            clientCompany: so.clientCompany,
            clientName: so.clientName,
            totalPHP: so.totalAmount,
            paymentTerms: so.paymentTerms,
            status: so.status,
            branchId: so.branchId,
          })),
        },
      };
    }

    case 'navigate_tab': {
      const requestedTab = String(args.tab || '') as AppNavTab;
      if (!VALID_TABS.includes(requestedTab)) {
        return {
          ok: false,
          payload: { error: `Invalid tab "${requestedTab}". Valid tabs: ${VALID_TABS.join(', ')}` },
        };
      }
      callbacks.onNavigateTab(requestedTab);
      return {
        ok: true,
        actionSummary: `Switched workspace view to ${requestedTab.replace('_', ' ')}`,
        payload: { navigatedTo: requestedTab },
      };
    }

    case 'switch_branch': {
      const requestedBranch = String(args.branchId || '') as BranchId;
      if (!VALID_BRANCHES.includes(requestedBranch)) {
        return {
          ok: false,
          payload: { error: `Unknown branch "${requestedBranch}". Use davao_main or gensan.` },
        };
      }
      callbacks.onSwitchBranch(requestedBranch);
      const info = BRANCHES[requestedBranch];
      return {
        ok: true,
        actionSummary: `Switched operating branch to ${info.name} (${info.code})`,
        payload: { branchId: requestedBranch, branchName: info.name, code: info.code },
      };
    }

    case 'switch_role': {
      const requestedRole = String(args.roleId || '') as UserRole;
      if (!VALID_ROLES.includes(requestedRole)) {
        return {
          ok: false,
          payload: { error: `Unknown role "${requestedRole}". Valid roles: ${VALID_ROLES.join(', ')}` },
        };
      }
      callbacks.onSwitchRole(requestedRole);
      const info = USER_ROLES[requestedRole];
      return {
        ok: true,
        actionSummary: `Switched portal view to ${info.label}`,
        payload: { roleId: requestedRole, label: info.label, permissions: info.shortDesc },
      };
    }

    case 'open_deposit_slip': {
      const bankFilter = String(args.bankFilter || '').toLowerCase().trim();
      const undeposited = workspace.checks.filter((c) => {
        if (c.status !== 'undeposited') return false;
        if (!bankFilter) return true;
        return c.bankName.toLowerCase().includes(bankFilter);
      });
      const checkIds = undeposited.map((c) => c.id);
      const total = undeposited.reduce((s, c) => s + (c.amount || 0), 0);
      callbacks.onNavigateTab('checks');
      callbacks.onOpenDepositSlip(checkIds.length > 0 ? checkIds : undefined);
      return {
        ok: true,
        actionSummary: `Opened Metrobank Deposit Slip (${checkIds.length} check${checkIds.length === 1 ? '' : 's'})`,
        payload: {
          selectedCheckCount: checkIds.length,
          totalPHP: total,
          checkNumbers: undeposited.map((c) => c.checkNumber),
        },
      };
    }

    case 'open_scanner': {
      const scannerType = String(args.scannerType || 'check') as 'check' | 'customer' | 'batch_order';
      if (!['check', 'customer', 'batch_order'].includes(scannerType)) {
        return {
          ok: false,
          payload: { error: 'scannerType must be check, customer, or batch_order' },
        };
      }
      callbacks.onOpenScanner(scannerType);
      return {
        ok: true,
        actionSummary: `Opened ${scannerType.replace('_', ' ')} intake modal`,
        payload: { opened: scannerType },
      };
    }

    case 'explain_ar_settlement': {
      const query = String(args.query || '').toLowerCase().trim();
      const matched = workspace.proposals.filter((p) => {
        if (!query) return p.status === 'proposed' || p.status === 'approved';
        return (
          p.payerCompany.toLowerCase().includes(query) ||
          p.payerName.toLowerCase().includes(query) ||
          p.paymentReference.toLowerCase().includes(query) ||
          p.allocations.some((a) => a.orderNumber.toLowerCase().includes(query))
        );
      });

      const role = USER_ROLES[workspace.currentRole] || USER_ROLES.accountant;
      return {
        ok: true,
        actionSummary: `Inspected ${matched.length} AR settlement proposal(s)`,
        payload: {
          currentRole: role.label,
          canApprovePayments: role.canApprovePayments,
          separationOfDutiesNote: role.canApprovePayments
            ? 'Your role has AR settlement approval privileges. Proposals >= PHP 100,000 require a second manager signature (Four-Eyes Control).'
            : 'Separation-of-duties rule: your current portal role cannot approve payment relief. Escalate to AR Accountant or Operations Manager.',
          proposals: matched.slice(0, 5).map((p) => ({
            id: p.id,
            paymentReference: p.paymentReference,
            payerCompany: p.payerCompany,
            paymentAmountPHP: p.paymentAmount,
            totalWithholdingTaxPHP: p.totalWithholdingTax,
            requiresFourEyesApproval: p.requiresFourEyesApproval,
            firstApprover: p.firstApprover || null,
            secondApprover: p.secondApprover || null,
            status: p.status,
            matchReason: p.matchReason,
            allocations: p.allocations,
          })),
        },
      };
    }

    case 'get_delivery_trip_status': {
      const query = String(args.tripNumberOrCustomer || '').toLowerCase().trim();
      const matchedTrips = workspace.trips.filter((t) => {
        if (!query) return true;
        return (
          t.tripNumber.toLowerCase().includes(query) ||
          t.driverName.toLowerCase().includes(query) ||
          t.stops.some(
            (s) =>
              s.clientCompany.toLowerCase().includes(query) ||
              s.orderNumber.toLowerCase().includes(query)
          )
        );
      });

      return {
        ok: true,
        actionSummary: `Retrieved ${matchedTrips.length} delivery trip(s)`,
        payload: {
          trips: matchedTrips.slice(0, 4).map((t) => ({
            tripNumber: t.tripNumber,
            status: t.status,
            driverName: t.driverName,
            helperName: t.helperName,
            truckPlate: t.truckPlate,
            departureDate: t.departureDate,
            totalStops: t.stops.length,
            stops: t.stops.map((s) => ({
              stopNumber: s.stopNumber,
              orderNumber: s.orderNumber,
              clientCompany: s.clientCompany,
              deliveryAddress: s.deliveryAddress,
              paymentTerms: s.paymentTerms,
              expectedAmountPHP: s.expectedAmount,
              status: s.status,
              podSignature: s.podSignature || null,
            })),
          })),
          inTransitTransfers: workspace.transfers.map((tr) => ({
            transferNumber: tr.transferNumber,
            fromBranch: tr.fromBranch,
            toBranch: tr.toBranch,
            status: tr.status,
            quantity: tr.quantity,
            uom: tr.uom,
          })),
        },
      };
    }

    case 'run_legacy_bot_dry_run': {
      const targetOrder = String(args.orderNumber || '').toLowerCase().trim();
      const job =
        workspace.legacyJobs.find(
          (j) =>
            (targetOrder && j.orderNumber.toLowerCase().includes(targetOrder)) ||
            (!targetOrder && j.status === 'queued')
        ) || workspace.legacyJobs[0];

      if (!job) {
        return {
          ok: false,
          payload: { error: 'No Legacy ERP sync jobs are currently in the queue.' },
        };
      }

      callbacks.onNavigateTab('legacy_bot');
      const result = callbacks.onRunLegacyDryRun(job.id);
      return {
        ok: result.success,
        actionSummary: result.success
          ? `Executed Dry-Run validation for ${job.orderNumber}`
          : result.message,
        payload: {
          orderNumber: job.orderNumber,
          idempotencyKey: job.idempotencyKey,
          dryRunMessage: result.message,
          status: result.job?.status || job.status,
        },
      };
    }

    default:
      return {
        ok: false,
        payload: { error: `Unknown voice tool: ${name}` },
      };
  }
}
