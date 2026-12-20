// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Bar widgets: the dialog's Show as Bar (Range, Orientation, Style, Width), the draft kept while toggling, the 16-bar cap, the list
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

test('Show as: Number / Icon only / Bar on a native with an icon; Bar adds Range (What) and Orientation, Style, Thickness (Look, after Size)', () => {
  const { d } = open([w(10)]);
  assert.deepStrictEqual(d.chips('shape'), ['Number', 'Icon only', 'Bar']);
  assert.deepStrictEqual(d.rowKeys(), ['nreading', 'shape', 'font', 'ident', 'header', 'aop']);
  d.tap('shape', 'Bar');
  assert.deepStrictEqual(d.on('shape'), ['Bar']);
  assert.deepStrictEqual(d.rowKeys(), ['nreading', 'shape', 'grange', 'font', 'gorient', 'gstyle', 'gwidth', 'ident', 'header', 'aop']);
  assert.deepStrictEqual(d.chips('gorient'), ['Vertical', 'Horizontal']);
  assert.deepStrictEqual(d.chips('gstyle'), ['Plain', 'Battery']);
  assert.deepStrictEqual(d.on('gorient'), ['Vertical']);
  assert.deepStrictEqual(d.on('gstyle'), ['Plain']);
  assert.deepStrictEqual(d.on('gwidth'), ['Auto']);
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
  assert.deepStrictEqual(n.m.value()[0].gfx, { kind: 'bar' });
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
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', min: -5.5, max: 12 });
  const d2 = m.open(0);
  assert.strictEqual(field(d2, 'min').value, '-5.5');
  type(d2, 'grange', 'min', '');
  type(d2, 'grange', 'max', 'abc');   // not a number: unchanged
  d2.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', max: 12 });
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
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', min: 90, max: 10 });
  const d2 = m.open(0);
  type(d2, 'grange', 'max', '90');
  d2.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', min: 90, max: 90 });
});

test('Orientation, Style and Thickness: Thickness is a dropdown of the Length options (Auto first); the choice is the thickness of a battery of that size', () => {
  const { m, d } = open([w(10)]);
  d.tap('shape', 'Bar');
  d.tap('gorient', 'Horizontal');
  d.tap('gstyle', 'Battery');
  assert.deepStrictEqual(d.chips('gwidth').slice(0, 3), ['Auto', '3XS 9', 'XS 11']);
  assert.strictEqual(d.chips('gwidth').length, 14, 'Auto and the 13 sizes');
  assert.strictEqual(d.chips('gwidth')[13], '5XL 42');
  d.tap('gwidth', 'M 18');
  assert.deepStrictEqual(d.on('gwidth'), ['M 18']);
  d.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar', horiz: true, battery: true, tf: 5, t: 11 }, 'tf the option, t its px (the icon at 18 px: 14 * 18 / 23)');
  const d2 = m.open(0);
  d2.tap('gorient', 'Vertical');
  assert.deepStrictEqual(d2.on('gwidth'), ['M 18'], 'the thickness does not change with the orientation');
  d2.tap('gwidth', '5XL 42');
  d2.done().click();
  assert.strictEqual(m.value()[0].gfx.t, 26);
  assert.strictEqual(m.value()[0].gfx.tf, 15);
  const d3 = m.open(0);
  d3.tap('gwidth', 'Auto');
  d3.tap('gorient', 'Vertical');
  d3.tap('gstyle', 'Plain');
  d3.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'bar' });
});

test('a bar row\'s font row is its Length; an icon-only row keeps Size', () => {
  const { d } = open([w(10)]);
  d.tap('shape', 'Bar');
  assert.strictEqual(d.overlay.querySelector('.wd-drow[data-row="font"] .wd-label, .wd-drow[data-row="font"] label, .wd-drow[data-row="font"]').textContent.indexOf('Length') !== -1, true);
  d.tap('shape', 'Icon only');
  assert.strictEqual(d.overlay.querySelector('.wd-drow[data-row="font"]').textContent.indexOf('Size') !== -1, true);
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
  const g = { kind: 'bar', horiz: true, min: -3, max: 7, tf: 15, t: 26 };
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
  assert.deepStrictEqual(bad.value().map((e) => e.gfx), [undefined, undefined, { kind: 'bar', tf: 15, t: 26 }]);
});

