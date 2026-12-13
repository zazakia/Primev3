import React, { useMemo, useState } from 'react';
import {
  Sparkles,
  FileText,
  ExternalLink,
  Cpu,
  Coins,
  Gauge,
  Activity,
} from 'lucide-react';
import { CustomerRecord } from '../types/customer';
import { AiExecutionAuditRecord } from '../types/salesOrder';

interface AuditViewProps {
  customers: CustomerRecord[];
  onSelectCustomer: (customer: CustomerRecord) => void;
  onOpenScan: () => void;
  aiAuditLogs?: AiExecutionAuditRecord[];
}

const TASK_LABELS: Record<AiExecutionAuditRecord['task'], string> = {
  parse_document: 'Document Parser',
  email_po: 'Email PO Intake',
  scan_check: 'Bank Check OCR',
  scan_customer: 'Customer / ID OCR',
};

export const AuditView: React.FC<AuditViewProps> = ({
  customers,
  onSelectCustomer,
  onOpenScan,
  aiAuditLogs = [],
}) => {
  const scannedCustomers = customers.filter((c) => c.sourceDocument);
  const [taskFilter, setTaskFilter] = useState<'all' | AiExecutionAuditRecord['task']>('all');

  const filteredLogs = useMemo(
    () => (taskFilter === 'all' ? aiAuditLogs : aiAuditLogs.filter((l) => l.task === taskFilter)),
    [aiAuditLogs, taskFilter]
  );

  const metrics = useMemo(() => {
    const successLogs = filteredLogs.filter((l) => l.status === 'success');
    const avgConfidence =
      successLogs.length > 0
        ? Math.round(
            successLogs.reduce((s, l) => s + (l.confidenceScore || 0), 0) / successLogs.length
          )
        : 0;
    const totalTokens = filteredLogs.reduce((s, l) => s + (l.totalTokens || 0), 0);
    const totalCostPhp = filteredLogs.reduce((s, l) => s + (l.costPhp || 0), 0);
    const totalCostUsd = filteredLogs.reduce((s, l) => s + (l.costUsd || 0), 0);
    return {
      totalRuns: filteredLogs.length,
      successCount: successLogs.length,
      avgConfidence,
      totalTokens,
      totalCostPhp,
      totalCostUsd,
    };
  }, [filteredLogs]);

  return (
    <div className="space-y-8">
      {/* AI Confidence Scoring & Token Cost Audit Section */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-xl text-slate-900">
              AI Confidence &amp; Token Cost Audit Log
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Tracks every AI scan, PO parse, and email extraction with model used, confidence score, token counts, and ₱/\$ cost.
            </p>
          </div>
          <select
            value={taskFilter}
            onChange={(e) => setTaskFilter(e.target.value as typeof taskFilter)}
            className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="all">All AI Tasks ({aiAuditLogs.length})</option>
            <option value="parse_document">Document Parser</option>
            <option value="email_po">Email PO Intake</option>
            <option value="scan_check">Bank Check OCR</option>
            <option value="scan_customer">Customer / ID OCR</option>
          </select>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
              <Activity className="w-4 h-4 text-blue-600" />
              <span>AI Runs</span>
            </div>
            <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
              {metrics.totalRuns}
            </div>
            <div className="text-[11px] text-slate-400">
              {metrics.successCount} succeeded
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
              <Gauge className="w-4 h-4 text-emerald-600" />
              <span>Avg Confidence</span>
            </div>
            <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
              {metrics.avgConfidence}%
            </div>
            <div className="text-[11px] text-slate-400">Across successful runs</div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
              <Cpu className="w-4 h-4 text-indigo-600" />
              <span>Total Tokens</span>
            </div>
            <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
              {metrics.totalTokens.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-400">Prompt + completion</div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200">
            <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
              <Coins className="w-4 h-4 text-amber-600" />
              <span>Estimated Cost</span>
            </div>
            <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
              ₱{metrics.totalCostPhp.toFixed(2)}
            </div>
            <div className="text-[11px] text-slate-400">
              \${metrics.totalCostUsd.toFixed(4)} USD
            </div>
          </div>
        </div>

        {filteredLogs.length > 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5">When</th>
                  <th className="px-4 py-2.5">Task</th>
                  <th className="px-4 py-2.5">Document</th>
                  <th className="px-4 py-2.5">Provider / Model</th>
                  <th className="px-4 py-2.5">Confidence</th>
                  <th className="px-4 py-2.5 text-right">Tokens (In/Out)</th>
                  <th className="px-4 py-2.5 text-right">Cost (₱ / \$)</th>
                  <th className="px-4 py-2.5 text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.slice(0, 100).map((log) => {
                  const confColor =
                    log.status === 'error'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : log.confidenceScore >= 85
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : log.confidenceScore >= 65
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200';
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                        {log.createdAt ? new Date(log.createdAt).toLocaleString() : 'Just now'}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-800 whitespace-nowrap">
                        {TASK_LABELS[log.task] || log.task}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 max-w-[200px] truncate" title={log.fileName}>
                        {log.fileName}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        {log.providerId} / {log.modelUsed}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${confColor}`}>
                          {log.status === 'error' ? 'ERROR' : `${log.confidenceScore}%`}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {log.promptTokens.toLocaleString()} / {log.completionTokens.toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        ₱{log.costPhp.toFixed(4)} <span className="text-slate-400">(\${log.costUsd.toFixed(4)})</span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {log.latencyMs}ms
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-6 text-center bg-white rounded-xl border border-slate-200 text-xs text-slate-500">
            No AI execution audit entries yet. Run a Document Parse, Email PO scan, or Check/ID OCR to record confidence and token costs.
          </div>
        )}
      </section>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-xl text-slate-900">
            Document Ingestion Audit Trail
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Historical audit log of all scanned handwritten documents, PDFs, ID cards, and camera captures.
          </p>
        </div>

        <button
          onClick={onOpenScan}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition-colors shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Scan New Document
        </button>
      </div>

      {scannedCustomers.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {scannedCustomers.map((c) => {
            const doc = c.sourceDocument!;
            return (
              <div
                key={c.id}
                onClick={() => onSelectCustomer(c)}
                className="bg-white rounded-xl border border-slate-200 overflow-hidden hover:border-indigo-400 hover:shadow-md transition-all cursor-pointer group flex flex-col"
              >
                {/* Document Thumbnail Preview */}
                <div className="h-44 bg-slate-900 relative overflow-hidden flex items-center justify-center">
                  {doc.previewDataUrl ? (
                    <img
                      src={doc.previewDataUrl}
                      alt={doc.fileName}
                      className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-slate-400">
                      <FileText className="w-8 h-8 mb-2" />
                      <span className="text-xs">{doc.fileName}</span>
                    </div>
                  )}

                  {/* Confidence Pill */}
                  {c.confidenceScore && (
                    <div className="absolute top-3 right-3 bg-slate-950/80 backdrop-blur px-2.5 py-1 rounded text-[11px] font-mono font-bold text-emerald-400 shadow">
                      {c.confidenceScore}% confidence
                    </div>
                  )}
                </div>

                {/* Content */}
                <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                      <span className="font-mono">{doc.fileName}</span>
                      <span>{new Date(doc.scannedAt).toLocaleDateString()}</span>
                    </div>
                    <h3 className="font-display font-semibold text-sm text-slate-900 group-hover:text-indigo-600 transition-colors">
                      {c.fullName}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {c.idType} · <span className="font-mono">{c.idNumber || 'ID Verified'}</span>
                    </p>
                  </div>

                  {c.documentSummary && (
                    <p className="text-[11px] text-slate-600 italic bg-slate-50 p-2 rounded-lg line-clamp-2">
                      "{c.documentSummary}"
                    </p>
                  )}

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-indigo-600 font-medium">
                    <span>Inspect verified fields</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-12 text-center bg-white rounded-xl border border-slate-200">
          <FileText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="font-semibold text-slate-900 text-sm mb-1">
            No scanned documents in audit history
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto mb-4">
            Upload or photograph documents to record and digitize customer data automatically.
          </p>
          <button
            onClick={onOpenScan}
            className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors inline-flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Scan Your First Document
          </button>
        </div>
      )}
    </div>
  );
};
