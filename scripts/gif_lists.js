// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
'use strict';
/* The widget lists of the overview GIF (scripts/screenshots.sh), built with the phone side's own code
   (src/pkjs, compiled from src/ts by the build) so the bytes are exactly what the phone sends the watch:
   the three lists with the plugin slots allocated, the alarms and the headers (with the live event names).

     node scripts/gif_lists.js seed  LEFT RIGHT CENTER   JSON of the phone's localStorage keys that make the
                                                          emulator's phone allocate the final layout (clay-settings)
     node scripts/gif_lists.js lists LEFT RIGHT CENTER   `Key=HEX` lines for `emu.sh bytes`: one frame's layout
                                                          (slots allocated against the final layout: FULL_LEFT/RIGHT/CENTER env)

   A column is space separated tokens, top to bottom (the watch's order):
     e[/F]            Empty (font F)           batic  battery icon          bat  battery %
     iso dig          DATE ISO date (M Gothic) / digital time (XL Bitham)     wd   DATE weekday alone ("Thu")
     bt               Bluetooth icon, alarm: replaces the row above while it is off (the default row)
     btn              Bluetooth icon without the alarm (always in its own row)
     cond temp        Weather condition icon / temperature (unit shown)
     hilo             Weather location Reading 1 high, Reading 2 low (S Gothic, unit shown)
     rain             Weather statistic: hi of the rain rate over 12 h (S Gothic, unit shown)
     sleep steps hr   native Total sleep / Steps / Heart rate (use /3 for S Gothic)
     cal              Calendar Starts at of the first event (header = its name; S Gothic)
     phone            Phone battery % (header = the category)    stack  notification app-icon stack
     eur              Currency Rates EUR/USD (the separately installed plugin)
   Suffixes: :i icon  :u unit  :n none  :o icon only (the identifier), /F font, +alarm (the GIF's alarms, Signal 1 only, never
   clearing: watch battery "< 10 %" and phone "< 20 %" = Show + Highlight; rain "> 0" = Show + Highlight + Border). */
const fs = require('fs');
const path = require('path');
const pkjs = path.join(__dirname, '..', 'src', 'pkjs');
const { applyWidgetLists } = require(path.join(pkjs, 'config_apply'));
const { weatherRow } = require(path.join(pkjs, 'plugin_defaults'));
const hl = require(path.join(pkjs, 'header_live'));

const U = (n) => '00000000-0000-0000-0001-00000000000' + n;
const EVENTS = ['Design review', 'Lunch with Sam'];   // scripts/gif_fixtures.py
const IDENT = { i: 'icon', u: 'unit', n: 'none', o: 'iconly' };

function plug(sel, ident, extra) {
  return Object.assign({ id: 'p', sel: sel, ident: ident, font: 31 }, extra || {});
}
const cal = (ev) => {
  const sel = { plugin: U(4), category: 'calendar', item: 'event', property: 'starts_at', shape: 't', label: 'CALENDAR Starts at · Event' };
  if (ev) { sel.instanceId = String(ev); sel.instanceIdx = ev; }
  return plug(sel, 'none', { header: { parts: ['which'], font: 0 }, font: 3 });
};
const BASE = {
  e: () => ({ id: 0, ident: 'icon', font: 31 }),
  iso: () => ({ id: 34, ident: 'icon', font: 5 }),
  dig: () => ({ id: 35, ident: 'icon', font: 7 }),
  wd: () => ({ id: 32, ident: 'icon', font: 31 }),
  bat: () => ({ id: 2, ident: 'unit', font: 31 }),
  batic: () => ({ id: 2, ident: 'iconly', font: 12 }),   // 2XL Leco 36, as the default
  bt: () => ({ id: 38, ident: 'icon', font: 31, alarm: { op: 'eq', value: 0, place: 'replace', show: true, highlight: true } }),
  btn: () => ({ id: 38, ident: 'iconly', font: 31 }),
  cond: () => Object.assign(weatherRow('condition', 'i', 'iconly'), { font: 12 }),   // 2XL Leco 36, as the default
  temp: () => weatherRow('temperature', 'n', 'unit'),
  hilo: () => plug({ category: 'weather', item: 'location', property: 'high', shape: 'n', property2: 'low', shape2: 'n',
    label: 'WEATHER High/Low' }, 'unit', { font: 3 }),
  rain: () => plug({ category: 'weather', item: 'location', property: 'hourly_precipitation_amount', shape: 's',
    stat: { fn: 'hi', hours: 12 }, label: 'STAT hi rain 12 h' }, 'unit', { font: 3 }),
  sleep: () => ({ id: 9, ident: 'icon', font: 31 }),
  steps: () => ({ id: 10, ident: 'icon', font: 31 }),
  hr: () => ({ id: 12, ident: 'icon', font: 31 }),
  cal: () => cal(0),
  phone: () => plug({ plugin: U(1), category: 'phone', item: 'phone_state', property: 'battery_level', shape: 'n' }, 'unit',
    { header: { parts: ['cat'], font: 0 } }),
  stack: () => plug({ plugin: U(5), category: 'notifications', item: 'notification', property: '#stack:app_icon', shape: 'icon',
    stack: { len: 80 } }, 'iconly'),
  eur: () => plug({ plugin: '95489308-d60d-4347-b002-c811006eac4b', category: 'finance', item: 'currency', instanceId: '1', instanceIdx: 0,
    property: 'rate', shape: 'n' }, 'unit', { font: 3 }),
};
const ALARMS = { bat: { op: 'lt', value: 10, show: true, highlight: true },
  phone: { op: 'lt', value: 20, show: true, highlight: true },
  rain: { op: 'gt', value: 0, show: true, highlight: true, border: true } };

