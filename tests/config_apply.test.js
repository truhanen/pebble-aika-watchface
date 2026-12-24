// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The widget part of a config save / of the auto-push after the 1.x migration (config_apply.ts),
// the migration of the 1.x crypto / currency widgets to rows of Aika's plugin (the electricity ones become Empty),
// and the PKJS entry points that use them (ready push, fresh resubscribe after a save).
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('module');
const { applyWidgetLists } = require('../src/pkjs/config_apply');
const { migrateClaySettings } = require('../src/pkjs/plugin_slots_alloc');
const { migrateLegacyEntry, AIKA_PLUGIN } = require('../src/pkjs/config_widget_dialog');
const { parseSelections } = require('../src/pkjs/plugins_parse');

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
const old = (id, ident, font) => ({ id, ident: ident || 'unit', font: font === undefined ? 31 : font });
const memStore = (init) => { const m = Object.assign({}, init || {}); return { m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };

test('Aika\'s (former) plugin uuid is the app uuid of package.json (one constant)', () => {
  assert.strictEqual(AIKA_PLUGIN, pkg.pebble.uuid);
});

/***** migration table *****/

test('migration: the retired battery days-left (22), electricity, crypto and currency ids 14..19, 200..222 -> Empty, the font kept; other ids untouched', () => {
  [14, 15, 16, 17, 18, 19, 22, 200, 215, 216, 222].forEach((id) => {
    assert.deepStrictEqual(migrateLegacyEntry(old(id, 'unit', 5), []), { id: 0, font: 5 }, String(id));
  });
  const n = old(223); assert.strictEqual(migrateLegacyEntry(n, []), n);
  const t = old(10, 'icon'); assert.strictEqual(migrateLegacyEntry(t, []), t);
});

const aikaRow = (category, item, font) => ({ id: 'p', sel: { plugin: AIKA_PLUGIN, category, item, instanceId: item === 'spot_price' ? undefined : '200', property: 'price', shape: 'n' }, ident: 'unit', font });
const otherRow = (plugin, category, item, font) => ({ id: 'p', sel: { plugin, category, item, property: 'price', shape: 'n' }, ident: 'unit', font });

test('migration: a row of Aika\'s own plugin (any category) -> Empty, font kept; other plugins\' rows and rows without a uuid are untouched', () => {
  [['electricity', 'spot_price'], ['finance', 'crypto'], ['finance', 'currency'], ['whatever', 'x']].forEach(([c, i]) => {
    assert.deepStrictEqual(migrateLegacyEntry(aikaRow(c, i, 7), []), { id: 0, font: 7 }, c + '/' + i);
  });
  const sep = otherRow('3240b8ae-14fb-48ee-a1c0-690bd6dd2bfc', 'electricity', 'spot_price', 7);
  assert.strictEqual(migrateLegacyEntry(sep, []), sep);
  const crypto = otherRow('924ac825-961e-433f-a416-ee5ba4fa7ba3', 'finance', 'crypto', 7);
  assert.strictEqual(migrateLegacyEntry(crypto, []), crypto);
  const noUuid = { id: 'p', sel: { category: 'finance', item: 'crypto', property: 'price', shape: 'n' }, ident: 'unit', font: 7 };
  assert.strictEqual(migrateLegacyEntry(noUuid, []), noUuid);
});

test('migration: a 1.x plugin row (144+n) whose saved selection is Aika\'s own -> Empty; another plugin\'s selection -> its row', () => {
  const legacy = [{ plugin: AIKA_PLUGIN, category: 'finance', item: 'crypto', instanceId: '200', property: 'price' },
    { plugin: 'x', category: 'a', item: 'b', property: 'c' }];
  assert.strictEqual(migrateLegacyEntry(old(144), legacy).id, 0);
  assert.strictEqual(migrateLegacyEntry(old(145), legacy).id, 'p');
});

test('migration: Aika-plugin rows and ids -> Empty keep positions (also in rotating groups), idempotent, other rows untouched', () => {
  const sep = otherRow('3240b8ae-14fb-48ee-a1c0-690bd6dd2bfc', 'electricity', 'spot_price', 31);
  const stored = { WidgetListCenter: [], WidgetList: [old(10, 'icon'), aikaRow('electricity', 'spot_price', 5), old(14, 'unit', 6), sep, aikaRow('finance', 'crypto', 8), old(216),
    { rotating: true, interval: 3, members: [old(200), old(19), aikaRow('finance', 'currency', 4), old(10, 'icon')] }], WidgetListRight: [old(10, 'icon')],
    CryptoList: [{ wid: 200 }] };
  assert.strictEqual(migrateClaySettings(stored, []), true);
  assert.deepStrictEqual(stored.WidgetList.slice(0, 3).map((e) => [e.id, e.font]), [[10, 31], [0, 5], [0, 6]]);
  assert.strictEqual(stored.WidgetList[3], sep);
  assert.deepStrictEqual(stored.WidgetList.slice(4, 6).map((e) => e.id), [0, 0]);
  assert.deepStrictEqual(stored.WidgetList[6].members.map((e) => e.id), [0, 0, 0, 10]);
  assert.strictEqual(stored.WidgetList.length, 7);
  assert.strictEqual(stored.WidgetListRight[0].id, 10);
  assert.strictEqual(migrateClaySettings(stored, []), false, 'idempotent');
});

/***** the save path *****/

test('applyWidgetLists: the migrated rows are Empty slots, no plugin slot is used; selections and flags are stored', () => {
  const store = memStore();
  const r = applyWidgetLists({ WidgetListCenter: [], WidgetList: [old(14, 'unit', 7), old(18), old(200, 'none'), aikaRow('finance', 'crypto', 31), old(10, 'icon')], WidgetListRight: [] }, store);
  assert.deepStrictEqual(r.dict.SettingWidgetList, [0, 7, 0, 31, 0, 31, 0, 31, 10, 31]);
  assert.deepStrictEqual(r.dict.SettingCenterWidgetList, []);
  const sels = parseSelections(store.m.plugin_selections);
  assert.deepStrictEqual(sels, []);
  assert.strictEqual(store.m.disable_plugins, 'yes');
  assert.strictEqual(r.dropped, 0);
});

test('applyWidgetLists: keeps the previous slots; native-only lists switch the plugin poll off; no lists keep the selections', () => {
  const store = memStore({ plugin_selections: JSON.stringify([null, { plugin: 'x', category: 'finance', item: 'crypto', instanceId: '200', property: 'price' }]) });
  const r = applyWidgetLists({ WidgetList: [{ id: 'p', sel: { plugin: 'x', category: 'finance', item: 'crypto', instanceId: '200', property: 'price', shape: 'n' }, ident: 'unit', font: 31 }] }, store);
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
    CryptoList: [{ wid: 200, coin: 'bitcoin', vs: 'usd', p: 0, t: 0, label: 'BTC' }], CurrencyList: [], SettingElecQuietStart: '22' };
  const p = loadIndex({ 'clay-settings': JSON.stringify(stored) });
  p.handlers.ready({ ready: true });
  assert.strictEqual(p.sent.length, 1, 'one AppMessage with the three lists');
  const msg = p.sent[0].msg;
  assert.deepStrictEqual(Object.keys(msg).sort(), ['SettingAlarmBgColor', 'SettingAlarmFgColor', 'SettingCenterWidgetList',
    'SettingPollIntervalMin', 'SettingRightWidgetList', 'SettingWidgetList', 'WidgetAlarms', 'WidgetGfx', 'WidgetHeaders', 'WidgetReveal', 'WidgetUnits']);
  assert.deepStrictEqual([msg.WidgetHeaders, msg.WidgetGfx, msg.WidgetReveal, msg.WidgetUnits], [[0], [0], [0], [0]], 'no table: its "none" payload rides in the same message');
  assert.strictEqual(msg.SettingPollIntervalMin, 5, 'the watch poll interval follows the placed plugin widgets (the default 300 s source = 5 min)');
  // weather temperature + condition icon (slot 0), an Empty slot (the electricity price), steps; then the migrated
  // battery (<= 10 %, Only on alarm) and Bluetooth (= Off, Only on alarm) rows of the old defaults (docs/widget_contract.md)
  assert.deepStrictEqual(msg.SettingWidgetList, [144, 31, 0, 31, 10, 31, 2, 0x80 | 31, 38, 0x80 | 31]);
  assert.deepStrictEqual(msg.WidgetAlarms, [1, 3, (1 << 5) | 4, 10000 & 255, 10000 >> 8, 0, 0, 0, 0x10, 0, 1, 4, (2 << 5) | 4, 0, 0, 0, 0, 0, 0x10, 0]);
  assert.strictEqual(msg.SettingAlarmBgColor, 0xFF0000);
  assert.strictEqual(msg.SettingAlarmFgColor, 0xFFFFFF);
  assert.deepStrictEqual(msg.SettingRightWidgetList, [0, 31]);
  assert.deepStrictEqual(msg.SettingCenterWidgetList, []);
  const sels = parseSelections(p.ls.plugin_selections);
  assert.strictEqual(sels.length, 1, 'only the weather selection');
  assert.strictEqual(p.ls.disable_plugins, 'no');
  // the migrated lists are what the config page will load
  const clay = JSON.parse(p.ls['clay-settings']);
  assert.strictEqual(clay.WidgetList[0].id, 'p');
  assert.strictEqual(clay.SettingElecQuietStart, undefined, 'the retired electricity settings are scrubbed');
  assert.strictEqual(clay.WidgetList[1].id, 0, 'the electricity widget is an Empty slot');
  assert.strictEqual(clay.CryptoList, undefined, 'the retired coin list is scrubbed');
  assert.strictEqual(p.ls.aika_plugin_config, undefined);
  // the next ready finds nothing to migrate: no second push
  const again = loadIndex(p.ls);
  again.handlers.ready({ ready: true });
  assert.strictEqual(again.sent.length, 0);
});

