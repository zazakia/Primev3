import test from 'node:test';
import assert from 'node:assert/strict';
import {
  float32ToPcm16Base64,
  pcm16Base64ToFloat32,
  computeRmsLevel,
  downsampleTo16kHz,
  describeMicError,
} from './liveAudio';
import {
  buildWorkspaceContextSummary,
  executeVoiceToolCall,
  VoiceToolCallbacks,
  VoiceWorkspaceSnapshot,
} from './liveVoiceTools';
import { buildLiveSessionSpec } from './liveVoiceConfig';

function createMockWorkspace(): VoiceWorkspaceSnapshot {
  return {
    selectedBranch: 'davao_main',
    currentRole: 'accountant',
    activeTab: 'sales_orders',
    salesOrders: [
      {
        id: 'so-1',
        orderNumber: 'SO-PCMC-2026-0101',
        clientPoNumber: 'PO-SM-884920',
        orderDate: '2026-11-08',
        clientName: 'Beatriz Villar',
        clientCompany: 'SM Supermalls Procurement Group',
        clientEmail: 'b.villar@smsupermalls.com.ph',
        clientPhone: '+63 917 555 0101',
        deliveryAddress: 'SM Mall of Asia',
        city: 'Pasay City',
        stateOrProvince: 'Metro Manila',
        paymentTerms: 'Check Upon Delivery (Metrobank)',
        lineItems: [
          {
            id: 'item-1',
            itemCode: 'PCMC-DSP-401',
            description: 'Acrylic Countertop Display',
            quantity: 50,
            uom: 'pcs',
            unitPrice: 3580,
            lineTotal: 179000,
          },
        ],
        subtotal: 179000,
        vatRate: 0.12,
        taxAmount: 21480,
        discountAmount: 0,
        totalAmount: 200480,
        status: 'encoded',
        branchId: 'davao_main',
        encodedAt: '2026-11-08T08:00:00Z',
        createdAt: '2026-11-08T08:00:00Z',
        updatedAt: '2026-11-08T08:00:00Z',
      },
    ],
    checks: [
      {
        id: 'chk-1',
        bankName: 'Metropolitan Bank and Trust Company (Metrobank)',
        branch: 'Makati Main Branch',
        checkNumber: '0004928104',
        accountNumber: '007-3-00754821-9',
        checkDate: '2026-11-09',
        payee: 'PRIME CHOICE MARKETING CORPORATION',
        amount: 185450,
        amountInWords: 'One Hundred Eighty-Five Thousand Four Hundred Fifty Pesos Only',
        issuerName: 'PACIFIC LOGISTICS & CARGO CORP.',
        status: 'undeposited',
        remarks: 'PO-98420 Freight Services',
        createdAt: '2026-11-09T10:00:00Z',
        updatedAt: '2026-11-09T10:00:00Z',
      },
    ],
    customers: [
      {
        id: 'cust-1',
        fullName: 'Beatriz Villar',
        email: 'b.villar@smsupermalls.com.ph',
        phone: '+63 917 555 0101',
        streetAddress: 'Bay Boulevard',
        city: 'Pasay City',
        stateOrProvince: 'Metro Manila',
        postalCode: '1300',
        idType: 'Corporate ID',
        idNumber: 'SM-99201',
        dateOfBirth: '1986-03-14',
        createdAt: '2026-11-01T08:00:00Z',
        updatedAt: '2026-11-01T08:00:00Z',
      },
    ],
    proposals: [
      {
        id: 'prop-1',
        branchId: 'davao_main',
        paymentMethod: 'check',
        paymentReference: 'Check #0004928104',
        checkId: 'chk-1',
        checkNumber: '0004928104',
        payerName: 'Eduardo Tan',
        payerCompany: 'Robinsons Retail Holdings, Inc.',
        paymentAmount: 170755.2,
        totalAppliedAmount: 170755.2,
        unappliedAmount: 0,
        totalWithholdingTax: 1724.8,
        bir2307Status: 'pending_certificate',
        matchType: 'withholding_2307',
        matchConfidence: 99,
        matchReason: 'Exact match with SO-PCMC-2026-0102 net of 1% BIR 2307 EWT.',
        allocations: [
          {
            orderId: 'so-2',
            orderNumber: 'SO-PCMC-2026-0102',
            clientPoNumber: 'RRH-PO-2026-4921',
            invoiceDate: '2026-11-07',
            grossAmount: 172480,
            appliedCashAmount: 170755.2,
            withholdingTaxAmount: 1724.8,
            remainingOrderBalance: 0,
          },
        ],
        requiresFourEyesApproval: true,
        status: 'proposed',
        encodedBy: 'Cashier Desk (Ana Gomez)',
        encodedAt: '2026-11-10T08:00:00Z',
      },
    ],
    ledger: [],
    legacyJobs: [
      {
        id: 'job-1',
        branchId: 'davao_main',
        salesOrderId: 'so-1',
        orderNumber: 'SO-PCMC-2026-0101',
        clientCompany: 'SM Supermalls Procurement Group',
        clientPoNumber: 'PO-SM-884920',
        totalAmount: 200480,
        idempotencyKey: 'IDEM-SO-PCMC-2026-0101-DVO-MOA',
        status: 'queued',
        executionMode: 'dry_run',
        totalsMatchVerified: false,
        retryCount: 0,
        scheduledAt: '2026-11-10T08:00:00Z',
        stepLogs: [],
      },
    ],
    trips: [
      {
        id: 'trip-1',
        branchId: 'davao_main',
        tripNumber: 'TRIP-DVO-2026-081',
        truckId: 'truck-1',
        truckPlate: 'MAA-4920',
        truckModel: 'Hino 300 3.0T Aluminum Wing Van',
        driverName: 'Rodolfo V. Cruz',
        helperName: 'Joel Fernandez',
        departureDate: '2026-11-10',
        status: 'in_transit',
        totalCargoWeightKg: 1450,
        totalInvoiceAmount: 200480,
        totalCollectedCash: 0,
        totalCollectedChecks: 0,
        isTripSettled: false,
        createdAt: '2026-11-10T07:00:00Z',
        stops: [
          {
            id: 'stop-1',
            stopNumber: 1,
            salesOrderId: 'so-1',
            orderNumber: 'SO-PCMC-2026-0101',
            clientCompany: 'SM Supermalls Procurement Group',
            clientName: 'Beatriz Villar',
            deliveryAddress: 'SM Mall of Asia Central Warehouse',
            city: 'Pasay City',
            expectedAmount: 200480,
            paymentTerms: 'Check Upon Delivery (Metrobank)',
            status: 'pending',
          },
        ],
      },
    ],
    trucks: [],
    transfers: [],
  };
}

