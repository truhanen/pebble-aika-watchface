// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The last plugin icons stored at fetch time (plugin_last_values.ts), baked into the catalogue (`li`), drawn by
// the face preview (face_values.ts faceIconPaths / bmp).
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
  // an icon reading is scaled to the font's height (23 here: unknown default font), nearest neighbour, aspect kept
  assert.deepStrictEqual(fv.fvIconFit(5, 3, 23), [38, 23]);
  assert.deepStrictEqual([withIcon.bmp.w, withIcon.bmp.h], [38, 23]);
  assert.deepStrictEqual(withIcon.bmp, fv.fvScaleIcon(li[keyOf(0)], 23));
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
  assert.strictEqual(fv.faceValue(big, NOW, O24, { lv: lvv, li }).bmp, undefined, 'the 30 px reading has its own key');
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
  assert.strictEqual(a.iconW, 38); assert.strictEqual(a.iconH, 23);   // 5 x 3 scaled to the font height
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
    const want = fv.faceIconPaths(fv.fvScaleIcon(lv.packIcon(icon(ROWS)), 23), '#ff0000', '#0000ff').match(/d="([^"]{20})/)[1];
    assert.ok(svg.indexOf(want) !== -1, 'the scaled bitmap runs');
    assert.ok(/fill="#ff0000"/i.test(svg) && /fill="#0000ff"/i.test(svg), 'ink = hands colour, fill = background colour');
  } finally { m.close(); }
  m = mk(false);
  try {
    assert.ok(m.svg().outerHTML.indexOf('M1 0h2v1h-2z') === -1);
    assert.ok(m.svg().outerHTML.indexOf('opacity=".6"') !== -1, 'placeholder');
  } finally { m.close(); }
});


test('scaling: nearest neighbour to the target height, aspect kept, wide results capped (same numbers as the watch)', () => {
  assert.deepStrictEqual(fv.fvIconFit(23, 23, 42), [42, 42]);
  assert.deepStrictEqual(fv.fvIconFit(30, 20, 30), [45, 30]);
  assert.deepStrictEqual(fv.fvIconFit(7, 23, 25), [8, 25]);
  assert.deepStrictEqual(fv.fvIconFit(46, 9, 46), [64, 13]);
  assert.deepStrictEqual(fv.fvIconFit(1, 46, 23), [1, 23]);
  // 2 x 2 (ink, fill / clear, ink) doubled to 4 x 4
  const small = lv.packIcon(icon([[0, 1], [2, 0]]));
  const big = fv.fvScaleIcon(small, 4);
  assert.deepStrictEqual([big.w, big.h], [4, 4]);
  assert.deepStrictEqual(lv.unpackIcon(big), [0, 0, 1, 1, 0, 0, 1, 1, 2, 2, 0, 0, 2, 2, 0, 0]);
  assert.deepStrictEqual(fv.fvScaleIcon(small, 2), small, 'already that high: unchanged');
  // 3 x 3 scaled down to 2 x 2 takes pixels floor(i * 3 / 2) = 0 and 1
  const three = lv.packIcon(icon([[0, 1, 2], [1, 2, 0], [2, 0, 1]]));
  assert.deepStrictEqual(lv.unpackIcon(fv.fvScaleIcon(three, 2)), [0, 1, 1, 2]);
});

test('an icon beside a value keeps its own size (not scaled)', () => {
  const vrow = { id: 'p', sel: dlg.cleanSel(SELS[1]), ident: 'icon', font: 11 };
  const key = fv.faceSelKey(vrow, O24);
  const l2 = {}; l2[key] = { value: '21', unit: '\u00b0C' };
  const i2 = {}; i2[key] = lv.packIcon(icon(ROWS));
  const v = fv.faceValue(vrow, NOW, O24, { lv: l2, li: i2 });
  assert.deepStrictEqual([v.bmp.w, v.bmp.h, v.iconPx], [5, 3, 46]);
});

