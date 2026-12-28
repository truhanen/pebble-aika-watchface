// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Line graph readings (shape 'g'): the window of a series scaled to 0..250 bytes (plugin_series_graph.ts seriesPoints, scale250),
// resultFor's graph result, and the PluginSeries message (encode, dedup, forced resend).

const test = require('node:test');
const assert = require('node:assert');
const G = require('../src/pkjs/plugin_series_graph');
const { resultFor, normalizeSelection, packPluginData, groupSelections, seriesMetaOf, GRAPH_MARK } = require('../src/pkjs/plugins_parse');
const { selSig } = require('../src/pkjs/plugin_refresh');

const H = 3600;
const NOW = 1000000;
const series = (start, step, values, unit) => ({ series: { start, stepSec: step, numericValue: { values, unit } } });
const envOf = (prop, name) => ({ instances: [{ instanceId: 'a', properties: { [name || 'x']: prop } }] });
const pts = (prop, graph, now) => G.seriesPoints(prop, graph, now === undefined ? NOW : now);

test('scale250: rounds to 0..250, clamps outside the range, a crossed or empty range is the floor', () => {
  assert.strictEqual(G.scale250(0, 0, 100), 0);
  assert.strictEqual(G.scale250(100, 0, 100), 250);
  assert.strictEqual(G.scale250(50, 0, 100), 125);
  assert.strictEqual(G.scale250(1, 0, 100), 3);                    // 2.5 rounds up
  assert.strictEqual(G.scale250(-20, 0, 100), 0);
  assert.strictEqual(G.scale250(500, 0, 100), 250);
  assert.strictEqual(G.scale250(5, 10, 10), 0);
  assert.strictEqual(G.scale250(5, 10, 0), 0);
  assert.strictEqual(G.scale250(-5, -10, 10), 63);
});

test('cleanGraph: defaults 24 h, back only above 0, min / max only finite numbers; graphKey tells the settings apart', () => {
  assert.deepStrictEqual(G.cleanGraph(undefined), { hours: 24 });
  assert.deepStrictEqual(G.cleanGraph({ hours: '12', back: '6', min: '-5', max: 40 }), { hours: 12, back: 6, min: -5, max: 40 });
  assert.deepStrictEqual(G.cleanGraph({ hours: 0, back: 0, min: 'x', max: null }), { hours: 24 });
  assert.deepStrictEqual(G.cleanGraph({ hours: 9999 }), { hours: 744 });
  assert.deepStrictEqual(G.cleanGraph({ hours: 0.25 }), { hours: 0.25 });
  const keys = [undefined, { hours: 12 }, { hours: 24, back: 6 }, { hours: 24, min: 0 }, { hours: 24, max: 0 }, { hours: 24, min: 0, max: 10 }].map(G.graphKey);
  assert.strictEqual(new Set(keys).size, keys.length);
  assert.strictEqual(G.graphKey({ hours: 24 }), G.graphKey(undefined));
});

test('seriesPoints: an hourly window from now, auto range maps min..max to 0..250, current = the point that holds now', () => {
  const p = series(NOW, H, [0, 10, 20, 30, 40], 'mm');
  const r = pts(p, { hours: 5 });
  assert.deepStrictEqual(r.pts, [0, 63, 125, 188, 250]);
  assert.strictEqual(r.nowP, 0);
  assert.strictEqual(r.current, 0);
  assert.strictEqual(r.unit, 'mm');
  assert.deepStrictEqual(pts(p, { hours: 3 }).pts, [0, 125, 250], 'only the window\'s own points set the range');
});

test('seriesPoints: the window edges as the statistic has them: a step overlapping an edge counts whole', () => {
  const p = series(NOW - 90 * 60, H, [10, 20, 30, 40], 'u');       // steps start now-1.5h, -0.5h, +0.5h, +1.5h
  const r = pts(p, { hours: 1 });
  assert.strictEqual(r.pts.length, 2, 'the step holding now and the one starting inside the hour');
  assert.strictEqual(r.nowP, 0);
  assert.strictEqual(r.current, 20);
  assert.strictEqual(pts(series(NOW - H, H, [7, 8, 9], 'u'), { hours: 1 }).pts.length, 1, 'now on a boundary: the earlier step has ended');
  assert.strictEqual(pts(series(NOW, H, [1, 2, 3, 4, 5], 'u'), { hours: 3 }, NOW + 1).pts.length, 4, 'one second later it reaches into step 3');
});

