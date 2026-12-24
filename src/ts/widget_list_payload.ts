// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Converts the `widgetList` Clay value into the v2 byte payload sent under
// SettingWidgetList / SettingRightWidgetList / SettingCenterWidgetList. See docs/widget_contract.md (the binding contract):
//   plain widget   : id, flags
//   group          : 0xFF, count (2..6), group byte, (id, flags) x count; the group byte is
//                    interval_code (bits 0-2, 0..5) | type << 3 (0 rotate, 1 vstack, 2 hstack, 3 first)
//                    | delimiter preset << 5 (0..7, hstack); an old interval-only byte is a rotate group
//   flags          : bits 0-4 font index (0..16, 31 = position default),
//                    bit 5 no identifier ('none'), bit 6 the unit ('unit'; neither bit =
//                    the icon), bit 7 the icon alone ('iconly', widgets with an
//                    icon beside a value only; the old widget 36 is accepted as legacy input
//                    and sent as id 2 + bit 7).
// The Clay value is an array of slot objects:
//   { id, ident: 'icon'|'unit'|'none', font }           plain slot
//   { group: 'rotate'|'vstack'|'hstack'|'first', interval?, delim?, members: [{id, ident, font}, ...] }
//   { rotating: true, interval, members: [...] }          the older form of a rotate group
// Values stored by older versions carry `hide: boolean` instead of `ident`
// (hide -> 'none', else 'icon').
// For values stored by older versions a flat marker-encoded int array is still
// accepted (255, count, interval, members...; the hide flag as 0x20 OR-ed into the
// id; no font -> position default).
// Invalid ids/members are dropped, a font outside 0..16 falls back to the default,
// count/interval are clamped, a group with one member degrades to a plain slot, WHOLE
// groups only are packed, and the list stops before exceeding its byte cap (64, all
// three lists).
// KEEP IN SYNC with src/c/widget_list.c.
import { isGroupSlot, ALARM_OPS, ALARM_CLEAR_MAX, ALARM_NATIVE_IDS, cleanAlarm, cleanHeader, cleanGfx, cleanIh, gfxDefaultRange, cleanReveal, cleanUnitText, migratedMembers, graphSides } from './config_widget_dialog';
import { nativeHeaderText, headerBytes, composeHeader, HEADER_MAX_BYTES } from './header_text';

export const MAX_LIST_BYTES = 64;
const MAX_WIDGET_TYPE = 53;         // DATE_WKDAY_M_D. Retired inside the range: 4 (date), 7, 8, 13, 37, 39..44 (the 1.x weather
                                    // widgets: they migrate to Weather plugin rows, config_widget_dialog.ts), 23 (Tuya)
const RETIRED_WEATHER_IDS: number[] = [7, 8, 13, 37, 39, 40, 41, 42, 43, 44];   // 39 = the short-lived Battery %
// Electricity (14, 18, 19) and the legacy crypto ids (15, 16, 17) lie inside the range; crypto
// 200..215 and currency 216..222 above it. All migrate to Empty on the phone (config_widget_dialog.ts
// rewrites saved lists) and are not accepted as widget ids.
const RETIRED_AIKA_SOURCE_IDS: number[] = [14, 15, 16, 17, 18, 19, 22];   // 22 = the retired battery days-left
const RETIRED_TUYA_LEDS = 23;       // retired with Tuya support (128..143 are retired too: not accepted)
const PLUGIN_WID_BASE = 144;
const MAX_PLUGINS = 32;
const ROTATING_MARKER = 255;
const MAX_GROUP_MEMBERS = 6;
const DEFAULT_INTERVAL = 3;         // 1 min
const FONT_DEFAULT = 31;
const MAX_FONT = 16;
const FLAG_NONE = 0x20;
const FLAG_UNIT = 0x40;
const FLAG_ICONLY = 0x80;
const LEGACY_BATTERY_ICON = 36;     // retired: read as BATTERY_METER (2) in 'iconly' mode
const BATTERY_METER = 2;
// Ids that offer the icon alone (bit 7): every widget with an icon beside a value. KEEP IN SYNC with
// ICONLY_IDS in widget_options.ts (a test compares them) and WidgetList_iconOnlyId() in src/c/widget_list.c.
// Every plugin slot (144..175) offers it too (a value + icon slot; see isPluginId).
const ICONLY_IDS: number[] = [2, 9, 10, 12, 20, 21, 24, 25, 38];
const LEGACY_HIDE_FLAG = 0x20;      // old encoding: hide flag OR-ed into the id
const LEGACY_MAX_TYPE = 25;

