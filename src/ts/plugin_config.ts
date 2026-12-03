// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* The configuration of Aika's own phone plugin (plugin.js, src/ts/plugin/). The plugin and
   the watchface's PKJS share one localStorage (same uuid), and the plugin runs cold-started
   per request with no access to Clay, so the PKJS writes the plugin's settings under ONE key,
   PLUGIN_CONFIG_KEY, as JSON:
     { v: 1,
       crypto:   [ { wid, coin, vs, p, t, label } ... ]   normalized CryptoList rows,
       currency: [ { wid, base, quote, p, t, label } ... ] normalized CurrencyList rows }
   It is written (buildPluginConfig from the Clay settings) on every config save and once at
   'ready' (so an upgraded 1.x user's coin list works before the first save).
   Reading is tolerant: anything missing or out of range falls back to the defaults.
   Pure (no Pebble globals): unit-tested in tests/plugin_config.test.js. */

import { CoinRow, normalizeRows as normalizeCoinRows } from './crypto_parse';
import { CurrencyRow, normalizeRows as normalizeCurrencyRows } from './currency_parse';

export const PLUGIN_CONFIG_KEY = 'aika_plugin_config';

export interface PluginConfig {
  v: 1;
  crypto: CoinRow[];
  currency: CurrencyRow[];
}

// The plugin config from the saved Clay settings (clay-settings: flat messageKey -> value).
export function buildPluginConfig(clay: any): PluginConfig {
  const c = clay && typeof clay === 'object' ? clay : {};
  return {
    v: 1,
    crypto: normalizeCoinRows(c.CryptoList),
    currency: normalizeCurrencyRows(c.CurrencyList),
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
  };
}

export function serializePluginConfig(cfg: PluginConfig): string {
  return JSON.stringify(cfg);
}
