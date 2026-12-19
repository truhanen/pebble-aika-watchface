// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The optional second reading of a numeric plugin value ("low/high"): selection parsing,
// grouping, the joined value and its fallbacks, slot identity and the stored form.
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/pkjs/plugins_parse');
const { allocatePluginSlots, toStoredSelection } = require('../src/pkjs/plugin_slots_alloc');

const base = { plugin: 'W', category: 'weather', item: 'location', property: 'low', property2: 'high' };
const nv = (value, unit) => ({ numericValue: { value, unit: unit === undefined ? '°C' : unit } });
const envOf = (props) => ({ instances: [{ instanceId: 'a', properties: props }] });

test('property2 survives parse / serialize for value selections (not icon / image / series), and is not the first property', () => {
  const s = P.normalizeSelection(base);
  assert.strictEqual(s.property2, 'high');
  assert.strictEqual(P.normalizeSelection(Object.assign({}, base, { property2: 'low' })).property2, undefined);
  assert.strictEqual(P.normalizeSelection(Object.assign({}, base, { shape: 't' })).property2, 'high');
  assert.strictEqual(P.normalizeSelection(Object.assign({}, base, { shape: 'icon' })).property2, undefined);
  assert.strictEqual(P.normalizeSelection(Object.assign({}, base, { shape: 'x', shape2: 'l' })).shape2, 'l');
  assert.strictEqual(P.normalizeSelection(Object.assign({}, base, { shape2: 'zz' })).shape2, undefined);
  assert.strictEqual(P.normalizeSelection(Object.assign({}, base, { property2: undefined, shape2: 'x' })).shape2, undefined, 'no shape2 without property2');
  assert.strictEqual(P.parseSelections(P.serializeSelections([s]))[0].property2, 'high');
});

test('groupSelections subscribes to both properties of the group', () => {
  const g = P.groupSelections([P.normalizeSelection(base)]);
  assert.deepStrictEqual(g[0].properties, ['low', 'high']);
});

test('resultFor joins "first/second" with the same format; unit = the first reading\'s', () => {
  const sel = P.normalizeSelection(base);
  assert.deepStrictEqual(P.resultFor(2, sel, envOf({ low: nv(3.04), high: nv(8) })), { slot: 2, value: '3.04/8', unit: '°C', raw: '3.04' });   // raw = the first reading's
  const fmt = P.normalizeSelection(Object.assign({}, base, { fmt: { dp: 1 } }));
  assert.strictEqual(P.resultFor(2, fmt, envOf({ low: nv(-3), high: nv(8) })).value, '-3.0/8.0');
});

test('a missing part reads "--"; both missing, or more than 11 bytes -> "--" for the whole', () => {
  const sel = P.normalizeSelection(base);
  assert.strictEqual(P.resultFor(0, sel, envOf({ high: nv(8) })).value, '--/8');
  assert.strictEqual(P.resultFor(0, sel, envOf({ low: nv(1) })).value, '1/--');
  assert.deepStrictEqual(P.resultFor(0, sel, envOf({})), P.emptyResult(0));   // both absent: the plugin has nothing
  const wide = P.normalizeSelection(Object.assign({}, base, { fmt: { dp: 3 } }));
  assert.deepStrictEqual(P.resultFor(0, wide, envOf({ low: nv(-12.3456), high: nv(-100.5) })), P.noData(0));   // "-12.346/-100.500" > 11
  assert.strictEqual(P.resultFor(0, wide, envOf({ low: nv(1.5), high: nv(2) })).value, '1.500/2.000');         // 11 bytes: fits
  assert.deepStrictEqual(P.resultFor(0, wide, envOf({ low: nv(-1.5), high: nv(2) })), P.noData(0));            // 12 bytes
});

test('the joined value stays within the 11-byte value cap', () => {
  const wide = P.normalizeSelection(Object.assign({}, base, { fmt: { dp: 2 } }));
  const r = P.resultFor(0, wide, envOf({ low: nv(-10.5), high: nv(-12.25) }));
  assert.ok(r.value === '--' || Buffer.byteLength(r.value) <= 11, r.value);
  assert.strictEqual(P.resultFor(0, wide, envOf({ low: nv(1.5), high: nv(22.25) })).value, '1.50/22.25');
});

