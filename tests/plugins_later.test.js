// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// "Later days" of a timestamp reading: what a time on a later day than today shows. Weekday + time (default, mark "T"),
// "H:MM+" (mark "U") date + time (marks "a".."m") or the date alone (marks "n".."z"); the letter is the index of sel.dfmt in the date ids
// 26..34, 45..48. Wire, selection (and the migration of the first form), dialog, preview.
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
  assert.strictEqual(P.timestampValue(1781787680, 'plus'), 'U1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'plus', 33), 'U1781787680', 'the date format does not matter');
  assert.strictEqual(P.timestampValue(1781787680, 'dt'), 'a1781787680', 'default d.m.');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 26), 'a1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 27), 'b1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 33), 'h1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 34), 'i1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 45), 'j1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 46), 'k1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 47), 'l1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 48), 'm1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 49), 'n1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 50), 'o1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 51), 'p1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 52), 'q1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 53), 'r1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'd'), 'A1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'd', 26), 'A1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'd', 28), 'C1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'd', 29), 'E1781787680', 'D is the all-day mark: skipped');
  assert.strictEqual(P.timestampValue(1781787680, 'd', 33), 'I1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'd', 34), 'J1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'd', 45), 'K1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'd', 48), 'N1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'd', 49), 'O1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'd', 53), 'S1781787680');
  assert.strictEqual(P.timestampValue(1781787680, 'x'), 'T1781787680', 'unknown mode: default');
  assert.strictEqual(P.timestampValue(1781787680, 'dt', 99), 'a1781787680', 'unknown format: d.m.');
  assert.strictEqual(P.timestampValue(NaN, 'dt', 26), '--');
  // every mode x every date format: a distinct mark, one byte + the epoch, never colliding with the all-day "D" or the icon "@"
  const marks = new Set();
  [undefined, 'plus', 'dt', 'd'].forEach((l) => P.DATE_IDS.forEach((f) => {
    const v = P.timestampValue(9999999999, l, f);
    assert.ok(Buffer.byteLength(v) <= 11);
    assert.ok(/^[TUa-rABCE-S]9999999999$/.test(v));
    if (l === 'dt' || l === 'd') { marks.add(v[0]); }
  }));
  assert.strictEqual(P.DATE_IDS.length, 18);
  assert.strictEqual(marks.size, 36, '18 formats x (date + time, date), each mark once');
  ['T', 'U', 'D', '@'].forEach((c) => assert.ok(!marks.has(c), c + ' is not a date mark'));
});

test('textValue never yields a timestamp mark', () => {
  assert.strictEqual(P.textValue('U123'), 'U123 ');
  assert.strictEqual(P.textValue('a1781787680'), 'a178178768 ');
  assert.strictEqual(P.textValue('r123'), 'r123 ');
  assert.strictEqual(P.textValue('z123'), 'z123', 'z is no mark');
  assert.strictEqual(P.textValue('n1781787680'), 'n178178768 ');
  assert.strictEqual(P.textValue('A123'), 'A123 ');
  assert.strictEqual(P.textValue('S1781787680'), 'S178178768 ');
  assert.strictEqual(P.textValue('T5'), 'T5 ');
  assert.strictEqual(P.textValue('V123'), 'V123');
  assert.strictEqual(P.textValue('k12x'), 'k12x');
});

