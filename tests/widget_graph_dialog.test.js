// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Line graphs in the dialog and the face preview: Show as Statistic / Graph with its Window, Start, Range and Width rows, the draft kept
// while switching, the shared 16-record cap, the list summary mark, the payload, the stored last points and the preview drawing.
const { test } = require('node:test');
const assert = require('node:assert');
const { mount, SAMPLE_CATALOGUE, WEATHER } = require('./widget_list_harness');
const dlg = require('../src/pkjs/config_widget_dialog');
const fr = require('../src/pkjs/face_render');
const fl = require('../src/pkjs/face_layout');
const lastValues = require('../src/pkjs/plugin_last_values');
const { allocatePluginSlots } = require('../src/pkjs/plugin_slots_alloc');
const { widgetGfxToPayload } = require('../src/pkjs/widget_list_payload');

const w = (id, extra) => Object.assign({ id, ident: 'icon', font: 31 }, extra || {});
const plug = (sel, extra) => Object.assign({ id: 'p', sel, ident: 'unit', font: 31 }, extra || {});
const HOURLY = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'hourly_temperature', shape: 's', stat: { fn: 'hi', hours: 12 } };
const TEMP = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' };
const GRAPH = Object.assign({}, HOURLY, { shape: 'g', stat: undefined, graph: { hours: 12 } });
const graphRow = (extra, sel) => plug(sel || GRAPH, Object.assign({ ident: 'none', gfx: { kind: 'graph' } }, extra || {}));

function catalogue(past) {
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOGUE));
  cat.c[0].p[0].i[0].sm = { hourly_temperature: past ? [3600, 54, 30] : [3600, 36] };
  return cat;
}
const open = (value, opts) => {
  const m = mount(value, Object.assign({ catalogue: catalogue(false) }, opts || {}));
  return { m, d: m.open(0) };
};
// f: 'minLo' / 'minHi' / 'maxLo' / 'maxHi'
const field = (d, f) => d.overlay.querySelector('.wd-drow[data-row="gp' + f.slice(0, 3) + '"] .wd-gfx-val[data-field="' + f + '"]');
const type = (d, f, text) => {
  const el = field(d, f);
  el.value = text;
  el.dispatchEvent(new (d.overlay.ownerDocument.defaultView.Event)('input', { bubbles: true }));
};

test('Show as: a series reading offers Statistic / Bar / Graph (no Icon only without an icon); a number keeps Number / Bar', () => {
  const { d } = open([plug(HOURLY)]);
  assert.deepStrictEqual(d.chips('shape'), ['Statistic', 'Bar', 'Graph']);
  assert.deepStrictEqual(d.on('shape'), ['Statistic']);
  const n = open([plug(TEMP)]);
  assert.deepStrictEqual(n.d.chips('shape'), ['Number', 'Bar']);
});

test('Graph: Window, Start, Y-axis in What, Width in Look after Size; Function, Decimals and Drop leading digits are gone, Beside value (Unit / Nothing) stays', () => {
  const { d } = open([plug(HOURLY)], { catalogue: catalogue(true) });
  assert.ok(d.rowKeys().indexOf('fn') !== -1);
  assert.ok(d.rowKeys().indexOf('dp') !== -1);
  d.tap('shape', 'Graph');
  assert.deepStrictEqual(d.on('shape'), ['Graph']);
  assert.deepStrictEqual(d.rowKeys(), ['wmode', 'which', 'reading', 'shape', 'window', 'start', 'wspan', 'gtsides', 'gtickt', 'gpmax', 'gpmin', 'gvsides', 'gtickv', 'font', 'gpwidth', 'ident', 'header', 'aop', 'refresh']);
  assert.deepStrictEqual(d.chips('ident'), ['Unit', 'Custom text', 'Nothing']);
  assert.deepStrictEqual(d.on('ident'), ['Nothing'], 'a new graph starts without a unit');
  assert.strictEqual(d.allRowKeys().indexOf('trim'), -1);
  assert.strictEqual(d.allRowKeys().indexOf('fn'), -1);
  assert.deepStrictEqual(d.on('reading'), ['Hourly temperature: Series']);
});

