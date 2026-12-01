// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

const test = require('node:test');
const assert = require('node:assert');
const {
  normalizeRows, distinctBases, buildRateUrl, labelFor,
  countValidRates,
} = require('../src/pkjs/currency_parse');

const ROWS = [
  { wid: 216, base: 'EUR', quote: 'USD', label: '' },
  { wid: 217, base: 'USD', quote: 'JPY', label: 'Yen' },
];
const RATES = { EUR: { rates: { USD: 1.0823 } }, USD: { rates: { JPY: 162.4 } } };
// packCurrencyData takes ratesByBase = { base: <rates object> }, so unwrap:
const BY_BASE = { EUR: { USD: 1.0823 }, USD: { JPY: 162.4 } };

test('normalizeRows uppercases codes, drops malformed (the 1.x p / t are ignored)', () => {
  const out = normalizeRows([
    { wid: '216', base: 'eur', quote: 'usd', p: '4', label: '' },
    { wid: 217, base: 'USD', quote: '', p: 2, label: 'X' },   // empty quote -> dropped
    { base: 'GBP', quote: 'USD', p: 2 },                       // no wid -> dropped
    { wid: 218, base: 'gbp', quote: 'jpy', p: 99, label: '' },
    'garbage',
  ]);
  assert.strictEqual(out.length, 2);
  assert.deepStrictEqual(out[0], { wid: 216, base: 'EUR', quote: 'USD', label: '' });
  assert.deepStrictEqual(out[1], { wid: 218, base: 'GBP', quote: 'JPY', label: '' });
});

test('distinctBases returns unique bases in order', () => {
  assert.deepStrictEqual(distinctBases(ROWS), ['EUR', 'USD']);
  assert.deepStrictEqual(distinctBases([
    { wid: 216, base: 'EUR', quote: 'USD', p: 4, label: '' },
    { wid: 217, base: 'EUR', quote: 'GBP', p: 4, label: '' },
  ]), ['EUR']);
});

test('buildRateUrl targets the open.er-api latest endpoint for the base', () => {
  assert.strictEqual(buildRateUrl('EUR'), 'https://open.er-api.com/v6/latest/EUR');
});

test('countValidRates counts rows with a finite fresh rate', () => {
  assert.strictEqual(countValidRates(ROWS, BY_BASE), 2);
  assert.strictEqual(countValidRates(ROWS, { EUR: { USD: 1.0823 } }), 1);
  assert.strictEqual(countValidRates(ROWS, {}), 0);
  assert.strictEqual(countValidRates(ROWS, null), 0);
});

test('labelFor: empty label -> BASE/QUOTE; a custom label unchanged', () => {
  assert.strictEqual(labelFor(ROWS[0]), 'EUR/USD');
  assert.strictEqual(labelFor(ROWS[1]), 'Yen');
});
