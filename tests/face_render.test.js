// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The pure model of the face preview (src/ts/face_render.ts): widget dims from what a row shows, the column
// build with the alarm placement, selection stepping.
const test = require('node:test');
const assert = require('node:assert');
const fr = require('../src/pkjs/face_render');
const fl = require('../src/pkjs/face_layout');

const NOW = new Date(2026, 6, 4, 14, 5, 9);
const ctx = (extra) => Object.assign({
  now: NOW, opts: { hour12: false, lang: 0, decimalSeparator: '.', altTzOffset: 0, altName: 'ALT' },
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
  assert.strictEqual(icon.iconW, 11); assert.strictEqual(icon.iconH, 18);   // battery in font 5 (digits 18): 14 x 23 scaled to 18 assert.strictEqual(icon.unitInline, false);
  const only = dimsOf(row(2, 'iconly'));
  assert.strictEqual(only.inkH, 0); assert.strictEqual(only.valueW, 0); assert.strictEqual(only.iconW, 11); assert.strictEqual(only.iconH, 18);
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
  assert.strictEqual(dimsOf(row(12, 'icon')).iconW, 16);   // heart: 20 x 23 designed, 18 px high here
  assert.strictEqual(dimsOf(row(25, 'icon')).iconW, 9);    // sleep bar: 12 x 23 designed
});

test('dims: a native icon follows the font (digit ink height, 12..46), icon-only too', () => {
  const heights = { 3: 14, 5: 18, 11: 30, 15: 42, 0: 12 };   // font -> icon h (font 0: digits 9 -> floor 12)
  for (const f in heights) {
    const d = dimsOf(row(12, 'icon', Number(f)));            // heart
    assert.strictEqual(d.iconH, heights[f], 'font ' + f);
    assert.strictEqual(d.iconW, fl.flNativeIconW(20, heights[f]), 'font ' + f);
    const o = dimsOf(row(12, 'iconly', Number(f)));
    assert.strictEqual(o.iconH, heights[f], 'iconly font ' + f);
    assert.strictEqual(o.inkH, 0);
  }
  assert.strictEqual(fl.flNativeIconH(60), 46);
  assert.strictEqual(fl.flNativeIconH(11), 12);
});

test('dims: a fraction unit and a plugin icon (23 px, and the font-fitted height of a large font)', () => {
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
  assert.deepStrictEqual([big.iconW, big.iconH], [30, 30]);   // 2XL Bitham: digit ink 30 px
});