test('property2 is part of the slot identity and is stored', () => {
  const row = (s) => ({ id: 'p', sel: s, ident: 'unit', font: 31 });
  const one = Object.assign({ shape: 'n' }, base);
  const two = Object.assign({}, one); delete two.property2;
  const r = allocatePluginSlots([[row(one), row(two), row(one)]], []);
  assert.deepStrictEqual(r.lists[0].map((e) => e.id), [144, 145, 144]);
  assert.strictEqual(r.selections[0].property2, 'high');
  assert.strictEqual(r.selections[1].property2, undefined);
  assert.strictEqual(toStoredSelection(Object.assign({}, one, { shape: 't' })).property2, 'high', 'a time reading keeps it');
  assert.strictEqual(toStoredSelection(Object.assign({}, one, { shape: 'i' })).property2, undefined);
});

test('shape2 is part of the slot identity only when present, and is stored', () => {
  const row = (s) => ({ id: 'p', sel: s, ident: 'unit', font: 31 });
  const plain = Object.assign({ shape: 'n' }, base);
  const withShape = Object.assign({}, plain, { shape2: 'x' });
  const dlg = require('../src/pkjs/config_widget_dialog');
  assert.strictEqual(dlg.selKey(plain), dlg.selKey(Object.assign({}, plain, { shape2: undefined })));
  assert.notStrictEqual(dlg.selKey(plain), dlg.selKey(withShape));
  assert.strictEqual(dlg.selKey(Object.assign({}, plain, { property2: undefined, shape2: 'x' })), dlg.selKey(dlg.cleanSel(Object.assign({}, plain, { property2: undefined }))), 'no shape2 without property2');
  const r = allocatePluginSlots([[row(plain), row(withShape)]], []);
  assert.deepStrictEqual(r.lists[0].map((e) => e.id), [144, 145]);
  assert.strictEqual(r.selections[1].shape2, 'x');
  assert.strictEqual(r.selections[0].shape2, undefined);
});

const prop = (o) => o;
test('the second part follows shape2: numeric (with fmt), text, time as short text, On / Off; absent = the first shape the property has', () => {
  const props = { low: nv(3), t: { shortText: { text: 'warm' }, numericValue: { value: 7, unit: 'x' } }, l: { longText: { text: 'long text' } },
    b: { boolean: { value: false } }, when: { timestamp: { value: Math.floor(Date.now() / 1000) + 5 } } };
  const sel = (extra) => P.normalizeSelection(Object.assign({}, base, extra));
  assert.strictEqual(P.resultFor(0, sel({ property2: 't' }), envOf(props)).value, '3/7', 'no shape2: numeric when it has a number (as before)');
  assert.strictEqual(P.resultFor(0, sel({ property2: 't', shape2: 'x' }), envOf(props)).value, '3/warm');
  assert.strictEqual(P.resultFor(0, sel({ property2: 'l' }), envOf(props)).value, '3/long text'.length > 11 ? '--' : '3/long text', 'too long: --');
  assert.strictEqual(P.resultFor(0, sel({ property2: 'b' }), envOf(props)).value, '3/Off');
  assert.strictEqual(P.resultFor(0, sel({ property2: 't', shape2: 'b' }), envOf(props)).value, '3/--', 'the property has no such shape');
  const tm = P.resultFor(0, sel({ property2: 'when' }), envOf(props)).value;
  assert.ok(/^3\/\d{1,2}:\d\d$/.test(tm) || /^3\/[A-Z][a-z]{2} \d/.test(tm) || /^3\/\d+\.\d+\.$/.test(tm) || tm === '--', tm);
});

