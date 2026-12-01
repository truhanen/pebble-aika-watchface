// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// The widget part of a config save / of the auto-push after the 1.x migration (config_apply.ts),
// the migration of the 1.x electricity / crypto / currency widgets to rows of Aika's plugin,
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

test('migration: 14 / 18 / 19 -> electricity/spot_price price / next_cheap / cheapest_hour (timestamps)', () => {
  const rows = [14, 18, 19].map((id) => migrateLegacyEntry(old(id, 'unit', 5), []));
  assert.deepStrictEqual(rows.map((r) => [r.id, r.sel.plugin, r.sel.category, r.sel.item, r.sel.instanceId, r.sel.property, r.sel.shape, r.font, r.ident]), [
    ['p', AIKA_PLUGIN, 'electricity', 'spot_price', undefined, 'price', 'n', 5, 'unit'],
    ['p', AIKA_PLUGIN, 'electricity', 'spot_price', undefined, 'next_cheap', 't', 5, 'unit'],
    ['p', AIKA_PLUGIN, 'electricity', 'spot_price', undefined, 'cheapest_hour', 't', 5, 'unit']]);
  assert.deepStrictEqual(rows.map((r) => r.sel.label), ['ELECTR Price', 'ELECTR Next cheap', 'ELECTR Cheapest hour']);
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
  assert.strictEqual(stored.WidgetList[0].sel.item, 'spot_price');
  assert.strictEqual(stored.WidgetList[1].members[0].sel.label, 'FINANCE Price · BTC/USD');
  assert.strictEqual(stored.WidgetListRight[0].id, 10);
  assert.strictEqual(migrateClaySettings(stored, []), false);
});

/***** the save path *****/

test('applyWidgetLists: the migrated rows get plugin slots, the watch gets plain ids; selections and flags are stored', () => {
  const store = memStore();
  const r = applyWidgetLists({ WidgetListCenter: [], WidgetList: [old(14, 'unit', 7), old(18), old(200, 'none'), old(10, 'icon')], WidgetListRight: [] }, store);
  assert.deepStrictEqual(r.dict.SettingWidgetList, [144, 0x40 | 7, 145, 0x40 | 31, 146, 0x20 | 31, 10, 31]);
  assert.deepStrictEqual(r.dict.SettingCenterWidgetList, []);
  const sels = parseSelections(store.m.plugin_selections);
  assert.deepStrictEqual(sels.map((s) => [s.plugin, s.category, s.item, s.instanceId, s.property, s.shape]), [
    [AIKA_PLUGIN, 'electricity', 'spot_price', undefined, 'price', undefined],
    [AIKA_PLUGIN, 'electricity', 'spot_price', undefined, 'next_cheap', 't'],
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
  assert.strictEqual(cfg.elec.quietStart, 20);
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
  assert.deepStrictEqual(Object.keys(msg).sort(), ['SettingCenterWidgetList', 'SettingRightWidgetList', 'SettingWidgetList']);
  assert.deepStrictEqual(msg.SettingWidgetList, [144, 31, 145, 0x40 | 31, 10, 31]);   // weather temperature + condition icon (slot 0), electricity price (slot 1), steps
  assert.deepStrictEqual(msg.SettingRightWidgetList, [146, 0x40 | 31]);
  assert.deepStrictEqual(msg.SettingCenterWidgetList, []);
  const sels = parseSelections(p.ls.plugin_selections);
  assert.strictEqual(sels.length, 3);
  assert.strictEqual(sels[2].instanceId, '200');
  assert.strictEqual(p.ls.disable_plugins, 'no');
  // the migrated lists are what the config page will load, the plugin settings are written
  const clay = JSON.parse(p.ls['clay-settings']);
  assert.strictEqual(clay.WidgetList[0].id, 'p');
  assert.strictEqual(parsePluginConfig(p.ls[PLUGIN_CONFIG_KEY]).elec.quietStart, 22);
  assert.strictEqual(parsePluginConfig(p.ls[PLUGIN_CONFIG_KEY]).crypto[0].wid, 200);
  // the next ready finds nothing to migrate: no second push
  const again = loadIndex(p.ls);
  again.handlers.ready({ ready: true });
  assert.strictEqual(again.sent.length, 0);
});

test('ready on a fresh install or an up-to-date config sends nothing', () => {
  const fresh = loadIndex({});
  fresh.handlers.ready({ ready: true });
  assert.strictEqual(fresh.sent.length, 0);
  const current = loadIndex({ 'clay-settings': JSON.stringify({ WidgetList: [old(10, 'icon')] }) });
  current.handlers.ready({ ready: true });
  assert.strictEqual(current.sent.length, 0);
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