export type WidgetIdent = 'icon' | 'unit' | 'none' | 'iconly';
// A graph record's flags: the sides of the plot with ticks. KEEP IN SYNC with GFX_FLAG_TICKS_* (src/c/gfx_list.h).
const GRAPH_SIDE_FLAGS: any = { l: 4, r: 8, b: 16, t: 32 };
function graphSideFlags(gfx: any): number { return graphSides(gfx).split('').reduce((m, c) => m | GRAPH_SIDE_FLAGS[c], 0); }

interface Entry { id: number; ident: WidgetIdent; font: number; alarm?: any; header?: any; gfx?: any; ih?: number; reveal?: any; unitText?: string; }
export const GROUP_TYPES = ['rotate', 'vstack', 'hstack', 'first'];
export const DELIM_COUNT = 8;       // delimiter presets "/", " ", "–", "|", "·", ":", ",", "…" (src/c/widget_list.h)
interface Slot { members: Entry[]; interval: number; group: boolean; type: number; delim: number; }

function isPluginId(id: number): boolean {
  return id >= PLUGIN_WID_BASE && id < PLUGIN_WID_BASE + MAX_PLUGINS;
}

// Offerable ids. 1 (BT, internal), 4 (retired date) and the other retired ids are never sent.
function isValidId(id: number): boolean {
  if (id === 0) { return true; }
  if (id === 2 || id === 3) { return true; }
  if (id >= 5 && id <= MAX_WIDGET_TYPE && id !== RETIRED_TUYA_LEDS && RETIRED_WEATHER_IDS.indexOf(id) === -1
      && RETIRED_AIKA_SOURCE_IDS.indexOf(id) === -1) { return true; }
  return isPluginId(id);
}

function fontOf(raw: any): number {
  const f = parseInt(raw, 10);
  return (!isNaN(f) && ((f >= 0 && f <= MAX_FONT) || f === FONT_DEFAULT)) ? f : FONT_DEFAULT;
}

function typeOf(el: any): number {
  const t = el && typeof el.group === 'string' ? GROUP_TYPES.indexOf(el.group) : 0;   // rotating:true / unknown = rotate
  return t === -1 ? 0 : t;
}

function delimOf(raw: any): number {
  const n = parseInt(raw, 10);
  return (!isNaN(n) && n >= 0 && n < DELIM_COUNT) ? n : 0;
}

function intervalOf(raw: any): number {
  const n = parseInt(raw, 10);
  return (!isNaN(n) && n >= 0 && n <= 5) ? n : DEFAULT_INTERVAL;
}

// The identifier mode of a stored entry: `ident` when valid, else the older `hide`.
function identOf(o: any): WidgetIdent {
  if (o && (o.ident === 'icon' || o.ident === 'unit' || o.ident === 'none' || o.ident === 'iconly')) { return o.ident; }
  return (o && o.hide) ? 'none' : 'icon';
}

// The legacy id 36 becomes 2 + 'iconly' (font kept); 'iconly' on an id without an icon beside
// its value is 'icon'.
// Mirrors WidgetList_canonical in src/c/widget_list.c.
function canonical(e: Entry): Entry {
  if (e.id === LEGACY_BATTERY_ICON) { return { id: BATTERY_METER, ident: 'iconly', font: e.font }; }
  if (e.ident === 'iconly' && ICONLY_IDS.indexOf(e.id) === -1 && !isPluginId(e.id)) { return { id: e.id, ident: 'icon', font: e.font }; }
  return e;
}

