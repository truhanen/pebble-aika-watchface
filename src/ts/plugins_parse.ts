// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* Pure helpers for the plugin-sourced widgets (ids 144..175): selection parsing,
   instance picking, value formatting and the PluginData wire string. No Pebble
   globals, so unit-testable with `node --test` (tests/plugins_parse.test.js).
   Wire format (KEEP IN SYNC with src/c/plugin_slots.c): PluginData is a string of
   `slot<US>value<US>unit<US>icon<US>raw` records, US = 0x1f, five fields per record, slot 0..31
   (widget id = 144 + slot); icon is "1" when a bitmap accompanies the slot (an icon slot,
   or a value slot with an `iconProperty`), else "0"; raw is the reading's raw number as a plain
   decimal (rawText: the number, the statistic, "1" / "0" for a boolean; the FIRST reading of a
   two-reading slot), empty for icon / timestamp / no-data slots: the watch's alarms compare it. An icon slot's value is ICON_MARK
   ("@"); a timestamp slot's value is "T<week><far><date><minutes>" (TIME_MARK, timestampValue; formatted by the watch); a bitmap follows in one AppMessage per slot (buildIconMessage: PluginIconSlot / Width / Height / Palette /
   Pixels, byte arrays), so it never competes with PluginData. */


import { cleanRefresh } from './plugin_refresh';
import { COUNT_PROPERTY, stackBase, cleanStack, STACK_LEN_MAX } from './config_widget_dialog';
import { timestampText } from './plugin_readings';
import { flDelimText } from './face_layout';
import { seriesPastPoints, seriesHasTime } from './plugin_series_meta';
import { GraphSpec, SeriesData, cleanGraph, seriesPoints } from './plugin_series_graph';

export { COUNT_PROPERTY, stackBase };   // the reserved instance-count pseudo-property and the icon stack's '#stack:<property>' (config_widget_dialog.ts)

export const MAX_PLUGINS = 32;       // matches PLUGIN_SLOT_COUNT in src/c/plugin_slots.h
export const PLUGIN_WID_BASE = 144;  // matches WL_PLUGIN_WID_BASE in src/c/widget_list.h
export const NO_DATA = '--';
export const GRAPH_MARK = '~';       // PluginData value of a slot that shows a line graph (PLUGIN_GRAPH_MARK in src/c/plugin_slots.h); its points travel in PluginSeries
export const ICON_MARK = '@';        // PluginData value of a slot that shows a bitmap
export const TIME_MARK = 'T';        // PluginData value prefix of a timestamp slot: "T<week><far><date><minutes>" (timestampValue)
// What a timestamp shows (the watch decides the tier at draw time: today is always H:MM, 1..6 local days ahead is "this
// week" = sel.week, 7 or more is "later" = sel.far). sel.week: absent = weekday + time, 'w' = weekday, 'dt' = date + time,
// 'd' = date, 'plus' = "H:MM+"; sel.far: absent = same as this week, 'dt', 'd'. KEEP IN SYNC with src/c/plugin_slots.h.
export const WEEK_MODES = ['w', 'dt', 'd', 'plus'];
export const FAR_MODES = ['dt', 'd'];
export const ICON_PIXEL_SIZE = 23;   // = WL_ICON_H: the iconPixelSize of an icon beside a value (small / medium fonts) and the least of an icon / image reading
export const ICON_PIXEL_SIZE_LARGE = 46;   // the large icon beside a value (XL and bigger fonts); the most an icon / image reading asks for (= MAX_ICON_DIM)
export const MAX_ICON_DIM = 46;      // matches PLUGIN_ICON_MAX_DIM in src/c/plugin_slots.h
const MAX_VALUE_BYTES = 11;          // watch buffers are 12 incl. NUL
const MAX_MORE = 5;                 // readings joined to the first in a fused hstack (a group holds at most 6 members)
const MAX_UNIT_BYTES = 11;         // = PLUGIN_UNIT_LEN - 1 in src/c/plugin_slots.h: the slot struct is persisted in 32-byte records (static assert in plugin.c)
export const UNIT_SEP = '\x1e';       // joins the tokens of a multi-token unit (statUnit); = WL_UNIT_SEP in src/c/widget_layout_calc.h. Plugin units are stripped of it (control chars)
const DELIM = '\x1f';
const STAT_FNS = ['hi', 'lo', 'avg', 'sum', 'nth'];
const MAX_STAT_HOURS = 744;          // 31 days: the longest statistic window
const DAY_S = 86400;
// The date widget ids a timestamp's dates can use (src/c/date_format.c), in the order of the wire date letters (a..r).
export const DATE_IDS = [26, 27, 28, 29, 30, 31, 32, 33, 34, 45, 46, 47, 48, 49, 50, 51, 52, 53];

// A stored `later` of the earlier forms (before sel.week / sel.far; never released) as { week, dfmt }: the one-tier names
// 'plus' / 'dt' / 'd' become sel.week, or the first form (numbers: 1 = 'plus', 26 / 27 / 28 / 33 = date + time in that format,
// which becomes the date format). KEEP IN SYNC with config_widget_dialog.ts cleanSel.
export function migrateLater(raw: any): { week?: string; dfmt?: number } {
  if (typeof raw === 'string' && (raw === 'plus' || raw === 'dt' || raw === 'd')) { return { week: raw }; }
  const n = parseInt(raw, 10);
  if (n === 1) { return { week: 'plus' }; }
  if (n === 26 || n === 27 || n === 28 || n === 33) { return { week: 'dt', dfmt: n }; }
  return {};
}

export interface PluginSelection {
  plugin?: string;        // plugin uuid; absent = any plugin offering the source
  category: string;
  item: string;
  instanceId?: string;    // instance UUID (or its 1-based number); absent = first
  instanceIdx?: number;   // the 0-based position of the chosen instance when it was chosen: the fallback when the instance is gone (notifications)
  property: string;
  property2?: string;     // value selections (numeric, text, time, On/Off): a second value property of the same item, shown as "first/second" (e.g. Low/High)
  shape2?: 'n' | 't' | 'b' | 'x' | 'l';   // with property2: the value shape of the second part; absent = its first shape present (numeric when it has a number)
  shape?: 'icon' | 'image' | 't' | 's' | 'g' | 'b' | 'x' | 'l';   // 'g' = a line graph of a series (`graph`, the PluginSeries message); absent = numericValue; 'b' = boolean (shown "On" / "Off", raw 1 / 0); 'icon' = the 3-colour bitmap shape; 'image' = a full-colour picture, sent with its own palette (PluginIcon.colour); 't' = timestamp (sent as "T<week><far><date><minutes>", the watch formats H:MM); 's' = series statistic (`stat`); 'x' = shortText, 'l' = longText (the text, textValue)
  stat?: { fn: 'hi' | 'lo' | 'avg' | 'sum' | 'nth'; hours: number; back?: number };   // shape 's': a statistic over the next `hours` (1/60..744, fractional for a sub-hour series) of a series property, or (nth) the point `hours` ahead (seriesStat); `back` (hours, absent = 0) moves the window start that far into the past: [now - back, now - back + hours)
  graph?: GraphSpec;      // shape 'g': the window (`hours` ahead from now - `back`, default 24 h) and the range of the line graph (plugin_series_graph.ts); min / max blank = Auto from the window
  week?: 'w' | 'dt' | 'd' | 'plus';   // timestamps: what a time 1..6 days ahead shows: 'w' (the weekday), 'dt' (date + time), 'd' (the date), 'plus' ("9:30+"); absent = weekday + time
  far?: 'dt' | 'd';       // timestamps: what a time 7 or more days ahead shows: 'dt' (date + time), 'd' (the date); absent = same as `week`
  dfmt?: number;          // timestamps: the date widget id (27..34, 45..53; absent = 26, d.m.) the date of an all-day event and of a tier that shows a date (week / far 'dt' / 'd') is shown in
  more?: { property: string; shape: 'n' | 't' | 'b' | 'x' | 'l'; fmt?: { dp?: number; trim?: number } }[];   // a fused hstack (plugin_slots_alloc.ts fuseHstacks): further readings of the same item joined to this one's value after the delimiter `delim` (resultFor / fusedResult); never set by the picker
  delim?: number;         // with `more`: the delimiter preset 1..7 (absent = 0, "/"; src/c/widget_list.h)
  units?: boolean;        // with `more`: the unit of each reading is part of the value text (or one shared unit at the end)
  unitText?: string;      // a custom unit shown instead of the reading's own (config_widget_dialog.ts rowUnitText): the slot's PluginData unit; with `more` the one unit at the end
  fmt?: { dp?: number; trim?: number };   // numeric / statistic selections: decimals (0..4; absent = auto) and leading digits dropped (1..3)
  px?: number;            // slots with a bitmap: an icon / image reading: its requested height in px (24..46, the font's digit ink height; the watch scales to it); an iconProperty: 46 = the large icon; absent = 23
  iconProperty?: string;  // numeric / boolean / timestamp / statistic selections: an icon property of the same item, shown beside the value
  stack?: { by?: string; max?: number; dir?: 'c'; len?: number };   // an icon stack ('#stack:<icon property>', shape 'icon'): unique by the text of `by` (absent: by the bitmap), at most `max` icons (absent 4), a column when dir 'c', the strip at most `len` px long (absent 92)
  refresh?: number;       // custom refresh interval in minutes (1..240); absent = the plugin's own interval (plugin_refresh.ts)
  refreshDef?: true;      // with `refresh`: another widget on this slot uses the plugin's own interval (the slot refreshes at the shorter of the two)
}

// A decoded icon: 4bpp palette-indexed pixels (rows of ceil(w/2) bytes) + 3 palette bytes
// (GColor8: black, white, clear). A colour image (`colour`) carries the plugin's own 1..16 GColor8 palette
// bytes (transparent entries 0x00, every other entry made opaque) and its indices unchanged.
export interface PluginIcon { width: number; height: number; palette: number[]; pixels: number[]; colour?: boolean; aa?: boolean; bg?: boolean; inkFrac?: number; }
// `bg` (an icon stack with a halo, composeStack): the bitmap has the BACKGROUND class the watch fills with the colour behind the widget: index 5 of a
// theme icon (palette of 6, antialiased levels allowed), the LAST palette entry of a colour image.

// `icon` is the bitmap that accompanies the slot: the whole slot for an icon selection (value
// ICON_MARK), or the extra icon of a value slot (the selection's iconProperty).
// `raw` is the plain-decimal raw reading for the watch's alarms ('' / absent = none).
export interface PluginResult { slot: number; value: string; unit: string; icon?: PluginIcon; raw?: string; series?: SeriesData; }

function str(v: any): string | undefined {
  return (typeof v === 'string' && v !== '') ? v : undefined;
}

// A stored number format -> {dp?: 0..4, trim?: 1..3}, or null when it is all defaults.
export function normalizeFmt(raw: any): { dp?: number; trim?: number } | null {
  if (!raw || typeof raw !== 'object') { return null; }
  const out: { dp?: number; trim?: number } = {};
  const dp = (raw.dp === undefined || raw.dp === null || raw.dp === '') ? NaN : parseInt(raw.dp, 10);
  if (!isNaN(dp) && dp >= 0 && dp <= 4) { out.dp = dp; }
  const trim = parseInt(raw.trim, 10);
  if (!isNaN(trim) && trim >= 1) { out.trim = trim > 3 ? 3 : trim; }
  return (out.dp === undefined && out.trim === undefined) ? null : out;
}

