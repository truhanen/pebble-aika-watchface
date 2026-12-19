// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The undo snackbar ("Widget removed · Undo"): one for the page, shown after a removal / ungroup / group collapse, replaced by the next
// action, gone after a few seconds or when the list is edited otherwise; Undo restores the lists (one change each) and the face's selection.
const test = require('node:test');
const assert = require('node:assert');
const lh = require('./widget_list_harness');
const fh = require('./face_harness');

const nat = (id, ident, extra) => Object.assign({ id, ident: ident || 'icon', font: 31 }, extra || {});
const fire = (m, el) => el.dispatchEvent(new m.win.MouseEvent('click', { bubbles: true }));
const snack = (doc) => doc.querySelector('.aika-snack');
const undo = (doc) => snack(doc).querySelector('.aika-snack-undo').click();

test('list mode: ✕ removes the row and offers Undo; Undo brings it back (one change)', () => {
  const m = lh.mount([nat(10), nat(2), nat(12)]);
  assert.strictEqual(snack(m.doc), null);
  m.root.querySelectorAll('.wl-del')[1].click();
  assert.deepStrictEqual(m.value().map((e) => e.id), [10, 12]);
  assert.ok(snack(m.doc));
  assert.ok(/Widget removed/.test(snack(m.doc).textContent));
  const n = m.changes.n;
  undo(m.doc);
  assert.deepStrictEqual(m.value().map((e) => e.id), [10, 2, 12]);
  assert.strictEqual(m.changes.n, n + 1);
  assert.strictEqual(snack(m.doc), null);
});

test('one snackbar at a time: the next action replaces it', () => {
  const m = lh.mount([nat(10), nat(2), nat(12)]);
  m.root.querySelectorAll('.wl-del')[0].click();
  m.root.querySelectorAll('.wl-del')[0].click();
  assert.strictEqual(m.doc.querySelectorAll('.aika-snack').length, 1);
  undo(m.doc);   // only the last removal comes back
  assert.deepStrictEqual(m.value().map((e) => e.id), [2, 12]);
});

test('the snackbar goes after about 6 s, and when the list is edited some other way', () => {
  const m = lh.mount([nat(10), nat(2), nat(12)]);
  const win = m.dom.window;
  let timer = null;
  win.setTimeout = (fn, ms) => { timer = { fn, ms }; return 1; };
  m.root.querySelectorAll('.wl-del')[0].click();
  assert.strictEqual(timer.ms, 6000);
  timer.fn();
  assert.strictEqual(snack(m.doc), null);
  m.root.querySelectorAll('.wl-del')[0].click();
  assert.ok(snack(m.doc));
  m.root.querySelector('.wl-add').click();   // another edit: a stale undo would overwrite it
  m.doc.querySelector('.wd-overlay') && m.doc.querySelector('.wd-cancel').click();
  assert.strictEqual(snack(m.doc), null);
});

test('removing a group member, and the last-but-one (the group collapses), can be undone', () => {
  const g = { group: 'rotate', interval: 3, members: [nat(2), nat(10), nat(12)] };
  const m = lh.mount([g]);
  m.root.querySelectorAll('.wl-mdel')[0].click();
  assert.strictEqual(m.value()[0].members.length, 2);
  assert.ok(/Member removed/.test(snack(m.doc).textContent));
  m.root.querySelectorAll('.wl-mdel')[0].click();
  assert.strictEqual(m.value()[0].group, undefined, 'a plain widget now');
  assert.ok(/plain widget/.test(snack(m.doc).textContent));
  undo(m.doc);
  assert.strictEqual(m.value()[0].members.length, 2);
  assert.deepStrictEqual(m.value()[0].members.map((e) => e.id), [10, 12]);
});

test('Ungroup can be undone', () => {
  const g = { group: 'vstack', interval: 3, members: [nat(2), nat(10), nat(12)] };
  const m = lh.mount([g, nat(2)]);
  m.root.querySelector('.wl-ungroup').click();
  assert.deepStrictEqual(m.value().map((e) => e.id), [2, 2]);
  assert.ok(/Ungrouped/.test(snack(m.doc).textContent));
  undo(m.doc);
  assert.strictEqual(m.value()[0].group, 'vstack');
  assert.strictEqual(m.value()[0].members.length, 3);
});

test('face: ✕ offers Undo; Undo restores the row and the selection', () => {
  const m = fh.mount({ lists: { left: [nat(10), nat(2), nat(12)], right: [], center: [] } });
  try {
    fire(m, m.hit('left', 1));
    fire(m, m.btn('del'));
    assert.deepStrictEqual(m.value('left').map((e) => e.id), [10, 12]);
    assert.strictEqual(m.title(), 'LEFT · 2 / 2');   // the neighbour is selected now
    const n = m.changes('left');
    undo(m.doc);
    assert.deepStrictEqual(m.value('left').map((e) => e.id), [10, 2, 12]);
    assert.strictEqual(m.changes('left'), n + 1);
    assert.strictEqual(m.title(), 'LEFT · 2 / 3', 'the removed row is selected again');
    assert.strictEqual(snack(m.doc), null);
  } finally { m.close(); }
});

test('face: removing the only row clears the selection; Undo selects it again', () => {
  const m = fh.mount({ lists: { left: [nat(10)], right: [], center: [] } });
  try {
    fire(m, m.hit('left', 0));
    fire(m, m.btn('del'));
    assert.strictEqual(m.title(), '');
    undo(m.doc);
    assert.strictEqual(m.title(), 'LEFT · 1 / 1');
  } finally { m.close(); }
});

test('face: group member removal through the panel, undone', () => {
  const g = { group: 'rotate', interval: 3, members: [nat(2), nat(10)] };
  const m = fh.mount({ lists: { left: [g, nat(12)], right: [], center: [] } });
  try {
    fire(m, m.hit('left', 0));
    fire(m, m.panel().querySelector('.wl-mdel'));
    assert.strictEqual(m.value('left')[0].group, undefined);
    undo(m.doc);
    assert.strictEqual(m.value('left')[0].members.length, 2);
    assert.strictEqual(m.title(), 'LEFT · 1 / 2');
  } finally { m.close(); }
});