test('selection: later kept on timestamps only, only the modes, in the stored form and the slot identity', () => {
  assert.strictEqual(dlg.cleanSel(SEL).later, undefined);
  ['plus', 'dt', 'd'].forEach((m) => assert.strictEqual(dlg.cleanSel(Object.assign({ later: m }, SEL)).later, m));
  assert.strictEqual(dlg.cleanSel(Object.assign({ later: 'wd' }, SEL)).later, undefined, 'wd = default');
  assert.strictEqual(dlg.cleanSel(Object.assign({ later: 'x' }, SEL)).later, undefined, 'not a mode');
  assert.strictEqual(dlg.cleanSel(Object.assign({ later: 34 }, SEL)).later, undefined, 'not an old value');
  assert.strictEqual(dlg.cleanSel(Object.assign({ later: 'plus' }, SEL, { shape: 'n' })).later, undefined);
  assert.strictEqual(dlg.cleanSel(Object.assign({ later: 'dt', dfmt: 46 }, SEL)).dfmt, 46, 'the date format is shared with the all-day date');
  const a = dlg.cleanSel(Object.assign({ later: 'plus' }, SEL));
  assert.notStrictEqual(dlg.selKey(a), dlg.selKey(dlg.cleanSel(SEL)));
  assert.notStrictEqual(dlg.selKey(dlg.cleanSel(Object.assign({ later: 'dt' }, SEL))), dlg.selKey(dlg.cleanSel(Object.assign({ later: 'd' }, SEL))));
  assert.strictEqual(toStoredSelection(a).later, 'plus');
  assert.strictEqual(toStoredSelection(dlg.cleanSel(SEL)).later, undefined);
  assert.strictEqual(P.normalizeSelection(Object.assign({ later: 'd', dfmt: 33 }, SEL)).later, 'd');
  assert.strictEqual(P.normalizeSelection(Object.assign({ later: 'd', dfmt: 33 }, SEL)).dfmt, 33);
  assert.strictEqual(P.normalizeSelection(SEL).later, undefined, 'old selections: weekday');
  assert.strictEqual(P.normalizeSelection(Object.assign({ later: 'x' }, SEL)).later, undefined);
  assert.strictEqual(P.normalizeSelection(Object.assign({ later: 'plus' }, SEL, { shape: undefined })).later, undefined);
  const al = allocatePluginSlots([[{ id: 'p', sel: a, ident: 'none', font: 31 }, { id: 'p', sel: dlg.cleanSel(SEL), ident: 'none', font: 31 }], [], []], []);
  assert.strictEqual(al.selections.length, 2);
});

test('selection: the first form (numbers 1, 26, 27, 28, 33) migrates, in the dialog and on the phone', () => {
  const both = (raw) => [dlg.cleanSel(Object.assign({}, SEL, raw)), P.normalizeSelection(Object.assign({}, SEL, raw))];
  both({ later: 1 }).forEach((s) => { assert.strictEqual(s.later, 'plus'); assert.strictEqual(s.dfmt, undefined); });
  both({ later: '1' }).forEach((s) => assert.strictEqual(s.later, 'plus'));
  both({ later: 27 }).forEach((s) => { assert.strictEqual(s.later, 'dt'); assert.strictEqual(s.dfmt, 27); });
  both({ later: 28 }).forEach((s) => { assert.strictEqual(s.later, 'dt'); assert.strictEqual(s.dfmt, 28); });
  both({ later: 33 }).forEach((s) => { assert.strictEqual(s.later, 'dt'); assert.strictEqual(s.dfmt, 33); });
  both({ later: 26 }).forEach((s) => { assert.strictEqual(s.later, 'dt'); assert.strictEqual(s.dfmt, undefined, 'd.m. is the default format'); });
  both({ later: 33, dfmt: 34 }).forEach((s) => assert.strictEqual(s.dfmt, 33, 'the later-day format wins'));
  both({ later: 1, dfmt: 34 }).forEach((s) => assert.strictEqual(s.dfmt, 34, 'plus keeps the all-day format'));
  both({ later: 99 }).forEach((s) => assert.strictEqual(s.later, undefined));
});

