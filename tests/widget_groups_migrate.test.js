// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The migration of "Replaces above" alarms to "first" groups and of second readings (property2) to hstack groups
// (widget_groups_migrate.ts): shapes, idempotence, the group / list caps and the re-keying of alarms and headers.
const { test } = require('node:test');
const assert = require('node:assert');
const { migrateWidgetGroups } = require('../src/pkjs/widget_groups_migrate');
const { widgetListToPayload, widgetAlarmsToPayload, widgetHeaderRecords } = require('../src/pkjs/widget_list_payload');
const { allocatePluginSlots } = require('../src/pkjs/plugin_slots_alloc');
const { defaultWidgetLists } = require('../src/pkjs/plugin_defaults');

const row = (id, font, extra) => Object.assign({ id, ident: 'icon', font: font === undefined ? 31 : font }, extra || {});
const rep = (id, font, alarm, extra) => row(id, font, Object.assign({ alarm: Object.assign({ op: 'eq', value: 0, place: 'replace', show: true }, alarm || {}) }, extra || {}));
const run = (list) => { const s = { WidgetList: list }; const ch = migrateWidgetGroups(s); return { s, ch, list: s.WidgetList }; };
const clone = (o) => JSON.parse(JSON.stringify(o));

test('a replacer and its target become a "first" group, 1 min; the replacer takes the target font and loses the placement', () => {
  const { ch, list } = run([row(10, 5), row(2, 7), rep(38, 12, { highlight: true })]);
  assert.strictEqual(ch, true);
  assert.strictEqual(list.length, 2);
  const g = list[1];
  assert.strictEqual(g.group, 'first');
  assert.strictEqual(g.rotating, undefined, 'no legacy marker');
  assert.strictEqual(g.interval, 3);
  assert.deepStrictEqual(g.members.map((m) => m.id), [2, 38]);
  assert.strictEqual(g.members[1].font, 7, 'the target font');
  assert.deepStrictEqual(g.members[1].alarm, { op: 'eq', value: 0, show: true, highlight: true }, 'no placement; the alarm stays');
  assert.deepStrictEqual(widgetListToPayload(list), [10, 5, 255, 2, 3 | (3 << 3), 2, 7, 38, 7]);
});

test('the target keeps its own placement and alarm; the replacer\'s header goes with it', () => {
  const t = row(2, 31, { alarm: { op: 'le', value: 10, place: 'blank', border: true }, header: { parts: ['cat'], font: 0 } });
  const r = rep(38, 31, {}, { header: { text: 'BT', font: 0 } });
  const { list } = run([t, r]);
  assert.deepStrictEqual(list[0].members[0].alarm, { op: 'le', value: 10, place: 'blank', border: true });
  assert.deepStrictEqual(list[0].members[1].header, { text: 'BT', font: 0 });
  assert.deepStrictEqual(list[0].members[0].header, { parts: ['cat'], font: 0 });
});

test('a column with two replacers of one target: one group of three; a later target has its own', () => {
  const { list } = run([row(10), rep(38), rep(9, 31, { value: 1 }), row(2), rep(12)]);
  assert.deepStrictEqual(list.map((e) => (e.members ? e.members.map((m) => m.id) : e.id)), [[10, 38, 9], [2, 12]]);
  assert.ok(list.every((e) => e.group === 'first'));
});

test('a replacer with no target (first in the column) becomes Hidden; so does one whose target is a group', () => {
  const grp = { rotating: true, interval: 3, members: [row(10), row(9)] };
  const { list } = run([rep(38, 31, { highlight: true }), grp, rep(12)]);
  assert.strictEqual(list.length, 3);
  assert.strictEqual(list[0].alarm.place, 'hidden');
  assert.strictEqual(list[0].alarm.highlight, true);
  assert.strictEqual(list[1], grp);
  assert.strictEqual(list[2].alarm.place, 'hidden');
});

