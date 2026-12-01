// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Pure helpers for the configurable crypto coin list: validating config rows,
   building the CoinGecko request and counting usable prices. No Pebble/browser globals, so
   unit-testable with `node --test`. The coin list itself comes from config at
   runtime (read in crypto.ts); this module never hardcodes coins. */

export interface CoinRow {
  wid: number;      // stable widget id (15/16/17 legacy, or 200+)
  coin: string;     // CoinGecko id, e.g. 'bitcoin'
  vs: string;       // 'usd' | 'eur'
  label: string;    // widget label; '' -> uppercased coin id
}

const BASE_URL = 'https://api.coingecko.com/api/v3/simple/price';

export function normalizeRows(raw: any): CoinRow[] {
  const arr: any[] = Array.isArray(raw) ? raw : [];
  const out: CoinRow[] = [];
  for (let i = 0; i < arr.length; i++) {
    const r = arr[i];
    if (!r || typeof r !== 'object') { continue; }
    const wid = parseInt(r.wid, 10);
    const coin = typeof r.coin === 'string' ? r.coin : '';
    if (isNaN(wid) || coin === '') { continue; }
    const vs = (r.vs === 'eur') ? 'eur' : 'usd';
    const label = (typeof r.label === 'string') ? r.label : '';
    out.push({ wid: wid, coin: coin, vs: vs, label: label });
  }
  return out;
}

function uniq(values: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < values.length; i++) {
    if (out.indexOf(values[i]) === -1) { out.push(values[i]); }
  }
  return out;
}

export function buildPriceUrl(rows: CoinRow[]): string {
  const ids = uniq(rows.map((r) => r.coin));
  const vs = uniq(rows.map((r) => r.vs));
  return BASE_URL + '?ids=' + ids.join(',') +
    '&vs_currencies=' + vs.join(',') + '&precision=8';
}

export function labelFor(r: CoinRow): string {
  const name = r.label !== '' ? r.label : r.coin.toUpperCase();
  // If the name already contains '/', send it unchanged (custom label with fraction).
  // Otherwise, append the quote currency to form BASE/QUOTE for stacked display.
  return name.indexOf('/') !== -1 ? name : name + '/' + r.vs.toUpperCase();
}

/* How many configured coins resolved to a usable price in this response. A
   rate-limited / error response (e.g. CoinGecko's 429 JSON body) carries none of
   the requested coin keys, so this is 0 — the caller uses that to skip sending,
   leaving the watch's last-good prices intact instead of blanking them to "--". */
export function countValidPrices(rows: CoinRow[], json: any): number {
  let n = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const price = json && json[r.coin] ? json[r.coin][r.vs] : undefined;
    if (typeof price === 'number' && isFinite(price)) { n++; }
  }
  return n;
}
