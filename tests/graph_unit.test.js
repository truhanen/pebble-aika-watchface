// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// A line graph shows its unit: the dialog offers Beside value = Unit (and Nothing) for a graph, the unit (the series' own, or a custom
// one) is drawn beside the graph on its baseline (the box bottom) in the preview, "only on shake" works for it, and a bar stays without one.
// The watch side (WlItemDims.unit_top) is in tests/test_widget_layout_calc.c and the layout parity test.
const { test } = require('node:test');
const assert = require('node:assert');
const { mount, SAMPLE_CATALOGUE, WEATHER } = require('./widget_list_harness');
const dlg = require('../src/pkjs/config_widget_dialog');
const fr = require('../src/pkjs/face_render');
const fl = require('../src/pkjs/face_layout');
const fv = require('../src/pkjs/face_values');
const { widgetRevealToPayload, widgetUnitsToPayload } = require('../src/pkjs/widget_list_payload');

const RAIN = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'g', graph: { hours: 12 } };
const graphRow = (extra) => Object.assign({ id: 'p', sel: RAIN, ident: 'unit', font: 31, gfx: { kind: 'graph' } }, extra || {});

test('dialog: a graph offers Beside value Unit / Nothing (no Icon: a graph has no icon property); the Unit rows and "only on shake" follow', () => {
  const m = mount([graphRow({ ident: 'none' })], { catalogue: SAMPLE_CATALOGUE });
  const d = m.open(0);
  assert.deepStrictEqual(d.chips('ident'), ['Unit', 'Custom text', 'Nothing']);
  assert.deepStrictEqual(d.on('ident'), ['Nothing']);
  assert.strictEqual(d.rowKeys().indexOf('unit'), -1);
  d.tap('ident', 'Unit');
  const keys = d.rowKeys();
  assert.deepStrictEqual(keys.slice(keys.indexOf('ident'), keys.indexOf('ident') + 2), ['ident', 'rvunit']);
  d.tap('ident', 'Custom text');
  assert.ok(d.rowKeys().indexOf('utext') !== -1);
  d.tap('rvunit', 'Only when awake');
  d.done().click();
  const v = m.value()[0];
  assert.deepStrictEqual([v.ident, v.reveal], ['unit', { unit: true }]);
});

test('cleanReveal keeps the unit flag of a graph (a bar has none); the summary marks a graph with a unit as ∿U', () => {
  assert.deepStrictEqual(dlg.cleanReveal({ unit: true }, graphRow()), { unit: true });
  assert.strictEqual(dlg.cleanReveal({ unit: true }, graphRow({ ident: 'none' })), null);
  assert.strictEqual(dlg.cleanReveal({ unit: true }, { id: 10, ident: 'unit', font: 31, gfx: { kind: 'bar' } }), null);
  assert.strictEqual(dlg.gfxGraphIdent(graphRow()), 'unit');
  assert.strictEqual(dlg.gfxGraphIdent(graphRow({ ident: 'none' })), 'none');
  const m = mount([graphRow()], { catalogue: SAMPLE_CATALOGUE });
  assert.strictEqual(m.root.querySelector('.wl-idt').textContent, '∿U');
  const n = mount([graphRow({ ident: 'none' })], { catalogue: SAMPLE_CATALOGUE });
  assert.strictEqual(n.root.querySelector('.wl-idt').textContent, '∿');
});

test('a bar still has no unit (the Unit chip, the Unit rows and the reveal flag stay away)', () => {
  const bar = { id: 10, ident: 'unit', font: 31, gfx: { kind: 'bar' } };
  assert.strictEqual(dlg.rowUnitText(Object.assign({ unitText: 'x' }, bar)), '');
  assert.deepStrictEqual(dlg.unitRows(Object.assign({ unitText: 'x' }, bar)), []);
  assert.deepStrictEqual(widgetUnitsToPayload([[Object.assign({ unitText: 'x' }, bar)], [], []]), []);
  assert.deepStrictEqual(widgetRevealToPayload([[Object.assign({ reveal: { unit: true } }, bar)], [], []]), []);
});

const ctx = (cat) => ({ now: new Date(2026, 6, 4, 14, 5), opts: { hour12: false, lang: 0, decimalSeparator: '.', altTzOffset: 0, altName: 'ALT' },
  cat, defaultFont: 5, measure: (t) => t.length * 8, headerText: () => '' });
const catFor = (row, unit) => {
  const key = fv.faceSelKey(row, { defaultFont: 5 });
  const cat = { c: [], lv: {}, lg: {} };
  cat.lv[key] = { value: '~', unit };
  cat.lg[key] = { p: [10, 80, 200, 120, 60], n: 2 };
  return cat;
};