// One stored selection -> a clean PluginSelection, or null when unusable.
export function normalizeSelection(raw: any): PluginSelection | null {
  if (!raw || typeof raw !== 'object') { return null; }
  const category = str(raw.category), item = str(raw.item), property = str(raw.property);
  if (!category || !item || !property) { return null; }
  const sel: PluginSelection = { category: category, item: item, property: property };
  const plugin = str(raw.plugin);
  if (plugin) { sel.plugin = plugin; }
  const isStack = stackBase(property) !== '';
  const isCount = property === COUNT_PROPERTY || isStack;   // neither takes an instance, second reading, icon property or number format
  const rawShape = isStack ? 'icon' : (isCount ? undefined : raw.shape);
  const inst = isCount ? undefined : ((typeof raw.instanceId === 'number') ? String(raw.instanceId) : str(raw.instanceId));
  if (inst) { sel.instanceId = inst; }
  const idx = (typeof raw.instanceIdx === 'number') ? raw.instanceIdx : parseInt(raw.instanceIdx, 10);
  if ((inst || !isCount) && idx >= 0 && idx <= 999 && Math.floor(idx) === idx) { sel.instanceIdx = idx; }   // without an instance id: BY POSITION (the Nth instance now listed)
  if (rawShape === 'icon' || rawShape === 'i') { sel.shape = 'icon'; }
  else if (rawShape === 'image' || rawShape === 'm') { sel.shape = 'image'; }
  else if (rawShape === 't') {
    sel.shape = 't';
    const ml = migrateLater(raw.later);
    const dfmt = ml.dfmt !== undefined ? ml.dfmt : parseInt(raw.dfmt, 10);
    if (DATE_IDS.indexOf(dfmt) !== -1 && dfmt !== 26) { sel.dfmt = dfmt; }
    const week = WEEK_MODES.indexOf(raw.week) !== -1 ? raw.week : ml.week;
    if (week) { sel.week = week as 'w' | 'dt' | 'd' | 'plus'; }
    if (FAR_MODES.indexOf(raw.far) !== -1) { sel.far = raw.far as 'dt' | 'd'; }
  }
  else if (rawShape === 'b') { sel.shape = 'b'; }
  else if (rawShape === 'x') { sel.shape = 'x'; }
  else if (rawShape === 'l') { sel.shape = 'l'; }
  else if (rawShape === 's') {
    const st = raw.stat, hours = st ? cleanStatHours(st.hours) : null;
    if (!st || STAT_FNS.indexOf(st.fn) === -1 || hours === null) { return null; }
    sel.shape = 's';
    sel.stat = { fn: st.fn, hours: hours };
    const back = cleanStatBack(st.back);
    if (back > 0) { sel.stat.back = back; }
  }
  else if (rawShape === 'g') {
    sel.shape = 'g';
    sel.graph = cleanGraph(raw.graph);
  }
  const iconProp = isCount ? undefined : str(raw.iconProperty);
  if (iconProp && (sel.shape === undefined || sel.shape === 't' || sel.shape === 's' || sel.shape === 'b' || sel.shape === 'x' || sel.shape === 'l') && iconProp !== property) { sel.iconProperty = iconProp; }
  const p2 = isCount ? undefined : str(raw.property2);
  if (p2 && (sel.shape === undefined || sel.shape === 't' || sel.shape === 'b' || sel.shape === 'x' || sel.shape === 'l') && p2 !== property) {
    sel.property2 = p2;
    if (raw.shape2 === 'n' || raw.shape2 === 't' || raw.shape2 === 'b' || raw.shape2 === 'x' || raw.shape2 === 'l') { sel.shape2 = raw.shape2; }
  }
  if (!isCount && Array.isArray(raw.more) && hasSecond(sel)) {
    const more: NonNullable<PluginSelection['more']> = [];
    for (let k = 0; k < raw.more.length && k < MAX_MORE; k++) {
      const m = raw.more[k];
      const mp = m && typeof m === 'object' ? str(m.property) : undefined;
      if (!mp) { continue; }
      const ms = (m.shape === 'n' || m.shape === 't' || m.shape === 'b' || m.shape === 'x' || m.shape === 'l') ? m.shape : 'n';
      const e: NonNullable<PluginSelection['more']>[number] = { property: mp, shape: ms };
      const mf = ms === 'n' ? normalizeFmt(m.fmt) : null;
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
  if (!isCount && (sel.shape === undefined || sel.shape === 's')) {
    const fmt = normalizeFmt(raw.fmt);
    if (fmt) { sel.fmt = fmt; }
  }
  if (typeof raw.px === 'number' && Math.floor(raw.px) === raw.px) {
    if ((sel.shape === 'icon' || sel.shape === 'image') && raw.px > ICON_PIXEL_SIZE && raw.px <= ICON_PIXEL_SIZE_LARGE) { sel.px = raw.px; }
    else if (sel.iconProperty && raw.px === ICON_PIXEL_SIZE_LARGE) { sel.px = ICON_PIXEL_SIZE_LARGE; }
  }
  if (isStack) { sel.stack = cleanStack(raw.stack); }
  const ut = (typeof raw.unitText === 'string' && sel.shape !== 'icon' && sel.shape !== 'image') ? customUnit(raw.unitText) : '';
  if (ut !== '') { sel.unitText = ut; }
  const refresh = cleanRefresh(raw.refresh);
  if (refresh !== undefined) { sel.refresh = refresh; if (raw.refreshDef === true) { sel.refreshDef = true; } }
  return sel;
}

// The stored JSON array (localStorage `plugin_selections`) -> slot-indexed selections.
// Index n is widget id 144+n, so unusable entries stay as null placeholders instead of
// shifting the later ones; capped at MAX_PLUGINS. Garbage in -> [].
export function parseSelections(json: string | null): (PluginSelection | null)[] {
  let arr: any;
  try { arr = JSON.parse(json || '[]'); } catch (e) { return []; }
  if (!Array.isArray(arr)) { return []; }
  const out: (PluginSelection | null)[] = [];
  for (let i = 0; i < arr.length && i < MAX_PLUGINS; i++) { out.push(normalizeSelection(arr[i])); }
  return out;
}

// The config page's pluginList value (array of selections / nulls for empty slots, or the
// JSON of one) -> the JSON string stored as localStorage `plugin_selections`: same slot
// order, unusable entries as null, trailing nulls trimmed, capped at MAX_PLUGINS. Always
// round-trips through parseSelections. Slot n stays widget id 144+n even when an earlier
// slot is emptied.
export function serializeSelections(value: any): string {
  let arr: any = value;
  if (typeof arr === 'string') { try { arr = JSON.parse(arr); } catch (e) { arr = []; } }
  if (!Array.isArray(arr)) { arr = []; }
  const out: (PluginSelection | null)[] = [];
  for (let i = 0; i < arr.length && i < MAX_PLUGINS; i++) { out.push(normalizeSelection(arr[i])); }
  while (out.length > 0 && out[out.length - 1] === null) { out.pop(); }
  return JSON.stringify(out);
}

// Selection groups sharing one subscription: same plugin + category + item + icon size.
export interface SelectionGroup {
  plugin?: string;
  category: string;
  item: string;
  properties: string[];
  slots: number[];
  iconPx: number;         // the iconPixelSize (23 / 46) the group's icon slots need
  icons: boolean;         // some slot of the group shows an icon (icon selection or iconProperty): subscribe with iconPixelSize
}

// The iconPixelSize asked of the plugin for a selection's icon / image: its stored `px` (24..46), else 23.
export function requestedIconPx(s: PluginSelection): number {
  return (s.px && s.px > ICON_PIXEL_SIZE && s.px <= ICON_PIXEL_SIZE_LARGE) ? s.px : ICON_PIXEL_SIZE;
}

export function groupSelections(sels: (PluginSelection | null)[]): SelectionGroup[] {
  const groups: SelectionGroup[] = [];
  const byKey: Record<string, SelectionGroup> = {};
  for (let i = 0; i < sels.length; i++) {
    const s = sels[i];
    if (!s) { continue; }
    const hasIcon = s.shape === 'icon' || s.shape === 'image' || !!s.iconProperty;
    const px = hasIcon ? requestedIconPx(s) : ICON_PIXEL_SIZE;
    const key = (s.plugin || '') + '|' + s.category + '|' + s.item + '|' + px;
    let g = byKey[key];
    if (!g) {
      g = { plugin: s.plugin, category: s.category, item: s.item, properties: [], slots: [], icons: false, iconPx: px };
      byKey[key] = g;
      groups.push(g);
    }
    const stackProp = stackBase(s.property);   // a stack asks for its icon property (and the text it is unique by), not for itself
    const asked = stackProp !== '' ? stackProp : s.property;
    if (s.property !== COUNT_PROPERTY && g.properties.indexOf(asked) === -1) { g.properties.push(asked); }
    if (stackProp !== '' && s.stack && s.stack.by && g.properties.indexOf(s.stack.by) === -1) { g.properties.push(s.stack.by); }
    if (s.shape === 't' && g.properties.indexOf(ALL_DAY) === -1) { g.properties.push(ALL_DAY); }   // an all-day event's timestamp is shown as its date
    if (s.property2 && g.properties.indexOf(s.property2) === -1) { g.properties.push(s.property2); }
    (s.more || []).forEach((m) => {
      if (g.properties.indexOf(m.property) === -1) { g.properties.push(m.property); }
      if (m.shape === 't' && g.properties.indexOf(ALL_DAY) === -1) { g.properties.push(ALL_DAY); }
    });
    if (s.iconProperty && g.properties.indexOf(s.iconProperty) === -1) { g.properties.push(s.iconProperty); }
    g.slots.push(i);
    if (s.shape === 'icon' || s.shape === 'image' || s.iconProperty) { g.icons = true; }
  }
  // Count is computed from the answer, never requested: a group that would ask for nothing asks for the instance name.
  groups.forEach((g) => { if (g.properties.length === 0) { g.properties.push('name'); } });
  return groups;
}

// The instance a selection reads: the one whose instanceId matches, else (for a bare number stored without a position:
// the earlier form) the 1-based n-th, else (no instanceId, a position: BY POSITION) the instance at that position or none, else the instance at the position it was chosen at (instanceIdx, clamped to the last
// one: the notifications' ids are per notification, so a dismissed one leaves the position to follow), else -- only when no
// instanceId was chosen -- the first. null only for an empty list.
export function pickInstance(envelope: any, instanceId?: string, instanceIdx?: number): PebblePluginInstance | null {
  const list: PebblePluginInstance[] =
    (envelope && Array.isArray(envelope.instances)) ? envelope.instances : [];
  if (list.length === 0) { return null; }
  if (!instanceId) {
    // by position (no instance id chosen, a position): the Nth instance the plugin lists now, none when it lists fewer
    if (typeof instanceIdx === 'number') { return list[Math.floor(instanceIdx)] || null; }
    return list[0];
  }
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].instanceId === instanceId) { return list[i]; }
  }
  if (instanceIdx === undefined && /^\d+$/.test(instanceId)) {
    const n = parseInt(instanceId, 10);
    if (n >= 1 && n <= list.length) { return list[n - 1]; }
  }
  const at = (typeof instanceIdx === 'number' && instanceIdx > 0) ? Math.floor(instanceIdx) : 0;
  return list[Math.min(at, list.length - 1)] || null;
}

