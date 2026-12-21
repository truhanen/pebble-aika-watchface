// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The group UI of the config page: the Group entry and its type, the group row (type, interval / delimiter, members), what
// a member's dialog offers per type, the list caps, and the face preview of every group type.
const { test } = require('node:test');
const assert = require('node:assert');
const { mount, SAMPLE_CATALOGUE } = require('./widget_list_harness');
const { defaultWidgetLists } = require('../src/pkjs/plugin_defaults');
const fr = require('../src/pkjs/face_render');
const fl = require('../src/pkjs/face_layout');

const w = (id, extra) => Object.assign({ id, ident: 'icon', font: 31 }, extra || {});
const AL = { op: 'lt', value: 20, highlight: true };
const grp = (group, members, extra) => Object.assign({ group, interval: 3, members }, extra || {});
const fire = (m, sel, v) => { const s = m.root.querySelector(sel); s.value = v; s.dispatchEvent(new m.dom.window.Event('change', { bubbles: true })); };

const TYPE_NAME = { rotate: 'Take turns', vstack: 'Stacked', hstack: 'Side by side', first: 'Swap on alarm' };
// the group's type is changed from its summary button: open the dialog, tap the Type chip
const setGroupTypeVia = (m, type) => { const d = m.open(0); d.tap('gtype', TYPE_NAME[type]); d.done().click(); };

test('opening a member of a migrated "first" group and pressing Done keeps its alarm and header (the default Bluetooth row)', () => {
  const left = defaultWidgetLists().left;
  const idx = left.findIndex((e) => e.group === 'first');
  const m = mount(left, { catalogue: SAMPLE_CATALOGUE });
  const before = JSON.parse(JSON.stringify(m.value()[idx].members));
  assert.ok(before[1].alarm, 'the Bluetooth member has its alarm');
  const d = m.openMember(idx, 1);
  assert.ok(d.rowKeys().indexOf('aop') !== -1, 'the alarm block is offered');
  assert.ok(d.rowKeys().indexOf('arep') === -1, 'a "first" member has no Placement');
  d.done().click();
  assert.deepStrictEqual(m.value()[idx].members, before);
  // member 0 (the calendar event) keeps its header the same way
  m.openMember(idx, 0).done().click();
  assert.deepStrictEqual(m.value()[idx].members[0].header, before[0].header);
});

test('members: rotate / vstack / hstack keep alarm and header; Placement only on a plain row and member 0 of a stack; hstack members 1.. have no header row', () => {
  const mk = (type) => mount([grp(type, [w(2, { alarm: AL, header: { parts: ['cat'], font: 0 } }), w(10, { alarm: { op: 'gt', value: 5, vibe: true }, header: { parts: ['cat'], font: 0 } })])], { catalogue: SAMPLE_CATALOGUE });
  ['rotate', 'vstack', 'first'].forEach((t) => {
    const m = mk(t);
    const keys = (i) => { const d = m.openMember(0, i); const k = d.rowKeys(); d.cancel(); return k; };
    assert.ok(keys(0).indexOf('header') !== -1 && keys(1).indexOf('header') !== -1, t + ': headers');
    assert.strictEqual(keys(0).indexOf('arep') !== -1, t === 'vstack', t + ': Placement on member 0 of a vstack only');
    assert.ok(keys(1).indexOf('arep') === -1, t + ': none on member 1');
    m.openMember(0, 1).done().click();
    assert.ok(m.value()[0].members[1].alarm && m.value()[0].members[1].header, t + ': kept');
  });
  const h = mk('hstack');
  const k0 = h.openMember(0, 0); const keys0 = k0.rowKeys(); k0.cancel();
  const k1 = h.openMember(0, 1); const keys1 = k1.rowKeys(); k1.done().click();
  assert.ok(keys0.indexOf('header') !== -1 && keys0.indexOf('arep') !== -1);
  assert.ok(keys1.indexOf('header') === -1 && keys1.indexOf('aop') !== -1 && keys1.indexOf('arep') === -1);
  assert.ok(h.value()[0].members[1].alarm, 'its alarm stays');
  assert.ok(h.value()[0].members[1].header, 'an hstack member 1.. keeps a stored header, hidden');
});

