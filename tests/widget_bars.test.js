// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Bar widgets: the dialog's Show as Bar (Range, Orientation, Style, Length, Thickness), the draft kept while toggling, the 16-bar cap, the list
// summary mark, the payload and the face preview. Driven through the widgetList component in jsdom.
const { test } = require('node:test');
const assert = require('node:assert');
const { mount, SAMPLE_CATALOGUE, WEATHER } = require('./widget_list_harness');
const dlg = require('../src/pkjs/config_widget_dialog');
const fr = require('../src/pkjs/face_render');
const { widgetGfxToPayload } = require('../src/pkjs/widget_list_payload');

const w = (id, extra) => Object.assign({ id, ident: 'icon', font: 31 }, extra || {});
const TEMP = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' };
const plug = (sel, extra) => Object.assign({ id: 'p', sel, ident: 'unit', font: 31 }, extra || {});
const open = (value, opts) => { const m = mount(value, Object.assign({ catalogue: SAMPLE_CATALOGUE }, opts || {})); return { m, d: m.open(0) }; };
const type = (d, key, field, text) => {
  const el = d.overlay.querySelector('.wd-drow[data-row="' + key + '"] .wd-gfx-val[data-field="' + field + '"]');
  el.value = text;
  el.dispatchEvent(new (d.overlay.ownerDocument.defaultView.Event)('input', { bubbles: true }));
};
const field = (d, f) => d.overlay.querySelector('.wd-drow[data-row="grange"] .wd-gfx-val[data-field="' + f + '"]');

test('Show as: Number / Icon only / Bar on a native with an icon; Bar adds Range (What) and Orientation, Style, Length, Thickness (Look); a bar has no font row', () => {
  const { m, d } = open([w(10)]);
  assert.deepStrictEqual(d.chips('shape'), ['Number', 'Icon only', 'Bar']);
  assert.deepStrictEqual(d.rowKeys(), ['nreading', 'shape', 'font', 'ident', 'header', 'aop']);
  d.tap('shape', 'Bar');
  assert.deepStrictEqual(d.on('shape'), ['Bar']);
  assert.deepStrictEqual(d.rowKeys(), ['nreading', 'shape', 'grange', 'gorient', 'gstyle', 'glen', 'gthick', 'ident', 'header', 'aop']);
  assert.deepStrictEqual(d.chips('gorient'), ['Vertical', 'Horizontal']);
  assert.deepStrictEqual(d.chips('gstyle'), ['Plain', 'Battery']);
  assert.deepStrictEqual(d.on('gorient'), ['Horizontal'], 'a new bar is a thin horizontal one');
  assert.deepStrictEqual(d.on('gstyle'), ['Plain']);
  // Length and Thickness: a slider and a field each, just the numbers (no unit)
  assert.strictEqual(d.numInput('glen').value, '66', 'the centre column: as long as 3 digits of Bitham large');
  assert.strictEqual(d.numInput('gthick').value, '5');
  assert.strictEqual(d.slider('glen').value, '66');
  assert.deepStrictEqual([d.slider('glen').min, d.slider('glen').max, d.slider('gthick').min, d.slider('gthick').max], ['4', '186', '2', '60']);
  assert.ok(!/px/.test(d.overlay.querySelector('.wd-drow[data-row="glen"]').textContent + d.overlay.querySelector('.wd-drow[data-row="gthick"]').textContent), 'no unit text');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', horiz: true }, 'the defaults are stored as no number');
  // an edge column: shorter default and room
  const e = mount([w(10)], { catalogue: SAMPLE_CATALOGUE, config: { pos: 'left' } });
  const ed = e.open(0);
  ed.tap('shape', 'Bar');
  assert.strictEqual(ed.numInput('glen').value, '33');
  assert.strictEqual(ed.slider('glen').max, '93');
});

