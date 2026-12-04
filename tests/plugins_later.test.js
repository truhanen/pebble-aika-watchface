// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// A timestamp reading shows by how far ahead the event is: today H:MM, "This week" (1..6 local days ahead, sel.week) and
// "Later" (7 or more, sel.far). Wire "T<week><far><date><minutes>", selection (and the migration of the earlier forms), dialog, preview.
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
const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
const b36 = (epoch) => { let n = Math.floor(epoch / 60), s = ''; for (let i = 0; i < 6; i++) { s = B36[n % 36] + s; n = Math.floor(n / 36); } return s; };

test('timestampValue: "T" + week digit + far digit + date letter + 6 base-36 digits of epoch minutes, 10 bytes', () => {
  const E = 1781787680;   // 29696461 minutes = 0hohxp
  assert.strictEqual(P.timestampValue(E), 'T00a0hohxp');
  assert.strictEqual(P.timestampValue(E, undefined, undefined, 26), 'T00a0hohxp');
  assert.strictEqual(P.timestampValue(E, 'w'), 'T10a0hohxp');
  assert.strictEqual(P.timestampValue(E, 'dt'), 'T20a0hohxp');
  assert.strictEqual(P.timestampValue(E, 'd'), 'T30a0hohxp');
  assert.strictEqual(P.timestampValue(E, 'plus'), 'T40a0hohxp');
  assert.strictEqual(P.timestampValue(E, undefined, 'dt'), 'T02a0hohxp');
  assert.strictEqual(P.timestampValue(E, undefined, 'd'), 'T03a0hohxp');
  assert.strictEqual(P.timestampValue(E, 'plus', 'd', 53), 'T43r0hohxp');
  assert.strictEqual(P.timestampValue(E, 'w', 'dt', 45), 'T12j0hohxp');
  assert.strictEqual(P.timestampValue(E, 'x', 'y', 99), 'T00a0hohxp', 'unknown modes / format: defaults');
  assert.strictEqual(P.timestampValue(NaN, 'dt', 'd', 26), '--');
  assert.strictEqual(P.timestampValue(-1), '--');
  assert.strictEqual(P.timestampValue(0), 'T00a000000');
  assert.strictEqual(P.timestampValue(59), 'T00a000000', 'whole minutes');
  assert.strictEqual(P.timestampValue(60), 'T00a000001');
  assert.strictEqual(P.timestampValue(9999999999), 'T00a' + b36(9999999999));
  // every combination: 10 bytes, parses by the watch's grammar, and the fields come back
  const weeks = [undefined, 'w', 'dt', 'd', 'plus'], fars = [undefined, 'dt', 'd'];
  assert.strictEqual(P.DATE_IDS.length, 18);
  let n = 0;
  weeks.forEach((w, wi) => fars.forEach((f, fi) => P.DATE_IDS.forEach((id, di) => {
    const v = P.timestampValue(E + 3600, w, f, id);
    n++;
    assert.strictEqual(Buffer.byteLength(v), 10);
    assert.ok(/^T[0-4][023][a-r][0-9a-z]{6}$/.test(v));
    assert.strictEqual(v[1], String(wi)); assert.strictEqual(v[2], f === undefined ? '0' : f === 'dt' ? '2' : '3');
    assert.strictEqual(v.charCodeAt(3) - 97, di);
    assert.strictEqual(parseInt(v.substring(4), 36) * 60, Math.floor((E + 3600) / 60) * 60);
  })));
  assert.strictEqual(n, 5 * 3 * 18);
});

test('textValue never yields a timestamp value', () => {
  assert.strictEqual(P.textValue('T00a0hohxp'), 'T00a0hohxp ');
  assert.strictEqual(P.textValue('T43r0hohxp'), 'T43r0hohxp ');
  assert.strictEqual(P.textValue('T12j000000'), 'T12j000000 ');
  assert.strictEqual(P.textValue('T53a0hohxp'), 'T53a0hohxp', 'week 5: not a timestamp');
  assert.strictEqual(P.textValue('T04a0hohxp'), 'T04a0hohxp', 'far 4: not a timestamp');
  assert.strictEqual(P.textValue('T00s0hohxp'), 'T00s0hohxp', 'date letter s: not a timestamp');
  assert.strictEqual(P.textValue('T00a0hohxP'), 'T00a0hohxP');
  assert.strictEqual(P.textValue('T00a0hohx'), 'T00a0hohx', '9 bytes');
  assert.strictEqual(P.textValue('A1781787680'), 'A1781787680', 'the old marks are plain text');
});

