// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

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

test('cleanHeader: one part; a saved multi-part header keeps the most specific (reading > which > name > cat); Which / Reading only for plugin rows', () => {
  assert.deepStrictEqual(dlg.cleanHeader({ parts: ['reading', 'cat', 'cat', 'bogus', 'which'], font: 2 }, true), { parts: ['reading'], font: 2 });
  assert.deepStrictEqual(dlg.cleanHeader({ parts: ['cat', 'which', 'name'], font: 2 }, true), { parts: ['which'], font: 2 });
  assert.deepStrictEqual(dlg.cleanHeader({ parts: ['cat', 'name'], font: 2 }, true), { parts: ['name'], font: 2 });
  assert.deepStrictEqual(dlg.cleanHeader({ parts: ['cat'], font: 2 }, true), { parts: ['cat'], font: 2 });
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

test('cleanHeader: the reading form {reading, font} for plugin rows only; old saved {parts, font} headers stay as they are', () => {
  assert.deepStrictEqual(dlg.cleanHeader({ reading: 'temperature', font: 3 }, true), { reading: 'temperature', font: 3 });
  assert.deepStrictEqual(dlg.cleanHeader({ reading: '#count' }, true), { reading: '#count', font: 0 });
  assert.strictEqual(dlg.cleanHeader({ reading: 'temperature', font: 3 }, false), null, 'not for a native');
  assert.strictEqual(dlg.cleanHeader({ reading: '', font: 3 }, true), null);
  assert.strictEqual(dlg.cleanHeader({ reading: 7, font: 3 }, true), null);
  assert.deepStrictEqual(dlg.cleanHeader({ reading: 'x', parts: ['cat'], font: 1 }, true), { reading: 'x', font: 1 }, 'the reading wins');
  assert.deepStrictEqual(dlg.cleanHeader({ parts: ['name', 'reading'], font: 4 }, true), { parts: ['reading'], font: 4 }, 'an old multi-part header');
  assert.deepStrictEqual(dlg.cleanHeader({ reading: 'high', shape: 't', font: 1 }, true), { reading: 'high', shape: 't', font: 1 });
  assert.deepStrictEqual(dlg.cleanHeader({ reading: 'high', shape: 'zz', font: 1 }, true), { reading: 'high', font: 1 }, 'an unknown shape is dropped');
  assert.deepStrictEqual(dlg.cleanHeader({ reading: 'high', shape: 's', font: 1 }, true), { reading: 'high', font: 1 }, 'a series is not a header shape');
  assert.strictEqual(dlg.headerSummary({ id: 'p', header: { reading: 'high' } }), 'H');
  assert.strictEqual(dlg.headerSummary({ id: 2, header: { reading: 'high' } }), '');
});

test('rowForEntry carries a reading header only into a plugin row of an item that has the reading', () => {
  const es = dlg.buildEntries([{ id: 2, label: 'BATTERY percentage' }, { id: 0, label: 'EMPTY' }], SAMPLE_CATALOGUE, true);
  const loc = es.find((e) => e.key === 'p|' + WEATHER + '|weather|location');
  const phone = es.find((e) => e.kind === 'plugin' && e.item === 'phone_state');
  const prev = plug(TEMP, { reading: 'high', font: 2 });
  assert.deepStrictEqual(dlg.rowForEntry(loc, prev, SAMPLE_CATALOGUE).header, { reading: 'high', font: 2 });
  assert.strictEqual(dlg.rowForEntry(phone, prev, SAMPLE_CATALOGUE).header, undefined, 'the phone item has no "high"');
  assert.strictEqual(dlg.rowForEntry(es.find((e) => e.key === 'n2'), prev, SAMPLE_CATALOGUE).header, undefined, 'a native');
  const cnt = plug(TEMP, { reading: '#count', font: 2 });
  assert.deepStrictEqual(dlg.rowForEntry(loc, cnt, SAMPLE_CATALOGUE).header, { reading: '#count', font: 2 });
  assert.strictEqual(dlg.rowForEntry(phone, cnt, SAMPLE_CATALOGUE).header, undefined, 'a single-instance item has no Count');
});

/***** text composition *****/

test('native header text: category word and the rest of the label, capitalised', () => {
  assert.strictEqual(ht.nativeHeaderText(2, ['cat', 'name']), 'Battery Percenta', 'cut to 16 bytes');
  assert.strictEqual(ht.nativeHeaderText(2, ['name']), 'Percentage');
  assert.strictEqual(ht.nativeHeaderText(2, ['cat']), 'Battery');
  assert.strictEqual(ht.nativeHeaderText(10, ['name']), 'Steps');
  assert.strictEqual(ht.nativeHeaderText(12, ['name']), 'Heart rate');
  assert.strictEqual(ht.nativeHeaderText(12, ['cat']), 'Health');
  assert.strictEqual(ht.nativeHeaderText(22, ['cat', 'name']), '', 'the retired days-left id has no header');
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

test('dialog: ONE Header dropdown (None, Category, Name for a native); the font dropdown stays unless None', () => {
  const { m, d } = open([w(2)]);
  assert.deepStrictEqual(d.chips('header'), ['None', 'Category', 'Name']);
  assert.deepStrictEqual(d.on('header'), ['None']);
  assert.deepStrictEqual(d.rowKeys(), ['ident', 'font', 'header', 'aop'], 'no font while None');
  d.tap('header', 'Name');
  assert.deepStrictEqual(d.rowKeys(), ['ident', 'font', 'header', 'hfont', 'aop'], 'no parts chips any more');
  assert.deepStrictEqual(d.on('header'), ['Name']);
  assert.deepStrictEqual(d.on('hfont'), ['3XS Gothic'], 'default 0');
  assert.deepStrictEqual(d.chips('hfont').length, 17);
  d.tap('header', 'Category');
  assert.deepStrictEqual(d.on('header'), ['Category'], 'one at a time');
  d.tap('hfont', 'M Gothic');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].header, { parts: ['cat'], font: 5 });
  assert.ok(m.root.querySelector('.wl-hdr').textContent === 'H', 'the row summary marks it');
  const d2 = m.open(0);
  assert.deepStrictEqual(d2.on('header'), ['Category']);
  assert.deepStrictEqual(d2.on('hfont'), ['M Gothic']);
  d2.tap('header', 'None');
  assert.deepStrictEqual(d2.rowKeys(), ['ident', 'font', 'header', 'aop'], 'None: the font row goes');
  d2.done().click();
  assert.strictEqual(m.value()[0].header, undefined);
  assert.strictEqual(m.root.querySelector('.wl-hdr').textContent, '');
});

test('dialog: a saved multi-part header loads as one part (the most specific)', () => {
  const { d } = open([w(2, { parts: ['cat', 'name'], font: 3 })]);
  assert.deepStrictEqual(d.on('header'), ['Name']);
});

test('dialog: a plugin row offers Category / Name / Instance / Reading and every text reading; the header survives a reading change and drops with a native', () => {
  const { m, d } = open([plug(TEMP)]);
  assert.deepStrictEqual(d.chips('header'), ['None', 'Category', 'Name', 'Instance', 'Reading', 'Temperature', 'High', 'Low', 'UV index', 'Instance count'],
    'no icon / image / series readings; Instance count of a multi-instance item');
  d.tap('header', 'Instance');
  d.tap('reading', 'Low');
  assert.deepStrictEqual(d.on('header'), ['Instance']);
  d.pick('MISC bluetooth');   // a native: Instance / Reading cannot stay
  assert.deepStrictEqual(d.on('header'), ['None']);
  d.pick('EMPTY');
  assert.strictEqual(d.rowKeys().indexOf('header'), -1);
  d.done().click();
  assert.strictEqual(m.value()[0].header, undefined);
});

test('dialog: a reading header is stored as {reading, shape, font}, labelled like the Reading dropdown, keeps the font, and goes with a non-plugin row', () => {
  const { m, d } = open([plug(TEMP)]);
  d.tap('header', 'Name'); d.tap('hfont', 'M Gothic');
  d.tap('header', 'High');
  assert.deepStrictEqual(d.on('header'), ['High']);
  assert.deepStrictEqual(d.rowKeys().filter((k) => k.charAt(0) === 'h'), ['header', 'hfont'], 'a single-shape reading: no Header shape');
  assert.deepStrictEqual(d.on('hfont'), ['M Gothic'], 'the font stays');
  d.tap('header', 'Instance count');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].header, { reading: '#count', shape: 'n', font: 5 });
  assert.strictEqual(m.root.querySelector('.wl-hdr').textContent, 'H');
  const d2 = m.open(0);
  assert.deepStrictEqual(d2.on('header'), ['Instance count']);
  d2.tap('header', 'Reading');
  assert.deepStrictEqual(d2.on('header'), ['Reading']);
  d2.tap('header', 'Temperature');
  d2.pick('MISC bluetooth');
  assert.deepStrictEqual(d2.on('header'), ['None'], 'a native has no reading header');
  d2.done().click();
  assert.strictEqual(m.value()[0].header, undefined);
});