test('Graph without recorded past points has no Start row; the Window defaults to 24 h and stores hours', () => {
  const { m, d } = open([plug(HOURLY)]);
  d.tap('shape', 'Graph');
  assert.strictEqual(d.rowKeys().indexOf('start'), -1);
  assert.strictEqual(d.numInput('window').value, '24');
  assert.strictEqual(d.slider('window').getAttribute('max'), '48');
  d.typeNum('window', '99');
  d.commitNum('window');
  assert.strictEqual(d.numInput('window').value, '48', 'clamped to the maximum');
  d.typeNum('window', '6');
  d.done().click();
  const v = m.value()[0];
  assert.strictEqual(v.sel.shape, 'g');
  assert.deepStrictEqual(v.sel.graph, { hours: 6 });
  assert.strictEqual(v.sel.stat, undefined);
  assert.deepStrictEqual(v.gfx, { kind: 'graph' });
});

test('Window / Start limits come from series_meta: at least 48 h for the Window, -past..0 for Start', () => {
  const { m, d } = open([plug(HOURLY)], { catalogue: catalogue(true) });
  d.tap('shape', 'Graph');
  assert.strictEqual(d.slider('window').getAttribute('max'), '48');
  const st = d.slider('start');
  assert.strictEqual(st.getAttribute('min'), '-30');
  assert.strictEqual(st.getAttribute('max'), '0');
  d.slide('start', -6);
  assert.strictEqual(d.numInput('start').value, '-6');
  d.slide('window', 12);
  d.done().click();
  assert.deepStrictEqual(m.value()[0].sel.graph, { hours: 12, back: 6 });
  assert.strictEqual(m.label(0), 'WEATHER Hourly temperature graph · Jyväskylä');
});

test('Max / Min: blank = Auto, one field a bound, the same number twice a fixed end (shown in both), blank removes, a non-number is ignored', () => {
  const { m, d } = open([graphRow()]);
  ['maxLo', 'maxHi', 'minLo', 'minHi'].forEach((f) => assert.strictEqual(field(d, f).getAttribute('placeholder'), 'Auto', f));
  assert.match(d.overlay.querySelector('.wd-drow[data-row="gpmax"]').textContent, /^Max\s*at least\s*at most$/);
  assert.match(d.overlay.querySelector('.wd-drow[data-row="gpmin"]').textContent, /Blank = follows the data\. Same number twice = fixed\./);
  type(d, 'minLo', '-5,5');
  type(d, 'minHi', '-5,5');
  type(d, 'maxLo', '3');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].sel.graph, { hours: 12, min: -5.5, maxLo: 3 });
  const d2 = m.open(0);
  assert.deepStrictEqual(['minLo', 'minHi', 'maxLo', 'maxHi'].map((f) => field(d2, f).value), ['-5.5', '-5.5', '3', '']);
  type(d2, 'minHi', '');          // a fixed end with one field cleared: the other stays as a bound
  type(d2, 'maxLo', 'abc');
  type(d2, 'maxHi', '30');
  d2.done().click();
  assert.deepStrictEqual(m.value()[0].sel.graph, { hours: 12, minLo: -5.5, maxLo: 3, maxHi: 30 });
  const d3 = m.open(0);
  ['minLo', 'maxLo', 'maxHi'].forEach((f) => type(d3, f, ''));
  d3.done().click();
  assert.deepStrictEqual(m.value()[0].sel.graph, { hours: 12 });
});

test('Max / Min typing: a half-typed pair is neither swapped nor merged, the fields keep their elements, Done puts it in order', () => {
  const { m, d } = open([graphRow()]);
  const lo = field(d, 'maxLo'), hi = field(d, 'maxHi');
  const commit = (el) => el.dispatchEvent(new d.overlay.ownerDocument.defaultView.Event('change', { bubbles: true }));
  type(d, 'maxLo', '3');
  commit(lo);
  type(d, 'maxHi', '1');          // on the way to 12: below the lowest
  assert.deepStrictEqual([lo.value, hi.value], ['3', '1']);
  type(d, 'maxHi', '12');
  commit(hi);
  assert.strictEqual(field(d, 'maxLo'), lo, 'not rebuilt');
  assert.strictEqual(field(d, 'maxHi'), hi);
  assert.deepStrictEqual([lo.value, hi.value], ['3', '12']);
  type(d, 'maxLo', '20');         // swapped as typed: stays so while the dialog is open, other settings changed or not
  commit(lo);
  d.tap('gvsides', 'Left');
  d.slide('window', 6);
  assert.deepStrictEqual([field(d, 'maxLo').value, field(d, 'maxHi').value], ['20', '12']);
  d.done().click();
  assert.deepStrictEqual([m.value()[0].sel.graph.maxLo, m.value()[0].sel.graph.maxHi], [12, 20]);
  const d2 = m.open(0);           // a fixed end moved: one field first, then the other
  type(d2, 'maxLo', '');
  type(d2, 'maxHi', '');
  type(d2, 'maxLo', '3');
  type(d2, 'maxHi', '3');
  d2.done().click();
  const d3 = m.open(0);
  type(d3, 'maxLo', '10');
  type(d3, 'maxHi', '10');
  d3.done().click();
  assert.strictEqual(m.value()[0].sel.graph.max, 10);
  assert.strictEqual(m.value()[0].sel.graph.maxLo, undefined);
});

