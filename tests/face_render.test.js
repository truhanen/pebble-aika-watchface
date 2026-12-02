// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// The pure model of the face preview (src/ts/face_render.ts): widget dims from what a row shows, the column
// build with the alarm placement, selection stepping.
const test = require('node:test');
const assert = require('node:assert');
const fr = require('../src/pkjs/face_render');
const fl = require('../src/pkjs/face_layout');

const NOW = new Date(2026, 6, 4, 14, 5, 9);
const ctx = (extra) => Object.assign({
  now: NOW, opts: { hour12: false, lang: 0, decimalSeparator: '.', leadingZero: false, altTzOffset: 0, altName: 'ALT' },
  cat: null, defaultFont: 5, measure: (t) => t.length * 8,
  headerText: (e) => (e.header ? 'Health' : '') }, extra || {});
const row = (id, ident, font, extra) => Object.assign({ id, ident: ident || 'icon', font: font === undefined ? 31 : font }, extra || {});
const dimsOf = (e, c) => fr.frMeasureRow(e, c || ctx(), -1, true).dims;

test('frColor: Pebble colour int -> css hex', () => {
  assert.strictEqual(fr.frColor(0x000000), '#000000');
  assert.strictEqual(fr.frColor(0xFF5500), '#ff5500');
  assert.strictEqual(fr.frColor(0xFFFFFF), '#ffffff');
  assert.strictEqual(fr.frColor(-1), '#000000');
});

test('stand-in font size makes the digit ink height match the watch font', () => {
  for (let f = 0; f <= 16; f++) {
    const px = fr.frFontPx(f);
    const ratio = [0.716, 0.716, 0.716, 0.716, 0.711, 0.716, 0.716, 0.716, 0.676, 0.716, 0.716, 0.716, 0.716, 0.716, 0.716, 0.716, 0.716][f];
    assert.ok(Math.abs(px * ratio - fl.FL_METRICS[f].digitH) < 0.1, 'font ' + f);
  }
  assert.ok(/^700 25\.1px /.test(fr.frCssFont(5)), fr.frCssFont(5));
  assert.strictEqual(fr.frFontNo(99), 0);
});

test('dims: value + unit, value + icon, icon only, value only, Empty', () => {
  const unit = dimsOf(row(2, 'unit'));       // battery 80 %
  assert.deepStrictEqual(unit, { valueFont: 5, valueW: 16, inkH: 18, iconW: 8, iconH: 9, unitInline: true,
    valueDesc: false, unitDesc: false, headH: 0, headW: 0 });
  const icon = dimsOf(row(2, 'icon'));
  assert.strictEqual(icon.iconW, 14); assert.strictEqual(icon.iconH, 23); assert.strictEqual(icon.unitInline, false);
  const only = dimsOf(row(2, 'iconly'));
  assert.strictEqual(only.inkH, 0); assert.strictEqual(only.valueW, 0); assert.strictEqual(only.iconW, 14);
  const none = dimsOf(row(2, 'none'));
  assert.strictEqual(none.iconW, 0); assert.strictEqual(none.valueW, 16);
  const empty = dimsOf(row(0), ctx());
  assert.strictEqual(empty.inkH, 18); assert.strictEqual(empty.valueW, 0); assert.strictEqual(empty.iconW, 0);
  // font 31 resolves to the list default; an explicit font wins
  assert.strictEqual(dimsOf(row(0, 'icon', 31), ctx({ defaultFont: 7 })).inkH, 21);
  assert.strictEqual(dimsOf(row(0, 'icon', 11)).inkH, 30);
  assert.strictEqual(fr.frMeasureRow(row(0), ctx(), 11, true).dims.inkH, 30, 'font override (a replacer)');
});

test('dims: descenders, the heart-rate / steps icon boxes, and the time with its AM / PM unit', () => {
  assert.strictEqual(dimsOf(row(30, 'none')).valueDesc, false);               // Sat 04
  const c12 = ctx({ opts: Object.assign({}, ctx().opts, { hour12: true }) });
  const t = dimsOf(row(35, 'unit'), c12);
  assert.strictEqual(t.valueW, 4 * 8); assert.strictEqual(t.iconW, 16); assert.strictEqual(t.unitInline, true);
  assert.strictEqual(dimsOf(row(12, 'icon')).iconW, 20);
  assert.strictEqual(dimsOf(row(25, 'icon')).iconW, 12);
});

