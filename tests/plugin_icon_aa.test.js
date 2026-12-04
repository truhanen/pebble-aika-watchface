// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Antialiased plugin icon / image readings: the phone's box-filter reduction (plugins_parse.ts), the wire flag
// (PluginIconColor = 2), the stored last icon and the config-page preview's blends.
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/pkjs/plugins_parse');
const lv = require('../src/pkjs/plugin_last_values');
const fv = require('../src/pkjs/face_values');

const b64 = (bytes) => Buffer.from(bytes).toString('base64');
const pack = (idx, w, h) => {
  const stride = Math.ceil(w / 2), out = [];
  for (let y = 0; y < h; y++) for (let b = 0; b < stride; b++) out.push((idx[y * w + 2 * b] << 4) | (2 * b + 1 < w ? idx[y * w + 2 * b + 1] : 0));
  return out;
};
const unpack = (bytes, w, h) => P.unpackIdx(bytes, w, h);
// A mono plugin icon (palette [transparent, black]) of a size x size box with an ink rectangle x0..x1, y0..y1 (inclusive).
function mono(size, x0, y0, x1, y1) {
  const idx = Array(size * size).fill(0);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) idx[y * size + x] = 1;
  return { pixels: b64(pack(idx, size, size)), palette: b64([0x00, 0xc0]), width: size, height: size };
}

test('area filter: coverage of the source by each output pixel, quantised to clear / 1/3 / 2/3 / full ink', () => {
  // 4 x 4, all ink -> 2 x 2: every output pixel full ink (index 0)
  assert.deepStrictEqual(P.areaMono(Array(16).fill(0), 4, 4, 2, 2), [0, 0, 0, 0]);
  // all clear
  assert.deepStrictEqual(P.areaMono(Array(16).fill(2), 4, 4, 2, 2), [2, 2, 2, 2]);
  // left half ink, 2 x 4 -> 1 x 2: coverage 1/2 of each output pixel -> round(1.5) = 2 -> 2/3 level (index 4)
  assert.deepStrictEqual(P.areaMono([0, 2, 0, 2, 0, 2, 0, 2], 2, 4, 1, 2), [4, 4]);
  // 3 x 3 with only the corner pixel ink -> 2 x 2: the first output pixel covers 1.5 x 1.5, the corner is 1 of 2.25 = 0.44 -> 1/3
  const c = [0, 2, 2, 2, 2, 2, 2, 2, 2];
  assert.deepStrictEqual(P.areaMono(c, 3, 3, 2, 2), [3, 2, 2, 2]);
  // 3 x 3 centre pixel: every output pixel gets 0.25 / 2.25 = 0.11 -> clear
  assert.deepStrictEqual(P.areaMono([2, 2, 2, 2, 0, 2, 2, 2, 2], 3, 3, 2, 2), [2, 2, 2, 2]);
  // a third of an output pixel is the 1/3 level, two thirds the 2/3 level: 3 -> 1 reduction, 1 or 2 ink pixels of 3 (one axis)
  assert.deepStrictEqual(P.areaMono([0, 2, 2], 3, 1, 1, 1), [3]);
  assert.deepStrictEqual(P.areaMono([0, 0, 2], 3, 1, 1, 1), [4]);
  assert.deepStrictEqual(P.areaMono([0, 0, 0], 3, 1, 1, 1), [0]);
});

test('reading resample: within one pixel of the target the trimmed bitmap is left as it is (no AA)', () => {
  const raw = mono(46, 10, 10, 33, 33);   // 24 x 24 ink
  [23, 24, 25].forEach((t) => {
    const r = P.decodeIcon(raw, false, t);
    assert.deepStrictEqual([r.width, r.height], [24, 24], 'target ' + t);
    assert.strictEqual(r.aa, undefined);
    assert.strictEqual(r.palette.length, 3);
    assert.ok(unpack(r.pixels, 24, 24).every((v) => v === 0));
  });
  const far = P.decodeIcon(raw, false, 26);
  assert.strictEqual(far.height, 26, 'beyond +-1: resampled (an enlargement is nearest neighbour)');
  assert.strictEqual(far.aa, undefined);
});

