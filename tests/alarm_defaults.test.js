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
  const withIds = d.left.map((e, i) => (e.id === 'p' ? { id: 144 + i, ident: e.ident, font: 31 } : e));
  const payload = widgetAlarmsToPayload([d.center, withIds, d.right]);
  assert.strictEqual(payload.length, 10);
  const c = C('alarms.c');
  assert.ok(/DEFAULT_ALARM_LEFT_SLOT 8/.test(c));
  assert.ok(/ALARM_LIST_LEFT, DEFAULT_ALARM_LEFT_SLOT, \(ALARM_OP_EQ << 5\) \| ALARM_PLACE_REPLACE \| ALARM_SIG_HIGHLIGHT, 0, 0, 0, 0, 0, 0x10, 0/.test(c));
  assert.deepStrictEqual(payload, [1, 8, (2 << 5) | 0x08 | 0x14, 0, 0, 0, 0, 0, 0x10, 0]);   // left list, slot 8, = Off, Replace above, Highlight + Show, never clears
});

test('the default Bluetooth alarm: = Off, Replaces above, Signal 1 Show + Highlight, no Signal 2', () => {
  const bt = defaultWidgetLists().left[8];
  assert.deepStrictEqual(bt.alarm, { op: 'eq', value: 0, place: 'replace', show: true, highlight: true });
});

test('the default left list ends with Bluetooth value + icon, like settings.c LEFT[]', () => {
  const d = defaultWidgetLists();
  const p = widgetListToPayload(d.left.map((e) => e));
  assert.deepStrictEqual(p.slice(-2), [38, 31]);
  assert.ok(/WL_PLUGIN_WID_BASE \+ 2, VALUE_ONLY,[^\n]*\n\s*BLUETOOTH_ICON, D \}/.test(C('settings.c')));
  assert.strictEqual(d.left.length, 9);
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
    [d.center, oldLeft.concat([Object.assign({}, d.left[8], { ident: 'iconly', alarm: { op: 'eq', value: 0, place: 'blank' } })]), d.right]);   // (the old steps row stays: the user had it; Bluetooth as the old disconnect icon, icon only)
});
