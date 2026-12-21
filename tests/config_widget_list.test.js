// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The widgetList Clay component: one-line summary rows that open the picker dialog, rotating
// groups, the stored value (native + plugin rows, legacy migrations) and its payload.

const test = require('node:test');
const assert = require('node:assert');
const { mount, SAMPLE_CATALOGUE, WEATHER, AIKA, component } = require('./widget_list_harness');
const { widgetListToPayload } = require('../src/pkjs/widget_list_payload');
const { identModes, STATIC_WIDGETS } = require('../src/pkjs/widget_options');

const w = (id, font) => ({ id, ident: 'icon', font: font === undefined ? 31 : font });
const wid = (id, ident) => ({ id, ident, font: 31 });
const TEMP = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' };
const plug = (sel, ident, font) => ({ id: 'p', sel, ident: ident || 'unit', font: font === undefined ? 31 : font });

test('rows are one-line summaries: no native selects, the label opens the dialog', () => {
  const m = mount([w(10), w(9)]);
  assert.strictEqual(m.root.querySelectorAll('select').length, 0);
  m.rows().forEach((r) => {
    const main = r.querySelector(':scope > .wl-main');
    const kids = Array.from(main.children).map((c) => c.className.split(' ')[0]);
    assert.deepStrictEqual(kids, ['wl-sum', 'wl-up', 'wl-down', 'wl-del']);
  });
  assert.strictEqual(m.label(0), 'HEALTH steps');
  assert.strictEqual(m.label(1), 'SLEEP hours');
});

test('the summary shows a compact font label and the identifier label', () => {
  const m = mount([{ id: 10, ident: 'icon', font: 5 }, { id: 10, ident: 'unit', font: 13 }, { id: 6, ident: 'none', font: 31 }],
    { config: { defaultFont: 7 } });
  const fnt = (i) => m.root.querySelectorAll('.wl-row > .wl-main .wl-fnt')[i];
  const idt = (i) => m.root.querySelectorAll('.wl-row > .wl-main .wl-idt')[i];
  assert.strictEqual(fnt(0).textContent, 'M G');
  assert.strictEqual(fnt(1).textContent, '2XL L38');
  assert.strictEqual(fnt(2).textContent, 'XL B');      // Default shows the list default font (XL Bitham)
  assert.ok(fnt(2).classList.contains('wl-def'));
  assert.ok(!fnt(0).classList.contains('wl-def'));
  assert.deepStrictEqual([0, 1, 2].map((i) => idt(i).textContent), ['VI', 'VU', 'V']);
});

test('the summary of a bar shows its length x thickness, of an icon alone its Height, of a line graph its Size, instead of the font name', () => {
  const m = mount([{ id: 2, ident: 'none', font: 31, gfx: { kind: 'bar' } }, { id: 10, ident: 'none', font: 5, gfx: { kind: 'bar', horiz: true } },
    { id: 2, ident: 'iconly', font: 15, ih: 33 }, { id: 10, ident: 'icon', font: 31 }, { id: 2, ident: 'iconly', font: 15 }], { config: { defaultFont: 7 } });
  const fnt = (i) => m.root.querySelectorAll('.wl-row > .wl-main .wl-fnt')[i];
  assert.deepStrictEqual([0, 1, 2, 3].map((i) => fnt(i).textContent.trim()).slice(0, 3), ['25×15', '35×11', '33'], 'a vertical bar: 25 x 15 (the default icon-only battery); a horizontal one: 35 x 11');
  assert.strictEqual(fnt(0).title, 'Length × thickness: 25 × 15');
  assert.strictEqual(fnt(2).title, 'Height: 33', 'an icon alone shows its Height');
  assert.strictEqual(fnt(4).textContent.trim(), '25', 'the default Height, whatever its font');
  assert.ok(fnt(4).classList.contains('wl-def'));
  assert.strictEqual(fnt(3).textContent, 'XL B', 'a number with an icon keeps the font label');
});

test('Bluetooth (38) has a font and an identifier label, Empty a font but no identifier', () => {
  const m = mount([w(38), w(0, 3)]);
  const main = (i) => m.rows()[i].querySelector('.wl-main');
  assert.ok(!main(0).querySelector('.wl-fnt').classList.contains('wl-ph'));
  assert.ok(!main(0).querySelector('.wl-idt').classList.contains('wl-ph'));
  assert.ok(!main(1).querySelector('.wl-fnt').classList.contains('wl-ph'));
  assert.ok(main(1).querySelector('.wl-idt').classList.contains('wl-ph'));
});

