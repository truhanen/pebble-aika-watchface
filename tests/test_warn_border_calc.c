// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
//
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_warn_border_calc.c src/c/warn_border_calc.c
#include "warn_border_calc.h"
#include <assert.h>
#include <stdio.h>

// Raw GColor8 argb bytes (a<<6 | r<<4 | g<<2 | b), so this test needs no SDK header.
#define BLACK  0xC0
#define WHITE  0xFF
#define RED    0xF0
#define YELLOW 0xFC
#define DKGRAY 0xD5  /* a3 r1 g1 b1 -- dark, so the guard must pick white */
#define LTGRAY 0xEA  /* a3 r2 g2 b2 -- light, so the guard must pick black */
#define GREEN  0xCC  /* a3 r0 g3 b0 -- saturated green: unweighted sum (3) reads dark and
                         picks white (~1.4:1 contrast); weighted luminance (18) reads light
                         and correctly picks black (~5.6:1) */

int main(void) {
  // ---- no border wanted: nothing, whatever the colours
  assert(warn_border_color(false, RED, BLACK) == 0);
  assert(warn_border_color(false, RED, RED) == 0);

  // ---- the alarm background colour is used as is when it differs from the face background
  assert(warn_border_color(true, RED, BLACK) == RED);
  assert(warn_border_color(true, YELLOW, WHITE) == YELLOW);

  // ---- invisibility guard: colour equal to the background is replaced by a contrasting
  // black/white. Without this the frame vanishes on the 1-bit boards (every colour maps
  // to black or white) and whenever the night background matches the alarm colour.
  assert(warn_border_color(true, RED, RED) == WHITE);     // dark red bg -> white
  assert(warn_border_color(true, WHITE, WHITE) == BLACK); // white bg -> black
  assert(warn_border_color(true, BLACK, BLACK) == WHITE); // black bg -> white
  assert(warn_border_color(true, YELLOW, YELLOW) == BLACK);       // light yellow bg -> black
  assert(warn_border_color(true, DKGRAY, DKGRAY) == WHITE);
  assert(warn_border_color(true, LTGRAY, LTGRAY) == BLACK);

  // Alpha bits must not defeat the comparison: the same RGB with a different alpha is
  // still the same visible colour, so the guard must still fire.
  assert(warn_border_color(true, RED, (uint8_t)(RED & 0x3F)) == WHITE);

  // Weighted luminance: a saturated green background with a green alarm colour must
  // resolve to BLACK (green reads as light to the eye; an unweighted channel sum wrongly
  // reads it as dark and would pick white -- ~1.4:1 contrast).
  assert(warn_border_color(true, GREEN, GREEN) == BLACK);

  printf("PASS\n");
  return 0;
}
