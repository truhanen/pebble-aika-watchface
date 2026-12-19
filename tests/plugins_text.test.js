// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The selectable value shape of a plugin property: short text (x), long text (l), numeric (n), boolean,
// timestamp. Catalogue letters, the dialog's Shape row, the stored form and the phone's text value.
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/pkjs/plugins_parse');
const { buildCatalogue } = require('../src/pkjs/plugins_catalog');
const dlg = require('../src/pkjs/config_widget_dialog');
const { allocatePluginSlots, toStoredSelection } = require('../src/pkjs/plugin_slots_alloc');
const { faceSelKey } = require('../src/pkjs/face_values');
const { bakeLastValues } = require('../src/pkjs/plugin_last_values');

const envOf = (props) => ({ instances: [{ instanceId: '1', properties: props }] });
const CAT = { v: 2, c: [{ c: 'weather', p: [{ u: 'P', n: 'W', i: [{ i: 'loc', s: [
  ['temp', 'nxl'], ['desc', 'xl'], ['note', 'l'], ['when', 'tx'], ['ico', 'i'], ['flag', 'bx'], ['plain', 'n']] }] }] }] };
const prow = (sel, ident) => ({ id: 'p', sel: Object.assign({ plugin: 'P', category: 'weather', item: 'loc' }, sel), ident: ident || 'unit', font: 31 });

test('catalogue: shortText -> x, longText -> l (after n b i t s); series.* text stays skipped', () => {
  const cat = buildCatalogue([{ uuid: 'P', name: 'W', sources: [{ category: 'weather', items: ['loc'], properties: {
    a: ['longText', 'shortText', 'numericValue'], b: ['longText'], c: ['series.longText'] } }] }]);
  assert.deepStrictEqual(cat.c[0].p[0].i[0].s, [['a', 'nxl'], ['b', 'l']]);
  assert.strictEqual(cat.v, 2);
});

test('itemProps: one reading per property for its value shapes (default n, else t, b, x, l); icon and series separate', () => {
  const props = dlg.itemProps(CAT.c[0].p[0].i[0]);
  assert.deepStrictEqual(props.map((p) => p.property + '|' + p.shape), ['temp|n', 'desc|x', 'note|l', 'when|t', 'ico|i', 'flag|b', 'plain|n']);
  assert.deepStrictEqual(props[0].shapes, ['n', 'x', 'l']);
  assert.deepStrictEqual(props[3].shapes, ['t', 'x']);
  assert.deepStrictEqual(props[5].shapes, ['b', 'x']);
  const s = dlg.itemProps({ s: [['v', 'nis']] });
  assert.deepStrictEqual(s.map((p) => p.property + '|' + p.shape), ['v|n', 'v|i', 'v|s']);
});

test('dialog: the Reading dropdown lists a property once; a Shape row appears for 2+ value shapes only', () => {
  const rows = (sel) => dlg.pluginDetailRows(prow(sel), CAT);
  const r = rows({ property: 'temp', shape: 'n' });
  assert.deepStrictEqual(r.map((x) => x.key), ['reading', 'shape', 'icon', 'refresh', 'dp', 'trim']);
  assert.deepStrictEqual(r[0].options.map((o) => o.label), ['Temp', 'Desc', 'Note', 'When', 'Ico: Icon', 'Flag', 'Plain']);
  assert.deepStrictEqual(r[1].chips.map((c) => c.label), ['Numeric', 'Short text', 'Long text']);
  assert.deepStrictEqual(r[1].chips.filter((c) => c.on).map((c) => c.value), ['n']);
  assert.deepStrictEqual(rows({ property: 'when', shape: 't' })[1].chips.map((c) => c.label), ['Short text', 'Time']);
  assert.deepStrictEqual(rows({ property: 'flag', shape: 'b' })[1].chips.map((c) => c.label), ['Short text', 'On/Off']);
  assert.ok(rows({ property: 'note', shape: 'l' }).map((x) => x.key).indexOf('shape') === -1, 'one value shape: no row');
  assert.ok(rows({ property: 'plain', shape: 'n' }).map((x) => x.key).indexOf('shape') === -1);
  assert.ok(rows({ property: 'ico', shape: 'i' }).map((x) => x.key).indexOf('shape') === -1);
  // the reading option stays "on" whatever the value shape
  assert.deepStrictEqual(rows({ property: 'temp', shape: 'l' })[0].options.filter((o) => o.on).map((o) => o.value), ['temp|n']);
});