test('a stored placement of a "first" member is not stripped silently', () => {
  const m = mount([grp('first', [w(2), w(38, { alarm: { op: 'eq', value: 0, show: true, place: 'blank' } })])], { catalogue: SAMPLE_CATALOGUE });
  m.openMember(0, 1).done().click();
  assert.strictEqual(m.value()[0].members[1].alarm.place, 'blank');
});

test('each group row is labelled by its type; options per type: interval (rotate, first), delimiter (hstack), neither (vstack)', () => {
  const m = mount([grp('rotate', [w(2), w(10)]), grp('vstack', [w(2), w(10)]), grp('hstack', [w(2), w(10)], { delim: 5 }), grp('first', [w(2), w(10)])], { catalogue: SAMPLE_CATALOGUE });
  assert.deepStrictEqual([0, 1, 2, 3].map((i) => m.label(i)), ['🔁 Take turns', '☰ Stacked', '⇄ Side by side', '⚠ Swap on alarm']);
  const g = (i) => m.rows()[i].querySelector('.wl-group');
  assert.ok(g(0).querySelector('.wl-int') && !g(0).querySelector('.wl-delim'));
  assert.ok(!g(1).querySelector('.wl-int') && !g(1).querySelector('.wl-delim'));
  assert.ok(!g(2).querySelector('.wl-int') && g(2).querySelector('.wl-delim'));
  assert.strictEqual(g(2).querySelector('.wl-delim').value, '5');
  assert.ok(g(3).querySelector('.wl-int'));
  [0, 1, 2, 3].forEach((i) => assert.ok(!g(i).querySelector('.wl-gtype'), 'no inline Type select'));
});

test('the Group entry: the Type chips make a group of that type; an existing group keeps its members when the type changes', () => {
  const m = mount([w(10)], { catalogue: SAMPLE_CATALOGUE });
  const d = m.open(0);
  d.pick('▦ Group');
  assert.deepStrictEqual(d.chips('gtype'), ['Take turns', 'Stacked', 'Side by side', 'Swap on alarm']);
  d.tap('gtype', 'Side by side');
  d.done().click();
  const v = m.value()[0];
  assert.strictEqual(v.group, 'hstack');
  assert.strictEqual(v.members.length, 2);
  assert.strictEqual(v.members[0].id, 10, 'the widget it was is the first member');
  // another type through the group's dialog (its summary button): members stay, the delimiter is dropped, an hstack's later headers are kept hidden
  m.value()[0].members[1].header = { parts: ['cat'], font: 0 };
  setGroupTypeVia(m, 'vstack');
  assert.strictEqual(m.value()[0].group, 'vstack');
  assert.strictEqual(m.value()[0].members.length, 2);
  setGroupTypeVia(m, 'hstack');
  fire(m, '.wl-delim', '3');
  assert.strictEqual(m.value()[0].delim, 3);
  setGroupTypeVia(m, 'rotate');
  assert.strictEqual(m.value()[0].delim, undefined);
  // reopening the group's dialog shows its type
  const d2 = m.open(0);
  assert.deepStrictEqual(d2.on('gtype'), ['Take turns']);
  d2.tap('gtype', 'Swap on alarm'); d2.done().click();
  assert.strictEqual(m.value()[0].group, 'first');
  assert.strictEqual(m.value()[0].rotating, undefined);
});

test('members: reorder, remove (down to one = a plain widget), at most 6', () => {
  const m = mount([grp('vstack', [w(2), w(10), w(12)])], { catalogue: SAMPLE_CATALOGUE });
  m.root.querySelectorAll('.wl-mem .wl-mdown')[0].click();
  assert.deepStrictEqual(m.value()[0].members.map((e) => e.id), [10, 2, 12]);
  m.root.querySelectorAll('.wl-mem .wl-mup')[2].click();
  assert.deepStrictEqual(m.value()[0].members.map((e) => e.id), [10, 12, 2]);
  for (let i = 0; i < 5; i++) { const b = m.root.querySelector('.wl-madd'); if (b && !b.disabled) { b.click(); } }
  assert.strictEqual(m.value()[0].members.length, 6);
  assert.ok(m.root.querySelector('.wl-madd').disabled);
  assert.ok(/\(6\/6\)/.test(m.root.querySelector('.wl-madd').textContent));
  for (let i = 0; i < 5; i++) { m.root.querySelector('.wl-mdel').click(); }
  assert.strictEqual(m.value()[0].group, undefined);
});