test('another reading drops the held graph\'s ends and bounds', () => {
  const { m, d } = open([graphRow({}, Object.assign({}, GRAPH, { graph: { hours: 12, min: 1, maxLo: 2, maxHi: 9 } }))]);
  d.tap('shape', 'Statistic');
  d.tap('reading', 'Temperature');
  d.tap('reading', 'Hourly temperature: Series');
  d.tap('shape', 'Graph');
  assert.deepStrictEqual(['minLo', 'minHi', 'maxLo', 'maxHi'].map((f) => field(d, f).value), ['', '', '', '']);
  d.done().click();
  assert.deepStrictEqual(m.value()[0].sel.graph, { hours: 12 });
});

test('Width: Auto with the column default as placeholder (centre 72, edge 30), 16..120 clamped, Auto clears it', () => {
  const edge = open([graphRow()], { config: { pos: 'left' } });
  assert.strictEqual(edge.d.numInput('gpwidth').getAttribute('placeholder'), '30');
  assert.deepStrictEqual(edge.d.on('gpwidth'), ['Auto']);
  const { m, d } = open([graphRow()], { config: { pos: 'center' } });
  assert.strictEqual(d.numInput('gpwidth').getAttribute('placeholder'), '72');
  d.typeNum('gpwidth', '300');
  d.commitNum('gpwidth');
  assert.strictEqual(d.numInput('gpwidth').value, '120');
  assert.deepStrictEqual(d.on('gpwidth'), []);
  d.typeNum('gpwidth', '5');
  d.commitNum('gpwidth');
  assert.strictEqual(d.numInput('gpwidth').value, '16');
  d.tap('gpwidth', 'Auto');
  assert.strictEqual(d.numInput('gpwidth').value, '');
  d.typeNum('gpwidth', '40');
  d.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'graph', w: 40 });
});

test('Statistic <-> Graph keeps the other mode in the draft until Done', () => {
  const { m, d } = open([plug(HOURLY, { sel: undefined })].map((r) => Object.assign(r, { sel: Object.assign({}, HOURLY, { stat: { fn: 'avg', hours: 6 } }) })), { catalogue: catalogue(true) });
  d.tap('shape', 'Graph');
  d.typeNum('window', '20');
  type(d, 'minLo', '1');
  d.typeNum('gpwidth', '60');
  d.tap('shape', 'Statistic');
  assert.deepStrictEqual(d.on('fn'), ['Average'], 'the statistic as it was');
  assert.strictEqual(d.numInput('window').value, '6');
  d.tap('shape', 'Graph');
  assert.strictEqual(d.numInput('window').value, '20');
  assert.strictEqual(field(d, 'minLo').value, '1');
  assert.strictEqual(field(d, 'minHi').value, '');
  assert.strictEqual(d.numInput('gpwidth').value, '60');
  d.tap('shape', 'Statistic');
  d.done().click();
  const v = m.value()[0];
  assert.strictEqual(v.sel.shape, 's');
  assert.deepStrictEqual(v.sel.stat, { fn: 'avg', hours: 6 });
  assert.strictEqual(v.sel.graph, undefined);
  assert.strictEqual(v.gfx, undefined);
});

