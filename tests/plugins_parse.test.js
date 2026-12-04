// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Pure plugin-widget helpers: selection parsing, instance picking, value formatting,
// the PluginData wire string and the placed-widget gate.
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/pkjs/plugins_parse');
const { widgetListToPayload } = require('../src/pkjs/widget_list_payload');

const WEATHER = '00000000-0000-0000-0001-000000000002';
const env = {
  pluginUuid: WEATHER,
  instances: [
    { instanceId: 'aaa', properties: { temperature: { numericValue: { value: 18.2999999, unit: '°C' } } } },
    { instanceId: 'bbb', properties: { temperature: { numericValue: { value: -4, unit: '°C' } } } },
  ],
};

test('parseSelections keeps slot indices, nulls bad entries, caps at 32', () => {
  const good = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: '2', property: 'temperature' };
  const out = P.parseSelections(JSON.stringify([good, { category: 'x' }, 'junk', good]));
  assert.strictEqual(out.length, 4);
  assert.deepStrictEqual(out[0], good);
  assert.strictEqual(out[1], null);
  assert.strictEqual(out[2], null);
  assert.deepStrictEqual(out[3], good);
  assert.strictEqual(P.parseSelections(JSON.stringify(new Array(40).fill(good))).length, 32);
  assert.deepStrictEqual(P.parseSelections('not json'), []);
  assert.deepStrictEqual(P.parseSelections(null), []);
  assert.deepStrictEqual(P.parseSelections('{"a":1}'), []);
});

test('instanceId is optional and a number is stringified', () => {
  const s = P.normalizeSelection({ category: 'c', item: 'i', property: 'p', instanceId: 2 });
  assert.strictEqual(s.instanceId, '2');
  assert.strictEqual(P.normalizeSelection({ category: 'c', item: 'i', property: 'p' }).instanceId, undefined);
});

test('groupSelections groups by plugin/category/item and merges properties', () => {
  const a = { plugin: WEATHER, category: 'weather', item: 'location', property: 'temperature' };
  const b = { plugin: WEATHER, category: 'weather', item: 'location', property: 'uv_index' };
  const c = { plugin: WEATHER, category: 'weather', item: 'other', property: 'temperature' };
  const g = P.groupSelections([a, null, b, c, a]);
  assert.strictEqual(g.length, 2);
  assert.deepStrictEqual(g[0].properties, ['temperature', 'uv_index']);
  assert.deepStrictEqual(g[0].slots, [0, 2, 4]);
  assert.deepStrictEqual(g[1].slots, [3]);
});

test('pickInstance: by id, by 1-based number, first when none chosen, else the position (clamped); null for no instances', () => {
  assert.strictEqual(P.pickInstance(env, 'bbb').instanceId, 'bbb');
  assert.strictEqual(P.pickInstance(env, undefined).instanceId, 'aaa');
  assert.strictEqual(P.pickInstance(env, '2').instanceId, 'bbb');
  assert.strictEqual(P.pickInstance(env, '3').instanceId, 'aaa', 'a bare number past the end, no position: the first');
  assert.strictEqual(P.pickInstance(env, 'zzz').instanceId, 'aaa', 'a gone instance without a position: the first');
  assert.strictEqual(P.pickInstance(env, 'zzz', 1).instanceId, 'bbb', 'a gone instance: its position');
  assert.strictEqual(P.pickInstance(env, 'zzz', 7).instanceId, 'bbb', 'a position past the end: the last');
  assert.strictEqual(P.pickInstance(env, 'aaa', 1).instanceId, 'aaa', 'an id match beats the position');
  assert.strictEqual(P.pickInstance(env, '2', 0).instanceId, 'aaa', 'with a position a bare number is just an id');
  assert.strictEqual(P.pickInstance({ instances: [] }, undefined), null);
  assert.strictEqual(P.pickInstance(null, undefined), null);
});

test('normalizeSelection keeps instanceIdx (an integer >= 0) next to an instanceId only; selSig ignores it', () => {
  const base = { category: 'c', item: 'i', property: 'p' };
  assert.strictEqual(P.normalizeSelection(Object.assign({ instanceId: 'a', instanceIdx: 2 }, base)).instanceIdx, 2);
  assert.strictEqual(P.normalizeSelection(Object.assign({ instanceId: 'a', instanceIdx: 0 }, base)).instanceIdx, 0);
  assert.strictEqual(P.normalizeSelection(Object.assign({ instanceId: 'a', instanceIdx: '3' }, base)).instanceIdx, 3);
  ['x', -1, 1.5, null, undefined].forEach((v) => assert.strictEqual(P.normalizeSelection(Object.assign({ instanceId: 'a', instanceIdx: v }, base)).instanceIdx, undefined));
  assert.strictEqual(P.normalizeSelection(Object.assign({ instanceIdx: 2 }, base)).instanceIdx, undefined, 'no instanceId: no position');
  const R = require('../src/pkjs/plugin_refresh.js');
  const a = P.normalizeSelection(Object.assign({ instanceId: 'a', instanceIdx: 0 }, base));
  const b = P.normalizeSelection(Object.assign({ instanceId: 'a', instanceIdx: 3 }, base));
  assert.strictEqual(R.selSig(a), R.selSig(b), 'the position is not part of the kept-result signature');
});

test('formatNumber: short, no float noise, sign kept', () => {
  assert.strictEqual(P.formatNumber(18.2999999), '18.3');
  assert.strictEqual(P.formatNumber(12), '12');
  assert.strictEqual(P.formatNumber(-4), '-4');
  assert.strictEqual(P.formatNumber(-0.0001), '0');
  assert.strictEqual(P.formatNumber(0.1 + 0.2), '0.3');
  assert.strictEqual(P.formatNumber(2.5), '2.5');
  assert.strictEqual(P.formatNumber(1013.25), '1013');
  assert.strictEqual(P.formatNumber(0.06), '0.06');
  assert.strictEqual(P.formatNumber(123456789012), '--');
  assert.strictEqual(P.formatNumber(NaN), '--');
  assert.strictEqual(P.formatNumber('5'), '--');
});

