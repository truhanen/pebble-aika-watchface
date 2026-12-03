// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Aika's own phone plugin (src/ts/plugin/source.ts): the two sources, their caching, and that
// every property / shape they emit is declared in package.json `pebble.plugin`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { handleSource, CRYPTO_CACHE_KEY, CURRENCY_CACHE_KEY } = require('../src/pkjs/plugin/source');
const { buildPluginConfig, serializePluginConfig, PLUGIN_CONFIG_KEY } = require('../src/pkjs/plugin_config');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).pebble.plugin;

// A fake plugin host environment: `responses` maps URL -> body (or an Error to fail), `calls` logs the URLs.
function makeEnv(opts) {
  const store = Object.assign({}, opts.store || {});
  const env = {
    t: opts.now,
    store, calls: [], responses: opts.responses || {},
    now() { return env.t; },
    getItem(k) { return k in store ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    get(url, done) {
      env.calls.push(url);
      const r = env.responses[url];
      if (r === undefined || r instanceof Error) { done(r ? r.message : 'no response', ''); } else { done(null, typeof r === 'string' ? r : JSON.stringify(r)); }
    },
  };
  return env;
}
function run(env, category, item) {
  let out = null;
  handleSource({ kind: 'source', category, item }, env, { data(e) { out = { data: e }; }, error(c, m) { out = { error: c, message: m }; } });
  assert.ok(out, 'exactly one response');
  return out;
}
const cfgStore = (clay) => ({ [PLUGIN_CONFIG_KEY]: serializePluginConfig(buildPluginConfig(clay)) });
const props = (inst) => inst.properties;

const NOW_MS = Date.UTC(2026, 5, 1, 12, 20, 0);

/***** crypto *****/

const COIN_URL = 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,monero&vs_currencies=usd,eur&precision=8';
const coinClay = { CryptoList: [{ wid: 200, coin: 'bitcoin', vs: 'usd', label: 'BTC' }, { wid: 15, coin: 'monero', vs: 'eur', label: '' }] };

test('finance/crypto: one instance per configured coin, instanceId = the row id, name = the row label as shown today', () => {
  const env = makeEnv({ now: NOW_MS, store: cfgStore(coinClay), responses: { [COIN_URL]: { bitcoin: { usd: 65432.1 }, monero: { eur: 123.456 } } } });
  const r = run(env, 'finance', 'crypto');
  assert.deepStrictEqual(r.data.instances, [
    { instanceId: '200', properties: { name: { shortText: { text: 'BTC/USD' } }, price: { numericValue: { value: 65432.1, unit: 'BTC/USD' } } } },
    { instanceId: '15', properties: { name: { shortText: { text: 'MONERO/EUR' } }, price: { numericValue: { value: 123.456, unit: 'MONERO/EUR' } } } }]);
});

test('finance/crypto: the raw price is sent (decimals and digit trim are the widget\'s number format); the 1.x p / t of a row are ignored', () => {
  const clay = { CryptoList: [{ wid: 200, coin: 'bitcoin', vs: 'usd', p: 3, t: 2, label: 'X' }] };
  const url = 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&precision=8';
  const env = makeEnv({ now: NOW_MS, store: cfgStore(clay), responses: { [url]: { bitcoin: { usd: 1.16789 } } } });
  assert.strictEqual(props(run(env, 'finance', 'crypto').data.instances[0]).price.numericValue.value, 1.16789);
});

test('finance/crypto: cached for the burst window; a rate-limited answer keeps the last good prices; no data -> error', () => {
  const env = makeEnv({ now: NOW_MS, store: cfgStore(coinClay), responses: { [COIN_URL]: { bitcoin: { usd: 65000 }, monero: { eur: 100 } } } });
  assert.ok(run(env, 'finance', 'crypto').data);
  env.t += 60000;
  run(env, 'finance', 'crypto');
  assert.strictEqual(env.calls.length, 1, 'inside 200 s the cache answers');
  env.t += 300000;
  env.responses[COIN_URL] = { status: { error_code: 429 } };      // parses, but holds no coin
  const r = run(env, 'finance', 'crypto');
  assert.strictEqual(env.calls.length, 2);
  assert.strictEqual(props(r.data.instances[0]).price.numericValue.value, 65000);   // last good data
  const bare = makeEnv({ now: NOW_MS, store: cfgStore(coinClay), responses: {} });
  assert.ok(run(bare, 'finance', 'crypto').error);
  assert.ok(CRYPTO_CACHE_KEY);
});

test('finance/crypto: a changed coin list is not served from the old cache', () => {
  const env = makeEnv({ now: NOW_MS, store: cfgStore(coinClay), responses: { [COIN_URL]: { bitcoin: { usd: 65000 }, monero: { eur: 100 } } } });
  run(env, 'finance', 'crypto');
  env.store[PLUGIN_CONFIG_KEY] = serializePluginConfig(buildPluginConfig({ CryptoList: [coinClay.CryptoList[0]] }));
  env.responses['https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&precision=8'] = { bitcoin: { usd: 70000 } };
  const r = run(env, 'finance', 'crypto');
  assert.strictEqual(r.data.instances.length, 1);
  assert.strictEqual(r.data.instances[0].properties.price.numericValue.value, 70000);
});

test('finance/crypto: no coins configured -> no instances', () => {
  assert.deepStrictEqual(run(makeEnv({ now: NOW_MS }), 'finance', 'crypto').data, { instances: [] });
});

/***** currency *****/

const clayCur = { CurrencyList: [{ wid: 216, base: 'EUR', quote: 'USD', label: '' }, { wid: 217, base: 'EUR', quote: 'SEK', label: 'SEK' }, { wid: 218, base: 'USD', quote: 'JPY', label: '' }] };

test('finance/currency: one instance per pair, rate unit BASE/QUOTE, one request per distinct base', () => {
  const env = makeEnv({ now: NOW_MS, store: cfgStore(clayCur), responses: {
    'https://open.er-api.com/v6/latest/EUR': { rates: { USD: 1.0823, SEK: 11.5 } },
    'https://open.er-api.com/v6/latest/USD': { rates: { JPY: 151.4 } } } });
  const r = run(env, 'finance', 'currency');
  assert.strictEqual(env.calls.length, 2);
  assert.deepStrictEqual(r.data.instances.map((i) => i.instanceId), ['216', '217', '218']);
  assert.deepStrictEqual(props(r.data.instances[0]), { name: { shortText: { text: 'EUR/USD' } }, rate: { numericValue: { value: 1.0823, unit: 'EUR/USD' } } });
  assert.strictEqual(props(r.data.instances[1]).name.shortText.text, 'SEK', 'custom label as shown today');
  assert.strictEqual(props(r.data.instances[2]).rate.numericValue.value, 151.4);
  // cached for the hour; a failed base keeps its last rates
  env.t += 10 * 60 * 1000;
  run(env, 'finance', 'currency');
  assert.strictEqual(env.calls.length, 2);
  env.t += 2 * 3600 * 1000;
  env.responses['https://open.er-api.com/v6/latest/USD'] = new Error('down');
  env.responses['https://open.er-api.com/v6/latest/EUR'] = { rates: { USD: 1.1, SEK: 11.6 } };
  const r2 = run(env, 'finance', 'currency');
  assert.strictEqual(props(r2.data.instances[0]).rate.numericValue.value, 1.1);
  assert.strictEqual(props(r2.data.instances[2]).rate.numericValue.value, 151.4, 'last good rate for the failed base');
  assert.ok(CURRENCY_CACHE_KEY);
});

test('finance/currency: every base failing and nothing cached -> error; no pairs -> no instances', () => {
  assert.ok(run(makeEnv({ now: NOW_MS, store: cfgStore(clayCur), responses: {} }), 'finance', 'currency').error);
  assert.deepStrictEqual(run(makeEnv({ now: NOW_MS }), 'finance', 'currency').data, { instances: [] });
});

test('electricity moved to the separate spot price plugin: Aika no longer serves it', () => {
  assert.ok(run(makeEnv({ now: NOW_MS }), 'electricity', 'spot_price').error);
});

test('an unknown source is an error', () => {
  assert.ok(run(makeEnv({ now: NOW_MS }), 'weather', 'location').error);
});

/***** the manifest declares everything the sources emit *****/

test('every property and shape the sources emit is declared in package.json pebble.plugin', () => {
  const declared = (category, item) => {
    const src = manifest.sources.find((s) => s.category === category && s.items.indexOf(item) !== -1);
    assert.ok(src, category + '/' + item + ' is declared');
    return src;
  };
  const check = (category, item, envelope) => {
    const src = declared(category, item);
    envelope.instances.forEach((inst) => Object.keys(inst.properties).forEach((prop) => {
      assert.ok(src.properties[prop], category + '/' + item + ' emits an undeclared property ' + prop);
      Object.keys(inst.properties[prop]).forEach((shape) => {
        const want = shape === 'series' ? Object.keys(inst.properties[prop].series).filter((k) => k !== 'start' && k !== 'stepSec').map((k) => 'series.' + k) : [shape];
        want.forEach((w) => assert.ok(src.properties[prop].indexOf(w) !== -1, prop + ': shape ' + w + ' is not declared'));
      });
    }));
    Object.keys(src.properties).forEach((prop) => assert.ok(envelope.instances.some((i) => i.properties[prop]), 'declared but never emitted: ' + prop));
  };
  check('finance', 'crypto', run(makeEnv({ now: NOW_MS, store: cfgStore(coinClay), responses: { [COIN_URL]: { bitcoin: { usd: 1 }, monero: { eur: 1 } } } }), 'finance', 'crypto').data);
  check('finance', 'currency', run(makeEnv({ now: NOW_MS, store: cfgStore(clayCur), responses: {
    'https://open.er-api.com/v6/latest/EUR': { rates: { USD: 1, SEK: 1 } }, 'https://open.er-api.com/v6/latest/USD': { rates: { JPY: 1 } } } }), 'finance', 'currency').data);
});

/***** fetchText (the plugin's HTTP GET over the host's fetch) *****/

const { fetchText } = require('../src/pkjs/plugin/fetch');
const withFetch = async (impl, fn) => {
  const saved = globalThis.fetch;
  globalThis.fetch = impl;
  try { return await fn(); } finally { globalThis.fetch = saved; }
};
const callFetchText = (url) => new Promise((resolve) => {
  const calls = [];
  fetchText(url, (err, text) => { calls.push([err, text]); setTimeout(() => resolve(calls), 5); });
});

test('fetchText: a 200 gives the body, a non-2xx and a rejection give an error, done fires once', async () => {
  assert.strictEqual(typeof XMLHttpRequest, 'undefined', 'the fake host has no XMLHttpRequest');
  const ok = await withFetch(() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('body') }), () => callFetchText('u'));
  assert.deepStrictEqual(ok, [[null, 'body']]);
  const bad = await withFetch(() => Promise.resolve({ ok: false, status: 503, text: () => Promise.resolve('x') }), () => callFetchText('u'));
  assert.deepStrictEqual(bad, [['HTTP 503', '']]);
  const net = await withFetch(() => Promise.reject(new TypeError('fetch failed: u')), () => callFetchText('u'));
  assert.deepStrictEqual(net, [['fetch failed: u', '']]);
});
