// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// The vectors of the old host C test (tests/test_electricity_calc.c, deleted with the
// watch-side electricity code in 2.0), run against the TypeScript port.
const test = require('node:test');
const assert = require('node:assert');
const E = require('../src/pkjs/electricity_calc');

test('formatPrice: 0.01 snt -> x.x', () => {
  assert.strictEqual(E.formatPrice(523, '.'), '5.2');
  assert.strictEqual(E.formatPrice(525, '.'), '5.3');
  assert.strictEqual(E.formatPrice(-30, '.'), '-0.3');
  assert.strictEqual(E.formatPrice(8000, '.'), '80.0');
  assert.strictEqual(E.formatPrice(0, ','), '0,0');
});

test('currentIndex', () => {
  assert.strictEqual(E.currentIndex(1000, 4, 1000), 0);
  assert.strictEqual(E.currentIndex(1000, 4, 2850), 2);
  assert.strictEqual(E.currentIndex(1000, 4, 4599), 3);
  assert.strictEqual(E.currentIndex(1000, 4, 999), -1);
  assert.strictEqual(E.currentIndex(1000, 4, 4600), -1);
  assert.strictEqual(E.currentIndex(1000, 0, 1000), -1);
});

test('todayAverage', () => {
  const prices = [100, 200, 300, 400];
  assert.strictEqual(E.todayAverage(prices, 0, 0, 1800), 150);
  assert.strictEqual(E.todayAverage(prices, 0, 1800, 100000), 350);
  assert.strictEqual(E.todayAverage(prices, 0, 100000, 200000), null);
  assert.strictEqual(E.todayAverage([-100, -300], 0, 0, 1800), -200);
});

test('hourInQuiet', () => {
  assert.ok(E.hourInQuiet(23, 23, 7));
  assert.ok(E.hourInQuiet(2, 23, 7));
  assert.ok(!E.hourInQuiet(7, 23, 7));
  assert.ok(!E.hourInQuiet(12, 23, 7));
  assert.ok(E.hourInQuiet(13, 12, 18));
  assert.ok(!E.hourInQuiet(18, 12, 18));
  assert.ok(!E.hourInQuiet(3, 8, 8));
});

test('cheapBar', () => {
  assert.strictEqual(E.cheapBar(1000, 70, 200, 800), 700);
  assert.strictEqual(E.cheapBar(200, 70, 200, 800), 200);
  assert.strictEqual(E.cheapBar(3000, 70, 200, 800), 800);
  assert.strictEqual(E.cheapBar(0, 70, 200, 800), 200);
});

test('eligibleMean', () => {
  const em = [100, 200, 300, 400, 500, 600];
  assert.strictEqual(E.eligibleMean(em, [true, true, true, true, true, true], 0), 350);
  assert.strictEqual(E.eligibleMean(em, [true, true, true, true, true, true], 4), 550);
  assert.strictEqual(E.eligibleMean(em, [false, false, true, true, false, false], 0), 350);
  assert.strictEqual(E.eligibleMean(em, [false, false, false, false, false, false], 0), null);
});

test('findNextCheap', () => {
  const e8 = [true, true, true, true, true, true, true, true];
  let w = E.findNextCheap([100, 100, 100, 900, 200, 200, 200, 200], e8, 0, 500, 4);
  assert.deepStrictEqual([w.found, w.startIdx, w.len, w.avgCenti], [true, 4, 4, 200]);
  const e9 = [true, true, true, true, true, true, true, true, true];
  w = E.findNextCheap([300, 300, 300, 300, 900, 100, 100, 100, 100], e9, 0, 500, 4);
  assert.deepStrictEqual([w.found, w.startIdx, w.len, w.avgCenti], [true, 0, 4, 300]);
  const p3 = [100, 100, 100, 100, 100, 100, 100, 100];
  w = E.findNextCheap(p3, [true, true, false, true, true, true, true, true], 0, 500, 4);
  assert.deepStrictEqual([w.found, w.startIdx, w.len], [true, 3, 5]);
  assert.ok(!E.findNextCheap([900, 900, 900, 900, 900, 900, 900, 900], e8, 0, 500, 4).found);
  assert.ok(!E.findNextCheap(p3, e8, 5, 500, 4).found);
});

test('findCheapest', () => {
  const ce = [true, true, true, true, true, true, true, true];
  let c = E.findCheapest([500, 500, 100, 100, 100, 100, 500, 500], ce, 0, 4);
  assert.deepStrictEqual([c.found, c.startIdx, c.len, c.avgCenti], [true, 2, 4, 100]);
  c = E.findCheapest([100, 100, 100, 100, 100, 100, 100, 100], ce, 0, 4);
  assert.ok(c.found && c.startIdx === 0);
  c = E.findCheapest([10, 10, 10, 900, 900, 900, 900, 900], [true, true, false, true, true, true, true, true], 0, 4);
  assert.ok(c.found && c.startIdx === 3 && c.avgCenti === 900);
  assert.ok(!E.findCheapest([10, 10, 10], [true, true, true], 0, 4).found);
});

test('findNextCheapOrCheapest', () => {
  const fe9 = [true, true, true, true, true, true, true, true, true];
  let f = E.findNextCheapOrCheapest([300, 300, 300, 300, 900, 100, 100, 100, 100], fe9, 0, 500, 4);
  assert.ok(f.found && f.startIdx === 0 && f.avgCenti === 300);
  const fe8 = [true, true, true, true, true, true, true, true];
  f = E.findNextCheapOrCheapest([900, 900, 900, 900, 800, 800, 800, 800], fe8, 0, 500, 4);
  assert.deepStrictEqual([f.found, f.startIdx, f.len, f.avgCenti], [true, 4, 4, 800]);
  assert.ok(!E.findNextCheapOrCheapest([10, 10, 10], [true, true, true], 0, 500, 4).found);
});

test('snapshot: now price, windows and their start epochs', () => {
  // 8 quarters of a table starting at 2026-06-01 12:00 UTC; quiet hours disabled (start == end)
  const start = Date.UTC(2026, 5, 1, 12, 0, 0) / 1000;
  const prices = [500, 500, 100, 100, 100, 100, 500, 500];
  const p = { quietStart: 0, quietEnd: 0, factorPct: 70, floorCenti: 200, ceilingCenti: 800 };
  const s = E.snapshot(prices, start, start + 900 + 5, p);
  assert.strictEqual(s.nowIdx, 1);
  assert.strictEqual(s.nowCenti, 500);
  assert.strictEqual(s.cheapest.startIdx, 2);
  assert.strictEqual(s.cheapestStartEpoch, start + 2 * 900);
  assert.strictEqual(s.next.startIdx, 2);          // bar = clamp(mean 300*0.7=210) -> 210: the 100 run
  assert.strictEqual(E.snapshot(prices, start, start + 8 * 900, p), null);
});
