// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Pure helpers for the configurable currency-pair list: validating config rows,
   building the ExchangeRate-API request per base and counting usable rates. No Pebble/browser
   globals, so unit-testable with `node --test`. The pair list comes from config
   at runtime (read in currency.ts); this module never hardcodes pairs. */

export interface CurrencyRow {
  wid: number;      // stable widget id in [216, 223)
  base: string;     // 3-letter ISO, uppercase (request base)
  quote: string;    // 3-letter ISO, uppercase (looked up in rates)
  label: string;    // widget label; '' -> auto = quote currency
}

const BASE_URL = 'https://open.er-api.com/v6/latest/';

function up(s: any): string {
  return (typeof s === 'string') ? s.trim().toUpperCase() : '';
}

export function normalizeRows(raw: any): CurrencyRow[] {
  const arr: any[] = Array.isArray(raw) ? raw : [];
  const out: CurrencyRow[] = [];
  for (let i = 0; i < arr.length; i++) {
    const r = arr[i];
    if (!r || typeof r !== 'object') { continue; }
    const wid = parseInt(r.wid, 10);
    const base = up(r.base);
    const quote = up(r.quote);
    if (isNaN(wid) || base === '' || quote === '') { continue; }
    const label = (typeof r.label === 'string') ? r.label : '';
    out.push({ wid: wid, base: base, quote: quote, label: label });
  }
  return out;
}

export function distinctBases(rows: CurrencyRow[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (out.indexOf(rows[i].base) === -1) { out.push(rows[i].base); }
  }
  return out;
}

export function buildRateUrl(base: string): string {
  return BASE_URL + base;
}

export function labelFor(r: CurrencyRow): string {
  // Empty label -> "BASE/QUOTE" (e.g. "EUR/USD") for stacked display as a fraction.
  // Custom labels are sent unchanged.
  return r.label !== '' ? r.label : r.base + '/' + r.quote;
}

export function countValidRates(rows: CurrencyRow[], ratesByBase: any): number {
  let n = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rates = ratesByBase ? ratesByBase[r.base] : undefined;
    const rate = rates ? rates[r.quote] : undefined;
    if (typeof rate === 'number' && isFinite(rate)) { n++; }
  }
  return n;
}
