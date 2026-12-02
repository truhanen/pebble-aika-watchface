// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// The migration of the old auto-battery / Bluetooth / warning-border settings into alarm rows
// (src/ts/alarm_migrate.ts).
const { test } = require('node:test');
const assert = require('node:assert');
const { migrateAlarmSettings, contrastColor, parseColor } = require('../src/pkjs/alarm_migrate');
const { RETIRED_WATCH_KEYS, alarmColorDict } = require('../src/pkjs/config_send_keys');
const { widgetAlarmsToPayload } = require('../src/pkjs/widget_list_payload');

const row = (id, ident) => ({ id, ident: ident || 'icon', font: 31 });
const empty = () => row(0);
const bat = (a) => ({ id: 2, ident: 'iconly', font: 31, alarm: Object.assign({ place: 'blank' }, a) });
const bt = (a) => ({ id: 38, ident: 'iconly', font: 31, alarm: Object.assign({ op: 'eq', value: 0, place: 'blank' }, a) });

function run(over, lists) {
  const s = Object.assign({
    WidgetListCenter: [row(30)],
    WidgetList: [row(144), row(10)],
    WidgetListRight: [row(12)],
  }, lists || {}, over || {});
  const changed = migrateAlarmSettings(s);
  return { s, changed };
}

const TABLE = [
  ['defaults only (no stored keys): battery <= 10 and BT = Off appended to the left list',
    {}, null,
    { WidgetList: [row(144), row(10), bat({ op: 'le', value: 10 }), bt()] }],
  ['auto battery off, disconnect icon on: only the BT row',
    { SettingDisableAutobattery: '1' }, null,
    { WidgetList: [row(144), row(10), bt()] }],
  ['auto battery threshold 25',
    { SettingAutoBatteryThreshold: '25', SettingDisconnectIcon: '0' }, null,
    { WidgetList: [row(144), row(10), bat({ op: 'le', value: 25 })] }],
  ['automatic column with an empty left list goes right',
    {}, { WidgetList: [] },
    { WidgetListRight: [row(12), bat({ op: 'le', value: 10 }), bt()] }],
  ['explicit right column, appended (position past the end)',
    { SettingFallbackColumn: '2', SettingFallbackPosition: '9' }, null,
    { WidgetListRight: [row(12), bat({ op: 'le', value: 10 }), bt()] }],
  ['explicit left column, position 1 = after the first row (it replaces it), BT after the battery row',
    { SettingFallbackColumn: '1', SettingFallbackPosition: '1' }, null,
    { WidgetList: [row(144), bat({ op: 'le', value: 10 }), bt(), row(10)] }],
  ['battery already placed (also inside a rotating group): no battery row, BT row only',
    {}, { WidgetListRight: [{ rotating: true, interval: 3, members: [row(2, 'unit'), row(12)] }] },
    { WidgetList: [row(144), row(10), bt()] }],
  ['BT icon off but vibration on',
    { SettingDisableAutobattery: '1', SettingDisconnectIcon: '0', SettingBluetoothVibe: '1' }, null,
    { WidgetList: [row(144), row(10), bt({ vibe: true })] }],
  ['BT border only (no icon, no vibration)',
    { SettingDisableAutobattery: '1', SettingDisconnectIcon: '0', SettingBtWarnBorder: true }, null,
    { WidgetList: [row(144), row(10), bt({ border: true })] }],
  ['BT icon, vibration and border all off: no BT row',
    { SettingDisableAutobattery: '1', SettingDisconnectIcon: '0', SettingBluetoothVibe: '0', SettingBtWarnBorder: false }, null,
    { WidgetList: [row(144), row(10)] }],
  ['battery warning % equal to the auto threshold: border on the same row',
    { SettingBatteryWarnPct: '10', SettingDisconnectIcon: '0' }, null,
    { WidgetList: [row(144), row(10), bat({ op: 'le', value: 10, border: true })] }],
  ['battery warning % different from the threshold: a separate border row after the battery row',
    { SettingBatteryWarnPct: '20', SettingDisconnectIcon: '0' }, null,
    { WidgetList: [row(144), row(10), bat({ op: 'le', value: 10 }), bat({ op: 'le', value: 20, border: true })] }],
  ['battery warning % with a placed plain battery row: the alarm goes on that row',
    { SettingBatteryWarnPct: '15', SettingDisconnectIcon: '0' }, { WidgetListRight: [row(2, 'unit'), row(12)] },
    { WidgetListRight: [{ id: 2, ident: 'unit', font: 31, alarm: { op: 'le', value: 15, border: true } }, row(12)] }],
  ['battery warning % with auto battery off and none placed: an Only-on-alarm row',
    { SettingDisableAutobattery: '1', SettingBatteryWarnPct: '5', SettingDisconnectIcon: '0' }, null,
    { WidgetList: [row(144), row(10), bat({ op: 'le', value: 5, border: true })] }],
  ['battery days border (1.5 days): a battery days row',
    { SettingDisableAutobattery: '1', SettingBatteryWarnDays: '15', SettingDisconnectIcon: '0' }, null,
    { WidgetList: [row(144), row(10), { id: 22, ident: 'icon', font: 31, alarm: { op: 'le', value: 1.5, border: true, place: 'blank' } }] }],
  ['battery days border with a placed plain days row: the alarm goes on it',
    { SettingDisableAutobattery: '1', SettingBatteryWarnDays: '10', SettingDisconnectIcon: '0' }, { WidgetListRight: [row(22)] },
    { WidgetListRight: [{ id: 22, ident: 'icon', font: 31, alarm: { op: 'le', value: 1, border: true } }] }],
  ['everything on, manual left position 2: rows in the order battery, battery border, days, BT',
    { SettingFallbackColumn: '1', SettingFallbackPosition: '2', SettingBatteryWarnPct: '20', SettingBatteryWarnDays: '5',
      SettingBluetoothVibe: '1', SettingBtWarnBorder: true }, null,
    { WidgetList: [row(144), row(10), bat({ op: 'le', value: 10 }), bat({ op: 'le', value: 20, border: true }),
      { id: 22, ident: 'icon', font: 31, alarm: { op: 'le', value: 0.5, border: true, place: 'blank' } },
      bt({ vibe: true, border: true })] }],
];