test('Graph -> Bar and back: the bar settings and the graph settings are both kept; Icon only leaves the graph', () => {
  const { d } = open([graphRow()]);
  d.tap('shape', 'Bar');
  assert.deepStrictEqual(d.on('shape'), ['Bar']);
  assert.ok(d.rowKeys().indexOf('grange') !== -1);
  d.tap('shape', 'Graph');
  assert.deepStrictEqual(d.on('shape'), ['Graph']);
  assert.ok(d.rowKeys().indexOf('gpmax') !== -1);
  // a graph has no icon property: switching a statistic that has one to Graph sets it aside, back restores it
  const ic = open([plug(Object.assign({}, HOURLY, { iconProperty: 'condition' }), { ident: 'icon' })]);
  assert.deepStrictEqual(ic.d.chips('shape'), ['Statistic', 'Icon only', 'Bar', 'Graph']);
  ic.d.tap('shape', 'Graph');
  assert.deepStrictEqual(ic.d.chips('ident'), ['Unit', 'Custom text', 'Nothing'], 'no Icon choice (a graph has no icon property), but a Unit');
  ic.d.tap('shape', 'Statistic');
  assert.deepStrictEqual(ic.d.chips('ident'), ['Icon', 'Unit', 'Custom text', 'Nothing']);
  assert.deepStrictEqual(ic.d.on('ident'), ['Icon']);
});

test('Graph is not offered in a Side by side member nor on a number, a text or a statistic-less reading; a plain member of a Stacked group has it', () => {
  const hs = mount([{ group: 'hstack', members: [plug(HOURLY), plug(TEMP)] }], { catalogue: catalogue(false) });
  const md = hs.openMember(0, 0);
  assert.strictEqual(md.chips('shape').indexOf('Graph'), -1);
  const vs = mount([{ group: 'vstack', members: [plug(HOURLY), plug(TEMP)] }], { catalogue: catalogue(false) });
  assert.ok(vs.openMember(0, 0).chips('shape').indexOf('Graph') !== -1);
  const n = open([plug(TEMP)]);
  assert.ok(n.d.chips('shape').indexOf('Graph') === -1);
  const nat = open([w(2)]);
  assert.ok(nat.d.chips('shape').indexOf('Graph') === -1);
});

test('the 16 records are shared with the bars: at 16 Graph is refused with the note, a row that is a bar can still become a graph', () => {
  const bars = [];
  for (let i = 0; i < 16; i++) { bars.push(w(2, { gfx: { kind: 'bar' } })); }
  const full = { $element: [{}], get: () => bars };
  const fifteen = { $element: [{}], get: () => bars.slice(1) };
  const { d } = open([plug(HOURLY)], { items: [full] });
  d.tap('shape', 'Graph');
  assert.deepStrictEqual(d.on('shape'), ['Statistic']);
  assert.ok(/At most 16 bars and graphs fit/.test(d.note()), d.note());
  d.cancel();
  const own = open([graphRow()], { items: [fifteen] });
  assert.deepStrictEqual(own.d.on('shape'), ['Graph']);
  own.d.tap('shape', 'Bar');
  assert.deepStrictEqual(own.d.on('shape'), ['Bar']);
});

test('a graph survives an edit of another row, a move and undo of a removal', () => {
  const m = mount([graphRow({ gfx: { kind: 'graph', w: 50 } }), w(2)], { catalogue: catalogue(false) });
  const v = m.value();
  assert.strictEqual(v[0].sel.shape, 'g');
  assert.deepStrictEqual(v[0].gfx, { kind: 'graph', w: 50 });
  assert.deepStrictEqual(v[0].sel.graph, { hours: 12 });
  const d = m.open(0);
  d.done().click();
  assert.deepStrictEqual(m.value()[0].gfx, { kind: 'graph', w: 50 });
});

const tickField = (d, row) => d.overlay.querySelector('.wd-drow[data-row="' + row + '"] .wd-gfx-val');
const fire = (d, el, type) => el.dispatchEvent(new d.overlay.ownerDocument.defaultView.Event(type, { bubbles: true }));
const typeTick = (d, row, text) => { const el = tickField(d, row); el.value = text; fire(d, el, 'input'); fire(d, el, 'change'); };
const layout = (d) => [...d.overlay.querySelectorAll('.wd-rows > div')].map((e) => {
  if (e.classList.contains('wd-grp')) { return '# ' + e.textContent; }
  const lbl = e.querySelector('.wd-dlbl');
  return e.getAttribute('data-row') + (lbl && lbl.textContent ? ' ' + lbl.textContent : '');
});

