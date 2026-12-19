// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The widget dialog keeps what a switch cannot carry (the alarm, the header) as a draft until Done: the footer says what Done will drop,
// and switching back before Done brings it back.
const test = require('node:test');
const assert = require('node:assert');
const lh = require('./widget_list_harness');

const sel = (property, shape, extra) => Object.assign({ plugin: lh.WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property, shape }, extra || {});
const prow = (property, extra) => Object.assign({ id: 'p', sel: sel(property, 'n'), ident: 'unit', font: 31 }, extra || {});
const ALARM = { op: 'gt', value: 25, show: true, vibe: true };
const open = (rows) => { const m = lh.mount(rows, { catalogue: lh.SAMPLE_CATALOGUE }); return { m, d: m.open(0) }; };

test('another kind of reading: "Alarm will be removed" in the footer; Done drops it', () => {
  const { m, d } = open([prow('temperature', { alarm: ALARM })]);
  assert.strictEqual(d.note(), '');
  d.tap('reading', 'Condition: Icon');
  assert.strictEqual(d.note(), 'Alarm will be removed');
  d.done().click();
  assert.strictEqual(m.value()[0].alarm, undefined);
});

test('switching back before Done restores the alarm (Signal 2 and placement too)', () => {
  const alarm = Object.assign({}, ALARM, { place: 'blank', clear: 10, sig2: { border: true, clear: 5 } });
  const { m, d } = open([prow('temperature', { alarm })]);
  d.tap('reading', 'Condition: Icon');
  d.tap('reading', 'High');
  assert.strictEqual(d.note(), '');
  assert.deepStrictEqual(d.on('aop'), ['>']);
  d.done().click();
  assert.deepStrictEqual(m.value()[0].alarm, alarm);
});

test('Cancel after a dropped alarm changes nothing', () => {
  const { m, d } = open([prow('temperature', { alarm: ALARM })]);
  d.tap('reading', 'Condition: Icon');
  d.cancel();
  assert.deepStrictEqual(m.value()[0].alarm, ALARM);
});

test('an alarm removed by hand is no draft: no note, and it does not come back', () => {
  const { m, d } = open([prow('temperature', { alarm: ALARM })]);
  d.tap('aop', 'None');
  assert.strictEqual(d.note(), '');
  d.tap('reading', 'High');
  assert.strictEqual(d.note(), '');
  d.done().click();
  assert.strictEqual(m.value()[0].alarm, undefined);
});

test('Change ›: picking another entry says it removes the alarm and header; picking the widget again takes it back', () => {
  const { m, d } = open([prow('temperature', { alarm: ALARM, header: { parts: ['which'], font: 1 } })]);
  d.pick('HEALTH steps');
  assert.strictEqual(d.note(), 'Replacing the widget removes its alarm and header');
  d.pick('WEATHER Weather: location');
  assert.strictEqual(d.note(), '', 'the same reading again: nothing is lost');
  assert.deepStrictEqual(d.on('aop'), ['>']);
  assert.deepStrictEqual(d.on('header'), ['Instance']);
  d.pick('HEALTH steps');
  d.done().click();
  assert.notStrictEqual(m.value()[0].id, 'p');
  assert.strictEqual(m.value()[0].alarm, undefined);
  assert.strictEqual(m.value()[0].header, undefined);
});

test('Change ›: only the alarm is lost when the header can be carried; a widget without either says nothing', () => {
  const { m, d } = open([{ id: 2, ident: 'icon', font: 31, alarm: { op: 'le', value: 10, show: true }, header: { parts: ['name'], font: 0 } }]);
  d.pick('HEALTH steps');
  assert.strictEqual(d.note(), 'Replacing the widget removes its alarm');
  d.cancel();
  assert.strictEqual(m.value()[0].alarm.value, 10);
  const o = open([{ id: 2, ident: 'icon', font: 31 }]);
  o.d.pick('HEALTH steps');
  assert.strictEqual(o.d.note(), '');
  o.d.cancel();
});