test('a text / time / On-Off first reading with a second one: "first/second", unit none, raw only for On / Off', () => {
  const props = { s: { shortText: { text: 'ab' } }, o: { boolean: { value: true } }, p: { shortText: { text: 'cd' } }, n: nv(5) };
  const sel = (extra) => P.normalizeSelection(Object.assign({ category: 'c', item: 'i' }, extra));
  const r = P.resultFor(1, sel({ property: 's', shape: 'x', property2: 'p', shape2: 'x' }), envOf(props));
  assert.deepStrictEqual(r, { slot: 1, value: 'ab/cd', unit: '', raw: '' });
  assert.deepStrictEqual(P.resultFor(1, sel({ property: 'o', shape: 'b', property2: 'n' }), envOf(props)), { slot: 1, value: 'On/5', unit: '', raw: '1' });
  assert.strictEqual(P.resultFor(1, sel({ property: 's', shape: 'x', property2: 'zz' }), envOf(props)).value, 'ab/--');
  assert.deepStrictEqual(P.resultFor(1, sel({ property: 'zz', shape: 'x', property2: 'p', shape2: 'x' }), envOf(props)).value, '--/cd', 'first missing, second there');
  assert.deepStrictEqual(P.resultFor(1, sel({ property: 'zz', shape: 'x', property2: 'yy' }), envOf(props)), P.emptyResult(1));
  assert.deepStrictEqual(P.resultFor(1, sel({ property: 's', shape: 'x', property2: 'p', shape2: 'x' }), envOf({ s: { shortText: { text: 'abcdef' } }, p: { shortText: { text: 'ghijkl' } } })), P.noData(1), 'too long');
});

test('dialog: the second reading\'s Shape row (shape2) appears for 2+ value shapes, default the first, not stored while default', () => {
  const dlg = require('../src/pkjs/config_widget_dialog');
  const cat = { v: 2, c: [{ c: 'weather', p: [{ u: 'W', n: 'W', i: [{ i: 'loc', s: [['temp', 'n'], ['mix', 'nxt'], ['one', 'n']] }] }] }] };
  const row = (sel) => ({ id: 'p', sel: Object.assign({ plugin: 'W', category: 'weather', item: 'loc', property: 'temp', shape: 'n' }, sel), ident: 'unit', font: 31 });
  let r = row({ property2: 'mix' });
  let rows = dlg.pluginDetailRows(r, cat);
  assert.deepStrictEqual(rows.map((x) => x.key), ['reading', 'reading2', 'shape2', 'refresh', 'dp', 'trim']);
  const s2 = rows.find((x) => x.key === 'shape2');
  assert.deepStrictEqual(s2.chips.map((c) => c.label), ['Numeric', 'Short text', 'Time']);
  assert.deepStrictEqual(s2.chips.filter((c) => c.on).map((c) => c.value), ['n']);
  assert.ok(dlg.pluginDetailRows(row({ property2: 'one' }), cat).every((x) => x.key !== 'shape2'), 'one shape: hidden');
  r = dlg.applyDetail(r, 'shape2', 'x', cat);
  assert.strictEqual(r.sel.shape2, 'x');
  assert.deepStrictEqual(dlg.pluginDetailRows(r, cat).find((x) => x.key === 'shape2').chips.filter((c) => c.on).map((c) => c.value), ['x']);
  assert.strictEqual(dlg.applyDetail(r, 'shape2', 'n', cat).sel.shape2, undefined, 'the default shape is not stored');
  assert.strictEqual(dlg.applyDetail(r, 'reading2', 'one', cat).sel.shape2, undefined, 'another Reading 2 resets it');
  assert.strictEqual(dlg.applyDetail(r, 'shape2', 'l', cat).sel.shape2, 'x', 'a shape the property does not have is ignored');
  assert.strictEqual(dlg.selLabel(r.sel, cat), 'WEATHER Temp/Mix');
});

// ---- Fused hstack: N readings of one source joined into one slot (sel.more / fuseHstacks) ----
const { fuseHstacks } = require('../src/pkjs/plugin_slots_alloc');
const prow = (property, extra, row) => Object.assign({ id: 'p', sel: Object.assign({ plugin: 'W', category: 'weather', item: 'location', property, shape: 'n' }, extra || {}), ident: 'unit', font: 31 }, row || {});
const hs = (members, delim) => ({ group: 'hstack', delim: delim || 0, members });

test('fuseHstacks: same source -> ONE plain plugin row; member 0 gives font, header, alarm; refresh = the shortest', () => {
  const alarm = { op: 'lt', value: 5 };
  const header = { parts: ['name'], font: 3 };
  const g = hs([prow('low', { refresh: 10 }, { font: 7, alarm, header }), prow('high', { refresh: 5 }, { font: 9 }), prow('wind', { fmt: { dp: 1 } })], 3);
  const out = fuseHstacks([[g]])[0][0];
  assert.strictEqual(out.id, 'p');
  assert.strictEqual(out.group, undefined);
  assert.strictEqual(out.font, 7);
  assert.deepStrictEqual(out.alarm, alarm);
  assert.deepStrictEqual(out.header, header);
  assert.strictEqual(out.ident, 'unit');
  const s = out.sel;
  assert.strictEqual(s.property, 'low');
  assert.deepStrictEqual(s.more, [{ property: 'high', shape: 'n' }, { property: 'wind', shape: 'n', fmt: { dp: 1 } }]);
  assert.strictEqual(s.delim, 3);
  assert.strictEqual(s.units, true);
  assert.strictEqual(s.refresh, 5);
});

