// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* The sources of Aika's own phone plugin (declared in package.json `pebble.plugin`):
     electricity/spot_price   one instance  price, next_cheap, cheapest_hour, next_cheap_price,
                                            cheapest_hour_price, prices (series)
     finance/crypto           one per coin  name, price
     finance/currency         one per pair  name, rate
   handleSource answers one request of the phone app's plugin host (the script is cold-started
   per request, so nothing survives in memory: the fetched data is cached in localStorage, which
   the plugin shares with the watchface's PKJS). Everything impure comes in through SourceEnv
   so tests/plugin_source.test.js can drive it. ES5-flavoured callbacks (no Promises). */

import { parsePluginConfig, PLUGIN_CONFIG_KEY } from '../plugin_config';
import { CoinRow, buildPriceUrl, labelFor as coinLabel, countValidPrices } from '../crypto_parse';
import { CurrencyRow, distinctBases, buildRateUrl, labelFor as pairLabel } from '../currency_parse';
import { priceValue } from '../crypto_format';
import { parseLatestPrices, elecFetchDue, elecExpectedTableEndEpoch } from '../electricity_parse';
import { snapshot, QUARTER_S, ElecParams } from '../electricity_calc';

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

export const ELEC_CACHE_KEY = 'aika_elec_cache';           // { at: epoch s, start, prices[] }
export const CRYPTO_CACHE_KEY = 'aika_crypto_cache';       // { url, at: epoch ms, json }
export const CURRENCY_CACHE_KEY = 'aika_currency_cache';   // { BASE: { at: epoch ms, rates } }
const CRYPTO_MIN_AGE_MS = 200 * 1000;       // refresh interval 240 s: coalesce bursts only
const CURRENCY_MIN_AGE_MS = 55 * 60 * 1000; // refresh interval 3600 s
const STALE_OK_MS = 6 * 3600 * 1000;        // a failed fetch may serve a cache this old
const SERIES_QUARTERS = 192;                // next 48 h

function readJson(env: SourceEnv, key: string): any {
  try { return JSON.parse(env.getItem(key) || 'null'); } catch (e) { return null; }
}

function numeric(value: number, unit: string): any {
  return { numericValue: { value: value, unit: unit } };
}

// 0.01 snt -> c/kWh with one decimal (half away from zero), as the watch showed it.
function oneDecimal(centi: number): number {
  const deci = centi >= 0 ? Math.floor((centi + 5) / 10) : -Math.floor((-centi + 5) / 10);
  return deci / 10;
}

/***** electricity *****/

interface ElecTable { at: number; start: number; prices: number[]; }

function elecEnvelope(t: ElecTable, params: ElecParams, nowMs: number): any | null {
  const nowS = Math.floor(nowMs / 1000);
  const snap = snapshot(t.prices, t.start, nowS, params);
  if (!snap) { return null; }
  const props: any = {
    price: numeric(oneDecimal(snap.nowCenti), 'c/kWh'),
  };
  if (snap.next.found) {
    props.next_cheap = { timestamp: { value: snap.nextStartEpoch } };
    props.next_cheap_price = numeric(oneDecimal(snap.next.avgCenti), 'c/kWh');
  }
  if (snap.cheapest.found) {
    props.cheapest_hour = { timestamp: { value: snap.cheapestStartEpoch } };
    props.cheapest_hour_price = numeric(oneDecimal(snap.cheapest.avgCenti), 'c/kWh');
  }
  const values: (number | null)[] = [];
  for (let i = snap.nowIdx; i < t.prices.length && values.length < SERIES_QUARTERS; i++) {
    values.push(t.prices[i] / 100);
  }
  props.prices = { series: { start: t.start + snap.nowIdx * QUARTER_S, stepSec: QUARTER_S,
    numericValue: { values: values, unit: 'c/kWh' } } };
  return {
    // the "now" price changes at the next quarter boundary
    validUntilMs: (t.start + (snap.nowIdx + 1) * QUARTER_S) * 1000,
    instances: [{ instanceId: 'default', properties: props }],
  };
}

function serveElectricity(env: SourceEnv, respond: Responder): void {
  const cfg = parsePluginConfig(env.getItem(PLUGIN_CONFIG_KEY));
  const cached: ElecTable | null = readJson(env, ELEC_CACHE_KEY);
  const hasCache = !!(cached && Array.isArray(cached.prices) && cached.prices.length > 0 && typeof cached.start === 'number');
  const nowS = Math.floor(env.now() / 1000);
  const ln = new Date(env.now());
  const midnight = new Date(ln.getFullYear(), ln.getMonth(), ln.getDate());
  const expectedEnd = elecExpectedTableEndEpoch(Math.floor(midnight.getTime() / 1000), ln.getHours());
  const tableEnd = hasCache ? cached!.start + cached!.prices.length * QUARTER_S : 0;
  const finish = (t: ElecTable | null) => {
    const e = t ? elecEnvelope(t, cfg.elec, env.now()) : null;
    if (e) { respond.data(e); } else { respond.error('UNKNOWN', 'no electricity prices for now'); }
  };
  if (hasCache && !elecFetchDue(false, nowS, cached!.at || 0, tableEnd, expectedEnd)) {
    finish(cached);
    return;
  }
  env.get('https://api.porssisahko.net/v2/latest-prices.json', (err, text) => {
    let table: ElecTable | null = null;
    if (!err) {
      try {
        const parsed = parseLatestPrices(JSON.parse(text));
        if (parsed.count > 0) { table = { at: nowS, start: parsed.startEpoch, prices: parsed.prices }; }
      } catch (e) { /* unparsable: fall back to the cache */ }
    }
    if (table) { env.setItem(ELEC_CACHE_KEY, JSON.stringify(table)); }
    finish(table || (hasCache ? cached : null));
  });
}

/***** crypto *****/

function cryptoEnvelope(rows: CoinRow[], json: any): any {
  return {
    instances: rows.map((r) => {
      const props: any = { name: { shortText: { text: coinLabel(r) } } };
      const price = json && json[r.coin] ? json[r.coin][r.vs] : undefined;
      const v = (typeof price === 'number' && isFinite(price)) ? priceValue(price, r.p, r.t) : null;
      if (v !== null) { props.price = numeric(v, coinLabel(r)); }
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
      const v = (typeof rate === 'number' && isFinite(rate)) ? priceValue(rate, r.p, r.t) : null;
      if (v !== null) { props.rate = numeric(v, r.base + '/' + r.quote); }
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
  if (key === 'electricity/spot_price') { serveElectricity(env, respond); }
  else if (key === 'finance/crypto') { serveCrypto(env, respond); }
  else if (key === 'finance/currency') { serveCurrency(env, respond); }
  else { respond.error('INVALID_REQUEST', 'unknown source ' + key); }
}
