// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_reveal_calc.c src/c/reveal_calc.c
#include "reveal_calc.h"
#include <assert.h>
#include <stdio.h>

int main(void) {
  // the global switch off: everything draws as always, whatever the widget asks and whether or not a reveal runs
  for (int o = 0; o < 2; o++) {
    for (int r = 0; r < 2; r++) { assert(rv_decide(false, o, r) == RV_BELOW); }
  }
  // on, no reveal: an "only on shake" part is not drawn, the others as always
  assert(rv_decide(true, false, false) == RV_BELOW);
  assert(rv_decide(true, true, false) == RV_SKIP);
  // on, revealed: every unit and header above the hands, the always-on ones too
  assert(rv_decide(true, false, true) == RV_ABOVE);
  assert(rv_decide(true, true, true) == RV_ABOVE);

  // the triggers: lit / tap / off
  RvState st = { false, false };
  assert(!rv_revealed(&st));
  assert(rv_on_tap(&st) && st.tap_active && rv_revealed(&st));             // a tap (the light stays off): reveals, the timer starts
  assert(rv_on_tap(&st) && st.tap_active);                                 // another tap restarts the timer
  rv_on_tap_timeout(&st);
  assert(!rv_revealed(&st));                                               // 4 s later: over
  assert(RV_TAP_MS == 4000);
  assert(!rv_on_backlight(&st, true) && st.lit && rv_revealed(&st));       // the light comes on: revealed while it is lit
  assert(!rv_on_tap(&st) && !st.tap_active && rv_revealed(&st));           // a tap while lit changes nothing (no timer)
  assert(!rv_on_backlight(&st, false) && !st.lit && !rv_revealed(&st));   // fully off: over
  assert(rv_on_tap(&st));                                                  // a tap reveal, then the light comes on during it
  assert(rv_on_backlight(&st, true) && !st.tap_active && st.lit && rv_revealed(&st));   // "while lit": the tap timer is cancelled
  rv_on_tap_timeout(&st);                                                  // (a stray timeout changes nothing while lit)
  assert(rv_revealed(&st));
  assert(!rv_on_backlight(&st, false) && !rv_revealed(&st));               // the light goes out: over at once, not 4 s later
  assert(!rv_on_backlight(&st, false) && !rv_revealed(&st));               // a repeated off is harmless

  // the firmware gate for the backlight service
  assert(rv_firmware_at_least(4, 9, 169, 4, 9, 169) && rv_firmware_at_least(4, 9, 200, 4, 9, 169) && rv_firmware_at_least(4, 10, 0, 4, 9, 169));
  assert(rv_firmware_at_least(5, 0, 0, 4, 9, 169) && !rv_firmware_at_least(4, 9, 168, 4, 9, 169) && !rv_firmware_at_least(4, 8, 999, 4, 9, 169));
  assert(!rv_firmware_at_least(3, 99, 99, 4, 9, 169) && !rv_firmware_at_least(0, 0, 0, 4, 9, 169));

  printf("test_reveal_calc: all passed\n");
  return 0;
}
