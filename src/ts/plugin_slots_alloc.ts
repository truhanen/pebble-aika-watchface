// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Plugin slot allocation, run on the phone when the config page is saved. The widget lists
   hold plugin rows as { id: 'p', sel, ident, font } (config_widget_dialog.ts); the watch only
   knows plugin slots 0..31 = widget ids 144..175 and the phone's plugin_selections
   (localStorage, an array indexed by slot, read by plugins.ts) says what each slot reads.
   allocatePluginSlots gives every DISTINCT selection of the three lists (rotating members
   included) one slot -- the same selection placed twice shares it -- keeping the slot a
   selection already had in the previous plugin_selections (so the watch's persisted values
   stay valid), reusing freed slots lowest-first, and rewrites the plugin rows to
   { id: 144 + slot, ident, font } for widget_list_payload.ts. A selection beyond the 32 slots
   is dropped (its rows become Empty): the dialog stops that from being saved.
   Pure: no Pebble globals (tests/plugin_slots_alloc.test.js). */

import { cleanSel, selKey, collectSels, selHasIcon, iconPxFor, normFont, ICON_PX_LARGE, migrateLegacyList, fmtFromLegacy, cleanAlarm, alarmKind, cleanHeader, MAX_PLUGIN_SELECTIONS, PLUGIN_BASE } from './config_widget_dialog';
import { pluginHeaderPieces, composeHeader } from './header_text';
import { PluginSelection, normalizeFmt } from './plugins_parse';
import { normalizeRows as normalizeCoinRows, labelFor as coinLabel } from './crypto_parse';
import { normalizeRows as normalizeCurrencyRows, labelFor as pairLabel } from './currency_parse';

// A row selection -> the phone-side stored form (shape 'icon' / 't' / 'b' / 'x' / 'l' / 's' + stat / absent = numeric, no label).
export function toStoredSelection(sel: any): PluginSelection {
  const out: PluginSelection = { category: sel.category, item: sel.item, property: sel.property };
  if (sel.shape === 'n' && sel.property2) { out.property2 = sel.property2; }
  if (sel.plugin) { out.plugin = sel.plugin; }
  if (sel.instanceId) { out.instanceId = sel.instanceId; }
  if (sel.shape === 'i') { out.shape = 'icon'; }
  else if (sel.shape === 't') { out.shape = 't'; if (sel.dfmt) { out.dfmt = sel.dfmt; } }
  else if (sel.shape === 'b') { out.shape = 'b'; }
  else if (sel.shape === 'x') { out.shape = 'x'; }
  else if (sel.shape === 'l') { out.shape = 'l'; }
  else if (sel.shape === 's' && sel.stat) { out.shape = 's'; out.stat = { fn: sel.stat.fn, hours: sel.stat.hours }; }
  if (sel.iconProperty) { out.iconProperty = sel.iconProperty; }
  if (sel.px === ICON_PX_LARGE) { out.px = ICON_PX_LARGE; }   // 46 px icon (absent = 23)
  const fmt = (sel.shape === 'n' || sel.shape === 's') ? normalizeFmt(sel.fmt) : null;
  if (fmt) { out.fmt = fmt; }
  return out;
}

export interface Allocation {
  lists: any[][];                          // the lists with plugin rows rewritten to ids 144+slot
  selections: (PluginSelection | null)[];  // by slot, null = unused (trailing nulls trimmed)
  dropped: number;                         // distinct selections that did not fit
}

// Default font of the three lists (config_clay.ts defaultFont), in LIST_KEYS order: it resolves font 31.
export const LIST_DEFAULT_FONTS = [7, 5, 5];