test('plugin rows read "CATEGORY Reading · instance"; single-instance items omit the instance', () => {
  const phone = { plugin: 'phone-uuid', category: 'phone', item: 'phone_state', property: 'battery_level', shape: 'n' };
  const m = mount([plug(TEMP), plug(Object.assign({}, TEMP, { instanceId: 'u-hki', property: 'high' })),
    plug(Object.assign({}, TEMP, { instanceId: undefined })), plug(phone)], { catalogue: SAMPLE_CATALOGUE });
  assert.deepStrictEqual([0, 1, 2, 3].map((i) => m.label(i)), [
    'WEATHER Temperature · Jyväskylä', 'WEATHER High · Helsinki',
    'WEATHER Temperature · Jyväskylä',          // no instanceId = the first instance
    'PHONE Battery level']);
});

test('an unnamed instance is labelled 1st / 2nd / ...', () => {
  const cat = JSON.parse(JSON.stringify(SAMPLE_CATALOGUE));
  cat.c[0].p[0].i[0].n = [{ i: 'a', n: '' }, { i: 'b', n: '' }];
  const m = mount([plug(Object.assign({}, TEMP, { instanceId: 'b' }))], { catalogue: cat });
  assert.strictEqual(m.label(0), 'WEATHER Temperature · 2nd');
});

test('without a catalogue a saved plugin row keeps its stored label', () => {
  const sel = Object.assign({}, TEMP, { label: 'WEATHER Temperature · Jyväskylä' });
  const m = mount([plug(sel), plug({ category: 'phone', item: 'x', property: 'battery_level', shape: 'n' })]);
  assert.strictEqual(m.label(0), 'WEATHER Temperature · Jyväskylä');
  assert.strictEqual(m.label(1), 'PHONE Battery level');
  // a catalogue without the plugin keeps the snapshot too
  const m2 = mount([plug(sel)], { catalogue: { v: 2, c: [] } });
  assert.strictEqual(m2.label(0), 'WEATHER Temperature · Jyväskylä');
});

test('the stored value: plugin rows keep their selection, with a refreshed label snapshot', () => {
  const m = mount([plug(TEMP, 'unit', 5), w(10)], { catalogue: SAMPLE_CATALOGUE });
  const v = m.value();
  assert.strictEqual(v[0].id, 'p');
  assert.deepStrictEqual(v[0].sel, Object.assign({}, TEMP, { label: 'WEATHER Temperature · Jyväskylä' }));
  assert.strictEqual(v[0].font, 5);
  assert.strictEqual(v[0].ident, 'unit');
  assert.deepStrictEqual(v[1], { id: 10, ident: 'icon', font: 31 });
  // and it round-trips unchanged through set/get
  const m2 = mount(v, { catalogue: SAMPLE_CATALOGUE });
  assert.deepStrictEqual(m2.value(), v);
});

test('an unusable plugin row (no category / item / property) loads as Empty', () => {
  const m = mount([{ id: 'p', sel: { category: 'x' }, ident: 'unit', font: 31 }, { id: 'p', ident: 'unit', font: 31 }]);
  assert.deepStrictEqual(m.value().map((e) => e.id), [0, 0]);
});

test('tapping the label opens the dialog; Cancel and the backdrop change nothing', () => {
  const m = mount([w(10)]);
  const d = m.open(0);
  assert.ok(d, 'dialog open');
  assert.strictEqual(m.doc.querySelectorAll('.wd-overlay').length, 1);
  m.sum(0).click();                                   // a second open is ignored
  assert.strictEqual(m.doc.querySelectorAll('.wd-overlay').length, 1);
  d.pick('TIME digital');
  d.cancel();
  assert.strictEqual(m.doc.querySelector('.wd-overlay'), null);
  assert.deepStrictEqual(m.value(), [w(10)]);
  const d2 = m.open(0);
  d2.pick('TIME digital');
  d2.backdrop();
  assert.strictEqual(m.doc.querySelector('.wd-overlay'), null);
  assert.deepStrictEqual(m.value(), [w(10)]);
  assert.strictEqual(m.changes.n, 0);
});