test('Bar: no Unit under Beside value (Nothing stands for it), no Decimals / Drop leading digits on a plugin number', () => {
  const { d } = open([plug(TEMP)]);
  assert.ok(d.rowKeys().indexOf('dp') !== -1);
  assert.deepStrictEqual(d.chips('ident'), ['Unit', 'Custom text', 'Nothing']);
  d.tap('shape', 'Bar');
  assert.strictEqual(d.rowKeys().indexOf('dp'), -1);
  assert.strictEqual(d.allRowKeys().indexOf('trim'), -1);
  assert.strictEqual(d.rowKeys().indexOf('ident'), -1, 'Icon / Nothing would be one choice only: the row goes');
  const n = open([w(2)]);
  n.d.tap('shape', 'Bar');
  assert.deepStrictEqual(n.d.chips('ident'), ['Icon', 'Nothing']);
  n.d.tap('ident', 'Nothing');
  n.d.done().click();
  assert.deepStrictEqual(n.m.value()[0].gfx, { kind: 'bar', horiz: true });
});

test('Range: the placeholders are the unit defaults with the unit, a typed number (negative too) is stored, blank goes back to the default', () => {
  const { m, d } = open([w(12)]);
  d.tap('shape', 'Bar');
  assert.strictEqual(field(d, 'min').getAttribute('placeholder'), '40 (default)');
  assert.strictEqual(field(d, 'max').getAttribute('placeholder'), '180 (default)');
  assert.ok(/bpm/.test(d.overlay.querySelector('.wd-drow[data-row="grange"]').textContent));
  type(d, 'grange', 'min', '-5,5');
  type(d, 'grange', 'max', '12');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', horiz: true, min: -5.5, max: 12 });
  const d2 = m.open(0);
  assert.strictEqual(field(d2, 'min').value, '-5.5');
  type(d2, 'grange', 'min', '');
  type(d2, 'grange', 'max', 'abc');   // not a number: unchanged
  d2.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', horiz: true, max: 12 });
});

test('Range placeholders per widget: battery 0 / 100, steps 0 / 10000, sleep 0 / 8, distance 0 / 10, plugin 0 / 100', () => {
  const ph = (e) => { const { d } = open([e]); d.tap('shape', 'Bar'); return [field(d, 'min').getAttribute('placeholder'), field(d, 'max').getAttribute('placeholder')]; };
  assert.deepStrictEqual(ph(w(2)), ['0 (default)', '100 (default)']);
  assert.deepStrictEqual(ph(w(10)), ['0 (default)', '10000 (default)']);
  assert.deepStrictEqual(ph(w(9)), ['0 (default)', '8 (default)']);
  assert.deepStrictEqual(ph(w(21)), ['0 (default)', '10 (default)']);
  assert.deepStrictEqual(ph(plug(TEMP)), ['0 (default)', '100 (default)']);
});

test('a reversed range (min > max) and an empty one (min == max) are kept as typed', () => {
  const { m, d } = open([w(2)]);
  d.tap('shape', 'Bar');
  type(d, 'grange', 'min', '90');
  type(d, 'grange', 'max', '10');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', horiz: true, min: 90, max: 10 });
  const d2 = m.open(0);
  type(d2, 'grange', 'max', '90');
  d2.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', horiz: true, min: 90, max: 90 });
});

test('Length and Thickness: sliders with fields, clamped to the column\'s room and to the length; the sizes are the bar\'s own, whatever the font', () => {
  const { m, d } = open([w(10, { font: 3 })]);
  const tn = (dd, k, t) => { dd.typeNum(k, t); dd.commitNum(k); };   // typing, then leaving the field (the clamped number shows)
  d.tap('shape', 'Bar');
  d.tap('gorient', 'Vertical');
  d.tap('gstyle', 'Battery');
  assert.deepStrictEqual([d.numInput('glen').value, d.numInput('gthick').value], ['25', '15'], 'vertical: the default icon-only battery');
  d.slide('glen', 40);
  assert.strictEqual(d.numInput('glen').value, '40');
  tn(d, 'gthick', '22');
  assert.strictEqual(d.slider('gthick').value, '22');
  tn(d, 'glen', '900');   // clamped to the room of the column
  assert.strictEqual(d.numInput('glen').value, '186');
  tn(d, 'gthick', '99');
  assert.strictEqual(d.numInput('gthick').value, '60', 'at most 60');
  tn(d, 'gthick', '1');
  assert.strictEqual(d.numInput('gthick').value, '2', 'at least 2');
  tn(d, 'gthick', 'abc');   // not a number: unchanged
  assert.strictEqual(d.numInput('gthick').value, '2');
  tn(d, 'glen', '3');
  assert.strictEqual(d.numInput('glen').value, '4', 'at least 4');
  tn(d, 'glen', '30');
  tn(d, 'gthick', '25');
  tn(d, 'glen', '12');   // a shorter bar pulls the thickness in: at most the length
  assert.strictEqual(d.numInput('gthick').value, '12');
  assert.strictEqual(d.slider('gthick').max, '12');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', battery: true, len: 12, t: 12 });
  assert.strictEqual(m.value()[0].font, 3, 'the font of the row is untouched (a bar has none)');
});

