// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// The optional second reading of a numeric plugin value ("low/high"): selection parsing,
// grouping, the joined value and its fallbacks, slot identity and the stored form.
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/pkjs/plugins_parse');
const { allocatePluginSlots, toStoredSelection } = require('../src/pkjs/plugin_slots_alloc');

const base = { plugin: 'W', category: 'weather', item: 'location', property: 'low', property2: 'high' };
const nv = (value, unit) => ({ numericValue: { value, unit: unit === undefined ? '°C' : unit } });
const envOf = (props) => ({ instances: [{ instanceId: 'a', properties: props }] });

test('property2 survives parse / serialize for numeric selections only, and is not the first property', () => {
  const s = P.normalizeSelection(base);
  assert.strictEqual(s.property2, 'high');
  assert.strictEqual(P.normalizeSelection(Object.assign({}, base, { property2: 'low' })).property2, undefined);
  assert.strictEqual(P.normalizeSelection(Object.assign({}, base, { shape: 't' })).property2, undefined);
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
  assert.strictEqual(toStoredSelection(Object.assign({}, one, { shape: 't' })).property2, undefined);
});
