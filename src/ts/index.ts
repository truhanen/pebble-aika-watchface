// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

import * as plugins from './plugins';
import { parseSelections } from './plugins_parse';
import { bakeLastValues, bakeLastIcons, LAST_ICONS_KEY, bakeLastGraphs, LAST_GRAPHS_KEY } from './plugin_last_values';
import { bakeSeriesMeta, recordSeriesMeta, SERIES_META_KEY } from './plugin_series_meta';
import { buildCatalogue, gatherInstances } from './plugins_catalog';
import { migrateClaySettings, migrateBluetoothRune } from './plugin_slots_alloc';
import { applyWidgetLists } from './config_apply';
import { migrateBarSizes, migrateIconHeights } from './size_migrate';
import pluginCatalogComponent from './config_plugin_catalog';
import { scrubLegacy } from './legacy_scrub';
import { defaultPluginSelections } from './plugin_defaults';

import Clay from 'pebble-clay';
import clayConfig from './config_clay';
import clayConfigCustom from './config_clay_custom';
import widgetListComponent from './config_widget_list';
import widgetFaceComponent from './config_widget_face';
import { isWatchPollRequest, isColdPollRequest } from './poll_request';
import { restoreRetiredKeys, alarmColorDict } from './config_send_keys';
import { buildConfigDict, flattenClayValues } from './config_dict';
import { createLiveConfig } from './live_config';
import { sendConfigDict } from './config_send';
import { READINGS_MESSAGE_TYPE, handleReadingsRequest } from './plugin_readings';
import { migrateAlarmSettings } from './alarm_migrate';
import { migrateWidgetGroups } from './widget_groups_migrate';
import { isGroupSlot } from './config_widget_dialog';
import { defaultWidgetLists } from './plugin_defaults';

const clay = new Clay(clayConfig, clayConfigCustom, { autoHandleEvents: false });
clay.registerComponent(widgetListComponent);
clay.registerComponent(widgetFaceComponent);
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

  // 1.x plugin rows (widget id 144+n) and weather widgets (ids 7, 8, 13, 37, 40..44) in the saved
  // config become plugin rows of the merged picker; the electricity / crypto / currency widgets
  // (14..19, 200..222) and the rows of Aika's former own plugin become Empty. The migrated lists
  // go to the watch right away (the same path as a config save), else an upgraded user would lose those widgets until the config page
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
// slots) -- this is the single shared, watch-driven poll.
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
        (isGroupSlot(e) && Array.isArray(e.members) && e.members.some((m: any) => m && m.id === 'p'))));
    });
  } catch (e) { return false; }
}

// Rewrites the widget lists saved in clay-settings from 1.x plugin rows (id 144+n, the
// selection in the old Plugins section / plugin_selections), 1.x weather widgets to
// plugin rows { id: 'p', sel } (the 1.x electricity / crypto / currency ones to Empty), so the config page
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
    // "Replaces above" alarms become "first" groups and second readings (Value #2) hstack groups, once (widget_groups_migrate.ts).
    if (window.localStorage.getItem('groups_migrated') !== '1') {
      if (migrateWidgetGroups(stored)) { changed = true; }
      window.localStorage.setItem('groups_migrated', '1');
    }
    // A bar used to be sized by its row's font: it becomes a length and a thickness in px of the same size (size_migrate.ts), once; the lists
    // go to the watch again, which holds the records of the old format (one byte fewer) until then.
    if (window.localStorage.getItem('bar_sizes_migrated') !== '1') {
      if (migrateBarSizes(stored)) { changed = true; }
      window.localStorage.setItem('bar_sizes_migrated', '1');
    }
    // An icon alone used to take its height from the row's font: it gets a Height of its own in px (the same), once.
    if (window.localStorage.getItem('icon_heights_migrated') !== '1') {
      if (migrateIconHeights(stored)) { changed = true; }
      window.localStorage.setItem('icon_heights_migrated', '1');
    }
    // The alarm placement moved to bits 2 + 4 of the signals byte (bit 16 used to mean Blank): push the lists
    // + alarms once more, so any old bit-16 records on the watch are overwritten. Only for a saved config.
    if (window.localStorage.getItem('alarm_place_pushed') !== '1') {
      if (['WidgetListCenter', 'WidgetList', 'WidgetListRight'].some((k) => Array.isArray(stored[k]))) { changed = true; }
      window.localStorage.setItem('alarm_place_pushed', '1');
    }
    // A line graph's WidgetGfx flags say which sides have ticks (they meant value / time axis in an earlier build, and nothing before
    // that): push the lists once more for a saved config with a graph, else the watch keeps its old records until the next save.
    if (window.localStorage.getItem('graph_sides_pushed') !== '1') {
      if (['WidgetListCenter', 'WidgetList', 'WidgetListRight'].some((k) => Array.isArray(stored[k]) && JSON.stringify(stored[k]).indexOf('"kind":"graph"') !== -1)) { changed = true; }
      window.localStorage.setItem('graph_sides_pushed', '1');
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
// Pebble.sendAppMessage as the (msg, ok, fail) function sendConfigDict takes.
function sendAppMessage(msg: Record<string, any>, ok: () => void, fail: () => void) {
  Pebble.sendAppMessage(msg, ok, fail);
}

function pushWidgetLists(settings: any) {
  const r = applyWidgetLists(settings, window.localStorage);
  if (r.dropped > 0) { console.log('plugins: ' + r.dropped + ' selections did not fit the 32 slots'); }
  // the alarm colours ride along (the watch holds the old warning colours' bytes until it is told)
  const dict: Record<string, any> = Object.assign({}, r.dict, alarmColorDict(settings));
  dict.SettingPollIntervalMin = plugins.pollIntervalMin();   // the placed plugin groups' shortest refresh
  sendConfigDict(dict, sendAppMessage, () => {
    plugins.notePollIntervalSent(dict.SettingPollIntervalMin);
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
      const lastIcons = bakeLastIcons(window.localStorage.getItem(LAST_ICONS_KEY), window.localStorage.getItem('plugin_selections'));
      if (lastIcons) { withLegacy.li = lastIcons; }   // the last bitmaps per reading (face_values.ts faceIconPaths)
      const lastGraphs = bakeLastGraphs(window.localStorage.getItem(LAST_GRAPHS_KEY), window.localStorage.getItem('plugin_selections'));
      if (lastGraphs) { withLegacy.lg = lastGraphs; }   // the last graph points per reading (face_values.ts fvGraphSeries)
      stored.PluginCatalog = JSON.stringify(withLegacy);
      window.localStorage.setItem('clay-settings', JSON.stringify(stored));
    } catch (e) { console.log('plugins: seeding catalogue failed ' + e); }
    done();
  });
}