test('Rotating a bar sets the new orientation\'s default size (it does not swap the numbers); rotating back before Done restores the draft', () => {
  const { m, d } = open([w(10, { gfx: { kind: 'bar', horiz: true, len: 80, t: 9 } })]);
  assert.deepStrictEqual([d.numInput('glen').value, d.numInput('gthick').value], ['80', '9']);
  d.tap('gorient', 'Vertical');
  assert.deepStrictEqual([d.numInput('glen').value, d.numInput('gthick').value], ['25', '15'], 'the vertical default, the default icon-only battery');
  d.typeNum('glen', '30'); d.commitNum('glen');
  d.tap('gorient', 'Horizontal');
  assert.deepStrictEqual([d.numInput('glen').value, d.numInput('gthick').value], ['80', '9'], 'the horizontal draft is back');
  d.tap('gorient', 'Vertical');
  assert.deepStrictEqual([d.numInput('glen').value, d.numInput('gthick').value], ['30', '15'], 'and the vertical one');
  d.tap('gorient', 'Horizontal');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', horiz: true, len: 80, t: 9 });
  // after Done there is no draft: rotating gives the defaults
  const d2 = m.open(0);
  d2.tap('gorient', 'Vertical');
  d2.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar' });
  const d3 = m.open(0);
  d3.tap('gorient', 'Horizontal');
  assert.deepStrictEqual([d3.numInput('glen').value, d3.numInput('gthick').value], ['66', '5']);
  d3.cancel();
});

test('a bar row has no font row; neither has an icon-only row (it has its Height)', () => {
  const { d } = open([w(10)]);
  d.tap('shape', 'Bar');
  assert.strictEqual(d.rowKeys().indexOf('font'), -1);
  d.tap('shape', 'Icon only');
  assert.strictEqual(d.rowKeys().indexOf('font'), -1);
  assert.ok(d.rowKeys().indexOf('ih') !== -1);
  d.tap('shape', 'Number');
  assert.strictEqual(d.overlay.querySelector('.wd-drow[data-row="font"]').textContent.indexOf('Font') !== -1, true);
});

test('Number keeps the bar settings in the draft until Done: toggling back and forth loses nothing; Done on Number stores none', () => {
  const { m, d } = open([w(10)]);
  d.tap('shape', 'Bar');
  d.tap('gorient', 'Horizontal');
  type(d, 'grange', 'max', '8000');
  d.tap('shape', 'Number');
  assert.strictEqual(d.rowKeys().indexOf('grange'), -1);
  assert.deepStrictEqual(d.on('shape'), ['Number']);
  d.tap('shape', 'Bar');
  assert.deepStrictEqual(d.on('gorient'), ['Horizontal']);
  assert.strictEqual(field(d, 'max').value, '8000');
  d.tap('shape', 'Number');
  d.done().click();
  assert.strictEqual(m.value()[0].gfx, undefined);
});

