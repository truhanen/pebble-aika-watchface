// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Live config: a phone app with config messaging (Pebble.sendMessage('pkjs', ...) on the config page,
   a 'configmessage' event here) lets the page apply every change at once, without Save. This module is
   the PKJS side's logic, pure (everything is injected) so tests/live_config.test.js can drive it:
     - the message is { type: 'aikaLiveSettings', settings: <Clay serialize() shape, without PluginCatalog> };
     - it is applied by the SAME function as a Save (deps.apply: store, migrate, allocate the plugin slots,
       build the watch dict), then respond({ ok: true }) (or { ok: false, error });
     - only the CHANGED keys go to the watch (the three widget lists, alarms and headers as one group: a
       missing key there means "none", so they are always sent together); the first message sends everything;
     - one send at a time, the latest settings win (stored at once, sent when the previous one is done);
     - the plugins are refreshed forced only when the plugin selections changed, else just when due. */

export const LIVE_MESSAGE_TYPE = 'aikaLiveSettings';

const GROUP_KEYS = ['SettingCenterWidgetList', 'SettingWidgetList', 'SettingRightWidgetList', 'WidgetAlarms', 'WidgetHeaders'];

export interface LiveDeps {
  apply(response: string): Record<string, any>;                  // the Save path's apply: returns the watch dict
  selections(): string | null;                                   // the stored plugin selections, to see whether they changed
  send(dict: Record<string, any>, ok: () => void, fail: () => void): void;
  sent(dict: Record<string, any>): void;                         // after a delivered message: the Save path's bookkeeping
  refresh(force: boolean): void;                                 // plugins.updatePlugins
  log(msg: string): void;
}

function same(a: any, b: any): boolean { return JSON.stringify(a) === JSON.stringify(b); }

// The keys of `dict` the watch does not hold yet (`last` = what it was last sent; null = unknown: all).
export function changedKeys(dict: Record<string, any>, last: Record<string, any> | null): Record<string, any> {
  if (!last) { return dict; }
  const out: Record<string, any> = {};
  const groupChanged = GROUP_KEYS.some((k) => !same(dict[k], last[k]));
  Object.keys(dict).forEach((k) => {
    if (GROUP_KEYS.indexOf(k) !== -1) { if (groupChanged) { out[k] = dict[k]; } }
    else if (!same(dict[k], last[k])) { out[k] = dict[k]; }
  });
  return out;
}

export interface LiveConfig {
  handle(data: any, respond: (reply: any) => void): void;
  noteSent(dict: Record<string, any>): void;   // the Save path delivered `dict`
  noteFailed(): void;                          // a send failed: the next live message sends everything
}

export function createLiveConfig(deps: LiveDeps): LiveConfig {
  let last: Record<string, any> | null = null;
  let latest: Record<string, any> | null = null;
  let pluginsDirty = false;
  let busy = false;

  function flush(): void {
    if (busy || !latest) { return; }
    const full = latest;
    latest = null;
    const diff = changedKeys(full, last);
    const force = pluginsDirty;
    pluginsDirty = false;
    if (Object.keys(diff).length === 0) { return; }
    busy = true;
    deps.send(diff, () => {
      last = full;
      busy = false;
      deps.sent(full);
      deps.refresh(force);
      flush();
    }, () => {
      last = null;
      busy = false;
      if (force) { pluginsDirty = true; }   // the refresh is still owed
      deps.log('Failed to send the live config data!');
      flush();
    });
  }

  return {
    handle(data, respond) {
      if (!data || data.type !== LIVE_MESSAGE_TYPE || !data.settings || typeof data.settings !== 'object') {
        respond({ ok: false, error: 'unknown message' });
        return;
      }
      try {
        const before = deps.selections();
        const dict = deps.apply(JSON.stringify(data.settings));
        if (deps.selections() !== before) { pluginsDirty = true; }
        latest = dict;
      } catch (e) {
        deps.log('live config failed ' + e);
        respond({ ok: false, error: String(e) });
        return;
      }
      respond({ ok: true });
      flush();
    },
    noteSent(dict) { last = dict; },
    noteFailed() { last = null; },
  };
}