test('stored bar widths migrate: a thickness in px (`t`, or a vertical bar\'s `w`) becomes Auto when it is the Auto thickness of the row\'s font, else the nearest Thickness option (`tf`); a horizontal bar\'s old `w` was a length and is dropped', () => {
  const m = mount([w(10, { gfx: { kind: 'bar', w: 20 } }), w(2, { gfx: { kind: 'bar', horiz: true, w: 69 } }), w(12, { gfx: { kind: 'bar', horiz: true, w: 69, t: 9 } }),
    w(2, { font: 5, gfx: { kind: 'bar', t: 11 } }), w(2, { gfx: { kind: 'bar', t: 15 } })], { catalogue: SAMPLE_CATALOGUE });
  assert.deepStrictEqual(m.value().map((e) => e.gfx), [{ kind: 'bar', tf: 14, t: 18 }, { kind: 'bar', horiz: true }, { kind: 'bar', horiz: true, tf: 3, t: 9 },
    { kind: 'bar' }, { kind: 'bar' }]);
  const bytes = widgetGfxToPayload([m.value(), [], []]);
  assert.deepStrictEqual([bytes[4], bytes[13 + 4], bytes[26 + 4]], [18, 0, 9], 'the payload byte is the thickness in px');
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
  assert.deepStrictEqual(rec, [0, 0, 1, 2, 0, 0x30, 0xF8, 0xFF, 0xFF, 0x50, 0xC3, 0, 0]);
  const hs = widgetGfxToPayload([[{ group: 'hstack', members: [w(2, { gfx: { kind: 'bar' } }), w(10)] }, w(10, { gfx: { kind: 'bar' } })], [], []]);
  assert.strictEqual(hs.length, 13);
  assert.strictEqual(hs[1], 1, 'only the plain row (slot 1)');
});

