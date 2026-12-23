// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
// Pure maths of the bar and line-graph widgets (the sizes, the value -> pixels scale and the gauge geometry the
// battery icon and the sleep bar share). Pebble-free so tests/test_widget_graphic_calc.c can host-compile it; the TS
// mirror is the `fl*` gfx functions of src/ts/face_layout.ts (tests/face_layout_parity.test.js). docs/widget_contract.md
// ("Graphics").
#include <stdbool.h>
#include <stdint.h>

#define GFX_BAR_LEN_MIN    4      // a bar's shortest length
#define GFX_BAR_THICK_MIN  2      // its thinnest ...
#define GFX_BAR_THICK_MAX  60     // ... and thickest (at most its length)
#define GFX_GRAPH_W_MIN  16
#define GFX_GRAPH_W_MAX  120
#define GFX_GRAPH_W_EDGE 30      // default graph width in a left / right edge column
#define GFX_GRAPH_W_CENTRE 72    // ... in the centre column
#define GFX_GRAPH_EXTRA_H 5      // a graph is the digit ink height plus this high

// Kinds as gfx_list.h numbers them (1 bar, 2 graph); redeclared here so this file stays free of the list module.
#define GFXC_BAR   1
#define GFXC_GRAPH 2

// The filled pixels of a bar `span_px` long for a value (all in milli-units; int64 maths): 0 at min, span_px at max,
// clamped, rounded to the nearest pixel. min > max = a reversed bar (full at the lower end of the data: the value `min`
// is empty and `max` full, so the fraction is still (value - min) / (max - min)); min == max or span_px <= 0 = 0.
int gfx_scale_px(int32_t value_milli, int32_t min_milli, int32_t max_milli, int span_px);

// A bar's size is its own two numbers, independent of any font: LENGTH (along the fill axis) and THICKNESS (across it), both in px.
// A stored 0 (the phone sends none) = the default of the bar's orientation:
//   vertical   = the default icon-only battery: wl_native_icon_h of the default size (WL_ICON_DEFAULT_H, 25) tall, its icon width (15) wide;
//   horizontal = GFX_BAR_H_LEN long and GFX_BAR_H_THICK thick in every column (the user's choice: 35 x 11).
// column: 0 centre, 1 / 2 edge. The length is at most the column's room (GFX_BAR_ROOM_CENTRE / GFX_BAR_ROOM_EDGE: what a Side by side
// row has there).
#define GFX_BAR_ROOM_CENTRE   186   // the screen between the strips (200 - 2 * (CF_STRIP_W + WL_EDGE_INSET))
#define GFX_BAR_ROOM_EDGE     93    // a side column: up to the middle of the screen
#define GFX_BAR_H_LEN         35
#define GFX_BAR_H_LEN_CENTRE  GFX_BAR_H_LEN
#define GFX_BAR_H_LEN_EDGE    GFX_BAR_H_LEN
#define GFX_BAR_H_THICK       11
int gfx_bar_room(int column);
int gfx_bar_default_length(bool horizontal, int column);
int gfx_bar_default_thickness(bool horizontal);
// The length of a bar: the stored px (0 / negative = the default) clamped to GFX_BAR_LEN_MIN..the column's room.
int gfx_bar_length(bool horizontal, int stored, int column);
// The thickness: the stored px (0 / negative = the default) clamped to GFX_BAR_THICK_MIN..min(GFX_BAR_THICK_MAX, length) (the length
// is at least GFX_BAR_LEN_MIN).
int gfx_bar_thickness(bool horizontal, int stored, int length);

// The default width in px of a graph beside a font whose digits are ink_h high: GFX_GRAPH_W_CENTRE in the centre column (column 0),
// GFX_GRAPH_W_EDGE in an edge (1 left / 2 right). Any other kind (a bar has gfx_bar_thickness): 0.
int gfx_default_width(int kind, int column);
// A stored graph width clamped to 16..120; 0 / negative = the default above; not a graph: 0.
int gfx_resolve_width(int kind, int stored, int column);
// A graph's height: the digit ink height plus GFX_GRAPH_EXTRA_H.
int gfx_graph_height(int digit_h);

typedef struct { int x, y, w, h; } GfxRect;

// The look of a gauge: OUTLINE = a 1 px outline, no gap (the sleep bar); BATTERY = nub + rounded body + gap (the battery icon, a
// Battery-style bar); BAR = the battery's body without the nub: its outline width and gap, rounded corners (the Plain bar).
typedef enum { GAUGE_OUTLINE = 0, GAUGE_BATTERY = 1, GAUGE_BAR = 2 } GaugeStyle;

// The design height ref of the battery outline stops growing here: the stroke width, the gap, the nub never exceed what
// the default size (25 px digits = font 12, 2XL Leco 36; also the default battery icon) uses; smaller sizes scale down as before. The corner radius is a fixed 2 px.
#define GAUGE_REF_MAX 25

/* The geometry of a gauge (a bar), relative to its top-left corner, generalising the battery icon: `len` px along the
   fill axis (the height of a vertical gauge, the width of a horizontal one) and `thick` across it.
   Battery style: a nub of the body's one end (the top of a vertical gauge, the right end of a horizontal one), a rounded
   body below / left of it, a `border` px outline and an equal gap before the fill. Outline style: the whole box is the body,
   a 1 px outline and no gap, no nub; bar style: the whole box is the body with the battery's border and gap, no nub. The fill
   grows from the end away from the nub (up from the bottom, right from the left); a reversed range is the caller's (gfx_scale_px). At len = wl_native_icon_h(h) and thick = wl_native_icon_w(14, h)
   a vertical battery-style gauge is exactly the icon of widgets.c (the nub and the border scale with the long axis:
   `len` when vertical, the length a battery of that thickness would have when horizontal). */
