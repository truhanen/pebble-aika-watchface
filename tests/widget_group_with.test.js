// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// "Group with…" in a widget's settings (the widget becomes member 1 of a group in its slot and a second member is added), the
// group editor's roles and warning in a Swap on alarm group, "+ Add member (n/6)", Ungroup, and the type switch that keeps hidden headers.
const { test } = require('node:test');
const assert = require('node:assert');
const { mount, SAMPLE_CATALOGUE } = require('./widget_list_harness');
const dlg = require('../src/pkjs/config_widget_dialog');

const WEATHER = '00000000-0000-0000-0001-000000000002';
const w = (id, extra) => Object.assign({ id, ident: 'icon', font: 31 }, extra || {});
const TEMP = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' };
const plug = (sel, extra) => Object.assign({ id: 'p', sel, ident: 'unit', font: 31 }, extra || {});
const grp = (group, members, extra) => Object.assign({ group, interval: 3, members }, extra || {});
const AL = { op: 'lt', value: 20, highlight: true };
const HDR = { parts: ['cat'], font: 0 };
const fire = (m, sel, v) => { const s = m.root.querySelector(sel); s.value = v; s.dispatchEvent(new m.dom.window.Event('change', { bubbles: true })); };
const props = (e) => e.sel.property;

const TYPE_NAME = { rotate: 'Take turns', vstack: 'Stacked', hstack: 'Side by side', first: 'Swap on alarm' };
// the group's type is changed from its summary button: open the dialog, tap the Type chip
const setGroupTypeVia = (m, type) => { const d = m.open(0); d.tap('gtype', TYPE_NAME[type]); d.done().click(); };

test('Group with…: offered on a top-level widget only, with the four friendly types', () => {
  const m = mount([w(2), grp('rotate', [w(2), w(10)]), w(0)], { catalogue: SAMPLE_CATALOGUE });
  const d = m.open(0);
  assert.deepStrictEqual(d.chips('gwith'), ['Take turns', 'Stacked', 'Side by side', 'Swap on alarm']);
  assert.deepStrictEqual(d.groups().slice(-1), ['Group']);
  d.cancel();
  const mem = m.openMember(1, 1);
  assert.strictEqual(mem.overlay.querySelector('.wd-drow[data-row="gwith"]'), null, 'not on a group member');
  mem.cancel();
  const e = m.open(2);   // an Empty row opens on the picker; after a pick it is a widget
  assert.strictEqual(e.overlay.querySelector('.wd-drow[data-row="gwith"]'), null, 'not on Empty');
  e.cancel();
});

test('Group with…: Swap on alarm is not offered for a widget without an alarm', () => {
  const m = mount([w(35)], { catalogue: SAMPLE_CATALOGUE });   // time: no alarm
  const d = m.open(0);
  assert.deepStrictEqual(d.chips('gwith'), ['Take turns', 'Stacked', 'Side by side']);
});

test('Group with… Take turns / Stacked: member 1 keeps its settings, member 2 is a copy without alarm and header', () => {
  ['rotate', 'vstack'].forEach((t, k) => {
    const label = ['Take turns', 'Stacked'][k];
    const m = mount([w(2, { font: 7, alarm: AL, header: HDR }), w(10)], { catalogue: SAMPLE_CATALOGUE });
    const d = m.open(0);
    d.tap('gwith', label);
    assert.strictEqual(m.doc.querySelector('.wd-overlay'), null, 'the dialog closes');
    const v = m.value();
    assert.strictEqual(v[0].group, t);
    assert.strictEqual(v[0].members.length, 2);
    assert.strictEqual(v[0].members[0].font, 7);
    assert.deepStrictEqual(v[0].members[0].alarm, AL);
    assert.deepStrictEqual(v[0].members[0].header, HDR);
    assert.strictEqual(v[0].members[1].id, 2);
    assert.strictEqual(v[0].members[1].font, 7);
    assert.strictEqual(v[0].members[1].alarm, undefined);
    assert.strictEqual(v[0].members[1].header, undefined);
    assert.strictEqual(v[1].id, 10, 'the other slots stay');
    assert.ok(m.root.querySelector('.wl-group'), 'the group row is drawn at once');
  });
});

