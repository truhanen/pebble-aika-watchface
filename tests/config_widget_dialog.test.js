// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The widget picker dialog (config_widget_dialog.ts, inlined into the widgetList component):
// the entry list, search, detail chips, identifier modes, the 32-selection limit and the
// behaviour without a catalogue. Driven through the component in jsdom; the pure model
// functions are tested directly.

const test = require('node:test');
const assert = require('node:assert');
const { mount, SAMPLE_CATALOGUE, WEATHER } = require('./widget_list_harness');
const dlg = require('../src/pkjs/config_widget_dialog');
const { STATIC_WIDGETS } = require('../src/pkjs/widget_options');

const w = (id, font) => ({ id, ident: 'icon', font: font === undefined ? 31 : font });
const TEMP = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' };
const plug = (sel, ident, font) => ({ id: 'p', sel, ident: ident || 'unit', font: font === undefined ? 31 : font });
const open = (value, opts) => { const m = mount(value || [w(0)], Object.assign({ catalogue: SAMPLE_CATALOGUE }, opts || {})); return { m, d: m.open(0) }; };

// ----------------------------------------------------------------------- entry list

test('list: EMPTY, Rotating, then one entry per native category (a lone native keeps its label)', () => {
  const { d } = open();
  const items = d.items();
  assert.deepStrictEqual(items.slice(0, 2), ['EMPTY', '▦ Group']);
  const natives = ['TIME', 'DATE', 'HEALTH', 'SLEEP', 'BATTERY percentage', 'MISC bluetooth'];
  // the native entries appear in order (plugin entries are interleaved, never reorder them)
  const filtered = items.filter((l) => natives.indexOf(l) !== -1);
  assert.deepStrictEqual(filtered, natives);
  assert.ok(items.indexOf('TIME digital') === -1, 'the variants are in the Reading dropdown');
});

test('list: one plugin entry per (plugin, category, item) with a n / i / t property, labelled CATEGORY Plugin: item', () => {
  const items = open().d.items();
  assert.ok(items.indexOf('WEATHER Weather: location') !== -1);
  assert.ok(items.indexOf('PHONE Phone: phone state') !== -1, 'item humanised');
  assert.ok(items.indexOf('CALENDAR Calendar: event') !== -1);
  assert.ok(items.indexOf('ELECTR Spot price: spot price') !== -1, 'electricity category word is ELECTR');
  assert.ok(items.indexOf('FINANCE Prices: crypto') !== -1 && items.indexOf('FINANCE Prices: currency') !== -1, 'a finance plugin is listed like any other');
  assert.ok(!items.some((l) => /Prefs|units/.test(l)), 'preferences skipped');
  assert.ok(items.indexOf('MISC Misc: series only') !== -1, 'a series-only item is listed: its reading is a statistic');
});

test('list: a plugin entry follows the last native entry of its category; other categories come after, A-Z', () => {
  const items = open().d.items();
  const at = (l) => items.indexOf(l);
  assert.ok(items.indexOf('WEATHER condition') === -1 && !items.some((l) => /max rain/.test(l)), 'no native weather entries any more');
  assert.ok(items.indexOf('ELECTR price') === -1, 'no native electricity entries any more: a plugin entry replaces them');
  assert.ok(at('CALENDAR Calendar: event') < at('ELECTR Spot price: spot price') && at('ELECTR Spot price: spot price') < at('PHONE Phone: phone state'), 'A-Z with the other plugin categories');
  const lastNative = Math.max.apply(null, STATIC_WIDGETS.map((o) => at(o.label)));
  assert.ok(at('CALENDAR Calendar: event') > lastNative && at('PHONE Phone: phone state') > lastNative);
  assert.ok(at('CALENDAR Calendar: event') < at('PHONE Phone: phone state'), 'A-Z');
  assert.ok(at('PHONE Phone: phone state') < at('WEATHER Weather: location'), 'WEATHER has no native entries: it sorts A-Z with the plugin categories');
  assert.ok(at('WEATHER Weather: location') > lastNative);
});

test('list: two plugins serving the same item are both listed, in catalogue order', () => {
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOGUE));
  cat.c[0].p.push({ u: 'fmi', n: 'FMI', i: [{ i: 'location', m: 1, s: [['temperature', 'n']] }] });
  const items = open([w(0)], { catalogue: cat }).d.items();
  const a = items.indexOf('WEATHER Weather: location');
  assert.strictEqual(items[a + 1], 'WEATHER FMI: location');
});

test('list: plugin entries show a ›, the current choice a ●', () => {
  const { d } = open([plug(TEMP)]);
  assert.deepStrictEqual(d.current(), ['WEATHER Weather: location']);
  const el = d.item('WEATHER Weather: location');
  assert.ok(el.classList.contains('wd-cur'));
  assert.strictEqual(el.querySelector('.wd-mark').textContent, '●');
  assert.strictEqual(el.querySelector('.wd-more').textContent, '›');
  assert.strictEqual(d.item('MISC bluetooth').querySelector('.wd-more'), null);
  assert.strictEqual(d.item('TIME').querySelector('.wd-more').textContent, '›', 'a category entry has a Reading dropdown');
  assert.strictEqual(d.item('MISC bluetooth').querySelector('.wd-mark').textContent, '');
  assert.strictEqual(d.overlay.querySelectorAll('.wd-cur').length, 1);
});

test('list: a native row marks its native entry', () => {
  const { d } = open([w(10)]);
  assert.deepStrictEqual(d.current(), ['HEALTH']);
  assert.deepStrictEqual(d.on('nreading'), ['steps']);
});

test('list: flat rows, no category headers', () => {
  const { d } = open();
  assert.strictEqual(d.overlay.querySelectorAll('.wd-list > *:not(.wd-item)').length, 0);
});

// --------------------------------------------------------------------------- search

test('search filters on any word, case-insensitively', () => {
  const { d } = open();
  d.search('steps');
  assert.deepStrictEqual(d.items(), ['HEALTH'], 'a category entry matches its readings');
  d.search('week');
  assert.deepStrictEqual(d.items(), ['DATE']);
  d.search('BEATS');
  assert.deepStrictEqual(d.items(), ['TIME']);
  d.search('date wkday');
  assert.deepStrictEqual(d.items(), ['DATE']);
  d.search('weather LOCATION');
  assert.deepStrictEqual(d.items(), ['WEATHER Weather: location']);
  d.search('  phone  ');
  assert.deepStrictEqual(d.items(), ['PHONE Phone: phone state']);
  d.search('prices');
  assert.deepStrictEqual(d.items(), ['FINANCE Prices: crypto', 'FINANCE Prices: currency']);
  d.search('nonexistentzz');
  assert.deepStrictEqual(d.items(), []);
  assert.ok(/No match/.test(d.overlay.querySelector('.wd-list').textContent));
  d.search('');
  assert.ok(d.items().length > 11);
});

test('a plugin entry can be picked from a search result', () => {
  const { m, d } = open();
  d.search('calendar');
  d.pick('CALENDAR Calendar: event');
  assert.deepStrictEqual(d.on('reading'), ['Starts at']);
  d.done().click();
  assert.strictEqual(m.value()[0].sel.property, 'starts_at');
  assert.strictEqual(m.value()[0].sel.shape, 't');
});

// ------------------------------------------------------------------ detail chips

test('native entries show only Show as / Font / Beside value; Empty only Font; the Group entry its type', () => {
  const { d } = open([w(10)]);
  assert.deepStrictEqual(d.rowKeys(), ['nreading', 'shape', 'font', 'ident', 'header', 'aop']);   // steps: alarmable (the Alarm block closes the dialog)
  d.pick('EMPTY');
  assert.deepStrictEqual(d.rowKeys(), ['font']);
  d.pick('MISC bluetooth');
  assert.deepStrictEqual(d.rowKeys(), ['shape', 'font', 'ident', 'header', 'aop']);   // a boolean: Show as Value / Icon only, beside it Icon / Nothing
  d.pick('▦ Group');
  assert.deepStrictEqual(d.rowKeys(), ['gtype'], 'the Group entry: only its type');
  d.pick('DATE d.m.');
  assert.deepStrictEqual(d.rowKeys(), ['nreading', 'font', 'header'], 'dates have no identifier');
});

test('Which: only for multi-instance items, labelled by name else 1st / 2nd', () => {
  const { d } = open();
  d.pick('WEATHER Weather: location');
  assert.deepStrictEqual(d.rowKeys(), ['wmode', 'which', 'reading', 'shape', 'font', 'ident','rvunit', 'icon', 'dp', 'header', 'aop', 'refresh', 'trim']);
  assert.deepStrictEqual(d.allRowKeys().slice(-2), ['refresh', 'trim'], 'Refresh and Drop leading digits live in OTHER');
  assert.deepStrictEqual(d.chips('which').slice(0, 2), ['1st Jyväskylä', '2nd Helsinki'], 'a new pick is By Position');
  assert.deepStrictEqual(d.on('which'), ['1st Jyväskylä']);
  d.tap('wmode', 'Name');
  assert.deepStrictEqual(d.chips('which'), ['Jyväskylä', 'Helsinki']);
  assert.deepStrictEqual(d.on('which'), ['Jyväskylä']);
  d.pick('PHONE Phone: phone state');
  assert.deepStrictEqual(d.rowKeys(), ['reading', 'shape', 'font', 'ident','rvunit', 'dp', 'header', 'aop', 'refresh', 'trim']);
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOGUE));
  cat.c[0].p[0].i[0].n = [{ i: 'a', n: '' }, { i: 'b', n: '' }, { i: 'c', n: '' }];
  const o = open([w(0)], { catalogue: cat });
  o.d.pick('WEATHER Weather: location');
  o.d.tap('wmode', 'Name');
  assert.deepStrictEqual(o.d.chips('which'), ['1st', '2nd', '3rd']);
});

test('Reading: numeric, timestamp and icon and series properties (icon "Name: Icon", series "Name: Series")', () => {
  const { d } = open();
  d.pick('WEATHER Weather: location');
  assert.deepStrictEqual(d.chips('reading'), ['Temperature', 'High', 'Low', 'UV index', 'Condition: Icon', 'Hourly temperature: Series', 'Condition: Stack', 'Instance count']);
  assert.deepStrictEqual(d.on('reading'), ['Temperature'], 'first property');
  d.pick('ELECTR Spot price: spot price');
  assert.deepStrictEqual(d.chips('reading'), ['Price', 'Next cheap']);
});

test('Icon: only for a numeric / timestamp reading of an item with an icon property; none + the icons', () => {
  const { d } = open();
  d.pick('WEATHER Weather: location');
  assert.deepStrictEqual(d.chips('icon'), ['None', 'Condition']);
  assert.deepStrictEqual(d.on('icon'), ['None']);
  d.tap('reading', 'Condition: Icon');
  assert.ok(d.rowKeys().indexOf('icon') === -1, 'no Icon row for an icon reading');
  d.tap('reading', 'High');
  assert.ok(d.rowKeys().indexOf('icon') !== -1);
  d.pick('PHONE Phone: phone state');
  assert.ok(d.rowKeys().indexOf('icon') === -1, 'no icon property on this item');
});

test('picking a different pair resets to the first instance and first reading; the same pair keeps them', () => {
  const { d } = open([plug(Object.assign({}, TEMP, { instanceId: 'u-hki', property: 'low' }))]);
  assert.deepStrictEqual(d.on('which'), ['Helsinki']);
  assert.deepStrictEqual(d.on('reading'), ['Low']);
  d.pick('WEATHER Weather: location');                         // already current: unchanged
  assert.deepStrictEqual(d.on('reading'), ['Low']);
  d.pick('PHONE Phone: phone state');
  d.pick('WEATHER Weather: location');
  assert.deepStrictEqual(d.on('which'), ['1st Jyväskylä']);
  assert.deepStrictEqual(d.on('reading'), ['Temperature']);
});

test('the chips write the selection: instanceId, property + shape, iconProperty', () => {
  const { m, d } = open();
  d.pick('WEATHER Weather: location');
  d.tap('wmode', 'Name');
  d.tap('which', 'Helsinki');
  d.tap('icon', 'Condition');
  d.done().click();
  const s = m.value()[0].sel;
  assert.strictEqual(s.instanceId, 'u-hki');
  assert.strictEqual(s.iconProperty, 'condition');
  assert.strictEqual(s.property, 'temperature');
  assert.strictEqual(s.shape, 'n');
  assert.strictEqual(m.value()[0].ident, 'icon', 'adding an icon switches to VI');
  assert.strictEqual(m.label(0), 'WEATHER Temperature · Helsinki');
});

