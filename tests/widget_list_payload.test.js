// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Payload v2 encoder (docs/widget_contract.md): plain slot = id, flags; rotating group
// = 0xFF, count, interval, (id, flags) x count; flags = font (bits 0-4, 31 = default)
// | hide (bit 5).
const test = require('node:test');
const assert = require('node:assert');
const { widgetListToPayload, widgetListIds } = require('../src/pkjs/widget_list_payload');

const w = (id, hide, font) => ({ id: id, hide: !!hide, font: font === undefined ? 31 : font });
const rot = (interval, members) => ({ rotating: true, interval: interval, members: members });

test('plain slots encode as id, flags (default font 31, shown)', () => {
  assert.deepStrictEqual(widgetListToPayload([w(7), w(10)]), [7, 31, 10, 31]);
});

test('font index goes into bits 0-4, hide into bit 5', () => {
  assert.deepStrictEqual(widgetListToPayload([w(7, false, 0)]), [7, 0]);
  assert.deepStrictEqual(widgetListToPayload([w(7, false, 16)]), [7, 16]);
  assert.deepStrictEqual(widgetListToPayload([w(7, true, 5)]), [7, 0x20 | 5]);
  assert.deepStrictEqual(widgetListToPayload([w(7, true, 31)]), [7, 0x20 | 31]);
});

test('bits 6-7 of the flags are always zero', () => {
  const p = widgetListToPayload([w(7, true, 16), w(8, true, 31), w(9, false, 0)]);
  for (let i = 1; i < p.length; i += 2) { assert.strictEqual(p[i] & 0xC0, 0); }
});

test('an invalid font falls back to the default (31)', () => {
  assert.deepStrictEqual(widgetListToPayload([w(7, false, 17)]), [7, 31]);
  assert.deepStrictEqual(widgetListToPayload([w(7, false, -1)]), [7, 31]);
  assert.deepStrictEqual(widgetListToPayload([w(7, false, 30)]), [7, 31]);
  assert.deepStrictEqual(widgetListToPayload([{ id: 7 }]), [7, 31]);          // font missing
  assert.deepStrictEqual(widgetListToPayload([w(7, false, 'x')]), [7, 31]);   // not a number
  assert.deepStrictEqual(widgetListToPayload([w(7, false, '5')]), [7, 5]);    // string select value
});

test('string ids (Clay select values) are accepted', () => {
  assert.deepStrictEqual(widgetListToPayload([{ id: '7', hide: false, font: '31' }]), [7, 31]);
});

test('non-array and junk input yields an empty payload', () => {
  assert.deepStrictEqual(widgetListToPayload(undefined), []);
  assert.deepStrictEqual(widgetListToPayload(null), []);
  assert.deepStrictEqual(widgetListToPayload('x'), []);
  assert.deepStrictEqual(widgetListToPayload([null, undefined, {}, { id: 'x' }]), []);
});

test('Empty (0) is a valid slot', () => {
  assert.deepStrictEqual(widgetListToPayload([w(12), w(0), w(10)]), [12, 31, 0, 31, 10, 31]);
});

test('every contract id is accepted, in order', () => {
  const ok = [0, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24,
    25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 40, 41, 42, 43, 44];   // 36 / 37 = legacy input, sent as 2 / 7
  const sent = ok.map((id) => (id === 37 ? 7 : id === 36 ? 2 : id));
  // list in two halves so the 64-byte cap does not truncate
  const half = widgetListToPayload(ok.slice(0, 20).map((id) => w(id)));
  assert.deepStrictEqual(half.filter((_, i) => i % 2 === 0), sent.slice(0, 20));
  const rest = widgetListToPayload(ok.slice(20).map((id) => w(id)));
  assert.deepStrictEqual(rest.filter((_, i) => i % 2 === 0), sent.slice(20));
});

test('accepts the dynamic ranges: plugins 144..175, crypto 200..215, currency 216..222', () => {
  const ids = [144, 175, 200, 215, 216, 222];
  assert.deepStrictEqual(widgetListToPayload(ids.map((id) => w(id))).filter((_, i) => i % 2 === 0), ids);
});

