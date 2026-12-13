/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { User } from 'firebase/auth';
import {
  isBootstrapAdminUser,
  normalizeCheckPayload,
  normalizeCustomerPayload,
  normalizeGovernanceConfig,
  normalizeSalesOrderPayload,
  sanitizeFirestoreId,
  stripUndefinedDeep,
} from './firestoreErpService';
import type { SalesOrder } from '../types/salesOrder';
import type { BankCheckRecord } from '../types/check';
import type { CustomerRecord } from '../types/customer';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesText = fs.readFileSync(RULES_PATH, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8'));

test('isBootstrapAdminUser grants admin only to verified pinoygym@gmail.com', () => {
  assert.equal(
    isBootstrapAdminUser({ email: 'pinoygym@gmail.com', emailVerified: true } as User),
    true
  );
  assert.equal(
    isBootstrapAdminUser({ email: 'PINOYGYM@GMAIL.COM', emailVerified: true } as User),
    true
  );
  assert.equal(
    isBootstrapAdminUser({ email: 'pinoygym@gmail.com', emailVerified: false } as User),
    false
  );
  assert.equal(
    isBootstrapAdminUser({ email: 'staff@primechoice.ph', emailVerified: true } as User),
    false
  );
  assert.equal(isBootstrapAdminUser(null), false);
});

test('sanitizeFirestoreId normalizes invalid path characters and enforces 120-char bound', () => {
  assert.equal(sanitizeFirestoreId('SO-2026/001#A', 'so'), 'SO-2026_001_A');
  assert.match(sanitizeFirestoreId('   ', 'so'), /^so-\d+$/);
  const longId = 'a'.repeat(200);
  assert.equal(sanitizeFirestoreId(longId, 'so').length, 120);
});

test('stripUndefinedDeep removes undefined and null fields while preserving Firestore FieldValue sentinels', () => {
  const sentinel = { _methodName: 'serverTimestamp' };
  const input = {
    id: 'so_1',
    notes: undefined,
    postalCode: null,
    createdAt: sentinel,
    nested: { a: 1, b: undefined, c: null },
    items: [1, undefined, null, { x: 'ok', y: undefined, z: null }],
  };
  const cleaned = stripUndefinedDeep(input);
  assert.equal('notes' in cleaned, false);
  assert.equal('postalCode' in cleaned, false);
  assert.equal(cleaned.createdAt, sentinel);
  assert.deepEqual(cleaned.nested, { a: 1 });
  assert.deepEqual(cleaned.items, [1, { x: 'ok' }]);
});

test('normalizeSalesOrderPayload strips shadow keys/nulls and clamps all string bounds to firestore.rules limits', () => {
  const dirtyOrder = {
    id: 'so_1796408781201',
    orderNumber: '   ',
    clientPoNumber: 'PO-' + 'X'.repeat(120),
    clientName: '',
    clientCompany: '   ',
    clientEmail: null,
    clientPhone: '0917'.repeat(20),
    deliveryAddress: 'Davao '.repeat(120),
    city: 'C'.repeat(200),
    stateOrProvince: 'P'.repeat(200),
    postalCode: '8000-EXTRA-POSTAL-CODE-TOO-LONG-FOR-RULES',
    orderDate: '',
    requestedDeliveryDate: '2026-12-31 '.repeat(10),
    paymentTerms: '',
    status: 'invalid_status',
    sourceEmailId: 'msg_' + 'a'.repeat(200),
    sourceEmailSubject: 'URGENT PO: ' + 'S'.repeat(500),
    sourceEmailFrom: 'sender@' + 'd'.repeat(300) + '.com',
    sourceEmailDate: 'Wednesday, 04 December 2026 10:25:00 -0800 (Pacific Standard Time Extended)',
    emailSnippet: 'E'.repeat(1500),
    lineItems: [
      {
        id: 'li_1',
        itemCode: 'SKU-1',
        description: 'Goods',
        quantity: 2,
        uom: 'pcs',
        unitPrice: 500,
        lineTotal: 1000,
      },
    ],
    subtotal: -50,
    vatRate: NaN,
    taxAmount: 120,
    discountAmount: -5,
    totalAmount: 1120,
    branchId: 'unknown_branch',
    warehouseCode: '',
    withholdingTaxRate: null,
    notes: 'N'.repeat(2500),
    encodedAt: '2026-12-04T18:26:21.201Z' + 'Z'.repeat(80),
    unexpectedShadowField: 'should-be-dropped',
  } as unknown as SalesOrder;

  const normalized = normalizeSalesOrderPayload(dirtyOrder, 'so_1796408781201') as Record<
    string,
    any
  >;

  assert.equal('unexpectedShadowField' in normalized, false);
  assert.equal('clientEmail' in normalized, false);
  assert.equal('withholdingTaxRate' in normalized, false);
  assert.ok(normalized.orderNumber.length >= 1 && normalized.orderNumber.length <= 64);
  assert.ok(normalized.clientPoNumber.length <= 64);
  assert.equal(normalized.clientCompany, 'Commercial Client');
  assert.equal(normalized.clientName, 'Commercial Client');
  assert.ok(normalized.postalCode.length <= 20);
  assert.ok(normalized.requestedDeliveryDate.length <= 40);
  assert.ok(normalized.sourceEmailId.length <= 128);
  assert.ok(normalized.sourceEmailSubject.length <= 300);
  assert.ok(normalized.sourceEmailFrom.length <= 254);
  assert.ok(normalized.sourceEmailDate.length <= 64);
  assert.ok(normalized.emailSnippet.length <= 1000);
  assert.ok(normalized.notes.length <= 2000);
  assert.ok(normalized.encodedAt.length <= 64);
  assert.equal(normalized.status, 'encoded');
  assert.equal(normalized.branchId, 'davao_main');
  assert.equal(normalized.subtotal, 0);
  assert.equal(normalized.vatRate, 0.12);
  assert.equal(normalized.discountAmount, 0);
});

test('normalizeCheckPayload and normalizeCustomerPayload strip unknown keys and enforce bounds', () => {
  const normalizedCheck = normalizeCheckPayload(
    {
      id: 'chk_1',
      bankName: 'Metrobank',
      checkNumber: '00048912',
      checkDate: '2026-12-04',
      payee: 'Prime Choice Marketing Corporation',
      amount: 0,
      status: 'bogus_status',
      custodyStatus: 'bogus_custody',
      branchId: 'invalid',
      remarks: 'R'.repeat(1500),
      extraKey: 'drop-me',
    } as unknown as BankCheckRecord,
    'chk_1'
  ) as Record<string, any>;

  assert.equal('extraKey' in normalizedCheck, false);
  assert.equal(normalizedCheck.amount, 0.01);
  assert.equal(normalizedCheck.status, 'undeposited');
  assert.equal(normalizedCheck.custodyStatus, 'cashier_vault');
  assert.equal('branchId' in normalizedCheck, false);
  assert.ok(normalizedCheck.remarks.length <= 1000);

  const normalizedCust = normalizeCustomerPayload(
    {
      id: 'cust_1',
      fullName: '   ',
      email: null,
      notes: 'X'.repeat(2500),
      extraField: 123,
    } as unknown as CustomerRecord,
    'cust_1'
  ) as Record<string, any>;

  assert.equal('extraField' in normalizedCust, false);
  assert.equal('email' in normalizedCust, false);
  assert.equal(normalizedCust.fullName, 'Unnamed Customer');
  assert.ok(normalizedCust.notes.length <= 2000);
});

test('StockTransferManifest schema matches across firebase-blueprint.json and firestore.rules', () => {
  const bpKeys = Object.keys(blueprint.entities.StockTransferManifest.properties);
  for (const field of ['dispatchedBy', 'receivedBy', 'dispatchedAt', 'receivedAt']) {
    assert.ok(bpKeys.includes(field), `Blueprint missing ${field}`);
    assert.ok(rulesText.includes(`'${field}'`), `firestore.rules missing ${field}`);
  }
});

test('SalesOrderSplitModal payloads with Milestone 1 controls strictly satisfy isValidSalesOrder keys and bounds', () => {
  const keysBlockIdx = rulesText.indexOf('function isValidSalesOrderKeys');
  assert.ok(keysBlockIdx >= 0, 'Expected isValidSalesOrderKeys helper in firestore.rules');
  const keysBlock = rulesText.slice(keysBlockIdx, keysBlockIdx + 2500);
  const hasAllMatch = keysBlock.match(/k\.hasAll\(\[([\s\S]*?)\]\)/);
  const hasOnlyMatch = keysBlock.match(/k\.hasOnly\(\[([\s\S]*?)\]\)/);
  assert.ok(hasAllMatch && hasOnlyMatch);

  const requiredKeys = [...hasAllMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const allowedKeys = [...hasOnlyMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

  const splitModalOrder: SalesOrder = {
    id: 'so_1796774362223',
    orderNumber: 'SO-2026-8841',
    clientPoNumber: 'PO-2026-441',
    clientName: 'Maria Santos',
    clientCompany: 'Mindanao Commercial Hardware Inc.',
    clientEmail: 'purchasing@mindanaohardware.ph',
    clientPhone: '0917-555-0192',
    deliveryAddress: 'JP Laurel Ave, Bajada, Davao City',
    city: 'Davao City',
    stateOrProvince: 'Davao del Sur',
    postalCode: '8000',
    orderDate: '2026-12-08',
    requestedDeliveryDate: '2026-12-12',
    paymentTerms: '30 Days Net',
    branchId: 'davao_main',
    warehouseCode: 'WH-DVO-01',
    status: 'encoded',
    sourceEmailId: 'msg_194881a',
    sourceEmailSubject: 'PO #2026-441 Replenishment Order',
    sourceEmailFrom: 'purchasing@mindanaohardware.ph',
    sourceEmailDate: '2026-12-08T08:30:00.000Z',
    emailSnippet: 'Attached is our PO for this week.',
    lineItems: [
      {
        id: 'li_1',
        itemCode: 'SKU-100',
        description: 'Portland Cement 40kg',
        quantity: 50,
        uom: 'bags',
        unitPrice: 245,
        lineTotal: 12250,
      },
    ],
    subtotal: 12250,
    vatRate: 0.12,
    taxAmount: 1470,
    discountAmount: 0,
    totalAmount: 13720,
    version: 1,
    approvalRequiredTier: 'standard',
    encodedBy: 'Admin User',
    encodedByUid: 'b66ikIGtz9XZj7rgrC99Rv9IaKE2',
    validationFlags: [
      {
        type: 'price_off_contract',
        severity: 'warning',
        message: 'Unit price differs from contract price by 3.2%',
      },
    ],
    statusHistory: [
      {
        status: 'encoded',
        changedBy: 'Admin User',
        changedByUid: 'b66ikIGtz9XZj7rgrC99Rv9IaKE2',
        branchId: 'davao_main',
        timestamp: '2026-12-08T08:35:00.000Z',
        reason: 'Encoded & verified via Split-Screen review (Approval Gate 1)',
      },
    ],
    fieldConfidences: {
      clientCompany: 96,
      poNumber: 92,
      lineItems: 88,
      clientName: 99,
    },
    notes: 'Encoded for Davao Main.',
    encodedAt: '2026-12-08T08:35:00.000Z',
    createdAt: '2026-12-08T08:35:00.000Z',
    updatedAt: '2026-12-08T08:35:00.000Z',
  };

  const firestoreDoc = {
    ...normalizeSalesOrderPayload(splitModalOrder, 'so_1796774362223'),
    workspaceId: 'prime_choice_corp',
    ownerUid: 'b66ikIGtz9XZj7rgrC99Rv9IaKE2',
    createdAt: { _methodName: 'serverTimestamp' },
    updatedAt: { _methodName: 'serverTimestamp' },
  };

  const docKeys = Object.keys(firestoreDoc);
  assert.deepEqual(
    docKeys.filter((k) => !allowedKeys.includes(k)),
    [],
    'Payload must not emit keys outside isValidSalesOrderKeys hasOnly'
  );
  assert.deepEqual(
    requiredKeys.filter((k) => !docKeys.includes(k)),
    [],
    'Payload must include every required key from isValidSalesOrderKeys hasAll'
  );
  assert.equal((firestoreDoc as Record<string, unknown>).version, 1);
  assert.equal((firestoreDoc as Record<string, unknown>).approvalRequiredTier, 'standard');
});

test('normalizeGovernanceConfig preserves and bounds aiModelConfig specs and customModels', () => {
  const empty = normalizeGovernanceConfig({});
  assert.equal(empty.aiModelConfig, undefined);

  const normalized = normalizeGovernanceConfig({
    managerApprovalThreshold: 40000,
    executiveApprovalThreshold: 30000, // clamped up to managerApprovalThreshold
    aiModelConfig: {
      parseDocument: '  anthropic:claude-haiku-4-5-20251001  ',
      emailPo: 'openrouter:deepseek/deepseek-chat',
      scanCheck: 'x'.repeat(250),
      scanCustomer: '   ',
      customModels: Array.from({ length: 40 }, (_, i) => `custom:model-${i}`),
    },
  });

  assert.equal(normalized.executiveApprovalThreshold, 40000);
  assert.equal(normalized.aiModelConfig?.parseDocument, 'anthropic:claude-haiku-4-5-20251001');
  assert.equal(normalized.aiModelConfig?.emailPo, 'openrouter:deepseek/deepseek-chat');
  assert.equal(normalized.aiModelConfig?.scanCheck?.length, 160);
  assert.equal(normalized.aiModelConfig?.scanCustomer, undefined);
  assert.equal(normalized.aiModelConfig?.customModels?.length, 30);
});

