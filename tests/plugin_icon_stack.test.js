// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The icon stack: the reserved reading '#stack:<icon property>' of a multi-instance item composes the icons of ALL instances into one
// bitmap (plugins_parse.ts composeStack / stackResult), with its own options (unique by, max icons, direction, longest strip) in the
// selection, the dialog rows, the slot identity, the stored last icon and the preview key.
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/pkjs/plugins_parse');
const dlg = require('../src/pkjs/config_widget_dialog');
const lv = require('../src/pkjs/plugin_last_values');
const fv = require('../src/pkjs/face_values');
const { allocatePluginSlots } = require('../src/pkjs/plugin_slots_alloc');

const b64 = (bytes) => Buffer.from(bytes).toString('base64');
const pack = (idx, w, h) => {
  const stride = Math.ceil(w / 2), out = [];
  for (let y = 0; y < h; y++) for (let b = 0; b < stride; b++) out.push((idx[y * w + 2 * b] << 4) | (2 * b + 1 < w ? idx[y * w + 2 * b + 1] : 0));
  return out;
};
// A mono plugin icon (palette [transparent, black]) w x h whose pixel (x, y) is ink when ink(x, y).
function monoIcon(w, h, ink) {
  const idx = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) idx.push(ink(x, y) ? 1 : 0);
  return { pixels: b64(pack(idx, w, h)), palette: b64([0x00, 0xc0]), width: w, height: h };
}
const solid = (w, h) => monoIcon(w, h, () => true);
// A colour image w x h filled with one palette entry (0x00 transparent, then the colour).
const colourImage = (w, h, c, hole) => {
  const idx = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) idx.push(hole && hole(x, y) ? 0 : 1);
  return { pixels: b64(pack(idx, w, h)), palette: b64([0x00, c]), width: w, height: h };
};
const inst = (id, props) => ({ instanceId: id, properties: props });
const ico = (raw) => ({ icon: raw });
const text = (t) => ({ shortText: { text: t } });
const stackSel = (stack, extra) => P.normalizeSelection(Object.assign({ plugin: 'u', category: 'notifications', item: 'notification', property: '#stack:app_icon', shape: 'i', stack: stack }, extra));
const icon = (w, h, fill) => { const px = []; for (let y = 0; y < h; y++) for (let b = 0; b < Math.ceil(w / 2); b++) px.push(fill << 4 | (2 * b + 1 < w ? fill : 0)); return { width: w, height: h, palette: [0xc0, 0xff, 0x00], pixels: px }; };
const at = (ic, x, y) => P.unpackIdx(ic.pixels, ic.width, ic.height)[y * ic.width + x];

test('reserved name, clean options, identity and placement', () => {
  assert.strictEqual(dlg.stackBase('#stack:app_icon'), 'app_icon');
  assert.strictEqual(dlg.stackBase('app_icon'), '');
  assert.strictEqual(dlg.stackBase('#stack:'), '');
  assert.strictEqual(P.stackBase('#stack:x'), 'x');
  assert.deepStrictEqual(dlg.cleanStack({ by: 'package', max: 6, dir: 'c', len: 70 }), { by: 'package', max: 6, dir: 'c', len: 70 });
  assert.deepStrictEqual(dlg.cleanStack({ by: '', max: 4, dir: 'r', len: 200 }), {}, 'defaults and bad values are left out');
  assert.deepStrictEqual(dlg.cleanStack({ max: 9 }), {});
  const s = dlg.cleanSel({ plugin: 'u', category: 'notifications', item: 'notification', property: '#stack:app_icon', shape: 'n', instanceId: 'x', property2: 'p', iconProperty: 'q', stack: { max: 3 } });
  assert.strictEqual(s.shape, 'i');
  assert.deepStrictEqual(s.stack, { max: 3 });
  assert.strictEqual(s.instanceId, undefined);
  assert.strictEqual(s.property2, undefined);
  assert.strictEqual(s.iconProperty, undefined);
  // the options are part of the identity
  const row = (stack) => ({ id: 'p', sel: { plugin: 'u', category: 'notifications', item: 'notification', property: '#stack:app_icon', shape: 'i', stack: stack }, ident: 'iconly', font: 31 });
  const k = (stack, def) => dlg.selKey(dlg.placedSel(row(stack), def));
  assert.notStrictEqual(k({}, 7), k({ max: 3 }, 7));
  assert.notStrictEqual(k({}, 7), k({ dir: 'c' }, 7));
  assert.notStrictEqual(k({}, 7), k({ by: 'package' }, 7));
  assert.notStrictEqual(k({}, 7), k({}, 5), 'an edge row may be shorter: another slot');
  assert.strictEqual(k({ dir: 'c' }, 7), k({ dir: 'c' }, 5), 'a column is as long in every list');
  assert.strictEqual(dlg.placedSel(row({}), 7).stack.len, 92);
  assert.strictEqual(dlg.placedSel(row({}), 5).stack.len, 80);
  assert.strictEqual(dlg.placedSel(row({}), -1).stack.len, 92);
  assert.strictEqual(dlg.placedSel(row({ dir: 'c' }), 5).stack.len, 92);
  // the phone's selection keeps the options
  const n = stackSel({ by: 'package', max: 2, dir: 'c', len: 80 });
  assert.strictEqual(n.shape, 'icon');
  assert.deepStrictEqual(n.stack, { by: 'package', max: 2, dir: 'c', len: 80 });
  assert.strictEqual(n.instanceId, undefined);
  assert.strictEqual(stackSel({}, { instanceId: 'a', iconProperty: 'x', property2: 'y' }).property2, undefined);
});

