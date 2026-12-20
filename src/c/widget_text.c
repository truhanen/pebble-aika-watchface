// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "widget_text.h"
#include "widget_fonts.h"
#include "widget_layout_calc.h"
#include "shadow_skip_calc.h"
#include <string.h>

#define MAX_RUNS 6

static int advance(const char *text, int len, int font) {
  char buf[40];
  if (len >= (int)sizeof(buf)) { len = (int)sizeof(buf) - 1; }
  memcpy(buf, text, len);
  buf[len] = '\0';
  return graphics_text_layout_get_content_size(buf, WidgetFonts_get((uint8_t)font),
      GRect(0, 0, 400, 100), GTextOverflowModeFill, GTextAlignmentLeft).w;
}

static void run_font(const WidgetFontMetrics *m, int font, const WlRun *r, int *out_font) {
  *out_font = r->fallback ? m->fallback : font;
}

int WidgetText_width(const char *text, int font) {
  const WidgetFontMetrics *m = wl_metrics(font);
  WlRun runs[MAX_RUNS];
  int n = wl_split_runs(m, text, runs, MAX_RUNS), w = 0;
  for (int i = 0; i < n; i++) {
    int f;
    run_font(m, font, &runs[i], &f);
    w += advance(text + runs[i].start, runs[i].len, f);
  }
  return w;
}

int WidgetText_inkHeight(int font) { return wl_metrics(font)->digit_h; }
int WidgetText_digitWidth(int font) { return wl_metrics(font)->digit_w; }

// A string split into runs, each with its font, text, width and box top measured once.
typedef struct {
  int n;
  struct { char buf[40]; GFont font; uint8_t font_idx; int w, y, h; } run[MAX_RUNS];
} PreparedText;

static void prepare(PreparedText *pt, const char *text, int font, int baseline) {
  const WidgetFontMetrics *m = wl_metrics(font);
  WlRun runs[MAX_RUNS];
  pt->n = wl_split_runs(m, text, runs, MAX_RUNS);
  int primary_top = baseline - m->base;
  for (int i = 0; i < pt->n; i++) {
    int f;
    run_font(m, font, &runs[i], &f);
    int len = runs[i].len < (int)sizeof(pt->run[i].buf) - 1 ? runs[i].len : (int)sizeof(pt->run[i].buf) - 1;
    memcpy(pt->run[i].buf, text + runs[i].start, len);
    pt->run[i].buf[len] = '\0';
    pt->run[i].font = WidgetFonts_get((uint8_t)f);
    pt->run[i].font_idx = (uint8_t)f;
    pt->run[i].w = advance(pt->run[i].buf, len, f);
    pt->run[i].y = wl_run_box_top(m, wl_metrics(f), primary_top);
    pt->run[i].h = wl_metrics(f)->base + 16;
  }
}

static void draw_run(GContext *ctx, const PreparedText *pt, int i, int x, int dy) {
  // box wider than the text so the Fill overflow mode never wraps it
  graphics_draw_text(ctx, pt->run[i].buf, pt->run[i].font, GRect(x, pt->run[i].y + dy, pt->run[i].w + 16, pt->run[i].h),
                     GTextOverflowModeFill, GTextAlignmentLeft, NULL);
}

static void draw_prepared(GContext *ctx, const PreparedText *pt, int x, int dy) {
  for (int i = 0; i < pt->n; i++) {
    draw_run(ctx, pt, i, x, dy);
    x += pt->run[i].w;
  }
}

void WidgetText_drawAtBaseline(GContext *ctx, const char *text, int font, int x, int baseline) {
  PreparedText pt;
  prepare(&pt, text, font, baseline);
  draw_prepared(ctx, &pt, x, 0);
}

void WidgetText_draw(GContext *ctx, const char *text, int font, int x, int ink_top) {
  const WidgetFontMetrics *m = wl_metrics(font);
  WidgetText_drawAtBaseline(ctx, text, font, x, ink_top - m->digit_top + m->base);
}

// Value shadow offsets {dx, dy} (y grows down), chosen per run font. Font 0 has 1 px
// strokes, so it gets a 1 px ring (the 8 neighbours). Thicker fonts need only the
// distance-2 ring, plus one left and one down to fill the gaps it leaves.
static const int8_t SHADOW_THIN[][2] = {
  { -1, -1 }, { 0, -1 }, { 1, -1 }, { -1, 0 }, { 1, 0 }, { -1, 1 }, { 0, 1 }, { 1, 1 },
};
static const int8_t SHADOW_THICK[][2] = {
  { -2, 0 }, { 2, 0 }, { 0, -2 }, { 0, 2 }, { -1, -1 }, { 1, -1 }, { -1, 1 }, { 1, 1 },
  { -1, 0 }, { 0, 1 },
};

