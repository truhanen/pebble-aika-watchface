// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

const test = require('node:test');
const assert = require('node:assert');
const { parseLatestPrices } = require('../src/pkjs/electricity_parse');

test('parses prices as int16 centi-cents with startEpoch', () => {
  const json = {
    prices: [
      { price: 5.23, startDate: '2025-09-19T22:00:00.000Z', endDate: 'x' },
      { price: -0.30, startDate: '2025-09-19T22:15:00.000Z', endDate: 'x' }
    ]
  };
  const r = parseLatestPrices(json);
  assert.strictEqual(r.count, 2);
  assert.strictEqual(r.startEpoch,
    Math.floor(Date.parse('2025-09-19T22:00:00.000Z') / 1000));
  // 5.23 snt -> round(523) = 523; -0.30 snt -> -30
  assert.deepStrictEqual(r.prices, [523, -30]);
});

test('caps at 192 quarters', () => {
  const prices = [];
  for (let i = 0; i < 200; i++) {
    prices.push({ price: 1.0, startDate: '2025-09-19T22:00:00.000Z', endDate: '' });
  }
  const r = parseLatestPrices({ prices });
  assert.strictEqual(r.count, 192);
  assert.strictEqual(r.prices.length, 192);
});

test('empty / missing prices', () => {
  assert.strictEqual(parseLatestPrices({}).count, 0);
  assert.strictEqual(parseLatestPrices({ prices: [] }).startEpoch, 0);
});

test('sorts ascending by startDate regardless of input order', () => {
  // descending input (newest first) — the table is indexed by start + i*900
  const json = {
    prices: [
      { price: 2.00, startDate: '2025-09-19T22:15:00.000Z', endDate: 'x' },
      { price: 1.00, startDate: '2025-09-19T22:00:00.000Z', endDate: 'x' }
    ]
  };
  const r = parseLatestPrices(json);
  // startEpoch must be the EARLIEST entry's start
  assert.strictEqual(r.startEpoch,
    Math.floor(Date.parse('2025-09-19T22:00:00.000Z') / 1000));
  // ascending: the 1.00 snt entry first, then 2.00
  assert.deepStrictEqual(r.prices, [100, 200]);
});
