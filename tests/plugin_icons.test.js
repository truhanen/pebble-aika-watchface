// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// The last plugin icons stored at fetch time (plugin_last_values.ts), baked into the catalogue (`li`), drawn by
// the face preview (face_values.ts faceIconPaths / bmp) and shown inline in the dialog's Now line.
const test = require('node:test');
const assert = require('node:assert');
const lv = require('../src/pkjs/plugin_last_values');
const fv = require('../src/pkjs/face_values');
const dlg = require('../src/pkjs/config_widget_dialog');
const fr = require('../src/pkjs/face_render');
const fh = require('./face_harness');
const { packPluginData } = require('../src/pkjs/plugins_parse');

const WEATHER = '00000000-0000-0000-0001-000000000002';
const NOW = new Date(2026, 6, 4, 14, 5, 9);
const O24 = { hour12: false, lang: 0, decimalSeparator: '.', altTzOffset: 0, altName: 'ALT' };

// A PluginIcon (4 bpp nibbles: 0 ink, 1 fill, 2 clear) from rows of classes.
function icon(rows) {
  const w = rows[0].length, h = rows.length, stride = Math.ceil(w / 2), pixels = [];
  for (let y = 0; y < h; y++) {
    for (let b = 0; b < stride; b++) {
      const hi = rows[y][b * 2], lo = b * 2 + 1 < w ? rows[y][b * 2 + 1] : 2;
      pixels.push((hi << 4) | lo);
    }
  }
  return { width: w, height: h, palette: [0xc0, 0xff, 0x00], pixels };
}
const ROWS = [[2, 0, 0, 2, 2], [0, 1, 1, 0, 2], [2, 0, 0, 2, 2]];   // 5 x 3
const SELS = [
  { plugin: WEATHER, category: 'weather', item: 'location', property: 'condition', shape: 'icon' },
  { plugin: WEATHER, category: 'weather', item: 'location', property: 'temperature', iconProperty: 'condition' },
];
const SELS_JSON = JSON.stringify(SELS);
const keyOf = (i, px) => dlg.selKey(Object.assign(dlg.cleanSel(SELS[i]), px ? { px } : {}));

test('pack / unpack round trip, 2 bits per pixel, odd sizes, size bound', () => {
  const st = lv.packIcon(icon(ROWS));
  assert.strictEqual(st.w, 5); assert.strictEqual(st.h, 3);
  assert.deepStrictEqual(lv.unpackIcon(st), [].concat.apply([], ROWS));
  assert.strictEqual(Buffer.from(st.d, 'base64').length, Math.ceil(15 / 4));
  // the largest icon: 46 x 46 -> 529 bytes -> 706 base64 chars
  const big = [];
  for (let y = 0; y < 46; y++) { const r = []; for (let x = 0; x < 46; x++) { r.push((x * 7 + y * 3) % 3); } big.push(r); }
  const bs = lv.packIcon(icon(big));
  assert.strictEqual(bs.d.length, 706);
  assert.deepStrictEqual(lv.unpackIcon(bs), [].concat.apply([], big));
  assert.strictEqual(lv.packIcon({ width: 47, height: 1, palette: [], pixels: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }), null);
  assert.strictEqual(lv.unpackIcon({ w: 5, h: 3, d: '!!' }), null);
  assert.strictEqual(lv.unpackIcon({ w: 50, h: 50, d: 'AAAA' }), null);
});

test('update: stores by selection key, keeps the previous, prunes to current selections', () => {
  const r0 = [{ slot: 0, value: '@', unit: '', icon: icon(ROWS) }, { slot: 1, value: '21', unit: '°C', icon: icon([[0, 1], [1, 0]]) }];
  const j1 = lv.updateLastIcons(null, r0, SELS_JSON);
  const o1 = JSON.parse(j1);
  assert.deepStrictEqual(Object.keys(o1).sort(), [keyOf(0), keyOf(1)].sort());
  // a later fetch without an icon keeps the old one
  const j2 = lv.updateLastIcons(j1, [{ slot: 0, value: '--', unit: '' }], SELS_JSON);
  assert.deepStrictEqual(JSON.parse(j2), o1);
  // dropping selection 1 prunes its icon, also from an old store
  const only0 = JSON.stringify([SELS[0]]);
  assert.deepStrictEqual(Object.keys(JSON.parse(lv.updateLastIcons(j2, [], only0))), [keyOf(0)]);
  // junk is ignored
  assert.deepStrictEqual(JSON.parse(lv.updateLastIcons('garbage', [], SELS_JSON)), {});
  assert.deepStrictEqual(JSON.parse(lv.updateLastIcons(JSON.stringify({ x: { w: 1 } }), [{ slot: 9, value: '', unit: '', icon: icon(ROWS) }], SELS_JSON)), {});
});

