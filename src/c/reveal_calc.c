// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "reveal_calc.h"

RvDraw rv_decide(bool feature_on, bool only_on_shake, bool revealed) {
  if (!feature_on) { return RV_BELOW; }
  if (revealed) { return RV_ABOVE; }
  return only_on_shake ? RV_SKIP : RV_BELOW;
}

bool rv_revealed(const RvState *s) { return s->lit || s->tap_active; }

bool rv_on_backlight(RvState *s, bool on) {
  s->lit = on;
  if (on && s->tap_active) { s->tap_active = false; return true; }   // "while lit" takes over from the tap's timer
  return false;
}

bool rv_on_tap(RvState *s) {
  if (s->lit) { return false; }
  s->tap_active = true;
  return true;
}

void rv_on_tap_timeout(RvState *s) { s->tap_active = false; }

bool rv_firmware_at_least(int major, int minor, int patch, int min_major, int min_minor, int min_patch) {
  if (major != min_major) { return major > min_major; }
  if (minor != min_minor) { return minor > min_minor; }
  return patch >= min_patch;
}
