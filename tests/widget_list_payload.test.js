// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Payload v2 encoder (docs/widget_contract.md): plain slot = id, flags; rotating group
// = 0xFF, count, interval, (id, flags) x count; flags = font (bits 0-4, 31 = default)
// | hide (bit 5).
const test = require('node:test');
const assert = require('node:assert');
const { widgetListToPayload, widgetListIds, widgetAlarmsToPayload, widgetHeadersToPayload, widgetGfxToPayload } = require('../src/pkjs/widget_list_payload');

const w = (id, hide, font) => ({ id: id, hide: !!hide, font: font === undefined ? 31 : font });
const rot = (interval, members) => ({ rotating: true, interval: interval, members: members });

test('plain slots encode as id, flags (default font 31, shown)', () => {
  assert.deepStrictEqual(widgetListToPayload([w(9), w(10)]), [9, 31, 10, 31]);
});

test('font index goes into bits 0-4, hide into bit 5', () => {
  assert.deepStrictEqual(widgetListToPayload([w(9, false, 0)]), [9, 0]);
  assert.deepStrictEqual(widgetListToPayload([w(9, false, 16)]), [9, 16]);
  assert.deepStrictEqual(widgetListToPayload([w(9, true, 5)]), [9, 0x20 | 5]);
  assert.deepStrictEqual(widgetListToPayload([w(9, true, 31)]), [9, 0x20 | 31]);
});

test('bits 6-7 of the flags are always zero', () => {
  const p = widgetListToPayload([w(9, true, 16), w(8, true, 31), w(9, false, 0)]);
  for (let i = 1; i < p.length; i += 2) { assert.strictEqual(p[i] & 0xC0, 0); }
});

test('an invalid font falls back to the default (31)', () => {
  assert.deepStrictEqual(widgetListToPayload([w(9, false, 17)]), [9, 31]);
  assert.deepStrictEqual(widgetListToPayload([w(9, false, -1)]), [9, 31]);
  assert.deepStrictEqual(widgetListToPayload([w(9, false, 30)]), [9, 31]);
  assert.deepStrictEqual(widgetListToPayload([{ id: 9 }]), [9, 31]);          // font missing
  assert.deepStrictEqual(widgetListToPayload([w(9, false, 'x')]), [9, 31]);   // not a number
  assert.deepStrictEqual(widgetListToPayload([w(9, false, '5')]), [9, 5]);    // string select value
});

test('string ids (Clay select values) are accepted', () => {
  assert.deepStrictEqual(widgetListToPayload([{ id: '9', hide: false, font: '31' }]), [9, 31]);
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
  const ok = [0, 2, 3, 5, 6, 9, 10, 11, 12, 20, 21, 24,
    25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 38, 45, 46, 47, 48, 49, 50, 51, 52, 53];   // 36 = legacy input, sent as 2
  const sent = ok.map((id) => (id === 36 ? 2 : id));
  // list in two halves so the 64-byte cap does not truncate
  const half = widgetListToPayload(ok.slice(0, 16).map((id) => w(id)));
  assert.deepStrictEqual(half.filter((_, i) => i % 2 === 0), sent.slice(0, 16));
  const rest = widgetListToPayload(ok.slice(16).map((id) => w(id)));
  assert.deepStrictEqual(rest.filter((_, i) => i % 2 === 0), sent.slice(16));
});

test('the last DATE id is 53; 54 and above (to 143) are dropped', () => {
  assert.deepStrictEqual(widgetListToPayload([w(53)]), [53, 31]);
  [54, 60, 143].forEach((id) => assert.deepStrictEqual(widgetListToPayload([w(id)]), [], 'id ' + id));
});

test('accepts the dynamic range: plugins 144..175', () => {
  const ids = [144, 150, 175];
  assert.deepStrictEqual(widgetListToPayload(ids.map((id) => w(id))).filter((_, i) => i % 2 === 0), ids);
});

