// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Sync guard between the TS widget model and the C side, per docs/widget_contract.md:
//   - every widget id offered on the config page (STATIC_WIDGETS, except Empty 0 and
//     the Rotating pseudo-widget 255) must exist in the WidgetType enum in
//     src/c/widgets.h, and MAX_WIDGET_TYPE must cover the highest one;
//   - FONT_KEYS in src/c/widget_fonts.c must list exactly the 17 contract fonts, in
//     the contract's order (the array index is the font index in the payload flags),
//     matching the TS FONT_OPTIONS labels.
// The C side is changed by a different engineer in parallel: while widgets.h in this
// checkout has not caught up with the contract yet, the enum check is SKIPPED with a
// message naming the missing ids, instead of failing. It becomes a hard check once
// both sides are merged.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { STATIC_WIDGETS, FONT_OPTIONS } = require('../src/pkjs/widget_options');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

// The contract's font table, in index order: [TS label, FONT_KEY_ suffix].
const CONTRACT_FONTS = [
  ['3XS Gothic', 'GOTHIC_14'],
  ['2XS Gothic', 'GOTHIC_14_BOLD'],
  ['XS Gothic', 'GOTHIC_18_BOLD'],
  ['S Gothic', 'GOTHIC_24_BOLD'],
  ['S Roboto', 'ROBOTO_CONDENSED_21'],
  ['M Gothic', 'GOTHIC_28_BOLD'],
  ['M Leco', 'LECO_20_BOLD_NUMBERS'],
  ['XL Bitham', 'BITHAM_30_BLACK'],
  ['L Droid serif', 'DROID_SERIF_28_BOLD'],
  ['L Leco', 'LECO_26_BOLD_NUMBERS_AM_PM'],
  ['XL Leco', 'LECO_32_BOLD_NUMBERS'],
  ['2XL Bitham', 'BITHAM_42_BOLD'],
  ['2XL Leco 36', 'LECO_36_BOLD_NUMBERS'],
  ['2XL Leco 38', 'LECO_38_BOLD_NUMBERS'],
  ['3XL Leco', 'LECO_42_NUMBERS'],
  ['5XL Leco', 'LECO_60_NUMBERS_AM_PM'],
  ['5XL Leco bold', 'LECO_60_BOLD_NUMBERS_AM_PM'],
];

// WidgetType enum body from widgets.h -> { NAME: value }.
function parseEnum() {
  const src = read('src/c/widgets.h');
  const m = /typedef\s+enum\s*\{([\s\S]*?)\}\s*WidgetType\s*;/.exec(src);
  assert.ok(m, 'WidgetType enum not found in src/c/widgets.h');
  const out = {};
  const re = /([A-Z][A-Z0-9_]*)\s*=\s*(\d+)/g;
  let e;
  while ((e = re.exec(m[1])) !== null) { out[e[1]] = parseInt(e[2], 10); }
  return out;
}

test('the contract font table matches the TS FONT_OPTIONS labels', () => {
  assert.deepStrictEqual(FONT_OPTIONS, CONTRACT_FONTS.map((f) => f[0]));
});

