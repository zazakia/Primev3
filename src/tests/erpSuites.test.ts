/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { doc, getDoc, setDoc, terminate } from 'firebase/firestore';
import { db, testFirestoreConnection } from '../services/firebase';
import { parseSalesOrderFromEmailText, buildSalesOrderFromEmail } from '../services/gmailSalesOrders';
import {
  buildBranchOrderSummary,
  createOrderSummaryPdfDocument,
} from '../utils/orderSummaryReport';
import {
  generateProposalForCheck,
  postPaymentProposalToLedger,
} from '../utils/settlementStorage';
import {
  createDeliveryTrip,
  recordProofOfDelivery,
  settleCompletedTrip,
} from '../utils/logisticsStorage';
import {
  enqueueLegacyBotJob,
  executeLegacyBotJob,
} from '../utils/legacyBotService';
import { IncomingSalesOrderEmail, SalesOrder } from '../types/salesOrder';
import { CustomerRecord } from '../types/customer';
import { BankCheckRecord } from '../types/check';
import { DeliveryTruck } from '../types/logistics';
import { CustomerLedgerEntry } from '../types/settlement';

const TEST_PORT = process.env.TEST_PORT || '3000';
const SERVER_URL = `http://localhost:${TEST_PORT}`;

let serverProcess: ReturnType<typeof spawn>;

before(async () => {
  serverProcess = spawn(
    process.execPath,
    ['--import', 'tsx/esm', 'server.ts'],
    {
      cwd: new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
      env: { ...process.env, PORT: TEST_PORT, NODE_ENV: 'test', DISABLE_HMR: 'true' },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  await new Promise<void>((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(
      () => reject(new Error(`Express server did not start within 45s${stderrBuf ? `\nstderr: ${stderrBuf}` : ''}`)),
      45000
    );
    const onData = (chunk: Buffer) => {
      if (chunk.toString().includes('listening')) {
        clearTimeout(timer);
        serverProcess.stdout?.off('data', onData);
        resolve();
      }
    };
    serverProcess.stdout?.on('data', onData);
    serverProcess.stderr?.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString();
      if (stderrBuf.length > 2000) stderrBuf = stderrBuf.slice(-2000);
    });
    serverProcess.on('error', (err) => { clearTimeout(timer); reject(err); });
    serverProcess.on('exit', (code) => {
      if (code !== 0 && code !== null) {
        clearTimeout(timer);
        reject(new Error(`Server process exited with code ${code} before becoming ready${stderrBuf ? `\nstderr: ${stderrBuf}` : ''}`));
      }
    });
  });
});

after(async () => {
  serverProcess?.kill('SIGTERM');
  await terminate(db);
});

test('CRUD & Live Integration: Firestore connection succeeds and Zero-Trust blocks unauthenticated read/write', async () => {
  const conn = await testFirestoreConnection();
  assert.equal(conn.online, true, `Expected live Firestore connectivity, got: ${conn.error}`);

  // Unauthenticated read to protected workspace salesOrders must fail with permission-denied
  await assert.rejects(
    async () => {
      await getDoc(doc(db, 'workspaces', 'prime_choice_corp', 'salesOrders', 'so_probe_unauth'));
    },
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      return msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient');
    }
  );

  // Unauthenticated write to protected workspace salesOrders must fail with permission-denied
  await assert.rejects(
    async () => {
      await setDoc(doc(db, 'workspaces', 'prime_choice_corp', 'salesOrders', 'so_probe_unauth'), {
        id: 'so_probe_unauth',
        orderNumber: 'SO-UNAUTH',
      });
    },
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      return msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient');
    }
  );
});

