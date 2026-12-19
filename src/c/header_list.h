// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include "widget_list.h"

/* The WidgetHeaders byte format (docs/widget_contract.md), pebble-free, host-tested by
   tests/test_header_list.c. One variable-length record per widget (plain row or group member) with a header:
     byte 0    list: 0 centre, 1 left, 2 right (as alarm_list.h)
     byte 1    slot | member << 4: slot index in that list (as parsed by WidgetList_parse, 0..15), member 0..5 of a
               group (0 for a plain row; old records have a zero high nibble)
     byte 2    header font index 0..16
     byte 3    len 1..HEADER_MAX_TEXT
     byte 4..  len bytes of UTF-8 text (no NUL, no control characters) */
#define HEADER_MAX_TEXT    16
#define HEADER_MAX_RECORDS 48          // 3 lists x MAX_WIDGET_SLOTS
#define HEADER_LIST_COUNT  3
#define HEADER_MAX_FONT    16
#define HEADER_RAW_MAX     (HEADER_MAX_RECORDS * (4 + HEADER_MAX_TEXT))

/* A persist value holds at most 256 bytes: the raw records are stored in HEADER_CHUNK_COUNT chunks of at
   most HEADER_CHUNK_BYTES, concatenated on load (a record may straddle a chunk boundary). */
#define HEADER_CHUNK_BYTES 256
#define HEADER_CHUNK_COUNT ((HEADER_RAW_MAX + HEADER_CHUNK_BYTES - 1) / HEADER_CHUNK_BYTES)

typedef struct {
  uint8_t list;
  uint8_t slot;     // 0..15
  uint8_t font;
  char text[HEADER_MAX_TEXT + 1];   // NUL-terminated UTF-8
  uint8_t member;                   // 0 for a plain row, else the group member 0..5
} HeaderRec;

// True if the len bytes are well-formed UTF-8 without control characters (< 0x20, 0x7F).
bool HeaderList_validText(const uint8_t *s, int len);

// Parse `len` bytes into out[max] (at most HEADER_MAX_RECORDS are kept). A record with a list > 2, a
// font > 16, a len of 0 or above HEADER_MAX_TEXT, or text that is not valid UTF-8 is skipped (a bad len
// ends the parse: the next record cannot be located); a truncated trailing record is dropped.
// Returns the number of records.
int HeaderList_parse(const uint8_t *bytes, int len, HeaderRec *out, int max);

// The record of (list, slot, member), or NULL.
const HeaderRec *HeaderList_find(const HeaderRec *recs, int count, uint8_t list, uint8_t slot, uint8_t member);

// Drop, IN PLACE, the records that cannot apply: pointing past the list (slot >= counts[list]), at a
// member past the group (member >= slot->count), at an Empty widget, and a second record for one member. `lists` /
// `counts` as alarm_list.h numbers them. Returns the new count.
int HeaderList_sanitize(HeaderRec *recs, int count, const WidgetSlot *const lists[HEADER_LIST_COUNT],
                        const int counts[HEADER_LIST_COUNT]);

// The number of bytes of chunk `idx` (0..HEADER_CHUNK_COUNT-1) when `total` raw bytes are stored: 256 for
// every chunk but the last, 0 for the chunks past the data (those persist values are deleted).
int HeaderList_chunkLen(int total, int idx);
