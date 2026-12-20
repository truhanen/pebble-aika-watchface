// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Clay-native configuration for the Aika watchface. Replaces the hosted
   Jekyll HTML config page. Every watch `messageKey` matches package.json's
   messageKeys list; every option `value` matches the integer/string the C side
   expects (cross-checked against the historical index.js webviewclosed mapping).

   Phone-only settings use NON-watch messageKey labels and are handled entirely in the
   index.js webviewclosed handler (never sent to the watch). */

import { defaultWidgetLists } from './plugin_defaults';

interface ClayOption {
  label: string;
  value: number | string;
}

// Language options. Mirrors docs/_includes/config_common_options.html:349-387.
const LANGUAGES: ClayOption[] = [
  { label: 'English (Default)', value: 0 },
  { label: 'Bahasa Indonesia', value: 30 },
  { label: 'Catala', value: 15 },
  { label: 'Cestina', value: 7 },
  { label: 'Cymraeg', value: 32 },
  { label: 'Dansk', value: 21 },
  { label: 'Deutsch', value: 2 },
  { label: 'Eesti', value: 18 },
  { label: 'Espanol', value: 3 },
  { label: 'Euskara', value: 19 },
  { label: 'Francais', value: 1 },
  { label: 'Gaeilge', value: 26 },
  { label: 'Galego', value: 33 },
  { label: 'Hrvatski', value: 25 },
  { label: 'Italiano', value: 4 },
  { label: 'Latviesu', value: 27 },
  { label: 'Lietuviskai', value: 22 },
  { label: 'Magyar', value: 24 },
  { label: 'Nederlands', value: 5 },
  { label: 'Norsk', value: 16 },
  { label: 'Romana', value: 14 },
  { label: 'Polski', value: 11 },
  { label: 'Portugues', value: 8 },
  { label: 'Slovencina', value: 12 },
  { label: 'Slovenscina', value: 23 },
  { label: 'Suomi', value: 20 },
  { label: 'Srpski', value: 28 },
  { label: 'Svenska', value: 10 },
  { label: 'Tieng Viet', value: 13 },
  { label: 'Turkce', value: 6 },
  { label: 'Ellinika (requires language pack)', value: 9 },
  { label: 'Russkiy (requires language pack)', value: 17 },
  { label: 'Ukrayinska (requires language pack)', value: 31 },
  { label: 'Zhongwen (requires language pack)', value: 29 },
  { label: 'Nihongo (requires language pack)', value: 34 },
  { label: 'Hangugeo (requires language pack)', value: 35 },
  { label: 'Ivrit (requires language pack)', value: 36 },
];

// Alternate-clock timezone offsets. Mirrors config_common_options.html:127-164.
// Commented-out half-hour zones are intentionally omitted.
const ALT_CLOCK_OFFSETS: ClayOption[] = [
  { label: 'UTC-12:00 (Baker Island)', value: -12 },
  { label: 'UTC-11:00 (American Samoa)', value: -11 },
  { label: 'UTC-10:00 (Hawaii, Tahiti)', value: -10 },
  { label: 'UTC-09:00 (Alaska)', value: -9 },
  { label: 'UTC-08:00 (Los Angeles, Vancouver)', value: -8 },
  { label: 'UTC-07:00 (Denver, Phoenix)', value: -7 },
  { label: 'UTC-06:00 (Chicago, Mexico City)', value: -6 },
  { label: 'UTC-05:00 (New York, Bogota)', value: -5 },
  { label: 'UTC-04:00 (Santiago, Halifax)', value: -4 },
  { label: 'UTC-03:00 (Buenos Aires, Montevideo)', value: -3 },
  { label: 'UTC-02:00 (South Georgia)', value: -2 },
  { label: 'UTC-01:00 (Azores, Cape Verde)', value: -1 },
  { label: 'UTC+00:00 (London, Reykjavik)', value: 0 },
  { label: 'UTC+01:00 (Berlin, Lagos, Paris)', value: 1 },
  { label: 'UTC+02:00 (Cairo, Johannesburg)', value: 2 },
  { label: 'UTC+03:00 (Moscow, Riyadh)', value: 3 },
  { label: 'UTC+04:00 (Dubai, Baku)', value: 4 },
  { label: 'UTC+05:00 (Karachi, Tashkent)', value: 5 },
  { label: 'UTC+06:00 (Dhaka, Almaty)', value: 6 },
  { label: 'UTC+07:00 (Bangkok, Jakarta)', value: 7 },
  { label: 'UTC+08:00 (Beijing, Perth, Singapore)', value: 8 },
  { label: 'UTC+09:00 (Tokyo, Seoul)', value: 9 },
  { label: 'UTC+10:00 (Sydney, Vladivostok)', value: 10 },
  { label: 'UTC+11:00 (Solomon Islands, Magadan)', value: 11 },
  { label: 'UTC+12:00 (Auckland, Fiji)', value: 12 },
  { label: 'UTC+13:00 (Tonga, Phoenix Islands)', value: 13 },
  { label: 'UTC+14:00 (Kiritimati, Line Islands)', value: 14 },
];