test('Font dropdown: no separate "default" item; the real column-default font carries "(default)" and stores 31, other fonts store themselves', () => {
  const { m, d } = open([w(10)], { config: { defaultFont: 5 } });
  const chips = d.chips('font');
  assert.deepStrictEqual(chips, dlg.FONT_PICKER_ORDER.map((i) => dlg.FONT_OPTIONS[i] + (i === 5 ? ' (default)' : '')));
  assert.ok(!chips.some((c) => /^default/.test(c)));
  assert.deepStrictEqual(d.on('font'), ['M Gothic (default)']);
  d.tap('font', '2XL Leco 36');
  d.tap('ident', 'Unit');
  d.done().click();
  assert.deepStrictEqual(m.value(), [{ id: 10, ident: 'unit', font: 12 }]);
  const o = open([w(10, { font: 12 })], { config: { defaultFont: 5 } });
  o.d.tap('font', 'M Gothic (default)');
  o.d.tap('ident', 'Unit');
  o.d.done().click();
  assert.deepStrictEqual(o.m.value(), [{ id: 10, ident: 'unit', font: 31 }], 'picking the default item follows the column default again');
  const e = open([w(10, { font: 5 })], { config: { defaultFont: 5 } });
  assert.deepStrictEqual(e.d.on('font'), ['M Gothic (default)'], 'a stored explicit font equal to the default shows as that item');
  const c = open([w(10)], { config: { defaultFont: 7 } });
  assert.ok(c.d.chips('font').indexOf('XL Bitham (default)') !== -1, 'the centre column default is XL Bitham');
  assert.deepStrictEqual(c.d.on('font'), ['XL Bitham (default)']);
});

// ------------------------------------------------------------------ identifier modes

test('Shown as: native widgets offer what identModes says', () => {
  const { d } = open([w(10)]);
  assert.deepStrictEqual(d.chips('ident'), ['Icon', 'Unit', 'Custom text', 'Nothing']);
  d.pick('DATE week number');
  assert.deepStrictEqual(d.chips('ident'), ['Unit', 'Custom text', 'Nothing']);
  assert.deepStrictEqual(d.on('ident'), ['Unit']);
});

test('Shown as: a plugin value without an icon offers VU / V', () => {
  const { d } = open();
  d.pick('PHONE Phone: phone state');
  assert.deepStrictEqual(d.chips('ident'), ['Unit', 'Custom text', 'Nothing']);
  assert.deepStrictEqual(d.on('ident'), ['Unit']);
});

test('Shown as: a plugin value with an icon property offers VI / VU / V / I', () => {
  const { d } = open();
  d.pick('WEATHER Weather: location');
  assert.deepStrictEqual(d.chips('ident'), ['Unit', 'Custom text', 'Nothing']);
  d.tap('icon', 'Condition');
  assert.deepStrictEqual(d.chips('ident'), ['Icon', 'Unit', 'Custom text', 'Nothing']);
  assert.deepStrictEqual(d.on('ident'), ['Icon']);
  d.tap('icon', 'None');
  assert.deepStrictEqual(d.chips('ident'), ['Unit', 'Custom text', 'Nothing']);
  assert.deepStrictEqual(d.on('ident'), ['Unit']);
});

test('Shown as: a plugin icon property is I only, fixed', () => {
  const { m, d } = open();
  d.pick('WEATHER Weather: location');
  d.tap('reading', 'Condition: Icon');
  assert.strictEqual(d.rowKeys().indexOf('ident'), -1, 'an icon reading has no Beside value / Show as row (nothing to choose)');
  assert.strictEqual(d.rowKeys().indexOf('shape'), -1);
  d.done().click();
  assert.strictEqual(m.root.querySelector('.wl-row .wl-idt').textContent, 'I');
  assert.strictEqual(m.value()[0].sel.shape, 'i');
  assert.strictEqual(m.value()[0].ident, 'icon');
});

test('switching the reading to an icon and back keeps a valid identifier', () => {
  const { d } = open();
  d.pick('WEATHER Weather: location');
  d.tap('ident', 'Nothing');
  d.tap('reading', 'Condition: Icon');
  d.tap('reading', 'High');
  assert.deepStrictEqual(d.on('ident'), ['Unit'], 'back on a value the invalid \u25C9 falls back to the first mode');
});

// ------------------------------------------------------------------ 32-selection limit

// n distinct selections spread over rows (a list holds at most 16): two plain rows, the rest in
// rotating groups of up to 6 members.
function manySels(n) {
  const all = Array.from({ length: n }, (_, i) => plug({ plugin: 'p', category: 'misc', item: 'x', property: 'p' + i, shape: 'n' }));
  const out = all.slice(0, Math.min(2, n));
  for (let i = 2; i < n; i += 6) { out.push({ group: 'rotate', interval: 3, members: all.slice(i, i + 6) }); }
  return out;
}

test('limit: Done is disabled with a note when a new selection would be the 33rd', () => {
  const m = mount(manySels(32).concat([w(0)]), { catalogue: SAMPLE_CATALOGUE });
  const d = m.open(m.rows().length - 1);
  assert.strictEqual(d.step(), 1, 'an Empty slot opens the picker');
  assert.ok(d.doneDisabled(), 'Done waits for a pick');
  d.pick('PHONE Phone: phone state');
  assert.strictEqual(d.step(), 2);
  assert.ok(d.doneDisabled());
  assert.ok(/32/.test(d.note()));
  d.done().click();                                           // ignored
  assert.ok(m.doc.querySelector('.wd-overlay'));
  d.pick('TIME digital');
  assert.ok(!d.doneDisabled());
  assert.strictEqual(d.note(), '');
});

test('limit: the 32nd selection is fine; a freed slot (replacing a placed selection) can be reused', () => {
  const m = mount(manySels(31).concat([w(0)]), { catalogue: SAMPLE_CATALOGUE });
  let d = m.open(m.rows().length - 1);
  d.pick('PHONE Phone: phone state');
  assert.ok(!d.doneDisabled(), 'the 32nd');
  d.cancel();
  const m2 = mount(manySels(32), { catalogue: SAMPLE_CATALOGUE });
  d = m2.open(0);                                             // row 0 holds its own selection
  d.pick('PHONE Phone: phone state');
  assert.ok(!d.doneDisabled(), 'replacing row 0 frees its slot');
});

test('limit: re-using a selection that is placed elsewhere does not add a distinct one', () => {
  const cat = { v: 2, c: [{ c: 'misc', p: [{ u: 'p', n: 'P', i: [{ i: 'x', s: [['p0', 'n'], ['p1', 'n']] }] }] }] };
  const m = mount(manySels(32), { catalogue: cat });
  const d = m.open(0);
  d.tap('reading', 'P1');                                     // p1 sits in row 1
  assert.ok(!d.doneDisabled());
});

test('limit: selections in the other widgetList components count', () => {
  const other = mount(manySels(32), { catalogue: SAMPLE_CATALOGUE });
  const m = mount([w(0)], { catalogue: SAMPLE_CATALOGUE, items: [{ $element: other.self.$element, get: () => other.value() }] });
  const d = m.open(0);
  d.pick('PHONE Phone: phone state');
  assert.ok(d.doneDisabled());
});

test('limit: rotating members count too', () => {
  const m = mount(manySels(32).concat([w(0)]), { catalogue: SAMPLE_CATALOGUE });
  assert.ok(m.value().some((e) => e.group), 'the selections sit in groups');
  const d = m.open(m.rows().length - 1);
  d.pick('PHONE Phone: phone state');
  assert.ok(d.doneDisabled());
});

// ------------------------------------------------------------- no catalogue / unavailable

test('without a catalogue there are no plugin entries', () => {
  [undefined, null, '', 'not json', { v: 2, c: [] }].forEach((cat) => {
    const m = mount([w(0)], { catalogue: cat });
    const items = m.open(0).items();
    assert.ok(!items.some((l) => /›|Weather:|Phone:/.test(l)));
    assert.strictEqual(items.length, 2 + 6 + 1, 'EMPTY, Rotating, the native categories and the statistic preset');
    assert.strictEqual(items[items.length - 1], 'STAT hi rain 12 h');
  });
});

test('a saved plugin row without the catalogue: stored label, "plugin not available", font / identifier still work', () => {
  const sel = Object.assign({}, TEMP, { label: 'WEATHER Temperature · Jyväskylä' });
  const m = mount([plug(sel, 'unit', 31)]);
  const d = m.open(0);
  assert.deepStrictEqual(d.current(), []);
  assert.ok(/WEATHER Temperature · Jyväskylä: plugin not available/.test(d.note()));
  assert.deepStrictEqual(d.rowKeys(), ['font', 'ident','rvunit', 'header', 'aop'], 'no plugin chips without the catalogue');
  assert.deepStrictEqual(d.chips('ident'), ['Unit', 'Custom text', 'Nothing']);
  assert.ok(!d.doneDisabled());
  d.tap('font', 'L Leco'); d.tap('ident', 'Nothing');
  d.done().click();
  const v = m.value()[0];
  assert.strictEqual(v.id, 'p');
  assert.deepStrictEqual([v.font, v.ident, v.sel.property], [9, 'none', 'temperature']);
});

test('a saved plugin row can be replaced by another widget when the plugin is gone', () => {
  const m = mount([plug(Object.assign({}, TEMP, { label: 'WEATHER Temperature' }))]);
  const d = m.open(0);
  d.pick('HEALTH steps'); d.done().click();
  assert.strictEqual(m.value()[0].id, 10);
});

test('the dialog follows the catalogue arriving late (AFTER_BUILD redraws the rows)', () => {
  const sel = Object.assign({}, TEMP);
  delete sel.label;
  let cat = null;
  const m = mount([plug(sel)], { catalogue: undefined });
  assert.strictEqual(m.label(0), 'WEATHER Temperature');
  m.store.get = () => JSON.stringify(SAMPLE_CATALOGUE);
  m.handlers.forEach(([ev, fn]) => { if (ev === 'afterBuild') { fn(); } });
  assert.strictEqual(m.label(0), 'WEATHER Temperature · Jyväskylä');
});

// ---------------------------------------------------------------------- pure functions

test('selKey ignores the label and treats shape "icon" / absent like "i" / "n"', () => {
  const a = dlg.cleanSel({ plugin: 'p', category: 'c', item: 'i', property: 'x', shape: 'icon', label: 'A' });
  const b = dlg.cleanSel({ plugin: 'p', category: 'c', item: 'i', property: 'x', shape: 'i', label: 'B' });
  assert.strictEqual(dlg.selKey(a), dlg.selKey(b));
  const n1 = dlg.cleanSel({ category: 'c', item: 'i', property: 'x' });
  const n2 = dlg.cleanSel({ category: 'c', item: 'i', property: 'x', shape: 'n', instanceId: 7 });
  assert.notStrictEqual(dlg.selKey(n1), dlg.selKey(n2), 'instance is part of the identity');
  assert.strictEqual(n2.instanceId, '7');
  assert.strictEqual(dlg.cleanSel({ category: 'c', item: 'i' }), null);
  assert.strictEqual(dlg.cleanSel({ category: 'c', item: 'i', property: 'x', shape: 'i', iconProperty: 'y' }).iconProperty, undefined);
});

test('collectSels: distinct selections of all lists incl. rotating members, first-seen order', () => {
  const s = (p) => plug({ plugin: 'p', category: 'c', item: 'i', property: p, shape: 'n' });
  const out = dlg.collectSels([[s('a'), w(10), { group: 'rotate', interval: 3, members: [s('b'), s('a')] }], [s('c'), s('b')]]);
  assert.deepStrictEqual(out.map((x) => x.property), ['a', 'b', 'c']);
});

test('ordinal', () => {
  assert.deepStrictEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(dlg.ordinal),
    ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th']);
});

test('migrateLegacyEntry / migrateLegacyList', () => {
  const legacy = [{ plugin: 'p', category: 'weather', item: 'location', property: 'temperature' }, null,
    { category: 'weather', item: 'location', property: 'condition', shape: 'icon', plugin: 'p' }];
  const e = dlg.migrateLegacyEntry({ id: 144, ident: 'unit', font: 5 }, legacy);
  assert.deepStrictEqual(e, { id: 'p', ident: 'unit', font: 5, sel: { plugin: 'p', category: 'weather', item: 'location', property: 'temperature', shape: 'n' } });
  assert.strictEqual(dlg.migrateLegacyEntry({ id: 145, ident: 'unit', font: 5 }, legacy).id, 0);
  assert.strictEqual(dlg.migrateLegacyEntry({ id: 175, font: 5 }, legacy).id, 0);
  const nat = { id: 10, ident: 'icon', font: 31 };
  assert.strictEqual(dlg.migrateLegacyEntry(nat, legacy), nat, 'natives untouched');
  assert.strictEqual(dlg.migrateLegacyEntry({ id: 176 }, legacy).id, 176);
  const r = dlg.migrateLegacyList([nat, { group: 'rotate', interval: 2, members: [{ id: 146, ident: 'icon', font: 31 }, nat] }], legacy);
  assert.ok(r.changed);
  assert.strictEqual(r.list[1].members[0].sel.shape, 'i');
  assert.strictEqual(r.list[1].interval, 2);
  assert.ok(!dlg.migrateLegacyList([nat], legacy).changed);
});

