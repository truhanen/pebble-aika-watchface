// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* Live widget headers: the "Which" part of a plugin row's header is the instance name (a weather widget on the
   phone's current location: the nearest place, which changes as the user moves). The config save stores every
   header as a spec in localStorage (`header_specs`, a JSON array of HeaderSpec) and the bytes it sent as
   `header_last_sent` (hex). After a plugin poll (plugins.ts) liveHeaderUpdate rebuilds the texts with the live
   instance names and, when the WidgetHeaders bytes differ from the last sent ones, returns them to send as a
   headers-only message. A missing name keeps the last known one. A header can also follow a READING of a slot's instance
   (the `r` form of a spec: the text is that property's short text, the Count reading the instance count): the group fetch also
   requests the property (withReadingProperties) and liveHeaderUpdate takes the text from `readings`. The last text of every
   such header is kept per selection + property (HEADER_READING_LAST_KEY) so a config save writes it as the initial text. Pure: no Pebble globals (tests/header_live.test.js). */

import { composeHeader } from './header_text';
import { selSig } from './plugin_refresh';
import { COUNT_PROPERTY, isGroupSlot } from './config_widget_dialog';
import { headerRecordsToPayload } from './widget_list_payload';

export const HEADER_SPECS_KEY = 'header_specs';
export const HEADER_LAST_SENT_KEY = 'header_last_sent';
export const HEADER_READING_LAST_KEY = 'header_reading_last';   // JSON { readingKey: last text } of the reading headers

// One header: list / slot as the WidgetHeaders record, font, the current text. `d` (Which headers of plugin rows):
// the plugin slot whose instance name Which is, the texts before / after it and its last known value. `r` (a reading
// header): the plugin slot whose instance the reading is of, the property (COUNT_PROPERTY = the instance count) and `k` =
// readingKey of the selection + property (where the last text is kept). The text `t` may be '' (no value known yet).
export interface HeaderSpec {
  l: number; s: number; f: number; t: string;
  m?: number;   // the group member the header is of (WidgetHeaders byte 1 high nibble); absent = 0
  d?: { slot: number; pre: string[]; post: string[]; w: string };
  r?: { slot: number; prop: string; shape?: string; k: string };
}

// The key a reading header's last text is kept under: the selection (selSig) and the property.
export function readingKey(sel: any, prop: string, shape?: string): string {
  return selSig(sel) + '|' + prop + (shape ? '|' + shape : '');
}

interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void; }

export function bytesToHex(bytes: number[]): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) { s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16); }
  return s;
}

function strs(a: any): string[] { return Array.isArray(a) ? a.map(String) : []; }

export function parseHeaderSpecs(raw: string | null): HeaderSpec[] {
  let arr: any;
  try { arr = JSON.parse(raw || '[]'); } catch (e) { return []; }
  const out: HeaderSpec[] = [];
  (Array.isArray(arr) ? arr : []).forEach((o: any) => {
    if (!o || typeof o !== 'object' || typeof o.t !== 'string') { return; }
    const l = o.l | 0, s = o.s | 0, f = o.f | 0;
    if (l < 0 || l > 2 || s < 0 || f < 0 || f > 16) { return; }
    const spec: HeaderSpec = { l: l, s: s, f: f, t: o.t };
    if (typeof o.m === 'number' && o.m >= 1 && o.m <= 5) { spec.m = o.m | 0; }
    if (o.d && typeof o.d === 'object' && typeof o.d.slot === 'number' && typeof o.d.w === 'string') {
      spec.d = { slot: o.d.slot | 0, pre: strs(o.d.pre), post: strs(o.d.post), w: o.d.w };
    }
    if (o.r && typeof o.r === 'object' && typeof o.r.slot === 'number' && typeof o.r.prop === 'string' && o.r.prop !== '') {
      spec.r = { slot: o.r.slot | 0, prop: o.r.prop, k: typeof o.r.k === 'string' ? o.r.k : '' };
      if (typeof o.r.shape === 'string' && o.r.shape !== '') { spec.r.shape = o.r.shape; }
    }
    out.push(spec);
  });
  return out;
}

