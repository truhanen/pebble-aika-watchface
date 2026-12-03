// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// All-day calendar events: their timestamp is UTC midnight, so a timestamp reading of an item with a boolean
// `all_day` shows the event's date or weekday (a mark "D<week><far><date><days>" the watch formats by the This week /
// Later settings, with no clock time) instead of a clock time. Phone value, selection form, dialog row, face preview.
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/pkjs/plugins_parse');
const dlg = require('../src/pkjs/config_widget_dialog');
const { toStoredSelection, allocatePluginSlots } = require('../src/pkjs/plugin_slots_alloc');
const { faceValue, faceSelKey } = require('../src/pkjs/face_values');
const { mount } = require('./widget_list_harness');

const INDEPENDENCE_DAY_UTC = Date.UTC(2026, 11, 6) / 1000;   // 2026-12-06T00:00Z = 2:00 in Finland
const env = (props) => ({ instances: [{ instanceId: '1', properties: props }] });
const ts = (v) => ({ timestamp: { value: v } });
const flag = (b) => ({ boolean: { value: b } });
const SEL = { plugin: 'C', category: 'calendar', item: 'event', property: 'starts_at', shape: 't' };

test('allDayValue: "D<week><far><date><days since epoch, base 36 x4>", 8 bytes; default d.m. (a); bad input "--"', () => {
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC), 'D00a0g1l');
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC, undefined, undefined, 34), 'D00i0g1l');
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC, undefined, undefined, 45), 'D00j0g1l');
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC, undefined, undefined, 99), 'D00a0g1l', 'not a date widget: default');
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC + 86399), 'D00a0g1l', 'any time of the UTC day');
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC - 1), 'D00a0g1k');
  assert.strictEqual(P.allDayValue(Date.UTC(2027, 0, 1) / 1000, undefined, undefined, 27), 'D00b0g2b');
  assert.strictEqual(P.allDayValue(0), 'D00a0000');
  assert.strictEqual(P.allDayValue(0).length, 8);
  assert.strictEqual(Buffer.byteLength(P.allDayValue(INDEPENDENCE_DAY_UTC)), 8);
  // the tiers: week digit 0 w=1 dt=2 d=3 plus=4, far digit 0 dt=2 d=3
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC, 'w', 'd', 46), 'D13k0g1l');
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC, 'dt', 'dt'), 'D22a0g1l');
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC, 'd'), 'D30a0g1l');
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC, 'plus', 'd'), 'D43a0g1l');
  assert.strictEqual(P.allDayValue(NaN), '--');
  assert.strictEqual(P.allDayValue(-5), '--');
  assert.strictEqual(P.allDayValue('x'), '--');
});

test('resultFor: an all-day event sends the all-day mark (whatever the time zone), a timed one the timestamp', () => {
  const sel = P.normalizeSelection(SEL);
  assert.deepStrictEqual(P.resultFor(0, sel, env({ starts_at: ts(INDEPENDENCE_DAY_UTC), all_day: flag(true) })), { slot: 0, value: 'D00a0g1l', unit: '' });
  const f = P.normalizeSelection(Object.assign({ dfmt: 31 }, SEL));
  assert.strictEqual(P.resultFor(0, f, env({ starts_at: ts(INDEPENDENCE_DAY_UTC), all_day: flag(true) })).value, 'D00f0g1l');
  const t = P.normalizeSelection(Object.assign({ week: 'w', far: 'd' }, SEL));
  assert.strictEqual(P.resultFor(0, t, env({ starts_at: ts(INDEPENDENCE_DAY_UTC), all_day: flag(true) })).value, 'D13a0g1l', 'the tiers go along');
  assert.strictEqual(P.resultFor(0, sel, env({ starts_at: ts(1781787680), all_day: flag(false) })).value, 'T00a0hohxp');
  assert.strictEqual(P.resultFor(0, sel, env({ starts_at: ts(1781787680) })).value, 'T00a0hohxp', 'no all_day property: as before');
  assert.deepStrictEqual(P.resultFor(0, sel, env({ all_day: flag(true) })), P.emptyResult(0));   // no start property: the plugin has nothing
});

