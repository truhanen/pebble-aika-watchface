// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* Plugin slot allocation, run on the phone when the config page is saved. The widget lists
   hold plugin rows as { id: 'p', sel, ident, font } (config_widget_dialog.ts); the watch only
   knows plugin slots 0..31 = widget ids 144..175 and the phone's plugin_selections
   (localStorage, an array indexed by slot, read by plugins.ts) says what each slot reads.
   allocatePluginSlots gives every DISTINCT selection of the three lists (group members
   included) one slot -- the same selection placed twice shares it -- keeping the slot a
   selection already had in the previous plugin_selections (so the watch's persisted values
   stay valid), reusing freed slots lowest-first, and rewrites the plugin rows to
   { id: 144 + slot, ident, font } for widget_list_payload.ts. A selection beyond the 32 slots
   is dropped (its rows become Empty): the dialog stops that from being saved.
   Pure: no Pebble globals (tests/plugin_slots_alloc.test.js). */

import { isGroupSlot, fuseHstackRow, cleanSel, placedSel, selKey, collectSels, selPxFor, placeStack, stackBase, cleanStack, ICON_PX_SMALL, normFont, migrateLegacyList, cleanAlarm, alarmKind, cleanHeader, cleanGfx, cleanIh, MAX_PLUGIN_SELECTIONS, PLUGIN_BASE, COUNT_PROPERTY } from './config_widget_dialog';
import { pluginHeaderPieces, composeHeader } from './header_text';
import { PluginSelection, normalizeFmt } from './plugins_parse';
import { cleanGraph, graphTickFlags, GRAPH_TICKS_V, GRAPH_TICKS_T } from './plugin_series_graph';