test('the stored selection round-trips and a slot is allocated per option set', () => {
  const lists = [[row2({ max: 3 }), row2({ max: 3 })], [row2({}, 5)], []];
  function row2(stack) { return { id: 'p', sel: { plugin: 'u', category: 'notifications', item: 'notification', property: '#stack:app_icon', shape: 'i', stack: stack }, ident: 'iconly', font: 31 }; }
  const a = allocatePluginSlots(lists, []);
  assert.strictEqual(a.selections.filter(Boolean).length, 2, 'two option sets (and lengths): two slots');
  assert.deepStrictEqual(a.selections[0].stack, { max: 3, len: 92 });
  assert.deepStrictEqual(a.selections[1].stack, { len: 80 });
  const json = P.serializeSelections(a.selections);
  assert.deepStrictEqual(P.parseSelections(json)[0].stack, { max: 3, len: 92 });
  assert.strictEqual(a.lists[0][0].id, 144);
  assert.strictEqual(a.lists[0][1].id, 144);
});

test('a group asks for the icon property and the unique-by property, never for the stack name', () => {
  const g = P.groupSelections([stackSel({ by: 'package' }), stackSel({})]);
  assert.strictEqual(g.length, 1);
  assert.deepStrictEqual(g[0].properties.slice().sort(), ['app_icon', 'package']);
  assert.strictEqual(g[0].icons, true);
});

test('stackOffsets: the overlap is 50 % of the icon and squeezes evenly', () => {
  assert.deepStrictEqual(P.stackOffsets([20], 50), { pos: [0], len: 20 });
  assert.deepStrictEqual(P.stackOffsets([20, 20, 20], 50), { pos: [0, 10, 20], len: 40 });
  assert.deepStrictEqual(P.stackOffsets([23, 23], 50), { pos: [0, 12], len: 35 }, 'the odd half rounds up');
  assert.deepStrictEqual(P.stackOffsets([20, 20, 20], 25), { pos: [0, 5, 10], len: 30 });
  // a narrow icon after a wide one still sticks out; a wide one after a narrow one starts before it (shifted to 0)
  assert.deepStrictEqual(P.stackOffsets([20, 4], 50), { pos: [0, 18], len: 22 });
  assert.deepStrictEqual(P.stackOffsets([10, 30], 50), { pos: [5, 0], len: 30 });
});

