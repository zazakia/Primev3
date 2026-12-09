/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test } from 'node:test';
import assert from 'node:assert';
import {
  parseCsvRows,
  validateSalesOrderData,
  processBatchCsv,
  generateSampleSalesOrderCsvTemplate,
} from './salesOrderImport';

test('parseCsvRows handles basic comma-separated rows', () => {
  const input = `PO Number,Company,Amount\nPO-101,SM Malls,15000\nPO-102,Puregold,25000`;
  const result = parseCsvRows(input);
  assert.strictEqual(result.length, 3);
  assert.deepStrictEqual(result[0], ['PO Number', 'Company', 'Amount']);
  assert.deepStrictEqual(result[1], ['PO-101', 'SM Malls', '15000']);
  assert.deepStrictEqual(result[2], ['PO-102', 'Puregold', '25000']);
});

test('parseCsvRows correctly handles quoted commas and escaped quotes', () => {
  const input = `PO Number,Company,Address\nPO-99,"SM Supermalls, Inc.","Dock 4, ""Central"" Hub, Pasay"`;
  const result = parseCsvRows(input);
  assert.strictEqual(result.length, 2);
  assert.strictEqual(result[1][0], 'PO-99');
  assert.strictEqual(result[1][1], 'SM Supermalls, Inc.');
  assert.strictEqual(result[1][2], 'Dock 4, "Central" Hub, Pasay');
});

test('validateSalesOrderData flags missing company and invalid email', () => {
  const invalidOrder = {
    clientCompany: '',
    clientEmail: 'not-an-email',
    deliveryAddress: '',
    orderDate: '2026-11-09',
    lineItems: [],
  };

  const validation = validateSalesOrderData(invalidOrder);
  assert.strictEqual(validation.isValid, false);
  assert.ok(validation.errors.some((e) => e.includes('Client Company')));
  assert.ok(validation.errors.some((e) => e.includes('email address format')));
  assert.ok(validation.errors.some((e) => e.includes('Delivery destination address')));
  assert.ok(validation.errors.some((e) => e.includes('at least 1 line item')));
});

test('validateSalesOrderData approves fully populated order', () => {
  const validOrder = {
    clientCompany: 'Megaworld Lifestyle Malls',
    clientName: 'Marielle Santos',
    clientEmail: 'm.santos@megaworldcorp.com',
    deliveryAddress: '36th Street, BGC, Taguig',
    orderDate: '2026-11-09',
    paymentTerms: 'Check Upon Delivery (Metrobank)',
    lineItems: [
      {
        id: 'li_1',
        itemCode: 'PCMC-KIO-701',
        description: 'Retail Directory Sign Kiosks',
        quantity: 5,
        uom: 'units',
        unitPrice: 14500,
        lineTotal: 72500,
      },
    ],
  };

  const validation = validateSalesOrderData(validOrder);
  assert.strictEqual(validation.isValid, true);
  assert.strictEqual(validation.errors.length, 0);
});

test('processBatchCsv groups multiple lines under the same PO number', () => {
  const csv = [
    'PO Number,Client Company,Email,Delivery Address,Order Date,Item Code,Item Description,Quantity,UOM,Unit Price',
    'PO-SM-001,SM Supermalls,p.reyes@sm.com,Alabang Road,2026-11-09,PCMC-DSP-502,Acrylic Displays,10,sets,4000',
    'PO-SM-001,SM Supermalls,p.reyes@sm.com,Alabang Road,2026-11-09,PCMC-MKT-310,Fabric Banners,5,pcs,3000',
    'PO-PG-002,Puregold,cruz@puregold.com,Guiguinto Bulacan,2026-11-09,PCMC-STD-104,Standees,20,units,2000',
  ].join('\n');

  const result = processBatchCsv(csv);
  assert.strictEqual(result.totalRowsProcessed, 3);
  assert.strictEqual(result.orders.length, 2); // 2 distinct orders (PO-SM-001 has 2 lines, PO-PG-002 has 1)

  const smOrder = result.orders.find((o) => o.order.clientPoNumber === 'PO-SM-001');
  assert.ok(smOrder);
  assert.strictEqual(smOrder.isValid, true);
  assert.strictEqual(smOrder.order.lineItems.length, 2);
  assert.strictEqual(smOrder.order.subtotal, 10 * 4000 + 5 * 3000); // 55000
  assert.strictEqual(smOrder.order.taxAmount, Math.round(55000 * 0.12 * 100) / 100); // 6600
  assert.strictEqual(smOrder.order.totalAmount, 55000 + 6600); // 61600
});

test('generateSampleSalesOrderCsvTemplate produces valid parseable template', () => {
  const template = generateSampleSalesOrderCsvTemplate();
  assert.ok(template.length > 100);
  const result = processBatchCsv(template);
  assert.ok(result.orders.length >= 3);
  assert.strictEqual(result.invalidOrdersCount, 0);
  assert.ok(result.validOrdersCount >= 3);
});
