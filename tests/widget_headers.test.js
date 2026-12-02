// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// The phone side of the widget headers: the `header` of a plain row (clean / normalize, text composition with the
// 16-byte UTF-8 cut, the widget dialog's Header chips and Header font dropdown, the row summary marker) and the
// WidgetHeaders bytes built next to the lists (docs/widget_contract.md; src/c/header_list.c).
const { test } = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const { mount, SAMPLE_CATALOGUE, WEATHER } = require('./widget_list_harness');
const dlg = require('../src/pkjs/config_widget_dialog');
const ht = require('../src/pkjs/header_text');
const { widgetHeadersToPayload } = require('../src/pkjs/widget_list_payload');
const { allocatePluginSlots } = require('../src/pkjs/plugin_slots_alloc');
const { applyWidgetLists } = require('../src/pkjs/config_apply');

const w = (id, header, font) => { const r = { id, ident: 'icon', font: font === undefined ? 31 : font }; if (header) { r.header = header; } return r; };
const memStore = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
const open = (value, i) => { const m = mount(value, { catalogue: SAMPLE_CATALOGUE }); return { m, d: m.open(i || 0) }; };
const TEMP = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-hki', property: 'temperature', shape: 'n',
  label: 'WEATHER Temperature · Helsinki' };
const plug = (sel, header) => { const r = { id: 'p', sel: JSON.parse(JSON.stringify(sel)), ident: 'icon', font: 31 }; if (header) { r.header = header; } return r; };
const str = (bytes) => Buffer.from(bytes).toString('utf8');

/***** cleanHeader *****/

test('cleanHeader: parts unique and in the order cat, name, which, reading; Which / Reading only for plugin rows', () => {
  assert.deepStrictEqual(dlg.cleanHeader({ parts: ['reading', 'cat', 'cat', 'bogus', 'which'], font: 2 }, true),
    { parts: ['cat', 'which', 'reading'], font: 2 });
  assert.deepStrictEqual(dlg.cleanHeader({ parts: ['reading', 'name', 'which'], font: 2 }, false), { parts: ['name'], font: 2 });
});

test('cleanHeader: no part = no header; the font defaults to 0 and is 0..16 (31 is not a header font)', () => {
  assert.strictEqual(dlg.cleanHeader({ parts: [], font: 3 }, true), null);
  assert.strictEqual(dlg.cleanHeader({ parts: ['which'], font: 3 }, false), null, 'Which does not exist for a native');
  assert.strictEqual(dlg.cleanHeader({ font: 3 }, true), null);
  assert.strictEqual(dlg.cleanHeader(null, true), null);
  assert.strictEqual(dlg.cleanHeader({ parts: ['cat'] }, false).font, 0);
  assert.strictEqual(dlg.cleanHeader({ parts: ['cat'], font: 31 }, false).font, 0);
  assert.strictEqual(dlg.cleanHeader({ parts: ['cat'], font: 17 }, false).font, 0);
  assert.strictEqual(dlg.cleanHeader({ parts: ['cat'], font: '16' }, false).font, 16);
});

/***** text composition *****/

test('native header text: category word and the rest of the label, capitalised', () => {
  assert.strictEqual(ht.nativeHeaderText(2, ['cat', 'name']), 'Battery Percenta', 'cut to 16 bytes');
  assert.strictEqual(ht.nativeHeaderText(2, ['name']), 'Percentage');
  assert.strictEqual(ht.nativeHeaderText(2, ['cat']), 'Battery');
  assert.strictEqual(ht.nativeHeaderText(10, ['name']), 'Steps');
  assert.strictEqual(ht.nativeHeaderText(12, ['name']), 'Heart rate');
  assert.strictEqual(ht.nativeHeaderText(12, ['cat']), 'Health');
  assert.strictEqual(ht.nativeHeaderText(22, ['cat', 'name']), 'Battery Days lef');
  assert.strictEqual(ht.nativeHeaderText(2, ['which', 'reading']), '', 'Which / Reading are not offered');
});

test('plugin header text: Category Name Which Reading, joined by a space', () => {
  assert.strictEqual(ht.pluginHeaderText(TEMP, ['cat']), 'Weather');
  assert.strictEqual(ht.pluginHeaderText(TEMP, ['name']), 'Location');
  assert.strictEqual(ht.pluginHeaderText(TEMP, ['which']), 'Helsinki');
  assert.strictEqual(ht.pluginHeaderText(TEMP, ['reading']), 'Temperature');
  assert.strictEqual(ht.pluginHeaderText(TEMP, ['cat', 'name', 'which', 'reading']), 'Weather Location', 'cut to 16 bytes');
  assert.strictEqual(ht.pluginHeaderText(TEMP, ['which', 'reading']), 'Helsinki Tempera');
  assert.strictEqual(ht.pluginHeaderText(Object.assign({}, TEMP, { property: 'low', property2: 'high' }), ['reading']), 'Low/High');
  assert.strictEqual(ht.pluginHeaderText(Object.assign({}, TEMP, { property: 'uv_index' }), ['reading']), 'UV index');
  assert.strictEqual(ht.pluginHeaderText(Object.assign({}, TEMP, { label: 'WEATHER Temperature' }), ['which']), '', 'no instance part');
});