// The live name of the instance a selection reads (properties.name.shortText.text), or '' when the instance or its
// name is missing. Picked like the widget value (pickInstance).
export function instanceName(envelope: any, instanceId?: string, instanceIdx?: number): string {
  const inst: any = pickInstance(envelope, instanceId, instanceIdx);
  const n = inst && inst.properties ? inst.properties.name : undefined;
  return (n && n.shortText && typeof n.shortText.text === 'string') ? n.shortText.text : '';
}

// Short value text: ~3 significant digits, no float noise, sign kept, no trailing
// zeros ("18.3", "-4", "1013", "0.06"). Non-finite / non-number -> "--".
export function formatNumber(n: any): string {
  if (typeof n !== 'number' || !isFinite(n)) { return NO_DATA; }
  const a = Math.abs(n);
  const dp = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3;
  let s = n.toFixed(dp);
  if (s.indexOf('.') !== -1) { s = s.replace(/0+$/, '').replace(/\.$/, ''); }
  if (s === '-0') { s = '0'; }
  return s.length > MAX_VALUE_BYTES ? NO_DATA : s;
}

/* Cuts the first `t` DIGIT characters off the left of a rendered number (a separator or sign
   passed while still owing digits is dropped but does not count toward t) and strips an orphaned
   leading separator: "1.160", 1 -> "160"; 2 -> "60". Leading zeros are kept; nothing left -> "--".
   t <= 0 returns `s` unchanged. Used by the per-widget "Drop digits" format
   (formatValue). */
export function trimDigits(s: string, t: number): string {
  if (!t || t <= 0) {
    return s;
  }
  let i = 0;
  let dropped = 0;
  while (i < s.length && dropped < t) {
    const c = s.charAt(i);
    if (c >= '0' && c <= '9') { dropped++; }
    i++;
  }
  while (i < s.length && !(s.charAt(i) >= '0' && s.charAt(i) <= '9')) {
    i++;
  }
  const rest = s.substring(i);
  return rest === '' ? '--' : rest;
}

// A reading as text per the selection's number format: auto (no fmt) = formatNumber; `dp` =
// that many decimals, trailing zeros kept; `trim` drops that many leading digit characters
// (trimDigits: "1.160" -> "160"; nothing left -> "--"). More than 11 bytes -> "--".
export function formatValue(n: any, fmt?: { dp?: number; trim?: number } | null): string {
  if (typeof n !== 'number' || !isFinite(n)) { return NO_DATA; }
  if (!fmt || (fmt.dp === undefined && !fmt.trim)) { return formatNumber(n); }
  let s = fmt.dp !== undefined ? n.toFixed(fmt.dp) : formatNumber(n);
  if (s === NO_DATA) { return NO_DATA; }
  if (/^-0(\.0*)?$/.test(s)) { s = s.substring(1); }
  if (fmt.trim) { s = trimDigits(s, fmt.trim); }
  return (s === NO_DATA || s.length > MAX_VALUE_BYTES) ? NO_DATA : s;
}

// The statistic window: `hours` as a number cleaned of float noise (4 decimals); null when it is no usable window (not a
// number, shorter than a minute, longer than MAX_STAT_HOURS). A sub-hour series (15 min steps) takes fractional hours
// (a multiple of stepSec / 3600: 0.25, 2.25); integer-hour selections read as before. KEEP IN SYNC with
// config_widget_dialog.ts cleanStat.
export function cleanStatHours(raw: any): number | null {
  const h = typeof raw === 'number' ? raw : (typeof raw === 'string' && /^\s*[0-9]*\.?[0-9]+\s*$/.test(raw) ? parseFloat(raw) : NaN);
  if (!isFinite(h) || h < 1 / 60 - 1e-9 || h > MAX_STAT_HOURS) { return null; }
  return Math.round(h * 10000) / 10000;
}

// How far back the statistic window starts (`stat.back`, hours): 0 when absent / not a number / negative; at most MAX_STAT_HOURS;
// 4 decimals. KEEP IN SYNC with config_widget_dialog.ts cleanStat.
export function cleanStatBack(raw: any): number {
  const h = typeof raw === 'number' ? raw : (typeof raw === 'string' && /^\s*[0-9]*\.?[0-9]+\s*$/.test(raw) ? parseFloat(raw) : NaN);
  if (!isFinite(h) || h <= 0) { return 0; }
  return Math.round(Math.min(h, MAX_STAT_HOURS) * 10000) / 10000;
}

// A window as compact text: at most 2 decimals, no trailing zeros ("12", "2.25", "0.33").
export function windowNumber(n: number): string { return String(Math.round(n * 100) / 100); }

// A custom unit text (the row's own choice): no control characters, none of the token separator, at most MAX_UNIT_BYTES bytes at whole characters.
function customUnit(s: string): string {
  return truncateUtf8(s.replace(/[\x00-\x1f\x7f]/g, '').replace(/^\s+|\s+$/g, ''), MAX_UNIT_BYTES);
}

// The unit label of a statistic: the series unit `base` and the statistic part `window` ("12h", "3d", "2.25h"), the tokens
// joined by UNIT_SEP (the watch draws every token with a '/' as its own stacked fraction, any other as plain text):
//   hi / lo / avg / sum: "<base> <fn>/<window>"  ("mm/h" + "hi/12h", "mm" + "hi/12h", "°C" + "avg/3d")
//   nth:                 "<base> <window>"        ("mm/h" + "12h")
//   no base unit:        the statistic part alone ("hi/12h", "12h")
// Within MAX_UNIT_BYTES (the separator counts one): the statistic part is kept whole and the base unit is cut to the bytes
// left (a trailing '/' dropped); nothing left of it = the statistic part alone.
export function statUnit(base: string, fn: string, window: string): string {
  const stat = fn === 'nth' ? window : fn + '/' + window;
  // A base unit that doesn't fit whole is left out: a cut one could read as another unit ("mm" -> "m").
  const b = utf8Len(base) + 1 + utf8Len(stat) <= MAX_UNIT_BYTES ? base : '';
  return b === '' ? truncateUtf8(stat, MAX_UNIT_BYTES) : b + UNIT_SEP + stat;
}

// The window part of a statistic's unit label from the window `w`, the start offset `b` back from now and the step `stepU`
// (all in the display unit `u`, 'h' or 'd'; ".25h" without the leading zero). No past (b = 0): "12h" (nth: the same).
// A window with a past: "-b" then the end relative to now, signed: ending now "-24h", centred "+-6h" (the "±" is not in
// every font), general "-6+18h" (from 6 h back to 18 h ahead), wholly past "-24-12h". nth with a past: the signed offset of
// its point, "-2h", "+3h", "0h". KEEP IN SYNC with nothing: the phone alone builds labels (the dialog's summary is its own text).
export function statWindowLabel(fn: string, w: number, b: number, stepU: number, u: string): string {
  const t = (n: number) => windowNumber(n).replace(/^0\./, '.');
  if (!(b > 0)) { return t(w) + u; }
  if (fn === 'nth') {
    const o = Math.round((w - stepU - b) * 10000) / 10000;
    return (o > 0 ? '+' : o < 0 ? '-' : '') + t(Math.abs(o)) + u;
  }
  const e = Math.round((w - b) * 10000) / 10000;
  if (e === 0) { return '-' + t(b) + u; }
  if (e === b) { return '+-' + t(b) + u; }
  return '-' + t(b) + (e > 0 ? '+' : '-') + t(Math.abs(e)) + u;
}

// The statistic of a series property over the next `hours` (`stat.hours`, 1/60..744: the window in hours, a 3-day window is
// 72, fractional for a sub-hour series): `prop` = the envelope property
// { series: { start, stepSec, numericValue: { values: (number|null)[], unit? } } } (Pebble plugin
// SeriesShape). Point i covers [start + i*stepSec, start + (i+1)*stepSec). Hourly (stepSec < 1 day):
// every point that overlaps [nowS, nowS + hours*3600) counts, so the step containing `nowS` counts
// whole even when partly past, and a point starting exactly at the end does not. Daily
// (stepSec >= 1 day): the window is whole points, the current one (the one covering `nowS`) and the
// next window-1, so "1 d" is today only. null / non-finite points are skipped.
// fn: hi = max, lo = min, avg = mean, sum = sum; nth = the value of the single point covering
// nowS + (W-1) steps (W = the window in steps, 1 = the current point; a step is a day for a daily series, the series' own step
// for a sub-hour one, else an hour). Returns null when the property is no time series, or no point is left. The unit is
// statUnit: "mm/h hi/12h", "mm sum/3d", nth "mm 2d".
export function seriesStat(prop: any, stat: { fn: string; hours: number; back?: number }, nowS: number): { value: number; unit: string } | null {
  const ser = prop ? prop.series : undefined;
  const nv = ser ? ser.numericValue : undefined;
  if (!ser || !nv || !Array.isArray(nv.values)) { return null; }
  const start = ser.start, step = ser.stepSec;
  if (typeof start !== 'number' || typeof step !== 'number' || !isFinite(start) || !(step > 0)) { return null; }
  const daily = step >= DAY_S;
  const sub = step < 3600;                                           // sub-hour steps: windows count in steps, fractional hours
  const stepsW = Math.max(1, Math.round(stat.hours * 3600 / step));   // the window in series steps
  const days = Math.max(1, Math.round(stat.hours / 24)), hoursW = Math.max(1, Math.round(stat.hours));
  const lead = daily ? (days - 1) * DAY_S : sub ? (stepsW - 1) * step : (hoursW - 1) * 3600;   // seconds from the window start to the nth point
  const back = cleanStatBack(stat.back);
  const ws = nowS - Math.round(back * 3600);                          // the window start: now - back
  // the window and the back offset in the series' display unit: days, quarter-hour multiples, whole hours
  const wUnits = daily ? days : sub ? stepsW * step / 3600 : hoursW;
  const bUnits = daily ? Math.round(back / 24) : sub ? Math.round(back * 3600 / step) * step / 3600 : Math.round(back);
  const wtext = statWindowLabel(stat.fn, wUnits, bUnits, daily ? 1 : sub ? step / 3600 : 1, daily ? 'd' : 'h');
  const base = typeof nv.unit === 'string' ? nv.unit.replace(/[\x00-\x1f]/g, '') : '';
  let value: number;
  if (stat.fn === 'nth') {
    const i = Math.floor((ws + lead - start) / step);
    const v = (i >= 0 && i < nv.values.length) ? nv.values[i] : undefined;
    if (typeof v !== 'number' || !isFinite(v)) { return null; }
    value = v;
  } else {
    // a daily window is whole points from the one covering the window start; an hourly one is the seconds from there
    const cur = Math.floor((ws - start) / step);
    const end = (daily && cur >= 0) ? start + (cur + stepsW) * step : ws + stat.hours * 3600;
    let count = 0, sum = 0, hi = -Infinity, lo = Infinity;
    for (let i = 0; i < nv.values.length; i++) {
      const t0 = start + i * step;
      if (t0 >= end) { break; }
      if (t0 + step <= ws) { continue; }
      const v = nv.values[i];
      if (typeof v !== 'number' || !isFinite(v)) { continue; }
      count++; sum += v;
      if (v > hi) { hi = v; }
      if (v < lo) { lo = v; }
    }
    if (count === 0) { return null; }
    value = stat.fn === 'hi' ? hi : stat.fn === 'lo' ? lo : stat.fn === 'avg' ? sum / count : sum;
  }
  return { value: value, unit: statUnit(base, stat.fn, wtext) };
}