test('drops the retired battery days-left (22), electricity (14, 18, 19), legacy crypto (15..17), crypto (200..215) and currency (216..222) ids', () => {
  [14, 15, 16, 17, 18, 19, 22, 200, 201, 215, 216, 222].forEach((id) => {
    assert.deepStrictEqual(widgetListToPayload([w(id)]), [], 'id ' + id + ' must be dropped');
    assert.deepStrictEqual(widgetListToPayload([w(id), w(10)]), [10, 31]);
  });
  assert.deepStrictEqual(widgetListToPayload([14, 18, 19, 10]), [10, 31]);   // legacy flat forms too
});

test('drops the retired Tuya ids: 23 (LEDs) and 128..143 (sensors)', () => {
  [23, 128, 135, 143].forEach((id) => {
    assert.deepStrictEqual(widgetListToPayload([w(id)]), [], 'id ' + id + ' must be dropped');
  });
});

test('drops ids outside the contract: 1 (internal), 4 (retired), 39..44 (retired), 54+, gaps, 176..199, 223+', () => {
  [1, 4, 39, 40, 41, 44, 54, 63, 64, 100, 127, 176, 187, 199, 223, 254, 255, 256, -1].forEach((id) => {
    assert.deepStrictEqual(widgetListToPayload([w(id)]), [], 'id ' + id + ' must be dropped');
  });
  assert.deepStrictEqual(widgetListToPayload([w(9), w(99), w(10)]), [9, 31, 10, 31]);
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
  const g = rot(1, [w(26, false, 3), w(27, true, 31), w(3, false, 0)]);
  assert.deepStrictEqual(widgetListToPayload([w(2), g]),
    [2, 31, 255, 3, 1, 26, 3, 27, 0x20 | 31, 3, 0]);
});

test('every group member keeps its own font and hide flag', () => {
  const g = rot(0, [w(9, true, 5), w(10, false, 12)]);
  assert.deepStrictEqual(widgetListToPayload([g]), [255, 2, 0, 9, 0x20 | 5, 10, 12]);
});

test('drops invalid members (and Empty) and fixes the group count', () => {
  const g = rot(0, [w(0), w(26), w(99), w(27)]);
  assert.deepStrictEqual(widgetListToPayload([g]), [255, 2, 0, 26, 31, 27, 31]);
});

test('a group left with one valid member degrades to a plain slot', () => {
  assert.deepStrictEqual(widgetListToPayload([rot(1, [w(26, true, 4), w(99)])]), [26, 0x20 | 4]);
  assert.deepStrictEqual(widgetListToPayload([rot(1, [w(26, false, 4)])]), [26, 4]);
});

test('a group with no valid members is dropped', () => {
  assert.deepStrictEqual(widgetListToPayload([w(9), rot(1, [w(0), w(99)]), w(10)]), [9, 31, 10, 31]);
  assert.deepStrictEqual(widgetListToPayload([rot(1, [])]), []);
  assert.deepStrictEqual(widgetListToPayload([{ rotating: true }]), []);
});

test('clamps a bad interval code to 1 min (3)', () => {
  [9, -1, 'x', undefined].forEach((iv) => {
    assert.deepStrictEqual(widgetListToPayload([rot(iv, [w(26), w(27)])]), [255, 2, 3, 26, 31, 27, 31]);
  });
  // 0 (5 s) is a valid interval and must not be coerced
  assert.deepStrictEqual(widgetListToPayload([rot(0, [w(26), w(27)])]), [255, 2, 0, 26, 31, 27, 31]);
  assert.deepStrictEqual(widgetListToPayload([rot(5, [w(26), w(27)])]), [255, 2, 5, 26, 31, 27, 31]);
});

test('clamps a group to 6 members', () => {
  const eight = rot(1, [144, 145, 146, 147, 148, 149, 150, 151].map((id) => w(id)));
  assert.deepStrictEqual(widgetListToPayload([eight]),
    [255, 6, 1, 144, 31, 145, 31, 146, 31, 147, 31, 148, 31, 149, 31]);
});

