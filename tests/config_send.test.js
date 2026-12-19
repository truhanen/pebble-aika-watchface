// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// config_send.ts: the config dict goes to the watch in messages that each fit its 1400-byte inbox
// (src/c/messaging.c app_message_open): settings + lists + alarms first, WidgetHeaders after message 1 was delivered.
const { test } = require('node:test');
const assert = require('node:assert');
const { splitConfigDict, sendConfigDict, dictBytes, NO_HEADERS, NO_GFX, WATCH_INBOX_BYTES } = require('../src/pkjs/config_send');
const { STRAIGHT_THROUGH_KEYS, COLOR_KEYS } = require('../src/pkjs/config_send_keys');
const { buildConfigDict } = require('../src/pkjs/config_dict');

const bytes = (n) => Array.from({ length: n }, (_, i) => i & 0xff);

test('split: headers leave message 1; lists without headers are followed by the explicit NO_HEADERS', () => {
  const d = { SettingLanguageID: 1, SettingWidgetList: [1], WidgetHeaders: [1, 0, 0, 1, 65] };
  assert.deepStrictEqual(splitConfigDict(d), [{ SettingLanguageID: 1, SettingWidgetList: [1] }, { WidgetHeaders: [1, 0, 0, 1, 65] }, { WidgetGfx: NO_GFX }]);
  const n = splitConfigDict({ SettingWidgetList: [1], WidgetAlarms: [1] });
  assert.deepStrictEqual(n, [{ SettingWidgetList: [1], WidgetAlarms: [1] }, { WidgetHeaders: NO_HEADERS }, { WidgetGfx: NO_GFX }]);
  assert.ok(NO_HEADERS.length < 4, 'shorter than one record: the watch reads it as none');
  assert.ok(NO_GFX.length < 13, 'shorter than one WidgetGfx record: the watch reads it as none');
});

test('split: a settings-only change is one message with no headers; a lone WidgetHeaders stays alone', () => {
  assert.deepStrictEqual(splitConfigDict({ SettingHourlyVibe: 1 }), [{ SettingHourlyVibe: 1 }]);
  assert.deepStrictEqual(splitConfigDict({ WidgetHeaders: [1, 2, 3, 4, 5] }), [{ WidgetHeaders: [1, 2, 3, 4, 5] }]);
  assert.deepStrictEqual(splitConfigDict({ WidgetGfx: [1, 2, 3] }), [{ WidgetGfx: [1, 2, 3] }]);
});

test('split: WidgetGfx has its own message after the headers; lists with records but no headers still get NO_HEADERS first', () => {
  const g = bytes(13);
  assert.deepStrictEqual(splitConfigDict({ SettingWidgetList: [1], WidgetHeaders: [1, 0, 0, 1, 65], WidgetGfx: g }),
    [{ SettingWidgetList: [1] }, { WidgetHeaders: [1, 0, 0, 1, 65] }, { WidgetGfx: g }]);
  assert.deepStrictEqual(splitConfigDict({ SettingWidgetList: [1], WidgetGfx: g }),
    [{ SettingWidgetList: [1] }, { WidgetHeaders: NO_HEADERS }, { WidgetGfx: g }]);
});

test('sendConfigDict: one at a time, message 2 only after message 1 was delivered; ok after the last; fail once and stop', () => {
  const log = [];
  const pend = [];
  const now = (fn) => fn();   // the retry timer, synchronous
  const send = (m, ok, fail) => { log.push(Object.keys(m)); pend.push({ ok, fail }); };
  let oks = 0, fails = 0;
  sendConfigDict({ SettingWidgetList: [1], WidgetHeaders: [1, 0, 0, 1, 65] }, send, () => { oks++; }, () => { fails++; }, now);
  assert.strictEqual(log.length, 1);
  assert.strictEqual(oks, 0);
  pend[0].ok();
  assert.strictEqual(log.length, 2);
  assert.deepStrictEqual(log[1], ['WidgetHeaders']);
  assert.strictEqual(oks, 0);
  pend[1].ok();
  assert.strictEqual(log.length, 3);
  assert.deepStrictEqual(log[2], ['WidgetGfx']);
  assert.strictEqual(oks, 0);
  pend[2].ok();
  assert.strictEqual(oks, 1);
  // message 1 fails: no headers message, fail once
  log.length = 0; pend.length = 0;
  sendConfigDict({ SettingWidgetList: [1], WidgetHeaders: [1, 0, 0, 1, 65] }, send, () => { oks++; }, () => { fails++; }, now);
  pend[0].fail(); pend[1].fail(); pend[2].fail();   // 1 + 2 retries
  assert.strictEqual(log.length, 3);
  assert.deepStrictEqual([oks, fails], [1, 1]);
  // message 2 fails: fail once
  log.length = 0; pend.length = 0;
  sendConfigDict({ SettingWidgetList: [1] }, send, () => { oks++; }, () => { fails++; }, now);
  pend[0].ok(); pend[1].fail(); pend[2].fail(); pend[3].fail();
  assert.deepStrictEqual([oks, fails], [1, 2]);
});

