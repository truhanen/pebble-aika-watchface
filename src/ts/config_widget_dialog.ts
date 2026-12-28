// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* The widget picker dialog of the widgetList Clay component, plus the pure widget-row model
   it works on (entries, plugin selections, detail chips, identifier modes, labels, legacy
   migration). The widgetList component is serialised by Clay's toSource() and re-evaluated in
   the config webview, so it cannot import this module: everything between the BEGIN/END
   markers is copied VERBATIM (minus `export `, re-indented) into widgetListInitialize() in
   config_widget_list.ts, and tests/config_widget_dialog_sync.test.js checks the two copies
   stay identical. This file is the canonical one: edit here, then re-copy. The block is
   ES5-flavoured TypeScript (no spread / destructuring / for-of, no `this`) so tsc emits no
   helpers.

   Row model (what the widget lists store):
     native  { id, ident, font }
     plugin  { id: 'p', sel: { plugin?, category, item, instanceId?, property, shape: 'n'|'i'|'m'|'t'|'s'|'b'|'x'|'l',
                               stat?: {fn, hours, back?} (shape 's'), fmt?: {dp?, trim?} (shape 'n' / 's'), instanceIdx? (position of instanceId),
                               iconProperty?, label? }, ident, font }
   A plain row or a group member (a Placement only on a plain row and member 0 of a vstack / hstack) of an alarmable reading may also carry
     alarm { op: 'lt'|'le'|'eq'|'ge'|'gt', value: number, show?: true, border?: true, vibe?: true, highlight?: true, clear?: 1..240,
             place?: 'blank'|'hidden', sig2?: { show?: true, border?: true, vibe?: true, highlight?: true, clear?: 1..240 } }   (border / vibe / highlight / clear = Signal 1, sig2 = Signal 2)   (place: absent = Always; 'blank' = keeps its slot, blank until the alarm is on; 'hidden' = no space until the alarm is on; the retired 'replace' reads as 'hidden' (widget_groups_migrate.ts migrates such rows into a 'first' group); value in the reading's displayed unit; booleans 1 = On / 0 = Off)
   `sel.label` is a snapshot of the row summary ("WEATHER Temperature · Jyväskylä") so a row
   renders without the plugin catalogue. Catalogue = plugins_catalog.ts v2. */

// BEGIN dialog
export const ROTATING = 255;
// Widget groups. A group slot is { group: 'rotate'|'vstack'|'hstack'|'first', interval?, delim?, members: [...] }; a stored
// { rotating: true } (the older marker, no `group`) reads as a rotate group.
export const GROUP_TYPES: string[] = ['rotate', 'vstack', 'hstack', 'first'];
export const GROUP_MAX_MEMBERS = 6;
// The type of a group slot ('rotate' | 'vstack' | 'hstack' | 'first'), '' for anything that is not a group.
export function groupTypeOf(e: any): string {
  if (!e || typeof e !== 'object') { return ''; }
  if (typeof e.group === 'string') { return GROUP_TYPES.indexOf(e.group) !== -1 ? e.group : 'rotate'; }
  return e.rotating === true ? 'rotate' : '';
}
export function isGroupSlot(e: any): boolean { return groupTypeOf(e) !== ''; }
export const FONT_DEFAULT = 31;          // "position default" (the watch picks per list)
export const MAX_FONT = 16;
export const FONT_SIZE_DEFAULT = 12;    // the default (31) of a row whose font only sets a size (a line graph): 2XL Leco 36, digits 25 px (= WL_FONT_SIZE_DEFAULT)
export const PLUGIN_BASE = 144;          // legacy (1.x) plugin widget ids 144..175 = slot n
export const MAX_PLUGIN_SELECTIONS = 32; // = PLUGIN_SLOT_COUNT in src/c/plugin_slots.h

// An iconProperty icon BESIDE a value follows the widget's font (23 px, 46 in XL and bigger fonts); an icon ALONE (Icon only, an icon / image
// reading) has its own Height instead (`ih` on the row, see iconHeightRow). The phone asks the plugin for a bitmap of that many px
// (23..46, the largest it sends = PLUGIN_ICON_MAX_DIM), resamples the trimmed glyph once (plugins_parse.ts fitHeight) and the watch draws it as it arrives.
// FONT_DIGIT_H = digit_h of src/c/widget_font_metrics.h, tests/plugin_icon_size.test.js checks the table against the metrics header.
export const FONT_DIGIT_H: number[] = [9, 9, 11, 14, 15, 18, 14, 21, 20, 18, 22, 30, 25, 27, 29, 42, 42];
// The widest digit advance of each font (digit_w of src/c/widget_font_metrics.h): a horizontal bar is 3 of them long. Checked by tests/plugin_icon_size.test.js.
export const FONT_DIGIT_W: number[] = [6, 6, 8, 10, 10, 11, 13, 22, 16, 16, 20, 29, 23, 24, 26, 37, 38];
export const ICON_PX_SMALL = 23;         // = WL_ICON_H: the smallest bitmap of a plugin
export const ICON_PX_LARGE = 46;         // = PLUGIN_ICON_MAX_DIM: the largest bitmap the phone sends
// The icon-property icon (an icon beside a value) keeps the two sizes: 46 px in XL and bigger fonts (digit ink >= 21), else 23.
export const LARGE_ICON_FONTS: number[] = [7, 10, 11, 12, 13, 14, 15, 16];
// The resolved font index of a row: FONT_DEFAULT (31) is the list's default font (centre column 7 = XL Bitham,
// edges 5 = M Gothic); an unknown default is -1.
function resolveFont(font: number, listDefault: number): number {
  return font === FONT_DEFAULT ? listDefault : font;
}
// The icon-property size (23 / 46) for a row font.
export function iconPxFor(font: number, listDefault: number): number {
  return LARGE_ICON_FONTS.indexOf(resolveFont(font, listDefault)) !== -1 ? ICON_PX_LARGE : ICON_PX_SMALL;
}
// The Height of an icon alone, in px: native icons 12..46 (wl_native_icon_h), a plugin's bitmap 23..46; the default is 25, what font 12 (2XL Leco
// 36) used to give (WL_ICON_DEFAULT_H). Stored as `ih` on the row (absent = the default); the watch gets a WidgetGfx icon record for a Height other than 25.
export const ICON_H_DEFAULT = 25, ICON_H_NATIVE_MIN = 12, ICON_H_MAX = 46;
// Does the row show an icon alone, whose size is its own Height (not its font): a native in Icon only, a plugin icon / image reading, a plugin value's
// icon property in Icon only?
export function iconHeightRow(row: any): boolean {
  if (!row || typeof row !== 'object' || row.id === 0 || row.id === ROTATING) { return false; }
  if (row.id === 'p') {
    if (!row.sel) { return false; }
    if (isBitmapShape(row.sel.shape)) { return true; }
    return row.ident === 'iconly' && iconOnlyOffered(row);
  }
  return row.ident === 'iconly' && iconOnlyOffered(row);
}
// The smallest Height of the row's icon: a native icon is vector (12), a plugin's bitmap is never smaller than 23.
export function iconHeightMin(row: any): number { return row && row.id === 'p' ? ICON_PX_SMALL : ICON_H_NATIVE_MIN; }
// The Height in px the row's icon alone is drawn at: the stored `ih` clamped to the row's range, else the default.
export function iconHeightOf(row: any): number {
  const n = row && typeof row.ih === 'number' && isFinite(row.ih) && row.ih > 0 ? Math.round(row.ih) : ICON_H_DEFAULT;
  return Math.max(iconHeightMin(row), Math.min(ICON_H_MAX, n));
}
// The `ih` to keep on a row (absent = the default 25, also when it does not apply to the row).
export function cleanIh(row: any): number | undefined {
  if (!iconHeightRow(row) || typeof row.ih !== 'number') { return undefined; }
  const h = iconHeightOf(row);
  return h === ICON_H_DEFAULT ? undefined : h;
}
// Is the shape a bitmap reading (the icon 'i' or the image 'm')?
export function isBitmapShape(shape: any): boolean {
  const n = normShape(shape);
  return n === 'i' || n === 'm';
}
// Does the selection carry a bitmap (an icon / image reading, or a value with an iconProperty)?
export function selHasIcon(sel: any): boolean {
  return !!sel && (isBitmapShape(sel.shape) || !!sel.iconProperty);
}
// The bitmap size a selection placed in `font` (list default `listDefault`) asks for: the reading's px for an
// the font's 23 / 46 for an iconProperty beside a value, 23 for anything else (an icon alone has its Height: placedSel). sel.px stores it when it is not 23.
export function selPxFor(sel: any, font: number, listDefault: number): number {
  if (sel && sel.iconProperty) { return iconPxFor(font, listDefault); }   // beside a value: 23 / 46 by the font (an icon alone: iconHeightOf)
  return ICON_PX_SMALL;
}
// A raw stored px that is valid for the selection: 24..46 for an icon / image reading or an iconProperty icon.
function cleanPx(sel: any, raw: any): number | undefined {
  if (typeof raw !== 'number' || Math.floor(raw) !== raw) { return undefined; }
  if (isBitmapShape(sel.shape) || sel.iconProperty) { return (raw > ICON_PX_SMALL && raw <= ICON_PX_LARGE) ? raw : undefined; }
  return undefined;
}

// Font choices; index == font index in the payload. KEEP IN SYNC with
// src/ts/widget_options.ts FONT_OPTIONS and docs/widget_contract.md.
export const FONT_OPTIONS: string[] = [
  '3XS Gothic',
  '2XS Gothic',
  'XS Gothic',
  'S Gothic',
  'S Roboto',
  'M Gothic',
  'M Leco',
  'XL Bitham',
  'L Droid serif',
  'L Leco',
  'XL Leco',
  '2XL Bitham',
  '2XL Leco 36',
  '2XL Leco 38',
  '3XL Leco',
  '5XL Leco',
  '5XL Leco bold',
];
// Picker order: font indices by rendered width. KEEP IN SYNC with widget_options.ts.
export const FONT_PICKER_ORDER: number[] = [0, 1, 2, 3, 4, 5, 6, 9, 8, 7, 10, 12, 13, 11, 14, 15, 16];

// Identifier modes of the native widgets. KEEP IN SYNC with identModes() in widget_options.ts
// (tests/config_widget_list.test.js compares them for every offered id).
export const IDENT_ICON_IDS: number[] = [2, 9, 10, 12, 20, 21, 24, 25, 38];
export const IDENT_UNIT_IDS: number[] = [2, 3, 6, 9, 10, 12, 20, 21, 24, 25, 35];
export const ICONLY_IDS: number[] = [2, 9, 10, 12, 20, 21, 24, 25, 38];
// The built-in Weather plugin of the phone app (the 1.x weather widgets migrate to it).
export const WEATHER_PLUGIN = '00000000-0000-0000-0001-000000000002';
// Aika's former own plugin (plugin.js in the pbw): its uuid is the app uuid, package.json `pebble.uuid`
// (tests/config_apply.test.js keeps the two equal). Aika no longer ships a plugin: rows with this uuid
// and the 1.x electricity / crypto / currency widgets migrate to Empty.
export const AIKA_PLUGIN = '55a7038e-c87b-432a-8816-50108f72670c';
// Button labels: V = the value is shown, I = the icon symbol, U = the unit.
export const IDENT_GLYPH: any = { icon: 'VI', unit: 'VU', none: 'V', iconly: 'I' };
// The dialog's "Beside value" chips use words (Icon / Unit / Nothing); "Icon only" is a choice of the Show as row. The row
// summaries keep the compact glyphs above.
export const IDENT_WORD: any = { icon: 'Icon', unit: 'Unit', none: 'Nothing', iconly: 'Icon only' };
// The Beside value choice that shows a text of the user's in the unit's place (stored as ident 'unit' + `unitText`).
export const IDENT_CUSTOM = 'custom';
export const IDENT_TITLE: any = { icon: 'Value + icon', unit: 'Value + unit', none: 'Value only', iconly: 'Icon only' };

// ---- identifier modes

// The modes a native widget offers, in order; [] = no identifier.
export function nativeIdentModes(id: number): string[] {
  const out: string[] = [];
  if (IDENT_ICON_IDS.indexOf(id) !== -1) { out.push('icon'); }
  if (IDENT_UNIT_IDS.indexOf(id) !== -1) { out.push('unit'); }
  if (out.length) { out.push('none'); }
  if (ICONLY_IDS.indexOf(id) !== -1) { out.push('iconly'); }   // the icon alone
  return out;
}
// The modes a plugin selection offers: an icon property is just the icon; a value with an
// icon property VI/VU/V/I; a value without one (and a series statistic) VU/V. A boolean or a text has no
// unit: V / VI / I with an icon property, just V without.
export function selIdentModes(sel: any): string[] {
  if (sel && isBitmapShape(sel.shape)) { return []; }
  if (sel && (sel.shape === 'b' || sel.shape === 'x' || sel.shape === 'l')) { return sel.iconProperty ? ['icon', 'none', 'iconly'] : ['none']; }
  if (sel && sel.iconProperty) { return ['icon', 'unit', 'none', 'iconly']; }
  return ['unit', 'none'];
}
export function identModesOf(e: any): string[] {
  return e.id === 'p' ? selIdentModes(e.sel) : nativeIdentModes(e.id);
}
// The ident a freshly chosen widget starts with: the first offered mode.
export function defaultIdentOf(e: any): string {
  const modes = identModesOf(e);
  return modes.length ? modes[0] : 'icon';
}
// A stored ident as shown for this row: itself when offered, else the first mode.
export function resolveIdentOf(e: any, ident: string): string {
  const modes = identModesOf(e);
  if (modes.length === 0) { return 'icon'; }
  if (ident === 'none' || modes.indexOf(ident) !== -1) { return ident; }
  return modes[0];
}
// What the row's identifier label shows: a plugin icon property always reads I.
export function identShown(e: any): string {
  if (e.id === 'p' && e.sel && isBitmapShape(e.sel.shape)) { return 'iconly'; }
  return resolveIdentOf(e, e.ident);
}
// Has a font setting: every widget and Empty (the font sets the slot height), not a rotating
// group's header (its members have their own).
export function hasFontRow(e: any): boolean {
  return e.id === 'p' || e.id !== ROTATING;
}
export function normIdent(raw: any): string {
  if (raw && (raw.ident === 'icon' || raw.ident === 'unit' || raw.ident === 'none' || raw.ident === 'iconly')) { return raw.ident; }
  return (raw && raw.hide) ? 'none' : 'icon';
}
export function normFont(raw: any): number {
  const f = parseInt(raw, 10);
  return (!isNaN(f) && ((f >= 0 && f <= MAX_FONT) || f === FONT_DEFAULT)) ? f : FONT_DEFAULT;
}
// A compact font label for the row: "M G" for M Gothic, "2XL L36" for 2XL Leco 36.
export function fontShort(f: number): string {
  const name = FONT_OPTIONS[f];
  if (!name) { return ''; }
  const parts = name.split(' ');
  let rest = '';
  for (let i = 1; i < parts.length; i++) {
    rest += /^[0-9]+$/.test(parts[i]) ? parts[i] : parts[i].charAt(0).toUpperCase();
  }
  return rest === '' ? parts[0] : parts[0] + ' ' + rest;
}

// ---- plugin selections

// 'n' numeric value (default), 'i' icon, 'm' image, 't' timestamp, 's' series statistic (sel.stat), 'g' line graph of a series (sel.graph), 'b' boolean (On / Off),
// 'x' short text, 'l' long text (both shown as plain text, cut to the watch's value width).
// Stored selections of the phone side (plugin_selections) say 'icon' for 'i', 'image' for 'm' and leave 'n' out.
export function normShape(raw: any): string {
  if (raw === 'i' || raw === 'icon') { return 'i'; }
  if (raw === 'm' || raw === 'image') { return 'm'; }
  if (raw === 't') { return 't'; }
  if (raw === 'b') { return 'b'; }
  if (raw === 's') { return 's'; }
  if (raw === 'g') { return 'g'; }
  if (raw === 'x') { return 'x'; }
  if (raw === 'l') { return 'l'; }
  return 'n';
}
// The date formats of a timestamp reading (all-day dates and later-day dates): the native DATE widgets' ids and labels
// (without "DATE "), the same list in the same order as the widget picker's (widget_options.ts STATIC_WIDGETS; a test
// compares them). KEEP IN SYNC with it and with the date widgets in src/c/date_format.c.
export const DATE_FORMATS: any[] = [[30, 'wkday dd'], [45, 'wkday d'], [31, 'wkday d.m.'], [53, 'wkday m/d'], [32, 'wkday'], [48, 'dd wkday'],
  [47, 'd wkday'], [26, 'd.m.'], [27, 'dd.mm.'], [28, 'dd.mm'], [29, 'd.m.yyyy'], [49, 'm/d'], [50, 'mm/dd'], [51, 'm/d/yyyy'], [33, 'dd mon'], [46, 'd mon'], [52, 'mon d'], [34, 'yyyy-mm-dd']];
export const DATE_FORMAT_DEFAULT = 26;
// What a timestamp reading shows (today's is always the time): "This week" = 1..6 local days ahead (sel.week), "Later" = 7 or
// more days ahead (sel.far). The options as [value, label]; 'wd' / 'same' (the defaults) are stored as no field. KEEP IN SYNC
// with plugins_parse.ts WEEK_MODES / FAR_MODES.
export const WEEK_FORMATS: any[] = [['wd', 'Weekday + time'], ['w', 'Weekday'], ['dt', 'Date + time'], ['d', 'Date'], ['plus', 'Time +']];
export const FAR_FORMATS: any[] = [['same', 'Same as this week'], ['dt', 'Date + time'], ['d', 'Date']];
const WEEK_IDS: string[] = WEEK_FORMATS.map(function(f: any) { return f[0]; });
const FAR_IDS: string[] = FAR_FORMATS.map(function(f: any) { return f[0]; });
const DATE_FORMAT_IDS: number[] = DATE_FORMATS.map(function(f: any) { return f[0]; });
const STAT_FNS: string[] = ['hi', 'lo', 'avg', 'sum', 'nth'];
// The Function chips' words (the stored fn values stay hi / lo / avg / sum / nth).
export const STAT_FN_LABEL: any = { hi: 'Highest', lo: 'Lowest', avg: 'Average', sum: 'Total', nth: 'Value at' };
export const STAT_MAX_HOURS = 744;   // 31 days
// A clean statistic {fn, hours, unit?} (hi/lo/avg/sum over the next 1/60..744 h; nth = the value
// hours ahead), or null. `hours` is the window in hours whatever the unit, a decimal for a sub-hour series
// (0.25 = one 15 min step; 4 decimals at most); unit 'd' (kept only then) says the window is counted in whole days
// (hours is a multiple of 24), so labels can read "3 d". KEEP IN SYNC with plugins_parse.ts cleanStatHours.
export function cleanStat(raw: any): any {
  if (!raw || typeof raw !== 'object') { return null; }
  const h = parseNumber(raw.hours);
  if (STAT_FNS.indexOf(raw.fn) === -1 || isNaN(h) || h < 1 / 60 - 1e-9 || h > STAT_MAX_HOURS) { return null; }
  const hours = Math.round(h * 10000) / 10000;
  const out: any = { fn: raw.fn, hours: hours };
  if (raw.unit === 'd' && hours % 24 === 0) { out.unit = 'd'; }
  const back = parseNumber(raw.back);   // hours the window starts before now (absent = 0); KEEP IN SYNC with plugins_parse.ts cleanStatBack
  if (!isNaN(back) && back > 0) { out.back = Math.round(Math.min(back, STAT_MAX_HOURS) * 10000) / 10000; }
  return out;
}
export const GRAPH_DEFAULT_HOURS = 24;
const GRAPH_ALARM_FNS: string[] = ['hi', 'lo', 'avg', 'sum'];
// One end of the value axis: a fixed value wins and drops the end's bounds, equal bounds are a fixed value, swapped ones are put
// in order.
function cleanEnd(out: any, r: any, end: string, draft?: boolean): void {
  const ok = function(v: number) { return !isNaN(v) && Math.abs(v) <= 1e9; };
  const fixed = parseNumber(r[end]);
  if (ok(fixed)) { out[end] = fixed; return; }
  let a = parseNumber(r[end + 'Lo']), b = parseNumber(r[end + 'Hi']);
  if (!draft && ok(a) && ok(b)) {
    if (a === b) { out[end] = a; return; }
    if (a > b) { const t = a; a = b; b = t; }
  }
  if (ok(a)) { out[end + 'Lo'] = a; }
  if (ok(b)) { out[end + 'Hi'] = b; }
}
// The window, the range and the axis ticks of a line graph (shape 'g'): {hours (1/60..744, default 24), back? (> 0), min?, max? (a
// fixed end: any finite number in the reading's unit), minLo?, minHi?, maxLo?, maxHi? (the lowest / highest value an end that
// follows the window may take), alarmFn? ('hi' | 'lo' | 'avg' | 'sum': what the row's alarm compares; absent = the point at now), tickT? (minutes between time ticks), tickV? (value between value
// ticks); absent = the default}. Which sides show ticks is gfx.sides. KEEP IN SYNC with plugin_series_graph.ts cleanGraph.
// `draft` (the dialog while it is edited): the ends and bounds stay as typed, one field at a time, so none is swapped or merged.
export function cleanGraph(raw: any, draft?: boolean): any {
  const r = (raw && typeof raw === 'object') ? raw : {};
  let h = parseNumber(r.hours);
  if (!(h >= 1 / 60 - 1e-9)) { h = GRAPH_DEFAULT_HOURS; }
  const out: any = { hours: Math.round(Math.min(h, STAT_MAX_HOURS) * 10000) / 10000 };
  const back = parseNumber(r.back);
  if (back > 0) { out.back = Math.round(Math.min(back, STAT_MAX_HOURS) * 10000) / 10000; }
  cleanEnd(out, r, 'min', draft);
  cleanEnd(out, r, 'max', draft);
  const tt = parseNumber(r.tickT), tv = parseNumber(r.tickV);
  if (tt > 0) { out.tickT = Math.max(1, Math.round(Math.min(tt, STAT_MAX_HOURS * 60))); }
  if (tv > 0 && tv <= 1e9) { out.tickV = tv; }
  if (GRAPH_ALARM_FNS.indexOf(r.alarmFn) !== -1) { out.alarmFn = r.alarmFn; }
  return out;
}
// The default time step of a graph window in minutes: the smallest giving at most 7 steps (the longest window, 31 days, has 5 d). KEEP IN SYNC with
// plugin_series_graph.ts defaultTickMinutes.
export function graphTickDefault(hours: number): number {
  const steps = [1, 5, 10, 30, 60, 120, 360, 720, 1440, 7200, 14400];
  for (let i = 0; i < steps.length; i++) { if (hours * 60 / steps[i] <= 7 + 1e-9) { return steps[i]; } }
  return steps[steps.length - 1];
}
// The unit a plain number typed as a time step is read in, in minutes: the one the default is written in.
function tickUnit(hours: number): number {
  const d = graphTickDefault(hours);
  return d >= 1440 ? 1440 : (d >= 60 ? 60 : 1);
}
export const GRAPH_TICK_V_DEFAULT = 5;   // = plugin_series_graph.ts GRAPH_TICK_VALUE_DEFAULT
// The sides of a line graph's plot that show ticks (gfx.sides): l / r = value ticks, b / t = time ticks; absent = the default.
const GRAPH_SIDE_ORDER: string = 'lrbt';
export const GRAPH_SIDES_DEFAULT: string = 'lrb';
function sidesText(on: string): string {
  return GRAPH_SIDE_ORDER.split('').filter(function(c: string) { return on.indexOf(c) !== -1; }).join('');
}
export function graphSides(gfx: any): string { return gfx && typeof gfx.sides === 'string' ? sidesText(gfx.sides) : GRAPH_SIDES_DEFAULT; }
// Stored as absent when they are the default ('' = no side).
function setSides(gfx: any, on: string): void {
  const s = sidesText(on);
  if (s === GRAPH_SIDES_DEFAULT) { delete gfx.sides; } else { gfx.sides = s; }
}
// An earlier build stored "no ticks" of an axis as a step of 0: that is now its two sides off (and the default step).
function migrateGraphSides(raw: any): any {
  const g = raw && raw.id === 'p' && raw.sel && raw.sel.graph;
  if (!g || (g.tickT !== 0 && g.tickV !== 0)) { return raw; }
  const out: any = JSON.parse(JSON.stringify(raw));
  let off = '';
  if (g.tickT === 0) { off += 'bt'; delete out.sel.graph.tickT; }
  if (g.tickV === 0) { off += 'lr'; delete out.sel.graph.tickV; }
  out.gfx = (out.gfx && out.gfx.kind === 'graph') ? out.gfx : { kind: 'graph' };
  setSides(out.gfx, graphSides(out.gfx).split('').filter(function(c: string) { return off.indexOf(c) === -1; }).join(''));
  return out;
}
// A time step as text: whole days in "d", whole hours in "h", else minutes.
export function tickTimeText(min: number): string { return min >= 1440 && min % 1440 === 0 ? (min / 1440) + ' d' : (min % 60 === 0 ? (min / 60) + ' h' : min + ' min'); }
// A typed time step -> minutes, NaN = not one: "30 min", "30m", "2 h", "1.5h", "5 d"; a plain number is in `unitMin` (the
// unit the default is written in: 1440 = days, 60 = hours, 1 = minutes).
export function parseTickTime(raw: any, unitMin: number): number {
  const s = String(raw).replace(/^\s+|\s+$/g, '').toLowerCase();
  const m = /^([0-9]*[.,]?[0-9]+)\s*(d|day|days|h|hr|hrs|hour|hours|m|min|mins|minute|minutes)?$/.exec(s);
  if (!m) { return NaN; }
  const v = parseFloat(m[1].replace(',', '.')) * (m[2] ? (m[2].charAt(0) === 'd' ? 1440 : (m[2].charAt(0) === 'h' ? 60 : 1)) : unitMin);
  return v > 0 ? Math.max(1, Math.round(Math.min(v, STAT_MAX_HOURS * 60))) : NaN;
}
// A plain decimal number (a number, or text of digits with a '.' or ',' point and an optional leading minus: the generic
// numeric fields, e.g. a range, take negative numbers); NaN otherwise.
export function parseNumber(raw: any): number {
  if (typeof raw === 'number') { return isFinite(raw) ? raw : NaN; }
  if (typeof raw !== 'string' || !/^\s*-?[0-9]*[.,]?[0-9]+\s*$/.test(raw)) { return NaN; }
  return parseFloat(raw.replace(',', '.'));
}
// A window number as text: at most 2 decimals, no trailing zeros ("12", "2.25", "0.33").
export function windowNumberText(n: number): string { return String(Math.round(n * 100) / 100); }
// The window of a statistic as written in labels: "12 h", "2.25 h", "3 d"; nth: "#2 d" (the 2nd point).
// With a start in the past (`back`): "−6…+6 h" (from 6 h back to 6 h ahead), "−24 h…now" (a window ending now), nth "−2 h".
export function statWindowText(stat: any): string {
  const days = stat.unit === 'd' && stat.hours % 24 === 0;
  const n = days ? stat.hours / 24 : stat.hours;
  if (stat.back > 0) {
    const u = days ? ' d' : ' h';
    const b = days ? stat.back / 24 : stat.back;
    if (stat.fn === 'nth') { return '\u2212' + windowNumberText(b) + u; }
    const e = Math.round((n - b) * 10000) / 10000;
    if (e === 0) { return '\u2212' + windowNumberText(b) + u + '\u2026now'; }
    return '\u2212' + windowNumberText(b) + '\u2026' + (e > 0 ? '+' : '\u2212') + windowNumberText(Math.abs(e)) + u;
  }
  return (stat.fn === 'nth' ? '#' : '') + windowNumberText(n) + (days ? ' d' : ' h');
}
// A clean number format {dp?: 0..4, trim?: 1..3} (decimals; leading digits dropped), or null when
// it is all defaults (auto decimals, nothing dropped).
export function cleanFmt(raw: any): any {
  if (!raw || typeof raw !== 'object') { return null; }
  const out: any = {};
  const dp = (raw.dp === undefined || raw.dp === null || raw.dp === '') ? NaN : parseInt(raw.dp, 10);
  if (!isNaN(dp) && dp >= 0 && dp <= 4) { out.dp = dp; }
  const trim = parseInt(raw.trim, 10);
  if (!isNaN(trim) && trim >= 1) { out.trim = trim > 3 ? 3 : trim; }
  return (out.dp === undefined && out.trim === undefined) ? null : out;
}
// A custom refresh interval in minutes (1..240): an integer or digits; undefined = none (the plugin's own).
export const REFRESH_MAX = 240;
export function cleanRefreshMin(raw: any): number | undefined {
  const n = (typeof raw === 'number') ? raw : (typeof raw === 'string' && /^\s*[0-9]+\s*$/.test(raw) ? parseInt(raw, 10) : NaN);
  if (!isFinite(n) || n < 1) { return undefined; }
  return n > REFRESH_MAX ? REFRESH_MAX : Math.floor(n);
}
// The default refresh of a catalogue item (`r`, seconds; absent = 300) in whole minutes, 5..240. The 5 minute floor
// duplicates DEFAULT_MIN_REFRESH_MIN of plugin_refresh.ts (this block is inlined into Clay and cannot import).
export function itemRefreshMin(it: any): number {
  const sec = (it && typeof it.r === 'number' && it.r > 0) ? it.r : 300;
  const m = Math.ceil(sec / 60);
  return m < 5 ? 5 : (m > REFRESH_MAX ? REFRESH_MAX : m);
}
function nonEmpty(v: any): string {
  if (typeof v === 'number') { return String(v); }
  return (typeof v === 'string') ? v : '';
}
// A clean row selection {plugin?, category, item, instanceId?, property, shape, iconProperty?,
// label?}, or null when category / item / property are missing.
export function cleanSel(raw: any): any {
  if (!raw || typeof raw !== 'object') { return null; }
  const category = nonEmpty(raw.category), item = nonEmpty(raw.item), property = nonEmpty(raw.property);
  if (category === '' || item === '' || property === '') { return null; }
  const sel: any = { category: category, item: item, property: property, shape: normShape(raw.shape) };
  if (sel.shape === 's' && stackBase(property) === '') {
    const stat = cleanStat(raw.stat);
    if (!stat) { return null; }
    sel.stat = stat;
  }
  if (sel.shape === 'g' && stackBase(property) === '' && property !== COUNT_PROPERTY) { sel.graph = cleanGraph(raw.graph); }
  else if (sel.shape === 'g') { sel.shape = 'n'; }
  const plugin = nonEmpty(raw.plugin);
  if (plugin !== '') { sel.plugin = plugin; }
  const isCount = property === COUNT_PROPERTY;
  const isStack = stackBase(property) !== '';
  if (isCount) { sel.shape = 'n'; }
  if (isStack) { sel.shape = 'i'; sel.stack = cleanStack(raw.stack); }   // an icon stack: no instance, value shape, second reading or format
  const inst = (isCount || isStack) ? '' : nonEmpty(raw.instanceId);
  if (inst !== '') {
    sel.instanceId = inst;
    const idx = (typeof raw.instanceIdx === 'number') ? raw.instanceIdx : parseInt(raw.instanceIdx, 10);
    if (idx >= 0 && idx <= 999 && Math.floor(idx) === idx) { sel.instanceIdx = idx; }   // the position it was chosen at (plugins_parse.ts pickInstance)
  } else if (!isCount && !isStack && raw.instanceIdx !== undefined && raw.instanceIdx !== null && raw.instanceIdx !== '') {
    // By position: no instance id, only the position (1st, 2nd, 3rd ... the plugin lists now): it follows the list as it changes
    const pidx = (typeof raw.instanceIdx === 'number') ? raw.instanceIdx : parseInt(raw.instanceIdx, 10);
    if (pidx >= 0 && pidx <= 999 && Math.floor(pidx) === pidx) { sel.instanceIdx = pidx; }
  }
  const ip = nonEmpty(raw.iconProperty);
  if (!isCount && !isStack && ip !== '' && (sel.shape === 'n' || sel.shape === 't' || sel.shape === 's' || sel.shape === 'b' || sel.shape === 'x' || sel.shape === 'l') && ip !== property) { sel.iconProperty = ip; }
  const p2 = nonEmpty(raw.property2);
  if (!isCount && !isStack && p2 !== '' && isValueShape(sel.shape) && p2 !== property) {   // second reading: "first/second", of any value shape
    sel.property2 = p2;
    if (typeof raw.shape2 === 'string' && isValueShape(raw.shape2)) { sel.shape2 = raw.shape2; }   // absent = the property's first value shape
  }
  // A fused hstack (plugin_slots_alloc.ts fuseHstacks): further readings of the same item joined into this one slot
  // after the delimiter preset `delim` (0..7); `units` = write each value's unit into the text. Not for the user's rows.
  if (!isCount && !isStack && Array.isArray(raw.more) && isValueShape(sel.shape)) {
    const more: any[] = [];
    for (let k = 0; k < raw.more.length && k < 5; k++) {
      const m = raw.more[k];
      const mp = m && typeof m === 'object' ? nonEmpty(m.property) : '';
      const ms = m && typeof m === 'object' && typeof m.shape === 'string' && isValueShape(m.shape) ? m.shape : 'n';
      if (mp === '') { continue; }
      const e: any = { property: mp, shape: ms };
      const mf = ms === 'n' ? cleanFmt(m.fmt) : null;
      if (mf) { e.fmt = mf; }
      more.push(e);
    }
    if (more.length > 0) {
      sel.more = more;
      const dl = parseInt(raw.delim, 10);
      if (dl >= 1 && dl <= 7) { sel.delim = dl; }
      if (raw.units === true) { sel.units = true; }
    }
  }
  if (!isCount && (sel.shape === 'n' || sel.shape === 's')) {
    const fmt = cleanFmt(raw.fmt);
    if (fmt) { sel.fmt = fmt; }
  }
  // A `later` of the earlier forms (sel.week / sel.far replaced it; 'plus' / 'dt' / 'd', or the first form: numbers 1 = 'plus',
  // 26 / 27 / 28 / 33 = date + time in that format) becomes sel.week; the number's date format becomes sel.dfmt.
  // KEEP IN SYNC with plugins_parse.ts migrateLater.
  const laterNum = parseInt(raw.later, 10);
  const laterOld = laterNum === 1 ? 'plus' : (laterNum === 26 || laterNum === 27 || laterNum === 28 || laterNum === 33) ? 'dt'
    : (raw.later === 'plus' || raw.later === 'dt' || raw.later === 'd') ? raw.later : '';
  const dfmt = (laterOld === 'dt' && laterNum === laterNum) ? laterNum : parseInt(raw.dfmt, 10);
  if (sel.shape === 't' && DATE_FORMAT_IDS.indexOf(dfmt) !== -1 && dfmt !== DATE_FORMAT_DEFAULT) { sel.dfmt = dfmt; }   // absent = d.m.
  const week = WEEK_IDS.indexOf(raw.week) !== -1 ? raw.week : laterOld;
  if (sel.shape === 't' && week !== '' && week !== 'wd') { sel.week = week; }   // absent = weekday + time
  if (sel.shape === 't' && raw.far !== 'same' && FAR_IDS.indexOf(raw.far) !== -1) { sel.far = raw.far; }   // absent = same as this week
  const px = cleanPx(sel, raw.px);
  if (px !== undefined) { sel.px = px; }   // the bitmap's height in px; absent = 23
  const refresh = cleanRefreshMin(raw.refresh);
  if (refresh !== undefined) { sel.refresh = refresh; }   // absent = the plugin's own interval
  const ut = cleanUnitText(raw.unitText);
  if (ut !== '' && !isBitmapShape(sel.shape)) { sel.unitText = ut; }   // a custom unit: the phone writes it into the slot's PluginData (placedSel merges a row's)
  const label = nonEmpty(raw.label);
  if (label !== '') { sel.label = label; }
  return sel;
}
// The identity text of a graph: hours, back, min, max, then only when set the tick steps and the bounds of the automatic ends
// (plugin_series_graph.ts graphKey).
export function graphKeyText(graph: any): string {
  const g = cleanGraph(graph);
  return g.hours + ':' + (g.back || 0) + ':' + (g.min === undefined ? '' : g.min) + ':' + (g.max === undefined ? '' : g.max)
    + (g.tickT === undefined ? '' : ':t' + g.tickT) + (g.tickV === undefined ? '' : ':v' + g.tickV)
    + graphBoundsKey(':n', g.minLo, g.minHi) + graphBoundsKey(':x', g.maxLo, g.maxHi)
    + (g.alarmFn === undefined ? '' : ':a' + g.alarmFn);
}
function graphBoundsKey(tag: string, lo: any, hi: any): string {
  return lo === undefined && hi === undefined ? '' : tag + (lo === undefined ? '' : lo) + '~' + (hi === undefined ? '' : hi);
}
// Identity of a selection (the label is not part of it).
export function selKey(sel: any): string {
  return [sel.plugin || '', sel.category, sel.item, sel.instanceId || (typeof sel.instanceIdx === 'number' ? '#' + sel.instanceIdx : ''), sel.property, sel.property2 || '',
    normShape(sel.shape), sel.iconProperty || '',
    sel.stat ? sel.stat.fn + ':' + sel.stat.hours + (sel.stat.back > 0 ? ':' + sel.stat.back : '') : (normShape(sel.shape) === 'g' ? 'g:' + graphKeyText(sel.graph) : ''),
    sel.fmt ? (sel.fmt.dp === undefined ? '' : sel.fmt.dp) + ':' + (sel.fmt.trim || '') : '',
    sel.px ? String(sel.px) : '',
    sel.dfmt ? 'd' + sel.dfmt : '',
    (normShape(sel.shape) === 't' && sel.week) ? 'w' + sel.week : '',
    (normShape(sel.shape) === 't' && sel.far) ? 'f' + sel.far : ''].join('|') + ((sel.property2 && sel.shape2) ? '|2' + sel.shape2 : '')
    + (sel.more && sel.more.length ? '|m' + (sel.delim || 0) + (sel.units ? 'u' : '') + sel.more.map((m: any) => ':' + m.property + ':' + m.shape + ':' + (m.fmt ? (m.fmt.dp === undefined ? '' : m.fmt.dp) + ',' + (m.fmt.trim || '') : '')).join('') : '')
    + (stackBase(sel.property) !== '' ? '|k' + stackKeyText(sel.stack) : '')
    + (sel.unitText ? '|u' + sel.unitText : '');
}
// The selection of a plugin row as placed: cleaned, with the bitmap size (px, when not 23) its font gives
// in a list whose default font is `def` (-1 = unknown; the row's Height for an icon alone). null for a non-plugin row / bad selection.
export function placedSel(e: any, def: number): any {
  if (!e || typeof e !== 'object' || e.id !== 'p') { return null; }
  const s = cleanSel(e.sel);
  if (!s) { return null; }
  delete s.px;
  const fnt = normFont(e.font);
  const alone = isBitmapShape(s.shape) || (!!s.iconProperty && e.ident === 'iconly');
  const px = alone ? iconHeightOf(e) : selPxFor(s, fnt, def);   // an icon alone: its own Height; beside a value its font gives 23 / 46
  if (px !== ICON_PX_SMALL) { s.px = px; }
  placeStack(s, def);
  const ut = rowUnitText(e);   // a custom unit is part of the slot's identity: the slot's PluginData carries it
  if (ut !== '' && !isBitmapShape(s.shape)) { s.unitText = ut; } else { delete s.unitText; }
  dropIdleAlarmFn(e, s);
  return s;
}
// Without an alarm what a graph's alarm compares has no effect: not part of the row then, so equal graphs share a slot.
function dropIdleAlarmFn(row: any, sel: any): void {
  if (sel.graph && sel.graph.alarmFn && !cleanAlarm(row.alarm, alarmKind({ id: 'p', sel: sel }))) { delete sel.graph.alarmFn; }
}
// The distinct plugin selections placed in the given lists (rows and rotating members),
// first occurrence order.
// `defaults[i]` is the default font of lists[i] (it resolves font 31): an icon selection placed
// in a large font gets px 46, so the same reading at two sizes takes two slots.
export function collectSels(lists: any[], defaults?: number[]): any[] {
  const out: any[] = [];
  const seen: any = {};
  let def = -1;
  function add(e: any): void {
    if (e && typeof e === 'object' && groupTypeOf(e) !== '') {   // a fused hstack inside a group: its readings
      const inner = Array.isArray(e.members) ? e.members : [];
      for (let m = 0; m < inner.length; m++) { add(inner[m]); }
      return;
    }
    if (!e || typeof e !== 'object' || e.id !== 'p') { return; }
    const s = placedSel(e, def);
    if (!s) { return; }
    const k = selKey(s);
    if (!seen[k]) {
      seen[k] = s; out.push(s);
      if (s.refresh === undefined) { s.refreshDef = true; }
      return;
    }
    // The same reading placed again shares the slot, whatever its refresh (not part of selKey): the slot
    // keeps the shortest custom refresh; `refreshDef` = some widget uses the plugin's own interval (resolved at fetch time).
    const first = seen[k];
    if (s.refresh === undefined) { first.refreshDef = true; }
    else if (first.refresh === undefined || s.refresh < first.refresh) { first.refresh = s.refresh; }
  }
  for (let a = 0; a < lists.length; a++) {
    const list = Array.isArray(lists[a]) ? lists[a] : [];
    def = (defaults && typeof defaults[a] === 'number') ? defaults[a] : -1;
    for (let i = 0; i < list.length; i++) {
      const slot = list[i];
      add(slot);
    }
  }
  return out;
}
// The plain plugin row an hstack group is fused into on the phone (plugin_slots_alloc.ts fuseHstacks documents what it takes from
// member 0), or null when the hstack cannot be fused. Also what the config-page preview draws such an hstack as.
export function fuseHstackRow(slot: any): any {
  if (!isGroupSlot(slot) || slot.group !== 'hstack' || !Array.isArray(slot.members) || slot.members.length < 2) { return null; }
  const rows: any[] = migratedMembers(slot);   // (an older group unit is the last member's custom unit now)
  if (rows.length > GROUP_MAX_MEMBERS) { return null; }
  const sels: any[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const c = r && typeof r === 'object' && r.id === 'p' ? cleanSel(r.sel) : null;
    if (!c || ['n', 't', 'b', 'x', 'l'].indexOf(c.shape) === -1 || c.property2 || c.more || stackBase(c.property) !== '' || c.property === COUNT_PROPERTY) { return null; }
    if ((c.plugin || '') !== (sels.length ? (sels[0].plugin || '') : (c.plugin || '')) || (sels.length && (c.category !== sels[0].category || c.item !== sels[0].item || (c.instanceId || '') !== (sels[0].instanceId || '') || (c.instanceId ? 0 : (c.instanceIdx === undefined ? -1 : c.instanceIdx)) !== (sels[0].instanceId ? 0 : (sels[0].instanceIdx === undefined ? -1 : sels[0].instanceIdx))))) { return null; }
    if (i > 0 && r.alarm) { return null; }
    sels.push(c);
  }
  // The unit text of the fused row: the LAST member's custom text is the ONE unit at the end (the members' own units are not shown);
  // else the one text every member shows (each its own custom text, all equal: the unit-once rule); members that differ (or only some
  // with a text) cannot be fused: the watch lays them out.
  let fut = rowUnitText(rows[rows.length - 1]);
  if (fut === '') {
    const t0 = rowUnitText(rows[0]);
    for (let i = 1; i < rows.length; i++) { if (rowUnitText(rows[i]) !== t0) { return null; } }
    fut = t0;
  }
  const sel: any = sels[0];
  sel.more = [];
  let refresh: number | undefined;
  for (let i = 0; i < sels.length; i++) {
    if (i > 0) { const e: any = { property: sels[i].property, shape: sels[i].shape }; if (sels[i].fmt) { e.fmt = sels[i].fmt; } sel.more.push(e); }
    if (sels[i].refresh !== undefined && (refresh === undefined || sels[i].refresh < refresh)) { refresh = sels[i].refresh; }
  }
  if (refresh !== undefined) { sel.refresh = refresh; }
  const d = parseInt(slot.delim, 10);
  if (d >= 1 && d <= 7) { sel.delim = d; }
  if (rows.every((r: any) => r.ident === 'unit')) { sel.units = true; }
  const out: any = { id: 'p', sel: sel, ident: rows[0].ident, font: rows[0].font };
  if (fut !== '') { out.ident = 'unit'; out.unitText = fut; }   // the one unit at the end
  if (rows[0].alarm) { out.alarm = rows[0].alarm; }
  if (rows[0].header) { out.header = rows[0].header; }
  if (rows[0].reveal) { out.reveal = rows[0].reveal; }   // the unit / header of member 0 (cleaned against the fused row later)
  return out;
}
// A legacy (1.x) PluginList / plugin_selections entry -> a row selection.
export function selFromStored(p: any): any {
  return cleanSel(p);
}
// A 1.x built-in weather widget (ids 7, 8, 13, 37, 40..44) -> the row bound to the phone's
// Weather plugin (weather / location, first instance), or null for an id that is not one.
// The max-rain windows 40..43 have no successor and become EMPTY (font kept).
//   7 -> temperature + the condition icon (ident kept)   7 iconly, 37 -> condition icon
//   8 -> low + second reading high (low/high)   13 -> uv_index   44 -> the "hi rain 12 h" statistic preset (no plugin)
// The reserved pseudo-property "Count": the number of instances a multi-instance item (`m`) has now (how many notifications).
// The phone computes it from envelope.instances.length and never requests it from the plugin; the leading '#' cannot collide
// with a real property name. It is a plain number reading (shape 'n', no unit, no instance: cleanSel drops instanceId,
// instanceIdx, property2, iconProperty and fmt from it). KEEP IN SYNC with plugins_parse.ts (imports this constant).
export const COUNT_PROPERTY = '#count';
// The reserved pseudo-reading "Stack": for a multi-instance item (`m`) and one of its icon / image properties P, the property name
// '#stack:P' reads the icons of ALL the instances composed into ONE bitmap (the newest first, on top, each later icon overlapping
// the one before: plugins_parse.ts composeStack). It is an icon reading (shape 'i'; no instance, second reading, icon property or
// number format) with `sel.stack` = { by?: '<text property>', max?: 1..6, dir?: 'c', len?: 60..92 }: `by` = the icons are
// unique by the text of that property (absent: by the bitmap itself), `max` = at most that many icons (absent = 4), `dir` 'c' =
// a column (absent: a row), `len` = the longest the strip may be, in px, set when the row is placed (placeStack: it follows the
// list the row is in). KEEP IN SYNC with plugins_parse.ts (imports these).
export const STACK_PREFIX = '#stack:';
export const STACK_MAX_DEFAULT = 4;
export const STACK_MAX_LIMIT = 6;
export const STACK_LEN_MAX = 92;    // = PLUGIN_ICON_MAX_DIM = 2 x 46: the longest strip the watch takes (a strip is at most twice its other side)
export const STACK_LEN_MIN = 60;
export const STACK_LEN_EDGE_ROW = 80;   // a row in an edge list shares the width with the opposite list; every other strip may use the most
// The icon / image property a stack property reads ('' when `property` is not one).
export function stackBase(property: any): string {
  return (typeof property === 'string' && property.length > STACK_PREFIX.length && property.indexOf(STACK_PREFIX) === 0)
    ? property.substring(STACK_PREFIX.length) : '';
}
// A clean stack option set {by?, max?, dir?, len?}: defaults left out; {} for none / bad.
export function cleanStack(raw: any): any {
  const out: any = {};
  if (!raw || typeof raw !== 'object') { return out; }
  const by = nonEmpty(raw.by);
  if (by !== '' && by.indexOf('#') !== 0) { out.by = by; }
  const max = (typeof raw.max === 'number') ? raw.max : parseInt(raw.max, 10);
  if (max >= 1 && max <= STACK_MAX_LIMIT && Math.floor(max) === max && max !== STACK_MAX_DEFAULT) { out.max = max; }
  if (raw.dir === 'c') { out.dir = 'c'; }
  const len = (typeof raw.len === 'number') ? raw.len : parseInt(raw.len, 10);
  if (len >= STACK_LEN_MIN && len <= STACK_LEN_MAX && Math.floor(len) === len) { out.len = len; }
  return out;
}
// The longest strip (px) a stack may be in a list whose default font is `def` (7 = the centre list's XL Bitham; 5 = the edge lists;
// -1 unknown counts as the centre): an edge row 80, anything else 92. The list's default font tells the position.
export function stackLenFor(dir: any, def: number): number {
  return (dir !== 'c' && def !== 7 && def !== -1) ? STACK_LEN_EDGE_ROW : STACK_LEN_MAX;
}
// Sets sel.stack.len of a stack selection for the list it is placed in.
export function placeStack(sel: any, def: number): void {
  if (sel && stackBase(sel.property) !== '') {
    if (!sel.stack) { sel.stack = {}; }
    sel.stack.len = stackLenFor(sel.stack.dir, def);
  }
}
// The identity text of the stack options (part of selKey): by : max : dir : len, defaults filled in.
export function stackKeyText(st: any): string {
  const c = cleanStack(st);
  return (c.by || '') + ':' + (c.max || STACK_MAX_DEFAULT) + ':' + (c.dir || 'r') + ':' + (c.len || STACK_LEN_MAX);
}
// A property's display name: "Temperature", "Instance count", "App icon stack".
export function propName(property: any): string {
  if (stackBase(property) !== '') { return capital(humanize(stackBase(property))) + ' stack'; }
  return property === COUNT_PROPERTY ? 'Instance count' : capital(humanize(property));
}
const RAIN_PROPERTY = 'hourly_precipitation_amount';
const OLD_RAIN_PROPERTY = 'hourly_precipitation';
function weatherSel(property: string, shape: string, extra: any): any {
  const sel: any = { plugin: WEATHER_PLUGIN, category: 'weather', item: 'location', property: property, shape: shape };
  if (extra) { for (const k in extra) { sel[k] = extra[k]; } }
  return sel;
}
export function migrateWeatherEntry(raw: any): any {
  const id = parseInt(raw.id, 10);
  const font = normFont(raw.font);
  const ident = normIdent(raw);
  let sel: any = null, out: any;
  if (id === 7 && ident !== 'iconly') {
    sel = weatherSel('temperature', 'n', { iconProperty: 'condition' });
  } else if (id === 7 || id === 37) {
    sel = weatherSel('condition', 'i', null);
  } else if (id === 8) {
    sel = weatherSel('low', 'n', { property2: 'high' });
  } else if (id === 13) {
    sel = weatherSel('uv_index', 'n', null);
  } else if (id === 44) {
    sel = { category: 'weather', item: 'location', property: RAIN_PROPERTY, shape: 's',
      stat: { fn: 'hi', hours: 12 } };
  } else if (id >= 40 && id <= 43) {
    return { id: 0, font: font };
  } else {
    return null;
  }
  sel.label = selLabel(sel, null);
  out = { id: 'p', sel: sel, ident: ident, font: font };
  out.ident = id === 37 || sel.shape === 'i' ? 'iconly' : resolveIdentOf(out, ident);
  return out;
}
// A saved row of the old rain preset (no plugin, hourly_precipitation = the probability) -> the
// same row reading hourly_precipitation_amount. Idempotent; any other row is returned as is.
function migrateRainPreset(raw: any): any {
  const sel = raw.sel;
  if (!sel || sel.plugin || sel.category !== 'weather' || sel.item !== 'location' || sel.property !== OLD_RAIN_PROPERTY
      || sel.shape !== 's' || !sel.stat || sel.stat.fn !== 'hi' || parseInt(sel.stat.hours, 10) !== 12) { return raw; }
  const out: any = {};
  for (const k in raw) { if (Object.prototype.hasOwnProperty.call(raw, k)) { out[k] = raw[k]; } }
  out.sel = {};
  for (const k in sel) { if (Object.prototype.hasOwnProperty.call(sel, k)) { out.sel[k] = sel[k]; } }
  out.sel.property = RAIN_PROPERTY;
  return out;
}
// A row bound to Aika's own (removed) phone plugin (any category: it served electricity, crypto
// and currency) -> an Empty slot of the same font, same position. Idempotent (an Empty slot is no
// such row); any other row is returned as is.
function migrateAikaRow(raw: any): any {
  const sel = raw.sel;
  if (!sel || sel.plugin !== AIKA_PLUGIN) { return raw; }
  return { id: 0, font: normFont(raw.font) };
}
// A 1.x entry -> its 2.0 form. Weather ids (see migrateWeatherEntry) become Weather plugin
// rows; the retired battery days-left (22), electricity, crypto and currency ids (14, 15..19, 200..222) and the rows of
// Aika's own (removed) plugin become EMPTY; id 144+n (slot n of the old Plugins section) -> the
// plugin row of that selection, or EMPTY when no selection is known for n (or it is one of Aika's
// own plugin's). Anything else is returned as is.
export function migrateLegacyEntry(raw: any, legacy: any): any {
  if (!raw || typeof raw !== 'object') { return raw; }
  if (raw.id === 'p') { return migrateGraphSides(migrateRainPreset(migrateAikaRow(raw))); }
  const id = parseInt(raw.id, 10);
  if (id === 22 || id === 14 || (id >= 15 && id <= 19) || (id >= 200 && id <= 222)) { return { id: 0, font: normFont(raw.font) }; }
  if (raw.id !== 'p' && (id === 7 || id === 8 || id === 13 || id === 37 || (id >= 40 && id <= 44))) {
    const w = migrateWeatherEntry(raw);
    if (w) { return w; }
  }
  if (raw.id === 'p' || isNaN(id) || id < PLUGIN_BASE || id >= PLUGIN_BASE + MAX_PLUGIN_SELECTIONS) { return raw; }
  const src = Array.isArray(legacy) ? legacy[id - PLUGIN_BASE] : null;
  const sel = src ? selFromStored(src) : null;
  const out: any = {};
  for (const k in raw) { if (Object.prototype.hasOwnProperty.call(raw, k)) { out[k] = raw[k]; } }
  if (!sel || sel.plugin === AIKA_PLUGIN) { out.id = 0; delete out.ident; return out; }
  out.id = 'p';
  out.sel = sel;
  return out;
}
// A whole list (rows and rotating members) migrated; `changed` says whether anything moved.
export function migrateLegacyList(list: any, legacy: any): { list: any[]; changed: boolean } {
  const arr: any[] = Array.isArray(list) ? list : [];
  const out: any[] = [];
  let changed = false;
  for (let i = 0; i < arr.length; i++) {
    const s = arr[i];
    if (s && typeof s === 'object' && groupTypeOf(s) !== '') {
      const mems: any[] = [];
      const src: any[] = Array.isArray(s.members) ? s.members : [];
      for (let m = 0; m < src.length; m++) {
        const n = migrateLegacyEntry(src[m], legacy);
        if (n !== src[m]) { changed = true; }
        mems.push(n);
      }
      const g: any = {};
      for (const k in s) { if (Object.prototype.hasOwnProperty.call(s, k)) { g[k] = s[k]; } }
      g.members = mems;
      out.push(g);
    } else {
      const n = migrateLegacyEntry(s, legacy);
      if (n !== s) { changed = true; }
      out.push(n);
    }
  }
  return { list: out, changed: changed };
}

// ---- catalogue lookups and labels

// The upper-case category word of labels ("electricity" is abbreviated to ELECTR).
export function catWord(category: string): string {
  return category === 'electricity' ? 'ELECTR' : String(category).toUpperCase();
}
const ACRONYMS: string[] = ['uv', 'aqi', 'co', 'co2', 'no2', 'o3', 'so2', 'pm2.5', 'pm10', 'gps', 'id', 'ev', 'wifi'];
export function humanize(s: any): string {
  const words = String(s === undefined || s === null ? '' : s).replace(/[_\-]+/g, ' ').split(' ');
  for (let i = 0; i < words.length; i++) {
    if (ACRONYMS.indexOf(words[i].toLowerCase()) !== -1) { words[i] = words[i].toUpperCase(); }
  }
  return words.join(' ');
}
export function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.substring(1);
}
export function ordinal(n: number): string {
  const m100 = n % 100, m10 = n % 10;
  const suf = (m100 >= 11 && m100 <= 13) ? 'th' : (m10 === 1 ? 'st' : (m10 === 2 ? 'nd' : (m10 === 3 ? 'rd' : 'th')));
  return n + suf;
}
// The catalogue item of a (plugin, category, item); `plugin` empty = any plugin.
export function findItem(cat: any, plugin: any, category: string, item: string): any {
  const cs = (cat && Array.isArray(cat.c)) ? cat.c : [];
  for (let a = 0; a < cs.length; a++) {
    if (cs[a].c !== category) { continue; }
    for (let b = 0; b < cs[a].p.length; b++) {
      const p = cs[a].p[b];
      if (plugin && p.u !== plugin) { continue; }
      for (let k = 0; k < p.i.length; k++) { if (p.i[k].i === item) { return p.i[k]; } }
    }
  }
  return null;
}
// The recorded shape of a series property: [stepSec, point count, past points?] from the catalogue item's `sm`
// (the phone saw it once), or null. `sm` [0, count] = received without a time axis (noTimeAxis): no time series, so null here.
export function seriesMeta(it: any, property: string): any {
  const m = (it && it.sm && typeof it.sm === 'object') ? it.sm[property] : null;
  return (Array.isArray(m) && m[0] > 0 && m[1] > 0) ? m : null;
}
// The phone has received this series property and it has no time axis: neither a statistic nor a graph can use it. Unknown = false.
export function noTimeAxis(it: any, property: string): boolean {
  const m = (it && it.sm && typeof it.sm === 'object') ? it.sm[property] : null;
  return Array.isArray(m) && m[0] === 0;
}
export const NO_TIME_NOTE: string = 'This series has no time axis, so it can\u2019t be shown.';
// The row reads such a series (a saved row from before the phone knew; its settings are kept).
export function deadSeriesRow(row: any, cat: any): boolean {
  if (!row || row.id !== 'p' || !row.sel || !row.sel.plugin) { return false; }
  const sh = normShape(row.sel.shape);
  return (sh === 's' || sh === 'g') && noTimeAxis(findItem(cat, row.sel.plugin, row.sel.category, row.sel.item), row.sel.property);
}
// The unit the Window of a series property counts in: 'd' for a daily series (steps of a day or more;
// without a recording, a property named "daily..."), else 'h'.
export function windowUnit(it: any, property: string): string {
  const m = seriesMeta(it, property);
  if (m) { return m[0] >= 86400 ? 'd' : 'h'; }
  return String(property).toLowerCase().indexOf('daily') !== -1 ? 'd' : 'h';
}
// The hours one position of the Window slider spans: the series' own step (0.25 for 15 min points; a daily series: its
// whole days); no recording: one display unit (1 h / 1 d).
export function windowStepHours(it: any, property: string): number {
  const m = seriesMeta(it, property);
  if (!m) { return windowUnit(it, property) === 'd' ? 24 : 1; }
  return m[0] >= 86400 ? Math.round(m[0] / 86400) * 24 : m[0] / 3600;
}
// The points of a series that lay before the current step when it was recorded (m[2], 0 = none known).
export function seriesPast(it: any, property: string): number {
  const m = seriesMeta(it, property);
  return (m && m[2] > 0 && m[2] < m[1]) ? Math.floor(m[2]) : 0;
}
// The number of Window slider positions, one per series step: the points ahead in the last recording (its current step on; not the past ones),
// but at least 48 h (a daily series 14 d), as without a recording, and at most 31 days. What a plugin offers at one moment is no limit:
// a day-ahead price series is 11 h long before tomorrow's prices come out and 35 h after.
export function windowSteps(it: any, property: string): number {
  const m = seriesMeta(it, property);
  const stepH = windowStepHours(it, property);
  const least = Math.ceil((windowUnit(it, property) === 'd' ? 14 * 24 : 48) / stepH - 1e-9);
  const cap = Math.max(1, Math.floor(STAT_MAX_HOURS / stepH + 1e-9));
  return Math.min(cap, Math.max(least, m ? m[1] - seriesPast(it, property) : 0));
}
// The largest Window in the display unit (hours or days; may be a decimal): windowSteps, at most 31 days / 744 h.
export function windowMax(it: any, property: string): number {
  const days = windowUnit(it, property) === 'd';
  return Math.round(windowSteps(it, property) * windowStepHours(it, property) / (days ? 24 : 1) * 10000) / 10000;
}
// The slider position (1..steps) of a window in hours: the closest step, clamped.
export function windowPosition(it: any, property: string, hours: number): number {
  const n = Math.round(hours / windowStepHours(it, property));
  const max = windowSteps(it, property);
  return n < 1 ? 1 : (n > max ? max : n);
}
// The window in hours of a slider position.
export function windowHoursOf(it: any, property: string, position: number): number {
  return Math.round(position * windowStepHours(it, property) * 10000) / 10000;
}
// The window in the display unit as text for the field next to the slider.
export function windowFieldText(it: any, property: string, hours: number): string {
  const days = windowUnit(it, property) === 'd';
  return windowNumberText(windowHoursOf(it, property, windowPosition(it, property, hours)) / (days ? 24 : 1));
}
// The signed offset in steps of a statistic's start from now: how many steps back the window starts (0 = now), clamped to
// 0..the recorded past when `clamp`; for Value at (nth) the offset of its point (negative = past, 0 = now, positive = ahead).
export function statBackSteps(it: any, property: string, stat: any, clamp?: boolean): number {
  const n = Math.round((stat.back > 0 ? stat.back : 0) / windowStepHours(it, property));
  return clamp ? Math.min(n, seriesPast(it, property)) : n;
}
export function nthOffsetSteps(it: any, property: string, stat: any): number {
  if (stat.back > 0) { return -statBackSteps(it, property, stat); }
  return Math.max(0, Math.round(stat.hours / windowStepHours(it, property)) - 1);
}
// A signed step count as text in the series' unit (hours or days; "-6", "0", "+3", "-1.75"); `plus` writes a "+" before a positive.
export function offsetText(it: any, property: string, steps: number, plus?: boolean): string {
  const days = windowUnit(it, property) === 'd';
  const n = Math.round(Math.abs(steps) * windowStepHours(it, property) / (days ? 24 : 1) * 10000) / 10000;
  return (steps < 0 ? '-' : (plus && steps > 0 ? '+' : '')) + windowNumberText(n);
}
// The caption under a start / point slider: "now", "-2 h", "+3 h".
export function offsetCaption(it: any, property: string, steps: number): string {
  return steps === 0 ? 'now' : offsetText(it, property, steps, true).replace('-', '\u2212') + (windowUnit(it, property) === 'd' ? ' d' : ' h');
}
// The one caption under the time rows (Time span, Starts): the window they give, from now, e.g. "−6 h … +18 h", "now … +24 h",
// "−24 h … now" (days for a daily series). `win` is {hours, back?}; the shown values are the slider's own (whole series steps).
export function spanCaption(it: any, property: string, win: any): string {
  const days = windowUnit(it, property) === 'd';
  const div = days ? 24 : 1;
  const hours = windowHoursOf(it, property, windowPosition(it, property, win.hours));
  const back = statBackSteps(it, property, win, true) * windowStepHours(it, property);
  const at = function(h: number): string {
    const v = Math.round(h / div * 10000) / 10000;
    return v === 0 ? 'now' : (v < 0 ? '\u2212' : '+') + windowNumberText(Math.abs(v)) + (days ? ' d' : ' h');
  };
  return at(-back) + ' \u2026 ' + at(hours - back);
}
// A statistic for a series property: the given function (default hi) over 12 h, or 1 d for a daily series.
export function defaultStat(it: any, property: string, fn?: string): any {
  const st: any = { fn: fn || 'hi', hours: 12 };
  if (windowUnit(it, property) === 'd') { st.hours = 24; st.unit = 'd'; }
  return st;
}
// The value shapes a property can be read as, in the order a freshly picked reading chooses its default (the first
// offered): n numeric, t timestamp, b boolean, x short text, l long text.
export const VALUE_SHAPES: string[] = ['n', 't', 'b', 'x', 'l'];
// The shape chips: label and display order (numeric first, then the texts).
export const SHAPE_LABEL: any = { n: 'Numeric', x: 'Short text', l: 'Long text', b: 'On/Off', t: 'Time' };
const SHAPE_CHIP_ORDER: string[] = ['n', 'x', 'l', 'b', 't'];
// Does the item carry the boolean `all_day` property (calendar events)? A timestamp of such an item is the UTC midnight
// of an all-day event, so the reading offers an "All-day date" format instead of a clock time.
export function hasAllDay(it: any): boolean {
  const s = (it && Array.isArray(it.s)) ? it.s : [];
  for (let a = 0; a < s.length; a++) { if (s[a][0] === 'all_day' && String(s[a][1]).indexOf('b') !== -1) { return true; } }
  return false;
}
// The readings of an item, one per property for its value shapes (`shape` = the default one, `shapes` = all it offers, see
// VALUE_SHAPES; the Shape row switches between them) plus its icon (shape 'i', labelled "icon"), its image (shape 'm') and its series (shape 's',
// labelled "series"): [{property, shape: 'n'|'t'|'b'|'x'|'l'|'i'|'m'|'s', shapes?: string[]}].
export function itemProps(it: any): any[] {
  const out: any[] = [];
  const s = (it && Array.isArray(it.s)) ? it.s : [];
  for (let a = 0; a < s.length; a++) {
    const letters = String(s[a][1]);
    const shapes: string[] = [];
    for (let k = 0; k < VALUE_SHAPES.length; k++) { if (letters.indexOf(VALUE_SHAPES[k]) !== -1) { shapes.push(VALUE_SHAPES[k]); } }
    if (shapes.length) { out.push({ property: s[a][0], shape: shapes[0], shapes: shapes }); }
    if (letters.indexOf('i') !== -1) { out.push({ property: s[a][0], shape: 'i' }); }
    if (letters.indexOf('m') !== -1) { out.push({ property: s[a][0], shape: 'm' }); }
    if (letters.indexOf('s') !== -1) { out.push({ property: s[a][0], shape: 's' }); }
  }
  return out;
}
// The readings the Reading and Header dropdowns offer: the item's properties and, for a multi-instance item, one
// "<icon property>: Stack" per property that has an icon or an image and, last, "Count".
export function readingProps(it: any): any[] {
  const out = itemProps(it);
  if (it && it.m) {
    const s = Array.isArray(it.s) ? it.s : [];
    for (let a = 0; a < s.length; a++) {
      const letters = String(s[a][1]);
      if (letters.indexOf('i') !== -1 || letters.indexOf('m') !== -1) { out.push({ property: STACK_PREFIX + s[a][0], shape: 'i', stack: true }); }
    }
    out.push({ property: COUNT_PROPERTY, shape: 'n', shapes: ['n'], count: true });   // last
  }
  return out;
}
// The text readings of an item (short or long text), as the properties a stack can be unique by.
export function stackByProps(it: any): string[] {
  const out: string[] = [];
  const s = (it && Array.isArray(it.s)) ? it.s : [];
  for (let a = 0; a < s.length; a++) {
    const letters = String(s[a][1]);
    if (letters.indexOf('x') !== -1 || letters.indexOf('l') !== -1) { out.push(s[a][0]); }
  }
  return out;
}
// Is the shape one of a property's value shapes (not an icon or a series)?
function isValueShape(shape: string): boolean {
  return VALUE_SHAPES.indexOf(shape) !== -1;
}
// The longest instance name a position chip shows before the ellipsis.
export const POSITION_NAME_MAX = 14;
// A position chip's label (Instance by Position): "1st Standup", the ordinal and the name of the instance listed at that position now
// (the catalogue's names; `order` = the instance ids in the phone's live listing order when the live readings have arrived), cut to POSITION_NAME_MAX characters with an ellipsis; just "3rd" for a position nothing is listed at.
export function positionLabel(it: any, idx: number, order?: string[]): string {
  const list = (it && Array.isArray(it.n)) ? it.n : [];
  let at: any = list[idx];
  if (order && order.length) {   // the live listing order (the keys of the live readings) says which instance is at each position now
    at = undefined;
    for (let k = 0; k < list.length; k++) { if (order[idx] !== undefined && list[k].i === order[idx]) { at = list[k]; } }
  }
  const nm = (at && typeof at.n === 'string') ? at.n : '';
  const t = nm.length > POSITION_NAME_MAX ? nm.substring(0, POSITION_NAME_MAX - 1).replace(/\s+$/, '') + '…' : nm;
  return t === '' ? ordinal(idx + 1) : ordinal(idx + 1) + ' ' + t;
}
// The instance chip label: its name, else 1st / 2nd / ...
export function instanceLabel(it: any, idx: number): string {
  const list = (it && Array.isArray(it.n)) ? it.n : [];
  return (list[idx] && list[idx].n) ? list[idx].n : ordinal(idx + 1);
}
function instanceIndex(it: any, instanceId: any): number {
  const list = (it && Array.isArray(it.n)) ? it.n : [];
  if (!instanceId) { return list.length ? 0 : -1; }
  for (let i = 0; i < list.length; i++) { if (list[i].i === String(instanceId)) { return i; } }
  return -1;
}
// By position: the selection has no instance id, only the position (instanceIdx) the plugin lists now.
export function byPosition(sel: any): boolean {
  return !!sel && !sel.instanceId && typeof sel.instanceIdx === 'number';
}
// The position a selection reads: its position when by position, else where its instance id stands in the catalogue's list (0 when unknown).
function instancePos(it: any, sel: any): number {
  if (byPosition(sel)) { return sel.instanceIdx; }
  const i = instanceIndex(it, sel.instanceId);
  return i < 0 ? 0 : i;
}
// The fixed statistic preset "STAT hi rain 12 h": no plugin uuid, so the preferred source answers
// (and 1.x widget 44 migrates to it).
// Weather plugins send `hourly_precipitation` = probability (%) and `hourly_precipitation_amount`
// = mm; the preset reads the amount (the first 2.0 betas read the probability: migrated below).
export const PRESET_SEL: any = { category: 'weather', item: 'location', property: RAIN_PROPERTY,
  shape: 's', stat: { fn: 'hi', hours: 12 } };