test('Done applies the choice (native), keeps the font, and fires a change', () => {
  const m = mount([{ id: 10, ident: 'icon', font: 5 }]);
  const d = m.open(0);
  d.pick('TIME digital');
  d.done().click();
  assert.deepStrictEqual(m.value(), [{ id: 35, ident: 'unit', font: 5 }]);
  assert.strictEqual(m.label(0), 'TIME digital');
  assert.strictEqual(m.changes.n, 1);
});

test('a freshly chosen widget starts in its first mode: unit where it has no icon, else icon', () => {
  const m = mount([w(10)]);
  let d = m.open(0);
  d.pick('DATE week number'); d.done().click();
  assert.deepStrictEqual(m.value()[0], { id: 6, ident: 'unit', font: 31 });
  d = m.open(0);
  d.pick('HEALTH heart rate'); d.done().click();
  assert.deepStrictEqual(m.value()[0], { id: 12, ident: 'icon', font: 31 });
});

test('a plugin choice from the dialog is stored as {id:"p", sel}', () => {
  const m = mount([w(10)], { catalogue: SAMPLE_CATALOGUE });
  const d = m.open(0);
  d.pick('WEATHER Weather: location');
  d.tap('wmode', 'Name');
  d.tap('which', 'Helsinki');
  d.tap('reading', 'High');
  d.tap('font', 'M Gothic (default)');
  d.done().click();
  const v = m.value();
  assert.deepStrictEqual(v, [{ id: 'p', ident: 'unit', font: 31, sel: {
    plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-hki', instanceIdx: 1, property: 'high', shape: 'n',
    label: 'WEATHER High · Helsinki' } }]);
  assert.strictEqual(m.label(0), 'WEATHER High · Helsinki');
});

test('"+ Add widget" adds an Empty row and opens the dialog on it', () => {
  const m = mount([w(10)]);
  m.root.querySelector('.wl-add').click();
  assert.strictEqual(m.rows().length, 2);
  const d = m.dom.window.document.querySelector('.wd-overlay');
  assert.ok(d, 'dialog opened');
  assert.deepStrictEqual(m.value()[1], { id: 0, ident: 'icon', font: 31 });
  const dd = require('./widget_list_harness').dialogOf(m.doc);
  assert.deepStrictEqual(dd.current(), ['EMPTY']);
  dd.pick('DATE d.m.'); dd.done().click();
  assert.strictEqual(m.value()[1].id, 26);
});

test('"+ Add widget" is hidden at the 16-row cap', () => {
  const m = mount(Array.from({ length: 16 }, () => w(10)));
  assert.strictEqual(m.rows().length, 16);
  assert.strictEqual(m.root.querySelector('.wl-add').style.display, 'none');
  const m2 = mount(Array.from({ length: 15 }, () => w(10)));
  assert.notStrictEqual(m2.root.querySelector('.wl-add').style.display, 'none');
});

test('up / down / remove reorder the model; first up and last down are disabled', () => {
  const m = mount([w(10), w(12), w(2)]);
  const btn = (i, c) => m.rows()[i].querySelector('.' + c);
  assert.ok(btn(0, 'wl-up').disabled && btn(2, 'wl-down').disabled);
  btn(2, 'wl-up').click();
  assert.deepStrictEqual(m.value().map((e) => e.id), [10, 2, 12]);
  btn(0, 'wl-down').click();
  assert.deepStrictEqual(m.value().map((e) => e.id), [2, 10, 12]);
  btn(1, 'wl-del').click();
  assert.deepStrictEqual(m.value().map((e) => e.id), [2, 12]);
});

// ---------------------------------------------------------------- rotating groups

test('rotating group: header summary, interval select, members open the dialog without Empty/Rotating', () => {
  const m = mount([{ group: 'rotate', interval: 4, members: [wid(9, 'icon'), wid(6, 'unit')] }]);
  assert.strictEqual(m.label(0), '🔁 Take turns');
  assert.strictEqual(m.root.querySelector('.wl-int').value, '4');
  const mems = m.root.querySelectorAll('.wl-mem');
  assert.strictEqual(mems.length, 2);
  mems.forEach((mem) => {
    const kids = Array.from(mem.querySelector('.wl-mmain').children).map((c) => c.className.split(' ')[0]);
    assert.deepStrictEqual(kids, ['wl-sum', 'wl-mup', 'wl-mdown', 'wl-mdel']);
  });
  const d = m.openMember(0, 1);
  const items = d.items();
  assert.ok(items.indexOf('EMPTY') === -1 && items.indexOf('▦ Group') === -1);
  assert.deepStrictEqual(d.current(), ['DATE']);
  assert.deepStrictEqual(d.on('nreading'), ['week number']);
  d.pick('HEALTH steps'); d.done().click();
  assert.deepStrictEqual(m.value()[0].members[1], { id: 10, ident: 'icon', font: 31 });
});