// A row selection -> the phone-side stored form (shape 'icon' / 't' / 'b' / 'x' / 'l' / 's' + stat / absent = numeric, no label).
export function toStoredSelection(sel: any): PluginSelection {
  const out: PluginSelection = { category: sel.category, item: sel.item, property: sel.property };
  if (sel.property2 && ['n', 't', 'b', 'x', 'l'].indexOf(sel.shape) !== -1) { out.property2 = sel.property2; if (sel.shape2) { out.shape2 = sel.shape2; } }
  if (sel.more && sel.more.length && ['n', 't', 'b', 'x', 'l'].indexOf(sel.shape) !== -1) {   // a fused hstack (fuseHstacks)
    out.more = sel.more.map((m: any) => { const e: any = { property: m.property, shape: m.shape }; if (m.fmt) { e.fmt = m.fmt; } return e; });
    if (sel.delim) { out.delim = sel.delim; }
    if (sel.units) { out.units = true; }
  }
  if (sel.unitText) { out.unitText = sel.unitText; }
  if (sel.plugin) { out.plugin = sel.plugin; }
  if (sel.instanceId) { out.instanceId = sel.instanceId; if (typeof sel.instanceIdx === 'number') { out.instanceIdx = sel.instanceIdx; } }
  else if (typeof sel.instanceIdx === 'number') { out.instanceIdx = sel.instanceIdx; }   // by position: the Nth instance the plugin lists now
  if (sel.shape === 'i') { out.shape = 'icon'; }
  else if (sel.shape === 'm') { out.shape = 'image'; }
  else if (sel.shape === 't') { out.shape = 't'; if (sel.dfmt) { out.dfmt = sel.dfmt; } if (sel.week) { out.week = sel.week; } if (sel.far) { out.far = sel.far; } }
  else if (sel.shape === 'b') { out.shape = 'b'; }
  else if (sel.shape === 'x') { out.shape = 'x'; }
  else if (sel.shape === 'l') { out.shape = 'l'; }
  else if (sel.shape === 's' && sel.stat) { out.shape = 's'; out.stat = { fn: sel.stat.fn, hours: sel.stat.hours }; if (sel.stat.back > 0) { out.stat.back = sel.stat.back; } }
  else if (sel.shape === 'g') { out.shape = 'g'; out.graph = cleanGraph(sel.graph); }
  if (sel.iconProperty) { out.iconProperty = sel.iconProperty; }
  if (stackBase(sel.property) !== '') { out.stack = cleanStack(sel.stack); }   // an icon stack: its options (by, max, dir, len)
  if (sel.px && sel.px !== ICON_PX_SMALL) { out.px = sel.px; }   // the bitmap's height in px (absent = 23)
  const fmt = (sel.shape === 'n' || sel.shape === 's') ? normalizeFmt(sel.fmt) : null;
  if (fmt) { out.fmt = fmt; }
  // refresh: the shortest custom refresh (minutes) of the widgets sharing the slot; refreshDef: one of them uses the
  // plugin's own interval, so the slot refreshes at min(refresh, plugin interval), resolved at fetch time (plugin_refresh.ts)
  if (sel.refresh) { out.refresh = sel.refresh; }
  if (sel.refreshDef && sel.refresh) { out.refreshDef = true; }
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
  const sel = placedSel(e, def);   // the selection as placed (icon size, stack length, the row's custom unit text)
  const slot = sel ? slotOf[selKey(sel)] : undefined;
  if (slot === undefined) { return { id: 0, ident: 'icon', font: e.font }; }
  const out: any = { id: PLUGIN_BASE + slot, ident: e.ident, font: e.font };
  const alarm = sel ? cleanAlarm(e.alarm, alarmKind({ id: 'p', sel: sel })) : null;   // numeric, statistic or On / Off readings only
  if (alarm) { out.alarm = alarm; }
  const isGraph = !!sel && sel.shape === 'g';   // a graph reading always carries its graph record (the watch draws nothing without it); a bar only on a number
  const gfx = sel ? cleanGfx(e.gfx, alarmKind({ id: 'p', sel: sel }) === 'n' && !sel.property2 && !sel.more, true) : null;   // a bar / graph: numeric, statistic or graph readings only
  if (gfx && (gfx.kind === 'graph') === isGraph) { out.gfx = gfx; } else if (isGraph) { out.gfx = { kind: 'graph' }; }
  // a graph's axis ticks that are off travel beside its record to widget_list_payload.ts (absent = both on): the selection is gone by then
  const ticks = isGraph ? graphTickFlags(sel!.graph) : GRAPH_TICKS_V | GRAPH_TICKS_T;
  if (ticks !== (GRAPH_TICKS_V | GRAPH_TICKS_T)) { out.gfxTicks = ticks; }
  const ih = cleanIh(e);   // the Height of an icon alone (a bitmap reading, an icon property in Icon only)
  if (ih !== undefined) { out.ih = ih; }
  if (e.reveal) { out.reveal = e.reveal; }   // cleaned against the row when the payload entry is built (widget_list_payload.ts)
  // The header, composed here while the selection (and its label snapshot) is still known: {parts, font, text}.
  const header = cleanHeader(e.header, true);
  if (header && header.reading !== undefined) {   // a reading header follows the live value: its text is filled in by config_apply
    header.text = '';
    out.header = header;
    return out;
  }
  if (header && header.text !== undefined) {   // a custom text: as typed, never live
    if (header.text !== '') { out.header = header; }
    return out;
  }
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

const isGroup = isGroupSlot;

/* An hstack whose members are ALL plugin value readings of one source (same plugin, category, item and instance) is
   compiled here into ONE plugin row: member 0's row with `sel.more` = the other readings and `sel.delim` = the group's
   delimiter (resultFor / fusedResult in plugins_parse.ts joins them into one value); for the watch it is a plain slot with
   no group header. What is taken from member 0: the font, the header, the alarm (so the raw value the alarm compares is
   member 0's), the icon (an iconProperty and its size); the other members' icon, header and font are not used (the watch's
   hstack draws only member 0's icon and header either). The identifier shows units (`sel.units`) only when every member is
   in unit mode, else member 0's identifier is kept and no unit is written. The refresh is the shortest custom one.
   Also done for an hstack that is a MEMBER of another group (the only nesting: a former "Reading 2" inside a rotating group
   or a replacer), which then is one plain member. Not fused (stays a watch-side hstack): a member that is not a plugin row, another source, an icon / image / statistic /
   stack / count reading, a row with property2, or a member 1.. with an alarm of its own (the fused slot has no member
   to hold it). The delimiter / unit-once rules and the cut of a too long value: fusedResult. */
export function fuseHstacks(lists: any[]): any[] {
  const fuse = (slot: any): any => {
    if (!isGroup(slot)) { return slot; }
    const fused = fuseHstackRow(slot);
    if (fused) { return fused; }
    if (!Array.isArray(slot.members)) { return slot; }
    // A group inside a group is only a fused hstack (one plugin slot = one plain member); any other nested group, and an
    // hstack that cannot be fused, counts as its first member.
    if (!slot.members.some((m: any) => isGroup(m))) { return slot; }
    const g: any = {};
    Object.keys(slot).forEach((key) => { g[key] = slot[key]; });
    g.members = slot.members.map((m: any) => {
      if (!isGroup(m)) { return m; }
      const f = fuseHstackRow(m);
      if (f) { return f; }
      const inner = Array.isArray(m.members) ? m.members : [];
      return inner.length && !isGroup(inner[0]) ? inner[0] : { id: 0, ident: 'icon', font: 31 };
    });
    return g;
  };
  return lists.map((list: any) => (Array.isArray(list) ? list.map(fuse) : list));
}

export function allocatePluginSlots(lists0: any[], prev: (PluginSelection | null)[]): Allocation {
  const lists = fuseHstacks(lists0);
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
      if (isGroup(slot)) {
        const g: any = {};
        Object.keys(slot).forEach((key) => { g[key] = slot[key]; });
        const hidden = slot.group === 'hstack';   // an hstack draws member 0's header only: a stored header of members 1.. is not sent
        g.members = (Array.isArray(slot.members) ? slot.members : []).map((m: any, mi: number) => {
          if (hidden && mi > 0 && m && typeof m === 'object' && m.header) {
            const c: any = {};
            Object.keys(m).forEach((key) => { if (key !== 'header') { c[key] = m[key]; } });
            m = c;
          }
          return rewriteEntry(m, slotOf, LIST_DEFAULT_FONTS[a]);
        });
        return g;
      }
      return rewriteEntry(slot, slotOf, LIST_DEFAULT_FONTS[a]);
    }));
  }
  return { lists: out, selections: selections, dropped: dropped };
}

