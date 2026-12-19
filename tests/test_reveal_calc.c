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

  // the duration setting: 3, 4, 6 s; anything else is 4
  assert(rv_clamp_seconds(3) == 3 && rv_clamp_seconds(4) == 4 && rv_clamp_seconds(6) == 6);
  assert(rv_clamp_seconds(0) == 4 && rv_clamp_seconds(5) == 4 && rv_clamp_seconds(7) == 4 && rv_clamp_seconds(-3) == 4 && rv_clamp_seconds(255) == 4);

  printf("test_reveal_calc: all passed\n");
  return 0;
}