// ----------------------------------------------------------------------- series statistics (phase 6)

const HOURLY = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'hourly_temperature', shape: 's', stat: { fn: 'hi', hours: 12 } };

test('Reading lists the series property labelled "series"; picking it adds Function (hi) and a free-integer Window (12 h)', () => {
  const { m, d } = open();
  d.pick('WEATHER Weather: location');
  assert.ok(d.rowKeys().indexOf('fn') === -1 && d.rowKeys().indexOf('window') === -1, 'only for series readings');
  d.tap('wmode', 'Name');
  d.tap('reading', 'Hourly temperature: Series');
  assert.deepStrictEqual(d.rowKeys(), ['wmode', 'which', 'reading', 'shape', 'fn', 'window', 'wspan', 'font', 'ident','rvunit', 'icon', 'dp', 'header', 'aop', 'refresh', 'trim']);
  assert.deepStrictEqual(d.chips('fn'), ['Highest', 'Lowest', 'Average', 'Total', 'Value at']);
  assert.deepStrictEqual(d.on('fn'), ['Highest']);
  assert.deepStrictEqual(d.chips('window'), [], 'no chips: a number input');
  assert.strictEqual(d.numInput('window').value, '12');
  assert.strictEqual(d.numInput('window').parentNode.querySelector('.wd-unit').textContent, 'h', 'unknown length: 48 h');
  d.tap('fn', 'Average');
  d.typeNum('window', '30');
  d.done().click();
  const s = m.value()[0].sel;
  assert.strictEqual(s.shape, 's');
  assert.deepStrictEqual(s.stat, { fn: 'avg', hours: 30 });
  assert.strictEqual(m.label(0), 'WEATHER avg Hourly temperature 30 h · Jyväskylä');
});

// a catalogue where the phone has recorded the series: hourly_temperature = 48 hourly points, daily_high = 10 daily points
function seriesCatalogue() {
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOGUE));
  const it = cat.c[0].p[0].i[0];
  it.s.push(['daily_high', 's'], ['daily_rain', 's']);
  it.sm = { hourly_temperature: [3600, 36], daily_high: [86400, 10] };
  return cat;
}

test('Window: any integer 1..the maximum in the series unit; typing clamps, bad text is ignored, Done stores hours', () => {
  const cat = seriesCatalogue();
  const { m, d } = open([plug(HOURLY)], { catalogue: cat });
  assert.strictEqual(d.numInput('window').parentNode.querySelector('.wd-unit').textContent, 'h', 'recorded: 36 points of 1 h');
  d.typeNum('window', '99');
  d.commitNum('window');
  assert.strictEqual(d.numInput('window').value, '48', 'clamped to 48 h (the 36 points offered last are no limit)');
  d.typeNum('window', '0');
  d.commitNum('window');
  assert.strictEqual(d.numInput('window').value, '1');
  d.typeNum('window', 'abc');
  d.commitNum('window');
  assert.strictEqual(d.numInput('window').value, '1', 'not a number: unchanged');
  d.typeNum('window', '7');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].sel.stat, { fn: 'hi', hours: 7 });
});

test('Window of a daily series counts days (at least 14), stores hours with unit d; the label reads "3 d"', () => {
  const cat = seriesCatalogue();
  const { m, d } = open([plug(HOURLY)], { catalogue: cat });
  d.tap('reading', 'Daily high: Series');
  assert.strictEqual(d.numInput('window').value, '1', 'default window of a daily series: 1 d');
  assert.strictEqual(d.numInput('window').parentNode.querySelector('.wd-unit').textContent, 'd');
  d.typeNum('window', '3');
  d.typeNum('window', '30');
  d.commitNum('window');
  assert.strictEqual(d.numInput('window').value, '14');
  d.typeNum('window', '3');
  d.done().click();
  const r = m.value()[0];
  assert.deepStrictEqual(r.sel.stat, { fn: 'hi', hours: 72, unit: 'd' });
  assert.strictEqual(r.sel.label, 'WEATHER hi Daily high 3 d · Jyväskylä');
});

test('Window unit without a recording: a property named "daily..." counts days (max 14), any other hours (max 48)', () => {
  const cat = seriesCatalogue();
  delete cat.c[0].p[0].i[0].sm;
  const { d } = open([plug(HOURLY)], { catalogue: cat });
  d.tap('reading', 'Daily rain: Series');
  assert.strictEqual(d.numInput('window').parentNode.querySelector('.wd-unit').textContent, 'd');
  d.tap('reading', 'Hourly temperature: Series');
  assert.strictEqual(d.numInput('window').value, '12', 'another unit restarts the window');
  assert.strictEqual(d.numInput('window').parentNode.querySelector('.wd-unit').textContent, 'h');
});

test('Nth value: the Window row reads "Point" and the summary "nth Reading #N unit"', () => {
  const cat = seriesCatalogue();
  const { m, d } = open([plug(HOURLY)], { catalogue: cat });
  d.tap('reading', 'Daily high: Series');
  assert.strictEqual(d.rowKeys().indexOf('window') !== -1, true);
  d.tap('fn', 'Value at');
  assert.deepStrictEqual(d.on('fn'), ['Value at']);
  d.typeNum('window', '1');
  d.done().click();
  const r = m.value()[0];
  assert.deepStrictEqual(r.sel.stat, { fn: 'nth', hours: 48, unit: 'd' });
  assert.strictEqual(r.sel.label, 'WEATHER nth Daily high #2 d · Jyväskylä');
  assert.strictEqual(dlg.statLabel({ property: 'x', stat: { fn: 'nth', hours: 3 } }), 'STAT nth x #3 h');
});

test('cleanStat: 1..744 hours (31 days), nth allowed, the d unit only for whole days', () => {
  assert.deepStrictEqual(dlg.cleanStat({ fn: 'hi', hours: 744 }), { fn: 'hi', hours: 744 });
  assert.strictEqual(dlg.cleanStat({ fn: 'hi', hours: 745 }), null);
  assert.strictEqual(dlg.cleanStat({ fn: 'hi', hours: 0 }), null);
  assert.deepStrictEqual(dlg.cleanStat({ fn: 'nth', hours: '48', unit: 'd' }), { fn: 'nth', hours: 48, unit: 'd' });
  assert.deepStrictEqual(dlg.cleanStat({ fn: 'sum', hours: 25, unit: 'd' }), { fn: 'sum', hours: 25 }, 'not whole days: hours');
  assert.strictEqual(dlg.cleanStat({ fn: 'median', hours: 3 }), null);
  assert.strictEqual(dlg.statWindowText({ fn: 'hi', hours: 72, unit: 'd' }), '3 d');
  assert.strictEqual(dlg.statWindowText({ fn: 'nth', hours: 5 }), '#5 h');
});

test('leaving a series reading drops Function / Window and the statistic; an icon chip is allowed on a series reading', () => {
  const { m, d } = open([plug(HOURLY)]);
  assert.deepStrictEqual(d.on('reading'), ['Hourly temperature: Series']);
  d.tap('icon', 'Condition');
  d.tap('reading', 'High');
  assert.ok(d.rowKeys().indexOf('fn') === -1);
  d.done().click();
  const s = m.value()[0].sel;
  assert.strictEqual(s.shape, 'n');
  assert.strictEqual(s.stat, undefined);
  assert.strictEqual(s.iconProperty, 'condition');
});

test('a series reading with an icon property keeps both and offers VI / VU / V / I', () => {
  const { m, d } = open([plug(Object.assign({}, HOURLY, { iconProperty: 'condition' }), 'icon')]);
  assert.deepStrictEqual(d.chips('ident'), ['Icon', 'Unit', 'Custom text', 'Nothing']);
  d.done().click();
  assert.strictEqual(m.value()[0].sel.iconProperty, 'condition');
});

test('the preset entry "STAT hi rain 12 h" is the last list entry, always present; picking it sets the preset (no plugin)', () => {
  const { m, d } = open();
  const items = d.items();
  assert.strictEqual(items[items.length - 1], 'STAT hi rain 12 h');
  assert.ok(!/›/.test(d.item('STAT hi rain 12 h').textContent), 'no plugin detail marker');
  d.pick('STAT hi rain 12 h');
  assert.deepStrictEqual(d.current(), ['STAT hi rain 12 h']);
  assert.deepStrictEqual(d.rowKeys(), ['font', 'ident','rvunit', 'dp', 'header', 'aop', 'refresh', 'trim']);
  assert.deepStrictEqual(d.allRowKeys().slice(-2), ['refresh', 'trim']);
  d.done().click();
  const r = m.value()[0];
  assert.deepStrictEqual(r.sel, { category: 'weather', item: 'location', property: 'hourly_precipitation_amount', shape: 's',
    stat: { fn: 'hi', hours: 12 }, label: 'STAT hi rain 12 h' });
  assert.strictEqual(r.sel.plugin, undefined);
  assert.strictEqual(m.label(0), 'STAT hi rain 12 h');
});

test('the preset entry works without any catalogue and marks a preset row (not the plugin entries)', () => {
  const m = mount([w(0)], { catalogue: null });
  const d = m.open(0);
  assert.strictEqual(d.items()[d.items().length - 1], 'STAT hi rain 12 h');
  const o = open([plug({ category: 'weather', item: 'location', property: 'hourly_precipitation_amount', shape: 's', stat: { fn: 'hi', hours: 12 } })]);
  assert.deepStrictEqual(o.d.current(), ['STAT hi rain 12 h'], 'plugin entry WEATHER Weather: location is not marked');
  const p = open([plug(HOURLY)]);
  assert.deepStrictEqual(p.d.current(), ['WEATHER Weather: location'], 'a statistic of a plugin marks its plugin entry');
});

test('summaries: a statistic reads "CAT fn Reading N h"; selKey separates function, window and format', () => {
  assert.strictEqual(dlg.selLabel(HOURLY, SAMPLE_CATALOGUE), 'WEATHER hi Hourly temperature 12 h · Jyväskylä');
  assert.strictEqual(dlg.selLabel(Object.assign({}, HOURLY, { stat: { fn: 'sum', hours: 3 } }), SAMPLE_CATALOGUE), 'WEATHER sum Hourly temperature 3 h · Jyväskylä');
  const k = (x) => dlg.selKey(dlg.cleanSel(x));
  assert.notStrictEqual(k(HOURLY), k(Object.assign({}, HOURLY, { stat: { fn: 'lo', hours: 12 } })));
  assert.notStrictEqual(k(HOURLY), k(Object.assign({}, HOURLY, { stat: { fn: 'hi', hours: 6 } })));
  assert.notStrictEqual(k(HOURLY), k(Object.assign({}, HOURLY, { fmt: { dp: 1 } })));
  assert.strictEqual(k(HOURLY), k(Object.assign({}, HOURLY, { fmt: {} })), 'an all-default format is no format');
});

// ----------------------------------------------------------------------- number format (part B)

test('Decimals (auto, 0..4) and Drop leading digits (0..3) chips exist for numeric and series readings only', () => {
  const { d } = open();
  d.pick('WEATHER Weather: location');
  assert.deepStrictEqual(d.chips('dp'), ['auto', '0', '1', '2', '3', '4']);
  assert.deepStrictEqual(d.on('dp'), ['auto']);
  assert.deepStrictEqual(d.chips('trim'), ['0', '1', '2', '3']);
  assert.deepStrictEqual(d.on('trim'), ['0']);
  d.tap('reading', 'Condition: Icon');
  assert.ok(d.rowKeys().indexOf('dp') === -1 && d.rowKeys().indexOf('trim') === -1, 'no format for an icon');
  d.pick('CALENDAR Calendar: event');
  assert.ok(d.rowKeys().indexOf('dp') === -1, 'no format for a timestamp');
  d.pick('FINANCE Prices: crypto');
  assert.ok(d.rowKeys().indexOf('dp') !== -1);
});

