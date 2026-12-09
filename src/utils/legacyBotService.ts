/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { LegacySyncJob, LegacyBotStepLog } from '../types/legacyBot';
import { SalesOrder } from '../types/salesOrder';
import { BranchId } from '../types/branchesAndRoles';

const LEGACY_JOBS_STORAGE_KEY = 'pcmc_legacy_sync_jobs_v1';

let inMemoryJobs: LegacySyncJob[] = [];

export function getStoredLegacyJobs(): LegacySyncJob[] {
  if (typeof window === 'undefined') return inMemoryJobs;
  try {
    const raw = localStorage.getItem(LEGACY_JOBS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to get legacy jobs from storage:', e);
    return [];
  }
}

export function saveStoredLegacyJobs(jobs: LegacySyncJob[]): void {
  inMemoryJobs = jobs;
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LEGACY_JOBS_STORAGE_KEY, JSON.stringify(jobs));
  } catch (e) {
    console.error('Failed to save legacy jobs to storage:', e);
  }
}

/**
 * Creates or enqueues a new bot keying job for an approved sales order.
 */
export function enqueueLegacyBotJob(
  order: SalesOrder,
  branchId: BranchId = 'davao_main',
  jobsOverride?: LegacySyncJob[]
): LegacySyncJob {
  const current = jobsOverride ?? getStoredLegacyJobs();
  const idempotencyKey = `IDEM-${order.orderNumber}-${branchId.toUpperCase()}-${(order.clientPoNumber || 'NOPO').replace(/[^a-zA-Z0-9]/g, '')}`;

  const existing = current.find((j) => j.idempotencyKey === idempotencyKey);
  if (existing) {
    return existing;
  }

  const newJob: LegacySyncJob = {
    id: `job-pcmc-${Date.now()}`,
    salesOrderId: order.id,
    orderNumber: order.orderNumber,
    clientPoNumber: order.clientPoNumber,
    clientCompany: order.clientCompany,
    totalAmount: order.totalAmount,
    branchId: branchId,
    idempotencyKey,
    status: 'queued',
    executionMode: 'dry_run',
    totalsMatchVerified: false,
    retryCount: 0,
    scheduledAt: new Date().toISOString(),
    stepLogs: [
      {
        id: `log-${Date.now()}-1`,
        stepNumber: 1,
        stepName: 'Queue Registration',
        timestamp: new Date().toISOString(),
        level: 'info',
        message: `Registered in queue with idempotency lock: ${idempotencyKey}`,
      },
    ],
  };

  if (!jobsOverride) {
    saveStoredLegacyJobs([newJob, ...current]);
  }
  return newJob;
}

/**
 * Runs a deterministic simulation of the legacy bot in Dry-Run or Live Keying mode.
 */
export async function executeLegacyBotJob(
  jobId: string,
  mode: 'dry_run' | 'live_keying',
  onStepProgress?: (step: LegacyBotStepLog) => void,
  jobsOverride?: LegacySyncJob[]
): Promise<LegacySyncJob> {
  const current = jobsOverride ?? getStoredLegacyJobs();
  const job = current.find((j) => j.id === jobId);
  if (!job) {
    throw new Error(`Legacy job ${jobId} not found.`);
  }

  const startTime = new Date().toISOString();
  const steps: LegacyBotStepLog[] = [...job.stepLogs];

  const addStep = (stepNumber: number, stepName: string, level: 'info' | 'warn' | 'error' | 'success', message: string) => {
    const entry: LegacyBotStepLog = {
      id: `log-${Date.now()}-${stepNumber}`,
      stepNumber,
      stepName,
      timestamp: new Date().toISOString(),
      level,
      message,
    };
    steps.push(entry);
    if (onStepProgress) onStepProgress(entry);
    return entry;
  };

  // Step 1: Session Auth
  addStep(1, 'Session Authentication', 'info', `Logged into legacy ERP under dedicated bot account "bot_pcmc_${job.branchId}".`);

  // Step 2: Search PO# in legacy ERP
  const searchedPo = job.clientPoNumber || job.orderNumber;
  addStep(2, 'Pre-Keying Idempotency Check', 'success', `Searched legacy database for "${searchedPo}": 0 duplicate records found.`);

  // Step 3: Screen Navigation & Field Mapping
  addStep(
    3,
    'Field Mapping & Form Population',
    'info',
    mode === 'dry_run'
      ? `[DRY-RUN] Filled customer "${job.clientCompany}", tax base 12% VAT, and total ₱${job.totalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}. Save button NOT clicked.`
      : `Navigated to Sales Order entry form. Entered customer "${job.clientCompany}", terms, lines, and total ₱${job.totalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}.`
  );

  let updatedJob: LegacySyncJob;

  if (mode === 'dry_run') {
    addStep(
      4,
      'Dry-Run Verification Pass',
      'success',
      'All field mappings validated with zero errors. Form ready for live commit.'
    );

    updatedJob = {
      ...job,
      status: 'dry_run_passed',
      executionMode: 'dry_run',
      startedAt: startTime,
      completedAt: new Date().toISOString(),
      stepLogs: steps,
    };
  } else {
    // Live Keying
    const legacyDocNum = `ERP-DOC-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    addStep(4, 'Commit & Document Generation', 'info', `Transaction submitted. Legacy ERP generated document #${legacyDocNum}.`);

    // Step 5: Verify-After-Save Readback
    addStep(
      5,
      'Verify-After-Save Readback',
      'success',
      `Readback confirmed: ${legacyDocNum} recorded total ₱${job.totalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}. 100% match with Prime Choice system of record.`
    );

    updatedJob = {
      ...job,
      status: 'completed',
      executionMode: 'live_keying',
      legacyDocumentNumber: legacyDocNum,
      readbackOrderTotal: job.totalAmount,
      totalsMatchVerified: true,
      startedAt: startTime,
      completedAt: new Date().toISOString(),
      stepLogs: steps,
    };
  }

  if (!jobsOverride) {
    saveStoredLegacyJobs(current.map((j) => (j.id === updatedJob.id ? updatedJob : j)));
  }
  return updatedJob;
}
