// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* The points of a line graph (selection shape 'g', `sel.graph`): the window of a series scaled to bytes for the watch, and the
   PluginSeries messages that carry them (docs/widget_contract.md, "Graphs"). Pure: no Pebble globals (tests/series_graph.test.js).

   Window: [now - back, now + hours - back), exactly the statistic's (plugins_parse.ts seriesStat): a step overlapping an edge counts
   whole, a daily series' window is whole days from the one covering its start. Every step of the window is a point, so a window that
   reaches past the series' data has gaps there. More than GRAPH_MAX_POINTS points are averaged into GRAPH_MAX_POINTS buckets. Each
   point is scaled to 0..250 (0 = the low end of the range, which the watch draws as a 1 px floor), a gap or a value below the range to 255. */

export const GRAPH_MAX_POINTS = 96;      // = PLUGIN_SERIES_MAX in src/c/plugin_slots.h
export const GRAPH_TOP = 250;            // = PLUGIN_SERIES_TOP
export const GRAPH_GAP = 255;            // = PLUGIN_SERIES_GAP
export const GRAPH_NOW_NONE = 255;       // = PLUGIN_SERIES_NONE: now is outside the window
export const GRAPH_DEFAULT_HOURS = 24;
export const GRAPH_MAX_HOURS = 744;      // 31 days, as the statistic windows
export const GRAPH_TICK_STEPS_MIN = [1, 5, 10, 30, 60, 120, 360, 720, 1440, 7200, 14400];   // the default time steps, in minutes
export const GRAPH_TICK_VALUE_DEFAULT = 5;   // the default value step, in the reading's unit
export const GRAPH_TICK_X_SCALE = 256;   // x tick positions: 1/256 point units
export const GRAPH_TICK_Y_SCALE = 64;    // y tick positions: 1/64 level units (= GFX_TICK_Y_SCALE)
const TICK_U16 = 65535;
const DAY_S = 86400;
const SERIES_MESSAGE_BYTES = 1200;       // payload of one PluginSeries message (the watch's inbox is 1400 bytes)
const RANGE_MAX = 1e9;
const ALARM_FNS: string[] = ['hi', 'lo', 'avg', 'sum'];
const MAX_WINDOW_STEPS = 100000;         // a window of more steps than this is not worth walking

// One end of the value axis: a fixed value wins and drops the end's bounds, equal bounds are a fixed value, swapped ones are put
// in order.
function cleanEnd(out: any, r: any, end: string): void {
  const ok = (v: number) => isFinite(v) && Math.abs(v) <= RANGE_MAX;
  const fixed = num(r[end]);
  if (ok(fixed)) { out[end] = fixed; return; }
  let a = num(r[end + 'Lo']), b = num(r[end + 'Hi']);
  if (ok(a) && ok(b)) {
    if (a === b) { out[end] = a; return; }
    if (a > b) { const t = a; a = b; b = t; }
  }
  if (ok(a)) { out[end + 'Lo'] = a; }
  if (ok(b)) { out[end + 'Hi'] = b; }
}

// The window / range / axis ticks of a graph selection: { hours (1/60..744, default 24), back? (> 0), min?, max? (a fixed end of the
// value axis: any finite number, display units), minLo?, minHi?, maxLo?, maxHi? (the lowest / highest value an automatic end may
// take; never beside that end's fixed form, never equal to each other, lo < hi), alarmFn? (the value an alarm of the row compares:
// the statistic over the graph's window; absent = the point at now), tickT? (minutes between time ticks), tickV? (value between value ticks) }; absent = the default. Which sides show
// ticks is the row's appearance (gfx.sides), not part of this: the phone always sends the grid of both axes.
// KEEP IN SYNC with config_widget_dialog.ts cleanGraph.
export interface GraphSpec {
  hours: number; back?: number; min?: number; max?: number; minLo?: number; minHi?: number; maxLo?: number; maxHi?: number;
  tickT?: number; tickV?: number; alarmFn?: 'hi' | 'lo' | 'avg' | 'sum';
}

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
  cleanEnd(out, r, 'min');
  cleanEnd(out, r, 'max');
  const tt = num(r.tickT), tv = num(r.tickV);
  if (tt > 0) { out.tickT = Math.max(1, Math.round(Math.min(tt, GRAPH_MAX_HOURS * 60))); }
  if (tv > 0 && tv <= RANGE_MAX) { out.tickV = tv; }
  if (ALARM_FNS.indexOf(r.alarmFn) !== -1) { out.alarmFn = r.alarmFn; }
  return out;
}