function column(text) {
  return text.split(/\s+/).filter(Boolean).map((tok) => {
    let alarm = false;
    if (tok.endsWith('+alarm')) { alarm = true; tok = tok.slice(0, -6); }
    let font = null, ident = null;
    let m = tok.match(/^(.*?):([iuno])$/);
    if (m) { tok = m[1]; ident = IDENT[m[2]]; }
    m = tok.match(/^(.*?)\/(\d+)$/);
    if (m) { tok = m[1]; font = parseInt(m[2], 10); }
    if (!BASE[tok]) { throw new Error('unknown token ' + tok); }
    const row = BASE[tok]();
    if (ident) { row.ident = ident; }
    if (font !== null) { row.font = font; }
    if (alarm) { row.alarm = JSON.parse(JSON.stringify(ALARMS[tok])); }
    return row;
  });
}

function memStore(init) {
  const m = Object.assign({}, init);
  return { m: m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } };
}

const [cmd, left, right, center] = process.argv.slice(2);
const settings = (l, r, c) => ({ WidgetListCenter: column(c), WidgetList: column(l), WidgetListRight: column(r) });

if (cmd === 'seed') {
  // the phone starts with these lists saved: its first `ready` allocates the slots and pushes them
  const s = settings(left, right, center);
  s.SettingAlarmBgColor = 0xFF0000; s.SettingAlarmFgColor = 0xFFFFFF;
  process.stdout.write(JSON.stringify({ 'clay-settings': JSON.stringify(s), bt_rune_migrated: '1', alarms_migrated: '1' }));
} else if (cmd === 'lists') {
  const full = settings(process.env.FULL_LEFT, process.env.FULL_RIGHT, process.env.FULL_CENTER);
  const fs0 = memStore({});
  applyWidgetLists(full, fs0);   // the phone's allocation of the final layout
  const store = memStore({ plugin_selections: fs0.m.plugin_selections });
  const r = applyWidgetLists(settings(left, right, center), store);
  // the live Which headers: the event names of the instances the rows read
  const sels = JSON.parse(store.m.plugin_selections);
  const names = {};
  hl.parseHeaderSpecs(store.m.header_specs).forEach((p) => {
    if (!p.d) { return; }
    const s = sels[p.d.slot] || {};
    names[String(p.d.slot)] = EVENTS[s.instanceIdx || 0];
  });
  const live = hl.liveHeaderUpdate(store, names);
  const dict = Object.assign({}, r.dict);
  if (live) { dict.WidgetHeaders = live.bytes; }
  const hex = (a) => a.map((b) => (b < 16 ? '0' : '') + b.toString(16)).join('');
  Object.keys(dict).forEach((k) => { process.stdout.write(k + '=' + hex(dict[k]) + '\n'); });
} else {
  console.error('usage: gif_lists.js seed|lists LEFT RIGHT CENTER'); process.exit(2);
}