test('Icon only drops the bar (and Bar the icon-only mode); Cancel keeps the stored bar', () => {
  const { m, d } = open([w(2, { gfx: { kind: 'bar', battery: true } })]);
  assert.deepStrictEqual(d.on('shape'), ['Bar']);
  d.tap('shape', 'Icon only');
  assert.deepStrictEqual(d.on('shape'), ['Icon only']);
  d.cancel();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', battery: true });
  const d2 = m.open(0);
  d2.tap('shape', 'Icon only');
  d2.tap('shape', 'Bar');
  assert.deepStrictEqual(d2.on('ident'), ['Icon']);
  d2.done().click();
  assert.strictEqual(m.value()[0].ident, 'icon');
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', battery: true });
});

test('a bar is not offered for Bluetooth, dates, a text reading, or a Side by side member; other groups offer it', () => {
  assert.ok(open([w(38)]).d.chips('shape').indexOf('Bar') === -1);
  assert.strictEqual(open([w(34)]).d.rowKeys().indexOf('shape'), -1);
  const text = open([plug(Object.assign({}, TEMP, { property: 'condition', shape: 'x' }))]);
  assert.ok(!text.d.chips('shape') || text.d.chips('shape').indexOf('Bar') === -1);
  const hs = mount([{ group: 'hstack', members: [w(2), w(10)] }], { catalogue: SAMPLE_CATALOGUE });
  const hd = hs.openMember(0, 1);
  assert.strictEqual(hd.rowKeys().indexOf('gorient'), -1);
  assert.ok((hd.rowKeys().indexOf('shape') === -1) || hd.chips('shape').indexOf('Bar') === -1, 'no Bar in Side by side');
  hd.cancel();
  const vs = mount([{ group: 'vstack', members: [w(2), w(10)] }], { catalogue: SAMPLE_CATALOGUE });
  assert.ok(vs.openMember(0, 1).chips('shape').indexOf('Bar') !== -1);
});

test('a stored bar survives font / ident edits, moves, removal + undo and the group conversions', () => {
  const g = { kind: 'bar', horiz: true, min: -3, max: 7, len: 60, t: 26 };
  const m = mount([w(2), w(10, { gfx: g }), w(12)], { catalogue: SAMPLE_CATALOGUE });
  const d = m.open(1);
  d.tap('ident', 'Nothing');
  d.done().click();
  assert.deepStrictEqual(m.value()[1].gfx, g);
  m.root.querySelectorAll('.wl-up')[1].click();
  assert.deepStrictEqual(m.value()[0].gfx, g);
  m.root.querySelectorAll('.wl-down')[0].click();
  assert.deepStrictEqual(m.value()[1].gfx, g);
  m.root.querySelectorAll('.wl-del')[1].click();
  assert.strictEqual(m.value().length, 2);
  m.doc.querySelector('.aika-snack-undo').click();
  assert.deepStrictEqual(m.value()[1].gfx, g);
  // a reading that is no number takes the bar away; a plain stored junk bar is cleaned
  const bad = mount([w(38, { gfx: g }), w(34, { gfx: g }), w(10, { gfx: { kind: 'bar', w: 9999, min: 'x' } })], { catalogue: SAMPLE_CATALOGUE });
  assert.deepStrictEqual(bad.value().map((e) => e.gfx), [undefined, undefined, { kind: 'bar' }]);
});

test('Group with… keeps the bar on member 1; member 2 is a copy with the same bar (no alarm, no header)', () => {
  const m = mount([w(2, { gfx: { kind: 'bar' } })], { catalogue: SAMPLE_CATALOGUE });
  const d = m.open(0);
  d.overlay.querySelector('.wd-drow[data-row="gwith"] .wd-chip').click();
  const v = m.value()[0];
  assert.ok(Array.isArray(v.members));
  assert.deepStrictEqual(v.members[0].gfx, { kind: 'bar' });
});