// The frame's hands and widget boxes, and the item being drawn: a shadow is skipped when
// it cannot change a pixel (shadow_skip_calc.h). NULL scene = always draw.
static const SsScene *s_scene;
static int s_self;
static int s_halo_up = WL_HALO_FREE, s_halo_down = WL_HALO_FREE;

void WidgetText_setHaloRoom(int up, int down) {
  s_halo_up = up;
  s_halo_down = down;
}

void WidgetText_setShadowScene(const SsScene *scene, int self) {
  s_scene = scene;
  s_self = self;
}

bool WidgetShadow_needed(GRect ink, int reach, bool check_own_icon) {
  if (!s_scene) { return true; }
  return ss_needs_shadow(s_scene, ss_rect(ink.origin.x, ink.origin.y, ink.size.w, ink.size.h),
                         reach, s_self, check_own_icon);
}

// Measured once; the shadow passes and the value only move the boxes. A run's ink box is
// its advance wide (+1 px for bearings) and runs from its box top to below the descenders
// (+3 px for glyphs below the measured "g").
void WidgetText_drawShadowedAtBaseline(GContext *ctx, const char *text, int font, int x, int baseline,
                                       GColor fg, GColor bg) {
  PreparedText pt;
  prepare(&pt, text, font, baseline);
  graphics_context_set_text_color(ctx, bg);
  int rx = x;
  for (int i = 0; i < pt.n; i++) {
    bool thin = pt.run[i].font_idx == WIDGET_FONT_UNIT;
    int count = thin ? (int)(sizeof(SHADOW_THIN) / sizeof(SHADOW_THIN[0]))
                     : (int)(sizeof(SHADOW_THICK) / sizeof(SHADOW_THICK[0]));
    const int8_t (*offs)[2] = thin ? SHADOW_THIN : SHADOW_THICK;
    GRect ink = GRect(rx - 1, pt.run[i].y, pt.run[i].w + 2,
                      wl_metrics(pt.run[i].font_idx)->desc_bottom + 3);
    if (WidgetShadow_needed(ink, thin ? 1 : 2, true)) {
      for (int k = 0; k < count; k++) {
        if (offs[k][1] > s_halo_down || offs[k][1] < -s_halo_up) { continue; }   // would reach into a touching neighbour
        draw_run(ctx, &pt, i, rx + offs[k][0], offs[k][1]);
      }
    }
    rx += pt.run[i].w;
  }
  graphics_context_set_text_color(ctx, fg);
  draw_prepared(ctx, &pt, x, 0);
}

void WidgetText_drawValue(GContext *ctx, const char *text, int font, int x, int ink_top,
                          GColor fg, GColor bg) {
  const WidgetFontMetrics *m = wl_metrics(font);
  WidgetText_drawShadowedAtBaseline(ctx, text, font, x, ink_top - m->digit_top + m->base, fg, bg);
}

// A unit is up to WL_UNIT_MAX_TOKENS tokens (widget_layout_calc.h): each a stacked fraction or plain
// text. Without any fraction it is one line of text, the tokens joined by a space.
static int unit_tokens(const char *label, WlUnitToken *toks, bool *any_frac) {
  int n = wl_unit_tokens(label, toks, WL_UNIT_MAX_TOKENS);
  *any_frac = false;
  for (int i = 0; i < n; i++) { if (toks[i].frac) { *any_frac = true; } }
  return n;
}

static void unit_line(const WlUnitToken *toks, int n, char *out, size_t cap) {
  size_t k = 0;
  for (int i = 0; i < n; i++) {
    if (i > 0 && k + 1 < cap) { out[k++] = ' '; }
    for (const char *c = toks[i].top; *c && k + 1 < cap; c++) { out[k++] = *c; }
  }
  out[k] = '\0';
}

static int token_width(const WlUnitToken *t) {
  int a = WidgetText_width(t->top, WIDGET_FONT_UNIT);
  if (!t->frac) { return a; }
  int b = WidgetText_width(t->bot, WIDGET_FONT_UNIT);
  return a > b ? a : b;
}

