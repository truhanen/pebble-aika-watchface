// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Alarm placement port (flAlarmPlaceResolve / flApplyAlarms), mirroring tests/test_alarm_place.c.
const { test } = require('node:test');
const assert = require('node:assert');
const fl = require('../src/pkjs/face_layout');

const AL = fl.FL_PLACE_ALWAYS, BL = fl.FL_PLACE_BLANK, HI = fl.FL_PLACE_HIDDEN, RE = fl.FL_PLACE_REPLACE;
const mk = (p, a) => p.map((place, i) => ({ place, active: !!a[i] }));
const kinds = (o) => o.map((x) => x.kind);

test('none active: Always drawn, Blank keeps space, Hidden and Replace take none', () => {
  const o = fl.flAlarmPlaceResolve(mk([AL, BL, HI, RE], [0, 0, 0, 0]), 7);
  assert.deepStrictEqual(kinds(o), [fl.FL_AP_OWN, fl.FL_AP_BLANK, fl.FL_AP_NONE, fl.FL_AP_NONE]);
});

test('a replacer takes the slot of the nearest non-replacer above', () => {
  const o = fl.flAlarmPlaceResolve(mk([AL, BL, HI, RE], [0, 1, 1, 1]), 7);
  assert.deepStrictEqual(kinds(o), [fl.FL_AP_OWN, fl.FL_AP_OWN, fl.FL_AP_REPLACER, fl.FL_AP_NONE]);
  assert.strictEqual(o[2].from, 3);
});

test('an inactive Hidden above is skipped as a target; a Blank-inactive one is valid', () => {
  let o = fl.flAlarmPlaceResolve(mk([AL, HI, RE], [0, 0, 1]), 0);
  assert.deepStrictEqual(kinds(o), [fl.FL_AP_REPLACER, fl.FL_AP_NONE, fl.FL_AP_NONE]);
  assert.strictEqual(o[0].from, 2);
  o = fl.flAlarmPlaceResolve(mk([BL, RE], [0, 1]), 0);
  assert.deepStrictEqual(kinds(o), [fl.FL_AP_REPLACER, fl.FL_AP_NONE]);
});

test('a first-in-column replacer acts as Hidden', () => {
  const o = fl.flAlarmPlaceResolve(mk([RE, AL], [1, 0]), 0);
  assert.deepStrictEqual(kinds(o), [fl.FL_AP_OWN, fl.FL_AP_OWN]);
});

test('several replacers of one target rotate by minute', () => {
  const ins = mk([AL, RE, RE, RE], [0, 1, 1, 1]);
  assert.strictEqual(fl.flAlarmPlaceResolve(ins, 0)[0].from, 1);
  assert.strictEqual(fl.flAlarmPlaceResolve(ins, 1)[0].from, 2);
  assert.strictEqual(fl.flAlarmPlaceResolve(ins, 5)[0].from, 3);
  assert.strictEqual(fl.flAlarmPlaceResolve(ins, 1440 + 3)[0].from, 1);
});

test('flApplyAlarms compacts the column and re-measures replaced slots', () => {
  const d = (w) => ({ valueFont: 5, valueW: w, inkH: 18, iconW: 0, iconH: 0, unitInline: false, valueDesc: false,
    unitDesc: false, headH: 0, headW: 0 });
  const tall = Object.assign(d(10), { inkH: 30, valueFont: 11 });
  const col = [{ dims: d(10), slotH: 18 }, { dims: d(20) }, { dims: d(30) }, { dims: tall }];
  const ins = [{ place: AL, active: false }, { place: BL, active: false }, { place: HI, active: false },
    { place: RE, active: true, highlight: true }];
  const calls = [];
  const out = fl.flApplyAlarms(col, ins, 0, (t, f) => { calls.push([t, f]); return d(99); });
  // slot 2 (Hidden, inactive) is dropped; the replacer targets slot 1 (Blank, inactive) and is dropped itself
  assert.deepStrictEqual(calls, [[1, 3]]);
  assert.deepStrictEqual(out.map((x) => [x.src, x.hidden, x.highlight, x.from]), [[0, false, false, -1], [1, false, true, 3]]);
  assert.strictEqual(out[1].dims.valueW, 99);
  assert.strictEqual(out[1].slotH, 18);   // at least the target's own height
});