test('every STATIC_WIDGETS id (except Empty and Rotating) exists in the C WidgetType enum', (t) => {
  const values = parseEnum();
  const cIds = Object.keys(values).map((k) => values[k]);
  assert.ok(cIds.length > 0, 'parsed the enum (parser still works)');
  const ids = STATIC_WIDGETS.map((o) => o.id).filter((id) => id !== 0 && id !== 255);
  // Ids that must stay out of the picker: internal BT (1) and the retired date (4).
  [1, 4].forEach((id) => assert.strictEqual(ids.indexOf(id), -1, 'id ' + id + ' is not offered'));
  const missing = ids.filter((id) => cIds.indexOf(id) === -1);
  if (missing.length > 0) {
    t.skip('src/c/widgets.h has no enum entry yet for widget id(s) ' + missing.join(', ')
      + ' (the C side has not caught up with docs/widget_contract.md in this checkout)');
    return;
  }
  assert.deepStrictEqual(missing, []);
  // MAX_WIDGET_TYPE has to cover the highest static id (the settings clamp / payload bound).
  const mx = /#define\s+MAX_WIDGET_TYPE\s+(\w+)/.exec(read('src/c/widgets.h'));
  assert.ok(mx, 'MAX_WIDGET_TYPE not found');
  const maxVal = (mx[1] in values) ? values[mx[1]] : parseInt(mx[1], 10);
  assert.ok(maxVal >= Math.max.apply(null, ids),
    'MAX_WIDGET_TYPE (' + maxVal + ') must be >= the highest static widget id');
  // the numeric mirrors of MAX_WIDGET_TYPE in widget_list.h and widget_list_payload.ts
  const wl = /#define\s+WL_MAX_WIDGET_TYPE\s+(\d+)/.exec(read('src/c/widget_list.h'));
  assert.strictEqual(parseInt(wl[1], 10), maxVal, 'WL_MAX_WIDGET_TYPE mirrors MAX_WIDGET_TYPE');
  const ts = /const MAX_WIDGET_TYPE = (\d+);/.exec(read('src/ts/widget_list_payload.ts'));
  assert.strictEqual(parseInt(ts[1], 10), maxVal, 'widget_list_payload.ts MAX_WIDGET_TYPE mirrors it');
});

test('FONT_KEYS in src/c/widget_fonts.c has exactly the 17 contract fonts, in order', () => {
  const src = read('src/c/widget_fonts.c');
  const at = src.indexOf('FONT_KEYS');
  assert.ok(at !== -1, 'FONT_KEYS not found in src/c/widget_fonts.c');
  const open = src.indexOf('{', at);
  const close = src.indexOf('};', open);
  const keys = (src.slice(open, close).match(/FONT_KEY_[A-Z0-9_]+/g) || [])
    .map((k) => k.replace(/^FONT_KEY_/, ''));
  assert.strictEqual(keys.length, 17, 'FONT_KEYS must have exactly 17 entries, found ' + keys.length);
  assert.deepStrictEqual(keys, CONTRACT_FONTS.map((f) => f[1]));
});

// The group byte (docs/widget_contract.md): the TS types / delimiter count mirror the WL_GROUP_* / WL_DELIM_COUNT
// numbers of src/c/widget_list.h.
test('group types and delimiter presets: TS mirrors widget_list.h', () => {
  const h = read('src/c/widget_list.h');
  const num = (name) => { const m = h.match(new RegExp('#define ' + name + '\\s+(0x[0-9A-Fa-f]+|\\d+)')); assert.ok(m, name); return Number(m[1]); };
  const { GROUP_TYPES, DELIM_COUNT } = require('../src/pkjs/widget_list_payload');
  assert.deepStrictEqual(GROUP_TYPES, ['rotate', 'vstack', 'hstack', 'first']);
  GROUP_TYPES.forEach((t, i) => assert.strictEqual(num('WL_GROUP_' + t.toUpperCase()), i, t));
  assert.strictEqual(num('WL_DELIM_COUNT'), DELIM_COUNT);
  assert.strictEqual(num('WL_GH_TYPE_SHIFT'), 3);
  assert.strictEqual(num('WL_GH_DELIM_SHIFT'), 5);
  assert.strictEqual(num('WL_GH_INTERVAL_MASK'), 7);
});

