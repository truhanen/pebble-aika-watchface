// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include "alarm_calc.h"
#include "widget_list.h"

/* The WidgetAlarms byte format (docs/widget_contract.md), pebble-free, host-tested by
   tests/test_alarm_list.c. One 10-byte record per alarmed widget (a plain row or a group member):
     byte 0    list: 0 centre, 1 left, 2 right
     byte 1    slot | member << 4: slot index in that list (as parsed by WidgetList_parse, 0..15), member 0..5 of a
               group (0 for a plain row; old records have a zero high nibble)
     byte 2    (op << 5) | signals   (AlarmOp 0..4, ALARM_SIG_* bits 0..4)
     byte 3..6 threshold, int32 milli-units, little-endian
     byte 7    Signal 1 clear-after minutes 0..240 (0 = never; alarm_clear.h)
     byte 8    Signal 2 signals: bit 0 border, 1 vibrate, 3 highlight, plus the two Show flags (byte 2 has no
               free bit): bit 2 (0x04) Show of Signal 2, bit 4 (0x10) Show of Signal 1. 0 = no second set
     byte 9    Signal 2 clear-after minutes 0..240
   In memory (AlarmRec) Show is ALARM_SIG_SHOW (0x20) in `signals` / `signals2`. A record with no signal bit
   in either set (a placement only: the pre-Show meaning "follows the condition, never clears") is read as
   Signal 1 = Show, clear Never, so every alarm has a counting set.
   Signal 1 is the original signal set (byte 2 carries its signals AND the placement); the earlier
   7-byte (no clear) and 8-byte (clear 1) records are widened by AlarmList_widen with Signal 2 empty. */
#define ALARM_RECORD_BYTES 10
#define ALARM_RECORD_BYTES_V1 7
#define ALARM_RECORD_BYTES_V2 8
#define ALARM_MAX_RECORDS  48          // 3 lists x MAX_WIDGET_SLOTS
#define ALARM_LIST_CENTRE  0
#define ALARM_LIST_LEFT    1
#define ALARM_LIST_RIGHT   2
#define ALARM_LIST_COUNT   3

typedef struct {
  uint8_t list;
  uint8_t slot;              // 0..15
  uint8_t op;                // AlarmOp
  uint8_t signals;           // Signal 1 + placement: ALARM_SIG_* bits incl. ALARM_SIG_SHOW (set bits may be 0 when signals2 is set)
  int32_t threshold_milli;
  uint8_t clear_min;         // Signal 1: 0 never, else 1..240; always 0 when signals has no ALARM_SET_MASK bit
  uint8_t signals2;          // Signal 2: ALARM_SET_MASK bits (incl. ALARM_SIG_SHOW), 0 = none
  uint8_t clear2_min;        // Signal 2: as clear_min; 0 when signals2 is 0
  uint8_t member;            // 0 for a plain row, else the group member 0..5 (last: positional initialisers stay valid)
} AlarmRec;

// Parse `len` bytes into out[max] (max <= ALARM_MAX_RECORDS is honoured as given). A record with a
// list > 2, an op > 4 or no signal bit in either set (signals | signals2) is skipped; a clear time of a
// set without a signal is dropped (0); a truncated trailing record is dropped; at most
// min(max, ALARM_MAX_RECORDS) records are kept. Returns the number of records.
int AlarmList_parse(const uint8_t *bytes, int len, AlarmRec *out, int max);

// Inverse of parse: writes count x 10 bytes (count <= ALARM_MAX_RECORDS) into out; returns the length.
int AlarmList_encode(const AlarmRec *recs, int count, uint8_t *out);

// Widen records of an earlier size (ALARM_RECORD_BYTES_V1: 7, no clear; ALARM_RECORD_BYTES_V2: 8, one clear
// byte) to 10-byte ones with Signal 2 empty. Writes at most max_out bytes (whole records); returns the
// length written. A truncated trailing record is dropped. rec_bytes 10 copies.
int AlarmList_widen(const uint8_t *in, int len, int rec_bytes, uint8_t *out, int max_out);

// The record of (list, slot, member), or NULL. (Never two records for one member after sanitize.)
const AlarmRec *AlarmList_find(const AlarmRec *recs, int count, uint8_t list, uint8_t slot, uint8_t member);

// Drop, IN PLACE, the records that cannot apply: pointing past the list (slot >= counts[list]),
// at a member past the group (member >= slot->count), at an id for which is_alarmable(id) is false, or a
// second record for a member already taken. Order is kept. lists[l] / counts[l] are the parsed
// WidgetSlot arrays (WidgetList_parse) of centre / left / right. Returns the new count.
int AlarmList_sanitize(AlarmRec *recs, int count, const WidgetSlot *const lists[ALARM_LIST_COUNT],
                       const int counts[ALARM_LIST_COUNT], bool (*is_alarmable)(uint8_t id));
