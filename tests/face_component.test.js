// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The widgetList face registry (window.__aikaWl[pos], config option face: true) and the widgetFace component
// that draws and edits the lists through it.
const test = require('node:test');
const assert = require('node:assert');
const lh = require('./widget_list_harness');
const fh = require('./face_harness');

const nat = (id, ident, extra) => Object.assign({ id, ident: ident || 'icon', font: 31 }, extra || {});
const FACE = { face: true, pos: 'left' };
const apiOf = (m) => m.dom.window.__aikaWl.left;
const click = (m, el) => el.dispatchEvent(new m.dom.window.MouseEvent('click', { bubbles: true }));

// ------------------------------------------------------------------ the registry

test('face mode: no rows, the list is hidden and registers its api under its pos', () => {
  const m = lh.mount([nat(10), nat(2)], { config: FACE });
  assert.strictEqual(m.rows().length, 0);
  assert.strictEqual(m.root.style.display, 'none');
  const api = apiOf(m);
  assert.strictEqual(api.pos, 'left');
  assert.deepStrictEqual(api.slots().map((s) => s.id), [10, 2]);
  assert.strictEqual(api.defaultFont !== undefined, true);
  ['slots', 'edit', 'move', 'remove', 'add', 'addMember', 'removeMember', 'setInterval', 'renderPanel', 'onChange', 'label', 'headerText', 'catalogue']
    .forEach((k) => assert.strictEqual(typeof api[k], 'function', k));
  const c = lh.mount([nat(10)], { config: { face: true, pos: 'right' } });
  assert.ok(c.dom.window.__aikaWl.right && !c.dom.window.__aikaWl.left);
  const d = lh.mount([nat(10)], { config: { face: true } });
  assert.ok(d.dom.window.__aikaWl.center, 'pos defaults to center');
});

test('face mode: slots() is a copy', () => {
  const m = lh.mount([nat(10)], { config: FACE });
  const s = apiOf(m).slots();
  s[0].id = 99; s.push(nat(2));
  assert.deepStrictEqual(apiOf(m).slots().map((x) => x.id), [10]);
});

test('face mode: add / move / remove change the value like the row buttons and notify once each', () => {
  const m = lh.mount([nat(10), nat(2)], { config: FACE });
  const plain = lh.mount([nat(10), nat(2)]);
  const api = apiOf(m);
  let n = 0;
  api.onChange(() => { n++; });
  assert.strictEqual(api.add(), 2);
  assert.strictEqual(n, 1); assert.strictEqual(m.changes.n, 1);
  assert.deepStrictEqual(m.value().map((e) => e.id), [10, 2, 0]);
  assert.strictEqual(api.move(2, -1), 1);
  assert.strictEqual(api.move(0, -1), 0, 'cannot move above the first');
  assert.strictEqual(api.move(2, 1), 2, 'cannot move below the last');
  assert.deepStrictEqual(m.value().map((e) => e.id), [10, 0, 2]);
  assert.strictEqual(m.changes.n, 2);
  api.remove(1);
  assert.deepStrictEqual(m.value().map((e) => e.id), [10, 2]);
  assert.strictEqual(m.changes.n, 3);
  assert.strictEqual(n, 3);
  // the same operations through the row buttons of a normal list give the same value
  plain.root.querySelector('.wl-add').click();
  plain.root.querySelectorAll('.wl-up')[2].click();
  plain.root.querySelectorAll('.wl-del')[1].click();
  assert.deepStrictEqual(plain.value(), m.value());
  api.remove(7);          // no such slot: nothing happens
  assert.strictEqual(m.changes.n, 3);
});

test('face mode: add() stops at the cap', () => {
  const rows = [];
  for (let i = 0; i < 16; i++) { rows.push(nat(0)); }
  const m = lh.mount(rows, { config: FACE });
  assert.strictEqual(apiOf(m).add(), -1);
  assert.strictEqual(m.value().length, 16);
});

