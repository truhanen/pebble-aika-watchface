// SPDX-License-Identifier: GPL-3.0-only
// Host tests for src/c/alarm_layout.c (the Replace rule).
//   gcc -std=c11 -Wall -I src/c tests/test_alarm_layout.c src/c/alarm_layout.c
#include <assert.h>
#include <stdio.h>
#include "alarm_layout.h"

// slot kinds: N normal widget, E Empty, Y replacer (target: an Empty above); lower case y = inactive, Y = active
static int run(const char *kinds, int8_t *out) {
  AlSlotIn in[16];
  int n = 0;
  for (; kinds[n]; n++) {
    char k = kinds[n];
    in[n].is_empty = k == 'E';
    in[n].is_replacer = k == 'Y' || k == 'y';
    in[n].active = k == 'Y';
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
  expect("NyN", 2, (int8_t[]){ 0, H, 2 });
  expect("NEyy", 2, (int8_t[]){ 0, 1, H, H });
  // one active: the nearest Empty above, skipping non-empty widgets
  expect("NENNY", 4, (int8_t[]){ 0, 4, 2, 3, H });
  expect("NEY", 2, (int8_t[]){ 0, 2, H });
  // no Empty above: own slot
  expect("NNY", 3, (int8_t[]){ 0, 1, 2 });
  // first in column: own slot
  expect("YN", 2, (int8_t[]){ 0, 1 });
  // E, Y, Y both active: the first takes the Empty, the second has none left: own slot
  expect("EYY", 2, (int8_t[]){ 1, H, 2 });
  // E, E, Y, Y: chain upward over the Empties
  expect("EEYY", 2, (int8_t[]){ 3, 2, H, H });
  // an inactive replacer in between is skipped (it is no target); the active one takes the nearest Empty
  expect("EEyY", 2, (int8_t[]){ 0, 3, H, H });
  printf("test_alarm_layout: OK\n");
  return 0;
}
