// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The widget dialog applies each committed change to the page's list (and so to the watch) while it is open: debounced, never while
// a slider is dragged; Done keeps it; Cancel puts the row back and applies that too.
const test = require('node:test');
const assert = require('node:assert');
const lh = require('./widget_list_harness');

const sel = (property, shape, extra) => Object.assign({ plugin: lh.WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property, shape }, extra || {});
const prow = (property, extra) => Object.assign({ id: 'p', sel: sel(property, 'n'), ident: 'unit', font: 31 }, extra || {});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LIVE = 400;   // the dialog's debounce is 300 ms

function open(rows) {
  const m = lh.mount(rows, { catalogue: lh.SAMPLE_CATALOGUE });
  const flushes = { n: 0 };
  m.doc.addEventListener('aikaLiveFlush', () => { flushes.n += 1; });
  return { m, d: m.open(0), flushes };
}

test('a committed change is applied once, debounced, and the page is told to send it now', async () => {
  const { m, d, flushes } = open([prow('temperature')]);
  const before = m.changes.n;
  d.tap('reading', 'High');
  d.tap('reading', 'Low');   // two taps in a row: one apply, with the last
  assert.strictEqual(m.changes.n, before, 'nothing at once');
  await wait(LIVE);
  assert.strictEqual(m.changes.n, before + 1, 'one change for the list');
  assert.strictEqual(flushes.n, 1);
  assert.strictEqual(m.value()[0].sel.property, 'low', 'the draft as Done would apply it');
  assert.ok(m.doc.querySelector('.wd-overlay'), 'the dialog is still open');
  d.done().click();
  assert.strictEqual(m.value()[0].sel.property, 'low', 'Done keeps it');
});

test('a slider is applied on release only, never while it is dragged', async () => {
  const m = lh.mount([{ id: 10, ident: 'icon', font: 31 }], { catalogue: lh.SAMPLE_CATALOGUE });
  const flushes = { n: 0 };
  m.doc.addEventListener('aikaLiveFlush', () => { flushes.n += 1; });
  const d = m.open(0);
  d.tap('shape', 'Bar');
  await wait(LIVE);
  const before = m.changes.n;
  const f0 = flushes.n;
  for (let i = 0; i < 4; i++) { d.slide('glen', 20 + i * 5); await wait(120); }
  await wait(LIVE);
  assert.strictEqual(m.changes.n, before, 'nothing while dragging');
  d.release('glen');
  assert.strictEqual(m.changes.n, before, 'debounced');
  await wait(LIVE);
  assert.strictEqual(m.changes.n, before + 1, 'applied after the release');
  assert.strictEqual(flushes.n, f0 + 1);
  assert.strictEqual(m.value()[0].gfx.len, 35);
  d.cancel();
});

test('Cancel puts the row back and tells the page to send that', async () => {
  const { m, d, flushes } = open([prow('temperature')]);
  const original = JSON.stringify(m.value());
  d.tap('reading', 'High');
  await wait(LIVE);
  assert.notStrictEqual(JSON.stringify(m.value()), original);
  const before = m.changes.n;
  d.cancel();
  assert.strictEqual(JSON.stringify(m.value()), original, 'the row as it was when the dialog opened');
  assert.strictEqual(m.changes.n, before + 1);
  assert.strictEqual(flushes.n, 2, 'the change and its restore');
});

test('Cancel before the debounce ran changes and sends nothing', async () => {
  const { m, d, flushes } = open([prow('temperature')]);
  const before = m.changes.n;
  d.tap('reading', 'High');
  d.cancel();
  await wait(LIVE);
  assert.strictEqual(m.changes.n, before);
  assert.strictEqual(flushes.n, 0);
});

test('Done before the debounce ran applies the row once (no second live apply)', async () => {
  const { m, d, flushes } = open([prow('temperature')]);
  d.tap('reading', 'High');
  const before = m.changes.n;
  d.done().click();
  await wait(LIVE);
  assert.strictEqual(m.changes.n, before + 1);
  assert.strictEqual(flushes.n, 0);
  assert.strictEqual(m.value()[0].sel.property, 'high');
});

test('an incomplete draft is not applied; a change back to what the list holds is not applied twice', async () => {
  const { m, d, flushes } = open([prow('temperature')]);
  const before = m.changes.n;
  d.tap('reading', 'High');
  d.tap('reading', 'Temperature');   // back to the start within the debounce
  await wait(LIVE);
  assert.strictEqual(m.changes.n, before, 'the row is as it opened: nothing to send');
  assert.strictEqual(flushes.n, 0);
  m.doc.querySelector('.wd-overlay').remove();
});