test('face mode: rotating group ops (members, interval, collapse to a plain widget)', () => {
  const g = { group: 'rotate', interval: 3, members: [nat(2), nat(10)] };
  const m = lh.mount([g], { config: FACE });
  const api = apiOf(m);
  api.addMember(0);
  assert.strictEqual(m.value()[0].members.length, 3);
  api.setInterval(0, '0');
  assert.strictEqual(m.value()[0].interval, 0, 'code 0 (5 s) is a valid interval');
  api.setInterval(0, 5);
  assert.strictEqual(m.value()[0].interval, 5);
  api.removeMember(0, 0);
  assert.strictEqual(m.value()[0].members.length, 2);
  api.removeMember(0, 0);
  assert.strictEqual(m.value()[0].rotating, undefined, 'one member left: a plain widget');
  assert.strictEqual(m.value()[0].id, 10, 'the member added last (a copy of the one before) remains');
  assert.strictEqual(m.changes.n, 5);
});

test('face mode: edit(idx) opens the dialog; Done applies it and notifies', () => {
  const m = lh.mount([nat(10), nat(2)], { config: FACE });
  const api = apiOf(m);
  let n = 0;
  api.onChange(() => { n++; });
  api.edit(1);
  const d = lh.dialogOf(m.doc);
  assert.ok(d, 'dialog open');
  assert.deepStrictEqual(d.current(), ['BATTERY percentage']);
  d.pick('BATTERY percentage');
  d.done().click();
  assert.strictEqual(m.value()[1].id, 2);
  assert.strictEqual(n, 1);
  assert.strictEqual(m.changes.n, 1);
  assert.strictEqual(lh.dialogOf(m.doc), null);
  api.edit(9);            // no such slot
  assert.strictEqual(lh.dialogOf(m.doc), null);
});

test('face mode: edit(idx, mi) opens the member dialog', () => {
  const m = lh.mount([{ group: 'rotate', interval: 3, members: [nat(2), nat(10)] }], { config: FACE });
  const api = apiOf(m);
  api.edit(0, 1);
  const d = lh.dialogOf(m.doc);
  assert.deepStrictEqual(d.current(), ['HEALTH']);
  d.cancel();
  api.edit(0);            // the group itself: Rotating is current
  assert.deepStrictEqual(lh.dialogOf(m.doc).current(), ['▦ Group']);
});

test('face mode: renderPanel draws the row markup and wires summary, interval, members', () => {
  const g = { group: 'rotate', interval: 3, members: [nat(2), nat(10)] };
  const m = lh.mount([g, nat(10, 'unit')], { config: FACE });
  const api = apiOf(m);
  const host = m.doc.createElement('div');
  m.doc.body.appendChild(host);
  api.renderPanel(0, host);
  assert.strictEqual(host.querySelectorAll('.wl-sum').length, 3, 'the group header and two members');
  assert.strictEqual(host.querySelector('.wl-lbl').textContent, '🔁 Take turns');
  assert.strictEqual(host.querySelectorAll('.wl-mem').length, 2);
  assert.strictEqual(host.querySelector('.wl-int').value, '3');
  assert.strictEqual(host.querySelectorAll('.wl-up, .wl-down, .wl-del').length, 0, 'the face has its own buttons');
  // interval
  const sel = host.querySelector('.wl-int');
  sel.value = '1';
  sel.dispatchEvent(new m.dom.window.Event('change', { bubbles: true }));
  assert.strictEqual(m.value()[0].interval, 1);
  // + add member / member ✕
  api.renderPanel(0, host);
  host.querySelector('.wl-madd').click();
  assert.strictEqual(m.value()[0].members.length, 3);
  api.renderPanel(0, host);
  host.querySelectorAll('.wl-mdel')[1].click();
  assert.deepStrictEqual(m.value()[0].members.map((e) => e.id), [2, 10]);   // (the member added is a copy of the one before)
  // a member summary opens the member dialog; the group summary the group's
  api.renderPanel(0, host);
  host.querySelectorAll('.wl-mem .wl-sum')[1].click();
  assert.ok(lh.dialogOf(m.doc));
  lh.dialogOf(m.doc).cancel();
  host.querySelector('.wl-main .wl-sum').click();
  assert.deepStrictEqual(lh.dialogOf(m.doc).current(), ['▦ Group']);
  lh.dialogOf(m.doc).cancel();
  // a plain slot: just the summary
  api.renderPanel(1, host);
  assert.strictEqual(host.querySelectorAll('.wl-sum').length, 1);
  assert.strictEqual(host.querySelector('.wl-group'), null);
  assert.ok(/HEALTH steps/.test(host.querySelector('.wl-lbl').textContent));
  api.renderPanel(5, host);
  assert.strictEqual(host.innerHTML, '');
});