test('selection: week / far kept on timestamps only, only the modes, in the stored form and the slot identity', () => {
  const tsel = (extra) => dlg.cleanSel(Object.assign({}, SEL, extra));
  assert.strictEqual(tsel({}).week, undefined); assert.strictEqual(tsel({}).far, undefined);
  ['w', 'dt', 'd', 'plus'].forEach((m) => assert.strictEqual(tsel({ week: m }).week, m));
  ['dt', 'd'].forEach((m) => assert.strictEqual(tsel({ far: m }).far, m));
  assert.strictEqual(tsel({ week: 'wd' }).week, undefined, 'wd = default');
  assert.strictEqual(tsel({ far: 'same' }).far, undefined, 'same = default');
  assert.strictEqual(tsel({ week: 'x' }).week, undefined);
  assert.strictEqual(tsel({ far: 'plus' }).far, undefined, 'Time + is not a Later option');
  assert.strictEqual(tsel({ far: 'w' }).far, undefined);
  assert.strictEqual(tsel({ week: 'plus', far: 'd', shape: 'n' }).week, undefined);
  assert.strictEqual(tsel({ week: 'plus', far: 'd', shape: 'n' }).far, undefined);
  assert.strictEqual(tsel({ week: 'dt', dfmt: 46 }).dfmt, 46, 'the date format is shared with the all-day date');
  const a = tsel({ week: 'plus' }), b = tsel({ far: 'dt' }), c = tsel({ far: 'd' }), d = tsel({ week: 'dt' });
  const keys = [tsel({}), a, b, c, d].map(dlg.selKey);
  assert.strictEqual(new Set(keys).size, 5, 'each combination is its own identity');
  assert.strictEqual(keys[0], dlg.selKey(tsel({ week: 'wd', far: 'same' })), 'defaults add nothing to the key');
  assert.strictEqual(toStoredSelection(a).week, 'plus');
  assert.strictEqual(toStoredSelection(b).far, 'dt');
  assert.strictEqual(toStoredSelection(tsel({})).week, undefined);
  assert.strictEqual(toStoredSelection(tsel({})).far, undefined);
  assert.strictEqual(P.normalizeSelection(Object.assign({ week: 'd', far: 'dt', dfmt: 33 }, SEL)).week, 'd');
  assert.strictEqual(P.normalizeSelection(Object.assign({ week: 'd', far: 'dt', dfmt: 33 }, SEL)).far, 'dt');
  assert.strictEqual(P.normalizeSelection(Object.assign({ week: 'd', far: 'dt', dfmt: 33 }, SEL)).dfmt, 33);
  assert.strictEqual(P.normalizeSelection(SEL).week, undefined, 'old selections: weekday + time');
  assert.strictEqual(P.normalizeSelection(Object.assign({ week: 'x', far: 'x' }, SEL)).week, undefined);
  assert.strictEqual(P.normalizeSelection(Object.assign({ far: 'x' }, SEL)).far, undefined);
  assert.strictEqual(P.normalizeSelection(Object.assign({ week: 'plus' }, SEL, { shape: undefined })).week, undefined);
  const al = allocatePluginSlots([[{ id: 'p', sel: a, ident: 'none', font: 31 }, { id: 'p', sel: dlg.cleanSel(SEL), ident: 'none', font: 31 }], [], []], []);
  assert.strictEqual(al.selections.length, 2);
});

