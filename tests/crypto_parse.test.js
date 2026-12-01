// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

const test = require('node:test');
const assert = require('node:assert');
const {
  buildPriceUrl, normalizeRows, labelFor, countValidPrices,
} = require('../src/pkjs/crypto_parse');

const ROWS = [
  { wid: 15, coin: 'bitcoin', vs: 'usd', label: 'BTC' },
  { wid: 200, coin: 'ethereum', vs: 'eur', label: 'ETH' },
];

test('buildPriceUrl requests unique ids and the union of vs-currencies', () => {
  const url = buildPriceUrl(ROWS);
  assert.ok(url.indexOf('ids=bitcoin,ethereum') !== -1, url);
  assert.ok(/vs_currencies=(usd,eur|eur,usd)/.test(url), url);
  assert.ok(url.indexOf('precision=8') !== -1, url);
});

test('buildPriceUrl dedupes repeated coin ids', () => {
  const url = buildPriceUrl([
    { wid: 15, coin: 'bitcoin', vs: 'usd', label: 'BTC' },
    { wid: 200, coin: 'bitcoin', vs: 'eur', label: 'BTCE' },
  ]);
  assert.ok(url.indexOf('ids=bitcoin&') !== -1 || url.indexOf('ids=bitcoin&vs') !== -1, url);
});

test('normalizeRows drops malformed rows and coerces types', () => {
  const out = normalizeRows([
    { wid: '15', coin: 'bitcoin', vs: 'usd', p: '-3', t: 2, label: 'BTC' },   // the 1.x p / t are ignored
    { wid: 200, coin: '', vs: 'usd', label: 'X' },
    { coin: 'monero', vs: 'usd', label: 'XMR' },
    'garbage',
  ]);
  assert.strictEqual(out.length, 1);
  assert.deepStrictEqual(out[0], { wid: 15, coin: 'bitcoin', vs: 'usd', label: 'BTC' });
});

test('labelFor: empty label -> uppercased coin/vs fraction; a label without "/" gets /vs; one with "/" stays', () => {
  assert.strictEqual(labelFor({ wid: 200, coin: 'dogecoin', vs: 'usd', label: '' }), 'DOGECOIN/USD');
  assert.strictEqual(labelFor({ wid: 200, coin: 'bitcoin', vs: 'eur', label: 'BTC' }), 'BTC/EUR');
  assert.strictEqual(labelFor({ wid: 200, coin: 'bitcoin', vs: 'usd', label: 'BTC/USD' }), 'BTC/USD');
});

test('countValidPrices counts coins with a finite price', () => {
  const json = { bitcoin: { usd: 104235 }, ethereum: { eur: 3520 } };
  assert.strictEqual(countValidPrices(ROWS, json), 2);
});

test('countValidPrices ignores missing / non-finite prices', () => {
  // ethereum price absent -> only bitcoin counts
  assert.strictEqual(countValidPrices(ROWS, { bitcoin: { usd: 104235 } }), 1);
});

test('countValidPrices is 0 for a CoinGecko rate-limit (429) error body', () => {
  // a 429 JSON body has none of the requested coin keys -> nothing valid.
  // This is the signal updateCrypto uses to AVOID overwriting good prices with "--".
  const errBody = { status: { error_code: 429, error_message: 'rate limited' } };
  assert.strictEqual(countValidPrices(ROWS, errBody), 0);
});

test('countValidPrices is 0 for an empty / non-object response', () => {
  assert.strictEqual(countValidPrices(ROWS, {}), 0);
  assert.strictEqual(countValidPrices(ROWS, null), 0);
});