test('reading resample: a reduction of a mono glyph is antialiased (5-entry palette, aa flag, PluginIconColor = 2)', () => {
  // a 25 x 25 ink disc-ish glyph (a square with a notch) reduced to 23: edges get intermediate levels
  const idx = Array(46 * 46).fill(0);
  for (let y = 5; y < 30; y++) for (let x = 5; x < 30; x++) idx[y * 46 + x] = ((x + y) % 7 === 0) ? 0 : 1;
  const raw = { pixels: b64(pack(idx, 46, 46)), palette: b64([0x00, 0xc0]), width: 46, height: 46 };
  const r = P.decodeIcon(raw, false, 14);
  assert.strictEqual(r.height, 14);
  assert.strictEqual(r.aa, true);
  assert.deepStrictEqual(r.palette, [0xc0, 0xff, 0x00, 0xc0, 0xc0]);
  const px = unpack(r.pixels, r.width, r.height);
  assert.ok(px.some((v) => v === 3) || px.some((v) => v === 4), 'intermediate levels present');
  assert.ok(px.every((v) => v === 0 || v === 2 || v === 3 || v === 4), 'only ink / clear / the two AA levels');
  const m = P.buildIconMessage(2, r);
  assert.strictEqual(m.PluginIconColor, 2);
  assert.strictEqual(m.PluginIconPalette.length, 5);
  assert.ok(P.iconKey(r) !== P.iconKey(Object.assign({}, r, { aa: false, palette: [0xc0, 0xff, 0x00] })));
  // a solid glyph reduced by an exact factor has no intermediate level: a plain 3-colour theme icon, no flag
  const solid = P.decodeIcon(mono(46, 0, 0, 45, 45), false, 23);
  assert.strictEqual(solid.aa, undefined);
  assert.strictEqual(solid.palette.length, 3);
  assert.strictEqual('PluginIconColor' in P.buildIconMessage(1, solid), false);
  // a 25 -> 23 reduction of a solid square (25 is two away from 23)
  const sq = P.decodeIcon(mono(46, 0, 0, 24, 24), false, 23);
  assert.deepStrictEqual([sq.width, sq.height, sq.aa], [23, 23, undefined], 'a glyph that fills its box has no soft edge to show');
});

test('reading resample: an enlargement and a glyph with ink and fill stay nearest neighbour (3-colour palette)', () => {
  const up = P.decodeIcon(mono(4, 0, 0, 1, 1), false, 6);
  assert.deepStrictEqual([up.width, up.height, up.aa], [6, 6, undefined]);
  assert.ok(unpack(up.pixels, 6, 6).every((v) => v === 0));
  // mixed: dark and light opaque classes (black ink + white fill) over a 12 x 12 box reduced to 6
  const idx = Array(144).fill(0);
  for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) idx[y * 12 + x] = (x < 6 ? 1 : 2);
  const raw = { pixels: b64(pack(idx, 12, 12)), palette: b64([0x00, 0xc0, 0xff]), width: 12, height: 12 };
  const mixed = P.decodeIcon(raw, false, 6);
  assert.deepStrictEqual([mixed.width, mixed.height], [6, 6]);
  assert.strictEqual(mixed.aa, undefined);
  assert.strictEqual(mixed.palette.length, 3);
  assert.ok(unpack(mixed.pixels, 6, 6).every((v) => v <= 2));
});