function entryFromObject(o: any): Entry | null {
  if (!o || typeof o !== 'object') { return null; }
  const id = parseInt(o.id, 10);
  if (isNaN(id) || !isValidId(id)) { return null; }
  const e = canonical({ id: id, ident: identOf(o), font: fontOf(o.font) });
  // The alarm of an alarmable id (native list or a plugin slot: config_apply kind-checked the
  // plugin rows before the allocation); the watch's Widgets_isAlarmable agrees.
  const a = (ALARM_NATIVE_IDS.indexOf(id) !== -1 || isPluginId(id)) ? cleanAlarm(o.alarm, id === 38 ? 'b' : 'n') : null;
  if (a) { e.alarm = a; }
  // The bar / graph (config_widget_dialog.ts cleanGfx): numeric alarmable natives and plugin slots (config_apply kind-checked the plugin rows)
  const g = (id !== 38 && (ALARM_NATIVE_IDS.indexOf(id) !== -1 || isPluginId(id))) ? cleanGfx(o.gfx, true, isPluginId(id)) : null;
  if (g) { e.gfx = g; }
  // The Height of an icon alone (not 25): a native in Icon only (checked here), a plugin slot's (checked by the slot allocation, 23..46)
  const ih = typeof o.ih === 'number' && isFinite(o.ih) ? Math.round(o.ih) : 0;
  if (ih > 0 && ih !== 25) {
    if (isPluginId(id)) { if (ih >= 23 && ih <= 46) { e.ih = ih; } }
    else { const c = cleanIh({ id: id, ident: identOf(o), ih: ih }); if (c !== undefined) { e.ih = c; } }
  }
  // The header: {parts, font, text} (a custom text {text, font}: the text as typed); a plugin row's text was composed by the slot allocation (its selection is gone
  // by now), a native's from its label. No text = no header.
  const h = id === 0 ? null : cleanHeader(o.header, isPluginId(id));
  if (h) {
    const text = h.text !== undefined ? composeHeader([h.text]) : isPluginId(id) ? (o.header && typeof o.header.text === 'string' ? composeHeader([o.header.text]) : '') : nativeHeaderText(id, h.parts);
    // a reading header keeps its (maybe still empty) text: the phone fills it in from the first poll (header_live.ts)
    if (text !== '' || h.reading !== undefined) {
      h.text = text;
      const d = isPluginId(id) && o.header ? o.header.dyn : null;   // Which follows the live instance name (header_live.ts)
      if (d && Array.isArray(d.pre) && Array.isArray(d.post) && typeof d.which === 'string') {
        h.dyn = { pre: d.pre.map(String), post: d.post.map(String), which: d.which };
      }
      e.header = h;
    }
  }
  // The units / headers that show only on a shake (cleanReveal): the unit flag needs the unit shown, the header flag a header.
  const rv = id === 0 ? null : cleanReveal(o.reveal, { id: isPluginId(id) ? 'p' : id, ident: e.ident, header: e.header, gfx: e.gfx });
  if (rv) { e.reveal = rv; }
  // A custom unit text of a native widget (WidgetUnits): only while the unit is its identifier, and not on a bar. A plugin row's travels in its PluginData
  // (config_widget_dialog.ts placedSel puts it into the selection).
  const ut = (id === 0 || isPluginId(id) || e.ident !== 'unit' || (e.gfx && e.gfx.kind === 'bar')) ? '' : cleanUnitText(o.unitText);
  if (ut !== '') { e.unitText = ut; }
  return e;
}

// Legacy flat value: an id possibly carrying the 0x20 hide flag (ids 33..57 can only
// be a hidden id 1..25 there, since ids 26+ did not exist yet).
function entryFromLegacy(v: number): Entry | null {
  let id = v;
  let ident: WidgetIdent = 'icon';
  if (v > LEGACY_HIDE_FLAG && v <= (LEGACY_HIDE_FLAG | LEGACY_MAX_TYPE)) {
    id = v - LEGACY_HIDE_FLAG;
    ident = 'none';
  }
  if (!isValidId(id)) { return null; }
  return canonical({ id: id, ident: ident, font: FONT_DEFAULT });
}

function memberEntry(m: any): Entry | null {
  if (m && typeof m === 'object') { return entryFromObject(m); }
  const v = parseInt(m, 10);
  return isNaN(v) ? null : entryFromLegacy(v);
}