test('at most 16 bars on the page: the 17th is refused with a note, Number rows are unaffected', () => {
  const bars = [];
  for (let i = 0; i < 16; i++) { bars.push(w(2, { gfx: { kind: 'bar' } })); }
  const other = { $element: [{}], get: () => bars };
  const { m, d } = open([w(10)], { items: [other] });
  d.tap('shape', 'Bar');
  assert.deepStrictEqual(d.on('shape'), ['Number']);
  assert.ok(/At most 16 bars/.test(d.note()), d.note());
  assert.strictEqual(d.rowKeys().indexOf('grange'), -1);
  d.cancel();
  const fifteen = { $element: [{}], get: () => bars.slice(1) };
  const a = open([w(10)], { items: [fifteen] });
  a.d.tap('shape', 'Bar');
  assert.deepStrictEqual(a.d.on('shape'), ['Bar']);
  // a bar in a Side by side group is not counted
  assert.strictEqual(dlg.countBars([{ group: 'hstack', members: [w(2, { gfx: { kind: 'bar' } })] }, w(2, { gfx: { kind: 'bar' } })]), 1);
  // editing a row that has its bar does not count that bar against it
  const own = open(bars.slice(0, 15).concat([w(10, { gfx: { kind: 'bar' } })]).slice(0, 16));
  assert.ok(own.d.on('shape').indexOf('Bar') !== -1);
  assert.ok(m);
});

test('the list summary marks a bar with ▮ (▮I beside an icon), the face and the list keep a plain row as before', () => {
  const m = mount([w(10, { gfx: { kind: 'bar' } }), w(2, { ident: 'none', gfx: { kind: 'bar' } }), w(12, { ident: 'unit' })], { catalogue: SAMPLE_CATALOGUE });
  const idt = Array.from(m.root.querySelectorAll('.wl-row > .wl-main .wl-idt')).map((e) => e.textContent);
  assert.deepStrictEqual(idt, ['▮I', '▮', 'VU']);
});

test('payload: a stored bar becomes a record with the default range; a Side by side member sends none', () => {
  const rec = widgetGfxToPayload([[w(2, { gfx: { kind: 'bar', min: -2, max: 50, battery: true } })], [], []]);
  assert.deepStrictEqual(rec, [0, 0, 1, 2, 0, 0, 0x30, 0xF8, 0xFF, 0xFF, 0x50, 0xC3, 0, 0]);
  const sized = widgetGfxToPayload([[w(2, { gfx: { kind: 'bar', horiz: true, len: 90, t: 7 } })], [], []]);
  assert.deepStrictEqual([sized[2], sized[3], sized[4], sized[5]], [1, 1, 7, 90], 'kind, flags, thickness (the width byte), length');
  const hs = widgetGfxToPayload([[{ group: 'hstack', members: [w(2, { gfx: { kind: 'bar' } }), w(10)] }, w(10, { gfx: { kind: 'bar' } })], [], []]);
  assert.strictEqual(hs.length, 14);
  assert.strictEqual(hs[1], 1, 'only the plain row (slot 1)');
});

