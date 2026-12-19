// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The boolean plugin shape end to end (catalogue letter b, selection shape 'b', On / Off with
// raw 1 / 0, the widget dialog's rows) and the raw field of PluginData for numbers and statistics.
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/pkjs/plugins_parse');
const { buildCatalogue } = require('../src/pkjs/plugins_catalog');
const dlg = require('../src/pkjs/config_widget_dialog');
const { allocatePluginSlots, toStoredSelection } = require('../src/pkjs/plugin_slots_alloc');

const SEL = { plugin: 'P', category: 'phone', item: 'state', property: 'dnd', shape: 'b' };
const envOf = (props) => ({ instances: [{ instanceId: '1', properties: props }] });
const px = Array.from({ length: 23 * 12 }, (_, i) => i % 3);
const b64 = (a) => Buffer.from(a).toString('base64');
const ICON = { icon: { pixels: b64(px), palette: b64([0xc0, 0xff, 0x00]), width: 23, height: 23 } };

test('catalogue: a boolean property gets the letter b', () => {
  const cat = buildCatalogue([{ uuid: 'P', name: 'Phone', sources: [{ category: 'phone', items: ['state'],
    properties: { dnd: ['boolean'], battery: ['numericValue', 'boolean'], icon: ['icon'] } }] }]);
  assert.deepStrictEqual(cat.c[0].p[0].i[0].s, [['dnd', 'b'], ['battery', 'nb'], ['icon', 'i']]);
});

test('selection: shape b survives parse / serialize / stored form, keeps its icon property, drops fmt (a second reading stays)', () => {
  const raw = Object.assign({}, SEL, { iconProperty: 'icon', fmt: { dp: 2 }, property2: 'x' });
  const n = P.normalizeSelection(raw);
  assert.strictEqual(n.shape, 'b');
  assert.strictEqual(n.iconProperty, 'icon');
  assert.strictEqual(n.fmt, undefined);
  assert.strictEqual(n.property2, 'x');
  assert.deepStrictEqual(P.parseSelections(P.serializeSelections([n]))[0], n);
  const row = dlg.cleanSel(raw);
  assert.strictEqual(row.shape, 'b');
  assert.strictEqual(row.iconProperty, 'icon');
  assert.strictEqual(row.fmt, undefined);
  assert.deepStrictEqual(toStoredSelection(row), { category: 'phone', item: 'state', property: 'dnd', property2: 'x', plugin: 'P', shape: 'b', iconProperty: 'icon' });
  assert.ok(P.groupSelections([n])[0].icons, 'the icon property makes the group request icons');
});

test('selection identity: boolean and numeric readings of one property take two slots', () => {
  const num = { plugin: 'P', category: 'phone', item: 'state', property: 'dnd', shape: 'n' };
  assert.notStrictEqual(dlg.selKey(SEL), dlg.selKey(num));
  const row = (sel) => ({ id: 'p', sel, ident: 'none', font: 31 });
  const a = allocatePluginSlots([[row(SEL), row(num)], [row(SEL)], []], []);
  assert.strictEqual(a.selections.length, 2);
  assert.strictEqual(a.selections[0].shape, 'b');
  assert.strictEqual(a.selections[1].shape, undefined);
});

test('resultFor: boolean -> On / Off, no unit, raw 1 / 0; missing or non-boolean -> no data', () => {
  const sel = P.normalizeSelection(SEL);
  assert.deepStrictEqual(P.resultFor(2, sel, envOf({ dnd: { boolean: { value: true } } })), { slot: 2, value: 'On', unit: '', raw: '1' });
  assert.deepStrictEqual(P.resultFor(2, sel, envOf({ dnd: { boolean: { value: false } } })), { slot: 2, value: 'Off', unit: '', raw: '0' });
  assert.deepStrictEqual(P.resultFor(2, sel, envOf({})), P.emptyResult(2));   // absent property: empty
  assert.deepStrictEqual(P.resultFor(2, sel, envOf({ dnd: { boolean: { value: 'yes' } } })), P.noData(2));
  assert.deepStrictEqual(P.resultFor(2, sel, envOf({ dnd: { numericValue: { value: 1 } } })), P.noData(2));
  const rec = P.packPluginData([P.resultFor(2, sel, envOf({ dnd: { boolean: { value: true } } }))]).split('\x1f');
  assert.deepStrictEqual(rec.slice(10, 15), ['2', 'On', '', '0', '1']);
});