test('a timestamp selection also subscribes to all_day', () => {
  const g = P.groupSelections([P.normalizeSelection(SEL)]);
  assert.deepStrictEqual(g[0].properties, ['starts_at', 'all_day']);
  const n = P.groupSelections([P.normalizeSelection(Object.assign({}, SEL, { shape: undefined }))]);
  assert.deepStrictEqual(n[0].properties, ['starts_at']);
});

test('dfmt: kept on timestamp selections only, default 26 is absent, identity of the slot, stored form', () => {
  const sel = dlg.cleanSel(Object.assign({ dfmt: 34 }, SEL));
  assert.strictEqual(sel.dfmt, 34);
  assert.strictEqual(dlg.cleanSel(Object.assign({ dfmt: 26 }, SEL)).dfmt, undefined);
  assert.strictEqual(dlg.cleanSel(Object.assign({ dfmt: 99 }, SEL)).dfmt, undefined);
  assert.strictEqual(dlg.cleanSel(Object.assign({ dfmt: 34 }, SEL, { shape: 'n' })).dfmt, undefined);
  assert.notStrictEqual(dlg.selKey(sel), dlg.selKey(dlg.cleanSel(SEL)));
  assert.strictEqual(toStoredSelection(sel).dfmt, 34);
  assert.strictEqual(toStoredSelection(dlg.cleanSel(SEL)).dfmt, undefined);
  assert.strictEqual(P.normalizeSelection(Object.assign({ dfmt: 34 }, SEL)).dfmt, 34);
  assert.strictEqual(P.normalizeSelection(Object.assign({ dfmt: 34 }, SEL, { shape: undefined })).dfmt, undefined);
  const a = allocatePluginSlots([[{ id: 'p', sel, ident: 'none', font: 31 }, { id: 'p', sel: dlg.cleanSel(SEL), ident: 'none', font: 31 }], [], []], []);
  assert.strictEqual(a.selections.length, 2, 'two formats of one timestamp take two slots');
});

const CAT = { v: 2, c: [{ c: 'calendar', p: [{ u: 'C', n: 'Calendar', i: [{ i: 'event', s: [['starts_at', 't'], ['all_day', 'b'], ['title', 'x']] },
  { i: 'plain', s: [['at', 't']] }] }] }] };

test('dialog: "All-day date" row for a timestamp of an item with a boolean all_day; the DATE formats; default d.m.', () => {
  const row = { id: 'p', sel: Object.assign({}, SEL), ident: 'none', font: 31 };
  const rows = dlg.pluginDetailRows(row, CAT);
  const r = rows.filter((x) => x.key === 'dfmt')[0];
  assert.ok(r);
  assert.strictEqual(r.label, 'Date format');
  assert.deepStrictEqual(r.options.map((o) => o.label), ['wkday dd', 'wkday d', 'wkday d.m.', 'wkday m/d', 'wkday', 'dd wkday', 'd wkday', 'd.m.', 'dd.mm.', 'dd.mm', 'd.m.yyyy', 'm/d', 'mm/dd', 'm/d/yyyy', 'dd mon', 'd mon', 'mon d', 'yyyy-mm-dd']);
  assert.deepStrictEqual(r.options.map((o) => +o.value), [30, 45, 31, 53, 32, 48, 47, 26, 27, 28, 29, 49, 50, 51, 33, 46, 52, 34]);
  assert.deepStrictEqual(r.options.filter((o) => o.on).map((o) => o.label), ['d.m.']);
  assert.strictEqual(dlg.pluginDetailRows(Object.assign({}, row, { sel: Object.assign({}, SEL, { item: 'plain', property: 'at' }) }), CAT).filter((x) => x.key === 'dfmt').length, 0);
  assert.strictEqual(dlg.pluginDetailRows(Object.assign({}, row, { sel: Object.assign({}, SEL, { shape: 'x', property: 'starts_at' }) }), CAT).filter((x) => x.key === 'dfmt').length, 0, 'not for a text shape');
  const set = dlg.applyDetail(row, 'dfmt', '34', CAT);
  assert.strictEqual(set.sel.dfmt, 34);
  assert.deepStrictEqual(dlg.pluginDetailRows(set, CAT).filter((x) => x.key === 'dfmt')[0].options.filter((o) => o.on).map((o) => o.label), ['yyyy-mm-dd']);
  assert.strictEqual(dlg.applyDetail(set, 'dfmt', '26', CAT).sel.dfmt, undefined);
  assert.strictEqual(dlg.applyDetail(set, 'shape', 'x', CAT).sel.dfmt, undefined, 'leaving the timestamp shape drops it');
});

