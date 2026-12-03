// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

const test = require('node:test');
const assert = require('node:assert');
const { scrubLegacy } = require('../src/pkjs/legacy_scrub');

function withStorage(initial, fn) {
  const data = Object.assign({}, initial);
  global.window = { localStorage: {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
  } };
  try { fn(data); } finally { delete global.window; }
}

test('removes the Tuya keys from clay-settings and keeps the rest', () => {
  const clay = { TuyaAccessId: 'a', TuyaAccessSecret: 's', TuyaRegion: 'eu', TuyaCatalog: '{}',
    TuyaList: [1], TuyaLedList: [2], WidgetList: [{ id: 7 }], SettingHourlyVibe: 1 };
  withStorage({ 'clay-settings': JSON.stringify(clay) }, (data) => {
    scrubLegacy();
    assert.deepStrictEqual(JSON.parse(data['clay-settings']), { WidgetList: [{ id: 7 }], SettingHourlyVibe: 1 });
  });
});

test('removes the tuya localStorage keys and leaves others alone', () => {
  const init = { disable_tuya: 'no', tuya_last_sent: 'x', tuya_leds_last_sent: 'x', tuya_last_fetch: '1',
    'tuya-catalog': '{}', 'tuya-token': 't', disable_plugins: 'no' };
  withStorage(init, (data) => {
    scrubLegacy();
    assert.deepStrictEqual(Object.keys(data), ['disable_plugins']);
  });
});

test('removes the weather clay keys and localStorage keys', () => {
  const clay = { SettingUseMetric: 1, SettingPrecipUnit: 0, weather_loc_mode: 'manual', weather_loc: 'x',
    weather_loc_lat: '1', weather_loc_lng: '2', weather_datasource: 'fmi', SettingHourlyVibe: 1 };
  const init = { 'clay-settings': JSON.stringify(clay), disable_weather: 'no', weather_loc: 'x', weather_loc_lat: '1',
    weather_loc_lng: '2', weather_datasource: 'fmi', weather_api_key: '', weather_last_sent: 'x',
    weather_loc_cache_time: '1', disable_plugins: 'yes' };
  withStorage(init, (data) => {
    scrubLegacy();
    assert.deepStrictEqual(JSON.parse(data['clay-settings']), { SettingHourlyVibe: 1 });
    assert.deepStrictEqual(Object.keys(data).sort(), ['clay-settings', 'disable_plugins']);
  });
});

test('is idempotent and tolerates missing or unparsable clay-settings', () => {
  withStorage({}, (data) => { scrubLegacy(); scrubLegacy(); assert.deepStrictEqual(data, {}); });
  withStorage({ 'clay-settings': '{bad' }, (data) => { scrubLegacy(); assert.strictEqual(data['clay-settings'], '{bad'); });
  withStorage({ 'clay-settings': '{"A":1}' }, (data) => { scrubLegacy(); scrubLegacy(); assert.strictEqual(data['clay-settings'], '{"A":1}'); });
});

test('removes the electricity plugin settings and cache (the source moved to a separate plugin); idempotent', () => {
  const clay = { SettingElecQuietStart: '23', SettingElecQuietEnd: '7', SettingElecCheapFactorPct: '70',
    elec_cheap_floor: '2.0', elec_cheap_ceiling: '8.0', SettingNightRotationStart: 22, SettingHourlyVibe: 1 };
  withStorage({ 'clay-settings': JSON.stringify(clay), aika_elec_cache: '{}', aika_crypto_cache: '{}' }, (data) => {
    scrubLegacy();
    assert.deepStrictEqual(JSON.parse(data['clay-settings']), { SettingNightRotationStart: 22, SettingHourlyVibe: 1 });
    assert.deepStrictEqual(Object.keys(data).sort(), ['clay-settings']);
    const snap = JSON.stringify(data);
    scrubLegacy();
    assert.strictEqual(JSON.stringify(data), snap);
  });
});

test('removes the crypto / currency settings, caches and flags of Aika\'s former plugin; idempotent', () => {
  const clay = { CryptoList: [{ wid: 200 }], CurrencyList: [{ wid: 216 }], WidgetList: [{ id: 0, font: 31 }] };
  const init = { 'clay-settings': JSON.stringify(clay), aika_crypto_cache: '{}', aika_currency_cache: '{}', aika_plugin_config: '{}',
    disable_btc: 'no', disable_crypto: 'no', disable_xmr: 'yes', disable_eurusd: 'no', plugin_selections: '[]' };
  withStorage(init, (data) => {
    scrubLegacy();
    assert.deepStrictEqual(JSON.parse(data['clay-settings']), { WidgetList: [{ id: 0, font: 31 }] });
    assert.deepStrictEqual(Object.keys(data).sort(), ['clay-settings', 'plugin_selections']);
    const snap = JSON.stringify(data);
    scrubLegacy();
    assert.strictEqual(JSON.stringify(data), snap);
  });
});

test('removes the retired Data refresh interval key (the phone derives the poll interval per plugin widget now)', () => {
  withStorage({ 'clay-settings': JSON.stringify({ SettingPollIntervalMin: 30, SettingHourlyVibe: 1 }) }, (data) => {
    scrubLegacy();
    assert.deepStrictEqual(JSON.parse(data['clay-settings']), { SettingHourlyVibe: 1 });
  });
});
