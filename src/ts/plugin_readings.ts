// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* The current value of every reading of a plugin item, as short display text, for the config page's Reading
   dropdown ("Temperature: 21.3 °C"). The page asks over the live channel
     { type: 'aikaReadings', plugin, category, item, properties: [..] }
   and index.ts answers (handleReadingsRequest, which does one one-shot subscription for all the properties, no
   iconPixelSize) with respond({ ok: true, readings: { instanceId: { property: text } }, count: N, series: { property: [stepSec, count] } }), or { ok: false } when the
   phone gave nothing in time. The texts are built with the same helpers the watch records use (plugins_parse.ts:
   formatValue + unit, On / Off, the timestamp's day logic) but are plain strings, not PluginData records.
   Pure (the subscription and the timers are injected): tests/plugin_readings.test.js. */

import { seriesPastPoints, seriesHasTime } from './plugin_series_meta';
import { formatValue, truncateUtf8, pickInstance, ON_TEXT, OFF_TEXT, COUNT_PROPERTY } from './plugins_parse';

export const READINGS_MESSAGE_TYPE = 'aikaReadings';
export const READINGS_TIMEOUT_MS = 5000;
export const READING_TEXT_MAX = 20;     // characters; longer text is cut with an ellipsis
const MAX_PROPERTIES = 64;
const DAY_MS = 86400000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function clip(s: string): string {
  return s.length > READING_TEXT_MAX ? s.substring(0, READING_TEXT_MAX - 1) + '…' : s;
}

function hm(d: Date): string {
  const m = d.getMinutes();
  return d.getHours() + ':' + (m < 10 ? '0' : '') + m;
}

// A timestamp (epoch seconds) as the watch's default would show it: today H:MM, 1..6 days ahead weekday + H:MM, any other
// day d.m. All-day events (UTC midnight) show the weekday / date alone. '' when unusable.
export function timestampText(epochSec: any, allDay: boolean, nowMs: number): string {
  if (typeof epochSec !== 'number' || !isFinite(epochSec) || epochSec < 0 || epochSec > 9999999999) { return ''; }
  let d: Date;
  let today: Date;
  if (allDay) {   // the UTC calendar date, compared with today's local date
    const u = new Date(epochSec * 1000);
    d = new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
  } else { d = new Date(epochSec * 1000); }
  const n = new Date(nowMs);
  today = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const ahead = Math.round((day.getTime() - today.getTime()) / DAY_MS);
  const dm = day.getDate() + '.' + (day.getMonth() + 1) + '.';
  if (allDay) { return (ahead >= 1 && ahead <= 6) ? WEEKDAYS[day.getDay()] : (ahead === 0 ? 'Today' : dm); }
  if (ahead === 0) { return hm(d); }
  if (ahead >= 1 && ahead <= 6) { return WEEKDAYS[day.getDay()] + ' ' + hm(d); }
  return dm;
}

function plainText(t: any): string {
  if (typeof t !== 'string') { return ''; }
  return t.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/^ +| +$/g, '');
}

// One property of an instance as text, or '' (absent / unusable / an icon or series, which the dropdown names by shape).
export function readingText(prop: any, allDay: boolean, nowMs: number, shape?: string): string {
  if (!prop || typeof prop !== 'object') { return ''; }
  if (shape) {   // only the chosen value shape (n numeric, t time, b On/Off, x short text, l long text)
    const only: any = {};
    const key = shape === 'n' ? 'numericValue' : (shape === 't' ? 'timestamp' : (shape === 'b' ? 'boolean' : (shape === 'x' ? 'shortText' : (shape === 'l' ? 'longText' : ''))));
    if (key === '' || !prop[key]) { return ''; }
    only[key] = prop[key];
    return readingText(only, allDay, nowMs);
  }
  if (prop.numericValue && typeof prop.numericValue.value === 'number') {
    const v = formatValue(prop.numericValue.value);
    if (v === '--') { return ''; }
    const unit = (typeof prop.numericValue.unit === 'string') ? truncateUtf8(prop.numericValue.unit.replace(/[\x00-\x1f]/g, ''), 11) : '';
    return clip(unit ? v + ' ' + unit : v);
  }
  if (prop.boolean && typeof prop.boolean.value === 'boolean') { return prop.boolean.value ? ON_TEXT : OFF_TEXT; }
  if (prop.timestamp && typeof prop.timestamp.value === 'number') { return clip(timestampText(prop.timestamp.value, allDay, nowMs)); }
  if (prop.shortText && typeof prop.shortText.text === 'string') { return clip(plainText(prop.shortText.text)); }
  if (prop.longText && typeof prop.longText.text === 'string') { return clip(plainText(prop.longText.text)); }
  return '';
}

// An envelope -> { instanceId: { property: text } } for the given properties (a property without usable text is left out;
// an instance without an id is keyed by its 1-based position, the form pickInstance accepts).
export function readingTexts(envelope: any, properties: string[], nowMs: number): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  const list: any[] = (envelope && Array.isArray(envelope.instances)) ? envelope.instances : [];
  for (let i = 0; i < list.length; i++) {
    const inst = list[i];
    if (!inst || typeof inst !== 'object') { continue; }
    const props = (inst.properties && typeof inst.properties === 'object') ? inst.properties : {};
    const ad = props.all_day;
    const allDay = !!ad && !!ad.boolean && ad.boolean.value === true;
    const id = (typeof inst.instanceId === 'string' || typeof inst.instanceId === 'number') ? String(inst.instanceId) : String(i + 1);
    const texts: Record<string, string> = {};
    for (let k = 0; k < properties.length; k++) {
      const t = readingText(props[properties[k]], allDay, nowMs);
      if (t !== '') { texts[properties[k]] = t; }
    }
    out[id] = texts;
  }
  return out;
}