test('face mode: a plain row\'s header text, native and plugin (live Which name)', () => {
  const sel = { plugin: lh.WEATHER, category: 'weather', item: 'location', instanceId: 'u-hki', property: 'temperature', shape: 'n', label: 'WEATHER Weather: location · Old' };
  const m = lh.mount([nat(2, 'icon', { header: { parts: ['name'], font: 0 } }),
    { id: 'p', sel, ident: 'unit', font: 31, header: { parts: ['which'], font: 1 } }, nat(10)],
  { config: FACE, catalogue: lh.SAMPLE_CATALOGUE });
  const api = apiOf(m);
  const s = api.slots();
  assert.strictEqual(api.headerText(s[0]), 'Percentage', 'one part');
  assert.strictEqual(api.headerText(s[1]), 'Helsinki');   // the live name from the catalogue
  assert.strictEqual(api.headerText(s[2]), '');
});

// ------------------------------------------------------------------ the component

const fire = (m, el) => el.dispatchEvent(new m.win.MouseEvent('click', { bubbles: true }));

test('face: draws every slot of the default lists, empties as dashed outlines', () => {
  const m = fh.mount();
  try {
    assert.strictEqual(m.hits().length, 2 + 8 + 8);
    const svg = m.svg();
    assert.strictEqual(svg.getAttribute('viewBox'), '0 0 200 256');
    assert.ok(svg.querySelectorAll('rect[stroke-dasharray]').length >= 4, 'empty slots are outlined');
    assert.ok(svg.querySelectorAll('text').length > 4);
    assert.strictEqual(m.title(), '');
    assert.ok(/Tap a widget/.test(m.panel().textContent));
    assert.strictEqual(m.root.querySelectorAll('.wf-add').length, 3);
  } finally { m.close(); }
});

test('face: drawing changes nothing in the lists (the save payload is the lists\' own)', () => {
  const m = fh.mount();
  try {
    const plain = lh.mount(fh.realLists().left.defaultValue, { catalogue: null });
    assert.deepStrictEqual(m.value('left'), plain.value());
    assert.strictEqual(m.changes('left') + m.changes('right') + m.changes('center'), 0);
    // no messageKey on the face item: Clay never serialises it
    const items = require('../src/pkjs/config_clay');
    const flat = (a) => a.reduce((x, e) => x.concat(e.items ? flat(e.items) : [e]), []);
    assert.strictEqual(flat(items).filter((i) => i.type === 'widgetFace')[0].messageKey, undefined);
    assert.strictEqual(fh.faceComp.manipulator.get(), '');
  } finally { m.close(); }
});

test('face: colours follow the settings and redraw on change', () => {
  const m = fh.mount({ settings: { SettingColorBG: 0x0055AA, SettingColorTime: 0xFFFFFF } });
  try {
    const screen = () => m.svg().querySelector('rect');
    assert.strictEqual(screen().getAttribute('fill'), '#0055aa');
    assert.ok(m.svg().querySelector('text').getAttribute('fill') === '#ffffff');
    m.sItems.SettingColorBG.set(0x00AA55);
    assert.strictEqual(screen().getAttribute('fill'), '#00aa55');
    m.sItems.SettingColorTime.set(0x000000);
    assert.strictEqual(m.svg().querySelector('text').getAttribute('fill'), '#000000');
  } finally { m.close(); }
});

test('face: the time follows the phone clock, without a leading zero', () => {
  const m = fh.mount({ lists: { center: [nat(35, 'none')], left: [], right: [] } });
  try {
    const texts = () => Array.from(m.svg().querySelectorAll('text')).map((t) => t.textContent);
    assert.ok(texts().some((t) => /^\d{1,2}:\d\d$/.test(t)), texts().join('|'));
  } finally { m.close(); }
});

