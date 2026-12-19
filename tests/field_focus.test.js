// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// A text field keeps the focus while it is typed in: on the phone the keyboard opening resizes the page, which redraws the face
// and its panel; a rebuilt input loses the focus and the keyboard closes at once (the group's Unit field, real-phone test).
const { test } = require('node:test');
const assert = require('node:assert');
const lh = require('./widget_list_harness');
const fh = require('./face_harness');

const w = (id, extra) => Object.assign({ id, ident: 'unit', font: 31 }, extra || {});
const grp = (group, members, extra) => Object.assign({ group, interval: 3, delim: 0, members }, extra || {});
const click = (m, el) => el.dispatchEvent(new m.win.MouseEvent('click', { bubbles: true }));

test('face panel: the group Unit field keeps its focus through typing, a resize and redraws; the text is stored while typing', () => {
  const m = fh.mount({ lists: { left: [grp('hstack', [w(10), w(2)])], right: [], center: [] } });
  try {
    click(m, m.hit('left', 0));
    const input = () => m.panel().querySelector('.wl-gunit');
    const el = input();
    assert.ok(el);
    el.focus();
    assert.strictEqual(m.doc.activeElement, el);
    el.value = 'C';
    el.dispatchEvent(new m.win.Event('input', { bubbles: true }));
    assert.strictEqual(m.value('left')[0].unitText, 'C', 'stored while typing');
    m.win.dispatchEvent(new m.win.Event('resize'));   // the keyboard opens
    m.face.self._wfRender();
    assert.strictEqual(input(), el, 'the same element');
    assert.strictEqual(m.doc.activeElement, el, 'still focused');
    el.value = 'Ж';
    el.dispatchEvent(new m.win.Event('input', { bubbles: true }));
    assert.strictEqual(input(), el);
    assert.match(m.panel().querySelector('.wl-gwarn').textContent, /Ж/, 'the warning appears in place');
    assert.strictEqual(m.panel().querySelector('.wl-gunit').parentNode.textContent.indexOf('2/11') !== -1, true, 'counter');
    el.value = '°C';
    el.dispatchEvent(new m.win.Event('input', { bubbles: true }));
    assert.strictEqual(m.panel().querySelector('.wl-gwarn'), null, 'the warning goes in place');
    el.blur();
    el.dispatchEvent(new m.win.Event('change', { bubbles: true }));
    assert.strictEqual(m.value('left')[0].unitText, '°C');
    assert.strictEqual(input().value, '°C');
  } finally { m.close(); }
});

test('plain list: the group Unit field is not rebuilt while typing', () => {
  const m = lh.mount([grp('hstack', [w(10), w(2)])], { catalogue: lh.SAMPLE_CATALOGUE });
  const el = m.doc.querySelector('.wl-gunit');
  el.focus();
  el.value = 'mm';
  el.dispatchEvent(new m.dom.window.Event('input', { bubbles: true }));
  assert.strictEqual(m.doc.querySelector('.wl-gunit'), el);
  assert.strictEqual(m.doc.activeElement, el);
  assert.strictEqual(m.value()[0].unitText, 'mm');
});

test('dialog: the custom unit and header text fields keep their element and focus while typing and on a resize', () => {
  const m = lh.mount([w(10)], { catalogue: lh.SAMPLE_CATALOGUE });
  const d = m.open(0);
  d.tap('unit', 'Custom');
  const el = m.doc.querySelector('.wd-drow[data-row="utext"] .wd-htext-val');
  el.focus();
  el.value = 'km';
  el.dispatchEvent(new m.dom.window.Event('input', { bubbles: true }));
  m.dom.window.dispatchEvent(new m.dom.window.Event('resize'));
  assert.strictEqual(m.doc.querySelector('.wd-drow[data-row="utext"] .wd-htext-val'), el);
  assert.strictEqual(m.doc.activeElement, el);
  d.done().click();
  assert.strictEqual(m.value()[0].unitText, 'km');
});

test('dialog: a range slider is not replaced while it is dragged (input events update the field and caption in place)', () => {
  const sel = { plugin: lh.WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'hourly_temperature', shape: 's', stat: { fn: 'hi', hours: 12 } };
  const cat = JSON.parse(JSON.stringify(lh.SAMPLE_CATALOGUE));
  cat.c[0].p[0].i[0].sm = { hourly_temperature: [3600, 54, 30] };
  const m = lh.mount([{ id: 'p', sel, ident: 'unit', font: 31 }], { catalogue: cat });
  const d = m.open(0);
  const el = d.slider('window');
  assert.ok(el);
  el.focus();
  for (const v of [3, 6, 9, 12]) { d.slide('window', v); }
  assert.strictEqual(d.slider('window'), el, 'the same element');
  assert.strictEqual(m.doc.activeElement, el);
  assert.strictEqual(d.numInput('window').value, '12');
  m.dom.window.dispatchEvent(new m.dom.window.Event('resize'));
  assert.strictEqual(d.slider('window'), el);
});