test('ready on a fresh install or an up-to-date config sends nothing', () => {
  // a fresh install: the default lists (with the Bluetooth and battery alarm rows) go to the watch once, then nothing
  const fresh = loadIndex({});
  fresh.handlers.ready({ ready: true });
  assert.strictEqual(fresh.sent.length, 1);
  assert.deepStrictEqual(fresh.sent[0].msg.WidgetAlarms, [1, 7 | (1 << 4), (2 << 5) | 8, 0, 0, 0, 0, 0, 0x10, 0,
    2, 1, 8, 0x10, 0x27, 0, 0, 0, 0, 0, 2, 2, 8, 0x20, 0x4E, 0, 0, 0, 0, 0]);   // + battery < 10, phone battery < 20
  // the default headers ride along: the calendar row (left list slot 7) 'Event', phone battery (right list slot 2) 'Phone'
  // the tables are packed into message 1 while they fit (config_send.ts): the headers, and the "none" payload of the bars / graphs and of the reveal table
  assert.strictEqual(fresh.sent.length, 1, 'one message carries everything');
  const hb = fresh.sent[0].msg.WidgetHeaders;
  assert.deepStrictEqual(hb, [1, 7, 0, 5].concat(Array.from('Event', (c) => c.charCodeAt(0)), [2, 2, 0, 5], Array.from('Phone', (c) => c.charCodeAt(0))));
  assert.deepStrictEqual(fresh.sent[0].msg.WidgetGfx, [0]);
  assert.deepStrictEqual(fresh.sent[0].msg.WidgetReveal, [0]);
  assert.strictEqual(fresh.ls.alarms_migrated, '1');
  assert.strictEqual(fresh.ls.groups_migrated, '1');
  const freshAgain = loadIndex(fresh.ls);
  freshAgain.handlers.ready({ ready: true });
  assert.strictEqual(freshAgain.sent.length, 0);
  const current = loadIndex({ alarms_migrated: '1', alarm_place_pushed: '1', 'clay-settings': JSON.stringify({ WidgetList: [old(10, 'icon')] }) });
  current.handlers.ready({ ready: true });
  assert.strictEqual(current.sent.length, 0);
});