// The shape of the series a selection reads: { key, stepSec, count, past } (past: plugin_series_meta.ts seriesPastPoints; stepSec 0 = the
// series has no time axis) or null (not a series property). key = plugin uuid | category | item | property ('' plugin = the preset's any-plugin),
// the key plugin_series_meta.ts records and bakes it under.
export function seriesMetaOf(sel: PluginSelection, envelope: any, nowS?: number): { key: string; stepSec: number; count: number; past: number } | null {
  if (sel.shape !== 's' && sel.shape !== 'g') { return null; }
  const inst: any = pickInstance(envelope, sel.instanceId, sel.instanceIdx);
  const prop = inst && inst.properties ? inst.properties[sel.property] : undefined;
  const ser = prop ? prop.series : undefined;
  const nv = ser ? ser.numericValue : undefined;
  if (!ser || !nv || !Array.isArray(nv.values)) { return null; }
  const key = (sel.plugin || '') + '|' + sel.category + '|' + sel.item + '|' + sel.property;
  if (!seriesHasTime(ser)) { return { key: key, stepSec: 0, count: nv.values.length, past: 0 }; }   // recorded as "no time axis"
  // (an empty series with a time axis records count 0: nothing to size a window by, but it replaces a "no time axis" record)
  return { key: key, stepSec: ser.stepSec, count: nv.values.length,
    past: seriesPastPoints(ser.start, ser.stepSec, nv.values.length, nowS === undefined ? Math.floor(Date.now() / 1000) : nowS) };
}

// The UTF-8 byte length of `s`.
export function utf8Len(s: string): number { return unescape(encodeURIComponent(s)).length; }

// Cut `s` to at most `max` UTF-8 bytes without splitting a character.
export function truncateUtf8(s: string, max: number): string {
  let bytes = 0, out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const len = c < 0x80 ? 1 : c < 0x800 ? 2 : (c >= 0xD800 && c <= 0xDFFF) ? 2 : 3;  // a surrogate pair = 4 over 2 units
    if (bytes + len > max) { break; }
    bytes += len;
    out += s.charAt(i);
  }
  return out;
}

export function noData(slot: number): PluginResult {
  return { slot: slot, value: NO_DATA, unit: '' };
}

// The plugin answered but has nothing for the slot (no instance, no such property): an EMPTY
// value, no unit. The watch draws nothing, yet the slot counts as received (no cold polling).
export function emptyResult(slot: number): PluginResult {
  return { slot: slot, value: '', unit: '' };
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// Base64 (padding optional, whitespace ignored) -> bytes, or null on any other character.
// Pure so it works where atob is absent (pkjs).
export function base64ToBytes(s: any): number[] | null {
  if (typeof s !== 'string') { return null; }
  const clean = s.replace(/[\s=]+/g, '');
  if (clean.length % 4 === 1) { return null; }
  const out: number[] = [];
  let acc = 0, bits = 0;
  for (let i = 0; i < clean.length; i++) {
    const v = B64.indexOf(clean.charAt(i));
    if (v === -1) { return null; }
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 0xff); acc &= (1 << bits) - 1; }
  }
  return out;
}

// Aika's watch-side icon palette (GColor8): index 0 = ink (black; drawn in the theme stroke
// colour), 1 = fill (white), 2 = clear.
const ICON_PALETTE = [0xc0, 0xff, 0x00];
// The antialiased icon's palette: + two placeholder entries (indices 3, 4 = 1/3, 2/3 ink); the watch computes their colours.
const ICON_PALETTE_AA = [0xc0, 0xff, 0x00, 0xc0, 0xc0];
// A stack's palette with the background class: + index 5 (a placeholder: the watch fills it with the colour behind the widget).
const ICON_PALETTE_BG = [0xc0, 0xff, 0x00, 0xc0, 0xc0, 0xc0];
export const STACK_BG_INDEX = 5;

// Class of one GColor8 palette entry in Aika's palette: 2 = transparent (argb alpha 00),
// 0 = dark opaque colour, 1 = light opaque colour (luma at or above the midpoint).
function paletteClass(c: number): number {
  if (((c >> 6) & 3) === 0) { return 2; }
  const luma = 0.299 * ((c >> 4) & 3) * 85 + 0.587 * ((c >> 2) & 3) * 85 + 0.114 * (c & 3) * 85;
  return luma < 127.5 ? 0 : 1;
}

// The single scaling step of an icon / image READING: the bitmap (already trimmed to its drawn pixels, 4bpp indices, rows
// of ceil(w/2) bytes, high nibble first) is brought to `target` px high, aspect kept; a width over MAX_READING_W is fitted
// to that width instead. A bitmap within one pixel of the target (or no target) is left as it is. A reduction is an AREA
// (box) filter, which antialiases the edges (resampleArea); an enlargement is nearest neighbour (fitHeight). The watch draws
// the result at its own size, so this is the only resampling a plugin's raster ever gets.
export const MAX_READING_W = 64;   // = WL_PLUGIN_ICON_MAX_W
export function fitSize(w: number, h: number, target: number): { w: number; h: number } {
  let nh = target, nw = Math.max(1, Math.floor((w * target + Math.floor(h / 2)) / h));
  if (nw > MAX_READING_W) { nw = MAX_READING_W; nh = Math.max(1, Math.floor((h * nw + Math.floor(w / 2)) / w)); }
  return { w: nw, h: nh };
}
export function unpackIdx(pixels: number[], w: number, h: number): number[] {
  const ss = Math.ceil(w / 2), out: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) { const b = pixels[y * ss + (x >> 1)]; out.push((x & 1) ? (b & 0x0f) : (b >> 4)); }
  }
  return out;
}
export function packIdx(idx: number[], w: number, h: number, pad: number): number[] {
  const ds = Math.ceil(w / 2), out: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let b = 0; b < ds; b++) {
      const lo = b * 2 + 1 < w ? idx[y * w + b * 2 + 1] : pad;
      out.push((idx[y * w + b * 2] << 4) | lo);
    }
  }
  return out;
}
// Nearest neighbour to `target` px high (an enlargement, or a mixed-class glyph). `pad` = the pad nibble of an odd width.
export function fitHeight(pixels: number[], w: number, h: number, target?: number, pad?: number): { pixels: number[]; w: number; h: number } {
  if (!target || target < 1 || h === target) { return { pixels: pixels, w: w, h: h }; }
  const f = fitSize(w, h, target), nw = f.w, nh = f.h;
  const src = unpackIdx(pixels, w, h), dst: number[] = [];
  for (let y = 0; y < nh; y++) {
    const sy = Math.floor(y * h / nh);
    for (let x = 0; x < nw; x++) { dst.push(src[sy * w + Math.floor(x * w / nw)]); }
  }
  return { pixels: packIdx(dst, nw, nh, pad === undefined ? 0 : pad), w: nw, h: nh };
}
// Exact fractional coverage of the source pixels by each output pixel of a w x h -> nw x nh reduction: for output (x, y) the
// callback gets every (source index, weight) with weight in 1/(w*h) units of the output pixel's area (weights sum to w*h).
function areaWalk(w: number, h: number, nw: number, nh: number, visit: (x: number, y: number, src: number, wt: number) => void): void {
  // source pixel i spans [i*nw, (i+1)*nw) and output pixel x spans [x*w, (x+1)*w) in the common unit 1/(w*nw)
  for (let y = 0; y < nh; y++) {
    const ya = y * h, yb = ya + h;
    for (let sy = Math.floor(ya / nh); sy * nh < yb; sy++) {
      const oy = Math.min(yb, (sy + 1) * nh) - Math.max(ya, sy * nh);
      if (oy <= 0) { continue; }
      for (let x = 0; x < nw; x++) {
        const xa = x * w, xb = xa + w;
        for (let sx = Math.floor(xa / nw); sx * nw < xb; sx++) {
          const ox = Math.min(xb, (sx + 1) * nw) - Math.max(xa, sx * nw);
          if (ox > 0) { visit(x, y, sy * w + sx, ox * oy); }
        }
      }
    }
  }
}
// Mono glyph (indices 0 ink, 1 fill, 2 clear; no fill pixels) reduced to nw x nh: the ink coverage 0..1 of each output pixel,
// quantised to 4 levels: 2 = clear, 3 = 1/3 ink, 4 = 2/3 ink, 0 = full ink (the antialiased icon's palette indices).
export function areaMono(idx: number[], w: number, h: number, nw: number, nh: number): number[] {
  const cov: number[] = [];
  for (let i = 0; i < nw * nh; i++) { cov.push(0); }
  areaWalk(w, h, nw, nh, (x, y, src, wt) => { if (idx[src] === 0) { cov[y * nw + x] += wt; } });
  const LEVEL = [2, 3, 4, 0];
  return cov.map((c) => LEVEL[Math.round(3 * c / (w * h))]);
}
// A GColor8 byte's channels 0..3 (r, g, b).
function chans(c: number): number[] { return [(c >> 4) & 3, (c >> 2) & 3, c & 3]; }
// Colour image reduced to nw x nh: an output pixel is clear when under a third of it is opaque, else the opaque colours
// averaged by coverage; the colours are then merged to at most 16 palette entries (clear included) by median cut.
export function areaColour(idx: number[], pal: number[], w: number, h: number, nw: number, nh: number): { idx: number[]; palette: number[] } {
  const n = nw * nh, opq: number[] = [], sum: number[][] = [];
  for (let i = 0; i < n; i++) { opq.push(0); sum.push([0, 0, 0]); }
  areaWalk(w, h, nw, nh, (x, y, src, wt) => {
    const i = idx[src], c = i < pal.length ? pal[i] : 0;
    if (((c >> 6) & 3) === 0) { return; }
    const o = y * nw + x, ch = chans(c);
    opq[o] += wt; sum[o][0] += ch[0] * wt; sum[o][1] += ch[1] * wt; sum[o][2] += ch[2] * wt;
  });
  const total = w * h, colour: number[] = [];   // GColor8 per output pixel, 0 = clear
  for (let i = 0; i < n; i++) {
    if (opq[i] * 3 < total) { colour.push(0); continue; }
    const q = (v: number) => Math.min(3, Math.round(v / opq[i]));
    colour.push(0xc0 | (q(sum[i][0]) << 4) | (q(sum[i][1]) << 2) | q(sum[i][2]));
  }
  return indexColours(colour);
}
// GColor8 per pixel (0 = clear) -> palette indices and a palette of at most 16 entries (clear included, last), the colours merged
// by median cut when there are more.
export const STACK_BG = 0x100;   // the background class in a GColor8 array (indexColours with `withBg`)
// With `withBg` a pixel of STACK_BG gets the class: the LAST palette entry (placeholder byte 0xc0), after the colours and the clear entry; the
// colours are merged into the 16 entries that are left.
export function indexColours(colour: number[], withBg?: boolean): { idx: number[]; palette: number[] } {
  const hasBg = !!withBg && colour.some((c) => c === STACK_BG);
  const real = hasBg ? colour.map((c) => (c === STACK_BG ? 0 : c)) : colour;
  const hasClear = colour.some((c) => c === 0);
  const rep = reduceColours(real, 16 - (hasClear ? 1 : 0) - (hasBg ? 1 : 0));
  const palette: number[] = [], index: { [c: number]: number } = {};
  real.forEach((c) => {
    if (c === 0) { return; }
    const r = rep[c];
    if (index[r] === undefined) { index[r] = palette.length; palette.push(r); }
  });
  let clearIdx = -1, bgIdx = -1;
  if (hasClear) { clearIdx = palette.length; palette.push(0x00); }
  if (hasBg) { bgIdx = palette.length; palette.push(0xc0); }
  if (palette.length === 0) { palette.push(0x00); clearIdx = 0; }
  return { idx: colour.map((c) => (c === STACK_BG ? bgIdx : (c === 0 ? clearIdx : index[rep[c]]))), palette: palette };
}
// Median cut of the opaque GColor8 values of `colour` (weighted by use) into at most `k` groups; map: colour -> its
// group's weighted mean (a GColor8 byte).
function reduceColours(colour: number[], k: number): { [c: number]: number } {
  const count: { [c: number]: number } = {};
  colour.forEach((c) => { if (c !== 0) { count[c] = (count[c] || 0) + 1; } });
  const all = Object.keys(count).map((c) => Number(c));
  const map: { [c: number]: number } = {};
  let boxes: number[][] = [all];
  const range = (b: number[], ch: number) => { let lo = 3, hi = 0; b.forEach((c) => { const v = chans(c)[ch]; if (v < lo) { lo = v; } if (v > hi) { hi = v; } }); return hi - lo; };
  while (boxes.length < k) {
    let bi = -1, best = 0, bch = 0;
    boxes.forEach((b, i) => { if (b.length < 2) { return; } for (let ch = 0; ch < 3; ch++) { const r = range(b, ch); if (r > best || (r === best && r > 0 && b.length > (bi >= 0 ? boxes[bi].length : 0))) { best = r; bi = i; bch = ch; } } });
    if (bi < 0 || best === 0) { break; }
    const b = boxes[bi].slice().sort((p, q) => chans(p)[bch] - chans(q)[bch] || p - q);
    let tot = 0; b.forEach((c) => { tot += count[c]; });
    let acc = 0, cut = 1;
    for (let i = 0; i < b.length - 1; i++) { acc += count[b[i]]; cut = i + 1; if (acc * 2 >= tot) { break; } }
    boxes.splice(bi, 1, b.slice(0, cut), b.slice(cut));
  }
  boxes.forEach((b) => {
    let tot = 0; const m = [0, 0, 0];
    b.forEach((c) => { const ch = chans(c); tot += count[c]; m[0] += ch[0] * count[c]; m[1] += ch[1] * count[c]; m[2] += ch[2] * count[c]; });
    const rep = 0xc0 | (Math.round(m[0] / tot) << 4) | (Math.round(m[1] / tot) << 2) | Math.round(m[2] / tot);
    b.forEach((c) => { map[c] = rep; });
  });
  return map;
}

