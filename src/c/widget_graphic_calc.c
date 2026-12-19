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

int gfx_bar_height(int ink_h) { return wl_native_icon_h(ink_h); }

int gfx_default_width(int kind, bool horizontal, int ink_h, int column) {
  if (kind == GFXC_BAR) {
    int w = horizontal ? GFX_BAR_LENGTH_FACTOR * ink_h : wl_native_icon_w(14, wl_native_icon_h(ink_h));
    return clamp(w, GFX_BAR_W_MIN, GFX_BAR_W_MAX);
  }
  if (kind == GFXC_GRAPH) { return column == 0 ? GFX_GRAPH_W_CENTRE : GFX_GRAPH_W_EDGE; }
  return 0;
}

int gfx_resolve_width(int kind, int stored, bool horizontal, int ink_h, int column) {
  if (kind != GFXC_BAR && kind != GFXC_GRAPH) { return 0; }
  if (stored <= 0) { return gfx_default_width(kind, horizontal, ink_h, column); }
  return kind == GFXC_BAR ? clamp(stored, GFX_BAR_W_MIN, GFX_BAR_W_MAX) : clamp(stored, GFX_GRAPH_W_MIN, GFX_GRAPH_W_MAX);
}

int gfx_graph_height(int digit_h) { return (digit_h < 0 ? 0 : digit_h) + GFX_GRAPH_EXTRA_H; }

static GfxRect rect(int x, int y, int w, int h) { GfxRect r = { x, y, w, h }; return r; }

GaugeGeo gauge_geo(int len, int thick, bool vertical, bool battery_style) {
  GaugeGeo g;
  g.vertical = vertical;
  g.w = vertical ? thick : len;
  g.h = vertical ? len : thick;
  if (!battery_style) {
    g.nub = rect(0, 0, 0, 0);
    g.body = rect(0, 0, g.w, g.h);
    g.border = 1;
    g.inset = 1;
  } else {
    // The battery icon was designed 14 x 23 (a 3 px nub, 6 wide, on a 20 px body, 2 px border and gap at 23): the
    // nub and border scale with the design height ref.
    int ref = vertical ? len : (thick * WL_ICON_H + 7) / 14;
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
