// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// What a widget row shows on the config page's face preview (src/ts/face_values.ts, mirroring
// src/c/widgets.c) and the phone-side bake of the last plugin values (plugin_last_values.ts).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const fv = require('../src/pkjs/face_values');
const dlg = require('../src/pkjs/config_widget_dialog');
const { bakeLastValues } = require('../src/pkjs/plugin_last_values');
const { packPluginData } = require('../src/pkjs/plugins_parse');

const faceValue = fv.faceValue;
const NOW = new Date(2026, 6, 4, 14, 5, 9);            // Sat 4 Jul 2026 14:05:09 local, ISO week 27
const O24 = { hour12: false, lang: 0, decimalSeparator: '.', altTzOffset: 0, altName: 'ALT' };
const O12 = Object.assign({}, O24, { hour12: true });
const row = (id, ident, font) => ({ id, ident: ident || 'icon', font: font === undefined ? 31 : font });
const show = (id, ident, opts, now) => faceValue(row(id, ident), now || NOW, opts || O24, null);
const WEATHER = '00000000-0000-0000-0001-000000000002';

// ------------------------------------------------------------------ time

test('TIME digital: 24 h, no unit; 12 h with AM / PM unit', () => {
  assert.deepStrictEqual(show(35, 'unit'), { value: '14:05', unit: '', icon: null, sample: false, iconOnly: false, mode: 'unit' });
  const pm = show(35, 'unit', O12);
  assert.strictEqual(pm.value, '2:05'); assert.strictEqual(pm.unit, 'PM'); assert.strictEqual(pm.mode, 'unit');
  assert.strictEqual(show(35, 'unit', O12, new Date(2026, 6, 4, 0, 7)).value, '12:07');
  assert.strictEqual(show(35, 'unit', O12, new Date(2026, 6, 4, 0, 7)).unit, 'AM');
  assert.strictEqual(show(35, 'unit', O12, new Date(2026, 6, 4, 12, 0)).unit, 'PM');
  const small = new Date(2026, 6, 4, 7, 3);
  assert.strictEqual(show(35, 'none', O24, small).value, '7:03');
  // modes the widget has not got fall back like the watch: 'icon' -> the unit, 'iconly' -> nothing
  assert.strictEqual(show(35, 'icon', O12).unit, 'PM');
  assert.strictEqual(show(35, 'none', O12).unit, '');
  assert.strictEqual(show(35, 'iconly', O12).mode, 'none');
});

test('TIME alt time zone: UTC + offset, a / p suffix on a 12 h clock, the name as unit', () => {
  const t = new Date(Date.UTC(2026, 6, 4, 12, 0, 0));
  const o = (extra) => Object.assign({}, O24, extra);
  assert.strictEqual(show(3, 'none', o({ altTzOffset: 2 }), t).value, '14:00');
  assert.strictEqual(show(3, 'none', o({ altTzOffset: 3, hour12: true }), t).value, '3:00p');
  assert.strictEqual(show(3, 'none', o({ altTzOffset: -13, hour12: true }), t).value, '11:00p');
  assert.strictEqual(show(3, 'none', o({ altTzOffset: 12, hour12: true }), t).value, '12:00a');
  assert.strictEqual(show(3, 'none', o({ altTzOffset: 12 }), t).value, '0:00');
  assert.strictEqual(show(3, 'none', o({ altTzOffset: 14 }), t).value, '2:00');
  const u = show(3, 'unit', o({ altName: 'NYC' }), t);
  assert.strictEqual(u.unit, 'NYC'); assert.strictEqual(u.mode, 'unit');
  assert.strictEqual(show(3, 'icon', o({ altName: 'NYC' }), t).unit, 'NYC', 'no icon: the unit');
});

test('TIME seconds and swatch beats', () => {
  assert.strictEqual(show(5).value, ':09');
  assert.strictEqual(show(5, 'unit').unit, '');
  assert.strictEqual(show(11, 'icon', O24, new Date(Date.UTC(2026, 6, 4, 12, 0, 0))).value, '@542');
  assert.strictEqual(show(11, 'icon', O24, new Date(Date.UTC(2026, 6, 4, 23, 0, 0))).value, '@0');
  assert.strictEqual(show(11, 'icon', O24, new Date(Date.UTC(2026, 6, 4, 22, 59, 59))).value, '@1000');
});

