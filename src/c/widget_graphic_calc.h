// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
// Pure maths of the bar and line-graph widgets (the sizes, the value -> pixels scale and the gauge geometry the
// battery icon and the sleep bar share). Pebble-free so tests/test_widget_graphic_calc.c can host-compile it; the TS
// mirror is the `fl*` gfx functions of src/ts/face_layout.ts (tests/face_layout_parity.test.js). docs/widget_contract.md
// ("Graphics").
#include <stdbool.h>
#include <stdint.h>

#define GFX_BAR_W_MIN    4
#define GFX_BAR_W_MAX    144
#define GFX_GRAPH_W_MIN  16
#define GFX_GRAPH_W_MAX  120
#define GFX_GRAPH_W_EDGE 48      // default graph width in a left / right edge column
#define GFX_GRAPH_W_CENTRE 72    // ... in the centre column
#define GFX_GRAPH_EXTRA_H 5      // a graph is the digit ink height plus this high
#define GFX_BAR_LENGTH_FACTOR 3  // a horizontal bar defaults to this many digit ink heights long

// Kinds as gfx_list.h numbers them (1 bar, 2 graph); redeclared here so this file stays free of the list module.
#define GFXC_BAR   1
#define GFXC_GRAPH 2

// The filled pixels of a bar `span_px` long for a value (all in milli-units; int64 maths): 0 at min, span_px at max,
// clamped, rounded to the nearest pixel. min > max = a reversed bar (full at the lower end of the data: the value `min`
// is empty and `max` full, so the fraction is still (value - min) / (max - min)); min == max or span_px <= 0 = 0.
int gfx_scale_px(int32_t value_milli, int32_t min_milli, int32_t max_milli, int span_px);

// The default width in px of a bar or graph beside a font whose digits are ink_h high. A bar: vertical = the battery
// icon's width (wl_native_icon_w(14, wl_native_icon_h(ink_h))), horizontal = GFX_BAR_LENGTH_FACTOR x ink_h, clamped to
// 4..144. A graph: GFX_GRAPH_W_CENTRE in the centre column (column 0), GFX_GRAPH_W_EDGE in an edge (1 left / 2 right).
// `horizontal` does not change a graph. Any other kind: 0.
int gfx_default_width(int kind, bool horizontal, int ink_h, int column);
// A stored width clamped to the kind's range (bar 4..144, graph 16..120); 0 / negative = the default above.
int gfx_resolve_width(int kind, int stored, bool horizontal, int ink_h, int column);
// The bar's other dimension: the height of a native icon of that font (wl_native_icon_h), also a vertical bar's length.
int gfx_bar_height(int ink_h);
// A graph's height: the digit ink height plus GFX_GRAPH_EXTRA_H.
int gfx_graph_height(int digit_h);

typedef struct { int x, y, w, h; } GfxRect;

/* The geometry of a gauge (a bar), relative to its top-left corner, generalising the battery icon: `len` px along the
   fill axis (the height of a vertical gauge, the width of a horizontal one) and `thick` across it.
   Battery style: a nub of the body's one end (the top of a vertical gauge, the right end of a horizontal one), a rounded
   body below / left of it, a `border` px outline and an equal gap before the fill. Plain style: the whole box is the body,
   a 1 px outline and no gap, no nub. The fill grows from the end away from the nub (up from the bottom, right from the
   left); a reversed range is the caller's (gfx_scale_px). At len = wl_native_icon_h(h) and thick = wl_native_icon_w(14, h)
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
GaugeGeo gauge_geo(int len, int thick, bool vertical, bool battery_style);
// The rect of a fill of fill_px (clamped to the fill area) inside `g`.
GfxRect gauge_fill_rect(const GaugeGeo *g, int fill_px);
