// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The phone side of the per-widget alarms: the `alarm` of a plain row (model + widget dialog block +
// row summary) and the WidgetAlarms bytes built next to the widget lists (widget_list_payload.ts,
// config_apply.ts; the format is docs/widget_contract.md / src/c/alarm_list.c).
const { test } = require('node:test');
const assert = require('node:assert');
const { mount, SAMPLE_CATALOGUE, WEATHER } = require('./widget_list_harness');
const dlg = require('../src/pkjs/config_widget_dialog');
const { widgetListToPayload, widgetAlarmsToPayload } = require('../src/pkjs/widget_list_payload');
const { applyWidgetLists } = require('../src/pkjs/config_apply');

const w = (id, font, alarm) => { const r = { id, ident: 'icon', font: font === undefined ? 31 : font }; if (alarm) { r.alarm = alarm; } return r; };
const memStore = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
const open = (value, opts, i) => { const m = mount(value, Object.assign({ catalogue: SAMPLE_CATALOGUE }, opts || {})); return { m, d: m.open(i || 0) }; };
const typeValue = (d, text) => {
  const input = d.overlay.querySelector('.wd-alarm-val');
  input.value = text;
  input.dispatchEvent(new (d.overlay.ownerDocument.defaultView.Event)('input', { bubbles: true }));
};
const BOOL_CAT = { v: 2, c: [{ c: 'home', p: [{ u: 'home-uuid', n: 'Home', i: [{ i: 'door', s: [['open', 'b'], ['icon', 'i'], ['temp', 'n']] }] }] }] };

/***** model *****/

test('alarmKind: the native ids and the plugin shapes n / s / b are alarmable, the rest is not', () => {
  [2, 22, 10, 21, 12, 9, 20, 24, 25].forEach((id) => assert.strictEqual(dlg.alarmKind({ id }), 'n', String(id)));
  assert.strictEqual(dlg.alarmKind({ id: 38 }), 'b');
  [0, 3, 5, 6, 11, 26, 30, 35, 45, 255].forEach((id) => assert.strictEqual(dlg.alarmKind({ id }), '', String(id)));
  const sel = (shape) => ({ id: 'p', sel: { category: 'c', item: 'i', property: 'p', shape } });
  assert.deepStrictEqual(['n', 's', 'b', 'i', 't'].map((s) => dlg.alarmKind(sel(s))), ['n', 'n', 'b', '', '']);
});

test('cleanAlarm: needs an operator, a number (booleans 0 / 1) and a signal; unknown fields drop', () => {
  assert.deepStrictEqual(dlg.cleanAlarm({ op: 'le', value: 10, vibe: true, junk: 1 }, 'n'), { op: 'le', value: 10, vibe: true });
  assert.deepStrictEqual(dlg.cleanAlarm({ op: 'gt', value: 2.5, place: 'blank', border: true, highlight: true }, 'n'),
    { op: 'gt', value: 2.5, border: true, highlight: true, place: 'blank' });
  assert.strictEqual(dlg.cleanAlarm({ op: 'le', value: 10 }, 'n'), null, 'no signal');
  assert.strictEqual(dlg.cleanAlarm({ op: 'le', value: 10, replace: 'both' }, 'n'), null, 'a bad retired replace value = no signal');
  assert.strictEqual(dlg.cleanAlarm({ op: '<', value: 10, vibe: true }, 'n'), null);
  assert.strictEqual(dlg.cleanAlarm({ op: 'le', value: null, vibe: true }, 'n'), null);
  assert.strictEqual(dlg.cleanAlarm({ op: 'le', value: '10', vibe: true }, 'n'), null);
  assert.strictEqual(dlg.cleanAlarm({ op: 'eq', value: 2, vibe: true }, 'b'), null, 'a boolean is 0 or 1');
  assert.deepStrictEqual(dlg.cleanAlarm({ op: 'eq', value: 0, vibe: true }, 'b'), { op: 'eq', value: 0, vibe: true });
  assert.strictEqual(dlg.cleanAlarm(null, 'n'), null);
  assert.strictEqual(dlg.cleanAlarm({ op: 'le', value: 1, vibe: true }, ''), null, 'not alarmable');
});