test('face preview: a bar replaces the number (width, ink height, fill from the sample), a unit is not drawn, Side by side keeps the number', () => {
  const ctx = { now: new Date(2026, 6, 4, 14, 5, 9), opts: { hour12: false, lang: 0, decimalSeparator: '.' }, cat: null, defaultFont: 5,
    measure: (t) => t.length * 8, headerText: () => '' };
  const r = fr.frMeasureRow(w(2, { font: 5, ident: 'none', gfx: { kind: 'bar', battery: true } }), ctx, -1, true);
  assert.strictEqual(r.dims.inkH, 25, 'the vertical default: the default icon-only battery, whatever the row\'s font');
  assert.strictEqual(r.dims.valueW, 15);
  assert.ok(r.fv.gauge && r.fv.gauge.fillPx > 0);
  const fl2 = require('../src/pkjs/face_layout');
  const geo = fl2.flGaugeGeo(25, 15, true, 1);
  assert.strictEqual(r.fv.gauge.fillPx, Math.round(80 / 100 * geo.fill.h));
  const h = fr.frMeasureRow(w(10, { font: 5, ident: 'unit', gfx: { kind: 'bar', horiz: true } }), ctx, -1, true);
  assert.strictEqual(h.dims.valueW, 66, 'a horizontal bar: as long as 3 digits of the centre\'s Bitham large');
  assert.strictEqual(h.dims.inkH, 5, 'the row is only as tall as the bar (its thickness): no gap above a horizontal bar');
  assert.strictEqual(fl2.flItemHeight(h.dims), 5, 'the slot reserves the bar\'s height, not the font\'s');
  assert.strictEqual(fr.frMeasureRow(w(10, { font: 5, ident: 'unit', gfx: { kind: 'bar' } }), ctx, -1, true).dims.inkH, 25, 'a vertical bar keeps the ink height');
  assert.deepStrictEqual([h.fv.gauge.w, h.fv.gauge.h], [66, 5]);
  assert.strictEqual(h.dims.iconW, 0, 'no unit beside a bar');
  assert.strictEqual(h.fv.gauge.fillPx, Math.round(6543 / 10000 * fl2.flGaugeGeo(66, 5, false, 2).fill.w));
  const rev = fr.frMeasureRow(w(12, { font: 5, ident: 'none', gfx: { kind: 'bar', min: 180, max: 40 } }), ctx, -1, true);
  assert.strictEqual(rev.fv.gauge.fillPx, Math.round((72 - 180) / (40 - 180) * fl2.flGaugeGeo(25, 15, true, 2).fill.h));
  const empty = fr.frMeasureRow(w(2, { font: 5, ident: 'none', gfx: { kind: 'bar', min: 5, max: 5 } }), ctx, -1, true);
  assert.strictEqual(empty.fv.gauge.fillPx, 0);
  const col = fr.frBuildColumn([{ group: 'hstack', members: [w(2, { gfx: { kind: 'bar' } }), w(10)] }], 2, ctx, false, 0);
  assert.ok(col.items.every((it) => !it.fv.gauge), 'an hstack shows numbers');
  const col2 = fr.frBuildColumn([{ group: 'vstack', members: [w(2, { gfx: { kind: 'bar' } }), w(10)] }], 2, ctx, false, 0);
  assert.ok(col2.items.some((it) => it.fv.gauge));
  const num = fr.frMeasureRow(w(2, { ident: 'none' }), ctx, -1, true);
  assert.strictEqual(num.fv.gauge, undefined);
  // a bar's size is its own numbers (the font is not involved), the defaults of the orientation and the column; an edge column is shorter
  const own = fr.frMeasureRow(w(2, { font: 15, ident: 'none', gfx: { kind: 'bar', battery: true, len: 40, t: 20 } }), ctx, -1, true);
  assert.deepStrictEqual([own.dims.inkH, own.dims.valueW], [40, 20], 'its own length and thickness');
  const edge = fr.frMeasureRow(w(2, { ident: 'none', gfx: { kind: 'bar', horiz: true } }), Object.assign({}, ctx, { centre: false }), -1, true);
  assert.deepStrictEqual([edge.dims.inkH, edge.dims.valueW], [5, 33], 'the edge default: 3 digits of Gothic medium');
  const long = fr.frMeasureRow(w(2, { ident: 'none', gfx: { kind: 'bar', horiz: true, len: 200, t: 70 } }), Object.assign({}, ctx, { centre: false }), -1, true);
  assert.deepStrictEqual([long.dims.inkH, long.dims.valueW], [60, 93], 'clamped to the edge room and 60');
  const sb = fr.frBuildColumn([{ group: 'hstack', members: [w(2, { gfx: { kind: 'bar' } }), w(10)] }], 2, ctx, false, 0);
  assert.ok(sb.items.every((it) => !it.fv.gauge), 'a Side by side member keeps its number');
});

test('face component: a bar row draws the gauge shapes in the svg (no number text for it), a number row still draws its text', () => {
  const fh = require('./face_harness');
  const bar = fh.mount({ lists: { left: [w(2, { ident: 'none', gfx: { kind: 'bar', battery: true } })], right: [], center: [] } });
  const svg = bar.svg().innerHTML;
  assert.ok(/shape-rendering="crispEdges"/.test(svg) && /rx="2"/.test(svg), 'the battery-style gauge');
  assert.ok(!/>80</.test(svg), 'no number');
  const num = fh.mount({ lists: { left: [w(2, { ident: 'none' })], right: [], center: [] } });
  assert.ok(/>80</.test(num.svg().innerHTML));
  bar.close(); num.close();
});