test('the format chips write sel.fmt (omitted when default); different formats are different selections', () => {
  const { m, d } = open();
  d.pick('FINANCE Prices: crypto');
  d.tap('dp', '2');
  d.tap('trim', '1');
  assert.deepStrictEqual(d.on('dp'), ['2']);
  d.done().click();
  const s = m.value()[0].sel;
  assert.deepStrictEqual(s.fmt, { dp: 2, trim: 1 });
  const m2 = open([plug(s)]);
  m2.d.tap('dp', 'auto');
  m2.d.tap('trim', '0');
  m2.d.done().click();
  assert.strictEqual(m2.m.value()[0].sel.fmt, undefined);
  const other = Object.assign({}, s, { fmt: { dp: 3 } });
  assert.notStrictEqual(dlg.selKey(s), dlg.selKey(other));
  assert.strictEqual(dlg.collectSels([[plug(s), plug(other), plug(s)]]).length, 2);
});

test('switching to an icon or timestamp reading clears the format', () => {
  const { m, d } = open([plug(Object.assign({}, TEMP, { fmt: { dp: 1 } }))]);
  d.tap('reading', 'Condition: Icon');
  d.done().click();
  assert.strictEqual(m.value()[0].sel.fmt, undefined);
});

test('cleanFmt: dp 0..4 (0 counts), trim 1..3 (clamped); anything else is dropped', () => {
  assert.deepStrictEqual(dlg.cleanFmt({ dp: 0 }), { dp: 0 });
  assert.deepStrictEqual(dlg.cleanFmt({ dp: '2', trim: 9 }), { dp: 2, trim: 3 });
  assert.strictEqual(dlg.cleanFmt({ dp: 7, trim: 0 }), null);
  assert.strictEqual(dlg.cleanFmt({ dp: null }), null);
  assert.strictEqual(dlg.cleanFmt('x'), null);
});

// ------------------------------------------------------------ second reading

test('limit: an icon reading at 23 and at 42 px are two of the 32; Done is disabled before an overflow', () => {
  const COND = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'condition', shape: 'i' };
  const nums = (n) => Array.from({ length: n }, (_, i) => plug({ plugin: 'p', category: 'misc', item: 'x', property: 'p' + i, shape: 'n' }));
  const group = (rows) => ({ group: 'rotate', interval: 3, members: rows });
  const build = (n) => { const a = nums(n); const g = []; for (let i = 2; i < n; i += 6) { g.push(group(a.slice(i, i + 6))); }
    return a.slice(0, 2).concat(g); };
  // 31 numeric readings + the condition icon at 23 px (Height 23) = 32 slots, plus an Empty row to edit
  const ih = (sel, h, font) => Object.assign(plug(sel, 'icon', font === undefined ? 31 : font), h === undefined ? {} : { ih: h });
  const m = mount(build(31).concat([ih(COND, 23), w(0)]), { catalogue: SAMPLE_CATALOGUE });
  assert.strictEqual(dlg.collectSels([m.value()], [5]).length, 32);
  const d = m.open(m.rows().length - 1);
  d.pick('WEATHER Weather: location');
  d.tap('wmode', 'Name');
  d.tap('reading', 'Condition: Icon');
  assert.strictEqual(d.numInput('ih').value, '25', 'an icon reading has a Height row: the default is 25');
  assert.strictEqual(d.rowKeys().indexOf('font'), -1, 'and no font row');
  d.slide('ih', 23); d.release('ih');                         // Height 23: the same icon as the one placed: nothing new
  assert.ok(!d.doneDisabled(), 'same size shares the slot');
  d.slide('ih', 42); d.release('ih');                         // 42 px: a 33rd slot
  assert.ok(d.doneDisabled(), 'the icon at 42 px needs its own slot');
  assert.ok(/32/.test(d.note()));
  d.slide('ih', 23); d.release('ih');
  assert.ok(!d.doneDisabled());
  d.cancel();
  // pure model: overLimit resolves the row's px from its Height
  const others = dlg.collectSels([[ih(COND, 23)].concat(nums(31))], [5]);
  assert.strictEqual(others.length, 32);
  assert.strictEqual(dlg.overLimit(ih(COND, 42), others, 5), true);
  assert.strictEqual(dlg.overLimit(ih(COND, 23), others, 5), false, 'the size of the others');
  assert.strictEqual(dlg.overLimit(ih(COND, 23, 16), others, 5), false, 'the font plays no part');
  assert.strictEqual(dlg.overLimit(ih(COND, undefined), others, 5), true, 'the default Height 25 is a new size, whatever the column default');
  assert.strictEqual(dlg.overLimit(ih(COND, undefined), others, 11), true);
});

// ----------------------------------------------------------------------- groups and dropdowns

test('groups: headings only for the groups present, in the order What, Look, Header, Alarm, Group, Other', () => {
  const { d } = open([plug(TEMP)]);
  assert.deepStrictEqual(d.groups(), ['What', 'Look', 'Header', 'Alarm', 'Group', 'Other']);
  assert.deepStrictEqual(d.rowKeys(), ['wmode', 'which', 'reading', 'shape', 'font', 'ident','rvunit', 'icon', 'dp', 'header', 'aop', 'refresh', 'trim']);
  d.tap('reading', 'Hourly temperature: Series');
  assert.deepStrictEqual(d.groups(), ['What', 'Look', 'Header', 'Alarm', 'Group', 'Other']);
  d.tap('reading', 'Condition: Icon');
  assert.deepStrictEqual(d.groups(), ['What', 'Look', 'Header', 'Group', 'Other'], 'an icon reading: no alarm');
  d.pick('EMPTY');
  assert.deepStrictEqual(d.groups(), ['Look']);
  assert.deepStrictEqual(d.rowKeys(), ['font']);
});

test('groups: every row carries its group, and a heading precedes the first row of each group only', () => {
  const rows = dlg.detailRows(plug(Object.assign({}, TEMP, { shape: 's', property: 'hourly_temperature', stat: { fn: 'hi', hours: 12 } })), SAMPLE_CATALOGUE, 5, '');
  assert.deepStrictEqual(rows.map((r) => r.group + ':' + r.key), ['what:wmode', 'what:which', 'what:reading', 'what:fn', 'what:window', 'what:wspan',
    'look:font', 'look:ident','look:rvunit', 'look:icon', 'look:dp', 'header:header', 'alarm:aop', 'other:refresh', 'other:trim']);
  const { d } = open([plug(TEMP)]);
  const kids = Array.from(d.overlay.querySelectorAll('.wd-rows > *')).map((e) => (/(^| )wd-grp( |$)/.test(e.className) ? '#' + e.textContent : e.getAttribute('data-row')));
  assert.deepStrictEqual(kids, ['#What', 'wmode', 'which', 'reading', 'shape', '#Look', 'font', 'ident','rvunit', 'icon', 'dp', '#Header', 'header', '#Alarm', 'aop', '#Group', 'gwith', '#Other', 'refresh', 'trim']);
});

test('dropdown: Reading and Font are dropdown rows, the rest stay chips', () => {
  const rows = dlg.detailRows(plug(TEMP), SAMPLE_CATALOGUE, 5, '');
  rows.forEach((r) => assert.strictEqual(r.kind, (r.key === 'reading' || r.key === 'font' || r.key === 'header') ? 'dropdown' : 'chips', r.key));
  assert.ok(rows.filter((r) => r.kind === 'dropdown').every((r) => r.options.length > 1 && r.chips.length === 0));
});

test('dropdown: closed shows the current choice and an arrow; open lists every option with the current marked; tapping picks and collapses', () => {
  const { m, d } = open([plug(TEMP)]);
  const field = d.ddField('reading');
  assert.ok(field && /Temperature/.test(field.textContent) && /▾/.test(field.textContent));
  assert.strictEqual(field.getAttribute('aria-expanded'), 'false');
  assert.ok(!d.ddOpen('reading') && d.ddOptions('reading').length === 0, 'closed: no list');
  field.click();
  assert.ok(d.ddOpen('reading'));
  assert.strictEqual(d.ddField('reading').getAttribute('aria-expanded'), 'true');
  const opts = d.ddOptions('reading');
  assert.deepStrictEqual(opts.map((e) => e.querySelector('.wd-lbl').textContent),
    ['Temperature', 'High', 'Low', 'UV index', 'Condition: Icon', 'Hourly temperature: Series', 'Condition: Stack', 'Instance count']);
  assert.strictEqual(opts[0].querySelector('.wd-mark').textContent, '●');
  assert.strictEqual(opts[1].querySelector('.wd-mark').textContent, '');
  assert.strictEqual(opts[0].getAttribute('role'), 'option');
  opts[1].click();   // High
  assert.ok(!d.ddOpen('reading'), 'collapsed after the pick');
  assert.deepStrictEqual(d.on('reading'), ['High']);
  d.done().click();
  assert.strictEqual(m.value()[0].sel.property, 'high');
});

test('dropdown: the Font dropdown keeps the picker order and the default label; picking sets the font', () => {
  const { m, d } = open([plug(TEMP)]);
  const labels = d.chips('font');
  assert.strictEqual(labels.length, 17);
  assert.strictEqual(labels[0], '3XS Gothic');
  assert.ok(!d.ddOpen('font'), 'd.chips leaves it closed');
  d.tap('font', '2XL Leco 36');
  assert.deepStrictEqual(d.on('font'), ['2XL Leco 36']);
  d.done().click();
  assert.strictEqual(m.value()[0].font, 12);
});

test('dropdown: only one open at a time; any other tap in the detail collapses it', () => {
  const { d } = open([plug(TEMP)]);
  d.ddField('reading').click();
  assert.deepStrictEqual(d.ddOpenKeys(), ['reading']);
  d.ddField('font').click();
  assert.deepStrictEqual(d.ddOpenKeys(), ['font'], 'opening Font closes Reading');
  assert.ok(!d.ddOpen('reading'));
  d.ddField('font').click();
  assert.deepStrictEqual(d.ddOpenKeys(), [], 'the field toggles');
  d.ddField('font').click();
  d.chip('dp', '2').click();                              // a chip
  assert.deepStrictEqual(d.ddOpenKeys(), []);
  d.ddField('reading').click();
  d.overlay.querySelector('.wd-grp').click();             // a heading
  assert.deepStrictEqual(d.ddOpenKeys(), []);
  d.ddField('reading').click();
  d.pick('WEATHER Weather: location');                    // the entry list
  assert.deepStrictEqual(d.ddOpenKeys(), []);
  d.ddField('font').click();
  d.overlay.querySelector('.wd-dlbl').click();            // a label
  assert.deepStrictEqual(d.ddOpenKeys(), []);
});

test('dropdown: Escape collapses; Enter on an option picks it', () => {
  const { d } = open([plug(TEMP)]);
  const key = (el, k) => el.dispatchEvent(new (d.overlay.ownerDocument.defaultView.KeyboardEvent)('keydown', { key: k, bubbles: true, cancelable: true }));
  d.ddField('reading').click();
  key(d.ddField('reading'), 'Escape');
  assert.deepStrictEqual(d.ddOpenKeys(), []);
  d.ddField('reading').click();
  key(d.ddOptions('reading')[2], 'Enter');   // Low
  assert.deepStrictEqual(d.on('reading'), ['Low']);
  assert.deepStrictEqual(d.ddOpenKeys(), []);
});

// ------------------------------------------------------- native categories (one entry, Reading dropdown)

const natives = () => STATIC_WIDGETS.map((o) => ({ id: o.id, label: o.label }));
const nat = (id, extra) => Object.assign({ id, ident: 'icon', font: 31 }, extra || {});

test('buildEntries: natives of a category collapse into one entry with their readings as members', () => {
  const es = dlg.buildEntries(natives(), SAMPLE_CATALOGUE, true);
  const labels = es.filter((e) => e.kind === 'native').map((e) => e.label);
  assert.deepStrictEqual(labels, ['EMPTY', '▦ Group', 'TIME', 'DATE', 'HEALTH', 'SLEEP', 'BATTERY percentage', 'MISC bluetooth']);
  const date = es.find((e) => e.key === 'gDATE');
  assert.strictEqual(date.id, 30, 'the first member');
  assert.strictEqual(date.members.length, 19);
  assert.deepStrictEqual(date.members[0], { id: 30, label: 'wkday dd' });
  assert.deepStrictEqual(date.members[18], { id: 6, label: 'week number' });
  assert.deepStrictEqual(es.find((e) => e.key === 'gTIME').members.map((m) => m.label), ['digital', 'alt time zone', 'seconds', 'swatch beats']);
  assert.strictEqual(es.find((e) => e.key === 'gSLEEP').members.length, 4);
  assert.strictEqual(es.find((e) => e.key === 'gBATTERY'), undefined, 'battery has one reading left: a plain entry');
  assert.strictEqual(es.find((e) => e.id === 2).label, 'BATTERY percentage');
  assert.strictEqual(es.find((e) => e.key === 'gHEALTH').members.length, 3);
  const blue = es.find((e) => e.id === 38);
  assert.strictEqual(blue.members, undefined, 'a lone native stays a plain entry');
  assert.strictEqual(blue.label, 'MISC bluetooth');
  assert.strictEqual(es.find((e) => e.id === 0).members, undefined);
  assert.strictEqual(es.find((e) => e.id === 255).members, undefined);
});