typedef struct {
  int w, h;               // the whole box (nub included)
  GfxRect body;           // the outlined body
  GfxRect nub;            // w = h = 0 in plain style
  int border;             // outline px (battery: (ref + 6) / 12, at least 1; plain: 1)
  int inset;              // border + gap: body edge -> fill area
  GfxRect fill;           // the area the fill grows in
  bool vertical;
} GaugeGeo;
GaugeGeo gauge_geo(int len, int thick, bool vertical, GaugeStyle style);
// The rect of a fill of fill_px (clamped to the fill area) inside `g`.
GfxRect gauge_fill_rect(const GaugeGeo *g, int fill_px);

/* The line graph (an area chart): `n` points 0..GFX_GRAPH_TOP (0 = the low end of the window, drawn GFX_GRAPH_FLOOR px above
   the bottom of the box, so the minimum still shows) or GFX_GRAPH_GAP (no value). The curve is the linear interpolation
   between neighbouring points over the box's `w` columns (point 0 at column 0, the last point at column w - 1); the fill
   runs from the curve down to the bottom of the box. A column whose interpolation touches a gap takes the value of the
   nearer valid point when the gap is not the nearer neighbour, else it is empty (a gap is empty only where it is nearest). */
#define GFX_GRAPH_TOP    250
#define GFX_GRAPH_GAP    255
#define GFX_GRAPH_NOW_NONE 255   // nowP: now is outside the window
#define GFX_GRAPH_FLOOR  2       // px between the bottom of the box and the curve of the lowest value
#define GFX_GRAPH_TICK_H GFX_GRAPH_FLOOR   // the now cut (time ticks off): 1 px wide, through the whole floor band

/* Axis ticks: drawn OUTSIDE the plot in the text colour, on the left and right of it (value ticks) and below it (time ticks).
   The widget box grows by the room of each axis that is on; the plot keeps its size. */
#define GFX_TICK_LEN        3       // px a tick sticks out from the plot
#define GFX_TICK_THICK      2       // px
#define GFX_TICK_NOW_THICK  3       // the time tick at now
#define GFX_TICK_Y_SCALE    64      // value tick positions are in 1/64 level units (0..GFX_GRAPH_TOP * 64)
#define GFX_TICK_X_SLACK    32      // 1/256 point units a position may lie past an end (rounded pitches) before the tick is dropped
#define GFX_TICK_Y_SLACK    16      // 1/64 level units, likewise

// The level (0..250) of column x (0..w-1) of a graph of w columns from n points, or -1 for an empty column (a gap, no points).
int gfx_graph_level(const uint8_t *pts, int n, int x, int w);
// The row (from the top of a box_h high box) where the fill of a column of `level` starts: box_h - FLOOR for level 0 up to 0 for the top
// level; the fill is the rows top..box_h-1. level < 0 = box_h (nothing). Rounded to the nearest row.
int gfx_graph_top(int level, int box_h);
// The column of the point `now_p` of n (its x as the curve places it), or -1 when there is no tick: now_p outside 1..n-1 (nowP 0 or
// 255: the window has no past points / now is outside it).
int gfx_graph_tick_x(int now_p, int n, int w);
// The tick's rect inside the box: 1 px wide at tick_x, GFX_GRAPH_TICK_H high: the whole floor band (rows box_h-2 .. box_h-1).
GfxRect gfx_graph_tick_rect(int tick_x, int box_h);

// The room the ticks take from the widget box: left and right together with value ticks on, below the plot with time ticks on.
int gfx_graph_ticks_w(bool value_ticks);   // 2 * GFX_TICK_LEN, else 0
int gfx_graph_ticks_h(bool time_ticks);    // GFX_TICK_LEN, else 0

// The ticks of one axis: `count` positions first + i * pitch (i = 0..count-1), in the axis's own units. `bar` = the ticks are dense
// enough to touch (pitch at or below GFX_TICK_THICK px): the axis is one continuous rect from the first to the last tick.
typedef struct { int count; int32_t first, pitch; bool bar; } GfxTickRun;
// Time ticks of a plot w wide from n points: x0 = the first tick (1/256 point units), x_pitch 0 = none. No ticks for n < 2.
GfxTickRun gfx_time_ticks(int x0, int x_pitch, int n, int w);
// Value ticks of a plot h high: y0 = the first tick (1/64 level units from level 0), y_pitch 0 = none.
GfxTickRun gfx_value_ticks(int y0, int y_pitch, int h);
// Rect i of the time axis relative to the plot's top left: below the plot (y = h), GFX_TICK_LEN high, its left column the curve's own
// column of that point; the tick at now (now_p < n, the position now_p * 256) is GFX_TICK_NOW_THICK wide around that column.
// Never past a plot corner. A bar has one rect (i = 0).
GfxRect gfx_time_tick_rect(const GfxTickRun *t, int i, int now_p, int n, int w, int h);
// Rect i of the value axis on the LEFT of the plot (x = -GFX_TICK_LEN; the right one is the same at x = the plot's width): its top row
// is the curve's own row of that level (gfx_graph_top), kept inside the plot's rows. A bar has one rect (i = 0).
GfxRect gfx_value_tick_rect(const GfxTickRun *t, int i, int h);