test('parseAlarmValue: decimals with a point or comma, a minus; nothing else', () => {
  assert.deepStrictEqual(['10', ' 2,5 ', '-3.25', '.5', '7.'].map(dlg.parseAlarmValue), [10, 2.5, -3.25, 0.5, 7]);
  ['', 'abc', '1e3', '1.2.3', '--1', '9999999999'].forEach((t) => assert.strictEqual(dlg.parseAlarmValue(t), null, t));
});

test('alarmSummary: "⚠≤10", booleans "⚠=Off"; none without an alarm', () => {
  assert.strictEqual(dlg.alarmSummary(w(2, 31, { op: 'le', value: 10, vibe: true })), '⚠≤10');
  assert.strictEqual(dlg.alarmSummary(w(22, 31, { op: 'lt', value: 1.5, border: true })), '⚠<1.5');
  assert.strictEqual(dlg.alarmSummary(w(38, 31, { op: 'eq', value: 0, place: 'blank' })), '⚠=Off');
  assert.strictEqual(dlg.alarmSummary(w(38, 31, { op: 'eq', value: 1, vibe: true })), '⚠=On');
  assert.strictEqual(dlg.alarmSummary(w(2)), '');
  assert.strictEqual(dlg.alarmSummary(w(30, 31, { op: 'le', value: 10, vibe: true })), '', 'a date is not alarmable');
});

/***** dialog *****/

test('dialog: a battery row: condition chips, number + unit, signals, Show; Done writes the alarm and the summary shows it', () => {
  const { m, d } = open([w(2)]);
  assert.deepStrictEqual(d.chips('aop'), ['None', '<', '≤', '=', '≥', '>']);
  assert.deepStrictEqual(d.on('aop'), ['None']);
  assert.deepStrictEqual(d.rowKeys().filter((k) => /^a/.test(k)), ['aop'], 'hidden while the condition is none');
  d.tap('aop', '≤');
  assert.deepStrictEqual(d.rowKeys().filter((k) => /^a/.test(k)), ['aop', 'aval', 'asig', 'arep', 'aclear']);
  assert.strictEqual(d.overlay.querySelector('.wd-unit').textContent, '%');
  assert.strictEqual(d.overlay.querySelector('.wd-alarm-val').getAttribute('inputmode'), 'decimal');
  assert.deepStrictEqual(d.chips('asig'), ['Border', 'Vibrate', 'Highlight']);
  assert.deepStrictEqual(d.chips('arep'), ['Always', 'Blank until alarm', 'Hidden until alarm', 'Replaces above on alarm']);
  assert.deepStrictEqual(d.on('arep'), ['Always']);
  assert.ok(d.doneDisabled() && /number/.test(d.note()), 'no number yet');
  typeValue(d, '10');
  assert.ok(d.doneDisabled() && /signal/.test(d.note()), 'a number but no signal');
  d.tap('asig', 'Vibrate');
  assert.ok(!d.doneDisabled());
  d.tap('arep', 'Blank until alarm');
  assert.deepStrictEqual(d.on('arep'), ['Blank until alarm']);
  assert.strictEqual(d.overlay.querySelector('.wd-alarm-val').value, '10', 'the typed text survives a chip tap');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].alarm, { op: 'le', value: 10, vibe: true, place: 'blank' });
  assert.ok(/⚠≤10/.test(m.label(0)), m.label(0));
  assert.ok(m.root.querySelector('.wl-alm'));
});

test('dialog: reopening shows the saved alarm; condition none removes it; Show is single-choice, signals multi', () => {
  const { m, d } = open([w(2, 31, { op: 'ge', value: 80, border: true, highlight: true, place: 'blank' })]);
  assert.deepStrictEqual(d.on('aop'), ['≥']);
  assert.strictEqual(d.overlay.querySelector('.wd-alarm-val').value, '80');
  assert.deepStrictEqual(d.on('asig'), ['Border', 'Highlight']);
  assert.deepStrictEqual(d.on('arep'), ['Blank until alarm']);
  d.tap('arep', 'Always');
  assert.deepStrictEqual(d.on('arep'), ['Always']);
  d.tap('asig', 'Border');
  assert.deepStrictEqual(d.on('asig'), ['Highlight']);
  d.tap('aop', 'None');
  assert.deepStrictEqual(d.rowKeys().filter((k) => /^a/.test(k)), ['aop']);
  d.done().click();
  assert.strictEqual(m.value()[0].alarm, undefined);
  assert.ok(!m.root.querySelector('.wl-alm'));
});

