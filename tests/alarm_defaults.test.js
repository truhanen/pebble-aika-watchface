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
  const withIds = d.left.map((e, i) => (e.id === 'p' ? { id: 144 + i, ident: e.ident, font: 31, alarm: e.alarm } : e));
  // right list: the phone battery is slot 3 (id 147), the notification stack slot 4 (id 148)
  const rightIds = d.right.map((e) => (e.id === 'p' ? { id: e.sel.property === 'battery_level' ? 147 : 148, ident: e.ident, font: 31, alarm: e.alarm } : e));
  const payload = widgetAlarmsToPayload([d.center, withIds, rightIds]);
  assert.strictEqual(payload.length, 30);
  const c = C('alarms.c');
  assert.ok(/DEFAULT_ALARM_LEFT_SLOT 8/.test(c));
  assert.ok(/DEFAULT_ALARM_COUNT 3/.test(c));
  // the C records, evaluated: the ALARM_* names resolved to their numbers
  const names = { ALARM_LIST_LEFT: 1, ALARM_LIST_RIGHT: 2, DEFAULT_ALARM_LEFT_SLOT: 8, ALARM_OP_LT: 0, ALARM_OP_EQ: 2,
    ALARM_PLACE_REPLACE: 0x14, ALARM_SIG_HIGHLIGHT: 0x08 };
  const body = c.slice(c.indexOf('DEFAULT_ALARMS['), c.indexOf('};', c.indexOf('DEFAULT_ALARMS[')))
    .split('{')[1].replace(/\/\/[^\n]*/g, '');
  const fromC = body.split(',').map((t) => t.trim()).filter((t) => t).map((t) =>
    // eslint-disable-next-line no-new-func
    Function(...Object.keys(names), 'return (' + t + ');')(...Object.values(names)));
  assert.deepStrictEqual(fromC, payload);
  assert.deepStrictEqual(payload, [
    1, 8, (2 << 5) | 0x08 | 0x14, 0, 0, 0, 0, 0, 0x10, 0,   // left list, slot 8: = Off, Replace above, Highlight + Show, never clears
    2, 1, 0x08, 0x10, 0x27, 0, 0, 0, 0, 0,                   // right slot 1: watch battery < 10 % (10000 milli), Highlight only, Always
    2, 2, 0x08, 0x20, 0x4E, 0, 0, 0, 0, 0]);                 // right slot 2: phone battery < 20 % (20000 milli), Highlight only, Always
});

test('the default Bluetooth alarm: = Off, Replaces above, Signal 1 Show + Highlight, no Signal 2', () => {
  const bt = defaultWidgetLists().left[8];
  assert.deepStrictEqual(bt.alarm, { op: 'eq', value: 0, place: 'replace', show: true, highlight: true });
});

test('the default battery alarms: watch % < 10 and phone % < 20, Highlight only, Always, never clears', () => {
  const d = defaultWidgetLists();
  assert.deepStrictEqual(d.right[1].alarm, { op: 'lt', value: 10, highlight: true });
  assert.deepStrictEqual(d.right[2].alarm, { op: 'lt', value: 20, highlight: true });
  assert.strictEqual(d.right[1].id, 2);
  assert.strictEqual(d.right[2].id, 'p');
  assert.strictEqual(d.right[0].alarm, undefined);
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
