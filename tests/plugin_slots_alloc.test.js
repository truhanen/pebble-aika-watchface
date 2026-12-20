// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Slot allocation at save time (plugin_slots_alloc.ts), the 1.x -> merged-picker migration of
// the stored lists, and the save path from widget lists to the watch payload.

const test = require('node:test');
const assert = require('node:assert');
const { allocatePluginSlots, migrateClaySettings, toStoredSelection } = require('../src/pkjs/plugin_slots_alloc');
const { widgetListToPayload, widgetListIds } = require('../src/pkjs/widget_list_payload');
const { parseSelections, serializeSelections, anyPluginWidget } = require('../src/pkjs/plugins_parse');

const sel = (property, extra) => Object.assign({ plugin: 'W', category: 'weather', item: 'location', property, shape: 'n' }, extra || {});
const prow = (s, ident, font) => ({ id: 'p', sel: s, ident: ident || 'unit', font: font === undefined ? 31 : font });
const nat = (id) => ({ id, ident: 'icon', font: 31 });

test('new selections take the lowest free slots, in list order (centre, left, right)', () => {
  const r = allocatePluginSlots([[prow(sel('a'))], [nat(10), prow(sel('b'))], [prow(sel('c'))]], []);
  assert.deepStrictEqual(r.lists[0], [{ id: 144, ident: 'unit', font: 31 }]);
  assert.deepStrictEqual(r.lists[1], [nat(10), { id: 145, ident: 'unit', font: 31 }]);
  assert.deepStrictEqual(r.lists[2], [{ id: 146, ident: 'unit', font: 31 }]);
  assert.deepStrictEqual(r.selections.map((s) => s.property), ['a', 'b', 'c']);
  assert.strictEqual(r.dropped, 0);
});

test('the same selection placed twice (also in a rotating group) shares one slot', () => {
  const r = allocatePluginSlots([[prow(sel('a'), 'unit', 5), { rotating: true, interval: 2, members: [prow(sel('a'), 'none'), prow(sel('b'))] }],
    [prow(sel('a', { label: 'other label' }))]], []);
  assert.deepStrictEqual(r.lists[0][0], { id: 144, ident: 'unit', font: 5 });
  assert.deepStrictEqual(r.lists[0][1], { rotating: true, interval: 2, members: [{ id: 144, ident: 'none', font: 31 }, { id: 145, ident: 'unit', font: 31 }] });
  assert.strictEqual(r.lists[1][0].id, 144);
  assert.strictEqual(r.selections.length, 2);
});

test('allocation is stable: a selection keeps its previous slot, freed slots are reused lowest-first', () => {
  const prev = [toStoredSelection(sel('a')), toStoredSelection(sel('b')), toStoredSelection(sel('c'))];
  // b removed, d added, a and c moved around
  const r = allocatePluginSlots([[prow(sel('c')), prow(sel('d')), prow(sel('a'))], [], []], prev);
  assert.deepStrictEqual(r.lists[0].map((e) => e.id), [146, 145, 144]);
  assert.deepStrictEqual(r.selections.map((s) => s.property), ['a', 'd', 'c']);
  // gaps are kept as null placeholders so later slots keep their ids
  const r2 = allocatePluginSlots([[prow(sel('c'))], [], []], prev);
  assert.deepStrictEqual(r2.lists[0].map((e) => e.id), [146]);
  assert.deepStrictEqual(r2.selections.map((s) => s && s.property), [null, null, 'c']);
  assert.strictEqual(serializeSelections(r2.selections), JSON.stringify([null, null, toStoredSelection(sel('c'))]));
});

test('equality covers plugin / category / item / instanceId / property / shape / iconProperty', () => {
  const base = sel('temperature', { instanceId: 'u1' });
  const variants = [base, sel('temperature'), sel('temperature', { instanceId: 'u2' }), sel('high', { instanceId: 'u1' }),
    Object.assign({}, base, { shape: 't' }), Object.assign({}, base, { iconProperty: 'condition' }),
    Object.assign({}, base, { plugin: 'X' }), Object.assign({}, base, { item: 'other' }), Object.assign({}, base, { category: 'c2' })];
  const r = allocatePluginSlots([variants.map((v) => prow(v)), [], []], []);
  assert.deepStrictEqual(r.lists[0].map((e) => e.id), variants.map((_, i) => 144 + i));
});

test('a previous slot written in the phone form (shape "icon", no label) matches the row selection', () => {
  const rowSel = sel('condition', { shape: 'i', label: 'WEATHER Condition' });
  const prev = [null, { plugin: 'W', category: 'weather', item: 'location', property: 'condition', shape: 'icon' }];
  const r = allocatePluginSlots([[], [Object.assign(prow(rowSel, 'icon', 5), { ih: 23 })], []], prev);   // Height 23 (the default Height of an icon reading is 25 px, another slot)
  assert.strictEqual(r.lists[1][0].id, 145);
});

