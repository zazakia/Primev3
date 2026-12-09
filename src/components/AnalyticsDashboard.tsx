/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  TrendingUp,
  CreditCard,
  Users,
  ChevronDown,
  ChevronUp,
  DollarSign,
  Clock,
  Sparkles,
  ArrowUpRight,
  ShieldCheck,
  Calendar,
} from 'lucide-react';
import { CustomerRecord } from '../types/customer';
import { BankCheckRecord } from '../types/check';

interface AnalyticsDashboardProps {
  customers: CustomerRecord[];
  checks: BankCheckRecord[];
  onOpenScanCheck?: () => void;
  onOpenScanCustomer?: () => void;
  onOpenDepositSlip?: () => void;
}

interface MonthlyDataPoint {
  month: string;
  checkVolumePHP: number;
  checkCount: number;
  undepositedPHP: number;
  depositedPHP: number;
  customerRegistrations: number;
  aiScannedCustomers: number;
}

export const AnalyticsDashboard: React.FC<AnalyticsDashboardProps> = ({
  customers,
  checks,
  onOpenScanCheck,
  onOpenScanCustomer,
  onOpenDepositSlip,
}) => {
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  const [activeMetricTab, setActiveMetricTab] = useState<'combined' | 'checks' | 'customers'>('combined');

  // Compute aggregated monthly trends for the past 6 months from live records only
  const monthlyData = useMemo<MonthlyDataPoint[]>(() => {
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const now = new Date();
    const result: MonthlyDataPoint[] = [];

    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mName = `${monthNames[d.getMonth()]} ${d.getFullYear().toString().slice(2)}`;

      // Match actual live checks created or dated in this month
      const matchedChecks = checks.filter((c) => {
        const cDate = new Date(c.checkDate || c.createdAt);
        return !Number.isNaN(cDate.getTime()) && cDate.getFullYear() === d.getFullYear() && cDate.getMonth() === d.getMonth();
      });

      // Match actual live customers created in this month
      const matchedCustomers = customers.filter((c) => {
        const regDate = new Date(c.createdAt);
        return !Number.isNaN(regDate.getTime()) && regDate.getFullYear() === d.getFullYear() && regDate.getMonth() === d.getMonth();
      });

      const actualVol = matchedChecks.reduce((sum, c) => sum + (c.amount || 0), 0);
      const actualUndeposited = matchedChecks
        .filter((c) => c.status === 'undeposited')
        .reduce((sum, c) => sum + (c.amount || 0), 0);
      const actualDeposited = matchedChecks
        .filter((c) => c.status !== 'undeposited')
        .reduce((sum, c) => sum + (c.amount || 0), 0);

      result.push({
        month: mName,
        checkVolumePHP: actualVol,
        checkCount: matchedChecks.length,
        undepositedPHP: actualUndeposited,
        depositedPHP: actualDeposited,
        customerRegistrations: matchedCustomers.length,
        aiScannedCustomers: matchedCustomers.filter((c) => !!c.sourceDocument).length,
      });
    }

    return result;
  }, [checks, customers]);

  // Overall totals and KPI indicators
  const kpi = useMemo(() => {
    const totalCheckVolume = checks.reduce((sum, c) => sum + (c.amount || 0), 0);
    const undepositedChecks = checks.filter((c) => c.status === 'undeposited');
    const undepositedTotal = undepositedChecks.reduce((sum, c) => sum + (c.amount || 0), 0);
    const depositedChecks = checks.filter((c) => c.status === 'deposited' || c.status === 'cleared');
    const depositedTotal = depositedChecks.reduce((sum, c) => sum + (c.amount || 0), 0);

    const totalCustomers = customers.length;
    const aiExtractedCustomers = customers.filter((c) => !!c.sourceDocument).length;

    // Average confidence across checks and customers (null if no scored scans yet)
    const scores: number[] = [];
    checks.forEach((c) => {
      if (typeof c.confidenceScore === 'number') scores.push(c.confidenceScore);
    });
    customers.forEach((c) => {
      if (typeof c.confidenceScore === 'number') scores.push(c.confidenceScore);
    });
    const avgConfidence =
      scores.length > 0
        ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
        : null;

    const avgCheckAmount = checks.length > 0 ? Math.round(totalCheckVolume / checks.length) : 0;

    return {
      totalCheckVolume,
      undepositedTotal,
      undepositedCount: undepositedChecks.length,
      depositedTotal,
      depositedCount: depositedChecks.length,
      totalCustomers,
      aiExtractedCustomers,
      avgConfidence,
      avgCheckAmount,
    };
  }, [checks, customers]);

  return (
    <section className="mb-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden transition-all">
      {/* Dashboard Top Header Bar */}
      <div className="px-6 py-4 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#002b66] to-indigo-600 text-white flex items-center justify-center shadow-xs">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display font-bold text-base text-slate-900 tracking-tight">
                Executive Intake &amp; Registration Trends
              </h2>
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live Multimodal Analytics
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Real-time visualization of Philippine bank check volume (PHP ₱) and customer document onboarding velocity.
            </p>
          </div>
        </div>

        {/* View Switcher & Collapse Toggle */}
        <div className="flex items-center gap-2">
          <div className="hidden sm:inline-flex bg-slate-200/70 p-0.5 rounded-lg text-xs font-semibold">
            <button
              onClick={() => setActiveMetricTab('combined')}
              className={`px-3 py-1.5 rounded-md transition-all ${
                activeMetricTab === 'combined'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Combined View
            </button>
            <button
              onClick={() => setActiveMetricTab('checks')}
              className={`px-3 py-1.5 rounded-md transition-all ${
                activeMetricTab === 'checks'
                  ? 'bg-white text-blue-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Check Intake (₱)
            </button>
            <button
              onClick={() => setActiveMetricTab('customers')}
              className={`px-3 py-1.5 rounded-md transition-all ${
                activeMetricTab === 'customers'
                  ? 'bg-white text-indigo-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Customer Trends
            </button>
          </div>

          <button
            onClick={() => setIsCollapsed((prev) => !prev)}
            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 rounded-lg transition-colors flex items-center gap-1 text-xs font-medium"
            title={isCollapsed ? 'Expand Dashboard' : 'Collapse Dashboard'}
          >
            {isCollapsed ? (
              <>
                <span>Expand</span>
                <ChevronDown className="w-4 h-4" />
              </>
            ) : (
              <>
                <span>Minimize</span>
                <ChevronUp className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* KPI Cards Strip (Visible always or compacted) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-5 bg-white border-b border-slate-100">
        {/* KPI 1: Check Intake Total */}
        <div className="p-3.5 bg-slate-50/70 rounded-xl border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span className="flex items-center gap-1.5 text-blue-900">
              <CreditCard className="w-3.5 h-3.5" /> Check Volume (PHP)
            </span>
          </div>
          <div className="text-xl font-bold font-mono text-slate-900 mt-1.5 tabular-nums">
            ₱{kpi.totalCheckVolume.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 flex items-center justify-between">
            <span>{checks.length} checks logged</span>
            <span className="font-mono text-slate-600">Avg ₱{kpi.avgCheckAmount.toLocaleString()}</span>
          </div>
        </div>

        {/* KPI 2: Undeposited Clearing Pipeline */}
        <div className="p-3.5 bg-amber-50/60 rounded-xl border border-amber-200/70">
          <div className="flex items-center justify-between text-xs font-semibold text-amber-800 uppercase tracking-wider">
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-600" /> Pending Clearing
            </span>
            <span className="text-[10px] font-mono font-bold text-amber-800 bg-amber-200/70 px-1.5 py-0.2 rounded">
              {kpi.undepositedCount} checks
            </span>
          </div>
          <div className="text-xl font-bold font-mono text-amber-950 mt-1.5 tabular-nums">
            ₱{kpi.undepositedTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-amber-700/80 mt-0.5">
            Awaiting Metrobank deposit slip submission
          </div>
        </div>

        {/* KPI 3: Registered Customers */}
        <div className="p-3.5 bg-indigo-50/50 rounded-xl border border-indigo-200/70">
          <div className="flex items-center justify-between text-xs font-semibold text-indigo-900 uppercase tracking-wider">
            <span className="flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-indigo-600" /> Customer Ledger
            </span>
            <span className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-100 px-1.5 py-0.2 rounded">
              {kpi.totalCustomers} total
            </span>
          </div>
          <div className="text-xl font-bold font-mono text-indigo-950 mt-1.5 tabular-nums">
            {kpi.totalCustomers} Profiles
          </div>
          <div className="text-[11px] text-indigo-700 mt-0.5">
            {kpi.aiExtractedCustomers} via AI OCR document extraction
          </div>
        </div>

        {/* KPI 4: Multimodal Extraction Accuracy */}
        <div className="p-3.5 bg-emerald-50/50 rounded-xl border border-emerald-200/70">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-800 uppercase tracking-wider">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> AI OCR Accuracy
            </span>
            <span className="text-[10px] font-mono font-bold text-emerald-800 bg-emerald-200/60 px-1.5 py-0.2 rounded">
              Gemini
            </span>
          </div>
          <div className="text-xl font-bold font-mono text-emerald-950 mt-1.5 tabular-nums">
            {kpi.avgConfidence !== null ? `${kpi.avgConfidence}% Avg` : '—'}
          </div>
          <div className="text-[11px] text-emerald-700 mt-0.5">
            Handwritten &amp; printed transcription accuracy
          </div>
        </div>
      </div>

      {/* Main Charts Body (Collapsible) */}
      {!isCollapsed && (
        <div className="p-5 space-y-6">
          {checks.length === 0 && customers.length === 0 ? (
            <div className="p-8 text-center bg-slate-50/70 rounded-xl border border-dashed border-slate-200 space-y-3">
              <p className="text-sm font-semibold text-slate-800">
                No analytics data recorded yet in Firestore
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Scan or encode bank checks and customer registration documents to populate live 6-month volume and onboarding trends.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {onOpenScanCheck && (
                  <button
                    type="button"
                    onClick={onOpenScanCheck}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-[#002b66] hover:bg-blue-900 rounded-lg transition-colors cursor-pointer"
                  >
                    Scan Bank Check
                  </button>
                )}
                {onOpenScanCustomer && (
                  <button
                    type="button"
                    onClick={onOpenScanCustomer}
                    className="px-3.5 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors cursor-pointer"
                  >
                    Scan Customer Document
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Chart 1: Monthly Check Intake Volume (PHP ₱) */}
            {(activeMetricTab === 'combined' || activeMetricTab === 'checks') && (
              <div className={`p-4 bg-slate-50/60 rounded-xl border border-slate-200/80 flex flex-col justify-between ${activeMetricTab === 'checks' ? 'lg:col-span-2' : ''}`}>
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#002b66] flex items-center gap-1.5">
                      <CreditCard className="w-4 h-4 text-[#002b66]" />
                      Monthly Check Intake Volume (PHP ₱)
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Intake amounts broken down by Deposited vs Undeposited status
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold text-blue-900 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                    Currency: PHP (₱)
                  </span>
                </div>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={monthlyData}
                      margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis
                        dataKey="month"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        tickLine={false}
                        axisLine={{ stroke: '#cbd5e1' }}
                      />
                      <YAxis
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(val) => `₱${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}`}
                      />
                      <Tooltip
                        content={({ active, payload, label }) => {
                          if (active && payload && payload.length) {
                            const data = payload[0].payload as MonthlyDataPoint;
                            return (
                              <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs border border-slate-800 space-y-1">
                                <div className="font-bold border-b border-slate-800 pb-1 text-slate-200 flex justify-between gap-4">
                                  <span>{label}</span>
                                  <span className="text-amber-400 font-mono">{data.checkCount} Checks</span>
                                </div>
                                <div className="flex justify-between gap-4 text-emerald-400 font-mono">
                                  <span>Deposited / Cleared:</span>
                                  <span>₱{data.depositedPHP.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                                </div>
                                <div className="flex justify-between gap-4 text-amber-300 font-mono">
                                  <span>Undeposited Pipeline:</span>
                                  <span>₱{data.undepositedPHP.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                                </div>
                                <div className="border-t border-slate-800 pt-1 flex justify-between gap-4 font-bold text-white font-mono">
                                  <span>Total Volume:</span>
                                  <span>₱{data.checkVolumePHP.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                                </div>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Legend
                        verticalAlign="top"
                        align="right"
                        iconType="circle"
                        iconSize={8}
                        wrapperStyle={{ fontSize: 11, paddingBottom: 6 }}
                      />
                      <Bar dataKey="depositedPHP" name="Deposited / Cleared" fill="#002b66" stackId="a" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="undepositedPHP" name="Undeposited Pipeline" fill="#f59e0b" stackId="a" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Chart 2: Customer Registration & Document Ingestion Velocity */}
            {(activeMetricTab === 'combined' || activeMetricTab === 'customers') && (
              <div className={`p-4 bg-slate-50/60 rounded-xl border border-slate-200/80 flex flex-col justify-between ${activeMetricTab === 'customers' ? 'lg:col-span-2' : ''}`}>
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-900 flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-indigo-600" />
                      Customer Registration &amp; AI Document Velocity
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      New customer profiles encoded via AI scanner vs manual entry
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold text-indigo-900 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                    Intake Speed
                  </span>
                </div>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={monthlyData}
                      margin={{ top: 10, right: 10, left: -15, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="colorCusts" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.4} />
                          <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.0} />
                        </linearGradient>
                        <linearGradient id="colorAi" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.4} />
                          <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis
                        dataKey="month"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        tickLine={false}
                        axisLine={{ stroke: '#cbd5e1' }}
                      />
                      <YAxis
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        tickLine={false}
                        axisLine={false}
                        allowDecimals={false}
                      />
                      <Tooltip
                        content={({ active, payload, label }) => {
                          if (active && payload && payload.length) {
                            const data = payload[0].payload as MonthlyDataPoint;
                            return (
                              <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs border border-slate-800 space-y-1">
                                <div className="font-bold border-b border-slate-800 pb-1 text-slate-200">
                                  {label} Onboarding
                                </div>
                                <div className="flex justify-between gap-4 text-cyan-300 font-mono">
                                  <span>AI Document Ingests:</span>
                                  <span>{data.aiScannedCustomers} docs</span>
                                </div>
                                <div className="flex justify-between gap-4 text-indigo-300 font-mono">
                                  <span>Total Registrations:</span>
                                  <span>{data.customerRegistrations} customers</span>
                                </div>
                                <div className="text-[10px] text-slate-400 pt-1">
                                  Automation Rate: {Math.round((data.aiScannedCustomers / (data.customerRegistrations || 1)) * 100)}%
                                </div>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Legend
                        verticalAlign="top"
                        align="right"
                        iconType="circle"
                        iconSize={8}
                        wrapperStyle={{ fontSize: 11, paddingBottom: 6 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="customerRegistrations"
                        name="Total Registered"
                        stroke="#4f46e5"
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#colorCusts)"
                      />
                      <Area
                        type="monotone"
                        dataKey="aiScannedCustomers"
                        name="AI Multimodal Scans"
                        stroke="#06b6d4"
                        strokeWidth={2}
                        fillOpacity={1}
                        fill="url(#colorAi)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
          )}
        </div>
      )}
    </section>
  );
};
