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
  assert.deepStrictEqual(d.chips('header'), ['None', 'Category', 'Name', 'Custom text']);
  assert.deepStrictEqual(d.on('header'), ['None']);
  assert.deepStrictEqual(d.rowKeys(), ['shape', 'font', 'ident', 'header', 'aop'], 'no font while None');
  d.tap('header', 'Name');
  assert.deepStrictEqual(d.rowKeys(), ['shape', 'font', 'ident', 'header', 'hfont', 'rvhead', 'aop'], 'no parts chips any more');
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
  assert.deepStrictEqual(d2.rowKeys(), ['shape', 'font', 'ident', 'header', 'aop'], 'None: the font row goes');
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
  assert.deepStrictEqual(d.chips('header'), ['None', 'Category', 'Name', 'Instance', 'Reading', 'Custom text', 'Temperature', 'High', 'Low', 'UV index', 'Instance count'],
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
  assert.deepStrictEqual(d.rowKeys().filter((k) => k.charAt(0) === 'h'), ['header', 'hfont', 'hshape'], 'Header shape is in OTHER');
  assert.deepStrictEqual(d.allRowKeys().filter((k) => k.charAt(0) === 'h'), ['header', 'hfont', 'hshape']);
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
  assert.deepStrictEqual(d.chips('header'), ['None', 'Category', 'Name', 'Instance', 'Reading', 'Custom text', 'Temperature: 21.3 °C', 'High: 25 °C', 'Low', 'UV index', 'Instance count: 2']);
});