test('a replacer between replacers has the nearest NON-replacer above as its target, whatever its placement (Hidden counts)', () => {
  const hiddenT = row(2, 31, { alarm: { op: 'le', value: 5, place: 'hidden', show: true } });
  const { list } = run([row(10), hiddenT, rep(38), rep(9)]);
  assert.deepStrictEqual(list.map((e) => (e.members ? e.members.map((m) => m.id) : e.id)), [10, [2, 38, 9]]);
  assert.strictEqual(list[1].members[0].alarm.place, 'hidden');
});

test('an Empty target: the first replacer takes its slot Blank until the alarm, in the Empty row\'s font', () => {
  const one = run([row(10), row(0, 12), rep(38, 31)]).list;
  assert.strictEqual(one.length, 2);
  assert.strictEqual(one[1].id, 38);
  assert.strictEqual(one[1].font, 12);
  assert.strictEqual(one[1].alarm.place, 'blank');
  const two = run([row(0, 12), row(0, 12), rep(38, 31), rep(9, 31)]).list;
  assert.deepStrictEqual(two.map((e) => (e.members ? e.members.map((m) => m.id) : e.id)), [0, [38, 9]]);
  assert.strictEqual(two[1].members[0].alarm.place, 'blank');
  assert.strictEqual(two[1].members[1].alarm.place, undefined);
});

test('a group holds at most 6 members: the 6th and later replacers of one target stay Hidden in their own slots', () => {
  const reps = [];
  for (let i = 0; i < 7; i++) { reps.push(rep(10 + i)); }
  const { list } = run([row(2)].concat(reps));
  assert.strictEqual(list[0].members.length, 6);
  assert.deepStrictEqual(list[0].members.map((m) => m.id), [2, 10, 11, 12, 13, 14]);
  assert.deepStrictEqual(list.slice(1).map((e) => [e.id, e.alarm.place]), [[15, 'hidden'], [16, 'hidden']]);
});

test('the 64-byte cap: groups that would not fit fall back to Hidden, last group first', () => {
  const bytes = (l) => widgetListToPayload(l).length;
  // three existing rotating groups of 6 (3 x 15 = 45 bytes) and four target + replacer pairs (4 x 4 = 16): 61 bytes.
  // Every pair becomes a 2-member group (7 bytes, +3 each): 73 bytes, over the cap
  const big = () => ({ rotating: true, interval: 3, members: [row(10), row(9), row(12), row(20), row(21), row(24)] });
  const list = [big(), big(), big()];
  [2, 3, 5, 6].forEach((t) => { list.push(row(t)); list.push(rep(38)); });
  assert.strictEqual(bytes(list.map((e) => (e.alarm && e.alarm.place === 'replace' ? Object.assign({}, e, { alarm: {} }) : e))), 61);
  const out = run(clone(list)).list;
  assert.ok(bytes(out) <= 64, 'fits: ' + bytes(out));
  const groups = out.filter((e) => e.group === 'first');
  assert.strictEqual(groups.length, 1, 'the first pair keeps its group; the last three give theirs up');
  assert.deepStrictEqual(groups[0].members.map((m) => m.id), [2, 38]);
  const hidden = out.filter((e) => e.alarm && e.alarm.place === 'hidden');
  assert.strictEqual(hidden.length, 3, 'their replacers stay in their own slots, Hidden');
  assert.ok(hidden.every((e) => e.alarm.show === true));
  assert.deepStrictEqual(out.filter((e) => e.id === 3 || e.id === 5 || e.id === 6).length, 3, 'the targets are plain slots again');
});

test('idempotent: a second run changes nothing', () => {
  const s = { WidgetList: [row(10), rep(38), rep(9)], WidgetListRight: [row(2), rep(12)], WidgetListCenter: [] };
  assert.strictEqual(migrateWidgetGroups(s), true);
  const once = clone(s);
  assert.strictEqual(migrateWidgetGroups(s), false);
  assert.deepStrictEqual(s, once);
  // so is a list whose replacers became Hidden
  const t = { WidgetList: [rep(38)] };
  assert.strictEqual(migrateWidgetGroups(t), true);
  const onceT = clone(t);
  assert.strictEqual(migrateWidgetGroups(t), false);
  assert.deepStrictEqual(t, onceT);
});