test('selections are written in the phone form (plugins_parse round trip)', () => {
  const r = allocatePluginSlots([[], [prow(sel('temperature', { instanceId: 'u1', iconProperty: 'condition', label: 'L' })),
    prow(sel('condition', { shape: 'i' })), prow(sel('starts_at', { shape: 't' }))], []], []);
  const parsed = parseSelections(serializeSelections(r.selections));
  assert.deepStrictEqual(parsed, [
    { plugin: 'W', category: 'weather', item: 'location', instanceId: 'u1', property: 'temperature', iconProperty: 'condition' },
    { plugin: 'W', category: 'weather', item: 'location', property: 'condition', shape: 'icon', px: 25 },   // the default Height of an icon reading: 25
    { plugin: 'W', category: 'weather', item: 'location', property: 'starts_at', shape: 't' }]);
});

test('at most 32 slots: further distinct selections are dropped and their rows become Empty', () => {
  const rows = [];
  for (let i = 0; i < 34; i++) { rows.push(prow(sel('p' + i))); }
  const r = allocatePluginSlots([rows.slice(0, 16), rows.slice(16, 32), rows.slice(32)], []);
  assert.strictEqual(r.selections.length, 32);
  assert.strictEqual(r.dropped, 2);
  assert.deepStrictEqual(r.lists[2], [{ id: 0, ident: 'icon', font: 31 }, { id: 0, ident: 'icon', font: 31 }]);
  assert.strictEqual(r.lists[1][15].id, 175);
});

test('an old selection that is no longer placed frees its slot for a new one', () => {
  const prev = Array.from({ length: 32 }, (_, i) => toStoredSelection(sel('old' + i)));
  const r = allocatePluginSlots([[prow(sel('old5')), prow(sel('new'))], [], []], prev);
  assert.deepStrictEqual(r.lists[0].map((e) => e.id), [149, 144]);
  assert.strictEqual(r.dropped, 0);
});

test('unusable plugin rows and native rows pass through; plain input lists are not mutated', () => {
  const lists = [[{ id: 'p', sel: { category: 'x' }, ident: 'unit', font: 3 }, nat(10)], undefined, [prow(sel('a'))]];
  const copy = JSON.parse(JSON.stringify(lists));
  const r = allocatePluginSlots(lists, []);
  assert.deepStrictEqual(r.lists[0], [{ id: 0, ident: 'icon', font: 3 }, nat(10)]);
  assert.deepStrictEqual(r.lists[1], []);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(lists)), copy);
});

test('save path: rows -> ids 144+slot -> watch payload, placed-id derivation, plugin_selections', () => {
  const lists = [[nat(35)], [prow(sel('temperature', { iconProperty: 'condition' }), 'icon', 5), nat(10),
    { rotating: true, interval: 3, members: [prow(sel('high')), nat(12)] }], [prow(sel('condition', { shape: 'i' }), 'icon')]];
  const r = allocatePluginSlots(lists, []);
  assert.deepStrictEqual(widgetListToPayload(r.lists[0]), [35, 31]);
  assert.deepStrictEqual(widgetListToPayload(r.lists[1]), [144, 5, 10, 31, 255, 2, 3, 145, 0x40 | 31, 12, 31]);
  assert.deepStrictEqual(widgetListToPayload(r.lists[2]), [146, 31]);
  const ids = widgetListIds(r.lists[0]).concat(widgetListIds(r.lists[1]), widgetListIds(r.lists[2]));
  assert.ok(anyPluginWidget(ids));
  assert.ok(!anyPluginWidget(widgetListIds(allocatePluginSlots([[nat(10)], [], []], []).lists[0])));
  assert.strictEqual(parseSelections(serializeSelections(r.selections)).length, 3);
});

test('an unallocated plugin row would be dropped by the payload encoder (ids come only from the allocator)', () => {
  assert.deepStrictEqual(widgetListToPayload([prow(sel('a'))]), []);
});

// ------------------------------------------------------------------------ migration

