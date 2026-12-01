// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Plugin icons follow the widget font: 46 px for XL and bigger fonts, else 23 px.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const D = require('../src/pkjs/config_widget_dialog');
const { allocatePluginSlots, toStoredSelection } = require('../src/pkjs/plugin_slots_alloc');
const P = require('../src/pkjs/plugins_parse');
const { FONT_OPTIONS } = require('../src/pkjs/widget_options');

test('LARGE_ICON_FONTS = XL and bigger by label = digit ink >= 21 px in the font metrics', () => {
  const h = fs.readFileSync(path.join(__dirname, '..', 'src', 'c', 'widget_font_metrics.h'), 'utf8');
  const byMetrics = [];
  const re = /\/\*\s*(\d+) [^*]*\*\/ \{ -?\d+, (\d+),/g;
  let m;
  while ((m = re.exec(h))) { if (parseInt(m[2], 10) >= 21) { byMetrics.push(parseInt(m[1], 10)); } }
  const byLabel = [];
  FONT_OPTIONS.forEach((l, i) => { if (/^(XL|2XL|3XL|4XL|5XL) /.test(l)) { byLabel.push(i); } });
  assert.deepStrictEqual(D.LARGE_ICON_FONTS, byMetrics);
  assert.deepStrictEqual(D.LARGE_ICON_FONTS, byLabel);
});

test('iconPxFor: font 31 resolves to the list default', () => {
  assert.strictEqual(D.iconPxFor(5, 7), 23);
  assert.strictEqual(D.iconPxFor(7, 5), 46);
  assert.strictEqual(D.iconPxFor(31, 7), 46);   // centre column default XL Bitham
  assert.strictEqual(D.iconPxFor(31, 5), 23);   // edges M Gothic
  assert.strictEqual(D.iconPxFor(8, 5), 23);    // L Droid serif
  assert.strictEqual(D.iconPxFor(16, 5), 46);
});

const isel = { plugin: 'W', category: 'weather', item: 'location', property: 'condition', shape: 'i' };
const vsel = { plugin: 'W', category: 'weather', item: 'location', property: 'temperature', shape: 'n', iconProperty: 'condition' };
const osel = { plugin: 'W', category: 'weather', item: 'location', property: 'temperature', shape: 'n' };
const row = (s, font) => ({ id: 'p', sel: s, ident: 'icon', font });

test('allocation: the same icon at two sizes takes two slots; value-only slots do not split', () => {
  const r = allocatePluginSlots([[row(isel, 31), row(osel, 31)], [row(isel, 31), row(osel, 31), row(vsel, 31)], [row(vsel, 12)]], []);
  // centre default XL (46), left edge default M (23)
  assert.deepStrictEqual(r.lists[0].map((e) => e.id), [144, 145]);
  assert.deepStrictEqual(r.lists[1].map((e) => e.id), [146, 145, 147]);
  assert.deepStrictEqual(r.lists[2].map((e) => e.id), [148]);
  assert.deepStrictEqual(r.selections.map((s) => s.px), [46, undefined, undefined, undefined, 46]);
  assert.strictEqual(r.selections[2].property, 'condition');
});

test('a saved selection without px is 23 and keeps its slot; px 46 round-trips', () => {
  const prev = [toStoredSelection(isel)];
  const r = allocatePluginSlots([[], [row(isel, 31)], []], prev);
  assert.strictEqual(r.lists[1][0].id, 144);
  const r2 = allocatePluginSlots([[row(isel, 31)], [], []], r.selections);
  assert.strictEqual(r2.selections[0].px, 46);
  assert.strictEqual(r2.selections.length, 1);
  const back = P.parseSelections(P.serializeSelections(r2.selections));
  assert.strictEqual(back[0].px, 46);
  assert.strictEqual(P.parseSelections(JSON.stringify([Object.assign({}, osel, { px: 46 })]))[0].px, undefined);
});

test('groupSelections splits by icon size only for icon slots', () => {
  const sels = [Object.assign({}, P.normalizeSelection(isel), { px: 46 }), P.normalizeSelection(isel),
    P.normalizeSelection(osel), P.normalizeSelection(vsel)];
  const g = P.groupSelections(sels);
  assert.strictEqual(g.length, 2);
  assert.deepStrictEqual(g.map((x) => x.iconPx), [46, 23]);
  assert.deepStrictEqual(g[1].slots, [1, 2, 3]);
});

test('decodeIcon accepts a 46x46 icon, rejects 47', () => {
  const px = Array.from({ length: 1058 }, (_, i) => ((i % 3) << 4) | ((i + 1) % 3));
  const b = (a) => Buffer.from(a).toString('base64');
  const pal = [0xc0, 0xff, 0x00];
  const ic = P.decodeIcon({ pixels: b(px), palette: b(pal), width: 46, height: 46 });
  assert.strictEqual(ic.width, 46);
  assert.strictEqual(ic.pixels.length, 1058);
  assert.strictEqual(P.decodeIcon({ pixels: b(px), palette: b(pal), width: 47, height: 46 }), null);
});
