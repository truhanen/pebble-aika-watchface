// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Live config, the PKJS side: the 'configmessage' handler (live_config.ts) applies the page's settings
// through the SAME path as a Save (config_dict.ts / index.ts), sends only what changed, one message at a
// time, and answers through e.respond. (The page side: tests/config_clay_custom.test.js.)
const { test } = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const { changedKeys, createLiveConfig, LIVE_MESSAGE_TYPE } = require('../src/pkjs/live_config');
const { buildConfigDict, flattenClayValues } = require('../src/pkjs/config_dict');
const { splitConfigDict, CONFIG_GROUP_KEYS, NO_GFX } = require('../src/pkjs/config_send');

/***** live_config.ts, with fake deps *****/

function makeLive(opts) {
  opts = opts || {};
  const log = { applied: [], sent: [], refreshed: [], noted: [] };
  let sels = 'a';
  const pend = [];
  const deps = {
    apply(response) {
      log.applied.push(response);
      const s = JSON.parse(response);
      if (s.boom) { throw new Error('boom'); }
      if (s.sel !== undefined) { sels = s.sel; }
      return Object.assign({ SettingWidgetList: [1], SettingCenterWidgetList: [2], SettingRightWidgetList: [3] }, s.dict || {});
    },
    selections: () => sels,
    send(dict, ok, fail) { log.sent.push(dict); pend.push({ ok, fail }); if (!opts.manual) { pend.pop().ok(); } },
    sent(d) { log.noted.push(d); },
    refresh(force) { log.refreshed.push(force); },
    log() {},
  };
  const live = createLiveConfig(deps);
  const msg = (settings) => ({ type: LIVE_MESSAGE_TYPE, settings });
  const replies = [];
  const go = (settings) => live.handle(msg(settings), (r) => replies.push(r));
  return { live, log, pend, replies, go };
}

test('changedKeys: no baseline sends everything; the lists + alarms + headers go together; other keys one by one', () => {
  const d = { A: 1, B: 2, SettingWidgetList: [1], SettingCenterWidgetList: [2], SettingRightWidgetList: [3], WidgetAlarms: [9] };
  assert.strictEqual(changedKeys(d, null), d);
  assert.deepStrictEqual(changedKeys(d, JSON.parse(JSON.stringify(d))), {});
  assert.deepStrictEqual(changedKeys(Object.assign({}, d, { B: 3 }), d), { B: 3 });
  // the alarms went away: the lists must go too, or the watch would keep the old alarms
  const noAlarms = Object.assign({}, d); delete noAlarms.WidgetAlarms;
  assert.deepStrictEqual(changedKeys(noAlarms, d), { SettingWidgetList: [1], SettingCenterWidgetList: [2], SettingRightWidgetList: [3] });
  assert.deepStrictEqual(changedKeys(Object.assign({}, d, { SettingWidgetList: [5] }), d),
    { SettingWidgetList: [5], SettingCenterWidgetList: [2], SettingRightWidgetList: [3], WidgetAlarms: [9] });
});

test('a list change that leaves the per-row tables as they are still sends them: a bar stays a bar', () => {
  // sending lists without a table's key means "none": the watch would clear its bars / graphs, reveal and unit records
  const tables = { WidgetHeaders: [0, 1, 0, 1, 65], WidgetGfx: [1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], WidgetReveal: [0, 1, 1], WidgetUnits: [0, 1, 1, 65] };
  const d = Object.assign({ SettingWidgetList: [10, 1], SettingCenterWidgetList: [2], SettingRightWidgetList: [3] }, tables);
  // Beside value Icon -> Nothing (or a font): only the list bytes change
  const diff = changedKeys(Object.assign({}, d, { SettingWidgetList: [10, 0] }), d);
  const msg = Object.assign.apply(null, [{}].concat(splitConfigDict(diff)));
  Object.keys(tables).forEach((k) => { assert.deepStrictEqual(msg[k], tables[k], k); });
  // the last bar became a number, the list bytes are the same: the "none" payload goes
  const noBar = Object.assign({}, d); delete noBar.WidgetGfx;
  assert.deepStrictEqual(Object.assign.apply(null, [{}].concat(splitConfigDict(changedKeys(noBar, d)))).WidgetGfx, NO_GFX);
  assert.deepStrictEqual(CONFIG_GROUP_KEYS.slice(-4), Object.keys(tables));
});