test('a bar row has no font: its own size goes through the dialog (any other change too) and the WidgetGfx payload', () => {
  const { applyWidgetLists } = require('../src/pkjs/config_apply');
  const st = { m: {}, getItem(k) { return k in this.m ? this.m[k] : null }, setItem(k, v) { this.m[k] = String(v); } };
  const sel = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' };
  const rows = [w(2, { ident: 'none', font: 11, gfx: { kind: 'bar', len: 30, t: 12 } }), w(10, { ident: 'icon', gfx: { kind: 'bar', horiz: true, len: 90, t: 8 } }),
    plug(sel, { ident: 'unit', gfx: { kind: 'bar', battery: true } })];
  rows.forEach((row) => {
    const m = mount([row], { catalogue: SAMPLE_CATALOGUE });
    const d = m.open(0);
    assert.strictEqual(d.rowKeys().indexOf('font'), -1);
    d.done().click();
    const v = m.value()[0];
    assert.deepStrictEqual(v.gfx, row.gfx);
    assert.strictEqual(v.font, row.font === undefined ? 31 : row.font, 'the stored font is kept as it is');
    const a = applyWidgetLists({ WidgetList: [v], WidgetListCenter: [], WidgetListRight: [] }, st);
    assert.ok(a.dict.WidgetGfx && a.dict.WidgetGfx.length === 14 && a.dict.WidgetGfx[2] === 1, 'the bar record is sent');
    assert.deepStrictEqual([a.dict.WidgetGfx[4], a.dict.WidgetGfx[5]], [row.gfx.t || 0, row.gfx.len || 0], 'thickness, length');
  });
  const g = mount([{ group: 'vstack', members: [w(2, { ident: 'none', gfx: { kind: 'bar' } }), w(10)] }], { catalogue: SAMPLE_CATALOGUE });
  const gd = g.openMember(0, 0);
  assert.strictEqual(gd.rowKeys().indexOf('font'), -1);
  gd.done().click();
  assert.deepStrictEqual(g.value()[0].members[0].gfx, { kind: 'bar' });
});

test('the dialog\'s bar numbers mirror the layout code (face_layout.ts) for every orientation, column, stored length and thickness', () => {
  const fl = require('../src/pkjs/face_layout');
  [false, true].forEach((horiz) => {
    [true, false].forEach((centre) => {
      assert.strictEqual(dlg.barDefaultLen(horiz, centre), fl.flGfxBarDefaultLength(horiz, centre ? 0 : 1));
      assert.strictEqual(dlg.barDefaultThick(horiz), fl.flGfxBarDefaultThickness(horiz));
      assert.strictEqual(dlg.barRoom(centre), fl.flGfxBarRoom(centre ? 0 : 1));
      [undefined, 0, 1, 4, 25, 66, 93, 120, 186, 250].forEach((len) => {
        [undefined, 0, 1, 2, 5, 15, 40, 60, 99].forEach((t) => {
          const g = { kind: 'bar' }; if (horiz) { g.horiz = true; } if (len !== undefined) { g.len = len; } if (t !== undefined) { g.t = t; }
          const l = fl.flGfxBarLength(horiz, len || 0, centre ? 0 : 1);
          assert.strictEqual(dlg.barLen(g, centre), l, JSON.stringify(g));
          assert.strictEqual(dlg.barThick(g, centre), fl.flGfxBarThickness(horiz, t || 0, l), JSON.stringify(g));
        });
      });
    });
  });
  assert.deepStrictEqual([fl.flGfxBarDefaultLength(false, 0), fl.flGfxBarDefaultThickness(false), fl.flGfxBarDefaultLength(true, 0), fl.flGfxBarDefaultLength(true, 1), fl.flGfxBarDefaultThickness(true)], [25, 15, 66, 33, 5]);
});