test('composition: cut to 16 UTF-8 bytes without splitting a character; no trailing space', () => {
  assert.strictEqual(ht.headerBytes('Sixteen bytes ok!').length, 16);
  assert.strictEqual(ht.headerBytes('Seventeen-bytes-ok!').length, 16);
  assert.strictEqual(ht.composeHeader(['Weather', 'Location', 'Temp']), 'Weather Location');
  assert.strictEqual(ht.composeHeader(['Weather', 'Locationx']), 'Weather Location', 'the cut ends at 16 bytes');
  assert.strictEqual(ht.composeHeader(['Fifteen chars ab', 'c']), 'Fifteen chars ab');
  assert.strictEqual(ht.composeHeader(['Abcdefghijklmno', 'x']), 'Abcdefghijklmno', 'a trailing space is dropped');
  assert.strictEqual(ht.composeHeader(['Jyväskylä', 'Lämpötila']), 'Jyväskylä Läm');   // ä is 2 bytes: 11 + space + L ä m = 16
  const cut = ht.composeHeader(['aaaaaaaaaaaaaaä']);   // 14 a + ä(2) = 16 bytes exactly (the 15th is 'a')
  assert.strictEqual(Buffer.byteLength(cut), 16);
  const cut2 = ht.composeHeader(['aaaaaaaaaaaaaaaä']);   // 15 a + ä = 17 bytes: ä must go whole
  assert.strictEqual(cut2, 'aaaaaaaaaaaaaaa');
  assert.strictEqual(ht.composeHeader(['aaaaaaaaaaaaaa€']), 'aaaaaaaaaaaaaa', '€ is 3 bytes: dropped whole');
  assert.strictEqual(ht.composeHeader(['aaaaaaaaaaaaa😀']), 'aaaaaaaaaaaaa', '13 + a 4-byte character = 17: dropped whole');
  assert.strictEqual(ht.composeHeader(['aaaaaaaaaaaa😀']), 'aaaaaaaaaaaa😀', '12 + 4 = 16: kept');
  assert.deepStrictEqual(Array.from(ht.headerBytes('Jyväskylä')), Array.from(Buffer.from('Jyväskylä')));
});

/***** the dialog *****/

test('dialog: Header chips (Category / Name for a native; all four for a plugin row), the font dropdown appears with a part', () => {
  const { m, d } = open([w(2)]);
  assert.deepStrictEqual(d.chips('header'), ['Category', 'Name']);
  assert.deepStrictEqual(d.on('header'), []);
  assert.deepStrictEqual(d.rowKeys(), ['nreading', 'ident', 'font', 'header', 'aop'], 'no Header font while no part is chosen');
  d.tap('header', 'Name');
  assert.deepStrictEqual(d.rowKeys(), ['nreading', 'ident', 'font', 'header', 'hfont', 'aop']);
  assert.deepStrictEqual(d.on('hfont'), ['3XS Gothic'], 'default 0');
  assert.deepStrictEqual(d.chips('hfont').length, 17);
  assert.strictEqual(d.chips('hfont')[0], '3XS Gothic');
  d.tap('header', 'Category');
  assert.deepStrictEqual(d.on('header'), ['Category', 'Name']);
  d.tap('hfont', 'M Gothic');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].header, { parts: ['cat', 'name'], font: 5 });
  assert.ok(m.root.querySelector('.wl-hdr').textContent === 'H', 'the row summary marks it');
  const d2 = m.open(0);
  assert.deepStrictEqual(d2.on('header'), ['Category', 'Name']);
  assert.deepStrictEqual(d2.on('hfont'), ['M Gothic']);
  d2.tap('header', 'Category'); d2.tap('header', 'Name');
  assert.deepStrictEqual(d2.rowKeys(), ['nreading', 'ident', 'font', 'header', 'aop'], 'no part: the font row goes');
  d2.done().click();
  assert.strictEqual(m.value()[0].header, undefined);
  assert.strictEqual(m.root.querySelector('.wl-hdr').textContent, '');
});

test('dialog: a plugin row offers Which and Reading too; the header survives a reading change and drops with Empty', () => {
  const { m, d } = open([plug(TEMP)]);
  assert.deepStrictEqual(d.chips('header'), ['Category', 'Name', 'Which', 'Reading']);
  d.tap('header', 'Which'); d.tap('header', 'Reading');
  d.tap('reading', 'Low');
  assert.deepStrictEqual(d.on('header'), ['Which', 'Reading']);
  d.pick('MISC bluetooth');   // a native: Which / Reading cannot stay
  assert.deepStrictEqual(d.chips('header'), ['Category', 'Name']);
  assert.deepStrictEqual(d.rowKeys().indexOf('hfont'), -1, 'no part left');
  d.pick('EMPTY');
  assert.strictEqual(d.rowKeys().indexOf('header'), -1);
  d.done().click();
  assert.strictEqual(m.value()[0].header, undefined);
});

