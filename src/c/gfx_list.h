// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include "widget_list.h"

/* The WidgetGfx byte format (docs/widget_contract.md), pebble-free, host-tested by tests/test_gfx_list.c. One
   14-byte record per widget (a plain row or a group member) that shows a bar or a line graph instead of / beside its
   number (the per-row graphics table). The shared per-row key first (alarm_list.h, header_list.h):
     byte 0     list: 0 centre, 1 left, 2 right
     byte 1     slot | member << 4: slot index in that list (as parsed by WidgetList_parse, 0..15), member 0..5
     byte 2     kind: 1 bar, 2 graph, 3 icon alone (0 = none: the record is skipped)
     byte 3     flags: bit 0 horizontal, bit 1 battery style (nub; a bar only); a graph record also bit 2 value ticks on, bit 3
                time ticks on. Other bits are ignored
     byte 4     width in px, 0 = the default: a bar's THICKNESS (gfx_bar_thickness) a graph's width (gfx_default_width) or an icon's HEIGHT (wl_icon_alone_h); the calc clamps
     byte 5     length in px, 0 = the default: a bar's LENGTH (gfx_bar_length; a graph has none: 0)
     byte 6..9  min, int32 milli-units of the widget's displayed unit, little-endian (a bar's empty end)
     byte 10..13 max, likewise (a bar's full end). min > max = a reversed bar, min == max = an empty one.
   A graph stores no range here (its points are scaled to 0..250 on the phone): the phone sends 0 / 0. */
#define GFX_RECORD_BYTES 14
#define GFX_OLD_RECORD_BYTES 13   // the records of the versions before a bar had its own length (no byte 5)
#define GFX_MAX_RECORDS  16
#define GFX_RAW_MAX      (GFX_MAX_RECORDS * GFX_RECORD_BYTES)   // 224: one persist value (at most 256 bytes)
#define GFX_LIST_COUNT   3

#define GFX_KIND_NONE    0
#define GFX_KIND_BAR     1
#define GFX_KIND_GRAPH   2
#define GFX_KIND_ICON    3   // an icon shown alone (Icon only, an icon / image reading): `width` is its height in px; no record = the default (25)

#define GFX_FLAG_HORIZONTAL 1
#define GFX_FLAG_BATTERY    2
#define GFX_FLAG_TICKS_LEFT   4    // graph records only: value ticks left of the plot
#define GFX_FLAG_TICKS_RIGHT  8    // ...right of it
#define GFX_FLAG_TICKS_BOTTOM 16   // ...time ticks below it
#define GFX_FLAG_TICKS_TOP    32   // ...above it
#define GFX_FLAG_TICKS        (GFX_FLAG_TICKS_LEFT | GFX_FLAG_TICKS_RIGHT | GFX_FLAG_TICKS_BOTTOM | GFX_FLAG_TICKS_TOP)

typedef struct {
  uint8_t list;
  uint8_t slot;       // 0..15
  uint8_t member;     // 0 for a plain row, else the group member 0..5
  uint8_t kind;       // GFX_KIND_BAR / GFX_KIND_GRAPH / GFX_KIND_ICON
  uint8_t flags;      // GFX_FLAG_* bits
  uint8_t width;      // px, 0 = default: a bar's thickness / a graph's width
  uint8_t len;        // px, 0 = default: a bar's length
  int32_t min_milli;
  int32_t max_milli;
} GfxRec;

// Parse `len` bytes into out[max] (at most GFX_MAX_RECORDS are kept). A record with a list > 2 or a kind other than
// 1 / 2 / 3 is skipped; the flags are masked to the bits of its kind; a truncated trailing record is dropped.
// Returns the number of records.
int GfxList_parse(const uint8_t *bytes, int len, GfxRec *out, int max);

// Convert the records of the old 13-byte format (no length byte; a bar's length then followed from its font: it takes the default now)
// into out[outmax] bytes of the current one; a truncated trailing record is dropped. Returns the length written.
int GfxList_upgrade(const uint8_t *old_bytes, int old_len, uint8_t *out, int outmax);

// The record of (list, slot, member), or NULL.
const GfxRec *GfxList_find(const GfxRec *recs, int count, uint8_t list, uint8_t slot, uint8_t member);

// Drop, IN PLACE, the records that cannot apply: pointing past the list (slot >= counts[list]), at a member past the
// group (member >= slot->count), at an Empty widget, and a second record for one member. `lists` / `counts` as
// alarm_list.h numbers them. Returns the new count.
int GfxList_sanitize(GfxRec *recs, int count, const WidgetSlot *const lists[GFX_LIST_COUNT],
                     const int counts[GFX_LIST_COUNT]);