test('selection: the earlier forms of `later` (plus / dt / d, numbers 1, 26, 27, 28, 33) migrate to week, in the dialog and on the phone', () => {
  const both = (raw) => [dlg.cleanSel(Object.assign({}, SEL, raw)), P.normalizeSelection(Object.assign({}, SEL, raw))];
  ['plus', 'dt', 'd'].forEach((m) => both({ later: m }).forEach((s) => {
    assert.strictEqual(s.week, m); assert.strictEqual(s.far, undefined); assert.strictEqual(s.later, undefined);
  }));
  both({ later: 'dt', dfmt: 46 }).forEach((s) => { assert.strictEqual(s.week, 'dt'); assert.strictEqual(s.dfmt, 46); });
  both({ later: 1 }).forEach((s) => { assert.strictEqual(s.week, 'plus'); assert.strictEqual(s.dfmt, undefined); });
  both({ later: '1' }).forEach((s) => assert.strictEqual(s.week, 'plus'));
  both({ later: 27 }).forEach((s) => { assert.strictEqual(s.week, 'dt'); assert.strictEqual(s.dfmt, 27); });
  both({ later: 33 }).forEach((s) => { assert.strictEqual(s.week, 'dt'); assert.strictEqual(s.dfmt, 33); });
  both({ later: 26 }).forEach((s) => { assert.strictEqual(s.week, 'dt'); assert.strictEqual(s.dfmt, undefined, 'd.m. is the default format'); });
  both({ later: 33, dfmt: 34 }).forEach((s) => assert.strictEqual(s.dfmt, 33));
  both({ later: 1, dfmt: 34 }).forEach((s) => assert.strictEqual(s.dfmt, 34));
  both({ later: 99 }).forEach((s) => assert.strictEqual(s.week, undefined));
  both({ later: 'wd' }).forEach((s) => assert.strictEqual(s.week, undefined));
  both({ later: 'dt', far: 'd' }).forEach((s) => { assert.strictEqual(s.week, 'dt'); assert.strictEqual(s.far, 'd'); });
  both({ later: 'dt', week: 'w' }).forEach((s) => assert.strictEqual(s.week, 'w', 'a new week wins'));
  // idempotent: migrating a migrated selection changes nothing
  const once = dlg.cleanSel(Object.assign({ later: 'plus' }, SEL));
  assert.deepStrictEqual(dlg.cleanSel(once), once);
  const onceP = P.normalizeSelection(Object.assign({ later: 'plus' }, SEL));
  assert.deepStrictEqual(P.normalizeSelection(onceP), onceP);
});

test('resultFor: the value follows sel.week, sel.far and sel.dfmt; an all-day event carries the same fields', () => {
  const r = (extra, e) => P.resultFor(0, P.normalizeSelection(Object.assign({}, SEL, extra)), e || env(1781787680));
  assert.strictEqual(r({}).value, 'T00a0hohxp');
  assert.strictEqual(r({ week: 'plus' }).value, 'T40a0hohxp');
  assert.strictEqual(r({ week: 'dt', far: 'd', dfmt: 27 }).value, 'T23b0hohxp');
  assert.strictEqual(r({ week: 'w', far: 'dt', dfmt: 46 }).value, 'T12k0hohxp');
  assert.strictEqual(r({ later: 'd', dfmt: 46 }).value, 'T30k0hohxp', 'an old `later` is the week');
  const day = Date.UTC(2026, 11, 6) / 1000;
  const allDay = { instances: [{ instanceId: '1', properties: { starts_at: { timestamp: { value: day } }, all_day: { boolean: { value: true } } } }] };
  assert.strictEqual(r({ week: 'plus', far: 'd' }, allDay).value, 'D43a0g1l');
  assert.strictEqual(r({ week: 'd', far: 'd', dfmt: 46 }, allDay).value, 'D33k0g1l', 'the same date format dresses the all-day date');
});

const CAT = { v: 2, c: [{ c: 'calendar', p: [{ u: 'C', n: 'Calendar', i: [{ i: 'event', s: [['starts_at', 't'], ['title', 'x']] }] }] }] };