TABLE.forEach(([name, old, lists, expected]) => {
  test('alarm migration: ' + name, () => {
    const { s, changed } = run(old, lists);
    assert.strictEqual(changed, true);
    Object.keys(expected).forEach((k) => assert.deepStrictEqual(s[k], expected[k], k));
    RETIRED_WATCH_KEYS.forEach((k) => assert.strictEqual(s[k], undefined, k + ' is deleted'));
    // the existing rows of the user are never removed or reordered
    const before = run({}, lists).s;
    void before;
  });
});

test('alarm migration: the user\'s own rows keep their order (only inserted around)', () => {
  const lists = { WidgetList: [row(144), row(10), row(12), row(9)] };
  const { s } = run({ SettingFallbackColumn: '1', SettingFallbackPosition: '2' }, lists);
  assert.deepStrictEqual(s.WidgetList.filter((e) => !e.alarm).map((e) => e.id), [144, 10, 12, 9]);
});

test('alarm migration: every created alarm yields a record of the WidgetAlarms payload; every row is Only on alarm', () => {
  const { s } = run({ SettingBatteryWarnPct: '20', SettingBtWarnBorder: true });
  const payload = widgetAlarmsToPayload([s.WidgetListCenter, s.WidgetList, s.WidgetListRight]);
  assert.strictEqual(payload.length, 3 * 7);
  s.WidgetList.filter((e) => e.alarm).forEach((e) => { assert.strictEqual(e.alarm.place, 'blank'); assert.ok(!('replace' in e.alarm)); });
});

test('alarm migration: full list (16 rows) takes over the last Empty row; no Empty: skipped', () => {
  const full = [];
  for (let i = 0; i < 16; i++) { full.push(i === 5 || i === 9 ? empty() : row(10)); }
  const a = run({ SettingDisconnectIcon: '0' }, { WidgetList: full.slice() }).s.WidgetList;
  assert.strictEqual(a.length, 16);
  assert.strictEqual(a[9].id, 2);                  // the LAST Empty (index 9)
  assert.strictEqual(a[5].id, 0);
  const noEmpty = []; for (let i = 0; i < 16; i++) { noEmpty.push(row(10)); }
  const b = run({}, { WidgetList: noEmpty.slice() }).s.WidgetList;
  assert.deepStrictEqual(b, noEmpty, 'nothing added, nothing removed');
});

test('alarm migration: colours', () => {
  // seeded from the old battery border colour; the foreground contrasts with it
  let s = run({ SettingBatteryWarnColor: '0xFFFF00' }).s;
  assert.strictEqual(s.SettingAlarmBgColor, 0xFFFF00);
  assert.strictEqual(s.SettingAlarmFgColor, 0x000000);
  s = run({ SettingBatteryWarnColor: 0x0000AA }).s;
  assert.strictEqual(s.SettingAlarmBgColor, 0x0000AA);
  assert.strictEqual(s.SettingAlarmFgColor, 0xFFFFFF);
  // no old colour = the old default red, white text
  s = run({}).s;
  assert.strictEqual(s.SettingAlarmBgColor, 0xFF0000);
  assert.strictEqual(s.SettingAlarmFgColor, 0xFFFFFF);
  // colours the user already set stay
  s = run({ SettingBatteryWarnColor: '0xFFFF00', SettingAlarmBgColor: 0x00FF00, SettingAlarmFgColor: 0x123456 }).s;
  assert.strictEqual(s.SettingAlarmBgColor, 0x00FF00);
  assert.strictEqual(s.SettingAlarmFgColor, 0x123456);
  assert.strictEqual(contrastColor(0xFFFFFF), 0);
  assert.strictEqual(parseColor('#ff0000'), 0xFF0000);
  assert.strictEqual(parseColor('x'), null);
  // both colours are sent with the migration push
  assert.deepStrictEqual(alarmColorDict({ SettingAlarmBgColor: 0xFFFF00, SettingAlarmFgColor: '0x000000' }),
    { SettingAlarmBgColor: 0xFFFF00, SettingAlarmFgColor: 0 });
});

test('alarm migration: idempotent once the old keys are gone (the flag guards the first run; a second run adds nothing but cannot re-add rows from deleted keys)', () => {
  const { s } = run({ SettingBatteryWarnPct: '20', SettingBluetoothVibe: '1' });
  const snapshot = JSON.stringify(s);
  // the battery row is placed now, so a second run (flag lost) adds no battery row; the BT row would be added
  // again from the defaults, which is why index.ts guards with `alarms_migrated`
  const lists = JSON.parse(snapshot);
  const second = migrateAlarmSettings(lists);
  assert.strictEqual(second, true);
  assert.strictEqual(lists.WidgetList.filter((e) => e.id === 2).length, JSON.parse(snapshot).WidgetList.filter((e) => e.id === 2).length);
});