test('dims: a fraction unit and a plugin icon (23 / 46 px)', () => {
  const sel = { plugin: 'u', category: 'electricity', item: 'spot_price', property: 'price', shape: 'n' };
  const prow = { id: 'p', sel, ident: 'unit', font: 31 };
  const key = require('../src/pkjs/face_values').faceSelKey(prow, { defaultFont: 5 });
  const cat = { c: [], lv: {} };
  cat.lv[key] = { value: '7.4', unit: 'c/kWh' };
  const d = dimsOf(prow, ctx({ cat }));
  assert.strictEqual(d.unitInline, false);
  assert.strictEqual(d.iconW, 24);                       // "kWh" is the wider part
  assert.strictEqual(d.iconH, fl.flFractionLayout(0, 'c').h);
  const irow = { id: 'p', sel: Object.assign({}, sel, { shape: 'i' }), ident: 'icon', font: 31 };
  const small = dimsOf(irow, ctx({ cat }));
  assert.deepStrictEqual([small.iconW, small.iconH, small.inkH], [23, 23, 0]);
  const big = dimsOf(Object.assign({}, irow, { font: 11 }), ctx({ cat }));
  assert.deepStrictEqual([big.iconW, big.iconH], [46, 46]);
});

test('dims: a header adds its height and width in the header font', () => {
  const d = dimsOf(row(10, 'icon', 31, { header: { parts: ['cat'], font: 0 } }));
  assert.strictEqual(d.headH, fl.flHeaderHeight(0, 'Health'));
  assert.strictEqual(d.headW, 48);
  const m = fr.frMeasureRow(row(10, 'icon', 31, { header: { parts: ['cat'], font: 0 } }), ctx(), -1, false);
  assert.strictEqual(m.dims.headH, 0, 'a rotating member has no header');
  assert.strictEqual(m.headText, '');
});

test('a plain column is placed exactly as flLayoutColumn places the same dims', () => {
  const slots = [row(35, 'unit'), row(30, 'none'), row(0)];
  const col = fr.frBuildColumn(slots, fl.FL_LEFT, ctx(), false, 0);
  const direct = fl.flLayoutColumn(slots.map((s) => ({ dims: dimsOf(s) })), fl.FL_LEFT);
  assert.strictEqual(col.items.length, 3);
  col.items.forEach((it, i) => { assert.deepStrictEqual(it.placed, direct[i]); assert.strictEqual(it.src, i); assert.strictEqual(it.visible, true); });
  assert.deepStrictEqual(col.state.map((s) => s.kind), ['drawn', 'drawn', 'drawn']);
  assert.strictEqual(col.items[2].empty, true);
  assert.strictEqual(col.items[0].empty, false);
});

test('a rotating group draws its first member in a slot as high as its tallest member', () => {
  const g = { rotating: true, interval: 3, members: [row(30, 'none'), row(2, 'icon', 11)] };   // date (font 5) then battery in 2XL Bitham
  const col = fr.frBuildColumn([g], fl.FL_CENTER, ctx(), false, 0);
  const it = col.items[0];
  assert.strictEqual(it.rotating, true);
  assert.strictEqual(it.fv.value, 'Sat 04');
  assert.strictEqual(it.font, 5);
  const tall = fl.flSlotHeight([dimsOf(g.members[0]), dimsOf(g.members[1])]);
  assert.strictEqual(it.placed.slotH, tall);
  assert.ok(tall > fl.flItemHeight(dimsOf(g.members[0])));
});

test('edge boxes: an empty slot gets a tappable outline at the column edge', () => {
  const left = fr.frBuildColumn([row(0)], fl.FL_LEFT, ctx(), false, 0).items[0].box;
  const right = fr.frBuildColumn([row(0)], fl.FL_RIGHT, ctx(), false, 0).items[0].box;
  const centre = fr.frBuildColumn([row(0)], fl.FL_CENTER, ctx(), false, 0).items[0].box;
  assert.strictEqual(left.x, 7); assert.strictEqual(left.w, 36);
  assert.strictEqual(right.x + right.w, 193);
  assert.strictEqual(centre.x, 82);
  assert.strictEqual(left.h, 18);
});

const al = (place, extra) => Object.assign({ op: 'lt', value: 10, highlight: true }, place ? { place } : {}, extra || {});