test('a stored { rotating: true } group reads as rotate and is written with its type', () => {
  const m = mount([{ rotating: true, interval: 2, members: [w(2), w(10)] }], { catalogue: SAMPLE_CATALOGUE });
  assert.strictEqual(m.label(0), '🔁 Take turns');
  assert.strictEqual(m.value()[0].group, 'rotate');
  assert.strictEqual(m.value()[0].rotating, undefined);
});

test('the 64-byte cap: adding a member that does not fit says so', () => {
  // 3 groups of 6 members take 3 * 15 = 45 bytes, 9 plain slots 18: 63 used
  const list = [grp('rotate', [w(2), w(10), w(12), w(9), w(20), w(21)]), grp('rotate', [w(2), w(10), w(12), w(9), w(20), w(21)]),
    grp('rotate', [w(2), w(10), w(12), w(9), w(20), w(21)]), w(2), w(2), w(2), w(2), w(2), w(2), w(2), w(2)];
  const m = mount(list, { catalogue: SAMPLE_CATALOGUE, config: { face: true } });
  const api = m.doc.defaultView.__aikaWl.center;
  assert.strictEqual(api.bytes(), 45 + 16);
  assert.strictEqual(api.full(), '');
  api.add();   // 63
  assert.strictEqual(api.add(), -1, 'no room for another slot');
  assert.ok(/64 bytes/.test(api.note()), api.note());
  assert.ok(/full/.test(api.full()));
  api.removeMember(0, 0);
  assert.strictEqual(api.note(), '');
});

// ---------------------------------------------------------------- preview

const NOW = new Date(2026, 6, 4, 14, 5, 9);
const ctx = (extra) => Object.assign({
  now: NOW, opts: { hour12: false, lang: 0, decimalSeparator: '.', altTzOffset: 0, altName: 'ALT' },
  cat: null, defaultFont: 5, measure: (t) => t.length * 8, headerText: (e) => (e.header ? 'Hdr' : '') }, extra || {});
const build = (slots, pos, extra, sim) => fr.frBuildColumn(slots, pos === undefined ? fl.FL_LEFT : pos, ctx(extra), !!sim, 0);

test('preview: a vstack draws every member in its own row, the slot is as high as the rows together', () => {
  const col = build([grp('vstack', [w(2, { header: { parts: ['cat'], font: 0 } }), w(10)])]);
  const parts = col.items.filter((i) => i.part);
  assert.strictEqual(parts.length, 2);
  assert.ok(parts[1].placed.valueY > parts[0].placed.valueY, 'below');
  const frame = col.items.filter((i) => i.hitOnly);
  assert.strictEqual(frame.length, 1);
  const d = [fr.frMeasureRow(w(2, { header: { parts: ['cat'], font: 0 } }), ctx(), -1, true).dims, fr.frMeasureRow(w(10), ctx(), -1, true).dims];
  d.forEach((x) => { x.stack = true; });   // a Stacked member's extent comes from its font
  assert.strictEqual(frame[0].box.h, fl.flGroupHeight(fl.FL_GROUP_VSTACK, d));
  assert.strictEqual(parts[0].headText, 'Hdr');
});

test('preview: an hstack: member 0 icon in front, delimiter between, one shared unit, only member 0 has a header', () => {
  const col = build([grp('hstack', [w(2, { ident: 'unit', header: { parts: ['cat'], font: 0 } }), w(2, { ident: 'unit', header: { parts: ['cat'], font: 0 } })], { delim: 5 })]);
  const vals = col.items.filter((i) => i.part && i.fv.value !== '' && i.group === 'hstack');
  assert.deepStrictEqual(vals.map((i) => i.fv.value), ['80', ':', '80'].map((x) => x === '80' ? vals[0].fv.value : x));
  const delim = col.items.find((i) => i.part && i.fv.value === ':');
  assert.ok(delim, 'the colon delimiter');
  const units = col.items.filter((i) => i.part && i.fv.value === '' && i.fv.unit === '%');
  assert.strictEqual(units.length, 1, 'both are %: one shared unit at the end');
  assert.ok(units[0].placed.iconX > vals[vals.length - 1].placed.valueX);
  assert.strictEqual(col.items.filter((i) => i.headText === 'Hdr').length, 1);
  // the delimiter has its 2 px each side
  const v0 = vals[0].placed;
  assert.strictEqual(delim.placed.valueX, v0.valueX + v0.valueW + fl.FL_DELIM_PAD);
  // icon mode: member 0's icon comes first, the other members have none
  const ic = build([grp('hstack', [w(2), w(2)])]);
  const icons = ic.items.filter((i) => i.part && i.fv.icon);
  assert.strictEqual(icons.length, 1);
  assert.ok(icons[0].placed.iconX < ic.items.find((i) => i.part && i.fv.value !== '').placed.valueX);
});