// The row summary of a series statistic that no plugin is named for: "STAT hi rain 12 h".
export function statLabel(sel: any): string {
  const what = (sel.property === RAIN_PROPERTY || sel.property === OLD_RAIN_PROPERTY) ? 'rain' : humanize(sel.property).toLowerCase();
  return 'STAT ' + (sel.stat ? sel.stat.fn : 'hi') + ' ' + what + ' ' + (sel.stat ? statWindowText(sel.stat) : '12 h');
}
// The row summary of a selection: "WEATHER Temperature · Jyväskylä" (instance part only for
// multi-instance items). Without the catalogue item the stored snapshot is used.
export function selLabel(sel: any, cat: any): string {
  if (sel.shape === 's' && !sel.plugin) { return statLabel(sel); }
  const base = catWord(sel.category) + ' ' +
    (sel.shape === 's' && sel.stat ? sel.stat.fn + ' ' + capital(humanize(sel.property)) + ' ' + statWindowText(sel.stat)
      : propName(sel.property) + (sel.property2 ? '/' + capital(humanize(sel.property2)) : '') +
        (sel.shape === 'x' ? ' text' : (sel.shape === 'l' ? ' long text' : (sel.shape === 'g' ? ' graph' : ''))));
  const it = cat ? findItem(cat, sel.plugin, sel.category, sel.item) : null;
  if (!it) { return sel.label ? sel.label : base; }
  if (!it.m || sel.property === COUNT_PROPERTY || stackBase(sel.property) !== '') { return base; }
  if (!(it.n && it.n.length)) { return sel.label ? sel.label : base; }
  if (byPosition(sel)) { return base + ' · ' + ordinal(sel.instanceIdx + 1) + ' next'; }
  const idx = instanceIndex(it, sel.instanceId);
  return idx === -1 ? base : base + ' · ' + instanceLabel(it, idx);
}
export function pluginAvailable(sel: any, cat: any): boolean {
  if (sel.shape === 's' && !sel.plugin) { return true; }   // the fixed statistic preset: whichever plugin serves it
  return !!(cat && findItem(cat, sel.plugin, sel.category, sel.item));
}

