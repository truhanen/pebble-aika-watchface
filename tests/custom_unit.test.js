// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Custom unit text, the phone side: the row model (`unitText`, a Side by side group's `unitText`), its clean-up, the WidgetUnits bytes,
// the plugin PluginData unit, the fused Side by side, the dialog's Unit rows, the group's Unit field and the face preview. The watch
// side is tests/test_unit_list.c.
const { test } = require('node:test');
const assert = require('node:assert');
const { mount, SAMPLE_CATALOGUE, WEATHER } = require('./widget_list_harness');
const dlg = require('../src/pkjs/config_widget_dialog');
const { widgetUnitRecords, widgetUnitsToPayload, widgetListToPayload } = require('../src/pkjs/widget_list_payload');
const { applyWidgetLists } = require('../src/pkjs/config_apply');
const { buildConfigDict } = require('../src/pkjs/config_dict');
const { splitConfigDict, NO_UNITS, dictBytes, PACK_LIMIT } = require('../src/pkjs/config_send');
const { allocatePluginSlots } = require('../src/pkjs/plugin_slots_alloc');
const parse = require('../src/pkjs/plugins_parse');
const fr = require('../src/pkjs/face_render');
const fl = require('../src/pkjs/face_layout');
const fv = require('../src/pkjs/face_values');

const w = (id, extra) => Object.assign({ id, ident: 'unit', font: 31 }, extra || {});
const grp = (group, members, extra) => Object.assign({ group, interval: 3, delim: 0, members }, extra || {});
const TEMP = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' };
const LOW = Object.assign({}, TEMP, { property: 'low' });
const HIGH = Object.assign({}, TEMP, { property: 'high' });
const plug = (sel, extra) => Object.assign({ id: 'p', sel, ident: 'unit', font: 31 }, extra || {});
const open = (value, opts) => { const m = mount(value, Object.assign({ catalogue: SAMPLE_CATALOGUE }, opts || {})); return { m, d: m.open(0) }; };
const store = () => ({ m: {}, getItem(k) { return k in this.m ? this.m[k] : null; }, setItem(k, v) { this.m[k] = String(v); } });

test('cleanUnitText: like a custom header text, cut at whole characters to 11 UTF-8 bytes', () => {
  assert.strictEqual(dlg.cleanUnitText('  km/h '), 'km/h');
  assert.strictEqual(dlg.cleanUnitText('  km/h ', true), '  km/h ');
  assert.strictEqual(dlg.cleanUnitText('a\tb\nc\u0001d\u{1F600}e'), 'a b cde', 'tabs / newlines are spaces, control characters and emoji go');
  assert.strictEqual(dlg.cleanUnitText('°C'), '°C');
  assert.strictEqual(dlg.cleanUnitText('12345678901234'), '12345678901');
  assert.strictEqual(dlg.cleanUnitText('ääääää'), 'äääää', '5 two-byte characters = 10 bytes; a sixth would be 12');
  assert.strictEqual(dlg.cleanUnitText(null), '');
  assert.strictEqual(dlg.cleanUnitText(7), '7');
  assert.strictEqual(dlg.UNIT_TEXT_MAX_BYTES, 11);
  assert.match(dlg.unitTextWarning('Ж'), /Ж/, 'a glyph the 3XS font does not draw is named');
  assert.strictEqual(dlg.unitTextWarning('km/h'), '');
});