bool WidgetUnit_isInline(const char *label) {
  WlUnitToken toks[WL_UNIT_MAX_TOKENS];
  bool frac;
  unit_tokens(label, toks, &frac);
  return !frac;
}

void WidgetUnit_measure(const char *label, int *w, int *h) {
  WlUnitToken toks[WL_UNIT_MAX_TOKENS];
  bool frac;
  int n = unit_tokens(label, toks, &frac);
  if (frac) {
    WlFraction fr;
    wl_unit_fraction_layout(wl_metrics(WIDGET_FONT_UNIT), toks, n, &fr);
    int total = (n - 1) * WL_UNIT_TOKEN_GAP;
    for (int i = 0; i < n; i++) { total += token_width(&toks[i]); }
    *w = total;
    *h = fr.h;
  } else {
    char line[WL_UNIT_MAX_TOKENS * WL_UNIT_TOKEN_LEN];
    unit_line(toks, n, line, sizeof(line));
    *w = WidgetText_width(line, WIDGET_FONT_UNIT);
    *h = WidgetText_inkHeight(WIDGET_FONT_UNIT);
  }
}

void WidgetUnit_draw(GContext *ctx, const char *label, GRect box, GColor fg) {
  WlUnitToken toks[WL_UNIT_MAX_TOKENS];
  bool frac;
  int n = unit_tokens(label, toks, &frac);
  graphics_context_set_text_color(ctx, fg);
  if (frac) {
    WlFraction fr;
    wl_unit_fraction_layout(wl_metrics(WIDGET_FONT_UNIT), toks, n, &fr);
    int total = (n - 1) * WL_UNIT_TOKEN_GAP;
    for (int i = 0; i < n; i++) { total += token_width(&toks[i]); }
    int x = box.origin.x + (box.size.w - total) / 2;
    int ink_h = WidgetText_inkHeight(WIDGET_FONT_UNIT);
    for (int i = 0; i < n; i++) {
      int tw = token_width(&toks[i]);
      if (toks[i].frac) {
        int nw = WidgetText_width(toks[i].top, WIDGET_FONT_UNIT), dw = WidgetText_width(toks[i].bot, WIDGET_FONT_UNIT);
        WidgetText_drawAtBaseline(ctx, toks[i].top, WIDGET_FONT_UNIT, x + (tw - nw) / 2, box.origin.y + fr.num_base);
        WidgetText_drawAtBaseline(ctx, toks[i].bot, WIDGET_FONT_UNIT, x + (tw - dw) / 2, box.origin.y + fr.h);
        graphics_context_set_stroke_color(ctx, fg);
        graphics_context_set_stroke_width(ctx, 1);
        int y = box.origin.y + fr.rule_y;
        graphics_draw_line(ctx, GPoint(x, y), GPoint(x + tw - 1, y));
      } else {
        WidgetText_draw(ctx, toks[i].top, WIDGET_FONT_UNIT, x, box.origin.y + wl_center_offset(fr.h, ink_h));
      }
      x += tw + WL_UNIT_TOKEN_GAP;
    }
  } else {
    char line[WL_UNIT_MAX_TOKENS * WL_UNIT_TOKEN_LEN];
    unit_line(toks, n, line, sizeof(line));
    int lw = WidgetText_width(line, WIDGET_FONT_UNIT);
    WidgetText_draw(ctx, line, WIDGET_FONT_UNIT, box.origin.x + (box.size.w - lw) / 2, box.origin.y);
  }
}

// The unit above the hands (a reveal): its shape in `bg` at the 8 neighbouring offsets (the unit font is the thin one:
// the same 1 px ring as a thin value's shadow), then the unit in `fg`. The shadow is skipped when nothing is under it.
void WidgetUnit_drawShadowed(GContext *ctx, const char *label, GRect box, GColor fg, GColor bg) {
  if (WidgetShadow_needed(box, 1, false)) {
    for (size_t k = 0; k < sizeof(SHADOW_THIN) / sizeof(SHADOW_THIN[0]); k++) {
      GRect b = box;
      b.origin.x += SHADOW_THIN[k][0];
      b.origin.y += SHADOW_THIN[k][1];
      WidgetUnit_draw(ctx, label, b, bg);
    }
  }
  WidgetUnit_draw(ctx, label, box, fg);
}
