// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_alarm_place.c src/c/alarm_place.c src/c/alarm_calc.c
#include "alarm_place.h"
#include "alarm_calc.h"
#include <assert.h>
#include <stdio.h>

#define AL ALARM_PLACE_ALWAYS
#define BL ALARM_PLACE_BLANK
#define HI ALARM_PLACE_HIDDEN
#define RE ALARM_PLACE_REPLACE   // retired: reads as Hidden

static void run(const uint8_t *pl, const int *act, int n, ApOut *out) {
  ApIn in[AP_MAX_SLOTS];
  for (int i = 0; i < n; i++) { in[i].place = pl[i]; in[i].active = act[i] != 0; }
  AlarmPlace_resolve(in, n, out);
}

int main(void) {
  ApOut o[AP_MAX_SLOTS];
  // none active: Always drawn, Blank keeps space, Hidden (and the retired Replace) take none
  { uint8_t p[] = { AL, BL, HI, RE }; int a[] = { 0, 0, 0, 0 };
    run(p, a, 4, o);
    assert(o[0].kind == AP_OWN && o[1].kind == AP_BLANK && o[2].kind == AP_NONE && o[3].kind == AP_NONE); }
  // all active: everything draws itself in its own slot (the retired Replace no longer replaces anything)
  { uint8_t p[] = { AL, BL, HI, RE }; int a[] = { 0, 1, 1, 1 };
    run(p, a, 4, o);
    assert(o[0].kind == AP_OWN && o[1].kind == AP_OWN && o[2].kind == AP_OWN && o[3].kind == AP_OWN); }
  // Blank off and on
  { uint8_t p[] = { BL }; int a[] = { 0 }; run(p, a, 1, o); assert(o[0].kind == AP_BLANK);
    a[0] = 1; run(p, a, 1, o); assert(o[0].kind == AP_OWN); }
  // Hidden off (no space) and on (own slot)
  { uint8_t p[] = { AL, HI }; int a[] = { 0, 0 }; run(p, a, 2, o); assert(o[1].kind == AP_NONE);
    a[1] = 1; run(p, a, 2, o); assert(o[0].kind == AP_OWN && o[1].kind == AP_OWN); }
  // the retired 0x14 acts as Hidden: off takes no space, on draws in its own slot; the slot above is left alone
  { uint8_t p[] = { AL, RE }; int a[] = { 0, 1 }; run(p, a, 2, o);
    assert(o[0].kind == AP_OWN && o[1].kind == AP_OWN);
    a[1] = 0; run(p, a, 2, o); assert(o[0].kind == AP_OWN && o[1].kind == AP_NONE); }
  // an active Always slot is drawn whatever its alarm
  { uint8_t p[] = { AL }; int a[] = { 1 }; run(p, a, 1, o); assert(o[0].kind == AP_OWN); }
  printf("test_alarm_place: OK\n");
  return 0;
}
