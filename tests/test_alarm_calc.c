// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_alarm_calc.c src/c/alarm_calc.c
#include "alarm_calc.h"
#include <assert.h>
#include <stdio.h>

static void check(uint8_t op, int32_t th, int32_t v, bool lt, bool le, bool eq, bool ge, bool gt) {
  (void)op;
  assert(AlarmCalc_active(ALARM_OP_LT, th, true, v) == lt);
  assert(AlarmCalc_active(ALARM_OP_LE, th, true, v) == le);
  assert(AlarmCalc_active(ALARM_OP_EQ, th, true, v) == eq);
  assert(AlarmCalc_active(ALARM_OP_GE, th, true, v) == ge);
  assert(AlarmCalc_active(ALARM_OP_GT, th, true, v) == gt);
}

int main(void) {
  // below / equal / above, for every operator
  check(0, 10000, 9999,  true,  true,  false, false, false);
  check(0, 10000, 10000, false, true,  true,  true,  false);
  check(0, 10000, 10001, false, false, false, true,  true);
  // negatives
  check(0, -5000, -5001, true,  true,  false, false, false);
  check(0, -5000, -5000, false, true,  true,  true,  false);
  check(0, -5000, -4999, false, false, false, true,  true);
  check(0, -1, 0, false, false, false, true, true);
  // large values and int32 limits
  check(0, 2000000000, 2000000000, false, true, true, true, false);
  check(0, INT32_MAX, INT32_MAX - 1, true, true, false, false, false);
  check(0, INT32_MAX, INT32_MAX, false, true, true, true, false);
  check(0, INT32_MIN, INT32_MIN, false, true, true, true, false);
  check(0, INT32_MIN, INT32_MIN + 1, false, false, false, true, true);
  check(0, INT32_MIN, INT32_MAX, false, false, false, true, true);
  // booleans: On = 1000, Off = 0
  assert(AlarmCalc_active(ALARM_OP_EQ, 0, true, 0));
  assert(!AlarmCalc_active(ALARM_OP_EQ, 0, true, 1000));
  assert(AlarmCalc_active(ALARM_OP_EQ, 1000, true, 1000));
  assert(!AlarmCalc_active(ALARM_OP_EQ, 1000, true, 0));
  assert(AlarmCalc_active(ALARM_OP_LT, 1000, true, 0));
  assert(AlarmCalc_active(ALARM_OP_GE, 1000, true, 1000));
  // no value is never active, whatever the operator
  for (int op = 0; op < ALARM_OP_COUNT; op++) {
    assert(!AlarmCalc_active((uint8_t)op, 0, false, 0));
    assert(!AlarmCalc_active((uint8_t)op, 100, false, 50));
  }
  // an unknown op is never active
  assert(!AlarmCalc_active(5, 0, true, 0));
  assert(!AlarmCalc_active(255, 0, true, 0));
  // signal bits are distinct, within the 5-bit field; the placement is bits 2 and 4
  assert((ALARM_SIG_BORDER | ALARM_SIG_VIBE | ALARM_SIG_HIGHLIGHT | ALARM_PLACE_MASK) == ALARM_SIG_MASK);
  assert(ALARM_PLACE_BLANK == 4 && ALARM_PLACE_HIDDEN == 16 && ALARM_PLACE_REPLACE == 20);
  assert((ALARM_PLACE_BLANK | ALARM_PLACE_HIDDEN) == ALARM_PLACE_REPLACE);
  assert(AlarmCalc_place(0) == ALARM_PLACE_ALWAYS);
  assert(AlarmCalc_place(ALARM_SIG_BORDER | ALARM_SIG_HIGHLIGHT) == ALARM_PLACE_ALWAYS);
  assert(AlarmCalc_place(0x1F) == ALARM_PLACE_REPLACE);
  assert(AlarmCalc_place(ALARM_PLACE_BLANK | ALARM_SIG_VIBE) == ALARM_PLACE_BLANK);
  assert(AlarmCalc_place(ALARM_PLACE_HIDDEN | ALARM_SIG_BORDER) == ALARM_PLACE_HIDDEN);
  printf("test_alarm_calc: OK\n");
  return 0;
}