test('buildEntries: plugin entries still follow the last entry of their category word', () => {
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOGUE));
  cat.c.push({ c: 'battery', p: [{ u: 'bat', n: 'Bat', i: [{ i: 'pack', s: [['level', 'n']] }] }] });
  cat.c.push({ c: 'date', p: [{ u: 'dt', n: 'Dt', i: [{ i: 'x', s: [['v', 'n']] }] }] });
  const labels = dlg.buildEntries(natives(), cat, true).map((e) => e.label);
  assert.strictEqual(labels[labels.indexOf('DATE') + 1], 'DATE Dt: x');
  assert.strictEqual(labels[labels.indexOf('BATTERY percentage') + 1], 'BATTERY Bat: pack');
});

test('buildEntries: the rotating member picker (top = false) groups too, without Empty / Rotating', () => {
  const es = dlg.buildEntries(natives(), null, false);
  assert.deepStrictEqual(es.filter((e) => e.kind === 'native').map((e) => e.label), ['TIME', 'DATE', 'HEALTH', 'SLEEP', 'BATTERY percentage', 'MISC bluetooth']);
  assert.strictEqual(es[0].members.length, 4);
});

test('buildEntries: a category that has one native left after the filter is not grouped', () => {
  const es = dlg.buildEntries([{ id: 35, label: 'TIME digital' }, { id: 30, label: 'DATE wkday dd' }, { id: 45, label: 'DATE wkday d' }], null, true);
  assert.strictEqual(es[0].label, 'TIME digital');
  assert.strictEqual(es[0].members, undefined);
  assert.strictEqual(es[1].label, 'DATE');
});

test('filterEntries: a category entry matches by its readings; the others by label', () => {
  const es = dlg.buildEntries(natives(), SAMPLE_CATALOGUE, true);
  const f = (q) => dlg.filterEntries(es, q).map((e) => e.label);
  assert.deepStrictEqual(f('week'), ['DATE']);
  assert.deepStrictEqual(f('beats'), ['TIME']);
  assert.deepStrictEqual(f('heart'), ['HEALTH']);
  assert.deepStrictEqual(f('sleep deep'), ['SLEEP']);
  assert.deepStrictEqual(f('bluetooth'), ['MISC bluetooth']);
  assert.deepStrictEqual(f('digital time'), ['TIME']);
});

test('entryMatches: the category entry matches a row on any of its members', () => {
  const es = dlg.buildEntries(natives(), SAMPLE_CATALOGUE, true);
  const date = es.find((e) => e.key === 'gDATE');
  [30, 45, 26, 6].forEach((id) => assert.ok(dlg.entryMatches(date, nat(id)), 'DATE ' + id));
  assert.ok(!dlg.entryMatches(date, nat(35)));
  assert.ok(!dlg.entryMatches(date, plug(TEMP)));
  assert.ok(dlg.entryMatches(es.find((e) => e.key === 'gTIME'), nat(11)));
  assert.ok(dlg.entryMatches(es.find((e) => e.id === 38), nat(38)));
});

test('rowForEntry: a category entry starts on its first member; font and header carry, ident is the default', () => {
  const es = dlg.buildEntries(natives(), SAMPLE_CATALOGUE, true);
  const header = { parts: ['cat'], font: 3 };
  const r = dlg.rowForEntry(es.find((e) => e.key === 'gDATE'), nat(10, { font: 5, ident: 'unit', header }), SAMPLE_CATALOGUE);
  assert.strictEqual(r.id, 30);
  assert.strictEqual(r.font, 5);
  assert.strictEqual(r.ident, 'icon');
  assert.deepStrictEqual(r.header, dlg.rowForEntry(es.find((e) => e.key === 'gDATE'), nat(10, { header }), SAMPLE_CATALOGUE).header);
  assert.strictEqual(dlg.rowForEntry(es.find((e) => e.key === 'gTIME'), nat(0), null).id, 35);
  assert.strictEqual(dlg.rowForEntry(es.find((e) => e.id === 2), nat(0), null).id, 2);
});

test('Reading detail row of a native: the members, the current marked; absent for a lone native, Empty and plugins', () => {
  const es = dlg.buildEntries(natives(), SAMPLE_CATALOGUE, true);
  const rows = dlg.detailRows(nat(45), SAMPLE_CATALOGUE, 5, '', es);
  const rd = rows.find((r) => r.key === 'nreading');
  assert.strictEqual(rd.kind, 'dropdown');
  assert.strictEqual(rd.label, 'Reading');
  assert.strictEqual(rd.group, 'what');
  assert.strictEqual(rd.options.length, 19);
  assert.deepStrictEqual(rd.options.filter((o) => o.on).map((o) => o.label), ['wkday d']);
  assert.strictEqual(rd.options[0].value, '30');
  assert.strictEqual(rows[0].key, 'nreading', 'first in the sheet');
  [nat(38), nat(0), plug(TEMP)].forEach((row) => {
    assert.ok(!dlg.detailRows(row, SAMPLE_CATALOGUE, 5, '', es).some((r) => r.key === 'nreading'));
  });
  assert.ok(!dlg.detailRows(nat(45), SAMPLE_CATALOGUE, 5, '').some((r) => r.key === 'nreading'), 'no entries: no row');
});

test('applyDetail nreading: switches the member; font and header stay, ident resolves, the alarm follows its kind', () => {
  const header = { parts: ['name'], font: 2 };
  // HEALTH steps -> distance: both numeric, alarm kept; ident kept (both offer icon / unit)
  const alarm = { op: 'lt', value: 20, vibe: true };
  let r = dlg.applyDetail(nat(10, { font: 7, ident: 'unit', header, alarm }), 'nreading', '21', SAMPLE_CATALOGUE);
  assert.strictEqual(r.id, 21);
  assert.strictEqual(r.font, 7);
  assert.strictEqual(r.ident, 'unit');
  assert.deepStrictEqual(r.header, header);
  assert.deepStrictEqual(r.alarm, alarm);
  // HEALTH steps -> (same group) heart rate: alarmable too
  r = dlg.applyDetail(nat(10, { alarm }), 'nreading', '12', SAMPLE_CATALOGUE);
  assert.strictEqual(r.id, 12);
  assert.ok(r.alarm);
  // TIME digital (unit offered, no icon) -> swatch beats (no ident modes): ident falls back; no alarm kept
  r = dlg.applyDetail(nat(35, { ident: 'unit', alarm }), 'nreading', '11', SAMPLE_CATALOGUE);
  assert.strictEqual(r.id, 11);
  assert.strictEqual(r.ident, 'icon');
  assert.strictEqual(r.alarm, undefined, 'not alarmable');
  // an ident the new id does not offer resolves to its first mode: digital time has only unit / none
  r = dlg.applyDetail(nat(3, { ident: 'icon' }), 'nreading', '35', SAMPLE_CATALOGUE);
  assert.strictEqual(r.ident, 'unit');
  // the input row is not touched
  const before = nat(10, { alarm });
  dlg.applyDetail(before, 'nreading', '21', SAMPLE_CATALOGUE);
  assert.strictEqual(before.id, 10);
  // the rest of the rows follows the new id
  const es = dlg.buildEntries(natives(), SAMPLE_CATALOGUE, true);
  const keys = (row) => dlg.detailRows(row, SAMPLE_CATALOGUE, 5, '', es).map((x) => x.key);
  assert.deepStrictEqual(keys(dlg.applyDetail(nat(10), 'nreading', '6', SAMPLE_CATALOGUE)), ['nreading', 'font', 'ident','rvunit', 'header']);
});

test('the dialog: picking a category and then a reading stores the concrete native id', () => {
  const { m, d } = open([nat(10, { font: 5 })]);
  d.pick('DATE');
  assert.deepStrictEqual(d.on('nreading'), ['wkday dd']);
  d.tap('nreading', 'week number');
  assert.deepStrictEqual(d.current(), ['DATE']);
  d.done().click();
  assert.deepStrictEqual(m.value()[0], { id: 6, ident: 'unit', font: 5 });
});

test('the dialog: tapping the already selected category keeps the chosen reading', () => {
  const { d } = open([nat(26)]);
  d.pick('DATE');
  assert.deepStrictEqual(d.on('nreading'), ['d.m.']);
});

// ------------------------------------------------------------------ refresh (per-widget interval of a plugin reading)

test('Refresh: the plugin\'s interval (from the catalogue, rounded up to minutes, 1 at least) or a custom number of minutes', () => {
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOGUE));
  const row = () => dlg.pluginDetailRows(plug(TEMP), cat).filter((r) => r.key === 'refresh')[0];
  assert.deepStrictEqual(row().chips.map((c) => c.label), ["Default (5 min)", 'Custom'], 'no `r`: the default 300 s');
  cat.c[0].p[0].i[0].r = 30;
  assert.strictEqual(row().chips[0].label, "Default (5 min)", '30 s: floored at 5');
  assert.strictEqual(dlg.applyDetail(plug(TEMP), 'refresh', 'custom', cat).sel.refresh, 5, 'Custom starts at the default');
  cat.c[0].p[0].i[0].r = 7200;
  assert.strictEqual(row().chips[0].label, "Default (120 min)");
  assert.strictEqual(row().chips[0].on, true);
  assert.strictEqual(row().number, undefined);
  const custom = dlg.pluginDetailRows(plug(Object.assign({}, TEMP, { refresh: 20 })), cat).filter((r) => r.key === 'refresh')[0];
  assert.deepStrictEqual(custom.chips.map((c) => c.on), [false, true]);
  assert.strictEqual(custom.number, true);
  assert.strictEqual(custom.text, '20');
  assert.strictEqual(custom.max, 240);
});

test('Refresh: Custom starts at the plugin\'s interval; digits set the minutes (clamped 1..240); Plugin\'s interval removes it', () => {
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOGUE));
  cat.c[0].p[0].i[0].r = 900;
  let r = dlg.applyDetail(plug(TEMP), 'refresh', 'custom', cat);
  assert.strictEqual(r.sel.refresh, 15);
  r = dlg.applyDetail(r, 'refresh', '7', cat);
  assert.strictEqual(r.sel.refresh, 7);
  assert.strictEqual(dlg.applyDetail(r, 'refresh', '900', cat).sel.refresh, 240);
  assert.strictEqual(dlg.applyDetail(r, 'refresh', '0', cat).sel.refresh, 1);
  assert.strictEqual(dlg.applyDetail(r, 'refresh', '', cat).sel.refresh, 7, 'not a number: unchanged');
  assert.strictEqual(dlg.applyDetail(r, 'refresh', 'plugin', cat).sel.refresh, undefined);
  assert.strictEqual(dlg.applyDetail(plug(TEMP), 'refresh', '5', cat).sel.refresh, undefined, 'digits without Custom are ignored');
  // not part of the selection's identity (a reading at two intervals shares one slot) and kept by cleanSel
  assert.strictEqual(dlg.cleanSel(r.sel).refresh, 7);
  assert.strictEqual(dlg.selKey(dlg.cleanSel(r.sel)), dlg.selKey(dlg.cleanSel(TEMP)));
  assert.strictEqual(dlg.selKey(dlg.cleanSel(TEMP)), dlg.selKey(dlg.cleanSel(Object.assign({}, TEMP, { refresh: 0 }))));
  assert.strictEqual(dlg.cleanSel(Object.assign({}, TEMP, { refresh: 1000 })).refresh, 240);
});

test('Refresh: the dialog shows the row, Custom reveals the minutes field and stores the plugin\'s interval as the start', () => {
  const { m, d } = open([plug(TEMP)]);
  assert.ok(d.rowKeys().indexOf('refresh') !== -1);
  assert.deepStrictEqual(d.chips('refresh'), ["Default (5 min)", 'Custom']);
  d.tap('refresh', 'Custom');
  assert.ok(d.overlay.querySelector('[data-row="refresh"] .wd-num-val'));
  d.done().click();
  assert.strictEqual(m.value()[0].sel.refresh, 5);
});

// ----------------------------------------------------------------------- Window slider + decimal field

function quarterCatalogue() {
  const cat = seriesCatalogue();
  cat.c[0].p[0].i[0].sm.hourly_temperature = [900, 40];   // 40 quarter-hours = 10 h
  return cat;
}

