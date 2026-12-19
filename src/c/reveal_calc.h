// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdbool.h>
#include <stdint.h>

/* Show units and headers when you wake the watch: the pure decisions (pebble-free, host-tested by tests/test_reveal_calc.c). */

typedef enum {
  RV_BELOW,   // drawn as always: below the hands, unshadowed
  RV_SKIP,    // not drawn now (an "only on shake" part outside a reveal)
  RV_ABOVE    // drawn above the hands, after the values, with a shadow (a reveal)
} RvDraw;

// Where a unit or a header is drawn this frame. `feature_on` = the global "Show units & headers when you wake the watch" setting
// (it only enables the per-widget options: off, everything draws as always), `only_on_shake` = the widget's own "Only when awake"
// option for this part (the stored name stays), `revealed` = a reveal is running (rv_revealed).
RvDraw rv_decide(bool feature_on, bool only_on_shake, bool revealed);

/* When a reveal runs. Two triggers: the backlight is on (it reveals while it is lit and ends when it turns fully off), and, for
   a light that stays off (the ambient sensor in bright light, the backlight disabled), a tap (a shake) reveals for RV_TAP_MS.
   A backlight-on during a tap reveal switches to "while lit" (the tap timer no longer matters); a tap while lit changes nothing. */
#define RV_TAP_MS 4000
typedef struct {
  bool lit;          // the backlight is on in any form
  bool tap_active;   // a tap reveal is running (its timer, owned by the caller)
} RvState;
// Is a reveal running?
bool rv_revealed(const RvState *s);
// The backlight turned on / fully off. Returns true when the caller's tap timer is no longer needed (cancel it).
bool rv_on_backlight(RvState *s, bool on);
// A tap. Returns true when the caller (re)starts its RV_TAP_MS timer (a tap while lit does nothing: false).
bool rv_on_tap(RvState *s);
// The tap timer ran out.
void rv_on_tap_timeout(RvState *s);
// Is firmware major.minor.patch at least min_*? (the backlight service is used only on a firmware known to have it)
bool rv_firmware_at_least(int major, int minor, int patch, int min_major, int min_minor, int min_patch);
