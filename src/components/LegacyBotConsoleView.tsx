/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { LegacySyncJob } from '../types/legacyBot';
import { SalesOrder } from '../types/salesOrder';
import { BranchId, BRANCHES, UserRole, USER_ROLES } from '../types/branchesAndRoles';
import { 
  executeLegacyBotJob, 
  enqueueLegacyBotJob 
} from '../utils/legacyBotService';
import { 
  Bot, 
  Play, 
  ShieldCheck, 
  AlertCircle, 
  CheckCircle2, 
  Clock, 
  FileSpreadsheet, 
  ExternalLink, 
  Terminal, 
  RefreshCw, 
  Lock, 
  Layers, 
  Search,
  Sparkles,
  ArrowRight,
  Database
} from 'lucide-react';

interface LegacyBotConsoleViewProps {
  jobs: LegacySyncJob[];
  salesOrders: SalesOrder[];
  currentBranch: BranchId;
  currentRole: UserRole;
  onSaveJob: (job: LegacySyncJob, isNew: boolean) => Promise<void> | void;
  onToast: (msg: string) => void;
}

export const LegacyBotConsoleView: React.FC<LegacyBotConsoleViewProps> = ({
  jobs,
  salesOrders,
  currentBranch,
  currentRole,
  onSaveJob,
  onToast,
}) => {
  const [selectedJobId, setSelectedJobId] = useState<string | null>(jobs[0]?.id || null);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [activeStepText, setActiveStepText] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const roleDef = USER_ROLES[currentRole];
  const canControlBot = roleDef.canKeyLegacyBot;

  const branchJobs = jobs.filter(
    (j) =>
      (!currentBranch || j.branchId === currentBranch) &&
      (!searchQuery ||
        j.orderNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        j.clientCompany.toLowerCase().includes(searchQuery.toLowerCase()) ||
        j.idempotencyKey.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (j.legacyDocumentNumber && j.legacyDocumentNumber.toLowerCase().includes(searchQuery.toLowerCase())))
  );

  const selectedJob = jobs.find((j) => j.id === selectedJobId) || branchJobs[0] || null;

  // Available orders ready to be enqueued
  const unqueuedOrders = salesOrders.filter((order) => {
    const isEnqueued = jobs.some((j) => j.salesOrderId === order.id);
    return !isEnqueued;
  });

  const handleRunBot = async (jobId: string, mode: 'dry_run' | 'live_keying') => {
    if (!canControlBot) {
      onToast(`Role "${roleDef.label}" is not authorized to execute legacy bot jobs.`);
      return;
    }

    setIsRunning(true);
    setActiveStepText(`Initializing ${mode === 'dry_run' ? 'Dry-Run Simulator' : 'Live Keying Bot'}...`);

    try {
      const updated = await executeLegacyBotJob(
        jobId,
        mode,
        (step) => {
          setActiveStepText(`${step.stepName}: ${step.message}`);
        },
        jobs
      );

      await onSaveJob(updated, false);
      setSelectedJobId(updated.id);

      if (mode === 'dry_run') {
        onToast(`Dry-Run passed with zero errors for order ${updated.orderNumber}! All selectors validated.`);
      } else {
        onToast(`Live Keying complete! Legacy ERP generated document #${updated.legacyDocumentNumber}. Readback verified.`);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Unknown error';
      onToast(`Bot execution halted: ${msg}`);
    } finally {
      setIsRunning(false);
      setActiveStepText('');
    }
  };

  const handleEnqueueOrder = async (order: SalesOrder) => {
    const newJob = enqueueLegacyBotJob(order, currentBranch, jobs);
    await onSaveJob(newJob, true);
    setSelectedJobId(newJob.id);
    onToast(`Sales Order "${order.orderNumber}" enqueued for legacy ERP keying!`);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 rounded-2xl p-6 text-white shadow-md relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-12 -translate-y-12 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30 flex items-center gap-1.5">
                <Bot className="w-3.5 h-3.5" />
                Module 3: Legacy ERP Keying Bot &amp; Automation
              </span>
              <span className="text-xs text-slate-400">
                {BRANCHES[currentBranch].name}
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              Legacy System Automation Console
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-2xl">
              Drives downstream ERP data entry with idempotency locks, pre-keying duplicate searches, dry-run testing, and verify-after-save readbacks.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="bg-white/10 backdrop-blur-md px-4 py-2 rounded-xl border border-white/10 text-right">
              <div className="text-[11px] uppercase tracking-wider text-slate-300 font-semibold">Safety Rule</div>
              <div className="text-xs font-bold text-emerald-400 flex items-center gap-1 mt-0.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Stop on Doubt • Readback Verified</span>
              </div>
            </div>
          </div>
        </div>

        {/* Status KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-white/10">
          <div className="bg-white/5 rounded-xl p-3 border border-white/5">
            <div className="text-xs text-slate-400 font-medium">Queued Jobs</div>
            <div className="text-xl font-extrabold text-amber-300 mt-0.5">
              {jobs.filter((j) => j.status === 'queued').length}
            </div>
          </div>

          <div className="bg-white/5 rounded-xl p-3 border border-white/5">
            <div className="text-xs text-slate-400 font-medium">Dry-Run Passed</div>
            <div className="text-xl font-extrabold text-blue-300 mt-0.5">
              {jobs.filter((j) => j.status === 'dry_run_passed').length}
            </div>
          </div>

          <div className="bg-white/5 rounded-xl p-3 border border-white/5">
            <div className="text-xs text-slate-400 font-medium">Keyed &amp; Confirmed</div>
            <div className="text-xl font-extrabold text-emerald-400 mt-0.5">
              {jobs.filter((j) => j.status === 'completed').length}
            </div>
          </div>

          <div className="bg-white/5 rounded-xl p-3 border border-white/5">
            <div className="text-xs text-slate-400 font-medium">Idempotency Locks</div>
            <div className="text-xl font-extrabold text-purple-300 mt-0.5">
              {jobs.length} Active
            </div>
          </div>
        </div>
      </div>

      {/* Main Grid: Jobs Queue on Left, Detail & Step Log on Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Job Queue List (5 Cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-blue-600" />
                <span>Legacy Sync Queue ({branchJobs.length})</span>
              </h3>

              <div className="text-xs text-slate-400 font-semibold">
                {BRANCHES[currentBranch].code}
              </div>
            </div>

            <div className="relative mb-3">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by SO#, company, or ERP doc..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              />
            </div>

            <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
              {branchJobs.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">
                  No jobs found in queue.
                </div>
              ) : (
                branchJobs.map((job) => {
                  const isSelected = selectedJob?.id === job.id;

                  return (
                    <button
                      key={job.id}
                      onClick={() => setSelectedJobId(job.id)}
                      className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'border-blue-600 bg-blue-50/50 shadow-xs'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs text-slate-900">{job.orderNumber}</span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            job.status === 'completed'
                              ? 'bg-emerald-100 text-emerald-800'
                              : job.status === 'dry_run_passed'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {job.status === 'completed'
                            ? 'Confirmed'
                            : job.status === 'dry_run_passed'
                            ? 'Dry-Run Passed'
                            : 'Queued'}
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 font-medium truncate mt-1">
                        {job.clientCompany}
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2 pt-2 border-t border-slate-100">
                        <span>₱{job.totalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
                        <span className="font-mono text-[10px] text-slate-500">{job.idempotencyKey.slice(0, 18)}...</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Quick Enqueue Available Orders */}
          {unqueuedOrders.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
              <h4 className="text-xs font-bold text-slate-800 mb-2 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-indigo-600" />
                <span>Ready to Enqueue ({unqueuedOrders.length})</span>
              </h4>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {unqueuedOrders.map((ord) => (
                  <div key={ord.id} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 text-xs">
                    <div>
                      <div className="font-bold text-slate-900">{ord.orderNumber}</div>
                      <div className="text-[11px] text-slate-500 truncate max-w-[180px]">{ord.clientCompany}</div>
                    </div>
                    <button
                      onClick={() => handleEnqueueOrder(ord)}
                      className="px-2.5 py-1 text-[11px] font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors cursor-pointer"
                    >
                      Enqueue
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Execution Console & Step-by-Step Readback Log (7 Cols) */}
        <div className="lg:col-span-7">
          {selectedJob ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-5">
              {/* Job Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-900">{selectedJob.orderNumber}</h2>
                    <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                      {BRANCHES[selectedJob.branchId]?.name}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Account: <strong className="text-slate-800">{selectedJob.clientCompany}</strong> • Client PO: {selectedJob.clientPoNumber || 'N/A'}
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-xs text-slate-400 font-semibold">Order Total</div>
                  <div className="text-lg font-extrabold text-blue-700">
                    ₱{selectedJob.totalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </div>
                </div>
              </div>

              {/* Idempotency & Safety Banner */}
              <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 text-xs space-y-1.5 font-mono">
                <div className="flex items-center justify-between text-slate-700">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-900">
                    <Lock className="w-3.5 h-3.5 text-blue-600" />
                    Idempotency Lock:
                  </span>
                  <span className="text-blue-700 font-bold">{selectedJob.idempotencyKey}</span>
                </div>
                {selectedJob.legacyDocumentNumber && (
                  <div className="flex items-center justify-between text-slate-700 pt-1 border-t border-slate-200">
                    <span className="flex items-center gap-1.5 font-semibold text-slate-900">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      Legacy ERP Document Reference:
                    </span>
                    <span className="text-emerald-700 font-bold">{selectedJob.legacyDocumentNumber}</span>
                  </div>
                )}
              </div>

              {/* Bot Control Actions */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={() => handleRunBot(selectedJob.id, 'dry_run')}
                  disabled={isRunning || !canControlBot}
                  className="px-4 py-2 text-xs sm:text-sm font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl transition-colors cursor-pointer flex items-center gap-2 disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${isRunning ? 'animate-spin' : ''}`} />
                  <span>Run Dry-Run Verification</span>
                </button>

                <button
                  onClick={() => handleRunBot(selectedJob.id, 'live_keying')}
                  disabled={isRunning || !canControlBot || selectedJob.status === 'completed'}
                  className="px-4 py-2 text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition-colors cursor-pointer flex items-center gap-2 disabled:bg-slate-300 disabled:cursor-not-allowed shadow-sm"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Execute Live Keying Bot</span>
                </button>

                {selectedJob.totalsMatchVerified && (
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Readback Verified (0.00 Diff)</span>
                  </div>
                )}
              </div>

              {/* Live Step Progress Status */}
              {isRunning && (
                <div className="bg-amber-50 rounded-xl p-3 border border-amber-200 text-xs text-amber-900 flex items-center gap-2 animate-pulse">
                  <RefreshCw className="w-4 h-4 animate-spin text-amber-700 shrink-0" />
                  <span className="font-semibold">{activeStepText}</span>
                </div>
              )}

              {/* Terminal Step Audit Log */}
              <div>
                <div className="flex items-center justify-between text-xs font-bold text-slate-800 mb-2">
                  <div className="flex items-center gap-1.5">
                    <Terminal className="w-4 h-4 text-slate-600" />
                    <span>Deterministic Automation Step Log</span>
                  </div>
                  <span className="text-[11px] text-slate-400 font-normal">
                    {selectedJob.stepLogs.length} audit steps recorded
                  </span>
                </div>

                <div className="bg-slate-950 text-slate-200 rounded-xl p-4 font-mono text-xs max-h-72 overflow-y-auto space-y-2 border border-slate-800">
                  {selectedJob.stepLogs.map((log) => (
                    <div key={log.id} className="flex items-start gap-2 leading-relaxed">
                      <span className="text-slate-500 shrink-0 text-[10px]">
                        {new Date(log.timestamp).toLocaleTimeString()}
                      </span>
                      <span
                        className={`px-1.5 py-0.2 rounded text-[10px] font-bold shrink-0 ${
                          log.level === 'success'
                            ? 'bg-emerald-900 text-emerald-300'
                            : log.level === 'warn'
                            ? 'bg-amber-900 text-amber-300'
                            : log.level === 'error'
                            ? 'bg-red-900 text-red-300'
                            : 'bg-blue-900 text-blue-300'
                        }`}
                      >
                        STEP {log.stepNumber}
                      </span>
                      <span className="text-slate-300">{log.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-400">
              Select a job from the queue to view bot execution logs and controls.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