function rewriteEntry(e: any, slotOf: Record<string, number>, def: number): any {
  if (!e || typeof e !== 'object' || e.id !== 'p') { return e; }
  const sel = cleanSel(e.sel);
  if (sel) {
    delete sel.px;
    if (selHasIcon(sel) && iconPxFor(normFont(e.font), def) === ICON_PX_LARGE) { sel.px = ICON_PX_LARGE; }
  }
  const slot = sel ? slotOf[selKey(sel)] : undefined;
  if (slot === undefined) { return { id: 0, ident: 'icon', font: e.font }; }
  const out: any = { id: PLUGIN_BASE + slot, ident: e.ident, font: e.font };
  const alarm = sel ? cleanAlarm(e.alarm, alarmKind({ id: 'p', sel: sel })) : null;   // numeric, statistic or On / Off readings only
  if (alarm) { out.alarm = alarm; }
  // The header, composed here while the selection (and its label snapshot) is still known: {parts, font, text}.
  const header = cleanHeader(e.header, true);
  const pieces = header ? pluginHeaderPieces(e.sel, header.parts) : null;
  const text = pieces ? composeHeader(pieces.pre.concat(pieces.which === null ? [] : [pieces.which], pieces.post)) : '';
  if (header && pieces && text !== '') {
    header.text = text;
    // Which follows the live instance name (header_live.ts): the pieces around it and the snapshot as its last known value
    if (pieces.which !== null) { header.dyn = { pre: pieces.pre, post: pieces.post, which: pieces.which }; }
    out.header = header;
  }
  return out;
}

export function allocatePluginSlots(lists: any[], prev: (PluginSelection | null)[]): Allocation {
  const distinct = collectSels(lists, LIST_DEFAULT_FONTS);
  const used: boolean[] = [];
  const slotOf: Record<string, number> = {};
  // keep the previous slot of every selection that is still placed
  const prevKeys: (string | null)[] = [];
  for (let s = 0; s < prev.length && s < MAX_PLUGIN_SELECTIONS; s++) {
    const c = prev[s] ? cleanSel(prev[s]) : null;
    prevKeys.push(c ? selKey(c) : null);
  }
  for (let d = 0; d < distinct.length; d++) {
    const k = selKey(distinct[d]);
    for (let s = 0; s < prevKeys.length; s++) {
      if (!used[s] && prevKeys[s] === k) { used[s] = true; slotOf[k] = s; break; }
    }
  }
  // the rest take the lowest free slots
  let dropped = 0;
  for (let d = 0; d < distinct.length; d++) {
    const k = selKey(distinct[d]);
    if (slotOf[k] !== undefined) { continue; }
    let s = 0;
    while (s < MAX_PLUGIN_SELECTIONS && used[s]) { s++; }
    if (s >= MAX_PLUGIN_SELECTIONS) { dropped++; continue; }
    used[s] = true;
    slotOf[k] = s;
  }
  const selections: (PluginSelection | null)[] = [];
  for (let d = 0; d < distinct.length; d++) {
    const s = slotOf[selKey(distinct[d])];
    if (s === undefined) { continue; }
    while (selections.length <= s) { selections.push(null); }
    selections[s] = toStoredSelection(distinct[d]);
  }
  const out: any[][] = [];
  for (let a = 0; a < lists.length; a++) {
    const list: any[] = Array.isArray(lists[a]) ? lists[a] : [];
    out.push(list.map((slot: any) => {
      if (slot && typeof slot === 'object' && slot.rotating) {
        const g: any = {};
        Object.keys(slot).forEach((key) => { g[key] = slot[key]; });
        g.members = (Array.isArray(slot.members) ? slot.members : []).map((m: any) => rewriteEntry(m, slotOf, LIST_DEFAULT_FONTS[a]));
        return g;
      }
      return rewriteEntry(slot, slotOf, LIST_DEFAULT_FONTS[a]);
    }));
  }
  return { lists: out, selections: selections, dropped: dropped };
}

export const LIST_KEYS = ['WidgetListCenter', 'WidgetList', 'WidgetListRight'];