test('seriesPoints: back moves the window into the past, nowP is where now falls, and outside the window it is 255', () => {
  const p = series(NOW - 24 * H, H, Array.from({ length: 48 }, (_, i) => i), 'u');
  const r = pts(p, { hours: 24, back: 12 });
  assert.strictEqual(r.pts.length, 24);
  assert.strictEqual(r.nowP, 12);
  assert.strictEqual(r.current, 24);
  const past = pts(p, { hours: 6, back: 12 });
  assert.strictEqual(past.nowP, 255, 'the window ended 6 h ago');
  assert.strictEqual(past.current, 24, 'the current value is still the point that holds now');
  assert.strictEqual(pts(p, { hours: 24, back: 24 }).nowP, 255, 'a window that ends at now does not contain it');
  assert.strictEqual(pts(p, { hours: 24, back: 23 }).nowP, 23);
});

test('seriesPoints: points before the data, after it and null values are gaps (255); a window with no value at all is null', () => {
  const p = series(NOW, H, [5, null, 15, 25], 'u');
  const r = pts(p, { hours: 8 });
  assert.strictEqual(r.pts.length, 8);
  assert.deepStrictEqual(r.pts.slice(0, 4), [0, 255, 125, 250]);
  assert.deepStrictEqual(r.pts.slice(4), [255, 255, 255, 255]);
  const before = pts(p, { hours: 4, back: 2 });
  assert.deepStrictEqual(before.pts.slice(0, 2), [255, 255]);
  assert.strictEqual(pts(series(NOW + 10 * H, H, [1, 2], 'u'), { hours: 4 }), null);
  assert.strictEqual(pts(series(NOW, H, [null, null], 'u'), { hours: 2 }), null);
  assert.strictEqual(pts({ numericValue: { value: 3 } }, { hours: 2 }), null);
  assert.strictEqual(pts(undefined, { hours: 2 }), null);
  assert.strictEqual(pts(series(NOW, H, [1, 2], 'u'), { hours: 2 }, NOW + 100 * H), null);
});

test('seriesPoints: a null at now gives no current value', () => {
  const r = pts(series(NOW, H, [null, 4, 8], 'u'), { hours: 3 });
  assert.strictEqual(r.current, null);
  assert.deepStrictEqual(r.pts, [255, 100, 200], '4..8 is narrower than the step 5: 0..10');
});

test('seriesPoints: an automatic range is at least one tick step: a narrower one goes out to the ticks around it', () => {
  assert.deepStrictEqual(pts(series(NOW, H, [7, 7, 7], 'u'), { hours: 3 }).pts, [100, 100, 100], '5..10');
  assert.deepStrictEqual(pts(series(NOW, H, [7, null, 7], 'u'), { hours: 3 }).pts, [100, 255, 100]);
  assert.deepStrictEqual(pts(series(NOW, H, [3], 'u'), { hours: 1 }).pts, [150], '0..5');
  const run = (values, g) => { const r = pts(series(NOW, H, values, 'u'), Object.assign({ hours: values.length }, g)); return [r.pts, r.ticks.slice(2)]; };
  assert.deepStrictEqual(run([0, 0]), [[0, 0], [0, 16000]], 'zeros on the floor, ticks at 0 and 5');
  assert.deepStrictEqual(run([15, 15]), [[0, 0], [0, 16000]], 'on a tick: 15..20');
  assert.deepStrictEqual(run([11, 14]), [[50, 200], [0, 16000]], '10..15');
  assert.deepStrictEqual(run([14, 16]), [[100, 150], [0, 8000]], 'across a tick: 10..20');
  assert.deepStrictEqual(run([-3, -1]), [[100, 200], [0, 16000]], '-5..0');
  assert.deepStrictEqual(run([12, 17])[0], [0, 250], 'one step wide: as it is');
  assert.deepStrictEqual(run([12, 28])[0], [0, 250], 'wider: as it is');
  assert.deepStrictEqual(run([0, 1], { tickV: 2 }), [[0, 125], [0, 16000]], 'the row\'s own step');
  assert.deepStrictEqual(run([0.3, 0.3], { tickV: 0.1 }), [[0, 0], [0, 16000]], '0.3 / 0.1 is not quite 3');
  assert.deepStrictEqual(run([2, 3], { min: 1 })[0], [50, 100], 'min fixed: one step up from it');
  assert.deepStrictEqual(run([8, 9], { max: 10 })[0], [150, 200], 'max fixed: one step down from it');
  assert.deepStrictEqual(run([0, 1], { maxHi: 2 })[0], [0, 125], 'a bound of an end holds');
  assert.deepStrictEqual(run([2, 3], { min: 2, max: 3 })[0], [0, 250], 'both fixed: as they are');
});

test('seriesPoints: a fixed range scales by it, clamps what lies above and leaves out what lies below; one fixed end keeps the other from the data', () => {
  const p = series(NOW, H, [-10, 0, 25, 50, 90], 'u');
  assert.deepStrictEqual(pts(p, { hours: 5, min: 0, max: 50 }).pts, [255, 0, 125, 250, 250]);
  assert.deepStrictEqual(pts(p, { hours: 5, min: 0 }).pts, [255, 0, 69, 139, 250], 'max = the data\'s own 90');
  assert.deepStrictEqual(pts(series(NOW, H, [-0.01, -0.1, 10], 'u'), { hours: 3, min: 0 }).pts, [0, 255, 250], 'a value that rounds to the minimum is on the floor');
  const lowMax = pts(p, { hours: 5, max: 50 }).pts;   // min = the data's own -10
  assert.strictEqual(lowMax[0], 0);
  assert.strictEqual(lowMax[3], 250);
  assert.strictEqual(lowMax[4], 250, 'above max clamps');
  assert.strictEqual(lowMax[1], G.scale250(0, -10, 50));
});

