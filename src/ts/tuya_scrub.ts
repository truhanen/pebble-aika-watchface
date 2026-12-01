// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Tuya support was removed (a third-party plugin provides it now). This drops its leftover
// config keys and cached data from the phone's storage. Idempotent and cheap.
const TUYA_CLAY_KEYS = ['TuyaAccessId', 'TuyaAccessSecret', 'TuyaRegion', 'TuyaCatalog', 'TuyaList', 'TuyaLedList'];
const TUYA_STORAGE_KEYS = ['disable_tuya', 'tuya_last_sent', 'tuya_leds_last_sent', 'tuya_last_fetch',
  'tuya-catalog', 'tuya-token'];
export function scrubTuya() {
  try {
    const raw = window.localStorage.getItem('clay-settings');
    if (raw) {
      const stored = JSON.parse(raw);
      if (stored && typeof stored === 'object') {
        let changed = false;
        TUYA_CLAY_KEYS.forEach((k) => { if (k in stored) { delete stored[k]; changed = true; } });
        if (changed) { window.localStorage.setItem('clay-settings', JSON.stringify(stored)); }
      }
    }
  } catch (e) { /* unparsable clay-settings: leave it alone */ }
  TUYA_STORAGE_KEYS.forEach((k) => { try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ } });
}