test('the group header dialog offers Empty and Rotating; a plain choice replaces the group, Rotating keeps it', () => {
  const g = { group: 'rotate', interval: 3, members: [wid(9, 'icon'), wid(6, 'unit')] };
  const m = mount([g]);
  let d = m.open(0);
  assert.deepStrictEqual(d.current(), ['▦ Group']);
  assert.ok(d.items().indexOf('EMPTY') !== -1);
  d.pick('▦ Group'); d.done().click();
  assert.deepStrictEqual(m.value(), [g]);
  d = m.open(0);
  d.pick('DATE wkday'); d.done().click();
  assert.deepStrictEqual(m.value(), [{ id: 32, ident: 'icon', font: 31 }]);
});

test('choosing Rotating on a plain row seeds a two-member group with the default interval', () => {
  const m = mount([w(10)]);
  const d = m.open(0);
  d.pick('▦ Group'); d.done().click();
  const v = m.value();
  assert.strictEqual(v[0].group, 'rotate');
  assert.strictEqual(v[0].rotating, undefined, 'no compatibility marker');
  assert.strictEqual(v[0].interval, 3);
  assert.strictEqual(v[0].members.length, 2);
  assert.strictEqual(m.rows()[0].querySelectorAll('.wl-mem').length, 2);
});

test('a rotating interval of 5 s (code 0) is kept, not coerced to the default', () => {
  const m = mount([{ group: 'rotate', interval: 3, members: [w(10), w(12)] }]);
  const sel = m.root.querySelector('.wl-int');
  sel.value = '0';
  sel.dispatchEvent(new (m.dom.window.Event)('change', { bubbles: true }));
  assert.strictEqual(m.value()[0].interval, 0);
});

test('add / delete members; deleting down to one collapses the group to a plain widget', () => {
  const m = mount([{ group: 'rotate', interval: 3, members: [w(10), w(12)] }]);
  m.root.querySelector('.wl-madd').click();
  assert.strictEqual(m.value()[0].members.length, 3);
  assert.strictEqual(m.value()[0].members[2].id, 12, 'the new member is a copy of the one before it');
  m.root.querySelectorAll('.wl-mdel')[2].click();
  m.root.querySelectorAll('.wl-mdel')[1].click();
  assert.deepStrictEqual(m.value(), [{ id: 10, ident: 'icon', font: 31 }]);
  assert.strictEqual(m.root.querySelectorAll('.wl-group').length, 0);
});

test('members can be plugin rows; their selections show in the member summary', () => {
  const m = mount([{ rotating: true, interval: 3, members: [plug(TEMP), w(10)] }], { catalogue: SAMPLE_CATALOGUE });
  assert.strictEqual(m.root.querySelector('.wl-mem .wl-lbl').textContent, 'WEATHER Temperature · Jyväskylä');
  assert.strictEqual(m.value()[0].members[0].id, 'p');
});

test('rotating members with Empty are still dropped by the encoder', () => {
  const g = { rotating: true, interval: 3, members: [w(0, 5), w(10), w(12)] };
  assert.deepStrictEqual(widgetListToPayload([g]), [255, 2, 3, 10, 31, 12, 31]);
});

// ------------------------------------------------------- stored values and legacy forms

test('legacy stored values load: hide -> none, otherwise icon', () => {
  const m = mount([{ id: 12, hide: true, font: 31 }, { id: 10, hide: false, font: 31 }, 34]);
  assert.deepStrictEqual(m.value().map((e) => e.ident), ['none', 'icon', 'none']);
});

