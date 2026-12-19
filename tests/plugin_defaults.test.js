// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The default widgets of a fresh install agree everywhere: the Clay default lists, the phone's default
// plugin_selections (slots 0..4), the watch's lists in settings.c (ids 144 + slot) and the default headers.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { defaultWidgetLists, defaultPluginSelections } = require('../src/pkjs/plugin_defaults');
const { allocatePluginSlots } = require('../src/pkjs/plugin_slots_alloc');
const { widgetListToPayload, widgetHeaderRecords } = require('../src/pkjs/widget_list_payload');
const { normalizeSelection } = require('../src/pkjs/plugins_parse');

const settingsC = fs.readFileSync(path.join(__dirname, '..', 'src', 'c', 'settings.c'), 'utf8');
const U = (n) => '00000000-0000-0000-0001-00000000000' + n;

test('default plugin_selections: slots 0..4 and the built-in plugin uuids', () => {
  const s = defaultPluginSelections();
  assert.deepStrictEqual(s.map((x) => [x.plugin, x.category, x.item, x.property]), [
    [U(2), 'weather', 'location', 'condition'], [U(2), 'weather', 'location', 'temperature'],
    [U(4), 'calendar', 'event', 'starts_at'],
    [U(1), 'phone', 'phone_state', 'battery_level'],
    [U(5), 'notifications', 'notification', '#stack:app_icon']]);
});

test('the allocation of the default lists gives exactly the default plugin_selections (the first save moves nothing)', () => {
  const d = defaultWidgetLists();
  const seeded = defaultPluginSelections();
  const fresh = allocatePluginSlots([d.center, d.left, d.right], []);
  assert.deepStrictEqual(fresh.selections, seeded);
  const again = allocatePluginSlots([d.center, d.left, d.right], seeded.map((x) => normalizeSelection(x)));
  assert.deepStrictEqual(again.selections, seeded);
  assert.strictEqual(again.dropped, 0);
});

test('default lists as the watch gets them = settings.c LEFT / RIGHT / CENTER', () => {
  const d = defaultWidgetLists();
  const r = allocatePluginSlots([d.center, d.left, d.right], []);
  // payload pairs: id, flags (0x80 icon only, 0x40 unit, 0x20 value only, 31 = default font, 12 = 2XL Leco 36)
  assert.deepStrictEqual(widgetListToPayload(r.lists[2]),
    [2, 0x80 | 12, 2, 0x40 | 31, 147, 0x40 | 31, 0, 31, 0, 31, 0, 31, 0, 31, 148, 0x80 | 31]);
  assert.deepStrictEqual(widgetListToPayload(r.lists[1]).slice(0, 4), [144, 0x80 | 12, 145, 0x20 | 31]);
  assert.deepStrictEqual(widgetListToPayload(r.lists[1]).slice(-7), [255, 2, 3 | (3 << 3), 146, 0x20 | 31, 38, 31]);   // a "first" group (1 min) of the calendar start and Bluetooth
  assert.deepStrictEqual(widgetListToPayload(r.lists[0]).slice(0, 2), [45, 31]);
  assert.ok(/RIGHT\[\] = \{ BATTERY_METER, ICON_FONT \| WL_FLAG_ICONONLY, BATTERY_METER, WITH_UNIT,\s*WL_PLUGIN_WID_BASE \+ 3, WITH_UNIT, FOUR_EMPTY,\s*WL_PLUGIN_WID_BASE \+ 4, D \| WL_FLAG_ICONONLY \};/.test(settingsC));
  assert.ok(/CENTER\[\] = \{ DATE_WKDAY_D, /.test(settingsC));
  assert.ok(/#define ICON_FONT 12\b/.test(settingsC), 'the corner icons: 2XL Leco 36');
  assert.ok(/WIDGET_ROTATING_MARKER, 2, 3 \| \(WL_GROUP_FIRST << 3\),\s*WL_PLUGIN_WID_BASE \+ 2, VALUE_ONLY, BLUETOOTH_ICON, D \};/.test(settingsC));
  assert.ok(/LEFT\[\] = \{\s*WL_PLUGIN_WID_BASE,\s*ICON_FONT \| WL_FLAG_ICONONLY,\s*WL_PLUGIN_WID_BASE \+ 1,\s*VALUE_ONLY,/.test(settingsC));
  assert.ok(!/HEARTRATE|STEP_COUNTER/.test(settingsC.slice(settingsC.indexOf('LEFT[]'), settingsC.indexOf('Settings_setWidgetList(WIDGET_POS_LEFT'))));
});

test('default headers: phone battery = Category ("Phone"), calendar = Which (the live event name); none else', () => {
  const d = defaultWidgetLists();
  const r = allocatePluginSlots([d.center, d.left, d.right], []);
  const recs = widgetHeaderRecords(r.lists);
  assert.deepStrictEqual(recs.map((h) => [h.list, h.slot, h.font, h.text]), [[1, 7, 0, 'Event'], [2, 2, 0, 'Phone']]);   // the calendar is member 0 of the group in slot 7: key 7 | 0 << 4
  assert.ok(recs[0].dyn, 'Which follows the live instance name');
  assert.strictEqual(d.left[7].members[0].sel.instanceId, undefined, 'the first instance');
  assert.strictEqual(d.right[7].header, undefined);
  assert.strictEqual(d.left[7].members[1].alarm.place, undefined, 'Bluetooth is member 1 of a first group: no placement of its own');
});

test('the default notification row is the app-icon stack with default options', () => {
  const row = defaultWidgetLists().right[7];
  assert.strictEqual(row.sel.property, '#stack:app_icon');
  assert.strictEqual(row.ident, 'iconly');
  assert.deepStrictEqual(defaultPluginSelections()[4].stack, { len: 80 });
});