test('seriesPoints: crossed or empty ranges draw what is not below the min on the floor; a free end on the wrong side goes one step from the fixed one', () => {
  const p = series(NOW, H, [1, 5, 9], 'u');
  assert.deepStrictEqual(pts(p, { hours: 3, min: 10, max: 2 }).pts, [255, 255, 255]);
  assert.deepStrictEqual(pts(p, { hours: 3, min: 5, max: 5 }).pts, [255, 0, 0]);
  assert.deepStrictEqual(pts(p, { hours: 3, min: 20 }).pts, [255, 255, 255], 'all below the fixed min');
  assert.deepStrictEqual(pts(p, { hours: 3, max: -4 }).pts, [250, 250, 250], 'all above the fixed max: -9..-4, full');
  assert.deepStrictEqual(pts(series(NOW, H, [4, null, 4], 'u'), { hours: 3, min: 4 }).pts, [0, 255, 0], 'a constant series on a fixed min: also the floor');
});

test('seriesPoints: more than 96 points are averaged into 96 buckets; nowP is the bucket that holds now', () => {
  const step = 900;                                                    // 15 min steps, a 48 h window = 192 points
  const values = Array.from({ length: 200 }, (_, i) => i);
  const p = series(NOW, step, values, 'u');
  const r = pts(p, { hours: 48 });
  assert.strictEqual(r.pts.length, 96);
  assert.strictEqual(r.nowP, 0);
  assert.strictEqual(r.pts[0], 0);
  assert.strictEqual(r.pts[95], 250, 'monotone data: first bucket low, last high');
  for (let i = 1; i < 96; i++) { assert.ok(r.pts[i] >= r.pts[i - 1]); }
  const mid = pts(series(NOW - 24 * H, step, Array.from({ length: 300 }, (_, i) => i), 'u'), { hours: 48, back: 24 });
  assert.strictEqual(mid.nowP, 48, 'now is the middle of the window: bucket 48 of 96');
  // a bucket of only gaps stays a gap; one value among gaps keeps its place
  const sparse = Array.from({ length: 192 }, (_, i) => (i === 100 ? 10 : (i === 3 ? 0 : null)));
  const sp = pts(series(NOW, step, sparse, 'u'), { hours: 48 });
  assert.strictEqual(sp.pts.filter((v) => v !== 255).length, 2);
  assert.strictEqual(sp.pts[1], 0);
  assert.strictEqual(sp.pts[50], 250);
});

test('seriesPoints: a daily series is whole days from the one that holds now; sub-hour steps count in steps', () => {
  const D = 86400, day0 = Math.floor(NOW / D) * D;
  const daily = series(day0 - 2 * D, D, [1, 2, 3, 4, 5, 6], 'mm');
  const r = pts(daily, { hours: 72 }, day0 + 5 * H);
  assert.strictEqual(r.pts.length, 3);
  assert.strictEqual(r.nowP, 0);
  assert.strictEqual(r.current, 3);
  const back = pts(daily, { hours: 72, back: 24 }, day0 + 5 * H);
  assert.strictEqual(back.pts.length, 3);
  assert.strictEqual(back.nowP, 1);
  assert.strictEqual(back.current, 3);
  const q = series(NOW, 900, [1, 2, 3, 4, 5, 6, 7, 8], 'u');
  assert.strictEqual(pts(q, { hours: 1 }).pts.length, 4);
  assert.strictEqual(pts(q, { hours: 0.5 }).pts.length, 2);
});

test('normalizeSelection / groupSelections: shape g keeps a clean graph (hours always, back / min / max only when set); the selection signature follows it', () => {
  const base = { plugin: 'p', category: 'weather', item: 'location', property: 'rain', shape: 'g' };
  assert.deepStrictEqual(normalizeSelection(base).graph, { hours: 24 });
  const s = normalizeSelection({ ...base, graph: { hours: '12', back: 3, min: 0, max: 'x' }, stat: { fn: 'hi', hours: 4 }, fmt: { dp: 1 }, iconProperty: 'icon', property2: 'q' });
  assert.deepStrictEqual(s.graph, { hours: 12, back: 3, min: 0 });
  assert.strictEqual(s.shape, 'g');
  assert.strictEqual(s.stat, undefined);
  assert.strictEqual(s.fmt, undefined);
  assert.strictEqual(s.iconProperty, undefined);
  assert.strictEqual(s.property2, undefined);
  assert.notStrictEqual(selSig(s), selSig(normalizeSelection({ ...base, graph: { hours: 12, back: 4, min: 0 } })));
  assert.deepStrictEqual(groupSelections([s])[0].properties, ['rain']);
  const env = envOf(series(NOW, H, [1, 2, 3], 'u'), 'rain');
  assert.deepStrictEqual(seriesMetaOf(s, env, NOW), { key: 'p|weather|location|rain', stepSec: H, count: 3, past: 0 });
});

