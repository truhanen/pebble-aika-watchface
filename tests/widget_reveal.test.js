// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Show units & headers on a shake, the phone side: the row model `reveal: {unit?, header?}`, the WidgetReveal bytes, the
// dialog's "only on shake" rows (with the hint while the global switch is off), the list summary marks, and the settings
// keys. The watch side is tests/test_reveal_list.c and test_reveal_calc.c.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { mount, SAMPLE_CATALOGUE, WEATHER } = require('./widget_list_harness');
const dlg = require('../src/pkjs/widget_list_payload') && require('../src/pkjs/config_widget_dialog');
const { widgetRevealToPayload, widgetListToPayload, widgetGfxToPayload, widgetHeaderRecords } = require('../src/pkjs/widget_list_payload');
const { applyWidgetLists } = require('../src/pkjs/config_apply');
const { buildConfigDict } = require('../src/pkjs/config_dict');
const { splitConfigDict } = require('../src/pkjs/config_send');
const { STRAIGHT_THROUGH_KEYS } = require('../src/pkjs/config_send_keys');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const w = (id, extra) => Object.assign({ id, ident: 'unit', font: 31 }, extra || {});
const hdr = { parts: ['name'], font: 0 };
const grp = (group, interval, delim, members) => ({ group, interval, delim, members });
const TEMP = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' };
const plug = (sel, extra) => Object.assign({ id: 'p', sel, ident: 'unit', font: 31 }, extra || {});
const open = (value, opts) => { const m = mount(value, Object.assign({ catalogue: SAMPLE_CATALOGUE }, opts || {})); return { m, d: m.open(0) }; };

test('cleanReveal: the unit flag needs the unit shown (no bar / graph), the header flag a header; nothing left = null', () => {
  const both = { unit: true, header: true };
  assert.deepStrictEqual(dlg.cleanReveal(both, w(10, { header: hdr })), both);
  assert.deepStrictEqual(dlg.cleanReveal(both, w(10)), { unit: true }, 'no header');
  assert.deepStrictEqual(dlg.cleanReveal(both, w(10, { ident: 'icon', header: hdr })), { header: true }, 'the icon is not a unit');
  assert.deepStrictEqual(dlg.cleanReveal(both, w(10, { gfx: { kind: 'bar' } })), null, 'a bar has no unit and (here) no header');
  assert.deepStrictEqual(dlg.cleanReveal(both, w(10, { header: { text: '', font: 0 } })), { unit: true }, 'an empty custom text draws no header');
  assert.strictEqual(dlg.cleanReveal(both, w(0)), null);
  assert.strictEqual(dlg.cleanReveal({ unit: 1, header: 'yes' }, w(10, { header: hdr })), null, 'only true counts');
  assert.strictEqual(dlg.cleanReveal(null, w(10)), null);
});

test('WidgetReveal bytes: 3 per row [list][slot | member << 4][mask 1 unit, 2 header]; cleaned against the row; none = no bytes', () => {
  const g = grp('vstack', 3, 0, [w(10), w(2, { ident: 'icon', header: hdr, reveal: { header: true } })]);
  g.members[0].reveal = { unit: true };
  const lists = [[], [w(10, { reveal: { unit: true, header: true }, header: hdr }), g], [w(12, { reveal: { unit: true } })]];
  assert.deepStrictEqual(widgetRevealToPayload(lists), [1, 0, 3, 1, 1, 1, 1, 1 | (1 << 4), 2, 2, 0, 1]);
  // a flag whose part is gone is dropped: no header on the first row, the unit shown as an icon on the second
  assert.deepStrictEqual(widgetRevealToPayload([[w(10, { reveal: { header: true } }), w(2, { ident: 'icon', reveal: { unit: true } })], [], []]), []);
  assert.deepStrictEqual(widgetRevealToPayload([[w(10), w(2)], [], []]), [], 'no reveal = no bytes');
});

test('plugin rows carry the flags through the slot allocation; a stored config without reveal sends byte-identical lists, alarms, headers and gfx', () => {
  const store = { m: {}, getItem(k) { return k in this.m ? this.m[k] : null; }, setItem(k, v) { this.m[k] = String(v); } };
  const rows = (rv) => ({ WidgetList: [plug(TEMP, Object.assign({ header: hdr }, rv ? { reveal: rv } : {})), w(10, { header: { text: 'Steps', font: 0 }, alarm: { op: '<', value: 5, show: true } })],
    WidgetListCenter: [], WidgetListRight: [] });
  const plain = applyWidgetLists(rows(null), store).dict;
  assert.strictEqual(plain.WidgetReveal, undefined);
  const sel = applyWidgetLists(rows({ unit: true, header: true }), store).dict;
  assert.deepStrictEqual(sel.WidgetReveal, [1, 0, 3]);
  ['SettingCenterWidgetList', 'SettingWidgetList', 'SettingRightWidgetList', 'WidgetAlarms', 'WidgetHeaders'].forEach((k) => {
    assert.deepStrictEqual(sel[k], plain[k], k + ' does not change');
  });
});