test('drops the retired Tuya ids: 23 (LEDs) and 128..143 (sensors)', () => {
  [23, 128, 135, 143].forEach((id) => {
    assert.deepStrictEqual(widgetListToPayload([w(id)]), [], 'id ' + id + ' must be dropped');
  });
});

test('drops ids outside the contract: 1 (internal), 4 (retired), 39, 45+, gaps, 176..199, 223+', () => {
  [1, 4, 39, 45, 46, 63, 64, 100, 127, 176, 187, 199, 223, 254, 255, 256, -1].forEach((id) => {
    assert.deepStrictEqual(widgetListToPayload([w(id)]), [], 'id ' + id + ' must be dropped');
  });
  assert.deepStrictEqual(widgetListToPayload([w(7), w(99), w(10)]), [7, 31, 10, 31]);
});

test('ids with bit 0x20 are real ids now (no hide flag in the id)', () => {
  assert.deepStrictEqual(widgetListToPayload([w(32), w(33), w(34), w(35)]), [32, 31, 33, 31, 34, 31, 35, 31]);
});

test('side lists are capped at 64 bytes (32 plain slots)', () => {
  const long = [];
  for (let i = 0; i < 40; i++) { long.push(w(5)); }
  assert.strictEqual(widgetListToPayload(long).length, 64);
  assert.strictEqual(widgetListToPayload(long).length, 64);
});

test('a rotating group encodes as 0xFF, count, interval, (id, flags) x count', () => {
  const g = rot(1, [w(15, false, 3), w(16, true, 31), w(3, false, 0)]);
  assert.deepStrictEqual(widgetListToPayload([w(2), g]),
    [2, 31, 255, 3, 1, 15, 3, 16, 0x20 | 31, 3, 0]);
});

test('every group member keeps its own font and hide flag', () => {
  const g = rot(0, [w(7, true, 5), w(10, false, 12)]);
  assert.deepStrictEqual(widgetListToPayload([g]), [255, 2, 0, 7, 0x20 | 5, 10, 12]);
});

test('drops invalid members (and Empty) and fixes the group count', () => {
  const g = rot(0, [w(0), w(15), w(99), w(16)]);
  assert.deepStrictEqual(widgetListToPayload([g]), [255, 2, 0, 15, 31, 16, 31]);
});

test('a group left with one valid member degrades to a plain slot', () => {
  assert.deepStrictEqual(widgetListToPayload([rot(1, [w(15, true, 4), w(99)])]), [15, 0x20 | 4]);
  assert.deepStrictEqual(widgetListToPayload([rot(1, [w(15, false, 4)])]), [15, 4]);
});

test('a group with no valid members is dropped', () => {
  assert.deepStrictEqual(widgetListToPayload([w(7), rot(1, [w(0), w(99)]), w(10)]), [7, 31, 10, 31]);
  assert.deepStrictEqual(widgetListToPayload([rot(1, [])]), []);
  assert.deepStrictEqual(widgetListToPayload([{ rotating: true }]), []);
});

test('clamps a bad interval code to 1 min (3)', () => {
  [9, -1, 'x', undefined].forEach((iv) => {
    assert.deepStrictEqual(widgetListToPayload([rot(iv, [w(15), w(16)])]), [255, 2, 3, 15, 31, 16, 31]);
  });
  // 0 (5 s) is a valid interval and must not be coerced
  assert.deepStrictEqual(widgetListToPayload([rot(0, [w(15), w(16)])]), [255, 2, 0, 15, 31, 16, 31]);
  assert.deepStrictEqual(widgetListToPayload([rot(5, [w(15), w(16)])]), [255, 2, 5, 15, 31, 16, 31]);
});

test('clamps a group to 6 members', () => {
  const eight = rot(1, [200, 201, 202, 203, 204, 205, 206, 207].map((id) => w(id)));
  assert.deepStrictEqual(widgetListToPayload([eight]),
    [255, 6, 1, 200, 31, 201, 31, 202, 31, 203, 31, 204, 31, 205, 31]);
});

