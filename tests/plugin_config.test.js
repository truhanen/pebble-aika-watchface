// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// The settings Aika's own plugin reads from localStorage (plugin_config.ts), written by the PKJS
// from the Clay settings.
const test = require('node:test');
const assert = require('node:assert');
const { buildPluginConfig, parsePluginConfig, serializePluginConfig, PLUGIN_CONFIG_KEY } = require('../src/pkjs/plugin_config');

test('the storage key is aika_plugin_config', () => {
  assert.strictEqual(PLUGIN_CONFIG_KEY, 'aika_plugin_config');
});

test('buildPluginConfig: coins and pairs from the Clay settings', () => {
  const cfg = buildPluginConfig({
    CryptoList: [{ wid: 200, coin: 'bitcoin', vs: 'usd', p: -3, t: 0, label: 'BTC' }, { wid: 15, coin: 'monero', vs: 'eur', label: '' }, { junk: 1 }],
    CurrencyList: [{ wid: 216, base: 'eur', quote: 'usd', p: 4, t: 0, label: '' }],
  });
  assert.deepStrictEqual(cfg.crypto.map((r) => [r.wid, r.coin, r.vs, r.label]), [[200, 'bitcoin', 'usd', 'BTC'], [15, 'monero', 'eur', '']]);
  assert.deepStrictEqual(Object.keys(cfg.crypto[0]).sort(), ['coin', 'label', 'vs', 'wid'], 'no precision / trim in the plugin config');
  assert.deepStrictEqual(cfg.currency.map((r) => [r.wid, r.base, r.quote]), [[216, 'EUR', 'USD']]);
  assert.strictEqual(cfg.elec, undefined, 'no electricity parameters any more');
});

test('buildPluginConfig: missing values fall back to empty lists', () => {
  assert.deepStrictEqual(buildPluginConfig(null).crypto, []);
  assert.deepStrictEqual(buildPluginConfig({}).crypto, []);
  assert.deepStrictEqual(buildPluginConfig({}).currency, []);
});

test('the stored JSON round-trips; garbage reads as empty lists', () => {
  const cfg = buildPluginConfig({ CryptoList: [{ wid: 200, coin: 'bitcoin', vs: 'usd', p: 0, t: 0, label: '' }] });
  assert.deepStrictEqual(parsePluginConfig(serializePluginConfig(cfg)), cfg);
  const empty = parsePluginConfig('not json');
  assert.deepStrictEqual(empty.crypto, []);
  assert.deepStrictEqual(parsePluginConfig(null), empty);
  assert.deepStrictEqual(parsePluginConfig('{"crypto":"x"}'), empty);
});