test('dialog: decimals are accepted (comma too); garbage keeps Done disabled', () => {
  const { m, d } = open([w(22)]);
  d.tap('aop', '<');
  d.tap('asig', 'Border');
  assert.strictEqual(d.overlay.querySelector('.wd-unit').textContent, 'days');
  typeValue(d, '1,5');
  assert.ok(!d.doneDisabled());
  typeValue(d, 'abc');
  assert.ok(d.doneDisabled());
  typeValue(d, '2.25');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].alarm, { op: 'lt', value: 2.25, border: true });
});

test('dialog: units per native reading', () => {
  const unit = (id) => { const { d } = open([w(id)]); d.tap('aop', '=') ; return d.overlay.querySelector('.wd-unit').textContent; };
  assert.deepStrictEqual([10, 21, 12, 9, 20, 24, 25].map(unit), ['steps', 'km / mi (as shown)', 'bpm', 'h', 'h', 'h', 'h']);
});

test('dialog: a boolean (Bluetooth 38) gets On / Off chips instead of the number', () => {
  const { m, d } = open([w(38)]);
  d.tap('aop', '=');
  assert.deepStrictEqual(d.rowKeys().filter((k) => /^a/.test(k)), ['aop', 'abool', 'asig', 'arep', 'aclear']);
  assert.strictEqual(d.overlay.querySelector('.wd-alarm-val'), null);
  assert.deepStrictEqual(d.chips('abool'), ['Off', 'On']);
  assert.deepStrictEqual(d.on('abool'), ['Off'], 'Off (0) is the default');
  d.tap('asig', 'Vibrate');
  d.tap('arep', 'Blank until alarm');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].alarm, { op: 'eq', value: 0, vibe: true, place: 'blank' });
  assert.ok(/⚠=Off/.test(m.label(0)));
  const d2 = m.open(0);
  d2.tap('abool', 'On');
  d2.done().click();
  assert.strictEqual(m.value()[0].alarm.value, 1);
});

test('dialog: no alarm block for non-alarmable widgets, Empty, a rotating group or a member of one', () => {
  const { d } = open([w(30)]);
  assert.ok(d.rowKeys().indexOf('aop') === -1, 'a date');
  d.pick('EMPTY');
  assert.ok(d.rowKeys().indexOf('aop') === -1, 'Empty');
  const m = mount([{ rotating: true, interval: 3, members: [w(2), w(10)] }], { catalogue: SAMPLE_CATALOGUE });
  assert.ok(m.openMember(0, 0).rowKeys().indexOf('aop') === -1, 'a member');
  m.openMember(0, 0).cancel();
});

test('dialog: choosing another widget starts without the alarm (its unit would not match)', () => {
  const { m, d } = open([w(2, 31, { op: 'le', value: 10, vibe: true })]);
  d.pick('HEALTH steps');
  assert.deepStrictEqual(d.on('aop'), ['None']);
  d.tap('aop', '>');
  d.tap('asig', 'Border');
  typeValue(d, '9000');
  d.pick('DATE d.m.');
  d.done().click();
  assert.strictEqual(m.value()[0].alarm, undefined, 'a non-alarmable widget drops the alarm');
});