test('resultFor: a graph slot is value "~" with the unit, the current point as raw and the points; no series = "--"', () => {
  const sel = normalizeSelection({ plugin: 'p', category: 'weather', item: 'location', property: 'rain', shape: 'g', graph: { hours: 4 } });
  const env = envOf(series(NOW, H, [2, 4, 6, 8], 'mm'), 'rain');
  const r = resultFor(3, sel, env, NOW);
  assert.strictEqual(r.value, GRAPH_MARK);
  assert.strictEqual(r.value, '~');
  assert.strictEqual(r.unit, 'mm');
  assert.strictEqual(r.raw, '2');
  // a 4 h window: a tick every hour (1 point); values 2..8 in fives: the first at 5 (half way), the next outside
  assert.deepStrictEqual(r.series, { pts: [0, 83, 167, 250], nowP: 0, ticks: [0, 256, 8000, 13333] });
  assert.strictEqual(r.icon, undefined);
  const wire = packPluginData([r]).split('\x1f');
  assert.deepStrictEqual(wire.slice(0, 5), ['0', '--', '', '0', '']);
  assert.deepStrictEqual(wire.slice(15, 20), ['3', '~', 'mm', '0', '2'], 'icon flag 0: the points are not a bitmap');
  const none = resultFor(3, sel, envOf({ numericValue: { value: 1 } }, 'rain'), NOW);
  assert.strictEqual(none.value, '--');
  assert.strictEqual(none.series, undefined);
  assert.strictEqual(resultFor(3, sel, { instances: [] }, NOW).value, '');
});

test('seriesBytes / seriesMessages: records [slot][n][nowP][ticks][points]; unchanged ones are not resent, a forced update sends all', () => {
  const a = { slot: 2, series: { pts: [0, 125, 250], nowP: 1, ticks: [256, 512, 1, 65535] } };
  const b = { slot: 7, series: { pts: [255, 10], nowP: 255 } };
  const wire = [2, 3, 1, 0, 1, 0, 2, 1, 0, 255, 255, 0, 125, 250, 7, 2, 255, 0, 0, 0, 0, 0, 0, 0, 0, 255, 10];
  assert.deepStrictEqual(G.seriesBytes([a, b]), wire);
  const num = { slot: 4 };
  const first = G.seriesMessages([a, num, b], {}, false);
  assert.strictEqual(first.length, 1);
  assert.deepStrictEqual(first[0].msg, { PluginSeries: wire });
  assert.deepStrictEqual(first[0].slots.map((s) => s.slot), [2, 7]);
  const sent = {};
  first[0].slots.forEach((s) => { sent[String(s.slot)] = s.key; });
  assert.deepStrictEqual(G.seriesMessages([a, num, b], sent, false), [], 'deduped');
  assert.strictEqual(G.seriesMessages([a, b], sent, true)[0].slots.length, 2, 'forced: all again');
  const retick = { slot: 2, series: { pts: [0, 125, 250], nowP: 1, ticks: [256, 513, 1, 65535] } };
  assert.deepStrictEqual(G.seriesMessages([retick, b], sent, false).map((m) => m.slots.map((s) => s.slot)), [[2]], 'other ticks are a change');
  const moved = { slot: 2, series: { pts: [0, 125, 250], nowP: 2, ticks: [256, 512, 1, 65535] } };
  assert.deepStrictEqual(G.seriesMessages([moved, b], sent, false).map((m) => m.slots.map((s) => s.slot)), [[2]], 'a moved now is a change');
  const changed = { slot: 7, series: { pts: [255, 11], nowP: 255 } };
  assert.deepStrictEqual(G.seriesMessages([a, changed], sent, false)[0].slots.map((s) => s.slot), [7]);
  assert.deepStrictEqual(Object.keys(G.pruneSeriesKeys(sent, [a, num])), ['2'], 'a slot that is no graph any more is forgotten');
});

test('seriesMessages: many slots are split so that no message outgrows 1200 bytes', () => {
  const full = (slot) => ({ slot, series: { pts: Array.from({ length: 96 }, (_, i) => i), nowP: 5 } });
  const results = Array.from({ length: 20 }, (_, i) => full(i));
  const msgs = G.seriesMessages(results, {}, false);
  assert.ok(msgs.length >= 2);
  msgs.forEach((m) => { assert.ok(m.msg.PluginSeries.length <= 1200); });
  assert.strictEqual(msgs.reduce((n, m) => n + m.slots.length, 0), 20);
  assert.deepStrictEqual(msgs.reduce((acc, m) => acc.concat(m.slots.map((s) => s.slot)), []), results.map((r) => r.slot));
});