// What the phone learns about a reading's glyph so the next request can be sharper: the drawn (trimmed) height as a
// fraction of the bitmap the plugin returned. A glyph filling half its box is rendered at 2x the wanted size and then
// reduced once, instead of a small raster being enlarged. Persisted per (plugin, category, item, property).
export const INK_FRAC_KEY = 'plugin_icon_ink';
export function inkKey(s: PluginSelection): string { return (s.plugin || '') + '|' + s.category + '|' + s.item + '|' + s.property; }
// The iconPixelSize to ask for so the trimmed glyph comes out about twice `target` high (a box filter then halves it with
// antialiasing): round(2 * target / frac), target..46; without a learned fraction (first fetch) the most, 46.
export function oversizedPx(target: number, frac?: number): number {
  if (!frac || !(frac > 0) || frac > 1) { return ICON_PIXEL_SIZE_LARGE; }
  const px = Math.round(2 * target / frac);
  return px < target ? target : (px > ICON_PIXEL_SIZE_LARGE ? ICON_PIXEL_SIZE_LARGE : px);
}
// The size a group is subscribed at: the target, or (a group of icon / image readings only: an iconProperty icon is drawn at
// its own size and must not grow) the largest oversized request of its readings. `fracs`: the learned map.
export function groupRequestPx(g: SelectionGroup, sels: (PluginSelection | null)[], fracs: Record<string, number>): number {
  let px = g.iconPx;
  for (let i = 0; i < g.slots.length; i++) {
    const sl = sels[g.slots[i]];
    if (!sl) { continue; }
    if (sl.shape !== 'icon' && sl.shape !== 'image') { return g.iconPx; }
    const o = oversizedPx(g.iconPx, fracs[inkKey(sl)]);
    if (o > px) { px = o; }
  }
  return px;
}
// The learned map (JSON text) updated with `frac` for `key`; null when unchanged.
export function learnInk(json: string | null, key: string, frac: number): string | null {
  let m: Record<string, number> = {};
  try { const o = JSON.parse(json || '{}'); if (o && typeof o === 'object') { m = o; } } catch (e) { m = {}; }
  const f = Math.round(frac * 100) / 100;
  if (!(f > 0) || f > 1 || m[key] === f) { return null; }
  m[key] = f;
  return JSON.stringify(m);
}

// The trimmed bitmap of a reading, resampled once to the target height `px` (none: left at its cropped size; within one pixel
// of it: left as it is); `inkFrac` = trimmed height / the plugin's bitmap height `boxH` (only when something was drawn).
// A reduction of a mono glyph antialiases to 4 ink levels (palette of 5, `aa`), of a colour image averages and re-palettes
// (<= 16 entries); an enlargement, or a glyph with both ink and fill pixels, is nearest neighbour.
function finishReading(ic: PluginIcon, boxH: number, drawn: boolean, px?: number): PluginIcon {
  const frac = drawn ? ic.height / boxH : undefined;
  let out: PluginIcon = { width: ic.width, height: ic.height, palette: ic.palette, pixels: ic.pixels };
  if (px && px >= 1 && Math.abs(ic.height - px) > 1) {
    const f = fitSize(ic.width, ic.height, px);
    const src = unpackIdx(ic.pixels, ic.width, ic.height);
    if (f.h >= ic.height || f.w > ic.width) {
      const r = fitHeight(ic.pixels, ic.width, ic.height, px, ic.colour ? 0 : 2);
      out = { width: r.w, height: r.h, palette: ic.palette, pixels: r.pixels };
    } else if (ic.colour) {
      const r = areaColour(src, ic.palette, ic.width, ic.height, f.w, f.h);
      out = { width: f.w, height: f.h, palette: r.palette, pixels: packIdx(r.idx, f.w, f.h, 0) };
    } else if (src.indexOf(1) === -1) {
      const r = areaMono(src, ic.width, ic.height, f.w, f.h);
      out = { width: f.w, height: f.h, palette: ic.palette, pixels: packIdx(r, f.w, f.h, 2) };
      if (r.some((v) => v === 3 || v === 4)) { out.palette = ICON_PALETTE_AA.slice(); out.aa = true; }
    } else {
      const r = fitHeight(ic.pixels, ic.width, ic.height, px, 2);
      out = { width: r.w, height: r.h, palette: ic.palette, pixels: r.pixels };
    }
  }
  if (ic.colour) { out.colour = true; }
  if (frac !== undefined && px) { out.inkFrac = frac; }
  return out;
}

// An envelope icon `{pixels, palette, width, height}` (base64 strings) -> PluginIcon, or
// null when missing, undecodable, oversized or too short for width x height.
// The plugin spec allows 1..16 palette entries (a monochrome glyph is typically 2: transparent
// + one ink; a rich image up to 16). The watch takes exactly [black, white, clear], so every
// pixel index is remapped: a transparent entry or an index beyond the palette -> clear; an
// opaque dark entry -> ink, a light one -> fill. A glyph whose drawn pixels all fall in one
// class (a mono glyph's single ink may be black or white) is drawn entirely as ink, so it takes
// the theme stroke colour whichever it was.
// `image` (a picture, the `image` shape): NOT reduced to three colours: the plugin's own palette and
// indices go through (see decodeImage), flagged `colour` so the watch draws it in those colours.
// `target` (an icon / image reading's target height): the trimmed bitmap is resampled once to that height (fitHeight) and the
// result carries `inkFrac`; without it the cropped bitmap is kept at its own size.
export function decodeIcon(raw: any, image?: boolean, target?: number): PluginIcon | null {
  if (image) { return decodeImage(raw, target); }
  if (!raw || typeof raw !== 'object') { return null; }
  const w = raw.width, h = raw.height;
  if (typeof w !== 'number' || typeof h !== 'number' || w < 1 || h < 1 || w > MAX_ICON_DIM
      || h > MAX_ICON_DIM || Math.floor(w) !== w || Math.floor(h) !== h) { return null; }
  const pixels0 = base64ToBytes(raw.pixels), palette = base64ToBytes(raw.palette);
  if (!pixels0 || !palette || palette.length < 1 || palette.length > 16) { return null; }
  if (pixels0.length < h * Math.ceil(w / 2)) { return null; }
  const pixels = pixels0;
  const stride = Math.ceil(w / 2);
  const cls = (idx: number) => (idx < palette.length ? paletteClass(palette[idx]) : 2);
  let seenInk = false, seenFill = false;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const byte = pixels[y * stride + (x >> 1)];
      const c = cls((x & 1) ? (byte & 0x0f) : (byte >> 4));
      if (c === 0) { seenInk = true; } else if (c === 1) { seenFill = true; }
    }
  }
  const single = !(seenInk && seenFill);   // one opaque class only: all of it is ink
  const map = (idx: number) => { const c = cls(idx); return (single && c === 1) ? 0 : c; };
  // Remap, then crop to the drawn pixels: plugin glyphs carry transparent margins (FMI's cloud
  // fills about the middle half of its box), and the watch lays out and spaces an icon by its
  // bitmap size, so a 46 px glyph would otherwise leave a band of empty space around it.
  const px: number[] = [];
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const byte = pixels[y * stride + (x >> 1)];
      const c = map((x & 1) ? (byte & 0x0f) : (byte >> 4));
      px.push(c);
      if (c !== 2) {
        if (x < x0) { x0 = x; } if (x > x1) { x1 = x; }
        if (y < y0) { y0 = y; } if (y > y1) { y1 = y; }
      }
    }
  }
  const drawn = x1 >= 0;
  if (!drawn) { x0 = 0; y0 = 0; x1 = w - 1; y1 = h - 1; }   // nothing drawn: keep the whole (clear) box
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, cs = Math.ceil(cw / 2);
  const out: number[] = [];
  for (let y = 0; y < ch; y++) {
    for (let b = 0; b < cs; b++) {
      const xa = x0 + b * 2, xb = xa + 1;
      const hi = px[(y0 + y) * w + xa];
      const lo = xb <= x1 ? px[(y0 + y) * w + xb] : 2;   // the pad nibble of an odd width is clear
      out.push((hi << 4) | lo);
    }
  }
  return finishReading({ width: cw, height: ch, palette: ICON_PALETTE.slice(), pixels: out }, h, drawn, target);
}

