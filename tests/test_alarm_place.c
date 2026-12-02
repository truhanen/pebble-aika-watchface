// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_alarm_place.c src/c/alarm_place.c src/c/alarm_calc.c
#include "alarm_place.h"
#include "alarm_calc.h"
#include <assert.h>
#include <stdio.h>

#define AL ALARM_PLACE_ALWAYS
#define BL ALARM_PLACE_BLANK
#define HI ALARM_PLACE_HIDDEN
#define RE ALARM_PLACE_REPLACE

static void run(const uint8_t *pl, const int *act, int n, int minute, ApOut *out) {
  ApIn in[AP_MAX_SLOTS];
  for (int i = 0; i < n; i++) { in[i].place = pl[i]; in[i].active = act[i] != 0; }
  AlarmPlace_resolve(in, n, minute, out);
}

int main(void) {
  ApOut o[AP_MAX_SLOTS];
  // none active: Always drawn, Blank keeps space, Hidden and Replace take none
  { uint8_t p[] = { AL, BL, HI, RE }; int a[] = { 0, 0, 0, 0 };
    run(p, a, 4, 7, o);
    assert(o[0].kind == AP_OWN && o[1].kind == AP_BLANK && o[2].kind == AP_NONE && o[3].kind == AP_NONE); }
  // all active: Blank and Hidden draw themselves; the replacer replaces the nearest non-replacer above (Hidden active)
  { uint8_t p[] = { AL, BL, HI, RE }; int a[] = { 0, 1, 1, 1 };
    run(p, a, 4, 7, o);
    assert(o[0].kind == AP_OWN && o[1].kind == AP_OWN);
    assert(o[2].kind == AP_REPLACER && o[2].from == 3 && o[3].kind == AP_NONE); }
  // Blank off and on
  { uint8_t p[] = { BL }; int a[] = { 0 }; run(p, a, 1, 0, o); assert(o[0].kind == AP_BLANK);
    a[0] = 1; run(p, a, 1, 0, o); assert(o[0].kind == AP_OWN && o[0].from == -1); }
  // Hidden off (no space) and on (own slot)
  { uint8_t p[] = { AL, HI }; int a[] = { 0, 0 }; run(p, a, 2, 0, o); assert(o[1].kind == AP_NONE);
    a[1] = 1; run(p, a, 2, 0, o); assert(o[0].kind == AP_OWN && o[1].kind == AP_OWN); }
  // one active replacer: drawn in the slot above, its own slot is gone
  { uint8_t p[] = { AL, RE }; int a[] = { 0, 1 }; run(p, a, 2, 5, o);
    assert(o[0].kind == AP_REPLACER && o[0].from == 1 && o[1].kind == AP_NONE); }
  // an inactive replacer takes no space and leaves the target alone
  { uint8_t p[] = { AL, RE }; int a[] = { 0, 0 }; run(p, a, 2, 5, o);
    assert(o[0].kind == AP_OWN && o[1].kind == AP_NONE); }
  // A, B(R), C(R) both active: rotate by minute
  { uint8_t p[] = { AL, RE, RE }; int a[] = { 0, 1, 1 };
    for (int m = 100; m < 104; m++) {
      run(p, a, 3, m, o);
      int want = 1 + (m % 2);
      assert(o[0].kind == AP_REPLACER && o[0].from == want);
      assert(o[1].kind == AP_NONE && o[2].kind == AP_NONE);
    } }
  // only the second of two replacers active: always that one
  { uint8_t p[] = { AL, RE, RE }; int a[] = { 0, 0, 1 };
    run(p, a, 3, 100, o); assert(o[0].kind == AP_REPLACER && o[0].from == 2);
    run(p, a, 3, 101, o); assert(o[0].kind == AP_REPLACER && o[0].from == 2); }
  // three replacers: minute % 3
  { uint8_t p[] = { AL, RE, RE, RE }; int a[] = { 0, 1, 1, 1 };
    for (int m = 0; m < 6; m++) { run(p, a, 4, m, o); assert(o[0].from == 1 + (m % 3)); } }
  // a replacer first in the column acts as Hidden (own slot while active)
  { uint8_t p[] = { RE, AL }; int a[] = { 1, 0 }; run(p, a, 2, 3, o);
    assert(o[0].kind == AP_OWN && o[1].kind == AP_OWN);
    a[0] = 0; run(p, a, 2, 3, o); assert(o[0].kind == AP_NONE); }
  // a target that is Hidden-and-inactive is skipped: the next one up is used
  { uint8_t p[] = { AL, HI, RE }; int a[] = { 0, 0, 1 }; run(p, a, 3, 9, o);
    assert(o[0].kind == AP_REPLACER && o[0].from == 2 && o[1].kind == AP_NONE && o[2].kind == AP_NONE); }
  // ... but a Hidden-inactive target with nothing above it: acts as Hidden
  { uint8_t p[] = { HI, RE }; int a[] = { 0, 1 }; run(p, a, 2, 9, o);
    assert(o[0].kind == AP_NONE && o[1].kind == AP_OWN); }
  // a Blank-inactive target is valid: its blank slot shows the replacer
  { uint8_t p[] = { AL, BL, RE }; int a[] = { 0, 0, 1 }; run(p, a, 3, 9, o);
    assert(o[0].kind == AP_OWN && o[1].kind == AP_REPLACER && o[1].from == 2 && o[2].kind == AP_NONE); }
  // replacers separated by a non-replacer have different targets
  { uint8_t p[] = { AL, RE, AL, RE }; int a[] = { 0, 1, 0, 1 }; run(p, a, 4, 1, o);
    assert(o[0].kind == AP_REPLACER && o[0].from == 1 && o[2].kind == AP_REPLACER && o[2].from == 3); }
  // an inactive replacer between a target and an active replacer is skipped over
  { uint8_t p[] = { AL, RE, RE }; int a[] = { 0, 0, 1 }; run(p, a, 3, 0, o);
    assert(o[0].from == 2 && o[1].kind == AP_NONE); }
  printf("test_alarm_place: OK\n");
  return 0;
}
