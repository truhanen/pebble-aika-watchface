// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* The default left-edge weather widgets of a fresh install, in the three places that must
   agree (tests/plugin_defaults.test.js checks them):
     - the Clay default widget list (config_clay.ts, via weatherRow),
     - the phone's default plugin_selections (seeded at the first 'ready', index.ts):
       slot 0 = the Weather plugin's condition icon, slot 1 = its temperature,
     - the watch's default list in src/c/settings.c (widget ids 144 / 145 = plugin slots 0 / 1). */

// The phone app's built-in Weather plugin.
export const WEATHER_PLUGIN_UUID = '00000000-0000-0000-0001-000000000002';

// A widget row bound to the Weather plugin's first location (`shape` 'i' = icon, 'n' = number).
export function weatherRow(property: string, shape: string, ident: string): any {
  const label = 'WEATHER ' + property.charAt(0).toUpperCase() + property.substring(1);
  return { id: 'p', sel: { plugin: WEATHER_PLUGIN_UUID, category: 'weather', item: 'location',
    property: property, shape: shape, label: label }, ident: ident, font: 31 };
}

// plugin_selections as stored (plugins_parse.ts form): slot 0 condition icon, slot 1 temperature.
export function defaultPluginSelections(): any[] {
  return [
    { plugin: WEATHER_PLUGIN_UUID, category: 'weather', item: 'location', property: 'condition', shape: 'icon' },
    { plugin: WEATHER_PLUGIN_UUID, category: 'weather', item: 'location', property: 'temperature' },
  ];
}

// The default widget lists of a fresh install (Clay defaults, config_clay.ts), with the alarm rows
// that replace the old always-on Bluetooth disconnect icon. The battery has no alarm row: the default
// right edge already places a battery widget, which the old auto-battery fallback respected too.
// The watch default is src/c/settings.c + the default alarms in src/c/alarms.c (tests/alarm_defaults.test.js).
export function defaultWidgetLists(): { center: any[]; left: any[]; right: any[] } {
  const empty = () => ({ id: 0, ident: 'icon', font: 31 });
  return {
    center: [{ id: 30, ident: 'icon', font: 31 }, empty()],
    left: [weatherRow('condition', 'i', 'iconly'), weatherRow('temperature', 'n', 'none'),
      empty(), empty(), empty(), empty(),   // four: the Bluetooth alarm row keeps a slot of its own
      { id: 10, ident: 'icon', font: 31 },
      { id: 38, ident: 'iconly', font: 31, alarm: { op: 'eq', value: 0, place: 'blank' } }],
    right: [{ id: 2, ident: 'iconly', font: 31 }, { id: 2, ident: 'unit', font: 31 },
      empty(), empty(), empty(), empty(), empty(),
      { id: 12, ident: 'icon', font: 31 }],
  };
}
