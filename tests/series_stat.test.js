// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Series statistics (hi / lo / avg / sum over the next N hours of a series property) and the
// per-widget number format (decimals, dropped digits): plugins_parse.ts seriesStat / formatValue /
// resultFor.

const test = require('node:test');
const assert = require('node:assert');
const { seriesMetaOf, seriesStat, formatValue, resultFor, normalizeSelection, normalizeFmt, groupSelections } = require('../src/pkjs/plugins_parse');

const H = 3600;
const NOW = 1000000;
const series = (start, step, values, unit) => ({ series: { start, stepSec: step, numericValue: { values, unit } } });
const envOf = (prop, name) => ({ instances: [{ instanceId: 'a', properties: { [name || 'x']: prop } }] });
const stat = (fn, hours) => ({ fn, hours });

test('seriesStat: all four functions over a window of whole hourly steps', () => {
  const p = series(NOW, H, [1, 5, 2, 4, 9, 9], 'mm');
  assert.deepStrictEqual(seriesStat(p, stat('hi', 4), NOW), { value: 5, unit: 'hi mm/4 h' });
  assert.deepStrictEqual(seriesStat(p, stat('lo', 4), NOW), { value: 1, unit: 'lo mm/4 h' });
  assert.deepStrictEqual(seriesStat(p, stat('avg', 4), NOW), { value: 3, unit: 'avg mm/4 h' });
  assert.deepStrictEqual(seriesStat(p, stat('sum', 4), NOW), { value: 12, unit: 'sum mm/4 h' });
});

test('seriesStat: window edges: [now, now+N h); a point starting exactly at the end is out', () => {
  const p = series(NOW, H, [1, 2, 3, 4, 5], 'u');
  assert.strictEqual(seriesStat(p, stat('sum', 3), NOW).value, 6);               // points 0,1,2
  assert.strictEqual(seriesStat(p, stat('sum', 3), NOW + 1).value, 10, 'one second later the window reaches into step 3');
  assert.strictEqual(seriesStat(p, stat('sum', 1), NOW).value, 1);
  assert.strictEqual(seriesStat(p, stat('sum', 1), NOW + H - 1).value, 1 + 2, 'now+1h-1s: step 1 starts inside the window');
});

test('seriesStat: the step containing now counts whole (partial first step); earlier steps do not', () => {
  const p = series(NOW - 90 * 60, H, [10, 20, 30, 40], 'u');                    // steps start NOW-1.5h, -0.5h, +0.5h, +1.5h
  assert.strictEqual(seriesStat(p, stat('sum', 1), NOW).value, 20 + 30, 'step 1 holds now; step 2 starts within the hour');
  assert.strictEqual(seriesStat(p, stat('hi', 1), NOW).value, 30);
  assert.strictEqual(seriesStat(p, stat('lo', 3), NOW).value, 20, 'the step that ended 30 min before now is out');
  // now exactly on a step boundary: the earlier step has ended
  assert.strictEqual(seriesStat(series(NOW - H, H, [7, 8, 9], 'u'), stat('sum', 1), NOW).value, 8);
});

test('seriesStat: step alignment is by start + i*stepSec for any stepSec (15 min)', () => {
  const p = series(NOW, 900, [1, 2, 3, 4, 5, 6, 7, 8], 'c/kWh');
  assert.strictEqual(seriesStat(p, stat('sum', 1), NOW).value, 1 + 2 + 3 + 4);
  assert.strictEqual(seriesStat(p, stat('lo', 1), NOW + 1000).value, 2, 'step 1 (900..1800) holds now');
  assert.strictEqual(seriesStat(p, stat('hi', 1), NOW + 1000).value, 6, 'the window to NOW+4600 reaches step 5, which starts at NOW+4500');
});

test('seriesStat: null / non-finite points are skipped; nothing left -> null', () => {
  const p = series(NOW, H, [null, 4, NaN, 2], 'u');
  assert.deepStrictEqual(seriesStat(p, stat('avg', 4), NOW), { value: 3, unit: 'avg u/4 h' });
  assert.strictEqual(seriesStat(series(NOW, H, [null, null], 'u'), stat('hi', 12), NOW), null);
});