test('resultFor: a boolean with an iconProperty carries the icon', () => {
  const sel = P.normalizeSelection(Object.assign({}, SEL, { iconProperty: 'ico' }));
  const r = P.resultFor(0, sel, envOf({ dnd: { boolean: { value: false } }, ico: ICON }));
  assert.strictEqual(r.value, 'Off');
  assert.strictEqual(r.icon.width, 23);
  assert.strictEqual(P.packPluginData([r]).split('\x1f')[3], '1');
  assert.strictEqual(P.resultFor(0, sel, envOf({ dnd: { boolean: { value: true } } })).icon, undefined);
});

test('rawText: plain decimal in milli-units, clamped, no exponent; non-numbers -> empty', () => {
  assert.strictEqual(P.rawText(18.3), '18.3');
  assert.strictEqual(P.rawText(-4), '-4');
  assert.strictEqual(P.rawText(0), '0');
  assert.strictEqual(P.rawText(-0), '0');
  assert.strictEqual(P.rawText(-0.0001), '0');
  assert.strictEqual(P.rawText(1.98512), '1.985');
  assert.strictEqual(P.rawText(0.0005), '0.001');
  assert.strictEqual(P.rawText(1e21), '2147483.647');
  assert.strictEqual(P.rawText(-1e21), '-2147483.648');
  assert.strictEqual(P.rawText(1e-9), '0');
  assert.strictEqual(P.rawText(100), '100');
  assert.strictEqual(P.rawText(NaN), '');
  assert.strictEqual(P.rawText(Infinity), '');
  assert.strictEqual(P.rawText('5'), '');
  assert.strictEqual(P.rawText(undefined), '');
});

test('raw field: numbers keep the unrounded first reading; icon, timestamp and no data have none', () => {
  const sel = P.normalizeSelection({ category: 'c', item: 'i', property: 'a', fmt: { dp: 0 } });
  const r = P.resultFor(0, sel, envOf({ a: { numericValue: { value: 12.5, unit: 'x' } } }));
  assert.strictEqual(r.value, '13');           // displayed rounded (toFixed(0) of 12.5 is "13")
  assert.strictEqual(r.raw, '12.5');           // raw is not
  const two = P.normalizeSelection({ category: 'c', item: 'i', property: 'a', property2: 'b' });
  assert.strictEqual(P.resultFor(0, two, envOf({ a: { numericValue: { value: 3 } }, b: { numericValue: { value: 8 } } })).raw, '3');
  assert.strictEqual(P.resultFor(0, two, envOf({ b: { numericValue: { value: 8 } } })).raw, '');   // first missing: no raw
  const ts = P.normalizeSelection({ category: 'c', item: 'i', property: 'a', shape: 't' });
  assert.strictEqual(P.resultFor(0, ts, envOf({ a: { timestamp: { value: 1781787680 } } })).raw, undefined);
  const rec = P.packPluginData([P.resultFor(0, ts, envOf({ a: { timestamp: { value: 1781787680 } } }))]).split('\x1f');
  assert.deepStrictEqual(rec.slice(0, 5), ['0', 'T00a0hohxp', '', '0', '']);
});

// ---- the widget dialog's rows

const CAT = { v: 2, c: [{ c: 'phone', p: [{ u: 'P', n: 'Phone', i: [{ i: 'state', s: [['dnd', 'b'], ['charging', 'b'], ['battery', 'n'], ['ico', 'i']] }] }] }] };
const prow = (sel, ident) => ({ id: 'p', sel: Object.assign({}, sel), ident: ident || 'none', font: 31 });

test('dialog: boolean readings are listed in Reading and are not offered Decimals / Drop leading digits )', () => {
  const rows = dlg.pluginDetailRows(prow(SEL), CAT);
  const keys = rows.map((r) => r.key);
  assert.deepStrictEqual(keys, ['reading', 'icon', 'refresh']);
  assert.deepStrictEqual(rows[0].options.map((c) => c.label), ['Dnd', 'Charging', 'Battery', 'Ico: Icon']);
  assert.deepStrictEqual(rows[0].options.filter((c) => c.on).map((c) => c.value), ['dnd|b']);
});

