// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* The shape of the series properties the phone has received (step in seconds, number of points),
   remembered in localStorage `series_meta` so the config page can offer a Window in the right unit
   (hours / days) and up to the series length. The phone only sees a series when a selection reads
   it, so the first pick of a new series has no recording yet (the dialog then falls back to the
   property name and a default maximum). Baked into the catalogue as `sm` per item:
   { "<property>": [stepSec, count, past?] } (config_widget_dialog.ts seriesMeta; [0, count] = received, but it has no time axis). `count` is every point of the series,
   `past` the whole points that lay before the current step when it was fetched (a series may start a day back: spot
   prices, FMI hourly weather), rounded DOWN to whole hours so the stored value changes at most once an hour, never
   with every fetch; absent = 0. The future points (count - past) bound the Window, the past ones the Start. Pure
   (tests/series_meta.test.js). */

import { PluginCatalog } from './plugins_catalog';

export const SERIES_META_KEY = 'series_meta';
const MAX_ENTRIES = 64;   // keeps the stored JSON (and the Clay URL) small

export type SeriesMeta = { [key: string]: [number, number, number?] };

// The whole points of a series (first point at `start`, `step` seconds apart, `count` points) that ended before `nowS`,
// rounded down to whole hours (a multiple of 3600 / step points for a sub-hour series), at most count - 1 (the current step
// is never past). 0 for a series that starts in the future.
// Does a received series have a time axis? The plugin API's `start` and `stepSec` are optional as a pair: without them the series is
// only indexed, and neither a graph nor a statistic can use it (such a series is recorded as [0, count]).
export function seriesHasTime(ser: any): boolean {
  return !!ser && typeof ser.start === 'number' && isFinite(ser.start) && typeof ser.stepSec === 'number' && ser.stepSec > 0 && isFinite(ser.stepSec);
}

export function seriesPastPoints(start: number, step: number, count: number, nowS: number): number {
  if (!(step > 0) || !isFinite(start) || !isFinite(nowS)) { return 0; }
  let n = Math.floor((nowS - start) / step);
  if (step < 3600) { const per = Math.max(1, Math.round(3600 / step)); n = Math.floor(n / per) * per; }
  return n < 0 ? 0 : (n > count - 1 ? Math.max(0, count - 1) : n);
}

function parse(json: string | null): SeriesMeta {
  try {
    const o = JSON.parse(json || '{}');
    if (o && typeof o === 'object' && !Array.isArray(o)) { return o; }
  } catch (e) { /* fall through */ }
  return {};
}

// The stored JSON with `key` -> [stepSec, count(, past)] recorded (past only when above 0); null when nothing changed (no
// write needed).
export function recordSeriesMeta(json: string | null, key: string, stepSec: number, count: number, past?: number): string | null {
  const meta = parse(json);
  const cur = meta[key];
  const pst = (typeof past === 'number' && past > 0) ? Math.floor(past) : 0;
  if (cur && cur[0] === stepSec && cur[1] === count && (cur[2] || 0) === pst) { return null; }
  delete meta[key];            // re-insert last: the oldest entries are dropped first
  meta[key] = pst > 0 ? [stepSec, count, pst] : [stepSec, count];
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
    let sm: { [property: string]: [number, number, number?] } | undefined;
    it.s.forEach((prop) => {
      if (prop[1].indexOf('s') === -1) { return; }
      const tail = '|' + c.c + '|' + it.i + '|' + prop[0];
      const m = meta[p.u + tail] || meta[tail];
      if (m && m[0] > 0 && m[1] > 0) { if (!sm) { sm = {}; } sm[prop[0]] = (m[2] || 0) > 0 ? [m[0], m[1], m[2]] : [m[0], m[1]]; }
      else if (m && m[0] === 0 && m === meta[p.u + tail]) { if (!sm) { sm = {}; } sm[prop[0]] = [0, m[1]]; }   // no time axis: this plugin's own answer only
    });
    if (sm) { it.sm = sm; }
  })));
}