test('resultFor: the mark follows sel.later and sel.dfmt; an all-day event is unaffected', () => {
  const r = (extra, e) => P.resultFor(0, P.normalizeSelection(Object.assign({}, SEL, extra)), e || env(1781787680));
  assert.strictEqual(r({}).value, 'T1781787680');
  assert.strictEqual(r({ later: 'plus' }).value, 'U1781787680');
  assert.strictEqual(r({ later: 'dt' }).value, 'a1781787680');
  assert.strictEqual(r({ later: 'dt', dfmt: 27 }).value, 'b1781787680');
  assert.strictEqual(r({ later: 'd', dfmt: 46 }).value, 'L1781787680');
  assert.strictEqual(r({ later: 'd' }).value, 'A1781787680');
  const day = Date.UTC(2026, 11, 6) / 1000;
  const allDay = { instances: [{ instanceId: '1', properties: { starts_at: { timestamp: { value: day } }, all_day: { boolean: { value: true } } } }] };
  assert.strictEqual(r({ later: 'plus' }, allDay).value, 'D2620261206');
  assert.strictEqual(r({ later: 'd', dfmt: 46 }, allDay).value, 'D4620261206', 'the same date format dresses the all-day date');
});

const CAT = { v: 2, c: [{ c: 'calendar', p: [{ u: 'C', n: 'Calendar', i: [{ i: 'event', s: [['starts_at', 't'], ['title', 'x']] }] }] }] };

test('dialog: "Later days" is a mode; the Date format row appears only for the date modes (an item without all-day)', () => {
  const row = { id: 'p', sel: Object.assign({}, SEL), ident: 'none', font: 31 };
  const find = (r, k) => dlg.pluginDetailRows(r, CAT).filter((x) => x.key === k);
  const rr = find(row, 'later')[0];
  assert.ok(rr);
  assert.strictEqual(rr.label, 'Later days');
  assert.deepStrictEqual(rr.options.map((o) => o.label), ['Weekday + time', 'Time +', 'Date + time', 'Date']);
  assert.deepStrictEqual(rr.options.filter((o) => o.on).map((o) => o.label), ['Weekday + time']);
  assert.strictEqual(find(Object.assign({}, row, { sel: Object.assign({}, SEL, { shape: 'x' }) }), 'later').length, 0);
  assert.strictEqual(find(row, 'dfmt').length, 0, 'weekday + time: no date');
  const plus = dlg.applyDetail(row, 'later', 'plus', CAT);
  assert.strictEqual(plus.sel.later, 'plus');
  assert.deepStrictEqual(find(plus, 'later')[0].options.filter((o) => o.on).map((o) => o.label), ['Time +']);
  assert.strictEqual(find(plus, 'dfmt').length, 0, 'time +: no date');
  ['dt', 'd'].forEach((m) => {
    const set = dlg.applyDetail(row, 'later', m, CAT);
    assert.strictEqual(set.sel.later, m);
    const df = find(set, 'dfmt')[0];
    assert.ok(df, m + ': Date format row');
    assert.strictEqual(df.label, 'Date format');
    assert.deepStrictEqual(df.options.map((o) => o.label), dlg.DATE_FORMATS.map((f) => f[1]));
    assert.deepStrictEqual(df.options.filter((o) => o.on).map((o) => o.label), ['d.m.']);
    const f = dlg.applyDetail(set, 'dfmt', '46', CAT);
    assert.strictEqual(f.sel.dfmt, 46);
    assert.strictEqual(f.sel.later, m, 'the format keeps the mode');
    assert.strictEqual(dlg.applyDetail(f, 'later', 'plus', CAT).sel.dfmt, 46, 'leaving the date modes keeps the (all-day) format');
  });
  assert.strictEqual(dlg.applyDetail(plus, 'later', 'wd', CAT).sel.later, undefined);
  assert.strictEqual(dlg.applyDetail(plus, 'later', 'zz', CAT).sel.later, undefined);
  assert.strictEqual(dlg.applyDetail(plus, 'shape', 'x', CAT).sel.later, undefined, 'leaving the timestamp shape drops it');
  const m = mount([{ id: 'p', sel: Object.assign({}, SEL), ident: 'none', font: 31 }], { catalogue: CAT });
  const d = m.open(0);
  assert.deepStrictEqual(d.on('later'), ['Weekday + time']);
  d.tap('later', 'Date');
  d.tap('dfmt', 'd mon');
  d.done().click();
  assert.strictEqual(m.value()[0].sel.later, 'd');
  assert.strictEqual(m.value()[0].sel.dfmt, 46);
});