test('the settings keys: toggle and duration are sent straight through (off / 4 s by default on the watch)', () => {
  assert.ok(STRAIGHT_THROUGH_KEYS.indexOf('SettingRevealOnShake') !== -1);
  assert.ok(STRAIGHT_THROUGH_KEYS.indexOf('SettingRevealSeconds') !== -1);
  const store = { m: {}, getItem(k) { return k in this.m ? this.m[k] : null; }, setItem(k, v) { this.m[k] = String(v); } };
  const d = buildConfigDict({ SettingRevealOnShake: true, SettingRevealSeconds: '6', WidgetList: [w(10, { reveal: { unit: true } })], WidgetListCenter: [], WidgetListRight: [] }, store, () => 30, () => {});
  assert.strictEqual(d.SettingRevealOnShake, 1);
  assert.strictEqual(d.SettingRevealSeconds, 6);
  assert.deepStrictEqual(d.WidgetReveal, [1, 0, 1]);
  assert.strictEqual(splitConfigDict(d).length, 1, 'packed with the lists');
  const off = buildConfigDict({ SettingRevealOnShake: false, WidgetList: [], WidgetListCenter: [], WidgetListRight: [] }, store, () => 30, () => {});
  assert.strictEqual(off.SettingRevealOnShake, 0);
});

test('the Clay page has the toggle (off) and the duration (3 / 4 / 6 s, default 4)', () => {
  const clay = require('../src/pkjs/config_clay');
  const items = [];
  const walk = (a) => a.forEach((i) => { items.push(i); if (i.items) { walk(i.items); } });
  walk(clay.default || clay);
  const t = items.find((i) => i.messageKey === 'SettingRevealOnShake');
  const s = items.find((i) => i.messageKey === 'SettingRevealSeconds');
  assert.strictEqual(t.type, 'toggle');
  assert.strictEqual(t.defaultValue, false);
  assert.deepStrictEqual(s.options.map((o) => o.value), ['3', '4', '6']);
  assert.strictEqual(s.defaultValue, '4');
});

test('dialog: "Show unit - Only on shake" under Beside value for a unit, "Show header" under the header; each toggles and survives Done', () => {
  const { m, d } = open([plug(TEMP, { header: hdr })]);
  const keys = d.rowKeys();
  assert.strictEqual(keys[keys.indexOf('ident') + 1], 'rvunit');
  assert.strictEqual(keys[keys.indexOf('hfont') + 1], 'rvhead');
  assert.deepStrictEqual(d.chips('rvunit'), ['Only on shake']);
  assert.deepStrictEqual(d.on('rvunit'), []);
  d.tap('rvunit', 'Only on shake');
  d.tap('rvhead', 'Only on shake');
  assert.deepStrictEqual(d.on('rvunit'), ['Only on shake']);
  assert.deepStrictEqual(d.on('rvhead'), ['Only on shake']);
  d.done().click();
  assert.deepStrictEqual(m.value()[0].reveal, { unit: true, header: true });
  const d2 = m.open(0);
  assert.deepStrictEqual(d2.on('rvunit'), ['Only on shake']);
  d2.tap('rvunit', 'Only on shake');   // off again
  d2.done().click();
  assert.deepStrictEqual(m.value()[0].reveal, { header: true });
});

test('dialog: not offered without a unit (Icon / Nothing, Icon only, a bar) or without a header', () => {
  const { d } = open([plug(TEMP)]);
  assert.strictEqual(d.rowKeys().indexOf('rvhead'), -1, 'no header');
  assert.notStrictEqual(d.rowKeys().indexOf('rvunit'), -1);
  d.tap('ident', 'Nothing');
  assert.strictEqual(d.rowKeys().indexOf('rvunit'), -1, 'Nothing');
  const bar = open([w(10, { ident: 'icon' })]);
  bar.d.tap('shape', 'Bar');
  assert.strictEqual(bar.d.rowKeys().indexOf('rvunit'), -1, 'a bar draws no unit');
  const ico = open([w(10, { ident: 'icon', header: hdr })]);
  assert.strictEqual(ico.d.rowKeys().indexOf('rvunit'), -1, 'an icon beside the value');
  assert.notStrictEqual(ico.d.rowKeys().indexOf('rvhead'), -1, 'the header still offers it');
  const none = open([w(0)]);
  assert.strictEqual(none.d.rowKeys().indexOf('rvhead'), -1);
});

