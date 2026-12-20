// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// A Side by side (hstack) group draws member 0's header only. A header stored on a later member is kept in the stored list (save -> reload ->
// switch the type to Stacked brings it back) and left out only of what the phone sends: the watch payload is what it was when the
// config page stripped them.
const test = require('node:test');
const assert = require('node:assert');
const lh = require('./widget_list_harness');
const { applyWidgetLists } = require('../src/pkjs/config_apply');

const nat = (id, extra) => Object.assign({ id, ident: 'icon', font: 31 }, extra || {});
const hd = (part) => ({ parts: [part], font: 0 });
const memStore = () => { const m = {}; return { m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
const TYPE_NAME = { rotate: 'Take turns', vstack: 'Stacked', hstack: 'Side by side', first: 'Swap on alarm' };
// the group's type is changed from its summary button: open the dialog, tap the Type chip
const setType = (m, type) => { const d = m.open(0); d.tap('gtype', TYPE_NAME[type]); d.done().click(); };

const group = (type) => ({ group: type, interval: 3, delim: type === 'hstack' ? 2 : undefined,
  members: [nat(2, { header: hd('name') }), nat(10, { header: hd('cat') }), nat(12, { header: hd('name') })] });

test('Side by side: save -> reload -> switch to Stacked restores the headers of members 2 and 3', () => {
  const a = lh.mount([group('hstack')]);
  const saved = JSON.parse(JSON.stringify(a.value()));
  assert.deepStrictEqual(saved[0].members.map((e) => !!e.header), [true, true, true], 'the stored value keeps them');
  const b = lh.mount(saved);   // "reload"
  assert.deepStrictEqual(b.value()[0].members.map((e) => !!e.header), [true, true, true]);
  setType(b, 'vstack');
  assert.deepStrictEqual(b.value()[0].members.map((e) => e.header && e.header.parts[0]), ['name', 'cat', 'name']);
  setType(b, 'hstack');
  assert.deepStrictEqual(b.value()[0].members.map((e) => !!e.header), [true, true, true], 'and back again');
});

test('the hidden headers are not sent: the watch payload equals the one of a list without them', () => {
  const withHidden = [group('hstack')];
  const without = [group('hstack')];
  without[0].members.forEach((e, i) => { if (i > 0) { delete e.header; } });
  const run = (list) => {
    const store = memStore();
    const r = applyWidgetLists({ WidgetListCenter: [], WidgetList: JSON.parse(JSON.stringify(list)), WidgetListRight: [] }, store);
    return { dict: r.dict, store: store.m };
  };
  const x = run(withHidden), y = run(without);
  assert.ok(x.dict.WidgetHeaders && x.dict.WidgetHeaders.length > 0, 'member 0 keeps its header');
  assert.deepStrictEqual(x.dict, y.dict);
  assert.deepStrictEqual(x.store, y.store, 'the live header specs agree too');
  // Stacked sends every member's header
  const z = run([group('vstack')]);
  assert.ok(z.dict.WidgetHeaders.length > x.dict.WidgetHeaders.length);
});

test('plugin rows too: reading / which headers of later hstack members are not sent either', () => {
  const sel = (property) => ({ plugin: lh.WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property, shape: 'n' });
  const mk = (extra) => ({ id: 'p', sel: sel(extra.property), ident: 'unit', font: 31, header: extra.header });
  const make = (hidden) => [{ group: 'hstack', interval: 3, members: [
    { id: 2, ident: 'icon', font: 31, header: hd('name') },
    mk({ property: 'high', header: hidden ? { parts: ['which'], font: 1 } : undefined }),
    mk({ property: 'low', header: hidden ? { reading: 'temperature', font: 1 } : undefined })] }];
  const run = (list) => { const store = memStore(); const r = applyWidgetLists({ WidgetListCenter: [], WidgetList: list, WidgetListRight: [] }, store); return { dict: r.dict, store: store.m }; };
  const a = run(make(true)), b = run(make(false));
  assert.deepStrictEqual(a.dict, b.dict);
  assert.deepStrictEqual(a.store, b.store);
});