test('fuseHstacks leaves other hstacks alone: other item / instance / plugin, native member, icon reading, member alarm, other types', () => {
  const same = (g) => assert.strictEqual(fuseHstacks([[g]])[0][0], g);
  same(hs([prow('low'), Object.assign(prow('high'), { sel: Object.assign({}, prow('high').sel, { item: 'other' }) })]));
  same(hs([prow('low'), Object.assign(prow('high'), { sel: Object.assign({}, prow('high').sel, { instanceId: 'b' }) })]));
  same(hs([prow('low'), Object.assign(prow('high'), { sel: Object.assign({}, prow('high').sel, { plugin: 'X' }) })]));
  same(hs([prow('low'), { id: 5, ident: 'unit', font: 31 }]));
  same(hs([prow('low'), prow('condition', { shape: 'i' })]));
  same(hs([prow('low'), prow('high', {}, { alarm: { op: 'lt', value: 1 } })]));
  same(hs([prow('low', { property2: 'wind' }), prow('high')]));
  same({ group: 'vstack', members: [prow('low'), prow('high')] });
  same({ group: 'rotate', members: [prow('low'), prow('high')] });
});

test('a fused group is one slot of N readings: the watch payload is a plain slot, no group header', () => {
  const { widgetListToPayload } = require('../src/pkjs/widget_list_payload');
  const r = allocatePluginSlots([[hs([prow('low'), prow('high')], 2), prow('low')]], []);
  assert.deepStrictEqual(widgetListToPayload(r.lists[0]), [144, 0x5f, 145, 0x5f]);   // the fused slot and the plain "low" slot differ
  assert.strictEqual(r.selections.length, 2);
  assert.deepStrictEqual(r.selections[0].more, [{ property: 'high', shape: 'n' }]);
  assert.strictEqual(r.selections[0].delim, 2);
  // the same fused group twice shares one slot
  const r2 = allocatePluginSlots([[hs([prow('low'), prow('high')]), hs([prow('low'), prow('high')])]], []);
  assert.deepStrictEqual(r2.lists[0].map((e) => e.id), [144, 144]);
});

test('the stored form of a fused selection survives parse / serialize and is subscribed in the group', () => {
  const out = fuseHstacks([[hs([prow('low'), prow('high', { shape: 't' })], 4)]])[0][0];
  const stored = toStoredSelection(out.sel);
  const re = P.parseSelections(P.serializeSelections([stored]))[0];
  assert.deepStrictEqual(re.more, [{ property: 'high', shape: 't' }]);
  assert.strictEqual(re.delim, 4);
  assert.strictEqual(re.units, true);
  assert.deepStrictEqual(P.groupSelections([re])[0].properties.slice(0, 2), ['low', 'high']);
  assert.ok(P.groupSelections([re])[0].properties.indexOf('allDay') !== -1 || P.groupSelections([re])[0].properties.length >= 3, 'a time reading asks for the all-day flag');
});

const fused = (props, more, extra) => P.normalizeSelection(Object.assign({ plugin: 'W', category: 'weather', item: 'location', property: props, more: more, units: true }, extra || {}));

test('fused value: delimiter text with the ASCII fallbacks, raw = the first reading\'s, unit once when all equal', () => {
  const env = envOf({ low: nv(3), high: nv(8), wind: nv(5, 'm/s') });
  const two = fused('low', [{ property: 'high', shape: 'n' }]);
  assert.deepStrictEqual(P.resultFor(1, two, env), { slot: 1, value: '3/8', unit: '°C', raw: '3' });
  const delims = ['3/8', '3 8', '3-8', '3|8', '3.8', '3:8', '3,8', '3...8'];
  delims.forEach((v, i) => {
    const s = fused('low', [{ property: 'high', shape: 'n' }], { delim: i });
    assert.strictEqual(P.resultFor(1, s, env).value, v, 'delim ' + i);
  });
});