// A colour image `{pixels, palette, width, height}` -> PluginIcon with `colour`: the palette is the plugin's own (1..16 GColor8
// bytes; a transparent entry -> 0x00, a partly transparent or opaque one -> opaque), the 4bpp indices are kept as they are
// (an index past the palette is clear on the watch). Cropped to the drawn pixels like an icon; nothing drawn keeps the whole box.
// Null when missing, undecodable, oversized, a palette outside 1..16 or too few pixel bytes.
export function decodeImage(raw: any, target?: number): PluginIcon | null {
  if (!raw || typeof raw !== 'object') { return null; }
  const w = raw.width, h = raw.height;
  if (typeof w !== 'number' || typeof h !== 'number' || w < 1 || h < 1 || w > MAX_ICON_DIM
      || h > MAX_ICON_DIM || Math.floor(w) !== w || Math.floor(h) !== h) { return null; }
  const pixels0 = base64ToBytes(raw.pixels), palette = base64ToBytes(raw.palette);
  if (!pixels0 || !palette || palette.length < 1 || palette.length > 16) { return null; }
  if (pixels0.length < h * Math.ceil(w / 2)) { return null; }
  const pixels = pixels0;
  const stride = Math.ceil(w / 2);
  const pal = palette.map((c) => (((c >> 6) & 3) === 0 ? 0x00 : (c | 0xc0)));
  const idxAt = (x: number, y: number) => { const b = pixels[y * stride + (x >> 1)]; return (x & 1) ? (b & 0x0f) : (b >> 4); };
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = idxAt(x, y);
      if (i < pal.length && pal[i] !== 0x00) {
        if (x < x0) { x0 = x; } if (x > x1) { x1 = x; }
        if (y < y0) { y0 = y; } if (y > y1) { y1 = y; }
      }
    }
  }
  const drawn = x1 >= 0;
  if (!drawn) { x0 = 0; y0 = 0; x1 = w - 1; y1 = h - 1; }
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, cs = Math.ceil(cw / 2);
  const out: number[] = [];
  for (let y = 0; y < ch; y++) {
    for (let b = 0; b < cs; b++) {
      const xa = x0 + b * 2;
      out.push((idxAt(xa, y0 + y) << 4) | (xa + 1 <= x1 ? idxAt(xa + 1, y0 + y) : 0));   // the pad nibble of an odd width is 0
    }
  }
  return finishReading({ width: cw, height: ch, palette: pal, pixels: out, colour: true }, h, drawn, target);
}

// ---- the icon stack (the '#stack:<icon property>' reading of a multi-instance item, config_widget_dialog.ts)

// The most bitmap bytes (4 bits per pixel, rows of ceil(w/2) bytes) a stack may have: one AppMessage must fit the watch's 1400-byte
// inbox with its palette (<= 16 bytes) and the dictionary overhead. = PLUGIN_ICON_MAX_PIXELS in src/c/plugin_slots.h.
export const STACK_MAX_BYTES = 1300;
// The step between two icons is 50 % of the icon's size (the overlap) at best and is squeezed down to this much (percent) before an icon is dropped.
export const STACK_MIN_STEP_PCT = 25;
// Where each icon of a stack goes along the main axis (the width of a row, the height of a column): `sizes` = the icons' extents,
// `pct` = the share of an icon that sticks out beyond the end of the one before (its visible part; 50 = overlap by half). Icon k ends
// `ceil(pct * size / 100)` past the end of icon k - 1 (so even a small icon after a big one shows); the starts are shifted so the
// least is 0. Returns the starts and the total length.
export function stackOffsets(sizes: number[], pct: number): { pos: number[]; len: number } {
  const ends: number[] = [], pos: number[] = [];
  let end = 0, lo = 0;
  for (let k = 0; k < sizes.length; k++) {
    end = k === 0 ? sizes[0] : end + Math.max(1, Math.ceil(pct * sizes[k] / 100));
    ends.push(end);
    pos.push(end - sizes[k]);
    if (pos[k] < lo) { lo = pos[k]; }
  }
  for (let k = 0; k < pos.length; k++) { pos[k] -= lo; }
  return { pos: pos, len: end - lo };
}
// The GColor8 of one pixel of an icon in a colour stack: a colour image's own palette entry, a mono icon's ink = black, fill = white,
// the antialiased levels (3, 4) = black mixed 1/3 / 2/3 toward white; 0 = clear.
function stackColour(ic: PluginIcon, i: number): number {
  if (ic.colour) { return i < ic.palette.length ? ic.palette[i] : 0; }
  return i === 0 ? 0xc0 : (i === 1 ? 0xff : (i === 3 ? 0xea : (i === 4 ? 0xd5 : 0)));
}
// Several icons (the first = the newest, drawn on top) in ONE bitmap, a row (`dir` 'r') or a column ('c'): later icons peek out from
// under the ones before, by half of their size at best (stackOffsets, 50 %). The strip is at most min(`maxLen`, 92, twice its other side) px long (a row at most 2:1) and STACK_MAX_BYTES
// big: the overlap is first increased (evenly, down to STACK_MIN_STEP_PCT visible) until it fits and only then are icons dropped from
// the END (the oldest). A clear pixel of an icon shows the one below. Mono icons stay a theme icon (antialiased when any pixel is
// a blend level; the top pixel's level wins), any colour image makes a colour stack (a shared palette of at most 16 by median cut,
// mono icons as black ink). Null for no icons.
export function composeStack(icons: PluginIcon[], dir: 'r' | 'c', maxLen: number): PluginIcon | null {
  if (icons.length === 0) { return null; }
  const row = dir !== 'c';
  let use = icons.slice(), pct = 50;
  for (let n = icons.length; n >= 1; n--) {
    use = icons.slice(0, n);
    const sizes = use.map((ic) => (row ? ic.width : ic.height));
    const cross = Math.max.apply(null, use.map((ic) => (row ? ic.height : ic.width)));
    const limit = Math.min(maxLen, STACK_LEN_MAX, 2 * cross);   // the room, and at most 2:1
    let found = -1;
    for (let p = 50; p >= STACK_MIN_STEP_PCT; p--) {
      const len = stackOffsets(sizes, p).len;
      if (len <= limit && Math.ceil((row ? len : cross) / 2) * (row ? cross : len) <= STACK_MAX_BYTES) { found = p; break; }
    }
    if (found !== -1) { pct = found; break; }
    if (n === 1) { pct = 50; }
  }
  if (use.length === 1) { return use[0]; }
  const sizes = use.map((ic) => (row ? ic.width : ic.height));
  const off = stackOffsets(sizes, pct);
  const cross = Math.max.apply(null, use.map((ic) => (row ? ic.height : ic.width)));
  const w = row ? off.len : cross, h = row ? cross : off.len;
  const colour = use.some((ic) => !!ic.colour);
  const CLEAR = colour ? 0 : 2, BG = colour ? STACK_BG : STACK_BG_INDEX;
  const out: number[] = [];
  for (let i = 0; i < w * h; i++) { out.push(CLEAR); }
  for (let k = use.length - 1; k >= 0; k--) {   // the last first: the earlier icons cover it
    const ic = use[k], src = unpackIdx(ic.pixels, ic.width, ic.height);
    const ox = row ? off.pos[k] : Math.floor((w - ic.width) / 2), oy = row ? Math.floor((h - ic.height) / 2) : off.pos[k];
    // the icon's drawn pixels (strip coordinates -> the colour or class to paint)
    const drawn: number[] = [];   // per icon pixel: the value to paint, or CLEAR
    for (let i = 0; i < src.length; i++) {
      if (colour) { const c = stackColour(ic, src[i]); drawn.push(c !== 0 && ((c >> 6) & 3) !== 0 ? c : 0); }
      else { drawn.push(src[i] === 2 ? 2 : src[i]); }
    }
    // The halo: the 1 px ring (8 neighbours) around the drawn pixels, in the background class, over what is already there (the icons
    // below) and nowhere else; the icon's own pixels and the icons above (drawn later) cover it.
    for (let y = -1; y <= ic.height; y++) {
      for (let x = -1; x <= ic.width; x++) {
        const inside = x >= 0 && y >= 0 && x < ic.width && y < ic.height;
        if (inside && drawn[y * ic.width + x] !== CLEAR) { continue; }
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < ic.width && ny < ic.height && drawn[ny * ic.width + nx] !== CLEAR) { near = true; break; }
          }
        }
        const gx = ox + x, gy = oy + y;
        if (near && gx >= 0 && gy >= 0 && gx < w && gy < h && out[gy * w + gx] !== CLEAR) { out[gy * w + gx] = BG; }
      }
    }
    for (let y = 0; y < ic.height; y++) {
      for (let x = 0; x < ic.width; x++) {
        const v = drawn[y * ic.width + x];
        if (v !== CLEAR) { out[(oy + y) * w + ox + x] = v; }
      }
    }
  }
  const halo = out.some((v) => v === BG);
  let res: PluginIcon;
  if (colour) {
    const r = indexColours(out, true);
    res = { width: w, height: h, palette: r.palette, pixels: packIdx(r.idx, w, h, 0), colour: true };
    if (halo) { res.bg = true; }
  } else if (halo) {
    res = { width: w, height: h, palette: ICON_PALETTE_BG.slice(), pixels: packIdx(out, w, h, 2), bg: true };
  } else {
    res = { width: w, height: h, palette: ICON_PALETTE.slice(), pixels: packIdx(out, w, h, 2) };
    if (out.some((v) => v === 3 || v === 4)) { res.palette = ICON_PALETTE_AA.slice(); res.aa = true; }
  }
  if (use[0].inkFrac !== undefined) { res.inkFrac = use[0].inkFrac; }
  return res;
}
// The text a stack is unique by: a property's short or long text, '' when missing.
function stackText(prop: any): string {
  const t = prop && prop.shortText && typeof prop.shortText.text === 'string' ? prop.shortText.text
    : (prop && prop.longText && typeof prop.longText.text === 'string' ? prop.longText.text : '');
  return t;
}
// The slot's result for a stack selection: the first icon of each unique key (the bitmap, or the text of `by`) over ALL the instances in
// the plugin's order, at most `max`, composed (composeStack). EMPTY without instances, "--" when none has a usable icon.
export function stackResult(slot: number, sel: PluginSelection, envelope: any): PluginResult {
  const list: any[] = (envelope && Array.isArray(envelope.instances)) ? envelope.instances : [];
  if (list.length === 0) { return emptyResult(slot); }
  const st = sel.stack || {};
  const base = stackBase(sel.property), max = st.max || 4, target = requestedIconPx(sel);
  const seen: Record<string, boolean> = {};
  const icons: PluginIcon[] = [];
  for (let i = 0; i < list.length && icons.length < max; i++) {
    const props = list[i] && list[i].properties ? list[i].properties : {};
    const p = props[base];
    if (!p) { continue; }
    const ic = p.icon ? decodeIcon(p.icon, false, target) : (p.image ? decodeIcon(p.image, true, target) : null);
    if (!ic) { continue; }
    const text = st.by ? stackText(props[st.by]) : '';
    const key = text !== '' ? 't:' + text : 'i:' + iconKey(ic);
    if (seen[key]) { continue; }
    seen[key] = true;
    icons.push(ic);
  }
  const icon = composeStack(icons, st.dir === 'c' ? 'c' : 'r', st.len || STACK_LEN_MAX);
  return icon ? { slot: slot, value: ICON_MARK, unit: '', icon: icon } : noData(slot);
}