test('packs whole groups only within the 64-byte cap', () => {
  // each 6-member group is 15 bytes; four fit (60), a fifth (-> 75) is dropped whole
  const mk = () => rot(1, [144, 145, 146, 147, 148, 149].map((id) => w(id)));
  const one = widgetListToPayload([mk()]);
  assert.strictEqual(one.length, 15);
  const five = widgetListToPayload([mk(), mk(), mk(), mk(), mk()]);
  assert.strictEqual(five.length, 60);
  assert.deepStrictEqual(five, one.concat(one, one, one));
});

test('stops at the first group that does not fit, even if later plain slots would', () => {
  const g = rot(1, [144, 145, 146, 147, 148, 149].map((id) => w(id)));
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
  // digital time (font 9) directly followed by the ISO date (font 2), then Empty
  assert.deepStrictEqual(widgetListToPayload([w(35, false, 9), w(34, false, 2), w(0), w(0)]),
    [35, 9, 34, 2, 0, 31, 0, 31]);
  assert.deepStrictEqual(widgetListToPayload([]), []);
  const many = [];
  for (let i = 0; i < 20; i++) { many.push(w(9)); }
  assert.strictEqual(widgetListToPayload(many).length, 40);   // 16 slots would be 32; byte cap is 64
});

test('centre column: invalid slots are skipped, a rotating group is one slot', () => {
  assert.deepStrictEqual(widgetListToPayload([w(99), w(4), w(30)]), [30, 31]);
  const g = rot(2, [144, 145, 146].map((id) => w(id)));
  const p = widgetListToPayload([g, w(9)]);
  assert.deepStrictEqual(p.slice(0, 3), [255, 3, 2]);
  assert.strictEqual(p.length, 9 + 2);
});

// ----------------------------------------------------------- legacy stored values

test('legacy flat lists: plain ids get the default font', () => {
  assert.deepStrictEqual(widgetListToPayload([12, 26, 28]), [12, 31, 26, 31, 28, 31]);
});

test('legacy flat lists: the 0x20 hide flag in the id becomes the hide bit', () => {
  // 9|0x20 = 41 (hidden sleep), 2|0x20 = 34 (hidden battery), 25|0x20 = 57
  assert.deepStrictEqual(widgetListToPayload([41, 34, 57]), [9, 0x20 | 31, 2, 0x20 | 31, 25, 0x20 | 31]);
});

test('legacy flat lists: rotating group markers still parse', () => {
  assert.deepStrictEqual(widgetListToPayload([2, 255, 2, 1, 26, 27, 3]),
    [2, 31, 255, 2, 1, 26, 31, 27, 31, 3, 31]);
  // a hidden member: 26|0x20 = 58 is out of the legacy window (<= 0x39), use 25|0x20 = 57
  assert.deepStrictEqual(widgetListToPayload([255, 2, 1, 57, 20]), [255, 2, 1, 25, 0x20 | 31, 20, 31]);
  // invalid member + degrade + clamp
  assert.deepStrictEqual(widgetListToPayload([255, 3, 0, 26, 99, 27]), [255, 2, 0, 26, 31, 27, 31]);
  assert.deepStrictEqual(widgetListToPayload([255, 2, 1, 26, 99]), [26, 31]);
});

test('legacy flat lists: the retired date (4) and its hidden form (36) are dropped', () => {
  assert.deepStrictEqual(widgetListToPayload([4, 36, 9]), [9, 31]);
});

test('legacy flat lists: a malformed group tail stops parsing', () => {
  assert.deepStrictEqual(widgetListToPayload([9, 255]), [9, 31]);
});

// ----------------------------------------------------------- widgetListIds

test('widgetListIds returns the plain ids, without flags or group markers', () => {
  const list = [w(9, true, 5), rot(1, [w(26, true, 3), w(27)]), w(10, false, 12)];
  assert.deepStrictEqual(widgetListIds(list), [9, 26, 27, 10]);
  assert.deepStrictEqual(widgetListIds(undefined), []);
});