test('dialog: plugin rows: n and s readings and booleans are alarmable, icons and timestamps are not; the unit is not known', () => {
  const sel = (property, shape, extra) => Object.assign({ plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property, shape }, extra || {});
  const { m, d } = open([{ id: 'p', sel: sel('temperature', 'n'), ident: 'unit', font: 31 }]);
  assert.ok(d.rowKeys().indexOf('aop') !== -1);
  d.tap('aop', '≤');
  assert.strictEqual(d.overlay.querySelector('.wd-unit'), null, 'the catalogue has no units');
  d.tap('asig', 'Highlight');
  typeValue(d, '-5');
  d.tap('reading', 'Condition: Icon');
  assert.ok(d.rowKeys().indexOf('aop') === -1, 'an icon reading has no alarm');
  d.tap('reading', 'High');
  assert.deepStrictEqual(d.on('aop'), ['None'], 'the alarm was dropped with the icon');
  d.cancel();
  const o = open([{ id: 'p', sel: sel('hourly_temperature', 's', { stat: { fn: 'hi', hours: 12 } }), ident: 'unit', font: 31 }]);
  assert.ok(o.d.rowKeys().indexOf('aop') !== -1, 'a series statistic');
  o.d.cancel();
  const t = open([{ id: 'p', sel: { plugin: 'cal-uuid', category: 'calendar', item: 'event', property: 'starts_at', shape: 't' }, ident: 'unit', font: 31 }]);
  assert.ok(t.d.rowKeys().indexOf('aop') === -1, 'a timestamp');
  t.d.cancel();
  const b = open([{ id: 'p', sel: { plugin: 'home-uuid', category: 'home', item: 'door', property: 'open', shape: 'b' }, ident: 'none', font: 31 }], { catalogue: BOOL_CAT });
  b.d.tap('aop', '=');
  assert.deepStrictEqual(b.d.chips('abool'), ['Off', 'On']);
  b.d.tap('abool', 'On');
  b.d.tap('asig', 'Vibrate');
  b.d.done().click();
  assert.deepStrictEqual(b.m.value()[0].alarm, { op: 'eq', value: 1, vibe: true });
  const b2 = b.m.open(0);
  b2.tap('reading', 'Temp');   // boolean -> number: a different kind, the alarm is dropped
  assert.deepStrictEqual(b2.on('aop'), ['None']);
  b2.cancel();
});

test('component value: members and non-alarmable rows carry no alarm, whatever was stored', () => {
  const a = { op: 'le', value: 10, vibe: true };
  const m = mount([w(2, 31, a), w(30, 31, a), { rotating: true, interval: 3, members: [w(2, 31, a), w(10, 31, a)] },
    w(38, 31, { op: 'eq', value: 0, place: 'blank' }), w(2, 31, { op: 'le', value: 10 })], { catalogue: SAMPLE_CATALOGUE });
  const v = m.value();
  assert.deepStrictEqual(v[0].alarm, a);
  assert.strictEqual(v[1].alarm, undefined);
  assert.strictEqual(v[2].members[0].alarm, undefined);
  assert.strictEqual(v[2].members[1].alarm, undefined);
  assert.deepStrictEqual(v[3].alarm, { op: 'eq', value: 0, place: 'blank' });
  assert.strictEqual(v[4].alarm, undefined, 'an alarm without a signal is dropped');
});

test('row summary: the marker sits in the label, which wraps to as many lines as it needs', () => {
  const m = mount([w(2, 31, { op: 'le', value: 10, vibe: true })], { catalogue: SAMPLE_CATALOGUE });
  const lbl = m.root.querySelector('.wl-lbl');
  assert.ok(lbl.querySelector('.wl-alm') && /BATTERY percentage\s+⚠≤10/.test(lbl.textContent), lbl.textContent);
  const { component } = require('./widget_list_harness');
  assert.doesNotMatch(component.style, /\.wl-lbl\{[^}]*line-clamp/);   // no ellipsis: the row grows
});

/***** WidgetAlarms bytes *****/

// What the watch does with a list payload (WidgetList_parse): the slots, a rotating group as one.
function parseSlots(p) {
  const out = [];
  for (let i = 0; i < p.length;) {
    if (p[i] === 255) { out.push({ ids: p.slice(i + 3, i + 3 + 2 * p[i + 1]).filter((_, k) => k % 2 === 0) }); i += 3 + 2 * p[i + 1]; }
    else { out.push({ ids: [p[i]] }); i += 2; }
  }
  return out;
}
function records(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 8) {
    const milli = (bytes[i + 3] | (bytes[i + 4] << 8) | (bytes[i + 5] << 16) | (bytes[i + 6] << 24));
    out.push({ list: bytes[i], slot: bytes[i + 1], op: bytes[i + 2] >> 5, sig: bytes[i + 2] & 31, milli });
  }
  return out;
}