test('Group with… applies the dialog\'s unsaved changes to member 1', () => {
  const m = mount([w(2)], { catalogue: SAMPLE_CATALOGUE });
  const d = m.open(0);
  d.tap('ident', 'Unit');
  d.tap('gwith', 'Stacked');
  assert.strictEqual(m.value()[0].members[0].ident, 'unit');
});

test('Group with… Side by side: a plugin reading gets the next reading of the item; the same source, instance and shape', () => {
  const m = mount([plug(TEMP)], { catalogue: SAMPLE_CATALOGUE });
  m.open(0).tap('gwith', 'Side by side');
  const v = m.value()[0];
  assert.strictEqual(v.group, 'hstack');
  assert.strictEqual(props(v.members[0]), 'temperature');
  assert.strictEqual(props(v.members[1]), 'high');
  assert.strictEqual(v.members[1].sel.instanceId, 'u-jkl');
  assert.strictEqual(v.members[1].sel.plugin, WEATHER);
  assert.strictEqual(v.members[1].sel.shape, 'n');
});

test('Side by side: the next reading skips the ones the group already shows, wraps round, and falls back to the same reading', () => {
  const cat = SAMPLE_CATALOGUE;
  const low = plug(Object.assign({}, TEMP, { property: 'low' }));
  const t = plug(TEMP);
  const h = plug(Object.assign({}, TEMP, { property: 'high' }));
  assert.strictEqual(props(dlg.nextUnusedReading(low, [], cat)), 'uv_index', 'after low: the next numeric reading');
  assert.strictEqual(props(dlg.nextUnusedReading(low, [], cat)), 'uv_index');
  assert.strictEqual(props(dlg.nextUnusedReading(plug(Object.assign({}, TEMP, { property: 'uv_index' })), [], cat)), 'temperature', 'wraps round');
  assert.strictEqual(props(dlg.nextUnusedReading(t, [h], cat)), 'low', 'high is taken');
  const all = [h, low, plug(Object.assign({}, TEMP, { property: 'uv_index' }))];
  assert.strictEqual(props(dlg.nextUnusedReading(t, all, cat)), 'temperature', 'none left: the same reading');
  // an item with a single reading
  const one = plug({ plugin: 'phone-uuid', category: 'phone', item: 'phone_state', property: 'battery_level', shape: 'n' });
  assert.strictEqual(props(dlg.nextUnusedReading(one, [], cat)), 'battery_level');
  // another instance's reading does not count as taken
  const other = plug(Object.assign({}, TEMP, { property: 'high', instanceId: 'u-hki' }));
  assert.strictEqual(props(dlg.nextUnusedReading(t, [other], cat)), 'high');
});

test('Group with… Side by side: a native widget gets a copy', () => {
  const m = mount([w(10, { font: 5 })], { catalogue: SAMPLE_CATALOGUE });
  m.open(0).tap('gwith', 'Side by side');
  const v = m.value()[0];
  assert.strictEqual(v.group, 'hstack');
  assert.deepStrictEqual(v.members.map((e) => e.id), [10, 10]);
  assert.strictEqual(v.members[1].font, 5);
});

test('Group with… Swap on alarm: member 2 is a copy and its dialog opens straight away', () => {
  const m = mount([w(2, { alarm: AL })], { catalogue: SAMPLE_CATALOGUE });
  m.open(0).tap('gwith', 'Swap on alarm');
  const v = m.value()[0];
  assert.strictEqual(v.group, 'first');
  assert.strictEqual(v.members[0].alarm.op, 'lt');
  assert.strictEqual(v.members[1].alarm, undefined);
  const d = m.doc.querySelector('.wd-overlay');
  assert.ok(d, 'member 2\'s dialog is open');
  assert.strictEqual(d.querySelector('.wd-title').textContent, 'Swap on alarm · member 2');
  assert.ok(d.querySelector('.wd-drow[data-row="aop"]'), 'it has the alarm rows to fill in');
});

