// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Shared jsdom harness for the widgetFace tests and the browser preview: one page with the widgetFace component
// and the three face-mode widgetList components, mounted the way Clay does it (templates, initialize in config
// order, manipulator.set, then AFTER_BUILD), over a fake clayConfig with the settings items the face reads.

const { JSDOM } = require('jsdom');
const faceComp = require('../src/pkjs/config_widget_face');
const listComp = require('../src/pkjs/config_widget_list');
const cfgArr = require('../src/pkjs/config_clay');

function flatten(arr) { return arr.reduce((a, e) => a.concat(e.items ? flatten(e.items) : [e]), []); }
// The three widgetList config items of the real Clay config (default values + options), by pos.
function realLists() {
  const out = {};
  flatten(cfgArr).filter((i) => i.type === 'widgetList').forEach((i) => { out[i.pos] = i; });
  return out;
}

// opts: { lists: {left, right, center} slot arrays (default: the config's), catalogue, settings: {key: value},
//         measure: (text, font) => width (default 8 px per character), html (a full html document string) }
function mount(opts) {
  opts = opts || {};
  const dom = new JSDOM(opts.html || '<!doctype html><html><body><div id="face"></div><div id="l1"></div><div id="l2"></div><div id="l3"></div></body></html>',
    { pretendToBeVisual: true });
  const win = dom.window;
  const doc = win.document;
  global.window = win;
  global.document = doc;
  win.__aikaFaceMeasure = opts.measure || ((t) => t.length * 8);
  const real = realLists();
  const settings = Object.assign({ SettingColorTime: 0x000000, SettingColorBG: 0xFFFFFF, SettingShowLeadingZero: '0',
    SettingDecimalSep: '.', SettingLanguageID: 0, SettingAltClockOffset: 0, SettingAltClockName: 'ALT' }, opts.settings || {});
  const handlers = {};
  const sItems = {};
  Object.keys(settings).forEach((k) => {
    const hs = [];
    sItems[k] = { get: () => settings[k], on: (ev, fn) => { if (ev === 'change') { hs.push(fn); } },
      set(v) { settings[k] = v; hs.forEach((f) => f()); } };
  });
  const cat = opts.catalogue;
  const store = { get: () => (cat === undefined || cat === null ? '' : (typeof cat === 'string' ? cat : JSON.stringify(cat))) };
  const lists = [];
  const clayConfig = {
    EVENTS: { AFTER_BUILD: 'afterBuild' },
    on: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); },
    getItemByMessageKey: (k) => (k === 'PluginCatalog' ? store : (sItems[k] || null)),
    getItemsByType: (t) => (t === 'widgetList' ? lists.map((l) => ({ $element: l.self.$element, get: () => listComp.manipulator.get.call(l.self) })) : []),
  };
  const mk = (comp, hostId, config) => {
    const host = doc.getElementById(hostId);
    host.innerHTML = comp.template;
    const self = { $element: [host.firstElementChild], trigger: () => {}, config: config || {} };
    return { self, host, root: host.firstElementChild };
  };
  const face = mk(faceComp, 'face', {});
  faceComp.initialize.call(face.self, null, clayConfig);
  ['center', 'left', 'right'].forEach((pos, i) => {
    const cfg = Object.assign({}, real[pos]);
    const l = mk(listComp, 'l' + (i + 1), cfg);
    l.changes = 0;
    l.self.trigger = () => { l.changes++; };
    l.pos = pos;
    lists.push(l);
    listComp.initialize.call(l.self, null, clayConfig);
    const v = opts.lists && opts.lists[pos] !== undefined ? opts.lists[pos] : real[pos].defaultValue;
    listComp.manipulator.set.call(l.self, v);
  });
  (handlers.afterBuild || []).forEach((fn) => fn());
  const by = (pos) => lists.filter((l) => l.pos === pos)[0];
  return {
    dom, win, doc, face, self: face.self, lists, by, settings, sItems, clayConfig, handlers,
    root: face.root,
    value: (pos) => listComp.manipulator.get.call(by(pos).self),
    changes: (pos) => by(pos).changes,
    hits: () => Array.from(face.root.querySelectorAll('.wf-hit')),
    hit: (pos, idx) => face.root.querySelector('.wf-hit[data-pos="' + pos + '"][data-idx="' + idx + '"]'),
    panel: () => face.root.querySelector('.wf-panel'),
    title: () => { const t = face.root.querySelector('.wf-title'); return t ? t.textContent : ''; },
    sum: () => { const l = face.root.querySelector('.wf-sumhost .wl-main .wl-lbl'); return l ? l.textContent : ''; },
    btn: (act) => face.root.querySelector('button[data-act="' + act + '"]'),
    add: (pos) => face.root.querySelector('.wf-add[data-pos="' + pos + '"]'),
    svg: () => face.root.querySelector('svg'),
    close: () => win.close(),
  };
}

module.exports = { mount, realLists, faceComp, listComp };