test('dialog: a text reading has no Decimals / Drop leading digits / alarm; Shown as is V or V / VI / I', () => {
  const x = prow({ property: 'temp', shape: 'x' });
  assert.deepStrictEqual(dlg.pluginDetailRows(x, CAT).map((r) => r.key), ['reading', 'shape', 'icon', 'refresh']);
  assert.strictEqual(dlg.alarmKind(x), '');
  assert.strictEqual(dlg.identRow(x), null, 'only Nothing: no row');
  assert.deepStrictEqual(dlg.identRow(prow({ property: 'temp', shape: 'l', iconProperty: 'ico' })).chips.map((c) => c.value), ['icon', 'none']);
  assert.deepStrictEqual(dlg.identModesOf(prow({ property: 'temp', shape: 'l', iconProperty: 'ico' })), ['icon', 'none', 'iconly']);
  assert.strictEqual(dlg.resolveIdentOf(x, 'unit'), 'none');
});

test('applyDetail shape: switching keeps the property and drops what no longer applies (fmt, alarm); the second reading stays; ident follows', () => {
  const num = prow({ property: 'temp', shape: 'n', property2: 'plain', fmt: { dp: 1 }, iconProperty: 'ico' });
  num.alarm = { op: 'gt', value: 5, vibe: true };
  const x = dlg.applyDetail(num, 'shape', 'x', CAT);
  assert.strictEqual(x.sel.shape, 'x');
  assert.strictEqual(x.sel.property, 'temp');
  assert.strictEqual(x.sel.fmt, undefined);
  assert.strictEqual(x.sel.property2, 'plain');
  assert.strictEqual(x.sel.iconProperty, 'ico', 'an icon property stays');
  assert.strictEqual(x.alarm, undefined);
  assert.strictEqual(x.ident, 'icon', 'unit is not offered for a text; it has an icon property: Value + icon');
  assert.strictEqual(dlg.applyDetail(dlg.applyDetail(x, 'icon', '', CAT), 'shape', 'l', CAT).ident, 'none');
  assert.strictEqual(x.sel.label, 'WEATHER Temp/Plain text');
  const l = dlg.applyDetail(x, 'shape', 'l', CAT);
  assert.strictEqual(l.sel.label, 'WEATHER Temp/Plain long text');
  const back = dlg.applyDetail(l, 'shape', 'n', CAT);
  assert.strictEqual(back.sel.shape, 'n');
  assert.strictEqual(back.sel.label, 'WEATHER Temp/Plain');
  // a shape that is not a value shape, or from an icon row, is ignored
  assert.strictEqual(dlg.applyDetail(num, 'shape', 'i', CAT).sel.shape, 'n');
  assert.strictEqual(dlg.applyDetail(prow({ property: 'ico', shape: 'i' }), 'shape', 'x', CAT).sel.shape, 'i');
});

test('applyDetail reading: picking a property takes its default shape (n, else t, b, x, l); series / icon entries as before', () => {
  const x = prow({ property: 'temp', shape: 'x' });
  assert.strictEqual(dlg.applyDetail(x, 'reading', 'temp|n', CAT).sel.shape, 'n');
  assert.strictEqual(dlg.applyDetail(x, 'reading', 'when|t', CAT).sel.shape, 't');
  assert.strictEqual(dlg.applyDetail(x, 'reading', 'flag|b', CAT).sel.shape, 'b');
  assert.strictEqual(dlg.applyDetail(x, 'reading', 'desc|x', CAT).sel.shape, 'x');
  assert.strictEqual(dlg.applyDetail(x, 'reading', 'ico|i', CAT).sel.shape, 'i');
});

test('rowForEntry starts on a numeric reading when there is one, else the first plain one', () => {
  const entry = dlg.buildEntries([], CAT, true).filter((e) => e.kind === 'plugin')[0];
  const r = dlg.rowForEntry(entry, { font: 31 }, CAT);
  assert.deepStrictEqual([r.sel.property, r.sel.shape], ['temp', 'n']);
  const textOnly = { v: 2, c: [{ c: 'misc', p: [{ u: 'Q', n: 'Q', i: [{ i: 'it', s: [['ico', 'i'], ['msg', 'lx']] }] }] }] };
  const e2 = dlg.buildEntries([], textOnly, true).filter((e) => e.kind === 'plugin')[0];
  assert.ok(e2, 'an item with a text property only is listed');
  const r2 = dlg.rowForEntry(e2, { font: 31 }, textOnly);
  assert.deepStrictEqual([r2.sel.property, r2.sel.shape], ['ico', 'i'], 'first plain reading');
});

