// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "alarm_place.h"
#include "alarm_calc.h"

void AlarmPlace_resolve(const ApIn *in, int n, ApOut *out) {
  if (n > AP_MAX_SLOTS) { n = AP_MAX_SLOTS; }
  for (int i = 0; i < n; i++) {
    switch (in[i].place) {
      case ALARM_PLACE_BLANK:   out[i].kind = in[i].active ? AP_OWN : AP_BLANK; break;
      case ALARM_PLACE_HIDDEN:
      case ALARM_PLACE_REPLACE: out[i].kind = in[i].active ? AP_OWN : AP_NONE; break;   // the retired "Replaces above" (0x14) reads as Hidden
      default:                  out[i].kind = AP_OWN; break;
    }
  }
}