test('preview: "first" draws member 0; with alarms simulated, the member whose alarm is on', () => {
  const g = grp('first', [w(2), w(38, { alarm: { op: 'eq', value: 0, show: true, highlight: true } })]);
  const off = build([g]);
  assert.strictEqual(off.items[0].group, 'first');
  assert.strictEqual(off.items[0].fv.icon, 'battery');
  const on = build([g], fl.FL_LEFT, null, true);
  assert.strictEqual(on.items[0].fv.icon, 'bt', 'the Bluetooth member');
  assert.strictEqual(on.items[0].highlight, true);
  assert.strictEqual(on.items[0].placed.slotH, off.items[0].placed.slotH, 'the slot keeps the tallest member height');
});

test('preview: an hstack of one source is the one fused row, read from its `more` key', () => {
  const sel = (property) => ({ plugin: 'W', category: 'weather', item: 'location', property, shape: 'n' });
  const dlg = require('../src/pkjs/config_widget_dialog');
  const g = { group: 'hstack', delim: 0, members: [{ id: 'p', sel: sel('low'), ident: 'unit', font: 31 }, { id: 'p', sel: sel('high'), ident: 'unit', font: 31 }] };
  const fused = dlg.fuseHstackRow(g);
  assert.ok(fused && fused.sel.more.length === 1);
  const key = dlg.selKey(dlg.placedSel(fused, 5));
  const cat = { lv: {} };
  cat.lv[key] = { value: '3/9', unit: '°C' };
  const col = build([g], fl.FL_LEFT, { cat, fuse: dlg.fuseHstackRow });
  assert.strictEqual(col.items.length, 1);
  assert.strictEqual(col.items[0].fv.value, '3/9');
  assert.strictEqual(col.items[0].group, '', 'a plain slot on the watch');
});

test('preview: an hstack wider than its column room is reported', () => {
  const wide = grp('hstack', [w(2), w(10), w(12), w(9)], { delim: 2 });
  const col = build([wide], fl.FL_LEFT, { measure: (t) => t.length * 30 });
  assert.strictEqual(col.wide.length, 1);
  assert.ok(col.wide[0].w > col.wide[0].room);
  assert.strictEqual(build([wide], fl.FL_CENTER, { measure: (t) => t.length * 30 }).wide.length, 1, 'still too wide even in the centre');
  assert.strictEqual(build([grp('hstack', [w(2), w(10)])]).wide.length, 0);
});

test('preview: a vstack / hstack member that is a fused hstack counts as one reading; the alarm border follows group members', () => {
  assert.strictEqual(fr.frBorderOn([[grp('rotate', [w(2), w(10, { alarm: { op: 'gt', value: 1, border: true } })])], [], []], true), true);
  assert.strictEqual(fr.frBorderOn([[grp('rotate', [w(2), w(10, { alarm: { op: 'gt', value: 1, border: true } })])], [], []], false), false);
});

test('opening a group from its row shows the stored type as the selected Type chip: every type and the old { rotating: true } marker', () => {
  const cases = [
    [grp('rotate', [w(2), w(10)]), 'Take turns'], [grp('vstack', [w(2), w(10)]), 'Stacked'],
    [grp('hstack', [w(2), w(10)]), 'Side by side'], [grp('first', [w(2), w(10)]), 'Swap on alarm'],
    [{ rotating: true, interval: 3, members: [w(2), w(10)] }, 'Take turns'],
  ];
  cases.forEach(([slot, label]) => {
    const m = mount([slot], { catalogue: SAMPLE_CATALOGUE });
    const d = m.open(0);
    assert.deepStrictEqual(d.on('gtype'), [label], label);
    d.done().click();
    assert.strictEqual(m.value()[0].members.length, 2, 'Done without a change keeps the group');
  });
});