test('cleanSel / selKey / stored form: x and l are shapes of their own (own slots), without fmt; the second reading stays', () => {
  const base = { plugin: 'P', category: 'weather', item: 'loc', property: 'temp', fmt: { dp: 2 }, property2: 'plain' };
  const sx = dlg.cleanSel(Object.assign({ shape: 'x' }, base));
  assert.deepStrictEqual(sx, { plugin: 'P', category: 'weather', item: 'loc', property: 'temp', shape: 'x', property2: 'plain' });
  assert.strictEqual(dlg.cleanSel(Object.assign({ shape: 'l', iconProperty: 'ico' }, base)).iconProperty, 'ico');
  const keys = ['n', 'x', 'l', 'b', 't'].map((s) => dlg.selKey(dlg.cleanSel(Object.assign({}, base, { shape: s }))));
  assert.strictEqual(new Set(keys).size, 5);
  assert.deepStrictEqual(toStoredSelection(sx), { category: 'weather', item: 'loc', property: 'temp', property2: 'plain', plugin: 'P', shape: 'x' });
  assert.strictEqual(toStoredSelection(dlg.cleanSel(Object.assign({ shape: 'l' }, base))).shape, 'l');
  // the phone side reads them back
  assert.strictEqual(P.normalizeSelection({ category: 'c', item: 'i', property: 'p', shape: 'x', fmt: { dp: 1 } }).shape, 'x');
  assert.strictEqual(P.normalizeSelection({ category: 'c', item: 'i', property: 'p', shape: 'l' }).fmt, undefined);
  assert.strictEqual(P.normalizeSelection({ category: 'c', item: 'i', property: 'p', shape: 'x', iconProperty: 'q' }).iconProperty, 'q');
  // two rows of one property in different shapes take two slots
  const clean = { plugin: 'P', category: 'weather', item: 'loc', property: 'temp' };
  const rows = [{ id: 'p', sel: Object.assign({ shape: 'x' }, clean), ident: 'none', font: 31 }, { id: 'p', sel: Object.assign({ shape: 'l' }, clean), ident: 'none', font: 31 }];
  const a = allocatePluginSlots([rows, [], []], []);
  assert.deepStrictEqual(a.selections.map((s) => s.shape), ['x', 'l']);
  // the face preview's key is the dialog's
  const fk = faceSelKey(rows[0], { defaultFont: 7 });
  assert.strictEqual(fk, dlg.selKey(dlg.placedSel(rows[0], 7)));
});

test('textValue: control characters become spaces, ends trimmed, cut to 11 bytes at a character boundary', () => {
  assert.strictEqual(P.textValue('Cloudy'), 'Cloudy');
  assert.strictEqual(P.textValue('  Light\nrain\t'), 'Light rain');
  assert.strictEqual(P.textValue('a\x00\x1f\x7fb'), 'a b');
  assert.strictEqual(P.textValue('Partly cloudy skies'), 'Partly clou');
  assert.strictEqual(P.textValue('Heavy rain today'), 'Heavy rain');   // the cut leaves no trailing space
  assert.strictEqual(P.textValue('Sää on pilvinen'), 'Sää on pi');   // ä is 2 bytes: 11 bytes in all
  assert.ok(Buffer.byteLength(P.textValue('äääääääääää')) <= 11);
  assert.strictEqual(P.textValue('äääääääääää'), 'äääää');
  assert.strictEqual(P.textValue('日本語日本語'), '日本語');             // 3 bytes each: three fit
  assert.strictEqual(P.textValue(''), '--');
  assert.strictEqual(P.textValue(' \n '), '--');
  assert.strictEqual(P.textValue(42), '--');
  assert.strictEqual(P.textValue(undefined), '--');
});