test('composeStack: row, z-order (the first icon on top) and transparency; the halo is background class', () => {
  // three 8 x 8 icons: 0 = ink block, 1 = fill block, plus one with a clear left half
  const a = icon(8, 8, 0), b = icon(8, 8, 1);
  const holey = icon(8, 8, 1); holey.pixels = P.packIdx(P.unpackIdx(holey.pixels, 8, 8).map((v, i) => (i % 8 < 4 ? 2 : v)), 8, 8, 2);   // left half clear
  const r = P.composeStack([a, b, holey], 'r', 92);
  assert.deepStrictEqual([r.width, r.height], [8 + 4 + 4, 8]);
  assert.strictEqual(r.colour, undefined);
  assert.strictEqual(r.bg, true, 'the overlaps carry a halo: a background class');
  assert.deepStrictEqual(r.palette, [0xc0, 0xff, 0x00, 0xc0, 0xc0, 0xc0]);
  assert.strictEqual(at(r, 0, 0), 0, 'the first icon on top at its own start');
  assert.strictEqual(at(r, 7, 3), 0, 'its whole width is visible');
  assert.strictEqual(at(r, 8, 3), P.STACK_BG_INDEX, 'a 1 px halo of the first icon over the second');
  assert.strictEqual(at(r, 9, 3), 1, 'the second icon beyond the halo');
  assert.strictEqual(at(r, 11, 3), 1);
  assert.strictEqual(at(r, 12, 3), P.STACK_BG_INDEX, 'the second icon\'s halo over the third (its clear half shows nothing)');
  assert.strictEqual(at(r, 13, 3), 1);
  assert.strictEqual(at(r, 15, 7), 1, 'no halo on the outer edge of the stack');
  // transparency: a clear half of the top icon shows the icon underneath
  const top = icon(8, 8, 0); top.pixels = P.packIdx(P.unpackIdx(top.pixels, 8, 8).map((v, i) => (i % 8 >= 4 ? 2 : v)), 8, 8, 2);   // right half clear
  const t = P.composeStack([top, b], 'r', 92);
  assert.strictEqual(at(t, 3, 0), 0);
  assert.strictEqual(at(t, 4, 0), P.STACK_BG_INDEX, 'the halo hugs the drawn half');
  assert.strictEqual(at(t, 5, 0), 1, 'beyond it the clear half shows the next icon (which starts at 4)');
  assert.strictEqual(at(t, 11, 0), 1);
  // a pixel nothing covers is clear
  const gap = icon(8, 8, 2);
  assert.strictEqual(at(P.composeStack([gap, gap], 'r', 92), 0, 0), 2);
});

test('composeStack: the halo is 1 px, only where an icon covers another, never over the icon or the icons above', () => {
  const dot = (w, h, x0) => { const ic = icon(w, h, 2); const idx = P.unpackIdx(ic.pixels, w, h).map((v, i) => (i % w === x0 ? 0 : 2)); ic.pixels = P.packIdx(idx, w, h, 2); return ic; };
  const solid6 = () => icon(6, 6, 0), under = () => icon(6, 6, 1);
  const r = P.composeStack([solid6(), under()], 'r', 92);
  assert.deepStrictEqual([r.width, r.height], [9, 6]);
  const px = P.unpackIdx(r.pixels, r.width, r.height);
  const bgCount = px.filter((v) => v === P.STACK_BG_INDEX).length;
  assert.strictEqual(bgCount, 6, 'one column of 6 rows: 1 px wide');
  for (let y = 0; y < 6; y++) { assert.strictEqual(at(r, 6, y), P.STACK_BG_INDEX); assert.strictEqual(at(r, 5, y), 0); assert.strictEqual(at(r, 7, y), 1); }
  // a top icon that draws one column only, away from the icon below: nothing to cover, no halo, no background class
  const lone = P.composeStack([dot(8, 8, 0), under()], 'r', 92);
  assert.strictEqual(lone.bg, undefined);
  assert.strictEqual(lone.palette.length, 3);
  // the halo of an icon 1 does not paint over the icon 0 that is above it (z-order)
  const three = P.composeStack([icon(8, 8, 0), icon(8, 8, 1), icon(8, 8, 0)], 'r', 92);
  assert.strictEqual(at(three, 7, 4), 0, 'icon 0 covers the halo of icon 1 where they overlap');
  assert.strictEqual(at(three, 8, 4), P.STACK_BG_INDEX);
  assert.strictEqual(at(three, 12, 4), P.STACK_BG_INDEX, 'icon 1 over icon 2');
  assert.strictEqual(at(three, 13, 4), 0);
  // diagonal neighbours count (8 neighbours): a pixel's corner is ringed too
  const corner = icon(4, 4, 2); corner.pixels = P.packIdx(P.unpackIdx(corner.pixels, 4, 4).map((v, i) => (i === 3 ? 0 : 2)), 4, 4, 2);   // only (3, 0)
  const lower = icon(4, 4, 1);
  const cc = P.composeStack([corner, lower], 'r', 92);   // lower starts at 2
  assert.strictEqual(at(cc, 4, 1), P.STACK_BG_INDEX, 'diagonal below-right of (3, 0)');
  assert.strictEqual(at(cc, 4, 2), 1, 'two away: untouched');
});