// ---- dialog entries

// Natives ([{id, label}], today's order incl. EMPTY / Rotating when allowed) with one plugin
// entry per (plugin, category, item) that has a numeric, icon or timestamp property, each
// inserted after the last entry of its category word; categories without natives go after
// them, A-Z. Entries: {kind:'native', key, id, label} | {kind:'native', key:'g'+WORD, id (the first
// member), label: WORD, members:[{id, label}]} (natives sharing a category word, 2 or more: one entry,
// the variant picked in a Reading dropdown; sits where the first member was) | {kind:'plugin', key, label,
// plugin, pluginName, category, item, it}.
export function buildEntries(natives: any[], cat: any, top: boolean): any[] {
  const out: any[] = [];
  const kept: any[] = [];
  const count: any = {};
  for (let i = 0; i < natives.length; i++) {
    const n = natives[i];
    if (!top && (n.id === 0 || n.id === ROTATING)) { continue; }
    kept.push(n);
    if (n.id !== 0 && n.id !== ROTATING) { const w = n.label.split(' ')[0]; count[w] = (count[w] || 0) + 1; }
  }
  for (let i = 0; i < kept.length; i++) {
    const n = kept[i];
    const w = n.label.split(' ')[0];
    if (n.id === 0 || n.id === ROTATING || count[w] < 2) {
      out.push({ kind: 'native', key: 'n' + n.id, id: n.id, label: n.label });
      continue;
    }
    let g: any = null;
    for (let j = 0; j < out.length; j++) { if (out[j].key === 'g' + w) { g = out[j]; } }
    if (!g) { g = { kind: 'native', key: 'g' + w, id: n.id, label: w, members: [] }; out.push(g); }
    g.members.push({ id: n.id, label: n.label.substring(w.length + 1) });
  }
  const extra: any[] = [];
  const cs = (cat && Array.isArray(cat.c)) ? cat.c : [];
  for (let a = 0; a < cs.length; a++) {
    if (cs[a].c === 'preferences') { continue; }
    for (let b = 0; b < cs[a].p.length; b++) {
      const p = cs[a].p[b];
      for (let k = 0; k < p.i.length; k++) {
        if (itemProps(p.i[k]).length === 0) { continue; }
        const word = catWord(cs[a].c);
        const e: any = { kind: 'plugin', key: 'p|' + p.u + '|' + cs[a].c + '|' + p.i[k].i,
          label: word + ' ' + (p.n || 'plugin') + ': ' + humanize(p.i[k].i),
          plugin: p.u, pluginName: p.n || '', category: cs[a].c, item: p.i[k].i, it: p.i[k] };
        let at = -1;
        for (let j = 0; j < out.length; j++) { if (out[j].label.split(' ')[0] === word) { at = j; } }
        if (at === -1) { extra.push(e); } else { out.splice(at + 1, 0, e); }
      }
    }
  }
  // stable A-Z by category word for the categories without native entries
  const words: string[] = [];
  for (let i = 0; i < extra.length; i++) { const w = catWord(extra[i].category); if (words.indexOf(w) === -1) { words.push(w); } }
  words.sort();
  for (let w = 0; w < words.length; w++) {
    for (let i = 0; i < extra.length; i++) { if (catWord(extra[i].category) === words[w]) { out.push(extra[i]); } }
  }
  // the fixed statistic preset, always last (needs no plugin)
  out.push({ kind: 'preset', key: 'preset|stat', label: statLabel(PRESET_SEL) });
  return out;
}
// Entries whose label (a native group: label and member readings) contains every word of the query, case-insensitive.
export function filterEntries(entries: any[], query: string): any[] {
  const words = String(query).toLowerCase().split(/\s+/).filter(function(x) { return x !== ''; });
  if (words.length === 0) { return entries; }
  return entries.filter(function(e) {
    let l = e.label.toLowerCase();
    if (e.members) { for (let m = 0; m < e.members.length; m++) { l += ' ' + e.members[m].label.toLowerCase(); } }
    for (let i = 0; i < words.length; i++) { if (l.indexOf(words[i]) === -1) { return false; } }
    return true;
  });
}
// Is the dialog entry the row's current choice?
export function entryMatches(entry: any, row: any): boolean {
  if (entry.kind === 'native') { return entry.members ? memberOf(entry, row.id) !== -1 : row.id === entry.id; }
  if (entry.kind === 'preset') { return row.id === 'p' && row.sel.shape === 's' && !row.sel.plugin; }
  return row.id === 'p' && !(row.sel.shape === 's' && !row.sel.plugin) && row.sel.category === entry.category && row.sel.item === entry.item &&
    (!row.sel.plugin || row.sel.plugin === entry.plugin);
}
// Index of native id `id` among the entry's members, -1 when none.
function memberOf(entry: any, id: any): number {
  if (!entry.members) { return -1; }
  for (let i = 0; i < entry.members.length; i++) { if (entry.members[i].id === id) { return i; } }
  return -1;
}
function copyRow(row: any): any {
  const out: any = { id: row.id, ident: row.ident, font: row.font };
  if (row.id === 'p') { out.sel = JSON.parse(JSON.stringify(row.sel)); }
  if (row.alarm) { out.alarm = JSON.parse(JSON.stringify(row.alarm)); }
  if (row.header) { out.header = JSON.parse(JSON.stringify(row.header)); }
  if (row.gfx) { out.gfx = JSON.parse(JSON.stringify(row.gfx)); }
  if (typeof row.ih === 'number') { out.ih = row.ih; }
  if (row.reveal) { out.reveal = JSON.parse(JSON.stringify(row.reveal)); }
  if (typeof row.unitText === 'string') { out.unitText = row.unitText; }
  if (row.id === ROTATING) { out.group = GROUP_TYPES.indexOf(row.group) !== -1 ? row.group : 'rotate'; }   // the Group entry: the type to make
  return out;
}
// The row after picking an entry: a plugin entry starts By Position (1st instance) and first
// reading; font is kept, the identifier resets to the widget's default.
export function rowForEntry(entry: any, prev: any, cat: any): any {
  if (entry.kind === 'native') {
    const r: any = { id: entry.id, ident: 'icon', font: normFont(prev.font) };
    if (entry.id === ROTATING) { r.group = GROUP_TYPES.indexOf(prev.group) !== -1 ? prev.group : 'rotate'; }
    r.ident = defaultIdentOf(r);
    carryHeader(r, prev, cat);
    if (typeof prev.ih === 'number') { r.ih = prev.ih; }   // an icon keeps its Height when another icon is picked (dropped when it is no icon alone)
    return r;
  }
  if (entry.kind === 'preset') {
    const ps: any = JSON.parse(JSON.stringify(PRESET_SEL));
    const pr: any = { id: 'p', sel: ps, ident: 'icon', font: normFont(prev.font) };
    pr.ident = defaultIdentOf(pr);
    ps.label = selLabel(ps, cat);
    carryHeader(pr, prev, cat);
    if (typeof prev.ih === 'number') { pr.ih = prev.ih; }
    return pr;
  }
  const all = itemProps(entry.it);
  const usable = all.filter(function(p: any) { return p.shape !== 's' || !noTimeAxis(entry.it, p.property); });
  const props = usable.length ? usable : all;   // only dead series: keep the entry, the settings page says why
  // a numeric reading first, else a plain one (text, timestamp, icon); a series only when it is all there is
  let first: any = props.length ? props[0] : null;
  for (let i = 0; i < props.length; i++) { if (props[i].shape !== 's') { first = props[i]; break; } }
  for (let i = 0; i < props.length; i++) { if (props[i].shape === 'n') { first = props[i]; break; } }
  const sel: any = { plugin: entry.plugin, category: entry.category, item: entry.item,
    property: first ? first.property : '', shape: first ? first.shape : 'n' };
  if (sel.shape === 's') { sel.stat = defaultStat(entry.it, sel.property); }
  if (entry.it.m && entry.it.n && entry.it.n.length) { sel.instanceIdx = 0; }   // By Position, 1st (no instanceId)
  const r: any = { id: 'p', sel: sel, ident: 'icon', font: normFont(prev.font) };
  r.ident = defaultIdentOf(r);
  sel.label = selLabel(sel, cat);
  carryHeader(r, prev, cat);
  if (typeof prev.ih === 'number') { r.ih = prev.ih; }
  return r;
}

// ---- detail rows (the settings page). Each: {key, label, group, kind?: 'chips' | 'dropdown' | 'text' | 'link', multi?, chips: [{value, label, on, off?}]}
// (a dropdown row has the same list under `options`, `chips` empty; `multi` = the chips toggle several on). `group` is one of
// GROUP_ORDER; the dialog sorts the rows by it and, inside a group, by ROW_RANK, and prints GROUP_LABEL as a small heading
// before the first row of each group present:
//   what (Instance, Reading, Show as, the statistic / time / icon-stack details), time and value (a line graph's two axes: the
//   window, the range, the tick sides and steps), look (Font, Beside value, Icon, Decimals),
//   header (Header, its text and font), alarm (When, Alert, Clear after, Second alert, Placement; only an alarmable reading
//   on a plain row), other (Refresh, Drop leading digits, Header shape).

export const GROUP_ORDER: string[] = ['what', 'time', 'value', 'look', 'header', 'alarm', 'group', 'other'];
export const GROUP_LABEL: any = { what: 'What', time: 'Time axis', value: 'Value axis', look: 'Look', header: 'Header', alarm: 'Alarm', group: 'Group', other: 'Other' };
export const ROW_RANK: string[] = ['wmode', 'which', 'reading', 'notime', 'nreading', 'gtype', 'shape', 'grange', 'fn', 'window', 'start', 'wspan', 'gtsides', 'gtickt', 'gpmax', 'gpmin', 'gvsides', 'gtickv', 'week', 'far', 'dfmt', 'stackby', 'stackmax', 'stackdir',
  'font', 'ih', 'gorient', 'gstyle', 'glen', 'gthick', 'gpwidth', 'ident', 'utext', 'rvunit', 'icon', 'dp', 'header', 'htext', 'hfont', 'rvhead', 'aop', 'afn', 'abool', 'aval', 'asig', 'aclear', 'asig2', 'aclear2', 'asig2add', 'arep',
  'gwith', 'refresh', 'trim', 'hshape'];
// The rows ordered by group, then by ROW_RANK (a key not in the list keeps its place after the ranked ones).
export function sortByGroup(rows: any[]): any[] {
  const out: any[] = [];
  for (let g = 0; g < GROUP_ORDER.length; g++) {
    const mine: any[] = [];
    for (let i = 0; i < rows.length; i++) { if (rows[i].group === GROUP_ORDER[g]) { mine.push(rows[i]); } }
    for (let k = 0; k < ROW_RANK.length; k++) {
      for (let i = 0; i < mine.length; i++) { if (mine[i].key === ROW_RANK[k]) { out.push(mine[i]); } }
    }
    for (let i = 0; i < mine.length; i++) { if (ROW_RANK.indexOf(mine[i].key) === -1) { out.push(mine[i]); } }
  }
  return out;
}
// A row of choices: chips, or (dropdown) a compact one-line field that opens a list.
function chipRow(key: string, label: string, group: string, chips: any[]): any {
  return { key: key, label: label, group: group, kind: 'chips', chips: chips };
}
function dropdownRow(key: string, label: string, group: string, options: any[]): any {
  return { key: key, label: label, group: group, kind: 'dropdown', options: options, chips: [] };
}