function parseSlots(list: any): Slot[] {
  const arr: any[] = Array.isArray(list) ? list : [];
  const slots: Slot[] = [];
  let i = 0;
  while (i < arr.length) {
    const el = arr[i];
    if (el && typeof el === 'object') {
      if (isGroupSlot(el)) {
        const mems: Entry[] = [];
        const src: any[] = migratedMembers(el);   // (an older group unit is the last member's unit now)
        for (let m = 0; m < src.length && m < MAX_GROUP_MEMBERS; m++) {
          const e = memberEntry(src[m]);
          if (e && e.id !== 0) { mems.push(e); }
        }
        const slotOut: Slot = { members: mems, interval: intervalOf(el.interval), group: true, type: typeOf(el), delim: delimOf(el.delim) };
        slots.push(slotOut);
      } else {
        const e = entryFromObject(el);
        if (e) { slots.push({ members: [e], interval: DEFAULT_INTERVAL, group: false, type: 0, delim: 0 }); }
      }
      i += 1;
      continue;
    }
    const head = parseInt(el, 10);
    if (head === ROTATING_MARKER) {
      const count = parseInt(arr[i + 1], 10);
      const intervalRaw = parseInt(arr[i + 2], 10);
      if (isNaN(count) || isNaN(intervalRaw)) { break; }   // malformed tail
      const memStart = i + 3;
      const mems: Entry[] = [];
      for (let m = 0; m < count && m < MAX_GROUP_MEMBERS; m++) {
        const e = memberEntry(arr[memStart + m]);
        if (e && e.id !== 0) { mems.push(e); }
      }
      i = memStart + count;
      slots.push({ members: mems, interval: intervalOf(intervalRaw), group: true, type: 0, delim: 0 });
    } else {
      const e = isNaN(head) ? null : entryFromLegacy(head);
      if (e) { slots.push({ members: [e], interval: DEFAULT_INTERVAL, group: false, type: 0, delim: 0 }); }
      i += 1;
    }
  }
  return slots;
}

function flagsOf(e: Entry): number {
  if (e.ident === 'iconly') { return e.font | FLAG_ICONLY; }
  return e.font | (e.ident === 'none' ? FLAG_NONE : (e.ident === 'unit' ? FLAG_UNIT : 0));
}

// The slots that make it into the payload, in payload order: empty groups skipped, the list stops
// before exceeding the byte cap. The position in this array is the slot index the watch's
// WidgetList_parse gives the slot (a rotating group is one slot).
function packedSlots(list: any): Slot[] {
  const slots = parseSlots(list);
  const out: Slot[] = [];
  let bytes = 0;
  for (let s = 0; s < slots.length; s++) {
    const slot = slots[s];
    const n = slot.members.length;
    if (n === 0) { continue; }
    const size = (slot.group && n >= 2) ? 3 + 2 * n : 2;
    if (bytes + size > MAX_LIST_BYTES) { break; }   // whole group only
    bytes += size;
    out.push(slot);
  }
  return out;
}

export function widgetListToPayload(list: any): number[] {
  const out: number[] = [];
  const slots = packedSlots(list);
  for (let s = 0; s < slots.length; s++) {
    const slot = slots[s];
    const n = slot.members.length;
    if (slot.group && n >= 2) {
      out.push(ROTATING_MARKER, n, slot.interval | (slot.type << 3) | (slot.delim << 5));
      for (let m = 0; m < n; m++) { out.push(slot.members[m].id, flagsOf(slot.members[m])); }
    } else {
      out.push(slot.members[0].id, flagsOf(slot.members[0]));
    }
  }
  return out;
}

