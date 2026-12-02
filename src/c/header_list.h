// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include "widget_list.h"

/* The WidgetHeaders byte format (docs/widget_contract.md), pebble-free, host-tested by
   tests/test_header_list.c. One variable-length record per widget row with a header:
     byte 0    list: 0 centre, 1 left, 2 right (as alarm_list.h)
     byte 1    slot index in that list (as parsed by WidgetList_parse)
     byte 2    header font index 0..16
     byte 3    len 1..HEADER_MAX_TEXT
     byte 4..  len bytes of UTF-8 text (no NUL, no control characters) */
#define HEADER_MAX_TEXT    16
#define HEADER_MAX_RECORDS 48          // 3 lists x MAX_WIDGET_SLOTS
#define HEADER_LIST_COUNT  3
#define HEADER_MAX_FONT    16
#define HEADER_RAW_MAX     (HEADER_MAX_RECORDS * (4 + HEADER_MAX_TEXT))

typedef struct {
  uint8_t list;
  uint8_t slot;
  uint8_t font;
  char text[HEADER_MAX_TEXT + 1];   // NUL-terminated UTF-8
} HeaderRec;

// True if the len bytes are well-formed UTF-8 without control characters (< 0x20, 0x7F).
bool HeaderList_validText(const uint8_t *s, int len);

// Parse `len` bytes into out[max] (at most HEADER_MAX_RECORDS are kept). A record with a list > 2, a
// font > 16, a len of 0 or above HEADER_MAX_TEXT, or text that is not valid UTF-8 is skipped (a bad len
// ends the parse: the next record cannot be located); a truncated trailing record is dropped.
// Returns the number of records.
int HeaderList_parse(const uint8_t *bytes, int len, HeaderRec *out, int max);

// The record of (list, slot), or NULL.
const HeaderRec *HeaderList_find(const HeaderRec *recs, int count, uint8_t list, uint8_t slot);

// Drop, IN PLACE, the records that cannot apply: pointing past the list (slot >= counts[list]), at a
// rotating group (slot->count != 1), at an Empty row, and a second record for one slot. `lists` /
// `counts` as alarm_list.h numbers them. Returns the new count.
int HeaderList_sanitize(HeaderRec *recs, int count, const WidgetSlot *const lists[HEADER_LIST_COUNT],
                        const int counts[HEADER_LIST_COUNT]);
