// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

const test = require('node:test');
const assert = require('node:assert');
const { scrubTuya } = require('../src/pkjs/tuya_scrub');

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
    TuyaList: [1], TuyaLedList: [2], WidgetList: [{ id: 7 }], SettingPollIntervalMin: 30 };
  withStorage({ 'clay-settings': JSON.stringify(clay) }, (data) => {
    scrubTuya();
    assert.deepStrictEqual(JSON.parse(data['clay-settings']), { WidgetList: [{ id: 7 }], SettingPollIntervalMin: 30 });
  });
});

test('removes the tuya localStorage keys and leaves others alone', () => {
  const init = { disable_tuya: 'no', tuya_last_sent: 'x', tuya_leds_last_sent: 'x', tuya_last_fetch: '1',
    'tuya-catalog': '{}', 'tuya-token': 't', disable_weather: 'no' };
  withStorage(init, (data) => {
    scrubTuya();
    assert.deepStrictEqual(Object.keys(data), ['disable_weather']);
  });
});

test('is idempotent and tolerates missing or unparsable clay-settings', () => {
  withStorage({}, (data) => { scrubTuya(); scrubTuya(); assert.deepStrictEqual(data, {}); });
  withStorage({ 'clay-settings': '{bad' }, (data) => { scrubTuya(); assert.strictEqual(data['clay-settings'], '{bad'); });
  withStorage({ 'clay-settings': '{"A":1}' }, (data) => { scrubTuya(); scrubTuya(); assert.strictEqual(data['clay-settings'], '{"A":1}'); });
});