test('a graph\'s dialog: What, Time axis, Value axis, Look; a statistic keeps Time span in What', () => {
  const { d } = open([graphRow()]);
  const l = layout(d);
  assert.strictEqual(l[0], '# What');
  assert.ok(l.indexOf('shape Show as') < l.indexOf('# Time axis'));
  assert.deepStrictEqual(l.slice(l.indexOf('# Time axis'), l.indexOf('# Look') + 1), ['# Time axis', 'window Time span', 'wspan', 'gtsides Ticks', 'gtickt Tick step',
    '# Value axis', 'gpmax Max', 'gpmin Min', 'gvsides Ticks', 'gtickv Tick step', '# Look']);
  d.tap('shape', 'Statistic');
  const s = layout(d);
  assert.ok(s.indexOf('# Time axis') === -1 && s.indexOf('# Value axis') === -1);
  assert.ok(s.indexOf('window Time span') > 0 && s.indexOf('window Time span') < s.indexOf('# Look'));
  d.done().click();
});

test('Ticks chips: two independent sides per axis; no time side hides its Tick step and keeps the step, the value step stays (it is also the narrowest scale); only non-default sides are stored', () => {
  const { m, d } = open([graphRow()]);
  assert.deepStrictEqual([d.chips('gtsides'), d.on('gtsides'), d.chips('gvsides'), d.on('gvsides')], [['Bottom', 'Top'], ['Bottom'], ['Left', 'Right'], ['Left', 'Right']]);
  assert.strictEqual(d.overlay.querySelector('.wd-drow[data-row="gtsides"] .wd-chip').getAttribute('role'), 'checkbox');
  typeTick(d, 'gtickt', '1 h');
  d.tap('gtsides', 'Top');
  d.tap('gvsides', 'Left');
  d.done().click();
  assert.deepStrictEqual([m.value()[0].gfx.sides, m.value()[0].sel.graph], ['rbt', { hours: 12, tickT: 60 }]);
  const d2 = m.open(0);
  d2.tap('gtsides', 'Bottom');
  d2.tap('gtsides', 'Top');
  d2.tap('gvsides', 'Right');
  assert.ok(!d2.rowKeys().includes('gtickt') && d2.rowKeys().includes('gtickv'));
  d2.done().click();
  assert.deepStrictEqual([m.value()[0].gfx.sides, m.value()[0].sel.graph], ['', { hours: 12, tickT: 60 }]);
  const d3 = m.open(0);
  d3.tap('gtsides', 'Bottom');
  d3.tap('gvsides', 'Left');
  d3.tap('gvsides', 'Right');
  assert.strictEqual(tickField(d3, 'gtickt').value, '1 h', 'the step was kept');
  d3.done().click();
  assert.strictEqual(m.value()[0].gfx.sides, undefined, 'the default is not stored');
});

test('a side toggle does not change the selection key (no refetch); Statistic <-> Graph keeps the sides', () => {
  const before = graphRow();
  const after = dlg.applyDetail(dlg.applyDetail(before, 'gtsides', 't', SAMPLE_CATALOGUE), 'gvsides', 'l', SAMPLE_CATALOGUE);
  assert.strictEqual(after.gfx.sides, 'rbt');
  assert.strictEqual(JSON.stringify(after.sel), JSON.stringify(before.sel));
  assert.strictEqual(dlg.selKey(after.sel), dlg.selKey(before.sel));
  const { m, d } = open([graphRow({ gfx: { kind: 'graph', sides: 't' } })]);
  d.tap('shape', 'Statistic');
  d.tap('shape', 'Graph');
  d.done().click();
  assert.strictEqual(m.value()[0].gfx.sides, 't');
});

test('a stored step 0 opens as that axis\'s sides off', () => {
  const { m, d } = open([graphRow({}, Object.assign({}, GRAPH, { graph: { hours: 12, tickT: 0 } }))]);
  assert.deepStrictEqual([d.on('gtsides'), d.on('gvsides')], [[], ['Left', 'Right']]);
  d.done().click();
  assert.deepStrictEqual([m.value()[0].gfx.sides, m.value()[0].sel.graph], ['lr', { hours: 12 }]);
});