function chip(value: string, label: string, on: boolean, off?: boolean): any {
  return { value: value, label: label, on: on, off: !!off };
}
// Decimals / Drop leading digits chips of a numeric or series reading (the per-widget number format).
function fmtRows(sel: any, bar?: boolean): any[] {
  const out: any[] = [];
  if (bar) { return out; }   // a bar shows no digits
  const shape = normShape(sel.shape);
  if ((shape !== 'n' && shape !== 's') || sel.property === COUNT_PROPERTY) { return out; }
  const f = sel.fmt || {};
  const dc: any[] = [chip('auto', 'auto', f.dp === undefined)];
  for (let d = 0; d <= 4; d++) { dc.push(chip(String(d), String(d), f.dp === d)); }
  out.push(chipRow('dp', 'Decimals', 'look', dc));
  const tc: any[] = [];
  for (let d = 0; d <= 3; d++) { tc.push(chip(String(d), String(d), (f.trim || 0) === d)); }
  const tr = chipRow('trim', 'Drop leading digits', 'other', tc);
  out.push(tr);
  return out;
}
// The Refresh row of a plugin reading: the plugin's own interval (the default) or a custom number of minutes.
function refreshRow(sel: any, it: any): any {
  const custom = sel.refresh !== undefined;
  const r: any = chipRow('refresh', 'Refresh', 'other', [
    chip('plugin', 'Default (' + itemRefreshMin(it) + ' min)', !custom), chip('custom', 'Custom', custom)]);
  if (custom) { r.number = true; r.unit = 'min'; r.min = 1; r.max = REFRESH_MAX; r.text = String(sel.refresh); r.hint = 'Under 5 min uses more battery.'; }
  return r;
}
// The longest value text a Reading option shows before the ellipsis.
export const READING_VALUE_MAX = 20;
export function clipReadingValue(t: any): string {
  const v = (typeof t === 'string') ? t : '';
  return v.length > READING_VALUE_MAX ? v.substring(0, READING_VALUE_MAX - 1) + '…' : v;
}
// A Reading option's label: "<name>: <current value>" (the value as the watch shows it, with its unit; `values` =
// {property: text} of the shown instance, absent / without the property = just the name); an icon reading is
// "<name>: Icon", an image "<name>: Image", a series "<name>: Series".
export function readingLabel(p: any, values: any): string {
  if (stackBase(p.property) !== '') { return capital(humanize(stackBase(p.property))) + ': Stack'; }
  const name = propName(p.property);
  if (p.shape === 'i') { return name + ': Icon'; }
  if (p.shape === 'm') { return name + ': Image'; }
  if (p.shape === 's') { return name + ': Series'; }
  const v = (values && typeof values === 'object') ? clipReadingValue(values[p.property]) : '';
  return v === '' ? name : name + ': ' + v;
}
// The Time span (and, with recorded past points, Starts) rows of a series window `win` ({hours, back?}: a statistic's or a graph's): a slider
// (one position per series step) and a text field in the series' unit (days for a daily series, else hours, with decimals for a sub-hour
// series); typing rounds to the closest step. Hours stay the stored form.
function windowRows(it: any, property: string, win: any): any[] {
  const out: any[] = [];
  const unit = windowUnit(it, property);
  const steps = windowSteps(it, property);
  const past = seriesPast(it, property);
  out.push({ key: 'window', label: 'Time span', group: 'what', kind: 'chips', number: true, norange: true,
    unit: unit, min: windowHoursOf(it, property, 1) / (unit === 'd' ? 24 : 1), max: windowMax(it, property),
    text: windowFieldText(it, property, win.hours), chips: [],
    slider: { min: 1, max: steps, value: windowPosition(it, property, win.hours) } });
  if (past > 0) {   // Start: how far back the window begins (-past..0 steps; 0 = now); hidden without a recorded past
    const bs = statBackSteps(it, property, win, true);
    out.push({ key: 'start', label: 'Starts', group: 'what', kind: 'chips', number: true, norange: true, unit: unit,
      min: offsetText(it, property, -past), max: 'now', text: offsetText(it, property, -bs),
      chips: [], slider: { min: -past, max: 0, value: -bs } });
  }
  out.push({ key: 'wspan', label: '', group: 'what', kind: 'caption', text: spanCaption(it, property, win), chips: [] });   // one caption: the resulting window
  return out;
}
export function pluginDetailRows(row: any, cat: any, values?: any, barOk?: boolean, order?: string[]): any[] {
  let out: any[] = [];
  if (!row || row.id !== 'p') { return out; }
  const sel = row.sel;
  if (sel.shape === 's' && !sel.plugin) {   // the preset: the refresh and the number format
    return [refreshRow(sel, findItem(cat, '', sel.category, sel.item))].concat(fmtRows(sel, !!row.gfx));
  }
  const it = findItem(cat, sel.plugin, sel.category, sel.item);
  if (!it) { return out; }
  const isStack = stackBase(sel.property) !== '';
  const isCount = sel.property === COUNT_PROPERTY || isStack;
  if (it.m && it.n && it.n.length && !isCount) {   // Count and Stack do not depend on one instance: no Which row
    const chips: any[] = [];
    const pos = byPosition(sel);
    out.push(chipRow('wmode', 'Instance by', 'what', [chip('name', 'Name', !pos), chip('pos', 'Position', pos)]));
    if (pos) {   // the 1st, 2nd, 3rd ... the plugin lists now (it follows the list as the instances come and go)
      const cnt = Math.max(it.n.length, 5);
      for (let i = 0; i < cnt; i++) { chips.push(chip('#' + i, positionLabel(it, i, order), i === sel.instanceIdx)); }
    } else {
      const cur = instanceIndex(it, sel.instanceId);
      for (let i = 0; i < it.n.length; i++) { chips.push(chip(it.n[i].i, instanceLabel(it, i), i === (cur === -1 ? 0 : cur))); }
    }
    out.push(chipRow('which', 'Instance', 'what', chips));
  }
  const cur0 = normShape(sel.shape);
  const props = readingProps(it).filter(function(p: any) {   // a series without a time axis is not offered (but stays the reading of a row that has it)
    return p.shape !== 's' || !noTimeAxis(it, p.property) || (p.property === sel.property && (cur0 === 's' || cur0 === 'g'));
  });
  const rc: any[] = [];
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    const cur = normShape(sel.shape);
    rc.push(chip(p.property + '|' + p.shape, readingLabel(p, values),
      p.property === sel.property && (p.shape === cur || (p.shapes && isValueShape(cur)) || (p.shape === 's' && cur === 'g'))));
  }
  out.push(dropdownRow('reading', 'Reading', 'what', rc));
  if (isStack) {   // the stack's own options: what makes an icon unique, how many, which way
    const st = cleanStack(sel.stack);
    const by: any[] = [chip('', 'Icon', st.by === undefined)];
    const bys = stackByProps(it);
    for (let i = 0; i < bys.length; i++) { by.push(chip(bys[i], propName(bys[i]), st.by === bys[i])); }
    out.push(dropdownRow('stackby', 'Unique by', 'what', by));
    const mx: any[] = [];
    for (let n = 1; n <= STACK_MAX_LIMIT; n++) { mx.push(chip(String(n), String(n), (st.max || STACK_MAX_DEFAULT) === n)); }
    out.push(chipRow('stackmax', 'Max icons', 'what', mx));
    out.push(chipRow('stackdir', 'Direction', 'what', [chip('r', 'Row', st.dir !== 'c'), chip('c', 'Column', st.dir === 'c')]));
  }
  // Show as: the value forms the chosen property offers (2 or more) and, where the widget has an icon, Icon only
  const sa = showAsRow(row, props, barOk);
  if (sa) { out.push(sa); }
  if (normShape(sel.shape) === 't') {
    const wopts: any[] = [], fopts: any[] = [];
    for (let i = 0; i < WEEK_FORMATS.length; i++) { wopts.push(chip(WEEK_FORMATS[i][0], WEEK_FORMATS[i][1], (sel.week || 'wd') === WEEK_FORMATS[i][0])); }
    for (let i = 0; i < FAR_FORMATS.length; i++) { fopts.push(chip(FAR_FORMATS[i][0], FAR_FORMATS[i][1], (sel.far || 'same') === FAR_FORMATS[i][0])); }
    out.push(dropdownRow('week', 'This week', 'what', wopts));
    out.push(dropdownRow('far', 'Later', 'what', fopts));
  }
  // The date format: for the dates of the tiers that show one ('dt' / 'd'), and of an all-day event (an item that has them).
  if (normShape(sel.shape) === 't' && (sel.week === 'dt' || sel.week === 'd' || sel.far === 'dt' || sel.far === 'd' || hasAllDay(it))) {
    const dopts: any[] = [];
    for (let i = 0; i < DATE_FORMATS.length; i++) { dopts.push(chip(String(DATE_FORMATS[i][0]), DATE_FORMATS[i][1], (sel.dfmt || DATE_FORMAT_DEFAULT) === DATE_FORMATS[i][0])); }
    out.push(dropdownRow('dfmt', 'Date format', 'what', dopts));
  }
  if (normShape(sel.shape) === 's' && sel.stat) {
    const fc: any[] = [];
    for (let i = 0; i < STAT_FNS.length; i++) { fc.push(chip(STAT_FNS[i], STAT_FN_LABEL[STAT_FNS[i]], sel.stat.fn === STAT_FNS[i])); }
    out.push(chipRow('fn', 'Function', 'what', fc));
    const unit = windowUnit(it, sel.property);
    const steps = windowSteps(it, sel.property);
    const past = seriesPast(it, sel.property);
    if (sel.stat.fn === 'nth') {
      // Value at: ONE signed Point slider, from the oldest recorded past point to the last future one (0 = now)
      const off = Math.max(-past, Math.min(steps - 1, nthOffsetSteps(it, sel.property, sel.stat)));
      out.push({ key: 'window', label: 'Point', group: 'what', kind: 'chips', number: true, unit: unit,
        min: offsetText(it, sel.property, -past), max: offsetText(it, sel.property, steps - 1, true),
        text: offsetText(it, sel.property, off), caption: offsetCaption(it, sel.property, off), chips: [],
        slider: { min: -past, max: steps - 1, value: off } });
    } else {
      out = out.concat(windowRows(it, sel.property, sel.stat));
    }
  } else if (normShape(sel.shape) === 'g' && sel.graph) {
    out = out.concat(windowRows(it, sel.property, sel.graph));   // the graph's window and start: the statistic's
  }
  const icons: any[] = [];
  for (let i = 0; i < props.length; i++) { if (props[i].shape === 'i' && !props[i].stack) { icons.push(props[i]); } }
  if (!isBitmapShape(sel.shape) && normShape(sel.shape) !== 'g' && icons.length && !isCount) {   // (a graph has no icon property)
    const ic: any[] = [chip('', 'None', !sel.iconProperty)];
    for (let i = 0; i < icons.length; i++) {
      ic.push(chip(icons[i].property, capital(humanize(icons[i].property)), sel.iconProperty === icons[i].property));
    }
    out.push(chipRow('icon', 'Icon', 'look', ic));
  }
  out.push(refreshRow(sel, it));
  return out.concat(fmtRows(sel, !!row.gfx));
}
// Is "Icon only" one of the row's forms (an icon beside the value exists and the modes keep the icon alone)?
function iconOnlyOffered(row: any): boolean {
  return identModesOf(row).indexOf('iconly') !== -1;
}
// The Show as row (key 'shape'): the value forms of the reading (numeric / short text / long text / On-Off / time; a property with
// one form shows no choice) and, when the widget has an icon, "Icon only" (a native: Value / Icon only). Hidden when it offers
// only one chip. Choosing a form keeps the stored sel.shape; Icon only is the ident mode 'iconly'.
function showAsRow(row: any, props: any[], barOk?: boolean): any {
  const sel = row.sel;
  const io = iconOnlyOffered(row);
  const bo = !!barOk && (gfxCapable(row) || graphCapable(row));   // Bar is offered (a numeric reading or a series outside a Side by side group)
  const go = !!barOk && graphCapable(row);   // Graph is offered: a plugin series reading outside a Side by side group
  const graph = go && normShape(sel.shape) === 'g';
  const bar = bo && !!row.gfx && row.gfx.kind === 'bar';
  const iconlyOn = io && !bar && !graph && resolveIdentOf(row, row.ident) === 'iconly';
  const cur = row.id === 'p' ? normShape(sel.shape) : '';
  const chips: any[] = [];
  if (row.id === 'p' && isValueShape(cur)) {
    for (let i = 0; i < props.length; i++) {
      if (props[i].property !== sel.property || !props[i].shapes || props[i].shapes.length < 2) { continue; }
      for (let k = 0; k < SHAPE_CHIP_ORDER.length; k++) {
        if (props[i].shapes.indexOf(SHAPE_CHIP_ORDER[k]) !== -1) { chips.push(chip(SHAPE_CHIP_ORDER[k], SHAPE_LABEL[SHAPE_CHIP_ORDER[k]], cur === SHAPE_CHIP_ORDER[k] && !iconlyOn && !bar)); }
      }
    }
  }
  if (io || bo || go) {
    if (chips.length === 0) { chips.push(chip('v', go ? 'Statistic' : (bo ? 'Number' : 'Value'), !iconlyOn && !bar && !graph)); }
    if (io) { chips.push(chip('iconly', IDENT_WORD.iconly, iconlyOn)); }
    if (bo) { chips.push(chip('bar', 'Bar', bar)); }
    if (go) { chips.push(chip('graph', 'Graph', graph)); }
  }
  return chips.length >= 2 ? chipRow('shape', 'Show as', 'what', chips) : null;
}
// ---- the bar's own rows (Show as Bar): Range (What), Orientation, Style, Thickness (Look)
// The row's reading can be drawn as a bar: an alarmable numeric reading (a native with an alarm value but Bluetooth, a plugin
// number or statistic; not a fused two-reading row).
export function gfxCapable(row: any): boolean {
  if (!row || row.id === 0 || row.id === ROTATING) { return false; }
  if (row.id === 'p') { return !!row.sel && alarmKind(row) === 'n' && !row.sel.property2 && !row.sel.more && normShape(row.sel.shape) !== 'g'; }
  return row.id !== 38 && ALARM_NATIVE_IDS.indexOf(row.id) !== -1;
}
// The row is a plugin series read as a line graph (sel.shape 'g'); its row `gfx` is {kind: 'graph', w?}.
export function isGraphRow(row: any): boolean {
  return !!row && row.id === 'p' && !!row.sel && normShape(row.sel.shape) === 'g';
}
// The row's reading is a plugin series (a statistic or already its graph) that can be drawn as a line graph: not a fused two-reading row.
export function graphCapable(row: any): boolean {
  if (!row || row.id !== 'p' || !row.sel || !row.sel.plugin) { return false; }
  const sh = normShape(row.sel.shape);
  return (sh === 's' || sh === 'g') && !row.sel.property2 && !row.sel.more && stackBase(row.sel.property) === '';
}
// The graph's own rows (Show as Graph). TIME AXIS (after Time span and Starts, which detailRows moves there): Ticks (the Bottom and
// Top sides) and Tick step; VALUE AXIS: Max and Min (each the lowest and highest value that end may take, blank = follows the
// window, the same number twice = fixed), Ticks (Left, Right) and Tick step; LOOK:
// Width (Auto = the column's default: 72 px in the centre column, 30 at the edges). A Tick step row is there only while a side of
// its axis is on (the stored step is kept). `unit` = the reading's unit shown after the value step ('' = not known).
export function graphRows(row: any, centre: boolean, unit?: string): any[] {
  const sel = row.sel, g = (row.gfx && row.gfx.kind === 'graph') ? row.gfx : {}, gr = cleanGraph(sel.graph, true);
  const w = typeof g.w === 'number' ? g.w : 0;
  const sides = graphSides(g);
  const side = function(c: string, label: string) { return chip(c, label, sides.indexOf(c) !== -1); };
  const tickSides = function(key: string, group: string, chips: any[]): any { const rr = chipRow(key, 'Ticks', group, chips); rr.multi = true; return rr; };
  const endRow = function(end: string, label: string): any {
    const field = function(bound: string, word: string): any {
      return { id: end + bound, label: word, aria: label + ', ' + word, text: graphEndText(gr, end + bound), placeholder: 'Auto' };
    };
    return { key: 'gp' + end, label: label, group: 'value', kind: 'chips', chips: [], unit: '', fields: [field('Lo', 'at least'), field('Hi', 'at most')] };
  };
  const minRow = endRow('min', 'Min');
  minRow.hint = 'Blank = follows the data. Same number twice = fixed.';
  const width: any = chipRow('gpwidth', 'Width', 'look', [chip('auto', 'Auto', w === 0)]);
  width.number = true; width.unit = 'px'; width.min = GFX_GRAPH_W_MIN; width.max = GFX_GRAPH_W_MAX; width.text = w ? String(w) : '';
  width.placeholder = String(centre ? GFX_GRAPH_W_CENTRE : GFX_GRAPH_W_EDGE);
  const out: any[] = [tickSides('gtsides', 'time', [side('b', 'Bottom'), side('t', 'Top')])];
  if (sides.indexOf('b') !== -1 || sides.indexOf('t') !== -1) {
    out.push({ key: 'gtickt', label: 'Tick step', group: 'time', kind: 'chips', unit: '', hint: 'Step, e.g. 30 min, 2 h or 1 d',
      fields: [{ id: 'step', label: '', aria: 'Time tick step', inputmode: 'text', text: gr.tickT > 0 ? tickTimeText(gr.tickT) : '',
        placeholder: tickTimeText(graphTickDefault(gr.hours)) + ' (default)' }],
      chips: [chip('auto', 'Default', gr.tickT === undefined)] });
  }
  out.push(endRow('max', 'Max'), minRow, tickSides('gvsides', 'value', [side('l', 'Left'), side('r', 'Right')]));
  // also with the value ticks off: the step is the narrowest automatic scale
  out.push({ key: 'gtickv', label: 'Tick step', group: 'value', kind: 'chips', unit: unit || '', hint: 'The scale is never narrower than one step, unless you limit it.',
      fields: [{ id: 'step', label: '', aria: 'Value tick step', text: gr.tickV > 0 ? gfxNumText(gr.tickV) : '',
        placeholder: GRAPH_TICK_V_DEFAULT + ' (default)' }],
      chips: [chip('auto', 'Default', gr.tickV === undefined)] });
  out.push(width);
  return out;
}
// What a Max / Min field (`f` = 'minLo' .. 'maxHi') shows: its bound, or the end's fixed value (in both of its fields).
function graphEndText(graph: any, f: string): string {
  const v = graph[f.substring(0, 3)] !== undefined ? graph[f.substring(0, 3)] : graph[f];
  return v !== undefined ? gfxNumText(v) : '';
}
// The unit of a graph row's reading as the dialog knows it: the last value the phone baked into the catalogue (cat.lv), else what
// follows the number in the live reading's text; '' = not known.
export function graphUnit(row: any, cat: any, def: number, values: any): string {
  if (!isGraphRow(row)) { return ''; }
  const psel = placedSel(row, def);
  const lv = psel && cat && cat.lv ? cat.lv : null;
  const usable = function(rec: any): boolean { return !!rec && typeof rec.unit === 'string' && rec.unit !== ''; };
  let found: any = lv ? lv[selKey(psel)] : null;
  if (lv && !usable(found)) {   // the window or range was just changed (another key): the unit of a graph of the same reading
    const head = selKey(psel).split('|').slice(0, 5).join('|') + '|';
    const keys = Object.keys(lv);
    for (let i = 0; i < keys.length; i++) { if (keys[i].indexOf(head) === 0 && keys[i].split('|')[6] === 'g' && usable(lv[keys[i]])) { found = lv[keys[i]]; break; } }
  }
  if (usable(found)) { return found.unit.split('\x1e').join(' '); }
  const text = values && typeof values[row.sel.property] === 'string' ? values[row.sel.property] : '';
  const m = /^\s*-?[0-9]+(?:[.,][0-9]+)?\s*([^0-9\s].{0,10})$/.exec(text);
  return m ? m[1] : '';
}
// How the unit of a bar's range reads: the widget's displayed unit ('' for a plugin reading: its own unit).
function gfxUnitText(row: any): string { return alarmUnit(row); }
function gfxNumText(v: number): string { return String(Math.round(v * 1000) / 1000); }
// A number row with a slider and its field (the pattern of Time span): `key`, the value, its range. No unit: just the numbers.
function sliderRow(key: string, label: string, group: string, min: number, max: number, value: number): any {
  return { key: key, label: label, group: group, kind: 'chips', number: true, norange: true, unit: '', min: min, max: max,
    text: String(value), chips: [], slider: { min: min, max: max, value: value } };
}
export function gfxRows(row: any, centre?: boolean): any[] {
  const g = row && row.gfx;
  if (!g || g.kind !== 'bar') { return []; }
  const c = centre !== false;
  const def = gfxDefaultRange(row.id === 'p' ? 'p' : row.id);
  const range: any = { key: 'grange', label: 'Range', group: 'what', kind: 'chips', chips: [], unit: gfxUnitText(row),
    fields: [
      { id: 'min', label: 'Min', text: g.min !== undefined ? gfxNumText(g.min) : '', placeholder: gfxNumText(def[0]) + ' (default)' },
      { id: 'max', label: 'Max', text: g.max !== undefined ? gfxNumText(g.max) : '', placeholder: gfxNumText(def[1]) + ' (default)' }] };
  const len = barLen(g, c);
  return [range,
    chipRow('gorient', 'Orientation', 'look', [chip('v', 'Vertical', !g.horiz), chip('h', 'Horizontal', !!g.horiz)]),
    chipRow('gstyle', 'Style', 'look', [chip('plain', 'Plain', !g.battery), chip('battery', 'Battery', !!g.battery)]),
    sliderRow('glen', 'Length', 'look', GFX_BAR_LEN_MIN, barRoom(c), len),
    sliderRow('gthick', 'Thickness', 'look', GFX_BAR_THICK_MIN, Math.max(GFX_BAR_THICK_MIN, Math.min(GFX_BAR_THICK_MAX, len)), barThick(g, c))];
}
// The Reading dropdown of a native row whose id belongs to a group entry: one option per member.
export function nativeReadingRow(row: any, entries: any): any {
  if (!row || row.id === 'p' || !Array.isArray(entries)) { return null; }
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].kind === 'native' && memberOf(entries[i], row.id) !== -1) {
      const opts: any[] = [];
      for (let m = 0; m < entries[i].members.length; m++) {
        opts.push(chip(String(entries[i].members[m].id), entries[i].members[m].label, entries[i].members[m].id === row.id));
      }
      return dropdownRow('nreading', 'Reading', 'what', opts);
    }
  }
  return null;
}
// Does the row's font only set a SIZE: a line graph? Its Font row is then a Size row (the digit heights) and its default (31) is FONT_SIZE_DEFAULT, not the
// column's (watch: wl_effective_font / Widgets_sizeOnly). A bar (Length, Thickness) and an icon alone (Height) have no font row: their size is their own.
export function sizeOnlyRow(row: any): boolean {
  return !!row && typeof row === 'object' && !!row.gfx && row.gfx.kind === 'graph';
}
// The font the Size row stores for each distinct digit height (FONT_DIGIT_H), ascending: the first font of that height.
export function sizeChoices(): number[] {
  const out: number[] = [];
  const seen: any = {};
  for (let i = 0; i < FONT_DIGIT_H.length; i++) {
    const h = FONT_DIGIT_H[i];
    if (!seen[h]) { seen[h] = true; out.push(i); }
  }
  out.sort(function (a: number, b: number): number { return FONT_DIGIT_H[a] - FONT_DIGIT_H[b]; });
  return out;
}
// The Size row's letter symbols, by digit height (px): the T-shirt size of the font that has that height, as the fonts are named
// (3XS Gothic 9, XS Gothic 11, S Gothic 14, M Gothic 18, L Droid serif 20, XL Bitham 21, 2XL Leco 36 25, 3XL Leco 29, 5XL Leco 42);
// a height no font name covers takes the next smaller size with a "+" (S Roboto 15 = S+, XL Leco 22 = XL+, 2XL Leco 38 27 = 2XL+),
// and 30 (2XL Bitham, taller than 3XL Leco) is 4XL.
export const SIZE_SYMBOLS: any = { 9: '3XS', 11: 'XS', 14: 'S', 15: 'S+', 18: 'M', 20: 'L', 21: 'XL', 22: 'XL+', 25: '2XL', 27: '2XL+', 29: '3XL', 30: '4XL', 42: '5XL' };
// The Size label of a font (a size-only row): the symbol and the digit height, "2XL 25"; no unit.
export function sizeLabel(f: number): string {
  const h = (f >= 0 && f < FONT_DIGIT_H.length) ? FONT_DIGIT_H[f] : 0;
  return (SIZE_SYMBOLS[h] || '') + ' ' + h;
}
export function fontRow(row: any, defaultFont: number): any {
  if (!hasFontRow(row)) { return null; }
  if (gfxBarIdent(row) !== '' || iconHeightRow(row)) { return null; }   // a bar has its own Length and Thickness, an icon alone its Height: no font
  // No separate "default" item: the real font that is this column's default carries " (default)" and stands for font 31 (the row keeps
  // following the column default); a stored explicit font equal to it shows as the same item (the stored number is kept until the user picks).
  if (sizeOnlyRow(row)) {   // a Size row: the digit heights as letter symbol + number; the default is FONT_SIZE_DEFAULT's height whatever the column
    const chips: any[] = [];
    const cur = row.font === FONT_DEFAULT ? FONT_SIZE_DEFAULT : row.font;
    const ch = sizeChoices();
    for (let k = 0; k < ch.length; k++) {
      const h = FONT_DIGIT_H[ch[k]];
      if (h === FONT_DIGIT_H[FONT_SIZE_DEFAULT]) { chips.push(chip(String(FONT_DEFAULT), sizeLabel(ch[k]) + ' (default)', FONT_DIGIT_H[cur] === h)); }
      else { chips.push(chip(String(ch[k]), sizeLabel(ch[k]), FONT_DIGIT_H[cur] === h)); }
    }
    return dropdownRow('font', 'Size', 'look', chips);
  }
  const def = (!isNaN(defaultFont) && defaultFont >= 0 && defaultFont < FONT_OPTIONS.length) ? defaultFont : 5;
  const chips: any[] = [];
  for (let k = 0; k < FONT_PICKER_ORDER.length; k++) {
    const i = FONT_PICKER_ORDER[k];
    if (i === def) { chips.push(chip(String(FONT_DEFAULT), FONT_OPTIONS[i] + ' (default)', row.font === FONT_DEFAULT || row.font === i)); }
    else { chips.push(chip(String(i), FONT_OPTIONS[i], row.font === i)); }
  }
  return dropdownRow('font', 'Font', 'look', chips);
}
// The Beside value row (key 'ident'): what stands with the value, Icon / Unit / Custom text / Nothing (only the choices the widget
// offers; Icon only is a choice of the Show as row and hides this one). Custom text is the unit position drawn with the user's own
// text (stored as ident 'unit' + `unitText`; the text field is the row under it). Hidden when there is just one choice.
export function identRow(row: any): any {
  const all = identModesOf(row);
  const bar = !!row.gfx && (gfxCapable(row) || isGraphRow(row));
  const barOnly = !!row.gfx && row.gfx.kind !== 'graph' && gfxCapable(row);   // a bar has no unit, a line graph shows one
  const modes: string[] = [];
  for (let i = 0; i < all.length; i++) { if (all[i] !== 'iconly' && !(barOnly && all[i] === 'unit')) { modes.push(all[i]); } }
  if (modes.length < 2) { return null; }
  let cur = resolveIdentOf(row, row.ident);
  if (cur === 'iconly' && !bar) { return null; }
  if (bar && (cur === 'iconly' || (barOnly && cur === 'unit'))) { cur = 'none'; }
  const chips: any[] = [];
  const custom = cur === 'unit' && typeof row.unitText === 'string';
  for (let i = 0; i < modes.length; i++) {
    chips.push(chip(modes[i], IDENT_WORD[modes[i]], modes[i] === cur && !(modes[i] === 'unit' && custom)));
    if (modes[i] === 'unit' && unitAllowed(row)) { chips.push(chip(IDENT_CUSTOM, 'Custom text', custom)); }
  }
  return chipRow('ident', 'Beside value', 'look', chips);
}
// The identifier a row shows beside its bar: 'icon' / 'none' ('' = the row shows no bar). Unit and Icon only fall back to nothing.
export function gfxBarIdent(row: any): string {
  if (!row || !row.gfx || row.gfx.kind !== 'bar' || !gfxCapable(row)) { return ''; }
  const m = resolveIdentOf(row, row.ident);
  return m === 'iconly' ? '' : (m === 'icon' ? 'icon' : 'none');
}
// The identifier a row shows beside its line graph: 'unit' or 'none' ('' = the row shows no graph). A graph has no icon property.
export function gfxGraphIdent(row: any): string {
  if (!row || !row.gfx || row.gfx.kind !== 'graph' || !isGraphRow(row)) { return ''; }
  return resolveIdentOf(row, row.ident) === 'unit' ? 'unit' : 'none';
}
// Does the row take a WidgetGfx record: a bar, a line graph or an icon alone of another Height than 25 (they share the watch's 16 records)?
function gfxShown(row: any): boolean {
  return gfxBarIdent(row) !== '' || (!!row && !!row.gfx && row.gfx.kind === 'graph' && isGraphRow(row)) || cleanIh(row) !== undefined;
}
// How many bars, graphs and icon Heights a list of slots has (a row with one, one in any member of a group; a Side by side member shows its number
// but keeps an icon's Height): the watch holds 16.
export function countBars(slots: any[]): number {
  let n = 0;
  for (let i = 0; i < slots.length; i++) {
    const sl = slots[i];
    if (!sl) { continue; }
    if (Array.isArray(sl.members)) {
      for (let m = 0; m < sl.members.length; m++) {
        if (sl.group === 'hstack' ? cleanIh(sl.members[m]) !== undefined : gfxShown(sl.members[m])) { n++; }
      }
    } else if (gfxShown(sl)) { n++; }
  }
  return n;
}
// ---- headers (one optional line of text above a plain row's value; sent as WidgetHeaders, widget_list_payload.ts)

