// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* The configuration of Aika's own phone plugin (plugin.js, src/ts/plugin/). The plugin and
   the watchface's PKJS share one localStorage (same uuid), and the plugin runs cold-started
   per request with no access to Clay, so the PKJS writes the plugin's settings under ONE key,
   PLUGIN_CONFIG_KEY, as JSON:
     { v: 1,
       crypto:   [ { wid, coin, vs, p, t, label } ... ]   normalized CryptoList rows,
       currency: [ { wid, base, quote, p, t, label } ... ] normalized CurrencyList rows,
       elec:     { quietStart, quietEnd, factorPct, floorCenti, ceilingCenti } }
   It is written (buildPluginConfig from the Clay settings) on every config save and once at
   'ready' (so an upgraded 1.x user's coin list and electricity settings work before the first
   save). Reading is tolerant: anything missing or out of range falls back to the defaults.
   Pure (no Pebble globals): unit-tested in tests/plugin_config.test.js. */

import { CoinRow, normalizeRows as normalizeCoinRows } from './crypto_parse';
import { CurrencyRow, normalizeRows as normalizeCurrencyRows } from './currency_parse';
import { ElecParams, DEFAULT_ELEC_PARAMS } from './electricity_calc';

export const PLUGIN_CONFIG_KEY = 'aika_plugin_config';

export interface PluginConfig {
  v: 1;
  crypto: CoinRow[];
  currency: CurrencyRow[];
  elec: ElecParams;
}

function intIn(raw: any, lo: number, hi: number, dflt: number): number {
  const n = parseInt(raw, 10);
  return (isNaN(n) || n < lo || n > hi) ? dflt : n;
}

// snt/kWh decimal (a string or number from the config page) -> 0.01 snt, or the default.
function centiOf(raw: any, dflt: number): number {
  if (raw === undefined || raw === null || raw === '') { return dflt; }
  const f = parseFloat(String(raw).replace(',', '.'));
  if (isNaN(f)) { return dflt; }
  const c = Math.round(f * 100);
  return (c < -32768 || c > 32767) ? dflt : c;
}

export function normalizeElec(raw: any): ElecParams {
  const d = DEFAULT_ELEC_PARAMS;
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    quietStart: intIn(r.quietStart, 0, 23, d.quietStart),
    quietEnd: intIn(r.quietEnd, 0, 23, d.quietEnd),
    factorPct: intIn(r.factorPct, 1, 100, d.factorPct),
    floorCenti: intIn(r.floorCenti, -32768, 32767, d.floorCenti),
    ceilingCenti: intIn(r.ceilingCenti, -32768, 32767, d.ceilingCenti),
  };
}

// The plugin config from the saved Clay settings (clay-settings: flat messageKey -> value).
export function buildPluginConfig(clay: any): PluginConfig {
  const c = clay && typeof clay === 'object' ? clay : {};
  return {
    v: 1,
    crypto: normalizeCoinRows(c.CryptoList),
    currency: normalizeCurrencyRows(c.CurrencyList),
    elec: normalizeElec({
      quietStart: c.SettingElecQuietStart,
      quietEnd: c.SettingElecQuietEnd,
      factorPct: c.SettingElecCheapFactorPct,
      floorCenti: centiOf(c.elec_cheap_floor, DEFAULT_ELEC_PARAMS.floorCenti),
      ceilingCenti: centiOf(c.elec_cheap_ceiling, DEFAULT_ELEC_PARAMS.ceilingCenti),
    }),
  };
}

// The stored JSON -> a clean config (defaults for anything missing / garbled).
export function parsePluginConfig(json: string | null): PluginConfig {
  let o: any = null;
  try { o = JSON.parse(json || 'null'); } catch (e) { o = null; }
  if (!o || typeof o !== 'object') { o = {}; }
  return {
    v: 1,
    crypto: normalizeCoinRows(o.crypto),
    currency: normalizeCurrencyRows(o.currency),
    elec: normalizeElec(o.elec),
  };
}

export function serializePluginConfig(cfg: PluginConfig): string {
  return JSON.stringify(cfg);
}