// The WidgetAlarms bytes (docs/widget_contract.md; src/c/alarm_list.c): 10 bytes per alarmed plain
// row: list (0 centre, 1 left, 2 right), slot | member << 4 (slot index in the SANITIZED payload of that list, member 0 for a plain row or the 0..5 index in a group), (op << 5) |
// signals (Signal 1 + placement; Show has no bit here), int32 threshold in milli-units, little-endian, Signal 1 clear-after minutes
// 0..240 (0 = never), Signal 2 signals (border / vibe / highlight bits + 4 = Show of Signal 2 + 16 = Show of Signal 1), Signal 2 clear-after minutes. A placement-only alarm is sent as Signal 1 = Show. A clear time of a
// set without a signal is sent as 0. `lists` = the three lists in that order
// (after the plugin slot allocation, as for widgetListToPayload). Every member of a group may carry its own alarm.
// Placement = bits 2 and 4: none Always, 4 Blank, 16 Hidden (20 = the retired Replace, read as Hidden).
const SIG_BORDER = 1, SIG_VIBE = 2, SIG_HIGHLIGHT = 8, PLACE_BITS: any = { blank: 4, hidden: 16 };   // (the retired Replace, 20, is no longer written: the watch would read it as Hidden anyway)
const MAX_ALARM_RECORDS = 48;
const MAX_SLOT_INDEX = 15;       // byte 1 of an alarm / header record is slot | member << 4 (the watch holds 16 slots a list anyway)
function cleanClear(v: any): number { return (typeof v === 'number' && v >= 1) ? Math.min(ALARM_CLEAR_MAX, Math.round(v)) : 0; }
export function widgetAlarmsToPayload(lists: any[]): number[] {
  const out: number[] = [];
  for (let l = 0; l < 3 && l < lists.length; l++) {
    const slots = packedSlots(lists[l]);
    for (let s = 0; s < slots.length && s < MAX_SLOT_INDEX + 1; s++) {
     const slot = slots[s];
     const nm = (slot.group && slot.members.length >= 2) ? slot.members.length : 1;
     for (let mi = 0; mi < nm; mi++) {
      const a = slot.members[mi].alarm;
      if (!a || out.length >= MAX_ALARM_RECORDS * 10) { continue; }
      const bits = (x: any): number => (x ? ((x.border ? SIG_BORDER : 0) | (x.vibe ? SIG_VIBE : 0) | (x.highlight ? SIG_HIGHLIGHT : 0)) : 0);
      let show1 = a.show === true;           // (the legacy show: 'alarm' string is a placement, read below)
      const show2 = !!(a.sig2 && a.sig2.show === true);
      const sig1 = bits(a);
      const sig2 = bits(a.sig2);
      // a placement-only alarm (no signal in either set) is Signal 1 = Show, never clearing
      if (!sig1 && !show1 && !sig2 && !show2) { show1 = true; }
      let sig = sig1;
      // a row saved before `place` existed: show: 'alarm' / replace: 'empty' read as Blank
      const place = (a.place === 'replace' ? 'hidden' : a.place) || ((a.show === 'alarm' || a.replace === 'widget' || a.replace === 'empty') ? 'blank' : '');
      if (PLACE_BITS[place]) { sig |= PLACE_BITS[place]; }
      let milli = Math.round(a.value * 1000);
      if (milli > 2147483647) { milli = 2147483647; } else if (milli < -2147483648) { milli = -2147483648; }
      const u = milli >>> 0;
      out.push(l, s | (mi << 4), (ALARM_OPS.indexOf(a.op) << 5) | sig, u & 0xFF, (u >>> 8) & 0xFF, (u >>> 16) & 0xFF, (u >>> 24) & 0xFF,
        (sig1 || show1) ? cleanClear(a.clear) : 0, sig2 | (show2 ? 4 : 0) | (show1 ? 16 : 0), (sig2 || show2) ? cleanClear(a.sig2.clear) : 0);
     }
    }
  }
  return out;
}

// The WidgetHeaders bytes (docs/widget_contract.md; src/c/header_list.c): per header a record list (0 centre, 1 left,
// 2 right), slot | member << 4 (the SANITIZED payload's slot index, packedSlots, as the alarms), font 0..16, len 1..16,
// len UTF-8 bytes. Every member of a group may carry its own header. `lists` as widgetAlarmsToPayload.
export interface HeaderRecord { list: number; slot: number; member?: number; font: number; text: string; plugin?: number; dyn?: { pre: string[]; post: string[]; which: string }; reading?: string; shape?: string; }
export function widgetHeaderRecords(lists: any[]): HeaderRecord[] {
  const out: HeaderRecord[] = [];
  for (let l = 0; l < 3 && l < lists.length; l++) {
    const slots = packedSlots(lists[l]);
    for (let s = 0; s < slots.length && s < MAX_SLOT_INDEX + 1; s++) {
     const slot = slots[s];
     const nm = (slot.group && slot.members.length >= 2) ? slot.members.length : 1;
     for (let mi = 0; mi < nm; mi++) {
      const h = slot.members[mi].header;
      if (!h || (mi > 0 && slot.group && slot.type === 2)) { continue; }   // (an hstack draws member 0's header only: a stored one of members 1.. stays unsent)
      const bytes = headerBytes(h.text || '');
      const isReading = typeof h.reading === 'string';   // kept without text: the live value fills it in later
      if ((bytes.length === 0 && !isReading) || bytes.length > HEADER_MAX_BYTES) { continue; }
      const r: HeaderRecord = { list: l, slot: s, font: h.font, text: h.text || '' };
      if (mi > 0) { r.member = mi; }
      if (isReading) { r.plugin = slot.members[mi].id - PLUGIN_WID_BASE; r.reading = h.reading; if (h.shape) { r.shape = h.shape; } }
      if (h.dyn) { r.plugin = slot.members[mi].id - PLUGIN_WID_BASE; r.dyn = h.dyn; }
      out.push(r);
     }
    }
  }
  return out;
}

