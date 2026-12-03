// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

import * as plugins from './plugins';
import { parseSelections } from './plugins_parse';
import { bakeLastValues } from './plugin_last_values';
import { bakeSeriesMeta, SERIES_META_KEY } from './plugin_series_meta';
import { buildCatalogue, gatherInstances } from './plugins_catalog';
import { migrateClaySettings, migrateBluetoothRune, legacyNames } from './plugin_slots_alloc';
import { applyWidgetLists, writePluginConfig } from './config_apply';
import pluginCatalogComponent from './config_plugin_catalog';
import cryptoListComponent from './config_crypto_list';
import currencyListComponent from './config_currency_list';
import { scrubLegacy } from './legacy_scrub';
import { defaultPluginSelections } from './plugin_defaults';
import { migrateCryptoList } from './crypto_migrate';

import Clay from 'pebble-clay';
import clayConfig from './config_clay';
import clayConfigCustom from './config_clay_custom';
import widgetListComponent from './config_widget_list';
import widgetFaceComponent from './config_widget_face';
import { isWatchPollRequest, isColdPollRequest } from './poll_request';
import { toAppMessageValue } from './app_message_value';
import { STRAIGHT_THROUGH_KEYS, COLOR_KEYS, restoreRetiredKeys, colorInt, alarmColorDict } from './config_send_keys';
import { migrateAlarmSettings } from './alarm_migrate';
import { defaultWidgetLists } from './plugin_defaults';

const clay = new Clay(clayConfig, clayConfigCustom, { autoHandleEvents: false });
clay.registerComponent(widgetListComponent);
clay.registerComponent(widgetFaceComponent);
clay.registerComponent(cryptoListComponent);
clay.registerComponent(currencyListComponent);
clay.registerComponent(pluginCatalogComponent);

// Listen for when the watchface is opened.
//
// NOTE: this fires on EVERY watchface relaunch -- PebbleOS runs one app at a time, so
// opening any watchapp kills the watchface and exiting it starts this JS again. It
// therefore must NOT fetch: the watch persists every plugin slot's data and restores it at
// launch, so a relaunch needs no phone traffic at all. When the watch's persist really
// is empty (reinstall / wipe), the watch itself asks for a forced round via a COLD
// poll request -- see poll_request.ts and main.c's cold_scan_cb.
Pebble.addEventListener('ready', () => {
  console.log('JS component is now READY');

  // Tuya and the built-in weather were removed: drop their leftover phone-side config and
  // caches (idempotent).
  scrubLegacy();

  // A 1.x user from before the configurable coin list: seed CryptoList from the legacy coin flags
  // (once), so the plugin and the 15/16/17 widget migration see the coins.
  migrateCryptoList();

  // Aika's own plugin (plugin.js) reads its settings from localStorage, which only this PKJS
  // writes: refresh them from the saved Clay settings so an upgraded 1.x user's coin / pair
  // lists and electricity parameters work before the first config save.
  writeStoredPluginConfig();

  // 1.x plugin rows (widget id 144+n), weather widgets (ids 7, 8, 13, 37, 40..44) and
  // electricity / crypto / currency widgets (14, 15..19, 200..222) in the saved config become
  // plugin rows of the merged picker. The migrated lists go to the watch right away (the same
  // path as a config save), else an upgraded user would lose those widgets until the config page
  // is opened again.
  const migrated = migrateStoredConfig();
  if (migrated) { pushWidgetLists(migrated); }

  // A fresh install (or a 1.x one that never stored plugin selections): the watch's default
  // list shows the Weather plugin's condition icon and temperature in plugin slots 0 / 1, so
  // the phone must serve exactly those before the first config save.
  if (window.localStorage.getItem('plugin_selections') === null) {
    window.localStorage.setItem('plugin_selections', JSON.stringify(defaultPluginSelections()));
    if (defaultListInUse()) { window.localStorage.setItem('disable_plugins', 'no'); }
  }

  // Seed the plugin-poll flag on first ever run; a config save re-derives it from the placed
  // widget ids after that.
  if (window.localStorage.getItem('disable_plugins') === null) {
    window.localStorage.setItem('disable_plugins', 'yes');
  }
});

