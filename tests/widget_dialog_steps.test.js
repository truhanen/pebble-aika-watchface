// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The widget dialog's two steps (picker, settings), its footer status, sections, MORE, the renamed rows and the
// multi-select chips. Driven through the widgetList component in jsdom.
const { test } = require('node:test');
const assert = require('node:assert');
const { mount, SAMPLE_CATALOGUE, WEATHER } = require('./widget_list_harness');
const dlg = require('../src/pkjs/config_widget_dialog');

const w = (id, extra) => Object.assign({ id, ident: 'icon', font: 31 }, extra || {});
const TEMP = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' };
const plug = (sel, extra) => Object.assign({ id: 'p', sel, ident: 'unit', font: 31 }, extra || {});
const open = (value, opts) => { const m = mount(value, Object.assign({ catalogue: SAMPLE_CATALOGUE }, opts || {})); return { m, d: m.open(0) }; };

test('steps: a new (Empty) widget starts at the picker with Done disabled and a footer note; an existing one opens on its settings', () => {
  const a = open([w(0)]);
  assert.strictEqual(a.d.step(), 1);
  assert.ok(a.d.overlay.querySelector('.wd-sheet').classList.contains('wd-s1'));
  assert.ok(a.d.doneDisabled());
  assert.ok(/Pick a widget/.test(a.d.note()));
  const b = open([w(10)]);
  assert.strictEqual(b.d.step(), 2);
  assert.ok(b.d.overlay.querySelector('.wd-sheet').classList.contains('wd-s2'));
  assert.ok(!b.d.doneDisabled());
});

test('steps: picking an entry goes on to the settings; the source line names it; Change goes back to the picker', () => {
  const { m, d } = open([w(0)]);
  d.item('WEATHER Weather: location').click();
  assert.strictEqual(d.step(), 2);
  assert.strictEqual(d.source(), 'WEATHER Weather: location');
  assert.ok(!d.doneDisabled());
  d.change();
  assert.strictEqual(d.step(), 1);
  assert.ok(d.doneDisabled());
  assert.deepStrictEqual(d.current(), ['WEATHER Weather: location']);
  d.item('PHONE Phone: phone state').click();
  assert.strictEqual(d.step(), 2);
  assert.strictEqual(d.source(), 'PHONE Phone: phone state');
  d.done().click();
  assert.strictEqual(m.value()[0].sel.category, 'phone');
});

test('steps: tapping the current entry on the picker returns to the settings without touching the widget (alarm and format stay)', () => {
  const row = plug(TEMP, { alarm: { op: 'gt', value: 25, vibe: true }, sel: Object.assign({}, TEMP, { fmt: { dp: 2 } }) });
  const { m, d } = open([row]);
  assert.strictEqual(d.step(), 2);
  d.change();
  d.item('WEATHER Weather: location').click();
  assert.strictEqual(d.step(), 2);
  d.done().click();
  assert.deepStrictEqual(m.value()[0].alarm, { op: 'gt', value: 25, vibe: true });
  assert.deepStrictEqual(m.value()[0].sel.fmt, { dp: 2 });
});

test('steps: a stray tap on a hidden picker item while editing does nothing; picking another entry is the only replacement', () => {
  const row = plug(TEMP, { alarm: { op: 'gt', value: 25, vibe: true } });
  const { m, d } = open([row]);
  d.itemEls().filter((e) => e.textContent.indexOf('PHONE') !== -1)[0].click();   // the list is not shown on step 2
  assert.strictEqual(d.step(), 2);
  d.done().click();
  assert.strictEqual(m.value()[0].sel.category, 'weather');
  assert.deepStrictEqual(m.value()[0].alarm, { op: 'gt', value: 25, vibe: true });
  const o = open([row]);
  o.d.pick('PHONE Phone: phone state');   // Change, then the entry
  o.d.done().click();
  assert.strictEqual(o.m.value()[0].sel.category, 'phone');
  assert.strictEqual(o.m.value()[0].alarm, undefined, 'a new widget starts without the old alarm');
});

test('steps: Cancel keeps the original at both steps', () => {
  const row = plug(TEMP);
  const a = open([row]);
  a.d.change();
  a.d.item('PHONE Phone: phone state').click();
  a.d.cancel();
  assert.ok(!a.m.doc.querySelector('.wd-overlay'));
  assert.strictEqual(a.m.value()[0].sel.category, 'weather');
  const b = open([row]);
  b.d.change();
  b.d.cancel();
  assert.strictEqual(b.m.value()[0].sel.category, 'weather');
});