// The parts of a header, in the order they are composed (header_text.ts): the category word, the widget name,
// the instance ("Which") and the reading. Which and Reading exist for plugin rows only.
export const HEADER_PARTS: string[] = ['cat', 'name', 'which', 'reading'];
export const HEADER_LABEL: any = { cat: 'Category', name: 'Name', which: 'Instance', reading: 'Reading' };
// ---- the custom header text (kind {text, font}): clean-up, byte count, glyph warning
export const HEADER_TEXT_MAX_BYTES = 16;   // = HEADER_MAX_BYTES (header_text.ts): what the watch accepts
function textCpBytes(cp: number): number { return cp < 0x80 ? 1 : (cp < 0x800 ? 2 : (cp < 0x10000 ? 3 : 4)); }
// The code points of a string; a surrogate pair is one.
function textCodePoints(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xD800 && c < 0xDC00 && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xDC00 && d < 0xE000) { out.push(0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00)); i++; continue; }
    }
    out.push(c);
  }
  return out;
}
// Not shown: control characters, invisible format marks (zero-width, bidi, variation selectors, BOM), lone surrogates and
// anything beyond the BMP (emoji).
function textDropped(cp: number): boolean {
  return cp < 0x20 || (cp >= 0x7F && cp < 0xA0) || cp >= 0x10000 || (cp >= 0xD800 && cp < 0xE000) || (cp >= 0x200B && cp <= 0x200F) ||
    (cp >= 0x2028 && cp <= 0x202E) || (cp >= 0x2060 && cp <= 0x206F) || (cp >= 0xFE00 && cp <= 0xFE0F) || cp === 0xFEFF || cp === 0xAD;
}
// The text of a custom header as it is shown: newlines / tabs are spaces, control characters and emoji (anything outside the
// BMP) are dropped, NFC-normalised when the runtime can, trimmed (unless `keepEnds`, while typing) and cut at whole characters
// to at most 16 UTF-8 bytes (a trailing space left by the cut goes too). Shown exactly as typed otherwise (no case change).
export function cleanHeaderText(raw: any, keepEnds?: boolean): string { return cleanLabelText(raw, keepEnds, HEADER_TEXT_MAX_BYTES); }
// The same clean-up for a text of at most `max` UTF-8 bytes (a custom header: 16; a custom unit: 11).
function cleanLabelText(raw: any, keepEnds: boolean | undefined, max: number): string {
  let s = typeof raw === 'string' ? raw : (typeof raw === 'number' ? String(raw) : '');
  s = s.replace(/[\r\n\t\v\f\u2028\u2029]+/g, ' ');
  if (typeof (s as any).normalize === 'function') { try { s = (s as any).normalize('NFC'); } catch (e) { /* keep as is */ } }
  const cps = textCodePoints(s);
  let out = '', bytes = 0;
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i];
    if (textDropped(cp)) { continue; }
    if (!keepEnds && out === '' && cp === 0x20) { continue; }
    if (bytes + textCpBytes(cp) > max) { break; }
    bytes += textCpBytes(cp);
    out += String.fromCharCode(cp);
  }
  return keepEnds ? out : out.replace(/\s+$/, '');
}
// ---- the custom unit text (a unit shown beside the value instead of the widget's own; a Side by side group's one unit at the end)
export const UNIT_TEXT_MAX_BYTES = 11;   // = UNIT_MAX_TEXT (src/c/unit_list.h) = MAX_UNIT_BYTES (plugins_parse.ts)
// The text of a custom unit as it is shown: cleaned like a custom header text (newlines / tabs are spaces, control and invisible characters
// and emoji dropped, NFC, trimmed unless `keepEnds`), cut at whole characters to 11 UTF-8 bytes. '' = none.
export function cleanUnitText(raw: any, keepEnds?: boolean): string { return cleanLabelText(raw, keepEnds, UNIT_TEXT_MAX_BYTES); }
// The custom unit of a row ('' = the widget's own): its `unitText`, only while a unit is shown beside the value (Beside value = Unit; a
// bar has none, a line graph shows it) and the row is a real widget. A plugin row's text is merged into its selection by placedSel
// (the phone writes it into the PluginData unit), a native row's travels in WidgetUnits.
export function rowUnitText(e: any): string {
  if (!e || typeof e !== 'object' || e.id === 0 || e.id === ROTATING || typeof e.unitText !== 'string') { return ''; }
  if (groupTypeOf(e) !== '') { return ''; }
  if (e.gfx && e.gfx.kind === 'bar') { return ''; }
  const fused = e.id === 'p' && e.sel && Array.isArray(e.sel.more) && e.sel.more.length > 0;   // a fused Side by side: its unit is the group's
  if (!fused && resolveIdentOf(e, e.ident) !== 'unit') { return ''; }
  return cleanUnitText(e.unitText);
}
// An older Side by side group held a unit of its own (`slot.unitText`: ONE unit at the end); that is now the LAST member's custom unit.
// The members of `slot` as they are now: the group's text moved to the last member (as a Unit identifier with that text) unless that
// member already has a custom unit of its own, or is a nested group; the slot's own `unitText` is not carried on by the caller.
export function migratedMembers(slot: any): any[] {
  const mems: any[] = (slot && Array.isArray(slot.members)) ? slot.members : [];
  const gut = (slot && typeof slot.unitText === 'string' && slot.group === 'hstack') ? cleanUnitText(slot.unitText) : '';
  if (gut === '' || mems.length === 0) { return mems; }
  const last = mems[mems.length - 1];
  if (!last || typeof last !== 'object' || last.id === 0 || last.id === ROTATING || groupTypeOf(last) !== '' || cleanUnitText(last.unitText) !== '') { return mems; }
  const out = mems.slice(0, mems.length - 1);
  const m = Object.assign({}, last);
  m.unitText = gut;
  if (m.id !== 'p' || !(m.sel && Array.isArray(m.sel.more) && m.sel.more.length > 0)) { m.ident = 'unit'; }
  out.push(m);
  return out;
}
// The UTF-8 byte count of a header text.
export function headerTextBytes(s: string): number {
  const cps = textCodePoints(String(s));
  let n = 0;
  for (let i = 0; i < cps.length; i++) { n += textCpBytes(cps[i]); }
  return n;
}
// Printable ASCII the watch font does not have (the `chars` of WIDGET_FONT_METRICS in src/c/widget_font_metrics.h, of the
// characters measured there: A-Za-z0-9 and ° % . , : - / + @ ( ) ' * # ! ? = & ; _ < >); tests/widget_headers.test.js compares
// this table with the C header. The 4x / 5x Leco fonts are 60 px digit fonts without these.
export const HEADER_FONT_MISSING: any = { 15: 'MWmw%@', 16: 'MWmw%@' };
// The distinct characters of `text` the watch font number `font` may not draw (they would show as a gap or a fallback glyph): anything
// outside printable ASCII, Latin-1 Supplement (U+00A0-00FF) and Latin Extended-A (U+0100-017F), and, per font, the ASCII
// characters in HEADER_FONT_MISSING. A warning only, the text is kept.
export function unsupportedGlyphs(text: string, font: number): string[] {
  const out: string[] = [];
  const miss: string = HEADER_FONT_MISSING[font] || '';
  const cps = textCodePoints(String(text));
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i];
    if (cp === 0x20 || cp === 0xA0) { continue; }
    const ok = (cp > 0x20 && cp < 0x7F) || (cp >= 0xA1 && cp <= 0x17F);
    const ch = cp < 0x10000 ? String.fromCharCode(cp) : String.fromCharCode(0xD800 + ((cp - 0x10000) >> 10), 0xDC00 + ((cp - 0x10000) & 0x3FF));
    if ((!ok || (cp < 0x7F && miss.indexOf(ch) !== -1)) && out.indexOf(ch) === -1) { out.push(ch); }
  }
  return out;
}
// A clean header, or null for none. Three forms: a single part {parts: [k], font: 0..16} (k = cat, name, which or reading; which /
// reading for plugin rows only) and, for plugin rows only, a reading {reading: '<property>', shape?, font} (the live short text
// of that property of the widget's own instance, in the value shape `shape` (n, t, b, x, l) when given; '#count' = the instance
// count). a custom text {text, font} (any row; '' = no header yet, a text being typed). Earlier saved headers combined several parts: they load as ONE, the most specific present (reading > which > name > cat).
// The font defaults to 0 (3XS Gothic); 31 (position default) is not a header font.
export function cleanHeader(raw: any, plugin: boolean): any {
  if (!raw || typeof raw !== 'object') { return null; }
  const f = parseInt(raw.font, 10);
  const font = (!isNaN(f) && f >= 0 && f <= MAX_FONT) ? f : 0;
  if (typeof raw.reading === 'string') {
    if (!plugin || raw.reading === '') { return null; }
    const out: any = { reading: raw.reading };
    if (typeof raw.shape === 'string' && isValueShape(raw.shape)) { out.shape = raw.shape; }
    out.font = font;
    return out;
  }
  if (!Array.isArray(raw.parts)) {
    // {text, font}; (a header with parts that also carries its composed text, from the slot allocation, is a parts header)
    if (typeof raw.text === 'string') { return { text: cleanHeaderText(raw.text), font: font }; }
    return null;
  }
  for (let i = HEADER_PARTS.length - 1; i >= 0; i--) {
    const k = HEADER_PARTS[i];
    if (raw.parts.indexOf(k) !== -1 && (plugin || (k !== 'which' && k !== 'reading'))) { return { parts: [k], font: font }; }
  }
  return null;
}
// A row that keeps the header of the row it replaces (cleaned for the new kind of row; a reading header only when the new row
// is a plugin row of an item that has that reading).
function carryHeader(r: any, prev: any, cat?: any): void {
  const h = (r.id === 0 || r.id === ROTATING) ? null : cleanHeader(prev ? prev.header : null, r.id === 'p');
  if (!h) { return; }
  if (h.reading !== undefined) {
    const it = (r.id === 'p' && r.sel) ? findItem(cat, r.sel.plugin, r.sel.category, r.sel.item) : null;
    const props = it ? readingProps(it) : [];
    let found = false;
    for (let i = 0; i < props.length; i++) { if (props[i].property === h.reading && isValueShape(props[i].shape)) { found = true; } }
    if (!found) { return; }
  }
  r.header = h;
  if (prev && prev.reveal && prev.reveal.header) { r.reveal = { header: true }; }   // the header's "Only when awake" goes with it
}
// The compact marker of a row summary: "H" with a header ("h" when it shows only on a shake), else ''.
export function headerSummary(e: any): string {
  const h = (e && e.id !== 0 && e.id !== ROTATING) ? cleanHeader(e.header, e.id === 'p') : null;
  if (!h || (h.text !== undefined && h.text === '')) { return ''; }
  return (e.reveal && e.reveal.header) ? 'h' : 'H';
}
// The Header rows of the Style group: ONE dropdown (None, Category, Name, for a plugin row Which and Reading, then each text
// reading of its item labelled like the Reading dropdown from `values` = {property: text}), a Header shape selector when the
// chosen reading has several value shapes, and, unless None, the header font dropdown. Not for Empty / rotating rows.
export function headerRows(row: any, cat?: any, values?: any): any[] {
  const out: any[] = [];
  if (!row || row.id === 0 || row.id === ROTATING) { return out; }
  const plugin = row.id === 'p';
  const h = cleanHeader(row.header, plugin);
  const mode = !h ? 'none' : (h.reading !== undefined ? 'r:' + h.reading : (h.text !== undefined ? 'text' : 'part:' + h.parts[0]));
  const opts: any[] = [chip('none', 'None', mode === 'none')];
  for (let i = 0; i < HEADER_PARTS.length; i++) {
    const k = HEADER_PARTS[i];
    if (!plugin && (k === 'which' || k === 'reading')) { continue; }
    opts.push(chip('part:' + k, HEADER_LABEL[k], mode === 'part:' + k));
  }
  opts.push(chip('text', 'Custom text', mode === 'text'));
  let curProp: any = null;
  if (plugin) {
    const it = findItem(cat, row.sel.plugin, row.sel.category, row.sel.item);
    const props = it ? readingProps(it) : [];
    let have = false;
    for (let i = 0; i < props.length; i++) {
      if (!isValueShape(props[i].shape)) { continue; }   // a header is text: no icon / image / series
      if (mode === 'r:' + props[i].property) { have = true; curProp = props[i]; }
      opts.push(chip('r:' + props[i].property, readingLabel(props[i], values), mode === 'r:' + props[i].property));
    }
    if (h && h.reading !== undefined && !have) { opts.push(chip(mode, propName(h.reading), true)); }
  }
  out.push(dropdownRow('header', 'Header', 'header', opts));
  if (h && h.reading !== undefined && curProp && curProp.shapes && curProp.shapes.length > 1) {
    const cur = (h.shape && curProp.shapes.indexOf(h.shape) !== -1) ? h.shape : curProp.shapes[0];
    const shc: any[] = [];
    for (let k = 0; k < SHAPE_CHIP_ORDER.length; k++) {
      if (curProp.shapes.indexOf(SHAPE_CHIP_ORDER[k]) !== -1) { shc.push(chip(SHAPE_CHIP_ORDER[k], SHAPE_LABEL[SHAPE_CHIP_ORDER[k]], cur === SHAPE_CHIP_ORDER[k])); }
    }
    const hs = chipRow('hshape', 'Header shape', 'other', shc);
    out.push(hs);
  }
  if (h && h.text !== undefined) {
    // the text field (typed text kept as typed, up to 16 bytes) with its byte counter and the glyph warning
    const txt = row.header && typeof row.header.text === 'string' ? cleanHeaderText(row.header.text, true) : h.text;
    const r = dropdownRow('htext', 'Header text', 'header', []);
    r.kind = 'text';
    r.text = txt;
    r.max = HEADER_TEXT_MAX_BYTES;
    r.count = headerTextBytes(txt) + '/' + HEADER_TEXT_MAX_BYTES;
    r.warn = headerTextWarning(txt, h.font);
    out.push(r);
  }
  if (h) {
    const fopts: any[] = [];
    for (let k = 0; k < FONT_PICKER_ORDER.length; k++) {
      const i = FONT_PICKER_ORDER[k];
      fopts.push(chip(String(i), FONT_OPTIONS[i], h.font === i));
    }
    out.push(dropdownRow('hfont', 'Header font', 'header', fopts));
  }
  return out;
}
// The warning line under the custom text field: the characters the header font may not draw ('' = none).
export function headerTextWarning(text: string, font: number): string {
  const g = unsupportedGlyphs(text, font);
  return g.length === 0 ? '' : 'The watch font may not draw: ' + g.join(' ');
}
// The row after a choice in the Header dropdown ('none' / 'part:<k>' / 'text' / 'r:<property>'), the custom text, the Header shape chips or the Header
// font dropdown.
function applyHeader(r: any, key: string, value: string, cat?: any): void {
  const plugin = r.id === 'p';
  const cur = cleanHeader(r.header, plugin);
  if (key === 'hfont') {
    if (cur) { cur.font = cleanHeader({ parts: ['name'], font: value }, plugin).font; r.header = cur; }
    return;
  }
  if (key === 'htext') {
    if (cur && cur.text !== undefined) { r.header = { text: cleanHeaderText(value, true), font: cur.font }; }   // untrimmed while typing; a clean-up later trims
    return;
  }
  if (key === 'hshape') {
    if (cur && cur.reading !== undefined && isValueShape(value)) { cur.shape = value; r.header = cleanHeader(cur, plugin); }
    return;
  }
  const font = cur ? cur.font : 0;
  if (value === 'none') { delete r.header; }
  else if (value === 'text') { r.header = { text: cur && cur.text !== undefined ? cur.text : '', font: font }; }
  else if (value.indexOf('part:') === 0) {
    const h = cleanHeader({ parts: [value.substring(5)], font: font }, plugin);
    if (h) { r.header = h; } else { delete r.header; }
  } else if (plugin && value.indexOf('r:') === 0 && value.length > 2) {
    const prop = value.substring(2);
    const it = findItem(cat, r.sel.plugin, r.sel.category, r.sel.item);
    const props = it ? readingProps(it) : [];
    let shape = '';
    for (let i = 0; i < props.length; i++) { if (props[i].property === prop && isValueShape(props[i].shape)) { shape = props[i].shapes ? props[i].shapes[0] : props[i].shape; break; } }
    const h: any = { reading: prop, font: font };
    if (shape !== '') { h.shape = shape; }
    r.header = cleanHeader(h, plugin);
  }
}

// ---- the custom unit (per row, `unitText`; a native row's travels in WidgetUnits, a plugin row's is written into its PluginData unit)

// May the row's unit be replaced by a text of the user's (a widget with a unit; not a bar, a line graph does show one)?
function unitAllowed(row: any): boolean {
  if (!row || typeof row !== 'object' || row.id === 0 || row.id === ROTATING || groupTypeOf(row) !== '') { return false; }
  if (row.gfx && row.gfx.kind === 'bar' && gfxCapable(row)) { return false; }
  return identModesOf(row).indexOf('unit') !== -1;
}
// Does the row show the custom text beside its value (Beside value = Custom text)?
function unitOffered(row: any): boolean {
  return unitAllowed(row) && resolveIdentOf(row, row.ident) === 'unit' && typeof row.unitText === 'string';
}
// The warning line under the custom unit field: the characters the unit font (3XS Gothic) may not draw ('' = none).
export function unitTextWarning(text: string): string {
  const g = unsupportedGlyphs(text, 0);
  return g.length === 0 ? '' : 'The watch font may not draw: ' + g.join(' ');
}
// The text field under Beside value = Custom text, in LOOK (the text as typed, up to 11 bytes, with a byte counter and the glyph
// warning; a "/" is drawn as a small stacked fraction, as in the widgets' own units). Empty when no custom text is shown.
export function unitRows(row: any): any[] {
  if (!unitOffered(row)) { return []; }
  const txt = cleanUnitText(row.unitText, true);
  const t = dropdownRow('utext', 'Custom text', 'look', []);
  t.kind = 'text';
  t.text = txt;
  t.max = UNIT_TEXT_MAX_BYTES;
  t.count = headerTextBytes(txt) + '/' + UNIT_TEXT_MAX_BYTES;
  t.warn = unitTextWarning(txt);
  return [t];
}
// The row after typing in the Custom text field.
function applyUnit(r: any, key: string, value: string): void {
  if (typeof r.unitText === 'string') {
    r.unitText = cleanUnitText(value, true);   // untrimmed while typing; the finished row is trimmed (dialog result)
  }
}

// ---- units and headers that show only on a shake (per row, `reveal`; sent as WidgetReveal, widget_list_payload.ts; src/c/reveal.c)

// Is a unit shown beside this row's value (identifier Unit; a bar has none, a line graph does)? Only then "Unit only when awake" means anything.
export function revealUnitOffered(row: any): boolean {
  return !!row && row.id !== 0 && row.id !== ROTATING && (!row.gfx || row.gfx.kind === 'graph') && row.ident === 'unit';
}
// Has the row a header (a custom text that is still empty draws nothing)?
export function revealHeaderOffered(row: any): boolean {
  if (!row || row.id === 0 || row.id === ROTATING) { return false; }
  const h = cleanHeader(row.header, row.id === 'p');
  return !!h && !(h.text !== undefined && h.text === '');
}
// The stored `reveal` of a row, cleaned: {unit?: true, header?: true} for the parts that exist (a unit shown, a header set), or null.
export function cleanReveal(raw: any, row: any): any {
  if (!raw || typeof raw !== 'object') { return null; }
  const out: any = {};
  if (raw.unit === true && revealUnitOffered(row)) { out.unit = true; }
  if (raw.header === true && revealHeaderOffered(row)) { out.header = true; }
  return (out.unit || out.header) ? out : null;
}
// The "Only when awake" rows: key 'rvunit' (LOOK, under Beside value) and 'rvhead' (HEADER). Each is one checkbox chip; while the global
// "Show units & headers when you wake the watch" setting is off (`on` false) the row stays editable and says so in its hint.
const REVEAL_OFF_HINT = 'Needs "Show units & headers when you wake the watch" in the settings.';
export function revealRow(row: any, which: string, on: boolean): any {
  const unit = which === 'unit';
  if (!(unit ? revealUnitOffered(row) : revealHeaderOffered(row))) { return null; }
  const set = !!(row.reveal && row.reveal[unit ? 'unit' : 'header']);
  const r = chipRow(unit ? 'rvunit' : 'rvhead', unit ? 'Show unit' : 'Show header', unit ? 'look' : 'header', [chip('1', 'Only when awake', set)]);
  r.multi = true;
  r.hint = on ? '' : REVEAL_OFF_HINT;
  return r;
}
// The row after toggling its "Only when awake" choice (key 'rvunit' / 'rvhead').
function applyReveal(r: any, key: string): void {
  const f = key === 'rvunit' ? 'unit' : 'header';
  const cur: any = r.reveal ? r.reveal : {};
  if (cur[f]) { delete cur[f]; } else { cur[f] = true; }
  if (cur.unit || cur.header) { r.reveal = cur; } else { delete r.reveal; }
}

// ---- bars and line graphs (per row, `gfx`; sent as WidgetGfx, widget_list_payload.ts; src/c/gfx_list.c)

export const GFX_MAX_BARS = 16;   // the watch's table (src/c/gfx_list.h GFX_MAX_RECORDS)
// A bar's size is its own two numbers (src/c/widget_graphic_calc.c): LENGTH 4..the column's room, THICKNESS 2..60 and at most the length.
// Absent = the default of the orientation: vertical 25 x 15 (the default icon-only battery), horizontal as long as 3 digits of the column's
// default font (66 centre, 33 edge) and 5 thick. Rotating a bar sets the new orientation's defaults.
export const GFX_BAR_LEN_MIN = 4, GFX_BAR_THICK_MIN = 2, GFX_BAR_THICK_MAX = 60, GFX_BAR_ROOM_CENTRE = 186, GFX_BAR_ROOM_EDGE = 93;
export const GFX_BAR_V_LEN = 25, GFX_BAR_V_THICK = 15, GFX_BAR_H_LEN_CENTRE = 35, GFX_BAR_H_LEN_EDGE = 35, GFX_BAR_H_THICK = 11;
export const GFX_GRAPH_W_MIN = 16, GFX_GRAPH_W_MAX = 120, GFX_GRAPH_W_EDGE = 30, GFX_GRAPH_W_CENTRE = 72;   // px (src/c/widget_graphic_calc.c)
const GFX_MILLI_MAX = 2147483.647;   // int32 milli-units
// The bar's range when the row stores none, in the widget's displayed unit (as the alarm thresholds): battery % 0..100,
// steps 0..10000, heart rate 40..180 bpm, sleep 0..8 h, distance 0..10 (km or mi as shown), any plugin 0..100.
export function gfxDefaultRange(id: any): [number, number] {
  if (id === 10) { return [0, 10000]; }
  if (id === 12) { return [40, 180]; }
  if (id === 9 || id === 20 || id === 24 || id === 25) { return [0, 8]; }
  if (id === 21) { return [0, 10]; }
  return [0, 100];
}
// The room of a column for a bar's length, and the default length / thickness of an orientation (gfx_bar_room / gfx_bar_default_*).
export function barRoom(centre: boolean): number { return centre ? GFX_BAR_ROOM_CENTRE : GFX_BAR_ROOM_EDGE; }
export function barDefaultLen(horiz: boolean, centre: boolean): number { return horiz ? (centre ? GFX_BAR_H_LEN_CENTRE : GFX_BAR_H_LEN_EDGE) : GFX_BAR_V_LEN; }
export function barDefaultThick(horiz: boolean): number { return horiz ? GFX_BAR_H_THICK : GFX_BAR_V_THICK; }
// The length and thickness in px a bar row is drawn with (gfx_bar_length / gfx_bar_thickness): the stored numbers or the defaults, clamped.
export function barLen(g: any, centre: boolean): number {
  const horiz = !!(g && g.horiz);
  const n = (g && typeof g.len === 'number' && g.len > 0) ? g.len : barDefaultLen(horiz, centre);
  return Math.max(GFX_BAR_LEN_MIN, Math.min(barRoom(centre), n));
}
export function barThick(g: any, centre: boolean): number {
  const horiz = !!(g && g.horiz);
  const n = (g && typeof g.t === 'number' && g.t > 0) ? g.t : barDefaultThick(horiz);
  return Math.max(GFX_BAR_THICK_MIN, Math.min(Math.min(GFX_BAR_THICK_MAX, barLen(g, centre)), n));
}
// The stored `gfx` of a row, cleaned (a graph also: sides?, the tick sides, see graphSides): {kind: 'bar' | 'graph', horiz?: true, battery?: true (bar only), len?: px (a bar's length 4..186; absent = the default of its
// orientation), t?: px (a bar's thickness 2..60), w?: px (a graph's width 16..120; absent = the column's default), min?, max?: numbers in the widget's displayed unit}, or null.
// `numeric` = the row is an alarmable numeric reading (not Bluetooth, not a boolean); a graph is for plugin rows only. (A bar of the versions that sized it by a font,
// `tf`, is converted once at start: size_migrate.ts.)
export function cleanGfx(raw: any, numeric: boolean, plugin: boolean): any {
  if (!numeric || !raw || typeof raw !== 'object' || (raw.kind !== 'bar' && raw.kind !== 'graph')) { return null; }
  if (raw.kind === 'graph' && !plugin) { return null; }
  const bar = raw.kind === 'bar';
  const out: any = { kind: raw.kind };
  if (bar && raw.horiz === true) { out.horiz = true; }   // a graph is neither horizontal nor battery style and has no range here: its window and range are sel.graph
  if (bar && raw.battery === true) { out.battery = true; }
  if (bar) {
    if (typeof raw.len === 'number' && isFinite(raw.len) && raw.len > 0) { out.len = Math.max(GFX_BAR_LEN_MIN, Math.min(GFX_BAR_ROOM_CENTRE, Math.round(raw.len))); }
    if (typeof raw.t === 'number' && isFinite(raw.t) && raw.t > 0) { out.t = Math.max(GFX_BAR_THICK_MIN, Math.min(GFX_BAR_THICK_MAX, Math.round(raw.t))); }
  } else {
    if (typeof raw.w === 'number' && isFinite(raw.w) && raw.w > 0) { out.w = Math.max(GFX_GRAPH_W_MIN, Math.min(GFX_GRAPH_W_MAX, Math.round(raw.w))); }
    if (typeof raw.sides === 'string') { setSides(out, raw.sides); }
  }
  (bar ? ['min', 'max'] : []).forEach((k) => {
    const v = raw[k];
    if (typeof v === 'number' && isFinite(v) && Math.abs(v) <= GFX_MILLI_MAX) { out[k] = v; }
  });
  return out;
}

// ---- alarms (one per plain row, on an alarmable reading; sent as WidgetAlarms, widget_list_payload.ts)

// Native widgets with an alarm. KEEP IN SYNC with Widgets_isAlarmable / Widgets_alarmValue in src/c/widgets.c.
export const ALARM_NATIVE_IDS: number[] = [2, 10, 21, 12, 9, 20, 24, 25, 38];
export const ALARM_OPS: string[] = ['lt', 'le', 'eq', 'ge', 'gt'];
export const ALARM_OP_GLYPH: any = { lt: '<', le: '≤', eq: '=', ge: '≥', gt: '>' };
// The unit the threshold is in (the widget's displayed unit); the watch measures distance in km or mi by
// its own setting, which the page cannot know.
export const ALARM_UNIT: any = { 2: '%', 10: 'steps', 21: 'km / mi (as shown)', 12: 'bpm',
  9: 'h', 20: 'h', 24: 'h', 25: 'h' };
export const ALARM_CLEAR_MAX = 240;   // minutes (watch: ALARM_CLEAR_MAX_MIN, alarm_clear.h)
export const ALARM_CLEAR_CHOICES: number[] = [1, 2, 5, 10, 15, 30, 60, 120, 240];
const ALARM_MILLI_MAX = 2147483.647;   // int32 milli-units