test('truncateUtf8 never splits a character', () => {
  assert.strictEqual(P.truncateUtf8('°C', 11), '°C');
  assert.strictEqual(P.truncateUtf8('°°°', 5), '°°');
  assert.strictEqual(P.truncateUtf8('abcdef', 3), 'abc');
});

test('resultFor reads the chosen instance; missing instance / property -> empty, unusable -> "--"', () => {
  const sel = { category: 'weather', item: 'location', property: 'temperature', instanceId: 'bbb' };
  assert.deepStrictEqual(P.resultFor(3, sel, env), { slot: 3, value: '-4', unit: '°C', raw: '-4' });
  assert.deepStrictEqual(P.resultFor(0, { category: 'weather', item: 'location', property: 'temperature' }, env),
    { slot: 0, value: '18.3', unit: '°C', raw: '18.3' });
  assert.deepStrictEqual(P.resultFor(1, { category: 'weather', item: 'location', property: 'nope' }, env), P.emptyResult(1));   // the plugin answered without it: empty
  assert.deepStrictEqual(P.resultFor(1, { category: 'weather', item: 'location', property: 'temperature', instanceId: 'zzz' }, env), { slot: 1, value: '18.3', unit: '°C', raw: '18.3' }, 'a gone instance reads the first');
  assert.deepStrictEqual(P.resultFor(1, { category: 'weather', item: 'location', property: 'temperature', instanceId: 'zzz', instanceIdx: 1 }, env), { slot: 1, value: '-4', unit: '°C', raw: '-4' }, 'or the one at its position');
  assert.deepStrictEqual(P.resultFor(1, sel, { instances: [{ instanceId: 'bbb', properties: { temperature: { shortText: { text: '1' } } } }] }), P.noData(1));
});

test('packPluginData: 32 records, five US-separated fields, defaults to "--"', () => {
  const s = P.packPluginData([{ slot: 2, value: '12', unit: '°C' }]);
  const f = s.split('\x1f');
  assert.strictEqual(f.length, 160);
  assert.deepStrictEqual(f.slice(0, 5), ['0', '--', '', '0', '']);
  assert.deepStrictEqual(f.slice(10, 15), ['2', '12', '°C', '0', '']);
  assert.deepStrictEqual(f.slice(155, 160), ['31', '--', '', '0', '']);
  assert.deepStrictEqual(P.packPluginData([{ slot: 1, value: '1.5', unit: 'C', raw: '1.5' }]).split('\x1f').slice(5, 10), ['1', '1.5', 'C', '0', '1.5']);
  assert.deepStrictEqual(Object.keys(P.buildPluginMessage([])), ['PluginData']);
});

test('anyPluginWidget gates on ids 144..175; the widget list accepts them', () => {
  assert.strictEqual(P.anyPluginWidget([7, 144]), true);
  assert.strictEqual(P.anyPluginWidget([175]), true);
  assert.strictEqual(P.anyPluginWidget([143, 176, 199, 200, 7]), false);
  assert.deepStrictEqual(widgetListToPayload([{ id: 144, ident: 'unit', font: 31 }, { id: 175, ident: 'none', font: 31 },
    { id: 176 }, { id: 199 }]), [144, 31 | 0x40, 175, 31 | 0x20]);
  assert.strictEqual(P.MAX_PLUGINS, 32);
});

test('allNoData: true only when every result is "--" (failed fetch -> immediate retry)', () => {
  const m = require('../src/pkjs/plugins_parse');
  assert.strictEqual(m.allNoData([m.noData(0), m.noData(3)]), true);
  assert.strictEqual(m.allNoData([m.noData(0), { slot: 1, value: '18', unit: 'C' }]), false);
  assert.strictEqual(m.allNoData([]), true);
});

test('formatNumber: negative and long values stay within the 11-byte watch buffer', () => {
  const m = require('../src/pkjs/plugins_parse');
  assert.strictEqual(m.formatNumber(-12.54), '-12.5');
  assert.strictEqual(m.formatNumber(-1234567.89), '-1234568');
  assert.ok(m.formatNumber(1e21).length <= 11);
  assert.strictEqual(m.formatNumber(0.0004), '0');
});

// ---- icons (the plugin `icon` shape: 4bpp palette-indexed bitmap, base64 in the envelope)
const b64 = (bytes) => Buffer.from(bytes).toString('base64');
// legacy [black, white, clear] indices; every pixel drawn (ink / fill) and the pad nibble clear,
// so the remap and the crop to the drawn pixels are both the identity
const px23 = Array.from({ length: 276 }, (_, i) => {
  const y = Math.floor(i / 12), b = i % 12, x = b * 2;
  return (((x + y) % 2) << 4) | (b === 11 ? 2 : (x + 1 + y) % 2);
});
const iconEnv = (pixels, palette, w, h) => ({ pluginUuid: 'u', instances: [{ instanceId: 'i1',
  properties: { condition: { icon: { pixels: b64(pixels), palette: b64(palette), width: w, height: h } } } }] });
const ICON_SEL = { category: 'weather', item: 'location', instanceId: 'i1', property: 'condition', shape: 'icon' };