test('columns are independent; a list of an older flat int encoding and missing lists are left alone', () => {
  const s = { WidgetList: [row(10), rep(38)], WidgetListRight: [255, 2, 3, 10, 9], WidgetListCenter: undefined };
  migrateWidgetGroups(s);
  assert.strictEqual(s.WidgetList.length, 1);
  assert.deepStrictEqual(s.WidgetListRight, [255, 2, 3, 10, 9]);
  assert.strictEqual(migrateWidgetGroups({}), false);
  assert.strictEqual(migrateWidgetGroups(null), false);
});

test('the old default Bluetooth row migrates to the new default group, byte for byte', () => {
  const d = defaultWidgetLists();
  const oldLeft = clone(d.left.slice(0, 7)).concat([clone(d.left[7].members[0]), { id: 38, ident: 'icon', font: 31, alarm: { op: 'eq', value: 0, place: 'replace', show: true, highlight: true } }]);
  const { list } = run(oldLeft);
  assert.deepStrictEqual(list, d.left);
});

test('alarms and headers are re-keyed to (slot, member): payload records of the migrated column', () => {
  const t = { id: 144, ident: 'none', font: 31, header: { text: 'Event', font: 0 } };
  const r = rep(38, 31, { highlight: true }, { header: { text: 'BT', font: 0 } });
  const before = [row(10), row(2), t, r];
  // the old lists: 4 slots, the replacer's alarm at slot 3
  const oldAlarm = widgetAlarmsToPayload([[], before, []]);
  assert.strictEqual(oldAlarm[1], 3);
  const { list } = run(clone(before));
  assert.strictEqual(list.length, 3);
  const al = widgetAlarmsToPayload([[], list, []]);
  assert.deepStrictEqual(al.slice(0, 3), [1, 2 | (1 << 4), (2 << 5) | 8], 'left list, slot 2 member 1, no placement bits');
  const hs = widgetHeaderRecords([[], list, []]).map((h) => [h.list, h.slot, h.member || 0, h.text]);
  assert.deepStrictEqual(hs, [[1, 2, 0, 'Event'], [1, 2, 1, 'BT']]);
});

// ---------------------------------------------------------------- Value #2 (property2)

const sel = (extra) => Object.assign({ plugin: 'W', category: 'weather', item: 'location', property: 'low', shape: 'n', label: 'WEATHER Low/High' }, extra || {});
const prow = (s, extra) => Object.assign({ id: 'p', sel: s, ident: 'unit', font: 7 }, extra || {});

test('property2 -> an hstack of two members, "/" delimiter; header, identifier, font and alarm on member 0', () => {
  const alarm = { op: 'lt', value: 3, highlight: true };
  const header = { parts: ['cat'], font: 2 };
  const { list } = run([prow(sel({ property2: 'high', shape2: 't' }), { alarm, header })]);
  assert.strictEqual(list.length, 1);
  const g = list[0];
  assert.strictEqual(g.group, 'hstack');
  assert.strictEqual(g.delim, 0);
  assert.strictEqual(g.members.length, 2);
  assert.deepStrictEqual(g.members[0], prow(sel(), { alarm, header }));
  assert.strictEqual(g.members[1].sel.property, 'high');
  assert.strictEqual(g.members[1].sel.shape, 't');
  assert.strictEqual(g.members[1].sel.property2, undefined);
  assert.strictEqual(g.members[1].ident, 'unit');
  assert.strictEqual(g.members[1].font, 7);
  assert.strictEqual(g.members[1].alarm, undefined);
  assert.strictEqual(g.members[1].header, undefined);
});

test('property2 without shape2: the property\'s first value shape from the catalogue when there is one, else numeric', () => {
  const catalog = { c: [{ c: 'weather', p: [{ u: 'W', i: [{ i: 'location', s: [['low', 'n'], ['high', 'n'], ['summary', 'xl']] }] }] }] };
  const withCat = migrateWidgetGroups({ WidgetList: [prow(sel({ property2: 'summary' }))], PluginCatalog: JSON.stringify(catalog) });
  assert.strictEqual(withCat, true);
  const s = { WidgetList: [prow(sel({ property2: 'summary' }))], PluginCatalog: JSON.stringify(catalog) };
  migrateWidgetGroups(s);
  assert.strictEqual(s.WidgetList[0].members[1].sel.shape, 'x');
  assert.strictEqual(run([prow(sel({ property2: 'high' }))]).list[0].members[1].sel.shape, 'n');
});