test('widgetListIds covers every slot and honours legacy hide flags', () => {
  assert.deepStrictEqual(widgetListIds([w(30), w(9)]), [30, 9]);
  assert.deepStrictEqual(widgetListIds([9 | 0x20, 255, 2, 3, 20, 21]), [9, 20, 21]);
});

// ----------------------------------------------------------- identifier modes

const wi = (id, ident, font) => ({ id: id, ident: ident, font: font === undefined ? 31 : font });

test('ident icon / unit / none go into bits 5-6 (none 0x20, unit 0x40)', () => {
  assert.deepStrictEqual(widgetListToPayload([wi(2, 'icon')]), [2, 31]);
  assert.deepStrictEqual(widgetListToPayload([wi(2, 'unit')]), [2, 0x40 | 31]);
  assert.deepStrictEqual(widgetListToPayload([wi(9, 'none', 5)]), [9, 0x20 | 5]);
  assert.deepStrictEqual(widgetListToPayload([wi(12, 'unit', 0)]), [12, 0x40]);
});

test('ident wins over the older hide field; hide alone still means none', () => {
  assert.deepStrictEqual(widgetListToPayload([{ id: 9, ident: 'unit', hide: true, font: 31 }]), [9, 0x40 | 31]);
  assert.deepStrictEqual(widgetListToPayload([{ id: 9, hide: true, font: 31 }]), [9, 0x20 | 31]);
  assert.deepStrictEqual(widgetListToPayload([{ id: 9, hide: false, font: 31 }]), [9, 31]);
  assert.deepStrictEqual(widgetListToPayload([{ id: 9, ident: 'bogus', font: 31 }]), [9, 31]);
});

test('ident works for rotating members; the encoder never sets both bits or bit 7', () => {
  const g = { rotating: true, interval: 3, members: [wi(2, 'unit'), wi(12, 'none')] };
  assert.deepStrictEqual(widgetListToPayload([g]), [255, 2, 3, 2, 0x40 | 31, 12, 0x20 | 31]);
  widgetListToPayload([wi(2, 'unit'), wi(9, 'none'), wi(10, 'icon')]).forEach((b, i) => {
    if (i % 2 === 1) { assert.strictEqual(b & 0x80, 0); assert.notStrictEqual(b & 0x60, 0x60); }
  });
});

test('id 39 (the retired Battery % widget) is no longer valid; 38 still is', () => {
  assert.deepStrictEqual(widgetListToPayload([wi(39, 'icon'), wi(38, 'icon')]), [38, 31]);
});

// ------------------------------------------------- battery merge (36 -> 2 + icon-only)

const iconly = (id, font) => ({ id: id, ident: 'iconly', font: font === undefined ? 31 : font });

test('battery merge: legacy 36 becomes 2 + icon-only, font kept, hide / unit dropped', () => {
  assert.deepStrictEqual(widgetListToPayload([w(36)]), [2, 31 | 0x80]);
  assert.deepStrictEqual(widgetListToPayload([w(36, true, 5)]), [2, 5 | 0x80]);
  assert.deepStrictEqual(widgetListToPayload([{ id: 36, ident: 'unit', font: 9 }]), [2, 9 | 0x80]);
  assert.deepStrictEqual(widgetListToPayload([{ id: '36', ident: 'icon', font: 16 }]), [2, 16 | 0x80]);
  // legacy FLAT int encoding is unchanged: 36 = 0x20 | 4 = the hidden retired date -> dropped
  assert.deepStrictEqual(widgetListToPayload([36]), []);
  assert.deepStrictEqual(widgetListToPayload([36, 10]), [10, 31]);
});

