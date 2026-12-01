// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

import * as electricity from './electricity';
import * as crypto from './crypto';
import * as currency from './currency';
import * as plugins from './plugins';
import { anyPluginWidget, serializeSelections, parseSelections } from './plugins_parse';
import { buildCatalogue, gatherInstances } from './plugins_catalog';
import { allocatePluginSlots, migrateClaySettings } from './plugin_slots_alloc';
import { migrateLegacyList } from './config_widget_dialog';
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
import { widgetListToPayload, widgetListIds } from './widget_list_payload';
import { isWatchPollRequest, isColdPollRequest } from './poll_request';
import { toAppMessageValue } from './app_message_value';
import { STRAIGHT_THROUGH_KEYS, COLOR_KEYS } from './config_send_keys';

const clay = new Clay(clayConfig, clayConfigCustom, { autoHandleEvents: false });
clay.registerComponent(widgetListComponent);
clay.registerComponent(cryptoListComponent);
clay.registerComponent(currencyListComponent);
clay.registerComponent(pluginCatalogComponent);

// Listen for when the watchface is opened.
//
// NOTE: this fires on EVERY watchface relaunch -- PebbleOS runs one app at a time, so
// opening any watchapp kills the watchface and exiting it starts this JS again. It
// therefore must NOT fetch: the watch persists every source's data and restores it at
// launch, so a relaunch needs no phone traffic at all. When the watch's persist really
// is empty (reinstall / wipe), the watch itself asks for a forced round via a COLD
// poll request -- see poll_request.ts and main.c's cold_scan_cb.
Pebble.addEventListener('ready', () => {
  console.log('JS component is now READY');

  // Tuya and the built-in weather were removed: drop their leftover phone-side config and
  // caches (idempotent).
  scrubLegacy();

  // 1.x plugin rows (widget id 144+n) and weather widgets (ids 7, 8, 13, 37, 40..44) in the
  // saved config become plugin rows of the merged picker.
  migrateStoredConfig();

  // A fresh install (or a 1.x one that never stored plugin selections): the watch's default
  // list shows the Weather plugin's condition icon and temperature in plugin slots 0 / 1, so
  // the phone must serve exactly those before the first config save.
  if (window.localStorage.getItem('plugin_selections') === null) {
    window.localStorage.setItem('plugin_selections', JSON.stringify(defaultPluginSelections()));
    if (defaultListInUse()) { window.localStorage.setItem('disable_plugins', 'no'); }
  }

  // Seed the per-source enable flags on first ever run; webviewclosed re-derives them
  // from the placed widget ids after that.
  if (window.localStorage.getItem('disable_electricity') === null) {
    window.localStorage.setItem('disable_electricity', 'yes');
  }
  if (window.localStorage.getItem('disable_crypto') === null) {
    window.localStorage.setItem('disable_crypto', 'yes');
  }
  if (window.localStorage.getItem('disable_currency') === null) {
    window.localStorage.setItem('disable_currency', 'yes');
  }
  if (window.localStorage.getItem('disable_plugins') === null) {
    window.localStorage.setItem('disable_plugins', 'yes');
  }
});

// Listen for incoming messages
// when one is received, we treat it as the watch's request for fresh phone data
// (plugins + electricity + crypto + currency) -- this is the single shared, watch-driven poll.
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
  electricity.updateElectricity(cold);
  crypto.updateCrypto(cold);
  currency.updateCurrency(cold);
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

