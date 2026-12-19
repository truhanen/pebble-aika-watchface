// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* Per-widget refresh of the plugin widgets (pure; tests/plugin_refresh.test.js).
   Every plugin source declares a `suggestedRefreshIntervalSec` (default 300) in
   Pebble.enumeratePlugins(). A plugin selection refreshes at its own `refresh` (minutes, 1..240)
   or, when absent, at the plugin's interval (in minutes, rounded up) but never below
   DEFAULT_MIN_REFRESH_MIN (5); a custom 1..4 is an explicit choice. A subscription
   group (plugin + category + item + icon size) is fetched at the shortest interval of its slots.
   The watch polls at the shortest interval of all groups (watchPollMin, sent as
   SettingPollIntervalMin on a config save); on each poll the phone fetches only the groups that
   are due (dueFlags) and fills the others from the last results it kept (cachedResult). */

import { PluginSelection, PluginResult, SelectionGroup, allNoData, noData } from './plugins_parse';

export const DEFAULT_SOURCE_REFRESH_S = 300;   // = SourceDeclaration.DEFAULT_REFRESH_SEC of the phone app
export const MIN_REFRESH_MIN = 1;
export const MAX_REFRESH_MIN = 240;
export const DEFAULT_MIN_REFRESH_MIN = 5;     // a plugin's default refresh is never shorter (battery); duplicated in config_widget_dialog.ts
export const DEFAULT_POLL_MIN = 30;            // the watch's poll interval when no plugin widget is placed
export const DUE_SLACK_S = 30;                 // watch polls land on minute boundaries: due this early

// The key of a source in the interval map: '' plugin = any plugin offering category / item.
export function intervalKey(plugin: string | undefined, category: string, item: string): string {
  return (plugin || '') + '|' + category + '|' + item;
}

// Pebble.enumeratePlugins() -> { 'plugin|category|item': seconds, '|category|item': seconds (the
// shortest over the plugins offering it) }. A declaration without the field (or a bad one) is 300 s.
export function sourceIntervals(enumerated: any): Record<string, number> {
  const out: Record<string, number> = {};
  const plugins: any[] = Array.isArray(enumerated) ? enumerated : [];
  plugins.forEach((pl) => {
    if (!pl || typeof pl.uuid !== 'string' || !Array.isArray(pl.sources)) { return; }
    pl.sources.forEach((src: any) => {
      if (!src || typeof src.category !== 'string' || !Array.isArray(src.items)) { return; }
      const sec = sourceSeconds(src.suggestedRefreshIntervalSec);
      src.items.forEach((item: any) => {
        if (typeof item !== 'string') { return; }
        const k = intervalKey(pl.uuid, src.category, item);
        if (out[k] === undefined || sec < out[k]) { out[k] = sec; }
        const any = intervalKey('', src.category, item);
        if (out[any] === undefined || sec < out[any]) { out[any] = sec; }
      });
    });
  });
  return out;
}

// A declared interval in seconds; missing / not a positive number = the default.
export function sourceSeconds(raw: any): number {
  return (typeof raw === 'number' && isFinite(raw) && raw > 0) ? Math.round(raw) : DEFAULT_SOURCE_REFRESH_S;
}

// Seconds -> whole minutes, rounded up, within 1..240 (30 s reads as 1 min).
export function secToMin(sec: number): number {
  const m = Math.ceil(sec / 60);
  return m < MIN_REFRESH_MIN ? MIN_REFRESH_MIN : (m > MAX_REFRESH_MIN ? MAX_REFRESH_MIN : m);
}

// The default refresh in minutes for a plugin interval in seconds: at least 5, at most 240.
export function defaultRefreshMin(sec: number): number {
  const m = secToMin(sec);
  return m < DEFAULT_MIN_REFRESH_MIN ? DEFAULT_MIN_REFRESH_MIN : m;
}

// A stored custom refresh (minutes) -> an integer 1..240, or undefined.
export function cleanRefresh(raw: any): number | undefined {
  const n = (typeof raw === 'number') ? raw : (typeof raw === 'string' && /^\s*[0-9]+\s*$/.test(raw) ? parseInt(raw, 10) : NaN);
  if (!isFinite(n) || n < MIN_REFRESH_MIN) { return undefined; }
  return n > MAX_REFRESH_MIN ? MAX_REFRESH_MIN : Math.floor(n);
}

// The plugin's own interval of a selection's source, in seconds (300 when unknown).
export function pluginIntervalSec(sel: PluginSelection, intervals: Record<string, number>): number {
  const v = intervals[intervalKey(sel.plugin, sel.category, sel.item)];
  return v === undefined ? DEFAULT_SOURCE_REFRESH_S : v;
}

// The refresh of one slot's selection in minutes: its custom value, else the plugin's interval (at least 5 min). Widgets
// sharing a slot are merged at save time into the shortest custom `refresh` plus `refreshDef` (one of them
// uses the plugin's interval): then the slot takes the shorter of the two.
export function selectionRefreshMin(sel: PluginSelection, intervals: Record<string, number>): number {
  const own = cleanRefresh(sel.refresh);
  if (own === undefined) { return defaultRefreshMin(pluginIntervalSec(sel, intervals)); }
  return sel.refreshDef === true ? Math.min(own, defaultRefreshMin(pluginIntervalSec(sel, intervals))) : own;
}

// The stamp key of a subscription group (the grouping key of groupSelections).
export function groupKey(g: SelectionGroup): string {
  return (g.plugin || '') + '|' + g.category + '|' + g.item + '|' + g.iconPx;
}

