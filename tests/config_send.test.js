// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// config_send.ts: the config dict goes to the watch in messages that each fit its 1400-byte inbox
// (src/c/messaging.c app_message_open): settings + lists + alarms first, WidgetHeaders after message 1 was delivered.
const { test } = require('node:test');
const assert = require('node:assert');
const { splitConfigDict, sendConfigDict, dictBytes, NO_HEADERS, NO_GFX, NO_REVEAL, NO_UNITS, WATCH_INBOX_BYTES, PACK_LIMIT } = require('../src/pkjs/config_send');
const { STRAIGHT_THROUGH_KEYS, COLOR_KEYS } = require('../src/pkjs/config_send_keys');
const { buildConfigDict } = require('../src/pkjs/config_dict');

const bytes = (n) => Array.from({ length: n }, (_, i) => i & 0xff);

test('split: small tables ride in message 1; lists without a table get its explicit "none" payload', () => {
  const d = { SettingLanguageID: 1, SettingWidgetList: [1], WidgetHeaders: [1, 0, 0, 1, 65] };
  assert.deepStrictEqual(splitConfigDict(d), [{ SettingLanguageID: 1, SettingWidgetList: [1], WidgetHeaders: [1, 0, 0, 1, 65], WidgetGfx: NO_GFX, WidgetReveal: NO_REVEAL, WidgetUnits: NO_UNITS }]);
  const n = splitConfigDict({ SettingWidgetList: [1], WidgetAlarms: [1] });
  assert.deepStrictEqual(n, [{ SettingWidgetList: [1], WidgetAlarms: [1], WidgetHeaders: NO_HEADERS, WidgetGfx: NO_GFX, WidgetReveal: NO_REVEAL, WidgetUnits: NO_UNITS }]);
  assert.ok(NO_HEADERS.length < 4, 'shorter than one record: the watch reads it as none');
  assert.ok(NO_GFX.length < 13, 'shorter than one WidgetGfx record: the watch reads it as none');
  assert.ok(NO_REVEAL.length < 3, 'shorter than one WidgetReveal record: the watch reads it as none');
  assert.ok(NO_UNITS.length < 4, 'shorter than one WidgetUnits record: the watch reads it as none');
});

test('split: a settings-only change is one message with no tables; lone tables stay (packed together when they fit)', () => {
  assert.deepStrictEqual(splitConfigDict({ SettingHourlyVibe: 1 }), [{ SettingHourlyVibe: 1 }]);
  assert.deepStrictEqual(splitConfigDict({ WidgetHeaders: [1, 2, 3, 4, 5] }), [{ WidgetHeaders: [1, 2, 3, 4, 5] }]);
  assert.deepStrictEqual(splitConfigDict({ WidgetGfx: [1, 2, 3] }), [{ WidgetGfx: [1, 2, 3] }]);
  assert.deepStrictEqual(splitConfigDict({ WidgetHeaders: [1, 2, 3, 4], WidgetReveal: [0, 0, 1] }), [{ WidgetHeaders: [1, 2, 3, 4], WidgetReveal: [0, 0, 1] }]);
});

test('split: a table that does not fit starts the next message; a later small one goes into the first message with room (first fit)', () => {
  const msgs = splitConfigDict({ SettingWidgetList: bytes(200), WidgetHeaders: bytes(1200), WidgetGfx: bytes(13), WidgetReveal: bytes(3) });
  assert.strictEqual(msgs.length, 2);
  assert.deepStrictEqual(Object.keys(msgs[0]), ['SettingWidgetList', 'WidgetGfx', 'WidgetReveal', 'WidgetUnits']);
  assert.deepStrictEqual(Object.keys(msgs[1]), ['WidgetHeaders']);
  msgs.forEach((m) => assert.ok(dictBytes(m) <= PACK_LIMIT));
});

