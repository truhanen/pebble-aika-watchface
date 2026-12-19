// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The default lists and their default alarms agree: Clay (config_clay.ts) = defaultWidgetLists
// (plugin_defaults.ts) = the watch (src/c/settings.c lists, src/c/alarms.c DEFAULT_ALARMS), and a
// migration of a never-configured, old-defaults user gives the same alarm rows as the defaults.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { defaultWidgetLists } = require('../src/pkjs/plugin_defaults');
const { widgetAlarmsToPayload, widgetListToPayload } = require('../src/pkjs/widget_list_payload');
const { migrateAlarmSettings } = require('../src/pkjs/alarm_migrate');
const configArr = require('../src/pkjs/config_clay');

const C = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', 'c', f), 'utf8');

test('the Clay default lists are defaultWidgetLists()', () => {
  const lists = configArr.reduce((acc, e) => acc.concat(e.items || [e]), []).filter((i) => i.type === 'widgetList');
  const d = defaultWidgetLists();
  assert.deepStrictEqual(lists.map((l) => l.defaultValue), [d.center, d.left, d.right]);
});

test('the default alarms: the watch record (alarms.c) = the phone payload of the default lists', () => {
  const d = defaultWidgetLists();
  // the plugin rows (ids 144 / 145 after the slot allocation) are what the payload indexes
  // (the left list's last slot is the "first" group of the calendar start (id 146) and Bluetooth: the allocation rewrites the plugin member)
  const withIds = d.left.map((e, i) => (e.id === 'p' ? { id: 144 + i, ident: e.ident, font: 31, alarm: e.alarm }
    : (e.group ? Object.assign({}, e, { members: e.members.map((m) => (m.id === 'p' ? { id: 146, ident: m.ident, font: 31 } : m)) }) : e)));
  // right list: the phone battery is slot 3 (id 147), the notification stack slot 4 (id 148)
  const rightIds = d.right.map((e) => (e.id === 'p' ? { id: e.sel.property === 'battery_level' ? 147 : 148, ident: e.ident, font: 31, alarm: e.alarm } : e));
  const payload = widgetAlarmsToPayload([d.center, withIds, rightIds]);
  assert.strictEqual(payload.length, 30);
  const c = C('alarms.c');
  assert.ok(/DEFAULT_ALARM_LEFT_SLOT 7/.test(c));
  assert.ok(/DEFAULT_ALARM_BT_MEMBER 1/.test(c));
  assert.ok(/DEFAULT_ALARM_COUNT 3/.test(c));
  // the C records, evaluated: the ALARM_* names resolved to their numbers
  const names = { ALARM_LIST_LEFT: 1, ALARM_LIST_RIGHT: 2, DEFAULT_ALARM_LEFT_SLOT: 7, DEFAULT_ALARM_BT_MEMBER: 1, ALARM_OP_LT: 0, ALARM_OP_EQ: 2,
    ALARM_SIG_HIGHLIGHT: 0x08 };
  const body = c.slice(c.indexOf('DEFAULT_ALARMS['), c.indexOf('};', c.indexOf('DEFAULT_ALARMS[')))
    .split('{')[1].replace(/\/\/[^\n]*/g, '');
  const fromC = body.split(',').map((t) => t.trim()).filter((t) => t).map((t) =>
    // eslint-disable-next-line no-new-func
    Function(...Object.keys(names), 'return (' + t + ');')(...Object.values(names)));
  assert.deepStrictEqual(fromC, payload);
  assert.deepStrictEqual(payload, [
    1, 7 | (1 << 4), (2 << 5) | 0x08, 0, 0, 0, 0, 0, 0x10, 0,   // left list, slot 7 member 1 (Bluetooth in the "first" group): = Off, Highlight + Show, never clears; no placement of its own
    2, 1, 0x08, 0x10, 0x27, 0, 0, 0, 0, 0,                   // right slot 1: watch battery < 10 % (10000 milli), Highlight only, Always
    2, 2, 0x08, 0x20, 0x4E, 0, 0, 0, 0, 0]);                 // right slot 2: phone battery < 20 % (20000 milli), Highlight only, Always
});

test('the default Bluetooth alarm: member 1 of the calendar\'s "first" group, = Off, Signal 1 Show + Highlight, no placement, no Signal 2', () => {
  const g = defaultWidgetLists().left[7];
  assert.strictEqual(g.group, 'first');
  assert.strictEqual(g.interval, 3);
  assert.strictEqual(g.members[1].id, 38);
  assert.deepStrictEqual(g.members[1].alarm, { op: 'eq', value: 0, show: true, highlight: true });
});

test('the default battery alarms: watch % < 10 and phone % < 20, Highlight only, Always, never clears', () => {
  const d = defaultWidgetLists();
  assert.deepStrictEqual(d.right[1].alarm, { op: 'lt', value: 10, highlight: true });
  assert.deepStrictEqual(d.right[2].alarm, { op: 'lt', value: 20, highlight: true });
  assert.strictEqual(d.right[1].id, 2);
  assert.strictEqual(d.right[2].id, 'p');
  assert.strictEqual(d.right[0].alarm, undefined);
});

test('the default left list ends with a "first" group of the calendar start and Bluetooth (value + icon), like settings.c LEFT[]', () => {
  const d = defaultWidgetLists();
  const p = widgetListToPayload(d.left.map((e) => (e.group ? Object.assign({}, e, { members: e.members.map((m) => (m.id === 'p' ? { id: 146, ident: m.ident, font: 31 } : m)) }) : e)));
  assert.deepStrictEqual(p.slice(-7), [255, 2, 3 | (3 << 3), 146, 0x20 | 31, 38, 31]);
  assert.ok(/WL_PLUGIN_WID_BASE \+ 2, VALUE_ONLY, BLUETOOTH_ICON, D \}/.test(C('settings.c')));
  assert.strictEqual(d.left.length, 8, 'the Bluetooth row shares the calendar row\'s slot: no widget moves');
});

test('a never-configured user with the old 1.x lists migrates to the old behaviour: Bluetooth Blank + Show, not highlighted (battery already placed on the right edge)', () => {
  const d = defaultWidgetLists();
  // the 1.x default left column: icon, temperature, FIVE Empty, steps (the 2.0 default has four
  // Empty, since its Bluetooth row keeps a slot of its own); the migration appends the Bluetooth row as it behaved
  const empty = { id: 0, ident: 'icon', font: 31 };
  const oldLeft = d.left.slice(0, 2).concat([empty, empty, empty, empty, empty], [{ id: 10, ident: 'icon', font: 31 }]);
  const s = { WidgetListCenter: d.center.slice(), WidgetList: oldLeft.slice(), WidgetListRight: d.right.slice() };   // (right = the new default, which has a battery)
  migrateAlarmSettings(s);
  assert.deepStrictEqual([s.WidgetListCenter, s.WidgetList, s.WidgetListRight],
    [d.center, oldLeft.concat([{ id: 38, ident: 'iconly', font: 31, alarm: { op: 'eq', value: 0, place: 'blank' } }]), d.right]);   // (the old steps row stays: the user had it; Bluetooth as the old disconnect icon, icon only)
});
