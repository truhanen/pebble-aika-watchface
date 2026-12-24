// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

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
  assert.deepStrictEqual(seriesStat(p, stat('hi', 4), NOW), { value: 5, unit: 'mm\x1ehi/4h' });
  assert.deepStrictEqual(seriesStat(p, stat('lo', 4), NOW), { value: 1, unit: 'mm\x1elo/4h' });
  assert.deepStrictEqual(seriesStat(p, stat('avg', 4), NOW), { value: 3, unit: 'mm\x1eavg/4h' });
  assert.deepStrictEqual(seriesStat(p, stat('sum', 4), NOW), { value: 12, unit: 'mm\x1esum/4h' });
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
  assert.deepStrictEqual(seriesStat(p, stat('avg', 4), NOW), { value: 3, unit: 'u\x1eavg/4h' });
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

test('seriesStat unit: "<base> <fn>/<window>" (tokens joined by the 0x1e separator), within 11 bytes; a fraction base stays whole', () => {
  assert.strictEqual(seriesStat(series(NOW, H, [1], 'mm'), stat('hi', 12), NOW).unit, 'mm\x1ehi/12h');
  assert.strictEqual(seriesStat(series(NOW, H, [1], ''), stat('hi', 3), NOW).unit, 'hi/3h');
  assert.strictEqual(seriesStat(series(NOW, H, [1], '°C'), stat('avg', 24), NOW).unit, '°C\x1eavg/24h', 'exactly 11 bytes: the separator counts one');
  const long = seriesStat(series(NOW, H, [1], 'millimetres'), stat('hi', 48), NOW).unit;   // 11 + "/48h" would be 15
  assert.ok(Buffer.byteLength(long) <= 11, long);
  assert.strictEqual(long, 'hi/48h', 'a base that does not fit whole is left out');
  assert.strictEqual(seriesStat(series(NOW, H, [1], 'c/kWh'), stat('nth', 1), NOW).unit, 'c/kWh\x1e1h');
});

test('resultFor: a statistic selection reads the instance\'s series; unit mm hi/12h, value formatted like a number', () => {
  const sel = normalizeSelection({ plugin: 'u', category: 'weather', item: 'location', property: 'rain', shape: 's', stat: stat('sum', 3) });
  const env = envOf(series(NOW, H, [0.25, 0.5, 1.2345, 9], 'mm'), 'rain');
  assert.deepStrictEqual(resultFor(4, sel, env, NOW), { slot: 4, value: '1.98', unit: 'mm\x1esum/3h', raw: '1.985' });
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
  assert.deepStrictEqual(seriesStat(p, stat('sum', 24), NOW), { value: 1, unit: 'mm\x1esum/1d' }, '1 d = today only');
  assert.deepStrictEqual(seriesStat(p, stat('sum', 72), NOW), { value: 7, unit: 'mm\x1esum/3d' });
  assert.strictEqual(seriesStat(p, stat('hi', 72), NOW + DAY).value, 8, 'tomorrow: days 1..3');
  assert.strictEqual(seriesStat(p, stat('lo', 744), NOW).value, 1, 'longer than the series: all of it');
  assert.strictEqual(seriesStat(p, stat('avg', 48), NOW).value, 1.5);
  assert.strictEqual(seriesStat(p, stat('sum', 24), day0 + 5 * DAY), null, 'past the end of the series');
});