export const LIST_KEYS = ['WidgetListCenter', 'WidgetList', 'WidgetListRight'];

// Widget 38 (Bluetooth) was an icon-only widget with no identifier switch, so every saved row of
// it stores ident 'icon'; it is a boolean now (On / Off + the rune) and 'icon' means Value + icon.
// Once, when the 2.0 phone app first runs (the caller keeps the done flag), such rows become 'iconly'
// (the rune alone), so they keep the look they had. Rows and group members, in place; true when
// any row changed. Not idempotent on its own: a later Value + icon choice is 'icon' again.
export function migrateBluetoothRune(stored: any): boolean {
  if (!stored || typeof stored !== 'object') { return false; }
  let changed = false;
  const fix = (e: any) => {
    if (e && typeof e === 'object' && e.id === 38 && e.ident !== 'iconly') { e.ident = 'iconly'; changed = true; }
  };
  LIST_KEYS.forEach((k) => {
    (Array.isArray(stored[k]) ? stored[k] : []).forEach((slot: any) => {
      if (isGroupSlot(slot)) { (Array.isArray(slot.members) ? slot.members : []).forEach(function fixMember(m: any) { if (isGroupSlot(m)) { (Array.isArray(m.members) ? m.members : []).forEach(fix); } else { fix(m); } }); }
      else { fix(slot); }
    });
  });
  return changed;
}

// Migrates 1.x plugin rows (id 144+n) and weather widgets of a clay-settings object to plugin rows,
// in place; the electricity / crypto / currency widgets and the rows of Aika's former own plugin
// become Empty.
// The slot-n selections come from the 1.x PluginList value when it is there, else from
// `selections` (plugin_selections). Removes the obsolete PluginList key. Returns whether
// anything changed. Idempotent.
export function migrateClaySettings(stored: any, selections: (PluginSelection | null)[]): boolean {
  if (!stored || typeof stored !== 'object') { return false; }
  const legacy: any = (Array.isArray(stored.PluginList) && stored.PluginList.length > 0) ? stored.PluginList : selections;
  let changed = false;
  LIST_KEYS.forEach((k) => {
    if (!Array.isArray(stored[k])) { return; }
    const r = migrateLegacyList(stored[k], legacy);
    if (r.changed) { stored[k] = r.list; changed = true; }
  });
  if (stored.PluginList !== undefined) { delete stored.PluginList; changed = true; }
  return changed;
}
