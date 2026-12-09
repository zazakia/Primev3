/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import {
  X,
  Printer,
  FileText,
  Building2,
  Mail,
  Phone,
  MapPin,
  Download,
  Eye,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  History,
  GitBranch,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import {
  DEFAULT_WORKSPACE_GOVERNANCE,
  SalesOrder,
  SalesOrderStatus,
  WorkspaceGovernanceConfig,
} from '../types/salesOrder';
import { BRANCHES, UserRole } from '../types/branchesAndRoles';
import { exportSalesOrdersToJSON } from '../utils/salesOrderStorage';
import { numberToWordsPHP } from '../utils/checkStorage';
import {
  printSalesOrderSlip,
  downloadSalesOrderPrintHtml,
} from '../utils/printSalesOrder';
import {
  canTransitionOrderStatus,
  createAmendedOrderDraft,
  getOrderStatusMeta,
  ORDER_LIFECYCLE_TRANSITIONS,
} from '../utils/orderValidationEngine';

const ALL_ORDER_STATUSES: SalesOrderStatus[] = [
  'pending_review',
  'encoded',
  'on_credit_hold',
  'approved',
  'queued_legacy',
  'keyed_confirmed',
  'failed_keying',
  'dispatched',
  'delivered',
  'invoiced',
  'fulfilled',
  'rejected',
  'cancelled',
];

interface SalesOrderDetailDrawerProps {
  order: SalesOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onStatusChange?: (orderId: string, newStatus: SalesOrderStatus, reason?: string) => void;
  onAmendOrder?: (amendedDraft: SalesOrder) => void;
  currentRole?: UserRole;
  currentUserName?: string;
  currentUserUid?: string;
  isBootstrapAdmin?: boolean;
  governanceConfig?: WorkspaceGovernanceConfig;
  intakeMailbox?: string;
}

type DrawerViewMode = 'standard' | 'print_preview';

export const SalesOrderDetailDrawer: React.FC<SalesOrderDetailDrawerProps> = ({
  order,
  isOpen,
  onClose,
  onStatusChange,
  onAmendOrder,
  currentRole = 'encoder',
  currentUserName = 'Staff Member',
  currentUserUid,
  isBootstrapAdmin = false,
  governanceConfig = DEFAULT_WORKSPACE_GOVERNANCE,
  intakeMailbox,
}) => {
  const [viewMode, setViewMode] = useState<DrawerViewMode>('standard');
  const [transitionError, setTransitionError] = useState<string | null>(null);
  const [showAmendForm, setShowAmendForm] = useState(false);
  const [amendReason, setAmendReason] = useState('');

  useEffect(() => {
    setViewMode('standard');
    setTransitionError(null);
    setShowAmendForm(false);
    setAmendReason('');
  }, [order?.id, isOpen]);

  if (!isOpen || !order) return null;

  const branch = BRANCHES[order.branchId || 'davao_main'] || BRANCHES.davao_main;
  const amountInWords = numberToWordsPHP(order.totalAmount);
  const totalUnits = order.lineItems.reduce((sum, item) => sum + (item.quantity || 0), 0);
  const resolvedIntakeMailbox = intakeMailbox?.trim() || 'Connected Google Mail Intake';

  const handlePrint = () => {
    printSalesOrderSlip(order, { intakeMailbox: resolvedIntakeMailbox });
  };

  const handleDownloadPrintableHtml = () => {
    downloadSalesOrderPrintHtml(order, { intakeMailbox: resolvedIntakeMailbox });
  };

  const handleExportJSON = () => {
    exportSalesOrdersToJSON([order]);
  };

  const statusMeta = getOrderStatusMeta(order.status);

  const attemptStatusChange = (nextStatus: SalesOrderStatus, reason?: string) => {
    const check = canTransitionOrderStatus({
      order,
      nextStatus,
      userRole: currentRole,
      actorUid: currentUserUid,
      isBootstrapAdmin,
      config: governanceConfig,
    });
    if (!check.allowed) {
      setTransitionError(check.reason || 'Transition not permitted for your role.');
      return;
    }
    setTransitionError(null);
    onStatusChange?.(order.id, nextStatus, reason);
  };

  const handleCreateAmendment = () => {
    if (!onAmendOrder) return;
    const draft = createAmendedOrderDraft(
      order,
      amendReason.trim() || 'Client revised purchase order',
      currentUserName,
      currentUserUid,
      order.branchId || 'davao_main'
    );
    setShowAmendForm(false);
    setAmendReason('');
    onAmendOrder(draft);
  };

  const selectableStatuses: SalesOrderStatus[] = isBootstrapAdmin
    ? ALL_ORDER_STATUSES
    : Array.from(new Set([order.status, ...(ORDER_LIFECYCLE_TRANSITIONS[order.status] || [])]));

  return (
    <div className="sales-order-print-shell fixed inset-0 z-50 overflow-hidden bg-slate-900/60 flex justify-end">
      <div
        className="sales-order-print-dialog w-full max-w-3xl bg-white h-full shadow-2xl flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label={`Sales Order Details ${order.orderNumber}`}
      >
        {/* Top Action Bar (hidden in physical print) */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-blue-600 rounded-lg text-white shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <span className={statusMeta.toneClass}>{statusMeta.label}</span>
                <span aria-hidden="true">·</span>
                <span>{branch.code}</span>
              </div>
              <h2 className="text-base sm:text-lg font-bold font-mono tracking-tight text-white truncate">
                {order.orderNumber}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Standard vs Print-Friendly View Switcher */}
            <div
              role="tablist"
              aria-label="Order view mode"
              className="inline-flex items-center p-0.5 bg-slate-800 rounded-lg border border-slate-700"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'standard'}
                onClick={() => setViewMode('standard')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  viewMode === 'standard'
                    ? 'bg-white text-slate-900'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Standard</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'print_preview'}
                onClick={() => setViewMode('print_preview')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  viewMode === 'print_preview'
                    ? 'bg-white text-slate-900'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Print View</span>
              </button>
            </div>

            <button
              onClick={handlePrint}
              type="button"
              className="px-3 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors flex items-center gap-1.5 cursor-pointer"
              title="Print paper copy of this sales order"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Order</span>
            </button>

            <button
              onClick={handleDownloadPrintableHtml}
              type="button"
              className="px-2.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors flex items-center gap-1.5 border border-slate-700 cursor-pointer"
              title="Download printable HTML copy"
            >
              <Download className="w-3.5 h-3.5" />
              <span>HTML</span>
            </button>

            <button
              onClick={handleExportJSON}
              type="button"
              className="px-2.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors flex items-center gap-1.5 border border-slate-700 cursor-pointer"
              title="Export order JSON"
            >
              <Download className="w-3.5 h-3.5" />
              <span>JSON</span>
            </button>

            <button
              onClick={onClose}
              type="button"
              className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Close drawer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Document Container */}
        <div
          className={`sales-order-print-scroll flex-1 overflow-y-auto print:p-0 print:bg-white ${
            viewMode === 'print_preview'
              ? 'bg-slate-200/80 p-4 sm:p-8'
              : 'bg-slate-50 p-6 space-y-6'
          }`}
        >
          {viewMode === 'print_preview' && (
            <div className="max-w-[740px] mx-auto mb-3 flex items-center justify-between gap-3 text-xs text-slate-700 bg-white/90 border border-slate-300 rounded-lg px-4 py-2.5 print:hidden">
              <span>
                <strong>Paper Copy Preview</strong> — Letter / A4 ink-friendly layout ready for
                instant printing.
              </span>
              <button
                type="button"
                onClick={handlePrint}
                className="px-3 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Now</span>
              </button>
            </div>
          )}

          {/* Printable Formal Letterhead Document */}
          <div
            className={
              viewMode === 'print_preview'
                ? 'max-w-[740px] mx-auto bg-white border border-slate-300 shadow-lg p-7 sm:p-10 space-y-5 text-slate-900 print:max-w-none print:border-0 print:shadow-none print:p-0'
                : 'bg-white rounded-xl border border-slate-200 shadow-xs p-6 md:p-8 space-y-6 print:border-0 print:shadow-none print:p-0'
            }
          >
            {/* Header Brand */}
            <div
              className={`flex flex-col sm:flex-row justify-between items-start pb-5 gap-4 ${
                viewMode === 'print_preview'
                  ? 'border-b-2 border-slate-900'
                  : 'border-b border-slate-200 sm:items-center'
              }`}
            >
              <div>
                <span
                  className={`text-[11px] font-bold uppercase tracking-widest block mb-1 ${
                    viewMode === 'print_preview' ? 'text-slate-700' : 'text-blue-600'
                  }`}
                >
                  Official Commercial Sales Order
                </span>
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  PRIME CHOICE MARKETING CORPORATION
                </h1>
                <p className="text-xs text-slate-600 mt-0.5">
                  {branch.name} ({branch.code}) · Warehouse {branch.warehouseCode}
                </p>
                <p className="text-xs text-slate-500">
                  {branch.streetAddress}, {branch.city} · Tel: {branch.phone}
                </p>
                <p className="text-xs text-slate-500">
                  Order Intake Mailbox: <strong className="text-slate-800">{resolvedIntakeMailbox}</strong>
                </p>
              </div>

              <div className="sm:text-right shrink-0">
                <span className="text-[11px] text-slate-500 uppercase font-bold tracking-wider">
                  Order Control No.
                </span>
                <div className="text-xl font-mono font-bold text-slate-900">
                  {order.orderNumber}
                </div>
                <div className="text-xs font-semibold text-slate-700 mt-0.5">
                  Status: {statusMeta.label}
                </div>
                {order.clientPoNumber && (
                  <div className="text-xs text-slate-600 mt-1">
                    Client PO: <span className="font-semibold text-slate-900">{order.clientPoNumber}</span>
                  </div>
                )}
                <div className="text-xs text-slate-500 mt-0.5">
                  Order Date: <span className="font-medium text-slate-800">{order.orderDate}</span>
                </div>
              </div>
            </div>

            {/* Source Email Banner (Standard View only — omitted from clean Paper Copy Preview & print) */}
            {viewMode === 'standard' && order.sourceEmailSubject && (
              <div className="bg-blue-50/70 border border-blue-200/80 rounded-lg p-3 text-xs text-blue-900 flex items-start gap-2.5 print:hidden">
                <Mail className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <div className="font-semibold flex items-center justify-between gap-2">
                    <span>Captured from Client Email: {order.sourceEmailFrom || 'Client'}</span>
                    <span className="text-blue-700 text-[11px]">
                      {order.sourceEmailDate
                        ? new Date(order.sourceEmailDate).toLocaleDateString()
                        : ''}
                    </span>
                  </div>
                  <div className="text-blue-800 text-xs mt-0.5 font-mono line-clamp-1">
                    Subject: &quot;{order.sourceEmailSubject}&quot;
                  </div>
                </div>
              </div>
            )}

            {/* Milestone 1 Lifecycle Banners: Credit Hold / Stock Reservation / Amendment */}
            {viewMode === 'standard' && order.status === 'on_credit_hold' && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-xs text-rose-900 space-y-2.5 print:hidden">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">Order On Credit Hold — Manager Release Required</div>
                    <div className="mt-0.5">
                      {order.creditHoldReason ||
                        'Customer projected exposure exceeds configured credit limit.'}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      attemptStatusChange('approved', 'Credit hold released and order approved')
                    }
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Release Credit Hold &amp; Approve</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => attemptStatusChange('rejected', 'Credit hold rejected')}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-rose-100 text-rose-700 border border-rose-300 font-semibold cursor-pointer"
                  >
                    Reject Order
                  </button>
                </div>
              </div>
            )}

            {viewMode === 'standard' && order.status === 'approved' && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2 print:hidden">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    <strong>Approved (Gate 1 Passed)</strong>
                    {order.approvedBy ? ` by ${order.approvedBy}` : ''}
                    {order.stockReservationExpiresAt
                      ? ` · Stock Reserved until ${order.stockReservationExpiresAt}`
                      : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => attemptStatusChange('queued_legacy', 'Queued for NOAH encoding bot')}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-[11px] cursor-pointer"
                >
                  Queue for NOAH Bot
                </button>
              </div>
            )}

            {viewMode === 'standard' && (order.version || 1) > 1 && (
              <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 text-xs text-indigo-900 flex items-center gap-2 print:hidden">
                <GitBranch className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>
                  <strong>PO Amendment Version v{order.version}</strong>
                  {order.amendmentReason ? ` — ${order.amendmentReason}` : ''}
                </span>
              </div>
            )}

            {viewMode === 'standard' &&
              Array.isArray(order.validationFlags) &&
              order.validationFlags.length > 0 && (
                <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3.5 text-xs space-y-1.5 print:hidden">
                  <div className="font-bold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    <span>Recorded Pre-Approval Control Flags ({order.validationFlags.length})</span>
                  </div>
                  <ul className="space-y-1 text-[11px] text-amber-900/90 list-disc pl-4">
                    {order.validationFlags.map((flag, i) => (
                      <li key={`${flag.type}_${i}`}>{flag.message}</li>
                    ))}
                  </ul>
                </div>
              )}

            {/* Client & Shipping Metadata Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div
                className={`rounded-lg p-4 border space-y-2 ${
                  viewMode === 'print_preview'
                    ? 'bg-white border-slate-300'
                    : 'bg-slate-50 border-slate-200/80'
                }`}
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-slate-600" />
                  <span>Sold To / Client Account</span>
                </div>
                <div>
                  <div className="font-bold text-sm text-slate-900">{order.clientCompany}</div>
                  <div className="text-slate-700 font-medium">{order.clientName}</div>
                </div>
                <div className="pt-1 text-slate-600 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <Mail className="w-3 h-3 text-slate-400" />
                    <span>{order.clientEmail}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Phone className="w-3 h-3 text-slate-400" />
                    <span>{order.clientPhone || 'No phone provided'}</span>
                  </div>
                </div>
              </div>

              <div
                className={`rounded-lg p-4 border space-y-2 ${
                  viewMode === 'print_preview'
                    ? 'bg-white border-slate-300'
                    : 'bg-slate-50 border-slate-200/80'
                }`}
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-slate-600" />
                  <span>Delivery &amp; Commercial Terms</span>
                </div>
                <div>
                  <span className="text-slate-500">Destination Address:</span>
                  <div className="font-medium text-slate-900 mt-0.5">
                    {order.deliveryAddress}
                    {order.city ? `, ${order.city}` : ''}
                    {order.stateOrProvince ? `, ${order.stateOrProvince}` : ''}
                    {order.postalCode ? ` ${order.postalCode}` : ''}
                  </div>
                </div>
                <div className="pt-1 flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Requested Delivery:</span>
                    <span className="font-semibold text-slate-900">
                      {order.requestedDeliveryDate || 'Standard Dispatch'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Payment Terms:</span>
                    <span className="font-semibold text-slate-900">{order.paymentTerms}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Line Items Table */}
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2 flex items-center justify-between">
                <span>Ordered Items &amp; Specifications</span>
                <span className="text-slate-500 font-normal">
                  {order.lineItems.length} line(s) · {totalUnits.toLocaleString('en-PH')} total units
                </span>
              </div>
              <div
                className={`border rounded-lg overflow-hidden ${
                  viewMode === 'print_preview' ? 'border-slate-400' : 'border-slate-200'
                }`}
              >
                <table className="w-full text-left text-xs">
                  <thead
                    className={`font-semibold border-b ${
                      viewMode === 'print_preview'
                        ? 'bg-slate-100 text-slate-900 border-slate-400'
                        : 'bg-slate-100/80 text-slate-700 border-slate-200'
                    }`}
                  >
                    <tr>
                      <th className="py-2.5 px-3 w-10 text-center">#</th>
                      <th className="py-2.5 px-3 w-32">Item Code</th>
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3 text-right w-24">Qty</th>
                      <th className="py-2.5 px-3 text-right w-28">Unit Price</th>
                      <th className="py-2.5 px-3 text-right w-32">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {order.lineItems.map((item, index) => (
                      <tr key={item.id || index}>
                        <td className="py-2.5 px-3 text-center text-slate-500 font-mono">
                          {index + 1}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-800">
                          {item.itemCode}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{item.description}</div>
                          <div className="text-[11px] text-slate-500 uppercase tracking-wider">
                            UOM: {item.uom}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-slate-900 tabular-nums">
                          {item.quantity.toLocaleString('en-PH')}{' '}
                          <span className="text-[11px] font-normal text-slate-500">{item.uom}</span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          ₱
                          {item.unitPrice.toLocaleString('en-PH', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          ₱
                          {item.lineTotal.toLocaleString('en-PH', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Calculations, Amount in Words & Totals */}
            <div className="flex flex-col sm:flex-row justify-between items-start gap-4 pt-1">
              <div className="w-full sm:flex-1 text-xs space-y-2.5">
                <div>
                  <span className="font-semibold text-slate-800 block mb-1">
                    Encoding &amp; Order Notes:
                  </span>
                  <div
                    className={`p-3 border rounded-lg text-slate-700 text-xs ${
                      viewMode === 'print_preview'
                        ? 'bg-white border-slate-300'
                        : 'bg-slate-50 border-slate-200 italic'
                    }`}
                  >
                    {order.notes || 'No special shipping or billing notes recorded.'}
                  </div>
                </div>

                <div
                  className={`p-3 border rounded-lg text-xs text-slate-700 ${
                    viewMode === 'print_preview'
                      ? 'bg-white border-slate-300'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <span className="font-semibold text-slate-900">Amount in Words: </span>
                  <span>{amountInWords}</span>
                </div>

                <div className="text-[11px] text-slate-500">
                  Encoded: {new Date(order.encodedAt || order.createdAt).toLocaleString('en-PH')}
                </div>
              </div>

              <div
                className={`w-full sm:w-72 rounded-lg p-4 border space-y-2 text-xs shrink-0 ${
                  viewMode === 'print_preview'
                    ? 'bg-white border-slate-400'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex justify-between text-slate-700">
                  <span>VATable Sales (Subtotal):</span>
                  <span className="font-mono tabular-nums font-medium">
                    ₱
                    {order.subtotal.toLocaleString('en-PH', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span>12% Philippine VAT:</span>
                  <span className="font-mono tabular-nums font-medium">
                    ₱
                    {order.taxAmount.toLocaleString('en-PH', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
                {order.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Approved Discount:</span>
                    <span className="font-mono tabular-nums font-medium">
                      -₱
                      {order.discountAmount.toLocaleString('en-PH', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                )}
                <div className="pt-2 border-t border-slate-300 flex justify-between items-baseline">
                  <span className="font-bold text-slate-900 text-sm">TOTAL DUE:</span>
                  <span
                    className={`font-bold text-lg font-mono tabular-nums ${
                      viewMode === 'print_preview' ? 'text-slate-900' : 'text-blue-700'
                    }`}
                  >
                    ₱
                    {order.totalAmount.toLocaleString('en-PH', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
              </div>
            </div>

            {/* Commercial Authorization Signatures */}
            <div className="pt-6 border-t border-slate-300 grid grid-cols-1 sm:grid-cols-3 gap-6 text-center text-xs">
              <div>
                <div className="h-12 border-b border-slate-400" />
                <p className="mt-1.5 font-bold text-slate-800">Prepared &amp; Encoded By</p>
                <p className="text-[11px] text-slate-500">Sales Order Desk · {branch.code}</p>
              </div>
              <div>
                <div className="h-12 border-b border-slate-400" />
                <p className="mt-1.5 font-bold text-slate-800">Checked &amp; Released By</p>
                <p className="text-[11px] text-slate-500">Warehouse {branch.warehouseCode}</p>
              </div>
              <div>
                <div className="h-12 border-b border-slate-400" />
                <p className="mt-1.5 font-bold text-slate-800">Client Conforme / Received By</p>
                <p className="text-[11px] text-slate-500">{order.clientCompany}</p>
              </div>
            </div>
          </div>

          {/* Who / When / Where Lifecycle Audit Trail (Standard View only) */}
          {viewMode === 'standard' && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-3 print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wider">
                  <History className="w-4 h-4 text-indigo-600" />
                  <span>Order Lifecycle Audit Trail (Who / When / Where)</span>
                </div>
                {onAmendOrder && !['cancelled', 'rejected'].includes(order.status) && (
                  <button
                    type="button"
                    onClick={() => setShowAmendForm((v) => !v)}
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    <span>Amend PO (Create v{(order.version || 1) + 1})</span>
                  </button>
                )}
              </div>

              {showAmendForm && (
                <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2.5 text-xs">
                  <label className="block font-semibold text-indigo-950">
                    Reason for PO Amendment v{(order.version || 1) + 1} (re-opens Approval Gate 1):
                  </label>
                  <input
                    type="text"
                    value={amendReason}
                    onChange={(e) => setAmendReason(e.target.value)}
                    placeholder="e.g., Client revised quantity on SKU-001 from 10 to 15 boxes"
                    className="w-full px-3 py-2 rounded-lg bg-white border border-indigo-300 text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCreateAmendment}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
                    >
                      Create v{(order.version || 1) + 1} Draft &amp; Review
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAmendForm(false)}
                      className="px-3 py-1.5 rounded-lg bg-white text-slate-600 border border-slate-300 font-medium cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {Array.isArray(order.statusHistory) && order.statusHistory.length > 0 ? (
                <div className="space-y-2">
                  {order.statusHistory.map((entry, idx) => {
                    const entryMeta = getOrderStatusMeta(entry.status);
                    const entryBranch = BRANCHES[entry.branchId] || BRANCHES.davao_main;
                    return (
                      <div
                        key={`${entry.timestamp}_${idx}`}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs"
                      >
                        <div className="flex items-start gap-2.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`px-2 py-0.2 rounded-full text-[10px] font-bold border ${entryMeta.badgeClass}`}
                              >
                                {entryMeta.label}
                              </span>
                              <span className="font-semibold text-slate-800">{entry.changedBy}</span>
                              <span className="text-[11px] text-slate-500">
                                · {entryBranch.name} ({entryBranch.code})
                              </span>
                            </div>
                            {entry.reason && (
                              <div className="text-[11px] text-slate-600 mt-0.5">{entry.reason}</div>
                            )}
                          </div>
                        </div>
                        <span className="text-[11px] font-mono text-slate-500 shrink-0">
                          {new Date(entry.timestamp).toLocaleString('en-PH')}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Encoded on {new Date(order.encodedAt || order.createdAt).toLocaleString('en-PH')} at{' '}
                  {branch.name} ({branch.code}). Future lifecycle transitions will be logged here.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer Status Controls (hidden in physical print) */}
        <div className="px-6 py-3.5 bg-white border-t border-slate-200 space-y-2 text-xs print:hidden">
          {transitionError && (
            <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-medium flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{transitionError}</span>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(order.status === 'pending_review' || order.status === 'encoded') && (
                <button
                  type="button"
                  onClick={() =>
                    attemptStatusChange('approved', 'Approved at Gate 1 — stock reserved')
                  }
                  className="px-3 py-1.5 rounded-lg font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Approve Order (Reserve Stock)</span>
                </button>
              )}
              <span className="text-slate-600 font-medium">Lifecycle Stage:</span>
              <select
                value={order.status}
                onChange={(e) => attemptStatusChange(e.target.value as SalesOrderStatus)}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-md font-semibold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                {selectableStatuses.map((st) => (
                  <option key={st} value={st}>
                    {getOrderStatusMeta(st).label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                onClick={handlePrint}
                type="button"
                className="px-4 py-2 rounded-lg font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Paper Copy</span>
              </button>
              <button
                onClick={onClose}
                type="button"
                className="px-4 py-2 rounded-lg font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