test('ready re-pushes the lists once for the graph tick sides (flag graph_sides_pushed), only with a saved graph', () => {
  const rows = [{ id: 'p', sel: { plugin: 'x', category: 'weather', item: 'location', property: 'temperature', shape: 'g', graph: { hours: 12 } }, ident: 'none', font: 31, gfx: { kind: 'graph' } }];
  const done = { alarms_migrated: '1', alarm_place_pushed: '1', bt_rune_migrated: '1', groups_migrated: '1', bar_sizes_migrated: '1', icon_heights_migrated: '1' };
  const p = loadIndex(Object.assign({}, done, { 'clay-settings': JSON.stringify({ WidgetList: rows }) }));
  p.handlers.ready({ ready: true });
  assert.strictEqual(p.ls.graph_sides_pushed, '1');
  assert.strictEqual(p.sent.filter((s) => s.msg.WidgetGfx).length, 1);
  assert.strictEqual(p.sent[0].msg.WidgetGfx[3], 28, 'left, right, bottom');
  const none = loadIndex(Object.assign({}, done, { 'clay-settings': JSON.stringify({ WidgetList: [old(10, 'icon')] }) }));
  none.handlers.ready({ ready: true });
  assert.strictEqual(none.ls.graph_sides_pushed, '1');
  assert.strictEqual(none.sent.filter((s) => s.msg.WidgetGfx).length, 0);
});

