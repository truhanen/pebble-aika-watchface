// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// C/TS parity of the widget layout: tests/parity_widget_layout.c (built with the real src/c layout and alarm
// placement code) and src/ts/face_layout.ts must agree on hand-written and seeded random fixtures.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const fl = require('../src/pkjs/face_layout');

const ROOT = path.join(__dirname, '..');
const probe = spawnSync('gcc', ['--version']);
const HAVE_GCC = !probe.error && probe.status === 0;

function runC(input) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aika-parity-'));
  try {
    const exe = path.join(dir, 'parity');
    const b = spawnSync('gcc', ['-std=c11', '-Wall', '-I', 'src/c', '-o', exe, 'tests/parity_widget_layout.c',
      'src/c/widget_layout_calc.c', 'src/c/alarm_place.c', 'src/c/alarm_calc.c', 'src/c/group_layout_calc.c', 'src/c/widget_graphic_calc.c'], { cwd: ROOT, encoding: 'utf8' });
    assert.strictEqual(b.status, 0, b.stderr);
    const r = spawnSync(exe, [], { input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    assert.strictEqual(r.status, 0, r.stderr);
    return r.stdout.trim().split('\n').map((l) => JSON.parse(l));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// An item: the dims + header text + slot extra.
function item(o) {
  return Object.assign({ valueFont: 5, valueW: 40, inkH: 18, iconW: 0, iconH: 0, unitInline: false, valueDesc: false,
    unitDesc: false, unitTop: false, unitLift: 0, valueAsc: false, valueText: false, stack: false, headFont: 0, headText: '-', headW: 0, slotExtra: 0 }, o);
}
function dimsOf(it) {
  const hh = it.headText === '-' ? 0 : fl.flHeaderHeight(it.headFont, it.headText);
  return { valueFont: it.valueFont, valueW: it.valueW, inkH: it.inkH, iconW: it.iconW, iconH: it.iconH,
    unitInline: it.unitInline, valueDesc: it.valueDesc, unitDesc: it.unitDesc, headH: hh, headW: hh > 0 ? it.headW : 0, unitTop: it.unitTop, unitLift: it.unitLift, valueAsc: it.valueAsc, valueText: it.valueText, stack: it.stack };
}
function colInput(pos, items, sw, sh, st) {
  let s = ['col', pos, sw, sh, st, items.length].join(' ') + '\n';
  for (const it of items) {
    s += [it.valueFont, it.valueW, it.inkH, it.iconW, it.iconH, it.unitInline ? 1 : 0, it.valueDesc ? 1 : 0,
      it.unitDesc ? 1 : 0, it.headFont, it.headText, it.headW, it.slotExtra, it.unitTop ? 1 + it.unitLift : 0, it.valueAsc ? 1 : 0, it.valueText ? 1 : 0, it.stack ? 1 : 0].join(' ') + '\n';
  }
  return s;
}
function tsCol(pos, items, sw, sh, st) {
  const placed = fl.flLayoutColumn(items.map((it) => {
    const d = dimsOf(it);
    return { dims: d, slotH: Math.max(fl.flItemHeight(d), it.slotExtra) };
  }), pos, sw, sh, st);
  const b = fl.flColumnBounds(sh, st);
  return { placed, top: b.top, bottom: b.bottom, items: items.map(dimsOf) };
}
function compareCol(c, pos, items, sw, sh, st) {
  const t = tsCol(pos, items, sw, sh, st);
  assert.strictEqual(c.items.length, items.length);
  assert.strictEqual(c.top, t.top);
  assert.strictEqual(c.bottom, t.bottom);
  const label = JSON.stringify({ pos, items });
  c.items.forEach((ci, i) => {
    const p = t.placed[i], d = t.items[i];
    const e = fl.flItemExtent(d);
    const got = { slotTop: p.slotTop, slotH: p.slotH, valueX: p.valueX, valueY: p.valueY,
      iconX: p.iconX, iconY: p.iconY, headX: p.headX, headY: p.headY, headH: p.headH, extTop: e.top, extBottom: e.bottom };
    assert.deepStrictEqual(got, ci, 'item ' + i + ' of ' + label);
  });
}

const POS = [fl.FL_LEFT, fl.FL_RIGHT, fl.FL_CENTER];
const GOTHIC_MED = { valueFont: 5, inkH: 18 };

const FIXTURES = [
  [item({ valueW: 40 })],
  [item({ valueW: 40 }), item({ valueW: 30 }), item({ valueW: 52 })],
  [item({ iconW: 23, iconH: 23, valueW: 36 })],                                        // icon beside the value
  [item({ iconW: 0, iconH: 23, valueW: 0, inkH: 0 })],                                 // icon only
  [item({ iconW: 46, iconH: 23, valueW: 0, inkH: 0 })],                                 // an icon stack row (2:1)
  [item({ iconW: 92, iconH: 46, valueW: 0, inkH: 0 })],                                 // the widest stack strip
  [item({ iconW: 23, iconH: 46, valueW: 0, inkH: 0 }), item({ iconW: 46, iconH: 92, valueW: 0, inkH: 0 })],   // stack columns
  [item({ iconW: 20, iconH: 9, unitInline: true, valueW: 44, valueDesc: true, unitDesc: true })],   // inline unit
  [item({ iconW: 18, iconH: fl.flFractionLayout(0, 'BTC').h, valueW: 50 })],           // stacked fraction unit
  [item({ headText: 'Battery', headW: 40, valueW: 30 }), item({ headText: 'Heart_rate', headW: 52, valueW: 26 })],
  [item({ headText: 'Temp', headW: 28, iconW: 23, iconH: 23, valueW: 33, valueFont: 11, inkH: 30 })],
  [item({ headText: 'c/kWh', headW: 30, iconW: 18, iconH: 25, valueW: 40 })],           // icon taller than the value + header
  [item({ headText: 'This_is_far_too_wide', headW: 300, valueW: 40 })],                // header wider than the room
  [item({ valueFont: 11, inkH: 30, valueW: 140 }), item({ valueFont: 11, inkH: 30, valueW: 120 }),
    item({ valueFont: 11, inkH: 30, valueW: 120 }), item({ valueFont: 11, inkH: 30, valueW: 120 }),
    item({ valueFont: 11, inkH: 30, valueW: 120 }), item({ valueFont: 11, inkH: 30, valueW: 120 }),
    item({ valueFont: 11, inkH: 30, valueW: 120 }), item({ valueFont: 11, inkH: 30, valueW: 120 })],   // packed, overflows
  Array.from({ length: 12 }, () => item({ valueFont: 11, inkH: 30, valueW: 100 })),          // heavy overflow: overlapping
  Array.from({ length: 11 }, (_, i) => item({ valueFont: 11, inkH: 30 + (i % 3), valueW: 90, headText: i % 2 ? 'Wind' : '-', headW: 24 })),   // odd negative slack
  [item({ valueFont: 11, inkH: 30, valueW: 90, slotExtra: 300 })],                    // one slot taller than the column
  [item({ valueW: 40, slotExtra: 60 }), item({ valueW: 30 })],                         // rotating slot taller than its active member
  [item({ valueW: 40, inkH: 0, iconW: 0, iconH: 0 })],                                 // nothing drawn
  [item({ valueFont: 3, inkH: 14, valueW: 30, valueDesc: true, headText: 'Wind', headW: 24, headFont: 1 })]
];

test('hand-written column fixtures match the C layout', { skip: !HAVE_GCC && 'no gcc' }, () => {
  let input = '';
  const cases = [];
  for (const f of FIXTURES) {
    for (const pos of POS) { input += colInput(pos, f, 200, 228, 5); cases.push([pos, f, 200, 228, 5]); }
  }
  const out = runC(input);
  assert.strictEqual(out.length, cases.length);
  out.forEach((o, i) => compareCol(o, ...cases[i]));
});

test('random column fixtures match the C layout', { skip: !HAVE_GCC && 'no gcc' }, () => {
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const heads = ['-', '-', 'Battery', 'Heart_rate', 'Temp', 'c/kWh', 'Wind', 'Steps'];
  let input = '';
  const cases = [];
  for (let k = 0; k < 400; k++) {
    const n = 1 + rnd(8);
    const items = [];
    for (let i = 0; i < n; i++) {
      const font = rnd(17);
      const m = fl.flMetrics(font);
      const hasIcon = rnd(2) === 0;
      items.push(item({
        valueFont: font, valueW: rnd(5) === 0 ? 0 : 10 + rnd(100), inkH: rnd(8) === 0 ? 0 : m.digitH,
        iconW: hasIcon ? 8 + rnd(20) : 0, iconH: hasIcon ? [9, 14, 23, 28][rnd(4)] : 0,
        unitInline: rnd(3) === 0, valueDesc: rnd(3) === 0, unitDesc: rnd(3) === 0, unitTop: rnd(4) === 0, unitLift: rnd(2) * 4, valueAsc: rnd(3) === 0, valueText: rnd(2) === 0, stack: rnd(2) === 0,
        headFont: rnd(3), headText: heads[rnd(heads.length)], headW: 10 + rnd(120), slotExtra: rnd(4) === 0 ? rnd(80) : 0
      }));
    }
    const pos = rnd(3);
    const sh = [228, 180, 168][rnd(3)], sw = [200, 144, 180][rnd(3)], st = [4, 5][rnd(2)];
    input += colInput(pos, items, sw, sh, st);
    cases.push([pos, items, sw, sh, st]);
  }
  const out = runC(input);
  assert.strictEqual(out.length, cases.length);
  out.forEach((o, i) => compareCol(o, ...cases[i]));
});

test('fractions and header heights match the C code', { skip: !HAVE_GCC && 'no gcc' }, () => {
  const labels = ['BTC/USD', 'c/kWh', 'mm/h', 'USD', '/x', 'x/', 'EUR/USD', 'a/b/c', 'km/h'];
  let input = labels.map((l) => 'frac ' + l + '\n').join('');
  const texts = [];
  for (let f = 0; f < 17; f++) { for (const t of ['Temp', 'Battery', 'Wind', 'ABC', 'x', '123', 'W-%']) { texts.push([f, t]); } }
  input += texts.map((x) => 'hdr ' + x[0] + ' ' + x[1] + '\n').join('');
  const out = runC(input);
  labels.forEach((l, i) => {
    const s = fl.flSplitFraction(l);
    const f = fl.flFractionLayout(0, s.num);
    assert.deepStrictEqual(out[i], { cmd: 'frac', ok: s.ok, num: s.num, den: s.den, h: f.h, numBase: f.numBase,
      ruleY: f.ruleY, denTop: f.denTop }, l);
  });
  texts.forEach((x, i) => {
    assert.deepStrictEqual(out[labels.length + i],
      { cmd: 'hdr', h: fl.flHeaderHeight(x[0], x[1]), baseline: fl.flHeaderBaseline(x[0], x[1]) }, x.join(' '));
  });
});

test('native icon height and scaled widths match the C code', { skip: !HAVE_GCC && 'no gcc' }, () => {
  const cases = [];
  for (let d = 0; d <= 60; d++) { for (const b of [3, 6, 12, 14, 17, 20]) { cases.push([d, b]); } }
  const out = runC(cases.map((x) => 'nicon ' + x[0] + ' ' + x[1] + '\n').join(''));
  assert.strictEqual(out.length, cases.length);
  cases.forEach((x, i) => {
    const h = fl.flNativeIconH(x[0]);
    assert.deepStrictEqual(out[i], { cmd: 'nicon', h: h, w: fl.flNativeIconW(x[1], h) }, x.join(' '));
  });
});

test('multi-token units: tokens and the shared fraction layout match the C code', { skip: !HAVE_GCC && 'no gcc' }, () => {
  const labels = ['mm/h\x1ehi/12h', 'm/s\x1ehi/24h', '\u00b0C\x1eavg/3d', 'mm\x1e12h', 'mm/h\x1e12h', 'c/kWh', 'kW', 'a/b/c',
    'mm/\x1e/h', '\x1ehi/12h\x1e', 'a\x1eb\x1ec\x1ed\x1ee', 'mm\x1e' + 'sum/.25h'];
  const input = labels.map((l) => 'unit ' + l + '\n').join('');
  const out = runC(input);
  labels.forEach((l, i) => {
    const toks = fl.flUnitTokens(l);
    const f = fl.flUnitFractionLayout(0, toks);
    assert.deepStrictEqual(out[i], { cmd: 'unit', toks: toks.map((t) => ({ top: t.top, bot: t.bot, frac: t.frac })), h: f.h,
      numBase: f.numBase, ruleY: f.ruleY, denTop: f.denTop }, JSON.stringify(l));
  });
});

test('alarm placement matches AlarmPlace_resolve on random columns', { skip: !HAVE_GCC && 'no gcc' }, () => {
  let seed = 777;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const places = [fl.FL_PLACE_ALWAYS, fl.FL_PLACE_BLANK, fl.FL_PLACE_HIDDEN, fl.FL_PLACE_REPLACE];
  let input = '';
  const cases = [];
  for (let k = 0; k < 500; k++) {
    const n = 1 + rnd(10), minute = rnd(1440);
    const ins = [];
    for (let i = 0; i < n; i++) { ins.push({ place: places[rnd(4)], active: rnd(2) === 0 }); }
    input += 'alarm ' + n + ' ' + minute + '\n' + ins.map((x) => x.place + ' ' + (x.active ? 1 : 0) + '\n').join('');
    cases.push([ins, minute]);
  }
  const out = runC(input);
  out.forEach((o, i) => {
    assert.deepStrictEqual(o.out, fl.flAlarmPlaceResolve(cases[i][0]), JSON.stringify(cases[i]));
  });
});

// --- widget groups (src/c/group_layout_calc.c <-> the fl* group functions of face_layout.ts) ---
// The C side prints the delimiter bytes as \u00XX escapes (JSON decodes them to one char per byte): rebuild the UTF-8 string.
const utf8 = (bytewise) => Buffer.from(Array.from(bytewise, (c) => c.charCodeAt(0))).toString('utf8');

test('group heights, vstack rows, hstack offsets, first pick and delimiters match the C code', { skip: !HAVE_GCC && 'no gcc' }, () => {
  let seed = 4242;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const heads = ['-', '-', 'Battery', 'Heart_rate', 'Temp', 'c/kWh', 'Wind'];
  const units = ['-', 'km', 'km', 'm', 'c/kWh', 'KM', '%'];
  let input = '';
  const cases = [];
  for (let k = 0; k < 300; k++) {
    const n = 1 + rnd(6), type = rnd(5) === 4 ? 9 : rnd(4);
    const items = [];
    for (let i = 0; i < n; i++) {
      const font = rnd(17), m = fl.flMetrics(font), hasIcon = rnd(2) === 0;
      items.push(item({ valueFont: font, valueW: rnd(5) === 0 ? 0 : 10 + rnd(100), inkH: rnd(8) === 0 ? 0 : m.digitH,
        iconW: hasIcon ? 8 + rnd(20) : 0, iconH: hasIcon ? [9, 14, 23, 28][rnd(4)] : 0, unitInline: rnd(3) === 0,
        valueDesc: rnd(3) === 0, unitDesc: rnd(3) === 0, unitTop: rnd(4) === 0, unitLift: rnd(2) * 4, valueAsc: rnd(3) === 0, valueText: rnd(2) === 0, stack: rnd(2) === 0, headFont: rnd(3), headText: heads[rnd(heads.length)], headW: 10 + rnd(120) }));
    }
    input += 'group ' + type + ' ' + n + '\n' + items.map((it) => [it.valueFont, it.valueW, it.inkH, it.iconW, it.iconH,
      it.unitInline ? 1 : 0, it.valueDesc ? 1 : 0, it.unitDesc ? 1 : 0, it.headFont, it.headText, it.headW, it.unitTop ? 1 + it.unitLift : 0, it.valueAsc ? 1 : 0, it.valueText ? 1 : 0, it.stack ? 1 : 0].join(' ') + '\n').join('');
    cases.push({ k: 'group', type, items });
    // an hstack of the same count; half the time every member shares one unit
    const shared = units[1 + rnd(units.length - 1)], same = rnd(2) === 0, delimW = rnd(12);
    const ms = [];
    for (let i = 0; i < n; i++) {
      const unit = same ? shared : units[rnd(units.length)];
      ms.push({ valueW: rnd(6) === 0 ? 0 : 8 + rnd(60), unitW: unit === '-' ? 0 : 6 + rnd(14), unit: unit === '-' ? '' : unit, iconW: rnd(3) === 0 ? 8 + rnd(20) : 0 });
    }
    input += 'hstack ' + n + ' ' + delimW + '\n' + ms.map((x) => [x.valueW, x.unitW, x.unit || '-', x.iconW].join(' ') + '\n').join('');
    cases.push({ k: 'hstack', ms, delimW });
    const act = []; for (let i = 0; i < n; i++) { act.push(rnd(3) === 0); }
    const rot = rnd(40) - 3;
    input += 'first ' + n + ' ' + rot + '\n' + act.map((a) => (a ? 1 : 0) + '\n').join('');
    cases.push({ k: 'first', act, rot });
  }
  for (let idx = -1; idx <= 8; idx++) { for (let f = 0; f < 17; f++) { input += 'delim ' + idx + ' ' + f + '\n'; cases.push({ k: 'delim', idx, f }); } }
  const out = runC(input);
  let o = 0;
  for (const c of cases) {
    const r = out[o++];
    if (c.k === 'group') {
      const d = c.items.map(dimsOf), v = fl.flVStackLayout(d);
      assert.deepStrictEqual({ height: r.height, top: r.top, rows: r.rows, total: r.total },
        { height: fl.flGroupHeight(c.type, d), top: v.top, rows: v.height, total: v.total }, JSON.stringify(c));
      const bl = fl.flHStackInkTops(d, fl.flGroupHeight(fl.FL_GROUP_HSTACK, d));
      assert.deepStrictEqual({ base: r.base, inkTops: r.inkTops }, { base: bl.base, inkTops: bl.inkTop }, 'baseline ' + JSON.stringify(c));
    } else if (c.k === 'hstack') {
      const h = fl.flHStackLayout(c.ms, c.delimW);
      assert.deepStrictEqual({ unitOnce: r.unitOnce, iconX: r.iconX, onceX: r.onceX, totalW: r.totalW, valueX: r.valueX, unitX: r.unitX, delimX: r.delimX },
        { unitOnce: h.unitOnce, iconX: h.iconX, onceX: h.onceX, totalW: h.totalW, valueX: h.valueX, unitX: h.unitX, delimX: h.delimX }, JSON.stringify(c));
    } else if (c.k === 'first') {
      assert.strictEqual(r.pick, fl.flFirstPick(c.act, c.rot), JSON.stringify(c));
    } else {
      assert.strictEqual(utf8(r.text), fl.flDelimText(c.idx, c.f), JSON.stringify(c));
    }
  }
});

test('group delimiters: the ASCII presets as they are, the three non-ASCII ones fall back to ASCII glyphs', () => {
  assert.deepStrictEqual(fl.FL_DELIM_UTF8.length, fl.FL_DELIM_COUNT);
  assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6, 7].map((i) => fl.flDelimText(i, 5)), ['/', ' ', '-', '|', '.', ':', ',', '...']);
  assert.strictEqual(fl.flDelimText(-3, 0), '/');
  assert.strictEqual(fl.flDelimText(99, 0), '/');
});

test('bar / graph scale, default widths and gauge geometry match the C code', { skip: !HAVE_GCC && 'no gcc' }, () => {
  const rect = (r) => ({ x: r.x, y: r.y, w: r.w, h: r.h });
  // scale: hand-picked + seeded random int32 milli values (reversed and equal ranges included)
  const I32 = 2147483647;
  const vals = [0, 1, -1, 50000, 100000, -100000, I32, -I32 - 1, 24000, 22000, 99999];
  const scales = [];
  for (const v of vals) { for (const mn of [0, 40000, 100000, -20000, -I32 - 1, 7]) { for (const mx of [100000, 180000, 0, -20000, I32, 7]) { for (const sp of [0, 1, 14, 20, 144]) { scales.push([v, mn, mx, sp]); } } } }
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
  for (let i = 0; i < 400; i++) { scales.push([(rnd() * 2 - I32) | 0, (rnd() * 2 - I32) | 0, (rnd() * 2 - I32) | 0, rnd() % 150]); }
  const widths = [];
  for (const kind of [0, 1, 2, 3]) { for (const ink of [0, 5, 12, 23, 34, 46, 80]) { for (const col of [0, 1, 2]) { for (const st of [-1, 0, 1, 3, 40, 200]) { widths.push([kind, ink, col, st]); } } } }
  const bars = [];
  for (const hz of [0, 1]) { for (const col of [0, 1, 2]) { for (const sl of [-1, 0, 1, 3, 4, 25, 33, 66, 93, 94, 186, 187, 255]) { for (const st of [-1, 0, 1, 2, 5, 15, 40, 60, 61, 255]) { bars.push([hz, col, sl, st]); } } } }
  const gauges = [];
  for (const len of [3, 12, 23, 30, 46, 69, 144]) { for (const th of [1, 3, 8, 14, 23, 28, 60]) { for (const v of [0, 1]) { for (const b of [0, 1, 2]) { for (const f of [0, 5, 500]) { gauges.push([len, th, v, b, f]); } } } } }
  for (let h = 12; h <= 46; h++) { gauges.push([h, fl.flNativeIconW(14, h), 1, 1, h]); gauges.push([h, fl.flNativeIconW(12, h), 1, 0, h]); gauges.push([h, fl.flNativeIconW(14, h), 1, 2, h]); }
  const ialones = [-3, 0, 1, 11, 12, 13, 25, 33, 46, 47, 255];
  const efonts = [];
  for (const st of [0, 5, 12, 16, 31]) { for (const def of [5, 7]) { for (const so of [0, 1]) { efonts.push([st, def, so]); } } }
  const input = scales.map((c) => 'gscale ' + c.join(' ') + '\n').join('') + widths.map((c) => 'gwidth ' + c.join(' ') + '\n').join('') + bars.map((c) => 'gbar ' + c.join(' ') + '\n').join('')
    + gauges.map((c) => 'gauge ' + c.join(' ') + '\n').join('') + efonts.map((c) => 'efont ' + c.join(' ') + '\n').join('') + ialones.map((c) => 'ialone ' + c + '\n').join('');
  const out = runC(input);
  assert.strictEqual(out.length, scales.length + widths.length + bars.length + gauges.length + efonts.length + ialones.length);
  ialones.forEach((c, i) => { assert.deepStrictEqual(out[scales.length + widths.length + bars.length + gauges.length + efonts.length + i], { cmd: 'ialone', h: fl.flIconAloneH(c) }, 'ialone ' + c); });
  efonts.forEach((c, i) => { assert.deepStrictEqual(out[scales.length + widths.length + bars.length + gauges.length + i], { cmd: 'efont', font: fl.flEffectiveFont(c[0], c[1], !!c[2]) }, 'efont ' + c.join(' ')); });
  scales.forEach((c, i) => { assert.deepStrictEqual(out[i], { cmd: 'gscale', px: fl.flGfxScalePx(c[0], c[1], c[2], c[3]) }, c.join(' ')); });
  widths.forEach((c, i) => {
    assert.deepStrictEqual(out[scales.length + i], { cmd: 'gwidth', def: fl.flGfxDefaultWidth(c[0], c[2]),
      res: fl.flGfxResolveWidth(c[0], c[3], c[2]), graphH: fl.flGfxGraphHeight(c[1]) }, c.join(' '));
  });
  bars.forEach((c, i) => {
    const len = fl.flGfxBarLength(!!c[0], c[2], c[1]);
    assert.deepStrictEqual(out[scales.length + widths.length + i], { cmd: 'gbar', len: len, thick: fl.flGfxBarThickness(!!c[0], c[3], len), dlen: fl.flGfxBarDefaultLength(!!c[0], c[1]), dthick: fl.flGfxBarDefaultThickness(!!c[0]) }, 'gbar ' + c.join(' '));
  });
  gauges.forEach((c, i) => {
    const g = fl.flGaugeGeo(c[0], c[1], !!c[2], c[3]);
    assert.deepStrictEqual(out[scales.length + widths.length + bars.length + i], { cmd: 'gauge', w: g.w, h: g.h, border: g.border, inset: g.inset,
      body: rect(g.body), nub: rect(g.nub), fill: rect(g.fill), fillRect: rect(fl.flGaugeFillRect(g, c[4])) }, c.join(' '));
  });
});

test('graph column levels, fill tops and the now tick match the C code', { skip: !HAVE_GCC && 'no gcc' }, () => {
  let seed = 4242;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
  const cases = [];
  const fixed = [[0, 125, 250], [250, 0], [255, 255, 255], [10, 255, 200, 255, 40], [255, 50, 60], [70, 80, 255], [125], [255], [0, 250, 0, 250, 0, 250, 0, 250]];
  for (const pts of fixed) { for (const w of [1, 2, 16, 47, 48, 72, 120]) { for (const bh of [5, 12, 28, 33]) { cases.push([pts, pts.length > 2 ? 1 : 0, w, bh]); } } }
  for (let k = 0; k < 120; k++) {
    const n = 1 + rnd() % 96, pts = [];
    for (let i = 0; i < n; i++) { pts.push(rnd() % 9 === 0 ? 255 : rnd() % 251); }
    cases.push([pts, rnd() % (n + 2), 16 + rnd() % 105, 5 + rnd() % 40]);
  }
  const out = runC(cases.map((c) => 'graph ' + [c[0].length, c[1], c[2], c[3]].concat(c[0]).join(' ') + '\n').join(''));
  assert.strictEqual(out.length, cases.length);
  cases.forEach((c, i) => {
    const levels = [], tops = [];
    for (let x = 0; x < c[2]; x++) { const l = fl.flGfxGraphLevel(c[0], x, c[2]); levels.push(l); tops.push(fl.flGfxGraphTop(l, c[3])); }
    const tx = fl.flGfxGraphTickX(c[1], c[0].length, c[2]);
    const t = fl.flGfxGraphTickRect(tx, c[3]);
    assert.deepStrictEqual(out[i], { cmd: 'graph', levels: levels, tops: tops, tickX: tx, tick: { x: t.x, y: t.y, w: t.w, h: t.h } }, JSON.stringify(c));
  });
});

test('graph axis tick runs and rects match the C code', { skip: !HAVE_GCC && 'no gcc' }, () => {
  let seed = 977;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const cases = [];
  for (let k = 0; k < 600; k++) {
    const n = 1 + rnd(96), w = 16 + rnd(105), h = 5 + rnd(45);
    const xp = rnd(8) === 0 ? 0 : (rnd(3) === 0 ? 1 + rnd(600) : 1 + rnd(n * 200));
    const yp = rnd(8) === 0 ? 0 : (rnd(3) === 0 ? 1 + rnd(2000) : 1 + rnd(20000));
    const x0 = xp ? rnd(xp) : 0, y0 = rnd(17000);
    cases.push([n, rnd(16), w, h, x0, xp, y0, yp]);   // [1]: the sides, bits l r b t
  }
  const out = runC(cases.map((c) => 'gticks ' + c.join(' ') + '\n').join(''));
  assert.strictEqual(out.length, cases.length);
  const arr = (r) => [r.x, r.y, r.w, r.h];
  cases.forEach((c, i) => {
    const [n, sides, w, h, x0, xp, y0, yp] = c;
    const room = [fl.flGfxGraphTicksW(!!(sides & 1), !!(sides & 2)), fl.flGfxGraphTicksH(!!(sides & 4), !!(sides & 8))];
    const tx = fl.flGfxTimeTicks(x0, xp, n, w), ty = fl.flGfxValueTicks(y0, yp, h);
    const xr = [], yr = [];
    for (let k = 0; k < (tx.bar ? 1 : tx.count) && k < 300; k++) { xr.push(arr(fl.flGfxTimeTickRect(tx, k, n, w, h))); }
    for (let k = 0; k < (ty.bar ? 1 : ty.count) && k < 300; k++) { yr.push(arr(fl.flGfxValueTickRect(ty, k, h))); }
    assert.deepStrictEqual(out[i], { cmd: 'gticks', room: room, tx: [tx.count, tx.bar ? 1 : 0], ty: [ty.count, ty.bar ? 1 : 0], xr: xr, yr: yr }, JSON.stringify(c));
  });
});

test('face_layout: the text ink rows (rise, lowest row, accent top, header rise / height) of the TS port equal the C ones over every font', () => {
  // the same sum as test_descender_extent in tests/test_widget_layout_calc.c (INK_PARITY_SUM)
  const texts = ['Thu', '9:30', 'Lääkäri', 'Gym yoga', 'ÄÖ Team', 'Çay 1,5', 'Åland (1)', '21°', ''];
  let sum = 0;
  for (let f = 0; f < fl.FL_METRICS.length; f++) {
    texts.forEach((t, i) => {
      const a = fl.flTextAccentTop(f, t);
      sum += (f + 1) * (i + 3) * (fl.flTextRise(f, t) + 2 * fl.flTextLow(f, t) + 3 * fl.flHeaderRise(f, t) +
        5 * fl.flHeaderHeight(f, t) + 7 * (a === fl.FL_NO_INK ? 0 : a) + (fl.flTextHasDescender(t) ? 11 : 0));
    });
  }
  assert.strictEqual(sum, 1954876);
  const m = { valueFont: 2, valueW: 40, inkH: 11, iconW: 0, iconH: 0, unitInline: false, valueDesc: false, unitDesc: false, headH: 9, headW: 30,
    valueRise: 6, valueText: true };
  assert.strictEqual(fl.flItemExtent(m).top, -9, 'a headed text value: the header ends at the font\'s tallest row, accents do not widen the gap');
  assert.strictEqual(fl.flItemExtent(Object.assign({}, m, { valueText: false })).top, -(9 + fl.FL_HEAD_GAP), 'a bar / icon keeps FL_HEAD_GAP');
});