test('dims: a multi-token unit is the tokens side by side (each as wide as its wider half), one shared fraction height', () => {
  const sel = { plugin: 'u', category: 'weather', item: 'location', property: 'rain', shape: 's', stat: { fn: 'hi', hours: 12 } };
  const prow = { id: 'p', sel, ident: 'unit', font: 31 };
  const key = require('../src/pkjs/face_values').faceSelKey(prow, { defaultFont: 5 });
  const cat = { c: [], lv: {} };
  cat.lv[key] = { value: '3', unit: 'mm/h\x1ehi/12h' };
  const d = dimsOf(prow, ctx({ cat }));
  assert.strictEqual(d.unitInline, false);
  assert.strictEqual(d.iconW, 2 * 8 + fl.FL_UNIT_TOKEN_GAP + 3 * 8, '"mm" over "h", gap, "hi" over "12h" (8 px a character)');
  assert.strictEqual(d.iconH, fl.flFractionLayout(0, 'hi').h, 'a tall numerator ("hi") keeps the full stack for both');
  cat.lv[key] = { value: '3', unit: 'mm/h\x1ec/kWh' };
  assert.strictEqual(dimsOf(prow, ctx({ cat })).iconH, fl.flFractionLayout(0, 'mm').h, 'all numerators short: the trimmed stack');
  cat.lv[key] = { value: '3', unit: 'mm\x1e12h' };
  const p = dimsOf(prow, ctx({ cat }));
  assert.strictEqual(p.unitInline, true, 'no fraction: inline text');
  assert.strictEqual(p.iconW, 6 * 8);
  const e = fr.frUnitExtent([{ top: 'mm', bot: 'h', frac: true }, { top: 'x', bot: '', frac: false }], ctx());
  assert.deepStrictEqual([e.w, e.xs, e.ws], [16 + fl.FL_UNIT_TOKEN_GAP + 8, [0, 16 + fl.FL_UNIT_TOKEN_GAP], [16, 8]]);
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
  col.items.forEach((it, i) => { assert.deepStrictEqual(it.placed, direct[i]); assert.strictEqual(it.src, i); });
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

test('items beyond the column are all drawn: space-between, overlapping, first at the top, last at the bottom', () => {
  const slots = [];
  for (let i = 0; i < 12; i++) { slots.push(row(35, 'none', 11)); }   // 12 x 30 px digits do not fit 214 px
  const col = fr.frBuildColumn(slots, fl.FL_CENTER, ctx(), false, 0);
  assert.strictEqual(col.items.length, 12);
  assert.deepStrictEqual(col.state.map((s) => s.kind), col.items.map(() => 'drawn'));
  const b = fl.flColumnBounds(fl.FL_SCREEN_H, fl.FL_STRIP_W);
  const p = col.items.map((i) => i.placed);
  assert.strictEqual(p[0].slotTop, b.top);
  assert.strictEqual(p[11].slotTop + p[11].slotH, b.bottom);
  assert.ok(p[1].slotTop < p[0].slotTop + p[0].slotH, 'overlap');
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

// ------------------------------------------------------------------ alarm simulation

const alm = (extra) => Object.assign({ op: 'lt', value: 20 }, extra || {});
const colOf = (slots, simulate, pos) => fr.frBuildColumn(slots, pos === undefined ? fl.FL_LEFT : pos, ctx(), simulate, 14 * 60);

test('simulation: every alarm row counts as active (Blank / Hidden shown in place, a replacer takes its target slot)', () => {
  const slots = [row(2, 'icon'), row(3, 'icon', 31, { alarm: alm({ place: 'blank', highlight: true }) }),
    row(10, 'icon', 31, { alarm: alm({ place: 'hidden', border: true }) }), row(12, 'icon', 31, { alarm: alm({ place: 'replace', vibe: true }) })];
  const off = colOf(slots, false);
  assert.deepStrictEqual(off.items.map((i) => [i.src, i.hidden, i.highlight]), [[0, false, false], [1, true, false]]);
  assert.deepStrictEqual(off.state.map((s) => s.kind), ['drawn', 'drawn', 'off', 'off']);
  const on = colOf(slots, true);
  const kinds = on.items.map((i) => [i.src, i.from, i.hidden, i.highlight]);
  assert.strictEqual(on.items.length, 3);           // slot 2 shown, slot 3 replaces slot 2 (the slot above)
  assert.deepStrictEqual(kinds[0], [0, -1, false, false]);
  assert.deepStrictEqual(kinds[1], [1, -1, false, true]);   // Blank shown, highlighted
  assert.strictEqual(on.items[2].src, 2);
  assert.strictEqual(on.state[3].kind === 'drawn' || on.state[3].kind === 'covered', true);
});

test('simulation: a replacer is drawn in the slot above; highlight follows the replacer', () => {
  const slots = [row(2, 'icon'), row(12, 'icon', 31, { alarm: alm({ place: 'replace', highlight: true }) })];
  const on = colOf(slots, true);
  assert.strictEqual(on.items.length, 1);
  assert.strictEqual(on.items[0].src, 0); assert.strictEqual(on.items[0].from, 1); assert.strictEqual(on.items[0].highlight, true);
  assert.strictEqual(on.state[0].kind, 'covered');
});

test('frHighlightBox: the value box padded by 3, icon box for an icon-only widget, clamped to the face', () => {
  const slots = [row(2, 'unit', 31, { alarm: alm({ highlight: true }) }), row(2, 'iconly', 31, { alarm: alm({ highlight: true }) }), row(2, 'icon')];
  const c = colOf(slots, true);
  const a = c.items[0], p = a.placed;
  const b = fr.frHighlightBox(a);
  const y0 = Math.max(5, p.valueY - 3);
  assert.deepStrictEqual(b, { x: Math.max(5, p.valueX - 3), y: y0, w: b.w, h: p.valueY + p.valueH + 3 - y0 });
  assert.strictEqual(b.w, p.valueW + 6 - Math.max(0, 5 - (p.valueX - 3)));
  const ic = c.items[1], ib = fr.frHighlightBox(ic);
  assert.strictEqual(ib.h, ic.placed.iconH + 6);
  assert.strictEqual(fr.frHighlightBox(c.items[2]), null);       // no highlight
  assert.strictEqual(fr.frHighlightBox(colOf(slots, false).items[0]), null);   // not simulating
  // clamped inside the strip
  const edge = { highlight: true, empty: false, hidden: false, fv: { value: 'x' }, placed: { valueX: 0, valueY: 0, valueW: 300, valueH: 400, iconW: 0 } };
  assert.deepStrictEqual(fr.frHighlightBox(edge), { x: 5, y: 5, w: 190, h: 218 });
});

test('frHighlightBox: a header joins the box (union with the header box, same pad and clamp)', () => {
  const slots = [row(2, 'unit', 31, { header: { parts: ['cat'], font: 0 }, alarm: alm({ highlight: true }) })];
  const it = colOf(slots, true).items[0], p = it.placed, b = fr.frHighlightBox(it);
  assert.ok(p.hasHead && it.headText !== '');
  const x0 = Math.max(5, Math.min(p.valueX, p.headX) - 3), y0 = Math.max(5, Math.min(p.valueY, p.headY) - 3);
  const x1 = Math.min(195, Math.max(p.valueX + p.valueW, p.headX + p.headW) + 3), y1 = Math.min(223, Math.max(p.valueY + p.valueH, p.headY + p.headH) + 3);
  assert.deepStrictEqual(b, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  assert.ok(b.y <= p.headY, 'the box reaches the header top');
});

test('frBorderOn: only while simulating and when an alarm row has the border signal', () => {
  const a = [row(2, 'icon', 31, { alarm: alm({ border: true }) })], b = [row(2, 'icon', 31, { alarm: alm({ vibe: true }) })];
  assert.strictEqual(fr.frBorderOn([b, a], true), true);
  assert.strictEqual(fr.frBorderOn([b, a], false), false);
  assert.strictEqual(fr.frBorderOn([b, []], true), false);
  assert.strictEqual(fr.frBorderOn([[{ rotating: true, members: [] }], []], true), false);
});

test('frBandRects: the 6 px band round the frame (cf_band_rects)', () => {
  const rs = fr.frBandRects(200, 228, 10, 6);
  let px = 0;
  rs.forEach((r) => { px += r.w * r.h; });
  const inner = 188 * 216;
  // the full band less its rounded corners
  assert.ok(px > 200 * 228 - inner - 4 * 100 && px < 200 * 228 - inner, String(px));
  const cover = (x, y) => rs.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  assert.ok(cover(0, 100) && cover(5, 100) && !cover(6, 100), 'left edge');
  assert.ok(cover(199, 100) && cover(100, 227) && cover(100, 0) && !cover(100, 6) && !cover(100, 221), 'other edges');
  let cnt = 0;
  for (let y = 0; y < 228; y++) { for (let x = 0; x < 200; x++) { if (cover(x, y) !== fr.frInBand(200, 228, 10, x, y, 6)) { cnt++; } } }
  assert.strictEqual(cnt, 0, 'rects == cf_in_band pixels');
  assert.strictEqual(fr.frInBand(200, 228, 10, 100, 100, 6), false);
  assert.strictEqual(fr.frInBand(200, 228, 10, 0, 0, 6), false);   // the rounded corner
});

test('a plugin with nothing keeps the size and place of a plugin showing a value', () => {
  const sel = { plugin: 'p', category: 'c', item: 'i', property: 'x', shape: 'x' };
  const mk = (rec) => ({ ctx: ctx({ opts: Object.assign({}, ctx().opts, { keyOf: () => 'k' }), cat: { v: 2, c: [], lv: { k: rec } } }) });
  const plug = row('p', 'none', 31, { sel });
  const build = (rec) => fr.frBuildColumn([row(30, 'none'), plug, row(30, 'none')], fl.FL_LEFT, mk(rec).ctx, false, 0);
  const shown = build({ value: '--', unit: '' }).items[1];
  const nothing = build({ value: '', unit: '' }).items[1];
  assert.strictEqual(nothing.fv.value, '');
  assert.strictEqual(nothing.placed.slotH, shown.placed.slotH);
  assert.strictEqual(nothing.placed.slotTop, shown.placed.slotTop);
  assert.strictEqual(nothing.placed.valueY, shown.placed.valueY);
  assert.strictEqual(nothing.box.h, shown.box.h);
  assert.strictEqual(nothing.box.w, 36);   // the Blank outline: the extent of "--" (16) widened to the minimum outline width
  assert.ok(nothing.box.h >= 18);
  // the slots below do not move either
  const a = build({ value: '', unit: '' }).items, b = build({ value: '--', unit: '' }).items;
  assert.strictEqual(a[2].placed.slotTop, b[2].placed.slotTop);
});

test('a plugin with nothing draws no icon and no unit, whatever the identifier mode: the box is the Blank outline (minimum width)', () => {
  const mk = (rec) => ctx({ opts: Object.assign({}, ctx().opts, { keyOf: () => 'k' }), cat: { v: 2, c: [], lv: { k: rec } } });
  const sels = [
    { plugin: 'p', category: 'c', item: 'i', property: 'x', shape: 'x', iconProperty: 'icon' },   // value + icon property
    { plugin: 'p', category: 'c', item: 'i', property: 'x', shape: 'i' },                           // an icon-only slot
    { plugin: 'p', category: 'c', item: 'i', property: 'x', shape: 'x' },
  ];
  const ref = fr.frBuildColumn([row(30, 'none'), row('p', 'none', 31, { sel: sels[2] }), row(30, 'none')], fl.FL_LEFT, mk({ value: '--', unit: '' }), false, 0).items[1];
  sels.forEach((sel) => {
    ['icon', 'unit', 'none', 'iconly'].forEach((ident) => {
      const col = fr.frBuildColumn([row(30, 'none'), row('p', ident, 31, { sel }), row(30, 'none')], fl.FL_LEFT, mk({ value: '', unit: '' }), false, 0);
      const it = col.items[1];
      const tag = JSON.stringify([sel.shape, sel.iconProperty, ident]);
      assert.strictEqual(it.fv.icon, null, tag);
      assert.strictEqual(it.fv.unit, '', tag);
      assert.ok(!it.fv.iconOnly, tag);
      assert.strictEqual(it.placed.iconW, 0, tag);
      assert.strictEqual(it.box.w, 36, tag);
      assert.strictEqual(it.box.h, ref.box.h, tag);
    });
  });
});

test('a plugin value with nothing to show gets the Blank outline box (same slot geometry, bare minimum width)', () => {
  const fv = require('../src/pkjs/face_values');
  const sel = { plugin: 'p', category: 'c', item: 'i', instanceId: '', property: 'temp', shape: 'n' };
  const prow = (header) => ({ id: 'p', ident: 'unit', font: 31, sel, header });
  const key = fv.faceSelKey(prow(false), {});
  const blankCtx = (rec) => ctx({ cat: { v: 2, c: [], lv: { [key]: rec } } });
  const blank = fr.frBuildColumn([prow(false)], fl.FL_RIGHT, blankCtx({ value: '', unit: '' }), false, 0).items[0];
  const shown = fr.frBuildColumn([prow(false)], fl.FL_RIGHT, blankCtx({ value: '1', unit: 'C' }), false, 0).items[0];
  assert.strictEqual(blank.fv.blank, true);
  assert.strictEqual(blank.box.w, 36);
  assert.strictEqual(blank.box.x + blank.box.w, 193);
  assert.strictEqual(blank.box.h, blank.placed.slotH);
  assert.strictEqual(blank.placed.slotH, shown.placed.slotH);
  assert.strictEqual(blank.placed.slotTop, shown.placed.slotTop);
  assert.strictEqual(fr.frHighlightBox(Object.assign({}, blank, { highlight: true })), null);
});

test('alarms simulated: both signal sets count as active (the union of the signals)', () => {
  const only2 = { op: 'lt', value: 10, place: 'blank', sig2: { highlight: true, border: true } };
  const slots = [row(35, 'none'), row(2, 'none', 31, { alarm: only2 })];
  const col = fr.frBuildColumn(slots, fl.FL_LEFT, ctx(), true, 0);
  assert.strictEqual(col.items[1].highlight, true, 'a Signal 2 highlight shows');
  assert.strictEqual(fr.frBorderOn([slots], true), true, 'a Signal 2 border shows');
  assert.strictEqual(fr.frBorderOn([slots], false), false);
  const none = { op: 'lt', value: 10, place: 'blank', sig2: { vibe: true } };
  assert.strictEqual(fr.frBorderOn([[row(2, 'none', 31, { alarm: none })]], true), false);
});