test('textValue: a text that looks like the icon mark or a timestamp gets a trailing space (stays text on the watch)', () => {
  assert.strictEqual(P.textValue('@'), '@ ');
  assert.strictEqual(P.textValue('T00a0hohxp'), 'T00a0hohxp ');
  assert.strictEqual(P.textValue('T43r000000'), 'T43r000000 ');
  assert.strictEqual(P.textValue('T50a0hohxp'), 'T50a0hohxp', 'week 5 is no timestamp');
  assert.strictEqual(P.textValue('T01a0hohxp'), 'T01a0hohxp', 'far 1 is no timestamp');
  assert.strictEqual(P.textValue('T00a0hoHxp'), 'T00a0hoHxp', 'uppercase digit');
  assert.strictEqual(P.textValue('U00a0hohxp'), 'U00a0hohxp');
  assert.strictEqual(P.textValue('T1781787680'), 'T1781787680', 'the old form is plain text');
  assert.strictEqual(P.textValue('T5'), 'T5', 'not a timestamp any more');
  assert.strictEqual(P.textValue('T5x'), 'T5x');
  assert.ok(Buffer.byteLength(P.textValue('T12345678901')) <= 11);
  assert.ok(Buffer.byteLength(P.textValue('T00a0hohxp')) <= 11);
});

test('resultFor: shortText / longText selections read the text, no unit, no raw; missing -> "--"; an iconProperty rides along', () => {
  const x = P.normalizeSelection({ plugin: 'P', category: 'c', item: 'i', property: 'desc', shape: 'x' });
  const l = P.normalizeSelection({ plugin: 'P', category: 'c', item: 'i', property: 'desc', shape: 'l' });
  const env = envOf({ desc: { shortText: { text: 'Rain' }, longText: { text: 'Rain showers\nlater in the evening' } } });
  assert.deepStrictEqual(P.resultFor(0, x, env), { slot: 0, value: 'Rain', unit: '' });
  assert.deepStrictEqual(P.resultFor(1, l, env), { slot: 1, value: 'Rain shower', unit: '' });
  assert.deepStrictEqual(P.resultFor(2, x, envOf({ desc: { longText: { text: 'only long' } } })), P.noData(2));   // the chosen shape is absent
  assert.deepStrictEqual(P.resultFor(2, x, envOf({ desc: { shortText: { text: '' } } })), P.noData(2));
  assert.deepStrictEqual(P.resultFor(2, x, envOf({})), P.emptyResult(2));
  const withIcon = P.normalizeSelection({ plugin: 'P', category: 'c', item: 'i', property: 'desc', shape: 'x', iconProperty: 'ico' });
  const px = Array.from({ length: 23 * 12 }, (_, i) => i % 3);
  const b64 = (a) => Buffer.from(a).toString('base64');
  const r = P.resultFor(0, withIcon, envOf({ desc: { shortText: { text: 'Rain' } },
    ico: { icon: { pixels: b64(px), palette: b64([0xc0, 0xff, 0x00]), width: 23, height: 23 } } }));
  assert.strictEqual(r.value, 'Rain');
  assert.ok(r.icon);
});

test('PluginData carries the text as a normal record; the preview bakes it back under the dialog key', () => {
  const x = P.normalizeSelection({ plugin: 'P', category: 'c', item: 'i', property: 'desc', shape: 'x' });
  const res = P.resultFor(0, x, envOf({ desc: { shortText: { text: 'Rain' } } }));
  const packed = P.packPluginData([res]);
  assert.deepStrictEqual(packed.split('\x1f').slice(0, 5), ['0', 'Rain', '', '0', '']);
  const lv = bakeLastValues(packed, JSON.stringify([x]));
  const key = dlg.selKey(dlg.cleanSel({ plugin: 'P', category: 'c', item: 'i', property: 'desc', shape: 'x' }));
  assert.deepStrictEqual(lv[key], { value: 'Rain', unit: '' });
});

test('dialog (DOM): the Shape chips switch a property between numeric and text; the row stores the shape and its label', () => {
  const { mount } = require('./widget_list_harness');
  const m = mount([{ id: 0, ident: 'icon', font: 31 }], { catalogue: CAT });
  const d = m.open(0);
  d.pick('WEATHER W: loc');
  assert.deepStrictEqual(d.on('reading'), ['Temp']);
  assert.deepStrictEqual(d.chips('shape'), ['Numeric', 'Short text', 'Long text', 'Bar']);
  assert.deepStrictEqual(d.on('shape'), ['Numeric']);
  d.tap('shape', 'Long text');
  assert.deepStrictEqual(d.on('shape'), ['Long text']);
  assert.deepStrictEqual(d.on('reading'), ['Temp'], 'the property stays');
  assert.ok(d.rowKeys().indexOf('dp') === -1, 'no Decimals for text');
  d.done().click();
  const r = m.value()[0];
  assert.strictEqual(r.sel.shape, 'l');
  assert.strictEqual(r.sel.label, 'WEATHER Temp long text');
});
