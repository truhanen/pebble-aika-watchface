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

test('buildPluginConfig: coins, pairs and the electricity parameters from the Clay settings', () => {
  const cfg = buildPluginConfig({
    CryptoList: [{ wid: 200, coin: 'bitcoin', vs: 'usd', p: -3, t: 0, label: 'BTC' }, { wid: 15, coin: 'monero', vs: 'eur', label: '' }, { junk: 1 }],
    CurrencyList: [{ wid: 216, base: 'eur', quote: 'usd', p: 4, t: 0, label: '' }],
    SettingElecQuietStart: '22', SettingElecQuietEnd: '6', SettingElecCheapFactorPct: '60',
    elec_cheap_floor: '1.5', elec_cheap_ceiling: '9,5',
  });
  assert.deepStrictEqual(cfg.crypto.map((r) => [r.wid, r.coin, r.vs, r.label]), [[200, 'bitcoin', 'usd', 'BTC'], [15, 'monero', 'eur', '']]);
  assert.deepStrictEqual(Object.keys(cfg.crypto[0]).sort(), ['coin', 'label', 'vs', 'wid'], 'no precision / trim in the plugin config');
  assert.deepStrictEqual(cfg.currency.map((r) => [r.wid, r.base, r.quote]), [[216, 'EUR', 'USD']]);
  assert.deepStrictEqual(cfg.elec, { quietStart: 22, quietEnd: 6, factorPct: 60, floorCenti: 150, ceilingCenti: 950 });
});

test('buildPluginConfig: missing or out-of-range values fall back to the defaults (23-7, 70 %, 2.0-8.0 snt)', () => {
  const dflt = { quietStart: 23, quietEnd: 7, factorPct: 70, floorCenti: 200, ceilingCenti: 800 };
  assert.deepStrictEqual(buildPluginConfig({}).elec, dflt);
  assert.deepStrictEqual(buildPluginConfig(null).elec, dflt);
  assert.deepStrictEqual(buildPluginConfig({ SettingElecQuietStart: '99', SettingElecQuietEnd: 'x', SettingElecCheapFactorPct: '0',
    elec_cheap_floor: 'abc', elec_cheap_ceiling: '' }).elec, dflt);
  assert.deepStrictEqual(buildPluginConfig({}).crypto, []);
  assert.deepStrictEqual(buildPluginConfig({}).currency, []);
});

test('the stored JSON round-trips; garbage reads as the defaults', () => {
  const cfg = buildPluginConfig({ CryptoList: [{ wid: 200, coin: 'bitcoin', vs: 'usd', p: 0, t: 0, label: '' }], SettingElecQuietStart: '1' });
  assert.deepStrictEqual(parsePluginConfig(serializePluginConfig(cfg)), cfg);
  const empty = parsePluginConfig('not json');
  assert.deepStrictEqual(empty.crypto, []);
  assert.strictEqual(empty.elec.factorPct, 70);
  assert.deepStrictEqual(parsePluginConfig(null), empty);
  assert.deepStrictEqual(parsePluginConfig('{"crypto":"x","elec":5}'), empty);
});
