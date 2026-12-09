import test from 'node:test';
import assert from 'node:assert';
import { enqueueLegacyBotJob, executeLegacyBotJob, getStoredLegacyJobs } from './legacyBotService';
import { SalesOrder } from '../types/salesOrder';

test('Legacy bot generates consistent idempotency keys to prevent duplicate keying', () => {
  const sampleOrder: SalesOrder = {
    id: 'so-bot-test-1',
    orderNumber: 'SO-PCMC-2026-0104',
    clientPoNumber: 'PO-TEST-1234',
    clientCompany: 'Mindanao Commercial Ventures Inc',
    clientName: 'Reynaldo Dizon',
    clientEmail: 'rdizon@mindanaocommercial.ph',
    clientPhone: '+63 82 221 4400',
    deliveryAddress: 'Lanang Logistics Depot',
    city: 'Davao City',
    stateOrProvince: 'Davao del Sur',
    paymentTerms: '30 Days Net',
    orderDate: '2026-11-10',
    status: 'approved',
    lineItems: [],
    subtotal: 50000,
    vatRate: 0.12,
    taxAmount: 6000,
    discountAmount: 0,
    totalAmount: 56000,
    encodedAt: '2026-11-10T10:00:00Z',
    createdAt: '2026-11-10T10:00:00Z',
    updatedAt: '2026-11-10T10:00:00Z',
  };

  const job1 = enqueueLegacyBotJob(sampleOrder, 'davao_main');
  assert.strictEqual(job1.idempotencyKey.includes('SO-PCMC-2026-0104'), true);
  assert.strictEqual(job1.idempotencyKey.includes('DAVAO_MAIN'), true);

  // Attempting to enqueue same order returns existing job with identical lock
  const job2 = enqueueLegacyBotJob(sampleOrder, 'davao_main');
  assert.strictEqual(job1.id, job2.id);
  assert.strictEqual(job1.idempotencyKey, job2.idempotencyKey);
});

test('Legacy bot executes Dry-Run mode without committing to legacy ERP', async () => {
  const sampleOrder: SalesOrder = {
    id: 'so-dry-run-test',
    orderNumber: 'SO-PCMC-2026-0105',
    clientPoNumber: 'PO-DRY-8800',
    clientCompany: 'South Cotabato Superstores Corp',
    clientName: 'Grace Alonto',
    clientEmail: 'galonto@southcotabatostores.ph',
    clientPhone: '+63 83 552 9000',
    deliveryAddress: 'Santiago Blvd',
    city: 'General Santos City',
    stateOrProvince: 'South Cotabato',
    paymentTerms: 'Check Upon Delivery (Metrobank)',
    orderDate: '2026-11-10',
    status: 'approved',
    lineItems: [],
    subtotal: 40000,
    vatRate: 0.12,
    taxAmount: 4800,
    discountAmount: 0,
    totalAmount: 44800,
    encodedAt: '2026-11-10T10:00:00Z',
    createdAt: '2026-11-10T10:00:00Z',
    updatedAt: '2026-11-10T10:00:00Z',
  };

  const job = enqueueLegacyBotJob(sampleOrder, 'gensan');
  const result = await executeLegacyBotJob(job.id, 'dry_run');

  assert.strictEqual(result.status, 'dry_run_passed');
  assert.strictEqual(result.executionMode, 'dry_run');
  assert.strictEqual(result.legacyDocumentNumber, undefined); // Dry-run does NOT generate committed document
  assert.strictEqual(result.stepLogs.length >= 4, true);
});

test('Legacy bot executes Live Keying and performs verify-after-save readback', async () => {
  const sampleOrder: SalesOrder = {
    id: 'so-live-key-test',
    orderNumber: 'SO-PCMC-2026-0106',
    clientPoNumber: 'PO-LIVE-9944',
    clientCompany: 'Davao Retail Express Hub',
    clientName: 'Nelson Chua',
    clientEmail: 'nchua@davaoretail.com',
    clientPhone: '+63 82 225 1200',
    deliveryAddress: 'Bajada District',
    city: 'Davao City',
    stateOrProvince: 'Davao del Sur',
    paymentTerms: '30 Days Net',
    orderDate: '2026-11-10',
    status: 'approved',
    lineItems: [],
    subtotal: 75000,
    vatRate: 0.12,
    taxAmount: 9000,
    discountAmount: 0,
    totalAmount: 84000,
    encodedAt: '2026-11-10T10:00:00Z',
    createdAt: '2026-11-10T10:00:00Z',
    updatedAt: '2026-11-10T10:00:00Z',
  };

  const job = enqueueLegacyBotJob(sampleOrder, 'davao_main');
  const result = await executeLegacyBotJob(job.id, 'live_keying');

  assert.strictEqual(result.status, 'completed');
  assert.strictEqual(result.executionMode, 'live_keying');
  assert.strictEqual(result.legacyDocumentNumber?.startsWith('ERP-DOC-'), true);
  assert.strictEqual(result.readbackOrderTotal, 84000);
  assert.strictEqual(result.totalsMatchVerified, true);
});
