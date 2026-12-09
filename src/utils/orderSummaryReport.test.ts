/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBranchOrderSummary,
  createOrderSummaryPdfDocument,
  generateOrderSummaryPrintHtml,
} from './orderSummaryReport';
import { SalesOrder } from '../types/salesOrder';

function makeOrder(overrides: Partial<SalesOrder>): SalesOrder {
  return {
    id: 'so_1',
    orderNumber: 'SO-PCMC-2026-0001',
    clientName: 'Juan Dela Cruz',
    clientCompany: 'Davao Supermart Corp.',
    clientEmail: 'purchasing@davaosupermart.ph',
    clientPhone: '+63 82 221 0000',
    deliveryAddress: 'J.P. Laurel Ave.',
    city: 'Davao City',
    stateOrProvince: 'Davao del Sur',
    orderDate: '2026-11-10',
    paymentTerms: '30 Days Net',
    status: 'encoded',
    lineItems: [
      {
        id: 'li_1',
        itemCode: 'PCMC-001',
        description: 'Sample Commercial Item',
        quantity: 10,
        uom: 'boxes',
        unitPrice: 1000,
        lineTotal: 10000,
      },
    ],
    subtotal: 10000,
    vatRate: 0.12,
    taxAmount: 1200,
    discountAmount: 0,
    totalAmount: 11200,
    branchId: 'davao_main',
    warehouseCode: 'WH-DVO-01',
    encodedAt: '2026-11-10T08:00:00.000Z',
    createdAt: '2026-11-10T08:00:00.000Z',
    updatedAt: '2026-11-10T08:00:00.000Z',
    ...overrides,
  };
}

test('buildBranchOrderSummary filters by current branch and aggregates VAT accurately', () => {
  const orders: SalesOrder[] = [
    makeOrder({
      id: 'd1',
      orderNumber: 'SO-DVO-001',
      branchId: 'davao_main',
      subtotal: 10000,
      taxAmount: 1200,
      discountAmount: 200,
      totalAmount: 11000,
      clientCompany: 'Davao Supermart',
      lineItems: [
        { id: '1', itemCode: 'A1', description: 'Item A', quantity: 5, uom: 'boxes', unitPrice: 2000, lineTotal: 10000 },
      ],
    }),
    makeOrder({
      id: 'd2',
      orderNumber: 'SO-DVO-002',
      branchId: 'davao_main',
      status: 'invoiced',
      subtotal: 25000.5,
      taxAmount: 3000.06,
      discountAmount: 0,
      totalAmount: 28000.56,
      clientCompany: 'Mindanao Retail Hub',
      lineItems: [
        { id: '2', itemCode: 'B1', description: 'Item B', quantity: 12, uom: 'pcs', unitPrice: 2083.375, lineTotal: 25000.5 },
      ],
    }),
    makeOrder({
      id: 'g1',
      orderNumber: 'SO-GES-001',
      branchId: 'gensan',
      warehouseCode: 'WH-GES-02',
      subtotal: 50000,
      taxAmount: 6000,
      discountAmount: 0,
      totalAmount: 56000,
      clientCompany: 'GenSan Tuna Cannery',
    }),
  ];

  const davaoSummary = buildBranchOrderSummary(orders, 'davao_main');
  assert.equal(davaoSummary.branch.warehouseCode, 'WH-DVO-01');
  assert.equal(davaoSummary.orderCount, 2);
  assert.equal(davaoSummary.totalUnits, 17);
  assert.equal(davaoSummary.vatableSalesSubtotal, 35000.5);
  assert.equal(davaoSummary.totalVat12, 4200.06);
  assert.equal(davaoSummary.totalDiscounts, 200);
  assert.equal(davaoSummary.grossSalesTotal, 39000.56);
  assert.equal(davaoSummary.topClients[0].clientCompany, 'Mindanao Retail Hub');

  const gensanSummary = buildBranchOrderSummary(orders, 'gensan');
  assert.equal(gensanSummary.branch.warehouseCode, 'WH-GES-02');
  assert.equal(gensanSummary.orderCount, 1);
  assert.equal(gensanSummary.vatableSalesSubtotal, 50000);
  assert.equal(gensanSummary.totalVat12, 6000);
  assert.equal(gensanSummary.grossSalesTotal, 56000);
});

test('buildBranchOrderSummary excludes cancelled orders by default and respects date filters', () => {
  const orders: SalesOrder[] = [
    makeOrder({
      id: 'o1',
      orderNumber: 'SO-001',
      orderDate: '2026-11-01',
      subtotal: 1000,
      taxAmount: 120,
      totalAmount: 1120,
    }),
    makeOrder({
      id: 'o2',
      orderNumber: 'SO-002',
      orderDate: '2026-11-12',
      status: 'cancelled',
      subtotal: 5000,
      taxAmount: 600,
      totalAmount: 5600,
    }),
    makeOrder({
      id: 'o3',
      orderNumber: 'SO-003',
      orderDate: '2026-11-14',
      subtotal: 2000,
      taxAmount: 240,
      totalAmount: 2240,
    }),
  ];

  const excluded = buildBranchOrderSummary(orders, 'davao_main', {
    dateFrom: '2026-11-10',
    dateTo: '2026-11-14',
  });
  assert.equal(excluded.orderCount, 1);
  assert.equal(excluded.cancelledCount, 1);
  assert.equal(excluded.cancelledAmount, 5600);
  assert.equal(excluded.grossSalesTotal, 2240);

  const included = buildBranchOrderSummary(orders, 'davao_main', {
    includeCancelled: true,
    dateFrom: '2026-11-10',
    dateTo: '2026-11-14',
  });
  assert.equal(included.orderCount, 2);
  assert.equal(included.grossSalesTotal, 7840);
});

test('createOrderSummaryPdfDocument produces a valid PDF stream and print HTML escapes untrusted text', () => {
  const summary = buildBranchOrderSummary(
    [
      makeOrder({
        clientCompany: 'Apex <script>alert(1)</script> Co.',
        orderNumber: 'SO-DVO-999',
      }),
    ],
    'davao_main'
  );

  const doc = createOrderSummaryPdfDocument(summary, 'Admin User');
  const pdfOutput = doc.output('datauristring');
  assert.equal(pdfOutput.startsWith('data:application/pdf'), true);
  assert.equal(doc.getNumberOfPages() >= 1, true);

  const html = generateOrderSummaryPrintHtml(summary, 'Admin User');
  assert.equal(html.includes('WH-DVO-01'), true);
  assert.equal(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
  assert.equal(html.includes('<script>alert(1)</script>'), false);
});