test('face: tapping a widget selects it; the panel shows its position, label and summary', () => {
  const m = fh.mount();
  try {
    fire(m, m.hit('left', 7));
    assert.strictEqual(m.title(), 'LEFT · 8 / 8');   // (the last slot is the calendar / Bluetooth "first" group, shown as its first member)
    assert.ok(/Swap on alarm/.test(m.sum()), m.sum());   // the calendar / Bluetooth row is a "first" group
    assert.ok(m.panel().querySelector('.wl-sum'), 'the list row markup');
    assert.ok(m.svg().querySelector('rect[stroke="#ff4700"]'), 'outline of the selection');
    assert.ok(m.btn('up') && m.btn('down') && m.btn('del'));
    assert.ok(!m.btn('prev') && !m.btn('next') && !m.btn('edit'), 'no Edit / ‹ / ›');
    assert.ok(m.panel().querySelector('.wl-main .wl-sum + button[data-act="up"]'), '▲ ▼ ✕ on the summary line');
    fire(m, m.hit('center', 0));
    assert.strictEqual(m.title(), 'CENTER · 1 / 2');
    assert.strictEqual(m.sum(), 'DATE wkday d');
    assert.strictEqual(m.panel().querySelector('.wl-main .wl-fnt').textContent, 'XL Bitham', 'the font as the selector writes it (a default one too)');
    assert.ok(!/sample/.test(m.title()), 'a date is no sample');
    fire(m, m.hit('right', 7));
    assert.ok(/^RIGHT · 8 \/ 8/.test(m.title()) && /^NOTIFICATIONS/.test(m.sum()));
    assert.strictEqual(m.btn('down').disabled, true);
  } finally { m.close(); }
});

test('face: tapping the summary opens the dialog for the selected slot and the face redraws after Done', () => {
  const m = fh.mount();
  try {
    fire(m, m.hit('right', 7));
    fire(m, m.panel().querySelector('.wl-sum'));
    const d = lh.dialogOf(m.doc);
    assert.ok(d);
    d.pick('BATTERY percentage');
    d.done().click();
    assert.strictEqual(m.value('right')[7].id, 2);
    assert.strictEqual(m.changes('right'), 1);
    assert.ok(/BATTERY/.test(m.sum()), m.sum());
  } finally { m.close(); }
});

test('face: up / down move the widget and keep it selected; remove selects its neighbour', () => {
  const m = fh.mount({ lists: { left: [nat(10), nat(2), nat(12)], right: [], center: [] } });
  try {
    fire(m, m.hit('left', 1));
    fire(m, m.btn('up'));
    assert.deepStrictEqual(m.value('left').map((e) => e.id), [2, 10, 12]);
    assert.ok(/LEFT · 1 \/ 3/.test(m.title()) && /BATTERY/.test(m.sum()), m.title());
    assert.strictEqual(m.btn('up').disabled, true);
    fire(m, m.btn('down'));
    fire(m, m.btn('down'));
    assert.deepStrictEqual(m.value('left').map((e) => e.id), [10, 12, 2]);
    assert.ok(/LEFT · 3 \/ 3/.test(m.title()));
    fire(m, m.btn('del'));
    assert.deepStrictEqual(m.value('left').map((e) => e.id), [10, 12]);
    assert.ok(/LEFT · 2 \/ 2/.test(m.title()) && /HEALTH heart/.test(m.sum()), m.title());
    assert.strictEqual(m.changes('left'), 4);
    fire(m, m.btn('del')); fire(m, m.btn('del'));
    assert.strictEqual(m.title(), '', 'nothing left to select');
    assert.ok(/Tap a widget/.test(m.panel().textContent));
  } finally { m.close(); }
});