test('dialog: a boolean has V alone (no Beside value row), or V / VI / I with an iconProperty (Beside value Icon / Nothing, Show as Value / Icon only)', () => {
  const modes = (sel) => dlg.identModesOf(prow(sel));
  assert.deepStrictEqual(modes(SEL), ['none']);
  assert.strictEqual(dlg.identRow(prow(SEL)), null);
  assert.deepStrictEqual(modes(Object.assign({}, SEL, { iconProperty: 'ico' })), ['icon', 'none', 'iconly']);
  assert.deepStrictEqual(dlg.identRow(prow(Object.assign({}, SEL, { iconProperty: 'ico' }))).chips.map((c) => c.label), ['Icon', 'Nothing']);
  assert.strictEqual(dlg.resolveIdentOf(prow(SEL), 'unit'), 'none');
  assert.strictEqual(dlg.resolveIdentOf(prow(Object.assign({}, SEL, { iconProperty: 'ico' })), 'unit'), 'icon');
});

test('dialog: choosing a boolean reading drops fmt and stat, keeps the second reading; an icon adds I modes, removing it falls back to V', () => {
  const num = prow({ plugin: 'P', category: 'phone', item: 'state', property: 'battery', shape: 'n', property2: 'x', fmt: { dp: 1 } }, 'unit');
  const r = dlg.applyDetail(num, 'reading', 'dnd|b', CAT);
  assert.strictEqual(r.sel.shape, 'b');
  assert.strictEqual(r.sel.fmt, undefined);
  assert.strictEqual(r.sel.property2, 'x');
  assert.strictEqual(r.ident, 'none');
  const withIcon = dlg.applyDetail(r, 'icon', 'ico', CAT);
  assert.strictEqual(withIcon.sel.iconProperty, 'ico');
  assert.strictEqual(withIcon.ident, 'icon');
  const iconly = dlg.applyDetail(withIcon, 'ident', 'iconly', CAT);
  const back = dlg.applyDetail(iconly, 'icon', '', CAT);
  assert.strictEqual(back.sel.iconProperty, undefined);
  assert.strictEqual(back.ident, 'none');
  // and from a boolean back to a number
  assert.strictEqual(dlg.applyDetail(r, 'reading', 'battery|n', CAT).sel.shape, 'n');
});

// ---- Bluetooth (38) as a boolean widget

const { migrateBluetoothRune } = require('../src/pkjs/plugin_slots_alloc');
const { widgetListToPayload } = require('../src/pkjs/widget_list_payload');
const { identModes } = require('../src/pkjs/widget_options');

test('38 offers Value + icon, Value and Icon, with a font; the new default is Value + icon', () => {
  assert.deepStrictEqual(identModes(38), ['icon', 'none', 'iconly']);
  assert.deepStrictEqual(dlg.nativeIdentModes(38), ['icon', 'none', 'iconly']);
  assert.strictEqual(dlg.hasFontRow({ id: 38 }), true);
  assert.strictEqual(dlg.defaultIdentOf({ id: 38 }), 'icon');
});

test('38 payload: Icon sets the icon-only bit, Value + icon / Value do not', () => {
  const row = (ident) => ({ id: 38, ident, font: 31 });
  assert.deepStrictEqual(widgetListToPayload([row('icon'), row('none'), row('iconly')]), [38, 31, 38, 31 | 0x20, 38, 31 | 0x80]);
});

test('saved 38 rows (icon-only before) become Icon once, rows and rotating members; other ids untouched', () => {
  const stored = {
    WidgetList: [{ id: 38, ident: 'icon', font: 31 }, { id: 2, ident: 'icon', font: 31 },
      { rotating: true, interval: 3, members: [{ id: 38, ident: 'icon', font: 5 }, { id: 10, ident: 'icon', font: 31 }] }],
    WidgetListRight: [{ id: 38, ident: 'iconly', font: 31 }],
  };
  assert.strictEqual(migrateBluetoothRune(stored), true);
  assert.strictEqual(stored.WidgetList[0].ident, 'iconly');
  assert.strictEqual(stored.WidgetList[1].ident, 'icon');
  assert.strictEqual(stored.WidgetList[2].members[0].ident, 'iconly');
  assert.strictEqual(stored.WidgetList[2].members[1].ident, 'icon');
  assert.strictEqual(migrateBluetoothRune(stored), false);     // nothing left to change
  assert.strictEqual(migrateBluetoothRune({}), false);
  assert.strictEqual(migrateBluetoothRune(null), false);
  // the watch gets the rune alone, as before
  assert.deepStrictEqual(widgetListToPayload(stored.WidgetList.slice(0, 1)), [38, 31 | 0x80]);
});