test('base64ToBytes matches Buffer for every length, with or without padding', () => {
  for (let n = 0; n < 12; n++) {
    const bytes = Array.from({ length: n }, (_, i) => (i * 37 + 11) & 0xff);
    const enc = b64(bytes);
    assert.deepStrictEqual(P.base64ToBytes(enc), bytes);
    assert.deepStrictEqual(P.base64ToBytes(enc.replace(/=+$/, '')), bytes);
  }
  assert.deepStrictEqual(P.base64ToBytes('QUJD\nREVG'), [65, 66, 67, 68, 69, 70]);   // whitespace ignored
  assert.deepStrictEqual(P.base64ToBytes(b64(px23)), px23);
  assert.strictEqual(P.base64ToBytes('QU!D'), null);
  assert.strictEqual(P.base64ToBytes('Q'), null);
  assert.strictEqual(P.base64ToBytes(undefined), null);
});

test('decodeIcon: 23x23 icon decodes; bad size / palette / short pixels -> null', () => {
  const pal = [0xc0, 0xff, 0x00];
  const ok = P.decodeIcon({ pixels: b64(px23), palette: b64(pal), width: 23, height: 23 });
  assert.deepStrictEqual(ok, { width: 23, height: 23, palette: pal, pixels: px23 });
  assert.strictEqual(P.decodeIcon({ pixels: b64(px23.slice(1)), palette: b64(pal), width: 23, height: 23 }), null);
  assert.strictEqual(P.decodeIcon({ pixels: b64(px23), palette: b64([]), width: 23, height: 23 }), null);
  assert.strictEqual(P.decodeIcon({ pixels: b64(px23), palette: b64(Array(17).fill(0xc0)), width: 23, height: 23 }), null);
  assert.strictEqual(P.decodeIcon({ pixels: b64(px23), palette: b64(pal), width: 47, height: 23 }), null);
  assert.strictEqual(P.decodeIcon({ pixels: b64(px23), palette: b64(pal), width: 0, height: 23 }), null);
  assert.strictEqual(P.decodeIcon(null), null);
  // extra trailing bytes are cut to h * ceil(w/2); a smaller square (non-square request) works
  const small = P.decodeIcon({ pixels: b64([1, 2, 0, 1, 2, 0, 1, 2, 0]), palette: b64(pal), width: 3, height: 4 });
  assert.strictEqual(small.width, 3);
  assert.strictEqual(small.height, 4);
  assert.strictEqual(small.pixels.length, 8);
});

// A packed 4bpp image of `w` x `h` from a row-major list of indices (even x in the high nibble).
function pack(idx, w, h) {
  const stride = Math.ceil(w / 2), out = [];
  for (let y = 0; y < h; y++) for (let b = 0; b < stride; b++) {
    out.push((idx[y * w + 2 * b] << 4) | (2 * b + 1 < w ? idx[y * w + 2 * b + 1] : 0));
  }
  return out;
}
const unpack = (bytes, w, h) => { const o = [], st = Math.ceil(w / 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const b = bytes[y * st + (x >> 1)]; o.push((x & 1) ? b & 15 : b >> 4); } return o; };
const dec = (idx, w, h, pal) => { const r = P.decodeIcon({ pixels: b64(pack(idx, w, h)), palette: b64(pal), width: w, height: h });
  return r && { palette: r.palette, w: r.width, h: r.height, px: unpack(r.pixels, r.width, r.height) }; };

test('decodeIcon: a 2-entry mono icon [transparent, black] (FMI, met-weather, Android WeatherPlugin) -> ink / clear', () => {
  const r = dec([0, 1, 1, 0, 1, 0, 0, 1, 1], 3, 3, [0x00, 0xc0]);
  assert.deepStrictEqual(r.palette, [0xc0, 0xff, 0x00]);
  // the empty left column is cropped away: 2 x 3
  assert.deepStrictEqual([r.w, r.h], [2, 3]);
  assert.deepStrictEqual(r.px, [0, 0, 0, 2, 0, 0]);
});

test('decodeIcon: a mono glyph inked white still becomes ink (theme stroke colour)', () => {
  const r = dec([0, 1, 1, 0], 2, 2, [0x00, 0xff]);
  assert.deepStrictEqual(r.px, [2, 0, 0, 2]);
});

test('decodeIcon: a 3-entry [transparent, grey disc, white] mix keeps dark = ink, light = fill', () => {
  // 0xC7 = dark orange-ish (luma < mid), 0xFF white
  const r = dec([0, 1, 2, 2], 2, 2, [0x00, 0xc7, 0xff]);
  assert.deepStrictEqual(r.px, [2, 0, 1, 1]);
  // a light disc with white: both light -> one class -> all ink
  const r2 = dec([0, 1, 2, 2], 2, 2, [0x00, 0xf8, 0xff]);
  assert.deepStrictEqual(r2.px, [2, 0, 0, 0]);
});

test('decodeIcon: the legacy [black, white, clear] palette passes through unchanged', () => {
  const idx = [0, 1, 0, 1, 0, 2];
  assert.deepStrictEqual(dec(idx, 3, 2, [0xc0, 0xff, 0x00]).px, idx);
});

test('decodeIcon: a 16-colour image palette is classed per entry; indices beyond it are clear', () => {
  const pal = [0x00, 0xc0, 0xff, 0xc3, 0xf0, 0x30, 0xcf, 0xea, 0x40, 0x80, 0xc1, 0xfe, 0xd5, 0xaa, 0x01, 0x3f];
  assert.strictEqual(pal.length, 16);
  const r = dec([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], 4, 4, pal);
  // transparent entries (alpha 00): 0, 5, 14, 15 -> clear; 0xc3 dark blue, 0xf0 red(luma 76), 0xcf cyan light, 0xea mid-light grey ...
  assert.deepStrictEqual(r.px.filter((_, i) => [0, 5, 14, 15].indexOf(i) !== -1), [2, 2, 2, 2]);
  assert.deepStrictEqual(r.px.slice(0, 4), [2, 0, 1, 0]);          // clear, black, white, dark blue
  assert.strictEqual(r.px[6], 1);                                   // 0xcf cyan: light
  assert.ok(r.px.every((v) => v >= 0 && v <= 2));
  // a 2-entry palette with indices 2.. in the pixels: those are clear
  const one = dec([0, 1, 2, 3], 2, 2, [0x00, 0xc0]);
  assert.deepStrictEqual([one.w, one.h, one.px], [1, 1, [0]]);   // only (1,0) drawn: cropped to it
});