test('dialog: Header shape for a reading with several value shapes (the Shape row\'s labels, default the first shape)', () => {
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOGUE));
  cat.c[0].p[0].i[0].s.push(['note', 'nxt']);
  const m = mount([plug(TEMP)], { catalogue: cat });
  const d = m.open(0);
  d.tap('header', 'Note');
  assert.deepStrictEqual(d.rowKeys().filter((k) => k.charAt(0) === 'h'), ['header', 'hshape', 'hfont']);
  assert.deepStrictEqual(d.chips('hshape'), ['Numeric', 'Short text', 'Time']);
  assert.deepStrictEqual(d.on('hshape'), ['Numeric']);
  d.tap('hshape', 'Short text');
  assert.deepStrictEqual(d.on('hshape'), ['Short text']);
  d.tap('header', 'High');
  assert.strictEqual(d.rowKeys().indexOf('hshape'), -1);
  d.tap('header', 'Note');
  assert.deepStrictEqual(d.on('hshape'), ['Numeric'], 'back to the default');
  d.tap('hshape', 'Time');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].header, { reading: 'note', shape: 't', font: 0 });
});

test('dialog: header readings carry the live values of the row\'s instance (and the instance count)', async () => {
  const m = mount([plug(TEMP)], { catalogue: SAMPLE_CATALOGUE });
  m.dom.window.Pebble = { sendMessage: () => Promise.resolve({ ok: true, count: 2,
    readings: { 'u-hki': { temperature: '21.3 °C', high: '25 °C' }, 'u-jkl': { temperature: '18 °C' } } }) };
  const d = m.open(0);
  await new Promise((r) => setTimeout(r, 5));
  assert.deepStrictEqual(d.chips('header'), ['None', 'Category', 'Name', 'Instance', 'Reading', 'Temperature: 21.3 °C', 'High: 25 °C', 'Low', 'UV index', 'Instance count: 2']);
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
    [w(999), w(10, { parts: ['name'], font: 3 }), { rotating: true, interval: 3, members: [w(2), w(10)] }, w(2, { parts: ['cat'], font: 16 })],
    [{ id: 'p', sel: TEMP, ident: 'icon', font: 31 }],
  ];
  assert.deepStrictEqual(widgetHeadersToPayload(lists), []
    .concat(SLOT_HDR(0, 0, 0, 'Wkday dd'), SLOT_HDR(1, 0, 3, 'Steps'), SLOT_HDR(1, 2, 16, 'Battery')));
});

