// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The header "Which" part follows the live instance name (src/ts/header_live.ts, plugins.ts): the config save stores
// the specs and the last sent bytes; a plugin poll rebuilds the headers and sends them alone on change.
const { test } = require('node:test');
const assert = require('node:assert');
const { applyWidgetLists } = require('../src/pkjs/config_apply');
const hl = require('../src/pkjs/header_live');
const P = require('../src/pkjs/plugins_parse');

const WEATHER = '00000000-0000-0000-0001-000000000002';
const SEL = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'gps', property: 'temperature', shape: 'n',
  label: 'WEATHER Temperature · Helsinki' };
const row = (header) => ({ id: 'p', sel: JSON.parse(JSON.stringify(SEL)), ident: 'icon', font: 31, header });
const HDR = { parts: ['which'], font: 1 };
const mem = (init) => { const m = Object.assign({}, init); return { m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; };
const hdrBytes = (l, s, f, text) => { const b = Array.from(Buffer.from(text, 'utf8')); return [l, s, f, b.length].concat(b); };
const env = (name) => ({ instances: [{ instanceId: 'gps', properties: Object.assign({ temperature: { numericValue: { value: 3, unit: 'C' } } },
  name === undefined ? {} : { name: { shortText: { text: name } } }) }] });

test('config save stores the specs and the bytes sent as header_last_sent', () => {
  const st = mem();
  const r = applyWidgetLists({ WidgetList: [row(HDR)] }, st);
  assert.deepStrictEqual(r.dict.WidgetHeaders, hdrBytes(1, 0, 1, 'Helsinki'));
  assert.strictEqual(st.m.header_last_sent, hl.bytesToHex(r.dict.WidgetHeaders));
  const specs = hl.parseHeaderSpecs(st.m.header_specs);
  assert.deepStrictEqual(specs, [{ l: 1, s: 0, f: 1, t: 'Helsinki', d: { slot: 0, pre: [], post: [], w: 'Helsinki' } }]);
  assert.deepStrictEqual(hl.specsToPayload(specs), r.dict.WidgetHeaders);
  applyWidgetLists({ WidgetList: [row(null)] }, st);
  assert.strictEqual(st.m.header_last_sent, '');
  assert.deepStrictEqual(hl.parseHeaderSpecs(st.m.header_specs), []);
});

test('a header without Which is static (no d)', () => {
  const st = mem();
  applyWidgetLists({ WidgetList: [row({ parts: ['cat', 'reading'], font: 0 })] }, st);
  const specs = hl.parseHeaderSpecs(st.m.header_specs);
  assert.strictEqual(specs.length, 1);
  assert.strictEqual(specs[0].d, undefined);
  assert.deepStrictEqual(hl.dynamicSlots(specs), []);
});

test('liveHeaderUpdate: changed name -> new bytes once; unchanged -> null; missing name keeps the last text', () => {
  const st = mem();
  applyWidgetLists({ WidgetList: [row(HDR)] }, st);
  assert.strictEqual(hl.liveHeaderUpdate(st, { 0: 'Helsinki' }), null, 'same name');
  assert.strictEqual(hl.liveHeaderUpdate(st, {}), null, 'no name');
  const u = hl.liveHeaderUpdate(st, { 0: 'Tampere' });
  assert.deepStrictEqual(u.bytes, hdrBytes(1, 0, 1, 'Tampere'));
  st.setItem('header_last_sent', u.hex);   // the send succeeded
  assert.strictEqual(hl.liveHeaderUpdate(st, { 0: 'Tampere' }), null);
  assert.strictEqual(hl.liveHeaderUpdate(st, { 0: '' }), null, 'a blank name is no name');
  assert.strictEqual(hl.liveHeaderUpdate(st, {}), null);
  const again = hl.liveHeaderUpdate(st, { 0: 'Jyväskylä-Kuopio' });
  assert.strictEqual(Buffer.from(again.bytes.slice(4)).toString('utf8'), 'Jyväskylä-Kuop', 'cut at 16 bytes without splitting a character');
});

test('a failed send is retried by the next poll (last sent only updates on success)', () => {
  const st = mem();
  applyWidgetLists({ WidgetList: [row(HDR)] }, st);
  assert.ok(hl.liveHeaderUpdate(st, { 0: 'Oulu' }));
  assert.ok(hl.liveHeaderUpdate(st, { 0: 'Oulu' }), 'last sent still the old bytes');
});

test('withNameProperty adds name only to groups of a dynamic slot', () => {
  const sels = [P.normalizeSelection({ plugin: WEATHER, category: 'weather', item: 'location', property: 'temperature' }),
    P.normalizeSelection({ plugin: WEATHER, category: 'weather', item: 'forecast', property: 'x' })];
  const g = hl.withNameProperty(P.groupSelections(sels), [0]);
  assert.deepStrictEqual(g[0].properties, ['temperature', 'name']);
  assert.deepStrictEqual(g[1].properties, ['x']);
  assert.deepStrictEqual(hl.withNameProperty(P.groupSelections(sels), [])[0].properties, ['temperature']);
});

test('instanceName picks the instance like the value (instanceId, else first); missing -> ""', () => {
  assert.strictEqual(P.instanceName(env('Oulu'), 'gps'), 'Oulu');
  assert.strictEqual(P.instanceName(env('Oulu'), undefined), 'Oulu');
  assert.strictEqual(P.instanceName(env('Oulu'), 'other'), 'Oulu', 'a gone instance: the one at its position (first)');
  assert.strictEqual(P.instanceName(env(), 'gps'), '');
  assert.strictEqual(P.instanceName(null, 'gps'), '');
});

/***** updatePlugins end to end *****/

function setup(store, envName) {
  const sent = [];
  const subs = [];
  global.window = { localStorage: store };
  global.Pebble = {
    subscribeToSource: (o) => { subs.push(o); const sub = { unsubscribe() {} }; setTimeout(() => o.onData(env(envName.v)), 0); return sub; },
    sendAppMessage: (m, ok) => { sent.push(m); ok(); },
  };
  delete require.cache[require.resolve('../src/pkjs/plugins')];
  const update = require('../src/pkjs/plugins').updatePlugins;
  return { sent, subs, update: () => new Promise((res) => { update(true); setTimeout(res, 30); }) };
}

test('updatePlugins: asks for name, sends headers alone on change, nothing when unchanged, keeps text without a name', async () => {
  const st = mem();
  applyWidgetLists({ WidgetList: [row(HDR)] }, st);
  st.setItem('disable_plugins', 'no');
  const name = { v: 'Helsinki' };
  const t = setup(st, name);
  await t.update();
  assert.ok(t.subs[0].properties.indexOf('name') !== -1);
  const hdrMsgs = () => t.sent.filter((m) => m.WidgetHeaders);
  assert.strictEqual(hdrMsgs().length, 0, 'same name: no headers message');
  name.v = 'Tampere';
  await t.update();
  assert.strictEqual(hdrMsgs().length, 1);
  assert.deepStrictEqual(Object.keys(hdrMsgs()[0]), ['WidgetHeaders'], 'only WidgetHeaders');
  assert.deepStrictEqual(hdrMsgs()[0].WidgetHeaders, hdrBytes(1, 0, 1, 'Tampere'));
  assert.strictEqual(st.m.header_last_sent, hl.bytesToHex(hdrMsgs()[0].WidgetHeaders));
  await t.update();
  assert.strictEqual(hdrMsgs().length, 1, 'unchanged: nothing more');
  name.v = undefined;
  await t.update();
  assert.strictEqual(hdrMsgs().length, 1, 'missing name keeps the last text');
  assert.ok(st.m.header_specs.indexOf('Tampere') !== -1);
});

test('updatePlugins: no name property when no header follows it', async () => {
  const st = mem();
  applyWidgetLists({ WidgetList: [row({ parts: ['cat'], font: 0 })] }, st);
  st.setItem('disable_plugins', 'no');
  const t = setup(st, { v: 'X' });
  await t.update();
  assert.deepStrictEqual(t.subs[0].properties, ['temperature']);
  assert.strictEqual(t.sent.filter((m) => m.WidgetHeaders).length, 0);
});

test('liveHeaderUpdate: a lost send (header_last_sent absent) resends static headers; none = [0]; present keeps today\'s behaviour', () => {
  const st = mem();
  applyWidgetLists({ WidgetList: [row({ parts: ['cat'], font: 0 })] }, st);   // static: no dynamic spec
  assert.strictEqual(hl.liveHeaderUpdate(st, {}), null, 'sent: nothing to do');
  const sent = st.m.header_last_sent;
  delete st.m.header_last_sent;   // a failed send removed it
  const u = hl.liveHeaderUpdate(st, {});
  assert.ok(u && u.bytes.length > 1 && u.hex === sent);
  st.setItem('header_last_sent', u.hex);   // delivered
  assert.strictEqual(hl.liveHeaderUpdate(st, {}), null);
  // all headers removed, the send lost: an explicit none, once
  applyWidgetLists({ WidgetList: [row(null)] }, st);
  delete st.m.header_last_sent;
  const n = hl.liveHeaderUpdate(st, {});
  assert.deepStrictEqual(n, { bytes: [0], hex: '' });
  st.setItem('header_last_sent', n.hex);
  assert.strictEqual(hl.liveHeaderUpdate(st, {}), null, 'no repeat after delivery');
  // a fresh install (never saved): nothing
  assert.strictEqual(hl.liveHeaderUpdate(mem(), {}), null);
  // present and no headers (today): nothing
  const ok = mem();
  applyWidgetLists({ WidgetList: [row(null)] }, ok);
  assert.strictEqual(hl.liveHeaderUpdate(ok, {}), null);
});
