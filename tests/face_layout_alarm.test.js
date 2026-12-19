// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Alarm placement port (flAlarmPlaceResolve / flApplyAlarms), mirroring tests/test_alarm_place.c.
const { test } = require('node:test');
const assert = require('node:assert');
const fl = require('../src/pkjs/face_layout');

const AL = fl.FL_PLACE_ALWAYS, BL = fl.FL_PLACE_BLANK, HI = fl.FL_PLACE_HIDDEN, RE = fl.FL_PLACE_REPLACE;
const mk = (p, a) => p.map((place, i) => ({ place, active: !!a[i] }));
const kinds = (o) => o.map((x) => x.kind);

test('none active: Always drawn, Blank keeps space, Hidden and the retired Replace take none', () => {
  const o = fl.flAlarmPlaceResolve(mk([AL, BL, HI, RE], [0, 0, 0, 0]));
  assert.deepStrictEqual(kinds(o), [fl.FL_AP_OWN, fl.FL_AP_BLANK, fl.FL_AP_NONE, fl.FL_AP_NONE]);
});

test('all active: every slot draws itself; the retired Replace acts as Hidden and replaces nothing', () => {
  const o = fl.flAlarmPlaceResolve(mk([AL, BL, HI, RE], [0, 1, 1, 1]));
  assert.deepStrictEqual(kinds(o), [fl.FL_AP_OWN, fl.FL_AP_OWN, fl.FL_AP_OWN, fl.FL_AP_OWN]);
  assert.strictEqual(fl.FL_AP_REPLACER, undefined);
});

test('flApplyAlarms compacts the column: Hidden-while-off dropped, Blank-while-off hidden, highlight when active', () => {
  const d = (w) => ({ valueFont: 5, valueW: w, inkH: 18, iconW: 0, iconH: 0, unitInline: false, valueDesc: false,
    unitDesc: false, headH: 0, headW: 0 });
  const col = [{ dims: d(10), slotH: 18 }, { dims: d(20) }, { dims: d(30) }, { dims: d(40) }];
  const ins = [{ place: AL, active: false }, { place: BL, active: false }, { place: HI, active: false },
    { place: RE, active: true, highlight: true }];
  const out = fl.flApplyAlarms(col, ins);
  assert.deepStrictEqual(out.map((x) => [x.src, x.hidden, x.highlight, x.from]), [[0, false, false, -1], [1, true, false, -1], [3, false, true, -1]]);
});
