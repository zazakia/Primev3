import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateOrderTotals, generateOrderNumber } from './salesOrderStorage';

test('calculateOrderTotals correctly computes subtotal, 12% VAT and total', () => {
  const items = [
    { quantity: 50, unitPrice: 1850 }, // 92,500
    { quantity: 20, unitPrice: 2200 }, // 44,000
    { quantity: 5000, unitPrice: 8.5 }, // 42,500
  ];
  const result = calculateOrderTotals(items, 0, 0.12);

  assert.equal(result.subtotal, 179000);
  assert.equal(result.taxAmount, 21480);
  assert.equal(result.discountAmount, 0);
  assert.equal(result.totalAmount, 200480);
});

test('calculateOrderTotals handles discounts correctly', () => {
  const items = [{ quantity: 10, unitPrice: 1000 }]; // 10,000
  const result = calculateOrderTotals(items, 1000, 0.12); // taxable: 9000

  assert.equal(result.subtotal, 10000);
  assert.equal(result.discountAmount, 1000);
  assert.equal(result.taxAmount, 1080); // 9000 * 0.12
  assert.equal(result.totalAmount, 10080);
});

test('calculateOrderTotals handles empty items without crashing', () => {
  const result = calculateOrderTotals([]);
  assert.equal(result.subtotal, 0);
  assert.equal(result.taxAmount, 0);
  assert.equal(result.totalAmount, 0);
});

test('generateOrderNumber returns standard Prime Choice Marketing sequence', () => {
  const orderNum1 = generateOrderNumber(0);
  assert.match(orderNum1, /^SO-PCMC-\d{4}-0101$/);

  const orderNum2 = generateOrderNumber(5);
  assert.match(orderNum2, /^SO-PCMC-\d{4}-0106$/);
});
