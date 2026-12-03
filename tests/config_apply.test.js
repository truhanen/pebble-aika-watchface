// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// The widget part of a config save / of the auto-push after the 1.x migration (config_apply.ts),
// the migration of the 1.x crypto / currency widgets to rows of Aika's plugin (the electricity ones become Empty),
// and the PKJS entry points that use them (ready push, fresh resubscribe after a save).
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('module');
const { applyWidgetLists, writePluginConfig } = require('../src/pkjs/config_apply');
const { migrateClaySettings } = require('../src/pkjs/plugin_slots_alloc');
const { migrateLegacyEntry, AIKA_PLUGIN } = require('../src/pkjs/config_widget_dialog');
const { parseSelections } = require('../src/pkjs/plugins_parse');
const { PLUGIN_CONFIG_KEY, parsePluginConfig } = require('../src/pkjs/plugin_config');

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
const old = (id, ident, font) => ({ id, ident: ident || 'unit', font: font === undefined ? 31 : font });
const memStore = (init) => { const m = Object.assign({}, init || {}); return { m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };

test('Aika\'s plugin uuid is the app uuid of package.json (one constant)', () => {
  assert.strictEqual(AIKA_PLUGIN, pkg.pebble.uuid);
});

/***** migration table *****/

test('migration: 14 / 18 / 19 (electricity) -> Empty, the font kept', () => {
  [14, 18, 19].forEach((id) => {
    assert.deepStrictEqual(migrateLegacyEntry(old(id, 'unit', 5), []), { id: 0, font: 5 });
  });
});

const spotRow = (plugin, font) => ({ id: 'p', sel: { plugin, category: 'electricity', item: 'spot_price', property: 'price', shape: 'n' }, ident: 'unit', font });

test('migration: a row of Aika\'s own electricity source -> Empty (font kept); any other plugin\'s electricity row is untouched', () => {
  assert.deepStrictEqual(migrateLegacyEntry(spotRow(AIKA_PLUGIN, 7), []), { id: 0, font: 7 });
  const sep = spotRow('3240b8ae-14fb-48ee-a1c0-690bd6dd2bfc', 7);
  assert.strictEqual(migrateLegacyEntry(sep, []), sep);
  const anyPlugin = { id: 'p', sel: { category: 'electricity', item: 'spot_price', property: 'price', shape: 'n' }, ident: 'unit', font: 7 };
  assert.strictEqual(migrateLegacyEntry(anyPlugin, []), anyPlugin);
});

test('migration: electricity -> Empty keeps positions (also in rotating groups), is idempotent, and scrubs nothing else', () => {
  const sep = spotRow('3240b8ae-14fb-48ee-a1c0-690bd6dd2bfc', 31);
  const stored = { WidgetListCenter: [], WidgetList: [old(10, 'icon'), spotRow(AIKA_PLUGIN, 5), old(14, 'unit', 6), sep,
    { rotating: true, interval: 3, members: [old(19), old(10, 'icon')] }], WidgetListRight: [] };
  assert.strictEqual(migrateClaySettings(stored, []), true);
  assert.deepStrictEqual(stored.WidgetList.slice(0, 3).map((e) => [e.id, e.font]), [[10, 31], [0, 5], [0, 6]]);
  assert.strictEqual(stored.WidgetList[3], sep);
  assert.deepStrictEqual(stored.WidgetList[4].members.map((e) => e.id), [0, 10]);
  assert.strictEqual(stored.WidgetList.length, 5);
  assert.strictEqual(migrateClaySettings(stored, []), false, 'idempotent');
});

test('migration: crypto 200..215 and legacy 15/16/17 -> finance/crypto instance String(id) price; currency 216..222 -> finance/currency rate', () => {
  const names = { c: { 200: 'BTC/USD', 15: 'BTC/USD' }, u: { 216: 'EUR/USD' } };
  [15, 16, 17, 200, 215].forEach((id) => {
    const r = migrateLegacyEntry(old(id, 'none'), [], names);
    assert.deepStrictEqual([r.id, r.sel.plugin, r.sel.category, r.sel.item, r.sel.instanceId, r.sel.property, r.sel.shape, r.ident],
      ['p', AIKA_PLUGIN, 'finance', 'crypto', String(id), 'price', 'n', 'none']);
  });
  [216, 222].forEach((id) => {
    const r = migrateLegacyEntry(old(id), [], names);
    assert.deepStrictEqual([r.sel.category, r.sel.item, r.sel.instanceId, r.sel.property], ['finance', 'currency', String(id), 'rate']);
  });
  assert.strictEqual(migrateLegacyEntry(old(200), [], names).sel.label, 'FINANCE Price · BTC/USD');
  assert.strictEqual(migrateLegacyEntry(old(216), [], names).sel.label, 'FINANCE Rate · EUR/USD');
  assert.strictEqual(migrateLegacyEntry(old(217), [], names).sel.label, 'FINANCE Rate', 'no name known: the plain label');
  assert.strictEqual(migrateLegacyEntry(old(223), []).id, 223, 'not an Aika source id: untouched');
});

test('migration: idempotent, inside rotating groups, and an unrelated list is not touched', () => {
  const stored = { WidgetListCenter: [], WidgetList: [old(14), { rotating: true, interval: 3, members: [old(200), old(10, 'icon')] }], WidgetListRight: [old(10, 'icon')],
    CryptoList: [{ wid: 200, coin: 'bitcoin', vs: 'usd', p: 0, t: 0, label: 'BTC' }] };
  assert.strictEqual(migrateClaySettings(stored, []), true);
  assert.strictEqual(stored.WidgetList[0].id, 0);
  assert.strictEqual(stored.WidgetList[1].members[0].sel.label, 'FINANCE Price · BTC/USD');
  assert.strictEqual(stored.WidgetListRight[0].id, 10);
  assert.strictEqual(migrateClaySettings(stored, []), false);
});

/***** the save path *****/

test('applyWidgetLists: the migrated rows get plugin slots, the watch gets plain ids; selections and flags are stored', () => {
  const store = memStore();
  const r = applyWidgetLists({ WidgetListCenter: [], WidgetList: [old(14, 'unit', 7), old(18), old(200, 'none'), old(10, 'icon')], WidgetListRight: [] }, store);
  assert.deepStrictEqual(r.dict.SettingWidgetList, [0, 7, 0, 31, 144, 0x20 | 31, 10, 31]);
  assert.deepStrictEqual(r.dict.SettingCenterWidgetList, []);
  const sels = parseSelections(store.m.plugin_selections);
  assert.deepStrictEqual(sels.map((s) => [s.plugin, s.category, s.item, s.instanceId, s.property, s.shape]), [
    [AIKA_PLUGIN, 'finance', 'crypto', '200', 'price', undefined]]);
  assert.strictEqual(store.m.disable_plugins, 'no');
  assert.strictEqual(r.dropped, 0);
});

test('applyWidgetLists: keeps the previous slots; native-only lists switch the plugin poll off; no lists keep the selections', () => {
  const store = memStore({ plugin_selections: JSON.stringify([null, { plugin: AIKA_PLUGIN, category: 'finance', item: 'crypto', instanceId: '200', property: 'price' }]) });
  const r = applyWidgetLists({ WidgetList: [old(200)] }, store);
  assert.deepStrictEqual(r.dict.SettingWidgetList, [145, 0x40 | 31], 'slot 1 kept');
  const only = applyWidgetLists({ WidgetList: [old(10, 'icon')], WidgetListRight: [], WidgetListCenter: [] }, memStore({ plugin_selections: '[]' }));
  assert.ok(only);
  const s2 = memStore({ plugin_selections: JSON.stringify([{ plugin: 'x', category: 'a', item: 'b', property: 'c' }]) });
  applyWidgetLists({}, s2);
  assert.strictEqual(parseSelections(s2.m.plugin_selections).length, 1, 'a save without any list does not wipe the selections');
  const s3 = memStore();
  applyWidgetLists({ WidgetList: [old(10, 'icon')] }, s3);
  assert.strictEqual(s3.m.disable_plugins, 'yes');
});

test('writePluginConfig stores the plugin config under aika_plugin_config', () => {
  const store = memStore();
  writePluginConfig({ CryptoList: [{ wid: 200, coin: 'bitcoin', vs: 'usd', p: 0, t: 0, label: '' }], SettingElecQuietStart: '20' }, store);
  const cfg = parsePluginConfig(store.m[PLUGIN_CONFIG_KEY]);
  assert.strictEqual(cfg.crypto.length, 1);
  assert.strictEqual(cfg.elec, undefined);
});

/***** the PKJS: auto-push at ready, fresh resubscribe after a save *****/

function loadIndex(localStorageInit) {
  const ls = Object.assign({}, localStorageInit);
  const handlers = {};
  const sent = [];
  global.window = { localStorage: { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } } };
  global.Pebble = {
    addEventListener(type, cb) { handlers[type] = cb; },
    sendAppMessage(msg, ok, err) { sent.push({ msg, ok, err }); },
    openURL() {}, subscribeToSource: undefined,
  };
  class FakeClay { constructor() {} registerComponent() {} generateUrl() { return 'u'; } getSettings() { return {}; } }
  const origLoad = Module._load;
  Module._load = function (request) { return request === 'pebble-clay' ? FakeClay : origLoad.apply(this, arguments); };
  const file = require.resolve('../src/pkjs/index');
  delete require.cache[file];
  try { require(file); } finally { Module._load = origLoad; }
  return { ls, handlers, sent };
}

