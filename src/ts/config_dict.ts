// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* The AppMessage dictionary of a config page's settings: shared by the Save path (webviewclosed) and
   the live path (configmessage, live_config.ts), so both send the watch exactly the same thing. Pure
   (storage and the poll interval are passed in; no Pebble globals): tests/live_config.test.js. */

import { applyWidgetLists, KeyValueStore } from './config_apply';
import { STRAIGHT_THROUGH_KEYS, COLOR_KEYS, colorInt } from './config_send_keys';
import { toAppMessageValue } from './app_message_value';

// Clay's serialize() shape ({ key: { value: X[, precision] } }) -> bare values.
export function flattenClayValues(raw: Record<string, any>): Record<string, any> {
  const s: Record<string, any> = {};
  Object.keys(raw).forEach((k) => {
    const v = raw[k];
    s[k] = (v && typeof v === 'object' && 'value' in v) ? v.value : v;
  });
  return s;
}

// The watch message for settings `s` (bare values). Rewrites plugin_selections / disable_plugins in
// `store` (config_apply.ts); `pollIntervalMin` is read after that, from the stored selections.
export function buildConfigDict(s: Record<string, any>, store: KeyValueStore, pollIntervalMin: () => number,
                                log: (msg: string) => void): Record<string, any> {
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

  // widget lists -> three v2 byte-array keys the watch draws (centre column, left / right
  // edge; see docs/widget_contract.md). Plugin rows ({id:'p', sel}) get their slots first
  // (config_apply.ts); plugin_selections (read by plugins.ts) is rewritten to match.
  const applied = applyWidgetLists(s, store);
  if (applied.dropped > 0) { log('plugins: ' + applied.dropped + ' selections did not fit the 32 slots'); }
  dict.SettingCenterWidgetList = applied.dict.SettingCenterWidgetList;
  dict.SettingWidgetList = applied.dict.SettingWidgetList;
  dict.SettingRightWidgetList = applied.dict.SettingRightWidgetList;
  if (applied.dict.WidgetAlarms) { dict.WidgetAlarms = applied.dict.WidgetAlarms; }   // absent = no alarms
  if (applied.dict.WidgetHeaders) { dict.WidgetHeaders = applied.dict.WidgetHeaders; }   // absent = no headers
  if (applied.dict.WidgetReveal) { dict.WidgetReveal = applied.dict.WidgetReveal; }   // absent = no "only on shake" parts
  if (applied.dict.WidgetUnits) { dict.WidgetUnits = applied.dict.WidgetUnits; }   // absent = no custom units
  if (applied.dict.WidgetGfx) { dict.WidgetGfx = applied.dict.WidgetGfx; }   // absent = no bars / graphs
  // The watch's poll interval follows the placed plugin widgets: the shortest refresh of their groups
  // (a widget's own, else its plugin's; 30 min with none), read from the selections just stored.
  dict.SettingPollIntervalMin = pollIntervalMin();
  return dict;
}
