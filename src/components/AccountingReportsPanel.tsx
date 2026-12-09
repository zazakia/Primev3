/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileBarChart2,
  Printer,
  Scale,
  AlertTriangle,
} from 'lucide-react';
import { BRANCHES, BranchId } from '../types/branchesAndRoles';
import { ChartOfAccount, JournalEntry } from '../types/accounting';
import { InventoryItem, InventoryTransaction } from '../types/inventory';
import {
  buildBalanceSheet,
  buildCashFlowSummary,
  buildIncomeStatement,
  buildTrialBalance,
  buildVatAndWithholdingReport,
  DEFAULT_CHART_OF_ACCOUNTS,
} from '../utils/accountingEngine';
import { buildInventoryValuationSummary } from '../utils/inventoryEngine';
import { formatPhp, PrintableDocumentPayload } from '../utils/printTransactionForms';

type FinancialReportTab =
  | 'trial_balance'
  | 'income_statement'
  | 'balance_sheet'
  | 'cash_flow'
  | 'inventory_valuation'
  | 'bir_tax';

interface AccountingReportsPanelProps {
  journalEntries: JournalEntry[];
  chartOfAccounts: ChartOfAccount[];
  inventoryItems: InventoryItem[];
  inventoryTransactions: InventoryTransaction[];
  onOpenPrintDocument: (payload: PrintableDocumentPayload) => void;
}

