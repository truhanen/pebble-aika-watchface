// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

const test = require('node:test');
const assert = require('node:assert');
const { STRAIGHT_THROUGH_KEYS, PHONE_ONLY_KEYS, RETIRED_WATCH_KEYS } = require('../src/pkjs/config_send_keys');
const configArr = require('../src/pkjs/config_clay');

// Mirror the section/item shape of config_clay (sections carry an items[] array).
function flattenConfig(cfg) {
  const out = [];
  cfg.forEach((entry) => {
    if (entry.type === 'section' && Array.isArray(entry.items)) {
      entry.items.forEach((it) => out.push(it));
    } else {
      out.push(entry);
    }
  });
  return out;
}

// Every boolean toggle the watch reads is a straight-through scalar (booleans, not
// colours/lists), so all of them MUST be in STRAIGHT_THROUGH_KEYS. A toggle absent
// from the send path renders/gates fine in the config webview but its value never
// reaches the watch — it silently stays at the C default. This is exactly how
// SettingStatusClockDigital shipped broken; this test fails if any toggle is
// forgotten again.
test('every config toggle setting is wired into the straight-through send path', () => {
  const set = new Set(STRAIGHT_THROUGH_KEYS.concat(RETIRED_WATCH_KEYS));
  const toggles = flattenConfig(configArr)
    .filter((it) => it && it.type === 'toggle' && typeof it.messageKey === 'string'
      && it.messageKey.indexOf('Setting') === 0)
    .map((it) => it.messageKey);
  assert.ok(toggles.length > 0, 'expected at least one Setting* toggle in the config');
  const missing = toggles.filter((k) => !set.has(k));
  assert.deepStrictEqual(missing, [],
    'toggle settings missing from STRAIGHT_THROUGH_KEYS (their config value never reaches the watch): '
    + missing.join(', '));
});

// The toggle-only test above left a real gap: a `select` / `radiogroup` / numeric
// `input` is just as much a straight-through scalar, and just as silently broken when
// missing from the send path — it renders and gates perfectly in the webview while the
// watch keeps its C default. Verified at the time of writing that no existing Setting*
// item of these types is absent, so this starts green and only catches new mistakes.
// (Colours, widget lists and the crypto/currency custom components are deliberately
// NOT covered: they are not scalars and index.ts handles them on their own paths.)
test('every scalar config setting is wired into the straight-through send path', () => {
  const set = new Set(STRAIGHT_THROUGH_KEYS.concat(PHONE_ONLY_KEYS, RETIRED_WATCH_KEYS));
  const SCALAR_TYPES = ['toggle', 'select', 'radiogroup', 'input'];
  const scalars = flattenConfig(configArr)
    .filter((it) => it && SCALAR_TYPES.indexOf(it.type) !== -1
      && typeof it.messageKey === 'string' && it.messageKey.indexOf('Setting') === 0)
    .map((it) => it.messageKey);
  assert.ok(scalars.length > 0, 'expected at least one scalar Setting* item in the config');
  const missing = scalars.filter((k) => !set.has(k));
  assert.deepStrictEqual(missing, [],
    'scalar settings missing from STRAIGHT_THROUGH_KEYS (their config value never reaches the watch): '
    + missing.join(', '));
});

test('the night-rotation settings reach the watch', () => {
  ['SettingNightRotationMode', 'SettingNightRotationStart', 'SettingNightRotationEnd']
    .forEach((k) => {
      assert.ok(STRAIGHT_THROUGH_KEYS.indexOf(k) !== -1,
        k + ' must be sent, or night rotation silently stays at the C default (off)');
    });
});