test('sendConfigDict: one at a time, the next message only after the one before was delivered; ok after the last; fail once and stop', () => {
  const log = [];
  const pend = [];
  const now = (fn) => fn();   // the retry timer, synchronous
  const send = (m, ok, fail) => { log.push(Object.keys(m)); pend.push({ ok, fail }); };
  let oks = 0, fails = 0;
  const dict = { SettingWidgetList: bytes(64), WidgetHeaders: bytes(1330), WidgetGfx: bytes(13) };   // 2 messages: lists + gfx + none-reveal, then headers
  sendConfigDict(dict, send, () => { oks++; }, () => { fails++; }, now);
  assert.strictEqual(log.length, 1);
  assert.deepStrictEqual(log[0], ['SettingWidgetList', 'WidgetGfx', 'WidgetReveal', 'WidgetUnits']);
  assert.strictEqual(oks, 0);
  pend[0].ok();
  assert.strictEqual(log.length, 2);
  assert.deepStrictEqual(log[1], ['WidgetHeaders']);
  assert.strictEqual(oks, 0);
  pend[1].ok();
  assert.strictEqual(oks, 1);
  // message 1 fails (1 + 2 retries): the second is not sent, fail once
  log.length = 0; pend.length = 0;
  sendConfigDict(dict, send, () => { oks++; }, () => { fails++; }, now);
  pend[0].fail(); pend[1].fail(); pend[2].fail();
  assert.strictEqual(log.length, 3);
  assert.deepStrictEqual([oks, fails], [1, 1]);
  // message 2 fails: fail once
  log.length = 0; pend.length = 0;
  sendConfigDict(dict, send, () => { oks++; }, () => { fails++; }, now);
  pend[0].ok(); pend[1].fail(); pend[2].fail(); pend[3].fail();
  assert.deepStrictEqual([oks, fails], [1, 2]);
});

test('worst case: every settings key + three 64-byte lists + 48 alarms (480 B) + headers (960 B) + gfx (208 B) + reveal (192 B) + units (672 B): each message under the inbox', () => {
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
  dict.WidgetReveal = bytes(64 * 3);
  dict.WidgetUnits = bytes(48 * 14);
  const msgs = splitConfigDict(dict);
  const sizes = msgs.map(dictBytes);
  console.log('worst case: ' + msgs.length + ' messages of ' + sizes.join(', ') + ' bytes (inbox ' + WATCH_INBOX_BYTES + ')');
  sizes.forEach((n) => assert.ok(n < WATCH_INBOX_BYTES, 'a message is ' + n));
  assert.ok(msgs.length <= 3, 'packed into at most 3 messages (was 4 with a message per table), got ' + msgs.length);
  assert.ok(dictBytes(dict) > WATCH_INBOX_BYTES, 'unsplit it would not fit (' + dictBytes(dict) + ')');
  // every key travels exactly once
  const keys = [].concat(...msgs.map((m) => Object.keys(m)));
  assert.deepStrictEqual(keys.slice().sort(), Object.keys(dict).sort());
});

test('buildConfigDict + split: a built dict is one message carrying the headers and the explicit none payloads', () => {
  const store = { m: {}, getItem(k) { return k in this.m ? this.m[k] : null; }, setItem(k, v) { this.m[k] = String(v); } };
  const s = { WidgetList: [{ id: 10, font: 31, ident: 'icon', header: { parts: ['name'], font: 0 } }], WidgetListCenter: [], WidgetListRight: [] };
  const dict = buildConfigDict(s, store, () => 30, () => {});
  const msgs = splitConfigDict(dict);
  assert.strictEqual(msgs.length, 1);
  assert.ok(Array.isArray(msgs[0].WidgetHeaders));
  assert.deepStrictEqual(msgs[0].WidgetGfx, NO_GFX);
  assert.deepStrictEqual(msgs[0].WidgetReveal, NO_REVEAL);
  assert.deepStrictEqual(msgs[0].WidgetUnits, NO_UNITS);
});

test('sendConfigDict: a transient failure is retried after a delay and then goes on', () => {
  const log = [], pend = [], waits = [];
  const send = (m, ok, fail) => { log.push(Object.keys(m)); pend.push({ ok, fail }); };
  let oks = 0, fails = 0;
  sendConfigDict({ SettingWidgetList: bytes(64), WidgetHeaders: bytes(1330) }, send, () => { oks++; }, () => { fails++; }, (fn, ms) => waits.push({ fn, ms }));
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
  assert.deepStrictEqual([oks, fails], [1, 0]);
});

test('dictBytes: a string counts its UTF-8 bytes', () => {
  assert.strictEqual(dictBytes({ A: 'abc' }), 1 + 7 + 4);
  assert.strictEqual(dictBytes({ A: '\u00e4\u20ac' }), 1 + 7 + 5 + 1);   // 2 + 3 bytes + NUL
  assert.strictEqual(dictBytes({ A: '\ud83d\ude00' }), 1 + 7 + 4 + 1);   // a surrogate pair = 4 bytes
});