test('dialog: "This week" and "Later" dropdowns; the Date format row appears only when a tier uses a date (an item without all-day)', () => {
  const row = { id: 'p', sel: Object.assign({}, SEL), ident: 'none', font: 31 };
  const find = (r, k) => dlg.pluginDetailRows(r, CAT).filter((x) => x.key === k);
  const on = (r, k) => find(r, k)[0].options.filter((o) => o.on).map((o) => o.label);
  const wk = find(row, 'week')[0], fr = find(row, 'far')[0];
  assert.ok(wk && fr);
  assert.strictEqual(wk.label, 'This week'); assert.strictEqual(fr.label, 'Later');
  assert.deepStrictEqual(wk.options.map((o) => o.label), ['Weekday + time', 'Weekday', 'Date + time', 'Date', 'Time +']);
  assert.deepStrictEqual(fr.options.map((o) => o.label), ['Same as this week', 'Date + time', 'Date']);
  assert.deepStrictEqual(on(row, 'week'), ['Weekday + time']);
  assert.deepStrictEqual(on(row, 'far'), ['Same as this week']);
  assert.strictEqual(find(row, 'later').length, 0, 'the single "Later days" row is gone');
  assert.strictEqual(find(Object.assign({}, row, { sel: Object.assign({}, SEL, { shape: 'x' }) }), 'week').length, 0);
  assert.strictEqual(find(row, 'dfmt').length, 0, 'weekday + time: no date');
  ['w', 'plus'].forEach((m) => {
    const set = dlg.applyDetail(row, 'week', m, CAT);
    assert.strictEqual(set.sel.week, m);
    assert.strictEqual(find(set, 'dfmt').length, 0, m + ': no date');
  });
  ['dt', 'd'].forEach((m) => {
    const wset = dlg.applyDetail(row, 'week', m, CAT);
    assert.strictEqual(wset.sel.week, m);
    const fset = dlg.applyDetail(row, 'far', m, CAT);
    assert.strictEqual(fset.sel.far, m);
    [wset, fset].forEach((set) => {
      const df = find(set, 'dfmt')[0];
      assert.ok(df, m + ': Date format row');
      assert.strictEqual(df.label, 'Date format');
      assert.deepStrictEqual(df.options.map((o) => o.label), dlg.DATE_FORMATS.map((f) => f[1]));
      assert.deepStrictEqual(on(set, 'dfmt'), ['d.m.']);
    });
    const f = dlg.applyDetail(wset, 'dfmt', '46', CAT);
    assert.strictEqual(f.sel.dfmt, 46); assert.strictEqual(f.sel.week, m, 'the format keeps the mode');
    assert.strictEqual(find(dlg.applyDetail(f, 'week', 'w', CAT), 'dfmt').length, 0, 'no tier uses a date any more');
    assert.strictEqual(dlg.applyDetail(f, 'week', 'w', CAT).sel.dfmt, 46, 'leaving the date modes keeps the format');
  });
  // either tier alone is enough, and both
  const both = dlg.applyDetail(dlg.applyDetail(row, 'week', 'dt', CAT), 'far', 'd', CAT);
  assert.deepStrictEqual([both.sel.week, both.sel.far], ['dt', 'd']);
  assert.strictEqual(find(dlg.applyDetail(both, 'week', 'wd', CAT), 'dfmt').length, 1, 'far still uses a date');
  assert.strictEqual(find(dlg.applyDetail(dlg.applyDetail(both, 'week', 'wd', CAT), 'far', 'same', CAT), 'dfmt').length, 0);
  assert.strictEqual(dlg.applyDetail(both, 'week', 'wd', CAT).sel.week, undefined);
  assert.strictEqual(dlg.applyDetail(both, 'far', 'same', CAT).sel.far, undefined);
  assert.strictEqual(dlg.applyDetail(both, 'week', 'zz', CAT).sel.week, undefined);
  assert.strictEqual(dlg.applyDetail(both, 'far', 'plus', CAT).sel.far, undefined, 'Time + is not offered for Later');
  const gone = dlg.applyDetail(both, 'shape', 'x', CAT);
  assert.strictEqual(gone.sel.week, undefined); assert.strictEqual(gone.sel.far, undefined, 'leaving the timestamp shape drops them');
  const m = mount([{ id: 'p', sel: Object.assign({}, SEL), ident: 'none', font: 31 }], { catalogue: CAT });
  const d = m.open(0);
  assert.deepStrictEqual(d.on('week'), ['Weekday + time']);
  assert.deepStrictEqual(d.on('far'), ['Same as this week']);
  d.tap('week', 'Weekday');
  d.tap('far', 'Date');
  d.tap('dfmt', 'd mon');
  d.done().click();
  assert.strictEqual(m.value()[0].sel.week, 'w');
  assert.strictEqual(m.value()[0].sel.far, 'd');
  assert.strictEqual(m.value()[0].sel.dfmt, 46);
});

