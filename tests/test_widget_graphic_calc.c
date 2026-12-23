// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_widget_graphic_calc.c src/c/widget_graphic_calc.c src/c/widget_layout_calc.c
#include <assert.h>
#include <stdio.h>
#include "widget_graphic_calc.h"
#include "widget_font_metrics.h"
#include "widget_layout_calc.h"

// The battery geometry as widgets.c battery_geo() computed it before the gauge refactor (the reference). The design height the
// nub and the border scale with is capped at GAUGE_REF_MAX (25): up to 25 it is the old geometry pixel for pixel, above it the
// outline, gap and nub of the 25 px battery (the body grows).
typedef struct { int w, h, nub_w, nub_h, body_h, border, gap; } BatteryGeo;
static BatteryGeo battery_geo(int h) {
  BatteryGeo b;
  int r = h > 25 ? 25 : h;
  b.h = h;
  b.w = wl_native_icon_w(14, h);
  b.nub_w = wl_native_icon_w(6, r);
  if ((b.w - b.nub_w) & 1) { b.nub_w++; }
  b.nub_h = wl_native_icon_w(3, r) < 2 ? 2 : wl_native_icon_w(3, r);
  b.body_h = h - b.nub_h;
  b.border = (r + 6) / 12;
  b.gap = b.border;
  return b;
}