Pebble.addEventListener('showConfiguration', () => {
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

// The Save path's apply, shared with the live one (live_config.ts): stores the page's settings the way
// Clay does, restores the retired keys, migrates / allocates and returns the dict for the watch.
// `response` is the page's JSON (or URI-encoded JSON) of Clay's serialize().
function applyConfigResponse(response: string): Record<string, any> {
  // getSettings(response, false) returns the raw parsed config keyed by
  // messageKey, with each value wrapped as { value: X[, precision] } (Clay's
  // serialize() shape); flattenClayValues unwraps them so each `s[k]` is the bare value.
  const settingsBefore = window.localStorage.getItem('clay-settings');
  const raw = clay.getSettings(response, false);
  // The page no longer has the retired Bluetooth / auto-battery / warning-border items, so this
  // save dropped their stored values; the alarm migration still needs them.
  try {
    // (only until the alarm migration has read and deleted them)
    const restored = window.localStorage.getItem('alarms_migrated') === '1' ? null : restoreRetiredKeys(settingsBefore, window.localStorage.getItem('clay-settings'));
    if (restored !== null) { window.localStorage.setItem('clay-settings', restored); }
  } catch (err) { console.log('restoring the retired settings failed ' + err); }
  return buildConfigDict(flattenClayValues(raw), window.localStorage, plugins.pollIntervalMin, console.log);
}

const live = createLiveConfig({
  apply: (response) => {
    // The live message leaves the (large, phone-seeded) plugin catalogue out: keep the stored one.
    const settings = JSON.parse(response);
    try {
      const stored = JSON.parse(window.localStorage.getItem('clay-settings') || '{}') || {};
      if (stored.PluginCatalog !== undefined && settings.PluginCatalog === undefined) {
        settings.PluginCatalog = { value: stored.PluginCatalog };
      }
    } catch (e) { /* no stored catalogue */ }
    return applyConfigResponse(JSON.stringify(settings));
  },
  selections: () => window.localStorage.getItem('plugin_selections'),
  send: (dict, ok, fail) => {
    console.log('Preparing live message: ' + JSON.stringify(dict));
    sendConfigDict(dict, sendAppMessage, ok, () => {
      window.localStorage.removeItem('header_last_sent');   // not delivered: let the next plugin poll resend the headers
      fail();
    });
  },
  sent: (dict) => plugins.notePollIntervalSent(dict.SettingPollIntervalMin),
  refresh: (force) => plugins.updatePlugins(force),
  log: (m) => console.log(m),
});

// A config page on a phone app with config messaging applies each change at once (config_clay_custom.ts).
Pebble.addEventListener('configmessage', (e: any) => {
  if (e && e.data && e.data.type === READINGS_MESSAGE_TYPE) {   // the widget dialog's Reading dropdown asks for the current values
    handleReadingsRequest(e.data, {
      subscribe: (typeof Pebble.subscribeToSource === 'function') ? (req) => Pebble.subscribeToSource!(req) : undefined,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (t) => clearTimeout(t),
      now: () => Date.now(),
    }, (reply) => {
      // remember the series shapes like a widget fetch does, so the next page bakes them (item.sm)
      if (reply && reply.ok && reply.series) {
        Object.keys(reply.series).forEach((prop) => {
          try {
            const next = recordSeriesMeta(window.localStorage.getItem(SERIES_META_KEY),
              e.data.plugin + '|' + e.data.category + '|' + e.data.item + '|' + prop, reply.series[prop][0], reply.series[prop][1], reply.series[prop][2]);
            if (next !== null) { window.localStorage.setItem(SERIES_META_KEY, next); }
          } catch (err) { /* storage full: the page falls back to defaults */ }
        });
      }
      if (typeof e.respond === 'function') { e.respond(reply); }
    });
    return;
  }
  live.handle(e && e.data, (reply) => { if (e && typeof e.respond === 'function') { e.respond(reply); } });
});

Pebble.addEventListener('webviewclosed', (e) => {
  if (!e || !e.response) { console.log('No settings changed!'); return; }

  const dict = applyConfigResponse(e.response);

  console.log('Preparing message: ' + JSON.stringify(dict));
  sendConfigDict(dict, sendAppMessage, () => {
    plugins.notePollIntervalSent(dict.SettingPollIntervalMin);
    live.noteSent(dict);
    plugins.updatePlugins(true);
  }, () => {
    console.log('Failed to send config data!');
    live.noteFailed();
    window.localStorage.removeItem('header_last_sent');   // not delivered: let the next plugin poll resend the headers
  });
});