// The specs of the saved headers (widgetHeaderRecords of the allocated lists).
// `selections` = the stored selection by slot (allocation.selections), for the key of a reading header.
export function specsFromRecords(recs: { list: number; slot: number; member?: number; font: number; text: string; plugin?: number;
    dyn?: { pre: string[]; post: string[]; which: string }; reading?: string; shape?: string }[], selections?: any[]): HeaderSpec[] {
  return recs.map((r) => {
    const spec: HeaderSpec = { l: r.list, s: r.slot, f: r.font, t: r.text };
    if (r.member) { spec.m = r.member; }
    if (r.dyn && r.plugin !== undefined) { spec.d = { slot: r.plugin, pre: r.dyn.pre, post: r.dyn.post, w: r.dyn.which }; }
    if (r.reading !== undefined && r.plugin !== undefined) {
      const sel = selections ? selections[r.plugin] : null;
      spec.r = { slot: r.plugin, prop: r.reading, k: sel ? readingKey(sel, r.reading, r.shape) : '' };
      if (r.shape) { spec.r.shape = r.shape; }
    }
    return spec;
  });
}

export function specsToPayload(specs: HeaderSpec[]): number[] {
  return headerRecordsToPayload(specs.map((p) => ({ list: p.l, slot: p.s, member: p.m, font: p.f, text: p.t })));
}

// The plugin slots whose instance name some header follows.
export function dynamicSlots(specs: HeaderSpec[]): number[] {
  const out: number[] = [];
  specs.forEach((p) => { if (p.d && out.indexOf(p.d.slot) === -1) { out.push(p.d.slot); } });
  return out;
}

// The (slot, property, shape) triples the reading headers follow; the live text is keyed readingId.
export function readingId(slot: number, prop: string, shape?: string): string { return slot + '|' + prop + (shape ? '|' + shape : ''); }
export function readingWants(specs: HeaderSpec[]): { slot: number; prop: string; shape?: string }[] {
  const out: { slot: number; prop: string; shape?: string }[] = [];
  specs.forEach((p) => {
    if (!p.r) { return; }
    const r = p.r;
    if (!out.some((w) => w.slot === r.slot && w.prop === r.prop && w.shape === r.shape)) { out.push(r.shape ? { slot: r.slot, prop: r.prop, shape: r.shape } : { slot: r.slot, prop: r.prop }); }
  });
  return out;
}

// The groups that serve a slot a reading header follows also request that property (not the Count: it is computed from the
// answer, never requested). Mutates and returns the groups.
export function withReadingProperties<G extends { properties: string[]; slots: number[] }>(groups: G[], wants: { slot: number; prop: string; shape?: string }[]): G[] {
  groups.forEach((g) => {
    wants.forEach((w) => {
      if (w.prop !== COUNT_PROPERTY && g.slots.indexOf(w.slot) !== -1 && g.properties.indexOf(w.prop) === -1) { g.properties.push(w.prop); }
    });
  });
  return groups;
}

// The subscription groups (plugins_parse SelectionGroup) that serve a dynamic slot also request the reserved `name`
// property (the instance name). Mutates and returns the groups.
export function withNameProperty<G extends { properties: string[]; slots: number[] }>(groups: G[], slots: number[]): G[] {
  groups.forEach((g) => {
    if (g.properties.indexOf('name') === -1 && g.slots.some((s) => slots.indexOf(s) !== -1)) { g.properties.push('name'); }
  });
  return groups;
}

// Persist what a config save sent: the specs and the WidgetHeaders bytes.
export function storeHeaders(store: Store, specs: HeaderSpec[], bytes: number[]): void {
  store.setItem(HEADER_SPECS_KEY, JSON.stringify(specs));
  store.setItem(HEADER_LAST_SENT_KEY, bytesToHex(bytes));
}

export interface LiveHeaderUpdate { bytes: number[]; hex: string; }