test('bake: li of the current selections only, null when nothing', () => {
  const j = lv.updateLastIcons(null, [{ slot: 0, value: '@', unit: '', icon: icon(ROWS) }], SELS_JSON);
  const li = lv.bakeLastIcons(j, SELS_JSON);
  assert.deepStrictEqual(Object.keys(li), [keyOf(0)]);
  assert.strictEqual(lv.bakeLastIcons(j, JSON.stringify([SELS[1]])), null, 'pruned');
  assert.strictEqual(lv.bakeLastIcons(null, SELS_JSON), null);
  assert.strictEqual(lv.bakeLastIcons('nope', SELS_JSON), null);
  assert.strictEqual(lv.bakeLastIcons(j, null), null);
});

test('size bound: 32 readings of the largest icon stay under 32 KB with their keys', () => {
  const sels = [], results = [];
  const big = []; for (let y = 0; y < 46; y++) { big.push(new Array(46).fill(0)); }
  for (let i = 0; i < 32; i++) {
    sels.push({ plugin: WEATHER, category: 'weather', item: 'loc' + i, property: 'condition', shape: 'icon', px: 46 });
    results.push({ slot: i, value: '@', unit: '', icon: icon(big) });
  }
  const j = lv.updateLastIcons(null, results, JSON.stringify(sels));
  assert.strictEqual(Object.keys(JSON.parse(j)).length, 32);
  assert.ok(j.length < 32 * 1024, String(j.length));
});

test('face value: the stored bitmap is used (size included), with a fallback', () => {
  const row = { id: 'p', sel: dlg.cleanSel(SELS[0]), ident: 'icon', font: 31 };
  const li = {}; li[keyOf(0)] = lv.packIcon(icon(ROWS));
  const lvv = {}; lvv[keyOf(0)] = { value: '@', unit: '' };
  const withIcon = fv.faceValue(row, NOW, O24, { lv: lvv, li });
  assert.deepStrictEqual(withIcon.bmp, { w: 5, h: 3, d: li[keyOf(0)].d });
  assert.strictEqual(withIcon.iconPx, 23);
  assert.strictEqual(fv.faceValue(row, NOW, O24, { lv: lvv }).bmp, undefined, 'no stored icon: placeholder');
  const bad = {}; bad[keyOf(0)] = { w: 5, h: 3, d: '!!!' };
  assert.strictEqual(fv.faceValue(row, NOW, O24, { lv: lvv, li: bad }).bmp, undefined);
  // a value with an extra icon
  const vrow = { id: 'p', sel: dlg.cleanSel(SELS[1]), ident: 'icon', font: 31 };
  const l2 = {}; l2[keyOf(1)] = { value: '21', unit: '°C' };
  const i2 = {}; i2[keyOf(1)] = lv.packIcon(icon(ROWS));
  const v = fv.faceValue(vrow, NOW, O24, { lv: l2, li: i2 });
  assert.strictEqual(v.value, '21'); assert.ok(v.bmp);
  // an empty reading draws no icon, stored or not
  l2[keyOf(1)] = { value: '', unit: '' };
  const blank = fv.faceValue(vrow, NOW, O24, { lv: l2, li: i2 });
  assert.strictEqual(blank.blank, true); assert.strictEqual(blank.bmp, undefined); assert.strictEqual(blank.icon, null);
  // the large icon is keyed by its size
  const big = { id: 'p', sel: dlg.cleanSel(SELS[0]), ident: 'icon', font: 11 };
  assert.strictEqual(fv.faceValue(big, NOW, O24, { lv: lvv, li }).bmp, undefined, 'the 46 px reading has its own key');
});

test('face paths: ink and fill runs in their colours, clear pixels nothing', () => {
  const svg = fv.faceIconPaths(lv.packIcon(icon(ROWS)), '#111', '#eee');
  assert.ok(svg.indexOf('fill="#111"') !== -1 && svg.indexOf('fill="#eee"') !== -1);
  assert.ok(svg.indexOf('M1 0h2v1h-2z') !== -1, 'a two pixel ink run in row 0');
  assert.ok(svg.indexOf('M1 1h2v1h-2z') !== -1, 'the fill run');
  assert.strictEqual(fv.faceIconPaths({ w: 1, h: 1, d: '' }, 'a', 'b'), '');
});