test('Window slider: one position per series step, the field follows it (hours with decimals for 15 min steps)', () => {
  const { m, d } = open([plug(HOURLY)], { catalogue: quarterCatalogue() });
  const sl = d.slider('window');
  assert.strictEqual(sl.getAttribute('min'), '1');
  assert.strictEqual(sl.getAttribute('max'), '192', '48 h, though the series held 10 h when it was read');
  assert.strictEqual(sl.value, '48', 'the stored 12 h is kept: step 48');
  assert.strictEqual(d.numInput('window').value, '12');
  assert.strictEqual(d.numInput('window').parentNode.querySelector('.wd-unit').textContent, 'h');
  d.slide('window', 9);
  assert.strictEqual(d.numInput('window').value, '2.25', 'the field follows the slider while dragging (no re-render)');
  d.slide('window', 1);
  assert.strictEqual(d.numInput('window').value, '0.25');
  d.slide('window', 9);
  d.done().click();
  assert.deepStrictEqual(m.value()[0].sel.stat, { fn: 'hi', hours: 2.25 });
  assert.strictEqual(m.label(0), 'WEATHER hi Hourly temperature 2.25 h · Jyväskylä');
});

test('Window field: any number rounds to the closest step, clamped; the slider follows the typing', () => {
  const { m, d } = open([plug(HOURLY)], { catalogue: quarterCatalogue() });
  d.typeNum('window', '1.1');
  assert.strictEqual(d.slider('window').value, '4', '1.1 h is closest to 1.0 h = 4 steps');
  d.typeNum('window', '1,4');
  assert.strictEqual(d.slider('window').value, '6', 'a decimal comma works too: 1.5 h');
  d.commitNum('window');
  assert.strictEqual(d.numInput('window').value, '1.5');
  d.typeNum('window', '0.1');
  d.commitNum('window');
  assert.strictEqual(d.numInput('window').value, '0.25', 'clamped to one step');
  d.typeNum('window', '99');
  d.commitNum('window');
  assert.strictEqual(d.numInput('window').value, '48');
  assert.strictEqual(d.slider('window').value, '192');
  d.typeNum('window', '0.4');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].sel.stat, { fn: 'hi', hours: 0.5 }, '0.4 h -> 0.5 h (the closest of 0.25 / 0.5)');
});

test('Window slider: at least 48 h / 14 d for hourly / daily series, with or without a recording', () => {
  const cat = seriesCatalogue();
  const a = open([plug(HOURLY)], { catalogue: cat });
  assert.strictEqual(a.d.slider('window').getAttribute('max'), '48');
  a.d.slide('window', 5);
  assert.strictEqual(a.d.numInput('window').value, '5');
  a.d.tap('reading', 'Daily high: Series');
  assert.strictEqual(a.d.slider('window').getAttribute('max'), '14');
  a.d.slide('window', 3);
  assert.strictEqual(a.d.numInput('window').value, '3');
  a.d.done().click();
  assert.deepStrictEqual(a.m.value()[0].sel.stat, { fn: 'hi', hours: 72, unit: 'd' });
  const bare = seriesCatalogue();
  delete bare.c[0].p[0].i[0].sm;
  assert.strictEqual(open([plug(HOURLY)], { catalogue: bare }).d.slider('window').getAttribute('max'), '48');
});

test('window helpers: step, positions, decimal text; cleanStat / statWindowText with fractional hours', () => {
  const it = { sm: { q: [900, 40], h: [3600, 100], d: [86400, 10], t: [10800, 20], big: [900, 100000] } };
  assert.strictEqual(dlg.windowStepHours(it, 'q'), 0.25);
  assert.strictEqual(dlg.windowSteps(it, 'q'), 192);
  assert.strictEqual(dlg.windowMax(it, 'q'), 48);
  assert.strictEqual(dlg.windowSteps(it, 'big'), 744 * 4, 'at most 31 days');
  assert.strictEqual(dlg.windowMax(it, 'h'), 100);
  assert.strictEqual(dlg.windowMax(it, 'd'), 14);
  assert.strictEqual(dlg.windowStepHours(it, 't'), 3);
  assert.strictEqual(dlg.windowSteps(it, 't'), 20);
  assert.strictEqual(dlg.windowPosition(it, 'q', 2.25), 9);
  assert.strictEqual(dlg.windowPosition(it, 'q', 0), 1);
  assert.strictEqual(dlg.windowHoursOf(it, 'q', 9), 2.25);
  assert.strictEqual(dlg.windowFieldText(it, 'q', 2.3), '2.25');
  assert.strictEqual(dlg.windowFieldText(it, 'd', 72), '3');
  assert.deepStrictEqual(dlg.cleanStat({ fn: 'hi', hours: '2.25' }), { fn: 'hi', hours: 2.25 });
  assert.deepStrictEqual(dlg.cleanStat({ fn: 'hi', hours: 12 }), { fn: 'hi', hours: 12 });
  assert.deepStrictEqual(dlg.cleanStat({ fn: 'sum', hours: 72, unit: 'd' }), { fn: 'sum', hours: 72, unit: 'd' });
  assert.strictEqual(dlg.cleanStat({ fn: 'hi', hours: 0 }), null);
  assert.strictEqual(dlg.cleanStat({ fn: 'hi', hours: 745 }), null);
  assert.strictEqual(dlg.cleanStat({ fn: 'hi', hours: 'x' }), null);
  assert.strictEqual(dlg.statWindowText({ fn: 'hi', hours: 2.25 }), '2.25 h');
  assert.strictEqual(dlg.statWindowText({ fn: 'hi', hours: 12 }), '12 h');
  assert.strictEqual(dlg.statWindowText({ fn: 'nth', hours: 0.25 }), '#0.25 h');
  assert.strictEqual(dlg.statWindowText({ fn: 'sum', hours: 72, unit: 'd' }), '3 d');
});

// ----------------------------------------------------------------------- Reading dropdown values + instance position
const tick = () => new Promise((r) => setTimeout(r, 0));
const READINGS = {
  'u-jkl': { temperature: '21.3 °C', high: '25 °C', low: '12 °C', uv_index: '3.4', condition: 'Cloudy' },
  'u-hki': { temperature: '19 °C', high: '22 °C' },
};
// m.dom.window.Pebble.sendMessage answering with `reply` (a function of the request, or a value); returns the request log
function liveChannel(m, reply) {
  const sent = [];
  m.dom.window.Pebble = { sendMessage: (to, msg) => { sent.push([to, msg]); return Promise.resolve(typeof reply === 'function' ? reply(msg) : reply); } };
  return sent;
}

test('readingLabel: "<name>: <value>", icons and series by shape, a missing value is the bare name, long text is cut at 20', () => {
  assert.strictEqual(dlg.readingLabel({ property: 'temperature', shape: 'n' }, { temperature: '21.3 °C' }), 'Temperature: 21.3 °C');
  assert.strictEqual(dlg.readingLabel({ property: 'temperature', shape: 'n' }, {}), 'Temperature');
  assert.strictEqual(dlg.readingLabel({ property: 'temperature', shape: 'n' }, null), 'Temperature');
  assert.strictEqual(dlg.readingLabel({ property: 'condition', shape: 'i' }, { condition: 'Cloudy' }), 'Condition: Icon');
  assert.strictEqual(dlg.readingLabel({ property: 'hourly_temperature', shape: 's' }, null), 'Hourly temperature: Series');
  const long = dlg.readingLabel({ property: 'note', shape: 'x' }, { note: 'abcdefghijklmnopqrstuvwxyz' });
  assert.strictEqual(long, 'Note: abcdefghijklmnopqrs…');
  assert.strictEqual(long.length, 'Note: '.length + 20);
});

test('Reading dropdown: asks the phone once per item and lists "<name>: <value>" of the shown instance', async () => {
  const m = mount([plug(TEMP)], { catalogue: SAMPLE_CATALOGUE });
  const sent = liveChannel(m, { ok: true, readings: READINGS, count: 2 });
  const d = m.open(0);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0][0], 'pkjs');
  assert.deepStrictEqual(sent[0][1], { type: 'aikaReadings', plugin: WEATHER, category: 'weather', item: 'location',
    properties: ['temperature', 'high', 'low', 'uv_index', 'condition', 'hourly_temperature'] });
  await tick();
  assert.deepStrictEqual(d.chips('reading'), ['Temperature: 21.3 °C', 'High: 25 °C', 'Low: 12 °C', 'UV index: 3.4', 'Condition: Icon', 'Hourly temperature: Series', 'Condition: Stack', 'Instance count: 2']);
  assert.ok(/Temperature: 21\.3 °C/.test(d.ddField('reading').textContent), 'the closed field shows it too');
  d.tap('which', 'Helsinki');
  assert.deepStrictEqual(d.chips('reading'), ['Temperature: 19 °C', 'High: 22 °C', 'Low', 'UV index', 'Condition: Icon', 'Hourly temperature: Series', 'Condition: Stack', 'Instance count: 2'], 'no new request: all instances came at once');
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(d.overlay.querySelector('.wd-now'), null, 'no "Now" line any more');
});

test('Reading dropdown: the answer is kept for the page session; switching entries asks for the new item', async () => {
  const m = mount([plug(TEMP)], { catalogue: SAMPLE_CATALOGUE });
  const sent = liveChannel(m, (req) => ({ ok: true, readings: req.item === 'location' ? READINGS : { '1': { battery_level: '80 %' } } }));
  let d = m.open(0);
  await tick();
  d.pick('PHONE Phone: phone state');
  assert.strictEqual(sent.length, 2);
  await tick();
  assert.deepStrictEqual(d.chips('reading'), ['Battery level: 80 %']);
  d.overlay.querySelector('.wd-cancel').click();
  d = m.open(0);
  assert.strictEqual(sent.length, 2, 'reopening asks nothing: cached');
  assert.deepStrictEqual(d.chips('reading').slice(0, 2), ['Temperature: 21.3 °C', 'High: 25 °C'], 'and shows at once');
});

test('Reading dropdown: no live channel, an error or a refusal leaves the bare names (and never breaks the dialog)', async () => {
  const none = open([plug(TEMP)]);
  assert.deepStrictEqual(none.d.chips('reading'), ['Temperature', 'High', 'Low', 'UV index', 'Condition: Icon', 'Hourly temperature: Series', 'Condition: Stack', 'Instance count']);
  for (const reply of [{ ok: false, error: 'timeout' }, undefined, { ok: true }]) {
    const m = mount([plug(TEMP)], { catalogue: SAMPLE_CATALOGUE });
    liveChannel(m, reply);
    const d = m.open(0);
    await tick();
    assert.deepStrictEqual(d.chips('reading').slice(0, 2), ['Temperature', 'High']);
  }
  const m = mount([plug(TEMP)], { catalogue: SAMPLE_CATALOGUE });
  m.dom.window.Pebble = { sendMessage: () => Promise.reject(new Error('gone')) };
  const d = m.open(0);
  await tick();
  assert.deepStrictEqual(d.chips('reading').slice(0, 2), ['Temperature', 'High']);
  m.dom.window.Pebble = { sendMessage: () => { throw new Error('no channel'); } };
  d.pick('PHONE Phone: phone state');
  assert.deepStrictEqual(d.chips('reading'), ['Battery level']);
});

test('Reading dropdown: the catalogue\'s last value stands in for the current reading when the phone gives nothing', () => {
  const row = plug(dlg.cleanSel(TEMP));
  const key = dlg.selKey(dlg.placedSel(row, 7));
  const cat = Object.assign({}, SAMPLE_CATALOGUE, { lv: { [key]: { value: '20.5', unit: '°C' } } });
  const vals = { temperature: dlg.lastValueText(row, cat, 7, () => ({ value: '20.5', unit: '°C' })) };
  assert.strictEqual(vals.temperature, '20.5 °C');
  assert.deepStrictEqual(dlg.pluginDetailRows(row, cat, vals).filter((r) => r.key === 'reading')[0].options.map((o) => o.label).slice(0, 2), ['Temperature: 20.5 °C', 'High']);
  assert.strictEqual(dlg.lastValueText(row, SAMPLE_CATALOGUE, 7, () => null), '', 'never fetched: nothing');
  assert.strictEqual(dlg.lastValueText(row, { lv: { [key]: { value: '--', unit: '' } } }, 7, () => ({ value: '--' })), '', 'no data: nothing');
});