// The last texts of the reading headers: { readingKey: text }.
export function parseReadingLast(raw: string | null): Record<string, string> {
  let o: any;
  try { o = JSON.parse(raw || '{}'); } catch (e) { return {}; }
  const out: Record<string, string> = {};
  if (o && typeof o === 'object' && !Array.isArray(o)) {
    Object.keys(o).forEach((k) => { if (typeof o[k] === 'string') { out[k] = o[k]; } });
  }
  return out;
}

// A config save: the reading headers of the allocated lists (header.reading, plugin ids 144+slot) get their initial text from
// the last known value of that reading of the selection (else ''), and the store of last texts keeps only those in use.
export function fillReadingHeaders(lists: any[], selections: any[], store: Store): void {
  const last = parseReadingLast(store.getItem(HEADER_READING_LAST_KEY));
  const kept: Record<string, string> = {};
  const fill = (e: any) => {
    if (!e || typeof e !== 'object' || !e.header || typeof e.header.reading !== 'string') { return; }
    const sel = (typeof e.id === 'number') ? selections[e.id - 144] : null;
    const k = sel ? readingKey(sel, e.header.reading, e.header.shape) : '';
    const t = (k !== '' && typeof last[k] === 'string') ? last[k] : '';
    e.header.text = composeHeader([t]);
    if (k !== '' && t !== '') { kept[k] = t; }
  };
  lists.forEach((list: any) => {
    (Array.isArray(list) ? list : []).forEach((slot: any) => {
      if (slot && typeof slot === 'object' && isGroupSlot(slot)) { return; }   // a group carries no header
      fill(slot);
    });
  });
  store.setItem(HEADER_READING_LAST_KEY, JSON.stringify(kept));
}

// `names` = the live instance name by plugin slot (only slots that have one); `readings` = the live text of each reading
// header's property by `slot|property` (only those that have one). Rewrites the specs in the store when a last known name /
// text changed; returns the bytes to send when they differ from header_last_sent, else null.
export function liveHeaderUpdate(store: Store, names: Record<string, string>, readings?: Record<string, string>): LiveHeaderUpdate | null {
  const specs = parseHeaderSpecs(store.getItem(HEADER_SPECS_KEY));
  // header_last_sent is absent after a failed send (a save stored it with the specs): the watch may hold stale headers,
  // so resend whatever the specs give, static or none, even without a dynamic spec.
  const lostSend = store.getItem(HEADER_SPECS_KEY) !== null && store.getItem(HEADER_LAST_SENT_KEY) === null;
  if (!lostSend && !specs.some((p) => !!p.d || !!p.r)) { return null; }
  let changed = false;
  let lastChanged = false;
  const last = parseReadingLast(store.getItem(HEADER_READING_LAST_KEY));
  specs.forEach((p) => {
    if (p.r && readings) {
      const v = readings[readingId(p.r.slot, p.r.prop, p.r.shape)];
      if (typeof v === 'string' && v !== '') {
        const text = composeHeader([v]);
        if (p.r.k !== '' && last[p.r.k] !== text) { last[p.r.k] = text; lastChanged = true; }
        if (text !== p.t && text !== '') { p.t = text; changed = true; }
      }
    }
    if (!p.d) { return; }
    const n = names[String(p.d.slot)];
    if (typeof n !== 'string' || n === '' || n === p.d.w) { return; }
    p.d.w = n;
    p.t = composeHeader(p.d.pre.concat([n], p.d.post));
    changed = true;
  });
  if (changed) { store.setItem(HEADER_SPECS_KEY, JSON.stringify(specs)); }
  if (lastChanged) { store.setItem(HEADER_READING_LAST_KEY, JSON.stringify(last)); }
  const bytes = specsToPayload(specs);
  const hex = bytesToHex(bytes);
  if (hex === store.getItem(HEADER_LAST_SENT_KEY)) { return null; }
  // No header at all: an explicit "none" (config_send.ts NO_HEADERS); the watch keeps its headers otherwise. Its delivery
  // sets header_last_sent to '' (hex of no bytes), so a fresh install does not repeat it.
  if (bytes.length === 0) { return lostSend ? { bytes: [0], hex: hex } : null; }
  return { bytes: bytes, hex: hex };
}