// Rewrites the widget lists saved in clay-settings from 1.x plugin rows (id 144+n, the
// selection in the old Plugins section / plugin_selections) and 1.x weather widgets to plugin
// rows { id: 'p', sel }, so the config page and the lists sent to the watch agree. The slots stay valid: the first
// save allocates every selection its old slot again (plugin_slots_alloc.ts).
function migrateStoredConfig() {
  try {
    const stored = JSON.parse(window.localStorage.getItem('clay-settings') || '{}') || {};
    const selections = parseSelections(window.localStorage.getItem('plugin_selections'));
    if (migrateClaySettings(stored, selections)) {
      window.localStorage.setItem('clay-settings', JSON.stringify(stored));
    }
  } catch (e) { console.log('plugins: migrating the saved lists failed ' + e); }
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
      const sels = parseSelections(window.localStorage.getItem('plugin_selections'));
      if (sels.length > 0) { withLegacy.l = sels; }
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
  const raw = clay.getSettings(e.response, false);
  const s: Record<string, any> = {};
  Object.keys(raw).forEach((k) => {
    const v = raw[k];
    s[k] = (v && typeof v === 'object' && 'value' in v) ? v.value : v;
  });

  const dict: Record<string, any> = {};

  // colors: Clay returns a 24-bit RGB decimal int; C decodes via GColorFromHEX
  function colorInt(v: string | number): number {
    return (typeof v === 'string') ? (parseInt(v.replace(/^0x/, ''), 16) & 0xFFFFFF) : (v & 0xFFFFFF);
  }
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

  // decimal electricity fields: snt/kWh -> centi (x100)
  if (s.elec_cheap_floor !== undefined && s.elec_cheap_floor !== '') {
    dict.SettingElecCheapFloorCenti = Math.round(parseFloat(s.elec_cheap_floor) * 100);
  }
  if (s.elec_cheap_ceiling !== undefined && s.elec_cheap_ceiling !== '') {
    dict.SettingElecCheapCeilingCenti = Math.round(parseFloat(s.elec_cheap_ceiling) * 100);
  }

  // widget lists -> three v2 byte-array keys the watch draws (centre column, left / right
  // edge; see docs/widget_contract.md). Plugin rows ({id:'p', sel}) get their slots first:
  // every distinct selection keeps its previous slot or takes a free one, the rows become
  // ids 144+slot and plugin_selections (read by plugins.ts) is rewritten to match.
  const prevSelections = parseSelections(window.localStorage.getItem('plugin_selections'));
  const rawLists = [s.WidgetListCenter, s.WidgetList, s.WidgetListRight];
  const lists = rawLists.map((l) => migrateLegacyList(l, prevSelections).list);
  const alloc = allocatePluginSlots(lists, prevSelections);
  if (alloc.dropped > 0) { console.log('plugins: ' + alloc.dropped + ' selections did not fit the 32 slots'); }
  dict.SettingCenterWidgetList = widgetListToPayload(alloc.lists[0]);
  dict.SettingWidgetList = widgetListToPayload(alloc.lists[1]);
  dict.SettingRightWidgetList = widgetListToPayload(alloc.lists[2]);

  // derive disable_* flags from the plain widget ids (no flags) across ALL three lists
  const widgetIDs = widgetListIds(alloc.lists[0])
    .concat(widgetListIds(alloc.lists[1]))
    .concat(widgetListIds(alloc.lists[2]));
  window.localStorage.setItem('disable_electricity',
    (widgetIDs.indexOf(14) !== -1 || widgetIDs.indexOf(18) !== -1 || widgetIDs.indexOf(19) !== -1) ? 'no' : 'yes');
  // crypto: enabled iff any placed widget id is in the crypto range (15/16/17 or 200+)
  const anyCrypto = widgetIDs.some((id) =>
    id === 15 || id === 16 || id === 17 || (id >= 200 && id < 216));
  window.localStorage.setItem('disable_crypto', anyCrypto ? 'no' : 'yes');
  // currency: enabled iff any placed widget id is in the currency range [216, 223)
  const anyCurrency = widgetIDs.some((id) => id >= 216 && id < 223);
  window.localStorage.setItem('disable_currency', anyCurrency ? 'no' : 'yes');
  // plugins: plugins.ts reads the slot selections from localStorage on every poll. A save
  // without any widget list (an old phone app) must not wipe the stored selections.
  if (rawLists.some((l) => Array.isArray(l))) {
    window.localStorage.setItem('plugin_selections', serializeSelections(alloc.selections));
  }
  // plugins: enabled iff a placed widget id is in the plugin range [144, 176)
  window.localStorage.setItem('disable_plugins', anyPluginWidget(widgetIDs) ? 'no' : 'yes');

  console.log('Preparing message: ' + JSON.stringify(dict));
  Pebble.sendAppMessage(dict, () => {
    electricity.updateElectricity(true);
    crypto.updateCrypto(true);
    currency.updateCurrency(true);
    plugins.updatePlugins(true);
  }, () => { console.log('Failed to send config data!'); });
});
