// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* The phone-side effect of a widget configuration, shared by the config save (webviewclosed)
   and the automatic push after the 1.x -> 2.0 migration at 'ready' (index.ts): migrate any 1.x
   rows, allocate the plugin slots, store what plugins.ts reads from
   localStorage, and build the three widget-list byte arrays and the WidgetAlarms bytes for the watch. Pure (storage is
   passed in; no Pebble globals): tests/config_apply.test.js. */

import { allocatePluginSlots } from './plugin_slots_alloc';
import { migrateLegacyList } from './config_widget_dialog';
import { parseSelections, serializeSelections, anyPluginWidget } from './plugins_parse';
import { widgetListToPayload, widgetListIds, widgetAlarmsToPayload, widgetHeaderRecords, headerRecordsToPayload, widgetGfxToPayload, widgetRevealToPayload, widgetUnitsToPayload } from './widget_list_payload';
import { specsFromRecords, storeHeaders, fillReadingHeaders } from './header_live';

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface WidgetListsResult {
  dict: Record<string, number[]>;   // SettingCenterWidgetList / SettingWidgetList / SettingRightWidgetList, WidgetAlarms when any row has an alarm and WidgetHeaders when any has a header, WidgetGfx when any has a bar / graph, WidgetReveal when any has a unit or header that shows only on a shake
  dropped: number;                  // distinct selections that did not fit the 32 plugin slots
}

// The three widget lists of `settings` (Clay values WidgetListCenter / WidgetList / WidgetListRight)
// -> the watch's byte arrays. Plugin rows get their slots first: every distinct selection keeps
// its previous slot or takes a free one, the rows become ids 144+slot, and plugin_selections
// (read by plugins.ts) and disable_plugins are rewritten to match. A save without any list
// (an old phone app) must not wipe the stored selections.
export function applyWidgetLists(settings: any, store: KeyValueStore): WidgetListsResult {
  const prevSelections = parseSelections(store.getItem('plugin_selections'));
  const rawLists = [settings.WidgetListCenter, settings.WidgetList, settings.WidgetListRight];
  const lists = rawLists.map((l) => migrateLegacyList(l, prevSelections).list);
  const alloc = allocatePluginSlots(lists, prevSelections);
  const widgetIDs = widgetListIds(alloc.lists[0])
    .concat(widgetListIds(alloc.lists[1]))
    .concat(widgetListIds(alloc.lists[2]));
  if (rawLists.some((l) => Array.isArray(l))) {
    store.setItem('plugin_selections', serializeSelections(alloc.selections));
  }
  // plugins: enabled iff a placed widget id is in the plugin range [144, 176)
  store.setItem('disable_plugins', anyPluginWidget(widgetIDs) ? 'no' : 'yes');
  const dict: Record<string, number[]> = {
    SettingCenterWidgetList: widgetListToPayload(alloc.lists[0]),
    SettingWidgetList: widgetListToPayload(alloc.lists[1]),
    SettingRightWidgetList: widgetListToPayload(alloc.lists[2]),
  };
  // The alarms ride in the same message (list numbers 0 centre / 1 left / 2 right = the order of
  // alloc.lists). No key = no alarms: the watch clears them when it gets lists without it.
  const alarms = widgetAlarmsToPayload(alloc.lists);
  if (alarms.length > 0) { dict.WidgetAlarms = alarms; }
  // Likewise the headers (WidgetHeaders): no key = no headers. A reading header starts with the last known value.
  fillReadingHeaders(alloc.lists, alloc.selections, store);
  const headerRecs = widgetHeaderRecords(alloc.lists);
  const headers = headerRecordsToPayload(headerRecs);
  if (headers.length > 0) { dict.WidgetHeaders = headers; }
  // The specs (header_live.ts) let a plugin poll rebuild the headers with the live instance names; header_last_sent is
  // what the watch is being sent now.
  storeHeaders(store, specsFromRecords(headerRecs, alloc.selections), headers);
  // The bars / graphs (WidgetGfx): no key = none.
  const gfx = widgetGfxToPayload(alloc.lists);
  if (gfx.length > 0) { dict.WidgetGfx = gfx; }
  // The units / headers that show only on a shake (WidgetReveal): no key = none.
  const reveal = widgetRevealToPayload(alloc.lists);
  if (reveal.length > 0) { dict.WidgetReveal = reveal; }
  // The custom unit texts of native widgets and Side by side groups (WidgetUnits): no key = none.
  const units = widgetUnitsToPayload(alloc.lists);
  if (units.length > 0) { dict.WidgetUnits = units; }
  return { dict: dict, dropped: alloc.dropped };
}