test('packs whole groups only within the 64-byte cap', () => {
  // each 6-member group is 15 bytes; four fit (60), a fifth (-> 75) is dropped whole
  const mk = () => rot(1, [200, 201, 202, 203, 204, 205].map((id) => w(id)));
  const one = widgetListToPayload([mk()]);
  assert.strictEqual(one.length, 15);
  const five = widgetListToPayload([mk(), mk(), mk(), mk(), mk()]);
  assert.strictEqual(five.length, 60);
  assert.deepStrictEqual(five, one.concat(one, one, one));
});

test('stops at the first group that does not fit, even if later plain slots would', () => {
  const g = rot(1, [200, 201, 202, 203, 204, 205].map((id) => w(id)));
  const slots = [g, g, g, g, w(5), w(5)];   // 60 bytes, then plain slots (2 bytes each)
  const p = widgetListToPayload(slots);
  assert.strictEqual(p.length, 64);
  assert.deepStrictEqual(p.slice(60), [5, 31, 5, 31]);
  const over = widgetListToPayload([g, g, g, g, g, w(5)]);   // fifth group dropped -> stop
  assert.strictEqual(over.length, 60);
});

// ----------------------------------------------------------- centre column

test("centre column: the default [date, Empty] and several slots, same caps as the edges", () => {
  assert.deepStrictEqual(widgetListToPayload([w(30), w(0)]), [30, 31, 0, 31]);
  // digital time (font 7) directly followed by the ISO date (font 2), then Empty
  assert.deepStrictEqual(widgetListToPayload([w(35, false, 7), w(34, false, 2), w(0), w(0)]),
    [35, 7, 34, 2, 0, 31, 0, 31]);
  assert.deepStrictEqual(widgetListToPayload([]), []);
  const many = [];
  for (let i = 0; i < 20; i++) { many.push(w(7)); }
  assert.strictEqual(widgetListToPayload(many).length, 40);   // 16 slots would be 32; byte cap is 64
});

test('centre column: invalid slots are skipped, a rotating group is one slot', () => {
  assert.deepStrictEqual(widgetListToPayload([w(99), w(4), w(30)]), [30, 31]);
  const g = rot(2, [200, 201, 202].map((id) => w(id)));
  const p = widgetListToPayload([g, w(7)]);
  assert.deepStrictEqual(p.slice(0, 3), [255, 3, 2]);
  assert.strictEqual(p.length, 9 + 2);
});

// ----------------------------------------------------------- legacy stored values

test('legacy flat lists: plain ids get the default font', () => {
  assert.deepStrictEqual(widgetListToPayload([12, 15, 17]), [12, 31, 15, 31, 17, 31]);
});

test('legacy flat lists: the 0x20 hide flag in the id becomes the hide bit', () => {
  // 7|0x20 = 39 (hidden weather), 2|0x20 = 34 (hidden battery), 25|0x20 = 57
  assert.deepStrictEqual(widgetListToPayload([39, 34, 57]), [7, 0x20 | 31, 2, 0x20 | 31, 25, 0x20 | 31]);
});

test('legacy flat lists: rotating group markers still parse', () => {
  assert.deepStrictEqual(widgetListToPayload([2, 255, 2, 1, 15, 16, 3]),
    [2, 31, 255, 2, 1, 15, 31, 16, 31, 3, 31]);
  // a hidden member: 15|0x20 = 47
  assert.deepStrictEqual(widgetListToPayload([255, 2, 1, 47, 16]), [255, 2, 1, 15, 0x20 | 31, 16, 31]);
  // invalid member + degrade + clamp
  assert.deepStrictEqual(widgetListToPayload([255, 3, 0, 15, 99, 16]), [255, 2, 0, 15, 31, 16, 31]);
  assert.deepStrictEqual(widgetListToPayload([255, 2, 1, 15, 99]), [15, 31]);
});

