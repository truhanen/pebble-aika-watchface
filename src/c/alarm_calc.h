// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdint.h>
#include <stdbool.h>

/* Per-widget threshold alarm: the condition and the signal bits. Pebble-free (host-tested by
   tests/test_alarm_calc.c). Values are compared in milli-units of the widget's displayed unit
   (12.5 % -> 12500); a boolean reading is 1000 (On) / 0 (Off). The op and signal numbers are
   wire values of the WidgetAlarms bytes (alarm_list.h, docs/widget_contract.md). */

typedef enum { ALARM_OP_LT = 0, ALARM_OP_LE = 1, ALARM_OP_EQ = 2, ALARM_OP_GE = 3, ALARM_OP_GT = 4 } AlarmOp;
#define ALARM_OP_COUNT 5

#define ALARM_SIG_BORDER    0x01   // the alarm border
#define ALARM_SIG_VIBE      0x02   // vibrate on the rising edge
#define ALARM_SIG_HIGHLIGHT 0x08   // alarm colours behind the widget
// Placement: bits 2 and 4 of the signals byte (none = Always). alarm_place.h resolves it into the layout.
#define ALARM_PLACE_MASK    0x14
#define ALARM_PLACE_ALWAYS  0x00   // drawn always
#define ALARM_PLACE_BLANK   0x04   // keeps its slot, blank until the alarm is active
#define ALARM_PLACE_HIDDEN  0x10   // takes no space until the alarm is active
#define ALARM_PLACE_REPLACE 0x14   // retired ("Replaces above"): read as Hidden; the phone migrates it to a "first" group
#define ALARM_SIG_MASK      0x1F
// Show: counts as a signal (keeps the placement active while its set is not cleared) and does nothing else. It has
// no bit in the wire byte 2 (bits 0..4 are signals / placement, 5..7 the op); on the wire it lives in byte 8 of the
// record (alarm_list.h), in memory it is this bit of `signals` / `signals2`.
#define ALARM_SIG_SHOW      0x20
// The signal bits of one signal set (Signal 1 / Signal 2): Show, Border, Vibrate, Highlight (never the placement).
#define ALARM_SET_MASK      (ALARM_SIG_BORDER | ALARM_SIG_VIBE | ALARM_SIG_HIGHLIGHT | ALARM_SIG_SHOW)

// True iff the alarm is active: `value_milli <op> threshold_milli`. No value (has_value false,
// e.g. "--" / no data) is never active; an unknown op is never active.
bool AlarmCalc_active(uint8_t op, int32_t threshold_milli, bool has_value, int32_t value_milli);

// The placement bits of a signals byte (one of the ALARM_PLACE_* values).
uint8_t AlarmCalc_place(uint8_t signals);
