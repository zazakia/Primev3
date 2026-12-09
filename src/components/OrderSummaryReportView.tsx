/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  Download,
  Eye,
  FileBarChart2,
  FileText,
  Layers,
  Package,
  Printer,
  Receipt,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import { BranchId } from '../types/branchesAndRoles';
import { SalesOrder } from '../types/salesOrder';
import {
  buildBranchOrderSummary,
  downloadOrderSummaryPdf,
  formatStatusDisplay,
  printOrderSummaryReport,
} from '../utils/orderSummaryReport';

interface OrderSummaryReportViewProps {
  salesOrders: SalesOrder[];
  currentBranch: BranchId;
  currentUserName?: string;
  onOpenOrderDetail?: (order: SalesOrder) => void;
  onToast?: (message: string) => void;
}

function formatPhp(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₱${safe.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const OrderSummaryReportView: React.FC<OrderSummaryReportViewProps> = ({
  salesOrders,
  currentBranch,
  currentUserName = 'ERP Authorized User',
  onOpenOrderDetail,
  onToast,
}) => {
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [includeCancelled, setIncludeCancelled] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);

  const summary = useMemo(
    () =>
      buildBranchOrderSummary(salesOrders, currentBranch, {
        includeCancelled,
        dateFrom,
        dateTo,
      }),
    [salesOrders, currentBranch, includeCancelled, dateFrom, dateTo]
  );

  const hasActiveFilters = Boolean(dateFrom || dateTo || includeCancelled);

  const handleExportPdf = () => {
    setIsExportingPdf(true);
    try {
      const fileName = downloadOrderSummaryPdf(summary, currentUserName);
      onToast?.(`Exported PDF report "${fileName}".`);
    } catch (err: unknown) {
      onToast?.(
        `Unable to generate PDF: ${err instanceof Error ? err.message : 'Unexpected error'}`
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrintReport = () => {
    printOrderSummaryReport(summary, currentUserName);
  };

  const handleResetFilters = () => {
    setDateFrom('');
    setDateTo('');
    setIncludeCancelled(false);
  };

  return (
    <div className="space-y-6" data-testid="order-summary-report">
      {/* Header & Export Actions */}
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white rounded-2xl p-6 sm:p-7 shadow-lg border border-slate-800">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30 inline-flex items-center gap-1.5">
                <FileBarChart2 className="w-3.5 h-3.5" />
                Order Summary Report
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 inline-flex items-center gap-1">
                <Building2 className="w-3 h-3" />
                {summary.branch.code} · {summary.branch.warehouseCode}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              {summary.branch.name} — Sales &amp; 12% VAT Summary
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Branch-level aggregation of VATable sales, 12% Philippine Output VAT, approved
              discounts, and commercial order totals for{' '}
              <span className="text-white font-medium">
                {summary.branch.streetAddress}, {summary.branch.city}
              </span>
              .
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handlePrintReport}
              className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-xl font-semibold text-xs inline-flex items-center gap-2 border border-slate-700 transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print Report</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-semibold text-xs inline-flex items-center gap-2 shadow-lg shadow-blue-600/30 transition-all disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{isExportingPdf ? 'Generating PDF...' : 'Export PDF'}</span>
            </button>
          </div>
        </div>

        {/* Date Range & Filter Controls */}
        <div className="mt-5 pt-4 border-t border-slate-800 flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="summary-date-from"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                From Order Date
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="summary-date-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="pl-8 pr-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-white focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="summary-date-to"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                To Order Date
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="summary-date-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="pl-8 pr-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-white focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 px-3 py-1.5 bg-slate-800/80 border border-slate-700 rounded-lg text-xs text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeCancelled}
                onChange={(e) => setIncludeCancelled(e.target.checked)}
                className="rounded border-slate-600 text-blue-600 focus:ring-blue-500"
              />
              <span>Include Cancelled ({summary.cancelledCount})</span>
            </label>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Filters</span>
              </button>
            )}
          </div>

          <div className="text-[11px] text-slate-400">
            Showing <strong className="text-white">{summary.orderCount}</strong> active order(s) for{' '}
            <strong className="text-slate-200">{summary.branch.warehouseCode}</strong>
          </div>
        </div>
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Branch Orders
            </p>
            <p className="text-2xl font-bold text-slate-900 mt-1">{summary.orderCount}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {summary.totalUnits.toLocaleString('en-PH')} total units
              {summary.cancelledCount > 0 && !includeCancelled
                ? ` · ${summary.cancelledCount} cancelled excl.`
                : ''}
            </p>
          </div>
          <div className="p-3 bg-blue-50 text-blue-600 rounded-xl">
            <Layers className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              VATable Sales (Net)
            </p>
            <p className="text-2xl font-bold text-slate-900 mt-1 font-mono">
              {formatPhp(summary.vatableSalesSubtotal)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Base sales exclusive of 12% VAT</p>
          </div>
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-xl">
            <FileText className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              12% Philippine VAT
            </p>
            <p className="text-2xl font-bold text-amber-700 mt-1 font-mono">
              {formatPhp(summary.totalVat12)}
            </p>
            <p className="text-[11px] text-amber-700/80 font-medium mt-0.5">
              Aggregated Output VAT
            </p>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
            <Receipt className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Gross Total Sales
            </p>
            <p className="text-2xl font-bold text-emerald-700 mt-1 font-mono">
              {formatPhp(summary.grossSalesTotal)}
            </p>
            <p className="text-[11px] text-emerald-600 font-medium mt-0.5">
              Avg order: {formatPhp(summary.averageOrderValue)}
            </p>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
            <TrendingUp className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* VAT Computation & Status/Client Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Philippine VAT Computation Card */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Philippine VAT Computation Summary
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Tax reconciliation for {summary.branch.name}
            </p>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-slate-600">VATable Sales Subtotal (Net)</span>
              <span className="font-mono font-semibold text-slate-900">
                {formatPhp(summary.vatableSalesSubtotal)}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-slate-600">Plus: 12% Output VAT</span>
              <span className="font-mono font-semibold text-amber-700">
                {formatPhp(summary.totalVat12)}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-slate-600">Less: Approved Discounts</span>
              <span className="font-mono font-semibold text-emerald-700">
                -{formatPhp(summary.totalDiscounts)}
              </span>
            </div>
            <div className="py-3 flex items-center justify-between bg-slate-50 px-3 rounded-lg mt-1 border border-slate-200">
              <span className="font-bold text-slate-900">Total Gross Sales (PHP)</span>
              <span className="font-mono text-sm font-extrabold text-slate-900">
                {formatPhp(summary.grossSalesTotal)}
              </span>
            </div>
            {summary.estimatedWithholdingTax > 0 && (
              <div className="py-2.5 flex items-center justify-between text-slate-500">
                <span>Recorded BIR 2307 Withholding (EWT)</span>
                <span className="font-mono font-medium">
                  {formatPhp(summary.estimatedWithholdingTax)}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Status Breakdown */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-slate-900">Breakdown by Order Status</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Distribution of sales and 12% VAT across pipeline stages
            </p>
          </div>

          {summary.statusBreakdown.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No active branch orders to categorize.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2.5 font-semibold">Status</th>
                    <th className="py-2 px-2 text-right font-semibold">Count</th>
                    <th className="py-2 px-2.5 text-right font-semibold">VAT (12%)</th>
                    <th className="py-2 px-2.5 text-right font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.statusBreakdown.map((row) => (
                    <tr key={row.status}>
                      <td className="py-2 px-2.5 font-medium text-slate-800">{row.label}</td>
                      <td className="py-2 px-2 text-right font-mono text-slate-700">
                        {row.orderCount}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono text-slate-600">
                        {formatPhp(row.vatAmount)}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900">
                        {formatPhp(row.totalAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Top Branch Clients */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
          <div className="mb-3">
            <h3 className="text-sm font-bold text-slate-900">Top Branch Accounts</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Highest-volume accounts for {summary.branch.code}
            </p>
          </div>

          {summary.topClients.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No client accounts recorded in this period.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2.5 font-semibold">Client</th>
                    <th className="py-2 px-2 text-right font-semibold">SOs</th>
                    <th className="py-2 px-2.5 text-right font-semibold">Total Sales</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.topClients.slice(0, 6).map((client) => (
                    <tr key={client.clientCompany}>
                      <td className="py-2 px-2.5 font-medium text-slate-800 truncate max-w-[160px]">
                        {client.clientCompany}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-600">
                        {client.orderCount}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900">
                        {formatPhp(client.totalAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Itemized Branch Sales & VAT Ledger Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Branch Sales Orders &amp; VAT Schedule
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Orders assigned to {summary.branch.name} ({summary.branch.warehouseCode}) included in
              the summary export.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 self-start sm:self-auto">
            {summary.orders.length} {summary.orders.length === 1 ? 'Order' : 'Orders'}
          </span>
        </div>

        <div className="overflow-x-auto">
          {summary.orders.length === 0 ? (
            <div className="py-12 px-4 text-center text-slate-500 space-y-3">
              <Package className="w-10 h-10 mx-auto text-slate-300" />
              <p className="text-sm font-medium">
                No sales orders found for {summary.branch.name}
                {hasActiveFilters ? ' matching the selected date filters' : ''}.
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                >
                  Clear Report Filters
                </button>
              )}
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Order No.</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Client Account</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">VATable Subtotal</th>
                  <th className="py-3 px-4 text-right">12% VAT</th>
                  <th className="py-3 px-4 text-right">Discount</th>
                  <th className="py-3 px-4 text-right">Total Sales (₱)</th>
                  {onOpenOrderDetail && <th className="py-3 px-4 text-right">Detail</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.orders.map((order) => (
                  <tr key={order.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-slate-900">
                      {order.orderNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {order.orderDate}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-800">{order.clientCompany}</div>
                      <div className="text-[11px] text-slate-500">{order.clientName}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                        {formatStatusDisplay(order.status)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-700">
                      {formatPhp(order.subtotal)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-amber-700">
                      {formatPhp(order.taxAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-emerald-700">
                      {order.discountAmount > 0 ? `-${formatPhp(order.discountAmount)}` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                      {formatPhp(order.totalAmount)}
                    </td>
                    {onOpenOrderDetail && (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenOrderDetail(order)}
                          className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors cursor-pointer"
                          title={`View ${order.orderNumber}`}
                          aria-label={`View sales order ${order.orderNumber}`}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900">
                <tr>
                  <td colSpan={4} className="py-3 px-4">
                    BRANCH TOTALS ({summary.orderCount} ORDERS)
                  </td>
                  <td className="py-3 px-4 text-right font-mono">
                    {formatPhp(summary.vatableSalesSubtotal)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-amber-800">
                    {formatPhp(summary.totalVat12)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-emerald-800">
                    -{formatPhp(summary.totalDiscounts)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-slate-900">
                    {formatPhp(summary.grossSalesTotal)}
                  </td>
                  {onOpenOrderDetail && <td />}
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