// 'n' numeric reading, 'b' boolean (On / Off), '' not alarmable (an icon, a timestamp, dates, time, Empty,
// a rotating group). A plugin row counts by its (first) reading's shape.
export function alarmKind(e: any): string {
  if (!e) { return ''; }
  if (e.id === 'p') {
    const shape = e.sel ? normShape(e.sel.shape) : '';
    return shape === 'b' ? 'b' : ((shape === 'n' || shape === 's' || shape === 'g') ? 'n' : '');   // a graph's alarm reads the current point, or a statistic of its window (sel.graph.alarmFn)
  }
  if (e.id === 38) { return 'b'; }
  return ALARM_NATIVE_IDS.indexOf(e.id) !== -1 ? 'n' : '';
}
// The unit label next to the number field ('' = none: plugin catalogues carry no units).
export function alarmUnit(e: any): string {
  return (e && e.id !== 'p' && ALARM_UNIT[e.id]) ? ALARM_UNIT[e.id] : '';
}
// The number typed into the field (a decimal point or comma, optional minus), or null.
export function parseAlarmValue(text: any): number | null {
  const t = String(text === undefined || text === null ? '' : text).replace(/^\s+|\s+$/g, '').replace(',', '.');
  if (!/^-?([0-9]+(\.[0-9]*)?|\.[0-9]+)$/.test(t)) { return null; }
  const v = parseFloat(t);
  return (isNaN(v) || Math.abs(v) > ALARM_MILLI_MAX) ? null : v;
}
// The signal fields of one signal set: border / vibe / highlight true, and clear (minutes 1..240) only when the
// set has a signal (a clear time of a set without signals does nothing). Returns {} when it has none.
function cleanSignalSet(raw: any): any {
  const out: any = {};
  if (!raw || typeof raw !== 'object') { return out; }
  if (raw.show === true) { out.show = true; }
  if (raw.border === true) { out.border = true; }
  if (raw.vibe === true) { out.vibe = true; }
  if (raw.highlight === true) { out.highlight = true; }
  if ((out.show || out.border || out.vibe || out.highlight) && typeof raw.clear === 'number' && !isNaN(raw.clear) && raw.clear >= 1) {
    out.clear = Math.min(ALARM_CLEAR_MAX, Math.round(raw.clear));
  }
  return out;
}
export function hasSignals(set: any): boolean { return !!(set && (set.show || set.border || set.vibe || set.highlight)); }
// A clean alarm {op, value, show?, border?, vibe?, highlight?, clear?, place?, sig2?}, or null: no valid op / number (a
// boolean: 0 or 1) or no signal at all. Signal 1 is the top-level border / vibe / highlight / clear (the shape of
// every alarm saved before there were two signal sets, so those need no conversion); Signal 2 is
// sig2: {show?, border?, vibe?, highlight?, clear?}, absent while it has no signal.
// `show` (the Show signal: no effect of its own, but it counts as a signal, so the Placement stays on while its set is
// not cleared) is the only signal a placement-only alarm migrates to. `kind` as alarmKind; '' (not
// alarmable) gives null.
export function cleanAlarm(raw: any, kind: string): any {
  if (kind === '' || !raw || typeof raw !== 'object' || ALARM_OPS.indexOf(raw.op) === -1) { return null; }
  const v = raw.value;
  if (typeof v !== 'number' || isNaN(v) || Math.abs(v) > ALARM_MILLI_MAX) { return null; }
  if (kind === 'b' && v !== 0 && v !== 1) { return null; }
  const out: any = { op: raw.op, value: v };
  Object.assign(out, cleanSignalSet(raw));
  // place: 'blank' | 'hidden' (absent = Always; the retired 'replace' reads as 'hidden', as on the watch). Migration: the earlier show: 'alarm' and the retired
  // replace: 'empty' | 'widget' read as place 'blank' (the old fields are dropped); idempotent.
  if (raw.place === 'blank' || raw.place === 'hidden') { out.place = raw.place; }
  else if (raw.place === 'replace') { out.place = 'hidden'; }
  else if (raw.show === 'alarm' || raw.replace === 'widget' || raw.replace === 'empty') { out.place = 'blank'; }
  const s2 = cleanSignalSet(raw.sig2);
  if (hasSignals(s2)) { out.sig2 = s2; }
  // Migration: an alarm with a placement but no signal in either set (it used to follow the condition and never
  // clear) is Signal 1 = Show, Clear after Never. Idempotent.
  if (!hasSignals(out) && !out.sig2 && out.place) { out.show = true; }
  return (hasSignals(out) || out.sig2) ? out : null;
}
// "10m", "2h" (whole hours from 60 minutes) of a clear time.
export function clearLabel(min: number): string {
  return min >= 60 && min % 60 === 0 ? (min / 60) + 'h' : min + 'm';
}
// The compact marker of a row summary: "⚠≤10", a graph comparing a statistic "⚠Highest>2", a boolean "⚠=Off", with a clear time "⚠≤10 ⏱10m"; with a Signal 2
// the clear times of both sets, "⚠≤10 ⏱10m/—" (— = Never); '' without a (complete) alarm.
export function alarmSummary(e: any): string {
  const a = e ? cleanAlarm(e.alarm, alarmKind(e)) : null;
  if (!a) { return ''; }
  const fn = isGraphRow(e) ? cleanGraph(e.sel.graph).alarmFn : undefined;
  return '⚠' + (fn ? STAT_FN_LABEL[fn] : '') + ALARM_OP_GLYPH[a.op] + (alarmKind(e) === 'b' ? (a.value === 1 ? 'On' : 'Off') : String(a.value)) +
    (a.sig2 ? ' ⏱' + (a.clear ? clearLabel(a.clear) : '—') + '/' + (a.sig2.clear ? clearLabel(a.sig2.clear) : '—')
      : (a.clear ? ' ⏱' + clearLabel(a.clear) : ''));
}
// Why the dialog's alarm is not complete yet ('' = fine or none): Done stays disabled.
export function alarmInvalid(row: any): string {
  if (!row || !row.alarm) { return ''; }
  if (typeof row.alarm.value !== 'number' || isNaN(row.alarm.value)) { return 'Alarm: enter a number.'; }
  if (!hasSignals(row.alarm) && !hasSignals(row.alarm.sig2)) { return 'Alarm: choose at least one alert (Show, Border, Vibrate or Highlight).'; }
  if (!cleanAlarm(row.alarm, alarmKind(row))) { return 'Alarm: choose at least one alert (Show, Border, Vibrate or Highlight).'; }
  return '';
}
const PLACE_HINTS: any = {
  blank: 'Keeps its place; blank until the alarm is on.',
  hidden: 'Takes no space until the alarm is on; the column re-flows.'
};
// One signal set of the Alarm block: its chips (Border, Vibrate, Highlight) and, once it has a signal, its Clear
// after dropdown (Never, or the minutes after which the set, continuously active, clears; a stored value outside
// the presets is listed too, so the dropdown always shows the current choice).
function alarmSignalRows(out: any[], set: any, sigKey: string, clearKey: string, label: string): void {
  const sr = chipRow(sigKey, label, 'alarm', [chip('show', 'Show', !!set.show), chip('border', 'Border', !!set.border), chip('vibe', 'Vibrate', !!set.vibe),
    chip('highlight', 'Highlight', !!set.highlight)]);
  sr.multi = true;   // the alerts toggle several on
  out.push(sr);
  if (!hasSignals(set)) { return; }
  const cur = (typeof set.clear === 'number' && set.clear >= 1) ? set.clear : 0;
  const choices = ALARM_CLEAR_CHOICES.slice();
  if (cur && choices.indexOf(cur) === -1) { choices.push(cur); choices.sort(function (x, y) { return x - y; }); }
  const co: any[] = [chip('0', 'Never', !cur)];
  for (let i = 0; i < choices.length; i++) { co.push(chip(String(choices[i]), clearLabel(choices[i]).replace(/m$/, ' min').replace(/h$/, ' h'), cur === choices[i])); }
  out.push(dropdownRow(clearKey, 'Clear after', 'alarm', co));
}
// The Alarm block of the dialog (only for an alarmable reading on a plain row). `text` = the number field; `second` = the
// Second alert is shown (it always is when one is stored, else the "+ Second alert" link is).
export function alarmRows(row: any, text: string, placement?: boolean, second?: boolean): any[] {
  const out: any[] = [];
  const kind = alarmKind(row);
  if (kind === '') { return out; }
  const a = row.alarm;
  const oc: any[] = [chip('', 'None', !a)];
  for (let i = 0; i < ALARM_OPS.length; i++) { oc.push(chip(ALARM_OPS[i], ALARM_OP_GLYPH[ALARM_OPS[i]], !!a && a.op === ALARM_OPS[i])); }
  out.push(chipRow('aop', 'When', 'alarm', oc));
  if (!a) { return out; }
  if (isGraphRow(row)) {
    const cur = cleanGraph(row.sel.graph, true).alarmFn || '';
    const fc: any[] = [chip('', 'Now', cur === '')];
    for (let i = 0; i < GRAPH_ALARM_FNS.length; i++) { fc.push(chip(GRAPH_ALARM_FNS[i], STAT_FN_LABEL[GRAPH_ALARM_FNS[i]], cur === GRAPH_ALARM_FNS[i])); }
    out.push(chipRow('afn', 'Compare', 'alarm', fc));
  }
  if (kind === 'b') {
    out.push(chipRow('abool', 'State', 'alarm', [chip('0', 'Off', a.value === 0), chip('1', 'On', a.value === 1)]));
  } else {
    out.push({ key: 'aval', label: 'Value', group: 'alarm', kind: 'chips', input: true, unit: alarmUnit(row), text: text, chips: [] });
  }
  alarmSignalRows(out, a, 'asig', 'aclear', 'Alert');
  if (a.sig2 || second) { alarmSignalRows(out, a.sig2 || {}, 'asig2', 'aclear2', 'Second alert'); }
  else { out.push({ key: 'asig2add', label: '', group: 'alarm', kind: 'link', text: '+ Second alert', chips: [] }); }
  if (placement !== false) {
    const placeChoices = [['', 'Always'], ['blank', 'Blank until alarm'], ['hidden', 'Hidden until alarm']];
    const pl: any[] = [];
    for (let i = 0; i < placeChoices.length; i++) { pl.push(chip(placeChoices[i][0], placeChoices[i][1], (a.place || '') === placeChoices[i][0])); }
    const rep = chipRow('arep', 'Placement', 'alarm', pl);
    rep.hint = PLACE_HINTS[a.place] || '';
    out.push(rep);
  }
  return out;
}
// The row after a change of its alarm: key 'aop' (condition; '' = none), 'afn' (a graph's compared value; '' = now), 'abool' ('0' / '1'), 'asig' / 'asig2'
// (toggles show / border / vibe / highlight of Signal 1 / Signal 2), 'aclear' / 'aclear2' (that set's minutes as text; '0' =
// Never), 'arep' (the placement: 'blank' | 'hidden'; '' = always shown). A set that loses its last signal
// loses its clear time; an emptied Signal 2 disappears.
function applyAlarm(r: any, key: string, value: string): void {
  const kind = alarmKind(r);
  if (kind === '') { delete r.alarm; return; }
  if (key === 'aop') {
    if (value === '') { delete r.alarm; return; }
    if (!r.alarm) { r.alarm = { op: value, value: kind === 'b' ? 0 : null, show: true }; } else { r.alarm.op = value; }
    return;
  }
  if (!r.alarm) { return; }
  if (key === 'afn') {
    if (!isGraphRow(r)) { return; }
    const g = cleanGraph(r.sel.graph, true);
    if (value === '') { delete g.alarmFn; } else { g.alarmFn = value; }
    r.sel.graph = g;
  }
  else if (key === 'abool') { r.alarm.value = parseInt(value, 10) === 1 ? 1 : 0; }
  else if (key === 'asig') {
    if (r.alarm[value]) { delete r.alarm[value]; } else { r.alarm[value] = true; }
    if (!hasSignals(r.alarm)) { delete r.alarm.clear; }
  }
  else if (key === 'asig2') {
    const s2 = r.alarm.sig2 || {};
    if (s2[value]) { delete s2[value]; } else { s2[value] = true; }
    if (!hasSignals(s2)) { delete r.alarm.sig2; } else { r.alarm.sig2 = s2; }
  }
  else if (key === 'aclear2') {
    const m = parseInt(value, 10);
    if (r.alarm.sig2) { if (m >= 1) { r.alarm.sig2.clear = Math.min(ALARM_CLEAR_MAX, m); } else { delete r.alarm.sig2.clear; } }
  }
  else if (key === 'arep') {
    if (r.alarm.show !== true) { delete r.alarm.show; }   // the legacy show: 'alarm' string (true is the Show signal)
    delete r.alarm.replace;
    if (value === 'blank' || value === 'hidden') { r.alarm.place = value; } else { delete r.alarm.place; }
  }
  else if (key === 'aclear') {
    const m = parseInt(value, 10);
    if (m >= 1) { r.alarm.clear = Math.min(ALARM_CLEAR_MAX, m); } else { delete r.alarm.clear; }
  }
}
// The row with the number field's text applied (the value is null while it is not a number).
export function applyAlarmText(row: any, text: string): any {
  const r = copyRow(row);
  if (r.alarm) { r.alarm.value = parseAlarmValue(text); }
  return r;
}
// The group types as people read them (the stored values stay rotate / vstack / hstack / first) and a line saying what each does.
export const GROUP_TYPE_LABEL: any = { rotate: 'Take turns', vstack: 'Stacked', hstack: 'Side by side', first: 'Swap on alarm' };
export const GROUP_TYPE_HINT: any = {
  rotate: 'The members alternate, one at a time, every interval.',
  vstack: 'The members on separate lines, each with its own header.',
  hstack: 'The values in one line with a separator between them.',
  first: 'The first member normally; another member while its alarm is on.'
};
// The Type row of the Group entry (no other detail rows: the members are edited from the list).
export function groupRows(row: any): any[] {
  const cur = GROUP_TYPES.indexOf(row.group) !== -1 ? row.group : 'rotate';
  const chips: any[] = [];
  for (let i = 0; i < GROUP_TYPES.length; i++) { chips.push(chip(GROUP_TYPES[i], GROUP_TYPE_LABEL[GROUP_TYPES[i]], cur === GROUP_TYPES[i])); }
  const r = chipRow('gtype', 'Type', 'what', chips);
  r.hint = GROUP_TYPE_HINT[cur];
  return [r];
}
// "Group with…": the four types as chips; tapping one turns this widget into member 1 of a group of that type (Swap on alarm needs
// a widget that can carry an alarm: its second member is shown only by its own alarm, so the chip is left out for other widgets).
export function groupWithRow(row: any): any {
  const chips: any[] = [];
  for (let i = 0; i < GROUP_TYPES.length; i++) {
    if (GROUP_TYPES[i] === 'first' && alarmKind(row) === '') { continue; }   // hidden, not disabled
    chips.push(chip(GROUP_TYPES[i], GROUP_TYPE_LABEL[GROUP_TYPES[i]], false));
  }
  const r = chipRow('gwith', 'Group with…', 'group', chips);
  r.hint = 'Makes this widget the first member of a group and adds a second one: another reading, or a copy.';
  return r;
}
// The distinct readings of one item a plugin row can show, as the Reading dropdown's values ("property|shape"), value shapes only.
function swapReadings(it: any): string[] {
  const out: string[] = [];
  const props = readingProps(it);
  for (let i = 0; i < props.length; i++) {
    if (props[i].stack || props[i].count || !isValueShape(props[i].shape)) { continue; }
    out.push(props[i].property + '|' + props[i].shape);
  }
  return out;
}
// A plugin row showing the next reading of its item that none of `siblings` (the other members of its group) shows, going on from
// its own reading and wrapping round; the row itself (a copy) when every reading is taken or the item has only one.
export function nextUnusedReading(row: any, siblings: any[], cat: any): any {
  const r = copyRow(row);
  if (r.id !== 'p' || !r.sel) { return r; }
  const it = findItem(cat, r.sel.plugin, r.sel.category, r.sel.item);
  if (!it) { return r; }
  const all = swapReadings(it);
  let at = -1;
  for (let i = 0; i < all.length; i++) { if (all[i].substring(0, all[i].lastIndexOf('|')) === r.sel.property) { at = i; break; } }
  if (at === -1) { return r; }
  const taken: any = {};
  taken[r.sel.property] = true;
  for (let i = 0; i < siblings.length; i++) {
    const o = siblings[i];
    if (!o || o.id !== 'p' || !o.sel || o.sel.plugin !== r.sel.plugin || o.sel.category !== r.sel.category || o.sel.item !== r.sel.item) { continue; }
    if (o.sel.instanceId && r.sel.instanceId && o.sel.instanceId !== r.sel.instanceId) { continue; }
    taken[o.sel.property] = true;
  }
  for (let k = 1; k < all.length; k++) {
    const cand = all[(at + k) % all.length];
    if (!taken[cand.substring(0, cand.lastIndexOf('|'))]) { return applyDetail(r, 'reading', cand, cat); }
  }
  return r;
}
// A new member for a group of `type`, copied from `src` (the member before it): no alarm and no header of its own; for Side by side the
// next reading of a plugin source that the group does not show yet.
export function memberCopy(src: any, type: string, siblings: any[], cat: any): any {
  const c = copyRow(src);
  delete c.alarm; delete c.header; delete c.reveal;
  if (type === 'vstack' && c.id === 'p' && c.sel) {   // Stacked readings of a multi-instance source: the 1st, 2nd, 3rd ... next, by position
    const it = findItem(cat, c.sel.plugin, c.sel.category, c.sel.item);
    if (it && it.m && it.n && it.n.length && c.sel.property !== COUNT_PROPERTY && stackBase(c.sel.property) === '') {
      let top = instancePos(it, c.sel);
      for (let i = 0; i < siblings.length; i++) {
        const o = siblings[i];
        if (!o || o.id !== 'p' || !o.sel || o.sel.plugin !== c.sel.plugin || o.sel.category !== c.sel.category || o.sel.item !== c.sel.item) { continue; }
        const op = instancePos(it, o.sel);
        delete o.sel.instanceId; o.sel.instanceIdx = op;   // the members it follows read by position too
        if (op > top) { top = op; }
      }
      delete c.sel.instanceId; c.sel.instanceIdx = Math.min(top + 1, 999);
      return c;
    }
  }
  return (type === 'hstack' && c.id === 'p') ? nextUnusedReading(c, siblings, cat) : c;
}
// What a dialog for a group member may show: `placement` = the Placement dropdown (a plain row, or member 0 of a vstack / hstack: the
// placement of a group comes from that member; rotate / first members have none), `header` = the Header rows (every member but an
// hstack's members 1.. : only member 0's header is drawn).
export interface DetailOpts { placement: boolean; header: boolean; second?: boolean; groupWith?: boolean; bar?: boolean; centre?: boolean; reveal?: boolean; order?: string[]; }
export function detailRows(row: any, cat: any, defaultFont: number, alarmText?: string, entries?: any[], values?: any, opts?: DetailOpts): any[] {
  if (row.id === ROTATING) { return groupRows(row); }
  const barOk = !!(opts && opts.bar);   // Bar is offered: a plain row or a member of any group but Side by side
  let out = pluginDetailRows(row, cat, values, barOk, opts && opts.order);
  const nr = nativeReadingRow(row, entries);
  if (nr) { out.push(nr); }
  if (row.id !== 'p') {   // a native widget with an icon: Value / Icon only
    const sa = showAsRow(row, [], barOk);
    if (sa) { out.push(sa); }
  }
  if (barOk && gfxCapable(row)) { out = out.concat(gfxRows(row, !!(opts && opts.centre))); }
  else if (barOk && isGraphRow(row)) {
    out.forEach(function(rr: any) { if (rr.key === 'window' || rr.key === 'start' || rr.key === 'wspan') { rr.group = 'time'; } });
    out = out.concat(graphRows(row, !!(opts && opts.centre), graphUnit(row, cat, defaultFont, values)));
  }
  const id = identRow(row);
  if (id) { out.push(id); }
  out = out.concat(unitRows(row));
  const rvOn = !!(opts && opts.reveal);
  if (typeof alarmText === 'string') {   // plain rows and group members (the units of the others are not offered either)
    const ru = revealRow(row, 'unit', rvOn);
    if (ru) { out.push(ru); }
  }
  const f = fontRow(row, defaultFont);
  if (f) { out.push(f); }
  if (iconHeightRow(row)) { out.push(sliderRow('ih', 'Height', 'look', iconHeightMin(row), ICON_H_MAX, iconHeightOf(row))); }
  if (typeof alarmText === 'string') {   // plain rows and group members
    if (!opts || opts.header) {
      out = out.concat(headerRows(row, cat, values));
      const rh = revealRow(row, 'header', rvOn);
      if (rh) { out.push(rh); }
    }
    out = out.concat(alarmRows(row, alarmText, !opts || opts.placement, !!(opts && opts.second)));
  }
  if (opts && opts.groupWith) { out.push(groupWithRow(row)); }
  if (deadSeriesRow(row, cat)) { out = deadSeriesRows(out); }
  return sortByGroup(out);
}
// The rows of a row whose series has no time axis: the note under Reading, and none of the rows that have no effect on it (the
// stored settings stay); of Show as only Icon only and back.
const DEAD_ROWS: string[] = ['fn', 'window', 'start', 'wspan', 'gtsides', 'gtickt', 'gpmax', 'gpmin', 'gvsides', 'gtickv', 'gpwidth', 'grange', 'gorient', 'gstyle', 'glen', 'gthick', 'dp', 'trim', 'afn'];
function deadSeriesRows(rows: any[]): any[] {
  const out: any[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (DEAD_ROWS.indexOf(r.key) !== -1) { continue; }
    if (r.key === 'shape') {
      r.chips = r.chips.filter(function(c: any) { return c.value === 'v' || c.value === 'iconly'; });
      if (r.chips.length < 2) { continue; }
    }
    out.push(r);
  }
  out.push({ key: 'notime', label: '', group: 'what', kind: 'note', text: NO_TIME_NOTE, chips: [] });
  return out;
}
const GRAPH_END_KEYS: string[] = ['gminLo', 'gminHi', 'gmaxLo', 'gmaxHi'];
// A custom value step is in the old reading's unit (the time step stays).
function dropTickV(graph: any): void { if (graph) { delete graph.tickV; } }
// Another reading: its range is in another unit (back to the default), and it may not be drawable as a bar at all.
function retuneGfx(r: any): void {
  if (!r.gfx) { return; }
  delete r.gfx.min; delete r.gfx.max;
  if (r.sel) { dropTickV(r.sel.graph); }
  if (!(r.gfx.kind === 'graph' ? isGraphRow(r) : gfxCapable(r))) { delete r.gfx; }
}
// The bar settings after a change (min / max: blank = the unit default, not a number = unchanged; glen / gthick: a number, rounded and clamped to the
// column's room / to the length, not a number = unchanged; gorient: the new orientation starts at its own default size). `centre` = the centre column
// (the longest bar 186 px; an edge one 93).
function applyGfx(r: any, key: string, value: string, centre: boolean): void {
  const g = r.gfx;
  if (!g || g.kind !== 'bar') { return; }
  if (key === 'gorient') {
    if ((value === 'h') !== !!g.horiz) { delete g.len; delete g.t; }   // rotating: the dimensions become the new orientation's defaults
    if (value === 'h') { g.horiz = true; } else { delete g.horiz; }
  }
  else if (key === 'gstyle') { if (value === 'battery') { g.battery = true; } else { delete g.battery; } }
  else if (key === 'glen' || key === 'gthick') {
    const n = parseNumber(value);
    if (isNaN(n)) { return; }
    if (key === 'glen') {
      g.len = Math.max(GFX_BAR_LEN_MIN, Math.min(barRoom(centre), Math.round(n)));
      if (typeof g.t === 'number' && g.t > g.len) { g.t = Math.max(GFX_BAR_THICK_MIN, g.len); }
    } else {
      g.t = Math.max(GFX_BAR_THICK_MIN, Math.min(Math.min(GFX_BAR_THICK_MAX, barLen(g, centre)), Math.round(n)));
    }
  } else {
    const f = key === 'gmin' ? 'min' : 'max';
    if (String(value).replace(/^\s+|\s+$/g, '') === '') { delete g[f]; }
    else { const n = parseAlarmValue(value); if (n !== null) { g[f] = n; } }
  }
}
// The row after tapping a chip of a detail row.
// A row that changes between a FONT row (number, text) and a SIZE row (icon alone, bar, graph, icon / image reading) takes the default
// of the new kind (31: 2XL Leco 36 for a size row, the column's font for a font row): the font of the old kind is not a size of the new.
// Staying in one kind (Bar <-> Icon only, number <-> text) keeps it. Every change of a row goes through here (the dialog, Group with…).
export function applyDetail(row: any, key: string, value: string, cat: any, centre?: boolean): any {
  const r = applyDetailRaw(row, key, value, cat, centre !== false);
  if (key !== 'font' && sizeOnlyRow(row) !== sizeOnlyRow(r)) { r.font = FONT_DEFAULT; }
  return r;
}
function applyDetailRaw(row: any, key: string, value: string, cat: any, centre: boolean): any {
  const r = copyRow(row);
  if (key === 'font') { r.font = normFont(value); return r; }
  if (key === 'ih') {   // the Height of an icon alone: a number, rounded and clamped to the row's range; the default 25 is stored as none
    const n = parseNumber(value);
    if (!isNaN(n)) { r.ih = Math.max(iconHeightMin(r), Math.min(ICON_H_MAX, Math.round(n))); if (r.ih === ICON_H_DEFAULT) { delete r.ih; } }
    return r;
  }
  if (key === 'gtype') { if (GROUP_TYPES.indexOf(value) !== -1) { r.group = value; } return r; }
  if (key === 'ident') {   // Custom text = the unit position with the user's text (ident 'unit' + unitText); Unit = the widget's own (no text)
    if (value === IDENT_CUSTOM) { r.ident = 'unit'; if (typeof r.unitText !== 'string') { r.unitText = ''; } return r; }
    r.ident = value;
    if (value === 'unit') { delete r.unitText; }
    return r;
  }
  if (key === 'utext') { applyUnit(r, key, value); return r; }
  if (key === 'shape' && value === 'graph') {   // Show as Graph: the series reading becomes a line graph (the icon, if any, stays beside it)
    if (graphCapable(r)) {
      r.sel.shape = 'g';
      r.sel.graph = cleanGraph(r.sel.graph, true);
      delete r.sel.stat;
      delete r.sel.iconProperty;   // a graph has no icon property (cleanSel)
      r.gfx = { kind: 'graph' };
      const gid = resolveIdentOf(r, r.ident);
      if (gid === 'iconly' || gid === 'unit') { r.ident = (gid === 'iconly' && identModesOf(r).indexOf('icon') !== -1) ? 'icon' : 'none'; }   // a new graph starts without a unit (Beside value = Unit shows it)
    }
    return r;
  }
  if (key === 'shape' && r.id === 'p' && r.sel && normShape(r.sel.shape) === 'g') {   // any other form of a graph: back to the statistic
    const sit = findItem(cat, r.sel.plugin, r.sel.category, r.sel.item);
    r.sel.shape = 's';
    r.sel.stat = defaultStat(sit, r.sel.property);
    delete r.sel.graph;
    delete r.gfx;
  }
  if (key === 'shape' && value === 'bar') {   // Show as Bar: the reading becomes a bar (the icon, if any, stays beside it)
    if (gfxCapable(r)) {
      if (!r.gfx) { r.gfx = { kind: 'bar', horiz: true }; }   // a new bar starts horizontal: a thin one under the number
      const id = resolveIdentOf(r, r.ident);
      if (id === 'iconly' || id === 'unit') { r.ident = id === 'unit' ? 'none' : identModesOf(r)[0]; }
    }
    return r;
  }
  if (key === 'shape') { delete r.gfx; }   // any other form: back to a number (or the icon alone)
  if (key === 'gpwidth' && isGraphRow(r)) {   // the graph's Width (gfx.w)
    const n = value === 'auto' ? 0 : parseNumber(value);
    if (!isNaN(n) && r.gfx) { if (n >= 1) { r.gfx.w = Math.max(GFX_GRAPH_W_MIN, Math.min(GFX_GRAPH_W_MAX, Math.round(n))); } else { delete r.gfx.w; } }
    return r;
  }
  if (GRAPH_END_KEYS.indexOf(key) !== -1 && isGraphRow(r)) {   // one bound of the value axis (sel.graph), 'gminLo' .. 'gmaxHi'
    const f = key.substring(1), end = f.substring(0, 3);
    const gr = cleanGraph(r.sel.graph, true);
    if (gr[end] !== undefined) { gr[end + 'Lo'] = gr[end]; gr[end + 'Hi'] = gr[end]; delete gr[end]; }   // a fixed end is both bounds
    if (String(value).replace(/^\s+|\s+$/g, '') === '') { delete gr[f]; }
    else { const n = parseAlarmValue(value); if (n !== null) { gr[f] = n; } }
    r.sel.graph = gr;
    return r;
  }
  if ((key === 'gtsides' || key === 'gvsides') && isGraphRow(r)) {   // toggle one side; not part of the selection (no refetch)
    if (!r.gfx) { r.gfx = { kind: 'graph' }; }
    const on = graphSides(r.gfx);
    if (value.length === 1 && GRAPH_SIDE_ORDER.indexOf(value) !== -1) { setSides(r.gfx, on.indexOf(value) === -1 ? on + value : on.split(value).join('')); }
    return r;
  }
  if ((key === 'gtickt' || key === 'gtickv') && isGraphRow(r)) {   // a tick step: 'auto' / blank = the default; not a step: unchanged
    const gr = cleanGraph(r.sel.graph, true), f = key === 'gtickt' ? 'tickT' : 'tickV';
    const txt = String(value).replace(/^\s+|\s+$/g, '');
    if (txt === '' || txt === 'auto') { delete gr[f]; }
    else {
      const n = key === 'gtickt' ? parseTickTime(txt, tickUnit(gr.hours)) : parseNumber(txt);
      if (n > 0 && n <= 1e9) { gr[f] = n; }
    }
    r.sel.graph = gr;
    return r;
  }
  if (key === 'gmin' || key === 'gmax' || key === 'gorient' || key === 'gstyle' || key === 'glen' || key === 'gthick') { applyGfx(r, key, value, centre); return r; }
  if (key === 'shape' && (value === 'iconly' || value === 'v')) {   // Show as: Icon only / back to the value
    if (value === 'iconly') { if (iconOnlyOffered(r)) { r.ident = 'iconly'; } }
    else if (resolveIdentOf(r, r.ident) === 'iconly') { r.ident = identModesOf(r)[0]; }
    return r;
  }
  if (key === 'nreading') {   // another member of a native group: font and header stay, the rest follows the new id
    const id = parseInt(value, 10);
    if (r.id === 'p' || isNaN(id)) { return r; }
    r.id = id;
    r.ident = resolveIdentOf(r, r.ident);
    retuneGfx(r);
    if (r.alarm && (alarmKind(r) === '' || alarmKind(r) !== alarmKind(row))) { delete r.alarm; }   // not alarmable any more / another kind
    return r;
  }
  if (key === 'rvunit' || key === 'rvhead') { applyReveal(r, key); return r; }
  if (key === 'header' || key === 'hshape' || key === 'hfont' || key === 'htext') { applyHeader(r, key, value, cat); return r; }
  if (key === 'aop' || key === 'afn' || key === 'abool' || key === 'asig' || key === 'arep' || key === 'aclear' || key === 'asig2' || key === 'aclear2') { applyAlarm(r, key, value); return r; }
  const sel = r.sel;
  if (!sel) { return r; }
  if (key === 'wmode') {   // Instance by Name (pinned to the chosen instance) / Position (the Nth the plugin lists now)
    const mit = findItem(cat, sel.plugin, sel.category, sel.item);
    if (!mit || !mit.n || !mit.n.length) { return r; }
    const at = instancePos(mit, sel);
    if (value === 'pos') { delete sel.instanceId; sel.instanceIdx = at; }
    else if (mit.n[at] || mit.n[0]) { const li = mit.n[at] || mit.n[0]; sel.instanceId = li.i; sel.instanceIdx = mit.n[at] ? at : 0; }
  } else if (key === 'which' && value.charAt(0) === '#') {   // by position: the Nth instance
    const n = parseInt(value.substring(1), 10);
    if (n >= 0 && n <= 999) { delete sel.instanceId; sel.instanceIdx = n; }
  } else if (key === 'which') {
    sel.instanceId = value;
    const wit = findItem(cat, sel.plugin, sel.category, sel.item);
    const wi = wit ? instanceIndex(wit, value) : -1;
    if (wi >= 0) { sel.instanceIdx = wi; } else { delete sel.instanceIdx; }
  } else if (key === 'reading' || key === 'shape') {
    if (key === 'shape') {   // another value shape of the same property
      if (!isValueShape(value) || !isValueShape(normShape(sel.shape))) { return r; }
      sel.shape = value;
      if (resolveIdentOf(r, r.ident) === 'iconly') { r.ident = identModesOf(r)[0]; }   // a form chosen: the value is shown again
    } else {
      const k = value.lastIndexOf('|');
      sel.property = value.substring(0, k);
      sel.shape = value.substring(k + 1);
    }
    if (sel.shape === 's') {
      // another series may count in another unit: keep the function, restart the window when the unit differs
      const it = findItem(cat, sel.plugin, sel.category, sel.item);
      const prev = sel.stat;
      const dflt = defaultStat(it, sel.property, prev ? prev.fn : undefined);
      sel.stat = (prev && (prev.unit === 'd') === (dflt.unit === 'd')) ? prev : dflt;
      if (sel.stat.hours > windowMax(it, sel.property) * (dflt.unit === 'd' ? 24 : 1)) { sel.stat = dflt; }
    } else { delete sel.stat; }
    if (sel.shape !== 'g') { delete sel.graph; }
    if (sel.shape !== 't') { delete sel.dfmt; delete sel.week; delete sel.far; }
    if (isBitmapShape(sel.shape) || sel.iconProperty === sel.property) { delete sel.iconProperty; }
    if (!isValueShape(sel.shape) || sel.property2 === sel.property) { delete sel.property2; delete sel.shape2; }
    if (isBitmapShape(sel.shape) || sel.shape === 't' || sel.shape === 'b' || sel.shape === 'x' || sel.shape === 'l') { delete sel.fmt; }
    if (stackBase(sel.property) !== '') {   // a stack covers every instance
      sel.shape = 'i';
      sel.stack = cleanStack(sel.stack);
      delete sel.instanceId; delete sel.instanceIdx; delete sel.property2; delete sel.shape2; delete sel.iconProperty; delete sel.fmt;
    } else { delete sel.stack; }
    if (sel.property === COUNT_PROPERTY) {   // no instance, no second reading / icon / number format
      delete sel.instanceId; delete sel.instanceIdx; delete sel.property2; delete sel.shape2; delete sel.iconProperty; delete sel.fmt;
    } else if (stackBase(sel.property) !== '') {
      // nothing more
    } else if (!sel.instanceId && typeof sel.instanceIdx !== 'number') {   // back from Count: By Position 1st, as a new pick starts
      const cit = findItem(cat, sel.plugin, sel.category, sel.item);
      if (cit && cit.m && cit.n && cit.n.length) { sel.instanceIdx = 0; }
    }
    r.ident = resolveIdentOf(r, r.ident);
    retuneGfx(r);
    if (r.alarm && alarmKind(r) !== alarmKind(row)) { delete r.alarm; }   // a number and an On/Off reading do not share a threshold
  } else if (key === 'dfmt') {
    const id = parseInt(value, 10);
    if (normShape(sel.shape) === 't' && DATE_FORMAT_IDS.indexOf(id) !== -1 && id !== DATE_FORMAT_DEFAULT) { sel.dfmt = id; } else { delete sel.dfmt; }
  } else if (key === 'week') {
    if (normShape(sel.shape) === 't' && value !== 'wd' && WEEK_IDS.indexOf(value) !== -1) { sel.week = value; } else { delete sel.week; }
  } else if (key === 'far') {
    if (normShape(sel.shape) === 't' && value !== 'same' && FAR_IDS.indexOf(value) !== -1) { sel.far = value; } else { delete sel.far; }
  } else if (key === 'fn' && sel.stat) {
    if ((value === 'nth') !== (sel.stat.fn === 'nth')) { delete sel.stat.back; }   // a Value at point and a window start do not carry over
    sel.stat.fn = value;
  } else if ((key === 'window' || key === 'windowstep') && sel.stat && sel.stat.fn === 'nth') {
    // Value at: a signed offset from now, in steps (windowstep, an integer) or in the series' unit (window, "+3" / "-2" /
    // decimals), clamped to -past..last future step; a past point is back = k steps with a window of one step
    const it = findItem(cat, sel.plugin, sel.category, sel.item);
    const days = windowUnit(it, sel.property) === 'd', sh = windowStepHours(it, sel.property);
    const txt = String(value).replace(/^\s*\+/, '');
    const n = key === 'window' ? parseNumber(txt) : (/^\s*-?[0-9]+\s*$/.test(txt) ? parseInt(txt, 10) : NaN);
    if (!isNaN(n)) {
      const off0 = key === 'window' ? Math.round(n * (days ? 24 : 1) / sh) : n;
      const off = Math.max(-seriesPast(it, sel.property), Math.min(windowSteps(it, sel.property) - 1, off0));
      if (off < 0) { sel.stat.back = Math.round(-off * sh * 10000) / 10000; sel.stat.hours = sh; }
      else { delete sel.stat.back; sel.stat.hours = Math.round((off + 1) * sh * 10000) / 10000; }
      if (days) { sel.stat.unit = 'd'; } else { delete sel.stat.unit; }
    }
  } else if ((key === 'window' || key === 'windowstep') && (sel.stat || sel.graph)) {
    const win = sel.stat || sel.graph;
    // window: the window in the series' unit (hours or days, a decimal point allowed), rounded to the closest series step and
    // clamped to 1..series length; windowstep: a slider position (1..steps); not a number: unchanged
    const n = key === 'window' ? parseNumber(value) : (/^\s*[0-9]+\s*$/.test(String(value)) ? parseInt(value, 10) : NaN);
    if (!isNaN(n) && n >= 0) {   // a window is never negative
      const it = findItem(cat, sel.plugin, sel.category, sel.item);
      const days = windowUnit(it, sel.property) === 'd';
      const pos = key === 'window' ? windowPosition(it, sel.property, n * (days ? 24 : 1)) : windowPosition(it, sel.property, n * windowStepHours(it, sel.property));
      win.hours = windowHoursOf(it, sel.property, pos);
      if (sel.stat) { if (days) { sel.stat.unit = 'd'; } else { delete sel.stat.unit; } }
    }
  } else if ((key === 'start' || key === 'startstep') && ((sel.stat && sel.stat.fn !== 'nth') || (normShape(sel.shape) === 'g' && sel.graph))) {
    const win = sel.stat || sel.graph;
    // Start: how far back the window begins, as a slider position (startstep: -past..0 steps) or a number in the series'
    // unit ("6" and "-6" both mean 6 back); clamped to the recorded past; 0 = now removes `back`
    const it = findItem(cat, sel.plugin, sel.category, sel.item);
    const days = windowUnit(it, sel.property) === 'd', sh = windowStepHours(it, sel.property);
    const n = key === 'start' ? parseNumber(value) : (/^\s*-?[0-9]+\s*$/.test(String(value)) ? parseInt(value, 10) : NaN);
    if (!isNaN(n)) {
      const steps = Math.min(seriesPast(it, sel.property), Math.round(Math.abs(n) * (key === 'start' ? (days ? 24 : 1) / sh : 1)));
      if (steps > 0) { win.back = Math.round(steps * sh * 10000) / 10000; } else { delete win.back; }
    }
  } else if ((key === 'stackby' || key === 'stackmax' || key === 'stackdir') && stackBase(sel.property) !== '') {
    const st = cleanStack(sel.stack);
    if (key === 'stackby') { st.by = value; } else if (key === 'stackmax') { st.max = parseInt(value, 10); } else { st.dir = value; }
    sel.stack = cleanStack(st);
  } else if (key === 'refresh') {
    // 'plugin' = the plugin's own interval; 'custom' starts at that interval; digits = a custom number of minutes (clamped 1..240)
    if (value === 'plugin') { delete sel.refresh; }
    else if (value === 'custom') { if (sel.refresh === undefined) { sel.refresh = itemRefreshMin(findItem(cat, sel.plugin, sel.category, sel.item)); } }
    else if (sel.refresh !== undefined) {
      const n = cleanRefreshMin(value);
      if (n !== undefined) { sel.refresh = n; } else if (/^\s*0+\s*$/.test(String(value))) { sel.refresh = 1; }
    }
  } else if (key === 'dp' || key === 'trim') {
    const f: any = sel.fmt || {};
    if (key === 'dp') { if (value === 'auto') { delete f.dp; } else { f.dp = parseInt(value, 10); } }
    else if (value === '0') { delete f.trim; } else { f.trim = parseInt(value, 10); }
    if (f.dp === undefined && f.trim === undefined) { delete sel.fmt; } else { sel.fmt = f; }
  } else if (key === 'icon') {
    if (value === '') {
      delete sel.iconProperty;
      if (r.ident === 'icon' || r.ident === 'iconly') { r.ident = (sel.shape === 'b' || sel.shape === 'x' || sel.shape === 'l') ? 'none' : 'unit'; }
    } else {
      sel.iconProperty = value;
      r.ident = 'icon';
    }
  }
  sel.label = selLabel(sel, cat);
  return r;
}
// Would this row push the distinct plugin selections over the 32 slots? `others` are the
// distinct selections used elsewhere (everything but this row).
// The row's own key carries its icon size (from its font and `defaultFont`), like the allocation's.
export function overLimit(row: any, others: any[], defaultFont?: number): boolean {
  if (row.id !== 'p') { return false; }
  const mine = placedSel(row, (typeof defaultFont === 'number' && !isNaN(defaultFont)) ? defaultFont : -1);
  if (!mine) { return false; }
  const k = selKey(mine);
  for (let i = 0; i < others.length; i++) { if (selKey(others[i]) === k) { return false; } }
  return others.length >= MAX_PLUGIN_SELECTIONS;
}

