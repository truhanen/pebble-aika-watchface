// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include "widget_list.h"

/* The WidgetReveal byte format (docs/widget_contract.md), pebble-free, host-tested by tests/test_reveal_list.c. One
   3-byte record per widget (a plain row or a group member) whose unit or header shows only on a shake (the per-row
   reveal table). The shared per-row key first (alarm_list.h, header_list.h, gfx_list.h):
     byte 0     list: 0 centre, 1 left, 2 right
     byte 1     slot | member << 4: slot index in that list (as parsed by WidgetList_parse, 0..15), member 0..5
     byte 2     mask: bit 0 the unit shows only on a shake, bit 1 the header shows only on a shake (0 = the record is skipped) */
#define REVEAL_RECORD_BYTES 3
#define REVEAL_MAX_RECORDS  64
#define REVEAL_RAW_MAX      (REVEAL_MAX_RECORDS * REVEAL_RECORD_BYTES)   // 192: one persist value (at most 256 bytes)
#define REVEAL_LIST_COUNT   3

#define REVEAL_UNIT   1
#define REVEAL_HEADER 2

typedef struct {
  uint8_t list;
  uint8_t slot;     // 0..15
  uint8_t member;   // 0 for a plain row, else the group member 0..5
  uint8_t mask;     // REVEAL_UNIT | REVEAL_HEADER
} RevealRec;

// Parse `len` bytes into out[max] (at most REVEAL_MAX_RECORDS are kept). A record with a list > 2 or no known mask bit
// is skipped; the mask keeps only the two known bits; a truncated trailing record is dropped. Returns the number of records.
int RevealList_parse(const uint8_t *bytes, int len, RevealRec *out, int max);

// The record of (list, slot, member), or NULL.
const RevealRec *RevealList_find(const RevealRec *recs, int count, uint8_t list, uint8_t slot, uint8_t member);

// Drop, IN PLACE, the records that cannot apply: pointing past the list (slot >= counts[list]), at a member past the
// group (member >= slot->count), at an Empty widget, and a second record for one member. `lists` / `counts` as
// alarm_list.h numbers them. Returns the new count.
int RevealList_sanitize(RevealRec *recs, int count, const WidgetSlot *const lists[REVEAL_LIST_COUNT],
                        const int counts[REVEAL_LIST_COUNT]);