test('seriesStat: empty, expired, not-yet-started and malformed series -> null', () => {
  assert.strictEqual(seriesStat(series(NOW, H, [], 'u'), stat('hi', 12), NOW), null);
  assert.strictEqual(seriesStat(series(NOW - 10 * H, H, [1, 2, 3], 'u'), stat('hi', 12), NOW), null, 'all points are in the past');
  assert.strictEqual(seriesStat(series(NOW + 13 * H, H, [1, 2, 3], 'u'), stat('hi', 12), NOW), null, 'starts after the window');
  assert.strictEqual(seriesStat(undefined, stat('hi', 12), NOW), null);
  assert.strictEqual(seriesStat({ numericValue: { value: 3, unit: 'mm' } }, stat('hi', 12), NOW), null, 'a plain value is no series');
  assert.strictEqual(seriesStat({ series: { numericValue: { values: [1, 2], unit: 'u' } } }, stat('hi', 12), NOW), null, 'no start / stepSec');
  assert.strictEqual(seriesStat(series(NOW, 0, [1], 'u'), stat('hi', 12), NOW), null);
});

test('seriesStat unit: "fn unit/H h" as the 1.x rain widget, within 11 bytes; an existing fraction stays', () => {
  assert.strictEqual(seriesStat(series(NOW, H, [1], 'mm'), stat('hi', 12), NOW).unit, 'hi mm/12 h');
  assert.strictEqual(seriesStat(series(NOW, H, [1], ''), stat('hi', 3), NOW).unit, 'hi/3 h');
  assert.strictEqual(seriesStat(series(NOW, H, [1], '°C'), stat('avg', 24), NOW).unit, 'avg °C/24h', 'over 11 bytes: the space before h goes first');
  const long = seriesStat(series(NOW, H, [1], 'millimetres'), stat('hi', 48), NOW).unit;   // 11 + "/48h" would be 15
  assert.ok(Buffer.byteLength(long) <= 11, long);
  assert.ok(/^hi .*\/48h$/.test(long), 'the function and the window survive the cap: ' + long);
  assert.strictEqual(seriesStat(series(NOW, H, [1], 'c/kWh'), stat('hi', 12), NOW).unit, 'c/kWh');
});

test('resultFor: a statistic selection reads the instance\'s series; unit hi mm/12 h, value formatted like a number', () => {
  const sel = normalizeSelection({ plugin: 'u', category: 'weather', item: 'location', property: 'rain', shape: 's', stat: stat('sum', 3) });
  const env = envOf(series(NOW, H, [0.25, 0.5, 1.2345, 9], 'mm'), 'rain');
  assert.deepStrictEqual(resultFor(4, sel, env, NOW), { slot: 4, value: '1.98', unit: 'sum mm/3 h', raw: '1.985' });
  assert.deepStrictEqual(resultFor(4, sel, envOf(series(NOW, H, [], 'mm'), 'rain'), NOW), { slot: 4, value: '--', unit: '' });
  assert.deepStrictEqual(resultFor(4, sel, { instances: [] }, NOW), { slot: 4, value: '', unit: '' });   // no instance: empty
  assert.deepStrictEqual(resultFor(4, sel, envOf(series(NOW, H, [1], 'mm'), 'other'), NOW), { slot: 4, value: '', unit: '' });
});

test('resultFor: a statistic takes the number format; the first instance unless instanceId', () => {
  const sel = normalizeSelection({ category: 'weather', item: 'location', property: 'rain', shape: 's', stat: stat('hi', 12), fmt: { dp: 2 } });
  const env = { instances: [
    { instanceId: 'a', properties: { rain: series(NOW, H, [1.5], 'mm') } },
    { instanceId: 'b', properties: { rain: series(NOW, H, [9], 'mm') } }] };
  assert.strictEqual(resultFor(0, sel, env, NOW).value, '1.50');
  const b = normalizeSelection({ category: 'weather', item: 'location', instanceId: 'b', property: 'rain', shape: 's', stat: stat('hi', 12) });
  assert.strictEqual(resultFor(0, b, env, NOW).value, '9');
});

test('a statistic selection may carry an icon property; the group subscribes for it and requests icons', () => {
  const sel = normalizeSelection({ plugin: 'u', category: 'weather', item: 'location', property: 'rain', shape: 's', stat: stat('hi', 6), iconProperty: 'condition' });
  assert.strictEqual(sel.iconProperty, 'condition');
  const g = groupSelections([sel]);
  assert.deepStrictEqual(g[0].properties, ['rain', 'condition']);
  assert.strictEqual(g[0].icons, true);
});

