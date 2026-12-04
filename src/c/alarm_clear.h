// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdint.h>
#include <stdbool.h>

/* "Clear after": an alarm that has been continuously active for N minutes is CLEARED. Pebble-free,
   host-tested by tests/test_alarm_clear.c. A cleared alarm counts as inactive for every signal, stays
   cleared while its condition keeps holding, and re-arms (and may vibrate again) once the condition
   has been false at any evaluation. */

#define ALARM_CLEAR_MAX_MIN 240     // wire / dialog range 1..240; 0 = Never

typedef struct {
  uint32_t since;                   // epoch seconds the condition began to hold; 0 = it does not hold
  bool cleared;
} AlarmClearState;

// One evaluation. `cond` = the alarm's condition holds now, `clear_min` 0 = never clears, `now` epoch
// seconds. Returns whether the alarm is ACTIVE (condition holds and not cleared); *rising is set when
// the condition began to hold at this call (the vibration edge; never for a cleared alarm). *changed is
// set when `st` was modified in a way worth persisting (since / cleared). `now` before `since` (the
// clock was set back) restarts the timer.
bool AlarmClear_step(AlarmClearState *st, bool cond, uint8_t clear_min, uint32_t now, bool *rising, bool *changed);

// One byte identifying a condition + clear time, stored with a persisted state so a changed alarm does
// not inherit the state of the old one.
uint8_t AlarmClear_check(uint8_t op, int32_t threshold_milli, uint8_t clear_min);