test('the dialog stores the position of the chosen instance (default row, Which chip) and keeps it through cleanSel', () => {
  const { m, d } = open();
  d.pick('WEATHER Weather: location');
  d.done().click();
  assert.strictEqual(m.value()[0].sel.instanceId, undefined, 'a new pick is By Position');
  assert.strictEqual(m.value()[0].sel.instanceIdx, 0);
  const o = open([m.value()[0]]);
  o.d.tap('which', '2nd Helsinki');
  o.d.done().click();
  assert.strictEqual(o.m.value()[0].sel.instanceIdx, 1);
  assert.strictEqual(o.m.value()[0].sel.instanceId, undefined);
  assert.strictEqual(dlg.cleanSel({ category: 'c', item: 'i', property: 'p', instanceId: 'a', instanceIdx: 2 }).instanceIdx, 2);
  assert.strictEqual(dlg.cleanSel({ category: 'c', item: 'i', property: 'p', instanceId: 'a', instanceIdx: -1 }).instanceIdx, undefined);
  assert.strictEqual(dlg.cleanSel({ category: 'c', item: 'i', property: 'p', instanceIdx: 2 }).instanceIdx, 2, 'no instanceId: by position');
  const a = dlg.cleanSel({ category: 'c', item: 'i', property: 'p', instanceId: 'a', instanceIdx: 0 });
  const b = dlg.cleanSel({ category: 'c', item: 'i', property: 'p', instanceId: 'a', instanceIdx: 3 });
  assert.strictEqual(dlg.selKey(a), dlg.selKey(b), 'the position is not part of the slot identity');
});

test('Window slider: the live readings answer brings the series step, so a 15 min series takes quarter hours before any widget read it', async () => {
  const cat = seriesCatalogue();
  delete cat.c[0].p[0].i[0].sm;
  const m = mount([plug(HOURLY)], { catalogue: cat });
  liveChannel(m, { ok: true, readings: READINGS, series: { hourly_temperature: [900, 40] } });
  const d = m.open(0);
  assert.strictEqual(d.slider('window').getAttribute('max'), '48', 'no recording yet: whole hours');
  await tick();
  assert.strictEqual(d.slider('window').getAttribute('max'), '192', 'one position per 15 min point');
  d.slide('window', 9);
  assert.strictEqual(d.numInput('window').value, '2.25');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].sel.stat, { fn: 'hi', hours: 2.25 });
});

test('Start slider: with no recording it appears when the live readings answer reports past points, range -past..0, Window max at least 48 h', async () => {
  const cat = seriesCatalogue();
  delete cat.c[0].p[0].i[0].sm;
  const m = mount([plug(Object.assign({}, HOURLY, { stat: { fn: 'hi', hours: 6 } }))], { catalogue: cat });
  liveChannel(m, { ok: true, readings: READINGS, series: { hourly_temperature: [3600, 54, 30] } });
  const d = m.open(0);
  assert.strictEqual(d.rowKeys().indexOf('start'), -1, 'no recording, no live answer yet: no Start');
  await tick();
  assert.notStrictEqual(d.rowKeys().indexOf('start'), -1, 'Start appears when the answer lands');
  assert.strictEqual(d.slider('start').getAttribute('min'), '-30');
  assert.strictEqual(d.slider('start').getAttribute('max'), '0');
  assert.strictEqual(d.slider('window').getAttribute('max'), '48');
  assert.strictEqual(d.numInput('window').value, '6', 'the current value is kept');
});

test('cleanStat / selKey / statWindowText with a start in the past (back)', () => {
  assert.deepStrictEqual(dlg.cleanStat({ fn: 'hi', hours: 12, back: 6 }), { fn: 'hi', hours: 12, back: 6 });
  assert.deepStrictEqual(dlg.cleanStat({ fn: 'hi', hours: 12, back: 0 }), { fn: 'hi', hours: 12 }, 'absent = 0: no field');
  assert.deepStrictEqual(dlg.cleanStat({ fn: 'hi', hours: 12, back: 'x' }), { fn: 'hi', hours: 12 });
  assert.deepStrictEqual(dlg.cleanStat({ fn: 'hi', hours: 12, back: 5000 }), { fn: 'hi', hours: 12, back: 744 });
  const a = { category: 'c', item: 'i', property: 'p', shape: 's', stat: { fn: 'hi', hours: 12 } };
  const b = { category: 'c', item: 'i', property: 'p', shape: 's', stat: { fn: 'hi', hours: 12, back: 6 } };
  assert.notStrictEqual(dlg.selKey(a), dlg.selKey(b), 'back is part of the identity');
  assert.strictEqual(dlg.selKey(a), dlg.selKey({ ...a, stat: { fn: 'hi', hours: 12, back: 0 } }));
  assert.strictEqual(dlg.statWindowText({ fn: 'hi', hours: 12, back: 6 }), '−6…+6 h');
  assert.strictEqual(dlg.statWindowText({ fn: 'hi', hours: 24, back: 24 }), '−24 h…now');
  assert.strictEqual(dlg.statWindowText({ fn: 'nth', hours: 1, back: 2 }), '−2 h');
  assert.strictEqual(dlg.statWindowText({ fn: 'hi', hours: 72, back: 24, unit: 'd' }), '−1…+2 d');
});

// ----------------------------------------------------------------------- Start / signed Point sliders (a series with past points)

function pastCatalogue() {
  const cat = seriesCatalogue();
  cat.c[0].p[0].i[0].sm.hourly_temperature = [3600, 54, 30];   // 54 hourly points, 30 of them before now: 24 ahead
  return cat;
}

test('Window max is 48 h though only 24 h are ahead; Start offers -past..0 and is hidden for a series without a past', () => {
  const { m, d } = open([plug(HOURLY)], { catalogue: pastCatalogue() });
  assert.strictEqual(d.slider('window').getAttribute('max'), '48');
  assert.strictEqual(d.numInput('window').parentNode.querySelector('.wd-unit').textContent, 'h');
  const st = d.slider('start');
  assert.strictEqual(st.getAttribute('min'), '-30');
  assert.strictEqual(st.getAttribute('max'), '0');
  assert.strictEqual(st.value, '0');
  assert.strictEqual(d.numInput('start').value, '0');
  const cap = () => d.overlay.querySelector('.wd-span-cap').textContent;
  assert.strictEqual(d.numInput('start').parentNode.querySelector('.wd-num-cap'), null, 'one caption for the time rows, none per slider');
  assert.strictEqual(cap(), 'now \u2026 +12 h');
  d.slide('start', -6);
  assert.strictEqual(cap(), '\u22126 h \u2026 +6 h', 'the caption follows the slider');
  d.slide('window', 6);
  assert.strictEqual(cap(), '\u22126 h \u2026 now');
  d.slide('window', 12);
  assert.strictEqual(d.numInput('start').value, '-6', 'the field follows the slider');
  assert.strictEqual(d.slider('window').value, '12', 'the Window slider is its own row and keeps its position');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].sel.stat, { fn: 'hi', hours: 12, back: 6 });
  assert.strictEqual(m.label(0), 'WEATHER hi Hourly temperature −6…+6 h · Jyväskylä');
  const none = open([plug(HOURLY)], { catalogue: seriesCatalogue() });
  assert.strictEqual(none.d.rowKeys().indexOf('start'), -1, 'no recorded past: no Start row');
});

test('Start field: any number rounds to a step and clamps to the past; 0 removes back; a stored back survives a hidden row', () => {
  const { m, d } = open([plug(HOURLY)], { catalogue: pastCatalogue() });
  d.typeNum('start', '-99');
  assert.strictEqual(d.slider('start').value, '-30');
  d.typeNum('start', '2.4');
  assert.strictEqual(d.slider('start').value, '-2', '2.4 h back rounds to 2 steps');
  d.typeNum('start', '0');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].sel.stat, { fn: 'hi', hours: 12 });
  const kept = open([plug(Object.assign({}, HOURLY, { stat: { fn: 'hi', hours: 12, back: 5 } }))], { catalogue: seriesCatalogue() });
  assert.strictEqual(kept.d.rowKeys().indexOf('start'), -1);
  kept.d.done().click();
  assert.deepStrictEqual(kept.m.value()[0].sel.stat, { fn: 'hi', hours: 12, back: 5 }, 'the stored back is kept while the series has no recorded past');
});

test('Value at: one signed Point slider (-past..future), a past point is back = k steps with one step of hours', () => {
  const { m, d } = open([plug(HOURLY)], { catalogue: pastCatalogue() });
  d.tap('fn', 'Value at');
  assert.strictEqual(d.rowKeys().indexOf('start'), -1, 'no separate Start for Value at');
  const sl = d.slider('window');
  assert.strictEqual(sl.getAttribute('min'), '-30');
  assert.strictEqual(sl.getAttribute('max'), '47');
  d.slide('window', -2);
  assert.strictEqual(d.numInput('window').value, '-2');
  assert.strictEqual(d.numInput('window').parentNode.querySelector('.wd-num-cap').textContent, '−2 h');
  d.slide('window', 3);
  assert.strictEqual(d.numInput('window').parentNode.querySelector('.wd-num-cap').textContent, '+3 h');
  d.slide('window', 0);
  assert.strictEqual(d.numInput('window').parentNode.querySelector('.wd-num-cap').textContent, 'now');
  d.typeNum('window', '-2');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].sel.stat, { fn: 'nth', hours: 1, back: 2 });
  assert.strictEqual(m.label(0), 'WEATHER nth Hourly temperature −2 h · Jyväskylä');
});

test('spanCaption: the window the Time span and Starts rows give, hours or days', () => {
  const it = { sm: { h: [3600, 60, 30], dly: [86400, 10] } };
  assert.strictEqual(dlg.spanCaption(it, 'h', { hours: 24 }), 'now … +24 h');
  assert.strictEqual(dlg.spanCaption(it, 'h', { hours: 24, back: 6 }), '−6 h … +18 h');
  assert.strictEqual(dlg.spanCaption(it, 'h', { hours: 24, back: 24 }), '−24 h … now');
  assert.strictEqual(dlg.spanCaption(it, 'h', { hours: 6, back: 24 }), '−24 h … −18 h');
  assert.strictEqual(dlg.spanCaption(it, 'dly', { hours: 72 }), 'now … +3 d', 'a daily series counts days');
});

test('Window slider: a touch drag on the slider is never cancelled (it owns the drag), the status line is refreshed on release only', () => {
  const { d } = open([plug(HOURLY)], { catalogue: quarterCatalogue() });
  const sl = d.slider('window');
  const Ev = d.overlay.ownerDocument.defaultView.Event;
  const mv = new Ev('touchmove', { bubbles: true, cancelable: true });
  mv.touches = [{ clientY: 140 }];
  sl.dispatchEvent(mv);
  assert.ok(!mv.defaultPrevented, 'touchmove on the slider passes through');
  const note = d.overlay.querySelector('.wd-note');
  note.textContent = 'sentinel';
  d.slide('window', 5);
  d.slide('window', 6);
  assert.strictEqual(note.textContent, 'sentinel', 'no status work per input event');
  sl.dispatchEvent(new Ev('change', { bubbles: true }));
  assert.notStrictEqual(note.textContent, 'sentinel', 'refreshed once on release');
});

// ------------------------------------------------------------ Size row (a graph's font) and Height (an icon alone)

test('Size row: a line graph has a "Size" row as letter + number (the digit heights), default 2XL 25, instead of Font; a bar and an icon alone have no font row at all', () => {
  const rw = (id, extra) => Object.assign({ id, ident: 'icon', font: 31 }, extra);
  const sizes = ['3XS 9', 'XS 11', 'S 14', 'S+ 15', 'M 18', 'L 20', 'XL 21', 'XL+ 22', '2XL 25 (default)', '2XL+ 27', '3XL 29', '4XL 30', '5XL 42'];
  // a graph: the Size row (a series reading shown as Graph)
  const sel = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'hourly_temperature', shape: 's', stat: { fn: 'avg', hours: 6 } };
  let o = open([{ id: 'p', sel, ident: 'none', font: 31 }], { config: { defaultFont: 5 } });
  o.d.tap('shape', 'Graph');
  assert.deepStrictEqual(o.d.chips('font'), sizes);
  assert.deepStrictEqual(o.d.on('font'), ['2XL 25 (default)'], 'the default is 2XL Leco 36 whatever the column');
  o.d.tap('font', 'M 18');
  o.d.done().click();
  assert.strictEqual(o.m.value()[0].font, 5, '18 px stores the first font with that digit height (M Gothic)');
  // native Icon only: a Height row, no font row; the font of the row is left alone
  o = open([rw(2, { ident: 'iconly', font: 5 })], { config: { defaultFont: 7 } });
  assert.strictEqual(o.d.rowKeys().indexOf('font'), -1);
  assert.strictEqual(o.d.numInput('ih').value, '25');
  o.d.done().click();
  assert.deepStrictEqual([o.m.value()[0].font, o.m.value()[0].ih], [5, undefined]);
  // a bar and a number: Font for the number, no font row for the bar (it has its own Length and Thickness)
  o = open([rw(2, { ident: 'none', gfx: { kind: 'bar' } })], { config: { defaultFont: 5 } });
  assert.strictEqual(o.d.rowKeys().indexOf('font'), -1);
  o.d.tap('shape', 'Number');
  assert.ok(o.d.chips('font').indexOf('M Gothic (default)') !== -1, 'a number keeps the Font row, default by column');
  o = open([w(10)], { config: { defaultFont: 5 } });
  assert.deepStrictEqual(o.d.chips('font')[0], '3XS Gothic');
  assert.ok(dlg.sizeOnlyRow({ gfx: { kind: 'graph' } }) && !dlg.sizeOnlyRow({ id: 2, ident: 'iconly' }) && !dlg.sizeOnlyRow({ ident: 'unit' }) && !dlg.sizeOnlyRow({ gfx: { kind: 'bar' } }));
  assert.deepStrictEqual(dlg.sizeChoices().map((i) => dlg.FONT_DIGIT_H[i]), [9, 11, 14, 15, 18, 20, 21, 22, 25, 27, 29, 30, 42]);
});