test('decodeIcon: crops a glyph to its drawn pixels (transparent margins removed); all-clear keeps the box', () => {
  // 6 x 5, a 2 x 2 blob at (2,1)..(3,2) in a transparent margin
  const idx = Array(30).fill(0);
  [[2, 1], [3, 1], [2, 2], [3, 2]].forEach(([x, y]) => { idx[y * 6 + x] = 1; });
  const r = dec(idx, 6, 5, [0x00, 0xc0]);
  assert.deepStrictEqual([r.w, r.h, r.px], [2, 2, [0, 0, 0, 0]]);
  const blank = dec(Array(6).fill(0), 3, 2, [0x00, 0xc0]);
  assert.deepStrictEqual([blank.w, blank.h], [3, 2]);
  assert.ok(blank.px.every((v) => v === 2));
});

test('selections: shape icon survives parse/serialize; groups ask for icons only when needed', () => {
  const json = JSON.stringify([ICON_SEL, { category: 'weather', item: 'location', property: 'temperature', shape: 'bogus' }]);
  const sels = P.parseSelections(json);
  assert.strictEqual(sels[0].shape, 'icon');
  assert.strictEqual(sels[1].shape, undefined);
  assert.deepStrictEqual(P.parseSelections(P.serializeSelections(sels)), sels);
  assert.strictEqual(P.groupSelections(sels)[0].icons, true);
  assert.strictEqual(P.groupSelections([sels[1]])[0].icons, false);
});

test('resultFor an icon selection: ICON_MARK value + decoded bitmap; missing icon -> "--"', () => {
  const pal = [0xc0, 0xff, 0x00];
  const r = P.resultFor(3, ICON_SEL, iconEnv(px23, pal, 23, 23));
  assert.strictEqual(r.slot, 3);
  assert.strictEqual(r.value, P.ICON_MARK);
  assert.strictEqual(r.unit, '');
  assert.strictEqual(r.icon.width, 23);
  assert.deepStrictEqual(r.icon.pixels, px23);
  assert.deepStrictEqual(P.resultFor(3, ICON_SEL, { instances: [{ instanceId: 'i1', properties: {} }] }), P.emptyResult(3));
  assert.deepStrictEqual(P.resultFor(3, ICON_SEL, iconEnv(px23.slice(5), pal, 23, 23)), P.noData(3));
  // an icon slot's PluginData record is just the marker
  const packed = P.packPluginData([r]).split('\x1f');
  assert.deepStrictEqual(packed.slice(15, 20), ['3', '@', '', '1', '']);
});

test('icon messages: own message per slot, byte arrays; unchanged bitmaps are not resent unless forced', () => {
  const pal = [0xc0, 0xff, 0x00];
  const a = P.resultFor(0, ICON_SEL, iconEnv(px23, pal, 23, 23));
  const b = P.resultFor(5, ICON_SEL, iconEnv(px23.map((v) => v ^ 1), pal, 23, 23));
  const num = { slot: 1, value: '18', unit: 'C' };
  const first = P.iconMessages([a, b, num], {}, false);
  assert.deepStrictEqual(first.map((m) => m.slot), [0, 5]);
  const msg = first[0].msg;
  assert.deepStrictEqual(Object.keys(msg).sort(), ['PluginIconHeight', 'PluginIconPalette',
    'PluginIconPixels', 'PluginIconSlot', 'PluginIconWidth']);
  assert.strictEqual(msg.PluginIconSlot, 0);
  assert.deepStrictEqual(msg.PluginIconPalette, pal);
  assert.strictEqual(msg.PluginIconPixels.length, 276);
  // one dict stays far below the 1024-byte inbox (7 bytes per tuple header + payloads)
  assert.ok(276 + 3 + 3 * 4 + 5 * 7 < 400);
  const sent = {};
  first.forEach((m) => { sent[String(m.slot)] = m.key; });
  assert.deepStrictEqual(P.iconMessages([a, b, num], sent, false), []);             // deduped
  assert.strictEqual(P.iconMessages([a, b, num], sent, true).length, 2);            // cold request: resend all
  const b2 = P.resultFor(5, ICON_SEL, iconEnv(px23.map((v) => v ^ 2), pal, 23, 23));
  assert.deepStrictEqual(P.iconMessages([a, b2], sent, false).map((m) => m.slot), [5]);   // only the changed one
  // a slot that stopped being an icon forgets its key, so re-selecting resends
  assert.deepStrictEqual(P.pruneIconKeys(sent, [a, num]), { 0: sent['0'] });
});