test('battery merge: 36 inside a rotating group; 2 and 36 together; idempotent', () => {
  assert.deepStrictEqual(widgetListToPayload([rot(2, [w(36, false, 4), w(10)])]), [255, 2, 2, 2, 4 | 0x80, 10, 31]);
  assert.deepStrictEqual(widgetListToPayload([w(2, true), w(36)]), [2, 31 | 0x20, 2, 31 | 0x80]);
  assert.deepStrictEqual(widgetListIds([w(2), w(36)]), [2, 2]);
  assert.deepStrictEqual(widgetListIds([rot(1, [w(36), w(10)])]), [2, 10]);   // auto-battery scan sees id 2
  assert.deepStrictEqual(widgetListToPayload([iconly(2, 5)]), widgetListToPayload([w(36, false, 5)]));
  assert.deepStrictEqual(widgetListToPayload([{ id: 2, ident: 'iconly', font: 5 }]), [2, 5 | 0x80]);
});


test('icon-only mode: kept on the ids with an icon beside a value, cleared on the others', () => {
  assert.deepStrictEqual(widgetListToPayload([iconly(10, 6)]), [10, 6 | 0x80]);   // steps: has an icon
  assert.deepStrictEqual(widgetListToPayload([iconly(9, 6)]), [9, 6 | 0x80]);     // sleep: has an icon
  assert.deepStrictEqual(widgetListToPayload([iconly(3, 6)]), [3, 6]);            // alt clock: no icon
  assert.deepStrictEqual(widgetListToPayload([iconly(38, 6), iconly(1, 6)]), [38, 6 | 0x80]);   // 38 (boolean + rune) has an icon beside its value; 1 is internal
  assert.deepStrictEqual(widgetListToPayload([rot(1, [iconly(9), iconly(2)])]), [255, 2, 1, 9, 31 | 0x80, 2, 31 | 0x80]);
});

test('icon-only mode is kept on plugin ids 144..175 (a value + icon slot), alone and in a group', () => {
  assert.deepStrictEqual(widgetListToPayload([iconly(144, 6), iconly(175)]), [144, 6 | 0x80, 175, 31 | 0x80]);
  assert.deepStrictEqual(widgetListToPayload([rot(1, [iconly(150), iconly(9)])]), [255, 2, 1, 150, 31 | 0x80, 9, 31 | 0x80]);
  assert.deepStrictEqual(widgetListToPayload([{ id: 144, ident: 'unit', font: 31 }]), [144, 0x40 | 31]);   // the other modes are unchanged
});

test('the built-in weather ids 7, 8, 13, 37 and the rain ids 40..44 are retired: dropped from every list', () => {
  [7, 8, 13, 37, 40, 41, 42, 43, 44].forEach((id) => {
    assert.deepStrictEqual(widgetListToPayload([w(id)]), [], 'id ' + id + ' must be dropped');
    assert.deepStrictEqual(widgetListToPayload([wi(id, 'iconly')]), [], 'iconly id ' + id + ' must be dropped');
    assert.deepStrictEqual(widgetListToPayload([w(id), w(10)]), [10, 31]);
    assert.deepStrictEqual(widgetListToPayload([rot(1, [w(id), w(10), w(12)])]), [255, 2, 1, 10, 31, 12, 31]);
    assert.deepStrictEqual(widgetListIds([w(id), w(10)]), [10]);
  });
  // ...and so are the legacy flat forms (hidden 7, 8, 13 = 39, 40, 45)
  assert.deepStrictEqual(widgetListToPayload([7, 8, 13, 10]), [10, 31]);
  assert.deepStrictEqual(widgetListToPayload([39, 40, 45, 10]), [10, 31]);   // flat numbers 33..57 are the ancient hidden-id encoding: 45 = hidden 13 there
  assert.deepStrictEqual(widgetListToPayload([w(45)]), [45, 31], 'an object entry 45 is the DATE wkday d widget');
});

// --- group types: the group byte = interval | type << 3 | delimiter << 5 ---
const grp = (group, interval, delim, members) => ({ group, interval, delim, members });
const AL = (value) => ({ op: 'lt', value, vibe: true });