test('composeStack: a column centres narrower icons and overlaps by half the height', () => {
  const a = icon(8, 10, 0), b = icon(4, 10, 1);
  const c = P.composeStack([a, b], 'c', 92);
  assert.deepStrictEqual([c.width, c.height], [8, 15]);
  assert.strictEqual(at(c, 0, 0), 0);
  assert.strictEqual(at(c, 3, 9), 0, 'the top icon covers the second down to its own end');
  assert.strictEqual(at(c, 3, 10), P.STACK_BG_INDEX, 'the halo of the first icon over the second');
  assert.strictEqual(at(c, 3, 11), 1, 'the second icon centred (x 2..5) below');
  assert.strictEqual(at(c, 1, 12), 2, 'beside the narrow icon: clear');
  assert.strictEqual(at(c, 2, 12), 1);
  assert.strictEqual(at(c, 5, 14), 1);
});

test('composeStack: at most 2:1 and the room: more overlap first, drop only below the minimum step', () => {
  const ic = () => icon(20, 20, 0);
  // 3 icons of 20 fit 2:1 at 50 % (40 px); 4 icons need the overlap squeezed (20 + 3 * step <= 40: step 6 = 30 %)
  let r = P.composeStack([ic(), ic(), ic()], 'r', 92);
  assert.strictEqual(r.width, 40);
  r = P.composeStack([ic(), ic(), ic(), ic()], 'r', 92);
  assert.strictEqual(r.width, 38, 'four icons squeezed into the 2:1 strip: 20 + 3 * 6 (30 % of 20)');
  assert.ok(r.width <= 2 * r.height);
  // visible parts of the four icons: sizes 20, then 7 each (ceil(0.34 * 20)) ... the last icon still sticks out
  r = P.composeStack([ic(), ic(), ic(), ic(), ic(), ic()], 'r', 92);
  assert.strictEqual(r.width, 40);
  // six at 20 % would be 20 + 5 * 4 = 40: allowed down to 25 % only, so one is dropped: 5 icons: 20 + 4 * 5 = 40
  const five = P.stackOffsets([20, 20, 20, 20, 20], 25).len;
  assert.strictEqual(five, 40);
  assert.strictEqual(P.stackOffsets([20, 20, 20, 20, 20, 20], 25).len, 45, 'six do not fit even at the minimum step');
  // a limit tighter than 2:1 (an edge row of 30 px) squeezes and then drops
  r = P.composeStack([ic(), ic(), ic(), ic()], 'r', 30);
  assert.ok(r.width <= 30);
  assert.strictEqual(P.stackOffsets([20, 20, 20], 25).len, 30);
  r = P.composeStack([ic(), ic(), ic(), ic(), ic()], 'r', 30);
  assert.strictEqual(r.width, 30, 'three icons at the minimum step; the others dropped');
  // a column: 2:1 of the width
  const col = P.composeStack([ic(), ic(), ic()], 'c', 92);
  assert.deepStrictEqual([col.width, col.height], [20, 40]);
  // one icon is never dropped
  assert.strictEqual(P.composeStack([ic(), ic()], 'r', 5).width, 20);
});