test('docs/widget_contract.md documents the icon wire format as implemented', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const doc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'widget_contract.md'), 'utf8');
  const keys = require('../package.json').pebble.messageKeys;
  ['PluginIconSlot', 'PluginIconWidth', 'PluginIconHeight', 'PluginIconPalette', 'PluginIconPixels'].forEach((k) => {
    assert.ok(keys.indexOf(k) !== -1, k + ' is a message key');
    assert.ok(doc.indexOf('`' + k + '`') !== -1, k + ' is documented');
  });
  // the same constants on both sides: marker, 23 px icon box, 276-byte bitmap
  const h = fs.readFileSync(path.join(__dirname, '..', 'src', 'c', 'plugin_slots.h'), 'utf8');
  assert.ok(h.indexOf('#define PLUGIN_ICON_MARK   "' + P.ICON_MARK + '"') !== -1);
  assert.ok(h.indexOf('#define PLUGIN_ICON_MAX_DIM    ' + 2 * P.MAX_ICON_DIM) !== -1, 'a stack strip is up to twice the largest icon');
  assert.ok(h.indexOf('#define PLUGIN_ICON_MAX_PIXELS ' + P.STACK_MAX_BYTES) !== -1);
  assert.strictEqual(P.ICON_PIXEL_SIZE_LARGE, P.MAX_ICON_DIM);
  const wl = fs.readFileSync(path.join(__dirname, '..', 'src', 'c', 'widget_layout_calc.h'), 'utf8');
  assert.ok(wl.indexOf('#define WL_ICON_H ' + P.ICON_PIXEL_SIZE) !== -1);
  assert.ok(doc.indexOf('`' + P.ICON_MARK + '`') !== -1);
  assert.ok(doc.indexOf('276 bytes at 23 x 23') !== -1);
  assert.ok(doc.indexOf('1058 bytes at 46 x 46') !== -1);
});

// ---- value + icon slots ----
const VI_SEL = { plugin: WEATHER, category: 'weather', item: 'location', property: 'temperature', iconProperty: 'condition' };
function viEnv(withIcon) {
  const props = { temperature: { numericValue: { value: 19.4, unit: '°C' } } };
  if (withIcon) { props.condition = { icon: { pixels: b64(px23), palette: b64([0xc0, 0xff, 0x00]), width: 23, height: 23 } }; }
  return { instances: [{ instanceId: 'i1', properties: props }] };
}

test('iconProperty survives parse/serialize, requests iconPixelSize and the extra property', () => {
  const sels = P.parseSelections(JSON.stringify([VI_SEL, Object.assign({}, VI_SEL, { shape: 'icon' }),
    Object.assign({}, VI_SEL, { iconProperty: 'temperature' })]));
  assert.strictEqual(sels[0].iconProperty, 'condition');
  assert.strictEqual(sels[1].iconProperty, undefined);   // an icon selection has no second icon
  assert.strictEqual(sels[2].iconProperty, undefined);   // the icon is another property
  assert.deepStrictEqual(P.parseSelections(P.serializeSelections(sels)), sels);
  const g = P.groupSelections([sels[0]])[0];
  assert.strictEqual(g.icons, true);
  assert.deepStrictEqual(g.properties, ['temperature', 'condition']);
});

test('resultFor a value + icon selection: value, unit and the icon bitmap', () => {
  const r = P.resultFor(4, VI_SEL, viEnv(true));
  assert.strictEqual(r.value, '19.4');
  assert.strictEqual(r.unit, '°C');
  assert.strictEqual(r.icon.width, 23);
  assert.deepStrictEqual(r.icon.pixels, px23);
  assert.deepStrictEqual(P.packPluginData([r]).split('\x1f').slice(20, 25), ['4', '19.4', '°C', '1', '19.4']);
  const plain = P.resultFor(4, VI_SEL, viEnv(false));      // no icon in the data: a plain value slot
  assert.strictEqual(plain.icon, undefined);
  assert.strictEqual(plain.value, '19.4');
  assert.strictEqual(P.packPluginData([plain]).split('\x1f')[23], '0');
  assert.strictEqual(P.iconMessages([r], {}, false).length, 1);
  assert.strictEqual(P.iconMessages([r], {}, false)[0].msg.PluginIconSlot, 4);
});

// ---- timestamps ----
function localEpoch(h, m) { return Math.floor(new Date(2026, 5, 15, h, m, 30).getTime() / 1000); }

test('timestampValue: "T" + week + far + date letter + epoch minutes in base 36, "--" for anything unusable', () => {
  assert.strictEqual(P.timestampValue(1781787680), 'T00a0hohxp');
  assert.strictEqual(P.timestampValue(1781787680.9), 'T00a0hohxp');
  assert.strictEqual(P.timestampValue(0), 'T00a000000');
  assert.strictEqual(P.timestampValue('x'), '--');
  assert.strictEqual(P.timestampValue(NaN), '--');
  assert.strictEqual(P.timestampValue(undefined), '--');
  assert.strictEqual(P.timestampValue(-5), '--');
  assert.strictEqual(P.timestampValue(1e12), '--');            // beyond 10 digits: out of range
  assert.strictEqual(P.timestampValue(9999999999).length, 10);
});

test('timestamp selections: shape t survives parse, resultFor sends T<epoch> with an empty unit (the watch formats it)', () => {
  const sel = { plugin: 'p', category: 'electricity', item: 'spot_price', property: 'next_cheap', shape: 't' };
  const sels = P.parseSelections(JSON.stringify([sel]));
  assert.strictEqual(sels[0].shape, 't');
  assert.strictEqual(P.groupSelections(sels)[0].icons, false);
  const mk = (v) => ({ instances: [{ instanceId: '1', properties: { next_cheap: { timestamp: { value: v } } } }] });
  assert.deepStrictEqual(P.resultFor(2, sel, mk(1781787680)), { slot: 2, value: 'T00a0hohxp', unit: '' });
  assert.deepStrictEqual(P.resultFor(2, sel, mk('soon')), P.noData(2));
  assert.deepStrictEqual(P.resultFor(2, sel, { instances: [{ instanceId: '1', properties: {} }] }), P.emptyResult(2));
  // on the wire, in the slot's record
  assert.deepStrictEqual(P.packPluginData([P.resultFor(2, sel, mk(1781787680))]).split('\x1f').slice(10, 15), ['2', 'T00a0hohxp', '', '0', '']);
  // a timestamp with an icon property carries the icon flag
  const withIcon = { plugin: 'p', category: 'c', item: 'i', property: 'sunrise', shape: 't', iconProperty: 'icon' };
  const env = { instances: [{ instanceId: '1', properties: { sunrise: { timestamp: { value: 1781787680 } } } }] };
  assert.strictEqual(P.resultFor(1, withIcon, env).value, 'T00a0hohxp');
});

