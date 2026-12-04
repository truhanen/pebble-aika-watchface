// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The recorded shape of received series (plugin_series_meta.ts): recording, and baking into the catalogue
// as `sm` per item (read by the dialog's Window row, tests/config_widget_dialog.test.js).

const test = require('node:test');
const assert = require('node:assert');
const { recordSeriesMeta, bakeSeriesMeta } = require('../src/pkjs/plugin_series_meta');
const { buildCatalogue } = require('../src/pkjs/plugins_catalog');
const dlg = require('../src/pkjs/config_widget_dialog');

test('recordSeriesMeta: stores [stepSec, count] per key; an unchanged shape needs no write; bad JSON starts afresh', () => {
  const a = recordSeriesMeta(null, 'u|c|i|p', 86400, 10);
  assert.deepStrictEqual(JSON.parse(a), { 'u|c|i|p': [86400, 10] });
  assert.strictEqual(recordSeriesMeta(a, 'u|c|i|p', 86400, 10), null);
  const b = recordSeriesMeta(a, 'u|c|i|p', 86400, 11);
  assert.deepStrictEqual(JSON.parse(b), { 'u|c|i|p': [86400, 11] });
  assert.deepStrictEqual(JSON.parse(recordSeriesMeta('garbage', 'k', 3600, 5)), { k: [3600, 5] });
});

test('recordSeriesMeta keeps at most 64 entries, the newest', () => {
  let j = null;
  for (let i = 0; i < 70; i++) { j = recordSeriesMeta(j, 'k' + i, 3600, 5); }
  const o = JSON.parse(j);
  assert.strictEqual(Object.keys(o).length, 64);
  assert.ok(o.k69 && !o.k0);
});

test('bakeSeriesMeta: item.sm for the recorded series properties of that plugin (a plugin-less recording serves any)', () => {
  const cat = buildCatalogue([{ uuid: 'u1', name: 'W', sources: [{ category: 'weather', items: ['location', 'other'],
    properties: { daily_high: ['series.numericValue'], temperature: ['numericValue'], hourly: ['series.numericValue'] } }] }]);
  let j = recordSeriesMeta(null, 'u1|weather|location|daily_high', 86400, 10);
  j = recordSeriesMeta(j, '|weather|location|hourly', 3600, 48);
  j = recordSeriesMeta(j, 'u1|weather|location|temperature', 3600, 48);   // not a series property of the catalogue: ignored
  bakeSeriesMeta(cat, j);
  const it = cat.c[0].p[0].i[0];
  assert.deepStrictEqual(it.sm, { daily_high: [86400, 10], hourly: [3600, 48] });
  assert.strictEqual(cat.c[0].p[0].i[1].sm, undefined, 'another item has none');
  assert.deepStrictEqual(dlg.seriesMeta(it, 'daily_high'), [86400, 10]);
  assert.strictEqual(dlg.windowUnit(it, 'daily_high'), 'd');
  assert.strictEqual(dlg.windowMax(it, 'daily_high'), 10);
  assert.strictEqual(dlg.windowUnit(it, 'hourly'), 'h');
  assert.strictEqual(dlg.windowMax(it, 'hourly'), 48);
  bakeSeriesMeta(cat, null);   // nothing recorded: no change, no throw
});

test('windowMax: capped at 31 days / 744 h; sub-hour series count in their own steps (decimal hours); unknown = 14 d / 48 h', () => {
  const it = { sm: { a: [86400, 90], b: [900, 4 * 24 * 40], c: [900, 2], d: [86400, 2] } };
  assert.strictEqual(dlg.windowMax(it, 'a'), 31);
  assert.strictEqual(dlg.windowMax(it, 'b'), 744);
  assert.strictEqual(dlg.windowMax(it, 'c'), 0.5, 'half an hour of data: 2 steps of 0.25 h');
  assert.strictEqual(dlg.windowMax(it, 'd'), 2);
  assert.strictEqual(dlg.windowMax(it, 'daily_x'), 14);
  assert.strictEqual(dlg.windowMax(it, 'x'), 48);
  assert.strictEqual(dlg.windowMax(null, 'x'), 48);
});
