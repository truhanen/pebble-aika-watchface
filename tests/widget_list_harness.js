// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Shared jsdom harness for the widgetList component tests: mounts the component like Clay
// does (template + initialize + manipulator.set) with an optional plugin catalogue behind the
// hidden PluginCatalog item, and helpers to drive the rows and the picker dialog.

const { JSDOM } = require('jsdom');
const component = require('../src/pkjs/config_widget_list');

const WEATHER = '00000000-0000-0000-0001-000000000002';
const SPOT = '3240b8ae-14fb-48ee-a1c0-690bd6dd2bfc';   // the separate spot price plugin (not Aika's own)
const AIKA = '55a7038e-c87b-432a-8816-50108f72670c';   // Aika's former own plugin (= package.json pebble.uuid): its rows migrate to Empty
const FIN = '924ac825-961e-433f-a416-ee5ba4fa7ba3';   // a separate finance plugin
// Weather (multi-instance location: temperature / high / low / UV numeric, condition icon, an
// hourly series), Phone, Calendar (timestamp), the spot price plugin's electricity (value + timestamp), a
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
    { c: 'electricity', p: [{ u: SPOT, n: 'Spot price', i: [{ i: 'spot_price', s: [['price', 'n'], ['next_cheap', 't']] }] }] },
    { c: 'finance', p: [{ u: FIN, n: 'Prices', i: [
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
  // the MORE rows are drawn while the section is open: a helper that needs one opens it
  const reveal = (key) => {
    if (!overlay.querySelector('.wd-drow[data-row="' + key + '"]')) {
      if (key === 'asig2' || key === 'aclear2') {   // the Second alert row: behind its link
        const l = overlay.querySelector('.wd-drow[data-row="asig2add"] .wd-link');
        if (l) { l.click(); }
        return;
      }
      const t = overlay.querySelector('.wd-more-toggle[aria-expanded="false"]');
      if (t) { t.click(); }
    }
  };
  const step = () => (overlay.querySelector('.wd-sheet').classList.contains('wd-s1') ? 1 : 2);
  const ddField = (key) => { reveal(key); return overlay.querySelector('.wd-drow[data-row="' + key + '"] .wd-dd'); };
  const ddOpen = (key) => !!overlay.querySelector('.wd-drow[data-row="' + key + '"] .wd-dd-list');
  return {
    overlay,
    items: () => q('.wd-item').map((e) => e.querySelector('.wd-lbl').textContent),
    itemEls: () => q('.wd-item'),
    item: (label) => q('.wd-item').filter((e) => e.querySelector('.wd-lbl').textContent === label)[0],
    current: () => q('.wd-cur').map((e) => e.querySelector('.wd-lbl').textContent),
    // An entry by its list label; a native variant by its full label ("DATE week number"): its category
    // entry, then the option of the Reading dropdown (the dialog lists a category once).
    pick: (label) => {
      if (step() === 2) { overlay.querySelector('.wd-change').click(); }
      const el = q('.wd-item').filter((e) => e.querySelector('.wd-lbl').textContent === label)[0];
      if (!el) {
        const sp = label.indexOf(' ');
        const grp = sp === -1 ? null : q('.wd-item').filter((e) => e.querySelector('.wd-lbl').textContent === label.substring(0, sp))[0];
        if (grp) {
          grp.click();
          const field = overlay.querySelector('.wd-drow[data-row="nreading"] .wd-dd');
          const rest = label.substring(sp + 1);
          if (field && field.querySelector('.wd-dd-cur').textContent !== rest) {
            field.click();
            const opt = q('.wd-drow[data-row="nreading"] .wd-opt').filter((e) => e.querySelector('.wd-lbl').textContent === rest)[0];
            if (!opt) { throw new Error('no reading ' + rest + ' under ' + label.substring(0, sp)); }
            opt.click();
          }
          return;
        }
        throw new Error('no entry ' + label + ' in ' + JSON.stringify(q('.wd-item').map((e) => e.textContent)));
      }
      el.click();
    },
    search: (text) => {
      const input = overlay.querySelector('.wd-search');
      input.value = text;
      input.dispatchEvent(new (doc.defaultView.Event)('input', { bubbles: true }));
    },
    step,
    // the rows drawn now (a collapsed MORE section draws none); allRowKeys opens it first
    // (the Group with… row is left out: it is on every top-level widget; groupWithChips() has it)
    rowKeys: () => q('.wd-drow').map((e) => e.getAttribute('data-row')).filter((k) => k !== 'gwith'),
    allRowKeys: () => { const t = overlay.querySelector('.wd-more-toggle[aria-expanded="false"]'); if (t) { t.click(); } return q('.wd-drow').map((e) => e.getAttribute('data-row')).filter((k) => k !== 'gwith'); },
    moreOpen: () => { const t = overlay.querySelector('.wd-more-toggle'); return t ? t.getAttribute('aria-expanded') === 'true' : null; },
    toggleMore: () => overlay.querySelector('.wd-more-toggle').click(),
    change: () => overlay.querySelector('.wd-change').click(),
    source: () => overlay.querySelector('.wd-src-lbl').textContent,
    title: () => overlay.querySelector('.wd-title').textContent,
    // chip rows: the chips. Dropdown rows: the option labels (opens the list for a moment when it is closed).
    chips: (key) => {
      reveal(key);
      const field = ddField(key);
      if (!field) { return q('.wd-drow[data-row="' + key + '"] .wd-chip').map((e) => e.textContent); }
      const wasOpen = ddOpen(key);
      if (!wasOpen) { field.click(); }
      const labels = q('.wd-drow[data-row="' + key + '"] .wd-opt .wd-lbl').map((e) => e.textContent);
      if (!wasOpen) { ddField(key).click(); }
      return labels;
    },
    // the chips that are on; a dropdown row: its current choice (the closed field's text)
    on: (key) => {
      reveal(key);
      const field = ddField(key);
      if (field) { return [field.querySelector('.wd-dd-cur').textContent]; }
      return q('.wd-drow[data-row="' + key + '"] .wd-chip.wd-on').map((e) => e.textContent);
    },
    chip: (key, label) => {
      reveal(key);
      const el = q('.wd-drow[data-row="' + key + '"] .wd-chip').filter((e) => e.textContent === label)[0];
      if (!el) { throw new Error('no chip ' + label + ' in row ' + key); }
      return el;
    },
    // a chip; a dropdown row: opens the list (when closed) and picks the option
    tap: (key, label) => {
      reveal(key);
      if (ddField(key)) {
        if (!ddOpen(key)) { ddField(key).click(); }
        const opt = q('.wd-drow[data-row="' + key + '"] .wd-opt').filter((e) => e.querySelector('.wd-lbl').textContent === label)[0];
        if (!opt) { throw new Error('no option ' + label + ' in dropdown ' + key); }
        opt.click();
        return;
      }
      q('.wd-drow[data-row="' + key + '"] .wd-chip').filter((e) => e.textContent === label)[0].click();
    },
    // the free-integer input of a number row (Window): its field, typing (input event) and leaving it (change event)
    numInput: (key) => reveal(key) || overlay.querySelector('.wd-drow[data-row="' + key + '"] .wd-num-val'),
    typeNum: (key, text) => {
      reveal(key);
      const el = overlay.querySelector('.wd-drow[data-row="' + key + '"] .wd-num-val');
      el.value = text;
      el.dispatchEvent(new (doc.defaultView.Event)('input', { bubbles: true }));
    },
    // the slider of a number row (Window): its element, and dragging it (input event)
    slider: (key) => overlay.querySelector('.wd-drow[data-row="' + key + '"] .wd-num-slider'),
    slide: (key, value) => {
      const el = overlay.querySelector('.wd-drow[data-row="' + key + '"] .wd-num-slider');
      el.value = String(value);
      el.dispatchEvent(new (doc.defaultView.Event)('input', { bubbles: true }));
    },
    commitNum: (key) => {
      reveal(key);
      overlay.querySelector('.wd-drow[data-row="' + key + '"] .wd-num-val').dispatchEvent(new (doc.defaultView.Event)('change', { bubbles: true }));
    },
    // dropdown pieces
    ddField,
    ddOpen,
    ddOpenKeys: () => q('.wd-dd.wd-open').map((e) => e.parentNode.parentNode.getAttribute('data-row')),
    ddOptions: (key) => q('.wd-drow[data-row="' + key + '"] .wd-opt'),
    groups: () => q('.wd-grp').map((e) => e.textContent),
    second: () => overlay.querySelector('.wd-link-row .wd-link').click(),
    note: () => overlay.querySelector('.wd-note').textContent,
    done: () => overlay.querySelector('.wd-done'),
    doneDisabled: () => overlay.querySelector('.wd-done').hasAttribute('disabled'),
    cancel: () => overlay.querySelector('.wd-cancel').click(),
    backdrop: () => overlay.click(),
  };
}
module.exports = { mount, dialogOf, SAMPLE_CATALOGUE, WEATHER, AIKA, component };