// A timestamp as the phone sends it and the preview shows it ("now" = NOW, Thu 3 Dec 2026 14:05)
function show(sel, d, o) {
  const row = { id: 'p', sel: dlg.cleanSel(Object.assign({}, SEL, sel)), ident: 'none', font: 31 };
  const key = faceSelKey(row, { defaultFont: 7 });
  assert.strictEqual(key, dlg.selKey(dlg.placedSel(row, 7)));
  const cat = { lv: { [key]: { value: P.timestampValue(d.getTime() / 1000, row.sel.week, row.sel.far, row.sel.dfmt), unit: '' } } };
  return faceValue(row, NOW, o || O24, cat).value;
}
const day = (n, h, m) => new Date(2026, 11, 3 + n, h === undefined ? 9 : h, m === undefined ? 30 : m);

test('face preview: today H:MM; this week (1..6 days) and later (7+) each by their own format; boundaries 0 / 1 / 6 / 7', () => {
  // defaults: weekday + time for every later day (as before)
  assert.strictEqual(show({}, day(0)), '9:30');
  assert.strictEqual(show({}, day(1)), 'Fri 9:30');
  assert.strictEqual(show({}, day(6)), 'Wed 9:30');
  assert.strictEqual(show({}, day(7)), 'Thu 9:30');
  assert.strictEqual(show({}, day(40)), 'Tue 9:30');
  // "weekday if within a week, the date if later"
  const wd = { far: 'd' };
  assert.strictEqual(show(wd, day(0)), '9:30', 'today: the time');
  assert.strictEqual(show(wd, day(1)), 'Fri 9:30');
  assert.strictEqual(show(wd, day(6)), 'Wed 9:30');
  assert.strictEqual(show(wd, day(7)), '10.12.');
  assert.strictEqual(show(wd, day(30)), '2.1.');
  assert.strictEqual(show({ far: 'dt' }, day(7)), '10.12. 9:30');
  assert.strictEqual(show({ far: 'dt', dfmt: 53 }, day(7)), 'Thu 12/10 9:30');
  assert.strictEqual(show({ far: 'dt' }, day(6)), 'Wed 9:30');
  // this week modes
  assert.strictEqual(show({ week: 'w' }, day(2)), 'Sat');
  assert.strictEqual(show({ week: 'w' }, day(2, 21, 30), { hour12: true, lang: 0 }), 'Sat');
  assert.strictEqual(show({ week: 'w' }, day(0)), '9:30');
  assert.strictEqual(show({ week: 'w' }, day(7)), 'Thu', 'later = same as this week');
  assert.strictEqual(show({ week: 'dt' }, day(2)), '5.12. 9:30');
  assert.strictEqual(show({ week: 'dt' }, day(2, 21, 30), { hour12: true, lang: 0 }), '5.12. 9:30');
  assert.strictEqual(show({ week: 'dt' }, day(2, 21, 30)), '5.12. 21:30');
  assert.strictEqual(show({ week: 'dt' }, day(8)), '11.12. 9:30', 'later: same as this week');
  assert.strictEqual(show({ week: 'd' }, day(2)), '5.12.');
  assert.strictEqual(show({ week: 'd' }, day(0)), '9:30');
  assert.strictEqual(show({ week: 'plus' }, day(2)), '9:30+');
  assert.strictEqual(show({ week: 'plus' }, day(0)), '9:30');
  assert.strictEqual(show({ week: 'plus' }, day(6)), '9:30+');
  assert.strictEqual(show({ week: 'plus' }, day(7)), '9:30+', 'later: same as this week');
  assert.strictEqual(show({ week: 'plus', far: 'dt' }, day(7)), '10.12. 9:30');
  assert.strictEqual(show({ week: 'dt', far: 'd' }, day(6)), '9.12. 9:30');
  assert.strictEqual(show({ week: 'dt', far: 'd' }, day(7)), '10.12.');
  assert.strictEqual(show({ week: 'd', far: 'dt' }, day(6)), '9.12.');
  assert.strictEqual(show({ week: 'd', far: 'dt' }, day(7)), '10.12. 9:30');
  // a past day: the time (as before)
  assert.strictEqual(show({ far: 'd' }, day(-1)), '9:30');
  assert.strictEqual(show({ week: 'd', far: 'd' }, day(-20)), '9:30');
  // the day count is by local calendar day, not 24 h: late tonight vs early on day 7
  assert.strictEqual(show({ far: 'd' }, day(7, 0, 5)), '10.12.');
  assert.strictEqual(show({ far: 'd' }, day(6, 23, 59)), 'Wed 23:59');
  // year boundary: 28 Dec -> 3 Jan is 6 days, 4 Jan is 7
  const NY = new Date(2026, 11, 28, 10, 0);
  const showNY = (d, sel) => {
    const row = { id: 'p', sel: dlg.cleanSel(Object.assign({}, SEL, sel)), ident: 'none', font: 31 };
    const key = faceSelKey(row, { defaultFont: 7 });
    const cat = { lv: { [key]: { value: P.timestampValue(d.getTime() / 1000, row.sel.week, row.sel.far, row.sel.dfmt), unit: '' } } };
    return faceValue(row, NY, O24, cat).value;
  };
  assert.strictEqual(showNY(new Date(2027, 0, 3, 8, 0), { far: 'd' }), 'Sun 8:00');
  assert.strictEqual(showNY(new Date(2027, 0, 4, 8, 0), { far: 'd' }), '4.1.');
  assert.strictEqual(showNY(new Date(2026, 11, 29, 8, 0), { far: 'd' }), 'Tue 8:00');
  // every date format, date + time and date alone, this week
  const FM = { 26: '5.12.', 27: '05.12.', 28: '05.12', 29: '5.12.2026', 30: 'Sat 05', 31: 'Sat 5.12.', 32: 'Sat', 33: '05 Dec', 34: '2026-12-05',
    45: 'Sat 5', 46: '5 Dec', 47: '5 Sat', 48: '05 Sat', 49: '12/5', 50: '12/05', 51: '12/5/2026', 52: 'Dec 5', 53: 'Sat 12/5' };
  P.DATE_IDS.forEach((id) => {
    assert.ok(FM[id], 'id ' + id);
    assert.strictEqual(show({ week: 'd', dfmt: id }, day(2)), FM[id]);
    assert.strictEqual(show({ week: 'dt', dfmt: id }, day(2)), FM[id] + ' 9:30');
    assert.strictEqual(show({ far: 'd', dfmt: id }, day(9)), { 26: '12.12.', 27: '12.12.', 28: '12.12', 29: '12.12.2026', 30: 'Sat 12', 31: 'Sat 12.12.', 32: 'Sat', 33: '12 Dec', 34: '2026-12-12',
      45: 'Sat 12', 46: '12 Dec', 47: '12 Sat', 48: '12 Sat', 49: '12/12', 50: '12/12', 51: '12/12/2026', 52: 'Dec 12', 53: 'Sat 12/12' }[id]);
  });
  assert.strictEqual(show({}, day(1), Object.assign({}, O24, { lang: 17 })), 'Пт 9:30');
});

test('Reading last value: shows the tier format', () => {
  const row = { id: 'p', sel: dlg.cleanSel(Object.assign({ far: 'd', dfmt: 46 }, SEL)), ident: 'none', font: 31 };
  const key = dlg.selKey(dlg.placedSel(row, 7));
  const at = (d) => ({ lv: { [key]: { value: P.timestampValue(d.getTime() / 1000, row.sel.week, row.sel.far, row.sel.dfmt), unit: '' } } });
  const now = (d) => dlg.lastValueText(row, at(d), 7, (r) => faceValue(r, NOW, O24, at(d)));
  assert.strictEqual(now(day(1)), 'Fri 9:30');
  assert.strictEqual(now(day(7)), '10 Dec');
  assert.strictEqual(now(day(0)), '9:30');
});
