// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include "widget_list.h"

/* The WidgetUnits byte format (docs/widget_contract.md), pebble-free, host-tested by tests/test_unit_list.c. One
   variable-length record per widget (a plain row or a group member) that shows a custom unit text instead of its own,
   and per Side by side group that shows one unit text at the end (the group's unit). The shared per-row key first
   (alarm_list.h, header_list.h, gfx_list.h, reveal_list.h):
     byte 0    list: 0 centre, 1 left, 2 right
     byte 1    slot | member << 4: slot index in that list (0..15), member 0..5 of a group (0 for a plain row);
               member UNIT_GROUP_MEMBER (15) = the group's own unit (a Side by side group)
     byte 2    len 1..UNIT_MAX_TEXT
     byte 3..  len bytes of UTF-8 text (no NUL, no control characters)
   Plugin rows do not use the table: the phone puts a custom unit into their PluginData. */
#define UNIT_MAX_TEXT      11          // = PLUGIN_UNIT_LEN - 1 (plugin_slots.h) = MAX_UNIT_BYTES (plugins_parse.ts)
#define UNIT_HEAD_BYTES    3
#define UNIT_MAX_RECORDS   48          // 3 lists x MAX_WIDGET_SLOTS
#define UNIT_LIST_COUNT    3
#define UNIT_GROUP_MEMBER  15
#define UNIT_RAW_MAX       (UNIT_MAX_RECORDS * (UNIT_HEAD_BYTES + UNIT_MAX_TEXT))   // 672

/* A persist value holds at most 256 bytes: the raw records are stored in UNIT_CHUNK_COUNT chunks of at most
   UNIT_CHUNK_BYTES, concatenated on load (a record may straddle a chunk boundary), like the headers. */
#define UNIT_CHUNK_BYTES 256
#define UNIT_CHUNK_COUNT ((UNIT_RAW_MAX + UNIT_CHUNK_BYTES - 1) / UNIT_CHUNK_BYTES)

typedef struct {
  uint8_t list;
  uint8_t slot;     // 0..15
  uint8_t member;   // 0 for a plain row, else the group member 0..5, or UNIT_GROUP_MEMBER
  char text[UNIT_MAX_TEXT + 1];   // NUL-terminated UTF-8
} UnitRec;

// Parse `len` bytes into out[max] (at most UNIT_MAX_RECORDS are kept). A record with a list > 2 or text that is not
// valid UTF-8 without control characters is skipped (a len of 0 or above UNIT_MAX_TEXT ends the parse: the next record
// cannot be located); a truncated trailing record is dropped. Returns the number of records.
int UnitList_parse(const uint8_t *bytes, int len, UnitRec *out, int max);

// The record of (list, slot, member), or NULL.
const UnitRec *UnitList_find(const UnitRec *recs, int count, uint8_t list, uint8_t slot, uint8_t member);

// Drop, IN PLACE, the records that cannot apply: pointing past the list (slot >= counts[list]), at a member past the
// group (member >= slot->count) or an Empty member, a group record (UNIT_GROUP_MEMBER) on a slot that is not a Side by
// side group, and a second record for one widget. `lists` / `counts` as alarm_list.h numbers them. Returns the new count.
int UnitList_sanitize(UnitRec *recs, int count, const WidgetSlot *const lists[UNIT_LIST_COUNT],
                      const int counts[UNIT_LIST_COUNT]);

// The number of bytes of chunk `idx` (0..UNIT_CHUNK_COUNT-1) when `total` raw bytes are stored: 256 for every chunk but
// the last, 0 for the chunks past the data (those persist values are deleted).
int UnitList_chunkLen(int total, int idx);