test('Group with… refuses at the 64-byte cap, with a note in the footer, and changes nothing', () => {
  const list = [grp('rotate', [w(2), w(10), w(12), w(9), w(20), w(21)]), grp('rotate', [w(2), w(10), w(12), w(9), w(20), w(21)]),
    grp('rotate', [w(2), w(10), w(12), w(9), w(20), w(21)]), w(2), w(2), w(2), w(2), w(2), w(2), w(2), w(2), w(2)];   // 45 + 18 = 63
  const m = mount(list, { catalogue: SAMPLE_CATALOGUE });
  const before = JSON.stringify(m.value());
  const d = m.open(3);
  d.tap('gwith', 'Stacked');
  assert.ok(m.doc.querySelector('.wd-overlay'), 'the dialog stays');
  assert.ok(/This list is full/.test(d.note()), d.note());
  d.cancel();
  assert.strictEqual(JSON.stringify(m.value()), before);
});

test('the plugin limit: a Side by side partner reading that would be the 33rd is refused', () => {
  const sels = [];
  for (let i = 0; i < 31; i++) { sels.push({ plugin: 'x', category: 'c' + i, item: 'i', property: 'p', shape: 'n' }); }
  const other = { $element: [], get: () => sels.map((s) => plug(s)) };
  const m = mount([plug(TEMP)], { catalogue: SAMPLE_CATALOGUE, items: [other] });   // 1 + 31 = 32 readings in use
  const d = m.open(0);
  d.tap('gwith', 'Side by side');   // high: a 33rd
  assert.ok(m.doc.querySelector('.wd-overlay'));
  assert.ok(/At most 32/.test(d.note()), d.note());
  d.tap('gwith', 'Stacked');        // the NEXT position of the instances: another reading, also the 33rd
  assert.ok(/At most 32/.test(d.note()), d.note());
  d.tap('gwith', 'Take turns');     // a copy of the same reading: fine
  assert.strictEqual(m.value()[0].group, 'rotate');
});

test('Swap on alarm rows: "Normally shown", "On alarm ⚠ …", and a warning for a member without an alarm that opens its dialog', () => {
  const m = mount([grp('first', [w(2), w(38, { alarm: { op: 'eq', value: 0, show: true } }), w(10)])], { catalogue: SAMPLE_CATALOGUE });
  const roles = Array.from(m.root.querySelectorAll('.wl-mem .wl-mrole')).map((e) => e.textContent);
  assert.deepStrictEqual(roles, ['Normally shown', 'On alarm ⚠=Off', '⚠ No alarm — never shown']);
  const warn = m.root.querySelectorAll('.wl-mwarn');
  assert.strictEqual(warn.length, 1);
  warn[0].click();
  const d = m.doc.querySelector('.wd-overlay');
  assert.ok(d, 'tapping the warning opens the member dialog');
  assert.strictEqual(d.querySelector('.wd-title').textContent, 'Swap on alarm · member 3');
});

test('other group types show no roles or warnings', () => {
  const m = mount([grp('rotate', [w(2), w(10)]), grp('vstack', [w(2), w(10)])], { catalogue: SAMPLE_CATALOGUE });
  assert.strictEqual(m.root.querySelectorAll('.wl-mrole').length, 0);
});

test('group editor: no Type select or explanation inline (the dialog has them), Separator with a live sample', () => {
  const m = mount([grp('hstack', [w(2), w(10)], { delim: 5 })], { catalogue: SAMPLE_CATALOGUE });
  assert.strictEqual(m.root.querySelector('.wl-gtype'), null);
  assert.strictEqual(m.root.querySelector('.wl-gexpl'), null);
  assert.deepStrictEqual(Array.from(m.root.querySelectorAll('.wl-intlbl')).map((e) => e.textContent), ['Separator']);
  const dg = m.open(0);
  assert.deepStrictEqual(dg.chips('gtype'), ['Take turns', 'Stacked', 'Side by side', 'Swap on alarm']);
  dg.done().click();
  assert.strictEqual(m.root.querySelector('.wl-dsample').textContent, '3:8');
  fire(m, '.wl-delim', '3');
  assert.strictEqual(m.root.querySelector('.wl-dsample').textContent, '3|8');
  fire(m, '.wl-delim', '1');
  assert.strictEqual(m.root.querySelector('.wl-dsample').textContent, '3 8');
  setGroupTypeVia(m, 'rotate');
  assert.strictEqual(m.root.querySelector('.wl-dsample'), null);
});

