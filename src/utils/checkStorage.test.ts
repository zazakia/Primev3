import test from 'node:test';
import assert from 'node:assert/strict';
import { numberToWordsPHP } from './checkStorage';
import { renderAccountDigitBoxes } from './printDepositSlip';

test('numberToWordsPHP formats zero amount', () => {
  assert.equal(numberToWordsPHP(0), 'Zero Pesos Only');
  assert.equal(numberToWordsPHP(NaN), 'Zero Pesos Only');
});

test('numberToWordsPHP formats standard whole peso amounts', () => {
  assert.equal(
    numberToWordsPHP(185450),
    'One Hundred Eighty-Five Thousand Four Hundred Fifty Pesos Only'
  );
  assert.equal(
    numberToWordsPHP(92300),
    'Ninety-Two Thousand Three Hundred Pesos Only'
  );
  assert.equal(
    numberToWordsPHP(1000000),
    'One Million Pesos Only'
  );
});

test('numberToWordsPHP formats amounts with centavos', () => {
  assert.equal(
    numberToWordsPHP(1500.5),
    'One Thousand Five Hundred Pesos and 50/100'
  );
  assert.equal(
    numberToWordsPHP(25.75),
    'Twenty-Five Pesos and 75/100'
  );
});

test('renderAccountDigitBoxes groups and formats account number digits', () => {
  const result = renderAccountDigitBoxes('007-3-00754821-9');
  assert.ok(result.includes('0'));
  assert.ok(result.includes('7'));
  assert.ok(result.includes('9'));
});
