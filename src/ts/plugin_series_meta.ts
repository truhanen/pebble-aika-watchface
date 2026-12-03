// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* The shape of the series properties the phone has received (step in seconds, number of points),
   remembered in localStorage `series_meta` so the config page can offer a Window in the right unit
   (hours / days) and up to the series length. The phone only sees a series when a selection reads
   it, so the first pick of a new series has no recording yet (the dialog then falls back to the
   property name and a default maximum). Baked into the catalogue as `sm` per item:
   { "<property>": [stepSec, count] } (config_widget_dialog.ts seriesMeta). Pure
   (tests/series_meta.test.js). */

import { PluginCatalog } from './plugins_catalog';

export const SERIES_META_KEY = 'series_meta';
const MAX_ENTRIES = 64;   // keeps the stored JSON (and the Clay URL) small

export type SeriesMeta = { [key: string]: [number, number] };

function parse(json: string | null): SeriesMeta {
  try {
    const o = JSON.parse(json || '{}');
    if (o && typeof o === 'object' && !Array.isArray(o)) { return o; }
  } catch (e) { /* fall through */ }
  return {};
}

// The stored JSON with `key` -> [stepSec, count] recorded; null when nothing changed (no write needed).
export function recordSeriesMeta(json: string | null, key: string, stepSec: number, count: number): string | null {
  const meta = parse(json);
  const cur = meta[key];
  if (cur && cur[0] === stepSec && cur[1] === count) { return null; }
  delete meta[key];            // re-insert last: the oldest entries are dropped first
  meta[key] = [stepSec, count];
  const keys = Object.keys(meta);
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) { delete meta[keys[i]]; }
  return JSON.stringify(meta);
}

// Adds `sm` to every catalogue item that has a recorded series property (key plugin|category|item|property;
// a recording made for the preset has no plugin uuid and serves any plugin). Items without any get none.
export function bakeSeriesMeta(cat: PluginCatalog, json: string | null): void {
  const meta = parse(json);
  if (Object.keys(meta).length === 0) { return; }
  cat.c.forEach((c) => c.p.forEach((p) => p.i.forEach((it) => {
    let sm: { [property: string]: [number, number] } | undefined;
    it.s.forEach((prop) => {
      if (prop[1].indexOf('s') === -1) { return; }
      const tail = '|' + c.c + '|' + it.i + '|' + prop[0];
      const m = meta[p.u + tail] || meta[tail];
      if (m && m[0] > 0 && m[1] > 0) { if (!sm) { sm = {}; } sm[prop[0]] = [m[0], m[1]]; }
    });
    if (sm) { it.sm = sm; }
  })));
}