test('+ Add member (n/6) copies the previous member; Side by side takes the next unused reading; disabled at 6', () => {
  const m = mount([grp('hstack', [plug(TEMP), plug(Object.assign({}, TEMP, { property: 'high' }))])], { catalogue: SAMPLE_CATALOGUE });
  const b = () => m.root.querySelector('.wl-madd');
  assert.strictEqual(b().textContent, '+ Add member (2/6)');
  b().click();
  assert.deepStrictEqual(m.value()[0].members.map(props), ['temperature', 'high', 'low']);
  assert.strictEqual(b().textContent, '+ Add member (3/6)');
  const v = mount([grp('vstack', [w(10, { font: 5, header: HDR, alarm: AL }), w(12)])], { catalogue: SAMPLE_CATALOGUE });
  v.root.querySelector('.wl-madd').click();
  const mm = v.value()[0].members;
  assert.deepStrictEqual(mm.map((e) => e.id), [10, 12, 12], 'a copy of the previous member');
  assert.strictEqual(mm[2].alarm, undefined);
  while (!b().disabled && m.value()[0].members.length < 6) { b().click(); }
  assert.strictEqual(m.value()[0].members.length, 6);
  assert.ok(b().disabled);
});

test('Ungroup keeps member 1 as a plain widget in the slot', () => {
  const m = mount([w(12), grp('first', [w(2, { alarm: AL, header: HDR, font: 7 }), w(10), w(9)]), w(20)], { catalogue: SAMPLE_CATALOGUE });
  m.root.querySelector('.wl-ungroup').click();
  const v = m.value();
  assert.strictEqual(v.length, 3);
  assert.strictEqual(v[1].group, undefined);
  assert.strictEqual(v[1].id, 2);
  assert.strictEqual(v[1].font, 7);
  assert.deepStrictEqual(v[1].alarm, AL);
  assert.deepStrictEqual(v.map((e) => e.id), [12, 2, 20]);
  assert.strictEqual(m.root.querySelector('.wl-group'), null);
});

test('switching to Side by side hides the later members\' headers but keeps them: switching back restores them', () => {
  const m = mount([grp('vstack', [w(2, { header: HDR }), w(10, { header: { parts: ['name'], font: 1 } })])], { catalogue: SAMPLE_CATALOGUE });
  setGroupTypeVia(m, 'hstack');
  assert.deepStrictEqual(m.value()[0].members[1].header, { parts: ['name'], font: 1 }, 'the stored value keeps it (the phone leaves it out of the payload)');
  const d = m.openMember(0, 1);
  assert.ok(d.rowKeys().indexOf('header') === -1, 'no Header row on member 2 of a side by side group');
  d.done().click();
  setGroupTypeVia(m, 'vstack');
  assert.deepStrictEqual(m.value()[0].members[1].header, { parts: ['name'], font: 1 }, 'back again: the header is there');
});

test('payload: an existing group of every type still encodes the same bytes', () => {
  const { widgetListToPayload } = require('../src/pkjs/widget_list_payload');
  const list = [grp('rotate', [w(2), w(10)]), grp('vstack', [w(2), w(10)]), grp('hstack', [w(2), w(10)], { delim: 2 }), grp('first', [w(2), w(38, { alarm: { op: 'eq', value: 0, show: true } })])];
  const m = mount(list, { catalogue: SAMPLE_CATALOGUE });
  assert.deepStrictEqual(widgetListToPayload(m.value()), widgetListToPayload(list));
});