test('a migrated property2 row is fused back into ONE plugin slot, as before', () => {
  const { list } = run([prow(sel({ property2: 'high' }), { alarm: { op: 'lt', value: 3, highlight: true } })]);
  const r = allocatePluginSlots([[], list, []], []);
  assert.strictEqual(r.selections.length, 1);
  assert.deepStrictEqual(r.selections[0].more, [{ property: 'high', shape: 'n' }]);
  assert.strictEqual(r.selections[0].property, 'low');
  assert.strictEqual(r.selections[0].property2, undefined);
  assert.deepStrictEqual(widgetListToPayload(r.lists[1]), [144, 0x40 | 7]);   // a plain slot, no group header
  assert.deepStrictEqual(widgetAlarmsToPayload(r.lists).slice(0, 2), [1, 0], 'the alarm of member 0 stays on the slot');
});

test('a second reading inside a rotating group becomes a fused hstack member; a row without property2 is untouched', () => {
  const grp = { group: 'rotate', interval: 3, members: [prow(sel({ property2: 'high' })), row(10)] };
  const plain = prow(sel());
  const s = { WidgetList: [grp, plain] };
  assert.strictEqual(migrateWidgetGroups(s), true);
  const g = s.WidgetList[0];
  assert.strictEqual(g.members.length, 2);
  assert.strictEqual(g.members[0].group, 'hstack');
  assert.deepStrictEqual(g.members[0].members.map((m) => m.sel.property), ['low', 'high']);
  assert.strictEqual(g.members[0].members[0].sel.property2, undefined);
  assert.strictEqual(g.members[1].id, 10);
  assert.strictEqual(s.WidgetList[1], plain);
  assert.strictEqual(migrateWidgetGroups(s), false, 'idempotent');
  // the allocation makes it ONE plugin slot = one plain member of the rotate group
  const r = allocatePluginSlots([[], s.WidgetList, []], []);
  assert.strictEqual(r.selections.length, 2, 'the fused pair and the plain reading');
  assert.deepStrictEqual(r.selections[0].more, [{ property: 'high', shape: 'n' }]);
  const pl = widgetListToPayload(r.lists[1]);
  assert.deepStrictEqual([pl[0], pl[1], pl[2], pl[3], pl[5]], [255, 2, 3, 144, 10], 'one group of two members; the pair is the plugin member 144');
});

test('a replacer with a second reading joins the first group as a fused hstack member, keeping its alarm', () => {
  const { list } = run([row(2), prow(sel({ property2: 'high' }), { alarm: { op: 'eq', value: 1, place: 'replace', show: true } })]);
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].group, 'first');
  assert.strictEqual(list[0].members[1].group, 'hstack');
  assert.strictEqual(list[0].members[1].members[0].alarm.op, 'eq', 'the alarm stays on the pair\'s first reading');
  const r = allocatePluginSlots([[], list, []], []);
  assert.strictEqual(r.lists[1][0].members[1].id, 144);
  assert.deepStrictEqual(r.lists[1][0].members[1].alarm.op, 'eq');
});

test('a second reading inside an hstack group follows its first as a member of its own; an unfusable one is dropped', () => {
  const s = { WidgetList: [{ group: 'hstack', members: [prow(sel({ property2: 'high' })), row(10)] },
    { group: 'rotate', members: [prow(sel({ shape: 'i', property2: 'high' })), row(10)] }] };
  assert.strictEqual(migrateWidgetGroups(s), true);
  assert.deepStrictEqual(s.WidgetList[0].members.map((m) => m.id === 'p' ? m.sel.property : m.id), ['low', 'high', 10]);
  assert.strictEqual(s.WidgetList[1].members[0].sel.property2, undefined);
  assert.strictEqual(s.WidgetList[1].members[0].group, undefined);
});