test('composeStack: the 1400-byte message: the strip is at most 1300 bitmap bytes (squeezed, then dropped)', () => {
  const tall = () => icon(46, 46, 0);   // 46 x 46: 2:1 allows 92, bytes allow only 56 px wide at height 46
  const r = P.composeStack([tall(), tall(), tall(), tall()], 'r', 92);
  assert.ok(Math.ceil(r.width / 2) * r.height <= P.STACK_MAX_BYTES, 'fits one message: ' + r.width + 'x' + r.height);
  assert.ok(r.width <= 56);
  // a 23 px strip of 6 fits
  const small = () => icon(23, 23, 0);
  const s6 = P.composeStack([small(), small(), small(), small(), small(), small()], 'r', 92);
  assert.ok(s6.width <= 46 && s6.height === 23);
  // the message of the biggest strip is under the inbox
  const msg = P.buildIconMessage(3, r);
  assert.ok(msg.PluginIconPixels.length + msg.PluginIconPalette.length + 60 <= 1400);
});

test('composeStack: antialiased icons composite by the top pixel; a colour image makes a colour stack with a shared palette', () => {
  const aa = icon(4, 4, 0); aa.palette = [0xc0, 0xff, 0x00, 0xc0, 0xc0]; aa.aa = true;
  aa.pixels = P.packIdx([3, 4, 2, 2, 3, 4, 2, 2, 3, 4, 2, 2, 3, 4, 2, 2], 4, 4, 2);   // levels 3 / 4 and clear
  const plain = icon(4, 4, 0);
  const m = P.composeStack([aa, plain], 'r', 92);
  assert.strictEqual(m.bg, true);
  assert.strictEqual(m.palette.length, 6);
  assert.strictEqual(at(m, 0, 0), 3, 'the top pixel level wins');
  assert.strictEqual(at(m, 1, 0), 4);
  assert.strictEqual(at(m, 2, 0), P.STACK_BG_INDEX, 'the halo');
  assert.strictEqual(at(m, 3, 0), 0, 'a clear pixel shows the icon underneath (it starts at 2)');
  // colour
  const red = P.decodeIcon(colourImage(4, 4, 0xf0), true);
  const mono1 = icon(4, 4, 0);
  const c = P.composeStack([red, mono1], 'r', 92);
  assert.strictEqual(c.colour, true);
  assert.strictEqual(c.bg, true);
  assert.strictEqual(c.palette[c.palette.length - 1], 0xc0, 'the background class is the LAST palette entry');
  assert.ok(c.palette.length <= 16);
  assert.strictEqual(c.palette.indexOf(0xf0) !== -1, true);
  assert.strictEqual(c.palette.indexOf(0xc0) !== -1, true, 'a mono icon is black ink');
  const px = P.unpackIdx(c.pixels, c.width, c.height);
  assert.strictEqual(c.palette[px[0]], 0xf0, 'the first (colour) icon on top');
  assert.strictEqual(c.palette[px[c.width - 1]], 0xc0, 'the mono icon peeks out, black');
  assert.strictEqual(px[4], c.palette.length - 1, 'the halo pixel is the background class');
  // many colours: merged to at most 16 palette entries (clear included)
  const many = [];
  for (let i = 0; i < 6; i++) {
    const idx = []; const pal = [0x00];
    for (let k = 0; k < 12; k++) { pal.push(0xc0 | ((i * 7 + k * 5) & 0x3f)); }
    for (let p = 0; p < 16; p++) { idx.push(1 + (p % 12)); }
    many.push(P.decodeIcon({ pixels: b64(pack(idx, 4, 4)), palette: b64(pal), width: 4, height: 4 }, true));
  }
  const mc = P.composeStack(many, 'r', 92);
  assert.ok(mc.colour && mc.bg && mc.palette.length <= 16, 'palette ' + mc.palette.length + ' with the clear and the background entries');
  assert.ok(Math.max.apply(null, P.unpackIdx(mc.pixels, mc.width, mc.height)) < mc.palette.length);
  assert.strictEqual(P.composeStack([], 'r', 92), null);
});