test('widgetAlarmsToPayload: 8-byte records, op / signal bits, milli-units little-endian', () => {
  const b = widgetAlarmsToPayload([[w(2, 31, { op: 'le', value: 10, border: true, vibe: true, highlight: true, place: 'blank' })], [], []]);
  assert.deepStrictEqual(b, [0, 0, (1 << 5) | 1 | 2 | 4 | 8, 0x10, 0x27, 0, 0, 0]);   // 10000 = 0x2710; clear 0 = Never
  const e = widgetAlarmsToPayload([[], [w(22, 31, { op: 'lt', value: 1.5, place: 'blank' })], [w(38, 31, { op: 'eq', value: 0, vibe: true })]]);
  assert.deepStrictEqual(records(e), [{ list: 1, slot: 0, op: 0, sig: 4, milli: 1500 }, { list: 2, slot: 0, op: 2, sig: 2, milli: 0 }]);
  const neg = records(widgetAlarmsToPayload([[w(12, 31, { op: 'gt', value: -2.5, border: true })], [], []]));
  assert.deepStrictEqual(neg, [{ list: 0, slot: 0, op: 4, sig: 1, milli: -2500 }]);
  const ops = ['lt', 'le', 'eq', 'ge', 'gt'].map((op) => records(widgetAlarmsToPayload([[w(10, 31, { op, value: 1, vibe: true })], [], []]))[0].op);
  assert.deepStrictEqual(ops, [0, 1, 2, 3, 4]);
});

test('clear after: wire byte, cleaner, dialog dropdown, apply, summary', () => {
  const al = { op: 'le', value: 10, vibe: true };
  assert.deepStrictEqual(widgetAlarmsToPayload([[w(2, 31, { ...al, clear: 10 })], [], []]).slice(7), [10]);
  assert.strictEqual(widgetAlarmsToPayload([[w(2, 31, { ...al, clear: 999 })], [], []])[7], 240, 'clamped');
  assert.strictEqual(widgetAlarmsToPayload([[w(2, 31, al)], [], []])[7], 0, 'absent = Never');
  assert.strictEqual(dlg.cleanAlarm({ ...al, clear: 5 }, 'n').clear, 5);
  assert.strictEqual(dlg.cleanAlarm({ ...al, clear: 0 }, 'n').clear, undefined);
  assert.strictEqual(dlg.cleanAlarm({ ...al, clear: 'x' }, 'n').clear, undefined);
  assert.strictEqual(dlg.cleanAlarm({ ...al, clear: 1000 }, 'n').clear, 240);
  assert.strictEqual(dlg.alarmSummary(w(2, 31, { ...al, clear: 10 })), '⚠≤10 ⏱10m');
  assert.strictEqual(dlg.alarmSummary(w(2, 31, { ...al, clear: 120 })), '⚠≤10 ⏱2h');
  const row = w(2, 31, al);
  const dd = (r) => dlg.alarmRows(r, '10').find((x) => x.key === 'aclear');
  assert.strictEqual(dd(row).kind, 'dropdown');
  assert.deepStrictEqual(dd(row).options.map((o) => o.value), ['0', '1', '2', '5', '10', '15', '30', '60', '120', '240']);
  assert.ok(dd(row).options[0].on && dd(row).options[0].label === 'Never');
  const r2 = dlg.applyDetail(row, 'aclear', '15', null);
  assert.strictEqual(r2.alarm.clear, 15);
  assert.ok(dd(r2).options.find((o) => o.value === '15').on);
  assert.strictEqual(dlg.applyDetail(r2, 'aclear', '0', null).alarm.clear, undefined);
  assert.strictEqual(dd(w(2, 31, { ...al, clear: 7 })).options.find((o) => o.value === '7').on, true, 'odd stored value listed');
});

test('widgetAlarmsToPayload: the value is rounded to milli-units and clamped to int32', () => {
  const m = (value) => records(widgetAlarmsToPayload([[w(10, 31, { op: 'ge', value, vibe: true })], [], []]))[0].milli;
  assert.strictEqual(m(0.0004), 0);
  assert.strictEqual(m(0.0006), 1);
  assert.strictEqual(m(2147483.647), 2147483647);
  assert.strictEqual(m(-2147483.647), -2147483647);
  assert.strictEqual(widgetAlarmsToPayload([[w(10, 31, { op: 'ge', value: 3e9, vibe: true })], [], []]).length, 0, 'out of the int32 range: no alarm');
});