test('group types encode in bits 3-4 of the group byte, the delimiter in bits 5-7', () => {
  const m = [w(26), w(27)];
  const byteOf = (g) => widgetListToPayload([g])[2];
  assert.strictEqual(byteOf(grp('rotate', 2, 0, m)), 2);
  assert.strictEqual(byteOf(grp('vstack', 0, 0, m)), 1 << 3);
  assert.strictEqual(byteOf(grp('hstack', 1, 5, m)), 1 | (2 << 3) | (5 << 5));
  assert.strictEqual(byteOf(grp('first', 5, 7, m)), 5 | (3 << 3) | (7 << 5));
  assert.strictEqual(byteOf(grp('first', 9, 9, m)), 3 | (3 << 3), 'bad interval -> 3, bad delimiter -> 0');
  assert.strictEqual(byteOf(grp('bogus', 1, 0, m)), 1, 'an unknown type is rotate');
});

test('the old { rotating: true } model is a rotate group with the same bytes as before', () => {
  const m = [w(26, false, 3), w(27)];
  assert.deepStrictEqual(widgetListToPayload([rot(4, m)]), [255, 2, 4, 26, 3, 27, 31]);
  assert.deepStrictEqual(widgetListToPayload([grp('rotate', 4, 0, m)]), widgetListToPayload([rot(4, m)]));
  assert.strictEqual(widgetListToPayload([{ rotating: true, group: 'hstack', interval: 3, members: m }])[2], 3 | (2 << 3));
});

test('a one-member stack degrades to a plain slot; group types do not change member parsing', () => {
  assert.deepStrictEqual(widgetListToPayload([grp('vstack', 3, 0, [w(26), w(0)])]), [26, 31]);
  assert.deepStrictEqual(widgetListIds([grp('hstack', 3, 2, [w(26), w(27)])]), [26, 27]);
});

test('64-byte cap with typed groups: whole groups only', () => {
  const six = ['rotate', 'vstack', 'hstack', 'first', 'rotate'].map((t, i) => grp(t, 3, i, [w(26), w(27), w(28), w(29), w(30), w(31)]));
  const p = widgetListToPayload(six);
  assert.strictEqual(p.length, 60);
  assert.strictEqual(p[15 * 3 + 2] >> 3 & 3, 3);
});

// --- per-member alarms and headers: byte 1 = slot | member << 4 ---
test('alarm records of group members carry the member in the high nibble of byte 1', () => {
  const g = grp('first', 3, 0, [w(2, 31, 0), w(10), w(12)]);
  g.members[0].alarm = AL(20); g.members[2].alarm = AL(40);
  const lists = [[], [w(10), g, { id: 2, ident: 'icon', font: 31, alarm: AL(5) }], []];
  const b = widgetAlarmsToPayload(lists);
  assert.strictEqual(b.length, 30);
  assert.deepStrictEqual([b[0], b[1]], [1, 1], 'group slot 1, member 0');
  assert.deepStrictEqual([b[10], b[11]], [1, 1 | (2 << 4)], 'member 2');
  assert.deepStrictEqual([b[20], b[21]], [1, 2], 'plain row after the group: slot 2, member 0');
});

test('a plain row keeps its old alarm bytes (high nibble 0); a record past slot 15 is not sent', () => {
  const a = { id: 2, ident: 'icon', font: 31, alarm: AL(5) };
  assert.deepStrictEqual(widgetAlarmsToPayload([[w(10), a], [], []]).slice(0, 2), [0, 1]);
  const many = []; for (let i = 0; i < 17; i++) { many.push(i === 16 ? a : w(10)); }
  assert.deepStrictEqual(widgetAlarmsToPayload([many, [], []]), []);
});

