// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// "Later days" of a timestamp reading: what a time on a later day than today shows. Weekday + time (default, mark "T"),
// "H:MM+" (mark "U") or date + time (marks "a".."j" = the DATE widget id 26..34, 45). Wire, selection, dialog, preview.
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/pkjs/plugins_parse');
const dlg = require('../src/pkjs/config_widget_dialog');
const { toStoredSelection, allocatePluginSlots } = require('../src/pkjs/plugin_slots_alloc');
const { faceValue, faceSelKey } = require('../src/pkjs/face_values');
const { mount } = require('./widget_list_harness');

const SEL = { plugin: 'C', category: 'calendar', item: 'event', property: 'starts_at', shape: 't' };
const env = (v) => ({ instances: [{ instanceId: '1', properties: { starts_at: { timestamp: { value: v } } } }] });
const NOW = new Date(2026, 11, 3, 14, 5, 9);   // Thu 3 Dec 2026
const O24 = { hour12: false, lang: 0, defaultFont: 7 };

test('timestampValue: the mark is the first byte, always at most 11 bytes', () => {
  assert.strictEqual(P.timestampValue(1781787680), 'T1781787680');
  assert.strictEqual(P.timestampValue(1781787680, P.LATER_PLUS), 'U1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 26), 'a1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 27), 'b1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 28), 'c1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 33), 'h1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 34), 'i1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 45), 'j1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 99), 'T1781787680', 'unknown: default');
  assert.strictEqual(P.timestampValue(NaN, 26), '--');
  [undefined, 1, 26, 27, 28, 33].forEach((l) => assert.ok(Buffer.byteLength(P.timestampValue(9999999999, l)) <= 11));
});

test('textValue never yields a timestamp mark', () => {
  assert.strictEqual(P.textValue('U123'), 'U123 ');
  assert.strictEqual(P.textValue('a1781787680'), 'a178178768 ');
  assert.strictEqual(P.textValue('k123'), 'k123');
});

test('selection: later kept on timestamps only, only the offered values, in the stored form and the slot identity', () => {
  assert.strictEqual(dlg.cleanSel(SEL).later, undefined);
  assert.strictEqual(dlg.cleanSel(Object.assign({ later: 1 }, SEL)).later, 1);
  assert.strictEqual(dlg.cleanSel(Object.assign({ later: 33 }, SEL)).later, 33);
  assert.strictEqual(dlg.cleanSel(Object.assign({ later: 0 }, SEL)).later, undefined, '0 = default');
  assert.strictEqual(dlg.cleanSel(Object.assign({ later: 34 }, SEL)).later, undefined, 'not offered');
  assert.strictEqual(dlg.cleanSel(Object.assign({ later: 1 }, SEL, { shape: 'n' })).later, undefined);
  const a = dlg.cleanSel(Object.assign({ later: 1 }, SEL));
  assert.notStrictEqual(dlg.selKey(a), dlg.selKey(dlg.cleanSel(SEL)));
  assert.strictEqual(toStoredSelection(a).later, 1);
  assert.strictEqual(toStoredSelection(dlg.cleanSel(SEL)).later, undefined);
  assert.strictEqual(P.normalizeSelection(Object.assign({ later: 26 }, SEL)).later, 26);
  assert.strictEqual(P.normalizeSelection(SEL).later, undefined, 'old selections: weekday');
  assert.strictEqual(P.normalizeSelection(Object.assign({ later: 5 }, SEL)).later, undefined);
  assert.strictEqual(P.normalizeSelection(Object.assign({ later: 1 }, SEL, { shape: undefined })).later, undefined);
  const al = allocatePluginSlots([[{ id: 'p', sel: a, ident: 'none', font: 31 }, { id: 'p', sel: dlg.cleanSel(SEL), ident: 'none', font: 31 }], [], []], []);
  assert.strictEqual(al.selections.length, 2);
});

test('resultFor: the mark follows sel.later; an all-day event is unaffected', () => {
  const r = (extra, e) => P.resultFor(0, P.normalizeSelection(Object.assign({}, SEL, extra)), e || env(1781787680));
  assert.strictEqual(r({}).value, 'T1781787680');
  assert.strictEqual(r({ later: 1 }).value, 'U1781787680');
  assert.strictEqual(r({ later: 27 }).value, 'b1781787680');
  const day = Date.UTC(2026, 11, 6) / 1000;
  const allDay = { instances: [{ instanceId: '1', properties: { starts_at: { timestamp: { value: day } }, all_day: { boolean: { value: true } } } }] };
  assert.strictEqual(r({ later: 1 }, allDay).value, 'D2620261206');
});