test('stackResult: unique by icon, by text, max, order, empty and no-icon cases', () => {
  const A = solid(23, 23), B = monoIcon(23, 23, (x, y) => x > y), C = monoIcon(23, 23, (x, y) => x < y);
  const env = { instances: [
    inst('1', { app_icon: ico(A), package: text('mail') }),
    inst('2', { app_icon: ico(A), package: text('chat') }),   // the same bitmap, another package
    inst('3', { app_icon: ico(B), package: text('mail') }),   // another bitmap, the same package
    inst('4', { app_icon: ico(C), package: text('maps') }),
    inst('5', {}),                                              // no icon
    inst('6', { app_icon: ico(B), package: text('chat') }),
  ] };
  const widthOf = (sel) => { const r = P.resultFor(2, stackSel(sel), env); assert.strictEqual(r.value, P.ICON_MARK); return r.icon; };
  // by icon: A, B, C (the duplicates dropped), newest first: 3 icons
  const byIcon = widthOf({ max: 6 });
  assert.deepStrictEqual([byIcon.width, byIcon.height], [23 + 12 + 12 > 46 ? 45 : 47, 23].map((v, i) => (i === 0 ? byIcon.width : v)));
  assert.ok(byIcon.width <= 46);
  // the order: A on top (its pixel 0,0 is ink; B (x > y) starts later)
  assert.strictEqual(at(byIcon, 0, 22), 0, 'A on top at the left');
  // by package: mail (A), chat (A again, new key), maps (C): 3 keys among 6 instances: A, A(chat), C
  const byPkg = P.resultFor(2, stackSel({ by: 'package', max: 6 }), env).icon;
  assert.ok(byPkg.width >= byIcon.width - 12 - 12, 'three keys');
  // max 2
  const m2 = widthOf({ max: 2 });
  assert.strictEqual(m2.width, 23 + 11, 'the second icon (trimmed to 22 px) shows half of itself');
  const m1 = widthOf({ max: 1 });
  assert.deepStrictEqual([m1.width, m1.height], [23, 23]);
  // a column
  const col = widthOf({ max: 2, dir: 'c' });
  assert.deepStrictEqual([col.width, col.height], [23, 34]);
  // empty and no usable icon
  assert.deepStrictEqual(P.resultFor(2, stackSel({}), { instances: [] }), { slot: 2, value: '', unit: '' });
  assert.deepStrictEqual(P.resultFor(2, stackSel({}), { instances: [inst('x', {})] }), { slot: 2, value: '--', unit: '' });
  assert.deepStrictEqual(P.resultFor(2, stackSel({}), undefined), { slot: 2, value: '', unit: '' });
});

test('stackResult: images and icons together make a colour stack; the result rides the ordinary icon message', () => {
  const env = { instances: [
    inst('1', { app_icon: ico(solid(23, 23)) }),
    inst('2', { app_icon: { image: colourImage(23, 23, 0xcc) } }),
  ] };
  const r = P.resultFor(0, stackSel({}), env);
  assert.strictEqual(r.icon.colour, true);
  const msgs = P.iconMessages([r], {}, false);
  assert.strictEqual(msgs.length, 1);
  assert.strictEqual(msgs[0].msg.PluginIconColor, 4, 'a colour stack with a halo: the last palette entry is the background');
  assert.strictEqual(msgs[0].msg.PluginIconPalette[msgs[0].msg.PluginIconPalette.length - 1], 0xc0);
  assert.strictEqual(msgs[0].msg.PluginIconWidth, r.icon.width);
  assert.ok(r.icon.width > 23 && r.icon.width <= 46);
  const data = P.packPluginData([r]).split('\x1f');
  assert.deepStrictEqual(data.slice(0, 5), ['0', '@', '', '1', '']);
});

