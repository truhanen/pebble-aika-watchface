// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The built-in weather was dropped in 2.0: 1.x weather widgets (ids 7, 8, 13, 37, 40..44) in the
// saved config become plugin rows bound to the phone's Weather plugin, the Clay default, the
// seeded plugin_selections and the watch default all name the same two plugin slots, and a
// series statistic ('s' shape) survives load / save and is computed from the series (series_stat.test.js).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { migrateLegacyEntry, migrateLegacyList, cleanSel, selKey, selLabel, statLabel } = require('../src/pkjs/config_widget_dialog');
const { allocatePluginSlots, migrateClaySettings, toStoredSelection } = require('../src/pkjs/plugin_slots_alloc');
const { widgetListToPayload } = require('../src/pkjs/widget_list_payload');
const { parseSelections, serializeSelections, normalizeSelection, groupSelections, resultFor, packPluginData } = require('../src/pkjs/plugins_parse');
const { defaultPluginSelections, weatherRow, WEATHER_PLUGIN_UUID } = require('../src/pkjs/plugin_defaults');
const configArr = require('../src/pkjs/config_clay');

const UUID = '00000000-0000-0000-0001-000000000002';
const wsel = (property, shape, extra) => Object.assign({ plugin: UUID, category: 'weather', item: 'location', property, shape }, extra || {});
const old = (id, ident, font) => ({ id, ident: ident || 'icon', font: font === undefined ? 31 : font });

test('the Weather plugin uuid is the phone app built-in one', () => {
  assert.strictEqual(WEATHER_PLUGIN_UUID, UUID);
});

test('migration table: 7 not iconly -> temperature + condition icon, ident kept', () => {
  ['icon', 'unit', 'none'].forEach((ident) => {
    const r = migrateLegacyEntry(old(7, ident, 5), []);
    assert.deepStrictEqual(r, { id: 'p', sel: wsel('temperature', 'n', { iconProperty: 'condition', label: 'WEATHER Temperature' }), ident, font: 5 });
    assert.strictEqual(r.sel.instanceId, undefined, 'no instanceId = the first instance');
  });
});

test('migration table: 7 iconly and 37 -> the condition icon', () => {
  const want = (font) => ({ id: 'p', sel: wsel('condition', 'i', { label: 'WEATHER Condition' }), ident: 'iconly', font });
  assert.deepStrictEqual(migrateLegacyEntry(old(7, 'iconly', 6), []), want(6));
  assert.deepStrictEqual(migrateLegacyEntry(old(37, 'icon', 4), []), want(4));
  assert.deepStrictEqual(migrateLegacyEntry(old(37, 'none', 31), []), want(31));
});

test('migration table: 8 -> low + second high, 13 -> uv_index (identifier: unit / none kept, icon falls to unit)', () => {
  assert.deepStrictEqual(migrateLegacyEntry(old(8, 'none'), []),
    { id: 'p', sel: wsel('low', 'n', { property2: 'high', label: 'WEATHER Low/High' }), ident: 'none', font: 31 });
  assert.deepStrictEqual(migrateLegacyEntry(old(8, 'icon'), []).ident, 'unit');
  assert.deepStrictEqual(migrateLegacyEntry(old(8, 'iconly'), []).ident, 'unit');
  assert.deepStrictEqual(migrateLegacyEntry(old(13, 'unit', 9), []),
    { id: 'p', sel: wsel('uv_index', 'n', { label: 'WEATHER UV index' }), ident: 'unit', font: 9 });
});

test('migration table: 44 -> the "STAT hi rain 12 h" preset without a plugin; 40..43 -> EMPTY', () => {
  const r = migrateLegacyEntry(old(44, 'unit', 3), []);
  assert.deepStrictEqual(r, { id: 'p', sel: { category: 'weather', item: 'location', property: 'hourly_precipitation_amount', shape: 's',
    stat: { fn: 'hi', hours: 12 }, label: 'STAT hi rain 12 h' }, ident: 'unit', font: 3 });
  assert.strictEqual(r.sel.plugin, undefined);
  assert.strictEqual(statLabel(r.sel), 'STAT hi rain 12 h');
  assert.strictEqual(selLabel(r.sel, null), 'STAT hi rain 12 h');
  [40, 41, 42, 43].forEach((id) => assert.deepStrictEqual(migrateLegacyEntry(old(id, 'unit', 7), []), { id: 0, font: 7 }));
});