// The default time step of a window of `hours`: the smallest that gives at most 7 steps in it (so a week has daily ticks and
// the longest window, 31 days, 5-day ones: a default never runs together into a bar). Minutes.
export function defaultTickMinutes(hours: number): number {
  for (let i = 0; i < GRAPH_TICK_STEPS_MIN.length; i++) {
    if (hours * 60 / GRAPH_TICK_STEPS_MIN[i] <= 7 + 1e-9) { return GRAPH_TICK_STEPS_MIN[i]; }
  }
  return GRAPH_TICK_STEPS_MIN[GRAPH_TICK_STEPS_MIN.length - 1];
}

function clampInt(v: number, lo: number, hi: number): number {
  const r = Math.round(v);
  return r < lo ? lo : (r > hi ? hi : (r || 0));   // || 0: never -0
}

// The ticks [x0, xPitch, y0, yPitch] of a graph of n points standing for `total` steps of stepSec seconds (n < total: buckets), shown
// from lo to hi. `ci` = the window index of the step that holds now, nowP = its point (255 = outside the window). Time ticks are
// anchored at now (now +- k * step, also when now is outside), value ticks at the multiples of the step. Pitch 0 = no ticks.
export function graphTicks(g: GraphSpec, n: number, total: number, stepSec: number, ci: number, nowP: number, lo: number, hi: number): number[] {
  const out = [0, 0, 0, 0];
  const tt = g.tickT === undefined ? defaultTickMinutes(g.hours) : g.tickT;
  if (tt > 0 && n > 1) {
    const pitch = tt * 60 / stepSec * n / total * GRAPH_TICK_X_SCALE;
    out[1] = clampInt(pitch, 1, TICK_U16);
    if (nowP !== GRAPH_NOW_NONE) {
      out[0] = (nowP * GRAPH_TICK_X_SCALE) % out[1];   // now lands exactly on the grid
    } else {
      const p = Math.max(pitch, 1), at = ci * n / total * GRAPH_TICK_X_SCALE;
      out[0] = clampInt(((at % p) + p) % p, 0, TICK_U16);
    }
  }
  const tv = g.tickV === undefined ? GRAPH_TICK_VALUE_DEFAULT : g.tickV;
  if (tv > 0 && hi > lo) {
    const first = Math.ceil(lo / tv - 1e-9) * tv;       // 1e-9: 0.3 / 0.1 is 2.9999999999999996
    if (first <= hi + (hi - lo) * 1e-9) {
      const full = GRAPH_TOP * GRAPH_TICK_Y_SCALE;
      out[2] = clampInt((first - lo) / (hi - lo) * full, 0, full);
      out[3] = clampInt(tv / (hi - lo) * full, 1, TICK_U16);
    }
  }
  return out;
}

// The identity text of a graph (part of the selection key): hours, back, min, max, then only when set the tick steps and the
// bounds of the automatic ends (':n' of Min, ':x' of Max, as lowest~highest) and the alarm's value (':a').
export function graphKey(g: GraphSpec | undefined): string {
  const c = cleanGraph(g);
  return c.hours + ':' + (c.back || 0) + ':' + (c.min === undefined ? '' : c.min) + ':' + (c.max === undefined ? '' : c.max)
    + (c.tickT === undefined ? '' : ':t' + c.tickT) + (c.tickV === undefined ? '' : ':v' + c.tickV)
    + boundsKey(':n', c.minLo, c.minHi) + boundsKey(':x', c.maxLo, c.maxHi)
    + (c.alarmFn === undefined ? '' : ':a' + c.alarmFn);
}
function boundsKey(tag: string, lo: number | undefined, hi: number | undefined): string {
  return lo === undefined && hi === undefined ? '' : tag + (lo === undefined ? '' : lo) + '~' + (hi === undefined ? '' : hi);
}

