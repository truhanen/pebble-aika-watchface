// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* The one-time migration of the 1.x / early 2.0 settings of the auto-battery widget, the Bluetooth
   disconnect icon / vibration and the warning border into alarm rows (docs/widget_contract.md,
   "Migration of the old battery / Bluetooth / warning-border settings"). Pure: works on the
   clay-settings object, no Pebble globals; tests/alarm_migrate.test.js.

   It only ever ADDS rows (inserted, or taking over a trailing Empty when a list is full) and alarms on
   plain battery rows; it never removes or reorders a row of the user. Every old trigger gets a row so
   that no signal exists without a readable cause. The old keys are deleted from `stored`. The caller
   guards it with the `alarms_migrated` flag. */

import { RETIRED_WATCH_KEYS } from './config_send_keys';

export const MAX_LIST_ROWS = 16;      // MAX_WIDGET_SLOTS
const MAX_LIST_BYTES = 64;
const BATTERY = 2;
const BATTERY_DAYS = 22;
const BLUETOOTH = 38;
const DEFAULT_THRESHOLD = 10;
const DEFAULT_ALARM_BG = 0xFF0000;

// Old values come from Clay as strings, numbers or booleans; absent = the old default.
function num(v: any, dflt: number): number {
  if (v === undefined || v === null || v === '') { return dflt; }
  if (v === true) { return 1; }
  if (v === false) { return 0; }
  const n = parseFloat(v);
  return isNaN(n) ? dflt : n;
}

// A Clay colour: a number, "0xRRGGBB" or "#RRGGBB" text; null when unusable.
export function parseColor(v: any): number | null {
  if (typeof v === 'number') { return isNaN(v) ? null : (v & 0xFFFFFF); }
  if (typeof v !== 'string') { return null; }
  const t = v.replace(/^\s+|\s+$/g, '').replace(/^(0x|#)/i, '');
  if (!/^[0-9a-fA-F]{1,6}$/.test(t)) { return null; }
  return parseInt(t, 16) & 0xFFFFFF;
}

// White or black text, whichever contrasts with the alarm background.
export function contrastColor(bg: number): number {
  const r = (bg >> 16) & 255, g = (bg >> 8) & 255, b = bg & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 140 ? 0x000000 : 0xFFFFFF;
}

function listBytes(list: any[]): number {
  let n = 0;
  list.forEach((e) => { n += (e && e.rotating && Array.isArray(e.members)) ? 3 + 2 * e.members.length : 2; });
  return n;
}

function isBattery(e: any): boolean { return !!e && (e.id === BATTERY || e.id === 36); }

function hasBatteryPlaced(lists: any[][]): boolean {
  return lists.some((l) => l.some((e) => isBattery(e) ||
    (e && e.rotating && Array.isArray(e.members) && e.members.some(isBattery))));
}

// Puts `row` into `list` at `at` (clamped; end when undefined). A full list (16 rows or the 64-byte cap)
// gives its LAST Empty row to it, else nothing happens. Returns the index used, or -1 (skipped).
function insertRow(list: any[], row: any, at: number | undefined): number {
  const full = list.length >= MAX_LIST_ROWS || listBytes(list) + 2 > MAX_LIST_BYTES;
  if (!full) {
    const i = (at === undefined || at > list.length) ? list.length : Math.max(0, at);
    list.splice(i, 0, row);
    return i;
  }
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i] && list[i].id === 0 && !list[i].rotating) { list[i] = row; return i; }
  }
  console.log('alarms: the list is full, a migrated alarm row was not added');
  return -1;
}

function alarmRow(id: number, ident: string, alarm: any): any {
  alarm.place = 'blank';   // Blank until alarm: the row reserves its slot permanently, blank until the alarm is on
  return { id: id, ident: ident, font: 31, alarm: alarm };
}

