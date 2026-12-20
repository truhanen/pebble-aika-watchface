// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// An icon / image reading (an icon alone) has a Height of its own (`ih`, 23..46, default 25); an icon beside a value follows the widget font: 46 px in XL and bigger fonts, else 23 px.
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
const msel = { plugin: 'W', category: 'notifications', item: 'n', property: 'app_icon', shape: 'm' };
const vsel = { plugin: 'W', category: 'weather', item: 'location', property: 'temperature', shape: 'n', iconProperty: 'condition' };
const osel = { plugin: 'W', category: 'weather', item: 'location', property: 'temperature', shape: 'n' };
const row = (s, font, ih) => { const r = { id: 'p', sel: s, ident: 'icon', font }; if (ih !== undefined) { r.ih = ih; } return r; };

test('allocation: the same icon at two sizes takes two slots; value-only slots do not split', () => {
  const r = allocatePluginSlots([[row(isel, 31, 30), row(osel, 31)], [row(isel, 31), row(osel, 31), row(vsel, 31)], [row(vsel, 12)]], []);
  // an icon reading's size is its Height (default 25 in every column); an icon property beside a value follows its font
  assert.deepStrictEqual(r.lists[0].map((e) => e.id), [144, 145]);
  assert.deepStrictEqual(r.lists[1].map((e) => e.id), [146, 145, 147]);
  assert.deepStrictEqual(r.lists[2].map((e) => e.id), [148]);
  assert.deepStrictEqual(r.selections.map((s) => s.px), [30, undefined, 25, undefined, 46]);   // an icon at its default Height is 25 px in every column
  assert.strictEqual(r.selections[2].property, 'condition');
});

test('a saved selection without px is 23 and keeps its slot; px 46 round-trips', () => {
  const prev = [toStoredSelection(isel)];
  const r = allocatePluginSlots([[], [row(isel, 31)], []], prev);
  assert.strictEqual(r.lists[1][0].id, 144);
  const r2 = allocatePluginSlots([[row(isel, 31, 30)], [], []], r.selections);
  assert.strictEqual(r2.selections[0].px, 30);
  assert.strictEqual(r2.selections.length, 1);
  const back = P.parseSelections(P.serializeSelections(r2.selections));
  assert.strictEqual(back[0].px, 30);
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

test('the Height of an icon alone: the stored ih, 12..46 for a native icon and 23..46 for a plugin bitmap, the default 25; FONT_DIGIT_H is the metrics header', () => {
  const m = fs.readFileSync(path.join(__dirname, '..', 'src', 'c', 'widget_font_metrics.h'), 'utf8');
  const heights = [];
  const re = /\/\*\s*(\d+) [^*]*\*\/ \{ -?\d+, (\d+),/g;
  let x;
  while ((x = re.exec(m))) { heights[parseInt(x[1], 10)] = parseInt(x[2], 10); }
  assert.deepStrictEqual(D.FONT_DIGIT_H, heights);
  const nat = (ih) => D.iconHeightOf({ id: 2, ident: 'iconly', font: 31, ih });
  const plug = (ih) => D.iconHeightOf({ id: 'p', sel: isel, ident: 'icon', font: 31, ih });
  assert.deepStrictEqual([nat(undefined), nat(1), nat(12), nat(30), nat(46), nat(200), nat(24.4)], [25, 12, 12, 30, 46, 46, 24]);
  assert.deepStrictEqual([plug(undefined), plug(1), plug(23), plug(30), plug(46), plug(200)], [25, 23, 23, 30, 46, 46]);
  assert.deepStrictEqual([D.iconHeightMin({ id: 2 }), D.iconHeightMin({ id: 'p' })], [12, 23]);
  // the row's placed selection asks the plugin for it
  assert.strictEqual(D.placedSel(row(isel, 31, 30), 7).px, 30);
  assert.strictEqual(D.placedSel(row(isel, 5), 7).px, 25, 'the font plays no part');
  assert.strictEqual(D.placedSel(row(isel, 15), 7).px, 25);
  assert.strictEqual(D.placedSel(Object.assign(row(vsel, 31, 40), { ident: 'iconly' }), 5).px, 40, 'an icon property alone: its Height');
  assert.strictEqual(D.placedSel(row(vsel, 12, 40), 5).px, 46, 'beside a value: the font (an XL one is 46)');
  assert.strictEqual(D.placedSel(row(osel, 12, 40), 5).px, undefined);
});

test('an image reading: shape m / image, px 24..46 kept, the Height of the row decides on save', () => {
  assert.strictEqual(D.normShape('image'), 'm');
  assert.strictEqual(D.cleanSel(Object.assign({}, msel, { px: 30 })).px, 30);
  assert.strictEqual(D.cleanSel(Object.assign({}, msel, { px: 99 })).px, undefined);
  assert.strictEqual(D.cleanSel(Object.assign({}, osel, { px: 30 })).px, undefined, 'a plain value has no bitmap');
  assert.notStrictEqual(D.selKey(Object.assign({}, msel, { px: 30 })), D.selKey(msel));
  assert.notStrictEqual(D.selKey(msel), D.selKey(Object.assign({}, msel, { shape: 'i' })));
  const stored = P.parseSelections(JSON.stringify([Object.assign({}, isel, { shape: 'icon', px: 46 })]));
  assert.strictEqual(stored[0].px, 46, 'an old 46 px selection still parses');
  // saving the page re-derives it from the row's Height (default 25)
  const r = allocatePluginSlots([[], [row(isel, 31)], [row(msel, 31, 42)]], stored);
  assert.deepStrictEqual(r.selections.map((s) => [s.shape, s.px]), [['icon', 25], ['image', 42]]);
  const back = P.parseSelections(P.serializeSelections(r.selections));
  assert.strictEqual(back[1].shape, 'image');
  assert.strictEqual(back[1].px, 42);
  const g = P.groupSelections(back);
  assert.deepStrictEqual(g.map((x) => [x.iconPx, x.icons]), [[25, true], [42, true]]);
});

test('Reading dropdown: an image property is "<name>: Image", listed after its icon; the icon property chip row offers icons only', () => {
  const it = { i: 'n', s: [['app_icon', 'im'], ['count', 'n'], ['pic', 'm']] };
  const props = D.itemProps(it);
  assert.deepStrictEqual(props.map((p) => p.property + '|' + p.shape), ['app_icon|i', 'app_icon|m', 'count|n', 'pic|m']);
  assert.deepStrictEqual(props.map((p) => D.readingLabel(p, {})), ['App icon: Icon', 'App icon: Image', 'Count', 'Pic: Image']);
  const sel = { plugin: 'W', category: 'x', item: 'n', property: 'count', shape: 'n' };
  const rows = D.pluginDetailRows({ id: 'p', sel, ident: 'unit', font: 31 }, { c: [{ c: 'x', p: [{ u: 'W', n: 'W', i: [it] }] }] });
  const icon = rows.filter((r) => r.key === 'icon')[0];
  assert.deepStrictEqual(icon.chips.map((c) => c.value), ['', 'app_icon']);
  assert.deepStrictEqual(D.selIdentModes({ shape: 'm' }), []);
  assert.strictEqual(D.selHasIcon({ shape: 'm' }), true);
});