test('seriesStat nth: the single point covering now + (N-1) units; hourly and daily', () => {
  const day0 = NOW - (NOW % DAY);
  const d = series(day0, DAY, [10, 20, 30], 'C');
  assert.deepStrictEqual(seriesStat(d, stat('nth', 24), NOW), { value: 10, unit: 'C\x1e1d' }, 'W=1: the current day');
  assert.deepStrictEqual(seriesStat(d, stat('nth', 48), NOW), { value: 20, unit: 'C\x1e2d' }, 'W=2: tomorrow');
  assert.strictEqual(seriesStat(d, stat('nth', 72), NOW).value, 30);
  assert.strictEqual(seriesStat(d, stat('nth', 96), NOW), null, 'no such point: no value');
  const h = series(NOW - 1800, H, [1, 2, 3, 4], 'mm');                              // point 0 holds now
  assert.deepStrictEqual(seriesStat(h, stat('nth', 1), NOW), { value: 1, unit: 'mm\x1e1h' });
  assert.strictEqual(seriesStat(h, stat('nth', 3), NOW).value, 3);
  assert.strictEqual(seriesStat(h, stat('nth', 5), NOW), null);
  assert.strictEqual(seriesStat(series(NOW + 3 * H, H, [1, 2], 'u'), stat('nth', 1), NOW), null, 'not started yet');
  assert.strictEqual(seriesStat(series(NOW - 1800, H, [null, 2], 'u'), stat('nth', 1), NOW), null, 'a null point: no value');
  assert.strictEqual(seriesStat(series(NOW - 1800, H, [1, 2], 'c/kWh'), stat('nth', 2), NOW).unit, 'c/kWh\x1e2h', 'a fraction base stays a token of its own');
});

test('seriesStat units stay within 11 bytes for long windows and units', () => {
  const p = series(NOW, H, [1, 2, 3, 4], 'millimetres');
  const u = seriesStat(p, stat('hi', 120), NOW).unit;
  assert.ok(Buffer.byteLength(u) <= 11, u);
  assert.ok(/\/120h$/.test(u), u);
  const v = seriesStat(series(NOW, DAY, [1, 2], 'millimetres'), stat('nth', 48), NOW).unit;
  assert.strictEqual(v, '2d', v);
});

test('resultFor: an nth selection of a daily series formats the point', () => {
  const day0 = NOW - (NOW % DAY);
  const sel = normalizeSelection({ category: 'w', item: 'i', property: 'daily_high', shape: 's', stat: { fn: 'nth', hours: 48, unit: 'd' } });
  const env = envOf(series(day0, DAY, [5, 7.25], 'C'), 'daily_high');
  assert.deepStrictEqual(resultFor(0, sel, env, NOW), { slot: 0, value: '7.25', unit: 'C\x1e2d', raw: '7.25' });
});

test('seriesMetaOf: the key and shape of a series selection; others / empty series give null', () => {
  const sel = normalizeSelection({ plugin: 'u', category: 'w', item: 'i', property: 'p', shape: 's', stat: { fn: 'hi', hours: 12 } });
  const env = envOf(series(NOW, DAY, [1, 2, 3], 'C'), 'p');
  assert.deepStrictEqual(seriesMetaOf(sel, env, NOW), { key: 'u|w|i|p', stepSec: DAY, count: 3, past: 0 });
  const past = seriesMetaOf(sel, envOf(series(NOW - 30 * H - 600, H, new Array(48).fill(1), 'C'), 'p'), NOW);
  assert.strictEqual(past.past, 30, 'whole points before the current step: the series starts 30 h 10 min back');
  assert.strictEqual(seriesMetaOf(normalizeSelection({ category: 'w', item: 'i', property: 'p' }), env), null);
  assert.deepStrictEqual(seriesMetaOf(sel, envOf(series(NOW, DAY, [], 'C'), 'p'), NOW), { key: 'u|w|i|p', stepSec: DAY, count: 0, past: 0 }, 'empty, but timed');
  assert.deepStrictEqual(seriesMetaOf(sel, envOf({ series: { numericValue: { values: [1, 2] } } }, 'p'), NOW), { key: 'u|w|i|p', stepSec: 0, count: 2, past: 0 }, 'no time axis');
  assert.strictEqual(seriesMetaOf(sel, envOf({ numericValue: { value: 1 } }, 'p')), null);
});

/***** the standard statistic unit, fractional windows *****/
const { statUnit, cleanStatHours, windowNumber, UNIT_SEP } = require('../src/pkjs/plugins_parse');
const U = UNIT_SEP;

