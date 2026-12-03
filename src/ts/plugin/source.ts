// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* The sources of Aika's own phone plugin (declared in package.json `pebble.plugin`):
     finance/crypto           one per coin  name, price
     finance/currency         one per pair  name, rate
   handleSource answers one request of the phone app's plugin host (the script is cold-started
   per request, so nothing survives in memory: the fetched data is cached in localStorage, which
   the plugin shares with the watchface's PKJS). Everything impure comes in through SourceEnv
   so tests/plugin_source.test.js can drive it. ES5-flavoured callbacks (no Promises). */

import { parsePluginConfig, PLUGIN_CONFIG_KEY } from '../plugin_config';
import { CoinRow, buildPriceUrl, labelFor as coinLabel, countValidPrices } from '../crypto_parse';
import { CurrencyRow, distinctBases, buildRateUrl, labelFor as pairLabel } from '../currency_parse';

export interface SourceEnv {
  now(): number;                                   // epoch ms
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  get(url: string, done: (err: string | null, text: string) => void): void;
}

export interface Responder {
  data(envelope: any): void;
  error(code: string, message?: string): void;
}

export const CRYPTO_CACHE_KEY = 'aika_crypto_cache';       // { url, at: epoch ms, json }
export const CURRENCY_CACHE_KEY = 'aika_currency_cache';   // { BASE: { at: epoch ms, rates } }
const CRYPTO_MIN_AGE_MS = 200 * 1000;       // refresh interval 240 s: coalesce bursts only
const CURRENCY_MIN_AGE_MS = 55 * 60 * 1000; // refresh interval 3600 s
const STALE_OK_MS = 6 * 3600 * 1000;        // a failed fetch may serve a cache this old

function readJson(env: SourceEnv, key: string): any {
  try { return JSON.parse(env.getItem(key) || 'null'); } catch (e) { return null; }
}

function numeric(value: number, unit: string): any {
  return { numericValue: { value: value, unit: unit } };
}

/***** crypto *****/

function cryptoEnvelope(rows: CoinRow[], json: any): any {
  return {
    instances: rows.map((r) => {
      const props: any = { name: { shortText: { text: coinLabel(r) } } };
      const price = json && json[r.coin] ? json[r.coin][r.vs] : undefined;
      if (typeof price === 'number' && isFinite(price)) { props.price = numeric(price, coinLabel(r)); }
      return { instanceId: String(r.wid), properties: props };
    }),
  };
}

function serveCrypto(env: SourceEnv, respond: Responder): void {
  const rows = parsePluginConfig(env.getItem(PLUGIN_CONFIG_KEY)).crypto;
  if (rows.length === 0) { respond.data({ instances: [] }); return; }
  const url = buildPriceUrl(rows);
  const cache = readJson(env, CRYPTO_CACHE_KEY);
  const now = env.now();
  const same = !!(cache && cache.url === url && cache.json);
  if (same && now - cache.at < CRYPTO_MIN_AGE_MS) { respond.data(cryptoEnvelope(rows, cache.json)); return; }
  env.get(url, (err, text) => {
    let json: any = null;
    if (!err) { try { json = JSON.parse(text); } catch (e) { json = null; } }
    // A rate-limited / error body parses but holds none of the coins: keep the last good data.
    if (json && countValidPrices(rows, json) > 0) {
      env.setItem(CRYPTO_CACHE_KEY, JSON.stringify({ url: url, at: now, json: json }));
      respond.data(cryptoEnvelope(rows, json));
    } else if (same && now - cache.at < STALE_OK_MS) {
      respond.data(cryptoEnvelope(rows, cache.json));
    } else {
      respond.error('UNKNOWN', 'no crypto prices' + (err ? ': ' + err : ''));
    }
  });
}

/***** currency *****/

function currencyEnvelope(rows: CurrencyRow[], ratesByBase: any): any {
  return {
    instances: rows.map((r) => {
      const props: any = { name: { shortText: { text: pairLabel(r) } } };
      const rates = ratesByBase[r.base];
      const rate = rates ? rates[r.quote] : undefined;
      if (typeof rate === 'number' && isFinite(rate)) { props.rate = numeric(rate, r.base + '/' + r.quote); }
      return { instanceId: String(r.wid), properties: props };
    }),
  };
}

function serveCurrency(env: SourceEnv, respond: Responder): void {
  const rows = parsePluginConfig(env.getItem(PLUGIN_CONFIG_KEY)).currency;
  if (rows.length === 0) { respond.data({ instances: [] }); return; }
  const bases = distinctBases(rows);
  const cache: any = readJson(env, CURRENCY_CACHE_KEY) || {};
  const now = env.now();
  const ratesByBase: any = {};
  let pending = 0, any = false;
  const done = () => {
    if (--pending > 0) { return; }
    env.setItem(CURRENCY_CACHE_KEY, JSON.stringify(cache));
    if (any) { respond.data(currencyEnvelope(rows, ratesByBase)); } else { respond.error('UNKNOWN', 'no exchange rates'); }
  };
  const fresh: string[] = [];
  bases.forEach((b) => {
    const c = cache[b];
    if (c && c.rates && now - c.at < CURRENCY_MIN_AGE_MS) { ratesByBase[b] = c.rates; any = true; } else { fresh.push(b); }
  });
  if (fresh.length === 0) { respond.data(currencyEnvelope(rows, ratesByBase)); return; }
  pending = fresh.length;
  fresh.forEach((b) => {
    env.get(buildRateUrl(b), (err, text) => {
      let rates: any = null;
      if (!err) { try { const j = JSON.parse(text); rates = j && j.rates && typeof j.rates === 'object' ? j.rates : null; } catch (e) { rates = null; } }
      if (rates) {
        cache[b] = { at: now, rates: rates };
        ratesByBase[b] = rates;
        any = true;
      } else if (cache[b] && cache[b].rates && now - cache[b].at < STALE_OK_MS) {
        ratesByBase[b] = cache[b].rates;
        any = true;
      }
      done();
    });
  });
}

// One source request -> exactly one respond.data / respond.error.
export function handleSource(req: any, env: SourceEnv, respond: Responder): void {
  const key = req ? String(req.category) + '/' + String(req.item) : '';
  if (key === 'finance/crypto') { serveCrypto(env, respond); }
  else if (key === 'finance/currency') { serveCurrency(env, respond); }
  else { respond.error('INVALID_REQUEST', 'unknown source ' + key); }
}
