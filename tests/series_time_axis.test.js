// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// A series without a time axis (sm [0, count]) in the widget dialog: not offered, a saved row kept with a note, a live answer applied
// without losing focus or drafts.
const { test } = require('node:test');
const assert = require('node:assert');
const { mount, SAMPLE_CATALOGUE, WEATHER } = require('./widget_list_harness');
const dlg = require('../src/pkjs/config_widget_dialog');

const SERIES = 'hourly_temperature';
const sel = (extra) => Object.assign({ plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: SERIES }, extra);
const STAT = sel({ shape: 's', stat: { fn: 'hi', hours: 12 } });
const GRAPH = sel({ shape: 'g', graph: { hours: 6, min: 1 } });
const catalogue = (sm) => {
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOGUE));
  if (sm) { cat.c[0].p[0].i[0].sm = { [SERIES]: sm }; }
  return cat;
};
const rows = (row, cat) => dlg.detailRows(row, cat, 5, undefined, [], null, { placement: false, header: false, bar: true });
const keys = (row, cat) => rows(row, cat).map((r) => r.key);
const readings = (row, cat) => rows(row, cat).find((r) => r.key === 'reading').options.map((o) => o.value);
const NOTE = 'This series has no time axis, so it can\u2019t be shown.';
const number = { id: 'p', sel: sel({ property: 'temperature', shape: 'n' }), ident: 'unit', font: 31 };

test('a property known to have no time axis is not offered as a series; unknown or timed it is', () => {
  const value = SERIES + '|s';
  assert.ok(readings(number, catalogue()).includes(value), 'unknown');
  assert.ok(readings(number, catalogue([3600, 48])).includes(value));
  const got = readings(number, catalogue([0, 48]));
  assert.ok(!got.includes(value) && got.includes('temperature|n'), 'the other readings stay');
});

test('a picked item starts on its next usable reading; with nothing else it keeps the entry and shows the note', () => {
  const entry = (s, sm) => ({ kind: 'plugin', key: 'k', plugin: 'u', category: 'weather', item: 'i', it: { i: 'i', s: s, sm: sm } });
  const two = [['a', 's'], ['b', 's']];
  assert.strictEqual(dlg.rowForEntry(entry(two, { a: [0, 3] }), { font: 31 }, { c: [] }).sel.property, 'b');
  const only = entry([['a', 's']], { a: [0, 3] });
  const row = dlg.rowForEntry(only, { font: 31 }, { c: [] });
  assert.deepStrictEqual([row.sel.property, row.sel.shape], ['a', 's']);
  const cat = { c: [{ c: 'weather', p: [{ u: 'u', n: 'P', i: [only.it] }] }] };
  assert.ok(dlg.buildEntries([], cat, true).some((e) => e.kind === 'plugin'), 'still listed');
  assert.ok(keys(row, cat).includes('notime'));
});

test('a saved statistic or graph on such a series: the note under Reading, the rows without effect hidden, the settings untouched', () => {
  [[STAT, { kind: 'bar' }], [GRAPH, { kind: 'graph', w: 40 }]].forEach(([s, gfx]) => {
    const row = { id: 'p', sel: s, ident: 'none', font: 31, gfx: gfx };
    const k = keys(row, catalogue([0, 48]));
    assert.strictEqual(k[k.indexOf('reading') + 1], 'notime');
    ['shape', 'fn', 'window', 'start', 'wspan', 'gtsides', 'gtickt', 'gpmax', 'gpmin', 'gvsides', 'gtickv', 'gpwidth', 'grange', 'gorient', 'glen', 'dp'].forEach((x) => assert.ok(!k.includes(x), x));
    assert.ok(readings(row, catalogue([0, 48])).includes(SERIES + '|s'), 'its own reading is still shown');
    assert.ok(!keys(row, catalogue([3600, 48])).includes('notime'));
    const m = mount([row], { catalogue: catalogue([0, 48]) });
    const d = m.open(0);
    assert.strictEqual(d.overlay.querySelector('.wd-drow[data-row="notime"]').textContent, NOTE);
    d.done().click();
    assert.deepStrictEqual([m.value()[0].sel.graph || m.value()[0].sel.stat, m.value()[0].gfx], [s.graph || s.stat, gfx]);
  });
});

test('the note goes away when another reading is picked, and it is not in the list row', () => {
  const m = mount([{ id: 'p', sel: STAT, ident: 'none', font: 31 }], { catalogue: catalogue([0, 48]) });
  assert.ok(m.root.textContent.indexOf('time axis') === -1);
  const d = m.open(0);
  d.overlay.querySelector('.wd-drow[data-row="reading"] .wd-dd').click();
  d.overlay.querySelector('.wd-drow[data-row="reading"] .wd-opt[data-val="temperature|n"]').click();
  assert.strictEqual(d.overlay.querySelector('.wd-drow[data-row="notime"]'), null);
});

test('a live answer while the dialog is open: the options follow, the typed field keeps focus and text, drafts stay', async () => {
  let answer;
  const m = mount([{ id: 'p', sel: GRAPH, ident: 'none', font: 31, gfx: { kind: 'graph' } }], { catalogue: catalogue() });
  m.dom.window.Pebble = { sendMessage: () => new Promise((res) => { answer = res; }) };
  const d = m.open(0);
  const field = () => d.overlay.querySelector('.wd-drow[data-row="gpmax"] .wd-gfx-val[data-field="maxHi"]');
  field().focus();
  field().value = '2.';
  field().dispatchEvent(new m.dom.window.Event('input', { bubbles: true }));
  answer({ ok: true, readings: { 'u-jkl': { temperature: '3 \u00b0C' } }, series: { [SERIES]: [3600, 48, 0] } });
  await new Promise((res) => setTimeout(res, 0));
  assert.strictEqual(m.doc.activeElement, field());
  assert.strictEqual(field().value, '2.');
  d.done().click();
  assert.strictEqual(m.value()[0].sel.graph.min, 1, 'the drafts stay');
});

test('a live answer that says "no time axis" removes the graph rows of the open dialog', async () => {
  let answer;
  const m = mount([{ id: 'p', sel: GRAPH, ident: 'none', font: 31, gfx: { kind: 'graph' } }], { catalogue: catalogue() });
  m.dom.window.Pebble = { sendMessage: () => new Promise((res) => { answer = res; }) };
  const d = m.open(0);
  assert.ok(d.rowKeys().includes('gtickt'));
  answer({ ok: true, readings: {}, series: { [SERIES]: [0, 48, 0] } });
  await new Promise((res) => setTimeout(res, 0));
  assert.ok(d.rowKeys().includes('notime') && !d.rowKeys().includes('gtickt') && !d.rowKeys().includes('window'));
});