test('payload: a plugin row keeps its header through the slot allocation; Which comes from the label snapshot', () => {
  const lists = [[], [plug(TEMP, { parts: ['which'], font: 1 }), w(10)], []];
  const alloc = allocatePluginSlots(lists, []);
  assert.deepStrictEqual(alloc.lists[1][0].header, { parts: ['which'], font: 1, text: 'Helsinki', dyn: { pre: [], post: [], which: 'Helsinki' } });
  assert.deepStrictEqual(widgetHeadersToPayload(alloc.lists), SLOT_HDR(1, 0, 1, 'Helsinki'));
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
  const r = applyWidgetLists({ WidgetListRight: [w(12, { parts: ['name'], font: 0 })], WidgetList: [w(10, { parts: ['cat'], font: 2 })] }, st);
  assert.deepStrictEqual(r.dict.WidgetHeaders, [].concat(SLOT_HDR(1, 0, 2, 'Health'), SLOT_HDR(2, 0, 0, 'Heart rate')));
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

test('the ready-time auto-push carries WidgetHeaders (and the key is [0] = none, in a second message, without headers)', () => {
  const clay = { WidgetList: [w(10, { parts: ['name'], font: 0 })] };
  const p = loadIndex({ 'clay-settings': JSON.stringify(clay) });
  p.handlers.ready({ ready: true });
  assert.strictEqual(p.sent.length, 1);
  assert.strictEqual(p.sent[0].msg.WidgetHeaders, undefined, 'headers go in their own message 2');
  p.sent[0].ok();
  assert.deepStrictEqual(p.sent[1].msg, { WidgetHeaders: SLOT_HDR(1, 0, 0, 'Steps') });
  const bare = loadIndex({ 'clay-settings': JSON.stringify({ WidgetList: [w(10)] }) });
  bare.handlers.ready({ ready: true });
  assert.strictEqual(bare.sent[0].msg.WidgetHeaders, undefined);
  bare.sent[0].ok();   // no headers: message 2 says so explicitly (the watch keeps its headers when lists come without the key)
  assert.deepStrictEqual(bare.sent[1].msg, { WidgetHeaders: [0] });
});