test('preview: the graph keeps its unit, its baseline on the graph box bottom beside it; no unit without it; the room is part of the slot', () => {
  const row = graphRow({ gfx: { kind: 'graph', w: 40 } });
  const c = ctx(catFor(row, '°C'));
  const m = fr.frMeasureRow(row, c, -1, true);
  assert.strictEqual(m.fv.mode, 'unit');
  assert.strictEqual(m.fv.unit, '°C');
  assert.deepStrictEqual([m.dims.valueW, m.dims.iconW, m.dims.unitTop, m.dims.unitLift], [40 + 6, 16, true, 3], 'the box has the tick room');
  const col = fr.frBuildColumn([row], fl.FL_LEFT, c, false, 0);
  const p = col.items[0].placed;
  assert.strictEqual(p.iconY, p.valueY + p.valueH - 3 - fl.FL_METRICS[0].digitH, 'the unit digit bottoms on the PLOT bottom, not on the time tick ends');
  // time ticks off: no room below, the baseline on the box bottom
  const flat = graphRow({ gfx: { kind: 'graph', w: 40 } });
  flat.gfx = { kind: 'graph', w: 40, sides: 'lrt' };   // ticks above only: nothing below the plot
  const q = fr.frBuildColumn([flat], fl.FL_LEFT, ctx(catFor(flat, '°C')), false, 0).items[0].placed;
  assert.strictEqual(q.iconY, q.valueY + q.valueH - fl.FL_METRICS[0].digitH);
  assert.strictEqual(p.iconX, p.valueX + p.valueW + fl.FL_ICON_GAP, 'left column: after the graph');
  const right = fr.frBuildColumn([row], fl.FL_RIGHT, c, false, 0).items[0].placed;
  assert.strictEqual(right.valueX, right.iconX + right.iconW + fl.FL_ICON_GAP, 'right column: the unit sits towards the centre, the graph at the edge');
  // a custom unit replaces the series' own
  const custom = fr.frMeasureRow(Object.assign({}, row, { unitText: 'deg' }), ctx(catFor(row, '°C')), -1, true);
  assert.strictEqual(custom.fv.unit, 'deg');
  // without Unit beside the value the graph is alone, and the unit's room is not reserved
  const none = fr.frMeasureRow(Object.assign({}, row, { ident: 'none' }), c, -1, true);
  assert.strictEqual(none.dims.iconW, 0);
  // a series unit that is a fraction ("mm/h") is stacked, its bottom on the graph box bottom
  const frac = fr.frMeasureRow(row, ctx(catFor(row, 'mm/h')), -1, true);
  assert.ok(frac.dims.unitTop && !frac.dims.unitInline && frac.dims.iconH > 9);
  // the slot is as tall as the taller of graph and unit
  const tall = fr.frBuildColumn([row], fl.FL_CENTER, ctx(catFor(row, 'mm/h')), false, 0).items[0].placed;
  assert.ok(tall.slotH >= fl.flGfxGraphHeight(fl.FL_METRICS[5].digitH));
});

test('preview: rows, headers and Stacked groups around a graph use the grown box: nothing overlaps', () => {
  const row = graphRow({ ident: 'none', header: { font: 0, text: 'Temp', parts: ['name'] }, gfx: { kind: 'graph', w: 40 } });
  const c = Object.assign(ctx(catFor(row, '°C')), { headerText: (e) => (e.header ? e.header.text : '') });
  const items = fr.frBuildColumn([row, { group: 'vstack', members: [row, row] }, row], fl.FL_LEFT, c, false, 0).items.filter((it) => it.fv && it.fv.gauge);
  assert.strictEqual(items.length, 4);
  const boxes = items.map((it) => it.placed).map((p) => ({ top: p.hasHead ? p.headY : p.valueY, bottom: p.valueY + p.valueH, h: p.valueH }));
  boxes.forEach((b) => assert.strictEqual(b.h, fl.flGfxGraphHeight(fl.FL_METRICS[12].digitH) + 3));
  boxes.sort((a, b) => a.top - b.top);
  for (let i = 1; i < boxes.length; i++) { assert.ok(boxes[i].top >= boxes[i - 1].bottom, 'row ' + i + ' starts below the ticks of the one above'); }
});

test('preview: each tick side adds 3 px on its own side of the box; top ticks do not move the unit baseline off the plot and overlap nothing', () => {
  const dims = (sides) => {
    const row = graphRow({ gfx: Object.assign({ kind: 'graph', w: 40 }, sides === undefined ? {} : { sides }) });
    const d = fr.frMeasureRow(row, ctx(catFor(row, '°C')), -1, true).dims;
    return [d.valueW, d.inkH, d.unitLift];
  };
  const [w0, h0] = dims('');
  assert.deepStrictEqual([undefined, '', 'l', 'r', 'b', 't', 'bt', 'lrbt'].map((s) => { const d = dims(s); return [d[0] - w0, d[1] - h0, d[2]]; }),
    [[6, 3, 3], [0, 0, 0], [3, 0, 0], [3, 0, 0], [0, 3, 3], [0, 3, 0], [0, 6, 3], [6, 6, 3]]);
  const row = graphRow({ ident: 'none', header: { font: 0, text: 'Temp', parts: ['name'] }, gfx: { kind: 'graph', w: 40, sides: 'lrbt' } });
  const c = Object.assign(ctx(catFor(row, '°C')), { headerText: (e) => (e.header ? e.header.text : '') });
  const items = fr.frBuildColumn([row, { group: 'vstack', members: [row, row] }], fl.FL_LEFT, c, false, 0).items.filter((it) => it.fv && it.fv.gauge);
  const boxes = items.map((it) => it.placed).map((p) => ({ top: p.hasHead ? p.headY : p.valueY, bottom: p.valueY + p.valueH })).sort((a, b) => a.top - b.top);
  assert.strictEqual(boxes.length, 3);
  for (let i = 1; i < boxes.length; i++) { assert.ok(boxes[i].top >= boxes[i - 1].bottom, 'row ' + i + ' starts below the one above, its top ticks included'); }
});