test('statUnit: every statistic reads "<base> <fn>/<window>", nth "<base> <window>", no base: the statistic part', () => {
  assert.strictEqual(U, '\x1e');
  assert.strictEqual(statUnit('mm/h', 'hi', '12h'), 'mm/h' + U + 'hi/12h');
  assert.strictEqual(statUnit('m/s', 'hi', '24h'), 'm/s' + U + 'hi/24h');
  assert.strictEqual(statUnit('mm', 'hi', '12h'), 'mm' + U + 'hi/12h');
  assert.strictEqual(statUnit('°C', 'avg', '3d'), '°C' + U + 'avg/3d');
  assert.strictEqual(statUnit('mm/h', 'nth', '12h'), 'mm/h' + U + '12h');
  assert.strictEqual(statUnit('', 'hi', '12h'), 'hi/12h');
  assert.strictEqual(statUnit('', 'nth', '12h'), '12h');
});

test('statUnit: 11 bytes at most (the separator counts); the statistic part stays whole, a base that does not fit whole is left out', () => {
  assert.strictEqual(statUnit('c/kWh', 'hi', '12h'), 'hi/12h', '5 + 1 + 6 is 12: the base goes, never cut');
  assert.strictEqual(statUnit('c/kW', 'hi', '12h'), 'c/kW' + U + 'hi/12h', 'exactly 11 fits');
  assert.strictEqual(statUnit('mm/h', 'sum', '12h'), 'sum/12h');
  assert.strictEqual(statUnit('mm/h', 'sum', '2.5555h'), 'sum/2.5555h');
  assert.strictEqual(statUnit('mm', 'avg', '2.25h'), 'avg/2.25h', 'not "m": a cut base could read as another unit');
  assert.strictEqual(statUnit('millimetres', 'nth', '3d'), '3d');
  for (const base of ['', 'mm', 'mm/h', 'c/kWh', '°C', 'millimetres', 'km/h/s']) {
    for (const fn of ['hi', 'lo', 'avg', 'sum', 'nth']) {
      for (const w of ['1h', '12h', '744h', '31d', '2.25h', '.33h']) {
        assert.ok(Buffer.byteLength(statUnit(base, fn, w)) <= 11, base + fn + w);
      }
    }
  }
});

test('a plugin unit cannot forge the token separator', () => {
  const p = series(NOW, H, [1], 'a\x1eb/c');
  assert.strictEqual(seriesStat(p, stat('hi', 3), NOW).unit, 'ab/c' + U + 'hi/3h');
});

test('cleanStatHours / normalizeSelection: fractional hours (4 decimals), integer hours unchanged, junk refused', () => {
  assert.strictEqual(cleanStatHours(12), 12);
  assert.strictEqual(cleanStatHours('12'), 12);
  assert.strictEqual(cleanStatHours(2.25), 2.25);
  assert.strictEqual(cleanStatHours('0.25'), 0.25);
  assert.strictEqual(cleanStatHours(1.66666666), 1.6667);
  assert.strictEqual(cleanStatHours(0), null);
  assert.strictEqual(cleanStatHours(0.001), null);
  assert.strictEqual(cleanStatHours(745), null);
  assert.strictEqual(cleanStatHours('abc'), null);
  assert.strictEqual(cleanStatHours(NaN), null);
  const sel = normalizeSelection({ category: 'w', item: 'i', property: 'p', shape: 's', stat: { fn: 'hi', hours: '2.25' } });
  assert.deepStrictEqual(sel.stat, { fn: 'hi', hours: 2.25 });
  assert.strictEqual(normalizeSelection({ category: 'w', item: 'i', property: 'p', shape: 's', stat: { fn: 'hi', hours: 0 } }), null);
  assert.strictEqual(windowNumber(2.25), '2.25');
  assert.strictEqual(windowNumber(1 / 3), '0.33');
  assert.strictEqual(windowNumber(12), '12');
});