test('normalizeSelection: statistic needs fn and 1..744 h (nth included); fmt only for numeric / statistic selections', () => {
  const base = { category: 'a', item: 'b', property: 'c' };
  assert.strictEqual(normalizeSelection(Object.assign({ shape: 's', stat: stat('median', 3) }, base)), null);
  assert.strictEqual(normalizeSelection(Object.assign({ shape: 's', stat: stat('hi', 745) }, base)), null);
  assert.deepStrictEqual(normalizeSelection(Object.assign({ shape: 's', stat: stat('hi', 744) }, base)).stat, { fn: 'hi', hours: 744 });
  assert.deepStrictEqual(normalizeSelection(Object.assign({ shape: 's', stat: stat('nth', 72) }, base)).stat, { fn: 'nth', hours: 72 });
  assert.deepStrictEqual(normalizeSelection(Object.assign({ fmt: { dp: 1, trim: 2 } }, base)).fmt, { dp: 1, trim: 2 });
  assert.strictEqual(normalizeSelection(Object.assign({ shape: 't', fmt: { dp: 1 } }, base)).fmt, undefined);
  assert.strictEqual(normalizeSelection(Object.assign({ shape: 'icon', fmt: { dp: 1 } }, base)).fmt, undefined);
  assert.strictEqual(normalizeSelection(Object.assign({ fmt: { dp: 9, trim: 0 } }, base)).fmt, undefined);
  assert.strictEqual(normalizeFmt(null), null);
});

/***** number format *****/

test('formatValue: auto = the ~3 significant digit format', () => {
  assert.strictEqual(formatValue(18.34), '18.3');
  assert.strictEqual(formatValue(104235.1234), '104235');
  assert.strictEqual(formatValue(1.0823, {}), '1.08');
  assert.strictEqual(formatValue(1.0823, null), '1.08');
  assert.strictEqual(formatValue(NaN), '--');
});

test('formatValue: dp keeps trailing zeros, rounds, and never shows -0', () => {
  assert.strictEqual(formatValue(1.0823, { dp: 4 }), '1.0823');
  assert.strictEqual(formatValue(1.16, { dp: 3 }), '1.160');
  assert.strictEqual(formatValue(104235.6, { dp: 0 }), '104236');
  assert.strictEqual(formatValue(2, { dp: 2 }), '2.00');
  assert.strictEqual(formatValue(-0.001, { dp: 1 }), '0.0');
  assert.strictEqual(formatValue(-0.4, { dp: 0 }), '0');
  assert.strictEqual(formatValue(-12.345, { dp: 2 }), '-12.35', 'sign kept');
});

test('formatValue: trim drops leading digit characters like the 1.x per-coin trim', () => {
  assert.strictEqual(formatValue(1.16, { dp: 3, trim: 1 }), '160');
  assert.strictEqual(formatValue(1.16, { dp: 3, trim: 2 }), '60');
  assert.strictEqual(formatValue(1.06, { dp: 3, trim: 1 }), '060', 'leading zeros are kept');
  assert.strictEqual(formatValue(1234.56, { dp: 2, trim: 2 }), '34.56');
  assert.strictEqual(formatValue(1.16, { dp: 3, trim: 3 }), '0', 'three digits of 1.160 dropped leaves 0');
  assert.strictEqual(formatValue(7, { dp: 0, trim: 1 }), '--', 'nothing left');
  assert.strictEqual(formatValue(104235.2, { trim: 3 }), '235', 'trim without dp works on the auto format');
});

test('formatValue: more than 11 bytes -> "--"', () => {
  assert.strictEqual(formatValue(123456789012, { dp: 0 }), '--');
  assert.strictEqual(formatValue(1234567890.12, { dp: 4 }), '--');
  assert.strictEqual(formatValue(12345678.1234, { dp: 2 }), '12345678.12');
});

test('resultFor: a numeric selection takes its format; raw plugin numbers become the widget\'s digits', () => {
  const env = envOf({ numericValue: { value: 1.16789, unit: 'EUR/USD' } }, 'rate');
  const mk = (fmt) => normalizeSelection({ category: 'finance', item: 'currency', property: 'rate', fmt });
  assert.strictEqual(resultFor(0, mk(undefined), env).value, '1.17');
  assert.strictEqual(resultFor(0, mk({ dp: 4 }), env).value, '1.1679');
  assert.strictEqual(resultFor(0, mk({ dp: 4, trim: 1 }), env).value, '1679');
  assert.strictEqual(resultFor(0, mk({ dp: 0, trim: 1 }), env).value, '--');
});

/***** hourly / daily windows, nth *****/

const DAY = 86400;

test('seriesStat: a free hourly window up to 31 days (744 h) of a 15-minute series', () => {
  const vals = []; for (let i = 0; i < 4 * 24 * 3; i++) { vals.push(1); }
  const p = series(NOW, 900, vals, 'c');
  assert.strictEqual(seriesStat(p, stat('sum', 50), NOW).value, 200, '50 h of quarter-hours');
  assert.strictEqual(seriesStat(p, stat('sum', 744), NOW).value, vals.length, 'longer than the series: all of it');
});