test('an image reading keys by shape and size and is scaled like an icon', () => {
  const msel = { plugin: 'p', category: 'notifications', item: 'n', property: 'app_icon', shape: 'm' };
  const row = { id: 'p', sel: msel, ident: 'icon', font: 15 };
  const key = fv.faceSelKey(row, O24);
  assert.ok(/\|m\|/.test(key) && /\|42\|/.test(key), key);
  assert.strictEqual(key, dlg.selKey(Object.assign(dlg.cleanSel(msel), { px: 42 })));
  const lvv = {}; lvv[key] = { value: '@', unit: '' };
  const li = {}; li[key] = lv.packIcon(icon(ROWS));
  const v = fv.faceValue(row, NOW, O24, { lv: lvv, li });
  assert.deepStrictEqual([v.iconOnly, v.iconPx, v.bmp.h], [true, 42, 38]);   // 5 x 3 at 42 px high would be 70 wide: fitted to the 64 px width cap
});

// ---- colour images (the `image` shape): stored with their own palette ----
// A colour PluginIcon from rows of palette indices.
function cimage(rows, palette) {
  const i = icon(rows);
  return { width: i.width, height: i.height, palette, pixels: i.pixels.map((b, n) => b), colour: true };
}
const CROWS = [[1, 2, 3], [0, 1, 2]];   // 3 x 2, palette indices (icon() pads the odd width with 2: fine, not part of a stored image)
const CPAL = [0x00, 0xf0, 0xcc, 0xc3];  // clear, red, green-ish, blue

test('colour pack / unpack: 4 bits per pixel, palette as hex, round trip, size bound', () => {
  const c = cimage(CROWS, CPAL);
  const st = lv.packIcon(c);
  assert.strictEqual(st.p, '00f0ccc3');
  assert.deepStrictEqual(lv.unpackIcon(st), [].concat.apply([], CROWS));
  assert.strictEqual(Buffer.from(st.d, 'base64').length, 3);   // 6 pixels x 4 bits
  const big = []; for (let y = 0; y < 46; y++) { const r = []; for (let x = 0; x < 46; x++) { r.push((x * 5 + y * 3) % 16); } big.push(r); }
  const pal16 = []; for (let i = 0; i < 16; i++) { pal16.push(0xc0 | i); }
  const bs = lv.packIcon(cimage(big, pal16));
  assert.strictEqual(bs.d.length, 1411);   // 1058 bytes
  assert.deepStrictEqual(lv.unpackIcon(bs), [].concat.apply([], big));
  assert.strictEqual(lv.packIcon(cimage(CROWS, [])), null, 'no palette');
  assert.strictEqual(lv.packIcon(cimage(CROWS, pal16.concat([0xc0]))), null, '17 entries');
  assert.strictEqual(lv.packIcon(icon(ROWS)).p, undefined, 'a theme icon has no palette key');
});

test('colour images: update keeps them, validates them, and the store stays under 32 KB (older colour images go first)', () => {
  const sels = [], results = [];
  const big = []; for (let y = 0; y < 46; y++) { const r = []; for (let x = 0; x < 46; x++) { r.push((x * 5 + y * 3) % 16); } big.push(r); }
  const pal16 = []; for (let i = 0; i < 16; i++) { pal16.push(0xc0 | i); }
  for (let i = 0; i < 32; i++) {
    sels.push({ plugin: WEATHER, category: 'weather', item: 'loc' + i, property: 'photo', shape: 'image', px: 46 });
    results.push({ slot: i, value: '@', unit: '', icon: cimage(big, pal16) });
  }
  const selsJson = JSON.stringify(sels);
  // fetch the first 20 now, then the other 12: the older ones make room
  const j1 = lv.updateLastIcons(null, results.slice(0, 20), selsJson);
  const j2 = lv.updateLastIcons(j1, results.slice(20), selsJson);
  assert.ok(j2.length <= 32 * 1024, String(j2.length));
  const o2 = JSON.parse(j2);
  const keys = Object.keys(o2);
  assert.ok(keys.length >= 20 && keys.length < 32, String(keys.length));
  results.slice(20).forEach((r) => assert.ok(o2[dlg.selKey(dlg.cleanSel(sels[r.slot]))], 'the latest are kept'));
  // a stored colour entry with a bad palette is dropped on update and bake
  const bad = {}; bad[keyOf(0)] = { w: 1, h: 1, d: 'AA', p: 'zz' };
  assert.deepStrictEqual(JSON.parse(lv.updateLastIcons(JSON.stringify(bad), [], SELS_JSON)), {});
  const good = {}; good[keyOf(0)] = lv.packIcon(cimage(CROWS, CPAL));
  assert.deepStrictEqual(Object.keys(lv.bakeLastIcons(JSON.stringify(good), SELS_JSON)), [keyOf(0)]);
});

