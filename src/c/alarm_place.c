// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
#include "alarm_place.h"
#include "alarm_calc.h"

// The slot an active replacer at `i` draws in, or -1 (none: it acts as Hidden).
static int target_of(const ApIn *in, int i) {
  for (int j = i - 1; j >= 0; j--) {
    if (in[j].place == ALARM_PLACE_REPLACE) { continue; }
    if (in[j].place == ALARM_PLACE_HIDDEN && !in[j].active) { continue; }
    return j;
  }
  return -1;
}

void AlarmPlace_resolve(const ApIn *in, int n, int minute_of_day, ApOut *out) {
  if (n > AP_MAX_SLOTS) { n = AP_MAX_SLOTS; }
  int target[AP_MAX_SLOTS];
  for (int i = 0; i < n; i++) {
    out[i].from = -1;
    target[i] = -1;
    switch (in[i].place) {
      case ALARM_PLACE_BLANK:   out[i].kind = in[i].active ? AP_OWN : AP_BLANK; break;
      case ALARM_PLACE_HIDDEN:  out[i].kind = in[i].active ? AP_OWN : AP_NONE; break;
      case ALARM_PLACE_REPLACE:
        if (!in[i].active) { out[i].kind = AP_NONE; break; }
        target[i] = target_of(in, i);
        out[i].kind = target[i] < 0 ? AP_OWN : AP_NONE;   // no target: acts as Hidden
        break;
      default:                  out[i].kind = AP_OWN; break;
    }
  }
  // the rotation: the replacers of one target, top-down; (minute % count)-th is shown
  int m = minute_of_day < 0 ? 0 : minute_of_day;
  for (int t = 0; t < n; t++) {
    int cnt = 0;
    for (int i = t + 1; i < n; i++) { if (target[i] == t) { cnt++; } }
    if (cnt == 0) { continue; }
    int pick = m % cnt;
    for (int i = t + 1; i < n; i++) {
      if (target[i] != t) { continue; }
      if (pick-- == 0) { out[t].kind = AP_REPLACER; out[t].from = (int8_t)i; break; }
    }
  }
}