// Colours were exempt from the coverage tests above because index.ts sends them on its
// own path (24-bit RGB ints, not scalars) with the key list inlined in index.ts. That
// inline list is exactly as forgettable as STRAIGHT_THROUGH_KEYS was: a colour missing
// from it renders and saves in the webview and never reaches the watch. COLOR_KEYS moves
// the list into this module so it can be asserted here too.
test('every config colour setting is wired into the colour send path', () => {
  const { COLOR_KEYS } = require('../src/pkjs/config_send_keys');
  const set = new Set(COLOR_KEYS.concat(RETIRED_WATCH_KEYS));
  const colors = flattenConfig(configArr)
    .filter((it) => it && it.type === 'color' && typeof it.messageKey === 'string'
      && it.messageKey.indexOf('Setting') === 0)
    .map((it) => it.messageKey);
  assert.ok(colors.length > 0, 'expected at least one Setting* colour item in the config');
  const missing = colors.filter((k) => !set.has(k));
  assert.deepStrictEqual(missing, [],
    'colour settings missing from COLOR_KEYS (their config value never reaches the watch): '
    + missing.join(', '));
});

test('the alarm colours reach the watch; the retired warning-frame keys do not', () => {
  const { COLOR_KEYS } = require('../src/pkjs/config_send_keys');
  ['SettingAlarmBgColor', 'SettingAlarmFgColor'].forEach((k) => {
    assert.ok(COLOR_KEYS.indexOf(k) !== -1, k + ' must be sent as a colour');
  });
  RETIRED_WATCH_KEYS.forEach((k) => {
    assert.ok(STRAIGHT_THROUGH_KEYS.indexOf(k) === -1 && COLOR_KEYS.indexOf(k) === -1,
      k + ' is retired: the watch no longer reads it');
  });
});

test('the night palette settings reach the watch', () => {
  const { COLOR_KEYS } = require('../src/pkjs/config_send_keys');
  ['SettingNightSlowRotation', 'SettingNightColors'].forEach((k) => {
    assert.ok(STRAIGHT_THROUGH_KEYS.indexOf(k) !== -1,
      k + ' must be sent, or the night feature silently stays at the C default');
  });
  ['SettingNightBgColor', 'SettingNightFgColor'].forEach((k) => {
    assert.ok(COLOR_KEYS.indexOf(k) !== -1, k + ' must be sent as a colour');
  });
});

test('the removed SettingShowBatteryPct is no longer sent', () => {
  assert.strictEqual(STRAIGHT_THROUGH_KEYS.indexOf('SettingShowBatteryPct'), -1);
});

test('the weather settings and message keys are gone (weather is the Weather plugin now)', () => {
  const removed = ['SettingUseMetric', 'SettingPrecipUnit', 'weather_loc_mode', 'weather_loc', 'weather_loc_lat',
    'weather_loc_lng', 'weather_datasource'];
  const items = flattenConfig(configArr);
  removed.forEach((k) => {
    assert.strictEqual(STRAIGHT_THROUGH_KEYS.indexOf(k), -1, k + ' must not be sent');
    assert.ok(!items.some((i) => i && i.messageKey === k), k + ' must not be in the config');
  });
  const keys = require('../package.json').pebble.messageKeys;
  ['WeatherCondition', 'WeatherTemperature', 'WeatherForecastCondition', 'WeatherForecastHighTemp',
    'WeatherForecastLowTemp', 'WeatherUVIndex', 'WeatherStationName', 'WeatherRainMax', 'SettingUseMetric',
    'SettingPrecipUnit'].forEach((k) => assert.strictEqual(keys.indexOf(k), -1, k + ' must not be a message key'));
});

test('message keys: the test hooks and the plugin keys end the list', () => {
  const keys = require('../package.json').pebble.messageKeys;
  // TestDate and TestSeconds (emulator test hooks) and SettingMovingCentre were appended after the rain keys
  // (removed with the built-in weather); PluginData and the PluginIcon* keys (one bitmap per message) after them.
  assert.deepStrictEqual(keys.slice(-10),
    ['TestDate', 'TestSeconds', 'SettingMovingCentre',
      'SettingMinuteOffscreen', 'PluginData', 'PluginIconSlot', 'PluginIconWidth',
      'PluginIconHeight', 'PluginIconPalette', 'PluginIconPixels']);
});

