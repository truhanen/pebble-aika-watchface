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
