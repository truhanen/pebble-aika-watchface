// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

const test = require('node:test');
const assert = require('node:assert');
const { STATIC_WIDGETS, buildOptions, identModes } = require('../src/pkjs/widget_options');

test('STATIC_WIDGETS contains no crypto coin entries (those are dynamic)', () => {
  const ids = STATIC_WIDGETS.map((o) => o.id);
  [15, 16, 17].forEach((cid) => assert.strictEqual(ids.indexOf(cid), -1));
  assert.ok(ids.indexOf(0) !== -1, 'Empty present');
  assert.ok(ids.indexOf(2) !== -1, 'Battery present');
});

test('STATIC_WIDGETS includes the Deep Sleep widget (id 20)', () => {
  const opt = STATIC_WIDGETS.find((o) => o.id === 20);
  assert.ok(opt, 'Deep Sleep option present');
  assert.strictEqual(opt.label, 'SLEEP deep hours');
});

test('STATIC_WIDGETS includes the Distance widget (id 21)', () => {
  const opt = STATIC_WIDGETS.find((o) => o.id === 21);
  assert.ok(opt, 'Distance option present');
  assert.strictEqual(opt.label, 'HEALTH distance');
});

test('STATIC_WIDGETS offers exactly the contract ids (no 1, no retired 4, no legacy 15/16/17)', () => {
  const ids = STATIC_WIDGETS.map((o) => o.id).sort((a, b) => a - b);
  assert.deepStrictEqual(ids, [0, 2, 3, 5, 6, 9, 10, 11, 12, 14, 18, 19, 20, 21, 22, 24, 25,
    26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 38, 255]);
  assert.strictEqual(new Set(ids).size, ids.length, 'ids are unique');
});

test('STATIC_WIDGETS labels for the Phase 4 widgets', () => {
  const label = (id) => STATIC_WIDGETS.find((o) => o.id === id).label;
  assert.strictEqual(label(2), 'BATTERY percentage');
  assert.strictEqual(STATIC_WIDGETS.find((o) => o.id === 39), undefined, 'Battery % (39) was merged into 2');
  assert.deepStrictEqual([26, 27, 28, 29, 30, 31, 32, 33, 34].map(label), [
    'DATE d.m.', 'DATE dd.mm.', 'DATE dd.mm', 'DATE d.m.yyyy', 'DATE wkday dd',
    'DATE wkday d.m.', 'DATE wkday', 'DATE dd mon', 'DATE yyyy-mm-dd']);
  assert.strictEqual(label(35), 'TIME digital');
  assert.strictEqual(STATIC_WIDGETS.find((o) => o.id === 36), undefined, 'the battery icon (36) was merged into 2');
  assert.strictEqual(label(38), 'MISC bluetooth icon');
});

test('the built-in weather and rain widgets (7, 8, 13, 37, 40..44) are retired: not offered, no identifier modes', () => {
  [7, 8, 13, 37, 40, 41, 42, 43, 44].forEach((id) => {
    assert.strictEqual(STATIC_WIDGETS.find((o) => o.id === id), undefined, 'id ' + id);
    assert.deepStrictEqual(identModes(id), [], 'id ' + id);
  });
  assert.ok(!STATIC_WIDGETS.some((o) => /^WEATHER/.test(o.label)), 'weather entries come from the Weather plugin now');
});

test("the retired \"Today's Date\" widget (4) is not offered", () => {
  assert.strictEqual(STATIC_WIDGETS.find((o) => o.id === 4), undefined);
  assert.ok(!STATIC_WIDGETS.some((o) => /Today's Date/.test(o.label)));
});

test('FONT_OPTIONS has the 17 contract labels; FONT_DEFAULT is 31', () => {
  const { FONT_OPTIONS, FONT_DEFAULT } = require('../src/pkjs/widget_options');
  assert.strictEqual(FONT_DEFAULT, 31);
  assert.strictEqual(FONT_OPTIONS.length, 17);
  assert.strictEqual(FONT_OPTIONS[0], '3XS Gothic');
  assert.strictEqual(FONT_OPTIONS[5], 'M Gothic');
  assert.strictEqual(FONT_OPTIONS[7], 'XL Bitham');
  assert.strictEqual(FONT_OPTIONS[16], '5XL Leco bold');
});

test('STATIC_WIDGETS includes the Battery Days widget (id 22)', () => {
  const opt = STATIC_WIDGETS.find((o) => o.id === 22);
  assert.ok(opt, 'Battery Days option present');
  assert.strictEqual(opt.label, 'BATTERY days left');
});

test('buildOptions appends one RATE option per crypto row (NAME/QUOTE) and per currency row', () => {
  const opts = buildOptions([
    { wid: 15, coin: 'bitcoin', label: 'BTC' },
    { wid: 200, coin: 'dogecoin', label: '', vs: 'eur' },
    { wid: 201, coin: 'x', label: 'ETH/USD', vs: 'eur' },
  ], [
    { wid: 216, base: 'EUR', quote: 'USD', label: '' },
    { wid: 217, base: 'EUR', quote: 'SEK', label: 'Euro' },
  ]);
  const tail = opts.slice(STATIC_WIDGETS.length);
  assert.deepStrictEqual(tail, [
    { id: 15, label: 'RATE BTC' },
    { id: 200, label: 'RATE DOGECOIN/EUR' },
    { id: 201, label: 'RATE ETH/USD' },
    { id: 216, label: 'RATE EUR/USD' },
    { id: 217, label: 'RATE Euro' },
  ]);
});

test('buildOptions tolerates an empty / non-array row list', () => {
  assert.deepStrictEqual(buildOptions([]), STATIC_WIDGETS);
  assert.deepStrictEqual(buildOptions(null), STATIC_WIDGETS);
});

const { ROTATING_ID, memberOptions } = require('../src/pkjs/widget_options');

test('buildOptions includes the Rotating pseudo-widget', () => {
  const ids = buildOptions([]).map((o) => o.id);
  assert.ok(ids.indexOf(255) !== -1);
});

test('memberOptions excludes Empty and Rotating', () => {
  const ids = memberOptions([]).map((o) => o.id);
  assert.ok(ids.indexOf(0) === -1);
  assert.ok(ids.indexOf(255) === -1);
  assert.ok(ids.indexOf(2) !== -1);   // Battery still present
});

test('memberOptions includes crypto coins', () => {
  const ids = memberOptions([{ wid: 200, coin: 'btc', label: 'BTC' }]).map((o) => o.id);
  assert.ok(ids.indexOf(200) !== -1);
  assert.ok(ids.indexOf(255) === -1);
});
