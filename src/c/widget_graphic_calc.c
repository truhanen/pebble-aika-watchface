// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "widget_graphic_calc.h"
#include "widget_layout_calc.h"

int gfx_scale_px(int32_t value_milli, int32_t min_milli, int32_t max_milli, int span_px) {
  if (span_px <= 0 || min_milli == max_milli) { return 0; }
  int64_t num = (int64_t)value_milli - min_milli;
  int64_t den = (int64_t)max_milli - min_milli;
  if (den < 0) { num = -num; den = -den; }   // reversed: the same fraction
  if (num <= 0) { return 0; }
  if (num >= den) { return span_px; }
  return (int)((num * span_px + den / 2) / den);
}

static int clamp(int v, int lo, int hi) { return v < lo ? lo : (v > hi ? hi : v); }

int gfx_bar_room(int column) { return column == 0 ? GFX_BAR_ROOM_CENTRE : GFX_BAR_ROOM_EDGE; }

int gfx_bar_default_length(bool horizontal, int column) {
  if (!horizontal) { return wl_native_icon_h(WL_ICON_DEFAULT_H); }
  return column == 0 ? GFX_BAR_H_LEN_CENTRE : GFX_BAR_H_LEN_EDGE;
}

int gfx_bar_default_thickness(bool horizontal) {
  return horizontal ? GFX_BAR_H_THICK : wl_native_icon_w(14, wl_native_icon_h(WL_ICON_DEFAULT_H));
}

int gfx_bar_length(bool horizontal, int stored, int column) {
  int len = stored > 0 ? stored : gfx_bar_default_length(horizontal, column);
  return clamp(len, GFX_BAR_LEN_MIN, gfx_bar_room(column));
}

int gfx_bar_thickness(bool horizontal, int stored, int length) {
  int t = stored > 0 ? stored : gfx_bar_default_thickness(horizontal);
  int hi = length < GFX_BAR_THICK_MAX ? length : GFX_BAR_THICK_MAX;
  if (hi < GFX_BAR_THICK_MIN) { hi = GFX_BAR_THICK_MIN; }
  return clamp(t, GFX_BAR_THICK_MIN, hi);
}

int gfx_default_width(int kind, int column) {
  if (kind == GFXC_GRAPH) { return column == 0 ? GFX_GRAPH_W_CENTRE : GFX_GRAPH_W_EDGE; }
  return 0;
}

int gfx_resolve_width(int kind, int stored, int column) {
  if (kind != GFXC_GRAPH) { return 0; }
  if (stored <= 0) { return gfx_default_width(kind, column); }
  return clamp(stored, GFX_GRAPH_W_MIN, GFX_GRAPH_W_MAX);
}

int gfx_graph_height(int digit_h) { return (digit_h < 0 ? 0 : digit_h) + GFX_GRAPH_EXTRA_H; }

static GfxRect rect(int x, int y, int w, int h) { GfxRect r = { x, y, w, h }; return r; }