test('face preview and Now line: the mark picks the later-day format (language tables), today stays H:MM', () => {
  const show = (later, d, o, dfmt) => {
    const row = { id: 'p', sel: dlg.cleanSel(Object.assign({ later, dfmt }, SEL)), ident: 'none', font: 31 };
    const key = faceSelKey(row, { defaultFont: 7 });
    assert.strictEqual(key, dlg.selKey(dlg.placedSel(row, 7)));
    const cat = { lv: { [key]: { value: P.timestampValue(d.getTime() / 1000, row.sel.later, row.sel.dfmt), unit: '' } } };
    return faceValue(row, NOW, o || O24, cat).value;
  };
  const mon = new Date(2026, 11, 7, 9, 30), tue = new Date(2026, 11, 8, 21, 30), today = new Date(2026, 11, 3, 9, 30);
  assert.strictEqual(show(undefined, mon), 'Mon 9:30');
  assert.strictEqual(show(undefined, today), '9:30');
  assert.strictEqual(show('plus', mon), '9:30+');
  assert.strictEqual(show('plus', today), '9:30');
  assert.strictEqual(show('dt', tue), '8.12. 21:30');
  assert.strictEqual(show('dt', tue, Object.assign({}, O24, { hour12: true })), '8.12. 9:30');
  assert.strictEqual(show('dt', mon, undefined, 27), '07.12. 9:30');
  assert.strictEqual(show('dt', mon, undefined, 28), '07.12 9:30');
  assert.strictEqual(show('dt', mon, undefined, 33), '07 Dec 9:30');
  assert.strictEqual(show('dt', mon, undefined, 46), '7 Dec 9:30');
  assert.strictEqual(show('dt', mon, undefined, 47), '7 Mon 9:30');
  assert.strictEqual(show('dt', mon, undefined, 48), '07 Mon 9:30');
  assert.strictEqual(show('dt', tue, undefined, 34), '2026-12-08 21:30');
  assert.strictEqual(show('dt', mon, undefined, 49), '12/7 9:30');
  assert.strictEqual(show('dt', mon, undefined, 50), '12/07 9:30');
  assert.strictEqual(show('dt', tue, undefined, 51), '12/8/2026 21:30');
  assert.strictEqual(show('dt', mon, undefined, 52), 'Dec 7 9:30');
  assert.strictEqual(show('dt', mon, undefined, 53), 'Mon 12/7 9:30');
  assert.strictEqual(show('d', tue, undefined, 51), '12/8/2026');
  assert.strictEqual(show('d', mon, undefined, 53), 'Mon 12/7');
  assert.strictEqual(show('d', today, undefined, 53), '9:30');
  assert.strictEqual(show('dt', today), '9:30');
  assert.strictEqual(show('d', tue), '8.12.');
  assert.strictEqual(show('d', tue, undefined, 46), '8 Dec');
  assert.strictEqual(show('d', mon, undefined, 33), '07 Dec');
  assert.strictEqual(show('d', mon, undefined, 45), 'Mon 7');
  assert.strictEqual(show('d', mon, undefined, 29), '7.12.2026');
  assert.strictEqual(show('d', today), '9:30', 'today: the time, a date alone would say nothing');
  assert.strictEqual(show('d', today, Object.assign({}, O24, { hour12: true })), '9:30');
  assert.strictEqual(show(undefined, mon, Object.assign({}, O24, { lang: 17 })), 'Пн 9:30');
  const row = { id: 'p', sel: dlg.cleanSel(Object.assign({ later: 'd', dfmt: 46 }, SEL)), ident: 'none', font: 31 };
  const key = dlg.selKey(dlg.placedSel(row, 7));
  const cat = { lv: { [key]: { value: P.timestampValue(mon.getTime() / 1000, 'd', 46), unit: '' } } };
  assert.strictEqual(dlg.nowText(row, cat, 7, (r) => faceValue(r, NOW, O24, cat)), 'Now: 7 Dec');
});