test('ready after a 1.x upgrade: the migrated lists are pushed to the watch at once (no config page needed)', () => {
  const stored = { WidgetListCenter: [], WidgetList: [old(7, 'icon'), old(14), old(10, 'icon')], WidgetListRight: [old(200)],
    CryptoList: [{ wid: 200, coin: 'bitcoin', vs: 'usd', p: 0, t: 0, label: 'BTC' }], SettingElecQuietStart: '22' };
  const p = loadIndex({ 'clay-settings': JSON.stringify(stored) });
  p.handlers.ready({ ready: true });
  assert.strictEqual(p.sent.length, 1, 'one AppMessage with the three lists');
  const msg = p.sent[0].msg;
  assert.deepStrictEqual(Object.keys(msg).sort(), ['SettingAlarmBgColor', 'SettingAlarmFgColor', 'SettingCenterWidgetList',
    'SettingRightWidgetList', 'SettingWidgetList', 'WidgetAlarms']);
  // weather temperature + condition icon (slot 0), an Empty slot (the electricity price), steps; then the migrated
  // battery (<= 10 %, Only on alarm) and Bluetooth (= Off, Only on alarm) rows of the old defaults (docs/widget_contract.md)
  assert.deepStrictEqual(msg.SettingWidgetList, [144, 31, 0, 31, 10, 31, 2, 0x80 | 31, 38, 0x80 | 31]);
  assert.deepStrictEqual(msg.WidgetAlarms, [1, 3, (1 << 5) | 4, 10000 & 255, 10000 >> 8, 0, 0, 1, 4, (2 << 5) | 4, 0, 0, 0, 0]);
  assert.strictEqual(msg.SettingAlarmBgColor, 0xFF0000);
  assert.strictEqual(msg.SettingAlarmFgColor, 0xFFFFFF);
  assert.deepStrictEqual(msg.SettingRightWidgetList, [145, 0x40 | 31]);
  assert.deepStrictEqual(msg.SettingCenterWidgetList, []);
  const sels = parseSelections(p.ls.plugin_selections);
  assert.strictEqual(sels.length, 2);
  assert.strictEqual(sels[1].instanceId, '200');
  assert.strictEqual(p.ls.disable_plugins, 'no');
  // the migrated lists are what the config page will load, the plugin settings are written
  const clay = JSON.parse(p.ls['clay-settings']);
  assert.strictEqual(clay.WidgetList[0].id, 'p');
  assert.strictEqual(clay.SettingElecQuietStart, undefined, 'the retired electricity settings are scrubbed');
  assert.strictEqual(clay.WidgetList[1].id, 0, 'the electricity widget is an Empty slot');
  assert.strictEqual(parsePluginConfig(p.ls[PLUGIN_CONFIG_KEY]).crypto[0].wid, 200);
  // the next ready finds nothing to migrate: no second push
  const again = loadIndex(p.ls);
  again.handlers.ready({ ready: true });
  assert.strictEqual(again.sent.length, 0);
});

