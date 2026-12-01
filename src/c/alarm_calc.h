// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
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
#define ALARM_SIG_SHOW_ON_ALARM 0x04   // "Only on alarm": the widget keeps its slot but is drawn only while the alarm is active
#define ALARM_SIG_HIGHLIGHT 0x08   // alarm colours behind the widget
#define ALARM_SIG_REPLACE   0x10   // retired Replace "widget above" target: still accepted, AlarmList_sanitize turns it into SHOW_ON_ALARM
#define ALARM_SIG_MASK      0x1F

// True iff the alarm is active: `value_milli <op> threshold_milli`. No value (has_value false,
// e.g. "--" / no data) is never active; an unknown op is never active.
bool AlarmCalc_active(uint8_t op, int32_t threshold_milli, bool has_value, int32_t value_milli);

// True iff the widget is not drawn now: its alarm has SHOW_ON_ALARM and is inactive. Its slot is
// measured and reserved exactly as if it were drawn, so the layout never depends on this.
bool AlarmCalc_hidden(uint8_t signals, bool active);
