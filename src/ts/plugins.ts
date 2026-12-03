// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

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
   Pure logic lives in plugins_parse.ts (unit-tested). */

import { HEADER_SPECS_KEY, HEADER_LAST_SENT_KEY, parseHeaderSpecs, dynamicSlots, withNameProperty, liveHeaderUpdate } from './header_live';
import { SERIES_META_KEY, recordSeriesMeta } from './plugin_series_meta';
import { AIKA_PLUGIN } from './config_widget_dialog';
import { parseSelections, groupSelections, resultFor, noData, packPluginData,
  buildPluginMessage, allNoData, instanceName, seriesMetaOf, iconMessages, pruneIconKeys, PluginResult, SelectionGroup, PluginSelection } from './plugins_parse';

const LAST_SENT_KEY = 'plugins_last_sent';    // last PluginData string we pushed
const ICONS_SENT_KEY = 'plugins_icons_sent';  // JSON {slot: iconKey} of the bitmaps the watch has
const LAST_FETCH_KEY = 'plugins_last_fetch';  // unix-seconds of the last fetch attempt
// Plugin data is local to the phone, but each subscription can wake a plugin that hits
// the network; coalesce bursts of watch polls.
const MIN_FETCH_INTERVAL_S = 60;
const GROUP_TIMEOUT_MS = 15000;               // a plugin that never answers reads "--"

export function readSelections(): (PluginSelection | null)[] {
  return parseSelections(window.localStorage.getItem('plugin_selections'));
}

// `fresh`: read Aika's own plugin without a cached envelope (maxStalenessMs 0): after a config
// save its coins / pairs / parameters changed, so the data the phone app cached is stale. Other
// plugins' data is not Aika's to force.
function fetchGroup(g: SelectionGroup, sels: (PluginSelection | null)[], fresh: boolean,
                    done: (results: PluginResult[], names: Record<string, string>) => void): void {
  let finished = false;
  let sub: PebbleSourceSubscription | undefined;
  let timer: any;
  const finish = (results: PluginResult[], names: Record<string, string>) => {
    if (finished) { return; }
    finished = true;
    clearTimeout(timer);
    if (sub) { try { sub.unsubscribe(); } catch (e) { /* already gone */ } }
    done(results, names);
  };
  const failAll = () => finish(g.slots.map((slot) => noData(slot)), {});
  timer = setTimeout(failAll, GROUP_TIMEOUT_MS);
  try {
    sub = Pebble.subscribeToSource!({
      plugin: g.plugin, category: g.category, item: g.item, properties: g.properties,
      maxStalenessMs: (fresh && g.plugin === AIKA_PLUGIN) ? 0 : undefined,
      iconPixelSize: g.icons ? { w: g.iconPx, h: g.iconPx } : undefined,
      onData: (env) => {
        // the live instance names, for the headers that follow them (header_live.ts)
        const names: Record<string, string> = {};
        g.slots.forEach((slot) => { names[String(slot)] = instanceName(env, (sels[slot] as PluginSelection).instanceId); });
        // remember the shape of the series being read (the config page's Window unit and maximum)
        g.slots.forEach((slot) => {
          const m = seriesMetaOf(sels[slot] as PluginSelection, env);
          if (!m) { return; }
          try {
            const next = recordSeriesMeta(window.localStorage.getItem(SERIES_META_KEY), m.key, m.stepSec, m.count);
            if (next !== null) { window.localStorage.setItem(SERIES_META_KEY, next); }
          } catch (e) { /* storage full: the dialog falls back to defaults */ }
        });
        finish(g.slots.map((slot) => resultFor(slot, sels[slot] as PluginSelection, env)), names);
      },
      onError: (err) => { console.log('plugins: source error ' + JSON.stringify(err)); failAll(); },
    });
    if (finished) { try { sub.unsubscribe(); } catch (e) { /* ignore */ } }   // onData ran synchronously
  } catch (e) {
    console.log('plugins: subscribe failed ' + e);
    failAll();
  }
}

export function updatePlugins(forceUpdate?: boolean, fresh?: boolean): void {
  if (window.localStorage.getItem('disable_plugins') !== 'no') { return; }
  if (typeof Pebble.subscribeToSource !== 'function') { return; }   // old phone app
  const sels = readSelections();
  // groups whose slots feed a header's Which also ask for the reserved `name` property
  const groups = withNameProperty(groupSelections(sels), dynamicSlots(parseHeaderSpecs(window.localStorage.getItem(HEADER_SPECS_KEY))));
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

  const last = parseInt(window.localStorage.getItem(LAST_FETCH_KEY) || '0', 10);
  const now = Math.floor(Date.now() / 1000);
  if (!forceUpdate && (now - last) < MIN_FETCH_INTERVAL_S) {
    console.log('plugins: skipping fetch, last was ' + (now - last) + 's ago');
    return;
  }
  window.localStorage.setItem(LAST_FETCH_KEY, String(now));

  let results: PluginResult[] = [];
  let names: Record<string, string> = {};
  let pending = groups.length;
  groups.forEach((g) => {
    fetchGroup(g, sels, !!fresh, (r, n) => {
      results = results.concat(r);
      Object.keys(n).forEach((k) => { names[k] = n[k]; });
      if (--pending > 0) { return; }
      const packed = packPluginData(results);
      // A failed fetch must not hold off the retry for MIN_FETCH_INTERVAL_S.
      if (allNoData(results)) { window.localStorage.removeItem(LAST_FETCH_KEY); }
      let sentIcons: Record<string, string> = {};
      try { sentIcons = JSON.parse(window.localStorage.getItem(ICONS_SENT_KEY) || '{}') || {}; } catch (e) { sentIcons = {}; }
      sentIcons = pruneIconKeys(sentIcons, results);
      window.localStorage.setItem(ICONS_SENT_KEY, JSON.stringify(sentIcons));
      const icons = iconMessages(results, sentIcons, !!forceUpdate);
      const dataChanged = !!forceUpdate || window.localStorage.getItem(LAST_SENT_KEY) !== packed;
      // Headers whose Which is an instance name: rebuilt with the live names, sent on their own when they changed.
      const headers = liveHeaderUpdate(window.localStorage, names);
      if (!dataChanged && icons.length === 0 && !headers) {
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