test('ready re-pushes the lists + alarms once after the placement bits changed (flag alarm_place_pushed), not without a saved config', () => {
  const clay = { WidgetList: [old(10, 'icon'), { id: 38, ident: 'iconly', font: 31, alarm: { op: 'eq', value: 0, place: 'hidden' } }] };
  const p = loadIndex({ alarms_migrated: '1', 'clay-settings': JSON.stringify(clay) });
  p.handlers.ready({ ready: true });
  assert.strictEqual(p.sent.length, 1);
  assert.deepStrictEqual(p.sent[0].msg.WidgetAlarms, [1, 1, (2 << 5) | 16, 0, 0, 0, 0, 0, 0x10, 0]);
  assert.strictEqual(p.ls.alarm_place_pushed, '1');
  const again = loadIndex(p.ls);
  again.handlers.ready({ ready: true });
  assert.strictEqual(again.sent.length, 0);
  const none = loadIndex({ alarms_migrated: '1' });
  none.handlers.ready({ ready: true });
  assert.strictEqual(none.sent.length, 0);
  assert.strictEqual(none.ls.alarm_place_pushed, '1');
});

test('plugins.updatePlugins: a forced update asks for a cache-less read (maxStalenessMs 0), a poll lets the phone app serve up to half the interval', () => {
  const reqs = [];
  const ls = { disable_plugins: 'no', plugin_selections: JSON.stringify([
    { plugin: 'x', category: 'finance', item: 'crypto', instanceId: '200', property: 'price' },
    { plugin: '00000000-0000-0000-0001-000000000002', category: 'weather', item: 'location', property: 'temperature' }]) };
  global.window = { localStorage: { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } } };
  global.Pebble = { sendAppMessage() {}, subscribeToSource(req) { reqs.push(req); return { unsubscribe() {} }; } };
  const plugins = require('../src/pkjs/plugins');
  const realSet = global.setTimeout;
  global.setTimeout = (fn, ms) => { const t = realSet(fn, ms); t.unref(); return t; };   // the 15 s group timeouts must not hold the test process
  after(() => { global.setTimeout = realSet; });
  plugins.updatePlugins(true);
  assert.deepStrictEqual(reqs.map((r) => r.maxStalenessMs), [0, 0]);
  reqs.length = 0;
  delete ls.plugins_group_fetch;
  plugins.updatePlugins(false);
  assert.deepStrictEqual(reqs.map((r) => r.maxStalenessMs), [150000, 150000]);   // default 300 s interval -> half
});

/***** per-widget number format *****/

const p5 = (item, instanceId, extra) => ({ id: 'p', sel: Object.assign({ plugin: 'x', category: 'finance', item, instanceId,
  property: item === 'crypto' ? 'price' : 'rate', shape: 'n' }, extra || {}), ident: 'unit', font: 31 });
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

