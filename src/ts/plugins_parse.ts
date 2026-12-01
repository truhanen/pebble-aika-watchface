// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Pure helpers for the plugin-sourced widgets (ids 144..175): selection parsing,
   instance picking, value formatting and the PluginData wire string. No Pebble
   globals, so unit-testable with `node --test` (tests/plugins_parse.test.js).
   Wire format (KEEP IN SYNC with src/c/plugin_slots.c): PluginData is a string of
   `slot<US>value<US>unit<US>icon` records, US = 0x1f, four fields per record, slot 0..31
   (widget id = 144 + slot); icon is "1" when a bitmap accompanies the slot (an icon slot,
   or a value slot with an `iconProperty`), else "0". An icon slot's value is ICON_MARK
   ("@"); a bitmap follows in one AppMessage per slot (buildIconMessage: PluginIconSlot / Width / Height / Palette /
   Pixels, byte arrays), so it never competes with PluginData. */

export const MAX_PLUGINS = 32;       // matches PLUGIN_SLOT_COUNT in src/c/plugin_slots.h
export const PLUGIN_WID_BASE = 144;  // matches WL_PLUGIN_WID_BASE in src/c/widget_list.h
export const NO_DATA = '--';
export const ICON_MARK = '@';        // PluginData value of a slot that shows a bitmap
export const ICON_PIXEL_SIZE = 23;   // = WL_ICON_H: the size requested via iconPixelSize
const MAX_ICON_DIM = 23;             // matches PLUGIN_ICON_MAX_DIM in src/c/plugin_slots.h
const MAX_VALUE_BYTES = 11;          // watch buffers are 12 incl. NUL
const MAX_UNIT_BYTES = 11;
const DELIM = '\x1f';

export interface PluginSelection {
  plugin?: string;        // plugin uuid; absent = any plugin offering the source
  category: string;
  item: string;
  instanceId?: string;    // instance UUID (or its 1-based number); absent = first
  property: string;
  shape?: 'icon' | 't' | 's';   // absent = numericValue; 'icon' = the 3-colour bitmap shape; 't' = timestamp ("H:MM"); 's' = series statistic (`stat`)
  stat?: { fn: 'hi' | 'lo' | 'avg' | 'sum'; hours: number };   // shape 's': a statistic over the next `hours` of a series property (computed in phase 6; reads "--" until then)
  iconProperty?: string;  // numeric / timestamp selections: an icon property of the same item, shown beside the value
}

// A decoded icon: 4bpp palette-indexed pixels (rows of ceil(w/2) bytes) + 3 palette bytes
// (GColor8: black, white, clear).
export interface PluginIcon { width: number; height: number; palette: number[]; pixels: number[]; }

// `icon` is the bitmap that accompanies the slot: the whole slot for an icon selection (value
// ICON_MARK), or the extra icon of a value slot (the selection's iconProperty).
export interface PluginResult { slot: number; value: string; unit: string; icon?: PluginIcon; }

function str(v: any): string | undefined {
  return (typeof v === 'string' && v !== '') ? v : undefined;
}

// One stored selection -> a clean PluginSelection, or null when unusable.
export function normalizeSelection(raw: any): PluginSelection | null {
  if (!raw || typeof raw !== 'object') { return null; }
  const category = str(raw.category), item = str(raw.item), property = str(raw.property);
  if (!category || !item || !property) { return null; }
  const sel: PluginSelection = { category: category, item: item, property: property };
  const plugin = str(raw.plugin);
  if (plugin) { sel.plugin = plugin; }
  const inst = (typeof raw.instanceId === 'number') ? String(raw.instanceId) : str(raw.instanceId);
  if (inst) { sel.instanceId = inst; }
  if (raw.shape === 'icon' || raw.shape === 'i') { sel.shape = 'icon'; }
  else if (raw.shape === 't') { sel.shape = 't'; }
  else if (raw.shape === 's') {
    const st = raw.stat, hours = st ? parseInt(st.hours, 10) : NaN;
    if (!st || ['hi', 'lo', 'avg', 'sum'].indexOf(st.fn) === -1 || isNaN(hours) || hours < 1 || hours > 48) { return null; }
    sel.shape = 's';
    sel.stat = { fn: st.fn, hours: hours };
  }
  const iconProp = str(raw.iconProperty);
  if (iconProp && (sel.shape === undefined || sel.shape === 't') && iconProp !== property) { sel.iconProperty = iconProp; }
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

// Selection groups sharing one subscription: same plugin + category + item.
export interface SelectionGroup {
  plugin?: string;
  category: string;
  item: string;
  properties: string[];
  slots: number[];
  icons: boolean;         // some slot of the group shows an icon (icon selection or iconProperty): subscribe with iconPixelSize
}

export function groupSelections(sels: (PluginSelection | null)[]): SelectionGroup[] {
  const groups: SelectionGroup[] = [];
  const byKey: Record<string, SelectionGroup> = {};
  for (let i = 0; i < sels.length; i++) {
    const s = sels[i];
    if (!s || s.shape === 's') { continue; }   // series statistics are not subscribed to yet (phase 6): their slot reads "--"
    const key = (s.plugin || '') + '|' + s.category + '|' + s.item;
    let g = byKey[key];
    if (!g) {
      g = { plugin: s.plugin, category: s.category, item: s.item, properties: [], slots: [], icons: false };
      byKey[key] = g;
      groups.push(g);
    }
    if (g.properties.indexOf(s.property) === -1) { g.properties.push(s.property); }
    if (s.iconProperty && g.properties.indexOf(s.iconProperty) === -1) { g.properties.push(s.iconProperty); }
    g.slots.push(i);
    if (s.shape === 'icon' || s.iconProperty) { g.icons = true; }
  }
  return groups;
}

// The instance a selection reads: the one whose instanceId matches, else (for a bare
// number) the 1-based n-th, else -- only when no instanceId was chosen -- the first.
export function pickInstance(envelope: any, instanceId?: string): PebblePluginInstance | null {
  const list: PebblePluginInstance[] =
    (envelope && Array.isArray(envelope.instances)) ? envelope.instances : [];
  if (list.length === 0) { return null; }
  if (!instanceId) { return list[0]; }
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].instanceId === instanceId) { return list[i]; }
  }
  if (/^\d+$/.test(instanceId)) {
    const n = parseInt(instanceId, 10);
    if (n >= 1 && n <= list.length) { return list[n - 1]; }
  }
  return null;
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