test('rowUnitText: only while the unit is the identifier (and no bar); a fused Side by side row counts; an older group unit moves to the last member', () => {
  assert.strictEqual(dlg.rowUnitText(w(10, { unitText: 'x' })), 'x');
  assert.strictEqual(dlg.rowUnitText(w(10, { unitText: 'x', ident: 'icon' })), '');
  assert.strictEqual(dlg.rowUnitText(w(10, { unitText: 'x', ident: 'none' })), '');
  assert.strictEqual(dlg.rowUnitText(w(10, { unitText: 'x', gfx: { kind: 'bar' } })), '', 'a bar has no unit');
  assert.strictEqual(dlg.rowUnitText(w(0, { unitText: 'x' })), '');
  assert.strictEqual(dlg.rowUnitText(w(10, { unitText: '' })), '');
  assert.strictEqual(dlg.rowUnitText(w(10)), '');
  // an older Side by side group's own unit becomes the last member's custom unit (as a Unit identifier), when it has none
  const mig = dlg.migratedMembers(grp('hstack', [w(2, { ident: 'icon' }), w(10, { ident: 'icon' })], { unitText: ' C ' }));
  assert.deepStrictEqual([mig[0].unitText, mig[1].unitText, mig[1].ident], [undefined, 'C', 'unit']);
  assert.strictEqual(dlg.migratedMembers(grp('hstack', [w(2), w(10, { unitText: 'mm' })], { unitText: 'C' }))[1].unitText, 'mm', 'its own text wins');
  assert.strictEqual(dlg.migratedMembers(grp('vstack', [w(2), w(10)], { unitText: 'C' }))[1].unitText, undefined, 'Side by side only');
  assert.strictEqual(dlg.migratedMembers(grp('hstack', [w(2), w(10)]))[1].unitText, undefined);
});

test('WidgetUnits bytes: [list][slot | member << 4][len][utf8]; a member of a group; there is no group record any more (the last member text is the group one unit)', () => {
  const lists = [[w(30, { ident: 'none' }), w(35, { unitText: 'h' })], [w(10, { unitText: 'kävely' }), grp('vstack', [w(2), w(12, { unitText: 'bpm' })])],
    [grp('hstack', [w(2, { unitText: 'a' }), w(10, { unitText: 'b' })]), grp('hstack', [w(2, { unitText: 'a' }), w(10)])]];
  const recs = widgetUnitRecords(lists);
  assert.deepStrictEqual(recs.map((r) => [r.list, r.slot, r.member, r.text]), [
    [0, 1, 0, 'h'], [1, 0, 0, 'kävely'], [1, 1, 1, 'bpm'], [2, 0, 0, 'a'], [2, 0, 1, 'b'], [2, 1, 0, 'a']]);
  assert.deepStrictEqual(widgetUnitsToPayload(lists), [
    0, 1, 1, 104,
    1, 0, 7, 107, 0xc3, 0xa4, 118, 101, 108, 121,
    1, 1 | (1 << 4), 3, 98, 112, 109,
    2, 0, 1, 97,
    2, 0 | (1 << 4), 1, 98,
    2, 1, 1, 97]);
  assert.deepStrictEqual(widgetUnitsToPayload([[w(10)], [], []]), [], 'none = no bytes');
  // an older group unit is sent as the last member's text
  assert.deepStrictEqual(widgetUnitRecords([[], [grp('hstack', [w(10), w(2)], { unitText: 'x' })], []]).map((r) => [r.slot, r.member, r.text]), [[0, 1, 'x']]);
  // a group of one member is a plain row (the older group unit is its unit)
  assert.deepStrictEqual(widgetUnitRecords([[], [grp('hstack', [w(10)], { unitText: 'x' })], []]).map((r) => [r.slot, r.member, r.text]), [[0, 0, 'x']]);
});

test('WidgetUnits is capped at 48 records of up to 14 bytes', () => {
  const rows = []; for (let i = 0; i < 16; i++) { rows.push(w(10, { unitText: '12345678901' })); }
  const recs = widgetUnitRecords([rows, rows, rows]);
  assert.strictEqual(recs.length, 48);
  assert.strictEqual(widgetUnitsToPayload([rows, rows, rows]).length, 48 * 14);
});