test('widgetAlarmsToPayload: the slot index is the position in the SANITIZED payload (groups one slot, empties count, invalid rows and a capped tail vanish)', () => {
  const a = (op, v) => ({ op, value: v, vibe: true });
  const list = [
    w(30),                                                            // slot 0
    { id: 99, ident: 'icon', font: 31, alarm: a('le', 1) },           // invalid id: dropped, takes no slot
    w(0),                                                             // slot 1 (Empty counts)
    w(2, 31, a('le', 10)),                                            // slot 2 <- record
    { rotating: true, interval: 3, members: [w(2, 31, a('le', 5)), w(10)] },   // slot 3: a group, no record
    { rotating: true, interval: 3, members: [] },                     // empty group: no slot
    w(10, 31, a('ge', 8000)),                                         // slot 4 <- record
    w(3, 31, a('le', 1)),                                             // slot 5: alt time is not alarmable
  ];
  const lists = [[], list, []];
  const payload = widgetListToPayload(list);
  const slots = parseSlots(payload);
  assert.deepStrictEqual(slots.map((s) => s.ids), [[30], [0], [2], [2, 10], [10], [3]]);
  const recs = records(widgetAlarmsToPayload(lists));
  assert.deepStrictEqual(recs.map((r) => [r.list, r.slot, r.milli]), [[1, 2, 10000], [1, 4, 8000000]]);
  recs.forEach((r) => assert.ok(slots[r.slot].ids.length === 1 && [2, 10].indexOf(slots[r.slot].ids[0]) !== -1, 'each record points at its own widget'));
});

test('widgetAlarmsToPayload: rows past the 64-byte list cap have no record (the watch never sees them)', () => {
  const list = [];
  for (let i = 0; i < 40; i++) { list.push(w(2, 31, { op: 'le', value: i, vibe: true })); }
  const recs = records(widgetAlarmsToPayload([list, [], []]));
  assert.strictEqual(widgetListToPayload(list).length, 64);
  assert.strictEqual(recs.length, 32);
  assert.deepStrictEqual(recs.map((r) => r.slot), Array.from({ length: 32 }, (_, i) => i));
});

test('widgetAlarmsToPayload: at most 48 records (3 lists x 16 slots)', () => {
  const list = []; for (let i = 0; i < 16; i++) { list.push(w(2, 31, { op: 'le', value: 1, vibe: true })); }
  assert.strictEqual(widgetAlarmsToPayload([list, list, list]).length, 48 * 8);
});

test('applyWidgetLists: WidgetAlarms follows the allocation (plugin rows keep their alarm via the new id); none = no key', () => {
  const sel = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' };
  const icon = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'condition', shape: 'i' };
  const settings = {
    WidgetListCenter: [w(2, 31, { op: 'le', value: 10, vibe: true })],
    WidgetList: [w(0), { id: 'p', sel, ident: 'unit', font: 31, alarm: { op: 'lt', value: -10, border: true } },
      { id: 'p', sel: icon, ident: 'iconly', font: 31, alarm: { op: 'lt', value: 1, border: true } }, w(38, 31, { op: 'eq', value: 0, place: 'blank' })],
    WidgetListRight: [],
  };
  const r = applyWidgetLists(settings, memStore());
  const recs = records(r.dict.WidgetAlarms);
  assert.deepStrictEqual(recs.map((x) => [x.list, x.slot, x.op, x.sig, x.milli]), [[0, 0, 1, 2, 10000], [1, 1, 0, 1, -10000], [1, 3, 2, 4, 0]]);
  assert.deepStrictEqual(parseSlots(r.dict.SettingWidgetList).map((s) => s.ids[0]), [0, 144, 145, 38], 'the slots the records point at');
  const none = applyWidgetLists({ WidgetListCenter: [w(2)], WidgetList: [w(10)], WidgetListRight: [] }, memStore());
  assert.strictEqual(none.dict.WidgetAlarms, undefined);
});