// An automatic end of the value axis within its bounds (absent = unbounded).
function bounded(v: number, lo: number | undefined, hi: number | undefined): number {
  return lo !== undefined && v < lo ? lo : (hi !== undefined && v > hi ? hi : v);
}

// An automatic value axis is never narrower than one tick step: a narrower one (a constant series too) goes out to the ticks around it,
// or, with one end fixed, one step from that end. The bounds of the ends still hold (then it may stay narrower).
function widened(g: GraphSpec, lo: number, hi: number): [number, number] {
  const step = g.tickV === undefined ? GRAPH_TICK_VALUE_DEFAULT : g.tickV;
  const minFixed = g.min !== undefined, maxFixed = g.max !== undefined;
  if (!(step > 0) || (minFixed && maxFixed) || hi - lo >= step * (1 - 1e-9)) { return [lo, hi]; }
  if (minFixed) { return [lo, bounded(lo + step, g.maxLo, g.maxHi)]; }
  if (maxFixed) { return [bounded(hi - step, g.minLo, g.minHi), hi]; }
  const a = Math.floor(lo / step + 1e-9), z = Math.max(Math.ceil(hi / step - 1e-9), a + 1);   // 1e-9: as in graphTicks
  return [bounded(a * step, g.minLo, g.minHi), bounded(z * step, g.maxLo, g.maxHi)];
}

// Is v below the low end, by more than the graph can tell (it does not round to the floor)? Such a value is not drawn.
function belowRange(v: number, lo: number, hi: number): boolean {
  return hi > lo ? Math.round((v - lo) / (hi - lo) * GRAPH_TOP) < 0 : v < lo;
}

// v on 0..250 between lo and hi, rounded, clamped; hi <= lo = 0 (the floor).
export function scale250(v: number, lo: number, hi: number): number {
  if (!(hi > lo)) { return 0; }
  const s = Math.round((v - lo) / (hi - lo) * GRAPH_TOP);
  return s <= 0 ? 0 : (s > GRAPH_TOP ? GRAPH_TOP : s);
}

export interface GraphPoints { pts: number[]; nowP: number; ticks: number[]; current: number | null; unit: string; }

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
  const lo0 = minFixed ? g.min as number : bounded(dataLo, g.minLo, g.minHi);
  const hi0 = maxFixed ? g.max as number : bounded(dataHi, g.maxLo, g.maxHi);
  const [lo, hi] = widened(g, lo0, hi0);
  const pts = pointsV.map((v) => v === null || belowRange(v, lo, hi) ? GRAPH_GAP : scale250(v, lo, hi));
  const unit = typeof nv.unit === 'string' ? nv.unit.replace(/[\x00-\x1f]/g, '') : '';
  const ticks = graphTicks(g, pts.length, total, step, ci, nowP, lo, hi);
  return { pts: pts, nowP: nowP, ticks: ticks, current: curV, unit: unit };
}

// A graph slot's points on the wire / for the dedup.
export interface SeriesData { pts: number[]; nowP: number; ticks?: number[]; }   // ticks: [x0, xPitch, y0, yPitch], absent = none

const SERIES_HEAD_BYTES = 11;            // slot, n, nowP and four uint16 tick fields (src/c/plugin_slots.c)

function ticksOf(s: SeriesData): number[] { return s.ticks || [0, 0, 0, 0]; }

export function seriesKey(s: SeriesData): string { return s.nowP + ':' + ticksOf(s).join(',') + ':' + s.pts.join(','); }

// The PluginSeries byte array of some slots: records [slot][n][nowP][x0][xPitch][y0][yPitch][points] one after the other (the tick
// fields little-endian uint16).
export function seriesBytes(items: { slot: number; series: SeriesData }[]): number[] {
  const out: number[] = [];
  items.forEach((it) => {
    out.push(it.slot, it.series.pts.length, it.series.nowP);
    ticksOf(it.series).forEach((t) => { out.push(t & 255, (t >> 8) & 255); });
    it.series.pts.forEach((p) => { out.push(p); });
  });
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
    const size = SERIES_HEAD_BYTES + r.series.pts.length;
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