test('a plugin row\'s custom unit is not a table record: it becomes part of its selection (its own slot); stored configs without one send byte-identical payloads', () => {
  const rows = (ut) => ({ WidgetList: [plug(TEMP, ut ? { unitText: ut } : {}), w(10, { unitText: 'km' })], WidgetListCenter: [], WidgetListRight: [] });
  const plain = applyWidgetLists({ WidgetList: [plug(TEMP), w(10)], WidgetListCenter: [], WidgetListRight: [] }, store());
  assert.strictEqual(plain.dict.WidgetUnits, undefined, 'no custom unit = no key');
  const st = store();
  const a = applyWidgetLists(rows('C'), st);
  assert.deepStrictEqual(a.dict.WidgetUnits, [1, 1, 2, 107, 109], 'the native row only');
  assert.deepStrictEqual(JSON.parse(st.m.plugin_selections)[0].unitText, 'C');
  ['SettingCenterWidgetList', 'SettingWidgetList', 'SettingRightWidgetList', 'WidgetAlarms', 'WidgetHeaders'].forEach((k) => {
    assert.deepStrictEqual(a.dict[k], plain.dict[k], k + ' does not change');
  });
  // the same reading with and without a custom unit are two slots
  const both = allocatePluginSlots([[], [plug(TEMP), plug(TEMP, { unitText: 'C' }), plug(TEMP, { unitText: 'C' })], []], []);
  assert.strictEqual(both.selections.length, 2);
  assert.strictEqual(both.selections[1].unitText, 'C');
  assert.notStrictEqual(dlg.selKey(dlg.placedSel(plug(TEMP, { unitText: 'C' }), 5)), dlg.selKey(dlg.placedSel(plug(TEMP), 5)));
  // the unit text only counts while the unit is the identifier
  assert.strictEqual(dlg.placedSel(plug(TEMP, { unitText: 'C', ident: 'none' }), 5).unitText, undefined);
});

test('PluginData: the custom unit replaces the reading\'s own (not for an empty or "--" slot nor a bitmap); a fused pair has ONE unit at the end', () => {
  const env = { instances: [{ id: 'u-jkl', properties: { temperature: { numericValue: { value: 14, unit: '°C' } }, low: { numericValue: { value: 6, unit: '°C' } } } }] };
  const sel = { category: 'weather', item: 'location', property: 'temperature' };
  assert.strictEqual(parse.resultFor(0, sel, env).unit, '°C');
  const r = parse.resultFor(0, Object.assign({ unitText: 'C' }, sel), env);
  assert.deepStrictEqual([r.value, r.unit], ['14', 'C']);
  assert.strictEqual(parse.resultFor(0, Object.assign({ unitText: 'C' }, sel, { property: 'missing' }), env).unit, '', 'empty stays empty');
  // fused: min/max "14/6 C"
  const fused = Object.assign({ unitText: 'C', more: [{ property: 'low', shape: 'n' }], units: true }, sel);
  const f = parse.resultFor(0, fused, env);
  assert.deepStrictEqual([f.value, f.unit], ['14/6', 'C']);
  const own = parse.resultFor(0, Object.assign({}, fused, { unitText: undefined }), env);
  assert.deepStrictEqual([own.value, own.unit], ['14/6', '°C'], 'without it the rule of today: the shared unit once');
  // the stored selection keeps it
  assert.strictEqual(parse.parseSelections(JSON.stringify([Object.assign({ unitText: 'C' }, sel)]))[0].unitText, 'C');
  assert.strictEqual(parse.parseSelections(JSON.stringify([Object.assign({ unitText: 'a\u0001b\u001e' + '0123456789' }, sel)]))[0].unitText, 'ab012345678', 'cut to 11 bytes, no separators');
});