test('dialog (DOM): picking a date format stores dfmt', () => {
  const m = mount([{ id: 'p', sel: Object.assign({}, SEL), ident: 'none', font: 31 }], { catalogue: CAT });
  const d = m.open(0);
  assert.deepStrictEqual(d.on('dfmt'), ['d.m.']);
  d.tap('dfmt', 'wkday dd');
  d.done().click();
  assert.strictEqual(m.value()[0].sel.dfmt, 30);
});

test('face preview: the all-day mark shows as that DATE widget (language tables), not as a time', () => {
  const sel = dlg.cleanSel(Object.assign({ dfmt: 34 }, SEL));
  const row = { id: 'p', sel, ident: 'none', font: 31 };
  const key = faceSelKey(row, { defaultFont: 7 });
  assert.strictEqual(key, dlg.selKey(dlg.placedSel(row, 7)));
  const cat = { lv: { [key]: { value: 'D30i0g1l', unit: '' } } };
  assert.strictEqual(faceValue(row, new Date(2026, 5, 1), { defaultFont: 7 }, cat).value, '2026-12-06');
  const r26 = { id: 'p', sel: dlg.cleanSel(SEL), ident: 'none', font: 31 };
  const cat2 = { lv: { [faceSelKey(r26, { defaultFont: 7 })]: { value: 'D30a0g1l', unit: '' } } };
  assert.strictEqual(faceValue(r26, new Date(2026, 5, 1), { defaultFont: 7 }, cat2).value, '6.12.');
  const r30 = { id: 'p', sel: dlg.cleanSel(Object.assign({ dfmt: 32 }, SEL)), ident: 'none', font: 31 };
  const cat3 = { lv: { [faceSelKey(r30, { defaultFont: 7 })]: { value: 'D30g0g1l', unit: '' } } };
  assert.ok(/^[A-Za-zÀ-ÿ]+$/.test(faceValue(r30, new Date(2026, 5, 1), { defaultFont: 7, lang: 0 }, cat3).value), 'a weekday name');
});