test('docs describe the 32 slots, the four-field record and the value + icon slot', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const doc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'widget_contract.md'), 'utf8');
  assert.ok(doc.indexOf('144..175') !== -1);
  assert.ok(doc.indexOf('slot<US>value<US>unit<US>icon') !== -1);
  assert.ok(doc.indexOf('iconProperty') !== -1);
  const h = fs.readFileSync(path.join(__dirname, '..', 'src', 'c', 'plugin_slots.h'), 'utf8');
  assert.ok(h.indexOf('#define PLUGIN_SLOT_COUNT ' + P.MAX_PLUGINS) !== -1);
});

// ---- timestamp + icon slots (the merged widget dialog offers an Icon for timestamp readings too) ----
test('a timestamp selection keeps its iconProperty and the result carries the decoded icon', () => {
  const S = { plugin: 'p', category: 'calendar', item: 'event', property: 'starts_at', shape: 't', iconProperty: 'icon' };
  const sels = P.parseSelections(JSON.stringify([S]));
  assert.strictEqual(sels[0].iconProperty, 'icon');
  assert.strictEqual(sels[0].shape, 't');
  assert.ok(P.groupSelections(sels)[0].icons, 'the subscription asks for icons');
  const env = (withIcon) => {
    const props = { starts_at: { timestamp: { value: Date.UTC(2026, 0, 1, 9, 5) / 1000 } } };
    if (withIcon) { props.icon = { icon: { pixels: b64(px23), palette: b64([0xc0, 0xff, 0x00]), width: 23, height: 23 } }; }
    return { instances: [{ instanceId: 'i', properties: props }] };
  };
  const r = P.resultFor(3, sels[0], env(true), true);
  assert.ok(r.icon && r.value !== '--');
  assert.strictEqual(P.resultFor(3, sels[0], env(false), true).icon, undefined);
  // an icon selection never has a second icon
  assert.strictEqual(P.parseSelections(JSON.stringify([Object.assign({}, S, { shape: 'icon' })]))[0].iconProperty, undefined);
});

test('trimDigits: drops leading digits and the orphaned separator, keeps zeros, over-trimming gives --', () => {
  assert.strictEqual(P.trimDigits('1.160', 1), '160');
  assert.strictEqual(P.trimDigits('1.160', 2), '60');
  assert.strictEqual(P.trimDigits('1.060', 1), '060');
  assert.strictEqual(P.trimDigits('1234.56', 2), '34.56');
  assert.strictEqual(P.trimDigits('1.160', 4), '--');
  assert.strictEqual(P.trimDigits('1.160', 0), '1.160');
  assert.strictEqual(P.trimDigits('1.160', -2), '1.160');
});

test('empty result: absent instance / property is an empty value (still a received slot); unusable data stays "--"', () => {
  const sel = { category: 'notifications', item: 'latest', property: 'text', shape: 'x' };
  assert.deepStrictEqual(P.emptyResult(4), { slot: 4, value: '', unit: '' });
  assert.deepStrictEqual(P.resultFor(4, sel, { instances: [] }), P.emptyResult(4));    // the envelope arrives with no instances
  assert.deepStrictEqual(P.resultFor(4, sel, {}), P.emptyResult(4));
  assert.deepStrictEqual(P.resultFor(4, { category: 'c', item: 'i', property: 'p' }, { instances: [{ instanceId: 'a', properties: { p: { numericValue: {} } } }] }), P.noData(4));   // malformed
  // the wire record carries the empty value and unit; an empty result is real data (no "failed fetch" retry)
  assert.deepStrictEqual(P.packPluginData([P.emptyResult(1)]).split('\x1f').slice(5, 10), ['1', '', '', '0', '']);
  assert.strictEqual(P.allNoData([P.emptyResult(0)]), false);
  assert.strictEqual(P.allNoData([P.noData(0)]), true);
});

test('image shape: parse / serialize, px 24..46 on icon and image, group iconPx', () => {
  const img = { plugin: 'p', category: 'notifications', item: 'n', property: 'app_icon', shape: 'm', px: 30 };
  const s = P.normalizeSelection(img);
  assert.deepStrictEqual([s.shape, s.px], ['image', 30]);
  assert.strictEqual(P.normalizeSelection(Object.assign({}, img, { px: 99 })).px, undefined);
  assert.strictEqual(P.normalizeSelection(Object.assign({}, img, { px: 23 })).px, undefined);
  assert.deepStrictEqual(P.parseSelections(P.serializeSelections([s])), [s]);
  const g = P.groupSelections([s]);
  assert.deepStrictEqual([g[0].icons, g[0].iconPx], [true, 30]);
});

test('decodeIcon image mode: the plugin palette and indices pass through (no dither, no remap), flagged colour', () => {
  const pal = [0x00, 0xc0, 0xff, 0xea, 0xf0];   // transparent, black, white, light grey, red
  const idx = Array(16).fill(3); idx[0] = 0; idx[5] = 4; idx[6] = 1;
  const r = P.decodeIcon({ pixels: b64(pack(idx, 4, 4)), palette: b64(pal), width: 4, height: 4 }, true);
  assert.strictEqual(r.colour, true);
  assert.deepStrictEqual(r.palette, pal);
  assert.deepStrictEqual([r.width, r.height], [4, 4]);
  assert.deepStrictEqual(unpack(r.pixels, r.width, r.height), idx);
  // an icon (no image flag) keeps the 3-colour theme palette and is not flagged
  const ic = P.decodeIcon({ pixels: b64(pack(idx, 4, 4)), palette: b64(pal), width: 4, height: 4 });
  assert.deepStrictEqual(ic.palette, [0xc0, 0xff, 0x00]);
  assert.strictEqual(ic.colour, undefined);
});