test('a live message is applied, answered ok and sent in full the first time, then only the changes', () => {
  const t = makeLive();
  t.go({ dict: { SettingHourlyVibe: 1, SettingLanguageID: 2 } });
  assert.deepStrictEqual(t.replies, [{ ok: true }]);
  assert.deepStrictEqual(Object.keys(t.log.sent[0]).sort(), ['SettingCenterWidgetList', 'SettingHourlyVibe', 'SettingLanguageID', 'SettingRightWidgetList', 'SettingWidgetList']);
  t.go({ dict: { SettingHourlyVibe: 0, SettingLanguageID: 2 } });
  assert.deepStrictEqual(t.log.sent[1], { SettingHourlyVibe: 0 });
  t.go({ dict: { SettingHourlyVibe: 0, SettingLanguageID: 2 } });
  assert.strictEqual(t.log.sent.length, 2, 'nothing changed: nothing sent');
  assert.deepStrictEqual(t.replies.map((r) => r.ok), [true, true, true]);
  assert.strictEqual(t.log.noted.length, 2, 'the Save path bookkeeping (poll interval note) after each delivery');
});

test('plugins are re-fetched forced only when the plugin selections changed', () => {
  const t = makeLive();
  t.go({ dict: { SettingHourlyVibe: 1 } });
  assert.deepStrictEqual(t.log.refreshed, [false]);
  t.go({ dict: { SettingHourlyVibe: 0 }, sel: 'b' });
  assert.deepStrictEqual(t.log.refreshed, [false, true]);
  t.go({ dict: { SettingHourlyVibe: 1 }, sel: 'b' });
  assert.deepStrictEqual(t.log.refreshed, [false, true, false]);
});

test('one send at a time: the latest settings win, the earlier in-between ones are stored but not sent', () => {
  const t = makeLive({ manual: true });
  t.go({ dict: { SettingHourlyVibe: 1 } });
  t.go({ dict: { SettingHourlyVibe: 2 }, sel: 'x' });
  t.go({ dict: { SettingHourlyVibe: 3 } });
  assert.strictEqual(t.log.applied.length, 3, 'every message is applied (stored) at once');
  assert.strictEqual(t.log.sent.length, 1, 'but only one is in flight');
  t.pend.shift().ok();
  assert.strictEqual(t.log.sent.length, 2);
  assert.deepStrictEqual(t.log.sent[1], { SettingHourlyVibe: 3 }, 'the latest, as a diff against the first');
  t.pend.shift().ok();
  assert.deepStrictEqual(t.log.refreshed, [false, true], 'the selection change of the skipped message still forces the refresh');
});

test('a failed send: the next message sends everything again (the watch may have missed keys)', () => {
  const t = makeLive({ manual: true });
  t.go({ dict: { SettingHourlyVibe: 1 } });
  t.pend.shift().fail();
  t.go({ dict: { SettingHourlyVibe: 1 } });
  assert.strictEqual(t.log.sent.length, 2);
  assert.ok('SettingWidgetList' in t.log.sent[1]);
});

test('the Save path baseline: noteSent makes the next live message a diff, noteFailed resets it', () => {
  const t = makeLive();
  t.live.noteSent({ SettingHourlyVibe: 1, SettingWidgetList: [1], SettingCenterWidgetList: [2], SettingRightWidgetList: [3] });
  t.go({ dict: { SettingHourlyVibe: 1 } });
  assert.strictEqual(t.log.sent.length, 0);
  t.live.noteFailed();
  t.go({ dict: { SettingHourlyVibe: 1 } });
  assert.strictEqual(t.log.sent.length, 1);
});

test('bad messages and a throwing apply are answered with an error and send nothing', () => {
  const t = makeLive();
  t.live.handle(null, (r) => t.replies.push(r));
  t.live.handle({ type: 'other', settings: {} }, (r) => t.replies.push(r));
  t.live.handle({ type: LIVE_MESSAGE_TYPE }, (r) => t.replies.push(r));
  t.go({ boom: true });
  assert.deepStrictEqual(t.replies.map((r) => r.ok), [false, false, false, false]);
  assert.strictEqual(t.log.sent.length, 0);
});

/***** the real index.ts: the same apply path as Save *****/