// Listen for incoming messages
// when one is received, we treat it as the watch's request for fresh phone data (the plugin
// slots, Aika's own plugin's sources included) -- this is the single shared, watch-driven poll.
Pebble.addEventListener('appmessage', (msg) => {
  console.log('Recieved message: ' + JSON.stringify(msg.payload));

  // Only the watch's own data-poll request (dummy key "0") triggers a phone fetch.
  if (!isWatchPollRequest(msg.payload)) {
    return;
  }

  // A cold request means the watch has no data for a placed widget (its persist was
  // wiped); it bypasses every per-source throttle AND the "unchanged" suppression,
  // which is the only way to repopulate a wiped watch from the phone's cache.
  const cold = isColdPollRequest(msg.payload);

  // NOTE: never force a disable_* flag to 'no' here: webviewclosed derives them from the
  // placed widget ids, and forcing one would fetch a source nobody placed on every poll.
  plugins.updatePlugins(cold);
});

// True when the watch still runs its default list (no config was ever saved: no clay-settings)
// or the saved lists hold a plugin row: the plugin poll is needed.
function defaultListInUse(): boolean {
  try {
    const raw = window.localStorage.getItem('clay-settings');
    if (!raw) { return true; }
    const stored = JSON.parse(raw) || {};
    return ['WidgetListCenter', 'WidgetList', 'WidgetListRight'].some((k) => {
      const l = stored[k];
      return Array.isArray(l) && l.some((e: any) => e && (e.id === 'p' ||
        (e.rotating && Array.isArray(e.members) && e.members.some((m: any) => m && m.id === 'p'))));
    });
  } catch (e) { return false; }
}

// Writes the settings of Aika's own plugin from the saved Clay settings (plugin_config.ts).
function writeStoredPluginConfig() {
  try {
    const stored = JSON.parse(window.localStorage.getItem('clay-settings') || '{}') || {};
    writePluginConfig(stored, window.localStorage);
  } catch (e) { console.log('plugin config: writing failed ' + e); }
}

// Rewrites the widget lists saved in clay-settings from 1.x plugin rows (id 144+n, the
// selection in the old Plugins section / plugin_selections), 1.x weather widgets and the 1.x
// electricity / crypto / currency widgets to plugin rows { id: 'p', sel }, so the config page
// and the lists sent to the watch agree. The slots stay valid: the allocation gives every
// selection its old slot again (plugin_slots_alloc.ts). Returns the migrated settings object
// when anything changed, else null.
function migrateStoredConfig(): any {
  try {
    const stored = JSON.parse(window.localStorage.getItem('clay-settings') || '{}') || {};
    const selections = parseSelections(window.localStorage.getItem('plugin_selections'));
    let changed = migrateClaySettings(stored, selections);
    // Bluetooth (38) is a boolean with Value + icon now: its saved rows were icon-only; convert them once.
    if (window.localStorage.getItem('bt_rune_migrated') !== '1') {
      if (migrateBluetoothRune(stored)) { changed = true; }
      window.localStorage.setItem('bt_rune_migrated', '1');
    }
    // The old auto-battery / Bluetooth / warning-border settings become alarm rows, once.
    if (window.localStorage.getItem('alarms_migrated') !== '1') {
      if (!['WidgetListCenter', 'WidgetList', 'WidgetListRight'].some((k) => Array.isArray(stored[k]))) {
        // Never configured (a fresh install, or a 1.x user who never opened the page): the old defaults
        // are what the watch did, which the default lists (with the Bluetooth alarm row) express.
        const d = defaultWidgetLists();
        stored.WidgetListCenter = d.center; stored.WidgetList = d.left; stored.WidgetListRight = d.right;
        stored.SettingAlarmBgColor = 0xFF0000; stored.SettingAlarmFgColor = 0xFFFFFF;
      } else {
        migrateAlarmSettings(stored);
      }
      window.localStorage.setItem('alarms_migrated', '1');
      changed = true;
    }
    // The alarm placement moved to bits 2 + 4 of the signals byte (bit 16 used to mean Blank): push the lists
    // + alarms once more, so any old bit-16 records on the watch are overwritten. Only for a saved config.
    if (window.localStorage.getItem('alarm_place_pushed') !== '1') {
      if (['WidgetListCenter', 'WidgetList', 'WidgetListRight'].some((k) => Array.isArray(stored[k]))) { changed = true; }
      window.localStorage.setItem('alarm_place_pushed', '1');
    }
    if (changed) {
      window.localStorage.setItem('clay-settings', JSON.stringify(stored));
      return stored;
    }
  } catch (e) { console.log('plugins: migrating the saved lists failed ' + e); }
  return null;
}

