// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
// Pure layout maths of the widget groups (docs/widget_contract.md, "group byte"): the vstack's member rows, the
// hstack's x offsets with the delimiter and the unit-once rule, the member "first" shows, the delimiter text.
// Pebble-free (stdint/stdbool/string only) so tests/test_group_layout_calc.c can host-compile it; mirrored by
// src/ts/face_layout.ts (the gl* functions; tests/face_layout_parity.test.js compares them).
#include <stdbool.h>
#include <stdint.h>
#include "widget_layout_calc.h"
#include "widget_list.h"

#define GL_MAX_MEMBERS MAX_GROUP_MEMBERS

// Px between two stacked members of a vstack: WL_SHADOW_ROOM, the room of the upper value's background shadow (the 2 px ring).
// A member's extent is made from its FONT metrics alone (WlItemDims.stack: the value reaches wl_font_depth below its baseline, its
// tallest row wl_font_rise above its lower-case line; a header's box the same), so the distance from the upper line's baseline to the
// lower line's lower-case line is wl_line_gap(upper font, lower font, WL_SHADOW_ROOM) for every pair of lines, whatever the texts.
#define GL_VSTACK_GAP WL_SHADOW_ROOM
// Px between a value / unit and the delimiter beside it in an hstack (the delimiter glyph's own advance is the
// rest; the space delimiter is all advance).
#define GL_DELIM_PAD 0

// --- slot heights ---
// The height every group type reserves, from the members' dims (each with its OWN header: head_h 0 = none, a
// member without a header takes no header room):
//   rotate, hstack, first: the tallest member (positions never move; an hstack's row is as tall as its tallest);
//   vstack: the sum of the members' heights plus GL_VSTACK_GAP between them.
// An unknown type counts as rotate (the watch draws it like rotate).
int gl_group_height(int type, const WlItemDims *members, int n);

// --- vstack ---
typedef struct {
  int16_t top[GL_MAX_MEMBERS];      // slot-relative top of member i's row
  int16_t height[GL_MAX_MEMBERS];   // member i's row height (wl_item_height of its dims)
  int16_t total;                    // the slot height (= gl_group_height(WL_GROUP_VSTACK))
} GlVStack;
// Rows top to bottom in member order. Draw member i with wl_place_v(&dims[i], height[i], ...) from slot_top + top[i];
// its header, when it has one, sits inside its own row.
void gl_vstack_layout(const WlItemDims *members, int n, GlVStack *out);

// --- hstack ---
typedef struct {
  int value_w;             // advance width of the member's value
  int unit_w;              // advance width of its unit (0 = no unit shown)
  const char *unit;        // the unit text (NULL / "" = none); compared across members for the unit-once rule
  int icon_w;              // the icon box width (used for member 0 only; 0 = none)
} GlHMember;
typedef struct {
  int16_t icon_x;                        // member 0's icon (when icon_w > 0), at the front
  int16_t value_x[GL_MAX_MEMBERS];       // member i's value
  int16_t unit_x[GL_MAX_MEMBERS];        // member i's own unit (only when !unit_once; else unused)
  int16_t delim_x[GL_MAX_MEMBERS];       // the delimiter after member i (i < n - 1)
  int16_t once_x;                        // the shared unit at the end (only when unit_once)
  bool unit_once;
  int16_t total_w;                       // width of the whole row; the row's x offsets are relative to its left edge
} GlHStack;
// True when every member has the same non-empty unit text (and there are at least 2 members): the unit is then
// drawn once, at the end of the row.
bool gl_hstack_unit_once(const GlHMember *members, int n);
// Row layout, left to right: [icon of member 0, WL_ICON_GAP] value0 [WL_ICON_GAP unit0] delim value1 [unit1] ...
// [WL_ICON_GAP shared unit]. delim_w = advance width of the delimiter text (gl_delim_text) in the row's font.
// Place the row with wl_place_h(pos, ..., total_w, 0, ...) and add its value_x as the origin.
void gl_hstack_layout(const GlHMember *members, int n, int delim_w, GlHStack *out);

// One text baseline for the row (a Side by side of different fonts, or with member 0's icon in front): the bottoms of
// all values' digit ink on one line, which the units (inline, on their value's baseline), the delimiters and member 0's
// front icon follow. The slot is the tallest member (gl_group_height); the baseline is the one the tallest member
// takes on its own (wl_place_v), moved only as far as every member's extent (header room, icon, descenders) still
// fits in the slot. ink_top[i] = slot-relative top of member i's digit ink, replacing wl_place_v's ink_top (an icon /
// unit / header moves by the same amount: ink_top[i] - wl_place_v(members[i]).ink_top). A member without value ink
// (ink_h 0) keeps wl_place_v's place. *baseline (may be NULL) = the common row: ink_top[i] + ink_h of the members.
void gl_hstack_ink_tops(const WlItemDims *members, int n, int slot_h, int16_t *ink_top, int16_t *baseline);

// --- first ---
// The member a "first" group shows. active[i] = member i's alarm is active now. While no member other than 0 is
// active: member 0 (whether or not its own alarm is). Otherwise the active members (0 among them when its alarm is
// active), by index; several rotate: member `rotation % count` of them, rotation = the group's tick counter
// (seconds of day / interval seconds, as WidgetSlot_activeIndex). A negative rotation counts as 0.
int gl_first_pick(const bool *active, int n, int rotation);

// --- delimiter ---
#define GL_DELIM_COUNT WL_DELIM_COUNT
// The delimiter preset idx (0..7; out of range = 0) as drawn in font `font`: "/", " ", "-", "|", "·", ":", ",", "…" by
// index, and "–" (index 2), "·" (4) and "…" (7) only when the font has the glyph (wl_font_has; the measured glyph
// sets of src/c/widget_font_metrics.h have none of them, so today they draw as the ASCII "-", "." and "...").
const char *gl_delim_text(int idx, int font);
