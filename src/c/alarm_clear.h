// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include "alarm_calc.h"

/* "Clear after": a signal set (an alarm has two: Signal 1 and Signal 2) that has been continuously active for N minutes is CLEARED. Pebble-free,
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

/* One alarm with its two signal sets. The condition starting to hold starts both sets; each clears on its
   own clear time; while cleared that set's signals are off; the condition going false re-arms both. A set
   COUNTS only when it has a signal (signals & ALARM_SET_MASK, Show included); a set without one is never
   active and its clear time is ignored. */
typedef struct {
  bool place_active;      // the widget's placement acts as "alarm on" (see below)
  uint8_t sig_active;     // union of the ALARM_SET_MASK bits of the active (counting, not cleared) sets
  uint8_t vibe_edge;      // bit k set: set k began at this call and carries Vibrate
  bool changed[2];        // st[k] changed in a way worth persisting
} AlarmEval;

// Placement rule: place_active = the condition holds AND at least one counting set (Show counts) is not
// cleared. With no counting set it is false (a record always has one: AlarmList_parse reads a placement-only
// record as Signal 1 = Show).
// `signals1` is the byte-2 signals of the record (its placement bits are ignored here).
void AlarmClear_eval(AlarmClearState st[2], bool cond, uint8_t signals1, uint8_t clear1,
                     uint8_t signals2, uint8_t clear2, uint32_t now, AlarmEval *out);
