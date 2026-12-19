// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* The points of a line graph (selection shape 'g', `sel.graph`): the window of a series scaled to bytes for the watch, and the
   PluginSeries messages that carry them (docs/widget_contract.md, "Graphs"). Pure: no Pebble globals (tests/series_graph.test.js).

   Window: [now - back, now + hours - back), exactly the statistic's (plugins_parse.ts seriesStat): a step overlapping an edge counts
   whole, a daily series' window is whole days from the one covering its start. Every step of the window is a point, so a window that
   reaches past the series' data has gaps there. More than GRAPH_MAX_POINTS points are averaged into GRAPH_MAX_POINTS buckets. Each
   point is scaled to 0..250 (0 = the low end of the range, which the watch draws on a floor above the bottom), a gap to 255. */

export const GRAPH_MAX_POINTS = 96;      // = PLUGIN_SERIES_MAX in src/c/plugin_slots.h
export const GRAPH_TOP = 250;            // = PLUGIN_SERIES_TOP
export const GRAPH_GAP = 255;            // = PLUGIN_SERIES_GAP
export const GRAPH_NOW_NONE = 255;       // = PLUGIN_SERIES_NONE: now is outside the window
export const GRAPH_DEFAULT_HOURS = 24;
export const GRAPH_MAX_HOURS = 744;      // 31 days, as the statistic windows
const DAY_S = 86400;
const SERIES_MESSAGE_BYTES = 1200;       // payload of one PluginSeries message (the watch's inbox is 1400 bytes)
const RANGE_MAX = 1e9;
const MAX_WINDOW_STEPS = 100000;         // a window of more steps than this is not worth walking

// The window / range of a graph selection: { hours (1/60..744, default 24), back? (> 0), min?, max? (any finite numbers, display units) }.
// KEEP IN SYNC with config_widget_dialog.ts cleanGraph.
export interface GraphSpec { hours: number; back?: number; min?: number; max?: number; }

function num(raw: any): number {
  if (typeof raw === 'number') { return isFinite(raw) ? raw : NaN; }
  if (typeof raw === 'string' && /^\s*-?[0-9]*[.,]?[0-9]+\s*$/.test(raw)) { return parseFloat(raw.replace(',', '.')); }
  return NaN;
}

export function cleanGraph(raw: any): GraphSpec {
  const r = (raw && typeof raw === 'object') ? raw : {};
  let h = num(r.hours);
  if (!(h >= 1 / 60 - 1e-9)) { h = GRAPH_DEFAULT_HOURS; }
  const out: GraphSpec = { hours: Math.round(Math.min(h, GRAPH_MAX_HOURS) * 10000) / 10000 };
  const back = num(r.back);
  if (back > 0) { out.back = Math.round(Math.min(back, GRAPH_MAX_HOURS) * 10000) / 10000; }
  const mn = num(r.min), mx = num(r.max);
  if (isFinite(mn) && Math.abs(mn) <= RANGE_MAX) { out.min = mn; }
  if (isFinite(mx) && Math.abs(mx) <= RANGE_MAX) { out.max = mx; }
  return out;
}

// The identity text of a graph (part of the selection key): hours, back, min, max.
export function graphKey(g: GraphSpec | undefined): string {
  const c = cleanGraph(g);
  return c.hours + ':' + (c.back || 0) + ':' + (c.min === undefined ? '' : c.min) + ':' + (c.max === undefined ? '' : c.max);
}

// v on 0..250 between lo and hi, rounded, clamped; hi <= lo = 0 (the floor).
export function scale250(v: number, lo: number, hi: number): number {
  if (!(hi > lo)) { return 0; }
  const s = Math.round((v - lo) / (hi - lo) * GRAPH_TOP);
  return s < 0 ? 0 : (s > GRAPH_TOP ? GRAPH_TOP : s);
}

export interface GraphPoints { pts: number[]; nowP: number; current: number | null; unit: string; }