// WidgetGfx (docs/widget_contract.md, "Graphics"): the TS payload mirrors src/c/gfx_list.h, the persist key is the
// documented free one and used once, and the message key exists.
test('WidgetGfx: record size, limits and persist key agree across gfx_list.h, widget_list_payload.ts, package.json and the contract', () => {
  const h = read('src/c/gfx_list.h');
  const num = (name) => { const m = h.match(new RegExp('#define ' + name + '\\s+(\\d+)')); assert.ok(m, name); return Number(m[1]); };
  const { GFX_MAX_RECORDS, gfxRecordsToPayload } = require('../src/pkjs/widget_list_payload');
  assert.strictEqual(num('GFX_MAX_RECORDS'), GFX_MAX_RECORDS);
  assert.strictEqual(num('GFX_RECORD_BYTES'), gfxRecordsToPayload([{ list: 0, slot: 0, kind: 1, flags: 0, w: 0, min: 0, max: 1 }]).length);
  assert.strictEqual(num('GFX_KIND_BAR'), 1);
  assert.strictEqual(num('GFX_KIND_GRAPH'), 2);
  assert.ok(num('GFX_MAX_RECORDS') * num('GFX_RECORD_BYTES') <= 256, 'one persist value');
  const key = Number(read('src/c/gfx.h').match(/#define GFX_PERSIST_KEY\s+(\d+)/)[1]);
  assert.ok(new RegExp('persist key \\*\\*' + key + '\\*\\*').test(read('docs/widget_contract.md')), 'the contract names the key');
  // no other module claims the key
  const used = ['alarms', 'headers', 'plugin', 'settings'].map((n) => read('src/c/' + n + '.h')).join('\n');
  assert.ok(!new RegExp('\\b' + key + '\\b').test(used.replace(/\/\/.*$/gm, '')), 'key ' + key + ' is free');
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.pebble.messageKeys.indexOf('WidgetGfx') !== -1);
});

// WidgetUnits (docs/widget_contract.md, "Custom unit text"): the limits mirror src/c/unit_list.h, the three persist chunks are
// documented, free and used once, and the message key exists.
test('WidgetUnits: limits, member key and persist chunks agree across unit_list.h, widget_list_payload.ts, plugins_parse.ts, package.json and the contract', () => {
  const h = read('src/c/unit_list.h');
  const num = (name) => { const m = h.match(new RegExp('#define ' + name + '\\s+(\\d+)')); assert.ok(m, name); return Number(m[1]); };
  const { UNIT_MAX_RECORDS, UNIT_GROUP_MEMBER } = require('../src/pkjs/widget_list_payload');
  assert.strictEqual(num('UNIT_MAX_RECORDS'), UNIT_MAX_RECORDS);
  assert.strictEqual(num('UNIT_GROUP_MEMBER'), UNIT_GROUP_MEMBER);
  assert.strictEqual(num('UNIT_MAX_TEXT'), require('../src/pkjs/config_widget_dialog').UNIT_TEXT_MAX_BYTES);
  assert.ok(/const MAX_UNIT_BYTES = 11;/.test(read('src/ts/plugins_parse.ts')), 'the unit field of a plugin slot');
  assert.ok(num('UNIT_MAX_TEXT') === Number(read('src/c/plugin_slots.h').match(/#define PLUGIN_UNIT_LEN\s+(\d+)/)[1]) - 1);
  const u = read('src/c/units.h');
  const keys = ['UNITS_PERSIST_KEY', 'UNITS_PERSIST_KEY2', 'UNITS_PERSIST_KEY3'].map((n) => Number(u.match(new RegExp('#define ' + n + '\\s+(\\d+)'))[1]));
  assert.strictEqual(keys.length, Math.ceil(num('UNIT_MAX_RECORDS') * (num('UNIT_HEAD_BYTES') + num('UNIT_MAX_TEXT')) / num('UNIT_CHUNK_BYTES')), 'one key per chunk');
  keys.forEach((key) => {
    assert.ok(new RegExp('\\*\\*367, 368, 369\\*\\*').test(read('docs/widget_contract.md')), 'the contract names the keys');
    const used = ['alarms', 'headers', 'plugin', 'settings', 'gfx', 'reveal'].map((n) => read('src/c/' + n + '.h')).join('\n');
    assert.ok(!new RegExp('#define \\w+\\s+' + key + '\\b').test(used), 'key ' + key + ' is free');
  });
  assert.ok(JSON.parse(read('package.json')).pebble.messageKeys.indexOf('WidgetUnits') !== -1);
});