test('legacy flat lists: the retired date (4) and its hidden form (36) are dropped', () => {
  assert.deepStrictEqual(widgetListToPayload([4, 36, 7]), [7, 31]);
});

test('legacy flat lists: a malformed group tail stops parsing', () => {
  assert.deepStrictEqual(widgetListToPayload([7, 255]), [7, 31]);
});

// ----------------------------------------------------------- widgetListIds

test('widgetListIds returns the plain ids, without flags or group markers', () => {
  const list = [w(7, true, 5), rot(1, [w(15, true, 3), w(16)]), w(10, false, 12)];
  assert.deepStrictEqual(widgetListIds(list), [7, 15, 16, 10]);
  assert.deepStrictEqual(widgetListIds([w(37, true)]), [7]);   // legacy 37 is sent as 7
  assert.deepStrictEqual(widgetListIds(undefined), []);
});

test('widgetListIds covers every slot and honours legacy hide flags', () => {
  assert.deepStrictEqual(widgetListIds([w(30), w(7)]), [30, 7]);
  assert.deepStrictEqual(widgetListIds([7 | 0x20, 255, 2, 3, 14, 18]), [7, 14, 18]);
});

// ----------------------------------------------------------- identifier modes

const wi = (id, ident, font) => ({ id: id, ident: ident, font: font === undefined ? 31 : font });

test('ident icon / unit / none go into bits 5-6 (none 0x20, unit 0x40)', () => {
  assert.deepStrictEqual(widgetListToPayload([wi(2, 'icon')]), [2, 31]);
  assert.deepStrictEqual(widgetListToPayload([wi(2, 'unit')]), [2, 0x40 | 31]);
  assert.deepStrictEqual(widgetListToPayload([wi(7, 'none', 5)]), [7, 0x20 | 5]);
  assert.deepStrictEqual(widgetListToPayload([wi(12, 'unit', 0)]), [12, 0x40]);
});

test('ident wins over the older hide field; hide alone still means none', () => {
  assert.deepStrictEqual(widgetListToPayload([{ id: 7, ident: 'unit', hide: true, font: 31 }]), [7, 0x40 | 31]);
  assert.deepStrictEqual(widgetListToPayload([{ id: 7, hide: true, font: 31 }]), [7, 0x20 | 31]);
  assert.deepStrictEqual(widgetListToPayload([{ id: 7, hide: false, font: 31 }]), [7, 31]);
  assert.deepStrictEqual(widgetListToPayload([{ id: 7, ident: 'bogus', font: 31 }]), [7, 31]);
});

test('ident works for rotating members; the encoder never sets both bits or bit 7', () => {
  const g = { rotating: true, interval: 3, members: [wi(2, 'unit'), wi(12, 'none')] };
  assert.deepStrictEqual(widgetListToPayload([g]), [255, 2, 3, 2, 0x40 | 31, 12, 0x20 | 31]);
  widgetListToPayload([wi(2, 'unit'), wi(7, 'none'), wi(10, 'icon')]).forEach((b, i) => {
    if (i % 2 === 1) { assert.strictEqual(b & 0x80, 0); assert.notStrictEqual(b & 0x60, 0x60); }
  });
});

test('rain max ids 40..44 encode with their identifier modes', () => {
  assert.deepStrictEqual(widgetListToPayload([wi(40, 'unit'), wi(44, 'none'), wi(42, 'icon', 5)]),
    [40, 0x40 | 31, 44, 0x20 | 31, 42, 5]);
});

test('id 39 (the retired Battery % widget) is no longer valid; 38 still is', () => {
  assert.deepStrictEqual(widgetListToPayload([wi(39, 'icon'), wi(38, 'icon')]), [38, 31]);
});

// ------------------------------------------------- weather merge (37 -> 7 + icon-only)

const iconly = (id, font) => ({ id: id, ident: 'iconly', font: font === undefined ? 31 : font });

