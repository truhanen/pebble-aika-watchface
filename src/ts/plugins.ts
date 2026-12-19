// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* Plugin-sourced widgets (ids 144..175): numeric properties of phone-side plugins
   (Pebble SDK 4.44+ Pebble.subscribeToSource), e.g. the built-in weather plugin.
   Selections come from localStorage `plugin_selections`, a JSON array whose index n
   feeds widget id 144+n (max 32); the config save writes it (config_apply.ts). For
   emulator testing (the config page cannot load there) set it by hand from the pkjs context:
     localStorage.setItem('plugin_selections', JSON.stringify([
       {plugin:'00000000-0000-0000-0001-000000000002', category:'weather',
        item:'location', instanceId:'1', property:'temperature'}]));
     localStorage.setItem('disable_plugins', 'no');
   One one-shot subscription per (plugin, category, item) group; the combined result
   is sent as one PluginData string, only when it changed (or on a cold request).
   Each group refreshes at the shortest interval of its slots (a selection's own `refresh` minutes,
   else the plugin's suggestedRefreshIntervalSec): a watch poll fetches only the groups that are due
   and takes the others' results from the last ones kept (plugin_refresh.ts); a cold request / a
   config save fetches all.
   Pure logic lives in plugins_parse.ts and plugin_refresh.ts (unit-tested). */

import { HEADER_SPECS_KEY, HEADER_LAST_SENT_KEY, parseHeaderSpecs, dynamicSlots, withNameProperty, readingWants, readingId, withReadingProperties, liveHeaderUpdate } from './header_live';
import { instanceReadingText } from './plugin_readings';
import { SERIES_META_KEY, recordSeriesMeta } from './plugin_series_meta';
import { parseSelections, groupSelections, resultFor, noData, packPluginData,
  buildPluginMessage, allNoData, instanceName, seriesMetaOf, iconMessages, groupRequestPx, inkKey, learnInk, INK_FRAC_KEY, pruneIconKeys, PluginResult, SelectionGroup, PluginSelection } from './plugins_parse';
import { seriesMessages, pruneSeriesKeys } from './plugin_series_graph';
import { LAST_ICONS_KEY, updateLastIcons, LAST_GRAPHS_KEY, updateLastGraphs } from './plugin_last_values';
import { sourceIntervals, groupKey, watchPollMin, groupIntervalMin, stalenessFor, dueFlags, updatedCache, cachedResult, failureOutcome, CachedResult } from './plugin_refresh';

const LAST_SENT_KEY = 'plugins_last_sent';    // last PluginData string we pushed
const ICONS_SENT_KEY = 'plugins_icons_sent';  // JSON {slot: iconKey} of the bitmaps the watch has
const SERIES_SENT_KEY = 'plugins_series_sent';  // JSON {slot: key} of the graph points the watch has (plugin_series_graph.ts seriesKey)
const GROUP_FETCH_KEY = 'plugins_group_fetch';  // JSON {groupKey: unix-seconds of the group's last fetch attempt}
const GROUP_FAILS_KEY = 'plugins_group_fails';  // JSON {groupKey: consecutive failed fetches}: up to 2 keep the last good values (failureOutcome)
const POLL_SENT_KEY = 'plugins_poll_sent';      // the SettingPollIntervalMin the watch was last given
const RESULTS_KEY = 'plugins_results';          // JSON {slot: {k: selection signature, r: PluginResult}}: the last results, for the groups not due
// Plugin data is local to the phone, but each subscription can wake a plugin that hits the
// network: a group is fetched only when due (plugin_refresh.ts groupDue), which also coalesces
// bursts of watch polls.
const GROUP_TIMEOUT_MS = 15000;               // a plugin that never answers reads "--"

export function readSelections(): (PluginSelection | null)[] {
  return parseSelections(window.localStorage.getItem('plugin_selections'));
}

function readJson(key: string): any {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) || '{}');
    return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  } catch (e) { return {}; }
}

// The sources' own intervals (seconds) as the phone app declares them now.
export function readIntervals(): Record<string, number> {
  try {
    return (typeof Pebble.enumeratePlugins === 'function') ? sourceIntervals(Pebble.enumeratePlugins()) : {};
  } catch (e) { return {}; }
}