test('Height: a slider and a field (just the numbers), default 25, native icons 12..46, plugin icon readings 23..46; the default is stored as none', () => {
  const COND = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'condition', shape: 'i' };
  const tn = (d, k, t) => { d.typeNum(k, t); d.commitNum(k); };
  // native
  let o = open([{ id: 10, ident: 'iconly', font: 31 }]);
  assert.deepStrictEqual(o.d.rowKeys(), ['nreading', 'shape', 'ih', 'header', 'aop']);
  assert.deepStrictEqual([o.d.slider('ih').min, o.d.slider('ih').max, o.d.slider('ih').value, o.d.numInput('ih').value], ['12', '46', '25', '25']);
  assert.ok(!/px/.test(o.d.overlay.querySelector('.wd-drow[data-row="ih"]').textContent), 'no unit text');
  o.d.slide('ih', 33);
  assert.strictEqual(o.d.numInput('ih').value, '33');
  tn(o.d, 'ih', '60');
  assert.strictEqual(o.d.numInput('ih').value, '46');
  tn(o.d, 'ih', '3');
  assert.strictEqual(o.d.numInput('ih').value, '12');
  tn(o.d, 'ih', 'abc');
  assert.strictEqual(o.d.numInput('ih').value, '12');
  tn(o.d, 'ih', '30');
  o.d.done().click();
  assert.strictEqual(o.m.value()[0].ih, 30);
  const d2 = o.m.open(0);
  tn(d2, 'ih', '25');
  d2.done().click();
  assert.strictEqual(o.m.value()[0].ih, undefined, 'the default is no number');
  // a plugin icon reading: 23..46
  o = open([{ id: 'p', sel: COND, ident: 'icon', font: 31 }]);
  assert.deepStrictEqual([o.d.slider('ih').min, o.d.slider('ih').max, o.d.numInput('ih').value], ['23', '46', '25']);
  tn(o.d, 'ih', '14');
  assert.strictEqual(o.d.numInput('ih').value, '23');
  o.d.slide('ih', 40);
  o.d.done().click();
  assert.strictEqual(o.m.value()[0].ih, 40);
  // a Height on a row that is no icon alone is dropped on Done; the dialog keeps it as a draft meanwhile
  o = open([{ id: 10, ident: 'iconly', font: 31, ih: 33 }]);
  assert.strictEqual(o.d.numInput('ih').value, '33');
  o.d.tap('shape', 'Number');
  assert.strictEqual(o.d.rowKeys().indexOf('ih'), -1);
  o.d.tap('shape', 'Icon only');
  assert.strictEqual(o.d.numInput('ih').value, '33', 'back before Done: the Height it had');
  o.d.tap('shape', 'Number');
  o.d.done().click();
  assert.strictEqual(o.m.value()[0].ih, undefined);
  // Change >: another icon keeps the Height; a value widget drops it
  o = open([{ id: 10, ident: 'iconly', font: 31, ih: 33 }]);
  o.d.pick('HEALTH heart rate');
  assert.strictEqual(o.d.numInput('ih').value, '33');
});

test('Height of an icon property in Icon only, and of a value row switched to Icon only: the font of the row plays no part', () => {
  const withIcon = Object.assign({}, TEMP, { iconProperty: 'condition' });
  const o = open([{ id: 'p', sel: withIcon, ident: 'iconly', font: 7 }]);
  assert.strictEqual(o.d.rowKeys().indexOf('font'), -1);
  assert.strictEqual(o.d.numInput('ih').value, '25');
  o.d.slide('ih', 46);
  o.d.done().click();
  assert.deepStrictEqual([o.m.value()[0].ih, o.m.value()[0].font], [46, 7]);
  const n = open([{ id: 10, ident: 'icon', font: 5 }], { config: { defaultFont: 7 } });
  assert.deepStrictEqual(n.d.on('font'), ['M Gothic']);
  n.d.tap('shape', 'Icon only');
  assert.strictEqual(n.d.rowKeys().indexOf('font'), -1);
  n.d.tap('shape', 'Number');
  assert.deepStrictEqual(n.d.on('font'), ['M Gothic'], 'back to a number: its own font, untouched');
  n.d.done().click();
  assert.strictEqual(n.m.value()[0].font, 5);
});

test('at most 16 records: a Height other than 25 needs one like a bar does; the 17th is refused with a note, the default is always allowed', () => {
  const bars = [];
  for (let i = 0; i < 15; i++) { bars.push({ id: 2, ident: 'icon', font: 31, gfx: { kind: 'bar' } }); }
  bars.push({ id: 10, ident: 'iconly', font: 31, ih: 30 });   // the 16th: an icon of another Height
  const other = { $element: [{}], get: () => bars };
  const { d } = open([{ id: 2, ident: 'iconly', font: 31 }], { items: [other] });
  d.slide('ih', 30);
  assert.strictEqual(d.numInput('ih').value, '25', 'refused: the slider goes back');
  assert.ok(/At most 16 bars/.test(d.note()), d.note());
  d.slide('ih', 25);
  d.typeNum('ih', '25');
  assert.strictEqual(d.numInput('ih').value, '25');
  d.cancel();
  const bar = { id: 2, ident: 'icon', font: 31, gfx: { kind: 'bar' } };
  assert.strictEqual(dlg.countBars([{ id: 2, ident: 'iconly', font: 31, ih: 30 }, { id: 2, ident: 'iconly', font: 31 }, { group: 'hstack', members: [{ id: 10, ident: 'iconly', font: 31, ih: 20 }, bar] }, bar]), 3,
    'an icon of its own Height, an hstack member\'s icon (it keeps the Height), a bar; not the default icon nor an hstack\'s bar');
});

// ------------------------------------------------------------ crossing between a font row and a graph's size row

test('Show as: a number turned into a Graph takes the default size of a graph and gets its font back; Icon only and Bar do not touch the font', () => {
  const stored = (o) => { o.d.done().click(); return o.m.value()[0].font; };
  const sel = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'hourly_temperature', shape: 's', stat: { fn: 'avg', hours: 6 } };
  let o = open([{ id: 'p', sel, ident: 'none', font: 5 }], { config: { defaultFont: 7 } });
  assert.deepStrictEqual(o.d.on('font'), ['M Gothic']);
  o.d.tap('shape', 'Graph');
  assert.deepStrictEqual(o.d.on('font'), ['2XL 25 (default)'], 'the graph starts at the default size, not the number\'s font');
  o.d.tap('font', 'S 14');
  o.d.tap('shape', 'Statistic');
  assert.deepStrictEqual(o.d.on('font'), ['M Gothic'], 'back before Done: the original font');
  o.d.tap('shape', 'Graph');
  assert.deepStrictEqual(o.d.on('font'), ['S 14'], 'the size it had as a graph');
  // Number -> Icon only -> Bar -> Number: no font row on the way, the font stays what it was
  o = open([{ id: 10, ident: 'icon', font: 5 }], { config: { defaultFont: 7 } });
  o.d.tap('shape', 'Icon only');
  assert.strictEqual(o.d.rowKeys().indexOf('font'), -1);
  o.d.tap('shape', 'Bar');
  assert.strictEqual(o.d.rowKeys().indexOf('font'), -1);
  assert.strictEqual(stored(o), 5);
  o = open([{ id: 2, ident: 'none', font: 15 }], { config: { defaultFont: 7 } });
  o.d.tap('shape', 'Bar');
  assert.strictEqual(stored(o), 15);
  o = open([{ id: 2, ident: 'none', font: 31, gfx: { kind: 'bar' } }], { config: { defaultFont: 5 } });
  o.d.tap('shape', 'Number');
  assert.deepStrictEqual(o.d.on('font'), ['M Gothic (default)']);
  assert.strictEqual(stored(o), 31);
});

test('Change >: another widget or reading keeps the Height of an icon; a number reading is a font row again with the font it had', () => {
  const o = open([{ id: 10, ident: 'icon', font: 5 }], { config: { defaultFont: 7 } });
  o.d.pick('WEATHER Weather: location');
  assert.deepStrictEqual(o.d.on('font'), ['M Gothic'], 'a number reading of the plugin: still a font row, M Gothic kept');
  o.d.tap('reading', 'Condition: Icon');
  assert.strictEqual(o.d.rowKeys().indexOf('font'), -1, 'an icon reading has no font row');
  assert.strictEqual(o.d.numInput('ih').value, '25');
  o.d.slide('ih', 30);
  o.d.pick('HEALTH steps');
  assert.deepStrictEqual(o.d.on('font'), ['M Gothic'], 'back to a number: its font');
  o.d.pick('WEATHER Weather: location');
  o.d.tap('reading', 'Condition: Icon');
  assert.strictEqual(o.d.numInput('ih').value, '30', 'the Height it had as an icon');
  o.d.done().click();
  assert.deepStrictEqual([o.m.value()[0].ih, o.m.value()[0].font], [30, 5]);
});

test('Group with…: a member copy keeps the kind of its source; a bar and an icon alone have no font row to cross', () => {
  const o = open([{ id: 2, ident: 'none', font: 15, gfx: { kind: 'bar' } }], { config: { defaultFont: 5 } });
  assert.strictEqual(o.d.rowKeys().indexOf('font'), -1, 'a bar has no font row');
  assert.strictEqual(dlg.applyDetail({ id: 2, ident: 'none', font: 15, gfx: { kind: 'bar' } }, 'ident', 'icon', null).font, 15, 'and keeps the font it had');
  // Icon only keeps the font of the row (it has none), and the Height
  const num = dlg.applyDetail({ id: 10, ident: 'icon', font: 15, ih: 30 }, 'shape', 'iconly', null);
  assert.deepStrictEqual([num.font, num.ih], [15, 30]);
  const back = dlg.applyDetail(num, 'shape', 'v', null);
  assert.strictEqual(back.font, 15);
  assert.strictEqual(dlg.applyDetail({ id: 10, ident: 'iconly', font: 15 }, 'ih', '33', null).ih, 33);
  assert.strictEqual(dlg.applyDetail({ id: 10, ident: 'iconly', font: 15, ih: 33 }, 'ih', '25', null).ih, undefined);
  // a graph crossing: applyDetail resets the font to the default of the new kind
  const sel = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'hourly_temperature', shape: 's', stat: { fn: 'avg', hours: 6 } };
  const g = dlg.applyDetail({ id: 'p', sel, ident: 'none', font: 15 }, 'shape', 'graph', { c: [] });
  assert.strictEqual(g.font, 31);
});

test('By Position is the default for a new multi-instance widget; a stored by-name row stays by name', () => {
  const es = dlg.buildEntries([], SAMPLE_CATALOGUE, false);
  const r = dlg.rowForEntry(es.find((e) => e.kind === 'plugin' && e.item === 'location'), nat(0), SAMPLE_CATALOGUE);
  assert.strictEqual(r.sel.instanceId, undefined);
  assert.strictEqual(r.sel.instanceIdx, 0);
  const { m, d } = open([plug(TEMP)]);
  d.done().click();
  assert.strictEqual(m.value()[0].sel.instanceId, 'u-jkl', 'existing by-name row unchanged on open / Done');
  const c = open([plug(TEMP)]);
  c.d.pick('WEATHER Weather: location');
  c.d.done().click();
  assert.strictEqual(c.m.value()[0].sel.instanceId, 'u-jkl', 'the same item re-picked keeps its row');
});