// ---- the DOM dialog

function esc(s: any): string {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
// Keeps the page behind the dialog still while it is open: the body is pinned (position: fixed
// at the current offset, the technique that also holds in iOS / Android webviews) and the
// scroll position is restored exactly on unlock (idempotent). A touch drag is only allowed
// inside a scroller (.wd-list / .wd-detail / an open .wd-dd-list) that can still move in the drag's direction, so
// the end of the dialog's own scrolling never chains to the page.
function lockPageScroll(doc: any, overlay: any): () => void {
  const win = doc.defaultView;
  const body = doc.body, html = doc.documentElement;
  const x = (win && (win.pageXOffset || 0)) || 0, y = (win && (win.pageYOffset || 0)) || 0;
  const saved = { position: body.style.position, top: body.style.top, left: body.style.left,
    right: body.style.right, width: body.style.width, overflow: body.style.overflow, htmlOverflow: html.style.overflow };
  body.style.position = 'fixed';
  body.style.top = (-y) + 'px';
  body.style.left = (-x) + 'px';
  body.style.right = '0';
  body.style.width = '100%';
  body.style.overflow = 'hidden';
  html.style.overflow = 'hidden';
  let startY = 0;
  function scroller(t: any): any {
    while (t && t !== overlay) {
      if (t.classList && (t.classList.contains('wd-list') || t.classList.contains('wd-detail'))) { return t; }
      // an open dropdown list scrolls itself when it has more options than fit; a short one passes the drag on
      if (t.classList && t.classList.contains('wd-dd-list') && t.scrollHeight > t.clientHeight) { return t; }
      t = t.parentNode;
    }
    return null;
  }
  function onStart(ev: any): void { startY = ev.touches && ev.touches[0] ? ev.touches[0].clientY : 0; }
  function onMove(ev: any): void {
    // A slider owns its drag (touch-action: none on it): cancelling the move here made the thumb stutter or lose the drag.
    if (ev.target && ev.target.classList && ev.target.classList.contains('wd-num-slider')) { return; }
    const sc = scroller(ev.target);
    const y1 = ev.touches && ev.touches[0] ? ev.touches[0].clientY : startY;
    const dy = y1 - startY;   // > 0: the finger moves down = the content wants to scroll up
    if (sc && sc.scrollHeight > sc.clientHeight) {
      if (dy > 0 && sc.scrollTop > 0) { return; }
      if (dy < 0 && sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1) { return; }
    }
    if (ev.cancelable) { ev.preventDefault(); }
  }
  overlay.addEventListener('touchstart', onStart, { passive: true });
  overlay.addEventListener('touchmove', onMove, { passive: false });
  let done = false;
  return function (): void {
    if (done) { return; }
    done = true;
    overlay.removeEventListener('touchstart', onStart);
    overlay.removeEventListener('touchmove', onMove);
    body.style.position = saved.position;
    body.style.top = saved.top;
    body.style.left = saved.left;
    body.style.right = saved.right;
    body.style.width = saved.width;
    body.style.overflow = saved.overflow;
    html.style.overflow = saved.htmlOverflow;
    try { if (win && win.scrollTo) { win.scrollTo(x, y); } } catch (e) { /* no scrolling here */ }
  };
}
// The latest value of a plugin row as the watch would show it ("12.3 °C", "Icon" for an icon reading), from the value the
// phone baked into the catalogue (cat.lv, keyed by the row's selection key): the Reading dropdown's fallback when the live
// request gets no answer. valueOf(row) = the face preview's value of a row (faceValue); the row is asked in the unit
// identifier mode so the unit shows. '' for a non-plugin row, a reading never fetched, empty or without data.
export function lastValueText(row: any, cat: any, def: number, valueOf2: any): string {
  const sel = placedSel(row, def);
  if (!sel) { return ''; }
  const lv = (cat && cat.lv && typeof cat.lv === 'object') ? cat.lv : null;
  const rec = lv ? lv[selKey(sel)] : undefined;
  if (!rec || typeof rec !== 'object' || typeof rec.value !== 'string' || rec.value === '' || rec.value === '--') { return ''; }
  const r: any = {};
  for (const k in row) { if (Object.prototype.hasOwnProperty.call(row, k)) { r[k] = row[k]; } }
  r.ident = 'unit';
  const fv = typeof valueOf2 === 'function' ? valueOf2(r) : null;
  if (!fv) { return ''; }
  if (fv.iconOnly) { return 'Icon'; }
  const unit = fv.tokens ? fv.tokens.map(function(t: any) { return t.frac ? t.top + '/' + t.bot : t.top; }).join(' ')
    : (fv.fraction ? fv.fraction.num + '/' + fv.fraction.den : fv.unit);
  return fv.value + (unit ? ' ' + unit : '');
}
// Opens the sheet on `doc`. p = { title, natives, catalogue, top (EMPTY / Rotating offered),
// current (a row), defaultFont, othersSels, faceValueOf(row) (optional: the face preview's value of a row, the fallback
// of a Reading option's value), fetchReadings(plugin, category, item, done) (optional: asks the phone for the current
// text of every reading of an item, done({instanceId: {property: text}}, instanceCount) -- at once or later, never when there is no
// answer), onDone(row), onLive(row) (optional: the draft as Done would apply it, called ~300 ms after each committed change -- a
// chip, a dropdown pick, a text field's change, a slider's release, never while dragging -- and only when it differs from the last
// one; the page applies it and the watch follows), onCancel() (optional: called by Cancel / backdrop, after an onLive, so the page puts
// the row back and the watch returns to its previous look) }. Cancel / backdrop close without
// calling onDone. Returns { close, overlay }.
// Two steps: 1 = the picker (search + list, full height), 2 = the settings of the picked widget ("source" line with Change ›, the
// rows in sections). An Empty row (a new widget) opens on step 1, every other row on step 2; picking an entry (the only way
// to replace the widget) goes on to step 2. Cancel / Done sit in a fixed footer that also carries the status note.
export function openWidgetDialog(doc: any, p: any): any {
  const cat = p.catalogue || null;
  const entries = buildEntries(p.natives, cat, !!p.top);
  const others: any[] = Array.isArray(p.othersSels) ? p.othersSels : [];
  let row: any = copyRow(p.current);
  if (row.id === 'p') { row.sel.label = row.sel.label || selLabel(row.sel, cat); }
  const gt: string = typeof p.groupType === 'string' ? p.groupType : '';   // the type of the group this row is a member of ('' = none)
  const mi: number = typeof p.memberIndex === 'number' ? p.memberIndex : -1;
  const plain = !!p.top || gt !== '';   // alarms and headers: plain rows and the members of a group
  const canGroup = !!p.top && typeof p.onGroupWith === 'function';   // Group with…: a top-level widget only (not Empty, not a group)
  const detailOpts: DetailOpts = {
    groupWith: false,
    placement: !!p.top || ((gt === 'vstack' || gt === 'hstack') && mi === 0),   // rotate / first members and an hstack's / vstack's members 1.. have none
    header: !!p.top || !(gt === 'hstack' && mi > 0),                             // only member 0's header is drawn in an hstack
    centre: p.column === 'center',                                              // the centre column's graphs default to 72 px, the edges' to 30
    bar: gt !== 'hstack',                                                        // a Side by side member always shows its number
    reveal: !!p.revealOn                                                         // the global "Show units & headers when you wake the watch" setting (the "Only when awake" rows hint when it is off)
  };
  if (!plain || alarmKind(row) === '') { delete row.alarm; }
  if (row.alarm && row.alarm.place && !hasSignals(row.alarm) && !hasSignals(row.alarm.sig2)) { row.alarm.show = true; }   // a placement-only alarm = Signal 1 Show
  // an hstack's members 1.. draw no header: the stored one is set aside while the dialog is open and handed back on Done
  const stashedHeader: any = (!detailOpts.header && row.header) ? row.header : undefined;
  if (!plain || row.id === 0 || !detailOpts.header) { delete row.header; }   // (a placement the type cannot show stays as stored: a migrated "first" member may carry one)
  // Drafts: what a switch of the reading / kind / source cannot keep stays here until Done (switching back restores it).
  const origRow: any = copyRow(row);     // the widget as the dialog opened
  let replaced = false;                  // another entry was picked in the picker over a widget that existed
  let pickedSig = '', pickedEntry: any = null, pickedPrev: any = null;   // the plugin entry just picked, as picked (live answers may move its default reading)
  const heldAlarms: any = {};            // alarm kind -> the alarm a switch to a reading of another kind set aside
  let heldHeader: any = null;            // a header the new reading cannot show
  let heldIdent = 'icon';                // ...and its Beside value
  let heldIcon = '';                     // the icon property of a statistic switched to Graph (a graph has none)
  let heldStat: any = null;              // the statistic of a series row switched to Graph: Statistic restores it
  let heldGraph: any = null;             // {graph, w, sides}: the graph settings of a row switched back to the statistic (or bar): Graph restores them
  const heldFonts: any = {};             // 'font' | 'size' -> the font the row had as that kind of row (number / text, or a size row) before it crossed to the other
  let heldGfx: any = null;               // the bar settings of a row switched back to a number (or to a reading with no bar): Bar restores them
  const heldDims: any = {};              // 'h' | 'v' -> the {len, t} the bar had in that orientation before it was rotated: rotating back before Done restores them
  let alarmText = row.alarm ? String(row.alarm.value) : '';
  let query = '';
  let openDd = '';   // key of the open dropdown row ('' = none); at most one
  let step = row.id === 0 ? 1 : 2;   // 1 = the picker, 2 = the settings
  let secondOpen = !!(row.alarm && row.alarm.sig2);   // the Second alert row
  let groupMsg = '';                 // why Group with… was refused ('' = nothing to say)
  const overlay = doc.createElement('div');
  overlay.className = 'wd-overlay';
  overlay.innerHTML =
    '<div class="wd-sheet wd-s' + step + '" role="dialog" aria-label="' + esc(p.title || 'Widget') + '">' +
    '<div class="wd-head"><span class="wd-title">' + esc(p.title || 'Widget') + '</span></div>' +
    '<input type="text" class="wd-search" placeholder="search…" aria-label="Search widgets" autocomplete="off">' +
    '<div class="wd-list" role="listbox"></div>' +
    '<div class="wd-src"><span class="wd-src-lbl"></span><button type="button" class="wd-change">Change ›</button></div>' +
    '<div class="wd-detail"><div class="wd-rows"></div></div>' +
    '<div class="wd-foot"><div class="wd-note"></div><div class="wd-btns"><button type="button" class="wd-cancel">Cancel</button>' +
    '<button type="button" class="wd-done">Done</button></div></div>' +
    '</div>';
  doc.body.appendChild(overlay);
  const unlock = lockPageScroll(doc, overlay);
  const listEl = overlay.querySelector('.wd-list');
  const noteEl = overlay.querySelector('.wd-note');
  const rowsEl = overlay.querySelector('.wd-rows');
  const doneEl = overlay.querySelector('.wd-done');
  const sheetEl = overlay.querySelector('.wd-sheet');
  const srcEl = overlay.querySelector('.wd-src-lbl');

  // ---- the Reading dropdown's values: one request per item shown (the phone answers for all its instances and readings)
  const readings: any = {};     // 'plugin|category|item' -> {instanceId: {property: text}}
  const counts: any = {};       // 'plugin|category|item' -> the number of instances now
  const asked: any = {};
  let ensuring = false;
  function readingsKey(sel: any): string { return (sel.plugin || '') + '|' + sel.category + '|' + sel.item; }
  function ensureReadings(): void {
    if (row.id !== 'p' || !row.sel.plugin || typeof p.fetchReadings !== 'function' || !findItem(cat, row.sel.plugin, row.sel.category, row.sel.item)) { return; }
    const key = readingsKey(row.sel);
    if (asked[key]) { return; }
    asked[key] = true;
    ensuring = true;
    try {
      p.fetchReadings(row.sel.plugin, row.sel.category, row.sel.item, function(map: any, count?: any): void {
        if (!map || typeof map !== 'object') { return; }
        readings[key] = map;
        if (typeof count === 'number' && count >= 0) { counts[key] = count; }
        if (pickedSig !== '' && JSON.stringify(row) === pickedSig && deadSeriesRow(row, cat)) {   // just picked, untouched: its default turned out unusable
          row = rowForEntry(pickedEntry, pickedPrev, cat);
          pickedSig = JSON.stringify(row);
        }
        if (!ensuring && overlay.parentNode) { renderLive(); }
      });
    } catch (e) { /* no live channel: names only */ }
    ensuring = false;
  }
  // A live answer redraws the settings under the user's hands: the focused field keeps its typed text, focus and cursor; while a
  // slider is dragged the redraw waits for its release.
  let dragging = false, stale = false;
  function renderLive(): void {
    if (step !== 2) { return; }
    if (dragging) { stale = true; return; }
    const a: any = doc.activeElement;
    let sel = '', value = '', from: any = null, to: any = null;
    if (a && a.tagName === 'INPUT' && rowsEl.contains(a)) {
      const cls = String(a.className).split(' ')[0];
      const key = a.getAttribute('data-row'), field = a.getAttribute('data-field');
      sel = '.' + cls + (key ? '[data-row="' + key + '"]' : '') + (field ? '[data-field="' + field + '"]' : '');
      value = a.value;
      try { from = a.selectionStart; to = a.selectionEnd; } catch (e) { /* a slider has none */ }
    }
    renderDetail();
    const b: any = sel !== '' ? rowsEl.querySelector(sel) : null;
    if (b) {
      b.value = value;
      b.focus();
      if (from !== null && b.setSelectionRange) { try { b.setSelectionRange(from, to); } catch (e) { /* not a text field */ } }
    }
  }
  // {property: text} for the shown instance (the chosen one, else the one at its position, else the first), the
  // catalogue's last value standing in for the current reading when the phone gave none.
  function readingValues(): any {
    if (row.id !== 'p') { return null; }
    const sel = row.sel;
    const map = readings[readingsKey(sel)];
    let vals: any = null;
    const cnt = counts[readingsKey(sel)];
    if (map) {
      const it = findItem(cat, sel.plugin, sel.category, sel.item);
      const list = (it && Array.isArray(it.n)) ? it.n : [];
      const keys = Object.keys(map);
      let id = '';
      if (sel.instanceId && map[sel.instanceId]) { id = sel.instanceId; }
      else if (list.length) {
        const at = (typeof sel.instanceIdx === 'number' && sel.instanceIdx > 0) ? sel.instanceIdx : 0;
        const li = list[Math.min(at, list.length - 1)];
        if (li && map[li.i]) { id = li.i; }
      }
      if (id === '' && keys.length) { id = keys[0]; }
      if (id !== '' && map[id] && typeof map[id] === 'object') { vals = map[id]; }
    }
    if (typeof cnt === 'number') {   // the instance count (Count reading): the same for every instance
      const withCount: any = {};
      if (vals) { for (const k in vals) { if (Object.prototype.hasOwnProperty.call(vals, k)) { withCount[k] = vals[k]; } } }
      withCount[COUNT_PROPERTY] = String(cnt);
      vals = withCount;
    }
    if (!vals || typeof vals[sel.property] !== 'string') {
      const last = lastValueText(row, cat, p.defaultFont, p.faceValueOf);
      if (last !== '') {
        const merged: any = {};
        if (vals) { for (const k in vals) { if (Object.prototype.hasOwnProperty.call(vals, k)) { merged[k] = vals[k]; } } }
        merged[sel.property] = last;
        vals = merged;
      }
    }
    return vals;
  }

  // A switch of the reading / kind (structural keys): what the row lost goes into the drafts, what it can show again comes back.
  function keepDrafts(prev: any): void {
    if (prev.alarm && !row.alarm) { heldAlarms[alarmKind(prev)] = prev.alarm; }
    if (!row.alarm) {
      const k = alarmKind(row);
      if (plain && k !== '' && heldAlarms[k]) {
        row.alarm = JSON.parse(JSON.stringify(heldAlarms[k]));
        delete heldAlarms[k];
        if (row.alarm.sig2) { secondOpen = true; }
      }
    }
    if (prev.header && !row.header) { heldHeader = prev.header; }
    if (!row.header && heldHeader && detailOpts.header) {
      carryHeader(row, { header: heldHeader }, cat);
      if (row.header) { heldHeader = null; }
    }
  }
  // The same widget and reading (a native id, or a plugin item's instance, reading and shape).
  function sameReading(a: any, b: any, anyInstance?: boolean): boolean {
    if (a.id !== b.id) { return false; }
    if (a.id !== 'p') { return true; }
    return (a.sel.plugin || '') === (b.sel.plugin || '') && a.sel.category === b.sel.category && a.sel.item === b.sel.item &&
      (anyInstance || (a.sel.instanceId || '') === (b.sel.instanceId || '')) && a.sel.property === b.sel.property && normShape(a.sel.shape) === normShape(b.sel.shape);
  }
  // A row that crossed between a font row and a size row has the default of its new kind (31), or the font it had as that kind
  // earlier in this dialog (switching back restores it).
  function noteFontKind(prev: any): void {
    const a = sizeOnlyRow(prev), b = sizeOnlyRow(row);
    if (a === b) { return; }
    heldFonts[a ? 'size' : 'font'] = prev.font;
    const back = heldFonts[b ? 'size' : 'font'];
    row.font = back !== undefined ? back : FONT_DEFAULT;
  }
  // A Height other than the default is a record of the watch's 16: refused (with the note) when the page is full and this row has none yet.
  function ihRefused(value: string): boolean {
    const n = parseNumber(value);
    if (isNaN(n) || cleanIh(row) !== undefined || Math.round(n) === ICON_H_DEFAULT) { return false; }
    if (typeof p.othersBars === 'number' && p.othersBars >= GFX_MAX_BARS) {
      groupMsg = 'At most ' + GFX_MAX_BARS + ' bars, graphs and icon heights fit; remove one first.';
      updateStatus();
      const sl = rowsEl.querySelector('.wd-num-slider[data-row="ih"]'), tf = rowsEl.querySelector('.wd-num-val[data-row="ih"]');
      if (sl) { sl.value = String(iconHeightOf(row)); }
      if (tf) { tf.value = String(iconHeightOf(row)); }
      return true;
    }
    return false;
  }
  function applyKey(key: string, value: string): void {
    const prev = row;
    if (key === 'shape' && (value === 'bar' || value === 'graph') && !row.gfx && (gfxCapable(row) || isGraphRow(row)) && typeof p.othersBars === 'number' && p.othersBars >= GFX_MAX_BARS) {
      groupMsg = 'At most ' + GFX_MAX_BARS + ' bars and graphs fit; remove one first.';
      return;
    }
    row = applyDetail(row, key, value, cat, !!detailOpts.centre);
    if (key !== 'font') { noteFontKind(prev); }
    if (key === 'gorient' && prev.gfx && row.gfx && prev.gfx.kind === 'bar' && !!prev.gfx.horiz !== !!row.gfx.horiz) {   // rotated: the old orientation's size is kept until Done, the new one starts at its own (or at what it had)
      heldDims[prev.gfx.horiz ? 'h' : 'v'] = { len: prev.gfx.len, t: prev.gfx.t };
      const back = heldDims[row.gfx.horiz ? 'h' : 'v'];
      if (back) { if (back.len !== undefined) { row.gfx.len = back.len; } if (back.t !== undefined) { row.gfx.t = back.t; } }
    }
    if (prev.gfx && prev.gfx.kind === 'bar' && (!row.gfx || row.gfx.kind !== 'bar')) { heldGfx = prev.gfx; }
    if (key === 'reading' || key === 'nreading') {
      if (heldGfx) { delete heldGfx.min; delete heldGfx.max; }
      heldStat = null;
      if (heldGraph) {
        ['min', 'max', 'minLo', 'minHi', 'maxLo', 'maxHi'].forEach(function(f: string) { delete heldGraph.graph[f]; });
        dropTickV(heldGraph.graph);
      }
    }
    if (key === 'shape' && value === 'bar' && row.gfx && heldGfx && (!prev.gfx || prev.gfx.kind === 'graph')) { row.gfx = heldGfx; heldGfx = null; }
    // Statistic <-> Graph: the settings of the mode left stay in the drafts until Done
    if (key === 'shape' && row.id === 'p' && prev.id === 'p') {
      const was = normShape(prev.sel.shape), now = normShape(row.sel.shape);
      if (was === 's' && now === 'g' && prev.sel.stat) { heldStat = prev.sel.stat; heldIcon = prev.sel.iconProperty || ''; heldIdent = prev.ident; }
      if (now === 'g' && was !== 'g' && heldGraph) {
        row.sel.graph = heldGraph.graph;
        if (heldGraph.w && row.gfx) { row.gfx.w = heldGraph.w; }
        if (heldGraph.sides !== undefined && row.gfx) { row.gfx.sides = heldGraph.sides; }
        heldGraph = null;
      }
      if (was === 'g' && now !== 'g') {
        heldGraph = { graph: prev.sel.graph, w: prev.gfx && prev.gfx.w, sides: prev.gfx && prev.gfx.sides };
        if (heldStat && now === 's') { row.sel.stat = heldStat; heldStat = null; if (heldIcon) { row.sel.iconProperty = heldIcon; row.ident = heldIdent; } heldIcon = ''; }
      }
    }
    if (key === 'reading' || key === 'shape' || key === 'nreading') { keepDrafts(prev); }
  }
  // The footer note about what Done will drop ('' = nothing).
  function lossNote(): string {
    let a: boolean, h: boolean;
    if (replaced) {
      a = !!origRow.alarm;
      h = !!origRow.header && !row.header;
      if (!a && !h) { return ''; }
      return 'Replacing the widget removes its ' + (a && h ? 'alarm and header' : (a ? 'alarm' : 'header'));
    }
    let any = false;
    for (const k in heldAlarms) { if (Object.prototype.hasOwnProperty.call(heldAlarms, k)) { any = true; } }
    a = any && !row.alarm;
    h = !!heldHeader && !row.header;
    if (!a && !h) { return ''; }
    return (a && h ? 'Alarm and header' : (a ? 'Alarm' : 'Header')) + ' will be removed';
  }

  // Live preview: each committed change goes to onLive after LIVE_MS of quiet (the row as Done would hand it over; nothing while the
  // draft is incomplete or no widget is picked), once per distinct row; Cancel hands the page onCancel when any was sent.
  const LIVE_MS = 300;
  const liveWin: any = doc.defaultView || (typeof window !== 'undefined' ? window : null);
  let liveTimer: any = null;
  let liveSig = '';                     // the row last handed to onLive (at first: the row as it opened)
  let liveSent = false;
  function liveStop(): void {
    if (liveTimer !== null && liveWin) { liveWin.clearTimeout(liveTimer); }
    liveTimer = null;
  }
  function liveNow(): void {
    liveTimer = null;
    if (!overlay.parentNode || step !== 2 || doneEl.hasAttribute('disabled')) { return; }
    const r = result();
    const sig = JSON.stringify(r);
    if (sig === liveSig) { return; }
    liveSig = sig;
    liveSent = true;
    if (p.onLive) { p.onLive(r); }
  }
  function liveSoon(): void {
    if (typeof p.onLive !== 'function' || !liveWin) { return; }
    liveStop();
    liveTimer = liveWin.setTimeout(liveNow, LIVE_MS);
  }
  function close(): void {
    liveStop();
    if (overlay.parentNode) { overlay.parentNode.removeChild(overlay); }
    unlock();
  }
  // Cancel / backdrop: close; what the live preview applied is taken back.
  function cancel(): void {
    const undo = liveSent;
    close();
    if (undo && p.onCancel) { p.onCancel(); }
  }

  function renderList(): void {
    const shown = filterEntries(entries, query);
    let html = '';
    for (let i = 0; i < shown.length; i++) {
      const e = shown[i];
      const cur = entryMatches(e, row);
      html += '<div class="wd-item' + (cur ? ' wd-cur' : '') + '" role="option" data-key="' + esc(e.key) + '"' +
        (cur ? ' aria-selected="true"' : '') + '><span class="wd-mark">' + (cur ? '●' : '') + '</span>' +
        '<span class="wd-lbl">' + esc(e.label) + '</span>' +
        (e.kind === 'plugin' || e.members ? '<span class="wd-more">›</span>' : '') + '</div>';
    }
    if (shown.length === 0) { html = '<div class="wd-none">No match</div>'; }
    listEl.innerHTML = html;
  }
  function renderDetail(): void {
    if (!row.alarm) { alarmText = ''; }
    else if (row.alarm.value !== null && parseAlarmValue(alarmText) !== row.alarm.value) { alarmText = String(row.alarm.value); }
    ensureReadings();
    detailOpts.second = secondOpen;
    detailOpts.groupWith = canGroup && row.id !== 0 && row.id !== ROTATING;
    detailOpts.order = (row.id === 'p' && row.sel.plugin && readings[readingsKey(row.sel)]) ? Object.keys(readings[readingsKey(row.sel)]) : undefined;
    const rows = detailRows(row, cat, p.defaultFont, plain ? alarmText : undefined, entries, readingValues(), detailOpts);
    let html = '';
    let lastGroup = '';
    srcEl.textContent = sourceLabel();
    if (openDd !== '') {
      let still = false;
      for (let i = 0; i < rows.length; i++) { if (rows[i].key === openDd && rows[i].kind === 'dropdown') { still = true; } }
      if (!still) { openDd = ''; }
    }
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].group !== lastGroup) {
        lastGroup = rows[i].group;
        html += '<div class="wd-grp" data-group="' + lastGroup + '">' + esc(GROUP_LABEL[lastGroup] || lastGroup) + '</div>';
      }
      if (rows[i].kind === 'caption') {   // a line of text under the rows above (the time span's resulting window)
        html += '<div class="wd-drow wd-cap-row" data-row="' + rows[i].key + '"><div class="wd-hint wd-span-cap">' + esc(rows[i].text) + '</div></div>';
        continue;
      }
      if (rows[i].kind === 'note') {
        html += '<div class="wd-drow wd-cap-row" data-row="' + rows[i].key + '"><div class="wd-hint">' + esc(rows[i].text) + '</div></div>';
        continue;
      }
      if (rows[i].kind === 'link') {
        html += '<div class="wd-drow wd-link-row" data-row="' + rows[i].key + '"><button type="button" class="wd-link">' + esc(rows[i].text) + '</button></div>';
        continue;
      }
      html += '<div class="wd-drow" data-row="' + rows[i].key + '"><span class="wd-dlbl">' + esc(rows[i].label) +
        '</span><div class="wd-chips">';
      if (rows[i].kind === 'dropdown') {
        const opts = rows[i].options;
        const isOpen = rows[i].key === openDd;
        let curLabel = '';
        for (let c = 0; c < opts.length; c++) { if (opts[c].on) { curLabel = opts[c].label; break; } }
        html += '<button type="button" class="wd-dd' + (isOpen ? ' wd-open' : '') + '" aria-haspopup="listbox" aria-expanded="' +
          (isOpen ? 'true' : 'false') + '"><span class="wd-dd-cur">' + esc(curLabel) + '</span><span class="wd-dd-arrow">' +
          (isOpen ? '▴' : '▾') + '</span></button>';
        if (isOpen) {
          html += '<div class="wd-dd-list" role="listbox" aria-label="' + esc(rows[i].label) + '">';
          for (let c = 0; c < opts.length; c++) {
            html += '<div class="wd-opt' + (opts[c].on ? ' wd-sel' : '') + '" role="option" tabindex="0" data-val="' + esc(opts[c].value) + '"' +
              (opts[c].on ? ' aria-selected="true"' : '') + '><span class="wd-mark">' + (opts[c].on ? '●' : '') + '</span>' +
              '<span class="wd-lbl">' + esc(opts[c].label) + '</span></div>';
          }
          html += '</div>';
        }
      }
      if (rows[i].kind === 'text') {
        html += '<input type="text" class="wd-htext-val" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="' + esc(rows[i].label) +
          '" data-row="' + esc(rows[i].key) + '" value="' + esc(rows[i].text) + '"><span class="wd-unit wd-htext-count">' + esc(rows[i].count) + '</span>' +
          '<div class="wd-hint wd-htext-warn"' + (rows[i].warn === '' ? ' hidden' : '') + '>' + esc(rows[i].warn) + '</div>';
      }
      if (rows[i].input) {
        html += '<input type="text" class="wd-alarm-val" inputmode="decimal" autocomplete="off" aria-label="Alarm value" value="' +
          esc(rows[i].text) + '">' + (rows[i].unit !== '' ? '<span class="wd-unit">' + esc(rows[i].unit) + '</span>' : '');
      }
      if (rows[i].fields) {   // Range (or a graph's Max / Min): fields on one line, the unit after them
        for (let f = 0; f < rows[i].fields.length; f++) {
          const fd = rows[i].fields[f];
          html += (fd.label !== '' ? '<span class="wd-unit">' + esc(fd.label) + '</span>' : '') + '<input type="text" class="wd-gfx-val" inputmode="' + (fd.inputmode || 'decimal') + '" autocomplete="off" aria-label="' +
            esc(fd.aria || fd.label) + '" data-row="' + esc(rows[i].key) + '" data-field="' + esc(fd.id) + '" placeholder="' + esc(fd.placeholder) + '" value="' + esc(fd.text) + '">';
        }
        if (rows[i].unit !== '') { html += '<span class="wd-unit">' + esc(rows[i].unit) + '</span>'; }
      }
      if (rows[i].number) {
        if (rows[i].slider) {
          html += '<input type="range" class="wd-num-slider" aria-label="' + esc(rows[i].label) + ' (steps)" data-row="' + esc(rows[i].key) +
            '" min="' + rows[i].slider.min + '" max="' + rows[i].slider.max + '" step="1" value="' + rows[i].slider.value + '">';
        }
        html += '<input type="text" class="wd-num-val" inputmode="' + (rows[i].slider ? 'decimal' : 'numeric') + '" autocomplete="off" aria-label="' + esc(rows[i].label) +
          '" data-row="' + esc(rows[i].key) + '"' + (rows[i].placeholder !== undefined ? ' placeholder="' + esc(rows[i].placeholder) + '"' : '') + ' value="' + esc(rows[i].text) + '"><span class="wd-unit">' + esc(rows[i].unit) +
          (rows[i].caption !== undefined || rows[i].norange ? '' : ' (' + (rows[i].min !== undefined ? rows[i].min : 1) + '..' + rows[i].max + ')') + '</span>';
        // a signed row (Start / Point): the position in words ("now", "-2 h") with the range under the slider, not beside the field
        if (rows[i].caption !== undefined) {
          html += '<div class="wd-hint"><span class="wd-num-cap" data-row="' + esc(rows[i].key) + '">' + esc(rows[i].caption) + '</span> (' +
            esc(rows[i].min) + '..' + esc(rows[i].max) + ' ' + esc(rows[i].unit) + ')</div>';
        }
      }
      for (let c = 0; c < rows[i].chips.length; c++) {
        const ch = rows[i].chips[c];
        html += '<button type="button" class="wd-chip' + (rows[i].multi ? ' wd-multi' : '') + (ch.on ? ' wd-on' : '') + '" data-val="' + esc(ch.value) + '"' +
          (rows[i].multi ? ' role="checkbox" aria-checked="' + (ch.on ? 'true' : 'false') + '"' : '') + (ch.off ? ' disabled' : '') +
          '>' + esc(ch.label) + '</button>';
      }
      if ((rows[i].key === 'refresh' || rows[i].key === 'gtype' || rows[i].key === 'arep' || rows[i].key === 'gwith' || rows[i].key === 'rvunit' || rows[i].key === 'rvhead' || rows[i].key === 'gtickt' || rows[i].key === 'gtickv' || rows[i].key === 'gpmin') && rows[i].hint) { html += '<div class="wd-hint">' + esc(rows[i].hint) + '</div>'; }
      html += '</div></div>';
    }
    rowsEl.innerHTML = html;
    if (openDd !== '') {
      const dl = rowsEl.querySelector('.wd-dd-list');
      const cur = dl ? dl.querySelector('.wd-sel') : null;
      if (cur && dl) { dl.scrollTop = Math.max(0, cur.offsetTop + cur.offsetHeight / 2 - dl.clientHeight / 2); }   // the selected item in the middle of the list
      if (dl && dl.scrollIntoView) { dl.scrollIntoView({ block: 'nearest' }); }
    }
    updateStatus();
  }
  // The note line and the Done button: the plugin / slot-limit notes, an incomplete alarm.
  function updateStatus(): void {
    if (step === 1) {   // the picker: nothing to confirm until a widget is picked (which goes on to the settings)
      noteEl.textContent = 'Pick a widget' + (row.id === 0 ? '.' : ' (Cancel keeps the current one).');
      noteEl.className = 'wd-note wd-note-on';
      doneEl.setAttribute('disabled', 'disabled');
      return;
    }
    let note = groupMsg;
    if (row.id === 'p' && !pluginAvailable(row.sel, cat)) { note = (row.sel.label || selLabel(row.sel, cat)) + ': plugin not available'; }
    const over = overLimit(row, others, p.defaultFont);
    if (over) { note = 'At most ' + MAX_PLUGIN_SELECTIONS + ' different plugin readings fit in the lists; remove one first.'; }
    const incomplete = alarmInvalid(row);
    if (incomplete !== '' && !over) { note = incomplete; }
    if (note === '') { note = lossNote(); }
    noteEl.textContent = note;
    noteEl.className = 'wd-note' + (note !== '' ? ' wd-note-on' : '') + (over || incomplete !== '' || groupMsg !== '' ? ' wd-note-bad' : '');
    if (over || incomplete !== '') { doneEl.setAttribute('disabled', 'disabled'); } else { doneEl.removeAttribute('disabled'); }
  }
  // The source line of step 2: the picker entry of the widget ("WEATHER Weather: Location"; a native category: its word).
  function sourceLabel(): string {
    for (let i = 0; i < entries.length; i++) {
      if (entryMatches(entries[i], row)) { return entries[i].label; }
    }
    return row.id === 'p' ? (row.sel.label || selLabel(row.sel, cat)) : '';
  }
  function showStep(n: number): void {
    step = n;
    sheetEl.className = 'wd-sheet wd-s' + n;
    openDd = '';
    if (n === 1) {
      renderList();
      updateStatus();
      const ce = listEl.querySelector('.wd-cur');
      if (ce && ce.scrollIntoView) { ce.scrollIntoView({ block: 'center' }); }
    } else { renderDetail(); }
  }
  renderList();
  renderDetail();
  updateStatus();
  liveSig = JSON.stringify(result());
  const curEl = listEl.querySelector('.wd-cur');
  if (step === 1 && curEl && curEl.scrollIntoView) { curEl.scrollIntoView({ block: 'center' }); }

  // The finished row for onDone: a hidden header (an hstack's member 1..) is handed back as it was.
  function result(): any {
    const r = copyRow(row);
    if (r.id === 'p' && r.sel && r.sel.graph) {
      r.sel.graph = cleanGraph(r.sel.graph);   // the typed bounds put in order
      dropIdleAlarmFn(r, r.sel);
    }
    if (stashedHeader && !replaced) { r.header = JSON.parse(JSON.stringify(stashedHeader)); }
    const rv = cleanReveal(r.reveal, r);   // only what still exists (a unit shown, a header set)
    if (rv) { r.reveal = rv; } else { delete r.reveal; }
    if (typeof r.unitText === 'string') { const ut = cleanUnitText(r.unitText); if (ut !== '') { r.unitText = ut; } else { delete r.unitText; } }   // a custom unit left empty is Auto
    return r;
  }
  // Group with… <type>: this widget becomes member 1 of a new group in its slot (the list builds it; it may refuse, with a note).
  function groupWith(type: string): void {
    if (doneEl.hasAttribute('disabled')) { return; }   // an incomplete alarm / the plugin limit: the note says why
    const msg = typeof p.canGroupWith === 'function' ? p.canGroupWith(result(), type) : '';
    if (msg) { groupMsg = msg; updateStatus(); return; }
    const r = result();
    close();
    p.onGroupWith(r, type);
  }

  overlay.addEventListener('click', function(ev: any) {
    let t = ev.target;
    groupMsg = '';
    if (t === overlay) { cancel(); return; }
    while (t && t !== overlay && !(t.classList && (t.classList.contains('wd-item') || t.classList.contains('wd-opt') || t.tagName === 'BUTTON'))) { t = t.parentNode; }
    // any tap other than on a dropdown field / option collapses an open dropdown
    const wasOpen = openDd !== '';
    const onDd = !!t && t !== overlay && t.classList && (t.classList.contains('wd-dd') || t.classList.contains('wd-opt'));
    if (wasOpen && !onDd) { openDd = ''; }
    if (!t || t === overlay) { if (wasOpen) { renderDetail(); } return; }
    if (t.classList.contains('wd-dd')) {
      const key = t.parentNode.parentNode.getAttribute('data-row');
      openDd = (openDd === key) ? '' : key;
      renderDetail();
      return;
    }
    if (t.classList.contains('wd-opt')) {
      const key = t.parentNode.parentNode.parentNode.getAttribute('data-row');
      openDd = '';
      applyKey(key, t.getAttribute('data-val'));
      renderDetail();
      liveSoon();
      return;
    }
    if (t.classList.contains('wd-cancel')) { cancel(); return; }
    if (t.classList.contains('wd-change')) { showStep(1); return; }
    if (t.classList.contains('wd-link')) {
      if (t.parentNode.getAttribute('data-row') === 'asig2add') { secondOpen = true; renderDetail(); }
      return;
    }
    if (t.classList.contains('wd-done')) {
      if (t.hasAttribute('disabled')) { return; }
      const done = result();
      close();   // (also drops a pending live preview: Done hands the row over itself)
      if (p.onDone) { p.onDone(done); }
      return;
    }
    if (t.classList.contains('wd-item')) {
      if (step !== 1) { return; }   // only the picker replaces the widget: a stray tap on the settings page does nothing
      const key = t.getAttribute('data-key');
      for (let i = 0; i < entries.length; i++) {
        if (entries[i].key === key) {
          if (!entryMatches(entries[i], row)) {
            const prevRow = copyRow(row);
            if (replaced) { if (origRow.header) { prevRow.header = JSON.parse(JSON.stringify(origRow.header)); } else { delete prevRow.header; } }   // the header it had before any pick
            row = rowForEntry(entries[i], prevRow, cat);
            pickedEntry = entries[i];
            pickedPrev = prevRow;
            pickedSig = entries[i].kind === 'plugin' ? JSON.stringify(row) : '';
            noteFontKind(prevRow);
            replaced = origRow.id !== 0;
            if (replaced && sameReading(row, origRow, true)) {   // picked the widget it was: its alarm is not lost after all
              if (row.id === 'p') {   // and its instance (by name or by position) is the one it had
                delete row.sel.instanceId; delete row.sel.instanceIdx;
                if (origRow.sel.instanceId) { row.sel.instanceId = origRow.sel.instanceId; }
                if (typeof origRow.sel.instanceIdx === 'number') { row.sel.instanceIdx = origRow.sel.instanceIdx; }
              }
              if (origRow.alarm) { row.alarm = JSON.parse(JSON.stringify(origRow.alarm)); }
              replaced = false;
            }
            for (const k in heldAlarms) { if (Object.prototype.hasOwnProperty.call(heldAlarms, k)) { delete heldAlarms[k]; } }
            heldHeader = null; heldGfx = null; delete heldDims.h; delete heldDims.v; heldStat = null; heldGraph = null; heldIcon = ''; heldIcon = '';
            secondOpen = !!(row.alarm && row.alarm.sig2);
          }
          break;
        }
      }
      renderList();
      showStep(2);
      liveSoon();
      return;
    }
    if (t.classList.contains('wd-chip') && !t.hasAttribute('disabled')) {
      if (step !== 2) { return; }
      const drow = t.parentNode.parentNode;
      if (drow.getAttribute('data-row') === 'gwith') { groupWith(t.getAttribute('data-val')); return; }
      applyKey(drow.getAttribute('data-row'), t.getAttribute('data-val'));
      renderDetail();
      liveSoon();
    }
  });
  overlay.addEventListener('keydown', function(ev: any) {
    if (openDd === '') { return; }
    if (ev.key === 'Escape') { openDd = ''; renderDetail(); ev.stopPropagation(); return; }
    const t = ev.target;
    if ((ev.key === 'Enter' || ev.key === ' ') && t && t.classList && t.classList.contains('wd-opt')) {
      ev.preventDefault();
      t.click();
    }
  });
  overlay.addEventListener('input', function(ev: any) {
    // The number rows (Window / Start / Point): each slider and field carries its row key (data-row), so the handlers act on
    // that row only; after a change every number row's field, caption and (but the one being dragged) slider follow.
    const numSync = function(skip: any) {
      const rr = detailRows(row, cat, p.defaultFont, plain ? alarmText : undefined, entries, undefined, detailOpts);
      for (let i = 0; i < rr.length; i++) {
        if (rr[i].kind === 'caption') {
          const sc = rowsEl.querySelector('.wd-span-cap');
          if (sc) { sc.textContent = rr[i].text; }
          continue;
        }
        if (rr[i].key === 'gtickt') {   // the default time step follows the span
          const ph = rowsEl.querySelector('.wd-gfx-val[data-row="gtickt"]');
          if (ph) { ph.setAttribute('placeholder', rr[i].fields[0].placeholder); }
        }
        if (!rr[i].number) { continue; }
        const k = esc(rr[i].key);
        const tf = rowsEl.querySelector('.wd-num-val[data-row="' + k + '"]');
        const sl = rowsEl.querySelector('.wd-num-slider[data-row="' + k + '"]');
        const cp = rowsEl.querySelector('.wd-num-cap[data-row="' + k + '"]');
        if (tf && tf !== skip) { tf.value = rr[i].text; }
        if (sl && rr[i].slider) {   // the range may follow another row (the thickness of a bar is at most its length)
          sl.min = String(rr[i].slider.min); sl.max = String(rr[i].slider.max);
          if (sl !== skip) { sl.value = String(rr[i].slider.value); }
        }
        if (cp && rr[i].caption !== undefined) { cp.textContent = rr[i].caption; }
      }
    };
    if (ev.target && ev.target.classList && ev.target.classList.contains('wd-num-slider')) {
      // a slider moves its row by whole series steps; the text field follows (not rebuilt while dragging)
      const k = ev.target.getAttribute('data-row');
      if (k === 'ih' && ihRefused(ev.target.value)) { return; }
      dragging = true;
      row = applyDetail(row, k === 'start' ? 'startstep' : (k === 'glen' || k === 'gthick' || k === 'ih') ? k : 'windowstep', ev.target.value, cat, !!detailOpts.centre);
      numSync(ev.target);   // only the field and the caption move while dragging; the status line is refreshed on release (change)
      return;
    }
    if (ev.target && ev.target.classList && ev.target.classList.contains('wd-num-val')) {
      if (ev.target.getAttribute('data-row') === 'ih' && ihRefused(ev.target.value)) { return; }
      row = applyDetail(row, ev.target.getAttribute('data-row'), ev.target.value, cat, !!detailOpts.centre);   // clamped; not rebuilt while typing
      numSync(ev.target);   // the slider follows the typed number
      updateStatus();
      return;
    }
    if (ev.target && ev.target.classList && ev.target.classList.contains('wd-gfx-val')) {
      const fid = ev.target.getAttribute('data-field');   // 'min' / 'max' of a bar's range, 'minLo' .. 'maxHi' of a graph's, 'step' of a tick row (its key is the data-row)
      row = applyDetail(row, fid === 'step' ? ev.target.getAttribute('data-row') : 'g' + fid, ev.target.value, cat);   // blank = the default; not rebuilt while typing
      updateStatus();
      return;
    }
    if (ev.target && ev.target.classList && ev.target.classList.contains('wd-htext-val')) {
      const tk = ev.target.getAttribute('data-row');   // 'htext' (header text, 16 bytes) or 'utext' (unit text, 11 bytes)
      row = applyDetail(row, tk, ev.target.value, cat);   // cut to its limit; not rebuilt while typing: the counter and the warning follow
      const hr = tk === 'utext' ? unitRows(row) : headerRows(row, cat);
      for (let i = 0; i < hr.length; i++) {
        if (hr[i].key !== tk) { continue; }
        const cn = ev.target.parentNode.querySelector('.wd-htext-count');
        const wn = ev.target.parentNode.querySelector('.wd-htext-warn');
        if (cn) { cn.textContent = hr[i].count; }
        if (wn) { wn.textContent = hr[i].warn; wn.hidden = hr[i].warn === ''; }
      }
      updateStatus();
      return;
    }
    if (ev.target && ev.target.classList && ev.target.classList.contains('wd-alarm-val')) {
      alarmText = ev.target.value;
      row = applyAlarmText(row, alarmText);
      updateStatus();   // not renderDetail: it would rebuild the field being typed in
      return;
    }
    if (ev.target && ev.target.classList && ev.target.classList.contains('wd-search')) {
      query = ev.target.value;
      renderList();
    }
  });
  overlay.addEventListener('change', function(ev: any) {
    if (ev.target && ev.target.classList && ev.target.classList.contains('wd-num-slider')) {   // released
      dragging = false;
      if (stale) { stale = false; renderLive(); } else { updateStatus(); }
    }
    if (ev.target && ev.target.classList && ev.target.classList.contains('wd-num-val')) { renderDetail(); }   // shows the clamped number
    if (ev.target && ev.target.classList && ev.target.classList.contains('wd-gfx-val')) {   // shows the number as stored
      const k = ev.target.getAttribute('data-row');
      // a graph's Max / Min: only this field, no rebuild, so the tap that left it still lands in the next one
      if (k === 'gpmax' || k === 'gpmin') { ev.target.value = graphEndText(cleanGraph(row.sel.graph, true), ev.target.getAttribute('data-field')); }
      else { renderDetail(); }
    }
    if (ev.target && ev.target.classList && ev.target.classList.contains('wd-htext-val')) { renderDetail(); }   // shows the cleaned, cut text
    if (ev.target && ev.target.classList && !ev.target.classList.contains('wd-search')) { liveSoon(); }   // a slider released, a field committed (never per input event)
  });
  return { close: close, overlay: overlay };
}
// END dialog
