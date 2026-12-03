// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// updatePlugins with a value + icon selection (iconProperty): one subscription asking for
// iconPixelSize and both properties, PluginData with the icon flag, then the icon message of
// that slot; send-on-change by icon key.
const test = require('node:test');
const assert = require('node:assert');

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const b64 = (bytes) => Buffer.from(bytes).toString('base64');
const PX = new Array(276).fill(0x11);

function setup(selections, pixels) {
  const store = { disable_plugins: 'no', plugin_selections: JSON.stringify(selections) };
  const sent = [];
  const requests = [];
  global.window = { localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  } };
  global.Pebble = {
    subscribeToSource: (req) => {
      requests.push(req);
      req.onData({ instances: [{ instanceId: 'a', properties: {
        temperature: { numericValue: { value: 19.4, unit: '°C' } },
        condition: { icon: { pixels: b64(pixels.v), palette: b64([0xc0, 0xff, 0]), width: 23, height: 23 } },
      } }] });
      return { unsubscribe() {} };
    },
    sendAppMessage: (m, ok) => { if (m.SettingPollIntervalMin === undefined) { sent.push(m); } ok(); },   // (the poll interval message is not counted here)
  };
  delete require.cache[require.resolve('../src/pkjs/plugins')];
  return { sent, requests, store, update: require('../src/pkjs/plugins').updatePlugins };
}

const SEL = { plugin: 'w', category: 'weather', item: 'location', property: 'temperature', iconProperty: 'condition' };

test('value + icon selection: icon size requested, value flagged, icon sent once per change', () => {
  const pixels = { v: PX };
  const t = setup([SEL], pixels);
  t.update(true);
  assert.strictEqual(t.requests.length, 1);
  assert.deepStrictEqual(t.requests[0].properties, ['temperature', 'condition']);
  assert.deepStrictEqual(t.requests[0].iconPixelSize, { w: 23, h: 23 });
  assert.strictEqual(t.sent.length, 2);
  const f = t.sent[0].PluginData.split('\x1f');
  assert.deepStrictEqual(f.slice(0, 4), ['0', '19.4', '°C', '1']);
  assert.strictEqual(t.sent[1].PluginIconSlot, 0);
  assert.strictEqual(t.sent[1].PluginIconPixels.length, 276);
  // unchanged data and icon: nothing more is sent (throttle bypassed by force, dedup remains)
  t.update(true);
  assert.strictEqual(t.sent.length, 2 + 2);   // force resends everything (cold request)
  t.store.plugins_group_fetch = '{}';   // every group due again
  const before = t.sent.length;
  t.update(false);
  assert.strictEqual(t.sent.length, before);  // not forced: unchanged
  t.store.plugins_group_fetch = '{}';   // every group due again
  pixels.v = PX.map((v) => v ^ 0x22);          // the condition changed: only the icon goes out
  t.update(false);
  assert.strictEqual(t.sent.length, before + 1);
  assert.strictEqual(t.sent[before].PluginIconSlot, 0);
});

test('numeric-only selections still subscribe without iconPixelSize', () => {
  const t = setup([{ plugin: 'w', category: 'weather', item: 'location', property: 'temperature' }], { v: PX });
  t.update(true);
  assert.strictEqual(t.requests[0].iconPixelSize, undefined);
  assert.strictEqual(t.sent.length, 1);
});