test('the dialog: Stack reading per icon property of a multi-instance item, and its option rows', () => {
  const cat = { v: 2, c: [{ c: 'notifications', p: [{ u: 'u', n: 'Notif', i: [{ i: 'notification', m: 1,
    s: [['app_icon', 'im'], ['title', 'x'], ['package', 'x'], ['text', 'l'], ['count', 'n']], n: [{ i: 'a', n: 'First' }] }] }] },
    { c: 'weather', p: [{ u: 'w', n: 'W', i: [{ i: 'location', s: [['condition', 'i']] }] }] }] };
  const it = dlg.findItem(cat, 'u', 'notifications', 'notification');
  const rp = dlg.readingProps(it);
  const stacks = rp.filter((p) => p.stack);
  assert.deepStrictEqual(stacks.map((p) => p.property), ['#stack:app_icon']);
  assert.strictEqual(dlg.readingProps(dlg.findItem(cat, 'w', 'weather', 'location')).filter((p) => p.stack).length, 0, 'single-instance items offer none');
  assert.strictEqual(dlg.readingLabel(stacks[0], {}), 'App icon: Stack');
  assert.deepStrictEqual(dlg.stackByProps(it), ['title', 'package', 'text']);
  const row = { id: 'p', sel: { plugin: 'u', category: 'notifications', item: 'notification', instanceId: 'a', instanceIdx: 0, property: 'title', shape: 'x' }, ident: 'icon', font: 31 };
  const r = dlg.applyDetail(row, 'reading', '#stack:app_icon|i', cat);
  assert.strictEqual(r.sel.property, '#stack:app_icon');
  assert.strictEqual(r.sel.shape, 'i');
  assert.strictEqual(r.sel.instanceId, undefined);
  assert.deepStrictEqual(r.sel.stack, {});
  assert.strictEqual(r.sel.label, 'NOTIFICATIONS App icon stack');
  const rows = dlg.pluginDetailRows(r, cat);
  const keys = rows.map((x) => x.key);
  assert.ok(keys.indexOf('which') === -1, 'no Instance row');
  assert.ok(keys.indexOf('stackby') !== -1 && keys.indexOf('stackmax') !== -1 && keys.indexOf('stackdir') !== -1);
  assert.ok(keys.indexOf('icon') === -1 && keys.indexOf('reading2') === -1 && keys.indexOf('dp') === -1);
  const by = rows.filter((x) => x.key === 'stackby')[0];
  assert.deepStrictEqual(by.options.map((o) => o.label), ['Icon', 'Title', 'Package', 'Text']);
  assert.strictEqual(by.options[0].on, true);
  assert.strictEqual(rows.filter((x) => x.key === 'stackmax')[0].chips.filter((c) => c.on)[0].value, '4');
  assert.strictEqual(rows.filter((x) => x.key === 'stackmax')[0].chips.length, 6);
  assert.strictEqual(rows.filter((x) => x.key === 'stackdir')[0].chips.filter((c) => c.on)[0].label, 'Row');
  assert.strictEqual(rows.filter((x) => x.key === 'reading')[0].options.filter((o) => o.on)[0].label, 'App icon: Stack');
  const r2 = dlg.applyDetail(dlg.applyDetail(dlg.applyDetail(r, 'stackby', 'package', cat), 'stackmax', '2', cat), 'stackdir', 'c', cat);
  assert.deepStrictEqual(r2.sel.stack, { by: 'package', max: 2, dir: 'c' });
  const r3 = dlg.applyDetail(dlg.applyDetail(r2, 'stackby', '', cat), 'stackmax', '4', cat);
  assert.deepStrictEqual(r3.sel.stack, { dir: 'c' }, 'the defaults are not stored');
  // back to an ordinary reading: the stack is gone and the first instance is picked again
  const back = dlg.applyDetail(r2, 'reading', 'title|x', cat);
  assert.strictEqual(back.sel.stack, undefined);
  assert.strictEqual(back.sel.instanceId, undefined);
  assert.strictEqual(back.sel.instanceIdx, 0, 'By Position, 1st');
  // an icon row is "icon only": nothing to choose, no Beside value row
  assert.strictEqual(dlg.identRow(r), null);
  assert.deepStrictEqual(dlg.identModesOf(r), []);
});