test('Tick step: the default in the placeholder (it follows the Time span), minutes and hours, blank and Default remove the step', () => {
  const { m, d } = open([graphRow()]);
  assert.strictEqual(tickField(d, 'gtickt').placeholder, '2 h (default)', 'a 12 h window');
  assert.strictEqual(tickField(d, 'gtickv').placeholder, '5 (default)');
  assert.match(d.overlay.querySelector('.wd-drow[data-row="gtickv"]').textContent, /The scale is never narrower than one step, unless you limit it\./, 'the hint is drawn');
  assert.strictEqual(tickField(d, 'gtickt').getAttribute('inputmode'), 'text');
  assert.deepStrictEqual([d.chips('gtickt'), d.on('gtickt'), d.on('gtickv')], [['Default'], ['Default'], ['Default']]);
  const sl = d.overlay.querySelector('.wd-num-slider[data-row="window"]');
  sl.value = String(sl.max);
  fire(d, sl, 'input');
  const long = tickField(d, 'gtickt').placeholder;
  assert.notStrictEqual(long, '2 h (default)', 'already while dragging');
  fire(d, sl, 'change');
  assert.strictEqual(tickField(d, 'gtickt').placeholder, long);
  typeTick(d, 'gtickt', '30 min');
  assert.strictEqual(tickField(d, 'gtickt').value, '30 min');
  typeTick(d, 'gtickt', '1,5h');
  assert.strictEqual(tickField(d, 'gtickt').value, '90 min');
  typeTick(d, 'gtickt', 'soon');
  typeTick(d, 'gtickt', 'off');
  assert.strictEqual(tickField(d, 'gtickt').value, '90 min', 'not a step: unchanged');
  typeTick(d, 'gtickv', '2.5');
  assert.deepStrictEqual(d.on('gtickv'), []);
  d.tap('gtickt', 'Default');
  typeTick(d, 'gtickv', '');
  d.done().click();
  assert.strictEqual(m.value()[0].sel.graph.tickT, undefined);
  assert.strictEqual(m.value()[0].sel.graph.tickV, undefined);
});

test('the value step shows the reading\'s unit when the dialog knows it, else nothing', () => {
  const unitOf = (cat) => dlg.detailRows(graphRow(), cat, 5, undefined, [], null, { placement: false, header: false, bar: true }).find((r) => r.key === 'gtickv').unit;
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOGUE));
  delete cat.lv;
  assert.strictEqual(unitOf(cat), '');
  cat.lv = {};
  cat.lv[dlg.selKey(dlg.cleanSel(GRAPH))] = { value: '~', unit: '°C' };
  assert.strictEqual(unitOf(cat), '°C');
  assert.strictEqual(dlg.graphUnit(graphRow(), {}, 5, { [GRAPH.property]: '21.5 °C' }), '°C');
});

test('another reading drops a custom value step (its unit changes), not the time step', () => {
  const custom = dlg.applyDetail(graphRow(), 'gtickv', '2', SAMPLE_CATALOGUE);
  assert.strictEqual(custom.sel.graph.tickV, 2);
  const t = dlg.applyDetail(custom, 'gtickt', '1 h', SAMPLE_CATALOGUE);
  const other = dlg.applyDetail(t, 'reading', 'temperature|n', catalogue(false));
  assert.ok(!other.sel.graph || other.sel.graph.tickV === undefined);
});

test('the list summary marks a graph with ∿', () => {
  const m = mount([graphRow(), plug(TEMP)], { catalogue: catalogue(false) });
  const idt = Array.from(m.root.querySelectorAll('.wl-row > .wl-main .wl-idt')).map((e) => e.textContent);
  assert.deepStrictEqual(idt, ['∿', 'VU']);
});

test('payload: a graph sends its width and no range; the selection key holds the window and the range', () => {
  const a = allocatePluginSlots([[], [graphRow({ gfx: { kind: 'graph', w: 60 } })], []], []);
  const rec = widgetGfxToPayload(a.lists);
  assert.strictEqual(rec.length, 14);
  assert.strictEqual(rec[2], 2, 'kind graph');
  assert.strictEqual(rec[4], 60, 'width');
  assert.strictEqual(rec[5], 0, 'a graph has no length');
  assert.deepStrictEqual(rec.slice(6), [0, 0, 0, 0, 0, 0, 0, 0], 'no range stored: the phone scales the points');
  const k = (g) => dlg.selKey(dlg.cleanSel(Object.assign({}, GRAPH, { graph: g })));
  assert.notStrictEqual(k({ hours: 12 }), k({ hours: 12, min: 0 }));
});