test('footer: the validation note and Done live in the footer, outside the scrolling pane, with the reason for a disabled Done', () => {
  const { d } = open([w(2)]);
  const foot = d.overlay.querySelector('.wd-foot');
  assert.ok(foot.querySelector('.wd-note') && foot.querySelector('.wd-done'));
  assert.strictEqual(d.overlay.querySelector('.wd-detail .wd-note'), null);
  d.tap('aop', '≤');
  assert.ok(d.doneDisabled());
  assert.ok(/number/.test(foot.querySelector('.wd-note').textContent));
  assert.ok(foot.querySelector('.wd-note').classList.contains('wd-note-on'));
});

test('sections: What, Look, Header, Alarm in order; More last and collapsed; Refresh / Drop digits / Header shape live in it', () => {
  const { d } = open([plug(TEMP)]);
  assert.deepStrictEqual(d.groups(), ['What', 'Look', 'Header', 'Alarm', 'Group', 'More ▸']);
  assert.strictEqual(d.moreOpen(), false);
  assert.deepStrictEqual(d.rowKeys(), ['which', 'reading', 'shape', 'font', 'ident', 'rvunit', 'icon', 'dp', 'header', 'aop']);
  d.toggleMore();
  assert.strictEqual(d.moreOpen(), true);
  assert.deepStrictEqual(d.groups().slice(-1), ['More ▾']);
  assert.deepStrictEqual(d.rowKeys().slice(-2), ['refresh', 'trim']);
  d.toggleMore();
  assert.strictEqual(d.moreOpen(), false);
});

test('sections: More opens by itself when it holds a non-default value (custom refresh, dropped digits)', () => {
  const a = open([plug(Object.assign({}, TEMP, { refresh: 7 }))]);
  assert.strictEqual(a.d.moreOpen(), true);
  assert.ok(a.d.rowKeys().indexOf('refresh') !== -1);
  const b = open([plug(Object.assign({}, TEMP, { fmt: { trim: 1 } }))]);
  assert.strictEqual(b.d.moreOpen(), true);
  assert.deepStrictEqual(b.d.on('trim'), ['1']);
  const c = open([plug(TEMP)]);
  assert.strictEqual(c.d.moreOpen(), false);
  // the user's own collapse sticks while the value stays non-default
  a.d.toggleMore();
  a.d.tap('ident', 'Nothing');
  assert.strictEqual(a.d.moreOpen(), false);
});

test('rows that do not apply are hidden, not disabled: no Show as / Beside value for an icon reading, nothing disabled anywhere', () => {
  const { d } = open([plug(Object.assign({}, TEMP, { property: 'condition', shape: 'i' }), { ident: 'iconly' })]);
  assert.strictEqual(d.rowKeys().indexOf('ident'), -1);
  assert.strictEqual(d.rowKeys().indexOf('shape'), -1);
  assert.strictEqual(d.overlay.querySelectorAll('.wd-detail .wd-chip[disabled]').length, 0);
  const e = open([w(0)]);
  e.d.pick('MISC bluetooth');
  assert.ok(e.d.rowKeys().indexOf('shape') !== -1);
  assert.strictEqual(e.d.overlay.querySelectorAll('.wd-detail .wd-chip[disabled]').length, 0);
});

test('Show as: a native with an icon offers Number / Icon only / Bar; Icon only hides Beside value; Number restores it', () => {
  const { m, d } = open([w(10)]);
  assert.deepStrictEqual(d.chips('shape'), ['Number', 'Icon only', 'Bar']);
  assert.deepStrictEqual(d.on('shape'), ['Number']);
  d.tap('shape', 'Icon only');
  assert.deepStrictEqual(d.on('shape'), ['Icon only']);
  assert.strictEqual(d.rowKeys().indexOf('ident'), -1);
  d.done().click();
  assert.strictEqual(m.value()[0].ident, 'iconly');
  const d2 = m.open(0);
  d2.tap('shape', 'Number');
  assert.deepStrictEqual(d2.on('ident'), ['Icon']);
  d2.done().click();
  assert.strictEqual(m.value()[0].ident, 'icon');
});

test('Show as: the value forms of a property (Numeric / Short text / ...) replace the old Shape row; labels', () => {
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOGUE));
  cat.c[0].p[0].i[0].s.push(['note', 'nxt']);
  const { m, d } = open([plug(Object.assign({}, TEMP, { property: 'note' }))], { catalogue: cat });
  assert.strictEqual(d.overlay.querySelector('.wd-drow[data-row="shape"] .wd-dlbl').textContent, 'Show as');
  assert.deepStrictEqual(d.chips('shape'), ['Numeric', 'Short text', 'Time', 'Bar']);
  d.tap('shape', 'Short text');
  d.done().click();
  assert.strictEqual(m.value()[0].sel.shape, 'x');
});