// ---- axis ticks
const G24 = { hours: 24 };
const gt = (g, o) => G.graphTicks(Object.assign({}, G24, g), o.n, o.total || o.n, o.step || H, o.ci === undefined ? 0 : o.ci,
  o.nowP === undefined ? 0 : o.nowP, o.lo === undefined ? 0 : o.lo, o.hi === undefined ? 20 : o.hi);

test('defaultTickMinutes: the smallest step with at most 7 in the window, up to 10 days; the dialog agrees', () => {
  const dlg = require('../src/pkjs/config_widget_dialog');
  const table = [[1 / 60, 1], [0.1, 1], [0.5, 5], [1, 10], [3, 30], [6, 60], [12, 120], [13, 120], [15, 360], [24, 360], [36, 360], [48, 720], [72, 720], [84, 720], [96, 1440], [168, 1440], [336, 7200], [744, 7200]];
  table.forEach(([hours, min]) => {
    assert.strictEqual(G.defaultTickMinutes(hours), min, hours + ' h');
    assert.strictEqual(dlg.graphTickDefault(hours), min, 'dialog ' + hours);
  });
  assert.strictEqual(dlg.GRAPH_TICK_V_DEFAULT, G.GRAPH_TICK_VALUE_DEFAULT);
});

test('cleanGraph tick steps: absent = default (not stored), else > 0; in the key only when present, so old keys are unchanged', () => {
  assert.deepStrictEqual(G.cleanGraph({ hours: 12, tickT: 'x', tickV: -1 }), { hours: 12 });
  assert.deepStrictEqual(G.cleanGraph({ hours: 12, tickT: 0, tickV: 0 }), { hours: 12 }, 'a step is > 0: the sides are the row\'s gfx.sides');
  assert.deepStrictEqual(G.cleanGraph({ hours: 12, tickT: '90', tickV: '0,5' }), { hours: 12, tickT: 90, tickV: 0.5 });
  assert.strictEqual(G.graphKey({ hours: 12, back: 6, min: 0 }), '12:6:0:', 'the key of a row without tick settings');
  assert.strictEqual(G.graphKey({ hours: 12, tickT: 0 }), '12:0::');
  assert.strictEqual(G.graphKey({ hours: 12, tickV: 2 }), '12:0:::v2');
  assert.strictEqual(G.graphKey({ hours: 12, tickT: 60, tickV: 2 }), '12:0:::t60:v2');
  const dlg = require('../src/pkjs/config_widget_dialog');
  [{ hours: 12 }, { hours: 12, tickT: 30, tickV: 2.5 }, { tickT: 60 }].forEach((g) => {
    assert.strictEqual(dlg.graphKeyText(g), G.graphKey(g));
    assert.deepStrictEqual(dlg.cleanGraph(g), G.cleanGraph(g));
  });
});

test('time ticks are anchored at now: x0 = now mod the step, so now is on the grid', () => {
  // 24 h of hourly points, the default 6 h step = 6 points; now = point 8
  assert.deepStrictEqual(gt({}, { n: 24, nowP: 8, ci: 8 }).slice(0, 2), [2 * 256, 6 * 256]);
  assert.strictEqual(gt({}, { n: 24, nowP: 0 })[0], 0, 'now at the left edge');
  assert.strictEqual(gt({ tickT: 90 }, { n: 24, nowP: 5, ci: 5 })[1], 384);
  const [x0, xp] = gt({ tickT: 90 }, { n: 24, nowP: 5, ci: 5 });
  assert.strictEqual((5 * 256 - x0) % xp, 0);
});

test('time ticks with now outside the window stay aligned to now (before and after it)', () => {
  // the window starts 2 h after now (ci = -2): grid at now + 6k h = points 4, 10, 16, 22
  assert.deepStrictEqual(gt({}, { n: 24, ci: -2, nowP: 255 }).slice(0, 2), [4 * 256, 6 * 256]);
  // the window ended before now: now is window index 27: ticks at 27 - 6k = 3, 9, ...
  assert.deepStrictEqual(gt({}, { n: 24, ci: 27, nowP: 255 }).slice(0, 2), [3 * 256, 6 * 256]);
});

