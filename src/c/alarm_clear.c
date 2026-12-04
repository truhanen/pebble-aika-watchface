// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "alarm_clear.h"

bool AlarmClear_step(AlarmClearState *st, bool cond, uint8_t clear_min, uint32_t now, bool *rising, bool *changed) {
  bool r = false, ch = false, active = false;
  if (!cond) {
    ch = st->since != 0 || st->cleared;
    st->since = 0;
    st->cleared = false;
  } else {
    if (st->since == 0 || now < st->since) {
      if (st->since == 0) { r = true; }            // the condition just began: a real rising edge
      st->since = now ? now : 1;                   // 0 is "not holding"
      st->cleared = false;
      ch = true;
    }
    if (!st->cleared && clear_min > 0 && now - st->since >= (uint32_t)clear_min * 60u) {
      st->cleared = true;
      ch = true;
    }
    active = !st->cleared;
    if (st->cleared) { r = false; }
  }
  if (rising) { *rising = r; }
  if (changed) { *changed = ch; }
  return active;
}

uint8_t AlarmClear_check(uint8_t op, int32_t threshold_milli, uint8_t clear_min) {
  uint32_t u = (uint32_t)threshold_milli;
  return (uint8_t)(op * 31u + clear_min * 7u + (u & 0xFF) + ((u >> 8) & 0xFF) * 3u + ((u >> 16) & 0xFF) * 5u + (u >> 24) * 11u + 0x5A);
}