test('weather merge: legacy 37 alone is sent as id 7 with the icon-only bit, font kept', () => {
  assert.deepStrictEqual(widgetListToPayload([w(37)]), [7, 31 | 0x80]);
  assert.deepStrictEqual(widgetListToPayload([w(37, true, 5)]), [7, 5 | 0x80]);   // hide dropped
  assert.deepStrictEqual(widgetListToPayload([{ id: 37, ident: 'unit', font: 9 }]), [7, 9 | 0x80]);
  // (a bare 37 in the legacy FLAT int encoding is still the hidden id 5: 0x20 | 5)
  assert.deepStrictEqual(widgetListToPayload([37]), [5, 31 | 0x20]);
});

test('weather merge: 37 inside a rotating group', () => {
  assert.deepStrictEqual(widgetListToPayload([rot(2, [w(37, false, 4), w(10)])]),
    [255, 2, 2, 7, 4 | 0x80, 10, 31]);
});

test('weather merge: a list with both 7 and 37 keeps both as two id-7 slots', () => {
  assert.deepStrictEqual(widgetListToPayload([w(7, true), w(37)]), [7, 31 | 0x20, 7, 31 | 0x80]);
  assert.deepStrictEqual(widgetListIds([w(7), w(37)]), [7, 7]);
});

test('battery merge: legacy 36 becomes 2 + icon-only, font kept, hide / unit dropped', () => {
  assert.deepStrictEqual(widgetListToPayload([w(36)]), [2, 31 | 0x80]);
  assert.deepStrictEqual(widgetListToPayload([w(36, true, 5)]), [2, 5 | 0x80]);
  assert.deepStrictEqual(widgetListToPayload([{ id: 36, ident: 'unit', font: 9 }]), [2, 9 | 0x80]);
  assert.deepStrictEqual(widgetListToPayload([{ id: '36', ident: 'icon', font: 16 }]), [2, 16 | 0x80]);
  // legacy FLAT int encoding is unchanged: 36 = 0x20 | 4 = the hidden retired date -> dropped
  assert.deepStrictEqual(widgetListToPayload([36]), []);
  assert.deepStrictEqual(widgetListToPayload([36, 7]), [7, 31]);
});

test('battery merge: 36 inside a rotating group; 2 and 36 together; idempotent', () => {
  assert.deepStrictEqual(widgetListToPayload([rot(2, [w(36, false, 4), w(10)])]), [255, 2, 2, 2, 4 | 0x80, 10, 31]);
  assert.deepStrictEqual(widgetListToPayload([w(2, true), w(36)]), [2, 31 | 0x20, 2, 31 | 0x80]);
  assert.deepStrictEqual(widgetListIds([w(2), w(36)]), [2, 2]);
  assert.deepStrictEqual(widgetListIds([rot(1, [w(36), w(10)])]), [2, 10]);   // auto-battery scan sees id 2
  assert.deepStrictEqual(widgetListToPayload([iconly(2, 5)]), widgetListToPayload([w(36, false, 5)]));
  assert.deepStrictEqual(widgetListToPayload([{ id: 2, ident: 'iconly', font: 5 }]), [2, 5 | 0x80]);
});

test('weather merge: the new icon-only mode round-trips; the bit is cleared on other ids', () => {
  assert.deepStrictEqual(widgetListToPayload([iconly(7, 6)]), [7, 6 | 0x80]);
  assert.deepStrictEqual(widgetListToPayload([iconly(10, 6)]), [10, 6 | 0x80]);   // steps: has an icon
  assert.deepStrictEqual(widgetListToPayload([iconly(3, 6)]), [3, 6]);            // alt clock: no icon
  assert.deepStrictEqual(widgetListToPayload([iconly(38, 6), iconly(1, 6)]), [38, 6]);   // 38 stays icon-only already (1 is internal)
  assert.deepStrictEqual(widgetListToPayload([rot(1, [iconly(7), iconly(2)])]), [255, 2, 1, 7, 31 | 0x80, 2, 31 | 0x80]);
  // migrating is idempotent: the payload of a migrated value is the payload of the legacy one
  assert.deepStrictEqual(widgetListToPayload([iconly(7, 5)]), widgetListToPayload([w(37, false, 5)]));
});