GaugeGeo gauge_geo(int len, int thick, bool vertical, GaugeStyle style) {
  GaugeGeo g;
  g.vertical = vertical;
  g.w = vertical ? thick : len;
  g.h = vertical ? len : thick;
  if (style == GAUGE_OUTLINE) {
    g.nub = rect(0, 0, 0, 0);
    g.body = rect(0, 0, g.w, g.h);
    g.border = 1;
    g.inset = 1;
  } else if (style == GAUGE_BAR) {
    // The battery body without its nub: the same outline and the same gap at the size the battery of this thickness has
    // (the border follows the design height ref), the whole box is the body. A box too small for the gap keeps a fill: the
    // border and the gap shrink until the fill area has a pixel (at the smallest the outline of the plain style).
    int ref = vertical ? len : (thick * WL_ICON_H + 7) / 14;
    if (ref > GAUGE_REF_MAX) { ref = GAUGE_REF_MAX; }   // the outline, gap and nub stop growing at the default size
    g.nub = rect(0, 0, 0, 0);
    g.body = rect(0, 0, g.w, g.h);
    g.border = (ref + 6) / 12;
    if (g.border < 1) { g.border = 1; }
    while (g.border > 1 && (g.w - 4 * g.border < 1 || g.h - 4 * g.border < 1)) { g.border--; }
    g.inset = 2 * g.border;
    if (g.w - 2 * g.inset < 1 || g.h - 2 * g.inset < 1) { g.inset = 1; }
  } else {
    // The battery icon was designed 14 x 23 (a 3 px nub, 6 wide, on a 20 px body, 2 px border and gap at 23): the
    // nub and border scale with the design height ref.
    int ref = vertical ? len : (thick * WL_ICON_H + 7) / 14;
    if (ref > GAUGE_REF_MAX) { ref = GAUGE_REF_MAX; }   // the outline, gap and nub stop growing at the default size
    int nub_cross = wl_native_icon_w(6, ref);
    int nub_len = wl_native_icon_w(3, ref) < 2 ? 2 : wl_native_icon_w(3, ref);
    if ((thick - nub_cross) & 1) { nub_cross++; }   // centred on the body
    if (nub_cross > thick) { nub_cross = thick; }
    if (nub_len > len / 2) { nub_len = len / 2; }
    g.border = (ref + 6) / 12;
    if (g.border < 1) { g.border = 1; }
    g.inset = 2 * g.border;                         // the gap equals the border
    if (vertical) {
      g.nub = rect((thick - nub_cross) / 2, 0, nub_cross, nub_len);
      g.body = rect(0, nub_len, thick, len - nub_len);
    } else {
      g.nub = rect(len - nub_len, (thick - nub_cross) / 2, nub_len, nub_cross);
      g.body = rect(0, 0, len - nub_len, thick);
    }
  }
  int iw = g.body.w - 2 * g.inset, ih = g.body.h - 2 * g.inset;
  g.fill = rect(g.body.x + g.inset, g.body.y + g.inset, iw < 0 ? 0 : iw, ih < 0 ? 0 : ih);
  return g;
}

GfxRect gauge_fill_rect(const GaugeGeo *g, int fill_px) {
  const GfxRect *f = &g->fill;
  int span = g->vertical ? f->h : f->w;
  if (fill_px > span) { fill_px = span; }
  if (fill_px < 0) { fill_px = 0; }
  return g->vertical ? rect(f->x, f->y + f->h - fill_px, f->w, fill_px) : rect(f->x, f->y, fill_px, f->h);
}

int gfx_graph_level(const uint8_t *pts, int n, int x, int w) {
  if (!pts || n <= 0 || x < 0 || w <= 0 || x >= w) { return -1; }
  if (n == 1) { return pts[0] == GFX_GRAPH_GAP ? -1 : pts[0]; }
  // position in 1/256 point units: x * (n - 1) / (w - 1)
  const int pos = w == 1 ? 0 : (int)(((int64_t)x * (n - 1) * 256) / (w - 1));
  const int i = pos >> 8, frac = pos & 255;
  if (i >= n - 1) { return pts[n - 1] == GFX_GRAPH_GAP ? -1 : pts[n - 1]; }
  const int a = pts[i], b = pts[i + 1];
  const bool ga = a == GFX_GRAPH_GAP, gb = b == GFX_GRAPH_GAP;
  if (ga && gb) { return -1; }
  if (ga) { return frac >= 128 ? b : -1; }   // the nearer neighbour decides: the right one is valid and nearer from the middle on
  if (gb) { return frac < 128 ? a : -1; }
  return a + ((b - a) * frac + (b >= a ? 128 : -128)) / 256;
}

int gfx_graph_top(int level, int box_h) {
  if (box_h < 0) { box_h = 0; }
  if (level < 0) { return box_h; }
  if (level > GFX_GRAPH_TOP) { level = GFX_GRAPH_TOP; }
  int span = box_h - GFX_GRAPH_FLOOR;
  if (span < 0) { span = 0; }
  int top = box_h - GFX_GRAPH_FLOOR - (level * span + GFX_GRAPH_TOP / 2) / GFX_GRAPH_TOP;
  return top < 0 ? 0 : top;
}

int gfx_graph_tick_x(int now_p, int n, int w) {
  if (n < 2 || w < 1 || now_p < 1 || now_p >= n) { return -1; }
  return (int)(((int64_t)now_p * (w - 1) * 2 + (n - 1)) / (2 * (n - 1)));
}

GfxRect gfx_graph_tick_rect(int tick_x, int box_h) { return rect(tick_x, box_h - GFX_GRAPH_TICK_H, 1, GFX_GRAPH_TICK_H); }
