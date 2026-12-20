// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Instance "By position": a plugin row with an instanceIdx and no instanceId reads the Nth instance the plugin lists NOW (the 3 next calendar
// events of a Stacked group), where a row with an instanceId stays on that instance (and falls back to its old position when it is gone).
const { test } = require('node:test');
const assert = require('node:assert');
const { mount } = require('./widget_list_harness');
const dlg = require('../src/pkjs/config_widget_dialog');
const parse = require('../src/pkjs/plugins_parse');
const { toStoredSelection } = require('../src/pkjs/plugin_slots_alloc');

const CAL = 'cal-uuid';
const CATALOGUE = { v: 2, c: [{ c: 'calendar', p: [{ u: CAL, n: 'Calendar', i: [{ i: 'event', m: 1, s: [['name', 'x'], ['starts_at', 't']],
  n: [{ i: 'ev-a', n: 'Standup' }, { i: 'ev-b', n: 'Lunch' }, { i: 'ev-c', n: 'Review' }] }] }] }] };
const base = { plugin: CAL, category: 'calendar', item: 'event', property: 'name', shape: 'x' };
const row = (extra) => ({ id: 'p', sel: Object.assign({}, base, extra), ident: 'none', font: 31 });
const env = (ids) => ({ instances: ids.map((id) => ({ instanceId: id, properties: { name: { shortText: { text: 'T-' + id } } } })) });

test('pickInstance: an instance id stays on its instance (the old position is only the fallback), a position alone follows the list', () => {
  const now = env(['ev-b', 'ev-c', 'ev-d']);   // ev-a has passed
  assert.strictEqual(parse.pickInstance(now, 'ev-b', 1).instanceId, 'ev-b', 'pinned: stays on ev-b although it is the 1st now');
  assert.strictEqual(parse.pickInstance(now, 'ev-a', 0).instanceId, 'ev-b', 'pinned and gone: the old position');
  assert.strictEqual(parse.pickInstance(now, undefined, 0).instanceId, 'ev-b', 'by position 1st');
  assert.strictEqual(parse.pickInstance(now, undefined, 2).instanceId, 'ev-d', 'by position 3rd');
  assert.strictEqual(parse.pickInstance(now, undefined, 3), null, 'fewer than 4 listed: none');
  assert.strictEqual(parse.pickInstance(now, undefined, undefined).instanceId, 'ev-b', 'neither: the first');
});

test('pinned members drift (two of three show the same event), position members always show the next three', () => {
  const sels = [0, 1, 2].map((i) => parse.normalizeSelection(Object.assign({}, base, { instanceId: ['ev-a', 'ev-b', 'ev-c'][i], instanceIdx: i })));
  const pos = [0, 1, 2].map((i) => parse.normalizeSelection(Object.assign({}, base, { instanceIdx: i })));
  const now = env(['ev-b', 'ev-c', 'ev-d']);
  const shown = (s) => parse.pickInstance(now, s.instanceId, s.instanceIdx).instanceId;
  assert.deepStrictEqual(sels.map(shown), ['ev-b', 'ev-b', 'ev-c'], 'pinned: a duplicate and no new event');
  assert.deepStrictEqual(pos.map(shown), ['ev-b', 'ev-c', 'ev-d'], 'by position: the next three');
});

test('a selection by position is kept clean, stored and keyed apart per position', () => {
  const a = dlg.cleanSel(Object.assign({}, base, { instanceIdx: 1 }));
  assert.strictEqual(a.instanceId, undefined);
  assert.strictEqual(a.instanceIdx, 1);
  assert.notStrictEqual(dlg.selKey(a), dlg.selKey(dlg.cleanSel(Object.assign({}, base, { instanceIdx: 2 }))));
  assert.notStrictEqual(dlg.selKey(a), dlg.selKey(dlg.cleanSel(base)));
  assert.strictEqual(toStoredSelection(a).instanceIdx, 1);
  assert.strictEqual(toStoredSelection(a).instanceId, undefined);
  assert.strictEqual(parse.normalizeSelection(Object.assign({}, base, { instanceIdx: 2 })).instanceIdx, 2);
  assert.match(dlg.selLabel(a, CATALOGUE), /2nd next/);
});

