// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Watch settings sent "straight through" from the Clay config to the watchapp in
// webviewclosed (index.ts): each is coerced to an int (or kept as a string for the
// STRING_KEYS) and placed in the outbound AppMessage dict. Every scalar
// toggle / radiogroup / select / numeric-input setting the watch reads MUST appear
// here, or its config value never reaches the watch and it silently stays at the C
// default. Kept in its own module so tests can assert coverage without loading
// index.ts's Pebble runtime.
export const STRAIGHT_THROUGH_KEYS: string[] = [
  'SettingLanguageID', 'SettingShowLeadingZero', 'SettingHourlyVibe',
  'SettingAltClockName', 'SettingAltClockOffset',
  'SettingDecimalSep',
  'SettingPollIntervalMin',
  'SettingNightRotationMode', 'SettingNightRotationStart', 'SettingNightRotationEnd',
  'SettingNightSlowRotation', 'SettingNightColors',
  'SettingMovingCentre', 'SettingMinuteOffscreen',
];

// Clay settings that are NOT sent to the watch: they configure Aika's own phone plugin (the
// electricity parameters; plugin_config.ts stores them in localStorage). Their messageKey names
// stay `Setting*` so the values 1.x users already saved keep loading; they are not declared in
// package.json messageKeys either.
export const PHONE_ONLY_KEYS: string[] = [
  'SettingElecQuietStart', 'SettingElecQuietEnd', 'SettingElecCheapFactorPct',
];

// Clay items of the retired Bluetooth / auto-battery / warning-border features. The watch no longer
// reads them (the alarms replace them: docs/widget_contract.md), so they are NOT sent; the items
// stay in config_clay.ts until the alarm config page removes them, and the migration (which turns
// them into alarm rows) still reads their stored values.
export const RETIRED_WATCH_KEYS: string[] = [
  'SettingDisconnectIcon', 'SettingBluetoothVibe', 'SettingDisableAutobattery',
  'SettingAutoBatteryThreshold', 'SettingFallbackColumn', 'SettingFallbackPosition',
  'SettingBatteryWarnPct', 'SettingBatteryWarnDays', 'SettingBtWarnBorder',
  'SettingBatteryWarnColor', 'SettingBtWarnColor',
];

// Colour settings, sent on index.ts's own path: Clay yields a 24-bit RGB value which the
// watch decodes with GColorFromHEX. Kept here, not inline in index.ts, so
// config_send_keys.test.js can assert that every Clay colour item is actually sent -- the same class of silent bug the
// straight-through coverage test exists for.
export const COLOR_KEYS: string[] = [
  'SettingColorTime', 'SettingColorBG',
  'SettingAlarmBgColor', 'SettingAlarmFgColor',
  'SettingNightBgColor', 'SettingNightFgColor',
];
