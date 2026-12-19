// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "reveal_calc.h"

RvDraw rv_decide(bool feature_on, bool only_on_shake, bool revealed) {
  if (!feature_on) { return RV_BELOW; }
  if (revealed) { return RV_ABOVE; }
  return only_on_shake ? RV_SKIP : RV_BELOW;
}

int rv_clamp_seconds(int v) {
  return (v == 3 || v == 4 || v == 6) ? v : RV_SECONDS_DEFAULT;
}