function loadIndex(init) {
  const ls = Object.assign({ alarms_migrated: '1', alarm_place_pushed: '1', bt_rune_migrated: '1' }, init);
  const handlers = {};
  const sent = [];
  global.window = { localStorage: { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } } };
  global.Pebble = {
    addEventListener(type, cb) { handlers[type] = cb; },
    sendAppMessage(msg, ok, err) { sent.push({ msg, ok, err }); },
    openURL() {}, subscribeToSource: undefined,
  };
  // Clay's real getSettings: parse, flatten into clay-settings, return the raw shape
  class FakeClay {
    registerComponent() {}
    generateUrl() { return 'u'; }
    getSettings(response) {
      const settings = JSON.parse(response.match(/^\{/) ? response : decodeURIComponent(response));
      const flat = {};
      Object.keys(settings).forEach((k) => { flat[k] = (settings[k] && typeof settings[k] === 'object') ? settings[k].value : settings[k]; });
      ls['clay-settings'] = JSON.stringify(flat);
      return settings;
    }
  }
  const origLoad = Module._load;
  Module._load = function (request) { return request === 'pebble-clay' ? FakeClay : origLoad.apply(this, arguments); };
  const file = require.resolve('../src/pkjs/index');
  delete require.cache[file];
  try { require(file); } finally { Module._load = origLoad; }
  return { ls, handlers, sent };
}

const settingsOf = (vibe) => ({
  SettingHourlyVibe: { value: vibe }, SettingLanguageID: { value: '2' }, SettingColorBG: { value: 0x112233 },
  WidgetList: { value: [{ id: 10, font: 31, ident: 'icon' }] }, WidgetListCenter: { value: [] }, WidgetListRight: { value: [] },
});

test('index: a live message goes through the Save apply: same watch dict, stored settings, respond ok', () => {
  const save = loadIndex({});
  save.handlers.webviewclosed({ response: encodeURIComponent(JSON.stringify(settingsOf(true))) });
  assert.strictEqual(save.sent.length, 1, 'the tables are packed into message 1 (config_send.ts)');
  const saveDict = Object.assign({}, save.sent[0].msg);

  const p = loadIndex({});
  const replies = [];
  p.handlers.configmessage({ data: { type: LIVE_MESSAGE_TYPE, settings: settingsOf(true) }, respond: (r) => replies.push(r) });
  assert.deepStrictEqual(replies, [{ ok: true }]);
  assert.strictEqual(p.sent.length, 1);
  assert.deepStrictEqual(p.sent[0].msg, saveDict);
  assert.deepStrictEqual([saveDict.WidgetHeaders, saveDict.WidgetGfx, saveDict.WidgetReveal, saveDict.WidgetUnits], [[0], [0], [0], [0]]);
  assert.strictEqual(JSON.parse(p.ls['clay-settings']).SettingLanguageID, '2', 'stored where Clay stores it');
  assert.strictEqual(p.ls.disable_plugins, 'yes');
  assert.strictEqual(p.ls.plugin_selections, save.ls.plugin_selections);
  assert.strictEqual(saveDict.SettingColorBG, 0x112233);
  // delivered: the next change goes alone
  p.sent[0].ok();
  p.handlers.configmessage({ data: { type: LIVE_MESSAGE_TYPE, settings: settingsOf(false) }, respond: (r) => replies.push(r) });
  assert.deepStrictEqual(Object.keys(p.sent[1].msg), ['SettingHourlyVibe']);
  assert.deepStrictEqual(replies, [{ ok: true }, { ok: true }]);
});

test('index: the live message keeps the stored plugin catalogue (the page leaves it out)', () => {
  const p = loadIndex({ 'clay-settings': JSON.stringify({ PluginCatalog: '{"v":1}' }) });
  p.handlers.configmessage({ data: { type: LIVE_MESSAGE_TYPE, settings: settingsOf(true) }, respond() {} });
  assert.strictEqual(JSON.parse(p.ls['clay-settings']).PluginCatalog, '{"v":1}');
});

test('index: an unknown or empty configmessage is answered with an error; a missing respond does not throw', () => {
  const p = loadIndex({});
  const replies = [];
  p.handlers.configmessage({ data: { type: 'x' }, respond: (r) => replies.push(r) });
  p.handlers.configmessage({ data: null, respond: (r) => replies.push(r) });
  p.handlers.configmessage({ data: { type: 'x' } });
  assert.deepStrictEqual(replies.map((r) => r.ok), [false, false]);
  assert.strictEqual(p.sent.length, 0);
});

test('config_dict: flattenClayValues unwraps { value } and keeps bare values', () => {
  assert.deepStrictEqual(flattenClayValues({ a: { value: 1, precision: 2 }, b: 3, c: null }), { a: 1, b: 3, c: null });
  const store = { m: {}, getItem(k) { return k in this.m ? this.m[k] : null; }, setItem(k, v) { this.m[k] = String(v); } };
  const d = buildConfigDict({ SettingHourlyVibe: true, SettingColorBG: '0x0000FF', WidgetList: [] }, store, () => 7, () => {});
  assert.strictEqual(d.SettingHourlyVibe, 1);
  assert.strictEqual(d.SettingColorBG, 255);
  assert.strictEqual(d.SettingPollIntervalMin, 7);
});
