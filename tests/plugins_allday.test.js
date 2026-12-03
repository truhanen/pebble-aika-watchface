// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// All-day calendar events: their timestamp is UTC midnight, so a timestamp reading of an item with a boolean
// `all_day` shows the event's date (a date mark "D<id><yyyymmdd>" the watch formats like a DATE widget) instead of a
// clock time. Phone value, selection form, dialog row, face preview.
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

test('allDayValue: "D" + date widget id + the UTC calendar date, 11 bytes; default d.m. (26); bad input "--"', () => {
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC), 'D2620261206');
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC, 34), 'D3420261206');
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC, 45), 'D4520261206');
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC, 99), 'D2620261206', 'not a date widget: default');
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC + 86399), 'D2620261206', 'any time of the UTC day');
  assert.strictEqual(P.allDayValue(INDEPENDENCE_DAY_UTC - 1), 'D2620261205');
  assert.strictEqual(P.allDayValue(Date.UTC(2027, 0, 1) / 1000, 27), 'D2720270101');
  assert.strictEqual(Buffer.byteLength(P.allDayValue(INDEPENDENCE_DAY_UTC)), 11);
  assert.strictEqual(P.allDayValue(NaN), '--');
  assert.strictEqual(P.allDayValue(-5), '--');
  assert.strictEqual(P.allDayValue('x'), '--');
});

test('resultFor: an all-day event sends the date mark (whatever the time zone), a timed one the timestamp', () => {
  const sel = P.normalizeSelection(SEL);
  assert.deepStrictEqual(P.resultFor(0, sel, env({ starts_at: ts(INDEPENDENCE_DAY_UTC), all_day: flag(true) })), { slot: 0, value: 'D2620261206', unit: '' });
  const f = P.normalizeSelection(Object.assign({ dfmt: 31 }, SEL));
  assert.strictEqual(P.resultFor(0, f, env({ starts_at: ts(INDEPENDENCE_DAY_UTC), all_day: flag(true) })).value, 'D3120261206');
  assert.strictEqual(P.resultFor(0, sel, env({ starts_at: ts(1781787680), all_day: flag(false) })).value, 'T1781787680');
  assert.strictEqual(P.resultFor(0, sel, env({ starts_at: ts(1781787680) })).value, 'T1781787680', 'no all_day property: as before');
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
  const cat = { lv: { [key]: { value: 'D3420261206', unit: '' } } };
  assert.strictEqual(faceValue(row, new Date(2026, 5, 1), { defaultFont: 7 }, cat).value, '2026-12-06');
  const r26 = { id: 'p', sel: dlg.cleanSel(SEL), ident: 'none', font: 31 };
  const cat2 = { lv: { [faceSelKey(r26, { defaultFont: 7 })]: { value: 'D2620261206', unit: '' } } };
  assert.strictEqual(faceValue(r26, new Date(2026, 5, 1), { defaultFont: 7 }, cat2).value, '6.12.');
  const r30 = { id: 'p', sel: dlg.cleanSel(Object.assign({ dfmt: 32 }, SEL)), ident: 'none', font: 31 };
  const cat3 = { lv: { [faceSelKey(r30, { defaultFont: 7 })]: { value: 'D3220261206', unit: '' } } };
  assert.ok(/^[A-Za-zÀ-ÿ]+$/.test(faceValue(r30, new Date(2026, 5, 1), { defaultFont: 7, lang: 0 }, cat3).value), 'a weekday name');
});

test('textValue never yields a date mark (a text "D2620261206" gets a trailing space)', () => {
  assert.strictEqual(P.textValue('D2620261206'), 'D262026120 ');
  assert.strictEqual(P.textValue('D262026120x'), 'D262026120x');
});

test('resultFor: an all-day end at UTC midnight (exclusive) shows the last day of the event', () => {
  const sel = { category: 'calendar', item: 'event', property: 'ends_at', shape: 't' };
  assert.strictEqual(P.resultFor(0, sel, env({ ends_at: ts(INDEPENDENCE_DAY_UTC + 86400), all_day: flag(true) })).value, 'D2620261206');
  const start = { category: 'calendar', item: 'event', property: 'starts_at', shape: 't' };
  assert.strictEqual(P.resultFor(0, start, env({ starts_at: ts(INDEPENDENCE_DAY_UTC), all_day: flag(true) })).value, 'D2620261206', 'a start is not shifted');
});