test('cleanAlarm: place blank / hidden / replace kept; show: "alarm" and the retired replace field migrate to place "blank", idempotently', () => {
  ['blank', 'hidden', 'replace'].forEach((p) => {
    assert.deepStrictEqual(dlg.cleanAlarm({ op: 'eq', value: 0, place: p }, 'b'), { op: 'eq', value: 0, place: p });
  });
  assert.deepStrictEqual(dlg.cleanAlarm({ op: 'eq', value: 0, vibe: true, place: 'sideways' }, 'b'), { op: 'eq', value: 0, vibe: true }, 'unknown = Always');
  const emp = dlg.cleanAlarm({ op: 'eq', value: 0, replace: 'empty', vibe: true }, 'b');
  assert.deepStrictEqual(emp, { op: 'eq', value: 0, vibe: true, place: 'blank' });
  assert.deepStrictEqual(dlg.cleanAlarm(emp, 'b'), emp, 'idempotent');
  assert.ok(!('replace' in emp) && !('show' in emp));
  const sh = dlg.cleanAlarm({ op: 'eq', value: 0, show: 'alarm' }, 'b');
  assert.deepStrictEqual(sh, { op: 'eq', value: 0, place: 'blank' });
  assert.deepStrictEqual(dlg.cleanAlarm(sh, 'b'), sh);
  assert.deepStrictEqual(dlg.cleanAlarm({ op: 'eq', value: 0, replace: 'widget' }, 'b'), { op: 'eq', value: 0, place: 'blank' });
  assert.deepStrictEqual(dlg.cleanAlarm({ op: 'eq', value: 0, vibe: true, show: 'always' }, 'b'), { op: 'eq', value: 0, vibe: true });
  assert.strictEqual(dlg.cleanAlarm({ op: 'le', value: 10, replace: 'both' }, 'n'), null);
});

test('payload: the placement is bits 2 and 4 of the signals byte (Always 0, Blank 4, Hidden 16, Replace 20); old show / replace rows read as Blank', () => {
  const sig = (a) => widgetAlarmsToPayload([[w(2, 31, Object.assign({ op: 'le', value: 10, vibe: true }, a))], [], []])[2] & 31;
  assert.strictEqual(sig({}), 2);
  assert.strictEqual(sig({ place: 'blank' }), 2 | 4);
  assert.strictEqual(sig({ place: 'hidden' }), 2 | 16);
  assert.strictEqual(sig({ place: 'replace' }), 2 | 20);
  assert.strictEqual(sig({ place: 'replace', border: true, highlight: true }), 1 | 2 | 8 | 20);
  assert.strictEqual(sig({ show: 'alarm' }), 2 | 4);
  assert.strictEqual(sig({ replace: 'widget' }), 2 | 4, 'never bit 16 alone');
});

test('dialog: the Placement row has four chips and a hint per choice (none for Always); picking one stores place, Always clears it', () => {
  const hint = (place) => dlg.alarmRows(w(38, 31, Object.assign({ op: 'eq', value: 0, vibe: true }, place ? { place } : {})), '').filter((r) => r.key === 'arep')[0];
  const row = hint('blank');
  assert.strictEqual(row.label, 'Placement');
  assert.deepStrictEqual(row.chips.map((c) => c.label), ['Always', 'Blank until alarm', 'Hidden until alarm', 'Replaces above on alarm']);
  assert.strictEqual(hint('blank').hint, 'Keeps its place; blank until the alarm is on.');
  assert.strictEqual(hint('hidden').hint, 'Takes no space until the alarm is on; the column re-flows.');
  assert.strictEqual(hint('replace').hint, 'Shown in the slot of the widget above while the alarm is on; several rotate each minute.');
  assert.strictEqual(hint('').hint, '');
  const { m, d } = open([w(38, 31, { op: 'eq', value: 0, vibe: true, replace: 'empty' })]);
  assert.deepStrictEqual(d.on('arep'), ['Blank until alarm'], 'a stored replace shows as Blank until alarm');
  d.tap('arep', 'Replaces above on alarm');
  assert.deepStrictEqual(d.on('arep'), ['Replaces above on alarm']);
  d.tap('arep', 'Hidden until alarm');
  d.tap('arep', 'Always');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].alarm, { op: 'eq', value: 0, vibe: true });
  const r2 = open([w(38, 31, { op: 'eq', value: 0, vibe: true })]);
  r2.d.tap('arep', 'Hidden until alarm');
  r2.d.done().click();
  assert.deepStrictEqual(r2.m.value()[0].alarm, { op: 'eq', value: 0, vibe: true, place: 'hidden' });
});