// Migrates `stored` (the clay-settings object, with the three widget lists). Returns true when it changed.
export function migrateAlarmSettings(stored: any): boolean {
  if (!stored || typeof stored !== 'object') { return false; }
  const left: any[] = Array.isArray(stored.WidgetList) ? stored.WidgetList : (stored.WidgetList = []);
  const right: any[] = Array.isArray(stored.WidgetListRight) ? stored.WidgetListRight : (stored.WidgetListRight = []);
  const centre: any[] = Array.isArray(stored.WidgetListCenter) ? stored.WidgetListCenter : (stored.WidgetListCenter = []);

  const autoOn = num(stored.SettingDisableAutobattery, 0) === 0;
  let threshold = Math.round(num(stored.SettingAutoBatteryThreshold, DEFAULT_THRESHOLD));
  if (threshold < 1 || threshold > 100) { threshold = DEFAULT_THRESHOLD; }
  const fbCol = num(stored.SettingFallbackColumn, 0);
  const fbPos = Math.round(num(stored.SettingFallbackPosition, 1));
  const discIcon = num(stored.SettingDisconnectIcon, 1) !== 0;
  const btVibe = num(stored.SettingBluetoothVibe, 0) !== 0;
  const btBorder = num(stored.SettingBtWarnBorder, 0) !== 0;
  const warnPct = Math.round(num(stored.SettingBatteryWarnPct, 0));
  const warnTenths = num(stored.SettingBatteryWarnDays, 0);

  // The old fallback column. Automatic: the left edge when it holds anything, else the right.
  const manual = fbCol === 1 || fbCol === 2;
  const col: any[] = manual ? (fbCol === 1 ? left : right) : (left.length > 0 ? left : right);
  // Manual position p replaced the p-th widget: the alarm row goes right after it (it took that
  // widget's slot); a position past the end, and Automatic, append.
  let cursor: number | undefined = manual ? Math.max(1, fbPos) : undefined;
  const add = (row: any): number => {
    const i = insertRow(col, row, cursor);
    if (i >= 0 && cursor !== undefined) { cursor = i + 1; }
    return i;
  };

  const batteryPlaced = hasBatteryPlaced([left, right, centre]);
  let batteryRow: any = null;
  if (autoOn && !batteryPlaced) {
    const row = alarmRow(BATTERY, 'iconly', { op: 'le', value: threshold });
    if (add(row) >= 0) { batteryRow = row; }
  }

  // Border at a battery percentage.
  if (warnPct > 0 && warnPct <= 100) {
    if (batteryRow && warnPct === threshold) {
      batteryRow.alarm.border = true;
    } else {
      let plain: any = null;
      [left, right, centre].forEach((l) => l.forEach((e: any) => {
        if (!plain && e && e.id === BATTERY && !e.rotating && !e.alarm) { plain = e; }
      }));
      if (plain) {
        plain.alarm = { op: 'le', value: warnPct, border: true };
      } else {
        add(alarmRow(BATTERY, 'iconly', { op: 'le', value: warnPct, border: true }));
      }
    }
  }

  // Border at battery days left (the setting is in tenths of a day).
  if (warnTenths > 0) {
    const days = warnTenths / 10;
    let plain: any = null;
    [left, right, centre].forEach((l) => l.forEach((e: any) => {
      if (!plain && e && e.id === BATTERY_DAYS && !e.rotating && !e.alarm) { plain = e; }
    }));
    if (plain) { plain.alarm = { op: 'le', value: days, border: true }; }
    else { add(alarmRow(BATTERY_DAYS, 'icon', { op: 'le', value: days, border: true })); }
  }

  // The Bluetooth rune row: the old icon, vibration and border all hang on it.
  if (discIcon || btVibe || btBorder) {
    const a: any = { op: 'eq', value: 0 };
    if (btVibe) { a.vibe = true; }
    if (btBorder) { a.border = true; }
    add(alarmRow(BLUETOOTH, 'iconly', a));
  }

  // The alarm colours: background from the old battery border colour, foreground by contrast;
  // a colour the user already chose stays.
  const oldBg = parseColor(stored.SettingBatteryWarnColor);
  let bg = parseColor(stored.SettingAlarmBgColor);
  if (bg === null) { bg = oldBg !== null ? oldBg : DEFAULT_ALARM_BG; stored.SettingAlarmBgColor = bg; }
  if (parseColor(stored.SettingAlarmFgColor) === null) { stored.SettingAlarmFgColor = contrastColor(bg); }

  RETIRED_WATCH_KEYS.forEach((k) => { delete stored[k]; });
  return true;
}