export function headerRecordsToPayload(recs: { list: number; slot: number; member?: number; font: number; text: string }[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < recs.length; i++) {
    const bytes = headerBytes(recs[i].text);
    if (bytes.length === 0 || bytes.length > HEADER_MAX_BYTES) { continue; }
    out.push(recs[i].list, (recs[i].slot & 15) | ((recs[i].member || 0) << 4), recs[i].font, bytes.length);
    for (let k = 0; k < bytes.length; k++) { out.push(bytes[k]); }
  }
  return out;
}

export function widgetHeadersToPayload(lists: any[]): number[] {
  return headerRecordsToPayload(widgetHeaderRecords(lists));
}

// The WidgetGfx bytes (docs/widget_contract.md; src/c/gfx_list.c): 14 bytes per row with a bar, a line graph or an icon alone of its own Height (kind 3, the height in the width byte), at most 16: list,
// slot | member << 4 (as the alarms), kind (1 bar, 2 graph), flags (1 horizontal, 2 battery style; a graph: tick sides 4 left, 8 right, 16 bottom, 32 top), width px (a bar's thickness / a
// graph's width; 0 = default), length px (a bar's; 0 = default), int32 min and max in milli-units (LE). A bar without a stored min / max gets the widget's default range (gfxDefaultRange);
// a graph sends the stored ones or 0 / 0 (its points are scaled on the phone). `lists` as widgetAlarmsToPayload.
export interface GfxRecord { list: number; slot: number; member?: number; kind: number; flags: number; w: number; len: number; min: number; max: number; }
export const GFX_MAX_RECORDS = 16;
export function widgetGfxRecords(lists: any[]): GfxRecord[] {
  const out: GfxRecord[] = [];
  for (let l = 0; l < 3 && l < lists.length; l++) {
    const slots = packedSlots(lists[l]);
    for (let s = 0; s < slots.length && s < MAX_SLOT_INDEX + 1; s++) {
     const slot = slots[s];
     const nm = (slot.group && slot.members.length >= 2) ? slot.members.length : 1;
     for (let mi = 0; mi < nm; mi++) {
      const m = slot.members[mi];
      const g = (slot.group && nm >= 2 && slot.type === 2) ? null : m.gfx;   // a Side by side member always shows its number
      if (!g && m.ih && out.length < GFX_MAX_RECORDS) {   // an icon alone of its own Height (a Side by side member too)
        const ir: GfxRecord = { list: l, slot: s, kind: 3, flags: 0, w: m.ih, len: 0, min: 0, max: 0 };
        if (mi > 0) { ir.member = mi; }
        out.push(ir);
        continue;
      }
      if (!g || out.length >= GFX_MAX_RECORDS) { continue; }
      const bar = g.kind === 'bar';
      const def = gfxDefaultRange(isPluginId(m.id) ? 'p' : m.id);
      const r: GfxRecord = { list: l, slot: s, kind: bar ? 1 : 2, flags: bar ? (g.horiz ? 1 : 0) | (g.battery ? 2 : 0) : graphSideFlags(g), w: (bar ? g.t : g.w) || 0, len: (bar ? g.len : 0) || 0,   // a bar's width byte is its thickness, then its length
        min: g.min !== undefined ? g.min : (bar ? def[0] : 0), max: g.max !== undefined ? g.max : (bar ? def[1] : 0) };
      if (mi > 0) { r.member = mi; }
      out.push(r);
     }
    }
  }
  return out;
}

function milliOf(v: number): number {
  const m = Math.round(v * 1000);
  return m > 2147483647 ? 2147483647 : (m < -2147483648 ? -2147483648 : m);
}

export function gfxRecordsToPayload(recs: GfxRecord[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < recs.length && i < GFX_MAX_RECORDS; i++) {
    const r = recs[i];
    out.push(r.list, (r.slot & 15) | ((r.member || 0) << 4), r.kind, r.flags, r.w, r.len || 0);
    [r.min, r.max].forEach((v) => {
      const u = milliOf(v) >>> 0;
      out.push(u & 0xFF, (u >>> 8) & 0xFF, (u >>> 16) & 0xFF, (u >>> 24) & 0xFF);
    });
  }
  return out;
}

export function widgetGfxToPayload(lists: any[]): number[] {
  return gfxRecordsToPayload(widgetGfxRecords(lists));
}

