// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Aika's own phone plugin as shipped: the package.json manifest, the bundled plugin.js (built by
// `npm run build:plugin`, which `npm test` runs first), and how the catalogue sees it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { buildCatalogue } = require('../src/pkjs/plugins_catalog');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const plugin = pkg.pebble.plugin;

test('the manifest: script plugin.js, the three sources with their properties and refresh intervals', () => {
  assert.strictEqual(plugin.script, 'plugin.js');
  assert.ok(plugin.description.length > 20);
  const by = (cat, item) => plugin.sources.find((s) => s.category === cat && s.items.indexOf(item) !== -1);
  const e = by('electricity', 'spot_price');
  assert.deepStrictEqual(e.properties, {
    price: ['numericValue'], next_cheap: ['timestamp'], next_cheap_price: ['numericValue'],
    cheapest_hour: ['timestamp'], cheapest_hour_price: ['numericValue'], prices: ['series.numericValue'] });
  assert.strictEqual(e.suggestedRefreshIntervalSec, 900);
  assert.ok(!e.supportsMultiple);
  const c = by('finance', 'crypto');
  assert.deepStrictEqual(c.properties, { name: ['shortText'], price: ['numericValue'] });
  assert.ok(c.supportsMultiple);
  assert.strictEqual(c.suggestedRefreshIntervalSec, 240);
  const u = by('finance', 'currency');
  assert.deepStrictEqual(u.properties, { name: ['shortText'], rate: ['numericValue'] });
  assert.ok(u.supportsMultiple);
  assert.strictEqual(u.suggestedRefreshIntervalSec, 3600);
});

test('the Internet permission keeps exactly the three source domains', () => {
  const net = pkg.pebble.usesPermissions.find((p) => p && p.name === 'Internet');
  assert.deepStrictEqual(net.parameters.domains.sort(), ['api.coingecko.com', 'api.porssisahko.net', 'open.er-api.com']);
});

test('the removed watch messages are gone from messageKeys', () => {
  ['ElecStartEpoch', 'ElecPrices', 'CryptoData', 'CurrencyData', 'SettingElecQuietStart', 'SettingElecQuietEnd',
    'SettingElecCheapFactorPct', 'SettingElecCheapFloorCenti', 'SettingElecCheapCeilingCenti']
    .forEach((k) => assert.strictEqual(pkg.pebble.messageKeys.indexOf(k), -1, k));
});

test('plugin.js is bundled, self-contained and ES5 (the phone JS engine runs the same level as the PKJS)', () => {
  const file = path.join(root, 'plugin.js');
  assert.ok(fs.existsSync(file), 'plugin.js exists: run npm run build:plugin');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(/registerSourceHandler/.test(src));
  assert.ok(!/\brequire\(/.test(src.replace(/\/\/.*$/gm, '')), 'no unbundled require()');
  assert.ok(!/=>/.test(src.replace(/"[^"\n]*"|'[^'\n]*'/g, '')), 'no arrow functions');
  assert.ok(!/^\s*(const|let)\s/m.test(src), 'no const / let');
  new Function(src);                    // parses
  assert.ok(!/\bPromise\b|\basync\b/.test(src), 'no promises / async');
});

test('running plugin.js registers a source handler on the plugin host Pebble', () => {
  const src = fs.readFileSync(path.join(root, 'plugin.js'), 'utf8');
  let handler = null;
  const sandbox = { Pebble: { registerSourceHandler(fn) { handler = fn; } }, localStorage: { getItem: () => null, setItem() {} },
    console: { log() {} } };
  new Function('Pebble', 'localStorage', 'console', src)(sandbox.Pebble, sandbox.localStorage, sandbox.console);
  assert.strictEqual(typeof handler, 'function');
  let out = null;
  handler({ kind: 'source', category: 'nothing', item: 'x' }, { data(e) { out = { data: e }; }, error(c) { out = { error: c }; } });
  assert.deepStrictEqual(out, { error: 'INVALID_REQUEST' });
});

test('plugin.js never touches XMLHttpRequest (the plugin host has none): it fetches with fetch', async () => {
  const src = fs.readFileSync(path.join(root, 'plugin.js'), 'utf8');
  assert.ok(!/XMLHttpRequest/.test(src));
  let handler = null;
  const urls = [];
  const fakeFetch = (url) => { urls.push(url); return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({ prices: [] })) }); };
  // XMLHttpRequest is not a parameter: a use would be a ReferenceError in node, as in the plugin host
  new Function('Pebble', 'localStorage', 'console', 'fetch', src)(
    { registerSourceHandler(fn) { handler = fn; } }, { getItem: () => null, setItem() {} }, { log() {} }, fakeFetch);
  assert.strictEqual(typeof globalThis.XMLHttpRequest, 'undefined');
  const out = await new Promise((resolve) => {
    handler({ kind: 'source', category: 'electricity', item: 'spot_price' }, { data(e) { resolve({ data: e }); }, error(c) { resolve({ error: c }); } });
  });
  assert.deepStrictEqual(urls, ['https://api.porssisahko.net/v2/latest-prices.json']);
  assert.ok(out.error, 'an empty price table is an error, but the request went through fetch');
});

test('the build hooks: wscript bundles plugin.js, plugin.js is gitignored, the Makefile has the target', () => {
  assert.ok(/bundle_plugin/.test(fs.readFileSync(path.join(root, 'wscript'), 'utf8')));
  assert.ok(/^plugin\.js$/m.test(fs.readFileSync(path.join(root, '.gitignore'), 'utf8')));
  assert.ok(/^plugin:/m.test(fs.readFileSync(path.join(root, 'Makefile'), 'utf8')));
  assert.ok(/build:plugin/.test(pkg.scripts.pretest));
});

test('the catalogue lists Aika\'s own plugin (its uuid is not filtered out of Pebble.enumeratePlugins)', () => {
  const cat = buildCatalogue([{ uuid: pkg.pebble.uuid, name: 'Aika', sources: plugin.sources, actions: [] }]);
  const el = cat.c.find((c) => c.c === 'electricity');
  assert.deepStrictEqual(el.p[0].i[0].s, [['price', 'n'], ['next_cheap', 't'], ['next_cheap_price', 'n'], ['cheapest_hour', 't'], ['cheapest_hour_price', 'n'], ['prices', 's']]);
  const fin = cat.c.find((c) => c.c === 'finance');
  assert.deepStrictEqual(fin.p[0].i.map((i) => [i.i, i.m, i.s.map((s) => s.join(':'))]), [['crypto', 1, ['name:x', 'price:n']], ['currency', 1, ['name:x', 'rate:n']]]);
  assert.strictEqual(fin.p[0].n, 'Aika');
  // the index.ts catalogue builder has no uuid filter
  const idx = fs.readFileSync(path.join(root, 'src', 'ts', 'index.ts'), 'utf8');
  assert.ok(!/pebble\.uuid|AIKA_PLUGIN/.test(idx.split('seedPluginCatalog')[1].split('showConfiguration')[0]), 'own uuid is not special-cased');
});