test('dialog: the flag of a part that goes away leaves with Done (the unit switched to Nothing, the header to None)', () => {
  const { m, d } = open([plug(TEMP, { header: hdr, reveal: { unit: true, header: true } })]);
  d.tap('ident', 'Nothing');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].reveal, { header: true });
  const d2 = m.open(0);
  d2.tap('header', 'None');
  d2.done().click();
  assert.strictEqual(m.value()[0].reveal, undefined);
});

test('dialog: while "Shake to show units & headers" is off the rows stay editable and carry the hint; on, no hint', () => {
  const rows = dlg.detailRows(plug(TEMP, { header: hdr }), SAMPLE_CATALOGUE, 5, '', undefined, undefined, { placement: true, header: true, reveal: false });
  const rv = rows.filter((r) => r.key === 'rvunit' || r.key === 'rvhead');
  assert.strictEqual(rv.length, 2);
  rv.forEach((r) => { assert.ok(/Shake to show units & headers/.test(r.hint), r.key); assert.strictEqual(r.multi, true); });
  const on = dlg.detailRows(plug(TEMP, { header: hdr }), SAMPLE_CATALOGUE, 5, '', undefined, undefined, { placement: true, header: true, reveal: true });
  on.filter((r) => r.key === 'rvunit' || r.key === 'rvhead').forEach((r) => assert.strictEqual(r.hint, ''));
  // the dialog prints the hint
  const { d } = open([plug(TEMP, { header: hdr })]);
  assert.ok(/Shake to show units & headers/.test(d.overlay.querySelector('.wd-drow[data-row="rvunit"]').textContent));
});

test('the list summary: "Vu" for a unit only on a shake, "h" for a header only on a shake ("VU" / "H" as always)', () => {
  const m = mount([plug(TEMP, { header: hdr }), plug(TEMP, { header: hdr, reveal: { unit: true, header: true } })], { catalogue: SAMPLE_CATALOGUE });
  const idt = Array.from(m.root.querySelectorAll('.wl-row > .wl-main .wl-idt')).map((e) => e.textContent);
  const h = Array.from(m.root.querySelectorAll('.wl-row > .wl-main .wl-hdr')).map((e) => e.textContent);
  assert.deepStrictEqual(idt, ['VU', 'Vu']);
  assert.deepStrictEqual(h, ['H', 'h']);
  assert.ok(/only on shake/.test(m.root.querySelectorAll('.wl-hdr')[1].getAttribute('title')));
});

test('contract sync: record size, limit, persist key 366 and message keys agree across reveal_list.h, widget_list_payload.ts, package.json and the contract', () => {
  const h = read('src/c/reveal_list.h');
  const num = (name) => Number(h.match(new RegExp('#define ' + name + '\\s+(\\d+)'))[1]);
  const { REVEAL_MAX_RECORDS, revealRecordsToPayload } = require('../src/pkjs/widget_list_payload');
  assert.strictEqual(num('REVEAL_MAX_RECORDS'), REVEAL_MAX_RECORDS);
  assert.strictEqual(num('REVEAL_RECORD_BYTES'), revealRecordsToPayload([{ list: 0, slot: 0, mask: 1 }]).length);
  assert.strictEqual(num('REVEAL_UNIT'), 1);
  assert.strictEqual(num('REVEAL_HEADER'), 2);
  assert.ok(num('REVEAL_MAX_RECORDS') * num('REVEAL_RECORD_BYTES') <= 256, 'one persist value');
  const key = Number(read('src/c/reveal.h').match(/#define REVEAL_PERSIST_KEY\s+(\d+)/)[1]);
  assert.ok(new RegExp('persist key \\*\\*' + key + '\\*\\*').test(read('docs/widget_contract.md')), 'the contract names the key');
  const used = ['alarms', 'headers', 'plugin', 'settings', 'gfx'].map((n) => read('src/c/' + n + '.h')).join('\n');
  assert.ok(!new RegExp('\\b' + key + '\\b').test(used.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')), 'key ' + key + ' is free');
  const pkg = JSON.parse(read('package.json'));
  ['WidgetReveal', 'SettingRevealOnShake', 'SettingRevealSeconds', 'TestReveal'].forEach((k) => assert.ok(pkg.pebble.messageKeys.indexOf(k) !== -1, k));
  const seconds = read('src/c/reveal_calc.h').match(/RV_SECONDS_DEFAULT\s+(\d+)/)[1];
  assert.strictEqual(seconds, '4');
});