int main(void) {
  // scale: ends, middle, rounding, clamping
  assert(gfx_scale_px(0, 0, 100000, 20) == 0);
  assert(gfx_scale_px(100000, 0, 100000, 20) == 20);
  assert(gfx_scale_px(50000, 0, 100000, 20) == 10);
  assert(gfx_scale_px(24000, 0, 100000, 20) == 5);      // 4.8 -> 5
  assert(gfx_scale_px(22000, 0, 100000, 20) == 4);      // 4.4 -> 4
  assert(gfx_scale_px(-5000, 0, 100000, 20) == 0);
  assert(gfx_scale_px(250000, 0, 100000, 20) == 20);
  assert(gfx_scale_px(110000, 40000, 180000, 30) == 15);   // heart rate 110 on 40..180
  // reversed: min is the empty end
  assert(gfx_scale_px(100000, 100000, 0, 20) == 0);
  assert(gfx_scale_px(0, 100000, 0, 20) == 20);
  assert(gfx_scale_px(75000, 100000, 0, 20) == 5);
  assert(gfx_scale_px(150000, 100000, 0, 20) == 0 && gfx_scale_px(-1, 100000, 0, 20) == 20);
  // min == max, no span
  assert(gfx_scale_px(5, 7, 7, 20) == 0 && gfx_scale_px(7, 7, 7, 20) == 0);
  assert(gfx_scale_px(50, 0, 100, 0) == 0 && gfx_scale_px(50, 0, 100, -3) == 0);
  // int64: the full int32 range does not overflow
  assert(gfx_scale_px(0, INT32_MIN, INT32_MAX, 100) == 50);
  assert(gfx_scale_px(INT32_MAX, INT32_MIN, INT32_MAX, 144) == 144);
  assert(gfx_scale_px(INT32_MIN, INT32_MAX, INT32_MIN, 144) == 144 && gfx_scale_px(INT32_MAX, INT32_MAX, INT32_MIN, 144) == 0);
  assert(gfx_scale_px(INT32_MIN, INT32_MIN, INT32_MAX, 144) == 0);
  // negative ranges
  assert(gfx_scale_px(-10000, -20000, 0, 10) == 5);

  // widths
  // a bar's size is its own two numbers (a stored 0 = the default of its orientation); no font is involved
  // defaults: vertical = the default icon-only battery (25 x 15), horizontal = 35 x 11 in every column
  assert(gfx_bar_default_length(false, 0) == 25 && gfx_bar_default_length(false, 1) == 25 && gfx_bar_default_thickness(false) == 15);
  assert(gfx_bar_default_thickness(false) == wl_native_icon_w(14, wl_native_icon_h(WL_ICON_DEFAULT_H)) && WL_ICON_DEFAULT_H == 25);
  assert(gfx_bar_default_length(true, 0) == 35);
  assert(gfx_bar_default_length(true, 1) == 35 && gfx_bar_default_length(true, 2) == 35);
  assert(gfx_bar_default_thickness(true) == 11);
  // the plain bar of the default thickness still shows an outline, a gap and a fill row
  { GaugeGeo g = gauge_geo(66, 5, false, GAUGE_BAR); assert(g.border == 1 && g.inset == 2 && g.fill.h >= 1 && g.fill.w >= 1); }
  assert(gfx_bar_length(false, 0, 0) == 25 && gfx_bar_length(true, 0, 0) == 35 && gfx_bar_length(true, 0, 1) == 35 && gfx_bar_length(true, -4, 2) == 35);
  assert(gfx_bar_length(false, 40, 1) == 40 && gfx_bar_length(true, 70, 0) == 70);
  assert(gfx_bar_length(true, 1, 0) == 4 && gfx_bar_length(false, 3, 0) == 4);                                       // never under 4
  assert(gfx_bar_length(true, 200, 0) == 186 && gfx_bar_length(true, 200, 1) == 93 && gfx_bar_length(false, 255, 2) == 93);   // the column's room
  assert(gfx_bar_thickness(false, 0, 25) == 15 && gfx_bar_thickness(true, 0, 35) == 11 && gfx_bar_thickness(true, -1, 35) == 11);
  assert(gfx_bar_thickness(false, 1, 25) == 2 && gfx_bar_thickness(true, 255, 200) == 60);                          // 2..60
  assert(gfx_bar_thickness(true, 40, 25) == 25 && gfx_bar_thickness(false, 40, 69) == 40);                          // at most the length
  assert(gfx_bar_thickness(false, 30, 4) == 4 && gfx_bar_thickness(false, 30, 1) == 2);                             // never over the length (which is at least 4)
  // the font plays no part: the same stored numbers give the same bar whatever the row's font was
  assert(gfx_default_width(GFXC_GRAPH, 0) == 72 && gfx_default_width(GFXC_GRAPH, 1) == 30 && gfx_default_width(GFXC_GRAPH, 2) == 30);
  assert(gfx_default_width(0, 0) == 0 && gfx_default_width(3, 0) == 0 && gfx_default_width(GFXC_BAR, 0) == 0);
  assert(gfx_resolve_width(GFXC_GRAPH, 5, 1) == 16 && gfx_resolve_width(GFXC_GRAPH, 200, 1) == 120);
  assert(gfx_resolve_width(GFXC_GRAPH, 60, 1) == 60 && gfx_resolve_width(GFXC_GRAPH, -1, 0) == 72);
  assert(gfx_resolve_width(0, 60, 0) == 0 && gfx_resolve_width(GFXC_BAR, 60, 0) == 0);
  assert(gfx_graph_height(23) == 28 && gfx_graph_height(0) == 5);

  // the vertical battery-style gauge IS the battery icon at every native height
  for (int h = WL_NATIVE_ICON_MIN_H; h <= WL_NATIVE_ICON_MAX_H; h++) {
    BatteryGeo b = battery_geo(h);
    GaugeGeo g = gauge_geo(h, b.w, true, true);
    assert(g.w == b.w && g.h == h);
    assert(g.nub.x == (b.w - b.nub_w) / 2 && g.nub.y == 0 && g.nub.w == b.nub_w && g.nub.h == b.nub_h);
    assert(g.body.x == 0 && g.body.y == b.nub_h && g.body.w == b.w && g.body.h == b.body_h);
    assert(g.border == b.border && g.inset == b.border + b.gap);
    assert(g.fill.x == b.border + b.gap && g.fill.y == b.nub_h + b.border + b.gap);
    assert(g.fill.w == b.w - 2 * (b.border + b.gap) && g.fill.h == b.body_h - 2 * (b.border + b.gap));
  }
  // capped: from 25 px up the outline, the gap and the nub are those of the 25 px battery, whatever the size or the thickness
  {
    GaugeGeo ref = gauge_geo(25, wl_native_icon_w(14, 25), true, GAUGE_BATTERY);
    assert(ref.border == 2 && ref.inset == 4 && ref.nub.h == 3);
    for (int h = 26; h <= 46; h++) {
      GaugeGeo g = gauge_geo(h, wl_native_icon_w(14, h), true, GAUGE_BATTERY);
      assert(g.border == ref.border && g.inset == ref.inset && g.nub.h == ref.nub.h && g.nub.w <= ref.nub.w + 1);
      GaugeGeo p = gauge_geo(h, wl_native_icon_w(14, h), true, GAUGE_BAR);
      assert(p.border == 2 && p.inset == 4);
    }
    // a horizontal bar: its design height follows the thickness; the thicker (ref > 25) it is, the same border / nub as ref 25
    GaugeGeo h25 = gauge_geo(69, 15, false, GAUGE_BATTERY);
    assert(h25.border == 2 && h25.nub.w == 3 && h25.nub.h <= 8);
    for (int thick = 4; thick <= 144; thick++) {   // a horizontal gauge's nub is nub.w long, nub.h across
      GaugeGeo g = gauge_geo(200, thick, false, GAUGE_BATTERY), p = gauge_geo(200, thick, false, GAUGE_BAR);
      assert(g.border <= 2 && g.inset <= 4 && g.nub.w <= 3 && g.nub.h <= 8 && p.border <= 2 && p.inset <= 4);
      if (thick >= 15) { assert(g.border == 2 && g.nub.w == 3 && p.border == 2); }
    }
    // the sleep bar (outline style) was and is 1 px
    assert(gauge_geo(46, wl_native_icon_w(12, 46), true, GAUGE_OUTLINE).border == 1);
  }
  // the plain gauge is the sleep bar: 1 px outline, fill inset 1, growing up from the bottom
  for (int h = 12; h <= 46; h++) {
    int w = wl_native_icon_w(12, h);
    GaugeGeo g = gauge_geo(h, w, true, false);
    assert(g.nub.w == 0 && g.nub.h == 0 && g.body.w == w && g.body.h == h && g.border == 1);
    for (int fill = 0; fill <= h - 2; fill += 3) {
      GfxRect r = gauge_fill_rect(&g, fill);
      assert(r.x == 1 && r.w == w - 2 && r.h == fill && r.y == h - 1 - fill);
    }
    GfxRect over = gauge_fill_rect(&g, 999);
    assert(over.h == h - 2 && over.y == 1);
  }
  // horizontal: the nub at the right end, the fill grows right from the left
  {
    GaugeGeo g = gauge_geo(69, 23, false, true);
    assert(g.w == 69 && g.h == 23);
    assert(g.nub.x + g.nub.w == 69 && g.nub.w > 0 && g.nub.y >= 0 && g.nub.y + g.nub.h <= 23);
    assert(g.body.x == 0 && g.body.w == 69 - g.nub.w && g.body.h == 23);
    GfxRect r = gauge_fill_rect(&g, 10);
    assert(r.x == g.fill.x && r.y == g.fill.y && r.w == 10 && r.h == g.fill.h);
    GaugeGeo p = gauge_geo(69, 14, false, false);
    assert(p.body.w == 69 && p.fill.x == 1 && p.fill.w == 67 && p.fill.h == 12);
    GfxRect pr = gauge_fill_rect(&p, 30);
    assert(pr.x == 1 && pr.w == 30 && pr.y == 1 && pr.h == 12);
  }
  // the bar style is the battery body without its nub: the same border and gap at every native height
  for (int h = WL_NATIVE_ICON_MIN_H; h <= WL_NATIVE_ICON_MAX_H; h++) {
    BatteryGeo b = battery_geo(h);
    GaugeGeo g = gauge_geo(h, b.w, true, GAUGE_BAR);
    assert(g.nub.w == 0 && g.nub.h == 0 && g.body.x == 0 && g.body.y == 0 && g.body.w == b.w && g.body.h == h);
    assert(g.border == b.border && g.inset == b.border + b.gap);
    assert(g.fill.x == g.inset && g.fill.y == g.inset && g.fill.w == b.w - 2 * g.inset && g.fill.h == h - 2 * g.inset);
  }
  {
    GaugeGeo g = gauge_geo(69, 23, false, GAUGE_BAR);   // horizontal: the border of a battery of this thickness, the whole length the body
    GaugeGeo bt = gauge_geo(69, 23, false, GAUGE_BATTERY);
    assert(g.body.w == 69 && g.border == bt.border && g.inset == bt.inset);
    GaugeGeo tiny = gauge_geo(40, 4, false, GAUGE_BAR);  // a thin bar keeps a fill row
    assert(tiny.fill.h >= 1 && tiny.fill.w >= 1);
  }
  // degenerate boxes never go negative
  {
    GaugeGeo g = gauge_geo(3, 3, true, true);
    assert(g.fill.w >= 0 && g.fill.h >= 0);
    GaugeGeo p = gauge_geo(1, 1, true, false);
    assert(p.fill.w == 0 && p.fill.h == 0 && gauge_fill_rect(&p, 5).h == 0);
  }
  // the line graph: levels per column, the fill top, the now tick
  {
    const uint8_t ramp[3] = { 0, 125, 250 };
    assert(gfx_graph_level(ramp, 3, 0, 48) == 0 && gfx_graph_level(ramp, 3, 47, 48) == 250);   // ends on the points
    assert(gfx_graph_level(ramp, 3, 23, 48) > 100 && gfx_graph_level(ramp, 3, 24, 48) < 150);  // about the middle point
    int prev = -1;
    for (int x = 0; x < 48; x++) { int l = gfx_graph_level(ramp, 3, x, 48); assert(l >= prev); prev = l; }   // monotone for a ramp
    const uint8_t one[1] = { 90 };
    assert(gfx_graph_level(one, 1, 0, 40) == 90 && gfx_graph_level(one, 1, 39, 40) == 90);
    assert(gfx_graph_level(one, 0, 0, 40) == -1 && gfx_graph_level(NULL, 3, 0, 40) == -1 && gfx_graph_level(ramp, 3, 48, 48) == -1);
    assert(gfx_graph_level(ramp, 3, 0, 1) == 0);   // a one column graph shows the first point
    // a gap: columns near it are empty, the valid neighbours keep their half
    const uint8_t gap[5] = { 100, 100, 255, 100, 100 };   // w = 41: points every 10 columns
    assert(gfx_graph_level(gap, 5, 0, 41) == 100 && gfx_graph_level(gap, 5, 14, 41) == 100);
    assert(gfx_graph_level(gap, 5, 15, 41) == -1 && gfx_graph_level(gap, 5, 20, 41) == -1 && gfx_graph_level(gap, 5, 24, 41) == -1);
    assert(gfx_graph_level(gap, 5, 26, 41) == 100 && gfx_graph_level(gap, 5, 40, 41) == 100);
    const uint8_t allgap[2] = { 255, 255 };
    assert(gfx_graph_level(allgap, 2, 0, 20) == -1 && gfx_graph_level(allgap, 2, 19, 20) == -1);
    // the top row: the lowest value sits FLOOR px above the bottom of the box, the highest on the top row
    assert(gfx_graph_top(0, 28) == 28 - GFX_GRAPH_FLOOR && gfx_graph_top(250, 28) == 0 && gfx_graph_top(-1, 28) == 28);
    assert(gfx_graph_top(125, 28) == 28 - GFX_GRAPH_FLOOR - 13 || gfx_graph_top(125, 28) == 28 - GFX_GRAPH_FLOOR - 12);
    assert(gfx_graph_top(999, 28) == 0 && gfx_graph_top(0, 2) == 0 && gfx_graph_top(0, 0) == 0);   // a box under the floor still has a top row
    // the tick: the column of point nowP, none at the first point or outside the window
    assert(gfx_graph_tick_x(0, 24, 48) == -1 && gfx_graph_tick_x(255, 24, 48) == -1 && gfx_graph_tick_x(24, 24, 48) == -1 && gfx_graph_tick_x(5, 1, 48) == -1);
    assert(gfx_graph_tick_x(23, 24, 48) == 47 && gfx_graph_tick_x(1, 24, 48) == 2);
    int tx = gfx_graph_tick_x(12, 24, 72);
    assert(tx > 0 && tx < 71 && tx == (12 * 71 * 2 + 23) / 46);
    GfxRect t = gfx_graph_tick_rect(tx, 28);
    assert(t.x == tx && t.w == 1 && t.h == GFX_GRAPH_TICK_H && t.y + t.h == 28 && t.y == 28 - GFX_GRAPH_FLOOR);   // the whole floor band
  }
  // the room of the tick axes
  assert(gfx_graph_ticks_w(true) == 6 && gfx_graph_ticks_w(false) == 0 && gfx_graph_ticks_h(true) == 3 && gfx_graph_ticks_h(false) == 0);
  // time ticks: 25 points in 49 columns (2 columns a point), a tick every 6 points (12 columns), now = point 8 -> x0 = 2 points
  {
    const GfxTickRun t = gfx_time_ticks(2 * 256, 6 * 256, 25, 49);
    assert(t.count == 4 && !t.bar && t.first == 512);
    GfxRect a = gfx_time_tick_rect(&t, 0, 8, 25, 49, 30);
    assert(a.x == 4 && a.y == 30 && a.w == GFX_TICK_THICK && a.h == GFX_TICK_LEN);
    GfxRect now = gfx_time_tick_rect(&t, 1, 8, 25, 49, 30);                    // point 8 = column 16: 3 px around it
    assert(now.x == 15 && now.w == GFX_TICK_NOW_THICK && now.y == 30 && now.h == GFX_TICK_LEN);
    assert(gfx_time_tick_rect(&t, 3, 8, 25, 49, 30).x == 40);                  // point 20
    assert(gfx_time_tick_rect(&t, 4, 8, 25, 49, 30).w == 0);
    // now outside the window: the grid stays, no thick tick
    for (int i = 0; i < t.count; i++) { assert(gfx_time_tick_rect(&t, i, GFX_GRAPH_NOW_NONE, 25, 49, 30).w == 2); }
  }
  // now at the left edge gets its 3 px tick, kept inside the plot; a tick on the last point stays inside the right corner
  {
    const GfxTickRun t = gfx_time_ticks(0, 12 * 256, 25, 49);
    assert(t.count == 3);
    GfxRect a = gfx_time_tick_rect(&t, 0, 0, 25, 49, 30), z = gfx_time_tick_rect(&t, 2, 0, 25, 49, 30);
    assert(a.x == 0 && a.w == 3 && z.x == 47 && z.w == 2);
  }
  // a pitch rounded up: the tick at the very start (a pitch before x0) and the one a hair past the end are kept
  {
    const GfxTickRun t = gfx_time_ticks(2559, 2560, 31, 61);
    assert(t.first == -1 && t.count == 4 && gfx_time_tick_rect(&t, 0, 255, 31, 61, 30).x == 0 && gfx_time_tick_rect(&t, 3, 255, 31, 61, 30).x == 59);
  }
  // off (pitch 0), one point, no plot
  assert(gfx_time_ticks(0, 0, 25, 49).count == 0 && gfx_time_ticks(0, 256, 1, 49).count == 0 && gfx_time_ticks(0, 256, 0, 49).count == 0);
  assert(gfx_time_ticks(5000, 65535, 4, 49).count == 0);   // the first tick lies past the window
  // dense time ticks (at or below 2 px apart) are one bar over the ticked extent
  {
    const GfxTickRun edge = gfx_time_ticks(0, 256, 25, 49);        // exactly 2 columns apart: touching
    assert(edge.bar && edge.count == 25);
    GfxRect r = gfx_time_tick_rect(&edge, 0, GFX_GRAPH_NOW_NONE, 25, 49, 30);
    assert(r.x == 0 && r.w == 49 && r.y == 30 && r.h == GFX_TICK_LEN && gfx_time_tick_rect(&edge, 1, 255, 25, 49, 30).w == 0);
    assert(!gfx_time_ticks(0, 257, 25, 49).bar);
    const GfxTickRun one = gfx_time_ticks(0, 1, 96, 120);          // thousands of ticks: still one rect
    assert(one.bar && one.count > 24000 && gfx_time_tick_rect(&one, 0, 0, 96, 120, 30).w == 120);
  }
  // value ticks: 0..250 levels, a box of 28 (26 rows of span); thirds -> levels 0, 83.3, 166.7, 250
  {
    const GfxTickRun t = gfx_value_ticks(0, 5333, 28);
    assert(t.count == 4 && !t.bar);
    for (int i = 0; i < 4; i++) {
      const int level = (int)((t.first + i * t.pitch + 32) / 64);
      GfxRect r = gfx_value_tick_rect(&t, i, 28);
      assert(r.x == -GFX_TICK_LEN && r.w == GFX_TICK_LEN && r.h == GFX_TICK_THICK && r.y == gfx_graph_top(level, 28));
    }
    assert(gfx_value_tick_rect(&t, 0, 28).y == 26 && gfx_value_tick_rect(&t, 3, 28).y == 0);   // the floor band and the top rows
    // a pitch rounded up keeps the top tick (6 steps of 2667 = 16002)
    assert(gfx_value_ticks(0, 2667, 60).count == 7);
    assert(gfx_value_ticks(0, 0, 28).count == 0);
    assert(gfx_value_ticks(16000, 100, 2).count == 1);
  }
  // dense value ticks: one bar from the highest tick to the lowest
  {
    const GfxTickRun t = gfx_value_ticks(3200, 1, 28);
    assert(t.bar && t.count > 10000);
    GfxRect r = gfx_value_tick_rect(&t, 0, 28);
    assert(r.y == 0 && r.h == gfx_graph_top(50, 28) + 2 && gfx_value_tick_rect(&t, 1, 28).h == 0);
    // the threshold: pitch in px = pitch * 26 / 16000
    assert(gfx_value_ticks(0, 1230, 28).bar && !gfx_value_ticks(0, 1231, 28).bar);
  }
  printf("test_widget_graphic_calc: all passed\n");
  return 0;
}