function createSpyCallbacks(log: string[]): VoiceToolCallbacks {
  return {
    onNavigateTab: (tab) => log.push(`nav:${tab}`),
    onSwitchBranch: (branch) => log.push(`branch:${branch}`),
    onSwitchRole: (role) => log.push(`role:${role}`),
    onOpenDepositSlip: (ids) => log.push(`deposit:${ids?.join(',') || 'all'}`),
    onOpenScanner: (type) => log.push(`scan:${type}`),
    onRunLegacyDryRun: (jobId) => {
      log.push(`dryrun:${jobId}`);
      return { success: true, message: 'Dry-run passed pre-keying PO check.' };
    },
  };
}

test('PCM16 base64 round-trip preserves audio waveform accurately', () => {
  const input = new Float32Array([0, 0.5, -0.5, 0.99, -0.99]);
  const encoded = float32ToPcm16Base64(input);
  const decoded = pcm16Base64ToFloat32(encoded);

  assert.equal(decoded.length, input.length);
  for (let i = 0; i < input.length; i++) {
    assert.ok(Math.abs(decoded[i] - input[i]) < 0.001, `Sample ${i} mismatch`);
  }
  assert.ok(computeRmsLevel(input) > 0.5);
  assert.equal(computeRmsLevel(new Float32Array([])), 0);
});

test('buildWorkspaceContextSummary includes branch, role, and live financial totals', () => {
  const summary = buildWorkspaceContextSummary(createMockWorkspace());
  assert.ok(summary.includes('Davao Main Head Office'));
  assert.ok(summary.includes('AR Accountant'));
  assert.ok(summary.includes('185,450.00'));
});

test('Voice tool get_workspace_overview and search_records return accurate ERP data', () => {
  const log: string[] = [];
  const ws = createMockWorkspace();
  const callbacks = createSpyCallbacks(log);

  const overview = executeVoiceToolCall('get_workspace_overview', {}, ws, callbacks);
  assert.equal(overview.ok, true);
  assert.equal((overview.payload.checks as { undepositedTotalPHP: number }).undepositedTotalPHP, 185450);

  const checkSearch = executeVoiceToolCall(
    'search_records',
    { category: 'checks', query: 'pacific' },
    ws,
    callbacks
  );
  assert.equal(checkSearch.ok, true);
  assert.equal(checkSearch.payload.count, 1);

  const orderSearch = executeVoiceToolCall(
    'search_records',
    { category: 'sales_orders', query: 'PCMC-DSP-401' },
    ws,
    callbacks
  );
  assert.equal(orderSearch.ok, true);
  assert.equal(orderSearch.payload.count, 1);
});

