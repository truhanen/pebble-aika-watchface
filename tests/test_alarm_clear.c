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

  // ---- two signal sets (AlarmClear_eval)
  {
    const uint8_t B = ALARM_SIG_BORDER, V = ALARM_SIG_VIBE, H = ALARM_SIG_HIGHLIGHT;
    AlarmClearState s2[2] = { { 0, false }, { 0, false } };
    AlarmEval ev;
    // Signal 1 border, clear 5 min; Signal 2 vibrate + highlight, clear 10 min
    AlarmClear_eval(s2, false, B, 5, V | H, 10, T0, &ev);
    assert(!ev.place_active && ev.sig_active == 0 && ev.vibe_edge == 0 && !ev.changed[0] && !ev.changed[1]);
    AlarmClear_eval(s2, true, B, 5, V | H, 10, T0, &ev);              // both start together
    assert(ev.place_active && ev.sig_active == (B | V | H) && ev.vibe_edge == 2 && s2[0].since == T0 && s2[1].since == T0);
    AlarmClear_eval(s2, true, B, 5, V | H, 10, T0 + 299, &ev);
    assert(ev.place_active && ev.sig_active == (B | V | H) && ev.vibe_edge == 0);
    AlarmClear_eval(s2, true, B, 5, V | H, 10, T0 + 300, &ev);        // set 1 cleared, set 2 still on
    assert(ev.place_active && ev.sig_active == (V | H) && ev.changed[0] && !ev.changed[1] && s2[0].cleared && !s2[1].cleared);
    AlarmClear_eval(s2, true, B, 5, V | H, 10, T0 + 600, &ev);        // both cleared: placement off too
    assert(!ev.place_active && ev.sig_active == 0 && ev.changed[1]);
    AlarmClear_eval(s2, true, B, 5, V | H, 10, T0 + 9000, &ev);       // stays cleared
    assert(!ev.place_active && ev.sig_active == 0 && ev.vibe_edge == 0 && !ev.changed[0] && !ev.changed[1]);
    AlarmClear_eval(s2, false, B, 5, V | H, 10, T0 + 9060, &ev);      // re-arm both
    assert(!ev.place_active && s2[0].since == 0 && s2[1].since == 0 && !s2[0].cleared && !s2[1].cleared);
    AlarmClear_eval(s2, true, B, 5, V | H, 10, T0 + 9120, &ev);
    assert(ev.place_active && ev.vibe_edge == 2 && ev.sig_active == (B | V | H));

    // Signal 2 vibrate only fires its own edge; Signal 1 vibrate is bit 0
    AlarmClearState t[2] = { { 0, false }, { 0, false } };
    AlarmClear_eval(t, true, V, 0, B, 0, T0, &ev);
    assert(ev.vibe_edge == 1 && ev.sig_active == (V | B));

    // Signal 2 empty: its clear time is ignored, behaves as before; Signal 1 clears -> placement off
    AlarmClearState u[2] = { { 0, false }, { 0, false } };
    AlarmClear_eval(u, true, B | ALARM_PLACE_BLANK, 1, 0, 99, T0, &ev);
    assert(ev.place_active && ev.sig_active == B && u[1].since == 0);
    AlarmClear_eval(u, true, B | ALARM_PLACE_BLANK, 1, 0, 99, T0 + 60, &ev);
    assert(!ev.place_active && ev.sig_active == 0);

    // only Signal 2 has signals (Signal 1 placement only)
    AlarmClearState w[2] = { { 0, false }, { 0, false } };
    AlarmClear_eval(w, true, ALARM_PLACE_HIDDEN, 7, H, 1, T0, &ev);
    assert(ev.place_active && ev.sig_active == H && w[0].since == 0);
    AlarmClear_eval(w, true, ALARM_PLACE_HIDDEN, 7, H, 1, T0 + 60, &ev);
    assert(!ev.place_active && ev.sig_active == 0);

    // Show: counts as a signal, no other effect. Signal 1 = Show (Never), Signal 2 = Vibrate + Border, 5 min:
    // after Signal 2 clears the placement stays on, with no border
    const uint8_t S = ALARM_SIG_SHOW;
    AlarmClearState sh[2] = { { 0, false }, { 0, false } };
    AlarmClear_eval(sh, true, ALARM_PLACE_REPLACE | S, 0, V | B, 5, T0, &ev);
    assert(ev.place_active && ev.sig_active == (S | V | B) && ev.vibe_edge == 2);
    AlarmClear_eval(sh, true, ALARM_PLACE_REPLACE | S, 0, V | B, 5, T0 + 300, &ev);
    assert(!sh[0].cleared && sh[1].cleared && ev.place_active && ev.sig_active == S);
    AlarmClear_eval(sh, true, ALARM_PLACE_REPLACE | S, 0, V | B, 5, T0 + 86400, &ev);
    assert(ev.place_active);                          // Show with Never keeps it on
    AlarmClear_eval(sh, false, ALARM_PLACE_REPLACE | S, 0, V | B, 5, T0 + 86460, &ev);
    assert(!ev.place_active);
    // Show alone with a clear time clears like any set; Show does not vibrate
    AlarmClearState so[2] = { { 0, false }, { 0, false } };
    AlarmClear_eval(so, true, S, 2, 0, 0, T0, &ev);
    assert(ev.place_active && ev.vibe_edge == 0);
    AlarmClear_eval(so, true, S, 2, 0, 0, T0 + 120, &ev);
    assert(!ev.place_active && ev.sig_active == 0);
    // no counting set at all: inactive (AlarmList_parse never produces that: placement-only becomes Show)
    AlarmClearState nn[2] = { { 0, false }, { 0, false } };
    AlarmClear_eval(nn, true, ALARM_PLACE_REPLACE, 5, 0, 5, T0, &ev);
    assert(!ev.place_active && ev.sig_active == 0);

    // a persisted set 1 cleared / set 2 running state is honoured independently
    AlarmClearState p[2] = { { T0, true }, { T0, false } };
    AlarmClear_eval(p, true, B, 5, V, 10, T0 + 100, &ev);
    assert(ev.place_active && ev.sig_active == V && ev.vibe_edge == 0);
  }

  printf("alarm_clear: ok\n");
  return 0;
}
