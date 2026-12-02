// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Live widget headers: the "Which" part of a plugin row's header is the instance name (a weather widget on the
   phone's current location: the nearest place, which changes as the user moves). The config save stores every
   header as a spec in localStorage (`header_specs`, a JSON array of HeaderSpec) and the bytes it sent as
   `header_last_sent` (hex). After a plugin poll (plugins.ts) liveHeaderUpdate rebuilds the texts with the live
   instance names and, when the WidgetHeaders bytes differ from the last sent ones, returns them to send as a
   headers-only message. A missing name keeps the last known one. Pure: no Pebble globals (tests/header_live.test.js). */

import { composeHeader } from './header_text';
import { headerRecordsToPayload } from './widget_list_payload';

export const HEADER_SPECS_KEY = 'header_specs';
export const HEADER_LAST_SENT_KEY = 'header_last_sent';

// One header: list / slot as the WidgetHeaders record, font, the current text. `d` (Which headers of plugin rows):
// the plugin slot whose instance name Which is, the texts before / after it and its last known value.
export interface HeaderSpec {
  l: number; s: number; f: number; t: string;
  d?: { slot: number; pre: string[]; post: string[]; w: string };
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
    if (o.d && typeof o.d === 'object' && typeof o.d.slot === 'number' && typeof o.d.w === 'string') {
      spec.d = { slot: o.d.slot | 0, pre: strs(o.d.pre), post: strs(o.d.post), w: o.d.w };
    }
    out.push(spec);
  });
  return out;
}

// The specs of the saved headers (widgetHeaderRecords of the allocated lists).
export function specsFromRecords(recs: { list: number; slot: number; font: number; text: string; plugin?: number;
    dyn?: { pre: string[]; post: string[]; which: string } }[]): HeaderSpec[] {
  return recs.map((r) => {
    const spec: HeaderSpec = { l: r.list, s: r.slot, f: r.font, t: r.text };
    if (r.dyn && r.plugin !== undefined) { spec.d = { slot: r.plugin, pre: r.dyn.pre, post: r.dyn.post, w: r.dyn.which }; }
    return spec;
  });
}

export function specsToPayload(specs: HeaderSpec[]): number[] {
  return headerRecordsToPayload(specs.map((p) => ({ list: p.l, slot: p.s, font: p.f, text: p.t })));
}

// The plugin slots whose instance name some header follows.
export function dynamicSlots(specs: HeaderSpec[]): number[] {
  const out: number[] = [];
  specs.forEach((p) => { if (p.d && out.indexOf(p.d.slot) === -1) { out.push(p.d.slot); } });
  return out;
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

// `names` = the live instance name by plugin slot (only slots that have one). Rewrites the specs in the store when a
// last known name changed; returns the bytes to send when they differ from header_last_sent, else null.
export function liveHeaderUpdate(store: Store, names: Record<string, string>): LiveHeaderUpdate | null {
  const specs = parseHeaderSpecs(store.getItem(HEADER_SPECS_KEY));
  if (dynamicSlots(specs).length === 0) { return null; }
  let changed = false;
  specs.forEach((p) => {
    if (!p.d) { return; }
    const n = names[String(p.d.slot)];
    if (typeof n !== 'string' || n === '' || n === p.d.w) { return; }
    p.d.w = n;
    p.t = composeHeader(p.d.pre.concat([n], p.d.post));
    changed = true;
  });
  if (changed) { store.setItem(HEADER_SPECS_KEY, JSON.stringify(specs)); }
  const bytes = specsToPayload(specs);
  const hex = bytesToHex(bytes);
  if (bytes.length === 0 || hex === store.getItem(HEADER_LAST_SENT_KEY)) { return null; }
  return { bytes: bytes, hex: hex };
}