test('migration leaves other rows alone and is idempotent', () => {
  const keep = [old(10), old(0), old(2, 'unit'), { id: 'p', sel: wsel('temperature', 'n'), ident: 'unit', font: 31 }];
  const r = migrateLegacyList(keep, []);
  assert.strictEqual(r.changed, false);
  const mixed = migrateLegacyList([old(7, 'none'), { rotating: true, interval: 3, members: [old(13, 'unit'), old(10)] }, old(40)], []);
  assert.strictEqual(mixed.changed, true);
  assert.strictEqual(migrateLegacyList(mixed.list, []).changed, false);
  assert.strictEqual(mixed.list[1].members[0].sel.property, 'uv_index');
  assert.strictEqual(mixed.list[2].id, 0);
});

test('migrateClaySettings (phone, at ready / showConfiguration) migrates all three lists and rotating members', () => {
  const stored = { WidgetListCenter: [old(30)], WidgetList: [old(7, 'iconly'), old(7, 'none'), old(8, 'unit'), old(42)],
    WidgetListRight: [{ rotating: true, interval: 3, members: [old(44, 'unit'), old(37)] }, old(12)] };
  assert.strictEqual(migrateClaySettings(stored, []), true);
  assert.deepStrictEqual(stored.WidgetListCenter, [old(30)]);
  assert.deepStrictEqual(stored.WidgetList.map((e) => e.id), ['p', 'p', 'p', 0]);
  assert.deepStrictEqual(stored.WidgetList.slice(0, 3).map((e) => e.sel.property + '/' + e.ident), ['condition/iconly', 'temperature/none', 'low/unit']);
  assert.deepStrictEqual(stored.WidgetListRight[0].members.map((e) => e.sel.property), ['hourly_precipitation_amount', 'condition']);
  assert.strictEqual(migrateClaySettings(stored, []), false, 'idempotent');
});

test('after the migration the save path gives every selection a slot and the watch gets plain ids', () => {
  const stored = { WidgetListCenter: [], WidgetList: [old(7, 'iconly'), old(7, 'none', 5), old(13, 'unit'), old(44, 'unit'), old(41)], WidgetListRight: [old(37)] };
  migrateClaySettings(stored, []);
  const r = allocatePluginSlots([stored.WidgetListCenter, stored.WidgetList, stored.WidgetListRight], []);
  // condition (twice: 7 iconly and 37) shares a slot; temperature, uv_index and the statistic follow
  assert.deepStrictEqual(r.lists[1].map((e) => e.id), [144, 145, 146, 147, 0]);
  assert.strictEqual(r.lists[2][0].id, 144);
  assert.deepStrictEqual(widgetListToPayload(r.lists[1]), [144, 0x80 | 31, 145, 0x20 | 5, 146, 0x40 | 31, 147, 0x40 | 31, 0, 31]);   // the condition icon row keeps its icon-only bit
  assert.strictEqual(r.dropped, 0);
  const s = r.selections;
  assert.deepStrictEqual(s[0], { plugin: UUID, category: 'weather', item: 'location', property: 'condition', shape: 'icon', px: 25 });   // an icon alone in the default font: 2XL Leco 36
  assert.deepStrictEqual(s[1], { plugin: UUID, category: 'weather', item: 'location', property: 'temperature', iconProperty: 'condition' });
  assert.deepStrictEqual(s[3], { category: 'weather', item: 'location', property: 'hourly_precipitation_amount', shape: 's', stat: { fn: 'hi', hours: 12 } });
  // ...and the stored form round-trips through plugin_selections, statistic included
  assert.deepStrictEqual(parseSelections(serializeSelections(s)), s);
});