test('face: a Hidden widget is not drawn until "Show as if alarms are on"; then it can be selected', () => {
  const alarm = { op: 'lt', value: 10, highlight: true };
  const left = [nat(35, 'none'), nat(2, 'none', { alarm: Object.assign({ place: 'hidden' }, alarm) }), nat(10, 'none')];
  const m = fh.mount({ lists: { left, right: [], center: [] } });
  try {
    assert.strictEqual(m.hits().filter((h) => h.getAttribute('data-pos') === 'left').length, 2, 'the hidden one is not drawn');
    m.self._wfState.simulate = true; m.self._wfRender();
    assert.strictEqual(m.hits().filter((h) => h.getAttribute('data-pos') === 'left').length, 3);
    fire(m, m.hit('left', 1));
    assert.ok(/LEFT · 2 \/ 3/.test(m.title()) && /BATTERY/.test(m.sum()), m.title());
  } finally { m.close(); }
});

test('face: "+ Left" appends an Empty slot and selects it, without opening the dialog', () => {
  const m = fh.mount({ lists: { left: [nat(10)], right: [], center: [] } });
  try {
    fire(m, m.add('left'));
    assert.deepStrictEqual(m.value('left').map((e) => e.id), [10, 0]);
    assert.ok(/LEFT · 2 \/ 2/.test(m.title()) && /EMPTY/.test(m.sum()), m.title());
    assert.ok(!lh.dialogOf(m.doc), 'no dialog');
    apiOf(m).edit(1);   // as tapping the summary does
    lh.dialogOf(m.doc).pick('BATTERY percentage');
    lh.dialogOf(m.doc).done().click();
    assert.deepStrictEqual(m.value('left').map((e) => e.id), [10, 2]);
    fire(m, m.add('right'));
    assert.strictEqual(m.value('right').length, 1);
    assert.strictEqual(m.changes('right'), 1);
  } finally { m.close(); }
});

test('face: a rotating group shows its first member with a badge; the panel has interval and members', () => {
  const g = { rotating: true, interval: 3, members: [nat(2, 'unit'), nat(10)] };
  const m = fh.mount({ lists: { left: [g], right: [], center: [] } });
  try {
    assert.ok(m.svg().innerHTML.indexOf('&#128257;') !== -1 || m.svg().innerHTML.indexOf('🔁') !== -1, 'badge');
    fire(m, m.hit('left', 0));
    assert.ok(/LEFT · 1 \/ 1/.test(m.title()) && /🔁 Take turns/.test(m.sum()));
    const sel = m.panel().querySelector('.wl-int');
    assert.ok(sel);
    sel.value = '4';
    sel.dispatchEvent(new m.win.Event('change', { bubbles: true }));
    assert.strictEqual(m.value('left')[0].interval, 4);
    assert.strictEqual(m.panel().querySelectorAll('.wl-mem').length, 2);
    m.panel().querySelectorAll('.wl-mdel')[0].click();
    assert.strictEqual(m.value('left')[0].id, 10, 'collapsed to a plain widget');
    assert.ok(/LEFT · 1 \/ 1/.test(m.title()) && /HEALTH steps/.test(m.sum()), m.title());
  } finally { m.close(); }
});

test('face: a header, many slots that overlap and a fraction unit', () => {
  const sel = { plugin: 'u', category: 'electricity', item: 'spot_price', property: 'price', shape: 'n', label: 'ELECTR price' };
  const prow = { id: 'p', sel, ident: 'unit', font: 31, header: { parts: ['cat'], font: 0 } };
  const cat = { v: 2, c: [], lv: {} };
  cat.lv[require('../src/pkjs/face_values').faceSelKey(prow, { defaultFont: 5 })] = { value: '7.4', unit: 'c/kWh' };
  const many = [];
  for (let i = 0; i < 10; i++) { many.push(nat(35, 'none', { font: 11 })); }
  const m = fh.mount({ catalogue: cat, lists: { left: [prow], right: [], center: many } });
  try {
    const texts = Array.from(m.svg().querySelectorAll('text')).map((t) => t.textContent);
    assert.ok(texts.indexOf('Electricity') !== -1, 'header ' + texts.join('|'));
    assert.ok(texts.indexOf('7.4') !== -1);
    assert.ok(texts.indexOf('c') !== -1 && texts.indexOf('kWh') !== -1, 'the fraction: num over den');
    // every slot is drawn and tappable, as on the watch (the ones that do not fit overlap); no "+N" badge, no note
    const cen = m.hits().filter((h) => h.getAttribute('data-pos') === 'center');
    assert.strictEqual(cen.length, 10);
    assert.strictEqual(m.root.querySelectorAll('.wf-over, .wf-overhit').length, 0);
    fire(m, cen[9]);
    assert.ok(!/Does not fit/.test(m.panel().textContent));
    assert.strictEqual(m.title(), 'CENTER · 10 / 10');
    m.hits().forEach((h) => { assert.ok(parseFloat(h.getAttribute('y')) < 228, 'nothing below the screen'); });
  } finally { m.close(); }
});

