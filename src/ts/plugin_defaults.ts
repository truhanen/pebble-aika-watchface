/* The default widgets of a fresh install, in the places that must agree (tests/plugin_defaults.test.js checks them):
     - the Clay default widget lists (config_clay.ts, via defaultWidgetLists below),
     - the phone's default plugin_selections (seeded at the first 'ready', index.ts; the allocation of the
       default lists gives the same slots, in the order centre, left, right):
         slot 0 Weather condition icon, 1 Weather temperature, 2 Calendar event starts_at (left list),
         slot 3 Phone battery level, 4 Notifications app-icon stack (right list),
     - the watch's default lists in src/c/settings.c (widget ids 144 + n = plugin slot n).
   The headers (phone battery: Category, calendar: Instance) and their live texts are delivered by the phone: a
   fresh install has no saved lists, so migrateStoredConfig at the first 'ready' pushes these default lists with
   the WidgetHeaders (the same path as a config save). The watch keeps the default alarms (src/c/alarms.c). */

// The phone app's built-in Weather plugin.
export const WEATHER_PLUGIN_UUID = '00000000-0000-0000-0001-000000000002';
// The phone app's built-in Phone state, Calendar and Notifications plugins (libpebble3 plugin declarations).
export const PHONE_PLUGIN_UUID = '00000000-0000-0000-0001-000000000001';
export const CALENDAR_PLUGIN_UUID = '00000000-0000-0000-0001-000000000004';
export const NOTIFICATIONS_PLUGIN_UUID = '00000000-0000-0000-0001-000000000005';

// A widget row bound to the Weather plugin's first location (`shape` 'i' = icon, 'n' = number).
export function weatherRow(property: string, shape: string, ident: string): any {
  const label = 'WEATHER ' + property.charAt(0).toUpperCase() + property.substring(1);
  return { id: 'p', sel: { plugin: WEATHER_PLUGIN_UUID, category: 'weather', item: 'location',
    property: property, shape: shape, label: label }, ident: ident, font: 31 };
}

// A plain plugin row (`font` 31 = the list's default font); `extra` = ident / header overrides.
function pluginRow(uuid: string, category: string, item: string, property: string, shape: string, ident: string, extra?: any, label?: string): any {
  const sel: any = { plugin: uuid, category: category, item: item, property: property, shape: shape };
  if (label) { sel.label = label; }
  return Object.assign({ id: 'p', sel: sel, ident: ident, font: 31 }, extra || {});
}

// plugin_selections as stored (plugins_parse.ts form), by slot: see the header comment.
export function defaultPluginSelections(): any[] {
  return [
    { plugin: WEATHER_PLUGIN_UUID, category: 'weather', item: 'location', property: 'condition', shape: 'icon', px: 25 },   // 2XL Leco 36: digit height 25
    { plugin: WEATHER_PLUGIN_UUID, category: 'weather', item: 'location', property: 'temperature' },
    { plugin: CALENDAR_PLUGIN_UUID, category: 'calendar', item: 'event', property: 'starts_at', shape: 't' },
    { plugin: PHONE_PLUGIN_UUID, category: 'phone', item: 'phone_state', property: 'battery_level' },
    { plugin: NOTIFICATIONS_PLUGIN_UUID, category: 'notifications', item: 'notification', property: '#stack:app_icon',
      shape: 'icon', stack: { len: 80 } },   // len 80: an edge row's longest strip (placeStack)
  ];
}

// The default widget lists of a fresh install (Clay defaults, config_clay.ts), with the alarm row that
// replaces the old always-on Bluetooth disconnect icon: Bluetooth shows only while it is off, highlighted.
// The corner icons (weather condition, battery icon) are in 2XL Leco 36 (font 12), where they look best.
// The two batteries carry a highlight-only alarm each (watch battery < 10 %, phone battery < 20 %).
// The watch default is src/c/settings.c + the default alarms in src/c/alarms.c (tests/alarm_defaults.test.js).
export function defaultWidgetLists(): { center: any[]; left: any[]; right: any[] } {
  const empty = () => ({ id: 0, ident: 'icon', font: 31 });
  return {
    center: [{ id: 45, ident: 'icon', font: 31 }, empty()],
    left: [Object.assign(weatherRow('condition', 'i', 'iconly'), { font: 12 }), weatherRow('temperature', 'n', 'none'),
      empty(), empty(), empty(), empty(), empty(),
      // The calendar row and Bluetooth are ONE slot, a "first" group (1 min): the calendar event (member 0; Which = the live
      // event name, the label snapshot its text until the first poll), and, while Bluetooth is off, the Bluetooth row (member 1;
      // Signal 1 Show + Highlight, never clears) shown in its place. A group keeps the slot of its widgets, so no other
      // widget moves (the user's rule: widget positions are stable); `rotating: true` is the marker the older config page
      // code keys on (widget_groups_migrate.ts).
      { rotating: true, group: 'first', interval: 3, members: [
        pluginRow(CALENDAR_PLUGIN_UUID, 'calendar', 'event', 'starts_at', 't', 'none',
          { header: { parts: ['which'], font: 0 } }, 'CALENDAR Starts at \u00b7 Event'),
        { id: 38, ident: 'icon', font: 31, alarm: { op: 'eq', value: 0, show: true, highlight: true } }] }],
    right: [{ id: 2, ident: 'iconly', font: 12 }, { id: 2, ident: 'unit', font: 31, alarm: { op: 'lt', value: 10, highlight: true } },
      pluginRow(PHONE_PLUGIN_UUID, 'phone', 'phone_state', 'battery_level', 'n', 'unit',
        { header: { parts: ['cat'], font: 0 }, alarm: { op: 'lt', value: 20, highlight: true } }),
      empty(), empty(), empty(), empty(),
      pluginRow(NOTIFICATIONS_PLUGIN_UUID, 'notifications', 'notification', '#stack:app_icon', 'i', 'iconly')],
  };
}