// ------------------------------------------------------------------ date

test('DATE formats (English): every id', () => {
  const v = (id, now) => show(id, 'none', O24, now).value;
  assert.strictEqual(v(26), '4.7.');
  assert.strictEqual(v(27), '04.07.');
  assert.strictEqual(v(28), '04.07');
  assert.strictEqual(v(29), '4.7.2026');
  assert.strictEqual(v(30), 'Sat 04');
  assert.strictEqual(v(45), 'Sat 4');
  assert.strictEqual(v(31), 'Sat 4.7.');
  assert.strictEqual(v(32), 'Sat');
  assert.strictEqual(v(33), '04 Jul');
  assert.strictEqual(v(34), '2026-07-04');
  assert.strictEqual(v(46), '4 Jul');
  assert.strictEqual(v(47), '4 Sat');
  assert.strictEqual(v(48), '04 Sat');
  assert.strictEqual(v(49), '7/4');
  assert.strictEqual(v(50), '07/04');
  assert.strictEqual(v(51), '7/4/2026');
  assert.strictEqual(v(52), 'Jul 4');
  assert.strictEqual(v(53), 'Sat 7/4');
  assert.strictEqual(v(51, new Date(2026, 11, 28, 9)), '12/28/2026');
  assert.strictEqual(v(53, new Date(2026, 11, 25, 9)), 'Fri 12/25');
  assert.strictEqual(v(48, new Date(2026, 11, 25, 9)), '25 Fri');
  assert.strictEqual(v(30, new Date(2026, 11, 25, 9)), 'Fri 25');
  assert.strictEqual(v(34, new Date(2026, 0, 9, 9)), '2026-01-09');
  assert.strictEqual(show(30, 'icon').icon, null);
  assert.strictEqual(show(30, 'unit').unit, '');
});

test('DATE names follow the language with the watch case rule (first letter kept, the rest lowercased)', () => {
  const l = (lang, id) => show(id, 'none', Object.assign({}, O24, { lang }), NOW).value;
  assert.strictEqual(l(2, 32), 'Sa');                 // Deutsch
  assert.strictEqual(l(2, 33), '04 Jul');
  assert.strictEqual(l(20, 33), '04 Hei');            // Suomi
  assert.strictEqual(l(20, 32), 'La');
  assert.strictEqual(l(1, 33), '04 Jul');
  assert.strictEqual(l(3, 32), 'Sáb');                // Espanol: SÁB -> Sáb
  assert.strictEqual(l(9, 32), 'Σαβ');                // Greek ΣΑΒ
  assert.strictEqual(l(17, 32), 'Сб');                // Russian СБ
  assert.strictEqual(l(7, 33), '04 Čvc');             // Czech ČVC
  assert.strictEqual(l(13, 33), '04 Th7');
  assert.strictEqual(l(29, 32), '六');
  assert.strictEqual(l(99, 32), 'Sat', 'unknown language -> English');
  assert.strictEqual(l('20', 32), 'La', 'the select value is a string');
  assert.strictEqual(fv.faceValue({ id: 32, ident: 'none', font: 31 }, NOW, { lang: 17 }, null).value, 'Сб');
});

test('DATE week number: ISO week, the language word as unit', () => {
  assert.strictEqual(show(6, 'none').value, '27');
  assert.strictEqual(show(6, 'unit').unit, 'Wk');
  assert.strictEqual(show(6, 'icon').unit, 'Wk', 'no icon: the unit');
  assert.strictEqual(show(6, 'unit', Object.assign({}, O24, { lang: 2 })).unit, 'W');
  assert.strictEqual(show(6, 'none', O24, new Date(2026, 0, 1)).value, '01');
  assert.strictEqual(show(6, 'none', O24, new Date(2027, 0, 1)).value, '53');   // Fri 1 Jan 2027 belongs to 2026-W53
  assert.strictEqual(show(6, 'none', O24, new Date(2024, 11, 30)).value, '01');
});