test('alarms off: Blank keeps its slot as an outline, Hidden and Replace are not drawn', () => {
  const slots = [row(35, 'none'), row(2, 'none', 31, { alarm: al('blank') }), row(10, 'none', 31, { alarm: al('hidden') }),
    row(12, 'none', 31, { alarm: al('replace') })];
  const col = fr.frBuildColumn(slots, fl.FL_LEFT, ctx(), false, 0);
  assert.deepStrictEqual(col.items.map((i) => i.src), [0, 1]);
  assert.strictEqual(col.items[1].hidden, true);
  assert.deepStrictEqual(col.state.map((s) => s.kind), ['drawn', 'drawn', 'off', 'off']);
  // the column holds two items only: they spread as two items do
  const direct = fl.flLayoutColumn([{ dims: dimsOf(slots[0]) }, { dims: dimsOf(slots[1]) }], fl.FL_LEFT);
  assert.strictEqual(col.items[1].placed.slotTop, direct[1].slotTop);
});

test('alarms simulated: Blank / Hidden show, a Replace shows in the slot above, highlight follows the alarm', () => {
  const slots = [row(35, 'none'), row(2, 'none', 31, { alarm: al('blank') }), row(10, 'none', 31, { alarm: al('hidden') }),
    row(12, 'none', 31, { alarm: al('replace') })];
  const col = fr.frBuildColumn(slots, fl.FL_LEFT, ctx(), true, 0);
  // slot 3 replaces slot 2 (the nearest slot above that is not itself a replacer or a hidden-while-off one)
  assert.deepStrictEqual(col.items.map((i) => [i.src, i.from]), [[0, -1], [1, -1], [2, 3]]);
  assert.strictEqual(col.items[1].hidden, false);
  assert.strictEqual(col.items[1].highlight, true);
  assert.strictEqual(col.items[2].fv.value, '72');            // the replacer's own value
  assert.strictEqual(col.items[2].font, 5);                   // in the target's font
  assert.deepStrictEqual(col.state.map((s) => s.kind + ':' + s.by), ['drawn:-1', 'drawn:-1', 'covered:3', 'drawn:-1']);
  assert.strictEqual(col.items[0].highlight, false, 'no alarm, no highlight');
});

test('several replacers of one slot rotate by the minute', () => {
  const slots = [row(35, 'none'), row(10, 'none', 31, { alarm: al('replace') }), row(12, 'none', 31, { alarm: al('replace') })];
  const at = (min) => fr.frBuildColumn(slots, fl.FL_LEFT, ctx(), true, min).items[0].from;
  assert.strictEqual(at(0), 1);
  assert.strictEqual(at(1), 2);
  assert.strictEqual(at(2), 1);
});

test('items beyond the column are overflow: kept in the model, faded, state overflow', () => {
  const slots = [];
  for (let i = 0; i < 8; i++) { slots.push(row(35, 'none', 11)); }   // 8 x 30 px digits do not fit 214 px
  const col = fr.frBuildColumn(slots, fl.FL_CENTER, ctx(), false, 0);
  const shown = col.items.filter((i) => i.visible).length;
  assert.ok(shown > 0 && shown < 8, 'shown ' + shown);
  assert.strictEqual(col.items.length, 8);
  assert.deepStrictEqual(col.state.map((s) => s.kind), col.items.map((i) => (i.visible ? 'drawn' : 'overflow')));
});

test('an empty list builds an empty column', () => {
  const c = fr.frBuildColumn([], fl.FL_LEFT, ctx(), false, 0);
  assert.deepStrictEqual(c, { items: [], state: [] });
});

test('selection stepping and the selection after a removal', () => {
  assert.strictEqual(fr.frStep(5, 2, 1), 3);
  assert.strictEqual(fr.frStep(5, 2, -1), 1);
  assert.strictEqual(fr.frStep(5, 0, -1), 0);
  assert.strictEqual(fr.frStep(5, 4, 1), 4);
  assert.strictEqual(fr.frStep(0, 0, 1), -1);
  assert.strictEqual(fr.frStep(3, -1, 1), 0);
  assert.strictEqual(fr.frAfterRemove(4, 2), 2);
  assert.strictEqual(fr.frAfterRemove(4, 4), 3);
  assert.strictEqual(fr.frAfterRemove(0, 0), -1);
});
