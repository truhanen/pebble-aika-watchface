// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

#include "warn_border_calc.h"

// Weighted luminance over the three 2-bit channels (0..27): r*3 + g*6 + b,
// >= 15 = light. An unweighted
// sum picks white on a saturated green (r=0,g=3,b=0: sum 3, "dark") even though green
// reads as light to the eye; weighting green heaviest fixes that.
static bool argb_is_light(uint8_t argb) {
  int r = (argb >> 4) & 0x3;
  int g = (argb >> 2) & 0x3;
  int b = argb & 0x3;
  return (r * 3 + g * 6 + b) >= 15;
}

uint8_t warn_border_color(bool wanted, uint8_t alarmBgArgb, uint8_t effectiveBgArgb) {
  if (!wanted) { return 0; }
  uint8_t c = alarmBgArgb;
  // Compare the visible RGB only: the same colour with a different alpha is still the
  // same colour on screen, and the frame would still be invisible.
  if ((c & 0x3F) == (effectiveBgArgb & 0x3F)) {
    return argb_is_light(effectiveBgArgb) ? WARN_BORDER_ARGB_BLACK : WARN_BORDER_ARGB_WHITE;
  }
  return c;
}
