// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The row model of line graphs (the dialog's UI comes later): sel.shape 'g' + sel.graph, the row's gfx {kind: 'graph', w?}, the identity
// of the reading, the shared 16-record cap with the bars, the slot allocation and the WidgetGfx record.
const { test } = require('node:test');
const assert = require('node:assert');
const { mount, SAMPLE_CATALOGUE, WEATHER } = require('./widget_list_harness');
const dlg = require('../src/pkjs/config_widget_dialog');
const { allocatePluginSlots } = require('../src/pkjs/plugin_slots_alloc');
const { widgetGfxToPayload } = require('../src/pkjs/widget_list_payload');

const w = (id, extra) => Object.assign({ id, ident: 'icon', font: 31 }, extra || {});
const RAIN = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'g', graph: { hours: 12 } };
const graphRow = (sel, gfx) => ({ id: 'p', sel: sel || RAIN, ident: 'none', font: 31, gfx: gfx || { kind: 'graph' } });

test('cleanSel: shape g keeps a clean graph (hours always); a count or stack reading cannot be a graph', () => {
  assert.deepStrictEqual(dlg.cleanSel(Object.assign({}, RAIN, { graph: undefined })).graph, { hours: 24 });
  assert.deepStrictEqual(dlg.cleanSel(Object.assign({}, RAIN, { graph: { hours: '6', back: '2', min: '1,5', max: 9 } })).graph, { hours: 6, back: 2, min: 1.5, max: 9 });
  const s = dlg.cleanSel(Object.assign({}, RAIN, { stat: { fn: 'hi', hours: 3 }, fmt: { dp: 2 }, iconProperty: 'icon', property2: 'x' }));
  assert.strictEqual(s.stat, undefined);
  assert.strictEqual(s.fmt, undefined);
  assert.strictEqual(s.iconProperty, undefined);
  assert.strictEqual(s.property2, undefined);
  assert.strictEqual(dlg.cleanSel(Object.assign({}, RAIN, { property: dlg.COUNT_PROPERTY })).shape, 'n');
  assert.strictEqual(dlg.normShape('g'), 'g');
});

test('selKey: the window and the range are part of the identity of a graph; a number of the same reading is another slot', () => {
  const key = (g) => dlg.selKey(dlg.cleanSel(Object.assign({}, RAIN, { graph: g })));
  const keys = [{ hours: 12 }, { hours: 24 }, { hours: 12, back: 6 }, { hours: 12, min: 0 }, { hours: 12, max: 0 }, { hours: 12, min: 0, max: 5 }].map(key);
  assert.strictEqual(new Set(keys).size, keys.length);
  assert.strictEqual(key({ hours: 12, back: 6, extra: 1 }), key({ hours: 12, back: 6 }));
  assert.notStrictEqual(key({ hours: 12 }), dlg.selKey(Object.assign({}, dlg.cleanSel(RAIN), { shape: 'n', graph: undefined })));
});

test('a graph is alarmable (the current point) and is no bar', () => {
  assert.strictEqual(dlg.alarmKind(graphRow()), 'n');
  assert.strictEqual(dlg.isGraphRow(graphRow()), true);
  assert.strictEqual(dlg.isGraphRow({ id: 'p', sel: Object.assign({}, RAIN, { shape: 'n' }) }), false);
  assert.strictEqual(dlg.gfxCapable(graphRow()), false, 'Show as Bar is not offered on a graph reading');
});

test('cleanGfx: a graph keeps only its width (16..120); a bar keeps its flags and range', () => {
  assert.deepStrictEqual(dlg.cleanGfx({ kind: 'graph', w: 500, horiz: true, battery: true, min: 3, max: 4 }, true, true), { kind: 'graph', w: 120 });
  assert.deepStrictEqual(dlg.cleanGfx({ kind: 'graph', w: 3 }, true, true), { kind: 'graph', w: 16 });
  assert.deepStrictEqual(dlg.cleanGfx({ kind: 'graph' }, true, true), { kind: 'graph' });
  assert.strictEqual(dlg.cleanGfx({ kind: 'graph' }, true, false), null, 'plugin rows only');
  assert.deepStrictEqual(dlg.cleanGfx({ kind: 'bar', horiz: true, min: 1, max: 2 }, true, true), { kind: 'bar', horiz: true, min: 1, max: 2 });
});

test('bars and graphs share the 16 records: countBars counts both, a Side by side member neither', () => {
  const bar = w(2, { gfx: { kind: 'bar' } });
  assert.strictEqual(dlg.countBars([bar, graphRow(), w(2)]), 2);
  assert.strictEqual(dlg.countBars([{ group: 'hstack', members: [graphRow(), bar] }, { group: 'vstack', members: [graphRow(), bar] }]), 2);
  assert.strictEqual(dlg.countBars([graphRow(Object.assign({}, RAIN, { shape: 'n', graph: undefined }))]), 0, 'a number row with a stray graph record is no graph');
});

test('the widget list keeps a graph row, gives a graph reading its record, drops a graph record on a number and a bar record on a graph', () => {
  const num = { id: 'p', sel: Object.assign({}, RAIN, { shape: 'n', graph: undefined }), ident: 'unit', font: 31 };
  const m = mount([graphRow(RAIN, { kind: 'graph', w: 60, horiz: true }), { id: 'p', sel: RAIN, ident: 'none', font: 31 },
    Object.assign({}, num, { gfx: { kind: 'graph' } }), { id: 'p', sel: RAIN, ident: 'none', font: 31, gfx: { kind: 'bar' } }], { catalogue: SAMPLE_CATALOGUE });
  const v = m.value();
  assert.deepStrictEqual(v[0].gfx, { kind: 'graph', w: 60 });
  assert.deepStrictEqual(v[1].gfx, { kind: 'graph' });
  assert.strictEqual(v[2].gfx, undefined);
  assert.deepStrictEqual(v[3].gfx, { kind: 'graph' });
  assert.deepStrictEqual(v[0].sel.graph, { hours: 12 });
});

test('allocatePluginSlots: a graph takes its own slot (stored as shape g + graph) and keeps its record; a graph reading without one gets it', () => {
  const lists = [[], [graphRow(RAIN, { kind: 'graph', w: 60 }), { id: 'p', sel: Object.assign({}, RAIN, { graph: { hours: 6 } }), ident: 'none', font: 31 }, { id: 'p', sel: Object.assign({}, RAIN, { shape: 'n', graph: undefined }), ident: 'unit', font: 31 }], []];
  const a = allocatePluginSlots(lists, []);
  assert.strictEqual(a.dropped, 0);
  assert.strictEqual(a.selections.length, 3);
  assert.deepStrictEqual(a.selections[0].graph, { hours: 12 });
  assert.strictEqual(a.selections[0].shape, 'g');
  assert.deepStrictEqual(a.selections[1].graph, { hours: 6 });
  assert.strictEqual(a.selections[2].shape, undefined);
  assert.deepStrictEqual(a.lists[1][0].gfx, { kind: 'graph', w: 60 });
  assert.deepStrictEqual(a.lists[1][1].gfx, { kind: 'graph' });
  assert.strictEqual(a.lists[1][2].gfx, undefined);
  const bytes = widgetGfxToPayload(a.lists);
  assert.strictEqual(bytes.length, 2 * 14);
  assert.deepStrictEqual(bytes.slice(0, 14), [1, 0, 2, 28, 60, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepStrictEqual(bytes.slice(14, 20), [1, 1, 2, 28, 0, 0]);
});