test('face: every tap area is at least 32 CSS px at the drawn scale', () => {
  const m = fh.mount();
  try {
    const svg = m.svg();
    const scale = parseInt(svg.getAttribute('width'), 10) / 200;
    assert.ok(scale >= 1);
    m.hits().forEach((h) => {
      assert.ok(parseFloat(h.getAttribute('width')) * scale >= 31.9, 'w ' + h.outerHTML);
      assert.ok(parseFloat(h.getAttribute('height')) * scale >= 31.9, 'h ' + h.outerHTML);
    });
  } finally { m.close(); }
});

test('face: the state object drives the render (simulate alarms re-flows the column)', () => {
  const al = { op: 'lt', value: 10, highlight: true };
  const left = [nat(35, 'none'), nat(2, 'none', { alarm: Object.assign({ place: 'hidden' }, al) })];
  const m = fh.mount({ lists: { left, right: [], center: [] } });
  try {
    const n = () => m.hits().filter((h) => h.getAttribute('data-pos') === 'left').length;
    assert.strictEqual(n(), 1);
    m.face.self._wfState.simulate = true;
    m.face.self._wfRender();
    assert.strictEqual(n(), 2);
  } finally { m.close(); }
});

test('face: the alarm simulation toggle (off by default; highlight + border in the alarm colours)', () => {
  const al = { op: 'lt', value: 10, highlight: true, border: true };
  const left = [nat(35, 'none'), nat(2, 'none', { alarm: Object.assign({ place: 'hidden' }, al) })];
  const m = fh.mount({ lists: { left, right: [], center: [] }, settings: { SettingAlarmBgColor: 0x00AA00, SettingAlarmFgColor: 0xFFFF00 } });
  try {
    const box = () => m.root.querySelector('.wf-sim input');
    const n = () => m.hits().filter((h) => h.getAttribute('data-pos') === 'left').length;
    assert.ok(box(), 'the toggle is there');
    assert.ok(/Show as if alarms are on/.test(m.root.querySelector('.wf-sim').textContent));
    assert.strictEqual(box().checked, false);
    assert.strictEqual(n(), 1);
    assert.strictEqual(m.root.querySelectorAll('.wf-hl').length, 0);
    assert.ok(!/#00aa00/.test(m.svg().outerHTML));
    box().checked = true;
    box().dispatchEvent(new m.win.Event('change', { bubbles: true }));
    assert.strictEqual(n(), 2);
    assert.strictEqual(m.root.querySelectorAll('.wf-hl').length, 1);
    assert.ok(/fill="#00aa00"/.test(m.root.querySelector('.wf-hl').outerHTML));
    assert.ok(m.svg().querySelector('path[fill="#00aa00"]'), 'the border band');
    assert.ok(/fill="#ffff00"[^>]*>[^<]*<\/text>/.test(m.svg().outerHTML), 'value in the alarm foreground');
    // the colour follows the setting
    m.sItems.SettingAlarmBgColor.set(0x0000FF);
    assert.ok(m.root.querySelector('.wf-hl').outerHTML.indexOf('#0000ff') > 0);
    box().checked = false;
    box().dispatchEvent(new m.win.Event('change', { bubbles: true }));
    assert.strictEqual(n(), 1);
    assert.strictEqual(m.root.querySelectorAll('.wf-hl').length, 0);
  } finally { m.close(); }
});