// An envelope icon `{pixels, palette, width, height}` (base64 strings) -> PluginIcon, or
// null when missing, undecodable, oversized or too short for width x height.
export function decodeIcon(raw: any): PluginIcon | null {
  if (!raw || typeof raw !== 'object') { return null; }
  const w = raw.width, h = raw.height;
  if (typeof w !== 'number' || typeof h !== 'number' || w < 1 || h < 1 || w > MAX_ICON_DIM
      || h > MAX_ICON_DIM || Math.floor(w) !== w || Math.floor(h) !== h) { return null; }
  const pixels = base64ToBytes(raw.pixels), palette = base64ToBytes(raw.palette);
  if (!pixels || !palette || palette.length !== 3) { return null; }
  const need = h * Math.ceil(w / 2);
  if (pixels.length < need) { return null; }
  return { width: w, height: h, palette: palette, pixels: pixels.slice(0, need) };
}

// The icon AppMessage of one slot (own message: ~290 bytes of byte arrays).
export function buildIconMessage(slot: number, icon: PluginIcon): Record<string, any> {
  return { PluginIconSlot: slot, PluginIconWidth: icon.width, PluginIconHeight: icon.height,
    PluginIconPalette: icon.palette, PluginIconPixels: icon.pixels };
}

// A cheap identity of an icon for the unchanged-bitmap check.
export function iconKey(icon: PluginIcon): string {
  return icon.width + 'x' + icon.height + ':' + icon.palette.join(',') + ':' + icon.pixels.join(',');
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

// "H:MM" local time of an epoch-seconds timestamp: 24 h ("0:05", "13:40") or 12 h without a
// suffix ("12:05" at midnight, "1:40" at 13:40). Non-finite / absurd -> "--".
export function formatTimestamp(epochSec: any, is24h: boolean): string {
  if (typeof epochSec !== 'number' || !isFinite(epochSec) || Math.abs(epochSec) > 8.64e12) { return NO_DATA; }
  const d = new Date(epochSec * 1000);
  let h = d.getHours();
  if (isNaN(h)) { return NO_DATA; }
  const m = d.getMinutes();
  if (!is24h) { h = h % 12; if (h === 0) { h = 12; } }
  return h + ':' + (m < 10 ? '0' : '') + m;
}

// The watch's clock style is not available to the phone JS (the shape docs leave rendering to
// the watch); use the phone's locale clock when Intl reports it, else 24 h. TODO: have the
// watch report clock_is_24h_style() so a mismatch between phone locale and watch cannot happen.
export function phoneIs24h(): boolean {
  try {
    const o = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions() as any;
    if (typeof o.hour12 === 'boolean') { return !o.hour12; }
  } catch (e) { /* no Intl in this JS runtime */ }
  return true;
}

// The decoded icon of a selection's iconProperty, or null (none chosen / not decodable).
function iconOf(inst: any, sel: PluginSelection): PluginIcon | null {
  if (!sel.iconProperty) { return null; }
  const ip = inst && inst.properties ? inst.properties[sel.iconProperty] : undefined;
  return decodeIcon(ip ? (ip as any).icon : undefined);
}

// The slot's result for a selection, read from the fetched envelope: formatted value
// + unit, or "--" / "" when the instance, property or shape is missing. `is24h` only matters
// for timestamp selections. A numeric selection with an iconProperty also carries that
// property's icon when it decoded (else the slot is a plain value slot).
export function resultFor(slot: number, sel: PluginSelection, envelope: any, is24h: boolean = true): PluginResult {
  if (sel.shape === 's') { return noData(slot); }   // series statistics: phase 6 computes them
  const inst = pickInstance(envelope, sel.instanceId);
  const prop = inst && inst.properties ? inst.properties[sel.property] : undefined;
  if (sel.shape === 'icon') {
    const icon = decodeIcon(prop ? (prop as any).icon : undefined);
    return icon ? { slot: slot, value: ICON_MARK, unit: '', icon: icon } : noData(slot);
  }
  if (sel.shape === 't') {
    const ts = prop ? (prop as any).timestamp : undefined;
    const text = ts ? formatTimestamp(ts.value, is24h) : NO_DATA;
    if (text === NO_DATA) { return noData(slot); }
    const tres: PluginResult = { slot: slot, value: text, unit: '' };
    const ticon = iconOf(inst, sel);
    if (ticon) { tres.icon = ticon; }
    return tres;
  }
  const nv = prop ? prop.numericValue : undefined;
  if (!nv || typeof nv.value !== 'number') { return noData(slot); }
  const value = formatNumber(nv.value);
  if (value === NO_DATA) { return noData(slot); }
  const unit = typeof nv.unit === 'string'
    ? truncateUtf8(nv.unit.replace(/[\x00-\x1f]/g, ''), MAX_UNIT_BYTES) : '';
  const res: PluginResult = { slot: slot, value: value, unit: unit };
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
    parts.push(String(i), r.value, r.unit, r.icon ? '1' : '0');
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
