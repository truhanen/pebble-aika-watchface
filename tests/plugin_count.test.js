// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The Count reading: the number of instances of a multi-instance item (reserved property '#count', computed from
// envelope.instances.length, never requested from the plugin) -- parse, readings answer, dialog rows -- and the reading
// headers that follow a reading of the widget's instance (header_live.ts).
const { test } = require('node:test');
const assert = require('node:assert');
const { mount, SAMPLE_CATALOGUE, WEATHER } = require('./widget_list_harness');
const dlg = require('../src/pkjs/config_widget_dialog');
const P = require('../src/pkjs/plugins_parse');
const R = require('../src/pkjs/plugin_readings');
const hl = require('../src/pkjs/header_live');
const { applyWidgetLists } = require('../src/pkjs/config_apply');

const C = '#count';
const TEMP = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-hki', instanceIdx: 1, property: 'temperature', shape: 'n',
  iconProperty: 'condition', property2: 'high', fmt: { dp: 1 } };
const CNT = { plugin: WEATHER, category: 'weather', item: 'location', property: C, shape: 'n' };
const plug = (sel, header) => { const r = { id: 'p', sel: JSON.parse(JSON.stringify(sel)), ident: 'unit', font: 31 }; if (header) { r.header = header; } return r; };
const env = (n) => ({ instances: Array.from({ length: n }, (x, i) => ({ instanceId: 'i' + i,
  properties: { temperature: { numericValue: { value: 10 + i, unit: 'C' } }, high: { numericValue: { value: 20 + i, unit: 'C' } } } })) });