test('face render: the slot is laid out by the bitmap size', () => {
  const row = { id: 'p', sel: dlg.cleanSel(SELS[0]), ident: 'icon', font: 31 };
  const li = {}; li[keyOf(0)] = lv.packIcon(icon(ROWS));
  const lvv = {}; lvv[keyOf(0)] = { value: '@', unit: '' };
  const ctx = (cat) => ({ now: NOW, opts: O24, cat, defaultFont: 5, measure: (t) => t.length * 8, headerText: () => '' });
  const a = fr.frMeasureRow(row, ctx({ lv: lvv, li }), -1, false).dims;
  assert.strictEqual(a.iconW, 5); assert.strictEqual(a.iconH, 3);
  const b = fr.frMeasureRow(row, ctx({ lv: lvv }), -1, false).dims;
  assert.strictEqual(b.iconW, 23); assert.strictEqual(b.iconH, 23);
});

test('face component: draws the stored bitmap with the theme colours, else the placeholder', () => {
  const row = { id: 'p', sel: SELS[0], ident: 'icon', font: 31 };
  const key = fv.faceSelKey(row, { defaultFont: 5 });
  const mk = (withIcon) => {
    const cat = { v: 2, c: [], lv: {}, li: {} };
    cat.lv[key] = { value: '@', unit: '' };
    if (withIcon) { cat.li[key] = lv.packIcon(icon(ROWS)); }
    return fh.mount({ catalogue: cat, lists: { left: [row], right: [], center: [] }, settings: { SettingColorTime: 0xFF0000, SettingColorBG: 0x0000FF } });
  };
  let m = mk(true);
  try {
    const svg = m.svg().outerHTML;
    assert.ok(svg.indexOf('M1 0h2v1h-2z') !== -1, 'bitmap runs');
    assert.ok(/fill="#ff0000"/i.test(svg) && /fill="#0000ff"/i.test(svg), 'ink = hands colour, fill = background colour');
  } finally { m.close(); }
  m = mk(false);
  try {
    assert.ok(m.svg().outerHTML.indexOf('M1 0h2v1h-2z') === -1);
    assert.ok(m.svg().outerHTML.indexOf('opacity=".6"') !== -1, 'placeholder');
  } finally { m.close(); }
});

test('Now line: inline icon for an icon reading and for a value with an icon, text fallbacks', () => {
  const li = {}, lvv = {};
  lvv[keyOf(0)] = { value: '@', unit: '' }; li[keyOf(0)] = lv.packIcon(icon(ROWS));
  lvv[keyOf(1)] = { value: '21.5', unit: '°C' }; li[keyOf(1)] = lv.packIcon(icon(ROWS));
  const cat = { v: 2, c: [], lv: lvv, li };
  const valueOf = (r) => fv.faceValue(r, NOW, O24, cat);
  const r0 = { id: 'p', sel: dlg.cleanSel(SELS[0]), ident: 'icon', font: 31 };
  const r1 = { id: 'p', sel: dlg.cleanSel(SELS[1]), ident: 'icon', font: 31 };
  const h0 = dlg.nowHtml(r0, cat, 5, valueOf, fv.faceIconPaths);
  assert.ok(/^Now: <svg [^>]*viewBox="0 0 5 3"/.test(h0) && /<\/svg>$/.test(h0), h0);
  const h1 = dlg.nowHtml(r1, cat, 5, valueOf, fv.faceIconPaths);
  assert.ok(/^Now: <svg .*<\/svg> 21\.5 °C$/.test(h1), h1);
  // no stored bitmap or no renderer: the text
  const noLi = { v: 2, c: [], lv: lvv };
  const vo2 = (r) => fv.faceValue(r, NOW, O24, noLi);
  assert.strictEqual(dlg.nowHtml(r0, noLi, 5, vo2, fv.faceIconPaths), 'Now: icon');
  assert.strictEqual(dlg.nowHtml(r1, noLi, 5, vo2, fv.faceIconPaths), 'Now: 21.5 °C');
  assert.strictEqual(dlg.nowHtml(r0, cat, 5, valueOf, undefined), 'Now: icon');
  // status lines stay text
  assert.strictEqual(dlg.nowHtml(r0, { v: 2, c: [], li }, 5, valueOf, fv.faceIconPaths), 'Now: not fetched yet');
  // a large (46 px) icon is scaled down to an inline size
  const bigRows = []; for (let y = 0; y < 46; y++) { bigRows.push(new Array(46).fill(0)); }
  const bigSel = Object.assign(dlg.cleanSel(SELS[0]), { px: 46 });
  const li2 = {}; li2[dlg.selKey(bigSel)] = lv.packIcon(icon(bigRows));
  const lv2 = {}; lv2[dlg.selKey(bigSel)] = { value: '@', unit: '' };
  const cat2 = { v: 2, c: [], lv: lv2, li: li2 };
  const hb = dlg.nowHtml({ id: 'p', sel: SELS[0], ident: 'icon', font: 11 }, cat2, 5, (r) => fv.faceValue(r, NOW, O24, cat2), fv.faceIconPaths);
  assert.ok(/width="16" height="16"/.test(hb), hb);
});