test('decodeIcon image mode: partial alpha is made opaque, clear stays clear; 1 and 16 entries ok, 0 and 17 not', () => {
  const r = P.decodeIcon({ pixels: b64(pack([0, 1, 2, 3], 2, 2)), palette: b64([0x2a, 0x6a, 0x7f, 0xc3]), width: 2, height: 2 }, true);
  assert.deepStrictEqual(r.palette, [0x00, 0xea, 0xff, 0xc3]);
  const one = P.decodeIcon({ pixels: b64([0x00]), palette: b64([0xf0]), width: 1, height: 1 }, true);
  assert.deepStrictEqual(one.palette, [0xf0]);
  const sixteen = []; for (let i = 0; i < 16; i++) { sixteen.push(0xc0 | i); }
  assert.strictEqual(P.decodeIcon({ pixels: b64([0xf0]), palette: b64(sixteen), width: 2, height: 1 }, true).palette.length, 16);
  assert.strictEqual(P.decodeIcon({ pixels: b64([0x00]), palette: b64([]), width: 1, height: 1 }, true), null);
  assert.strictEqual(P.decodeIcon({ pixels: b64([0x00]), palette: b64(sixteen.concat([0xc0])), width: 1, height: 1 }, true), null);
  assert.strictEqual(P.decodeIcon({ pixels: b64([0x00]), palette: b64([0xc0]), width: 2, height: 2 }, true), null, 'too few pixel bytes');
  assert.strictEqual(P.decodeIcon({ pixels: b64([0x00]), palette: b64([0xc0]), width: 47, height: 1 }, true), null);
});

test('decodeIcon image mode: crops to the drawn pixels (clear entries and indices past the palette are not drawn); odd width pads with 0', () => {
  // 5 x 3, palette [clear, red]; red only at (1,1) and (3,1); index 9 (past the palette) at (0,0)
  const idx = Array(15).fill(0); idx[6] = 1; idx[8] = 1; idx[0] = 9;
  const r = P.decodeIcon({ pixels: b64(pack(idx, 5, 3)), palette: b64([0x00, 0xf0]), width: 5, height: 3 }, true);
  assert.deepStrictEqual([r.width, r.height], [3, 1]);
  assert.deepStrictEqual(unpack(r.pixels, 3, 1), [1, 0, 1]);
  assert.strictEqual(r.pixels.length, 2);
  assert.strictEqual(r.pixels[1] & 15, 0, 'pad nibble');
  // nothing drawn keeps the whole box
  const none = P.decodeIcon({ pixels: b64(pack([0, 0, 0, 0], 2, 2)), palette: b64([0x00, 0xf0]), width: 2, height: 2 }, true);
  assert.deepStrictEqual([none.width, none.height], [2, 2]);
});

test('icon messages: a colour image carries PluginIconColor = 1 and its own palette; a theme icon has no such key; keys differ', () => {
  const img = P.decodeIcon({ pixels: b64(pack([1, 2, 2, 1], 2, 2)), palette: b64([0x00, 0xf0, 0xcc]), width: 2, height: 2 }, true);
  const m = P.buildIconMessage(4, img);
  assert.strictEqual(m.PluginIconColor, 1);
  assert.deepStrictEqual(m.PluginIconPalette, [0x00, 0xf0, 0xcc]);
  assert.deepStrictEqual(m.PluginIconPixels, img.pixels);
  const ic = { width: 2, height: 2, palette: [0xc0, 0xff, 0x00], pixels: img.pixels };
  assert.strictEqual('PluginIconColor' in P.buildIconMessage(4, ic), false);
  assert.notStrictEqual(P.iconKey(img), P.iconKey(Object.assign({}, img, { colour: undefined })));
  const out = P.iconMessages([{ slot: 4, value: '@', unit: '', icon: img }], {}, false);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].msg.PluginIconColor, 1);
  assert.strictEqual(P.iconMessages([{ slot: 4, value: '@', unit: '', icon: img }], { '4': out[0].key }, false).length, 0, 'unchanged: not resent');
  // 46 x 46 with 16 colours fits the 1400-byte inbox: 1058 pixel bytes + 16 palette bytes
  assert.ok(46 * 23 + 16 < 1400);
});

test('resultFor: an image selection reads properties[name].image and sends it as an icon slot', () => {
  const img = { pixels: b64(pack([1, 2, 2, 1], 2, 2)), palette: b64([0x00, 0xc0, 0xff]), width: 2, height: 2 };
  const env = { instances: [{ instanceId: 'a', properties: { app_icon: { image: img }, other: { icon: img } } }] };
  const sel = P.normalizeSelection({ plugin: 'p', category: 'c', item: 'i', property: 'app_icon', shape: 'image' });
  const res = P.resultFor(3, sel, env);
  assert.deepStrictEqual([res.slot, res.value], [3, P.ICON_MARK]);
  assert.deepStrictEqual([res.icon.width, res.icon.height], [23, 23], 'resampled once to the target height (23)');
  assert.strictEqual(res.icon.inkFrac, 1);
  assert.deepStrictEqual([res.icon.colour, res.icon.palette], [true, [0x00, 0xc0, 0xff]]);
  const iconSel = P.normalizeSelection({ plugin: 'p', category: 'c', item: 'i', property: 'app_icon', shape: 'icon' });
  assert.notStrictEqual(P.resultFor(3, iconSel, env).value, P.ICON_MARK, 'an icon selection does not read the image');
});