// The icon AppMessage of one slot (own message: ~290 bytes of byte arrays, up to ~1.1 KB for a 46 x 46 image). A colour image
// adds PluginIconColor = 1 (its palette is its own, 1..16 bytes); an icon stack with a halo (`bg`) PluginIconColor = 3 (theme icon, 6-byte palette, index 5 = the background) or 4 (colour, the last palette entry = the background); an antialiased icon PluginIconColor = 2 (5-byte palette: the last two are
// placeholders, the watch blends the ink toward the background); a plain theme icon has no such key.
export function buildIconMessage(slot: number, icon: PluginIcon): Record<string, any> {
  const m: Record<string, any> = { PluginIconSlot: slot, PluginIconWidth: icon.width, PluginIconHeight: icon.height,
    PluginIconPalette: icon.palette, PluginIconPixels: icon.pixels };
  if (icon.bg) { m.PluginIconColor = icon.colour ? 4 : 3; } else if (icon.colour) { m.PluginIconColor = 1; } else if (icon.aa) { m.PluginIconColor = 2; }
  return m;
}

// A cheap identity of an icon for the unchanged-bitmap check.
export function iconKey(icon: PluginIcon): string {
  return (icon.colour ? 'c' : (icon.aa ? 'a' : '')) + (icon.bg ? 'b' : '') + icon.width + 'x' + icon.height + ':' + icon.palette.join(',') + ':' + icon.pixels.join(',');
}

// The icon messages to send now: one per result with an icon whose key differs from
// `sent` (slot -> key last delivered), all of them when `force`. Each carries its key so
// the caller records it only after a successful send.
export function iconMessages(results: PluginResult[], sent: Record<string, string>,
                             force: boolean): { slot: number; key: string; msg: Record<string, any> }[] {
  const out: { slot: number; key: string; msg: Record<string, any> }[] = [];
  results.forEach((r) => {
    if (!r.icon) { return; }
    const key = iconKey(r.icon);
    if (!force && sent[String(r.slot)] === key) { return; }
    out.push({ slot: r.slot, key: key, msg: buildIconMessage(r.slot, r.icon) });
  });
  return out;
}

// `sent` restricted to slots that still show an icon: a slot that switched to a number
// loses its bitmap on the watch, so selecting the same icon again must resend it.
export function pruneIconKeys(sent: Record<string, string>, results: PluginResult[]): Record<string, string> {
  const out: Record<string, string> = {};
  results.forEach((r) => { if (r.icon && sent[String(r.slot)] !== undefined) { out[String(r.slot)] = sent[String(r.slot)]; } });
  return out;
}

const ALL_DAY = 'all_day';   // the calendar plugin's boolean beside starts_at / ends_at

// The PluginData value of an all-day timestamp: "D<week><far><date><days>", 8 bytes: the same three format bytes as a
// timestamp (timestampValue: sel.week, sel.far, sel.dfmt) and the timestamp's UTC calendar date as days since 1970-01-01 in
// 4 base-36 digits ("D00a0g1l" = 2026-12-06). The watch has no clock time to show: today and the past show the date in
// sel.dfmt, 1..6 local days ahead the week mode (weekday for the weekday modes, else the date), 7 or more the far mode
// (src/c/plugin_slots.c PluginDate_format, src/c/date_format.c PluginDate_parse). All-day events are stored as UTC
// midnight, so the UTC date never slips a day with the time zone. Bad input -> "--".
export function allDayValue(epochSec: any, week?: string, far?: string, dfmt?: number): string {
  if (typeof epochSec !== 'number' || !isFinite(epochSec) || epochSec < 0 || epochSec > 9999999999) { return NO_DATA; }
  return 'D' + tierFields(week, far, dfmt) + base36(Math.floor(epochSec / DAY_S), 4);
}

export const ON_TEXT = 'On';
export const OFF_TEXT = 'Off';

// A raw reading as the plain decimal of the PluginData raw field: rounded to milli-units, clamped
// to the watch's int32 milli range (+-2147483.647), no exponent, no trailing zeros ("18.3", "-4",
// "0"). Non-finite / non-number -> '' (none).
export function rawText(n: any): string {
  if (typeof n !== 'number' || !isFinite(n)) { return ''; }
  const c = Math.max(-2147483.648, Math.min(2147483.647, n));
  const r = Math.round(c * 1000) / 1000;
  if (r === 0) { return '0'; }
  return r.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

// The PluginData value of a timestamp: "T<week><far><date><minutes>", 10 bytes: the digit of sel.week ('0' weekday + time,
// '1' weekday, '2' date + time, '3' date, '4' "H:MM+"), the digit of sel.far ('0' same, '2' date + time, '3' date), the
// letter of sel.dfmt in DATE_IDS ('a' = 26 d.m.) and the epoch in whole minutes as 6 base-36 digits. The watch formats it at
// draw time (local time zone, its own 12 / 24 h style, today / this week / later; src/c/plugin_slots.c PluginTime_format),
// so the phone neither guesses the clock style nor needs to resend it as time passes. Non-finite / absurd values -> "--".
export function timestampValue(epochSec: any, week?: string, far?: string, dfmt?: number): string {
  if (typeof epochSec !== 'number' || !isFinite(epochSec) || epochSec < 0 || epochSec > 9999999999) { return NO_DATA; }
  return TIME_MARK + tierFields(week, far, dfmt) + base36(Math.floor(epochSec / 60), 6);
}

// The three format bytes both timestamp records start with: the digit of sel.week ('0' weekday + time, '1' weekday, '2' date
// + time, '3' date, '4' "H:MM+"), the digit of sel.far ('0' same, '2' date + time, '3' date) and the letter of sel.dfmt in
// DATE_IDS ('a' = 26 d.m.).
function tierFields(week?: string, far?: string, dfmt?: number): string {
  const w = week === 'w' ? '1' : week === 'dt' ? '2' : week === 'd' ? '3' : week === 'plus' ? '4' : '0';
  const f = far === 'dt' ? '2' : far === 'd' ? '3' : '0';
  const i = (dfmt !== undefined) ? DATE_IDS.indexOf(dfmt) : -1;
  return w + f + String.fromCharCode(97 + (i === -1 ? 0 : i));
}

function base36(n: number, width: number): string {
  let t = n.toString(36);
  while (t.length < width) { t = '0' + t; }
  return t;
}

// The PluginData value of a shortText / longText: control characters (newlines, tabs, ...) become a space, the ends are
// trimmed, and the text is cut to the watch's value width (11 bytes) without splitting a character. The watch draws it
// like a number (plain text); a text that would read as the icon mark ("@") or a timestamp ("T00a000000") gets a trailing space
// so the watch does not take it for one. Empty / non-string -> "--".
export function textValue(text: any): string {
  if (typeof text !== 'string') { return NO_DATA; }
  const clean = text.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/^ +| +$/g, '');
  if (clean === '') { return NO_DATA; }
  let out = truncateUtf8(clean, MAX_VALUE_BYTES).replace(/ +$/, '');
  if (out === ICON_MARK || /^T[0-4][023][a-r][0-9a-z]{6}$/.test(out) || /^D[0-4][023][a-r][0-9a-z]{4}$/.test(out)) { out = truncateUtf8(out, MAX_VALUE_BYTES - 1) + ' '; }
  return out === '' ? NO_DATA : out;
}

// The decoded icon of a selection's iconProperty, or null (none chosen / not decodable).
function iconOf(inst: any, sel: PluginSelection): PluginIcon | null {
  if (!sel.iconProperty) { return null; }
  const ip = inst && inst.properties ? inst.properties[sel.iconProperty] : undefined;
  return decodeIcon(ip ? (ip as any).icon : undefined);
}

// A value selection can carry a second reading (value shapes only: not a series, icon or image).
function hasSecond(sel: PluginSelection): boolean {
  return sel.shape === undefined || sel.shape === 't' || sel.shape === 'b' || sel.shape === 'x' || sel.shape === 'l';
}

// One part of a "first/second" value as plain text, in the value shape `shape` ('n' numeric, 't' time as short day / time text,
// 'b' On / Off, 'x' / 'l' text; absent = the first the property has, in that order); NO_DATA when missing or unusable.
function partText(prop: any, shape: string | undefined, fmt: any, allDay: boolean, nowMs: number): string {
  if (!prop || typeof prop !== 'object') { return NO_DATA; }
  let sh = shape;
  if (!sh) {
    sh = prop.numericValue ? 'n' : (prop.timestamp ? 't' : (prop.boolean ? 'b' : (prop.shortText ? 'x' : (prop.longText ? 'l' : 'n'))));
  }
  if (sh === 'n') {
    const nv = prop.numericValue;
    return (nv && typeof nv.value === 'number') ? formatValue(nv.value, fmt) : NO_DATA;
  }
  if (sh === 'b') { return (prop.boolean && typeof prop.boolean.value === 'boolean') ? (prop.boolean.value ? ON_TEXT : OFF_TEXT) : NO_DATA; }
  if (sh === 't') {
    const ts = prop.timestamp;
    const t = (ts && typeof ts.value === 'number') ? timestampText(ts.value, allDay, nowMs) : '';
    return t === '' ? NO_DATA : t;
  }
  const tv = sh === 'x' ? prop.shortText : prop.longText;
  return tv ? textValue(tv.text) : NO_DATA;
}

// A fused hstack (sel.more): the readings (the selection's own, then each of `more`) joined into ONE value, as the watch
// draws an hstack row (docs/widget_contract.md "Fused hstack"): the values separated by the delimiter text (flDelimText: "/", " ",
// "-", "|", ".", ":", ",", "..."); with `sel.units` the unit of each numeric reading follows its value after a space
// ("21 C/8 %"), except that when every reading has the same non-empty unit it is sent once, as the slot's unit (the
// watch draws it at the end). A missing part reads "--"; no property at all: EMPTY; every part unusable: "--". The value is
// at most MAX_VALUE_BYTES: when the joined text is longer the LAST readings are left out one by one (whole readings, never
// half a number) until it fits; the first reading alone too long: "--". `raw` and the icon are the first reading's.
function fusedResult(slot: number, sel: PluginSelection, inst: PebblePluginInstance | null, nowS?: number): PluginResult {
  const props: any = inst && inst.properties ? inst.properties : {};
  const parts: { prop: any; shape: string; fmt: any }[] = [{ prop: props[sel.property], shape: sel.shape === undefined ? 'n' : sel.shape, fmt: sel.fmt }];
  (sel.more || []).forEach((m) => { parts.push({ prop: props[m.property], shape: m.shape, fmt: m.fmt }); });
  if (!parts.some((x) => !!x.prop)) { return emptyResult(slot); }
  const ad = props[ALL_DAY];
  const allDay = !!ad && !!ad.boolean && ad.boolean.value === true;
  const nowMs = (nowS === undefined ? Math.floor(Date.now() / 1000) : nowS) * 1000;
  const texts = parts.map((x) => partText(x.prop, x.shape, x.fmt, allDay, nowMs));
  if (texts.every((t) => t === NO_DATA)) { return noData(slot); }
  const units = parts.map((x, i) => {
    const nv = (x.shape === 'n' && x.prop) ? x.prop.numericValue : undefined;
    return (texts[i] !== NO_DATA && nv && typeof nv.unit === 'string') ? truncateUtf8(nv.unit.replace(/[\x00-\x1f]/g, ''), MAX_UNIT_BYTES) : '';
  });
  const delim = flDelimText(sel.delim || 0, 0);
  let value = '', unit = '';
  const custom = sel.unitText ? customUnit(sel.unitText) : '';   // a custom unit: ONE unit at the end, no unit inside the text
  for (let k = parts.length; k >= 1; k--) {
    const u = units.slice(0, k);
    const once = !custom && !!sel.units && k >= 2 && u[0] !== '' && u.every((x) => x === u[0]);
    const own = !custom && !!sel.units && k >= 2 && !once;       // each value followed by its own unit (a single reading uses the unit field)
    let v = '';
    for (let i = 0; i < k; i++) {
      v += (i > 0 ? delim : '') + texts[i] + ((own && u[i] !== '') ? ' ' + u[i].split(UNIT_SEP).join('/') : '');
    }
    if (utf8Len(v) <= MAX_VALUE_BYTES) { value = v; unit = custom !== '' ? custom : ((sel.units && (once || k === 1)) ? u[0] : ''); break; }
  }
  if (value === '') { return noData(slot); }
  const res: PluginResult = { slot: slot, value: value, unit: unit, raw: '' };
  const p0 = parts[0].prop;
  if (parts[0].shape === 'n') { res.raw = (p0 && p0.numericValue && typeof p0.numericValue.value === 'number') ? rawText(p0.numericValue.value) : ''; }
  else if (parts[0].shape === 'b') { res.raw = (p0 && p0.boolean && typeof p0.boolean.value === 'boolean') ? (p0.boolean.value ? '1' : '0') : ''; }
  const icon = iconOf(inst, sel);
  if (icon) { res.icon = icon; }
  return res;
}

