// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
#include "alarm_layout.h"

int AlarmLayout_resolve(const AlSlotIn *in, int n, int8_t *out) {
  for (int i = 0; i < n; i++) { out[i] = in[i].is_replacer ? (int8_t)AL_HIDDEN : (int8_t)i; }
  for (int r = 0; r < n; r++) {
    if (!in[r].is_replacer || !in[r].active) { continue; }
    int target = -1;
    for (int j = r - 1; j >= 0; j--) {
      if (in[j].is_replacer || out[j] != j) { continue; }         // replacers are no targets; taken
      if (in[r].target_empty && !in[j].is_empty) { continue; }
      target = j;
      break;
    }
    out[target >= 0 ? target : r] = (int8_t)r;
  }
  int visible = 0;
  for (int i = 0; i < n; i++) { if (out[i] != AL_HIDDEN) { visible++; } }
  return visible;
}
