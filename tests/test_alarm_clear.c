// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_alarm_clear.c src/c/alarm_clear.c
#include "alarm_clear.h"
#include <assert.h>
#include <stdio.h>

int main(void) {
  AlarmClearState st = { 0, false };
  bool rising, changed;
  const uint32_t T0 = 1000000;

  // false stays inactive, no change
  assert(!AlarmClear_step(&st, false, 10, T0, &rising, &changed) && !rising && !changed);

  // condition begins: active, rising, timer starts
  assert(AlarmClear_step(&st, true, 10, T0, &rising, &changed) && rising && changed && st.since == T0);
  // still holding before N minutes: active, no new edge
  assert(AlarmClear_step(&st, true, 10, T0 + 599, &rising, &changed) && !rising && !changed);
  // at exactly N minutes: cleared (inactive), no edge
  assert(!AlarmClear_step(&st, true, 10, T0 + 600, &rising, &changed) && !rising && changed && st.cleared);
  // stays cleared while the condition holds, however long
  assert(!AlarmClear_step(&st, true, 10, T0 + 5000, &rising, &changed) && !rising && !changed);
  // a false evaluation re-arms ...
  assert(!AlarmClear_step(&st, false, 10, T0 + 5060, &rising, &changed) && changed && st.since == 0 && !st.cleared);
  // ... and the next true fires again (rising) and counts from there
  assert(AlarmClear_step(&st, true, 10, T0 + 5120, &rising, &changed) && rising);
  assert(AlarmClear_step(&st, true, 10, T0 + 5120 + 599, &rising, &changed) && !rising);
  assert(!AlarmClear_step(&st, true, 10, T0 + 5120 + 600, &rising, &changed));

  // Never (0): never clears
  AlarmClearState nv = { 0, false };
  assert(AlarmClear_step(&nv, true, 0, T0, &rising, &changed) && rising);
  assert(AlarmClear_step(&nv, true, 0, T0 + 10 * 86400, &rising, &changed) && !rising && !nv.cleared);

  // a persisted state (since in the past, cleared) is honoured
  AlarmClearState rs = { T0, true };
  assert(!AlarmClear_step(&rs, true, 5, T0 + 100, &rising, &changed) && !rising && !changed);
  AlarmClearState rs2 = { T0, false };               // restart mid-timer: continues, does not vibrate
  assert(AlarmClear_step(&rs2, true, 5, T0 + 100, &rising, &changed) && !rising);
  assert(!AlarmClear_step(&rs2, true, 5, T0 + 300, &rising, &changed) && rs2.cleared);

  // the clock set back: the timer restarts, still active
  AlarmClearState cb = { T0, false };
  assert(AlarmClear_step(&cb, true, 1, T0 - 5000, &rising, &changed) && !rising && cb.since == T0 - 5000);

  // maximum 240 min
  AlarmClearState mx = { 0, false };
  AlarmClear_step(&mx, true, 240, T0, &rising, &changed);
  assert(AlarmClear_step(&mx, true, 240, T0 + 240 * 60 - 1, &rising, &changed));
  assert(!AlarmClear_step(&mx, true, 240, T0 + 240 * 60, &rising, &changed));

  // check byte differs for changed condition / clear time
  assert(AlarmClear_check(0, 100, 10) != AlarmClear_check(0, 100, 11));
  assert(AlarmClear_check(0, 100, 10) != AlarmClear_check(1, 100, 10));
  assert(AlarmClear_check(0, 100, 10) != AlarmClear_check(0, 101, 10));

  printf("alarm_clear: ok\n");
  return 0;
}