test('seriesStat: a sub-hour series takes fractional windows counted in steps; the unit shows them', () => {
  const p = series(NOW, 900, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'mm');
  assert.deepStrictEqual(seriesStat(p, stat('sum', 0.25), NOW), { value: 1, unit: 'mm' + U + 'sum/.25h' }, 'one 15 min step');
  assert.deepStrictEqual(seriesStat(p, stat('sum', 2.25), NOW), { value: 45, unit: 'sum/2.25h' }, 'nine steps: 1..9; mm does not fit whole');
  assert.strictEqual(seriesStat(p, stat('hi', 0.5), NOW).value, 2);
  assert.deepStrictEqual(seriesStat(p, stat('nth', 0.25), NOW), { value: 1, unit: 'mm' + U + '.25h' }, 'W=1: the current step');
  assert.deepStrictEqual(seriesStat(p, stat('nth', 2.25), NOW), { value: 9, unit: 'mm' + U + '2.25h' }, 'the 9th step');
  assert.strictEqual(seriesStat(p, stat('nth', 1), NOW).value, 4, 'integer hours on a quarter-hour series: the 4th step');
  assert.strictEqual(seriesStat(p, stat('nth', 3.25), NOW), null, 'no 13th step');
  assert.strictEqual(seriesStat(series(NOW, H, [1], 'u'), stat('hi', 2), NOW).unit, 'u' + U + 'hi/2h');
});

// ---- the window start in the past (stat.back) ----
const DAYS = 86400;
const hourly = () => series(NOW - 30 * H, H, Array.from({ length: 60 }, (_, i) => i), 'mm');   // point i = i; point 30 starts at NOW

test('seriesStat back: the window is [now - back, now - back + hours); both edge steps count whole', () => {
  const p = hourly();
  assert.strictEqual(seriesStat(p, { fn: 'sum', hours: 3, back: 3 }, NOW).value, 27 + 28 + 29, 'past only: ends at now, point 30 starts there');
  assert.strictEqual(seriesStat(p, { fn: 'hi', hours: 3, back: 3 }, NOW + 1).value, 30, 'a second later the window reaches into step 30');
  assert.strictEqual(seriesStat(p, { fn: 'hi', hours: 3, back: 3 }, NOW - 1800).value, 29, 'now inside a step: the step holding now - back counts whole');
  assert.strictEqual(seriesStat(p, { fn: 'lo', hours: 3, back: 3 }, NOW - 1800).value, 26);
  assert.strictEqual(seriesStat(p, { fn: 'sum', hours: 12, back: 6 }, NOW).value, 24 + 25 + 26 + 27 + 28 + 29 + 30 + 31 + 32 + 33 + 34 + 35, 'centred');
  assert.strictEqual(seriesStat(p, { fn: 'sum', hours: 1, back: 0 }, NOW).value, 30, 'back 0 = the old window');
  assert.deepStrictEqual(seriesStat(p, { fn: 'hi', hours: 2 }, NOW), seriesStat(p, { fn: 'hi', hours: 2, back: 0 }, NOW), 'old form unchanged');
});

test('seriesStat back: points before the series start are missing (a shorter window); none left = null', () => {
  const p = series(NOW - 2 * H, H, [1, 2, 3, 4], 'u');
  assert.strictEqual(seriesStat(p, { fn: 'sum', hours: 10, back: 10 }, NOW).value, 1 + 2, 'only the points up to now - back + hours that exist');
  assert.strictEqual(seriesStat(p, { fn: 'sum', hours: 2, back: 20 }, NOW), null);
});

test('seriesStat back: nth reads the point at now - back + (hours - 1 step); a past point is back = k steps, hours = 1 step', () => {
  const p = hourly();
  assert.strictEqual(seriesStat(p, { fn: 'nth', hours: 1, back: 2 }, NOW).value, 28);
  assert.strictEqual(seriesStat(p, { fn: 'nth', hours: 1, back: 1 }, NOW).value, 29);
  assert.strictEqual(seriesStat(p, { fn: 'nth', hours: 4 }, NOW).value, 33, 'future nth unchanged');
  assert.strictEqual(seriesStat(p, { fn: 'nth', hours: 1, back: 40 }, NOW), null, 'before the series');
});