// Records the poll interval a config save delivered to the watch.
export function notePollIntervalSent(min: number): void {
  window.localStorage.setItem(POLL_SENT_KEY, String(min));
}

// The watch's poll interval (minutes) for the stored selections: the shortest refresh of any placed
// plugin group, 30 when there is none (sent as SettingPollIntervalMin on a config save).
export function pollIntervalMin(): number {
  const sels = readSelections();
  const groups = groupSelections(sels);
  return watchPollMin(groups, sels, readIntervals());
}

function fetchGroup(g: SelectionGroup, sels: (PluginSelection | null)[], staleMs: number, wants: { slot: number; prop: string; shape?: string }[],
                    done: (results: PluginResult[], names: Record<string, string>, readings: Record<string, string>) => void): void {
  let finished = false;
  let sub: PebbleSourceSubscription | undefined;
  let timer: any;
  const finish = (results: PluginResult[], names: Record<string, string>, readings: Record<string, string>) => {
    if (finished) { return; }
    finished = true;
    clearTimeout(timer);
    if (sub) { try { sub.unsubscribe(); } catch (e) { /* already gone */ } }
    done(results, names, readings);
  };
  let reqPx = g.iconPx;   // the oversampled request: the learned ink fraction makes the plugin render bigger, the phone reduces once
  try { reqPx = groupRequestPx(g, sels, readJson(INK_FRAC_KEY)); } catch (e) { reqPx = g.iconPx; }
  const failAll = () => finish(g.slots.map((slot) => noData(slot)), {}, {});
  timer = setTimeout(failAll, GROUP_TIMEOUT_MS);
  try {
    sub = Pebble.subscribeToSource!({
      plugin: g.plugin, category: g.category, item: g.item, properties: g.properties,
      iconPixelSize: g.icons ? { w: reqPx, h: reqPx } : undefined,
      maxStalenessMs: staleMs,
      onData: (env) => {
        // the live instance names, for the headers that follow them (header_live.ts)
        const names: Record<string, string> = {};
        g.slots.forEach((slot) => { names[String(slot)] = instanceName(env, (sels[slot] as PluginSelection).instanceId, (sels[slot] as PluginSelection).instanceIdx); });
        // the live text of the readings the headers follow (the instance the widget reads; Count = the instance count)
        const readings: Record<string, string> = {};
        wants.forEach((w) => {
          const sl = sels[w.slot];
          if (g.slots.indexOf(w.slot) === -1 || !sl) { return; }
          const t = instanceReadingText(env, sl.instanceId, sl.instanceIdx, w.prop, Date.now(), w.shape);
          if (t !== '') { readings[readingId(w.slot, w.prop, w.shape)] = t; }
        });
        // remember the shape of the series being read (the config page's Window unit and maximum)
        g.slots.forEach((slot) => {
          const m = seriesMetaOf(sels[slot] as PluginSelection, env);
          if (!m) { return; }
          try {
            const next = recordSeriesMeta(window.localStorage.getItem(SERIES_META_KEY), m.key, m.stepSec, m.count, m.past);
            if (next !== null) { window.localStorage.setItem(SERIES_META_KEY, next); }
          } catch (e) { /* storage full: the dialog falls back to defaults */ }
        });
        const results = g.slots.map((slot) => resultFor(slot, sels[slot] as PluginSelection, env));
        results.forEach((r, i) => {   // learn the glyph's ink fraction for the next request
          if (!r.icon || r.icon.inkFrac === undefined) { return; }
          try {
            const next = learnInk(window.localStorage.getItem(INK_FRAC_KEY), inkKey(sels[g.slots[i]] as PluginSelection), r.icon.inkFrac);
            if (next !== null) { window.localStorage.setItem(INK_FRAC_KEY, next); }
          } catch (e) { /* storage full: the next request stays at the target */ }
        });
        finish(results, names, readings);
      },
      onError: (err) => { console.log('plugins: source error ' + JSON.stringify(err)); failAll(); },
    });
    if (finished) { try { sub.unsubscribe(); } catch (e) { /* ignore */ } }   // onData ran synchronously
  } catch (e) {
    console.log('plugins: subscribe failed ' + e);
    failAll();
  }
}