test('ready on a fresh install or an up-to-date config sends nothing', () => {
  // a fresh install: the default lists (with the Bluetooth alarm row) go to the watch once, then nothing
  const fresh = loadIndex({});
  fresh.handlers.ready({ ready: true });
  assert.strictEqual(fresh.sent.length, 1);
  assert.deepStrictEqual(fresh.sent[0].msg.WidgetAlarms, [1, 7, (2 << 5) | 4, 0, 0, 0, 0]);
  assert.strictEqual(fresh.ls.alarms_migrated, '1');
  const freshAgain = loadIndex(fresh.ls);
  freshAgain.handlers.ready({ ready: true });
  assert.strictEqual(freshAgain.sent.length, 0);
  const current = loadIndex({ alarms_migrated: '1', alarm_place_pushed: '1', 'clay-settings': JSON.stringify({ WidgetList: [old(10, 'icon')] }) });
  current.handlers.ready({ ready: true });
  assert.strictEqual(current.sent.length, 0);
});

test('ready re-pushes the lists + alarms once after the placement bits changed (flag alarm_place_pushed), not without a saved config', () => {
  const clay = { WidgetList: [old(10, 'icon'), { id: 38, ident: 'iconly', font: 31, alarm: { op: 'eq', value: 0, place: 'hidden' } }] };
  const p = loadIndex({ alarms_migrated: '1', 'clay-settings': JSON.stringify(clay) });
  p.handlers.ready({ ready: true });
  assert.strictEqual(p.sent.length, 1);
  assert.deepStrictEqual(p.sent[0].msg.WidgetAlarms, [1, 1, (2 << 5) | 16, 0, 0, 0, 0]);
  assert.strictEqual(p.ls.alarm_place_pushed, '1');
  const again = loadIndex(p.ls);
  again.handlers.ready({ ready: true });
  assert.strictEqual(again.sent.length, 0);
  const none = loadIndex({ alarms_migrated: '1' });
  none.handlers.ready({ ready: true });
  assert.strictEqual(none.sent.length, 0);
  assert.strictEqual(none.ls.alarm_place_pushed, '1');
});