// Sends the three widget lists of `settings` (allocating the plugin slots, see config_apply.ts)
// to the watch, then refreshes the plugin data for the new slots. The widget part of a config
// save; also used for the automatic push after the migration at 'ready'.
function pushWidgetLists(settings: any) {
  const r = applyWidgetLists(settings, window.localStorage);
  if (r.dropped > 0) { console.log('plugins: ' + r.dropped + ' selections did not fit the 32 slots'); }
  // the alarm colours ride along (the watch holds the old warning colours' bytes until it is told)
  const dict: Record<string, any> = Object.assign({}, r.dict, alarmColorDict(settings));
  Pebble.sendAppMessage(dict, () => {
    plugins.updatePlugins(true);
  }, () => {
    console.log('Failed to send the migrated widget lists!');
    window.localStorage.removeItem('header_last_sent');   // not delivered: let the next plugin poll resend the headers
  });
}

// Bake the plugin catalogue (Pebble.enumeratePlugins(), supported shapes only, plus the
// instance names of multi-instance items) into clay-settings for the widgetList components.
// Empty catalogue when the phone app has no plugin support. `l` carries the saved selections
// (by slot) for the migration of 1.x rows the config page might still meet.
const PLUGIN_CATALOGUE_TIMEOUT_MS = 2000;   // never hold the config page back longer
function seedPluginCatalog(done: () => void) {
  let enumerated: any[] = [];
  try {
    if (typeof Pebble.enumeratePlugins === 'function') { enumerated = Pebble.enumeratePlugins() || []; }
  } catch (e) { console.log('plugins: enumerate failed ' + e); }
  const cat: any = buildCatalogue(enumerated);
  gatherInstances(cat, typeof Pebble.subscribeToSource === 'function'
    ? (req: any) => Pebble.subscribeToSource!(req) : undefined, PLUGIN_CATALOGUE_TIMEOUT_MS, (full) => {
    try {
      const stored = JSON.parse(window.localStorage.getItem('clay-settings') || '{}') || {};
      const withLegacy: any = full;
      bakeSeriesMeta(full, window.localStorage.getItem(SERIES_META_KEY));   // item.sm: the series' step / length for the Window row
      const sels = parseSelections(window.localStorage.getItem('plugin_selections'));
      if (sels.length > 0) { withLegacy.l = sels; }
      const lastValues = bakeLastValues(window.localStorage.getItem('plugins_last_sent'), window.localStorage.getItem('plugin_selections'));
      if (lastValues) { withLegacy.lv = lastValues; }   // (`v` is the catalogue version) the config-page preview's plugin values (face_values.ts)
      withLegacy.nm = legacyNames(stored);   // names of the 1.x coins / pairs, for the row label snapshots
      stored.PluginCatalog = JSON.stringify(withLegacy);
      window.localStorage.setItem('clay-settings', JSON.stringify(stored));
    } catch (e) { console.log('plugins: seeding catalogue failed ' + e); }
    done();
  });
}

Pebble.addEventListener('showConfiguration', () => {
  migrateCryptoList();
  migrateStoredConfig();
  let opened = false;
  const openConfig = () => {
    if (opened) { return; }
    opened = true;
    Pebble.openURL(clay.generateUrl());
  };
  // The plugin catalogue is seeded into clay-settings before the URL is generated; it is
  // time-bounded inside gatherInstances.
  seedPluginCatalog(openConfig);
});

