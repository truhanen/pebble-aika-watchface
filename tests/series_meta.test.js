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
  assert.strictEqual(dlg.windowMax(it, 'daily_high'), 14);
  assert.strictEqual(dlg.windowUnit(it, 'hourly'), 'h');
  assert.strictEqual(dlg.windowMax(it, 'hourly'), 48);
  bakeSeriesMeta(cat, null);   // nothing recorded: no change, no throw
});

test('windowMax: at least 48 h / 14 d, at most 31 days / 744 h; sub-hour series count in their own steps (decimal hours); unknown = 14 d / 48 h', () => {
  const it = { sm: { a: [86400, 90], b: [900, 4 * 24 * 40], c: [900, 2], d: [86400, 2] } };
  assert.strictEqual(dlg.windowMax(it, 'a'), 31);
  assert.strictEqual(dlg.windowMax(it, 'b'), 744);
  assert.strictEqual(dlg.windowMax(it, 'c'), 48, 'what was offered last is no limit');
  assert.strictEqual(dlg.windowMax(it, 'd'), 14);
  assert.strictEqual(dlg.windowMax(it, 'daily_x'), 14);
  assert.strictEqual(dlg.windowMax(it, 'x'), 48);
  assert.strictEqual(dlg.windowMax(null, 'x'), 48);
});

test('recordSeriesMeta: the past points are the third element (only when above 0); a changed past is a write', () => {
  const a = recordSeriesMeta(null, 'k', 3600, 48, 30);
  assert.deepStrictEqual(JSON.parse(a), { k: [3600, 48, 30] });
  assert.strictEqual(recordSeriesMeta(a, 'k', 3600, 48, 30), null);
  assert.deepStrictEqual(JSON.parse(recordSeriesMeta(a, 'k', 3600, 48, 31)), { k: [3600, 48, 31] });
  assert.deepStrictEqual(JSON.parse(recordSeriesMeta(a, 'k', 3600, 48, 0)), { k: [3600, 48] });
  assert.strictEqual(recordSeriesMeta(JSON.stringify({ k: [3600, 48] }), 'k', 3600, 48), null, 'an old two-element record equals past 0');
});

test('seriesPastPoints: whole points before the current step, rounded down to whole hours, never the whole series', () => {
  const { seriesPastPoints } = require('../src/pkjs/plugin_series_meta');
  const mid = 1700000000 - (1700000000 % 86400);
  assert.strictEqual(seriesPastPoints(mid, 3600, 48, mid + 30.5 * 3600), 30);
  assert.strictEqual(seriesPastPoints(mid, 900, 192, mid + 30.5 * 3600 + 600), 120, 'quarter-hours: whole hours of them');
  assert.strictEqual(seriesPastPoints(mid, 900, 192, mid + 30 * 3600 + 3000), 120);
  assert.strictEqual(seriesPastPoints(mid + 3600, 3600, 10, mid), 0, 'starts in the future');
  assert.strictEqual(seriesPastPoints(mid, 3600, 10, mid + 99 * 3600), 9, 'at most count - 1');
  assert.strictEqual(seriesPastPoints(mid, 86400, 10, mid + 3 * 86400 + 5), 3);
});

test('bake + Window max: the Window counts the future points only (count - past); the past is kept in sm', () => {
  const cat = buildCatalogue([{ uuid: 'u1', name: 'W', sources: [{ category: 'weather', items: ['location'],
    properties: { hourly: ['series.numericValue'], daily: ['series.numericValue'] } }] }]);
  let j = recordSeriesMeta(null, 'u1|weather|location|hourly', 3600, 90, 30);
  j = recordSeriesMeta(j, 'u1|weather|location|daily', 86400, 10);
  bakeSeriesMeta(cat, j);
  const it = cat.c[0].p[0].i[0];
  assert.deepStrictEqual(it.sm, { hourly: [3600, 90, 30], daily: [86400, 10] });
  assert.strictEqual(dlg.windowSteps(it, 'hourly'), 60);
  assert.strictEqual(dlg.windowMax(it, 'hourly'), 60);
  assert.strictEqual(dlg.seriesPast(it, 'hourly'), 30);
  assert.strictEqual(dlg.seriesPast(it, 'daily'), 0);
  assert.strictEqual(dlg.windowMax(it, 'daily'), 14);
  assert.strictEqual(dlg.windowMax({ sm: { x: [3600, 60, 99] } }, 'x'), 60, 'a past not below the count is ignored');
});

test('windowMax: a day-ahead price series offers 48 h before tomorrow is published too (11 h ahead then, 35 h after)', () => {
  assert.strictEqual(dlg.windowMax({ sm: { p: [3600, 35, 24] } }, 'p'), 48);
  assert.strictEqual(dlg.windowMax({ sm: { p: [3600, 59, 24] } }, 'p'), 48);
  assert.strictEqual(dlg.windowPosition({ sm: { p: [3600, 35, 24] } }, 'p', 35), 35, 'a stored 35 h window is shown as it is');
});

test('"no time axis" is recorded as [0, count], baked for its own plugin only, replaced by a timed reading and the other way round', () => {
  const key = 'u1|weather|location|hourly';
  const bare = recordSeriesMeta(null, key, 0, 12);
  assert.deepStrictEqual(JSON.parse(bare), { [key]: [0, 12] });
  assert.strictEqual(recordSeriesMeta(bare, key, 0, 12), null);
  const timed = recordSeriesMeta(bare, key, 3600, 48);
  assert.deepStrictEqual(JSON.parse(timed), { [key]: [3600, 48] });
  assert.deepStrictEqual(JSON.parse(recordSeriesMeta(timed, key, 0, 12)), { [key]: [0, 12] });
  const cat = () => ({ c: [{ c: 'weather', p: [{ u: 'u1', n: 'W', i: [{ i: 'location', s: [['hourly', 's']] }] }] }] });
  const own = cat();
  bakeSeriesMeta(own, bare);
  assert.deepStrictEqual(own.c[0].p[0].i[0].sm, { hourly: [0, 12] });
  assert.strictEqual(dlg.seriesMeta(own.c[0].p[0].i[0], 'hourly'), null, 'no window rows from a marker');
  assert.strictEqual(dlg.windowStepHours(own.c[0].p[0].i[0], 'hourly'), 1, 'and no step of 0');
  assert.ok(dlg.noTimeAxis(own.c[0].p[0].i[0], 'hourly'));
  const other = cat();
  bakeSeriesMeta(other, recordSeriesMeta(null, '|weather|location|hourly', 0, 12));
  assert.strictEqual(other.c[0].p[0].i[0].sm, undefined, 'a plugin-less recording does not rule out another plugin\'s series');
  const empty = cat();
  bakeSeriesMeta(empty, recordSeriesMeta(bare, key, 3600, 0));
  assert.strictEqual(empty.c[0].p[0].i[0].sm, undefined, 'a timed but empty reading clears the marker');
});