test('time ticks over bucketed points: the pitch and now scale by n / total (more than 96 points)', () => {
  // 192 steps of 15 min (48 h) in 96 buckets; step 12 h = 48 steps = 24 buckets
  const values = Array.from({ length: 192 }, (_, i) => i % 40);
  const r = pts(series(NOW - 25 * 900, 900, values, 'u'), { hours: 48, back: 25 * 0.25 });
  assert.strictEqual(r.pts.length, 96);
  assert.strictEqual(r.nowP, 12);
  assert.strictEqual(r.ticks[1], 24 * 256);
  assert.strictEqual(r.ticks[0], 12 * 256);
  // one point: no time grid
  assert.deepStrictEqual(pts(series(NOW, H, [3, 4], 'u'), { hours: 1 }).ticks.slice(0, 2), [0, 0]);
  // outside the window, bucketed
  const late = pts(series(NOW - 72 * H, 900, values, 'u'), { hours: 48, back: 70 });   // [now - 70 h, now - 22 h]: now is 280 steps in
  assert.strictEqual(late.nowP, 255);
  assert.deepStrictEqual(late.ticks.slice(0, 2), [(140 % 24) * 256, 24 * 256]);
});

test('value ticks: the multiples of the step inside the shown range, negative and fractional ones too; none without a range', () => {
  const v = (lo, hi, tickV) => gt({ tickV }, { n: 2, lo, hi }).slice(2);
  assert.deepStrictEqual(v(0, 20), [0, 4000], 'the default step 5');
  assert.deepStrictEqual(v(-12, 8, 5), [1600, 4000], 'from -10');
  assert.deepStrictEqual(v(-30, -10, 10), [0, 8000]);
  assert.deepStrictEqual(v(0.3, 1.3, 0.1), [0, 1600], '0.3 / 0.1 is not quite 3');
  assert.deepStrictEqual(v(1.1, 1.9, 0.5), [8000, 10000], 'the one multiple inside: 1.5');
  assert.deepStrictEqual(v(1, 4, 5), [0, 0], 'no multiple in the range');
  assert.deepStrictEqual(v(7, 7), [0, 0]);
  assert.deepStrictEqual(v(9, 3), [0, 0]);
  assert.deepStrictEqual(v(0, 1e9, 1e-3), [0, 1], 'dense: the smallest pitch (one bar on the watch)');
  assert.deepStrictEqual(pts(series(NOW, H, [7, 7, 7], 'u'), { hours: 3 }).ticks.slice(2), [0, 16000], 'a constant auto series: 5..10');
  assert.deepStrictEqual(pts(series(NOW, H, [7, 7, 7], 'u'), { hours: 3, min: 0, max: 10 }).ticks.slice(2), [0, 8000]);
});

test('the default time step never makes the time axis one bar, at any window length and the default widths', () => {
  const fl = require('../src/pkjs/face_layout');
  for (let hours = 1; hours <= 744; hours++) {
    const n = Math.min(96, Math.max(2, hours));
    const t = G.graphTicks({ hours }, n, Math.max(2, hours), hours < 2 ? 1800 : 3600, 0, 0, 0, 0);
    [30, 72].forEach((w) => { assert.strictEqual(fl.flGfxTimeTicks(t[0], t[1], n, w).bar, false, hours + ' h at ' + w + ' px'); });
  }
});

test('time steps in days: written and typed', () => {
  const dlg = require('../src/pkjs/config_widget_dialog');
  assert.deepStrictEqual([1440, 7200, 2160, 60, 30].map(dlg.tickTimeText), ['1 d', '5 d', '36 h', '1 h', '30 min']);
  assert.deepStrictEqual(['2 d', '1.5 days', '5', '12h'].map((s) => dlg.parseTickTime(s, 1440)), [2880, 2160, 7200, 720]);
});

test('bounds: cleanGraph in both copies: a fixed end drops its bounds, equal bounds are fixed, swapped ones are put in order', () => {
  const D = require('../src/pkjs/config_widget_dialog');
  [G.cleanGraph, D.cleanGraph].forEach((clean) => {
    assert.deepStrictEqual(clean({ minLo: '-2', minHi: '0', maxLo: 3 }), { hours: 24, minLo: -2, minHi: 0, maxLo: 3 });
    assert.deepStrictEqual(clean({ min: 1, minLo: 0, minHi: 9, maxHi: '2,5' }), { hours: 24, min: 1, maxHi: 2.5 });
    assert.deepStrictEqual(clean({ minLo: 4, minHi: 4 }), { hours: 24, min: 4 });
    assert.deepStrictEqual(clean({ maxLo: 30, maxHi: 3 }), { hours: 24, maxLo: 3, maxHi: 30 });
    assert.deepStrictEqual(clean({ minLo: 'x', minHi: 2e9, maxLo: null, maxHi: '' }), { hours: 24 });
  });
  assert.deepStrictEqual(D.cleanGraph({ maxLo: 30, maxHi: 3 }, true), { hours: 24, maxLo: 30, maxHi: 3 }, 'a draft stays as typed');
});