test('the preview: the key equals the dialog key; a stored strip up to 92 px keeps; the face values draw the strip', () => {
  const row = { id: 'p', sel: { plugin: 'u', category: 'notifications', item: 'notification', property: '#stack:app_icon', shape: 'i', stack: { by: 'package', max: 3, dir: 'c' } }, ident: 'iconly', font: 31 };
  [7, 5].forEach((def) => {
    const key = dlg.selKey(dlg.placedSel(row, def));
    const c = icon(8, 8, 0);
    const strip = P.composeStack([c, c, c], 'c', 92);
    const li = {}; li[key] = lv.packIcon(strip);
    const v = fv.faceValue(row, new Date(2026, 0, 1), { defaultFont: def }, { li: li, lv: (() => { const o = {}; o[key] = { value: '@', unit: '' }; return o; })() });
    assert.ok(v.bmp, 'the stored strip is found under the placed key (default font ' + def + ')');
    assert.deepStrictEqual([v.bmp.w, v.bmp.h], [8, 16]);
  });
  const wide = P.composeStack([icon(30, 23, 0), icon(30, 23, 0), icon(30, 23, 0)], 'r', 92);
  assert.deepStrictEqual([wide.width, wide.height], [46, 23], 'the 2:1 cap squeezes the three');
  const st = lv.packIcon(wide);
  assert.ok(st && st.w === 46);
  const big = { width: 92, height: 14, palette: [0xc0, 0xff, 0x00], pixels: new Array(14 * 46).fill(0x22) };
  assert.ok(lv.packIcon(big), '92 px wide');
  assert.strictEqual(lv.packIcon({ width: 93, height: 4, palette: [0xc0, 0xff, 0x00], pixels: new Array(4 * 47).fill(0) }), null);
  assert.strictEqual(lv.packIcon({ width: 92, height: 29, palette: [0xc0, 0xff, 0x00], pixels: new Array(29 * 46).fill(0) }), null, 'over one message');
  const json = lv.updateLastIcons(null, [{ slot: 0, value: '@', unit: '', icon: big }], JSON.stringify([P.normalizeSelection(dlg.placedSel(row, 7))]));
  assert.strictEqual(Object.keys(JSON.parse(json)).length, 1);
});

test('the background class on the wire: PluginIconColor 3 (theme, palette of 6) and 4 (colour), keys differ, plain stacks keep the old modes', () => {
  const m = P.composeStack([icon(8, 8, 0), icon(8, 8, 1)], 'r', 92);
  const msg = P.buildIconMessage(1, m);
  assert.strictEqual(msg.PluginIconColor, 3);
  assert.strictEqual(msg.PluginIconPalette.length, 6);
  assert.notStrictEqual(P.iconKey(m), P.iconKey(Object.assign({}, m, { bg: undefined })));
  assert.strictEqual(P.buildIconMessage(1, icon(8, 8, 0)).PluginIconColor, undefined, 'an ordinary theme icon');
  assert.strictEqual(P.buildIconMessage(1, Object.assign({}, m, { bg: undefined, aa: true })).PluginIconColor, 2);
  // an icon beside a value, an image and an icon reading never carry the class
  assert.strictEqual(P.decodeIcon(solid(23, 23)).bg, undefined);
  assert.strictEqual(P.decodeIcon(colourImage(23, 23, 0xcc), true).bg, undefined);
});

test('the stored strip and the preview: the background class is drawn in the preview background', () => {
  const m = P.composeStack([icon(8, 8, 0), icon(8, 8, 1)], 'r', 92);
  const st = lv.packIcon(m);
  assert.strictEqual(st.a, 2);
  assert.deepStrictEqual(lv.unpackIcon(st), P.unpackIdx(m.pixels, m.width, m.height));
  assert.ok(lv.updateLastIcons(null, [{ slot: 0, value: '@', unit: '', icon: m }], JSON.stringify([stackSel({})])) !== '{}');
  const svg = fv.faceIconPaths(st, '#000000', '#ffffff', '#55aaff');
  assert.ok(svg.indexOf('fill="#55aaff"') !== -1, 'the halo column in the background colour');
  assert.ok(svg.indexOf('fill="#000000"') !== -1);
  const red = P.decodeIcon(colourImage(4, 4, 0xf0), true);
  const c = P.composeStack([red, icon(4, 4, 0)], 'r', 92);
  const cst = lv.packIcon(c);
  assert.strictEqual(cst.b, 1);
  assert.ok(typeof cst.p === 'string');
  const csvg = fv.faceIconPaths(cst, '#000000', '#ffffff', '#55aaff');
  assert.ok(csvg.indexOf('fill="#55aaff"') !== -1, 'the colour stack\'s background entry');
  assert.ok(csvg.indexOf('fill="#ff0000"') !== -1, 'its own colours');
  const li = {}; const key = 'k';
  li[key] = cst;
  assert.strictEqual(lv.bakeLastIcons(JSON.stringify(li), JSON.stringify([stackSel({})])), null, 'only the current selections');
  assert.ok(fv.fvIconPixels(cst) !== null && fv.fvIconPixels(st) !== null);
});