const DEFAULT_LISTS = defaultWidgetLists();

const config = [
  // Shown only where the phone app can apply changes live (config_clay_custom.ts hides it elsewhere).
  { type: 'text', id: 'live-help', defaultValue:
    'Changes apply to the watch as you make them. Save keeps the settings and closes this page.' },
  // ------------------------------------------------------------------ Clock
  {
    type: 'section',
    items: [
      { type: 'heading', defaultValue: 'Clock' },
      { type: 'text', id: 'analog-credit', defaultValue:
        'The clock face is based on the <b>Nyquist</b> watchface ' +
        'by truhanen, used under the GPL-3.0 license.<br>' +
        'github.com/truhanen/pebble-nyquist-watchface' },
      { type: 'radiogroup', messageKey: 'SettingHourlyVibe', label: 'Periodic vibration',
        defaultValue: '0', options: [
          { label: 'No vibration', value: '0' },
          { label: 'Every 30 minutes', value: '2' },
          { label: 'Every hour', value: '1' },
        ] },
      { type: 'toggle', messageKey: 'SettingMovingCentre', label: 'Moving clock centre',
        defaultValue: true, description:
        'Shifts the centre up while the minute hand points at the top edge and down at the ' +
        'bottom, so the minute hand reaches those edges as well as the sides.' },
      // Default: on = the minute hand runs off the screen (settings.c set_defaults, minuteFinite = 0).
      { type: 'toggle', messageKey: 'SettingMinuteOffscreen', label: 'Minute hand runs off the screen',
        defaultValue: true, description:
        'Off: a finite minute hand whose head touches the screen edge. On: a longer hand that ' +
        'always runs off the edge.' },
      // No messageKey on the two selects: derived from the sliders on load (config_clay_custom.ts), which hold the values.
      { type: 'select', id: 'hand-width-preset', label: 'Hand width', defaultValue: 'xbold', options: [
          { label: 'Slim', value: 'slim' },
          { label: 'Normal', value: 'normal' },
          { label: 'Bold', value: 'bold' },
          { label: 'Extra bold', value: 'xbold' },
          { label: '2X bold', value: 'xxbold' },
          { label: 'Custom', value: 'custom' },
        ] },
      { type: 'text', id: 'hand-width-note', defaultValue:
        '<span class="hand-note">Width in percent of the default. Both hands have a tail as long as half ' +
        'the wider hand\'s width.</span>' },
      { type: 'slider', messageKey: 'SettingHourWidthPct', label: 'Hour hand width (%)',
        defaultValue: 100, min: 20, max: 200, step: 5 },
      { type: 'slider', messageKey: 'SettingMinuteWidthPct', label: 'Minute hand width (%)',
        defaultValue: 100, min: 20, max: 200, step: 5 },
      { type: 'select', id: 'hand-length-preset', label: 'Hand length', defaultValue: 'default', options: [
          { label: 'Tiny', value: 'tiny' },
          { label: 'Short', value: 'short' },
          { label: 'Default', value: 'default' },
          { label: 'Long hour hand', value: 'longhour' },
          { label: 'Custom', value: 'custom' },
        ] },
      { type: 'text', id: 'hand-length-note', defaultValue:
        '<span class="hand-note">Length in percent of the default. The minute hand length applies only ' +
        'when it does not run off the screen.</span>' },
      { type: 'slider', messageKey: 'SettingHourLengthPct', label: 'Hour hand length (%)',
        defaultValue: 100, min: 20, max: 150, step: 5 },
      { type: 'slider', messageKey: 'SettingMinuteLengthPct', label: 'Minute hand length (%)',
        defaultValue: 100, min: 20, max: 150, step: 5 },
      // Off by default (src/c/settings.c). It only ENABLES the per-widget "Only when awake" options (the widget dialog): a unit
      // or header set to show only when awake is drawn as always while this is off.
      { type: 'toggle', messageKey: 'SettingRevealOnShake', label: 'Show units & headers when you wake the watch',
        defaultValue: false, description:
        'Units and headers marked <b>Only when awake</b> appear on top of the hands while the backlight is on.' },
    ],
  },

  // ---------------------------------------------------------------- Colors
  {
    type: 'section',
    items: [
      { type: 'heading', defaultValue: 'Colors' },
      { type: 'color', messageKey: 'SettingColorTime', label: 'Foreground',
        defaultValue: '0x000000', sunlight: false, allowGray: true },
      { type: 'color', messageKey: 'SettingColorBG', label: 'Background',
        defaultValue: '0xFFFFFF', sunlight: false, allowGray: true },
      // Used by the widget alarms' border and highlight (src/c/alarms.c); not night-mapped.
      { type: 'color', messageKey: 'SettingAlarmFgColor', label: 'Alarm foreground',
        defaultValue: '0xFFFFFF', sunlight: false, allowGray: true },
      { type: 'color', messageKey: 'SettingAlarmBgColor', label: 'Alarm background',
        defaultValue: '0xFF0000', sunlight: false, allowGray: true },
    ],
  },

  // --------------------------------------------------------------- Widgets
  {
    type: 'section',
    items: [
      { type: 'heading', defaultValue: 'Widgets & alarms' },
      // Defaults: font 31 = "Default" (the watch maps it per list: Gothic medium on the edges, Bitham large in the
      // center column). Left: the Weather plugin's condition icon (icon only) and temperature (no identifier) in the top
      // corner, five Empty slots, the calendar event's start (Instance header) and Bluetooth, which replaces the
      // calendar row while it is off, highlighted. Centre: the date "Wkday d" and an Empty slot. Right: watch battery (icon only, % unit), the phone
      // battery (Category header), four Empty and the notification app-icon stack. The plugin rows are plugin slots 0..4 = widget ids 144..148 (see plugin_defaults.ts, which lists
      // them with the phone's default plugin_selections). Ids: 0 Empty, 2 battery, 38 Bluetooth, 45 date "Wkday d".
      // Must match the watch defaults in src/c/settings.c and src/c/alarms.c.
      // The face preview (config_widget_face.ts) draws the three lists below, which render no rows of their own
      // (`face: true`) and hand their editing to it; it has no messageKey, so nothing of it is saved.
      { type: 'widgetFace' },
      { type: 'widgetList', messageKey: 'WidgetListCenter', defaultFont: 7, face: true, pos: 'center',
        defaultValue: DEFAULT_LISTS.center },
      // The last left row: Bluetooth, an alarm "= Off" (Show + Highlight) shown in the calendar row's slot (Replace) while disconnected
      // (the old disconnect icon); matches the watch's default alarm record (alarms.c).
      { type: 'widgetList', messageKey: 'WidgetList', defaultFont: 5, face: true, pos: 'left',
        defaultValue: DEFAULT_LISTS.left },
      { type: 'widgetList', messageKey: 'WidgetListRight', defaultFont: 5, face: true, pos: 'right',
        defaultValue: DEFAULT_LISTS.right },
      { type: 'pluginCatalog', messageKey: 'PluginCatalog', defaultValue: '' },
      // Last in the section, each its own item so Clay draws a divider above it.
      // Collapsed by default: a native <details> (Clay's text item renders HTML). No CSS: Clay
      // doesn't put the item id on the element, so the summary is one label and the webview's
      // own disclosure marker shows open/closed (tests/config_widgets_help.test.js).
      { type: 'text', id: 'widgets-help', defaultValue:
        '<details><summary style="cursor:pointer;font-weight:bold;padding:4px 0">Help</summary>' +
        'The face preview shows the widgets of the three lists: the <b>center column</b> and the <b>left</b> and ' +
        '<b>right edge</b> of the screen, laid out as on the watch (the fonts are stand-ins, so widths are ' +
        'approximate). It uses the phone\'s clock and the last values of the plugin widgets; steps, heart rate, ' +
        'sleep and battery show typical <b>sample values</b>. Dashed outlines are empty widgets. ' +
        '<b>Tap a widget</b> to select it: the panel under the face shows it with ◀ / ▶ (move to the column on the left / right, at the same place in it), ▲ / ▼ (move) and ✕ (remove; removing, ungrouping and moving offer <b>Undo</b> for a few seconds); ' +
        'tap its name to change it. Widgets hidden until an alarm can be selected with <b>Show as if alarms ' +
        'are on</b>. <b>+ Left / Center / Right</b> add ' +
        'an empty widget to that column (selected; tap its name to choose what it shows). <b>Show as if alarms are on</b> under the face pretends every alarm is active: ' +
        'Blank and Hidden widgets appear, a Swap on alarm group shows the member whose alarm is on, highlights and the border are drawn. Each column is laid out top to bottom, spread ' +
        'evenly between the top and bottom of the screen (a single widget sits in the ' +
        'middle; add Empty widgets to push the others together or apart). In the center ' +
        'column each widget is centered, with its icon or unit to the right of the value ' +
        '(for example the ISO date in a small font right below the digital time). On an ' +
        'edge, a widget’s value sits at the screen edge and its icon sits next to it, ' +
        'toward the centre.<br><br>' +
        'Each widget is one slot of its column. Tapping a widget opens its dialog, titled with where it sits (for example “Left · 3”). A new ' +
        '(empty) widget starts at the <b>picker</b>: the built-in widgets and, when your Pebble app supports plugins, the readings of the ' +
        'phone\'s plugins (for example “WEATHER Weather: location”, marked ›), with a search that ' +
        'filters the list by any word. Picking an entry goes on to the <b>settings</b> of the widget; an existing widget opens straight on its ' +
        'settings, with the source on top and <b>Change ›</b> to go back to the picker (picking another entry there replaces the widget; Cancel keeps it). ' +
        'The settings are in sections: <b>WHAT</b> (the <b>Instance</b>, e.g. a location, the <b>Reading</b>, <b>Show as</b> and the details of a statistic or a time), ' +
        '<b>LOOK</b> (the <b>Font</b>, <b>Beside value</b>, an <b>Icon</b> from the plugin and the <b>Decimals</b>; Default font = M Gothic at the edges, ' +
        'XL Bitham in the center column), <b>HEADER</b>, <b>ALARM</b> and <b>OTHER</b> (<b>Refresh</b>, <b>Drop leading digits</b>, <b>Header shape</b>). ' +
        'Choices that do not apply to a widget are not shown. Cancel and Done are at the bottom, with the reason when Done is disabled. Reorder widgets with ' +
        '▲ / ▼ (◀ / ▶ move one to another column; a column that is full refuses it, with a note), remove with ✕, and add more with “+”. At most 32 different ' +
        'plugin readings can be used across the three lists.<br><br>' +
        '<b>Refresh.</b> Each plugin widget has a <b>Refresh</b> choice (under OTHER): the ' +
        '<b>plugin\'s own interval</b> (the default: plugins suggest how often their data is worth ' +
        'reading) or a <b>custom</b> number of minutes (1 to 240). The watch asks the phone as often as the ' +
        'most frequent of your plugin widgets needs, and the phone reads each plugin only when its widgets are due. ' +
        'Shorter = more up-to-date but more battery / Bluetooth use; data is sent to the watch only when it changed.<br><br>' +
        '<b>Beside value</b> picks what is shown with the value: its <b>Icon</b> (battery, steps, heart rate, …), its <b>Unit</b> ' +
        '(%, °C, h, bpm, a coin code, …), a <b>Custom text</b> of up to 11 bytes shown in the unit\'s place (a line under the field names any character the watch font may not draw; a "/" is drawn as a small stacked fraction, as in the units) or <b>Nothing</b> (shorter, so more fits along ' +
        'the edge). <b>Show as</b> picks the form of the reading: for a plugin value Numeric, Short text, Long text, On/Off or Time where it offers several, and, for a widget with an icon, ' +
        '<b>Icon only</b> (Number / Icon only). A numeric reading (battery, steps, distance, heart rate, sleep, a plugin number or statistic) can also be shown as a <b>Bar</b> ' +
        'in place of the number: <b>Range</b> (Min / Max, blank = the default; Min above Max fills from the top / right, Min = Max stays empty), <b>Orientation</b>, <b>Style</b> (Plain or Battery), <b>Length</b> and <b>Thickness</b> (sliders with a number field; no font is involved, the length is at most the column\'s width and the thickness at most the length). A new bar is a thin horizontal one; turning it gives the other orientation\'s default size (a vertical bar as big as the default battery icon). A horizontal bar sits on the digits\' baseline. ' +
        'A bar has no unit (the icon may stay beside it), a graph can show its unit (Beside value = Unit: the series\' own, or a custom one; the list marks it <b>∿U</b>) with its baseline on the graph\'s bottom (like a unit beside a number), the battery bar shows the charging bolt, up to 16 bars and graphs fit, and a Side by side member always shows its number. ' +
        'A plugin <b>series</b> (an hourly or daily forecast) can be a <b>Statistic</b> (Highest, Lowest, Average, Total or Value at) or a line <b>Graph</b>: its <b>Time span</b> is how long a stretch it covers, <b>Starts</b> ' +
        'how far back it begins (with recorded past points; one line under them shows the resulting window, such as −6 h … +18 h), <b>Y-axis</b> the Min / Max of the scale (blank = Auto, from the window) and <b>Width</b> its length (Auto = 72 px in the centre column, 30 at the edges); ' +
        'a small notch in the floor marks now. Each row shows it in short at its end: ' +
        '<b>VI</b>, <b>VU</b>, <b>V</b>, <b>I</b>, or <b>▮</b> / <b>▮I</b> for a bar, <b>∿</b> for a graph. ' +
        'A widget without an icon has no icon choice and starts with its unit. With <b>Show units &amp; headers when you wake the watch</b> on (under Clock), a unit beside the value or a header can be set to <b>Only when awake</b> (the list marks them <b>Vu</b> and <b>h</b>; the preview has a <b>Preview awake</b> toggle).<br>' +
        '(Widgets with nothing to switch — Empty, the dates, Seconds and the widgets that ' +
        'only show an icon, such as an icon from a plugin — show no such row.)<br><br>' +
        'Plugin entries come from the plugins installed on the phone and need a Pebble app ' +
        'with plugin support; without it only the built-in widgets are listed, and a plugin ' +
        'widget already placed keeps its name and still works.<br><br>' +
        '<b>Alarms.</b> A widget that shows a number (battery, battery days, steps, distance, ' +
        'heart rate, sleep, a plugin number, statistic or On/Off reading, and Bluetooth) can ' +
        'carry one alarm: in the widget dialog pick a <b>When</b> condition (&lt; ≤ = ≥ &gt;) and a ' +
        'value, or On / Off for an On/Off reading. While the condition holds the alarm gives ' +
        'the <b>alerts</b> you chose (tick as many as you like), in up to two sets, the <b>Alert</b> and a <b>Second alert</b> (added with “+ Second alert”), each with any of: <b>Show</b> (no effect of its own, but it counts as an alert: it keeps the alarm and its Placement active while its set is not cleared; the Alert starts with Show), a <b>Border</b> around the clock face, a <b>Vibrate</b> ' +
        'pulse when it starts (not in Quiet Time), and <b>Highlight</b> of the widget in the ' +
        'alarm colours (set under Colors). <b>Placement</b> chooses where the widget is shown: <b>Always</b>; ' +
        '<b>Blank until alarm</b> (it keeps its place and space, blank until the alarm is on, so nothing moves); ' +
        'or <b>Hidden until alarm</b> (no space until the alarm is on, then the column re-flows). The placement belongs to a plain widget and ' +
        'to the first member of a vertical or horizontal stack; to show another widget in the slot of one while its alarm is on, make a ' +
        '<b>Swap on alarm</b> group of the two (open the widget and pick <b>Group with… › Swap on alarm</b>). Each alert has its own <b>Clear after</b> (Never, or 1 to 240 minutes; ' +
        'shown once the set has an alert): both sets start when the condition becomes true, and a set that has been active that long ' +
        'clears, its signals going off while the other set carries on, and it stays cleared while the condition keeps holding. ' +
        'The placement (Blank / Hidden) counts the alarm as on while the condition holds and at least one set is not cleared; ' +
        'e.g. Alert = Show (Never) plus Second alert = Vibrate and Border clearing after 5 minutes keeps the widget shown after the vibration and border stop. ' +
        'Once the condition is false and becomes true again, both sets fire again, with their vibrations. A row with an alarm shows ⚠ and its condition at the ' +
        'end of its label (⏱ and the clear times when set: 10m/— means the Alert clears after 10 minutes, the Second alert never). The members of a group carry their own alarms (alerts and clear time; a Swap on alarm group\'s members have no Placement); a group row itself has none.<br><br>' +
        '<b>Groups.</b> To put several widgets in one slot, open a widget and pick <b>Group with…</b> (in its own section, after Alarm): the widget ' +
        'becomes the first member of a group of the type you choose and a second member is added at once (a copy; for <b>Side by side</b> the next reading of the ' +
        'same source). You can also pick <b>▦ Group</b> in the widget list, or change the <b>Type</b> of a group row later (its members stay). ' +
        'The types: <b>Take turns</b> (the members alternate, one at a time, on the interval), <b>Stacked</b> (the members on separate lines, each with its own header), ' +
        '<b>Side by side</b> (the values in one line with a <b>Separator</b> you choose: <b>/</b>, space, <b>–</b>, <b>|</b>, <b>·</b>, <b>:</b>, <b>,</b> or <b>…</b>, a sample such as 3/8 beside it; the first member\'s icon and header; one shared unit when they all have the same, or a <b>Custom</b> unit on the last member once at the end in place of theirs: <b>14/6 °C</b>) ' +
        'and <b>Swap on alarm</b> (the first member normally; while another member\'s alarm is on, that member shows in its place: each of those members needs an alarm, and one without shows a warning because it would never be shown). ' +
        'A group takes up to 6 members (<b>+ Add member</b> copies the one before it), which you also move up / down and remove; <b>Ungroup</b> keeps the first member as a plain widget and drops the others. ' +
        'A list holds 64 bytes (a widget takes 2, a group 3 + 2 for each member). A Side by side group wider than its column gets a warning under the face.<br><br>' +
        '<b>Header.</b> A widget or a group member (an hstack\'s first member only) can show a small line of text above its ' +
        'value: pick one dropdown item, <b>Category</b>, <b>Name</b> and, for plugin widgets, <b>Instance</b> ' +
        'or <b>Reading</b>, or one of the widget\'s readings (its live value, e.g. <b>Instance count</b>, ' +
        'the number of notifications; a reading with several value shapes also offers a <b>Header shape</b> under OTHER), ' +
        'and pick its <b>Header font</b> (default 3XS Gothic). The text is ' +
        'cut to 16 bytes; the row shows an H.</details>' },
      { type: 'text', id: 'widgets-power-warning', defaultValue:
        '<details><summary style="cursor:pointer;font-weight:bold;padding:4px 0">Battery note ⚡</summary>' +
        'The watchface redraws <i>everything</i> at once — ' +
        'there is no partial refresh — so anything that forces a faster refresh ' +
        'costs battery across the whole face, not just its own widget.<br><br>' +
        '<b>Seconds</b> is by far the most expensive widget: it redraws the entire ' +
        'watchface <b>60× per minute</b> instead of once, all day and all night. ' +
        'Expect a large drop in battery life if you place it.<br>' +
        'A Take turns (or Swap on alarm) group set to <b>5 / 10 / 30 s</b> is the same effect on a smaller ' +
        'scale (12 / 6 / 2 extra full redraws per minute). Intervals of <b>1 min or ' +
        'longer are free</b> — they ride the refresh the watchface does anyway.</details>' },
    ],
  },

  // -------------------------------------------------------------- Regional
  {
    type: 'section',
    items: [
      { type: 'heading', defaultValue: 'Regional' },
      { type: 'select', messageKey: 'SettingLanguageID', label: 'Language', defaultValue: 0, options: LANGUAGES },
      { type: 'input', messageKey: 'SettingAltClockName', label: 'Alternate clock name (max 4)',
        attributes: { maxlength: 4, placeholder: 'ALT' }, defaultValue: 'ALT' },
      { type: 'select', messageKey: 'SettingAltClockOffset', label: 'Alternate clock time zone',
        defaultValue: 0, options: ALT_CLOCK_OFFSETS },
      { type: 'radiogroup', messageKey: 'SettingDecimalSep', label: 'Decimal separator',
        defaultValue: '.', options: [{ label: '.', value: '.' }, { label: ',', value: ',' }] },
    ],
  },

  // -------------------------------------------------------------------- Night
  {
    type: 'section',
    items: [
      { type: 'heading', defaultValue: 'Night' },
      { type: 'text', defaultValue:
        'One night window, two independent uses: saving battery on widget rotation, ' +
        'and a dark palette.' },
      // NOTE: the messageKey names below keep the historical "SettingNightRotation*"
      // spelling on purpose, even though this window now feeds two independent
      // consumers (slow rotation + night colours), not just rotation. Clay's settings
      // store keys off the messageKey, so renaming any of the three would silently
      // reset every existing user's configured night window on their next config open.
      // Only the displayed labels changed — do not "fix" the names.
      { type: 'select', messageKey: 'SettingNightRotationMode', label: 'Night mode',
        defaultValue: '0', options: [
          { label: 'Off', value: '0' },
          { label: 'Follow Quiet Time', value: '1' },
          { label: 'Custom hours', value: '2' },
        ] },
      { type: 'input', messageKey: 'SettingNightRotationStart', label: 'Night starts (hour)',
        attributes: { type: 'number', min: 0, max: 23, step: 1, placeholder: '23' }, defaultValue: '23' },
      { type: 'input', messageKey: 'SettingNightRotationEnd', label: 'Night ends (hour)',
        attributes: { type: 'number', min: 0, max: 23, step: 1, placeholder: '7' }, defaultValue: '7' },
      { type: 'toggle', messageKey: 'SettingNightSlowRotation', label: 'Slow widget rotation',
        defaultValue: true },
      { type: 'text', id: 'night-rotation-help', defaultValue:
        'During the night window, groups set to 5 / 10 / 30 s drop to one change per ' +
        'minute. Rotation keeps going and every widget is still shown — only the extra ' +
        'wakeups go away, which is where the battery saving comes from. Has no effect ' +
        'if all your groups are already 1 min or slower.' },
      { type: 'toggle', messageKey: 'SettingNightColors', label: 'Night colours',
        defaultValue: false },
      { type: 'color', messageKey: 'SettingNightBgColor', label: 'Night background',
        defaultValue: '0x000000', sunlight: false, allowGray: true },
      { type: 'color', messageKey: 'SettingNightFgColor', label: 'Night foreground',
        defaultValue: '0xFFFFFF', sunlight: false, allowGray: true },
      { type: 'text', id: 'night-help', defaultValue:
        'Night colours replace every background and every text/hand colour while the ' +
        'window is on, then restore your own colours afterwards — nothing is ' +
        'overwritten. The window runs from the start hour up to (not including) the end ' +
        'hour, and may cross midnight. Setting both to the same hour disables it.<br>' +
        'The alarm colours are not changed at night, so an active alarm still stands ' +
        'out.' },
    ],
  },

  { type: 'submit', defaultValue: 'Save' },
];

export = config;