Pebble.addEventListener('webviewclosed', (e) => {
  if (!e || !e.response) { console.log('No settings changed!'); return; }

  // getSettings(response, false) returns the raw parsed config keyed by
  // messageKey, with each value wrapped as { value: X[, precision] } (Clay's
  // serialize() shape). Flatten those wrappers into `s` so each `s[k]` is the
  // bare value the rest of this handler expects.
  const settingsBefore = window.localStorage.getItem('clay-settings');
  const raw = clay.getSettings(e.response, false);
  // The page no longer has the retired Bluetooth / auto-battery / warning-border items, so this
  // save dropped their stored values; the alarm migration still needs them.
  try {
    // (only until the alarm migration has read and deleted them)
    const restored = window.localStorage.getItem('alarms_migrated') === '1' ? null : restoreRetiredKeys(settingsBefore, window.localStorage.getItem('clay-settings'));
    if (restored !== null) { window.localStorage.setItem('clay-settings', restored); }
  } catch (err) { console.log('restoring the retired settings failed ' + err); }
  const s: Record<string, any> = {};
  Object.keys(raw).forEach((k) => {
    const v = raw[k];
    s[k] = (v && typeof v === 'object' && 'value' in v) ? v.value : v;
  });

  const dict: Record<string, any> = {};

  // colors: Clay returns a 24-bit RGB decimal int; C decodes via GColorFromHEX
  COLOR_KEYS.forEach((k) => {
    if (s[k] !== undefined && s[k] !== null) { dict[k] = colorInt(s[k]); }
  });

  // Straight-through settings. Clay returns radiogroup/select/input values as
  // strings (DOM values), so coerce every numeric watch key to int; only genuine
  // string settings (alt-clock name, decimal separator char) stay as-is.
  const STRING_KEYS: Record<string, boolean> = { SettingAltClockName: true, SettingDecimalSep: true };
  STRAIGHT_THROUGH_KEYS.forEach((k) => {
    if (s[k] === undefined || s[k] === null || s[k] === '') { return; }
    dict[k] = toAppMessageValue(s[k], !!STRING_KEYS[k]);
  });
  if (dict.SettingPollIntervalMin === undefined || isNaN(dict.SettingPollIntervalMin)) {
    dict.SettingPollIntervalMin = 30;
  }

  // Aika's own plugin (plugin.js) reads its coin / pair lists and electricity parameters from
  // localStorage (plugin_config.ts): write them from the saved settings. The decimal electricity
  // fields (snt/kWh, phone-only messageKeys) are converted there.
  writePluginConfig(s, window.localStorage);

  // widget lists -> three v2 byte-array keys the watch draws (centre column, left / right
  // edge; see docs/widget_contract.md). Plugin rows ({id:'p', sel}) get their slots first
  // (config_apply.ts); plugin_selections (read by plugins.ts) is rewritten to match.
  const applied = applyWidgetLists(s, window.localStorage);
  if (applied.dropped > 0) { console.log('plugins: ' + applied.dropped + ' selections did not fit the 32 slots'); }
  dict.SettingCenterWidgetList = applied.dict.SettingCenterWidgetList;
  dict.SettingWidgetList = applied.dict.SettingWidgetList;
  dict.SettingRightWidgetList = applied.dict.SettingRightWidgetList;
  if (applied.dict.WidgetAlarms) { dict.WidgetAlarms = applied.dict.WidgetAlarms; }   // absent = no alarms
  if (applied.dict.WidgetHeaders) { dict.WidgetHeaders = applied.dict.WidgetHeaders; }   // absent = no headers

  console.log('Preparing message: ' + JSON.stringify(dict));
  Pebble.sendAppMessage(dict, () => {
    // The plugin data may be stale (new coins, other parameters): after a save read Aika's own
    // plugin's sources fresh. The one-shot subscriptions of plugins.ts ask for maxStalenessMs 0.
    plugins.updatePlugins(true, true);
  }, () => {
    console.log('Failed to send config data!');
    window.localStorage.removeItem('header_last_sent');   // not delivered: let the next plugin poll resend the headers
  });
});