test('reading resample: no target keeps the cropped size; a trimmed bitmap already target high is untouched', () => {
  const idx = Array(16).fill(0); idx[5] = 1; idx[6] = 1;
  const raw = { pixels: b64(pack(idx, 4, 4)), palette: b64([0x00, 0xc0]), width: 4, height: 4 };
  const r = P.decodeIcon(raw);
  assert.deepStrictEqual([r.width, r.height], [2, 1]);
  assert.strictEqual(r.inkFrac, undefined, 'no target: nothing learned');
  const same = P.decodeIcon(raw, false, 1);
  assert.deepStrictEqual([same.width, same.height, same.pixels], [2, 1, r.pixels]);
  const pk = pack([1, 2, 3, 0], 2, 2);
  assert.deepStrictEqual(P.fitHeight(pk, 2, 2, 2), { pixels: pk, w: 2, h: 2 });
  assert.deepStrictEqual(P.fitHeight(pk, 2, 2, undefined).w, 2);
});

test('reading resample: trim first, then one nearest-neighbour step to the target height, aspect kept', () => {
  const up = P.fitHeight(pack([1, 2, 3, 0], 2, 2), 2, 2, 4);
  assert.deepStrictEqual([up.w, up.h], [4, 4]);
  assert.deepStrictEqual(unpack(up.pixels, 4, 4), [1, 1, 2, 2, 1, 1, 2, 2, 3, 3, 0, 0, 3, 3, 0, 0]);
  const dn = P.fitHeight(pack([1, 2, 3, 4, 5, 6, 7, 8, 9], 3, 3), 3, 3, 2);
  assert.deepStrictEqual(unpack(dn.pixels, 2, 2), [1, 2, 4, 5]);
  const wide = P.fitHeight(pack([1, 1, 1, 1, 1, 1, 1, 1], 4, 2), 4, 2, 8);
  assert.deepStrictEqual([wide.w, wide.h], [16, 8]);
  const capped = P.fitHeight(pack(Array(46).fill(1), 46, 1), 46, 1, 46);
  assert.deepStrictEqual([capped.w, capped.h], [64, 1], 'too wide: fitted to the 64 px width cap');
  const odd = P.fitHeight(pack([1, 1, 1, 1, 1, 1, 1, 1, 1], 3, 3), 3, 3, 5);
  assert.deepStrictEqual([odd.w, odd.h, odd.pixels.length], [5, 5, 15]);
  assert.strictEqual(odd.pixels[2] & 15, 0, 'pad nibble');
  // 8 x 8 box, ink 2 x 2 at (3,3): trimmed first (2 x 2), then doubled to 6 high; learned fraction 2 / 8
  const idx = Array(64).fill(0); [27, 28, 35, 36].forEach((i) => { idx[i] = 1; });
  const raw = { pixels: b64(pack(idx, 8, 8)), palette: b64([0x00, 0xc0]), width: 8, height: 8 };
  const ic = P.decodeIcon(raw, false, 6);
  assert.deepStrictEqual([ic.width, ic.height, ic.inkFrac], [6, 6, 0.25]);
  assert.ok(unpack(ic.pixels, 6, 6).every((v) => v === 0), 'all ink');
  const rawc = { pixels: b64(pack(idx, 8, 8)), palette: b64([0x00, 0xf0]), width: 8, height: 8 };
  const im = P.decodeIcon(rawc, true, 6);
  assert.deepStrictEqual([im.width, im.height, im.colour, im.inkFrac], [6, 6, true, 0.25]);
  // an icon beside a value (resultFor with iconProperty) is only cropped
  assert.strictEqual(P.decodeIcon(raw, false, undefined).height, 2);
});

test('ink fraction: the request is target / fraction clamped to target..46, learned per reading; groups with other icons stay at target', () => {
  assert.strictEqual(P.oversizedPx(23, undefined), 46, 'first fetch: the most');
  assert.strictEqual(P.oversizedPx(23, 0.5), 46);
  assert.strictEqual(P.oversizedPx(23, 0.75), 46, 'round(2 * 23 / 0.75) = 61, capped');
  assert.strictEqual(P.oversizedPx(14, 0.7), 40, 'about 2x the target once trimmed');
  assert.strictEqual(P.oversizedPx(23, 1), 46);
  assert.strictEqual(P.oversizedPx(30, 0.25), 46, 'capped at 46');
  assert.strictEqual(P.oversizedPx(23, 1.5), 46, 'a nonsense fraction: the most');
  assert.strictEqual(P.requestedIconPx(Object.assign({}, ICON_SEL, { px: 30 })), 30);
  assert.strictEqual(P.requestedIconPx(Object.assign({}, ICON_SEL, { px: undefined })), 23);
  const sel = Object.assign({}, ICON_SEL, { px: 30 });
  const key = P.inkKey(sel);
  const j = P.learnInk(null, key, 0.6);
  assert.deepStrictEqual(JSON.parse(j), { [key]: 0.6 });
  assert.strictEqual(P.learnInk(j, key, 0.6), null, 'unchanged');
  assert.strictEqual(P.learnInk(j, key, 0), null);
  const sels = [sel];
  const g = P.groupSelections(sels)[0];
  assert.strictEqual(g.iconPx, 30, 'the group / slot identity stays the target');
  assert.strictEqual(P.groupRequestPx(g, sels, {}), 46, 'no learned fraction: 46');
  assert.strictEqual(P.groupRequestPx(g, sels, { [key]: 0.6 }), 46);
  const val = { category: 'weather', item: 'location', property: 'temperature', iconProperty: 'icon', px: 46 };
  const g2 = P.groupSelections([val, Object.assign({}, ICON_SEL, { px: 46 })])[0];
  assert.strictEqual(P.groupRequestPx(g2, [val, Object.assign({}, ICON_SEL, { px: 46 })], { [key]: 0.5 }), g2.iconPx);
  const g3 = P.groupSelections([Object.assign({}, ICON_SEL, { px: 24 }), val]);
  assert.strictEqual(g3.length, 2);
});
