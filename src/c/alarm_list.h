// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include "alarm_calc.h"
#include "widget_list.h"

/* The WidgetAlarms byte format (docs/widget_contract.md), pebble-free, host-tested by
   tests/test_alarm_list.c. One 8-byte record per alarmed plain row:
     byte 0    list: 0 centre, 1 left, 2 right
     byte 1    slot index in that list (as parsed by WidgetList_parse)
     byte 2    (op << 5) | signals   (AlarmOp 0..4, ALARM_SIG_* bits 0..4)
     byte 3..6 threshold, int32 milli-units, little-endian
     byte 7    clear-after minutes 0..240 (0 = never; alarm_clear.h) */
#define ALARM_RECORD_BYTES 8
#define ALARM_MAX_RECORDS  48          // 3 lists x MAX_WIDGET_SLOTS
#define ALARM_LIST_CENTRE  0
#define ALARM_LIST_LEFT    1
#define ALARM_LIST_RIGHT   2
#define ALARM_LIST_COUNT   3

typedef struct {
  uint8_t list;
  uint8_t slot;
  uint8_t op;                // AlarmOp
  uint8_t signals;           // ALARM_SIG_* (never 0)
  int32_t threshold_milli;
  uint8_t clear_min;         // 0 never, else 1..240
} AlarmRec;

// Parse `len` bytes into out[max] (max <= ALARM_MAX_RECORDS is honoured as given). A record with a
// list > 2, an op > 4 or no signal bit is skipped; a truncated trailing record is dropped; at most
// min(max, ALARM_MAX_RECORDS) records are kept. Returns the number of records.
int AlarmList_parse(const uint8_t *bytes, int len, AlarmRec *out, int max);

// Inverse of parse: writes count x 8 bytes (count <= ALARM_MAX_RECORDS) into out; returns the length.
int AlarmList_encode(const AlarmRec *recs, int count, uint8_t *out);

// The record of (list, slot), or NULL. (A list never holds two records for one slot after sanitize.)
const AlarmRec *AlarmList_find(const AlarmRec *recs, int count, uint8_t list, uint8_t slot);

// Drop, IN PLACE, the records that cannot apply: pointing past the list (slot >= counts[list]),
// at a rotating group (slot->count > 1), at an id for which is_alarmable(id) is false, or a
// second record for a slot already taken. Order is kept. lists[l] / counts[l] are the parsed
// WidgetSlot arrays (WidgetList_parse) of centre / left / right. Returns the new count.
int AlarmList_sanitize(AlarmRec *recs, int count, const WidgetSlot *const lists[ALARM_LIST_COUNT],
                       const int counts[ALARM_LIST_COUNT], bool (*is_alarmable)(uint8_t id));