test('migration: a saved battery days-left row (22), alone or in a rotating group, becomes Empty with its font; its alarm is dropped', () => {
  const r = require('../src/pkjs/config_widget_dialog').migrateLegacyList(
    [{ id: 22, font: 4, alarm: { op: 'le', value: 2, border: true } }, { id: 10 },
     { rotating: true, members: [{ id: 22, font: 6 }, { id: 2 }] }], []);
  assert.strictEqual(r.changed, true);
  assert.deepStrictEqual(r.list[0], { id: 0, font: 4 });
  assert.deepStrictEqual(r.list[1], { id: 10 });
  assert.deepStrictEqual(r.list[2].members, [{ id: 0, font: 6 }, { id: 2 }]);
});

/***** moves between columns: the records are rebuilt from the rows *****/

test('after a move between columns the alarm / header records carry the new list and slot, and the rows below the gap shift up by one', () => {
  const fh = require('./face_harness');
  const row = (id, v) => ({ id, ident: 'icon', font: 31, alarm: { op: 'le', value: v, vibe: true }, header: { parts: ['name'], font: 0 } });
  const lists = { left: [row(2, 10), row(10, 20), row(12, 30)], center: [row(2, 40)], right: [] };
  const recs = (dict, key, size) => {
    const out = [];
    for (let i = 0; i < dict[key].length; i += size) { out.push(dict[key].slice(i, i + size)); }
    return out;
  };
  const alarmKeys = (dict) => recs(dict, 'WidgetAlarms', 10).map((r) => [r[0], r[1] & 15, (r[3] | (r[4] << 8)) / 1000]);   // list, slot, value
  const save = (m) => applyWidgetLists({ WidgetListCenter: m.value('center'), WidgetList: m.value('left'), WidgetListRight: m.value('right') }, memStore());
  const m = fh.mount({ lists });
  try {
    const before = alarmKeys(save(m).dict);
    assert.deepStrictEqual(before, [[0, 0, 40], [1, 0, 10], [1, 1, 20], [1, 2, 30]]);
    const fire = (el) => el.dispatchEvent(new m.win.MouseEvent('click', { bubbles: true }));
    fire(m.hit('left', 1));
    fire(m.btn('right'));   // left row 1 -> centre at index 1
    const r = save(m);
    assert.deepStrictEqual(alarmKeys(r.dict), [[0, 0, 40], [0, 1, 20], [1, 0, 10], [1, 1, 30]], 'the moved row is centre slot 1, the one below it in the left list is slot 1 now');
    const hdr = (dict) => { const out = []; for (let i = 0; i < dict.WidgetHeaders.length; ) { const len = dict.WidgetHeaders[i + 3]; out.push([dict.WidgetHeaders[i], dict.WidgetHeaders[i + 1] & 15]); i += 4 + len; } return out; };
    assert.deepStrictEqual(hdr(r.dict), [[0, 0], [0, 1], [1, 0], [1, 1]]);
  } finally { m.close(); }
});

test('applyWidgetLists: a bar / graph row adds WidgetGfx; plugin rows keep it only on numeric readings; no gfx = no key (dict unchanged)', () => {
  const nums = { id: 'p', sel: { plugin: 'x', category: 'weather', item: 'location', property: 'temperature', shape: 'n' }, ident: 'unit', font: 31 };
  const text = { id: 'p', sel: { plugin: 'x', category: 'weather', item: 'location', property: 'name', shape: 'x' }, ident: 'unit', font: 31 };
  const graph = { id: 'p', sel: { plugin: 'x', category: 'weather', item: 'location', property: 'temperature', shape: 'g', graph: { hours: 12 } }, ident: 'unit', font: 31 };
  const lists = (rows) => ({ WidgetListCenter: [], WidgetList: rows, WidgetListRight: [] });
  const base = applyWidgetLists(lists([old(2, 'icon'), old(10, 'icon'), { ...nums }]), memStore());
  assert.strictEqual(base.dict.WidgetGfx, undefined);
  const r = applyWidgetLists(lists([{ ...old(2, 'icon'), gfx: { kind: 'bar', battery: true } }, old(10, 'icon'),
    { ...graph, gfx: { kind: 'graph', w: 60, horiz: true, min: 5 } }, { ...text, gfx: { kind: 'bar' } }, { ...nums, gfx: { kind: 'graph' } }]), memStore());
  assert.strictEqual(r.dict.WidgetGfx.length, 2 * 14, 'the battery bar and the plugin graph; the text reading and a graph record on a number have none');
  assert.deepStrictEqual(r.dict.WidgetGfx.slice(0, 5), [1, 0, 1, 2, 0]);
  assert.deepStrictEqual(r.dict.WidgetGfx.slice(14, 19), [1, 2, 2, 28, 60]);
  assert.deepStrictEqual(r.dict.WidgetGfx.slice(19, 28), [0, 0, 0, 0, 0, 0, 0, 0, 0], 'a graph record carries no range; flags 28 = left, right and bottom ticks by default');
  // a graph reading without a record (an older save, a hand-made row) gets the default one: the watch draws nothing without it
  const bare = applyWidgetLists(lists([{ ...graph }]), memStore());
  assert.deepStrictEqual(bare.dict.WidgetGfx.slice(0, 5), [1, 0, 2, 28, 0]);
});