// The display names of the configured coins / pairs ({ c: { wid: 'BTC/USD' }, u: { wid: 'EUR/USD' } }
// from the Clay CryptoList / CurrencyList), the label snapshots of the migrated 1.x
// crypto / currency rows (migrateAikaEntry in config_widget_dialog.ts), plus the number format
// the rows' 1.x precision / trim become ({ cf: { wid: {dp?, trim?} }, uf: ... }, only for rows that
// still carry p / t: legacyFormats).
export function legacyNames(stored: any): { c: Record<string, string>; u: Record<string, string>; cf: Record<string, any>; uf: Record<string, any> } {
  const out = { c: {} as Record<string, string>, u: {} as Record<string, string>, cf: {} as Record<string, any>, uf: {} as Record<string, any> };
  if (!stored || typeof stored !== 'object') { return out; }
  normalizeCoinRows(stored.CryptoList).forEach((r) => { out.c[String(r.wid)] = coinLabel(r); });
  normalizeCurrencyRows(stored.CurrencyList).forEach((r) => { out.u[String(r.wid)] = pairLabel(r); });
  out.cf = legacyFormats(stored.CryptoList);
  out.uf = legacyFormats(stored.CurrencyList);
  return out;
}

// { wid: {dp?, trim?} } from the raw coin / pair rows that still hold the 1.x `p` / `t` fields.
function legacyFormats(rows: any): Record<string, any> {
  const out: Record<string, any> = {};
  (Array.isArray(rows) ? rows : []).forEach((r: any) => {
    if (!r || typeof r !== 'object' || (r.p === undefined && r.t === undefined)) { return; }
    const f = fmtFromLegacy(r.p, r.t);
    if (f) { out[String(parseInt(r.wid, 10))] = f; }
  });
  return out;
}

// Drops the 1.x precision / trim fields of the raw coin / pair rows once the widgets carry the
// format; true when any row had one.
function dropLegacyFormats(rows: any): boolean {
  let changed = false;
  (Array.isArray(rows) ? rows : []).forEach((r: any) => {
    if (r && typeof r === 'object' && (r.p !== undefined || r.t !== undefined)) { delete r.p; delete r.t; changed = true; }
  });
  return changed;
}

// Widget 38 (Bluetooth) was an icon-only widget with no identifier switch, so every saved row of
// it stores ident 'icon'; it is a boolean now (On / Off + the rune) and 'icon' means Value + icon.
// Once, when the 2.0 phone app first runs (the caller keeps the done flag), such rows become 'iconly'
// (the rune alone), so they keep the look they had. Rows and rotating members, in place; true when
// any row changed. Not idempotent on its own: a later Value + icon choice is 'icon' again.
export function migrateBluetoothRune(stored: any): boolean {
  if (!stored || typeof stored !== 'object') { return false; }
  let changed = false;
  const fix = (e: any) => {
    if (e && typeof e === 'object' && e.id === 38 && e.ident !== 'iconly') { e.ident = 'iconly'; changed = true; }
  };
  LIST_KEYS.forEach((k) => {
    (Array.isArray(stored[k]) ? stored[k] : []).forEach((slot: any) => {
      if (slot && typeof slot === 'object' && slot.rotating) { (Array.isArray(slot.members) ? slot.members : []).forEach(fix); }
      else { fix(slot); }
    });
  });
  return changed;
}

// Migrates 1.x plugin rows (id 144+n), weather widgets and crypto / currency
// widgets (the electricity ones become Empty) of a clay-settings object to plugin rows, in place.
// The slot-n selections come from the 1.x PluginList value when it is there, else from
// `selections` (plugin_selections). Removes the obsolete PluginList key. Returns whether
// anything changed. Idempotent.
export function migrateClaySettings(stored: any, selections: (PluginSelection | null)[]): boolean {
  if (!stored || typeof stored !== 'object') { return false; }
  const legacy: any = (Array.isArray(stored.PluginList) && stored.PluginList.length > 0) ? stored.PluginList : selections;
  const names = legacyNames(stored);
  let changed = false;
  LIST_KEYS.forEach((k) => {
    if (!Array.isArray(stored[k])) { return; }
    const r = migrateLegacyList(stored[k], legacy, names);
    if (r.changed) { stored[k] = r.list; changed = true; }
  });
  if (stored.PluginList !== undefined) { delete stored.PluginList; changed = true; }
  // the rows' precision / trim live on the widgets now (sel.fmt); dropping them keeps this idempotent
  if (dropLegacyFormats(stored.CryptoList)) { changed = true; }
  if (dropLegacyFormats(stored.CurrencyList)) { changed = true; }
  return changed;
}