test('dialog: "Later days" row for every timestamp reading; default weekday + time', () => {
  const CAT = { v: 2, c: [{ c: 'calendar', p: [{ u: 'C', n: 'Calendar', i: [{ i: 'event', s: [['starts_at', 't'], ['title', 'x']] }] }] }] };
  const row = { id: 'p', sel: Object.assign({}, SEL), ident: 'none', font: 31 };
  const rr = dlg.pluginDetailRows(row, CAT).filter((x) => x.key === 'later')[0];
  assert.ok(rr);
  assert.strictEqual(rr.label, 'Later days');
  assert.deepStrictEqual(rr.options.map((o) => o.label), ['Weekday + time', 'Time +', 'd.m. + time', 'dd.mm. + time', 'dd.mm + time', 'dd mon + time']);
  assert.deepStrictEqual(rr.options.filter((o) => o.on).map((o) => o.label), ['Weekday + time']);
  assert.strictEqual(dlg.pluginDetailRows(Object.assign({}, row, { sel: Object.assign({}, SEL, { shape: 'x' }) }), CAT).filter((x) => x.key === 'later').length, 0);
  const set = dlg.applyDetail(row, 'later', '1', CAT);
  assert.strictEqual(set.sel.later, 1);
  assert.deepStrictEqual(dlg.pluginDetailRows(set, CAT).filter((x) => x.key === 'later')[0].options.filter((o) => o.on).map((o) => o.label), ['Time +']);
  assert.strictEqual(dlg.applyDetail(set, 'later', '0', CAT).sel.later, undefined);
  assert.strictEqual(dlg.applyDetail(set, 'later', '34', CAT).sel.later, undefined);
  assert.strictEqual(dlg.applyDetail(set, 'shape', 'x', CAT).sel.later, undefined, 'leaving the timestamp shape drops it');
  const m = mount([{ id: 'p', sel: Object.assign({}, SEL), ident: 'none', font: 31 }], { catalogue: CAT });
  const d = m.open(0);
  assert.deepStrictEqual(d.on('later'), ['Weekday + time']);
  d.tap('later', 'dd mon + time');
  d.done().click();
  assert.strictEqual(m.value()[0].sel.later, 33);
});

test('face preview and Now line: the mark picks the later-day format (language tables), today stays H:MM', () => {
  const show = (later, d, o) => {
    const row = { id: 'p', sel: dlg.cleanSel(Object.assign({ later }, SEL)), ident: 'none', font: 31 };
    const key = faceSelKey(row, { defaultFont: 7 });
    assert.strictEqual(key, dlg.selKey(dlg.placedSel(row, 7)));
    const cat = { lv: { [key]: { value: P.timestampValue(d.getTime() / 1000, row.sel.later), unit: '' } } };
    return faceValue(row, NOW, o || O24, cat).value;
  };
  const mon = new Date(2026, 11, 7, 9, 30), tue = new Date(2026, 11, 8, 21, 30), today = new Date(2026, 11, 3, 9, 30);
  assert.strictEqual(show(undefined, mon), 'Mon 9:30');
  assert.strictEqual(show(undefined, today), '9:30');
  assert.strictEqual(show(1, mon), '9:30+');
  assert.strictEqual(show(1, today), '9:30');
  assert.strictEqual(show(26, tue), '8.12. 21:30');
  assert.strictEqual(show(26, tue, Object.assign({}, O24, { hour12: true })), '8.12. 9:30');
  assert.strictEqual(show(27, mon), '07.12. 9:30');
  assert.strictEqual(show(28, mon), '07.12 9:30');
  assert.strictEqual(show(33, mon), '07 Dec 9:30');
  assert.strictEqual(show(26, today), '9:30');
  assert.strictEqual(show(undefined, mon, Object.assign({}, O24, { lang: 17 })), 'Пн 9:30');
  const row = { id: 'p', sel: dlg.cleanSel(SEL), ident: 'none', font: 31 };
  const key = dlg.selKey(dlg.placedSel(row, 7));
  const cat = { lv: { [key]: { value: 'T' + Math.floor(mon.getTime() / 1000), unit: '' } } };
  assert.strictEqual(dlg.nowText(row, cat, 7, (r) => faceValue(r, NOW, O24, cat)), 'Now: Mon 9:30');
});
