import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  compareMoney,
  formatCentsToMoney,
  formatMoney,
  parseMoneyToCents,
  parsePositiveAmount,
} from './money.js';

void describe('money utilities', async () => {
  await it('parses and formats decimals without IEEE-754 float drift', () => {
    const sum =
      parseMoneyToCents('0.10') +
      parseMoneyToCents('0.20') +
      parseMoneyToCents('0.30');
    assert.equal(sum, 60n);
    assert.equal(formatCentsToMoney(sum), '0.60');
  });

  await it('normalizes integer, one-decimal, and negative amounts', () => {
    assert.equal(formatMoney('100'), '100.00');
    assert.equal(formatMoney('2500.1'), '2500.10');
    assert.equal(formatMoney('-120.00'), '-120.00');
    assert.equal(formatMoney('-0.05'), '-0.05');
    assert.equal(formatMoney('0'), '0.00');
  });

  await it('rejects more than 2 decimal places or non-numeric strings', () => {
    assert.throws(() => parseMoneyToCents('1.234'));
    assert.throws(() => parseMoneyToCents('abc'));
    assert.throws(() => parseMoneyToCents(''));
    assert.throws(() => parseMoneyToCents('1e5'));
  });

  await it('enforces strictly positive amounts for mutations', () => {
    assert.equal(parsePositiveAmount('0.01'), '0.01');
    assert.equal(parsePositiveAmount('2500'), '2500.00');
    assert.throws(() => parsePositiveAmount('0'));
    assert.throws(() => parsePositiveAmount('0.00'));
    assert.throws(() => parsePositiveAmount('-10.00'));
  });

  await it('compares monetary strings accurately using bigint minor units', () => {
    assert.equal(compareMoney('5423.68', '5423.68'), 0);
    assert.equal(compareMoney('5423.67', '5423.68'), -1);
    assert.equal(compareMoney('5423.69', '5423.68'), 1);
    assert.equal(compareMoney('-10.00', '0.00'), -1);
  });
});