test('colour preview: faceIconPaths draws the palette colours (clear and out-of-palette skipped); icons unchanged', () => {
  const st = lv.packIcon(cimage([[1, 1, 2], [0, 3, 9]], CPAL));
  const svg = fv.faceIconPaths(st, '#111', '#eee');
  assert.ok(svg.indexOf('fill="#ff0000"') !== -1 && svg.indexOf('fill="#00ff00"') !== -1 && svg.indexOf('fill="#0000ff"') !== -1, svg);
  assert.strictEqual((svg.match(/<path/g) || []).length, 3, 'one path per used colour; clear and out-of-palette draw nothing');
  assert.ok(svg.indexOf('#111') === -1 && svg.indexOf('#eee') === -1, 'theme colours are not used');
  // 0xcc = r 0 g 3 b 0 -> #00ff00; 0xc3 = blue -> #0000ff
  const all = fv.faceIconPaths(lv.packIcon(cimage([[1, 2, 3]], CPAL)), '#111', '#eee');
  assert.ok(all.indexOf('fill="#ff0000"') !== -1 && all.indexOf('fill="#00ff00"') !== -1 && all.indexOf('fill="#0000ff"') !== -1, all);
  // the clear entry (index 0) and an index past the palette draw nothing
  assert.strictEqual(fv.faceIconPaths(lv.packIcon(cimage([[0, 9]], CPAL)), '#111', '#eee'), '');
  // a theme icon is still ink / fill
  const theme = fv.faceIconPaths(lv.packIcon(icon(ROWS)), '#111', '#eee');
  assert.ok(theme.indexOf('#111') !== -1 && theme.indexOf('#eee') !== -1);
});

test('colour preview: scaling keeps the palette and the indices, fvScaleIcon on a colour image', () => {
  const st = lv.packIcon(cimage([[1, 2], [3, 0]], CPAL));
  const big = fv.fvScaleIcon(st, 4);
  assert.strictEqual(big.p, st.p);
  assert.deepStrictEqual([big.w, big.h], [4, 4]);
  assert.deepStrictEqual(lv.unpackIcon(big), [1, 1, 2, 2, 1, 1, 2, 2, 3, 3, 0, 0, 3, 3, 0, 0]);
  assert.deepStrictEqual(fv.fvScaleIcon(st, 2), { w: 2, h: 2, d: st.d, p: st.p });
});

test('colour preview: the face value of an image reading carries the stored colour bitmap (palette included)', () => {
  const sel = { plugin: WEATHER, category: 'weather', item: 'location', property: 'photo', shape: 'image', px: 23 };
  const row = { id: 'p', sel: dlg.cleanSel(sel), ident: 'icon', font: 31 };
  const key = dlg.selKey(dlg.cleanSel(sel));
  const li = {}; li[key] = lv.packIcon(cimage([[1, 2], [3, 0]], CPAL));
  const lvv = {}; lvv[key] = { value: '@', unit: '' };
  const v = fv.faceValue(row, NOW, O24, { lv: lvv, li });
  assert.ok(v.bmp && v.bmp.p === li[key].p, JSON.stringify(v.bmp));
  assert.strictEqual(v.bmp.h, 23);
});