export const AccountingReportsPanel: React.FC<AccountingReportsPanelProps> = ({
  journalEntries,
  chartOfAccounts,
  inventoryItems,
  inventoryTransactions,
  onOpenPrintDocument,
}) => {
  const today = new Date().toISOString().split('T')[0];
  const yearStart = `${today.slice(0, 4)}-01-01`;

  const [reportTab, setReportTab] = useState<FinancialReportTab>('income_statement');
  const [branchFilter, setBranchFilter] = useState<BranchId | 'all'>('all');
  const [startDate, setStartDate] = useState<string>(yearStart);
  const [endDate, setEndDate] = useState<string>(today);

  const effectiveCoa =
    chartOfAccounts.length > 0 ? chartOfAccounts : DEFAULT_CHART_OF_ACCOUNTS;

  const trialBalance = useMemo(
    () => buildTrialBalance(journalEntries, effectiveCoa, branchFilter, startDate, endDate),
    [journalEntries, effectiveCoa, branchFilter, startDate, endDate]
  );

  const incomeStatement = useMemo(
    () => buildIncomeStatement(journalEntries, effectiveCoa, branchFilter, startDate, endDate),
    [journalEntries, effectiveCoa, branchFilter, startDate, endDate]
  );

  const balanceSheet = useMemo(
    () => buildBalanceSheet(journalEntries, effectiveCoa, branchFilter, endDate),
    [journalEntries, effectiveCoa, branchFilter, endDate]
  );

  const cashFlow = useMemo(
    () => buildCashFlowSummary(journalEntries, branchFilter, startDate, endDate),
    [journalEntries, branchFilter, startDate, endDate]
  );

  const inventorySummary = useMemo(
    () =>
      buildInventoryValuationSummary(
        inventoryItems,
        inventoryTransactions,
        branchFilter,
        startDate,
        endDate
      ),
    [inventoryItems, inventoryTransactions, branchFilter, startDate, endDate]
  );

  const vatReport = useMemo(
    () => buildVatAndWithholdingReport(journalEntries, branchFilter, startDate, endDate),
    [journalEntries, branchFilter, startDate, endDate]
  );

  const branchLabel =
    branchFilter === 'all'
      ? 'Consolidated (Davao + GenSan)'
      : `${BRANCHES[branchFilter].name} (${BRANCHES[branchFilter].warehouseCode})`;
  const periodLabel = `${startDate} to ${endDate}`;

  const handlePrintCurrentReport = () => {
    if (reportTab === 'trial_balance') {
      onOpenPrintDocument({
        kind: 'financial_report',
        data: { reportTitle: 'Trial Balance', periodLabel, branchLabel, trialBalance },
      });
    } else if (reportTab === 'income_statement') {
      onOpenPrintDocument({
        kind: 'financial_report',
        data: {
          reportTitle: 'Income Statement (Profit & Loss)',
          periodLabel,
          branchLabel,
          incomeStatement,
        },
      });
    } else if (reportTab === 'balance_sheet') {
      onOpenPrintDocument({
        kind: 'financial_report',
        data: {
          reportTitle: 'Statement of Financial Position (Balance Sheet)',
          periodLabel: `As of ${endDate}`,
          branchLabel,
          balanceSheet,
        },
      });
    } else if (reportTab === 'bir_tax') {
      onOpenPrintDocument({
        kind: 'financial_report',
        data: {
          reportTitle: 'Philippine BIR VAT & Withholding Tax Schedule',
          periodLabel,
          branchLabel,
          vat: vatReport,
        },
      });
    } else {
      onOpenPrintDocument({
        kind: 'financial_report',
        data: {
          reportTitle: 'Executive Financial Pack (P&L, Balance Sheet & Trial Balance)',
          periodLabel,
          branchLabel,
          incomeStatement,
          balanceSheet,
          trialBalance,
          vat: vatReport,
        },
      });
    }
  };

  const handleExportCsv = () => {
    let csvRows: string[][] = [];
    let filename = `primeflow-${reportTab}-${endDate}.csv`;

    if (reportTab === 'trial_balance') {
      csvRows = [
        ['Code', 'Account Name', 'Category', 'Period Debit', 'Period Credit', 'Ending Debit', 'Ending Credit'],
        ...trialBalance.rows.map((r) => [
          r.accountCode,
          r.accountName,
          r.category,
          r.periodDebit.toFixed(2),
          r.periodCredit.toFixed(2),
          r.endingDebit.toFixed(2),
          r.endingCredit.toFixed(2),
        ]),
      ];
    } else if (reportTab === 'inventory_valuation') {
      csvRows = [
        [
          'SKU',
          'Name',
          'Warehouse',
          'Beginning',
          'Receive',
          'Cust Return',
          'Adj In',
          'Transfer In',
          'Sales',
          'Return Supplier',
          'Adj Out',
          'Transfer Out',
          'Ending Qty',
          'MAC',
          'Ending Value',
        ],
        ...inventorySummary.map((r) => [
          r.sku,
          r.name,
          r.warehouseCode,
          String(r.beginningQty),
          String(r.receiveQty),
          String(r.customerReturnQty),
          String(r.adjustmentInQty),
          String(r.transferInQty),
          String(r.salesQty),
          String(r.returnToSupplierQty),
          String(r.adjustmentOutQty),
          String(r.transferOutQty),
          String(r.endingQty),
          r.movingAvgCost.toFixed(2),
          r.endingValue.toFixed(2),
        ]),
      ];
    } else if (reportTab === 'income_statement') {
      csvRows = [
        ['Line Item', 'Amount (PHP)'],
        ['Gross Sales', incomeStatement.grossSales.toFixed(2)],
        ['Sales Returns', (-incomeStatement.salesReturns).toFixed(2)],
        ['Sales Discounts', (-incomeStatement.salesDiscounts).toFixed(2)],
        ['Net Sales', incomeStatement.netSales.toFixed(2)],
        ['Cost of Goods Sold', (-incomeStatement.costOfGoodsSold).toFixed(2)],
        ['Gross Profit', incomeStatement.grossProfit.toFixed(2)],
        ['Other Income', incomeStatement.otherIncome.toFixed(2)],
        ['Total Operating Expenses', (-incomeStatement.totalOperatingExpenses).toFixed(2)],
        ['Net Income', incomeStatement.netIncome.toFixed(2)],
      ];
    } else {
      csvRows = [
        ['Section', 'Account Code', 'Account Name', 'Balance (PHP)'],
        ...balanceSheet.assets.map((a) => ['Asset', a.accountCode, a.accountName, a.balance.toFixed(2)]),
        ...balanceSheet.liabilities.map((l) => ['Liability', l.accountCode, l.accountName, l.balance.toFixed(2)]),
        ...balanceSheet.equity.map((e) => ['Equity', e.accountCode, e.accountName, e.balance.toFixed(2)]),
        ['Equity', 'NET_INC', 'Current Period Net Income', balanceSheet.currentPeriodNetIncome.toFixed(2)],
      ];
    }

    const csv = csvRows
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Report branch filter"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value as BranchId | 'all')}
            className="px-2.5 py-1.5 text-xs font-semibold border border-slate-300 rounded-md bg-white text-slate-800"
          >
            <option value="all">Consolidated (All Branches)</option>
            <option value="davao_main">Davao Main (WH-DVO-01)</option>
            <option value="gensan">General Santos (WH-GES-02)</option>
          </select>

          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <label className="font-semibold">From</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono"
            />
            <label className="font-semibold">To</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handlePrintCurrentReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / PDF (A4 / A5)</span>
          </button>
        </div>
      </div>

      {/* Report Selector Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-2">
        {[
          { id: 'income_statement', label: 'Income Statement (P&L)' },
          { id: 'balance_sheet', label: 'Balance Sheet' },
          { id: 'trial_balance', label: 'Trial Balance' },
          { id: 'cash_flow', label: 'Cash Flow Summary' },
          { id: 'inventory_valuation', label: 'Inventory Movement & Valuation' },
          { id: 'bir_tax', label: 'BIR VAT & Form 2307 / EWT' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setReportTab(t.id as FinancialReportTab)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              reportTab === t.id
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* REPORT 1: INCOME STATEMENT (P&L) */}
      {reportTab === 'income_statement' && (
        <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <div>
              <div className="text-sm font-bold text-slate-900">
                Statement of Comprehensive Income (Profit &amp; Loss)
              </div>
              <div className="text-xs text-slate-500">
                {branchLabel} · {periodLabel}
              </div>
            </div>
            <div className="text-right font-mono tabular-nums">
              <div className="text-[10px] uppercase font-bold text-slate-500">Gross Margin</div>
              <div className="text-sm font-bold text-blue-700">
                {incomeStatement.grossMarginPct.toFixed(1)}%
              </div>
            </div>
          </div>
          <table className="w-full text-xs">
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-2.5 px-4 font-medium text-slate-800">
                  4100 · Gross Commercial Sales Revenue
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                  {formatPhp(incomeStatement.grossSales)}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 text-slate-600 pl-8">
                  Less: 4110 · Sales Returns &amp; Allowances
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-rose-700">
                  ({formatPhp(incomeStatement.salesReturns)})
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 text-slate-600 pl-8">
                  Less: 4120 · Sales Discounts
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-rose-700">
                  ({formatPhp(incomeStatement.salesDiscounts)})
                </td>
              </tr>
              <tr className="bg-slate-50/80 font-bold">
                <td className="py-2.5 px-4 text-slate-900">Net Sales Revenue</td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                  {formatPhp(incomeStatement.netSales)}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 text-slate-700 pl-8">
                  Less: 5100 · Cost of Goods Sold (Moving Weighted Average)
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-rose-700">
                  ({formatPhp(incomeStatement.costOfGoodsSold)})
                </td>
              </tr>
              {incomeStatement.purchaseReturnVariance !== 0 && (
                <tr>
                  <td className="py-2.5 px-4 text-slate-700 pl-8">
                    5110 · Purchase Return &amp; Cost Variance
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    ({formatPhp(incomeStatement.purchaseReturnVariance)})
                  </td>
                </tr>
              )}
              <tr className="bg-blue-50/60 font-bold">
                <td className="py-2.5 px-4 text-slate-900">Gross Profit</td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-blue-800">
                  {formatPhp(incomeStatement.grossProfit)}
                </td>
              </tr>
              {incomeStatement.otherIncome !== 0 && (
                <tr>
                  <td className="py-2.5 px-4 text-slate-700">
                    4200 · Other Income (Inventory Overage / Adjustment Gain)
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                    {formatPhp(incomeStatement.otherIncome)}
                  </td>
                </tr>
              )}
              {incomeStatement.operatingExpenses.map((e) => (
                <tr key={e.accountCode}>
                  <td className="py-2.5 px-4 text-slate-700 pl-8">
                    Less: {e.accountCode} · {e.accountName}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-rose-700">
                    ({formatPhp(e.amount)})
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-900 text-white font-bold text-sm">
                <td className="py-3 px-4">NET INCOME / (LOSS)</td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">
                  {formatPhp(incomeStatement.netIncome)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* REPORT 2: BALANCE SHEET */}
      {reportTab === 'balance_sheet' && (
        <div className="space-y-3">
          <div
            className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between ${
              balanceSheet.isBalanced
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              {balanceSheet.isBalanced ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <AlertTriangle className="w-4 h-4" />
              )}
              <span>
                {balanceSheet.isBalanced
                  ? 'Accounting Equation Verified: Assets = Liabilities + Equity (₱0.00 Variance)'
                  : `Balance Sheet Variance Detected: ${formatPhp(balanceSheet.variance)}`}
              </span>
            </div>
            <span className="font-mono font-bold tabular-nums">
              As of {endDate}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Assets */}
            <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-900">
                ASSETS
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-100">
                  {balanceSheet.assets.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="py-6 text-center text-slate-400">
                        No asset balances posted yet.
                      </td>
                    </tr>
                  ) : (
                    balanceSheet.assets.map((a) => (
                      <tr key={a.accountCode}>
                        <td className="py-2 px-4">
                          <span className="font-mono text-slate-500 mr-2">{a.accountCode}</span>
                          <span className="font-medium text-slate-800">{a.accountName}</span>
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums font-semibold">
                          {formatPhp(a.balance)}
                        </td>
                      </tr>
                    ))
                  )}
                  <tr className="bg-slate-900 text-white font-bold">
                    <td className="py-2.5 px-4">TOTAL ASSETS</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatPhp(balanceSheet.totalAssets)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Liabilities & Equity */}
            <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-900">
                LIABILITIES &amp; SHAREHOLDERS&apos; EQUITY
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-100">
                  {balanceSheet.liabilities.map((l) => (
                    <tr key={l.accountCode}>
                      <td className="py-2 px-4">
                        <span className="font-mono text-slate-500 mr-2">{l.accountCode}</span>
                        <span className="font-medium text-slate-800">{l.accountName}</span>
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatPhp(l.balance)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-bold">
                    <td className="py-2 px-4 text-slate-800">Total Liabilities</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">
                      {formatPhp(balanceSheet.totalLiabilities)}
                    </td>
                  </tr>
                  {balanceSheet.equity.map((e) => (
                    <tr key={e.accountCode}>
                      <td className="py-2 px-4">
                        <span className="font-mono text-slate-500 mr-2">{e.accountCode}</span>
                        <span className="font-medium text-slate-800">{e.accountName}</span>
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatPhp(e.balance)}
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td className="py-2 px-4 italic text-slate-700">
                      Current Period Net Income / (Loss)
                    </td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatPhp(balanceSheet.currentPeriodNetIncome)}
                    </td>
                  </tr>
                  <tr className="bg-slate-50 font-bold">
                    <td className="py-2 px-4 text-slate-800">Total Equity</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">
                      {formatPhp(balanceSheet.totalEquity)}
                    </td>
                  </tr>
                  <tr className="bg-slate-900 text-white font-bold">
                    <td className="py-2.5 px-4">TOTAL LIABILITIES &amp; EQUITY</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatPhp(balanceSheet.totalLiabilitiesAndEquity)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* REPORT 3: TRIAL BALANCE */}
      {reportTab === 'trial_balance' && (
        <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-blue-600" />
              <span className="text-sm font-bold text-slate-900">Trial Balance</span>
            </div>
            <span
              className={`text-xs font-bold font-mono ${
                trialBalance.isBalanced ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {trialBalance.isBalanced
                ? 'BALANCED · ₱0.00 VARIANCE'
                : `OUT OF BALANCE · ${formatPhp(trialBalance.variance)}`}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                <tr>
                  <th className="text-left py-2 px-4">Code</th>
                  <th className="text-left py-2 px-3">Account Name</th>
                  <th className="text-left py-2 px-3">Category</th>
                  <th className="text-right py-2 px-3">Period Debit</th>
                  <th className="text-right py-2 px-3">Period Credit</th>
                  <th className="text-right py-2 px-3">Ending Debit</th>
                  <th className="text-right py-2 px-4">Ending Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {trialBalance.rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center font-sans text-slate-500">
                      No posted journal entries in this date range.
                    </td>
                  </tr>
                ) : (
                  trialBalance.rows.map((r) => (
                    <tr key={r.accountCode} className="hover:bg-slate-50">
                      <td className="py-2 px-4 font-bold text-slate-800">{r.accountCode}</td>
                      <td className="py-2 px-3 font-sans font-medium text-slate-900">
                        {r.accountName}
                      </td>
                      <td className="py-2 px-3 font-sans text-[11px] uppercase text-slate-500">
                        {r.category}
                      </td>
                      <td className="py-2 px-3 text-right">{formatPhp(r.periodDebit)}</td>
                      <td className="py-2 px-3 text-right">{formatPhp(r.periodCredit)}</td>
                      <td className="py-2 px-3 text-right font-semibold">
                        {r.endingDebit > 0 ? formatPhp(r.endingDebit) : '—'}
                      </td>
                      <td className="py-2 px-4 text-right font-semibold">
                        {r.endingCredit > 0 ? formatPhp(r.endingCredit) : '—'}
                      </td>
                    </tr>
                  ))
                )}
                <tr className="bg-slate-900 text-white font-bold">
                  <td colSpan={3} className="py-2.5 px-4 font-sans">
                    TOTALS
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {formatPhp(trialBalance.totalPeriodDebit)}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {formatPhp(trialBalance.totalPeriodCredit)}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {formatPhp(trialBalance.totalEndingDebit)}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    {formatPhp(trialBalance.totalEndingCredit)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* REPORT 4: CASH FLOW SUMMARY */}
      {reportTab === 'cash_flow' && (
        <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
            <div className="text-sm font-bold text-slate-900">
              Operating Cash Flow Summary (Accounts 1010 &amp; 1020)
            </div>
            <div className="text-xs text-slate-500">
              {branchLabel} · {periodLabel}
            </div>
          </div>
          <table className="w-full text-xs">
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-2.5 px-4 text-slate-800 font-medium">
                  Cash Collections from Customers (AR Settlements)
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                  +{formatPhp(cashFlow.cashInflowsAr)}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 text-slate-800 font-medium">
                  Cash &amp; Check Disbursements to Suppliers (AP Vouchers)
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-rose-700 font-semibold">
                  -{formatPhp(cashFlow.cashOutflowsAp)}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 text-slate-800 font-medium">
                  Other Operating &amp; Manual Cash Movements (Net)
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                  {formatPhp(cashFlow.otherOperatingCashNet)}
                </td>
              </tr>
              <tr className="bg-slate-50 font-bold">
                <td className="py-2.5 px-4 text-slate-900">Net Cash Change in Period</td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                  {formatPhp(cashFlow.netCashChange)}
                </td>
              </tr>
              <tr className="bg-slate-900 text-white font-bold text-sm">
                <td className="py-3 px-4">ENDING CASH &amp; BANK BALANCE (AS OF {endDate})</td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">
                  {formatPhp(cashFlow.endingCashBalance)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* REPORT 5: INVENTORY MOVEMENT & VALUATION SUMMARY (ALL 4 IN & 4 OUT) */}
      {reportTab === 'inventory_valuation' && (
        <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileBarChart2 className="w-4 h-4 text-blue-600" />
              <span className="text-sm font-bold text-slate-900">
                Inventory Movement &amp; Valuation Summary (4 IN &amp; 4 OUT)
              </span>
            </div>
            <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">
              Total Ending Value:{' '}
              {formatPhp(inventorySummary.reduce((s, r) => s + r.endingValue, 0))}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                <tr>
                  <th className="text-left py-2 px-3">SKU · WH</th>
                  <th className="text-right py-2 px-2">Beg</th>
                  <th className="text-right py-2 px-2 text-emerald-700">Recv</th>
                  <th className="text-right py-2 px-2 text-emerald-700">CRet</th>
                  <th className="text-right py-2 px-2 text-emerald-700">Adj+</th>
                  <th className="text-right py-2 px-2 text-emerald-700">TrIn</th>
                  <th className="text-right py-2 px-2 text-rose-700">Sales</th>
                  <th className="text-right py-2 px-2 text-rose-700">RTS</th>
                  <th className="text-right py-2 px-2 text-rose-700">Adj-</th>
                  <th className="text-right py-2 px-2 text-rose-700">TrOut</th>
                  <th className="text-right py-2 px-2">End Qty</th>
                  <th className="text-right py-2 px-2">MAC</th>
                  <th className="text-right py-2 px-3">End Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {inventorySummary.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="py-8 text-center font-sans text-slate-500">
                      No inventory SKUs configured yet.
                    </td>
                  </tr>
                ) : (
                  inventorySummary.map((r) => (
                    <tr key={`${r.itemId}_${r.branchId}`} className="hover:bg-slate-50">
                      <td className="py-2 px-3">
                        <div className="font-bold text-slate-900">{r.sku}</div>
                        <div className="text-[10px] text-slate-500 font-sans">
                          {r.warehouseCode}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right">{r.beginningQty}</td>
                      <td className="py-2 px-2 text-right text-emerald-700">{r.receiveQty || '—'}</td>
                      <td className="py-2 px-2 text-right text-emerald-700">{r.customerReturnQty || '—'}</td>
                      <td className="py-2 px-2 text-right text-emerald-700">{r.adjustmentInQty || '—'}</td>
                      <td className="py-2 px-2 text-right text-emerald-700">{r.transferInQty || '—'}</td>
                      <td className="py-2 px-2 text-right text-rose-700">{r.salesQty || '—'}</td>
                      <td className="py-2 px-2 text-right text-rose-700">{r.returnToSupplierQty || '—'}</td>
                      <td className="py-2 px-2 text-right text-rose-700">{r.adjustmentOutQty || '—'}</td>
                      <td className="py-2 px-2 text-right text-rose-700">{r.transferOutQty || '—'}</td>
                      <td className="py-2 px-2 text-right font-bold text-slate-900">{r.endingQty}</td>
                      <td className="py-2 px-2 text-right">{formatPhp(r.movingAvgCost)}</td>
                      <td className="py-2 px-3 text-right font-bold text-slate-900">
                        {formatPhp(r.endingValue)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* REPORT 6: PHILIPPINE BIR VAT & FORM 2307 / EWT SCHEDULE */}
      {reportTab === 'bir_tax' && (
        <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
            <div className="text-sm font-bold text-slate-900">
              Philippine BIR VAT &amp; Withholding Tax Schedule (Forms 2550Q / 2307 / 0619-E)
            </div>
            <div className="text-xs text-slate-500">
              Derived directly from GL accounts 2210, 1310, 1320, and 2220 · {periodLabel}
            </div>
          </div>
          <table className="w-full text-xs">
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-2.5 px-4 font-medium text-slate-800">
                  2210 · 12% Output VAT on Commercial Sales
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                  {formatPhp(vatReport.outputVat)}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-medium text-slate-800">
                  1310 · Less: 12% Input VAT on VAT-Registered Supplier Purchases
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                  ({formatPhp(vatReport.inputVat)})
                </td>
              </tr>
              <tr className="bg-slate-50 font-bold">
                <td className="py-2.5 px-4 text-slate-900">
                  {vatReport.netVatPayable >= 0
                    ? 'Net VAT Payable to BIR'
                    : 'Creditable Excess Input VAT Carry-Over'}
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                  {formatPhp(Math.abs(vatReport.netVatPayable))}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-medium text-slate-800">
                  1320 · Creditable Withholding Tax (BIR Form 2307 Receivable from Clients)
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                  {formatPhp(vatReport.bir2307CwtReceivable)}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-medium text-slate-800">
                  2220 · Expanded Withholding Tax (EWT) Payable on Supplier Bills &amp; Vouchers
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-rose-700">
                  {formatPhp(vatReport.ewtPayableToBir)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