// The WidgetReveal bytes (docs/widget_contract.md; src/c/reveal_list.c): 3 bytes per row (a plain row or a group member) with a unit
// or header that shows only on a shake, at most 64: list, slot | member << 4 (as the alarms), mask (1 unit, 2 header). `lists` as
// widgetAlarmsToPayload.
export interface RevealRecord { list: number; slot: number; member?: number; mask: number; }
export const REVEAL_MAX_RECORDS = 64;
export function widgetRevealRecords(lists: any[]): RevealRecord[] {
  const out: RevealRecord[] = [];
  for (let l = 0; l < 3 && l < lists.length; l++) {
    const slots = packedSlots(lists[l]);
    for (let s = 0; s < slots.length && s < MAX_SLOT_INDEX + 1; s++) {
     const slot = slots[s];
     const nm = (slot.group && slot.members.length >= 2) ? slot.members.length : 1;
     for (let mi = 0; mi < nm; mi++) {
      const rv = slot.members[mi].reveal;
      if (!rv || out.length >= REVEAL_MAX_RECORDS) { continue; }
      const mask = (rv.unit ? 1 : 0) | (rv.header ? 2 : 0);
      if (mask === 0) { continue; }
      const r: RevealRecord = { list: l, slot: s, mask: mask };
      if (mi > 0) { r.member = mi; }
      out.push(r);
     }
    }
  }
  return out;
}

export function revealRecordsToPayload(recs: RevealRecord[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < recs.length && i < REVEAL_MAX_RECORDS; i++) { out.push(recs[i].list, (recs[i].slot & 15) | ((recs[i].member || 0) << 4), recs[i].mask); }
  return out;
}

export function widgetRevealToPayload(lists: any[]): number[] {
  return revealRecordsToPayload(widgetRevealRecords(lists));
}

// The WidgetUnits bytes (docs/widget_contract.md; src/c/unit_list.c): per custom unit text a record list (0 centre, 1 left, 2 right),
// slot | member << 4 (as the alarms), len 1..11, len UTF-8 bytes; at most 48 records. The LAST member of a Side by side group with a
// text shows it as the group's one unit at the end (the watch). `lists` as widgetAlarmsToPayload.
export interface UnitRecord { list: number; slot: number; member: number; text: string; }
export const UNIT_MAX_RECORDS = 48;
export function widgetUnitRecords(lists: any[]): UnitRecord[] {
  const out: UnitRecord[] = [];
  for (let l = 0; l < 3 && l < lists.length; l++) {
    const slots = packedSlots(lists[l]);
    for (let s = 0; s < slots.length && s < MAX_SLOT_INDEX + 1; s++) {
      const slot = slots[s];
      const isGroup = slot.group && slot.members.length >= 2;
      const nm = isGroup ? slot.members.length : 1;
      for (let mi = 0; mi < nm; mi++) {
        const t = slot.members[mi].unitText;
        if (t && out.length < UNIT_MAX_RECORDS) { out.push({ list: l, slot: s, member: mi, text: t }); }
      }
    }
  }
  return out;
}
function utf8Bytes(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) { c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00); }
    if (c < 0x80) { out.push(c); }
    else if (c < 0x800) { out.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
    else if (c < 0x10000) { out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
    else { out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
  }
  return out;
}
export function unitRecordsToPayload(recs: UnitRecord[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < recs.length && i < UNIT_MAX_RECORDS; i++) {
    const b = utf8Bytes(recs[i].text);
    if (b.length < 1 || b.length > 11) { continue; }
    out.push(recs[i].list, (recs[i].slot & 15) | ((recs[i].member & 15) << 4), b.length);
    for (let k = 0; k < b.length; k++) { out.push(b[k]); }
  }
  return out;
}
export function widgetUnitsToPayload(lists: any[]): number[] {
  return unitRecordsToPayload(widgetUnitRecords(lists));
}

// Plain widget ids (flags stripped, group markers removed) of a list, for the
// phone-side "which data sources are placed" decisions.
export function widgetListIds(list: any): number[] {
  const p = widgetListToPayload(list);
  const ids: number[] = [];
  let i = 0;
  while (i < p.length) {
    if (p[i] === ROTATING_MARKER) {
      const n = p[i + 1];
      for (let m = 0; m < n; m++) { ids.push(p[i + 3 + 2 * m]); }
      i += 3 + 2 * n;
    } else {
      ids.push(p[i]);
      i += 2;
    }
  }
  return ids;
}