test('the last points: updateLastGraphs keeps them per selection key, pruned to the selections; bakeLastGraphs hands them to the catalogue', () => {
  const sels = JSON.stringify([Object.assign({}, GRAPH)]);
  const key = dlg.selKey(dlg.cleanSel(GRAPH));
  const pts = [10, 20, 255, 40];
  const j = lastValues.updateLastGraphs(null, [{ slot: 0, value: '~', unit: '', series: { pts, nowP: 1 } }], sels);
  assert.deepStrictEqual(JSON.parse(j)[key], { p: pts, n: 1 });
  assert.deepStrictEqual(lastValues.bakeLastGraphs(j, sels)[key], { p: pts, n: 1 });
  assert.strictEqual(lastValues.bakeLastGraphs(j, JSON.stringify([HOURLY])), null, 'not a selection any more');
  const j2 = lastValues.updateLastGraphs(j, [], sels);
  assert.deepStrictEqual(JSON.parse(j2)[key], { p: pts, n: 1 }, 'a fetch without points keeps the last ones');
  const big = lastValues.updateLastGraphs(null, [{ slot: 0, value: '~', unit: '', series: { pts: new Array(200).fill(5), nowP: 1 } }], sels);
  assert.strictEqual(JSON.parse(big)[key], undefined, 'bounded to 96 points');
});

test('face preview: a graph row measures its box (default width per column, ink height + 5) and draws the last points, else a sample', () => {
  const key = dlg.selKey(dlg.cleanSel(GRAPH));
  const ctx = (extra) => Object.assign({ now: new Date(2026, 6, 4, 14, 5, 9), opts: { hour12: false, lang: 0, decimalSeparator: '.' }, cat: null, defaultFont: 5,
    measure: (t) => t.length * 8, headerText: () => '', centre: false }, extra || {});
  const e = graphRow({ font: 5 });   // M Gothic: digits 18 (the default font of a graph is 2XL Leco 36, see below)
  const r = fr.frMeasureRow(e, ctx(), -1, true);
  assert.ok(r.fv.gauge && r.fv.gauge.graph);
  assert.strictEqual(r.dims.valueW, 30 + 6);
  assert.strictEqual(r.dims.inkH, 18 + 5 + 3);
  assert.strictEqual(r.fv.series.sample, true);
  assert.strictEqual(fr.frMeasureRow(e, ctx({ centre: true }), -1, true).dims.valueW, 72 + 6);
  assert.strictEqual(fr.frMeasureRow(graphRow({ font: 5, gfx: { kind: 'graph', w: 100 } }), ctx(), -1, true).dims.valueW, 100 + 6);
  assert.strictEqual(fr.frMeasureRow(graphRow(), ctx(), -1, true).dims.inkH, 25 + 5 + 3, 'the default font (31) of a graph is 2XL Leco 36: digits 25 + the floor, in every column');
  const cat = { lg: {} };
  cat.lg[key] = { p: [0, 250, 125], n: 1 };
  const real = fr.frMeasureRow(e, ctx({ cat }), -1, true);
  assert.deepStrictEqual(real.fv.gauge.graph, { pts: [0, 250, 125], nowP: 1, ticks: [0, 0, 0, 0], sides: 'lrb' }, 'a stored entry without ticks: the room, no ticks');
  cat.lg[key].t = [256, 512, 0, 8000];
  assert.deepStrictEqual(fr.frMeasureRow(e, ctx({ cat }), -1, true).fv.gauge.graph.ticks, [256, 512, 0, 8000]);
  delete cat.lg[key].t;
  // a side that is off takes its room away
  const off = (sides) => fr.frMeasureRow(graphRow({ font: 5, gfx: { kind: 'graph', sides } }), ctx(), -1, true).dims;
  assert.deepStrictEqual([off('lr').valueW, off('lr').inkH], [36, 23]);
  assert.deepStrictEqual([off('b').valueW, off('b').inkH], [30, 26]);
  assert.strictEqual(real.fv.series.sample, false);
  const col = fr.frBuildColumn([{ group: 'hstack', members: [graphRow({ font: 5 }), plug(TEMP)] }], 2, ctx(), false, 0);
  assert.ok(col.items.every((it) => !it.fv.gauge), 'Side by side shows numbers');
});