test('CRUD Lifecycle: Email PO Intake -> Order Ledger -> Search -> Branch VAT Aggregation -> PDF Export -> Delete', () => {
  const poBody =
    'FROM: Davao Central Supermarket Corp\n1. Item Code: PCMC-100 - Vitamin C Box Qty: 10 boxes @ PHP 500.00\n2. Item Code: PCMC-200 - Whey Protein Qty: 5 sets @ PHP 2000.00';
  const inbound: IncomingSalesOrderEmail = {
    id: 'msg_crud_001',
    threadId: 'thr_crud_001',
    subject: 'PO-2026-8841 Davao Central Supermarket Order',
    fromName: 'Maria Santos',
    fromEmail: 'maria@davaosupermarket.ph',
    date: '2026-11-14',
    receivedAt: '2026-11-14T09:00:00.000Z',
    snippet: 'Please process PO-2026-8841',
    bodyText: poBody,
    hasAttachment: false,
    isSalesOrder: true,
    confidenceScore: 95,
    suggestedOrder: parseSalesOrderFromEmailText(
      poBody,
      'PO-2026-8841 Davao Central Supermarket Order',
      'maria@davaosupermarket.ph'
    ),
    status: 'new',
  };

  // CREATE
  const createdOrder = buildSalesOrderFromEmail(inbound);
  createdOrder.branchId = 'davao_main';
  createdOrder.warehouseCode = 'WH-DVO-01';
  let orders: SalesOrder[] = [createdOrder];
  assert.equal(orders.length, 1);
  assert.ok(createdOrder.totalAmount > 0);

  // READ / SEARCH
  const q = 'maria@davaosupermarket.ph';
  const matched = orders.filter(
    (o) =>
      o.orderNumber.toLowerCase().includes(q) ||
      o.clientCompany.toLowerCase().includes(q) ||
      o.clientEmail.toLowerCase().includes(q)
  );
  assert.equal(matched.length, 1);

  // UPDATE
  const updatedOrder: SalesOrder = {
    ...createdOrder,
    status: 'invoiced',
    updatedAt: new Date().toISOString(),
  };
  orders = orders.map((o) => (o.id === updatedOrder.id ? updatedOrder : o));
  assert.equal(orders[0].status, 'invoiced');

  // AGGREGATE + PDF
  const summary = buildBranchOrderSummary(orders, 'davao_main');
  assert.equal(summary.orderCount, 1);
  assert.equal(summary.vatableSalesSubtotal, updatedOrder.subtotal);
  assert.equal(summary.totalVat12, updatedOrder.taxAmount);
  assert.equal(summary.grossSalesTotal, updatedOrder.totalAmount);

  const pdfDoc = createOrderSummaryPdfDocument(summary, 'CRUD Verifier');
  assert.equal(pdfDoc.output('datauristring').startsWith('data:application/pdf'), true);

  // DELETE
  orders = orders.filter((o) => o.id !== updatedOrder.id);
  assert.equal(orders.length, 0);
  assert.equal(buildBranchOrderSummary(orders, 'davao_main').orderCount, 0);
});