// A group's interval in minutes: the shortest of its slots.
export function groupIntervalMin(g: SelectionGroup, sels: (PluginSelection | null)[], intervals: Record<string, number>): number {
  let best = MAX_REFRESH_MIN;
  g.slots.forEach((slot) => {
    const s = sels[slot];
    if (!s) { return; }
    const m = selectionRefreshMin(s, intervals);
    if (m < best) { best = m; }
  });
  return best;
}

// The watch's poll interval in minutes: the shortest over all groups, 1..240; 30 with no group.
export function watchPollMin(groups: SelectionGroup[], sels: (PluginSelection | null)[], intervals: Record<string, number>): number {
  if (groups.length === 0) { return DEFAULT_POLL_MIN; }
  let best = MAX_REFRESH_MIN;
  groups.forEach((g) => { const m = groupIntervalMin(g, sels, intervals); if (m < best) { best = m; } });
  return best;
}

// Is a group due? Never fetched (or a stamp from the future) = due; otherwise when its interval, less the
// slack, has passed. `force` (a cold request / a config save) = always.
export function groupDue(lastFetchS: number | undefined, nowS: number, intervalMin: number, force: boolean): boolean {
  if (force) { return true; }
  if (typeof lastFetchS !== 'number' || !(lastFetchS > 0) || lastFetchS > nowS) { return true; }
  return (nowS - lastFetchS) >= intervalMin * 60 - DUE_SLACK_S;
}

// How old a cached envelope the phone app may serve for a group's fetch, in ms: half the group's interval for a normal poll,
// 0 (read the plugin fresh) for a forced update (cold request / config save).
export function stalenessFor(intervalMin: number, force: boolean): number {
  if (force || !(intervalMin > 0)) { return 0; }
  return Math.round(intervalMin * 60 * 1000 / 2);
}

// A last result as kept between polls: `k` = the selection it was read for (selSig), so a changed
// selection never reuses it.
export interface CachedResult { k: string; r: PluginResult; }

// The refresh fields and the instance position of an instance id (a fallback, never a different reading) are left out; a position without an id IS the selection: changing only those keeps the kept result.
export function selSig(sel: PluginSelection | null): string {
  if (!sel) { return JSON.stringify(sel); }
  const c: any = {};
  Object.keys(sel).forEach((key) => { if (key !== 'refresh' && key !== 'refreshDef' && (key !== 'instanceIdx' || !sel.instanceId)) { c[key] = (sel as any)[key]; } });
  return JSON.stringify(c);
}

// The kept result of a slot for its current selection, or null (none / another selection).
export function cachedResult(cache: Record<string, CachedResult>, slot: number, sel: PluginSelection | null): PluginResult | null {
  const c = cache ? cache[String(slot)] : undefined;
  if (!c || typeof c !== 'object' || c.k !== selSig(sel) || !c.r || typeof c.r !== 'object') { return null; }
  return c.r;
}

// Which groups to fetch now: forced, due by their stamp, or missing a kept result for some slot.
export function dueFlags(groups: SelectionGroup[], sels: (PluginSelection | null)[], intervals: Record<string, number>,
                         stamps: Record<string, number>, cache: Record<string, CachedResult>,
                         nowS: number, force: boolean): boolean[] {
  return groups.map((g) => {
    if (groupDue(stamps[groupKey(g)], nowS, groupIntervalMin(g, sels, intervals), force)) { return true; }
    return g.slots.some((slot) => cachedResult(cache, slot, sels[slot]) === null);
  });
}

// The cache after a poll: the fetched results (of the due groups) over the kept ones, restricted to
// the slots of the current groups.
export function updatedCache(groups: SelectionGroup[], sels: (PluginSelection | null)[], old: Record<string, CachedResult>,
                             fetched: PluginResult[]): Record<string, CachedResult> {
  const out: Record<string, CachedResult> = {};
  groups.forEach((g) => g.slots.forEach((slot) => {
    const kept = cachedResult(old, slot, sels[slot]);
    if (kept) { out[String(slot)] = { k: selSig(sels[slot]), r: kept }; }
  }));
  fetched.forEach((r) => { out[String(r.slot)] = { k: selSig(sels[r.slot]), r: r }; });
  return out;
}

export const MAX_REUSED_FAILURES = 2;   // consecutive failed fetches of a group that still show its last good values

// What a group's fetch shows. A fetch that failed (no answer, an error or nothing usable: every slot "--", allNoData) keeps the
// group's last good results (`cachedFor`, per slot) for MAX_REUSED_FAILURES consecutive failures; the next one reads "--", as does
// a slot with no kept result. An answer, even one that is EMPTY for a slot (the plugin has nothing), is no failure and resets the count.
// `fails` is the group's new consecutive-failure count (capped, 0 after an answer).
export function failureOutcome(fresh: PluginResult[], cachedFor: (slot: number) => PluginResult | null,
                               prevFails: number): { results: PluginResult[]; fails: number } {
  if (!allNoData(fresh)) { return { results: fresh, fails: 0 }; }
  const fails = Math.min((prevFails > 0 ? Math.floor(prevFails) : 0) + 1, MAX_REUSED_FAILURES + 1);
  if (fails > MAX_REUSED_FAILURES) { return { results: fresh, fails: fails }; }
  return { results: fresh.map((r) => cachedFor(r.slot) || noData(r.slot)), fails: fails };
}