test('fused Side by side: the LAST member\'s custom unit (or the one text every member shows) becomes the fused row\'s; members that differ stay watch-side', () => {
  const mem = (sel, extra) => plug(sel, extra);
  const g = (members, extra) => grp('hstack', members, extra);
  const f1 = dlg.fuseHstackRow(g([mem(TEMP), mem(LOW, { unitText: 'C' })]));
  assert.strictEqual(f1.unitText, 'C'); assert.strictEqual(f1.ident, 'unit');
  const f1b = dlg.fuseHstackRow(g([mem(TEMP, { unitText: 'x' }), mem(LOW, { unitText: 'C' })]));
  assert.strictEqual(f1b.unitText, 'C', 'the last member\'s text, whatever the earlier ones have');
  const f2 = dlg.fuseHstackRow(g([mem(TEMP, { ident: 'none' }), mem(LOW, { ident: 'none' })], { unitText: 'C' }));
  assert.strictEqual(f2.ident, 'unit', 'an older group unit is the last member\'s: shown whatever Beside value was');
  assert.strictEqual(f2.unitText, 'C');
  const f3 = dlg.fuseHstackRow(g([mem(TEMP, { unitText: 'x' }), mem(LOW, { unitText: 'x' })]));
  assert.strictEqual(f3.unitText, 'x');
  assert.strictEqual(dlg.fuseHstackRow(g([mem(TEMP, { unitText: 'x' }), mem(LOW, { unitText: 'y' })])).unitText, 'y', 'the last one wins');
  assert.strictEqual(dlg.fuseHstackRow(g([mem(TEMP, { unitText: 'x' }), mem(LOW)])), null);
  assert.strictEqual(dlg.fuseHstackRow(g([mem(TEMP), mem(LOW)])).unitText, undefined);
  // through the allocation: ONE plugin slot whose selection carries the unit, no WidgetUnits record
  const a = applyWidgetLists({ WidgetList: [g([mem(TEMP), mem(LOW, { unitText: 'C' })])], WidgetListCenter: [], WidgetListRight: [] }, store());
  assert.strictEqual(a.dict.WidgetUnits, undefined);
  const sels = allocatePluginSlots([[], [g([mem(TEMP), mem(LOW, { unitText: 'C' })])], []], []).selections;
  assert.strictEqual(sels.length, 1);
  assert.deepStrictEqual([sels[0].unitText, sels[0].more.length], ['C', 1]);
});

test('the watch-side Side by side (not fusable: a native member) sends the members\' texts; the watch shows the last one as the one unit', () => {
  const a = applyWidgetLists({ WidgetList: [grp('hstack', [plug(TEMP), w(10, { unitText: 'x' })])], WidgetListCenter: [], WidgetListRight: [] }, store());
  assert.deepStrictEqual(a.dict.WidgetUnits, [1, 1 << 4, 1, 120]);
});

test('the table travels as a follow-up: the explicit none payload with lists, packed with the others', () => {
  const s = store();
  const dict = buildConfigDict({ WidgetList: [w(10, { unitText: 'km' })], WidgetListCenter: [], WidgetListRight: [] }, s, () => 30, () => {});
  assert.deepStrictEqual(dict.WidgetUnits, [1, 0, 2, 107, 109]);
  const msgs = splitConfigDict(dict);
  assert.strictEqual(msgs.length, 1);
  assert.deepStrictEqual(msgs[0].WidgetUnits, dict.WidgetUnits);
  const none = buildConfigDict({ WidgetList: [w(10)], WidgetListCenter: [], WidgetListRight: [] }, s, () => 30, () => {});
  assert.strictEqual(none.WidgetUnits, undefined);
  assert.deepStrictEqual(splitConfigDict(none)[0].WidgetUnits, NO_UNITS);
  assert.ok(dictBytes(msgs[0]) <= PACK_LIMIT);
});

