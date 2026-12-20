// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The one-time conversion of font-sized bars (and icons alone) to sizes of their own (src/ts/size_migrate.ts): every row keeps the pixel
// size it was drawn with. The oracle is the old watch rule written out here: vertical length = digit_h, horizontal 2 * digit_w (at most
// the column's room), thickness = the Thickness option's battery icon width (or Auto: that of the row's own font), 4..min(length, 144).
const { test } = require('node:test');
const assert = require('node:assert');
const sm = require('../src/pkjs/size_migrate');
const fl = require('../src/pkjs/face_layout');

const DH = [9, 9, 11, 14, 15, 18, 14, 21, 20, 18, 22, 30, 25, 27, 29, 42, 42];
const DW = [6, 6, 8, 10, 10, 11, 13, 22, 16, 16, 20, 29, 23, 24, 26, 37, 38];
const iconW = (f) => fl.flNativeIconW(14, fl.flNativeIconH(DH[f]));
const lists = (c, l, r) => ({ WidgetListCenter: c || [], WidgetList: l || [], WidgetListRight: r || [] });
const bar = (font, g) => ({ id: 2, ident: 'none', font, gfx: Object.assign({ kind: 'bar' }, g) });

test('bars: every font and thickness option keeps its pixel size (length, thickness) and the font and tf go', () => {
  [0, 3, 5, 7, 11, 12, 15, 16, 31].forEach((font) => {
    [-1, 0, 5, 12, 15].forEach((tf) => {
      [false, true].forEach((horiz) => {
        [0, 1, 2].forEach((col) => {
          const g = {}; if (horiz) { g.horiz = true; } if (tf >= 0) { g.tf = tf; g.t = iconW(tf); }
          const st = lists(); const key = ['WidgetListCenter', 'WidgetList', 'WidgetListRight'][col];
          st[key] = [bar(font, g)];
          assert.strictEqual(sm.migrateBarSizes(st), true);
          const eff = font === 31 ? 12 : font;
          const len = horiz ? Math.min(2 * DW[eff], col === 0 ? 186 : 93) : DH[eff];
          const thick = Math.max(4, Math.min(Math.min(len, 144), tf >= 0 ? iconW(tf) : iconW(eff)));
          const out = st[key][0];
          assert.deepStrictEqual([out.gfx.len, out.gfx.t], [len, thick], 'font ' + font + ' tf ' + tf + ' horiz ' + horiz + ' col ' + col);
          assert.strictEqual(out.gfx.tf, undefined);
          assert.strictEqual(out.font, 31);
          assert.strictEqual(!!out.gfx.horiz, horiz);
        });
      });
    });
  });
});

test('bars: the default 2XL Leco 36 vertical bar becomes 25 x 15 (the default icon-only battery), a horizontal one 46 long; range and style stay; groups and members are reached', () => {
  const st = lists([bar(31, { min: 5, max: 9, battery: true }), { group: 'vstack', members: [bar(31, { horiz: true }), { id: 10, ident: 'icon', font: 5 }] }]);
  assert.strictEqual(sm.migrateBarSizes(st), true);
  assert.deepStrictEqual(st.WidgetListCenter[0].gfx, { kind: 'bar', min: 5, max: 9, battery: true, len: 25, t: 15 });
  assert.deepStrictEqual(st.WidgetListCenter[1].members[0].gfx, { kind: 'bar', horiz: true, len: 46, t: 15 });
  assert.strictEqual(st.WidgetListCenter[1].members[1].gfx, undefined);
  assert.strictEqual(st.WidgetListCenter[1].members[1].font, 5, 'a number row keeps its font');
});

test('bars: older px forms (t, or a vertical bar\'s w) become the nearest option, the font\'s own thickness stays Auto; a horizontal bar\'s old w is no thickness', () => {
  const st = lists([bar(12, { w: 20 }), bar(12, { horiz: true, w: 69 }), bar(12, { horiz: true, w: 69, t: 9 }), bar(5, { t: 11 }), bar(12, { t: 15 })]);
  sm.migrateBarSizes(st);
  assert.deepStrictEqual(st.WidgetListCenter.map((e) => [e.gfx.len, e.gfx.t]), [[25, 18], [46, 15], [46, 9], [18, 11], [25, 15]]);
});