test('plugins.updatePlugins(…, fresh): Aika\'s own selections subscribe with maxStalenessMs 0, other plugins and a normal poll do not', () => {
  const reqs = [];
  const ls = { disable_plugins: 'no', plugin_selections: JSON.stringify([
    { plugin: AIKA_PLUGIN, category: 'finance', item: 'crypto', instanceId: '200', property: 'price' },
    { plugin: '00000000-0000-0000-0001-000000000002', category: 'weather', item: 'location', property: 'temperature' }]) };
  global.window = { localStorage: { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } } };
  global.Pebble = { sendAppMessage() {}, subscribeToSource(req) { reqs.push(req); return { unsubscribe() {} }; } };
  const plugins = require('../src/pkjs/plugins');
  const realSet = global.setTimeout;
  global.setTimeout = (fn, ms) => { const t = realSet(fn, ms); t.unref(); return t; };   // the 15 s group timeouts must not hold the test process
  after(() => { global.setTimeout = realSet; });
  plugins.updatePlugins(true, true);
  assert.deepStrictEqual(reqs.map((r) => [r.category, r.maxStalenessMs]), [['finance', 0], ['weather', undefined]]);
  reqs.length = 0;
  plugins.updatePlugins(true);
  assert.deepStrictEqual(reqs.map((r) => r.maxStalenessMs), [undefined, undefined]);
});

/***** per-widget number format: the coin / pair precision and trim of 1.x move to the widgets *****/

const p5 = (item, instanceId, extra) => ({ id: 'p', sel: Object.assign({ plugin: AIKA_PLUGIN, category: 'finance', item, instanceId,
  property: item === 'crypto' ? 'price' : 'rate', shape: 'n' }, extra || {}), ident: 'unit', font: 31 });
const fmtClay = () => ({
  CryptoList: [{ wid: 200, coin: 'bitcoin', vs: 'usd', p: -3, t: 0, label: 'BTC' }, { wid: 201, coin: 'ripple', vs: 'usd', p: 8, t: 5, label: 'XRP' },
    { wid: 202, coin: 'monero', vs: 'eur', p: 0, t: 0, label: 'XMR' }, { wid: 203, coin: 'euro-coin', vs: 'eur', p: 3, t: 2, label: 'EUR' }],
  CurrencyList: [{ wid: 216, base: 'EUR', quote: 'USD', p: 4, t: 0, label: '' }],
});

test('migrateClaySettings: 1.x coin / pair rows get sel.fmt from their precision / trim; p < 0 stays auto; p and t then leave the lists', () => {
  const stored = Object.assign(fmtClay(), { WidgetList: [old(200), old(201), old(202), old(203), old(216)], WidgetListCenter: [], WidgetListRight: [] });
  assert.strictEqual(migrateClaySettings(stored, []), true);
  assert.deepStrictEqual(stored.WidgetList.map((e) => e.sel.fmt), [undefined, { dp: 4, trim: 3 }, { dp: 0 }, { dp: 3, trim: 2 }, { dp: 4 }]);
  stored.CryptoList.concat(stored.CurrencyList).forEach((r) => { assert.ok(!('p' in r) && !('t' in r), JSON.stringify(r)); });
  assert.strictEqual(stored.CryptoList.length, 4, 'the rows themselves stay');
});