test('dialog: Beside value offers Icon / Unit / Custom text / Nothing; Custom text shows the field under it with a byte counter and a glyph warning; stored as ident unit + unitText', () => {
  const { m, d } = open([w(10)]);
  assert.deepStrictEqual(d.chips('ident'), ['Icon', 'Unit', 'Custom text', 'Nothing']);
  assert.deepStrictEqual(d.on('ident'), ['Unit']);
  assert.strictEqual(d.rowKeys().indexOf('unit'), -1, 'no separate Unit row any more');
  assert.strictEqual(d.rowKeys().indexOf('utext'), -1);
  d.tap('ident', 'Custom text');
  const keys = d.rowKeys();
  assert.deepStrictEqual(d.on('ident'), ['Custom text']);
  assert.strictEqual(keys[keys.indexOf('ident') + 1], 'utext');
  assert.strictEqual(m.doc.querySelector('.wd-drow[data-row="utext"] .wd-htext-count').textContent, '0/11');
  const type = (text) => {
    const el = m.doc.querySelector('.wd-drow[data-row="utext"] .wd-htext-val');
    el.value = text;
    el.dispatchEvent(new m.dom.window.Event('input', { bubbles: true }));
  };
  type('km/h');
  assert.strictEqual(m.doc.querySelector('.wd-drow[data-row="utext"] .wd-htext-count').textContent, '4/11');
  assert.ok(m.doc.querySelector('.wd-drow[data-row="utext"] .wd-htext-warn').hidden);
  type('Ж abcdefghijklmnopqr');
  assert.strictEqual(m.doc.querySelector('.wd-drow[data-row="utext"] .wd-htext-count').textContent, '11/11');
  assert.match(m.doc.querySelector('.wd-drow[data-row="utext"] .wd-htext-warn').textContent, /Ж/);
  type(' mph ');
  d.done().click();
  assert.strictEqual(m.value()[0].unitText, 'mph', 'trimmed');
  const d2 = m.open(0);
  assert.deepStrictEqual(d2.on('ident'), ['Custom text']);
  d2.tap('ident', 'Unit');
  d2.done().click();
  assert.strictEqual(m.value()[0].unitText, undefined);
  assert.strictEqual(m.value()[0].ident, 'unit');
  // Custom text left empty is the widget's own unit
  const d3 = m.open(0);
  d3.tap('ident', 'Custom text');
  d3.done().click();
  assert.strictEqual(m.value()[0].unitText, undefined);
});

test('dialog: no Unit row without a unit beside the value (Icon / Nothing, a bar); a plugin row\'s custom unit is kept on its selection', () => {
  const a = open([w(10, { ident: 'none' })]);
  assert.strictEqual(a.d.rowKeys().indexOf('unit'), -1);
  const b = open([plug(TEMP, { unitText: 'C' })]);
  assert.deepStrictEqual(b.d.on('ident'), ['Custom text']);
  b.d.tap('ident', 'Nothing');
  assert.strictEqual(b.d.rowKeys().indexOf('utext'), -1);
  b.d.tap('ident', 'Custom text');
  assert.strictEqual(b.m.doc.querySelector('.wd-drow[data-row="utext"] .wd-htext-val').value, 'C', 'the text comes back with Custom text');
  b.d.done().click();
  assert.strictEqual(b.m.value()[0].unitText, 'C');
  assert.strictEqual(b.m.value()[0].sel.unitText, undefined, 'the row holds it, the selection gets it at the slot allocation');
});

test('"Only on shake" for the unit still applies to a custom unit', () => {
  assert.deepStrictEqual(dlg.cleanReveal({ unit: true }, w(10, { unitText: 'km' })), { unit: true });
  const lists = [[], [w(10, { unitText: 'km', reveal: { unit: true } })], []];
  const a = applyWidgetLists({ WidgetList: lists[1], WidgetListCenter: [], WidgetListRight: [] }, store());
  assert.deepStrictEqual(a.dict.WidgetReveal, [1, 0, 1]);
  assert.deepStrictEqual(a.dict.WidgetUnits, [1, 0, 2, 107, 109]);
});

test('group panel: a Side by side has no Unit field any more; an older group unit moves to the last member (as a custom Unit) when stored', () => {
  const { m } = open([grp('hstack', [w(10), w(2)])]);
  assert.strictEqual(m.doc.querySelector('.wl-gunit'), null);
  assert.strictEqual(m.root.querySelectorAll('.wl-intlbl').length, 1, 'Separator only');
  const s = mount([grp('hstack', [w(10, { ident: 'icon' }), w(2, { ident: 'icon' })], { unitText: 'mm' })], { catalogue: SAMPLE_CATALOGUE });
  const v = s.value()[0];
  assert.strictEqual(v.unitText, undefined, 'the group has none');
  assert.deepStrictEqual([v.members[0].unitText, v.members[1].unitText, v.members[1].ident], [undefined, 'mm', 'unit']);
  const t = mount([grp('hstack', [w(10), w(2, { unitText: 'x' })], { unitText: 'mm' })], { catalogue: SAMPLE_CATALOGUE });
  assert.strictEqual(t.value()[0].members[1].unitText, 'x', 'the last member\'s own text wins');
  // a member nested as a stack / another group keeps no text from it
  const u = mount([grp('vstack', [w(10), w(2)], { unitText: 'mm' })], { catalogue: SAMPLE_CATALOGUE });
  assert.strictEqual(u.value()[0].members[1].unitText, undefined);
});