test('Voice tool open_deposit_slip pre-selects undeposited checks and navigates to checks tab', () => {
  const log: string[] = [];
  const ws = createMockWorkspace();
  const callbacks = createSpyCallbacks(log);

  const res = executeVoiceToolCall('open_deposit_slip', { bankFilter: 'Metrobank' }, ws, callbacks);
  assert.equal(res.ok, true);
  assert.equal(res.payload.selectedCheckCount, 1);
  assert.deepEqual(log, ['nav:checks', 'deposit:chk-1']);
});

test('Voice tool explain_ar_settlement surfaces BIR 2307 EWT and Four-Eyes separation of duties', () => {
  const log: string[] = [];
  const ws = createMockWorkspace();
  ws.currentRole = 'encoder';
  const callbacks = createSpyCallbacks(log);

  const res = executeVoiceToolCall('explain_ar_settlement', { query: 'Robinsons' }, ws, callbacks);
  assert.equal(res.ok, true);
  assert.equal(res.payload.canApprovePayments, false);
  assert.ok(String(res.payload.separationOfDutiesNote).includes('cannot approve'));
});

test('Voice tool run_legacy_bot_dry_run triggers non-destructive validation and navigates', () => {
  const log: string[] = [];
  const ws = createMockWorkspace();
  const callbacks = createSpyCallbacks(log);

  const res = executeVoiceToolCall('run_legacy_bot_dry_run', { orderNumber: '0101' }, ws, callbacks);
  assert.equal(res.ok, true);
  assert.deepEqual(log, ['nav:legacy_bot', 'dryrun:job-1']);
});

test('buildLiveSessionSpec configures gemini-3.8-live with ERP tools in copilot mode', () => {
  const spec = buildLiveSessionSpec({
    mode: 'copilot',
    voiceName: 'Kore',
    branchName: 'Davao Main Head Office',
    branchCode: 'DVO',
    roleLabel: 'AR Accountant',
  });
  assert.equal(spec.mode, 'copilot');
  assert.equal(spec.model, 'gemini-3.8-live');
  assert.equal(spec.voiceName, 'Kore');
  assert.ok(Array.isArray(spec.config.tools));
  assert.ok(typeof spec.config.systemInstruction === 'string');
  assert.equal(spec.config.translationConfig, undefined);
});

test('buildLiveSessionSpec configures gemini-3.5-live-translate-preview cleanly without tools or systemInstruction', () => {
  const spec = buildLiveSessionSpec({
    mode: 'translate',
    targetLanguageCode: 'ceb',
    echoTargetLanguage: false,
  });
  assert.equal(spec.mode, 'translate');
  assert.equal(spec.model, 'gemini-3.5-live-translate-preview');
  assert.equal(spec.targetLanguageCode, 'ceb');
  assert.deepEqual(spec.config.translationConfig, {
    targetLanguageCode: 'ceb',
    echoTargetLanguage: false,
  });
  // Live API translation model forbids tools, systemInstruction, and speechConfig
  assert.equal(spec.config.tools, undefined);
  assert.equal(spec.config.systemInstruction, undefined);
  assert.equal(spec.config.speechConfig, undefined);

  // Invalid language code falls back safely to Cebuano ('ceb')
  const fallbackSpec = buildLiveSessionSpec({ mode: 'translate', targetLanguageCode: 'xx-invalid' });
  assert.equal(fallbackSpec.targetLanguageCode, 'ceb');
});

test('downsampleTo16kHz reduces 48kHz audio cleanly and preserves 16kHz passthrough', () => {
  const input16k = new Float32Array([0.1, 0.2, 0.3, 0.4]);
  assert.equal(downsampleTo16kHz(input16k, 16000), input16k);

  // 48kHz -> 16kHz (3:1 ratio): [0.3,0.3,0.3, -0.6,-0.6,-0.6] -> [0.3, -0.6]
  const input48k = new Float32Array([0.3, 0.3, 0.3, -0.6, -0.6, -0.6]);
  const downsampled = downsampleTo16kHz(input48k, 48000);
  assert.equal(downsampled.length, 2);
  assert.ok(Math.abs(downsampled[0] - 0.3) < 0.001);
  assert.ok(Math.abs(downsampled[1] - -0.6) < 0.001);
});

test('describeMicError returns clear actionable diagnostics for permission and hardware errors', () => {
  const denied = describeMicError(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }));
  assert.ok(denied.includes('Retry Mic'));
  const missing = describeMicError(Object.assign(new Error('Requested device not found'), { name: 'NotFoundError' }));
  assert.ok(missing.includes('No microphone device'));
});