test('bounds: keys: old rows unchanged, each bound its own key, graphKey = the dialog\'s = the preview\'s', () => {
  const D = require('../src/pkjs/config_widget_dialog');
  const F = require('../src/pkjs/face_values');
  assert.strictEqual(G.graphKey({ hours: 24 }), '24:0::');
  assert.strictEqual(G.graphKey({ hours: 12, back: 6, min: -1, max: 9, tickT: 60, tickV: 2 }), '12:6:-1:9:t60:v2');
  assert.strictEqual(G.graphKey({ hours: 12, minLo: -1, maxLo: 3, maxHi: 9 }), '12:0:::n-1~:x3~9');
  const graphs = [{}, { min: 3 }, { max: 3 }, { minLo: 3 }, { minHi: 3 }, { maxLo: 3 }, { maxHi: 3 }, { maxLo: 3, maxHi: 4 }, { minLo: 3, maxHi: 4 }]
    .map((g) => Object.assign({ hours: 24 }, g));
  assert.strictEqual(new Set(graphs.map(G.graphKey)).size, graphs.length);
  graphs.forEach((g) => {
    assert.strictEqual(D.graphKeyText(g), G.graphKey(g));
    const sel = D.cleanSel({ category: 'c', item: 'i', property: 'p', shape: 'g', graph: g });
    assert.ok(D.selKey(sel).includes('|g:' + G.graphKey(g) + '|'));
    const cat = { lv: { [D.selKey(sel)]: { value: 'hit', unit: '' } } };
    assert.strictEqual(F.faceValue({ id: 'p', sel, ident: 'none', font: 31 }, new Date(0), {}, cat).value, 'hit', JSON.stringify(g));
  });
});

test('bounds: each automatic end is held within its bounds', () => {
  const p = series(NOW, H, [1, 2]);
  const run = (g, q) => pts(q || p, Object.assign({ hours: 2, tickV: 1 }, g)).pts;
  assert.deepStrictEqual(run({ maxLo: 3 }), [0, 125], 'the top never below 3');
  assert.deepStrictEqual(run({ maxLo: 0 }), [0, 250], 'a bound the data satisfies does nothing');
  assert.deepStrictEqual(run({ maxHi: 1.5 }), [0, 250], 'the top never above 1.5');
  assert.deepStrictEqual(run({ minHi: 0 }), [125, 250]);
  assert.deepStrictEqual(run({ minLo: 1.5 }), [255, 250]);
  assert.deepStrictEqual(run({ minLo: 0, minHi: 0, maxLo: 2, maxHi: 4 }), [125, 250]);
  const zero = series(NOW, H, [0, 0]);
  assert.deepStrictEqual(run({}, zero), [0, 0], 'every value 0: the floor');
  assert.deepStrictEqual(run({ maxHi: 9 }), [0, 250], 'a bound that does not bite');
  assert.deepStrictEqual(run({ maxHi: 9 }, series(NOW, H, [7, 7])), [0, 0], 'a constant series on a tick: 7..8');
  assert.deepStrictEqual(run({ maxLo: 3 }, zero), [0, 0], 'a dry forecast lies on the floor');
  assert.deepStrictEqual(run({ minLo: 5 }), [255, 255], 'all below the min');
});

test('bounds: value ticks follow the resulting ends', () => {
  const p = series(NOW, H, [1, 2]);
  const t = (g) => pts(p, Object.assign({ hours: 2, tickV: 5 }, g)).ticks.slice(2);
  assert.deepStrictEqual(t({}), [0, 16000], '1..2 goes out to 0..5');
  assert.deepStrictEqual(t({ maxLo: 11 }), t({ max: 11 }));
  assert.deepStrictEqual(t({ minHi: -4, maxLo: 11 }), t({ min: -4, max: 11 }));
  assert.ok(t({ maxLo: 11 })[1] > 0);
});

test('alarmFn: validated in both cleanGraphs, part of the key only when set, kept only on a row with an alarm', () => {
  const D = require('../src/pkjs/config_widget_dialog');
  const F = require('../src/pkjs/face_values');
  [G.cleanGraph, D.cleanGraph].forEach((clean) => {
    ['hi', 'lo', 'avg', 'sum'].forEach((fn) => assert.deepStrictEqual(clean({ alarmFn: fn }), { hours: 24, alarmFn: fn }));
    ['nth', 'now', '', 3, null].forEach((fn) => assert.deepStrictEqual(clean({ alarmFn: fn }), { hours: 24 }, String(fn)));
  });
  const g = { hours: 24, maxLo: 3, tickT: 60, alarmFn: 'hi' };
  assert.strictEqual(G.graphKey(g), '24:0:::t60:x3~:ahi');
  assert.strictEqual(D.graphKeyText(g), G.graphKey(g));
  const sel = D.cleanSel({ category: 'c', item: 'i', property: 'p', shape: 'g', graph: g });
  const cat = { lv: { [D.selKey(sel)]: { value: 'hit', unit: '' } } };
  assert.strictEqual(F.faceValue({ id: 'p', sel, ident: 'none', font: 31 }, new Date(0), {}, cat).value, 'hit');
  const row = (extra) => Object.assign({ id: 'p', sel, ident: 'none', font: 31 }, extra);
  assert.strictEqual(D.placedSel(row({ alarm: { op: 'gt', value: 2, show: true } }), 7).graph.alarmFn, 'hi');
  assert.strictEqual(D.placedSel(row(), 7).graph.alarmFn, undefined);
  assert.strictEqual(sel.graph.alarmFn, 'hi', 'the row\'s own selection is not touched');
});