test('the package no longer asks for weather data: no FMI / Open-Meteo domains, no location capability; Location stays', () => {
  const pebble = require('../package.json').pebble;
  const internet = pebble.usesPermissions.find((p) => p && p.name === 'Internet');
  assert.ok(internet);
  const domains = internet.parameters.domains;
  assert.ok(!domains.some((d) => /fmi|open-meteo/.test(d)), 'weather domains removed');
  assert.ok(pebble.capabilities.indexOf('location') === -1, 'location capability removed');
  assert.ok(pebble.usesPermissions.indexOf('Location') !== -1,
    'the Location permission stays: the phone app\'s Weather plugin (callerPermissions Location) needs it');
  // the weather icons are gone too, except CLEAR_NIGHT.pdc which HEALTH_DEEP_SLEEP uses
  const names = pebble.resources.media.map((m) => m.name);
  assert.ok(!names.some((n) => /^WEATHER_/.test(n)));
  assert.ok(pebble.resources.media.some((m) => m.name === 'HEALTH_DEEP_SLEEP' && m.file === 'data/CLEAR_NIGHT.pdc'));
});

test('SettingMovingCentre is a toggle, ON by default, sent straight through', () => {
  const it = flattenConfig(configArr).find((i) => i && i.messageKey === 'SettingMovingCentre');
  assert.ok(it, 'SettingMovingCentre must be in the config');
  assert.strictEqual(it.type, 'toggle');
  assert.strictEqual(it.label, 'Moving clock centre');
  assert.strictEqual(it.defaultValue, true);
  assert.ok(STRAIGHT_THROUGH_KEYS.indexOf('SettingMovingCentre') !== -1);
});

test('SettingMinuteOffscreen is a toggle, ON (hand runs off the screen) by default, sent straight through', () => {
  const it = flattenConfig(configArr).find((i) => i && i.messageKey === 'SettingMinuteOffscreen');
  assert.ok(it, 'SettingMinuteOffscreen must be in the config');
  assert.strictEqual(it.type, 'toggle');
  assert.strictEqual(it.label, 'Minute hand runs off the screen');
  assert.strictEqual(it.defaultValue, true);
  assert.ok(STRAIGHT_THROUGH_KEYS.indexOf('SettingMinuteOffscreen') !== -1);
});

// Every key sent to the watch is a declared message key (the C side reads MESSAGE_KEY_*). The
// electricity settings are phone-only since 2.0 (they configure Aika's plugin, plugin_config.ts):
// they must be neither sent nor declared.
test('straight-through keys are all declared messageKeys; the Aika plugin settings are phone-only', () => {
  const pkg = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'package.json'), 'utf8'));
  const declared = new Set(pkg.pebble.messageKeys);
  STRAIGHT_THROUGH_KEYS.forEach((k) => assert.ok(declared.has(k), k + ' must be a declared messageKey'));
  assert.deepStrictEqual(PHONE_ONLY_KEYS, ['SettingElecQuietStart', 'SettingElecQuietEnd', 'SettingElecCheapFactorPct']);
  PHONE_ONLY_KEYS.forEach((k) => {
    assert.ok(!STRAIGHT_THROUGH_KEYS.includes(k) && !declared.has(k), k);
  });
});

test('restoreRetiredKeys puts the retired keys back after a Clay save dropped them (the alarm migration reads them)', () => {
  const { restoreRetiredKeys } = require('../src/pkjs/config_send_keys');
  const before = JSON.stringify({ SettingBtWarnBorder: true, SettingFallbackColumn: '1', SettingColorTime: '0', Other: 1 });
  const after = JSON.stringify({ SettingColorTime: '5', SettingFallbackColumn: '2' });
  const out = JSON.parse(restoreRetiredKeys(before, after));
  assert.strictEqual(out.SettingBtWarnBorder, true);
  assert.strictEqual(out.SettingFallbackColumn, '2', 'a key the save still has is not overwritten');
  assert.strictEqual(out.SettingColorTime, '5');
  assert.strictEqual(out.Other, undefined, 'only the retired keys come back');
  assert.strictEqual(restoreRetiredKeys(before, before), null, 'nothing to restore');
  assert.strictEqual(restoreRetiredKeys('{oops', after), null);
  assert.strictEqual(restoreRetiredKeys(null, after), null);
});