test('language tables are the watch tables (src/c/languages.c)', () => {
  const c = fs.readFileSync(path.join(__dirname, '../src/c/languages.c'), 'utf8');
  const src = fs.readFileSync(path.join(__dirname, '../src/ts/face_values.ts'), 'utf8');
  const parse = (name) => {
    const m = c.match(new RegExp(name + '\\[[^=]*=\\s*\\{([\\s\\S]*?)\\n\\};'))[1];
    return (m.match(/\{[^{}]*\}/g) || []).map((r) => (r.match(/"[^"]*"/g) || []).map((s) => s.slice(1, -1)));
  };
  const ts = (name) => {
    const m = src.match(new RegExp('const ' + name + ': string\\[\\]\\[\\] = \\[([\\s\\S]*?)\\n\\];'))[1];
    return (m.match(/\[[^\[\]]*\]/g) || []).map((r) => (r.match(/'[^']*'/g) || []).map((s) => s.slice(1, -1)));
  };
  assert.deepStrictEqual(ts('DAY_NAMES'), parse('dayNames'));
  assert.deepStrictEqual(ts('MONTH_NAMES'), parse('monthNames'));
  const wk = c.match(/wordForWeek\[[^=]*=\s*\{([\s\S]*?)\n\};/)[1].match(/"[^"]*"/g).map((s) => s.slice(1, -1));
  const wkTs = src.match(/const WEEK_WORDS: string\[\] = \[([^\]]*)\];/)[1].match(/'[^']*'/g).map((s) => s.slice(1, -1));
  const td = c.match(/todayNames\[[^=]*=\s*\{([\s\S]*?)\n\};/)[1].match(/"[^"]*"/g).map((s) => s.slice(1, -1));
  const tdTs = src.match(/const TODAY_WORDS: string\[\] = \[([^\]]*)\];/)[1].match(/'[^']*'/g).map((s) => s.slice(1, -1));
  assert.strictEqual(td.length, 37);
  assert.deepStrictEqual(tdTs, td);
  assert.strictEqual(wk.length, 37);
  assert.deepStrictEqual(wkTs, wk);
});

// ------------------------------------------------------------------ watch-only samples

test('sample readings: values, units and icons per identifier mode', () => {
  const cases = [
    // id, value, unit, icon
    [10, '6.5k', 'steps', 'steps'],
    [21, '4.8', 'km', 'steps'],
    [12, '72', 'bpm', 'heart'],
    [9, '7.2', 'h', 'sleep'],
    [20, '1.6', 'h', 'deep_sleep'],
    [24, '7.2/1.6', 'h', 'sleep'],
    [25, '7.2', 'h', 'sleep_bar'],
    [2, '80', '%', 'battery'],
    [38, 'On', '', 'bt'],
  ];
  cases.forEach((c) => {
    const id = c[0];
    const icon = show(id, 'icon');
    assert.deepStrictEqual([icon.value, icon.unit, icon.icon, icon.sample, icon.iconOnly, icon.mode], [c[1], '', c[3], true, false, 'icon'], 'icon ' + id);
    const io = show(id, 'iconly');
    assert.deepStrictEqual([io.value, io.unit, io.icon, io.sample, io.iconOnly, io.mode], ['', '', c[3], true, true, 'icon'], 'iconly ' + id);
    const no = show(id, 'none');
    assert.deepStrictEqual([no.value, no.unit, no.icon, no.iconOnly, no.mode], [c[1], '', null, false, 'none'], 'none ' + id);
    const un = show(id, 'unit');
    if (id === 38) {   // the Bluetooth widget has no unit: 'unit' falls back to the rune
      assert.deepStrictEqual([un.unit, un.icon, un.mode], ['', 'bt', 'icon']);
    } else {
      assert.deepStrictEqual([un.value, un.unit, un.icon, un.mode], [c[1], c[2], null, 'unit'], 'unit ' + id);
    }
  });
});

test('sample readings use the decimal separator; steps thresholds; the sleep bar share', () => {
  const comma = Object.assign({}, O24, { decimalSeparator: ',' });
  assert.strictEqual(show(10, 'none', comma).value, '6,5k');
  assert.strictEqual(show(21, 'none', comma).value, '4,8');
  assert.strictEqual(show(9, 'none', comma).value, '7,2');
  assert.strictEqual(show(24, 'none', comma).value, '7,2/1,6');
  assert.strictEqual(show(22, 'none', comma).value, '', 'the retired days-left id shows nothing');
  assert.strictEqual(show(2, 'none', comma).value, '80');
  assert.strictEqual(show(25, 'icon').bar.toFixed(3), '0.222');
  assert.strictEqual(show(25, 'none').bar, undefined);
  assert.strictEqual(show(9, 'icon').bar, undefined);
});

test('Empty, unknown ids and rotating groups', () => {
  const e = show(0);
  assert.strictEqual(e.empty, true); assert.strictEqual(e.value, ''); assert.strictEqual(e.icon, null);
  assert.strictEqual(show(999).empty, true);
  assert.strictEqual(faceValue(null, NOW, O24, null).empty, true);
  const g = { rotating: true, interval: 3, members: [row(35, 'none'), row(30, 'none')] };
  assert.strictEqual(faceValue(g, NOW, O24, null).value, '14:05', 'a rotating group shows its first member');
  assert.strictEqual(faceValue({ rotating: true, members: [] }, NOW, O24, null).empty, true);
  assert.strictEqual(faceValue(row(2, 'hide'), NOW, O24, null).mode, 'icon', 'unknown ident -> icon');
});

// ------------------------------------------------------------------ plugin rows

const TEMP = { plugin: WEATHER, category: 'weather', item: 'location', instanceId: 'u-jkl', property: 'temperature', shape: 'n' };
const COND = { plugin: WEATHER, category: 'weather', item: 'location', property: 'condition', shape: 'i' };
const prow = (sel, ident, font) => ({ id: 'p', sel, ident: ident || 'unit', font: font === undefined ? 31 : font });
const catOf = (rows) => { const lv = {}; rows.forEach((r) => { lv[fv.faceSelKey(r[0], r[2])] = r[1]; }); return { v: 2, c: [], lv }; };

test('plugin row: a number with its unit; missing value -> "--"; no catalogue -> "--"', () => {
  const r = prow(TEMP, 'unit');
  const cat = catOf([[r, { value: '21', unit: '°C' }]]);
  const v = faceValue(r, NOW, O24, cat);
  assert.deepStrictEqual([v.value, v.unit, v.icon, v.mode, v.sample], ['21', '°C', null, 'unit', false]);
  assert.strictEqual(faceValue(prow(TEMP, 'none'), NOW, O24, cat).unit, '');
  const other = prow(Object.assign({}, TEMP, { instanceId: 'u-hki' }), 'unit');
  assert.deepStrictEqual([faceValue(other, NOW, O24, cat).value, faceValue(other, NOW, O24, cat).unit], ['--', '']);
  assert.strictEqual(faceValue(r, NOW, O24, null).value, '--');
  assert.strictEqual(faceValue(r, NOW, O24, { v: 2, c: [] }).value, '--');
  assert.strictEqual(faceValue({ id: 'p', ident: 'unit', font: 31 }, NOW, O24, cat).value, '--');
  const noData = catOf([[r, { value: '--', unit: '' }]]);
  assert.strictEqual(faceValue(r, NOW, O24, noData).value, '--');
  assert.strictEqual(faceValue(r, NOW, O24, catOf([[r, { value: '--', unit: 'x' }]])).unit, '', 'no data: no unit');
});

test('plugin row: a fraction unit is drawn stacked', () => {
  const r = prow(TEMP, 'unit');
  const v = faceValue(r, NOW, O24, catOf([[r, { value: '5,1', unit: 'c/kWh' }]]));
  assert.strictEqual(v.unit, '');
  assert.deepStrictEqual(v.fraction, { num: 'c', den: 'kWh' });
  const half = faceValue(r, NOW, O24, catOf([[r, { value: '5', unit: '/kWh' }]]));
  assert.strictEqual(half.unit, '/kWh'); assert.strictEqual(half.fraction, undefined);
});

test('plugin row: a multi-token unit (0x1e): fractions and plain text side by side; without a fraction one line of text', () => {
  const r = prow(TEMP, 'unit');
  const two = faceValue(r, NOW, O24, catOf([[r, { value: '5', unit: 'mm/h\x1ehi/12h' }]]));
  assert.strictEqual(two.unit, ''); assert.strictEqual(two.fraction, undefined);
  assert.deepStrictEqual(two.tokens, [{ top: 'mm', bot: 'h', frac: true }, { top: 'hi', bot: '12h', frac: true }]);
  const mixed = faceValue(r, NOW, O24, catOf([[r, { value: '5', unit: '\u00b0C\x1eavg/3d' }]]));
  assert.deepStrictEqual(mixed.tokens, [{ top: '\u00b0C', bot: '', frac: false }, { top: 'avg', bot: '3d', frac: true }]);
  const plain = faceValue(r, NOW, O24, catOf([[r, { value: '5', unit: 'mm\x1e12h' }]]));
  assert.strictEqual(plain.unit, 'mm 12h'); assert.strictEqual(plain.tokens, undefined);
  const one = faceValue(r, NOW, O24, catOf([[r, { value: '5', unit: 'kW h' }]]));
  assert.strictEqual(one.unit, 'kW h', 'no separator: spaces stay ordinary characters');
  const same = faceValue(r, NOW, O24, catOf([[r, { value: '5', unit: 'hi mm/12 h' }]]));
  assert.deepStrictEqual(same.fraction, { num: 'hi mm', den: '12 h' }, 'no separator: split at the first slash as before');
});

test('plugin row: timestamp -> H:MM like the watch, weekday + time on a later day (the "U" mark: "+"), 12 h without a suffix', () => {
  const sel = { plugin: 'P', category: 'calendar', item: 'event', property: 'starts_at', shape: 't' };
  const r = prow(sel, 'none');
  const at = (d) => catOf([[r, { value: require('../src/pkjs/plugins_parse').timestampValue(Math.floor(d.getTime() / 1000)), unit: '' }]]);
  assert.strictEqual(faceValue(r, NOW, O24, at(new Date(2026, 6, 4, 9, 5))).value, '9:05');
  assert.strictEqual(faceValue(r, NOW, O24, at(new Date(2026, 6, 4, 15, 30))).value, '15:30');
  assert.strictEqual(faceValue(r, NOW, O12, at(new Date(2026, 6, 4, 15, 30))).value, '3:30');
  assert.strictEqual(faceValue(r, NOW, O12, at(new Date(2026, 6, 4, 0, 0))).value, '12:00');
  assert.strictEqual(faceValue(r, NOW, O24, at(new Date(2026, 6, 5, 7, 0))).value, 'Sun 7:00');
  assert.strictEqual(faceValue(r, NOW, O24, at(new Date(2026, 7, 1, 7, 0))).value, 'Sat 7:00', 'a later month');
  assert.strictEqual(faceValue(r, NOW, O24, at(new Date(2027, 0, 1, 7, 0))).value, 'Fri 7:00', 'a later year');
  assert.strictEqual(faceValue(r, NOW, O24, at(new Date(2026, 6, 3, 23, 0))).value, '23:00', 'yesterday: no plus');
  const bad = catOf([[r, { value: 'T12x', unit: '' }]]);
  assert.strictEqual(faceValue(r, NOW, O24, bad).value, 'T12x', 'not a timestamp: as sent');
});

test('plugin row: boolean On / Off, series statistic and preset as sent', () => {
  const b = prow({ plugin: 'P', category: 'phone', item: 'state', property: 'dnd', shape: 'b' }, 'none');
  assert.strictEqual(faceValue(b, NOW, O24, catOf([[b, { value: 'On', unit: '' }]])).value, 'On');
  assert.strictEqual(faceValue(b, NOW, O24, catOf([[b, { value: 'Off', unit: '' }]])).value, 'Off');
  assert.strictEqual(faceValue(b, NOW, O24, catOf([[b, { value: '1', unit: '' }]])).value, 'On');
  assert.strictEqual(faceValue(b, NOW, O24, catOf([[b, { value: '0', unit: '' }]])).value, 'Off');
  assert.strictEqual(faceValue(b, NOW, O24, null).value, '--');
  const s = prow({ plugin: WEATHER, category: 'weather', item: 'location', property: 'hourly_temperature', shape: 's', stat: { fn: 'hi', hours: 12 } }, 'unit');
  const sv = faceValue(s, NOW, O24, catOf([[s, { value: '23.5', unit: '°C' }]]));
  assert.deepStrictEqual([sv.value, sv.unit], ['23.5', '°C']);
  const two = prow({ plugin: WEATHER, category: 'weather', item: 'location', property: 'low', property2: 'high', shape: 'n' }, 'unit');
  assert.strictEqual(faceValue(two, NOW, O24, catOf([[two, { value: '3/9', unit: '°C' }]])).value, '3/9');
});

test('plugin row: icons. An icon reading is the bitmap alone; an icon property follows the identifier', () => {
  const ic = prow(COND, 'iconly');
  const v = faceValue(ic, NOW, O24, catOf([[ic, { value: '@', unit: '' }]]));
  assert.deepStrictEqual([v.value, v.icon, v.iconOnly, v.iconPx], ['', 'plugin', true, 25]);
  assert.strictEqual(faceValue(prow(COND, 'none'), NOW, O24, null).icon, 'plugin', 'an icon slot has nothing to switch');
  const withIcon = Object.assign({}, TEMP, { iconProperty: 'condition' });
  const r = prow(withIcon, 'icon');
  const cat = catOf([[r, { value: '21', unit: '°C' }]]);
  const a = faceValue(r, NOW, O24, cat);
  assert.deepStrictEqual([a.value, a.unit, a.icon, a.mode, a.iconPx], ['21', '', 'plugin', 'icon', 23]);
  const b = faceValue(prow(withIcon, 'unit'), NOW, O24, catOf([[prow(withIcon, 'unit'), { value: '21', unit: '°C' }]]));
  assert.deepStrictEqual([b.value, b.unit, b.icon], ['21', '°C', null]);
  const c = faceValue(prow(withIcon, 'iconly'), NOW, O24, cat);
  assert.deepStrictEqual([c.value, c.icon, c.iconOnly], ['', 'plugin', true]);
  const d = faceValue(prow(withIcon, 'none'), NOW, O24, cat);
  assert.deepStrictEqual([d.value, d.icon], ['21', null]);
  // an icon requested of a reading without an icon property: the unit (the watch's fallback)
  const e = faceValue(prow(TEMP, 'icon'), NOW, O24, catOf([[prow(TEMP, 'icon'), { value: '21', unit: '°C' }]]));
  assert.deepStrictEqual([e.unit, e.icon, e.mode], ['°C', null, 'unit']);
  // the missing value of an icon-property row still draws its icon
  assert.strictEqual(faceValue(r, NOW, O24, null).icon, 'plugin');
  assert.strictEqual(faceValue(r, NOW, O24, null).value, '--');
});

test('plugin icon size: an icon reading takes the Height of its row (25 by default, 23..46, the font plays no part); an icon property beside a value 46 in an XL font; the key carries it', () => {
  const withIcon = Object.assign({}, TEMP, { iconProperty: 'condition' });
  const ih = (sel, ident, font, h) => Object.assign(prow(sel, ident, font), h === undefined ? {} : { ih: h });
  assert.strictEqual(faceValue(ih(COND, 'icon', 5), NOW, O24, null).iconPx, 25, 'no Height: the default 25');
  assert.strictEqual(faceValue(ih(COND, 'icon', 11), NOW, O24, null).iconPx, 25, 'the font plays no part');
  assert.strictEqual(faceValue(ih(COND, 'icon', 31, 30), NOW, O24, null).iconPx, 30);
  assert.strictEqual(faceValue(ih(COND, 'icon', 31, 46), NOW, O24, null).iconPx, 46);
  assert.strictEqual(faceValue(ih(COND, 'icon', 31, 23), NOW, O24, null).iconPx, 23);
  assert.strictEqual(faceValue(ih(COND, 'icon', 31, 12), NOW, O24, null).iconPx, 23, 'a plugin bitmap is never under 23');
  assert.strictEqual(faceValue(ih(COND, 'icon', 31, 99), NOW, O24, null).iconPx, 46);
  assert.strictEqual(faceValue(ih(withIcon, 'iconly', 31, 40), NOW, O24, null).iconPx, 40, 'an icon property alone: the Height');
  assert.strictEqual(faceValue(ih(withIcon, 'icon', 7, 40), NOW, O24, null).iconPx, 46, 'beside a value: the font (XL: 46)');
  const big = prow(withIcon, 'icon', 11), small = prow(withIcon, 'icon', 5);
  assert.notStrictEqual(fv.faceSelKey(big, O24), fv.faceSelKey(small, O24));
  const cat = catOf([[big, { value: '21', unit: '' }]]);
  assert.strictEqual(faceValue(big, NOW, O24, cat).value, '21');
  assert.strictEqual(faceValue(small, NOW, O24, cat).value, '--', 'the 23 px slot is another slot');
  // no icon, the font does not matter
  assert.strictEqual(fv.faceSelKey(prow(TEMP, 'unit', 11), O24), fv.faceSelKey(prow(TEMP, 'unit', 5), O24));
  // keyOf overrides
  const k = faceValue(small, NOW, Object.assign({ keyOf: () => 'zz' }, O24), { lv: { zz: { value: '7', unit: 'u' } } });
  assert.strictEqual(k.value, '7');
});

test('a baked EMPTY value (the plugin had nothing) draws nothing; a slot never baked still reads "--"', () => {
  const row = prow(TEMP, 'unit', 11);
  const cat = catOf([[row, { value: '', unit: '' }]]);
  const e = faceValue(row, NOW, O24, cat);
  assert.strictEqual(e.value, '');
  assert.strictEqual(e.unit, '');
  assert.strictEqual(faceValue(row, NOW, O24, { v: 2, c: [], lv: {} }).value, '--');
});

test('faceSelKey equals config_widget_dialog selKey(placedSel(row, def)) for a range of rows', () => {
  const sels = [
    TEMP, COND,
    Object.assign({}, TEMP, { iconProperty: 'condition' }),
    Object.assign({}, TEMP, { property2: 'high', fmt: { dp: 1 } }),
    Object.assign({}, TEMP, { fmt: { trim: 2 } }),
    Object.assign({}, TEMP, { fmt: { dp: 0, trim: 1 } }),
    { plugin: 'P', category: 'calendar', item: 'event', property: 'starts_at', shape: 't', iconProperty: 'icon' },
    { plugin: 'P', category: 'phone', item: 'state', property: 'dnd', shape: 'b' },
    { category: 'x', item: 'y', property: 'z', shape: 's', stat: { fn: 'avg', hours: 6 } },
    Object.assign({}, TEMP, { refresh: 15 }),
  ];
  sels.forEach((sel) => {
    [5, 7, 11, 31, 99].forEach((font) => {
      [-1, 5, 7].forEach((def) => {
        const r = { id: 'p', sel: dlg.cleanSel(sel), ident: 'unit', font };
        assert.strictEqual(fv.faceSelKey(r, { defaultFont: def }), dlg.selKey(dlg.placedSel(r, def)), JSON.stringify([sel, font, def]));
      });
    });
  });
});

// ------------------------------------------------------------------ bake (phone side)

const SENT = (recs) => packPluginData(recs);

test('bake: last PluginData x selections -> { selKey: { value, unit } }', () => {
  const sels = [
    { plugin: WEATHER, category: 'weather', item: 'location', property: 'condition', shape: 'icon', px: 25 },   // an icon reading in the default font: 25 px
    { plugin: WEATHER, category: 'weather', item: 'location', property: 'temperature' },
    null,
    { plugin: 'P', category: 'calendar', item: 'event', property: 'starts_at', shape: 't' },
  ];
  const sent = SENT([
    { slot: 0, value: '@', unit: '', icon: { width: 1 } },
    { slot: 1, value: '21', unit: '°C', raw: '21' },
    { slot: 3, value: 'T00a0hozls', unit: '' },
  ]);
  const lv = bakeLastValues(sent, JSON.stringify(sels));
  assert.deepStrictEqual(Object.keys(lv).length, 3);
  const tempRow = { id: 'p', sel: dlg.cleanSel(sels[1]), ident: 'unit', font: 31 };
  assert.deepStrictEqual(lv[fv.faceSelKey(tempRow, {})], { value: '21', unit: '°C' });
  const calRow = { id: 'p', sel: dlg.cleanSel(sels[3]), ident: 'none', font: 31 };
  assert.deepStrictEqual(lv[fv.faceSelKey(calRow, {})], { value: 'T00a0hozls', unit: '' });
  const condRow = { id: 'p', sel: dlg.cleanSel(sels[0]), ident: 'icon', font: 31 };
  assert.deepStrictEqual(lv[fv.faceSelKey(condRow, {})], { value: '@', unit: '' });
  // and the face finds it all
  const cat = { v: 2, c: [], lv };
  assert.strictEqual(faceValue(tempRow, NOW, O24, cat).value, '21');
  assert.strictEqual(faceValue(tempRow, NOW, O24, cat).unit, '°C');
  assert.strictEqual(faceValue(calRow, new Date(1783161600 * 1000 - 3600000), O24, cat).value.indexOf('+'), -1);
});

test('bake: the 46 px icon selection is keyed with its size', () => {
  const sels = [{ plugin: WEATHER, category: 'weather', item: 'location', property: 'temperature', iconProperty: 'condition', px: 46 }];
  const lv = bakeLastValues(SENT([{ slot: 0, value: '21', unit: '°C', icon: { width: 1 } }]), JSON.stringify(sels));
  const big = { id: 'p', sel: dlg.cleanSel(sels[0]), ident: 'icon', font: 11 };
  const small = { id: 'p', sel: dlg.cleanSel(sels[0]), ident: 'icon', font: 5 };
  assert.strictEqual(faceValue(big, NOW, O24, { lv }).value, '21');
  assert.strictEqual(faceValue(small, NOW, O24, { lv }).value, '--');
});

test('bake: bad or missing data gives null, never throws', () => {
  const sels = JSON.stringify([{ plugin: 'P', category: 'a', item: 'b', property: 'c' }]);
  const sent = SENT([{ slot: 0, value: '1', unit: '' }]);
  assert.strictEqual(bakeLastValues(null, sels), null);
  assert.strictEqual(bakeLastValues('', sels), null);
  assert.strictEqual(bakeLastValues(sent, null), null);
  assert.strictEqual(bakeLastValues(sent, '[]'), null);
  assert.strictEqual(bakeLastValues(sent, 'not json'), null);
  assert.strictEqual(bakeLastValues('garbage', sels), null);
  assert.strictEqual(bakeLastValues('x\x1fy', sels), null);
  assert.strictEqual(bakeLastValues(sent, '{"a":1}'), null);
  assert.strictEqual(bakeLastValues(sent, JSON.stringify([{ category: 'a' }])), null, 'an unusable selection');
  assert.strictEqual(bakeLastValues(undefined, undefined), null);
  assert.strictEqual(bakeLastValues(42, sels), null);
  // a slot beyond the selections and a bad slot number are skipped; a truncated last record keeps value and unit
  const odd = '7\x1f1\x1f\x1f0\x1f\x1fzz\x1f1\x1fu\x1f0\x1f\x1f0\x1f5\x1fu';
  assert.deepStrictEqual(Object.values(bakeLastValues(odd, sels)), [{ value: '5', unit: 'u' }]);
  assert.strictEqual(bakeLastValues('7\x1f1\x1f\x1f0\x1f\x1fzz\x1f1\x1fu\x1f0\x1f', sels), null);
});

test('bake: wired into seedPluginCatalog as catalogue field lv', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/ts/index.ts'), 'utf8');
  assert.match(src, /bakeLastValues\(window\.localStorage\.getItem\('plugins_last_sent'\), window\.localStorage\.getItem\('plugin_selections'\)\)/);
  assert.match(src, /withLegacy\.lv = lastValues/);
});