// The slot's result for a selection, read from the fetched envelope: formatted value
// + unit; EMPTY (emptyResult) when the plugin answered without the selected instance or
// property; "--" when the property is there but unusable (wrong shape, unformattable). A timestamp selection
// carries "T<epoch>" (timestampValue), formatted on the watch. A numeric selection with an iconProperty also carries that
// property's icon when it decoded (else the slot is a plain value slot).
export function resultFor(slot: number, sel: PluginSelection, envelope: any, nowS?: number): PluginResult {
  const res = resultForOwnUnit(slot, sel, envelope, nowS);
  // A custom unit replaces the reading's own: every slot that shows a value (not an empty or "--" one, not a bitmap) carries it.
  if (sel.unitText && res.value !== '' && res.value !== NO_DATA && res.value !== ICON_MARK) {
    const ut = customUnit(sel.unitText);
    if (ut !== '') { res.unit = ut; }
  }
  return res;
}
function resultForOwnUnit(slot: number, sel: PluginSelection, envelope: any, nowS?: number): PluginResult {
  if (sel.property === COUNT_PROPERTY) {   // the number of instances: 0 (not empty) when the plugin answered with none
    const n = (envelope && Array.isArray(envelope.instances)) ? envelope.instances.length : 0;
    return { slot: slot, value: String(n), unit: '', raw: String(n) };
  }
  if (stackBase(sel.property) !== '') { return stackResult(slot, sel, envelope); }
  const inst = pickInstance(envelope, sel.instanceId, sel.instanceIdx);
  if (sel.more && sel.more.length > 0 && hasSecond(sel)) { return fusedResult(slot, sel, inst, nowS); }
  const prop = inst && inst.properties ? inst.properties[sel.property] : undefined;
  if (!prop) {
    // "first/second" still shows the second reading when only the first is absent
    const p2 = (sel.property2 && hasSecond(sel) && inst && inst.properties) ? inst.properties[sel.property2] : undefined;
    if (!p2) { return emptyResult(slot); }
  }
  if (sel.property2 && sel.shape !== undefined && hasSecond(sel)) {   // text / time / On-Off first reading with a second one
    const ad2 = inst && inst.properties ? inst.properties[ALL_DAY] : undefined;
    const allDay2 = !!ad2 && !!(ad2 as any).boolean && (ad2 as any).boolean.value === true;
    const nowMs = (nowS === undefined ? Math.floor(Date.now() / 1000) : nowS) * 1000;
    const a = partText(prop, sel.shape, undefined, allDay2, nowMs);
    const b = partText(inst && inst.properties ? inst.properties[sel.property2] : undefined, sel.shape2, undefined, allDay2, nowMs);
    const v = (a === NO_DATA && b === NO_DATA) ? NO_DATA : a + '/' + b;
    if (v === NO_DATA || v.length > MAX_VALUE_BYTES) { return noData(slot); }
    const cres: PluginResult = { slot: slot, value: v, unit: '', raw: (sel.shape === 'b' && prop && (prop as any).boolean && typeof (prop as any).boolean.value === 'boolean') ? ((prop as any).boolean.value ? '1' : '0') : '' };
    const cicon = iconOf(inst, sel);
    if (cicon) { cres.icon = cicon; }
    return cres;
  }
  if (sel.shape === 'g') {   // a line graph: the value is the graph mark, the points travel in PluginSeries, the raw is what an alarm compares
    const at = nowS === undefined ? Math.floor(Date.now() / 1000) : nowS;
    const gp = seriesPoints(prop, sel.graph, at);
    if (!gp) { return noData(slot); }
    const g = cleanGraph(sel.graph);
    let compared: number | null = gp.current;   // what an alarm compares: the point at now, or a statistic of the graph's window
    if (g.alarmFn) {
      const st = seriesStat(prop, { fn: g.alarmFn, hours: g.hours, back: g.back }, at);
      compared = st ? st.value : null;
    }
    return { slot: slot, value: GRAPH_MARK, unit: truncateUtf8(gp.unit, MAX_UNIT_BYTES), raw: compared === null ? '' : rawText(compared),
      series: { pts: gp.pts, nowP: gp.nowP, ticks: gp.ticks } };
  }
  if (sel.shape === 's') {
    const st = sel.stat ? seriesStat(prop, sel.stat, nowS === undefined ? Math.floor(Date.now() / 1000) : nowS) : null;
    const text = st ? formatValue(st.value, sel.fmt) : NO_DATA;
    if (!st || text === NO_DATA) { return noData(slot); }
    const sres: PluginResult = { slot: slot, value: text, unit: st.unit, raw: rawText(st.value) };
    const sicon = iconOf(inst, sel);
    if (sicon) { sres.icon = sicon; }
    return sres;
  }
  if (sel.shape === 'icon' || sel.shape === 'image') {
    const isImage = sel.shape === 'image';
    const icon = decodeIcon(prop ? (isImage ? (prop as any).image : (prop as any).icon) : undefined, isImage, requestedIconPx(sel));
    return icon ? { slot: slot, value: ICON_MARK, unit: '', icon: icon } : noData(slot);
  }
  if (sel.shape === 'b') {
    const bv = prop ? (prop as any).boolean : undefined;
    if (!bv || typeof bv.value !== 'boolean') { return noData(slot); }
    const bres: PluginResult = { slot: slot, value: bv.value ? ON_TEXT : OFF_TEXT, unit: '', raw: bv.value ? '1' : '0' };
    const bicon = iconOf(inst, sel);
    if (bicon) { bres.icon = bicon; }
    return bres;
  }
  if (sel.shape === 'x' || sel.shape === 'l') {
    const tv = prop ? (sel.shape === 'x' ? (prop as any).shortText : (prop as any).longText) : undefined;
    const text = tv ? textValue(tv.text) : NO_DATA;
    if (text === NO_DATA) { return noData(slot); }
    const xres: PluginResult = { slot: slot, value: text, unit: '' };
    const xicon = iconOf(inst, sel);
    if (xicon) { xres.icon = xicon; }
    return xres;
  }
  if (sel.shape === 't') {
    const ts = prop ? (prop as any).timestamp : undefined;
    const ad = inst && inst.properties ? inst.properties[ALL_DAY] : undefined;
    const allDay = !!ad && !!(ad as any).boolean && (ad as any).boolean.value === true;
    // An all-day end is exclusive (Android's DTEND = midnight after the last day): an end property at
    // exact UTC midnight shows the day before, the event's last day.
    const endMidnight = allDay && /end/i.test(sel.property) && typeof ts.value === 'number' && ts.value > DAY_S && ts.value % DAY_S === 0;
    const text = ts ? (allDay ? allDayValue(endMidnight ? ts.value - DAY_S : ts.value, sel.week, sel.far, sel.dfmt) : timestampValue(ts.value, sel.week, sel.far, sel.dfmt)) : NO_DATA;
    if (text === NO_DATA) { return noData(slot); }
    const tres: PluginResult = { slot: slot, value: text, unit: '' };
    const ticon = iconOf(inst, sel);
    if (ticon) { tres.icon = ticon; }
    return tres;
  }
  const nv = prop ? prop.numericValue : undefined;
  const first = (nv && typeof nv.value === 'number') ? formatValue(nv.value, sel.fmt) : NO_DATA;
  const unit = (nv && typeof nv.unit === 'string')
    ? truncateUtf8(nv.unit.replace(/[\x00-\x1f]/g, ''), MAX_UNIT_BYTES) : '';
  let value = first;
  if (sel.property2) {
    // "first/second": a missing part reads "--"; both missing, or too long for the value field, "--"
    const prop2 = inst && inst.properties ? inst.properties[sel.property2] : undefined;
    const second = partText(prop2, sel.shape2, sel.fmt, false, 0);
    value = (first === NO_DATA && second === NO_DATA) ? NO_DATA : first + '/' + second;
    if (value.length > MAX_VALUE_BYTES) { value = NO_DATA; }
  }
  if (value === NO_DATA) { return noData(slot); }
  const res: PluginResult = { slot: slot, value: value, unit: first === NO_DATA ? '' : unit,
    raw: (nv && typeof nv.value === 'number') ? rawText(nv.value) : '' };   // the first reading's, also for "first/second"
  const icon = iconOf(inst, sel);
  if (icon) { res.icon = icon; }
  return res;
}

// True when a fetch produced nothing usable (every slot "--": the subscription failed or
// timed out). plugins.ts then forgets the fetch time so the next watch poll retries at once
// instead of waiting out the burst-coalescing throttle.
export function allNoData(results: PluginResult[]): boolean {
  return results.every((r) => r.value === NO_DATA);
}

// Records for every slot 0..MAX_PLUGINS-1, so a slot without a selection (or a removed
// one) reads "--" on the watch instead of looking like missing data to its cold-poll
// check. A result for a slot overrides the default.
export function packPluginData(results: PluginResult[]): string {
  const bySlot: Record<number, PluginResult> = {};
  results.forEach((r) => { bySlot[r.slot] = r; });
  const parts: string[] = [];
  for (let i = 0; i < MAX_PLUGINS; i++) {
    const r = bySlot[i] || noData(i);
    parts.push(String(i), r.value, r.unit, r.icon ? '1' : '0', r.raw || '');
  }
  return parts.join(DELIM);
}

// The AppMessage dict for a set of results.
export function buildPluginMessage(results: PluginResult[]): Record<string, string> {
  return { PluginData: packPluginData(results) };
}

// True iff any placed widget id (flags stripped) is a plugin widget.
export function anyPluginWidget(ids: number[]): boolean {
  return ids.some((id) => id >= PLUGIN_WID_BASE && id < PLUGIN_WID_BASE + MAX_PLUGINS);
}