test('dialog: a rotating member has no Header rows; the group stores none', () => {
  const m = mount([{ rotating: true, interval: 3, members: [w(2, { parts: ['cat'], font: 0 }), w(10)] }], { catalogue: SAMPLE_CATALOGUE });
  assert.strictEqual(m.value()[0].members[0].header, undefined);
});

/***** payload *****/

const SLOT_HDR = (list, slot, font, text) => [list, slot, font, Buffer.byteLength(text)].concat(Array.from(Buffer.from(text)));

test('payload: records list, slot, font, len, utf8; slot = the packed slot index (invalid ids and groups shift it)', () => {
  const lists = [
    [w(30, { parts: ['name'], font: 0 })],
    [w(999), w(10, { parts: ['name'], font: 3 }), { rotating: true, interval: 3, members: [w(2), w(10)] }, w(2, { parts: ['cat', 'name'], font: 16 })],
    [{ id: 'p', sel: TEMP, ident: 'icon', font: 31 }],
  ];
  assert.deepStrictEqual(widgetHeadersToPayload(lists), []
    .concat(SLOT_HDR(0, 0, 0, 'Wkday dd'), SLOT_HDR(1, 0, 3, 'Steps'), SLOT_HDR(1, 2, 16, 'Battery Percenta')));
});

test('payload: a plugin row keeps its header through the slot allocation; Which comes from the label snapshot', () => {
  const lists = [[], [plug(TEMP, { parts: ['cat', 'which'], font: 1 }), w(10)], []];
  const alloc = allocatePluginSlots(lists, []);
  assert.deepStrictEqual(alloc.lists[1][0].header, { parts: ['cat', 'which'], font: 1, text: 'Weather Helsinki', dyn: { pre: ['Weather'], post: [], which: 'Helsinki' } });
  assert.deepStrictEqual(widgetHeadersToPayload(alloc.lists), SLOT_HDR(1, 0, 1, 'Weather Helsinki'));
});

test('payload: nothing without headers; a header without text (Which of a single-instance row) is dropped; a group member gets none', () => {
  assert.deepStrictEqual(widgetHeadersToPayload([[w(2)], [], []]), []);
  const lone = Object.assign({}, TEMP, { label: 'WEATHER Temperature' });
  const alloc = allocatePluginSlots([[], [plug(lone, { parts: ['which'], font: 0 })], []], []);
  assert.deepStrictEqual(widgetHeadersToPayload(alloc.lists), []);
  assert.deepStrictEqual(widgetHeadersToPayload([[{ rotating: true, interval: 3, members: [w(2, { parts: ['cat'], font: 0 }), w(10)] }], [], []]), []);
});

test('applyWidgetLists: WidgetHeaders is in the dict only when a row has a header; utf-8 bytes', () => {
  const st = memStore();
  const none = applyWidgetLists({ WidgetList: [w(2)] }, st);
  assert.strictEqual(none.dict.WidgetHeaders, undefined);
  const r = applyWidgetLists({ WidgetListRight: [w(12, { parts: ['name'], font: 0 })], WidgetList: [w(10, { parts: ['cat', 'name'], font: 2 })] }, st);
  assert.deepStrictEqual(r.dict.WidgetHeaders, [].concat(SLOT_HDR(1, 0, 2, 'Health Steps'), SLOT_HDR(2, 0, 0, 'Heart rate')));
});

/***** the PKJS auto-push *****/

function loadIndex(localStorageInit) {
  const ls = Object.assign({}, localStorageInit);
  const handlers = {};
  const sent = [];
  global.window = { localStorage: { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } } };
  global.Pebble = { addEventListener(type, cb) { handlers[type] = cb; }, sendAppMessage(msg, ok, err) { sent.push({ msg, ok, err }); }, openURL() {}, subscribeToSource: undefined };
  class FakeClay { constructor() {} registerComponent() {} generateUrl() { return 'u'; } getSettings() { return {}; } }
  const origLoad = Module._load;
  Module._load = function (request) { return request === 'pebble-clay' ? FakeClay : origLoad.apply(this, arguments); };
  const file = require.resolve('../src/pkjs/index');
  delete require.cache[file];
  try { require(file); } finally { Module._load = origLoad; }
  return { ls, handlers, sent };
}

test('the ready-time auto-push carries WidgetHeaders (and leaves the key out without headers)', () => {
  const clay = { WidgetList: [w(10, { parts: ['name'], font: 0 })] };
  const p = loadIndex({ 'clay-settings': JSON.stringify(clay) });
  p.handlers.ready({ ready: true });
  assert.strictEqual(p.sent.length, 1);
  assert.deepStrictEqual(p.sent[0].msg.WidgetHeaders, SLOT_HDR(1, 0, 0, 'Steps'));
  const bare = loadIndex({ 'clay-settings': JSON.stringify({ WidgetList: [w(10)] }) });
  bare.handlers.ready({ ready: true });
  assert.strictEqual(bare.sent[0].msg.WidgetHeaders, undefined);
});