test('header records of group members carry the member in the high nibble of byte 1', () => {
  const h = (text) => ({ text, font: 5 });
  const g = grp('vstack', 3, 0, [w(10), w(12), w(2)]);
  g.members[0].header = h('A'); g.members[1].header = h('B'); g.members[2].header = h('C');
  const b = widgetHeadersToPayload([[], [w(10), g], []]);
  assert.deepStrictEqual(b, [1, 1, 5, 1, 65, 1, 1 | (1 << 4), 5, 1, 66, 1, 1 | (2 << 4), 5, 1, 67]);
  assert.deepStrictEqual(widgetHeadersToPayload([[], [{ ...w(10), header: h('X') }], []]), [1, 0, 5, 1, 88], 'plain row: old bytes');
});

test('a fused hstack row (one plugin slot) is a plain slot in the payload, not a group', () => {
  const { fuseHstacks } = require('../src/pkjs/plugin_slots_alloc');
  const row = (property) => ({ id: 'p', sel: { plugin: 'W', category: 'weather', item: 'location', property, shape: 'n' }, ident: 'icon', font: 5 });
  const fused = fuseHstacks([[{ group: 'hstack', delim: 0, members: [row('low'), row('high')] }]])[0];
  assert.strictEqual(fused.length, 1);
  assert.strictEqual(fused[0].group, undefined);
  assert.strictEqual(fused[0].ident, 'icon');   // not every member in unit mode: no units in the text
  assert.strictEqual(fused[0].sel.units, undefined);
});

// --- WidgetGfx: the bar / graph per row (docs/widget_contract.md; src/c/gfx_list.c) ---
const le32 = (v) => { const u = v >>> 0; return [u & 255, (u >>> 8) & 255, (u >>> 16) & 255, (u >>> 24) & 255]; };
const rec = (list, sm, kind, flags, wd, mn, mx, len) => [list, sm, kind, flags, wd, len || 0].concat(le32(mn), le32(mx));

test('gfx records: 14 bytes, byte 1 = slot | member << 4, min / max in milli-units (LE), the widget default range when none is stored', () => {
  const g = grp('vstack', 3, 0, [w(10), w(2), w(12)]);
  g.members[1].gfx = { kind: 'bar', battery: true, len: 40, t: 18 };
  g.members[2].gfx = { kind: 'bar', horiz: true, min: -1.5, max: 200.25 };
  const lists = [[], [{ ...w(10), gfx: { kind: 'bar' } }, g], []];
  assert.deepStrictEqual(widgetGfxToPayload(lists), [].concat(
    rec(1, 0, 1, 0, 0, 0, 10000000),
    rec(1, 1 | (1 << 4), 1, 2, 18, 0, 100000, 40),   // thickness 18, length 40
    rec(1, 1 | (2 << 4), 1, 1, 0, -1500, 200250)));
});

test('gfx: default ranges by widget (battery 0-100, HR 40-180, sleep 0-8 h, distance 0-10, plugin 0-100)', () => {
  const rng = (id) => widgetGfxToPayload([[{ ...w(id), gfx: { kind: 'bar' } }], [], []]).slice(6);
  assert.deepStrictEqual(rng(2), le32(0).concat(le32(100000)));
  assert.deepStrictEqual(rng(12), le32(40000).concat(le32(180000)));
  assert.deepStrictEqual(rng(9), le32(0).concat(le32(8000)));
  assert.deepStrictEqual(rng(21), le32(0).concat(le32(10000)));
  assert.deepStrictEqual(rng(144), le32(0).concat(le32(100000)));
});