export function updatePlugins(forceUpdate?: boolean): void {
  if (window.localStorage.getItem('disable_plugins') !== 'no') { return; }
  if (typeof Pebble.subscribeToSource !== 'function') { return; }   // old phone app
  const sels = readSelections();
  // groups whose slots feed a header's Which also ask for the reserved `name` property, and for the property a reading header follows
  const specs = parseHeaderSpecs(window.localStorage.getItem(HEADER_SPECS_KEY));
  const wants = readingWants(specs);
  const groups = withReadingProperties(withNameProperty(groupSelections(sels), dynamicSlots(specs)), wants);
  if (groups.length === 0) {
    // No selections: still push all '--' records (once, via LAST_SENT_KEY) so stale values
    // clear and the watch's cold-poll loop (Plugin_find == NULL) ends.
    const empty = packPluginData([]);
    if (!forceUpdate && window.localStorage.getItem(LAST_SENT_KEY) === empty) { return; }
    Pebble.sendAppMessage(buildPluginMessage([]), () => {
      window.localStorage.setItem(LAST_SENT_KEY, empty);
      console.log('plugins: sent empty PluginData');
    }, () => { console.log('plugins: failed to send to Pebble'); });
    return;
  }

  // Which groups are due: a forced update (cold request / config save) fetches all; a watch poll
  // only those whose interval has passed (or that have no kept result yet).
  const now = Math.floor(Date.now() / 1000);
  const intervals = readIntervals();
  const cache: Record<string, CachedResult> = readJson(RESULTS_KEY);
  const due = dueFlags(groups, sels, intervals, readJson(GROUP_FETCH_KEY), cache, now, !!forceUpdate);
  if (due.indexOf(true) === -1) {
    console.log('plugins: no group due, not fetching');
    return;
  }
  const stampGroups = (fn: (stamps: Record<string, number>) => void) => {
    const stamps = readJson(GROUP_FETCH_KEY);
    fn(stamps);
    window.localStorage.setItem(GROUP_FETCH_KEY, JSON.stringify(stamps));
  };
  stampGroups((st) => { groups.forEach((g, i) => { if (due[i]) { st[groupKey(g)] = now; } }); });

  let fetched: PluginResult[] = [];
  let kept: PluginResult[] = [];
  let names: Record<string, string> = {};
  let liveReadings: Record<string, string> = {};
  groups.forEach((g, i) => {
    if (due[i]) { return; }
    g.slots.forEach((slot) => { const r = cachedResult(cache, slot, sels[slot]); if (r) { kept.push(r); } });
  });
  let pending = due.filter((d) => d).length;
  groups.forEach((g, gi) => {
    if (!due[gi]) { return; }
    fetchGroup(g, sels, stalenessFor(groupIntervalMin(g, sels, intervals), !!forceUpdate), wants, (r, n, lr) => {
      // A failed fetch keeps the group's last good values for 2 failures in a row (the count is per group).
      const fails: Record<string, number> = readJson(GROUP_FAILS_KEY);
      const outcome = failureOutcome(r, (slot) => cachedResult(cache, slot, sels[slot]), fails[groupKey(g)] || 0);
      if (outcome.fails > 0) { fails[groupKey(g)] = outcome.fails; } else { delete fails[groupKey(g)]; }
      window.localStorage.setItem(GROUP_FAILS_KEY, JSON.stringify(fails));
      fetched = fetched.concat(outcome.results);
      Object.keys(n).forEach((k) => { names[k] = n[k]; });
      Object.keys(lr).forEach((k) => { liveReadings[k] = lr[k]; });
      // A failed fetch must not hold off the group's retry for its interval.
      if (allNoData(r)) { stampGroups((st) => { delete st[groupKey(g)]; }); }
      if (--pending > 0) { return; }
      const results = kept.concat(fetched);
      window.localStorage.setItem(RESULTS_KEY, JSON.stringify(updatedCache(groups, sels, cache, fetched)));
      const packed = packPluginData(results);
      try {   // the last bitmaps for the config-page preview (plugin_last_values.ts)
        window.localStorage.setItem(LAST_ICONS_KEY, updateLastIcons(window.localStorage.getItem(LAST_ICONS_KEY),
          results, window.localStorage.getItem('plugin_selections')));
      } catch (e) { console.log('plugins: storing icons failed ' + e); }
      try {   // the last graph points for the preview
        window.localStorage.setItem(LAST_GRAPHS_KEY, updateLastGraphs(window.localStorage.getItem(LAST_GRAPHS_KEY),
          results, window.localStorage.getItem('plugin_selections')));
      } catch (e) { console.log('plugins: storing graphs failed ' + e); }
      let sentIcons: Record<string, string> = {};
      try { sentIcons = JSON.parse(window.localStorage.getItem(ICONS_SENT_KEY) || '{}') || {}; } catch (e) { sentIcons = {}; }
      sentIcons = pruneIconKeys(sentIcons, results);
      window.localStorage.setItem(ICONS_SENT_KEY, JSON.stringify(sentIcons));
      const icons = iconMessages(results, sentIcons, !!forceUpdate);
      let sentSeries: Record<string, string> = {};
      try { sentSeries = JSON.parse(window.localStorage.getItem(SERIES_SENT_KEY) || '{}') || {}; } catch (e) { sentSeries = {}; }
      sentSeries = pruneSeriesKeys(sentSeries, results);
      window.localStorage.setItem(SERIES_SENT_KEY, JSON.stringify(sentSeries));
      const seriesMsgs = seriesMessages(results, sentSeries, !!forceUpdate);
      const dataChanged = !!forceUpdate || window.localStorage.getItem(LAST_SENT_KEY) !== packed;
      // Headers whose Which is an instance name: rebuilt with the live names, sent on their own when they changed.
      const headers = liveHeaderUpdate(window.localStorage, names, liveReadings);
      // The watch's poll interval follows the plugins' own intervals (a plugin update can change them): resent when it differs.
      const pollMin = watchPollMin(groups, sels, intervals);
      const pollChanged = window.localStorage.getItem(POLL_SENT_KEY) !== String(pollMin);
      if (!dataChanged && icons.length === 0 && seriesMsgs.length === 0 && !headers && !pollChanged) {
        console.log('plugins: nothing changed, not sending');
        return;
      }
      // PluginData first (it tells the watch which slots are icons), then one AppMessage per
      // changed bitmap, strictly one after the other.
      const queue: { msg: Record<string, any>; ok: () => void }[] = [];
      if (dataChanged) {
        queue.push({ msg: buildPluginMessage(results), ok: () => {
          window.localStorage.setItem(LAST_SENT_KEY, packed);
          console.log('plugins: sent ' + packed);
        } });
      }
      icons.forEach((m) => {
        queue.push({ msg: m.msg, ok: () => {
          sentIcons[String(m.slot)] = m.key;
          window.localStorage.setItem(ICONS_SENT_KEY, JSON.stringify(sentIcons));
          console.log('plugins: sent icon for slot ' + m.slot);
        } });
      });
      // the points of the graph slots, after PluginData (which makes the slots graphs) and the bitmaps
      seriesMsgs.forEach((m) => {
        queue.push({ msg: m.msg, ok: () => {
          m.slots.forEach((sl) => { sentSeries[String(sl.slot)] = sl.key; });
          window.localStorage.setItem(SERIES_SENT_KEY, JSON.stringify(sentSeries));
          console.log('plugins: sent graph points for slots ' + m.slots.map((sl) => sl.slot).join(','));
        } });
      });
      if (pollChanged) {
        queue.push({ msg: { SettingPollIntervalMin: pollMin }, ok: () => {
          notePollIntervalSent(pollMin);
          console.log('plugins: poll interval ' + pollMin + ' min');
        } });
      }
      if (headers) {
        queue.push({ msg: { WidgetHeaders: headers.bytes }, ok: () => {
          window.localStorage.setItem(HEADER_LAST_SENT_KEY, headers.hex);
          console.log('plugins: sent headers');
        } });
      }
      const sendNext = (k: number) => {
        if (k >= queue.length) { return; }
        Pebble.sendAppMessage(queue[k].msg, () => { queue[k].ok(); sendNext(k + 1); },
          () => { console.log('plugins: failed to send to Pebble'); });
      };
      sendNext(0);
    });
  });
}