test('a statistic selection survives cleanSel and keeps its identity; a bad statistic is dropped', () => {
  const sel = { category: 'weather', item: 'location', property: 'hourly_precipitation_amount', shape: 's', stat: { fn: 'hi', hours: '12' } };
  assert.deepStrictEqual(cleanSel(sel).stat, { fn: 'hi', hours: 12 });
  assert.notStrictEqual(selKey(sel), selKey(Object.assign({}, sel, { stat: { fn: 'lo', hours: 12 } })));
  assert.notStrictEqual(selKey(sel), selKey(Object.assign({}, sel, { stat: { fn: 'hi', hours: 6 } })));
  assert.strictEqual(cleanSel(Object.assign({}, sel, { stat: { fn: 'median', hours: 12 } })), null);
  assert.strictEqual(cleanSel(Object.assign({}, sel, { stat: { fn: 'hi', hours: 745 } })), null);
  assert.deepStrictEqual(cleanSel(Object.assign({}, sel, { stat: { fn: 'nth', hours: 49 } })).stat, { fn: 'nth', hours: 49 });
  assert.strictEqual(cleanSel(Object.assign({}, sel, { stat: undefined })), null);
  assert.strictEqual(normalizeSelection(Object.assign({}, sel, { stat: { fn: 'hi', hours: 0 } })), null);
});

test('a statistic slot is subscribed like any selection (no plugin uuid = the preferred source) and reads "--" without a series', () => {
  const sel = normalizeSelection({ category: 'weather', item: 'location', property: 'hourly_precipitation_amount', shape: 's', stat: { fn: 'hi', hours: 12 } });
  assert.ok(sel);
  const g = groupSelections([sel]);
  assert.strictEqual(g.length, 1);
  assert.strictEqual(g[0].plugin, undefined);
  assert.deepStrictEqual(g[0].properties, ['hourly_precipitation_amount']);
  const env = { instances: [{ instanceId: '1', properties: { hourly_precipitation_amount: { numericValue: { value: 3, unit: 'mm' } } } }] };
  assert.deepStrictEqual(resultFor(0, sel, env), { slot: 0, value: '--', unit: '' });
  const packed = packPluginData([]).split('\x1f');
  assert.deepStrictEqual(packed.slice(0, 5), ['0', '--', '', '0', '']);
  // mixed with a real selection of the same source (the plugin-less preset and a plugin-bound one are separate groups)
  const real = normalizeSelection(wsel('temperature', 'n'));
  const groups = groupSelections([real, sel]);
  assert.strictEqual(groups.length, 2);
});

test('1.x widget 44 migrates to the preset, which now produces a real value from a fake series', () => {
  const row = migrateLegacyEntry(old(44, 'unit', 3), []);
  assert.strictEqual(row.sel.plugin, undefined);
  const stored = toStoredSelection(row.sel);
  const sel = normalizeSelection(stored);
  const NOW = 1000000;
  const env = { instances: [{ instanceId: '1', properties: { hourly_precipitation_amount: { series: { start: NOW - 1800, stepSec: 3600,
    numericValue: { values: [0.2, 1.5, 0.4, 3.1], unit: 'mm' } } } } }] };
  assert.deepStrictEqual(resultFor(0, sel, env, NOW), { slot: 0, value: '3.1', unit: 'mm\x1ehi/12h', raw: '3.1' });
});

// ------------------------------------------------------------ defaults consistency

test('defaults: Clay left list = allocated plugin_selections = C default ids 144 / 145', () => {
  const lists = configArr.reduce((acc, e) => acc.concat(e.items || [e]), []).filter((i) => i.type === 'widgetList');
  const left = lists.find((l) => l.messageKey === 'WidgetList').defaultValue;
  const center = lists.find((l) => l.messageKey === 'WidgetListCenter').defaultValue;
  const right = lists.find((l) => l.messageKey === 'WidgetListRight').defaultValue;
  assert.deepStrictEqual(left[0], Object.assign(weatherRow('condition', 'i', 'iconly'), { font: 12 }));   // 2XL Leco 36
  assert.deepStrictEqual(left[1], weatherRow('temperature', 'n', 'none'));
  // what the first config save would send...
  const r = allocatePluginSlots([center, left, right], defaultPluginSelections().map((s) => normalizeSelection(s)));
  assert.deepStrictEqual(r.lists[1].slice(0, 2).map((e) => e.id), [144, 145]);
  // ...with the slots the seeded plugin_selections already have (nothing moves on the first save)
  assert.deepStrictEqual(r.selections, defaultPluginSelections());
  assert.deepStrictEqual(parseSelections(JSON.stringify(defaultPluginSelections())).map((s) => toStoredSelection(cleanSel(Object.assign({}, s, { shape: s.shape === 'icon' ? 'i' : (s.shape || 'n') })))),
    defaultPluginSelections());
  // the watch default (src/c/settings.c LEFT[]): ids 144 / 145, the icon alone, then the value only
  const c = fs.readFileSync(path.join(__dirname, '..', 'src', 'c', 'settings.c'), 'utf8');
  const m = /LEFT\[\] = \{\s*WL_PLUGIN_WID_BASE,\s*ICON_FONT \| WL_FLAG_ICONONLY,\s*WL_PLUGIN_WID_BASE \+ 1,\s*VALUE_ONLY,/.exec(c);
  assert.ok(m, 'settings.c LEFT[] must start with the plugin slots 0 / 1: condition icon, temperature value only');
  const payload = widgetListToPayload(r.lists[1]);
  assert.deepStrictEqual([payload[0], payload[2]], [144, 145]);
  assert.strictEqual(payload[3], 0x20 | 31, 'temperature: value only, like VALUE_ONLY in C');
});

test("the 'ready' handler seeds plugin_selections with the defaults when none are stored", () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'src', 'pkjs', 'index.js'), 'utf8');
  const start = js.indexOf("addEventListener('ready'");
  const ready = js.slice(start, js.indexOf('addEventListener(', start + 10));
  assert.ok(/getItem\('plugin_selections'\) === null/.test(ready));
  assert.ok(ready.indexOf('defaultPluginSelections') !== -1);
});