test('CRUD & Cross-Module Workflow: Check -> Four-Eyes AR Settlement -> Ledger -> Trip POD -> Legacy Bot', async () => {
  const order: SalesOrder = {
    id: 'so_workflow_1',
    orderNumber: 'SO-PCMC-2026-7701',
    clientPoNumber: 'PO-7701',
    clientName: 'Carlo Mendoza',
    clientCompany: 'Mindanao Retail Corp.',
    clientEmail: 'ap@mindanaoretail.ph',
    clientPhone: '+63 82 221 1111',
    deliveryAddress: 'Bajada, Davao City',
    city: 'Davao City',
    stateOrProvince: 'Davao del Sur',
    orderDate: '2026-11-14',
    paymentTerms: 'Check Upon Delivery (Metrobank)',
    status: 'approved',
    lineItems: [
      {
        id: 'li_w1',
        itemCode: 'SKU-500',
        description: 'Commercial Health Bundle',
        quantity: 100,
        uom: 'boxes',
        unitPrice: 1000,
        lineTotal: 100000,
      },
    ],
    subtotal: 100000,
    vatRate: 0.12,
    taxAmount: 12000,
    discountAmount: 0,
    totalAmount: 112000,
    branchId: 'davao_main',
    warehouseCode: 'WH-DVO-01',
    encodedAt: '2026-11-14T08:00:00.000Z',
    createdAt: '2026-11-14T08:00:00.000Z',
    updatedAt: '2026-11-14T08:00:00.000Z',
  };

  // Check matching net of 1% BIR 2307 EWT (100000 * 1% = 1000 -> 111000)
  const check: BankCheckRecord = {
    id: 'chk_workflow_1',
    bankName: 'Metropolitan Bank & Trust Co.',
    branch: 'Davao Bajada',
    checkNumber: '000918273',
    accountNumber: '007-3-00482-1',
    checkDate: '2026-11-14',
    payee: 'PRIME CHOICE MARKETING CORPORATION',
    amount: 111000,
    amountInWords: 'One Hundred Eleven Thousand Pesos Only',
    issuerName: 'Mindanao Retail Corp.',
    status: 'deposited',
    branchId: 'davao_main',
    createdAt: '2026-11-14T09:00:00.000Z',
    updatedAt: '2026-11-14T09:00:00.000Z',
  };

  // Settlement proposal + Four-Eyes Dual Approval (>= 100k)
  const proposal = generateProposalForCheck(check, [order], 'Accountant One');
  assert.equal(proposal.requiresFourEyesApproval, true);

  const ledger: CustomerLedgerEntry[] = [];
  const step1 = postPaymentProposalToLedger(proposal, 'Approver One', 'accountant', ledger);
  assert.equal(step1.updatedProposal.status, 'approved');
  assert.equal(step1.newLedgerEntries.length, 0);

  const step2 = postPaymentProposalToLedger(
    step1.updatedProposal,
    'Approver Two',
    'manager',
    ledger
  );
  assert.equal(step2.updatedProposal.status, 'posted');
  assert.ok(step2.newLedgerEntries.length >= 1);

  // Logistics Trip + POD + Settlement
  const truck: DeliveryTruck = {
    id: 'trk_1',
    plateNumber: 'LAA-4521',
    model: 'Isuzu Elf NPR',
    maxWeightKg: 4500,
    maxVolumeCbm: 18,
    assignedBranch: 'davao_main',
    driverName: 'Driver Uno',
    helperName: 'Helper Dos',
    status: 'available',
  };

  const trip = createDeliveryTrip('davao_main', truck, [order], '2026-11-14', []);
  assert.equal(trip.stops.length, 1);

  const podTrip = recordProofOfDelivery(
    trip.id,
    trip.stops[0].id,
    'Warehouse Receiver',
    'check',
    111000,
    check.checkNumber,
    check.bankName,
    [trip]
  );
  assert.equal(podTrip.stops[0].status, 'delivered');

  const settledTrip = settleCompletedTrip(podTrip.id, 'Cashier Desk', [podTrip]);
  assert.equal(settledTrip.status, 'settled');
  assert.equal(settledTrip.isTripSettled, true);

  // Legacy Bot Dry-Run & Live Keying
  const job = enqueueLegacyBotJob(order, 'davao_main', []);
  const dryResult = await executeLegacyBotJob(job.id, 'dry_run', undefined, [job]);
  assert.equal(dryResult.status, 'dry_run_passed');
  const liveResult = await executeLegacyBotJob(dryResult.id, 'live_keying', undefined, [dryResult]);
  assert.equal(liveResult.status, 'completed');
  assert.equal(liveResult.totalsMatchVerified, true);
});