// The all-day event of Sunday 2026-12-06 (UTC date) seen from `now`: the preview (and so the Now line) applies the
// This week / Later settings with the time part dropped.
test('all-day events follow This week / Later: 0, 1, 6, 7 days ahead, the past, every mode, the year boundary', () => {
  const O = { defaultFont: 7, lang: 0 };
  const show = (extra, eventSec, now) => {
    const row = { id: 'p', sel: dlg.cleanSel(Object.assign({}, SEL, extra)), ident: 'none', font: 31 };
    const value = P.resultFor(0, P.normalizeSelection(Object.assign({}, SEL, extra)), env2(eventSec)).value;
    const cat = { lv: { [faceSelKey(row, O)]: { value, unit: '' } } };
    return faceValue(row, now, O, cat).value;
  };
  const env2 = (sec) => env({ starts_at: ts(sec), all_day: flag(true) });
  const D = (y, m, d) => Date.UTC(y, m - 1, d) / 1000;
  const NOW = (d) => new Date(2026, 11, d, 9, 30);           // December d, 2026, local
  const ev = D(2026, 12, 10);                                  // Thursday
  // today and a start date in the past (an event under way): the word (in the watch language)
  assert.strictEqual(show({}, ev, NOW(10)), 'Today');
  assert.strictEqual(show({ week: 'w' }, ev, NOW(10)), 'Today', 'whatever the modes');
  assert.strictEqual(show({ week: 'd', far: 'd', dfmt: 46 }, ev, NOW(10)), 'Today');
  assert.strictEqual(P.allDayValue(ev, 'w').length, 8);
  assert.strictEqual(show({ week: 'w', dfmt: 46 }, ev, NOW(11)), 'Today', 'started yesterday, still going');
  assert.strictEqual(show({ week: 'w', dfmt: 46 }, ev, NOW(31)), 'Today', 'long past');
  // 1 and 6 days ahead: the week mode
  [9, 4].forEach((n) => {
    assert.strictEqual(show({}, ev, NOW(n)), 'Thu', 'weekday + time: the weekday');
    assert.strictEqual(show({ week: 'w' }, ev, NOW(n)), 'Thu');
    assert.strictEqual(show({ week: 'dt' }, ev, NOW(n)), '10.12.', 'date + time: the date');
    assert.strictEqual(show({ week: 'd', dfmt: 46 }, ev, NOW(n)), '10 Dec');
    assert.strictEqual(show({ week: 'plus' }, ev, NOW(n)), '10.12.', 'time +: the date');
    assert.strictEqual(show({ week: 'plus', far: 'd' }, ev, NOW(n)), '10.12.', 'the later setting is not used this week');
    assert.strictEqual(show({ week: 'dt', far: 'dt', dfmt: 49 }, ev, NOW(n)), '12/10');
  });
  // 7 days ahead: the Later mode (same = the week mode)
  assert.strictEqual(show({}, ev, NOW(3)), 'Thu', 'same as this week');
  assert.strictEqual(show({ week: 'w' }, ev, NOW(3)), 'Thu');
  assert.strictEqual(show({ week: 'w', far: 'dt' }, ev, NOW(3)), '10.12.');
  assert.strictEqual(show({ week: 'w', far: 'd', dfmt: 53 }, ev, NOW(3)), 'Thu 12/10');
  assert.strictEqual(show({ week: 'plus' }, ev, NOW(3)), '10.12.');
  assert.strictEqual(show({ week: 'd', far: 'dt' }, ev, NOW(3)), '10.12.');
  // the weekday uses the language's names
  assert.strictEqual(show({ week: 'w' }, ev, NOW(9)), 'Thu');
  // year boundary: event 2027-01-02 (Saturday)
  const ny = D(2027, 1, 2);
  assert.strictEqual(show({ week: 'w', far: 'd' }, ny, new Date(2026, 11, 28)), 'Sat', '5 days ahead');
  assert.strictEqual(show({ week: 'w', far: 'd' }, ny, new Date(2026, 11, 27)), 'Sat', '6 days ahead');
  assert.strictEqual(show({ week: 'w', far: 'd' }, ny, new Date(2026, 11, 26)), '2.1.', '7 days ahead');
  assert.strictEqual(show({ week: 'w', far: 'd' }, ny, new Date(2027, 0, 2)), 'Today', 'today');
  assert.strictEqual(show({ week: 'w', far: 'd' }, ny, new Date(2027, 0, 3)), 'Today', 'started yesterday');
  // an end at the exclusive midnight still shows the event's last day, with the tiers
  const endSel = { category: 'calendar', item: 'event', property: 'ends_at', shape: 't', week: 'w' };
  const endV = P.resultFor(0, P.normalizeSelection(endSel), env({ ends_at: ts(D(2026, 12, 11)), all_day: flag(true) })).value;
  assert.strictEqual(endV, 'D10a0g1p', 'the 11th at midnight is the 10th');
  assert.strictEqual(faceValue({ id: 'p', sel: dlg.cleanSel(endSel), ident: 'none', font: 31 }, NOW(10), O, { lv: { [faceSelKey({ id: 'p', sel: dlg.cleanSel(endSel), ident: 'none', font: 31 }, O)]: { value: endV, unit: '' } } }).value, 'Today', 'the (adjusted) end date is today');
  const row = { id: 'p', sel: dlg.cleanSel(endSel), ident: 'none', font: 31 };
  assert.strictEqual(faceValue(row, NOW(8), O, { lv: { [faceSelKey(row, O)]: { value: endV, unit: '' } } }).value, 'Thu');
});

