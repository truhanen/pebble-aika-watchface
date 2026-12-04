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

void AlarmClear_eval(AlarmClearState st[2], bool cond, uint8_t signals1, uint8_t clear1,
                     uint8_t signals2, uint8_t clear2, uint32_t now, AlarmEval *out) {
  const uint8_t sg[2] = { (uint8_t)(signals1 & ALARM_SET_MASK), (uint8_t)(signals2 & ALARM_SET_MASK) };
  const uint8_t cl[2] = { clear1, clear2 };
  bool any_count = false, any_active = false;
  out->sig_active = 0;
  out->vibe_edge = 0;
  for (int k = 0; k < 2; k++) {
    bool rising = false, ch = false;
    if (sg[k]) {
      any_count = true;
      bool a = AlarmClear_step(&st[k], cond, cl[k], now, &rising, &ch);
      if (a) { any_active = true; out->sig_active |= sg[k]; }
      if (rising && (sg[k] & ALARM_SIG_VIBE)) { out->vibe_edge |= (uint8_t)(1u << k); }
    } else {
      AlarmClear_step(&st[k], false, 0, now, &rising, &ch);     // drop any stale state
      ch = false;
    }
    out->changed[k] = ch;
  }
  out->place_active = any_count ? any_active : cond;
}

uint8_t AlarmClear_check(uint8_t op, int32_t threshold_milli, uint8_t clear_min) {
  uint32_t u = (uint32_t)threshold_milli;
  return (uint8_t)(op * 31u + clear_min * 7u + (u & 0xFF) + ((u >> 8) & 0xFF) * 3u + ((u >> 16) & 0xFF) * 5u + (u >> 24) * 11u + 0x5A);
}
