// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdbool.h>
#include <stdint.h>

/* Show units and headers on a shake: the pure decisions (pebble-free, host-tested by tests/test_reveal_calc.c). */

typedef enum {
  RV_BELOW,   // drawn as always: below the hands, unshadowed
  RV_SKIP,    // not drawn now (an "only on shake" part outside a reveal)
  RV_ABOVE    // drawn above the hands, after the values, with a shadow (a reveal)
} RvDraw;

// Where a unit or a header is drawn this frame. `feature_on` = the global "Shake to show units & headers" setting (it
// only enables the per-widget options: off, everything draws as always), `only_on_shake` = the widget's own option for
// this part, `revealed` = a reveal is running.
RvDraw rv_decide(bool feature_on, bool only_on_shake, bool revealed);

// The reveal duration setting (seconds): 3, 4 or 6; anything else is the default 4.
#define RV_SECONDS_DEFAULT 4
int rv_clamp_seconds(int v);