test('face preview: a custom unit replaces the widget\'s own; a Side by side whose last member has a custom unit draws ONE unit at the end', () => {
  const o = { hour12: false, lang: 0, decimalSeparator: '.', altTzOffset: 0, altName: 'ALT' };
  assert.strictEqual(fv.faceValue(w(2, { unitText: 'pct' }), new Date(2026, 6, 4, 14, 5), o, null).unit, 'pct');
  assert.strictEqual(fv.faceValue(w(2), new Date(2026, 6, 4, 14, 5), o, null).unit, '%');
  assert.strictEqual(fv.faceValue(w(2, { unitText: 'pct', ident: 'icon' }), new Date(2026, 6, 4, 14, 5), o, null).unit, '', 'not while the unit is not shown');
  const ctx = { now: new Date(2026, 6, 4, 14, 5), opts: o, cat: null, defaultFont: 5, measure: (t) => t.length * 8, headerText: () => '' };
  const own = fr.frBuildColumn([grp('hstack', [w(2), w(12)])], fl.FL_LEFT, ctx, false, 0);
  const withGroup = fr.frBuildColumn([grp('hstack', [w(2), w(12, { unitText: 'C' })])], fl.FL_LEFT, ctx, false, 0);
  const unitsOf = (col) => col.items.filter((it) => it.part && it.fv.mode === 'unit').map((it) => it.fv.unit);
  assert.deepStrictEqual(unitsOf(own), ['%', 'bpm'], 'today: each its own');
  assert.deepStrictEqual(unitsOf(withGroup), ['C'], 'one unit with the last member\'s text');
  // it sits after the last value
  const parts = withGroup.items.filter((it) => it.part);
  const u = parts.filter((it) => it.fv.mode === 'unit')[0], last = parts.filter((it) => it.fv.value !== '' && it.fv.mode === 'none' && !it.fv.unit).pop();
  assert.ok(u.placed.iconX > last.placed.valueX + last.placed.valueW);
  // all equal: the unit once, as today
  const same = fr.frBuildColumn([grp('hstack', [w(2), w(2)])], fl.FL_LEFT, ctx, false, 0);
  assert.deepStrictEqual(unitsOf(same), ['%']);
});

test('Custom text: a "/" is drawn as a small stacked fraction exactly as in the widgets\' own units (preview; the watch tokenises every unit label alike)', () => {
  const o = { hour12: false, lang: 0, decimalSeparator: '.', altTzOffset: 0, altName: 'ALT' };
  const now = new Date(2026, 6, 4, 14, 5);
  const v = fv.faceValue(w(2, { unitText: 'km/h' }), now, o, null);
  assert.deepStrictEqual([v.mode, v.unit, v.fraction], ['unit', '', { num: 'km', den: 'h' }]);
  const plain = fv.faceValue(w(2, { unitText: 'mph' }), now, o, null);
  assert.deepStrictEqual([plain.unit, plain.fraction], ['mph', undefined]);
  // a half-typed fraction ("km/") stays plain text, as a unit would
  const half = fv.faceValue(w(2, { unitText: 'km/' }), now, o, null);
  assert.deepStrictEqual([half.unit, half.fraction], ['km/', undefined]);
  // not while another Beside value is chosen
  assert.strictEqual(fv.faceValue(w(2, { unitText: 'km/h', ident: 'none' }), now, o, null).fraction, undefined);
});