test('worst case: every settings key + three 64-byte lists + 48 alarms (480 B) fits the 1400-byte inbox; headers (960 B) alone too', () => {
  const dict = {};
  COLOR_KEYS.forEach((k) => { dict[k] = 0xffffff; });
  STRAIGHT_THROUGH_KEYS.forEach((k) => { dict[k] = 1; });
  dict.SettingAltClockName = 'ABCD';
  dict.SettingDecimalSep = ',';
  dict.SettingPollIntervalMin = 240;
  dict.SettingCenterWidgetList = bytes(64);
  dict.SettingWidgetList = bytes(64);
  dict.SettingRightWidgetList = bytes(64);
  dict.WidgetAlarms = bytes(48 * 10);
  dict.WidgetHeaders = bytes(48 * 20);
  dict.WidgetGfx = bytes(16 * 13);
  const msgs = splitConfigDict(dict);
  assert.strictEqual(msgs.length, 3);
  const [m1, m2, m3] = msgs;
  const s1 = dictBytes(m1), s2 = dictBytes(m2), s3 = dictBytes(m3);
  assert.ok(s3 < WATCH_INBOX_BYTES, 'message 3 is ' + s3);
  console.log('worst case message 1: ' + s1 + ' bytes, message 2: ' + s2 + ' bytes (inbox ' + WATCH_INBOX_BYTES + ')');
  assert.ok(s1 < WATCH_INBOX_BYTES, 'message 1 is ' + s1);
  assert.ok(s2 < WATCH_INBOX_BYTES, 'message 2 is ' + s2);
  assert.ok(dictBytes(dict) > WATCH_INBOX_BYTES, 'unsplit it would not fit (' + dictBytes(dict) + ')');
});

test('buildConfigDict + split: a built dict yields message 1 without headers', () => {
  const store = { m: {}, getItem(k) { return k in this.m ? this.m[k] : null; }, setItem(k, v) { this.m[k] = String(v); } };
  const s = { WidgetList: [{ id: 10, font: 31, ident: 'icon', header: { parts: ['name'], font: 0 } }], WidgetListCenter: [], WidgetListRight: [] };
  const dict = buildConfigDict(s, store, () => 30, () => {});
  const msgs = splitConfigDict(dict);
  assert.strictEqual(msgs.length, 3);
  assert.strictEqual(msgs[0].WidgetHeaders, undefined);
  assert.ok(Array.isArray(msgs[1].WidgetHeaders));
  assert.deepStrictEqual(msgs[2], { WidgetGfx: NO_GFX });
});

test('sendConfigDict: a transient failure is retried after a delay and then goes on', () => {
  const log = [], pend = [], waits = [];
  const send = (m, ok, fail) => { log.push(Object.keys(m)); pend.push({ ok, fail }); };
  let oks = 0, fails = 0;
  sendConfigDict({ SettingWidgetList: [1], WidgetHeaders: [1, 0, 0, 1, 65] }, send, () => { oks++; }, () => { fails++; }, (fn, ms) => waits.push({ fn, ms }));
  pend[0].fail();
  assert.strictEqual(log.length, 1, 'not at once');
  assert.strictEqual(waits.length, 1);
  assert.ok(waits[0].ms > 0);
  waits[0].fn();
  assert.strictEqual(log.length, 2);
  assert.deepStrictEqual(log[1], log[0], 'the same message again');
  pend[1].ok();
  assert.deepStrictEqual(log[2], ['WidgetHeaders']);
  pend[2].ok();
  assert.deepStrictEqual(log[3], ['WidgetGfx']);
  pend[3].ok();
  assert.deepStrictEqual([oks, fails], [1, 0]);
});

test('dictBytes: a string counts its UTF-8 bytes', () => {
  assert.strictEqual(dictBytes({ A: 'abc' }), 1 + 7 + 4);
  assert.strictEqual(dictBytes({ A: '\u00e4\u20ac' }), 1 + 7 + 5 + 1);   // 2 + 3 bytes + NUL
  assert.strictEqual(dictBytes({ A: '\ud83d\ude00' }), 1 + 7 + 4 + 1);   // a surrogate pair = 4 bytes
});