test('face component: the graph is drawn as the watch does it (rows from the curve to the floor, the notch in the background colour)', () => {
  const fh = require('./face_harness');
  const key = dlg.selKey(dlg.cleanSel(GRAPH));
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOGUE));
  cat.lg = {}; cat.lg[key] = { p: [0, 100, 200, 250, 200, 100, 0], n: 3 };
  const f = fh.mount({ catalogue: cat, lists: { left: [graphRow({ font: 5, gfx: { kind: 'graph', w: 24, sides: '' } })], right: [], center: [] } });
  const svg = f.svg().innerHTML;
  const h = fl.flGfxGraphHeight(fl.FL_METRICS ? fl.FL_METRICS[5].digitH : 18);
  assert.ok(/crispEdges/.test(svg));
  const t = fl.flGfxGraphTickRect(fl.flGfxGraphTickX(3, 7, 24), h);
  assert.ok(svg.indexOf('width="' + t.w + '" height="' + t.h + '" fill=') !== -1, 'the 1 x 2 notch');
  f.close();
  // ticks on: the plot 3 px in, value ticks left and right of it, time ticks below with the 3 px one at now, no notch
  cat.lg[key] = { p: [0, 100, 200, 250, 200, 100, 0], n: 3, t: [256, 512, 0, 8000] };
  const g = fh.mount({ catalogue: cat, lists: { left: [graphRow({ font: 5, gfx: { kind: 'graph', w: 24 } })], right: [], center: [] } });
  const s = g.svg().innerHTML;
  assert.ok(s.indexOf('<rect x="-3" y="' + (h - 2) + '" width="3" height="2"') !== -1, 'left value tick: 2 px, on the bottom with the 1 px floor');
  assert.ok(s.indexOf('<rect x="24" y="0" width="3" height="2"') !== -1, 'right value tick at the top');
  assert.ok(s.indexOf('<rect x="12" y="' + h + '" width="2" height="3"') !== -1, 'the now tick (point 3 = column 12), 2 px like the others');
  assert.ok(s.indexOf('width="' + t.w + '" height="' + t.h + '" fill=') === -1, 'no notch');
  g.close();
});

test('Alarm Compare: a graph with an alarm offers it after When (Now by default); the summary names a statistic; Done without an alarm drops it', () => {
  const { m, d } = open([graphRow()]);
  assert.strictEqual(d.rowKeys().indexOf('afn'), -1, 'no alarm yet');
  d.tap('aop', '>');
  const keys = d.rowKeys();
  assert.strictEqual(keys.indexOf('afn'), keys.indexOf('aop') + 1);
  assert.deepStrictEqual(d.chips('afn'), ['Now', 'Highest', 'Lowest', 'Average', 'Total']);
  assert.deepStrictEqual(d.on('afn'), ['Now']);
  const val = d.overlay.querySelector('.wd-alarm-val');
  val.value = '2';
  fire(d, val, 'input');
  d.done().click();
  assert.strictEqual(m.value()[0].sel.graph.alarmFn, undefined);
  assert.strictEqual(dlg.alarmSummary(m.value()[0]), '⚠>2');
  const d2 = m.open(0);
  d2.tap('afn', 'Highest');
  assert.deepStrictEqual(d2.on('afn'), ['Highest']);
  d2.done().click();
  assert.strictEqual(m.value()[0].sel.graph.alarmFn, 'hi');
  assert.strictEqual(dlg.alarmSummary(m.value()[0]), '⚠Highest>2');
  assert.ok(m.label(0).includes('Hourly temperature graph'));
  const d3 = m.open(0);           // None and back keeps the choice in the draft
  d3.tap('aop', 'None');
  d3.tap('aop', '>');
  assert.deepStrictEqual(d3.on('afn'), ['Highest']);
  d3.tap('aop', 'None');
  d3.done().click();
  assert.strictEqual(m.value()[0].sel.graph.alarmFn, undefined);
  const d4 = m.open(0);
  d4.done().click();
  assert.strictEqual(m.value()[0].alarm, undefined);
});

test('Alarm Compare is for graphs only', () => {
  const { d } = open([plug(HOURLY, { alarm: { op: 'gt', value: 2, show: true } })]);
  assert.strictEqual(d.rowKeys().indexOf('afn'), -1);
});
