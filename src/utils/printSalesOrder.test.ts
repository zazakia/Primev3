import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSalesOrderPrintHtml } from './printSalesOrder';
import { SalesOrder } from '../types/salesOrder';

function createSampleOrder(overrides: Partial<SalesOrder> = {}): SalesOrder {
  return {
    id: 'so_pcmc_101',
    orderNumber: 'SO-PCMC-2026-0101',
    clientPoNumber: 'PO-SM-884920',
    orderDate: '2026-11-08',
    requestedDeliveryDate: '2026-11-12',
    clientName: 'Beatriz Villar',
    clientCompany: 'SM Supermalls Procurement Group',
    clientEmail: 'b.villar@smsupermalls.com.ph',
    clientPhone: '+63 917 555 0101',
    deliveryAddress: 'SM Mall of Asia Complex',
    city: 'Pasay City',
    stateOrProvince: 'Metro Manila',
    postalCode: '1300',
    paymentTerms: 'Check Upon Delivery (Metrobank)',
    lineItems: [
      {
        id: 'li-1',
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
    notes: 'Coordinate with Mall Admin dock.',
    status: 'encoded',
    branchId: 'davao_main',
    encodedAt: '2026-11-08T10:00:00Z',
    createdAt: '2026-11-08T10:00:00Z',
    updatedAt: '2026-11-08T10:00:00Z',
    ...overrides,
  };
}

test('generateSalesOrderPrintHtml includes letterhead, VAT breakdown, amount in words, and signatures', () => {
  const html = generateSalesOrderPrintHtml(createSampleOrder());

  assert.ok(html.includes('PRIME CHOICE MARKETING CORPORATION'));
  assert.ok(html.includes('SO-PCMC-2026-0101'));
  assert.ok(html.includes('PO-SM-884920'));
  assert.ok(html.includes('Davao Main Head Office'));
  assert.ok(html.includes('WH-DVO-01'));
  assert.ok(html.includes('PCMC-DSP-401'));
  assert.ok(html.includes('₱179,000.00'));
  assert.ok(html.includes('₱21,480.00'));
  assert.ok(html.includes('₱200,480.00'));
  assert.ok(html.includes('Two Hundred Thousand Four Hundred Eighty Pesos Only'));
  assert.ok(html.includes('Prepared &amp; Encoded By'));
  assert.ok(html.includes('Checked &amp; Released By'));
  assert.ok(html.includes('Client Conforme / Received By'));
});

test('generateSalesOrderPrintHtml escapes untrusted HTML characters in notes and client fields', () => {
  const html = generateSalesOrderPrintHtml(
    createSampleOrder({
      clientCompany: 'Reyes & Sons <Retail>',
      notes: '<script>alert("xss")</script> Fragile pallets',
      discountAmount: 1000,
      branchId: 'gensan',
    })
  );

  assert.ok(html.includes('Reyes &amp; Sons &lt;Retail&gt;'));
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
  assert.ok(html.includes('WH-GES-02'));
  assert.ok(html.includes('-₱1,000.00'));
});

test('generateSalesOrderPrintHtml uses dynamic intakeMailbox when provided and neutral default otherwise', () => {
  const defaultHtml = generateSalesOrderPrintHtml(createSampleOrder());
  assert.ok(defaultHtml.includes('Connected Google Mail Intake'));
  assert.ok(!defaultHtml.includes('pinoygym@gmail.com'));

  const customHtml = generateSalesOrderPrintHtml(createSampleOrder(), {
    intakeMailbox: 'orders@primechoice.ph',
  });
  assert.ok(customHtml.includes('orders@primechoice.ph'));
});