test('seriesStat: a daily series windows whole days from the current one; unit "/3 d"', () => {
  const day0 = NOW - (NOW % DAY);                    // midnight; NOW is later that day
  const p = series(day0, DAY, [1, 2, 4, 8, 16], 'mm');
  assert.deepStrictEqual(seriesStat(p, stat('sum', 24), NOW), { value: 1, unit: 'sum mm/1 d' }, '1 d = today only');
  assert.deepStrictEqual(seriesStat(p, stat('sum', 72), NOW), { value: 7, unit: 'sum mm/3 d' });
  assert.strictEqual(seriesStat(p, stat('hi', 72), NOW + DAY).value, 8, 'tomorrow: days 1..3');
  assert.strictEqual(seriesStat(p, stat('lo', 744), NOW).value, 1, 'longer than the series: all of it');
  assert.strictEqual(seriesStat(p, stat('avg', 48), NOW).value, 1.5);
  assert.strictEqual(seriesStat(p, stat('sum', 24), day0 + 5 * DAY), null, 'past the end of the series');
});

test('seriesStat nth: the single point covering now + (N-1) units; hourly and daily', () => {
  const day0 = NOW - (NOW % DAY);
  const d = series(day0, DAY, [10, 20, 30], 'C');
  assert.deepStrictEqual(seriesStat(d, stat('nth', 24), NOW), { value: 10, unit: 'C/#1 d' }, 'W=1: the current day');
  assert.deepStrictEqual(seriesStat(d, stat('nth', 48), NOW), { value: 20, unit: 'C/#2 d' }, 'W=2: tomorrow');
  assert.strictEqual(seriesStat(d, stat('nth', 72), NOW).value, 30);
  assert.strictEqual(seriesStat(d, stat('nth', 96), NOW), null, 'no such point: no value');
  const h = series(NOW - 1800, H, [1, 2, 3, 4], 'mm');                              // point 0 holds now
  assert.deepStrictEqual(seriesStat(h, stat('nth', 1), NOW), { value: 1, unit: 'mm/#1 h' });
  assert.strictEqual(seriesStat(h, stat('nth', 3), NOW).value, 3);
  assert.strictEqual(seriesStat(h, stat('nth', 5), NOW), null);
  assert.strictEqual(seriesStat(series(NOW + 3 * H, H, [1, 2], 'u'), stat('nth', 1), NOW), null, 'not started yet');
  assert.strictEqual(seriesStat(series(NOW - 1800, H, [null, 2], 'u'), stat('nth', 1), NOW), null, 'a null point: no value');
  assert.strictEqual(seriesStat(series(NOW - 1800, H, [1, 2], 'c/kWh'), stat('nth', 2), NOW).unit, 'c/kWh', 'a fraction unit stays');
});

test('seriesStat units stay within 11 bytes for long windows and units', () => {
  const p = series(NOW, H, [1, 2, 3, 4], 'millimetres');
  const u = seriesStat(p, stat('hi', 120), NOW).unit;
  assert.ok(Buffer.byteLength(u) <= 11, u);
  assert.ok(/\/120h$/.test(u), u);
  const v = seriesStat(series(NOW, DAY, [1, 2], 'millimetres'), stat('nth', 48), NOW).unit;
  assert.ok(Buffer.byteLength(v) <= 11 && /\/#2 ?d$/.test(v), v);
});

test('resultFor: an nth selection of a daily series formats the point', () => {
  const day0 = NOW - (NOW % DAY);
  const sel = normalizeSelection({ category: 'w', item: 'i', property: 'daily_high', shape: 's', stat: { fn: 'nth', hours: 48, unit: 'd' } });
  const env = envOf(series(day0, DAY, [5, 7.25], 'C'), 'daily_high');
  assert.deepStrictEqual(resultFor(0, sel, env, NOW), { slot: 0, value: '7.25', unit: 'C/#2 d', raw: '7.25' });
});

test('seriesMetaOf: the key and shape of a series selection; others / empty series give null', () => {
  const sel = normalizeSelection({ plugin: 'u', category: 'w', item: 'i', property: 'p', shape: 's', stat: { fn: 'hi', hours: 12 } });
  const env = envOf(series(NOW, DAY, [1, 2, 3], 'C'), 'p');
  assert.deepStrictEqual(seriesMetaOf(sel, env), { key: 'u|w|i|p', stepSec: DAY, count: 3 });
  assert.strictEqual(seriesMetaOf(normalizeSelection({ category: 'w', item: 'i', property: 'p' }), env), null);
  assert.strictEqual(seriesMetaOf(sel, envOf(series(NOW, DAY, [], 'C'), 'p')), null);
  assert.strictEqual(seriesMetaOf(sel, envOf({ numericValue: { value: 1 } }, 'p')), null);
});