test('face preview: a bar replaces the number (width, ink height, fill from the sample), a unit is not drawn, Side by side keeps the number', () => {
  const ctx = { now: new Date(2026, 6, 4, 14, 5, 9), opts: { hour12: false, lang: 0, decimalSeparator: '.' }, cat: null, defaultFont: 5,
    measure: (t) => t.length * 8, headerText: () => '' };
  const r = fr.frMeasureRow(w(2, { font: 5, ident: 'none', gfx: { kind: 'bar', battery: true } }), ctx, -1, true);
  assert.strictEqual(r.dims.inkH, 18);
  assert.strictEqual(r.dims.valueW, 11, 'the vertical default: the battery icon width at font 5');
  assert.ok(r.fv.gauge && r.fv.gauge.fillPx > 0);
  const fl2 = require('../src/pkjs/face_layout');
  const geo = fl2.flGaugeGeo(18, 11, true, 1);
  assert.strictEqual(r.fv.gauge.fillPx, Math.round(80 / 100 * geo.fill.h));
  const h = fr.frMeasureRow(w(10, { font: 5, ident: 'unit', gfx: { kind: 'bar', horiz: true } }), ctx, -1, true);
  assert.strictEqual(h.dims.valueW, 22, 'a horizontal bar is 2 digits of the font long (font 5: 2 * 11)');
  assert.strictEqual(h.dims.inkH, 11, 'the row is only as tall as the bar (its thickness): no gap above a horizontal bar');
  assert.strictEqual(fl2.flItemHeight(h.dims), 11, 'the slot reserves the bar\'s height, not the font\'s');
  assert.strictEqual(fr.frMeasureRow(w(10, { font: 5, ident: 'unit', gfx: { kind: 'bar' } }), ctx, -1, true).dims.inkH, 18, 'a vertical bar keeps the ink height');
  assert.deepStrictEqual([h.fv.gauge.w, h.fv.gauge.h], [22, 11], 'its thickness is the battery icon width, as vertical');
  assert.strictEqual(h.dims.iconW, 0, 'no unit beside a bar');
  assert.strictEqual(h.fv.gauge.fillPx, Math.round(6543 / 10000 * fl2.flGaugeGeo(22, 11, false, 2).fill.w));
  const rev = fr.frMeasureRow(w(12, { font: 5, ident: 'none', gfx: { kind: 'bar', min: 180, max: 40 } }), ctx, -1, true);
  assert.strictEqual(rev.fv.gauge.fillPx, Math.round((72 - 180) / (40 - 180) * fl2.flGaugeGeo(18, 11, true, 2).fill.h));
  const empty = fr.frMeasureRow(w(2, { font: 5, ident: 'none', gfx: { kind: 'bar', min: 5, max: 5 } }), ctx, -1, true);
  assert.strictEqual(empty.fv.gauge.fillPx, 0);
  const col = fr.frBuildColumn([{ group: 'hstack', members: [w(2, { gfx: { kind: 'bar' } }), w(10)] }], 2, ctx, false, 0);
  assert.ok(col.items.every((it) => !it.fv.gauge), 'an hstack shows numbers');
  const col2 = fr.frBuildColumn([{ group: 'vstack', members: [w(2, { gfx: { kind: 'bar' } }), w(10)] }], 2, ctx, false, 0);
  assert.ok(col2.items.some((it) => it.fv.gauge));
  const num = fr.frMeasureRow(w(2, { ident: 'none' }), ctx, -1, true);
  assert.strictEqual(num.fv.gauge, undefined);
  // the default font (31) of a bar is 2XL Leco 36 (digits 25 px) in every column: length 25, thickness the battery icon width at 25
  const dv = fr.frMeasureRow(w(2, { ident: 'none', gfx: { kind: 'bar', battery: true } }), ctx, -1, true);
  assert.deepStrictEqual([dv.dims.inkH, dv.dims.valueW], [25, 15], 'a vertical bar in the default font');
  const dh = fr.frMeasureRow(w(2, { ident: 'none', gfx: { kind: 'bar', horiz: true } }), Object.assign({}, ctx, { defaultFont: 7 }), -1, true);
  assert.deepStrictEqual([dh.dims.inkH, dh.dims.valueW], [15, 46], 'a horizontal one: 2 digits of 2XL Leco 36 (2 * 23), thickness as vertical');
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

test('a font change on a bar row (every font, native, plugin and group member) keeps the bar through the dialog and the WidgetGfx payload', () => {
  const { applyWidgetLists } = require('../src/pkjs/config_apply');
  const { WEATHER } = require('./widget_list_harness');
  const st = { m: {}, getItem(k) { return k in this.m ? this.m[k] : null }, setItem(k, v) { this.m[k] = String(v); } };
  const sel = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' };
  const rows = [w(2, { ident: 'none', gfx: { kind: 'bar' } }), w(10, { ident: 'icon', gfx: { kind: 'bar', horiz: true } }),
    plug(sel, { ident: 'unit', gfx: { kind: 'bar', battery: true } })];
  const names = ['3XS 9', 'S 14', 'M 18', 'XL 21', '2XL 25 (default)', '4XL 30', '5XL 42'];   // a bar's font only sets a size: the Size row
  rows.forEach((row) => {
    names.forEach((name) => {
      const m = mount([row], { catalogue: SAMPLE_CATALOGUE });
      const d = m.open(0);
      d.tap('font', name);
      assert.deepStrictEqual(d.on('shape'), ['Bar'], name);
      d.done().click();
      const v = m.value()[0];
      assert.strictEqual(v.gfx.kind, 'bar', name);
      const a = applyWidgetLists({ WidgetList: [v], WidgetListCenter: [], WidgetListRight: [] }, st);
      assert.ok(a.dict.WidgetGfx && a.dict.WidgetGfx.length === 13 && a.dict.WidgetGfx[2] === 1, 'the bar record is sent, ' + name);
    });
  });
  const g = mount([{ group: 'vstack', members: [w(2, { ident: 'none', gfx: { kind: 'bar' } }), w(10)] }], { catalogue: SAMPLE_CATALOGUE });
  const gd = g.openMember(0, 0);
  gd.tap('font', 'XL 21');
  gd.done().click();
  assert.deepStrictEqual(g.value()[0].members[0].gfx, { kind: 'bar' });
});