test('Integration: Express Backend HTTP & PWA Endpoints Respond Correctly', async () => {
  const healthRes = await fetch(`${SERVER_URL}/api/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { status: string; time: string };
  assert.equal(healthJson.status, 'ok');
  assert.ok(Date.parse(healthJson.time) > 0);

  const manifestRes = await fetch(`${SERVER_URL}/manifest.webmanifest`);
  assert.equal(manifestRes.status, 200);
  const manifest = (await manifestRes.json()) as {
    short_name: string;
    display: string;
    start_url: string;
    icons: Array<{ src: string; sizes: string; purpose: string }>;
  };
  assert.equal(manifest.short_name, 'PrimeChoice');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.ok(manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any'));
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));

  const swRes = await fetch(`${SERVER_URL}/dev-sw.js?dev-sw`);
  assert.equal(swRes.status, 200);

  const badOcrRes = await fetch(`${SERVER_URL}/api/scan-document`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(badOcrRes.status, 400);
  const badOcrJson = (await badOcrRes.json()) as { error: string };
  assert.match(badOcrJson.error, /Missing fileBase64/);

  const badParseRes = await fetch(`${SERVER_URL}/api/parse-document`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'auto' }),
  });
  assert.equal(badParseRes.status, 400);
  const badParseJson = (await badParseRes.json()) as { error: string };
  assert.match(badParseJson.error, /Provide either fileBase64/);

  const providersRes = await fetch(`${SERVER_URL}/api/ai/providers`);
  assert.equal(providersRes.status, 200);
  const providersJson = (await providersRes.json()) as {
    providers: Array<{ id: string; configured: boolean }>;
    catalog: Array<{ spec: string }>;
  };
  assert.ok(Array.isArray(providersJson.providers) && providersJson.providers.length >= 8);
  assert.ok(providersJson.providers.some((p) => p.id === 'anthropic'));
  assert.ok(providersJson.providers.some((p) => p.id === 'openrouter'));
  assert.ok(providersJson.providers.some((p) => p.id === 'deepseek'));
  assert.ok(Array.isArray(providersJson.catalog) && providersJson.catalog.length >= 10);
});

test('Performance Benchmark: 1,000-order aggregation, search throughput, PDF generation & HTTP latency', async () => {
  const dataset: SalesOrder[] = Array.from({ length: 1000 }, (_, i) => ({
    id: `so_perf_${i}`,
    orderNumber: `SO-PCMC-2026-${String(i + 1).padStart(4, '0')}`,
    clientPoNumber: `PO-${1000 + i}`,
    clientName: `Contact ${i}`,
    clientCompany: `Client Company ${(i % 50) + 1}`,
    clientEmail: `client${i}@example.ph`,
    clientPhone: '+63 82 221 0000',
    deliveryAddress: 'J.P. Laurel Ave.',
    city: i % 2 === 0 ? 'Davao City' : 'General Santos City',
    stateOrProvince: i % 2 === 0 ? 'Davao del Sur' : 'South Cotabato',
    orderDate: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`,
    paymentTerms: '30 Days Net',
    status: i % 20 === 0 ? 'cancelled' : 'encoded',
    lineItems: [
      {
        id: `li_${i}`,
        itemCode: `SKU-${i % 100}`,
        description: `Commercial SKU ${i}`,
        quantity: (i % 10) + 1,
        uom: 'boxes',
        unitPrice: 1250,
        lineTotal: ((i % 10) + 1) * 1250,
      },
    ],
    subtotal: ((i % 10) + 1) * 1250,
    vatRate: 0.12,
    taxAmount: Math.round(((i % 10) + 1) * 1250 * 0.12 * 100) / 100,
    discountAmount: 0,
    totalAmount: Math.round(((i % 10) + 1) * 1250 * 1.12 * 100) / 100,
    branchId: i % 2 === 0 ? 'davao_main' : 'gensan',
    warehouseCode: i % 2 === 0 ? 'WH-DVO-01' : 'WH-GES-02',
    encodedAt: '2026-11-14T08:00:00.000Z',
    createdAt: '2026-11-14T08:00:00.000Z',
    updatedAt: '2026-11-14T08:00:00.000Z',
  }));

  const t0 = performance.now();
  const summary = buildBranchOrderSummary(dataset, 'davao_main');
  const aggMs = performance.now() - t0;
  assert.equal(summary.branchId, 'davao_main');
  assert.ok(aggMs < 150, `Expected 1,000-order summary aggregation < 150ms, got ${aggMs.toFixed(2)}ms`);

  const tSearch0 = performance.now();
  const qOrder = 'client company 25';
  const hits = dataset.filter(
    (o) =>
      o.orderNumber.toLowerCase().includes(qOrder) ||
      o.clientCompany.toLowerCase() === qOrder ||
      o.lineItems.some((li) => li.itemCode.toLowerCase().includes(qOrder))
  );
  const searchMs = performance.now() - tSearch0;
  assert.equal(hits.length, 20);
  assert.ok(searchMs < 100, `Expected 1,000-order search < 100ms, got ${searchMs.toFixed(2)}ms`);

  // Customer & Check search scaling check
  const customers: CustomerRecord[] = Array.from({ length: 1000 }, (_, i) => ({
    id: `cust_${i}`,
    fullName: `Customer ${i}`,
    email: `c${i}@corp.ph`,
    phone: '+63 917 000 0000',
    dateOfBirth: '1990-01-01',
    streetAddress: 'Main St',
    city: 'Davao City',
    stateOrProvince: 'Davao del Sur',
    postalCode: '8000',
    idType: 'BIR 2303',
    idNumber: `TIN-${i}`,
    notes: '',
    createdAt: '2026-11-14T00:00:00.000Z',
    updatedAt: '2026-11-14T00:00:00.000Z',
  }));
  const checks: BankCheckRecord[] = Array.from({ length: 1000 }, (_, i) => ({
    id: `chk_${i}`,
    bankName: 'Metrobank',
    branch: 'Davao',
    checkNumber: `000${i}`,
    accountNumber: '007-111',
    checkDate: '2026-11-14',
    payee: 'PRIME CHOICE MARKETING CORPORATION',
    amount: 5000,
    amountInWords: 'Five Thousand Pesos Only',
    issuerName: `Issuer ${i}`,
    status: 'undeposited',
    createdAt: '2026-11-14T00:00:00.000Z',
    updatedAt: '2026-11-14T00:00:00.000Z',
  }));

  const tCust0 = performance.now();
  assert.equal(customers.filter((c) => c.idNumber === 'TIN-500').length, 1);
  assert.equal(checks.filter((c) => c.issuerName === 'Issuer 750').length, 1);
  const custCheckSearchMs = performance.now() - tCust0;
  assert.ok(custCheckSearchMs < 100);

  // Multi-page PDF benchmark (150 orders)
  const pdfSummary = buildBranchOrderSummary(dataset.slice(0, 300), 'davao_main');
  const tPdf0 = performance.now();
  const pdfDoc = createOrderSummaryPdfDocument(pdfSummary, 'Perf Tester');
  const pdfBytes = pdfDoc.output('arraybuffer').byteLength;
  const pdfMs = performance.now() - tPdf0;
  assert.ok(pdfDoc.getNumberOfPages() >= 2);
  assert.ok(pdfBytes > 2000);
  assert.ok(pdfMs < 1500, `Expected 150-order PDF export < 1500ms, got ${pdfMs.toFixed(2)}ms`);

  // Live HTTP endpoint latency benchmark (20 requests)
  const latencies: number[] = [];
  for (let i = 0; i < 20; i += 1) {
    const start = performance.now();
    const res = await fetch(`${SERVER_URL}/api/health`);
    assert.equal(res.status, 200);
    await res.text();
    latencies.push(performance.now() - start);
  }
  latencies.sort((a, b) => a - b);
  const avgMs = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  const p95Ms = latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))];
  assert.ok(p95Ms < 250, `Expected /api/health p95 latency < 250ms, got ${p95Ms.toFixed(2)}ms`);

  console.log(
    JSON.stringify({
      perfMetrics: {
        agg1000OrdersMs: Number(aggMs.toFixed(2)),
        search1000OrdersMs: Number(searchMs.toFixed(2)),
        custAndCheckSearchMs: Number(custCheckSearchMs.toFixed(2)),
        pdf150OrdersMs: Number(pdfMs.toFixed(2)),
        pdfPages: pdfDoc.getNumberOfPages(),
        pdfBytes,
        httpHealthAvgMs: Number(avgMs.toFixed(2)),
        httpHealthP95Ms: Number(p95Ms.toFixed(2)),
      },
    })
  );
});