test('migrateClaySettings: 1.x rows 144+n become plugin rows of PluginList[n]; PluginList removed', () => {
  const stored = {
    WidgetList: [{ id: 144, ident: 'unit', font: 5 }, nat(10), { rotating: true, interval: 3, members: [{ id: 145, ident: 'icon', font: 31 }, nat(12)] }],
    WidgetListCenter: [{ id: 146, ident: 'unit', font: 31 }],
    WidgetListRight: [nat(2)],
    PluginList: [{ plugin: 'W', category: 'weather', item: 'location', property: 'temperature' },
      { plugin: 'W', category: 'weather', item: 'location', property: 'condition', shape: 'icon' }, null],
    PluginCatalog: '{}',
  };
  assert.ok(migrateClaySettings(stored, []));
  assert.strictEqual(stored.PluginList, undefined);
  assert.strictEqual(stored.PluginCatalog, '{}');
  assert.strictEqual(stored.WidgetList[0].id, 'p');
  assert.strictEqual(stored.WidgetList[0].sel.property, 'temperature');
  assert.strictEqual(stored.WidgetList[0].font, 5);
  assert.strictEqual(stored.WidgetList[2].members[0].sel.shape, 'i');
  assert.strictEqual(stored.WidgetListCenter[0].id, 0, 'slot 2 had no selection -> Empty');
  assert.deepStrictEqual(stored.WidgetListRight, [nat(2)]);
  assert.ok(!migrateClaySettings(stored, []), 'idempotent');
});

test('migrateClaySettings falls back to plugin_selections without a PluginList', () => {
  const stored = { WidgetList: [{ id: 145, ident: 'unit', font: 31 }] };
  const sels = parseSelections(JSON.stringify([null, { plugin: 'W', category: 'weather', item: 'location', property: 'high' }]));
  assert.ok(migrateClaySettings(stored, sels));
  assert.strictEqual(stored.WidgetList[0].sel.property, 'high');
  assert.ok(!migrateClaySettings({}, []));
  assert.ok(!migrateClaySettings(null, []));
});

test('first save after the update keeps the old slots (migration + allocation round trip)', () => {
  const old = [{ plugin: 'W', category: 'weather', item: 'location', property: 'temperature' }, null,
    { plugin: 'W', category: 'weather', item: 'location', property: 'condition', shape: 'icon' },
    { plugin: 'W', category: 'weather', item: 'location', property: 'high' }];
  const stored = { WidgetList: [{ id: 143 + 4, ident: 'unit', font: 31 }, { id: 144, ident: 'icon', font: 31 }, { id: 146, ident: 'icon', font: 31, ih: 23 }] };   // the icon at Height 23 keeps its slot
  migrateClaySettings(stored, parseSelections(JSON.stringify(old)));
  const r = allocatePluginSlots([[], stored.WidgetList, []], parseSelections(JSON.stringify(old)));
  assert.deepStrictEqual(r.lists[1].map((e) => e.id), [147, 144, 146], 'the same ids the 1.x list had');
  assert.deepStrictEqual(r.selections.map((s) => s && s.property), ['temperature', null, 'condition', 'high']);
});

test('widgets of one reading with different refresh share a slot; the slot stores the shortest refresh', () => {
  const r = allocatePluginSlots([[prow(sel('a', { refresh: 20 })), prow(sel('a', { refresh: 7 }))], [prow(sel('a', { refresh: 30 }))]], []);
  assert.strictEqual(r.selections.length, 1);
  assert.strictEqual(r.selections[0].refresh, 7);
  assert.strictEqual(r.selections[0].refreshDef, undefined);
  assert.deepStrictEqual(r.lists[1][0].id, 144);
  const m = allocatePluginSlots([[prow(sel('a', { refresh: 20 })), prow(sel('a'))]], []);
  assert.strictEqual(m.selections.length, 1);
  assert.strictEqual(m.selections[0].refresh, 20);
  assert.strictEqual(m.selections[0].refreshDef, true);
  const d = allocatePluginSlots([[prow(sel('a')), prow(sel('a'))]], []);
  assert.strictEqual(d.selections[0].refresh, undefined);
  assert.strictEqual(d.selections[0].refreshDef, undefined);
});

test('changing only a refresh keeps the slot', () => {
  const first = allocatePluginSlots([[prow(sel('b')), prow(sel('a'))]], []);
  const again = allocatePluginSlots([[prow(sel('a', { refresh: 9 })), prow(sel('b'))]], first.selections);
  assert.deepStrictEqual(again.selections.map((s) => s.property), ['b', 'a']);
  assert.strictEqual(again.selections[1].refresh, 9);
});

test('an hstack of readings of two different items is not fused: two slots, the group stays for the watch', () => {
  const row = (item, property) => ({ id: 'p', sel: { plugin: 'W', category: 'weather', item, property, shape: 'n' }, ident: 'unit', font: 31 });
  const r = allocatePluginSlots([[{ group: 'hstack', delim: 1, members: [row('location', 'low'), row('other', 'high')] }]], []);
  assert.strictEqual(r.selections.length, 2);
  assert.deepStrictEqual(widgetListToPayload(r.lists[0]), [255, 2, (1 << 5) | (2 << 3) | 3, 144, 0x5f, 145, 0x5f]);
});