test('Now line: an all-day event shows the tier format (no time)', () => {
  const row = { id: 'p', sel: dlg.cleanSel(Object.assign({ week: 'w', far: 'd', dfmt: 46 }, SEL)), ident: 'none', font: 31 };
  const key = dlg.selKey(dlg.placedSel(row, 7));
  const v = P.allDayValue(Date.UTC(2026, 11, 10) / 1000, 'w', 'd', 46);
  const now = (d) => dlg.nowText(row, { lv: { [key]: { value: v, unit: '' } } }, 7, (r) => faceValue(r, d, { defaultFont: 7, lang: 0 }, { lv: { [key]: { value: v, unit: '' } } }));
  assert.strictEqual(now(new Date(2026, 11, 8, 9, 30)), 'Now: Thu');
  assert.strictEqual(now(new Date(2026, 11, 1, 9, 30)), 'Now: 10 Dec');
  assert.strictEqual(now(new Date(2026, 11, 10, 9, 30)), 'Now: Today');
  assert.strictEqual(now(new Date(2026, 11, 11, 9, 30)), 'Now: Today', 'under way: Today');
});

test('all-day today: the word of the watch language (Finnish, Russian, Japanese, French)', () => {
  const row = { id: 'p', sel: dlg.cleanSel(SEL), ident: 'none', font: 31 };
  const v = P.allDayValue(Date.UTC(2026, 11, 10) / 1000);
  const at = (lang) => faceValue(row, new Date(2026, 11, 10, 9, 30), { defaultFont: 7, lang }, { lv: { [faceSelKey(row, { defaultFont: 7 })]: { value: v, unit: '' } } }).value;
  assert.deepStrictEqual([0, 1, 17, 20, 34].map(at), ['Today', 'Auj.', 'Сегодня', 'Tänään', '今日']);
});

test('dialog: the This week and Later rows show for an item with all-day events, the Date format too', () => {
  const row = { id: 'p', sel: Object.assign({}, SEL), ident: 'none', font: 31 };
  const keys = dlg.pluginDetailRows(row, CAT).map((x) => x.key);
  assert.ok(keys.indexOf('week') !== -1 && keys.indexOf('far') !== -1 && keys.indexOf('dfmt') !== -1);
});

test('textValue never yields a date mark (a text "D00a0g1l" gets a trailing space)', () => {
  assert.strictEqual(P.textValue('D00a0g1l'), 'D00a0g1l ');
  assert.strictEqual(P.textValue('D00a0g1'), 'D00a0g1');
  assert.strictEqual(P.textValue('D00a0g1L'), 'D00a0g1L');
  assert.strictEqual(P.textValue('D2620261206'), 'D2620261206', 'the earlier record form is plain text now');
});

test('resultFor: an all-day end at UTC midnight (exclusive) shows the last day of the event', () => {
  const sel = { category: 'calendar', item: 'event', property: 'ends_at', shape: 't' };
  assert.strictEqual(P.resultFor(0, sel, env({ ends_at: ts(INDEPENDENCE_DAY_UTC + 86400), all_day: flag(true) })).value, 'D00a0g1l');
  const start = { category: 'calendar', item: 'event', property: 'starts_at', shape: 't' };
  assert.strictEqual(P.resultFor(0, start, env({ starts_at: ts(INDEPENDENCE_DAY_UTC), all_day: flag(true) })).value, 'D00a0g1l', 'a start is not shifted');
});