test('applyWidgetLists: a graph record\'s flags are its tick sides (4 left, 8 right, 16 bottom, 32 top), which never change the selection', () => {
  const sel = { plugin: 'x', category: 'weather', item: 'location', property: 'temperature', shape: 'g', graph: { hours: 12 } };
  const row = (sides) => ({ id: 'p', sel: sel, ident: 'none', font: 31, gfx: sides === undefined ? { kind: 'graph' } : { kind: 'graph', sides: sides } });
  const st = memStore();
  const r = applyWidgetLists({ WidgetListCenter: [], WidgetList: [undefined, '', 'l', 'r', 'b', 't', 'lrbt', 'brl'].map(row), WidgetListRight: [] }, st);
  assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6, 7].map((i) => r.dict.WidgetGfx[i * 14 + 3]), [28, 0, 4, 8, 16, 32, 60, 28]);
  assert.strictEqual(JSON.parse(st.m.plugin_selections).length, 1, 'one reading, one slot, whatever the sides');
});

test('applyWidgetLists: a stored tick step 0 (an earlier build\'s Off) turns that axis\'s sides off and is dropped', () => {
  const row = (graph, gfx) => ({ id: 'p', sel: { plugin: 'x', category: 'weather', item: 'location', property: 'temperature', shape: 'g', graph }, ident: 'none', font: 31, gfx });
  const st = memStore();
  const r = applyWidgetLists({ WidgetListCenter: [], WidgetList: [row({ hours: 12, tickT: 0 }), row({ hours: 12, tickV: 0 }, { kind: 'graph', w: 40 }),
    row({ hours: 12, tickT: 0, tickV: 0 }, { kind: 'graph' })], WidgetListRight: [] }, st);
  assert.deepStrictEqual([0, 1, 2].map((i) => r.dict.WidgetGfx[i * 14 + 3]), [12, 16, 0]);
  assert.ok(st.m.plugin_selections.indexOf('tick') === -1);
});

test('applyWidgetLists: the Height of an icon alone reaches the watch (a kind 3 record) and asks the plugin for that size (the selection px)', () => {
  const W = '00000000-0000-0000-0001-000000000002';
  const cond = { plugin: W, category: 'weather', item: 'location', property: 'condition', shape: 'i' };
  const lists = (rows) => ({ WidgetListCenter: [], WidgetList: rows, WidgetListRight: [] });
  const st = memStore();
  const r = applyWidgetLists(lists([{ id: 2, ident: 'iconly', font: 5, ih: 33 }, { id: 'p', sel: cond, ident: 'icon', font: 31, ih: 40 }, { id: 'p', sel: cond, ident: 'icon', font: 31 }, { id: 10, ident: 'icon', font: 31, ih: 33 }]), st);
  assert.deepStrictEqual(r.dict.WidgetGfx, [1, 0, 3, 0, 33, 0, 0, 0, 0, 0, 0, 0, 0, 0,   1, 1, 3, 0, 40, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    'the native Icon only and the icon reading at 40; the default one and the value row send none');
  assert.deepStrictEqual(JSON.parse(st.m.plugin_selections).map((s) => s.px), [40, 25], 'two slots: the same icon at two sizes');
});