test('a saved retired Battery % (39) loads as battery (2) in unit mode, never as "Unknown #39"', () => {
  const m = mount([{ id: 39, ident: 'icon', font: 31 }, { id: 39, ident: 'none', font: 5 }]);
  assert.deepStrictEqual(m.value(), [{ id: 2, ident: 'unit', font: 31 }, { id: 2, ident: 'none', font: 5 }]);
  assert.ok(!/Unknown #/.test(m.root.innerHTML));
});

test('the dialog no longer offers the retired icons (36, 37) nor any native weather widget; the merged battery does', () => {
  assert.strictEqual(STATIC_WIDGETS.find((o) => o.id === 37), undefined);
  assert.strictEqual(STATIC_WIDGETS.find((o) => o.id === 36), undefined);
  const items = mount([w(9)]).open(0).items();
  assert.ok(items.indexOf('BATTERY percentage') !== -1, 'battery has only the percentage: a plain entry, no days left');
  assert.ok(!items.some((l) => /days left/.test(l)));
  assert.ok(!items.some((l) => /^WEATHER (condition|forecast|UV|max rain)/.test(l)));
});

test('saved legacy battery icon (36) loads as 2 in icon-only mode, font kept', () => {
  const m = mount([{ id: 36, ident: 'icon', font: 31 }, { id: 36, ident: 'unit', font: 5 },
    { rotating: true, interval: 3, members: [{ id: 36, ident: 'unit', font: 4 }, w(10)] }]);
  const v = m.value();
  assert.deepStrictEqual(v[0], { id: 2, ident: 'iconly', font: 31 });
  assert.deepStrictEqual(v[1], { id: 2, ident: 'iconly', font: 5 });
  assert.deepStrictEqual(v[2].members[0], { id: 2, ident: 'iconly', font: 4 });
  assert.ok(!/Unknown #/.test(m.root.innerHTML));
  assert.deepStrictEqual(mount(v).value(), v, 'idempotent');
});

const WSEL = (property, shape, extra) => Object.assign({ plugin: WEATHER, category: 'weather', item: 'location', property, shape }, extra || {});

test('saved 1.x weather widgets load as rows bound to the Weather plugin (the config page side of the migration)', () => {
  const m = mount([
    { id: 7, ident: 'icon', font: 31 }, { id: 7, ident: 'none', font: 5 }, { id: 7, ident: 'iconly', font: 6 },
    { id: 37, ident: 'icon', font: 4 }, { id: 8, ident: 'unit', font: 31 }, { id: 13, ident: 'none', font: 31 },
    { id: 44, ident: 'unit', font: 31 }, { id: 40, ident: 'unit', font: 3 }, { id: 43, ident: 'unit', font: 31 },
    { rotating: true, interval: 3, members: [{ id: 7, ident: 'unit', font: 4 }, { id: 37, ident: 'icon', font: 4 }, w(10)] }]);
  const v = m.value();
  const row = (sel, ident, font) => ({ id: 'p', sel, ident, font });
  assert.deepStrictEqual(v[0], row(WSEL('temperature', 'n', { iconProperty: 'condition', label: 'WEATHER Temperature' }), 'icon', 31));
  assert.deepStrictEqual(v[1], row(WSEL('temperature', 'n', { iconProperty: 'condition', label: 'WEATHER Temperature' }), 'none', 5));
  // an icon reading has no identifier choice: the config page stores 'icon' (shown as I), the same bytes as iconly
  assert.deepStrictEqual(v[2], row(WSEL('condition', 'i', { label: 'WEATHER Condition' }), 'icon', 6));
  assert.deepStrictEqual(v[3], row(WSEL('condition', 'i', { label: 'WEATHER Condition' }), 'icon', 4));
  assert.deepStrictEqual(v[4], row(WSEL('low', 'n', { property2: 'high', label: 'WEATHER Low/High' }), 'unit', 31));
  assert.deepStrictEqual(v[5], row(WSEL('uv_index', 'n', { label: 'WEATHER UV index' }), 'none', 31));
  assert.deepStrictEqual(v[6], row({ category: 'weather', item: 'location', property: 'hourly_precipitation_amount', shape: 's',
    stat: { fn: 'hi', hours: 12 }, label: 'STAT hi rain 12 h' }, 'unit', 31));
  assert.deepStrictEqual(v[7], { id: 0, ident: 'icon', font: 3 }, 'max rain 1 h: no successor -> EMPTY');
  assert.deepStrictEqual(v[8], { id: 0, ident: 'icon', font: 31 }, 'max rain 9 h: no successor -> EMPTY');
  assert.deepStrictEqual(v[9].members[0], row(WSEL('temperature', 'n', { iconProperty: 'condition', label: 'WEATHER Temperature' }), 'unit', 4));
  assert.deepStrictEqual(v[9].members[1], row(WSEL('condition', 'i', { label: 'WEATHER Condition' }), 'icon', 4));
  assert.strictEqual(m.label(0), 'WEATHER Temperature');   // no catalogue: the snapshot
  assert.strictEqual(m.label(6), 'STAT hi rain 12 h');
  assert.strictEqual(mount([{ id: 7, ident: 'icon', font: 31 }], { catalogue: SAMPLE_CATALOGUE }).label(0),
    'WEATHER Temperature · Jyväskylä');   // with one: the first instance
  assert.ok(!/Unknown #/.test(m.root.innerHTML));
  assert.deepStrictEqual(mount(v).value(), v, 'idempotent');
});

test('a hidden legacy flat weather id (7 | 0x20) migrates to the temperature in value-only mode', () => {
  const m = mount([7 | 0x20, 13]);
  const v = m.value();
  assert.strictEqual(v[0].sel.property, 'temperature');
  assert.strictEqual(v[0].ident, 'none');
  assert.strictEqual(v[1].sel.property, 'uv_index');
});

test('touch drags inside an open dropdown list: followed while it scrolls, passed on to the detail when it fits', () => {
  const m = mount([{ id: 'p', sel: { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' }, ident: 'unit', font: 31 }],
    { catalogue: SAMPLE_CATALOGUE });
  const d = m.open(0);
  d.ddField('font').click();
  const dl = d.overlay.querySelector('.wd-dd-list');
  const detail = d.overlay.querySelector('.wd-detail');
  const set = (el, props) => Object.keys(props).forEach((k) => Object.defineProperty(el, k, { value: props[k], configurable: true }));
  set(dl, { scrollHeight: 600, clientHeight: 256, scrollTop: 100 });
  set(detail, { scrollHeight: 900, clientHeight: 300, scrollTop: 0 });
  touch(dl, 'touchstart', 100);
  assert.ok(!touch(dl, 'touchmove', 60).defaultPrevented, 'the open list scrolls up');
  touch(dl, 'touchstart', 100);
  assert.ok(!touch(dl, 'touchmove', 140).defaultPrevented, 'and down');
  set(dl, { scrollHeight: 256, clientHeight: 256, scrollTop: 0 });
  touch(dl, 'touchstart', 100);
  assert.ok(!touch(dl, 'touchmove', 60).defaultPrevented, 'a list that fits passes the drag to the scrollable detail');
});
test('an opened dropdown scrolls its list so the selected item is in the middle', () => {
  const m = mount([{ id: 'p', sel: { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' }, ident: 'unit', font: 12 }],
    { catalogue: SAMPLE_CATALOGUE });
  const d = m.open(0);
  const proto = d.overlay.ownerDocument.defaultView.HTMLElement.prototype;
  const dOff = Object.getOwnPropertyDescriptor(proto, 'offsetTop'), dH = Object.getOwnPropertyDescriptor(proto, 'offsetHeight'), dC = Object.getOwnPropertyDescriptor(proto, 'clientHeight');
  Object.defineProperty(proto, 'offsetHeight', { configurable: true, get() { return this.classList.contains('wd-opt') ? 32 : 0; } });
  Object.defineProperty(proto, 'clientHeight', { configurable: true, get() { return this.classList.contains('wd-dd-list') ? 256 : 0; } });
  Object.defineProperty(proto, 'offsetTop', { configurable: true, get() {
    const p = this.parentNode; return this.classList.contains('wd-opt') ? Array.prototype.indexOf.call(p.children, this) * 32 : 0; } });
  try {
    d.ddField('font').click();
    const dl = d.overlay.querySelector('.wd-dd-list');
    const cur = dl.querySelector('.wd-sel');
    const idx = Array.prototype.indexOf.call(dl.children, cur);
    assert.ok(idx > 4, 'a selected item well down the list');
    assert.strictEqual(dl.scrollTop, idx * 32 + 16 - 128, 'its middle is the middle of the list');
  } finally {
    [['offsetTop', dOff], ['offsetHeight', dH], ['clientHeight', dC]].forEach(([k, desc]) => { if (desc) { Object.defineProperty(proto, k, desc); } else { delete proto[k]; } });
  }
});
test('the preset row (a statistic without a plugin) opens its dialog without chips for readings, is "available" and marks the preset entry', () => {
  const m = mount([{ id: 'p', sel: { category: 'weather', item: 'location', property: 'hourly_precipitation', shape: 's',
    stat: { fn: 'hi', hours: 12 } }, ident: 'unit', font: 31 }]);
  assert.strictEqual(m.label(0), 'STAT hi rain 12 h');
  const d = m.open(0);
  assert.deepStrictEqual(d.current(), ['STAT hi rain 12 h'], 'the fixed preset entry is the marked one');
  assert.deepStrictEqual(d.allRowKeys(), ['font', 'ident','rvunit', 'dp', 'header', 'aop', 'refresh', 'trim'], 'only Font, Beside value, the number format, Header, the Alarm condition, and MORE');
  assert.ok(!/not available/.test(d.note()));
  assert.deepStrictEqual(d.chips('ident'), ['Unit', 'Custom text', 'Nothing']);
  d.done().click();
  assert.strictEqual(m.value()[0].sel.stat.hours, 12);
});

test('an unknown id is labelled "Unknown #N"', () => {
  const m = mount([{ id: 99, ident: 'icon', font: 31 }]);
  assert.ok(/Unknown #99/.test(m.root.innerHTML));
});

test('1.x electricity / crypto / currency widgets and rows of Aika\'s former plugin load as Empty (font kept); other plugins\' rows stay', () => {
  const aikaRow = { id: 'p', sel: { plugin: AIKA, category: 'finance', item: 'crypto', instanceId: '200', property: 'price', shape: 'n' }, ident: 'unit', font: 7 };
  const finRow = { id: 'p', sel: { plugin: 'x', category: 'finance', item: 'crypto', instanceId: '200', property: 'price', shape: 'n' }, ident: 'unit', font: 9 };
  const m = mount([{ id: 14, ident: 'unit', font: 31 }, { id: 18, ident: 'unit', font: 5 }, { id: 200, ident: 'unit', font: 6 },
    { id: 216, ident: 'none', font: 31 }, { id: 16, ident: 'unit', font: 31 }, aikaRow, finRow, { id: 10, ident: 'icon', font: 31 }]);
  const v = m.value();
  assert.deepStrictEqual(v.map((e) => e.id), [0, 0, 0, 0, 0, 0, 'p', 10]);
  assert.deepStrictEqual(v.slice(0, 6).map((e) => e.font), [31, 5, 6, 31, 31, 7]);
  assert.strictEqual(v[6].sel.plugin, 'x');
  assert.strictEqual(v[6].font, 9);
});

// -------------------------------------------------- 1.x plugin rows (id 144+n) migration

test('a 1.x plugin row (id 144+n) becomes the plugin row of the saved selection n (catalogue `l`)', () => {
  const cat = Object.assign({}, SAMPLE_CATALOGUE, { l: [
    { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-hki', property: 'temperature' },
    null,
    { plugin: WEATHER, category: 'weather', item: 'location', property: 'condition', shape: 'icon' }] });
  const m = mount([{ id: 144, ident: 'unit', font: 5 }, { id: 146, ident: 'icon', font: 31 }, { id: 145, ident: 'unit', font: 31 },
    { rotating: true, interval: 3, members: [{ id: 144, ident: 'none', font: 31 }, w(10)] }], { catalogue: cat });
  const v = m.value();
  assert.strictEqual(v[0].id, 'p');
  assert.strictEqual(v[0].sel.instanceId, 'u-hki');
  assert.strictEqual(v[0].font, 5);
  assert.strictEqual(v[1].sel.shape, 'i');
  assert.strictEqual(v[2].id, 0, 'no selection for slot 1 -> Empty');
  assert.strictEqual(v[3].members[0].id, 'p');
  assert.strictEqual(m.label(0), 'WEATHER Temperature · Helsinki');
});

test('a 1.x plugin row without any saved selection is Empty, never "Unknown #144"', () => {
  const m = mount([{ id: 144, ident: 'unit', font: 31 }, 150]);
  assert.deepStrictEqual(m.value().map((e) => e.id), [0, 0]);
  assert.ok(!/Unknown #|PLUGIN #/.test(m.root.innerHTML));
});

// ------------------------------------------------------------------ payload

test('every native option still encodes in the payload', () => {
  STATIC_WIDGETS.forEach((o) => {
    if (o.id === 0 || o.id === 255) { return; }
    const m = mount([wid(o.id, 'icon')]);
    const v = m.value();
    assert.strictEqual(v[0].id, o.id);
    assert.strictEqual(widgetListToPayload(v).length, 2);
    const modes = identModes(o.id);
    assert.ok(modes.length === 0 || modes.indexOf(v[0].ident) !== -1 || v[0].ident === 'none');
  });
});

// ---- dialog chrome: footer buttons and no scrolling of the page behind

test('Cancel and Done are in a footer at the bottom of the sheet; the header holds only the title', () => {
  const m = mount([w(10)]);
  const d = m.open(0);
  const sheet = d.overlay.querySelector('.wd-sheet');
  const kids = Array.from(sheet.children).map((e) => e.className);
  assert.strictEqual(kids[kids.length - 1], 'wd-foot', 'the footer is the last child');
  assert.deepStrictEqual(Array.from(sheet.querySelector('.wd-foot .wd-btns').children).map((e) => e.textContent), ['Cancel', 'Done']);
  assert.ok(sheet.querySelector('.wd-foot > .wd-note'), 'the status note is in the footer, outside the scrolling pane');
  assert.strictEqual(sheet.querySelector('.wd-detail .wd-note'), null);
  assert.strictEqual(sheet.querySelector('.wd-head button'), null);
  assert.strictEqual(sheet.querySelector('.wd-head .wd-title').textContent, 'Center · 1');
  d.cancel();
});

function touch(target, type, y) {
  const ev = new (target.ownerDocument.defaultView.Event)(type, { bubbles: true, cancelable: true });
  ev.touches = [{ clientY: y }];
  target.dispatchEvent(ev);
  return ev;
}

test('while the dialog is open the page is pinned and its scroll position is restored on Cancel, Done and the backdrop', () => {
  ['cancel', 'done', 'backdrop'].forEach((how) => {
    const m = mount([w(10)]);
    const win = m.dom.window;
    Object.defineProperty(win, 'pageYOffset', { value: 420, configurable: true });
    const scrolled = [];
    win.scrollTo = (x, y) => { scrolled.push([x, y]); };
    m.doc.body.style.overflow = 'auto';             // a pre-existing inline value comes back, not just ''
    const d = m.open(0);
    const b = m.doc.body.style;
    assert.strictEqual(b.position, 'fixed');
    assert.strictEqual(b.top, '-420px');
    assert.strictEqual(b.overflow, 'hidden');
    assert.strictEqual(m.doc.documentElement.style.overflow, 'hidden');
    if (how === 'done') { d.done().click(); } else if (how === 'cancel') { d.cancel(); } else { d.backdrop(); }
    assert.strictEqual(b.position, '');
    assert.strictEqual(b.top, '');
    assert.strictEqual(b.width, '');
    assert.strictEqual(b.overflow, 'auto');
    assert.strictEqual(m.doc.documentElement.style.overflow, '');
    assert.deepStrictEqual(scrolled, [[0, 420]], how);
  });
});

test('touch drags outside a scroller, or past its ends, are cancelled; drags a scroller can follow are not', () => {
  const m = mount([w(10)]);
  const d = m.open(0);
  const list = d.overlay.querySelector('.wd-list');
  const foot = d.overlay.querySelector('.wd-foot');
  const set = (el, props) => Object.keys(props).forEach((k) => Object.defineProperty(el, k, { value: props[k], configurable: true }));
  assert.ok(touch(foot, 'touchstart', 100) && touch(foot, 'touchmove', 140).defaultPrevented, 'the footer is not a scroller');
  set(list, { scrollHeight: 1000, clientHeight: 300, scrollTop: 0 });
  touch(list, 'touchstart', 100);
  assert.ok(touch(list, 'touchmove', 140).defaultPrevented, 'dragging down at the top would chain to the page');
  touch(list, 'touchstart', 100);
  assert.ok(!touch(list, 'touchmove', 60).defaultPrevented, 'dragging up at the top scrolls the list');
  set(list, { scrollTop: 700 });
  touch(list, 'touchstart', 100);
  assert.ok(touch(list, 'touchmove', 60).defaultPrevented, 'dragging up at the bottom would chain to the page');
  touch(list, 'touchstart', 100);
  assert.ok(!touch(list, 'touchmove', 140).defaultPrevented, 'dragging down at the bottom scrolls the list');
  set(list, { scrollHeight: 300, clientHeight: 300, scrollTop: 0 });
  touch(list, 'touchstart', 100);
  assert.ok(touch(list, 'touchmove', 60).defaultPrevented, 'a list that fits does not scroll');
  d.cancel();
  assert.ok(!touch(list, 'touchmove', 60).defaultPrevented, 'no handler after close');
});