test('dialog: a group member keeps its header; an hstack keeps a hidden one on later members', () => {
  const m = mount([{ group: 'rotate', interval: 3, members: [w(2, { parts: ['cat'], font: 0 }), w(10)] }], { catalogue: SAMPLE_CATALOGUE });
  assert.deepStrictEqual(m.value()[0].members[0].header, { parts: ['cat'], font: 0 });
  const h = mount([{ group: 'hstack', members: [w(2, { parts: ['cat'], font: 0 }), w(10, { parts: ['cat'], font: 0 })] }], { catalogue: SAMPLE_CATALOGUE });
  assert.ok(h.value()[0].members[0].header);
  assert.ok(h.value()[0].members[1].header, 'a stored header of a later hstack member is kept (hidden; not sent)');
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

test('payload: nothing without headers; a header without text (Which of a single-instance row) is dropped; a group member gets its own record', () => {
  assert.deepStrictEqual(widgetHeadersToPayload([[w(2)], [], []]), []);
  const lone = Object.assign({}, TEMP, { label: 'WEATHER Temperature' });
  const alloc = allocatePluginSlots([[], [plug(lone, { parts: ['which'], font: 0 })], []], []);
  assert.deepStrictEqual(widgetHeadersToPayload(alloc.lists), []);
  // a group member keeps its header: byte 1 = slot | member << 4 (member 0 here, the second member has none)
  assert.deepStrictEqual(widgetHeadersToPayload([[{ rotating: true, interval: 3, members: [w(2, { parts: ['cat'], font: 0 }), w(10)] }], [], []]), SLOT_HDR(0, 0, 0, 'Battery'));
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

test('the ready-time auto-push carries WidgetHeaders (and the key is [0] = none), in message 1 with the lists (packed)', () => {
  const clay = { WidgetList: [w(10, { parts: ['name'], font: 0 })] };
  const p = loadIndex({ 'clay-settings': JSON.stringify(clay) });
  p.handlers.ready({ ready: true });
  assert.strictEqual(p.sent.length, 1);
  assert.deepStrictEqual(p.sent[0].msg.WidgetHeaders, SLOT_HDR(1, 0, 0, 'Steps'));
  const bare = loadIndex({ 'clay-settings': JSON.stringify({ WidgetList: [w(10)] }) });
  bare.handlers.ready({ ready: true });
  // no headers: the message says so explicitly (the watch keeps its headers when lists come without the key)
  assert.deepStrictEqual(bare.sent[0].msg.WidgetHeaders, [0]);
});

/***** custom text headers *****/

const typeText = (m, text) => {
  const el = m.doc.querySelector('.wd-htext-val');
  el.value = text;
  el.dispatchEvent(new m.dom.window.Event('input', { bubbles: true }));
  return el;
};

test('cleanHeaderText: newlines / tabs are spaces, control and format characters and emoji go, NFC, trimmed, cut at characters to 16 bytes', () => {
  assert.strictEqual(dlg.cleanHeaderText('  Hello\nthere\tyou  '), 'Hello there you'.substring(0, 15).replace(/\s+$/, ''));
  assert.strictEqual(dlg.cleanHeaderText('a\u0000b\u0007c\u200bd\ufe0fe'), 'abcde');
  assert.strictEqual(dlg.cleanHeaderText('Sun \u{1F600}\u{2600}\u{1F468}\u200d\u{1F469}'), 'Sun \u2600'.replace(/\s+$/, ''), 'astral characters stripped, BMP symbols kept');
  assert.strictEqual(dlg.cleanHeaderText('Sun \u{1F600}'), 'Sun');
  assert.strictEqual(dlg.cleanHeaderText('Cafe\u0301'), 'Caf\u00e9', 'NFC: e + combining acute is one 2-byte character');
  assert.strictEqual(dlg.cleanHeaderText('abcdefghijklmnop'), 'abcdefghijklmnop');
  assert.strictEqual(dlg.cleanHeaderText('abcdefghijklmnopq'), 'abcdefghijklmnop', '16 bytes');
  assert.strictEqual(dlg.cleanHeaderText('abcdefghijklmn\u00e4\u00e4'), 'abcdefghijklmn\u00e4', '14 + 2 + 2 = 18: the second 2-byte character is cut whole');
  assert.strictEqual(dlg.cleanHeaderText('abcdefghijklm\u20ac\u20ac'), 'abcdefghijklm\u20ac', 'a 3-byte character does not fit the last 2 bytes');
  assert.strictEqual(dlg.cleanHeaderText('abcdefg hijklmnop'), 'abcdefg hijklmno'.replace(/\s+$/, ''));
  assert.strictEqual(dlg.cleanHeaderText('abcdefghijklmno qrs'), 'abcdefghijklmno', 'a space left by the cut goes');
  assert.strictEqual(dlg.cleanHeaderText('Hi '), 'Hi');
  assert.strictEqual(dlg.cleanHeaderText('Hi ', true), 'Hi ', 'while typing the ends stay');
  assert.strictEqual(dlg.cleanHeaderText(' a', true), ' a');
  assert.strictEqual(dlg.cleanHeaderText('Hello', false), 'Hello', 'case untouched');
  assert.strictEqual(dlg.cleanHeaderText(null), '');
  assert.strictEqual(dlg.headerTextBytes('Jyv\u00e4'), 5);
  assert.strictEqual(dlg.headerTextBytes(''), 0);
});

test('unsupportedGlyphs: outside ASCII / Latin-1 / Latin Extended-A, and per font the ASCII the font lacks', () => {
  assert.deepStrictEqual(dlg.unsupportedGlyphs('Hello, World 9!', 0), []);
  assert.deepStrictEqual(dlg.unsupportedGlyphs('J\u00e4rvi \u00d6\u00e5 \u0142\u0151 \u00b0C', 5), [], 'Latin-1 and Latin Extended-A are fine');
  assert.deepStrictEqual(dlg.unsupportedGlyphs('\u0416\u0416 \u20ac \u2600 \u0416', 0), ['\u0416', '\u20ac', '\u2600'], 'each once, in order');
  assert.deepStrictEqual(dlg.unsupportedGlyphs('\u0180', 0), ['\u0180'], 'U+0180 is past Latin Extended-A');
  assert.deepStrictEqual(dlg.unsupportedGlyphs('Mm 50% @ W', 15), ['M', 'm', '%', '@', 'W']);
  assert.deepStrictEqual(dlg.unsupportedGlyphs('Mm 50% @ W', 14), []);
  assert.deepStrictEqual(dlg.unsupportedGlyphs('wm', 16), ['w', 'm']);
  assert.deepStrictEqual(dlg.unsupportedGlyphs('', 3), []);
});

test('HEADER_FONT_MISSING equals the ASCII the C font table lacks (of the measured characters)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src/c/widget_font_metrics.h'), 'utf8');
  const MEASURED = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789%.,:-/+@()'*#!?=&;_<>");
  const re = /\/\* *(\d+) [^*]*\*\/ *\{[^"]*"((?:[^"\\]|\\.)*)"/g;
  let mm, n = 0;
  while ((mm = re.exec(src))) {
    const have = mm[2].replace(/\\(\d{3})/g, '');   // octal escapes (the degree sign) are non-ASCII
    const missing = MEASURED.filter((c) => have.indexOf(c) === -1).join('');
    assert.strictEqual((dlg.HEADER_FONT_MISSING[mm[1]] || '').split('').sort().join(''), missing.split('').sort().join(''), 'font ' + mm[1]);
    n++;
  }
  assert.strictEqual(n, 17);
});

test('cleanHeader: the text form {text, font} for native and plugin rows; empty text is kept (typing), a parts header with its composed text is not a text header', () => {
  assert.deepStrictEqual(dlg.cleanHeader({ text: ' Hi\nyou ', font: 3 }, false), { text: 'Hi you', font: 3 });
  assert.deepStrictEqual(dlg.cleanHeader({ text: 'Hi', font: 99 }, true), { text: 'Hi', font: 0 });
  assert.deepStrictEqual(dlg.cleanHeader({ text: '', font: 1 }, true), { text: '', font: 1 });
  assert.deepStrictEqual(dlg.cleanHeader({ parts: ['name'], text: 'Name', font: 2 }, true), { parts: ['name'], font: 2 });
  assert.deepStrictEqual(dlg.cleanHeader({ text: 5, font: 1 }, true), null);
  assert.strictEqual(dlg.headerSummary({ id: 2, header: { text: '', font: 0 } }), '');
  assert.strictEqual(dlg.headerSummary({ id: 2, header: { text: 'x', font: 0 } }), 'H');
});

test('dialog: Custom text shows a text row with a live byte counter and a glyph warning; stored as {text, font}', () => {
  const { m, d } = open([w(2)]);
  d.tap('header', 'Custom text');
  assert.deepStrictEqual(d.rowKeys(), ['shape', 'font', 'ident', 'header', 'htext', 'hfont', 'aop']);
  assert.deepStrictEqual(d.on('header'), ['Custom text']);
  assert.strictEqual(m.doc.querySelector('.wd-htext-count').textContent, '0/16');
  typeText(m, 'J\u00e4rvi');
  assert.strictEqual(m.doc.querySelector('.wd-htext-count').textContent, '6/16', 'bytes, not characters');
  assert.ok(m.doc.querySelector('.wd-htext-warn').hidden);
  typeText(m, 'Hi \u0416 \u{1F600}');
  assert.strictEqual(m.doc.querySelector('.wd-htext-count').textContent, '6/16');   // emoji stripped: 'Hi ' + 2-byte + a space
  assert.match(m.doc.querySelector('.wd-htext-warn').textContent, /\u0416/);
  assert.ok(!m.doc.querySelector('.wd-htext-warn').hidden);
  typeText(m, 'abcdefghijklmnopqrstuvw');
  assert.strictEqual(m.doc.querySelector('.wd-htext-count').textContent, '16/16');
  typeText(m, 'Hi ');
  d.tap('hfont', 'M Leco');
  assert.strictEqual(m.doc.querySelector('.wd-htext-val').value, 'Hi', 'a re-render shows the trimmed text');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].header, { text: 'Hi', font: 6 });
  assert.strictEqual(m.root.querySelector('.wl-hdr').textContent, 'H');
});

test('dialog: the font changes the warning (Leco 4x lacks M W m w % @); the custom text survives a widget change, also into a plugin row', () => {
  const { m, d } = open([w(2, { text: 'Mom 50%', font: 0 })]);
  assert.deepStrictEqual(d.on('header'), ['Custom text']);
  assert.ok(m.doc.querySelector('.wd-htext-warn').hidden);
  d.tap('hfont', '5XL Leco');
  assert.ok(!m.doc.querySelector('.wd-htext-warn').hidden);
  d.pick('EMPTY');
  assert.strictEqual(d.rowKeys().indexOf('header'), -1);
});

test('dialog: a custom text is kept when the widget is changed (native to native, native to plugin)', () => {
  const { m, d } = open([w(2, { text: 'My text', font: 1 })]);
  d.pick('MISC bluetooth');
  assert.deepStrictEqual(d.on('header'), ['Custom text']);
  assert.strictEqual(m.doc.querySelector('.wd-htext-val').value, 'My text');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].header, { text: 'My text', font: 1 });
  const p = mount([plug(TEMP, { text: 'Out', font: 2 })], { catalogue: SAMPLE_CATALOGUE });
  const pd = p.open(0);
  assert.deepStrictEqual(pd.on('header'), ['Custom text']);
  pd.pick('MISC bluetooth');
  assert.deepStrictEqual(pd.on('header'), ['Custom text']);
});

test('payload: custom text bytes (UTF-8, multibyte, cut at 16), native and plugin; empty text sends nothing; never live', () => {
  const lists = [[], [w(2, { text: 'J\u00e4rvi', font: 1 }), plug(TEMP, { text: 'Kes\u00e4 \u20ac', font: 2 }), w(10, { text: '', font: 0 }),
    w(21, { text: 'abcdefghijklmn\u00e4\u00e4', font: 3 })], []];
  const alloc = allocatePluginSlots(lists, []);
  assert.deepStrictEqual(alloc.lists[1][1].header, { text: 'Kes\u00e4 \u20ac', font: 2 }, 'no dyn: not live');
  assert.deepStrictEqual(widgetHeadersToPayload(alloc.lists), [].concat(SLOT_HDR(1, 0, 1, 'J\u00e4rvi'), SLOT_HDR(1, 1, 2, 'Kes\u00e4 \u20ac'), SLOT_HDR(1, 3, 3, 'abcdefghijklmn\u00e4')));
  const recs = require('../src/pkjs/widget_list_payload').widgetHeaderRecords(alloc.lists);
  const specs = require('../src/pkjs/header_live').specsFromRecords(recs, alloc.selections);
  assert.strictEqual(specs.length, 3);
  assert.ok(specs.every((sp) => sp.d === undefined && sp.r === undefined));
});

test('applyWidgetLists: a custom text reaches WidgetHeaders as UTF-8', () => {
  const r = applyWidgetLists({ WidgetList: [w(10, { text: ' Askeleet \u00e4 ', font: 2 })] }, memStore());
  assert.deepStrictEqual(r.dict.WidgetHeaders, SLOT_HDR(1, 0, 2, 'Askeleet \u00e4'));
});

test('face_layout: a custom header with accented / fallback-font characters sizes like the watch (only g j p q y , ; ( ) descend, as wl_text_has_descender)', () => {
  const fl = require('../src/pkjs/face_layout');
  const m = fl.flMetrics(0);
  const rise = fl.flHeaderRise(0, 'Järvi Öå €');
  assert.strictEqual(rise, 3, 'the accents (fallback Gothic 14 bold: top ink row 2) rise 3 rows above the capitals');
  assert.strictEqual(fl.flHeaderHeight(0, 'Järvi Öå €'), m.base - m.capTop + rise, 'no descender: to the baseline, from the accents\' top');
  assert.strictEqual(fl.flHeaderHeight(0, 'Järvi pää'), m.descBottom - m.capTop + rise, 'a latin p descends');
  assert.strictEqual(fl.flHeaderHeight(0, 'Çalı'), m.descBottom - m.capTop + rise, 'a c-cedilla descends like a g');
  assert.strictEqual(fl.flHeaderHeight(0, ''), 0);
});
