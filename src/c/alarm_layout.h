// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
#pragma once
#include <stdint.h>
#include <stdbool.h>

/* The Replace signal of the alarms (docs/widget_contract.md), as a pure function so it is
   host-tested (tests/test_alarm_layout.c). One column at a time: columns never interact.

   A replacer is a slot whose alarm carries ALARM_SIG_REPLACE (target: the nearest non-replacer
   slot above, Empty included) or ALARM_SIG_REPLACE_EMPTY (target: the nearest Empty slot above).
   - An inactive replacer takes no space.
   - Active replacers are processed top-down. Each takes the nearest PRECEDING slot that matches its
     target and is not a replacer and not already taken by another replacer: that slot then shows the
     replacer's widget (it keeps its position and font), and the replacer's own slot takes no space.
   - With no such slot left, the replacer keeps a slot of its own, at its own position. */

typedef struct {
  bool is_replacer;     // the slot's alarm has a Replace signal
  bool target_empty;    // replacer: the target is an Empty slot (else any non-replacer widget)
  bool active;          // replacer: its alarm is active now
  bool is_empty;        // the slot is an Empty widget (a replacer is never one)
} AlSlotIn;

#define AL_HIDDEN (-1)

// out[i] for each slot i < n: AL_HIDDEN = slot i takes no space (an inactive replacer, or an active
// one drawn in a slot above); otherwise the index of the slot whose widget is drawn at slot i's
// position: i itself, or the replacer that took slot i. Returns the number of slots that remain.
int AlarmLayout_resolve(const AlSlotIn *in, int n, int8_t *out);