// The graph of the series property `prop` ({series: {start, stepSec, numericValue: {values, unit?}}}) at `nowS` (epoch seconds), or
// null when it is no series or the window holds no value at all. `current` = the value of the point that contains now (null when it
// has none or now is outside the series); nowP = the index of the point (bucket) that contains now, 255 outside the window.
export function seriesPoints(prop: any, graph: GraphSpec | undefined, nowS: number): GraphPoints | null {
  const ser = prop ? prop.series : undefined;
  const nv = ser ? ser.numericValue : undefined;
  if (!ser || !nv || !Array.isArray(nv.values)) { return null; }
  const start = ser.start, step = ser.stepSec;
  if (typeof start !== 'number' || typeof step !== 'number' || !isFinite(start) || !(step > 0)) { return null; }
  const g = cleanGraph(graph);
  const ws = nowS - Math.round((g.back || 0) * 3600);
  const stepsW = Math.max(1, Math.round(g.hours * 3600 / step));
  const cur = Math.floor((ws - start) / step);
  const end = (step >= DAY_S && cur >= 0) ? start + (cur + stepsW) * step : ws + g.hours * 3600;
  const i0 = cur;                                              // the first step that overlaps the window
  const i1 = Math.ceil((end - start) / step) - 1;              // the last step that starts before its end
  const total = i1 - i0 + 1;
  if (total < 1 || total > MAX_WINDOW_STEPS) { return null; }
  const vals: (number | null)[] = [];
  let any = false;
  for (let k = 0; k < total; k++) {
    const v = nv.values[i0 + k];
    const ok = typeof v === 'number' && isFinite(v) && i0 + k >= 0;
    vals.push(ok ? v : null);
    if (ok) { any = true; }
  }
  if (!any) { return null; }
  const nowIdx = Math.floor((nowS - start) / step);
  const ci = nowIdx - i0;                                      // the window index of the point that contains now
  const curV = (nowIdx >= 0 && nowIdx < nv.values.length && typeof nv.values[nowIdx] === 'number' && isFinite(nv.values[nowIdx])) ? nv.values[nowIdx] as number : null;
  let pointsV: (number | null)[] = vals;
  let nowP = (ci >= 0 && ci < total) ? ci : GRAPH_NOW_NONE;
  if (total > GRAPH_MAX_POINTS) {                              // average into GRAPH_MAX_POINTS buckets
    pointsV = [];
    nowP = GRAPH_NOW_NONE;
    for (let b = 0; b < GRAPH_MAX_POINTS; b++) {
      const a = Math.floor(b * total / GRAPH_MAX_POINTS), z = Math.floor((b + 1) * total / GRAPH_MAX_POINTS);
      let sum = 0, cnt = 0;
      for (let k = a; k < z; k++) { const v = vals[k]; if (v !== null) { sum += v; cnt++; } }
      pointsV.push(cnt > 0 ? sum / cnt : null);
      if (ci >= a && ci < z) { nowP = b; }
    }
  }
  let dataLo = Infinity, dataHi = -Infinity;
  pointsV.forEach((v) => { if (v !== null) { if (v < dataLo) { dataLo = v; } if (v > dataHi) { dataHi = v; } } });
  const minFixed = g.min !== undefined, maxFixed = g.max !== undefined;
  const lo = minFixed ? g.min as number : dataLo, hi = maxFixed ? g.max as number : dataHi;
  const flat = !minFixed && !maxFixed && lo === hi;            // no range at all: a constant series sits in the middle
  const pts = pointsV.map((v) => v === null ? GRAPH_GAP : (flat ? GRAPH_TOP / 2 : scale250(v, lo, hi)));
  const unit = typeof nv.unit === 'string' ? nv.unit.replace(/[\x00-\x1f]/g, '') : '';
  return { pts: pts, nowP: nowP, current: curV, unit: unit };
}

// A graph slot's points on the wire / for the dedup.
export interface SeriesData { pts: number[]; nowP: number; }

export function seriesKey(s: SeriesData): string { return s.nowP + ':' + s.pts.join(','); }

// The PluginSeries byte array of some slots: records [slot][n][nowP][points] one after the other.
export function seriesBytes(items: { slot: number; series: SeriesData }[]): number[] {
  const out: number[] = [];
  items.forEach((it) => { out.push(it.slot, it.series.pts.length, it.series.nowP); it.series.pts.forEach((p) => { out.push(p); }); });
  return out;
}

// The series messages to send now: the results with points whose key differs from `sent` (slot -> key last delivered), all of them
// when `force`, packed into messages of at most SERIES_MESSAGE_BYTES. Each carries its slots' keys so the caller records them only
// after a successful send.
export function seriesMessages(results: { slot: number; series?: SeriesData }[], sent: Record<string, string>,
                               force: boolean): { slots: { slot: number; key: string }[]; msg: Record<string, any> }[] {
  const out: { slots: { slot: number; key: string }[]; msg: Record<string, any> }[] = [];
  let cur: { slot: number; series: SeriesData }[] = [];
  let curSlots: { slot: number; key: string }[] = [];
  let bytes = 0;
  const flush = () => {
    if (cur.length > 0) { out.push({ slots: curSlots, msg: { PluginSeries: seriesBytes(cur) } }); }
    cur = []; curSlots = []; bytes = 0;
  };
  results.forEach((r) => {
    if (!r.series || r.series.pts.length === 0) { return; }
    const key = seriesKey(r.series);
    if (!force && sent[String(r.slot)] === key) { return; }
    const size = 3 + r.series.pts.length;
    if (bytes > 0 && bytes + size > SERIES_MESSAGE_BYTES) { flush(); }
    cur.push({ slot: r.slot, series: r.series });
    curSlots.push({ slot: r.slot, key: key });
    bytes += size;
  });
  flush();
  return out;
}

// `sent` restricted to the slots that still have points: a slot that stopped being a graph loses its points on the watch, so selecting
// the same graph again must resend them.
export function pruneSeriesKeys(sent: Record<string, string>, results: { slot: number; series?: SeriesData }[]): Record<string, string> {
  const out: Record<string, string> = {};
  results.forEach((r) => { if (r.series && sent[String(r.slot)] !== undefined) { out[String(r.slot)] = sent[String(r.slot)]; } });
  return out;
}