test('the dialog: Instance by Name / Position; Position offers 1st, 2nd ... and stores only the position', () => {
  const m = mount([row({ instanceId: 'ev-b', instanceIdx: 1 })], { catalogue: CATALOGUE });
  const d = m.open(0);
  assert.deepStrictEqual(d.chips('wmode'), ['Name', 'Position']);
  assert.deepStrictEqual(d.chips('which'), ['Standup', 'Lunch', 'Review']);
  d.tap('wmode', 'Position');
  assert.deepStrictEqual(d.on('which'), ['2nd Lunch'], 'where it was');
  assert.deepStrictEqual(d.chips('which'), ['1st Standup', '2nd Lunch', '3rd Review', '4th', '5th'], 'the name of the instance at each position now; a free position just its ordinal');
  d.tap('which', '3rd Review');
  d.done().click();
  const s = m.value()[0].sel;
  assert.strictEqual(s.instanceId, undefined);
  assert.strictEqual(s.instanceIdx, 2);
  const d2 = m.open(0);
  d2.tap('wmode', 'Name');
  d2.done().click();
  assert.strictEqual(m.value()[0].sel.instanceId, 'ev-c');
});

test('Group with... Stacked on a multi-instance reading: member 2 is the NEXT position, + Add member the following one', () => {
  const m = mount([row({ instanceId: 'ev-a', instanceIdx: 0 })], { catalogue: CATALOGUE });
  const d = m.open(0);
  d.overlay.querySelectorAll('.wd-drow[data-row="gwith"] .wd-chip').forEach((c) => { if (c.textContent === 'Stacked') { c.click(); } });
  const g = m.value()[0];
  assert.strictEqual(g.group, 'vstack');
  assert.deepStrictEqual(g.members.map((x) => [x.sel.instanceId, x.sel.instanceIdx]), [[undefined, 0], [undefined, 1]]);
  m.doc.querySelector('.wl-madd').click();
  assert.deepStrictEqual(m.value()[0].members.map((x) => x.sel.instanceIdx), [0, 1, 2]);
  // Take turns keeps its copies as they are (the same reading)
  const t = mount([row({ instanceId: 'ev-a', instanceIdx: 0 })], { catalogue: CATALOGUE });
  const td = t.open(0);
  td.overlay.querySelectorAll('.wd-drow[data-row="gwith"] .wd-chip').forEach((c) => { if (c.textContent === 'Take turns') { c.click(); } });
  assert.strictEqual(t.value()[0].members[1].sel.instanceId, 'ev-a');
});

test('position chips: long names are cut to 14 characters with an ellipsis; the live listing order moves the names', () => {
  const it = { n: [{ i: 'a', n: 'Team meeting with the board' }, { i: 'b', n: 'Jyväskylä' }, { i: 'c', n: '12345678901234' }] };
  assert.strictEqual(dlg.positionLabel(it, 0), '1st Team meeting…');
  assert.strictEqual(dlg.positionLabel(it, 1), '2nd Jyväskylä');
  assert.strictEqual(dlg.positionLabel(it, 2), '3rd 12345678901234', 'exactly 14: not cut');
  assert.strictEqual(dlg.positionLabel(it, 3), '4th');
  assert.strictEqual(dlg.positionLabel(null, 0), '1st');
  // the live readings arrive in another order (b is first now): the labels follow it, and a position past the live list is a bare ordinal
  assert.strictEqual(dlg.positionLabel(it, 0, ['b', 'c']), '1st Jyväskylä');
  assert.strictEqual(dlg.positionLabel(it, 1, ['b', 'c']), '2nd 12345678901234');
  assert.strictEqual(dlg.positionLabel(it, 2, ['b', 'c']), '3rd');
  const r = dlg.pluginDetailRows(row({ instanceIdx: 0 }), CATALOGUE, undefined, false, ['ev-c', 'ev-a']).filter((x) => x.key === 'which')[0];
  assert.deepStrictEqual(r.chips.map((c) => c.label), ['1st Review', '2nd Standup', '3rd', '4th', '5th']);
});

test('position chips: the open dialog keeps its state when live readings arrive, and the labels follow them', async () => {
  const m = mount([row({ instanceIdx: 1 })], { catalogue: CATALOGUE });
  m.dom.window.Pebble = { sendMessage: () => Promise.resolve({ ok: true, readings: { 'ev-b': { name: 'Lunch' }, 'ev-a': { name: 'Standup' } } }) };
  const d = m.open(0);
  assert.deepStrictEqual(d.chips('which').slice(0, 3), ['1st Standup', '2nd Lunch', '3rd Review']);
  d.tap('which', '3rd Review');
  await new Promise((r) => setTimeout(r, 20));
  assert.deepStrictEqual(d.on('which').length, 1, 'the chosen position is still chosen');
  d.done().click();
  assert.strictEqual(m.value()[0].sel.instanceIdx, 2);
});