// ---- the first 2.0 betas stored the rain preset reading hourly_precipitation (the probability %);
// Weather plugins send mm in hourly_precipitation_amount.
const OLD_RAIN = () => ({ category: 'weather', item: 'location', property: 'hourly_precipitation', shape: 's', stat: { fn: 'hi', hours: 12 }, label: 'STAT hi rain 12 h' });
const NEW_RAIN = () => Object.assign(OLD_RAIN(), { property: 'hourly_precipitation_amount' });

test('a saved old rain preset row migrates to the amount property (idempotent, label and format kept)', () => {
  const row = { id: 'p', sel: Object.assign(OLD_RAIN(), { fmt: { dp: 1 } }), ident: 'unit', font: 31 };
  const r = migrateLegacyEntry(row, []);
  assert.strictEqual(r.sel.property, 'hourly_precipitation_amount');
  assert.strictEqual(r.sel.label, 'STAT hi rain 12 h');
  assert.deepStrictEqual(r.sel.fmt, { dp: 1 });
  assert.strictEqual(row.sel.property, 'hourly_precipitation', 'the input is not mutated');
  assert.strictEqual(migrateLegacyEntry(r, []), r, 'idempotent: nothing to change');
  // other precipitation rows are not touched: with a plugin, another statistic, another window
  const keep = [Object.assign(OLD_RAIN(), { plugin: UUID }), Object.assign(OLD_RAIN(), { stat: { fn: 'lo', hours: 12 } }),
    Object.assign(OLD_RAIN(), { stat: { fn: 'hi', hours: 6 } })];
  keep.forEach((sel) => { const e = { id: 'p', sel, ident: 'unit', font: 31 }; assert.strictEqual(migrateLegacyEntry(e, []), e); });
});

test('migrateClaySettings moves old rain rows (also rotating members) to the amount property, once', () => {
  const stored = { WidgetList: [{ id: 'p', sel: OLD_RAIN(), ident: 'unit', font: 31 }],
    WidgetListRight: [{ rotating: true, interval: 3, members: [{ id: 'p', sel: OLD_RAIN(), ident: 'unit', font: 31 }] }] };
  assert.strictEqual(migrateClaySettings(stored, []), true);
  assert.deepStrictEqual(stored.WidgetList[0].sel, NEW_RAIN());
  assert.deepStrictEqual(stored.WidgetListRight[0].members[0].sel, NEW_RAIN());
  assert.strictEqual(migrateClaySettings(stored, []), false);
});

test('the old rain preset is still labelled "STAT hi rain 12 h"; the preset selection reads the amount', () => {
  assert.strictEqual(statLabel(OLD_RAIN()), 'STAT hi rain 12 h');
  assert.strictEqual(statLabel(NEW_RAIN()), 'STAT hi rain 12 h');
  assert.strictEqual(require('../src/pkjs/config_widget_dialog').PRESET_SEL.property, 'hourly_precipitation_amount');
});