test('gfx: a graph is for plugin rows only (kind 2, range 0 / 0 unless stored); width is clamped (graph 16..120); the length and thickness of a bar are clamped (4..186, 2..60)', () => {
  assert.deepStrictEqual(widgetGfxToPayload([[{ ...w(144), gfx: { kind: 'graph', w: 500 } }], [], []]), rec(0, 0, 2, 28, 120, 0, 0));
  assert.deepStrictEqual(widgetGfxToPayload([[{ ...w(144), gfx: { kind: 'graph', w: 3 } }], [], []]), rec(0, 0, 2, 28, 16, 0, 0));
  assert.deepStrictEqual(widgetGfxToPayload([[{ ...w(2), gfx: { kind: 'graph' } }], [], []]), [], 'a native row has no series');
  const bar = (g) => widgetGfxToPayload([[{ ...w(2), gfx: Object.assign({ kind: 'bar' }, g) }], [], []]).slice(4, 6);
  assert.deepStrictEqual(bar({ t: 1, len: 1 }), [2, 4], 'the smallest: thickness 2, length 4');
  assert.deepStrictEqual(bar({ t: 999, len: 999 }), [60, 186], 'the largest: thickness 60, length 186');
  assert.deepStrictEqual(bar({}), [0, 0], 'none stored: the watch uses the default of the orientation');
  assert.deepStrictEqual(bar({ w: 20, tf: 5 }), [0, 0], 'the font-sized form of the older versions is converted at start (size_migrate.ts), not here');
});

test('gfx: not on Bluetooth / Empty / date rows, junk is dropped, at most 16 records, and no gfx = no bytes (stored rows unchanged)', () => {
  const g = { kind: 'bar' };
  assert.deepStrictEqual(widgetGfxToPayload([[{ ...w(38), gfx: g }, { ...w(0), gfx: g }, { ...w(45), gfx: g }, { ...w(2), gfx: { kind: 'pie' } }, { ...w(2), gfx: 5 }], [], []]), []);
  assert.deepStrictEqual(widgetGfxToPayload([[w(2), w(10)], [], []]), []);
  assert.deepStrictEqual(widgetGfxToPayload([]), []);
  const many = []; for (let i = 0; i < 15; i++) { many.push({ ...w(2), gfx: g }); }
  assert.strictEqual(widgetGfxToPayload([many, many, many]).length, 16 * 14);
  // the list payload, alarms and headers do not change when a row carries a gfx
  const plain = [w(2), w(10)];
  assert.deepStrictEqual(widgetListToPayload([{ ...w(2), gfx: g }, w(10)]), widgetListToPayload(plain));
  assert.deepStrictEqual(widgetAlarmsToPayload([[{ ...w(2), gfx: g }], [], []]), []);
});

test('gfx: an icon alone of another Height than 25 is a kind 3 record (the height in the width byte), also for a Side by side member; the default and rows that show no icon alone send none', () => {
  const ic = (extra) => Object.assign({ id: 2, ident: 'iconly', font: 31 }, extra);
  assert.deepStrictEqual(widgetGfxToPayload([[ic({ ih: 33 })], [], []]), rec(0, 0, 3, 0, 33, 0, 0));
  assert.deepStrictEqual(widgetGfxToPayload([[ic({ ih: 12 })], [ic({ id: 10, ih: 46 })], [ic({ ih: 99 })]]), [].concat(rec(0, 0, 3, 0, 12, 0, 0), rec(1, 0, 3, 0, 46, 0, 0), rec(2, 0, 3, 0, 46, 0, 0)));
  assert.deepStrictEqual(widgetGfxToPayload([[ic({ ih: 25 }), ic({ ih: 33, ident: 'icon' }), ic({ id: 34, ih: 33 }), ic({ id: 38, ih: 20 })], [], []]), rec(0, 3, 3, 0, 20, 0, 0), 'the default, a value, a date: none; Bluetooth has an Icon only');
  const hs = widgetGfxToPayload([[{ group: 'hstack', members: [ic({ ih: 30 }), w(10)] }], [], []]);
  assert.deepStrictEqual(hs, rec(0, 0, 3, 0, 30, 0, 0), 'a Side by side member shows its number, but an icon alone has its Height');
  const vs = widgetGfxToPayload([[{ group: 'vstack', members: [w(10), ic({ ih: 30 })] }], [], []]);
  assert.deepStrictEqual(vs, rec(0, 0 | (1 << 4), 3, 0, 30, 0, 0));
  // the list payload does not change with it
  assert.deepStrictEqual(widgetListToPayload([ic({ ih: 33 })]), widgetListToPayload([ic()]));
});