test('alarmFn: the raw of the graph is the statistic of its window (seriesStat), else the point at now', () => {
  const { seriesStat } = require('../src/pkjs/plugins_parse');
  const values = [];
  for (let i = 0; i < 1000; i++) { values.push(i % 7 === 3 ? null : ((i * 37) % 101) / 10); }
  const cases = [
    [series(NOW - 2 * H, H, values.slice(0, 48)), { hours: 12 }],
    [series(NOW - 20 * H, H, values.slice(0, 48)), { hours: 24, back: 6 }],
    [series(NOW - 1800, 900, values), { hours: 2.25, back: 0.5 }],
    [series(NOW - 100 * H, H, values), { hours: 300, back: 48 }],            // more than 96 points: bucketed on screen
    [series(NOW - 3 * 86400 - 60, 86400, values.slice(0, 30)), { hours: 168, back: 48 }]
  ];
  const run = (p, graph) => resultFor(1, { category: 'c', item: 'i', property: 'x', shape: 'g', graph }, envOf(p), NOW);
  cases.forEach(([p, graph], n) => {
    ['hi', 'lo', 'avg', 'sum'].forEach((fn) => {
      const st = seriesStat(p.series ? p : undefined, { fn, hours: graph.hours, back: graph.back }, NOW);
      const r = run(p, Object.assign({ alarmFn: fn }, graph));
      const ref = resultFor(1, { category: 'c', item: 'i', property: 'x', shape: 's', stat: { fn, hours: graph.hours, back: graph.back } }, envOf(p), NOW);
      assert.ok(st, n + fn);
      assert.strictEqual(r.raw, ref.raw, n + ' ' + fn);
      assert.deepStrictEqual(r.series, run(p, graph).series, 'the drawing is the same');
    });
    assert.strictEqual(run(p, graph).raw, String(pts(p, graph).current === null ? '' : pts(p, graph).current), 'now');
  });
  // the graph has points but the statistic none: cannot happen; a window with no value is no data for both
  const gap = run(series(NOW, H, [null, null, 5]), { hours: 2, alarmFn: 'hi' });
  assert.ok(!gap.raw);
  // now outside the window: no point at now, but the window still has a highest
  const past = series(NOW - 10 * H, H, [1, 9, 2]);
  assert.strictEqual(run(past, { hours: 3, back: 10 }).raw, '');
  assert.strictEqual(run(past, { hours: 3, back: 10, alarmFn: 'hi' }).raw, '9');
});

test('alarmFn: survives config_apply, the stored selections and the slot allocation; an idle one shares the plain graph\'s slot', () => {
  const { allocatePluginSlots } = require('../src/pkjs/plugin_slots_alloc');
  const { applyWidgetLists } = require('../src/pkjs/config_apply');
  const { parseSelections } = require('../src/pkjs/plugins_parse');
  const base = { category: 'c', item: 'i', property: 'p', shape: 'g', graph: { hours: 12 } };
  assert.strictEqual(normalizeSelection(Object.assign({}, base, { graph: { hours: 12, alarmFn: 'sum' } })).graph.alarmFn, 'sum');
  const row = (fn, alarm) => ({ id: 'p', sel: Object.assign({}, base, { graph: fn ? { hours: 12, alarmFn: fn } : { hours: 12 } }), ident: 'none', font: 31, alarm, gfx: { kind: 'graph' } });
  const al = { op: 'gt', value: 2, show: true };
  const lists = [[row('hi', al), row(undefined, al), row('lo', undefined), row()], [], []];
  const out = allocatePluginSlots(lists, []);
  assert.strictEqual(out.selections.length, 2);
  assert.deepStrictEqual(out.lists[0].map((e) => e.id), [144, 145, 145, 145]);
  const m = {};
  const store = { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } };
  const save = () => applyWidgetLists({ WidgetList: lists[0], WidgetListRight: [], WidgetListCenter: [] }, store);
  const first = save();
  const sels = parseSelections(m.plugin_selections);
  assert.deepStrictEqual(sels.map((x) => x.graph.alarmFn), ['hi', undefined]);
  assert.deepStrictEqual(save().dict, first.dict, 'saving again keeps the slots');
  assert.deepStrictEqual(first.dict.SettingWidgetList.filter((x, i) => i % 2 === 0), [144, 145, 145, 145]);
  assert.ok(first.dict.WidgetAlarms.length > 0);
});