const mem = (init) => { const m = Object.assign({}, init); return { m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };

test('the reserved name is exported by both modules and cannot be a plugin property', () => {
  assert.strictEqual(P.COUNT_PROPERTY, C);
  assert.strictEqual(dlg.COUNT_PROPERTY, C);
  assert.ok(!/^[A-Za-z0-9_]/.test(C));
});

test('cleanSel / normalizeSelection: Count is a plain number without instance, second reading, icon or format; selKey unaffected', () => {
  const c = dlg.cleanSel(Object.assign({}, TEMP, { property: C, shape: 'i' }));
  assert.deepStrictEqual(c, { category: 'weather', item: 'location', property: C, shape: 'n', plugin: WEATHER });
  const n = P.normalizeSelection(Object.assign({}, TEMP, { property: C, shape: 'icon' }));
  assert.deepStrictEqual(n, { plugin: WEATHER, category: 'weather', item: 'location', property: C });
  assert.strictEqual(dlg.selKey(c), [WEATHER, 'weather', 'location', '', C, '', 'n', '', '', '', '', '', '', ''].join('|'));
  // another instance chosen before does not make another slot
  assert.strictEqual(dlg.selKey(dlg.cleanSel(Object.assign({}, CNT, { instanceId: 'a' }))), dlg.selKey(dlg.cleanSel(Object.assign({}, CNT, { instanceId: 'b' }))));
});

test('resultFor: Count is the instance count, "0" (not empty) for none, raw is the number, no unit', () => {
  const sel = P.normalizeSelection(CNT);
  assert.deepStrictEqual(P.resultFor(4, sel, env(3)), { slot: 4, value: '3', unit: '', raw: '3' });
  assert.deepStrictEqual(P.resultFor(4, sel, env(0)), { slot: 4, value: '0', unit: '', raw: '0' });
  assert.deepStrictEqual(P.resultFor(4, sel, { instances: [] }), { slot: 4, value: '0', unit: '', raw: '0' });
  assert.deepStrictEqual(P.resultFor(4, sel, null), { slot: 4, value: '0', unit: '', raw: '0' });
});

test('groupSelections: Count is never requested; a group that would ask for nothing asks for name; shares the group of its item', () => {
  const only = P.groupSelections([P.normalizeSelection(CNT)]);
  assert.deepStrictEqual(only[0].properties, ['name']);
  const both = P.groupSelections([P.normalizeSelection(CNT), P.normalizeSelection({ plugin: WEATHER, category: 'weather', item: 'location', property: 'temperature' })]);
  assert.strictEqual(both.length, 1);
  assert.deepStrictEqual(both[0].properties, ['temperature']);
  assert.deepStrictEqual(both[0].slots, [0, 1]);
});

test('plugin_readings: instanceCount, and the reading text of a header from the instance a selection reads', () => {
  assert.strictEqual(R.instanceCount(env(3)), 3);
  assert.strictEqual(R.instanceCount({ instances: [] }), 0);
  assert.strictEqual(R.instanceCount(null), 0);
  assert.strictEqual(R.instanceReadingText(env(3), undefined, undefined, C, 0), '3');
  assert.strictEqual(R.instanceReadingText(env(0), undefined, undefined, C, 0), '0');
  assert.strictEqual(R.instanceReadingText(env(3), 'i1', 1, 'high', 0), '21 C');
  assert.strictEqual(R.instanceReadingText(env(3), undefined, undefined, 'high', 0), '20 C');
  assert.strictEqual(R.instanceReadingText(env(3), 'i1', 1, 'nope', 0), '');
  assert.strictEqual(R.instanceReadingText(env(0), 'i1', 1, 'high', 0), '');
  const b = { instances: [{ instanceId: 'a', properties: { on: { boolean: { value: true } }, t: { shortText: { text: 'hi' } } } }] };
  assert.strictEqual(R.instanceReadingText(b, 'a', 0, 'on', 0), 'On');
  assert.strictEqual(R.instanceReadingText(b, 'a', 0, 't', 0), 'hi');
});

test('handleReadingsRequest reports the instance count (also for none)', () => {
  const replies = [];
  const deps = (n) => ({ subscribe: (r) => { r.onData(env(n)); return { unsubscribe() {} }; }, setTimer: () => 1, clearTimer: () => {}, now: () => 0 });
  R.handleReadingsRequest({ type: 'aikaReadings', plugin: 'p', category: 'c', item: 'i', properties: ['temperature'] }, deps(3), (r) => replies.push(r));
  R.handleReadingsRequest({ type: 'aikaReadings', plugin: 'p', category: 'c', item: 'i', properties: ['temperature'] }, deps(0), (r) => replies.push(r));
  assert.deepStrictEqual(replies.map((r) => r.count), [3, 0]);
  assert.deepStrictEqual(replies[1].readings, {});
});

test('dialog: Count is the last Reading of a multi-instance item, "Count: N" from the live answer; no Which / Second / Icon / Decimals rows', async () => {
  assert.deepStrictEqual(dlg.readingProps(SAMPLE_CATALOGUE.c[0].p[0].i[0]).pop(), { property: C, shape: 'n', shapes: ['n'], count: true });
  const single = SAMPLE_CATALOGUE.c[1].p[0].i[0];
  assert.ok(!dlg.readingProps(single).some((p) => p.count), 'a single-instance item has no Count');
  assert.strictEqual(dlg.readingLabel({ property: C, shape: 'n' }, { [C]: '3' }), 'Instance count: 3');
  assert.strictEqual(dlg.readingLabel({ property: C, shape: 'n' }, null), 'Instance count');
  const m = mount([plug(TEMP)], { catalogue: SAMPLE_CATALOGUE });
  m.dom.window.Pebble = { sendMessage: () => Promise.resolve({ ok: true, count: 0, readings: {} }) };
  const d = m.open(0);
  await new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(d.chips('reading').pop(), 'Instance count: 0', '0, not empty');
  d.tap('reading', 'Instance count: 0');
  assert.deepStrictEqual(d.rowKeys(), ['reading', 'shape', 'font', 'ident','rvunit', 'header', 'aop', 'refresh']);
  d.done().click();
  const v = m.value()[0].sel;
  assert.strictEqual(v.property, C);
  assert.strictEqual(v.shape, 'n');
  ['instanceId', 'instanceIdx', 'property2', 'iconProperty', 'fmt'].forEach((k) => assert.strictEqual(v[k], undefined, k));
  assert.strictEqual(dlg.selLabel(v, SAMPLE_CATALOGUE), 'WEATHER Instance count');
  const d2 = m.open(0);
  d2.tap('reading', 'Temperature');
  assert.ok(d2.rowKeys().indexOf('which') !== -1, 'Which is back');
  d2.done().click();
  assert.strictEqual(m.value()[0].sel.instanceId, undefined);
  assert.strictEqual(m.value()[0].sel.instanceIdx, 0, 'the first instance again, By Position');
});

test('Count is alarmable like a number (kind n) and a native Count header text is its name', () => {
  assert.strictEqual(dlg.alarmKind(plug(CNT)), 'n');
  const a = { op: 'gt', value: 0, border: true };
  const r = applyWidgetLists({ WidgetList: [Object.assign(plug(CNT), { alarm: a })] }, mem());
  assert.ok(r.dict.WidgetAlarms && r.dict.WidgetAlarms.length > 0);
  const pieces = require('../src/pkjs/header_text').pluginHeaderPieces(Object.assign({}, CNT, { label: 'WEATHER Instance count' }), ['reading']);
  assert.deepStrictEqual(pieces.post, ['Instance count']);
});

/***** reading headers *****/

const WROW = (header, sel) => plug(sel || Object.assign({}, TEMP, { instanceId: 'i1', iconProperty: undefined, property2: undefined, fmt: undefined, label: 'WEATHER Temperature · B' }), header);
const hdrBytes = (l, s, f, text) => { const b = Array.from(Buffer.from(text, 'utf8')); return [l, s, f, b.length].concat(b); };

test('config save: a reading header has no text yet (nothing sent) but a spec that follows the reading of the widget\'s slot', () => {
  const st = mem();
  const r = applyWidgetLists({ WidgetList: [WROW({ reading: 'high', font: 1 })] }, st);
  assert.strictEqual(r.dict.WidgetHeaders, undefined);
  const specs = hl.parseHeaderSpecs(st.m.header_specs);
  assert.strictEqual(specs.length, 1);
  assert.deepStrictEqual([specs[0].l, specs[0].s, specs[0].f, specs[0].t], [1, 0, 1, '']);
  assert.strictEqual(specs[0].r.slot, 0);
  assert.strictEqual(specs[0].r.prop, 'high');
  assert.ok(specs[0].r.k.indexOf('|high') !== -1);
  assert.deepStrictEqual(hl.readingWants(specs), [{ slot: 0, prop: 'high' }]);
  assert.deepStrictEqual(hl.dynamicSlots(specs), [], 'no instance name needed');
});

test('config save: the initial text is the last known value of that reading of that selection', () => {
  const st = mem();
  applyWidgetLists({ WidgetList: [WROW({ reading: 'high', font: 1 })] }, st);
  const k = hl.parseHeaderSpecs(st.m.header_specs)[0].r.k;
  st.setItem('header_reading_last', JSON.stringify({ [k]: '25 C', stale: 'x' }));
  const r = applyWidgetLists({ WidgetList: [WROW({ reading: 'high', font: 1 })] }, st);
  assert.deepStrictEqual(r.dict.WidgetHeaders, hdrBytes(1, 0, 1, '25 C'));
  assert.deepStrictEqual(JSON.parse(st.m.header_reading_last), { [k]: '25 C' }, 'unused keys are pruned');
  assert.strictEqual(hl.parseHeaderSpecs(st.m.header_specs)[0].t, '25 C');
});

test('liveHeaderUpdate: a reading header is sent when its text appears or changes, once; kept without a value; cut to 16 bytes', () => {
  const st = mem();
  applyWidgetLists({ WidgetList: [WROW({ reading: 'high', font: 1 })] }, st);
  assert.strictEqual(hl.liveHeaderUpdate(st, {}, {}), null, 'no value yet: nothing to send');
  assert.strictEqual(hl.liveHeaderUpdate(st, {}, { '0|high': '' }), null);
  const u = hl.liveHeaderUpdate(st, {}, { '0|high': '21 C' });
  assert.deepStrictEqual(u.bytes, hdrBytes(1, 0, 1, '21 C'));
  st.setItem('header_last_sent', u.hex);
  assert.strictEqual(hl.liveHeaderUpdate(st, {}, { '0|high': '21 C' }), null, 'unchanged');
  assert.strictEqual(hl.liveHeaderUpdate(st, {}, {}), null, 'missing value keeps the text');
  assert.strictEqual(hl.liveHeaderUpdate(st, {}, { '0|other': '9' }), null);
  const u2 = hl.liveHeaderUpdate(st, {}, { '0|high': '22 C' });
  assert.deepStrictEqual(u2.bytes, hdrBytes(1, 0, 1, '22 C'));
  const long = hl.liveHeaderUpdate(st, {}, { '0|high': 'abcdefghijklmnopqrstuvwxyz' });
  assert.strictEqual(Buffer.from(long.bytes.slice(4)).toString('utf8'), 'abcdefghijklmnop');
  assert.ok(Object.keys(JSON.parse(st.m.header_reading_last)).length === 1, 'the last text is kept per selection + property');
});

test('liveHeaderUpdate: Count "0" is a value; Which and a reading header update together', () => {
  const st = mem();
  const sel = Object.assign({}, CNT, { label: 'WEATHER Instance count' });
  const rows = [plug(sel, { reading: C, font: 0 }), WROW({ parts: ['which'], font: 2 })];
  applyWidgetLists({ WidgetList: rows }, st);
  const specs = hl.parseHeaderSpecs(st.m.header_specs);
  assert.strictEqual(specs.length, 2);
  const slotOfCount = specs.find((p) => p.r).r.slot;
  const u = hl.liveHeaderUpdate(st, { [specs.find((p) => p.d).d.slot]: 'Oulu' }, { [slotOfCount + '|' + C]: '0' });
  const text = (bytes) => { const out = []; for (let i = 0; i < bytes.length; i += 4 + bytes[i + 3]) { out.push(Buffer.from(bytes.slice(i + 4, i + 4 + bytes[i + 3])).toString('utf8')); } return out; };
  assert.deepStrictEqual(text(u.bytes).sort(), ['0', 'Oulu'].sort());
});

test('withReadingProperties: the group of the slot also requests the property (not Count); others untouched', () => {
  const sels = [P.normalizeSelection({ plugin: WEATHER, category: 'weather', item: 'location', property: 'temperature' }),
    P.normalizeSelection({ plugin: WEATHER, category: 'weather', item: 'forecast', property: 'x' })];
  const g = hl.withReadingProperties(P.groupSelections(sels), [{ slot: 0, prop: 'high' }, { slot: 0, prop: C }, { slot: 0, prop: 'high' }]);
  assert.deepStrictEqual(g[0].properties, ['temperature', 'high']);
  assert.deepStrictEqual(g[1].properties, ['x']);
});

test('updatePlugins: asks for the reading, sends the header on change, a Count header on a group without other properties asks for name', async () => {
  const st = mem();
  applyWidgetLists({ WidgetList: [WROW({ reading: 'high', font: 1 }),
    plug(Object.assign({}, CNT, { item: 'crypto', plugin: 'fin' }), { reading: C, font: 0 })] }, st);
  st.setItem('disable_plugins', 'no');
  const sent = [], subs = [];
  let n = 2;
  global.window = { localStorage: st };
  global.Pebble = {
    subscribeToSource: (o) => { subs.push(o); setTimeout(() => o.onData(env(n)), 0); return { unsubscribe() {} }; },
    sendAppMessage: (m, ok) => { sent.push(m); ok(); },
  };
  delete require.cache[require.resolve('../src/pkjs/plugins')];
  const update = require('../src/pkjs/plugins').updatePlugins;
  const run = () => new Promise((res) => { update(true); setTimeout(res, 30); });
  await run();
  const loc = subs.find((s) => s.item === 'location'), cry = subs.find((s) => s.item === 'crypto');
  assert.deepStrictEqual(loc.properties, ['temperature', 'high']);
  assert.deepStrictEqual(cry.properties, ['name']);
  const hdr = () => sent.filter((m) => m.WidgetHeaders).map((m) => m.WidgetHeaders);
  assert.strictEqual(hdr().length, 1);
  assert.deepStrictEqual(Object.keys(sent.find((m) => m.WidgetHeaders)), ['WidgetHeaders']);
  const first = Buffer.from(hdr()[0]).toString('utf8');
  assert.ok(first.indexOf('21 C') !== -1, 'high of instance i1: ' + JSON.stringify(first));
  await run();
  assert.strictEqual(hdr().length, 1, 'unchanged');
  n = 0;   // the instances went away: Count 0 (a header of the other group is not changed by it)
  await run();
  assert.strictEqual(hdr().length, 2);
  assert.ok(Buffer.from(hdr()[1]).toString('utf8').indexOf('0') !== -1);
});

test('a reading header follows the chosen shape: the spec keeps it, the group asks for the property, the text uses that shape', () => {
  const st = mem();
  applyWidgetLists({ WidgetList: [WROW({ reading: 'high', shape: 'x', font: 1 })] }, st);
  const specs = hl.parseHeaderSpecs(st.m.header_specs);
  assert.strictEqual(specs[0].r.shape, 'x');
  assert.ok(specs[0].r.k.endsWith('|high|x'));
  assert.deepStrictEqual(hl.readingWants(specs), [{ slot: 0, prop: 'high', shape: 'x' }]);
  assert.strictEqual(hl.readingId(0, 'high', 'x'), '0|high|x');
  const u = hl.liveHeaderUpdate(st, {}, { '0|high|x': 'warm' });
  assert.deepStrictEqual(u.bytes, hdrBytes(1, 0, 1, 'warm'));
  st.setItem('header_last_sent', u.hex);
  assert.strictEqual(hl.liveHeaderUpdate(st, {}, { '0|high': 'other' }), null, 'another shape key is another header');
  const e = { instances: [{ instanceId: 'a', properties: { v: { numericValue: { value: 5, unit: 'C' }, shortText: { text: 'five' }, timestamp: { value: 0 } } } }] };
  assert.strictEqual(R.instanceReadingText(e, 'a', 0, 'v', 0, 'n'), '5 C');
  assert.strictEqual(R.instanceReadingText(e, 'a', 0, 'v', 0, 'x'), 'five');
  assert.strictEqual(R.instanceReadingText(e, 'a', 0, 'v', 0, 'b'), '', 'the property has no such shape');
});