test('seriesStat back: a daily window is whole days from the day holding now - back', () => {
  const p = series(NOW - 3 * DAYS, DAYS, [1, 2, 4, 8, 16, 32], 'C');   // days start at NOW-3d .. NOW+2d
  assert.strictEqual(seriesStat(p, { fn: 'sum', hours: 24, back: 24 }, NOW + 100).value, 4, 'yesterday only');
  assert.strictEqual(seriesStat(p, { fn: 'sum', hours: 48, back: 48 }, NOW + 100).value, 2 + 4, 'the two days before today');
  assert.strictEqual(seriesStat(p, { fn: 'sum', hours: 72, back: 24 }, NOW + 100).value, 4 + 8 + 16, 'yesterday, today, tomorrow');
  assert.strictEqual(seriesStat(p, { fn: 'nth', hours: 24, back: 48 }, NOW + 100).value, 2);
});

test('seriesStat back: unit labels (ASCII, 11 bytes): past only, centred, general, past nth; base unit dropped when it does not fit', () => {
  const p = hourly();
  const u = (st) => seriesStat(p, st, NOW).unit;
  assert.strictEqual(u({ fn: 'hi', hours: 12 }), 'mm\x1ehi/12h', 'future only unchanged');
  assert.strictEqual(u({ fn: 'hi', hours: 24, back: 24 }), 'mm\x1ehi/-24h');
  assert.strictEqual(u({ fn: 'hi', hours: 12, back: 6 }), 'mm\x1ehi/+-6h');
  assert.strictEqual(u({ fn: 'hi', hours: 24, back: 6 }), 'hi/-6+18h', 'mm + hi/-6+18h is 12 bytes: the base unit goes');
  assert.strictEqual(u({ fn: 'sum', hours: 6, back: 24 }), 'sum/-24-18h');
  assert.strictEqual(u({ fn: 'nth', hours: 1, back: 2 }), 'mm\x1e-2h');
  assert.strictEqual(u({ fn: 'nth', hours: 4 }), 'mm\x1e4h', 'future nth unchanged');
  assert.strictEqual(seriesStat(series(NOW - 3 * DAYS, DAYS, [1, 2, 3, 4, 5, 6], 'C'), { fn: 'avg', hours: 24, back: 24 }, NOW).unit, 'C\x1eavg/-1d');
  assert.ok(Buffer.byteLength(u({ fn: 'avg', hours: 100, back: 100 })) <= 11, 'within the 11 byte unit label');

});

test('normalizeSelection: stat.back is kept when above 0 (clamped to 744), dropped when absent / 0 / bad', () => {
  const mk = (st) => normalizeSelection({ category: 'w', item: 'i', property: 'p', shape: 's', stat: st });
  assert.deepStrictEqual(mk({ fn: 'hi', hours: 12, back: 6 }).stat, { fn: 'hi', hours: 12, back: 6 });
  assert.deepStrictEqual(mk({ fn: 'hi', hours: 12, back: 0 }).stat, { fn: 'hi', hours: 12 });
  assert.deepStrictEqual(mk({ fn: 'hi', hours: 12, back: -3 }).stat, { fn: 'hi', hours: 12 });
  assert.deepStrictEqual(mk({ fn: 'hi', hours: 12, back: 'x' }).stat, { fn: 'hi', hours: 12 });
  assert.deepStrictEqual(mk({ fn: 'hi', hours: 12, back: 9999 }).stat, { fn: 'hi', hours: 12, back: 744 });
  assert.deepStrictEqual(mk({ fn: 'hi', hours: 12 }).stat, { fn: 'hi', hours: 12 });
});
