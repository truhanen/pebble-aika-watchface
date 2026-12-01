// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Shared jsdom harness for the widgetList component tests: mounts the component like Clay
// does (template + initialize + manipulator.set) with an optional plugin catalogue behind the
// hidden PluginCatalog item, and helpers to drive the rows and the picker dialog.

const { JSDOM } = require('jsdom');
const component = require('../src/pkjs/config_widget_list');

const WEATHER = '00000000-0000-0000-0001-000000000002';
const AIKA = '55a7038e-c87b-432a-8816-50108f72670c';   // Aika's own plugin (= package.json pebble.uuid)
// Weather (multi-instance location: temperature / high / low / UV numeric, condition icon, an
// hourly series), Phone, Calendar (timestamp), Aika's electricity (value + timestamp), a
// preferences source (never listed) and a series-only item (no usable reading).
const SAMPLE_CATALOGUE = {
  v: 2,
  c: [
    { c: 'weather', p: [{ u: WEATHER, n: 'Weather', i: [{
      i: 'location', m: 1,
      s: [['temperature', 'n'], ['high', 'n'], ['low', 'n'], ['uv_index', 'n'], ['condition', 'i'], ['hourly_temperature', 's']],
      n: [{ i: 'u-jkl', n: 'Jyväskylä' }, { i: 'u-hki', n: 'Helsinki' }] }] }] },
    { c: 'phone', p: [{ u: 'phone-uuid', n: 'Phone', i: [{ i: 'phone_state', s: [['battery_level', 'n']] }] }] },
    { c: 'calendar', p: [{ u: 'cal-uuid', n: 'Calendar', i: [{ i: 'event', s: [['starts_at', 't']] }] }] },
    { c: 'electricity', p: [{ u: AIKA, n: 'Aika', i: [{ i: 'spot_price', s: [['price', 'n'], ['next_cheap', 't']] }] }] },
    { c: 'finance', p: [{ u: AIKA, n: 'Aika', i: [
      { i: 'crypto', m: 1, s: [['price', 'n']], n: [{ i: '200', n: 'BTC/USD' }, { i: '201', n: 'ETH/USD' }] },
      { i: 'currency', m: 1, s: [['rate', 'n']], n: [{ i: '216', n: 'EUR/USD' }] }] }] },
    { c: 'preferences', p: [{ u: 'pref-uuid', n: 'Prefs', i: [{ i: 'units', s: [['metric', 'n']] }] }] },
    { c: 'misc', p: [{ u: 'misc-uuid', n: 'Misc', i: [{ i: 'series_only', s: [['values', 's']] }] }] },
  ],
};

// opts: { catalogue (object | string | null), config, extraHtml, items: other widgetList items }
function mount(value, opts) {
  opts = opts || {};
  const dom = new JSDOM('<!doctype html><html><body>' + (opts.extraHtml || '') + '<div id="root"></div></body></html>');
  global.window = dom.window;
  global.document = dom.window.document;
  const host = dom.window.document.getElementById('root');
  host.innerHTML = component.template;
  const handlers = [];
  const changes = { n: 0 };
  const self = { $element: [host.firstElementChild], trigger: () => { changes.n++; }, config: opts.config || {} };
  const cat = opts.catalogue;
  const store = { get: () => (cat === undefined || cat === null ? '' : (typeof cat === 'string' ? cat : JSON.stringify(cat))) };
  const clayConfig = {
    EVENTS: { AFTER_BUILD: 'afterBuild' },
    on: (ev, fn) => { handlers.push([ev, fn]); },
    getItemByMessageKey: (k) => (k === 'PluginCatalog' ? store : null),
    getItemsByType: (t) => (t === 'widgetList' ? [{ $element: self.$element, get: () => component.manipulator.get.call(self) }].concat(opts.items || []) : []),
  };
  component.initialize.call(self, null, clayConfig);
  component.manipulator.set.call(self, value);
  const root = host.firstElementChild;
  return {
    self, root, dom, doc: dom.window.document, handlers, changes, store,
    value: () => component.manipulator.get.call(self),
    rows: () => Array.from(root.querySelectorAll('.wl-row')),
    sum: (i) => root.querySelectorAll('.wl-row > .wl-main .wl-sum')[i || 0],
    label: (i) => root.querySelectorAll('.wl-row > .wl-main .wl-lbl')[i || 0].textContent,
    open: (i) => { root.querySelectorAll('.wl-row > .wl-main .wl-sum')[i || 0].click(); return dialogOf(dom.window.document); },
    openMember: (r, m) => {
      root.querySelectorAll('.wl-row')[r || 0].querySelectorAll('.wl-mem .wl-sum')[m || 0].click();
      return dialogOf(dom.window.document);
    },
  };
}

function dialogOf(doc) {
  const overlay = doc.querySelector('.wd-overlay');
  if (!overlay) { return null; }
  const q = (s) => Array.from(overlay.querySelectorAll(s));
  return {
    overlay,
    items: () => q('.wd-item').map((e) => e.querySelector('.wd-lbl').textContent),
    itemEls: () => q('.wd-item'),
    item: (label) => q('.wd-item').filter((e) => e.querySelector('.wd-lbl').textContent === label)[0],
    current: () => q('.wd-cur').map((e) => e.querySelector('.wd-lbl').textContent),
    pick: (label) => {
      const el = q('.wd-item').filter((e) => e.querySelector('.wd-lbl').textContent === label)[0];
      if (!el) { throw new Error('no entry ' + label + ' in ' + JSON.stringify(q('.wd-item').map((e) => e.textContent))); }
      el.click();
    },
    search: (text) => {
      const input = overlay.querySelector('.wd-search');
      input.value = text;
      input.dispatchEvent(new (doc.defaultView.Event)('input', { bubbles: true }));
    },
    rowKeys: () => q('.wd-drow').map((e) => e.getAttribute('data-row')),
    chips: (key) => q('.wd-drow[data-row="' + key + '"] .wd-chip').map((e) => e.textContent),
    on: (key) => q('.wd-drow[data-row="' + key + '"] .wd-chip.wd-on').map((e) => e.textContent),
    chip: (key, label) => {
      const el = q('.wd-drow[data-row="' + key + '"] .wd-chip').filter((e) => e.textContent === label)[0];
      if (!el) { throw new Error('no chip ' + label + ' in row ' + key); }
      return el;
    },
    tap: (key, label) => { q('.wd-drow[data-row="' + key + '"] .wd-chip').filter((e) => e.textContent === label)[0].click(); },
    note: () => overlay.querySelector('.wd-note').textContent,
    done: () => overlay.querySelector('.wd-done'),
    doneDisabled: () => overlay.querySelector('.wd-done').hasAttribute('disabled'),
    cancel: () => overlay.querySelector('.wd-cancel').click(),
    backdrop: () => overlay.click(),
  };
}
module.exports = { mount, dialogOf, SAMPLE_CATALOGUE, WEATHER, AIKA, component };