test('bars: a bar already in px is left alone, a second run changes nothing, and nothing to do is false', () => {
  const st = lists([bar(31, { len: 80, t: 7, horiz: true })]);
  assert.strictEqual(sm.migrateBarSizes(st), false);
  assert.deepStrictEqual(st.WidgetListCenter[0].gfx, { kind: 'bar', len: 80, t: 7, horiz: true });
  const st2 = lists([bar(5, {})]);
  assert.strictEqual(sm.migrateBarSizes(st2), true);
  const once = JSON.stringify(st2);
  assert.strictEqual(sm.migrateBarSizes(st2), false);
  assert.strictEqual(JSON.stringify(st2), once);
  assert.strictEqual(sm.migrateBarSizes({}), false);
  assert.strictEqual(sm.migrateBarSizes(null), false);
});

// ---- icons alone: the Height they had from the font
const LARGE = [7, 10, 11, 12, 13, 14, 15, 16];
const WEATHER = '00000000-0000-0000-0001-000000000002';
const COND = { plugin: WEATHER, category: 'weather', item: 'location', property: 'condition', shape: 'i' };
const WITHICON = { plugin: WEATHER, category: 'weather', item: 'location', property: 'temperature', shape: 'n', iconProperty: 'condition' };

test('icons: a native icon in Icon only keeps its height (the digit height of its font, 12..46, font 31 = 25) as ih, the font goes', () => {
  [0, 1, 3, 5, 7, 11, 12, 15, 16, 31].forEach((font) => {
    const st = lists([{ id: 10, ident: 'iconly', font }]);
    const eff = font === 31 ? 12 : font;
    const want = Math.max(12, Math.min(46, DH[eff]));
    const changed = sm.migrateIconHeights(st);
    const e = st.WidgetListCenter[0];
    assert.strictEqual(e.ih, want === 25 ? undefined : want, 'font ' + font);
    assert.strictEqual(e.font, 31);
    assert.strictEqual(changed, want !== 25 || font !== 31, 'font ' + font);
  });
});

test('icons: a plugin icon / image reading keeps 23..46 by the font (font 31 = 25), an icon property in Icon only 46 / 23 by the font; icons beside a value and numbers are left alone', () => {
  const rows = [];
  [0, 5, 7, 11, 15, 31].forEach((font) => {
    rows.push({ id: 'p', sel: COND, ident: 'icon', font });
    rows.push({ id: 'p', sel: Object.assign({}, COND, { shape: 'm' }), ident: 'icon', font });
    rows.push({ id: 'p', sel: WITHICON, ident: 'iconly', font });
  });
  const st = lists(rows);
  rows.push({ id: 'p', sel: WITHICON, ident: 'icon', font: 11 }, { id: 10, ident: 'icon', font: 5 });   // beside a value: not touched
  sm.migrateIconHeights(st);
  const out = st.WidgetListCenter;
  [0, 5, 7, 11, 15, 31].forEach((font, k) => {
    const eff = font === 31 ? 12 : font;
    const bm = Math.max(23, Math.min(46, DH[eff]));
    assert.strictEqual(out[k * 3].ih, bm === 25 ? undefined : bm, 'icon reading, font ' + font);
    assert.strictEqual(out[k * 3 + 1].ih, bm === 25 ? undefined : bm, 'image reading, font ' + font);
    assert.strictEqual(out[k * 3 + 2].ih, LARGE.indexOf(eff) !== -1 ? 46 : 23, 'icon property alone, font ' + font);
    [0, 1, 2].forEach((j) => assert.strictEqual(out[k * 3 + j].font, 31));
  });
  assert.deepStrictEqual([out[18].ih, out[18].font, out[19].ih, out[19].font], [undefined, 11, undefined, 5]);
});

test('icons: members of groups are reached; a second run and a row that has its Height change nothing', () => {
  const st = lists([{ group: 'vstack', members: [{ id: 2, ident: 'iconly', font: 15 }, { id: 10, ident: 'icon', font: 5 }] }, { id: 2, ident: 'iconly', font: 15, ih: 20 }]);
  assert.strictEqual(sm.migrateIconHeights(st), true);
  assert.strictEqual(st.WidgetListCenter[0].members[0].ih, 42);
  assert.strictEqual(st.WidgetListCenter[1].ih, 20, 'a row that already has a Height keeps it');
  assert.strictEqual(sm.migrateIconHeights(st), false);
  assert.strictEqual(sm.migrateIconHeights({}), false);
});
