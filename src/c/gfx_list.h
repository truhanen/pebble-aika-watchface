// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include "widget_list.h"

/* The WidgetGfx byte format (docs/widget_contract.md), pebble-free, host-tested by tests/test_gfx_list.c. One
   13-byte record per widget (a plain row or a group member) that shows a bar or a line graph instead of / beside its
   number (the per-row graphics table). The shared per-row key first (alarm_list.h, header_list.h):
     byte 0     list: 0 centre, 1 left, 2 right
     byte 1     slot | member << 4: slot index in that list (as parsed by WidgetList_parse, 0..15), member 0..5
     byte 2     kind: 1 bar, 2 graph (0 = none: the record is skipped)
     byte 3     flags: bit 0 horizontal, bit 1 battery style (nub; a bar only). Other bits are ignored
     byte 4     width in px, 0 = the default (widget_graphic_calc.h gfx_default_width; the calc clamps the rest)
     byte 5..8  min, int32 milli-units of the widget's displayed unit, little-endian (a bar's empty end)
     byte 9..12 max, likewise (a bar's full end). min > max = a reversed bar, min == max = an empty one.
   A graph stores no range here (its points are scaled to 0..250 on the phone): the phone sends 0 / 0. */
#define GFX_RECORD_BYTES 13
#define GFX_MAX_RECORDS  16
#define GFX_RAW_MAX      (GFX_MAX_RECORDS * GFX_RECORD_BYTES)   // 208: one persist value (at most 256 bytes)
#define GFX_LIST_COUNT   3

#define GFX_KIND_NONE    0
#define GFX_KIND_BAR     1
#define GFX_KIND_GRAPH   2

#define GFX_FLAG_HORIZONTAL 1
#define GFX_FLAG_BATTERY    2

typedef struct {
  uint8_t list;
  uint8_t slot;       // 0..15
  uint8_t member;     // 0 for a plain row, else the group member 0..5
  uint8_t kind;       // GFX_KIND_BAR / GFX_KIND_GRAPH
  uint8_t flags;      // GFX_FLAG_* bits
  uint8_t width;      // px, 0 = default
  int32_t min_milli;
  int32_t max_milli;
} GfxRec;

// Parse `len` bytes into out[max] (at most GFX_MAX_RECORDS are kept). A record with a list > 2 or a kind other than
// 1 / 2 is skipped; the flags are masked to the two known bits; a truncated trailing record is dropped.
// Returns the number of records.
int GfxList_parse(const uint8_t *bytes, int len, GfxRec *out, int max);

// The record of (list, slot, member), or NULL.
const GfxRec *GfxList_find(const GfxRec *recs, int count, uint8_t list, uint8_t slot, uint8_t member);

// Drop, IN PLACE, the records that cannot apply: pointing past the list (slot >= counts[list]), at a member past the
// group (member >= slot->count), at an Empty widget, and a second record for one member. `lists` / `counts` as
// alarm_list.h numbers them. Returns the new count.
int GfxList_sanitize(GfxRec *recs, int count, const WidgetSlot *const lists[GFX_LIST_COUNT],
                     const int counts[GFX_LIST_COUNT]);
