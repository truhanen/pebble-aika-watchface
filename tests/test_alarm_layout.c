// SPDX-License-Identifier: GPL-3.0-only
// Host tests for src/c/alarm_layout.c (the Replace rule).
//   gcc -std=c11 -Wall -I src/c tests/test_alarm_layout.c src/c/alarm_layout.c
#include <assert.h>
#include <stdio.h>
#include "alarm_layout.h"

// slot kinds: N normal widget, E Empty, W replacer (target widget), Y replacer (target Empty);
// lower case = inactive replacer, upper = active
static int run(const char *kinds, int8_t *out) {
  AlSlotIn in[16];
  int n = 0;
  for (; kinds[n]; n++) {
    char k = kinds[n];
    in[n].is_empty = k == 'E';
    in[n].is_replacer = k == 'W' || k == 'w' || k == 'Y' || k == 'y';
    in[n].target_empty = k == 'Y' || k == 'y';
    in[n].active = k == 'W' || k == 'Y';
  }
  return AlarmLayout_resolve(in, n, out);
}

static void expect(const char *kinds, int visible, const int8_t *want) {
  int8_t out[16];
  assert(run(kinds, out) == visible);
  for (int i = 0; kinds[i]; i++) { assert(out[i] == want[i]); }
}

int main(void) {
  const int H = AL_HIDDEN;
  // no replacers: untouched
  expect("NEN", 3, (int8_t[]){ 0, 1, 2 });
  // none active: the replacers take no space
  expect("NwN", 2, (int8_t[]){ 0, H, 2 });
  expect("NEyw", 2, (int8_t[]){ 0, 1, H, H });
  // one active, target widget: it replaces the slot above (Empty included)
  expect("NNW", 2, (int8_t[]){ 0, 2, H });
  expect("NEW", 2, (int8_t[]){ 0, 2, H });
  // one active, target Empty: the nearest Empty above, skipping non-empty widgets
  expect("NENNY", 4, (int8_t[]){ 0, 4, 2, 3, H });
  // ... and Empty target with no Empty above: own slot
  expect("NNY", 3, (int8_t[]){ 0, 1, 2 });
  // first in column: own slot
  expect("WN", 2, (int8_t[]){ 0, 1 });
  expect("YN", 2, (int8_t[]){ 0, 1 });
  // A, B(R), C(R) both active: B in A, C has nothing above A: own slot
  expect("NWW", 2, (int8_t[]){ 1, H, 2 });
  // X, A, B(R), C(R): B in A, C in X
  expect("NNWW", 2, (int8_t[]){ 3, 2, H, H });
  // inactive replacer in between is skipped
  expect("NNwW", 2, (int8_t[]){ 0, 3, H, H });
  // no target left: own slot at its own position
  expect("NWWW", 3, (int8_t[]){ 1, H, 2, 3 });
  // mixed targets: Empty replacer first takes the Empty, the widget replacer takes the widget above it
  expect("NEYNW", 3, (int8_t[]){ 0, 2, H, 4, H });
  // a replacer is never a target: N, W(inactive), W(active) -> active takes N
  expect("NwW", 1, (int8_t[]){ 2, H, H });
  // an Empty already taken is skipped by the next Empty replacer
  expect("EEYY", 2, (int8_t[]){ 3, 2, H, H });
  printf("test_alarm_layout: OK\n");
  return 0;
}