test('migrateClaySettings: phase-5 plugin rows of an Aika coin / pair instance get the format too (also in rotating groups)', () => {
  const stored = Object.assign(fmtClay(), { WidgetList: [p5('crypto', '203'), { rotating: true, interval: 3, members: [p5('currency', '216'), p5('crypto', '200')] }],
    WidgetListCenter: [], WidgetListRight: [] });
  assert.strictEqual(migrateClaySettings(stored, []), true);
  assert.deepStrictEqual(stored.WidgetList[0].sel.fmt, { dp: 3, trim: 2 });
  assert.deepStrictEqual(stored.WidgetList[1].members[0].sel.fmt, { dp: 4 });
  assert.strictEqual(stored.WidgetList[1].members[1].sel.fmt, undefined, 'p < 0: auto');
});

test('migrateClaySettings: idempotent; a format the user cleared afterwards is not resurrected; set formats are kept', () => {
  const stored = Object.assign(fmtClay(), { WidgetList: [p5('crypto', '203'), p5('crypto', '202', { fmt: { dp: 1 } })], WidgetListCenter: [], WidgetListRight: [] });
  assert.strictEqual(migrateClaySettings(stored, []), true);
  assert.deepStrictEqual(stored.WidgetList[1].sel.fmt, { dp: 1 }, 'an existing format wins over the old precision');
  const snap = JSON.stringify(stored);
  assert.strictEqual(migrateClaySettings(stored, []), false);
  assert.strictEqual(JSON.stringify(stored), snap);
  delete stored.WidgetList[0].sel.fmt;                       // the user picked "auto" in the dialog
  assert.strictEqual(migrateClaySettings(stored, []), false);
  assert.strictEqual(stored.WidgetList[0].sel.fmt, undefined);
});

test('migrateClaySettings: other plugins\' rows and non-finance Aika rows are untouched', () => {
  const other = { id: 'p', sel: { plugin: 'x', category: 'finance', item: 'crypto', instanceId: '203', property: 'price', shape: 'n' }, ident: 'unit', font: 31 };
  const spot = { id: 'p', sel: { plugin: AIKA_PLUGIN, category: 'finance', item: 'other', property: 'price', shape: 'n' }, ident: 'unit', font: 31 };
  const stored = Object.assign(fmtClay(), { WidgetList: [other, spot], WidgetListCenter: [], WidgetListRight: [] });
  migrateClaySettings(stored, []);
  assert.strictEqual(stored.WidgetList[0].sel.fmt, undefined);
  assert.strictEqual(stored.WidgetList[1].sel.fmt, undefined);
});

test('applyWidgetLists: a save that still carries 1.x rows and p / t migrates with the format, and the format reaches plugin_selections', () => {
  const store = memStore();
  const clay = Object.assign(fmtClay(), { WidgetList: [old(203, 'unit')], WidgetListCenter: [], WidgetListRight: [] });
  const r = applyWidgetLists(clay, store);
  assert.deepStrictEqual(r.dict.SettingWidgetList, [144, 0x40 | 31]);
  assert.deepStrictEqual(JSON.parse(store.getItem('plugin_selections'))[0].fmt, { dp: 3, trim: 2 });
});

test('two widgets of the same coin with different formats get two slots; the same format shares one', () => {
  const store = memStore();
  const r = applyWidgetLists({ WidgetList: [p5('crypto', '200', { fmt: { dp: 0 } }), p5('crypto', '200', { fmt: { dp: 2 } }), p5('crypto', '200', { fmt: { dp: 0 } })], WidgetListCenter: [], WidgetListRight: [] }, store);
  assert.deepStrictEqual(r.dict.SettingWidgetList.filter((_, i) => i % 2 === 0), [144, 145, 144]);
  const sels = JSON.parse(store.getItem('plugin_selections'));
  assert.deepStrictEqual(sels.map((s) => s.fmt), [{ dp: 0 }, { dp: 2 }]);
});

test('a statistic and its format are stored for the phone poll (shape s, stat, fmt)', () => {
  const store = memStore();
  const sel = { plugin: '00000000-0000-0000-0001-000000000002', category: 'weather', item: 'location', property: 'hourly_temperature', shape: 's', stat: { fn: 'avg', hours: 6 }, fmt: { dp: 1 } };
  applyWidgetLists({ WidgetList: [{ id: 'p', sel, ident: 'unit', font: 31 }], WidgetListCenter: [], WidgetListRight: [] }, store);
  assert.deepStrictEqual(JSON.parse(store.getItem('plugin_selections')), [{ plugin: sel.plugin, category: 'weather', item: 'location', property: 'hourly_temperature', shape: 's', stat: { fn: 'avg', hours: 6 }, fmt: { dp: 1 } }]);
});