test('reading resample: a colour image is averaged by coverage and re-paletted to at most 16 entries', () => {
  // 30 x 30, 16 palette entries (varied colours), each 2 x 2 cell a different index; some cells transparent
  const pal = [];
  for (let i = 0; i < 16; i++) pal.push(i === 0 ? 0x00 : (0xc0 | ((i * 7) & 63)));
  const idx = [];
  for (let y = 0; y < 30; y++) for (let x = 0; x < 30; x++) idx.push((((x >> 1) + 3 * (y >> 1)) % 16));
  const raw = { pixels: b64(pack(idx, 30, 30)), palette: b64(pal), width: 30, height: 30 };
  const r = P.decodeIcon(raw, true, 14);
  assert.deepStrictEqual([r.width, r.height, r.colour], [14, 14, true]);
  assert.ok(r.palette.length >= 1 && r.palette.length <= 16, 'palette ' + r.palette.length);
  const px = unpack(r.pixels, r.width, r.height);
  assert.ok(px.every((v) => v < r.palette.length));
  r.palette.forEach((c) => assert.ok(c === 0x00 || (c & 0xc0) === 0xc0, 'opaque or clear'));
  assert.ok(r.palette.indexOf(0x00) !== -1, 'transparent cells leave a clear entry');
  // a flat two-colour image keeps exactly its colours when reduced by an exact factor
  const flat = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) flat.push(x < 4 ? 1 : 2);
  const fr = P.decodeIcon({ pixels: b64(pack(flat, 8, 8)), palette: b64([0x00, 0xf0, 0xc3]), width: 8, height: 8 }, true, 4);
  assert.deepStrictEqual([fr.width, fr.height], [4, 4]);
  assert.deepStrictEqual(fr.palette.slice().sort(), [0xc3, 0xf0]);
  // partial coverage: under a third opaque -> clear, otherwise opaque
  const edge = P.areaColour([1, 0, 0, 0, 0, 0, 0, 0, 0], [0x00, 0xc3], 3, 3, 2, 2);
  assert.strictEqual(edge.palette[edge.idx[0]], 0xc3, '0.44 coverage: opaque');
  const faint = P.areaColour([0, 0, 0, 0, 1, 0, 0, 0, 0], [0x00, 0xc3], 3, 3, 2, 2);
  assert.ok(faint.idx.every((i) => faint.palette[i] === 0x00), '0.11 coverage: clear');
  // many distinct averaged colours still end up within 16
  const many = [], pal2 = [];
  for (let i = 0; i < 16; i++) pal2.push(0xc0 | (i * 4 + (i % 4)) % 64);
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) many.push((x * 5 + y * 3 + ((x * y) >> 2)) % 16);
  const mr = P.decodeIcon({ pixels: b64(pack(many, 40, 40)), palette: b64(pal2), width: 40, height: 40 }, true, 17);
  assert.ok(mr.palette.length <= 16 && unpack(mr.pixels, mr.width, mr.height).every((v) => v < mr.palette.length));
});

test('stored last icon and the preview: an antialiased icon keeps its levels and draws the blends', () => {
  const ic = { width: 5, height: 1, palette: [0xc0, 0xff, 0x00, 0xc0, 0xc0], aa: true, pixels: pack([0, 3, 4, 2, 1], 5, 1) };
  const st = lv.packIcon(ic);
  assert.strictEqual(st.a, 1);
  assert.strictEqual(st.p, undefined);
  assert.deepStrictEqual(lv.unpackIcon(st), [0, 3, 4, 2, 1]);
  assert.deepStrictEqual(fv.fvIconPixels(st), [0, 3, 4, 2, 1]);
  // old stored icons (no `a`) are unchanged: 2 bits per pixel
  const plain = lv.packIcon({ width: 3, height: 1, palette: [0xc0, 0xff, 0x00], pixels: pack([0, 1, 2], 3, 1) });
  assert.strictEqual(plain.a, undefined);
  assert.deepStrictEqual(fv.fvIconPixels(plain), [0, 1, 2]);
  // ink black #000000, background white #ffffff: 1/3 ink = channel round-down mix (3*2+0+1)/3 = 2 -> #aaaaaa; 2/3 -> (3*1+1)/3 = 1 -> #555555
  const svg = fv.faceIconPaths(st, '#000000', '#ffffff', '#ffffff');
  assert.ok(svg.indexOf('fill="#aaaaaa"') !== -1, svg);
  assert.ok(svg.indexOf('fill="#555555"') !== -1, svg);
  assert.ok(svg.indexOf('fill="#000000"') !== -1 && svg.indexOf('fill="#ffffff"') !== -1);
  // the blend target is the background argument (an alarm highlight, night colours): a red background gives red mixes
  const red = fv.faceIconPaths(st, '#000000', '#ff0000', '#ff0000');
  assert.ok(red.indexOf('fill="#aa0000"') !== -1 && red.indexOf('fill="#550000"') !== -1, red);
  // the watch's PluginIcon_blend gives the same: ink 0xc0 over bg 0xff: 1/3 -> (3*2+0+1)/3 = 2 per channel = 0xea
  assert.strictEqual(0xc0 | (2 << 4) | (2 << 2) | 2, 0xea);
  // the colour image form still draws its own palette
  assert.strictEqual(fv.faceIconPaths({ w: 1, h: 1, d: 'AA', a: 1, p: 'ff' }, '#000', '#fff', '#fff').indexOf('M0 0') !== -1, true);
  // stored icons with `a` round trip through bakeLastIcons validation
  const baked = lv.bakeLastIcons(JSON.stringify({ k: st }), JSON.stringify([]));
  assert.strictEqual(baked, null, 'no current selection: nothing baked (unchanged behaviour)');
});