test('fused value: different units -> each value followed by its own unit; no units flag -> values only', () => {
  const env = envOf({ low: nv(3), wind: nv(5, 'm/s') });
  const s = fused('low', [{ property: 'wind', shape: 'n' }], { delim: 1 });
  assert.deepStrictEqual(P.resultFor(0, s, env), { slot: 0, value: '3 °C 5 m/s', unit: '', raw: '3' });   // 10 bytes
  const noUnits = fused('low', [{ property: 'wind', shape: 'n' }], { units: false });
  assert.deepStrictEqual(P.resultFor(0, noUnits, env), { slot: 0, value: '3/5', unit: '', raw: '3' });
});

test('fused value: three readings, a missing part is "--", nothing at all is EMPTY, all unusable is "--"', () => {
  const s = fused('a', [{ property: 'b', shape: 'n' }, { property: 'c', shape: 'n' }], { units: false });
  assert.strictEqual(P.resultFor(0, s, envOf({ a: nv(1), b: nv(2), c: nv(3) })).value, '1/2/3');
  assert.strictEqual(P.resultFor(0, s, envOf({ a: nv(1), c: nv(3) })).value, '1/--/3');
  assert.deepStrictEqual(P.resultFor(0, s, envOf({})), P.emptyResult(0));
  assert.deepStrictEqual(P.resultFor(0, s, envOf({ a: {}, b: {}, c: {} })), P.noData(0));
});

test('fused value: a value over 11 bytes loses its LAST readings whole, never half a number; the first alone too long -> "--"', () => {
  const s = fused('a', [{ property: 'b', shape: 'n' }, { property: 'c', shape: 'n' }, { property: 'd', shape: 'n' }], { units: false });
  const env = envOf({ a: nv(1234), b: nv(5678), c: nv(9012), d: nv(3456) });
  assert.strictEqual(P.resultFor(0, s, env).value, '1234/5678', '"1234/5678/9012" is 14 bytes: only the first two stay');   // 9 bytes
  const e2 = envOf({ a: nv(12), b: nv(34), c: nv(56), d: nv(78) });
  assert.strictEqual(P.resultFor(0, s, e2).value, '12/34/56/78');   // 11 bytes: fits
  const wide = fused('a', [{ property: 'b', shape: 'n', fmt: { dp: 4 } }], { fmt: { dp: 4 }, units: false });
  const e3 = envOf({ a: nv(-12.34567), b: nv(-1) });
  assert.strictEqual(P.resultFor(0, wide, e3).value, '-12.3457', 'the second reading would not fit: left out whole');
  const unit = fused('a', [{ property: 'b', shape: 'n' }, { property: 'c', shape: 'n' }]);
  const e4 = envOf({ a: nv(1, '°C'), b: nv(2, '%'), c: nv(3, 'km') });
  // "1 °C/2 %/3 km" is over 11 bytes: the third goes; "1 °C/2 %" has the unit of each (different units) = 9 bytes
  assert.deepStrictEqual(P.resultFor(0, unit, e4), { slot: 0, value: '1 °C/2 %', unit: '', raw: '1' });
});

test('fused value: a text / On-Off / time reading joins as plain text; a single kept reading uses the unit field', () => {
  const s = fused('a', [{ property: 'b', shape: 'x' }], { delim: 2 });
  const env = envOf({ a: nv(7, 'kg'), b: { shortText: { text: 'ok' } } });
  assert.deepStrictEqual(P.resultFor(0, s, env), { slot: 0, value: '7 kg-ok', unit: '', raw: '7' });
  const onoff = fused('a', [{ property: 'b', shape: 'b' }], { shape: 'b' });
  assert.strictEqual(P.resultFor(0, onoff, envOf({ a: { boolean: { value: true } }, b: { boolean: { value: false } } })).value, 'On/Off');
  const cut = fused('a', [{ property: 'b', shape: 'x' }], { delim: 0 });
  assert.deepStrictEqual(P.resultFor(0, cut, envOf({ a: nv(7, 'kg'), b: { shortText: { text: 'abcdefgh' } } })), { slot: 0, value: '7', unit: 'kg', raw: '7' });
});