// The number of instances the plugin answered with (the Count reading; 0 for none).
export function instanceCount(envelope: any): number {
  return (envelope && Array.isArray(envelope.instances)) ? envelope.instances.length : 0;
}

// The short text of one property of the instance a selection reads (pickInstance), as a header shows it: the Count reading is
// the number of instances ("0" for none), anything else readingText; '' when the instance or property is missing / unusable.
export function instanceReadingText(envelope: any, instanceId: string | undefined, instanceIdx: number | undefined,
                                    property: string, nowMs: number, shape?: string): string {
  if (property === COUNT_PROPERTY) { return String(instanceCount(envelope)); }
  const inst: any = pickInstance(envelope, instanceId, instanceIdx);
  const props = (inst && inst.properties && typeof inst.properties === 'object') ? inst.properties : {};
  const ad = props.all_day;
  return readingText(props[property], !!ad && !!ad.boolean && ad.boolean.value === true, nowMs, shape);
}

// The shape of each series property of the envelope: { property: [stepSec, point count, past points] } from the first instance that has
// it with a time axis (the Window slider needs it before any widget reads the series; plugin_series_meta.ts records it too);
// [0, point count, 0] = received, but without a time axis (seriesHasTime) in every instance that has it.
export function seriesShapes(envelope: any, properties: string[], nowMs?: number): Record<string, [number, number, number]> {
  const out: Record<string, [number, number, number]> = {};
  const list: any[] = (envelope && Array.isArray(envelope.instances)) ? envelope.instances : [];
  for (let k = 0; k < properties.length; k++) {
    let bare = -1, empty = 0;
    for (let i = 0; i < list.length; i++) {
      const props = (list[i] && list[i].properties && typeof list[i].properties === 'object') ? list[i].properties : {};
      const ser = props[properties[k]] ? props[properties[k]].series : undefined;
      const nv = ser ? ser.numericValue : undefined;
      if (!ser || !nv || !Array.isArray(nv.values)) { continue; }
      if (!seriesHasTime(ser)) { if (bare < 0) { bare = nv.values.length; } continue; }
      if (nv.values.length === 0) { empty = ser.stepSec; continue; }
      out[properties[k]] = [ser.stepSec, nv.values.length, seriesPastPoints(ser.start, ser.stepSec, nv.values.length, Math.floor((nowMs === undefined ? Date.now() : nowMs) / 1000))];
      break;
    }
    if (!out[properties[k]] && (empty > 0 || bare >= 0)) { out[properties[k]] = empty > 0 ? [empty, 0, 0] : [0, bare, 0]; }
  }
  return out;
}

export interface ReadingsDeps {
  subscribe: ((req: any) => { unsubscribe(): void }) | undefined;
  setTimer(fn: () => void, ms: number): any;
  clearTimer(t: any): void;
  now(): number;   // ms
}

// The request of the page -> a validated { plugin, category, item, properties }, or null.
export function parseReadingsRequest(data: any): { plugin: string; category: string; item: string; properties: string[] } | null {
  if (!data || data.type !== READINGS_MESSAGE_TYPE) { return null; }
  if (typeof data.plugin !== 'string' || typeof data.category !== 'string' || typeof data.item !== 'string' || !data.plugin || !data.category || !data.item) { return null; }
  if (!Array.isArray(data.properties)) { return null; }
  const props: string[] = [];
  for (let i = 0; i < data.properties.length && props.length < MAX_PROPERTIES; i++) {
    if (typeof data.properties[i] === 'string' && data.properties[i] !== '' && props.indexOf(data.properties[i]) === -1) { props.push(data.properties[i]); }
  }
  return props.length ? { plugin: data.plugin, category: data.category, item: data.item, properties: props } : null;
}

// Answers a readings request: one one-shot subscription for all the properties, respond() exactly once (the texts, or
// { ok: false } on a bad request, no subscription API, an error or READINGS_TIMEOUT_MS without an answer).
export function handleReadingsRequest(data: any, deps: ReadingsDeps, respond: (reply: any) => void): void {
  const req = parseReadingsRequest(data);
  if (!req) { respond({ ok: false, error: 'bad request' }); return; }
  if (typeof deps.subscribe !== 'function') { respond({ ok: false, error: 'no sources' }); return; }
  let finished = false;
  let sub: { unsubscribe(): void } | undefined;
  let timer: any;
  const finish = (reply: any) => {
    if (finished) { return; }
    finished = true;
    deps.clearTimer(timer);
    if (sub) { try { sub.unsubscribe(); } catch (e) { /* already gone */ } }
    respond(reply);
  };
  timer = deps.setTimer(() => finish({ ok: false, error: 'timeout' }), READINGS_TIMEOUT_MS);
  try {
    sub = deps.subscribe({
      plugin: req.plugin, category: req.category, item: req.item, properties: req.properties,
      maxStalenessMs: 0,   // the dropdown shows live values, never the phone app's cached envelope
      onData: (env: any) => { finish({ ok: true, readings: readingTexts(env, req.properties, deps.now()), count: instanceCount(env), series: seriesShapes(env, req.properties, deps.now()) }); },
      onError: () => { finish({ ok: false, error: 'source error' }); },
    });
    if (finished && sub) { try { sub.unsubscribe(); } catch (e) { /* ignore */ } }   // onData ran synchronously
  } catch (e) {
    finish({ ok: false, error: 'subscribe failed' });
  }
}
