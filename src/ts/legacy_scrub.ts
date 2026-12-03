// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Features that were removed leave config keys and cached data in the phone's storage:
//   Tuya (1.1.0: a third-party plugin provides it now), the built-in weather (2.0:
//   the phone's Weather plugin provides it, see the widget migration in
//   config_widget_dialog.ts) and Aika's own phone plugin (electricity, crypto, currency: separate
//   plugins provide them; its widget rows become Empty, same file). This drops those leftovers from clay-settings and
//   localStorage. Idempotent and cheap; run at every 'ready'.
const LEGACY_CLAY_KEYS = [
  'TuyaAccessId', 'TuyaAccessSecret', 'TuyaRegion', 'TuyaCatalog', 'TuyaList', 'TuyaLedList',
  'SettingUseMetric', 'SettingPrecipUnit', 'weather_loc_mode', 'weather_loc', 'weather_loc_lat',
  'weather_loc_lng', 'weather_datasource',
  'SettingElecQuietStart', 'SettingElecQuietEnd', 'SettingElecCheapFactorPct', 'elec_cheap_floor', 'elec_cheap_ceiling',
  'CryptoList', 'CurrencyList',
  'SettingShowLeadingZero',
  'SettingPollIntervalMin',   // the Data refresh interval: derived per plugin widget now (plugin_refresh.ts)
];
const LEGACY_STORAGE_KEYS = [
  'disable_tuya', 'tuya_last_sent', 'tuya_leds_last_sent', 'tuya_last_fetch', 'tuya-catalog', 'tuya-token',
  'disable_weather', 'weather_loc', 'weather_loc_lat', 'weather_loc_lng', 'weather_datasource',
  'weather_api_key', 'weather_last_sent', 'weather_loc_cache_time',
  'aika_elec_cache', 'aika_crypto_cache', 'aika_currency_cache', 'aika_plugin_config',
  'disable_btc', 'disable_xmr', 'disable_eurusd', 'disable_crypto', 'disable_currency', 'disable_electricity',
];
export function scrubLegacy() {
  try {
    const raw = window.localStorage.getItem('clay-settings');
    if (raw) {
      const stored = JSON.parse(raw);
      if (stored && typeof stored === 'object') {
        let changed = false;
        LEGACY_CLAY_KEYS.forEach((k) => { if (k in stored) { delete stored[k]; changed = true; } });
        if (changed) { window.localStorage.setItem('clay-settings', JSON.stringify(stored)); }
      }
    }
  } catch (e) { /* unparsable clay-settings: leave it alone */ }
  LEGACY_STORAGE_KEYS.forEach((k) => { try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ } });
}