test('names: Reading, Beside value (Icon / Unit / Nothing), Function chips, Alert, + Second alert, Placement chips', () => {
  const { d } = open([plug(Object.assign({}, TEMP, { property: 'hourly_temperature', shape: 's', stat: { fn: 'hi', hours: 12 } }), { alarm: { op: 'gt', value: 5, vibe: true } })]);
  const label = (k) => d.overlay.querySelector('.wd-drow[data-row="' + k + '"] .wd-dlbl').textContent;
  assert.strictEqual(label('reading'), 'Reading');
  assert.strictEqual(label('ident'), 'Beside value');
  assert.strictEqual(label('aop'), 'When');
  assert.strictEqual(label('asig'), 'Alert');
  assert.deepStrictEqual(d.chips('fn'), ['Highest', 'Lowest', 'Average', 'Total', 'Value at']);
  assert.deepStrictEqual(d.chips('ident'), ['Unit', 'Nothing']);
  assert.strictEqual(d.overlay.querySelector('.wd-link').textContent, '+ Second alert');
  assert.strictEqual(d.overlay.querySelector('.wd-drow[data-row="asig2"]'), null);
  assert.ok(d.overlay.querySelector('.wd-drow[data-row="arep"] .wd-chip'));
  d.tap('fn', 'Total');
  d.tap('fn', 'Value at');
  assert.strictEqual(label('window'), 'Point');
});

test('Second alert: a stored second set shows expanded; the link reveals the row', () => {
  const a = open([w(2, { alarm: { op: 'le', value: 10, show: true, sig2: { vibe: true } } })]);
  assert.strictEqual(a.d.overlay.querySelector('.wd-link'), null);
  assert.deepStrictEqual(a.d.on('asig2'), ['Vibrate']);
  const b = open([w(2, { alarm: { op: 'le', value: 10, show: true } })]);
  assert.strictEqual(b.d.overlay.querySelector('.wd-drow[data-row="asig2"]'), null);
  b.d.overlay.querySelector('.wd-link').click();
  assert.ok(b.d.overlay.querySelector('.wd-drow[data-row="asig2"]'));
  assert.strictEqual(b.d.overlay.querySelector('.wd-link'), null);
  b.d.done().click();
  assert.deepStrictEqual(b.m.value()[0].alarm, { op: 'le', value: 10, show: true }, 'an opened but empty second alert stores nothing');
});

test('multi-select chips carry wd-multi (checkbox mark) and aria-checked; single-choice chips do not', () => {
  const { d } = open([w(2, { alarm: { op: 'le', value: 10, show: true, border: true } })]);
  d.overlay.querySelector('.wd-link').click();
  ['asig', 'asig2'].forEach((k) => {
    const chips = Array.from(d.overlay.querySelectorAll('.wd-drow[data-row="' + k + '"] .wd-chip'));
    assert.strictEqual(chips.length, 4);
    chips.forEach((c) => { assert.ok(c.classList.contains('wd-multi')); assert.strictEqual(c.getAttribute('role'), 'checkbox'); });
  });
  const on = d.overlay.querySelector('.wd-drow[data-row="asig"] .wd-chip.wd-on');
  assert.strictEqual(on.getAttribute('aria-checked'), 'true');
  ['aop', 'arep', 'font'].forEach((k) => {
    Array.from(d.overlay.querySelectorAll('.wd-drow[data-row="' + k + '"] .wd-chip')).forEach((c) => assert.ok(!c.classList.contains('wd-multi'), k));
  });
});

test('the dialog title tells where the widget sits: "Center · 3", "Side by side · member 2"', () => {
  const m = mount([w(2), w(10), w(12), { group: 'hstack', delim: 0, members: [w(2), w(10)] }], { catalogue: SAMPLE_CATALOGUE });
  assert.strictEqual(m.open(2).title(), 'Center · 3');
  m.open(2).cancel();
  assert.strictEqual(m.openMember(3, 1).title(), 'Side by side · member 2');
});

test('numbers: the generic numeric parser takes a leading minus; a window is never negative', () => {
  assert.strictEqual(dlg.parseNumber('-5'), -5);
  assert.strictEqual(dlg.parseNumber('-0,5'), -0.5);
  assert.strictEqual(dlg.parseNumber(' -.5 '), -0.5);
  assert.ok(isNaN(dlg.parseNumber('--5')));
  assert.ok(isNaN(dlg.parseNumber('5-')));
  assert.ok(isNaN(dlg.parseNumber('-')));
  assert.strictEqual(dlg.parseNumber('12'), 12);
  const row = plug(Object.assign({}, TEMP, { property: 'hourly_temperature', shape: 's', stat: { fn: 'hi', hours: 12 } }));
  assert.deepStrictEqual(dlg.applyDetail(row, 'window', '-3', SAMPLE_CATALOGUE).sel.stat, { fn: 'hi', hours: 12 });
});
