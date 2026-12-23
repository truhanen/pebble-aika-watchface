// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// Host tests for src/c/widget_layout_calc.c (font runs, edge columns, placement).
//   gcc -std=c11 -Wall -I src/c tests/test_widget_layout_calc.c src/c/widget_layout_calc.c
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "widget_layout_calc.h"

#define W 200
#define STRIP 4

static int has_all(const WidgetFontMetrics *m, const char *chars) {
  for (const char *p = chars; *p; p++) {
    if (!wl_font_has(m, (uint8_t)*p)) { return 0; }
  }
  return 1;
}

static void test_metrics_table(void) {
  for (int f = 0; f < WL_FONT_COUNT; f++) {
    const WidgetFontMetrics *m = wl_metrics(f);
    assert(m->digit_h > 0 && m->cap_h > 0);
    assert(m->digit_top + m->digit_h <= m->base + 1);   // digits sit on the baseline
    assert(has_all(m, "0123456789"));
    const WidgetFontMetrics *fb = wl_metrics(m->fallback);
    // the fallback really has every glyph this font lacks
    for (const char *p = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz%.,:-/+@()'*#!?=&;_<>"; *p; p++) {
      if (!wl_font_has(m, (uint8_t)*p)) { assert(wl_font_has(fb, (uint8_t)*p)); }
    }
    if (m->fallback != f) { assert(fb->fallback != 99); }
  }
  assert(wl_metrics(-1) == wl_metrics(0));
  assert(wl_metrics(99) == wl_metrics(0));
}

static void test_cp_and_coverage(void) {
  int n;
  assert(wl_next_cp("A", &n) == 'A' && n == 1);
  assert(wl_next_cp("\xc2\xb0", &n) == 0xB0 && n == 2);     // degree sign
  assert(wl_next_cp("", &n) == 0 && n == 0);
  assert(wl_next_cp("\xc2", &n) == 0xC2 && n == 1);          // stray lead byte
  const WidgetFontMetrics *leco60 = wl_metrics(15);
  assert(wl_font_has(leco60, '7'));
  assert(wl_font_has(leco60, ' '));
  assert(!wl_font_has(leco60, '%'));                          // measured: Leco 60 lacks %
  assert(!wl_font_has(leco60, 'M'));
  assert(wl_font_has(wl_metrics(5), 0xB0));                   // Gothic has the degree sign
}

static void test_runs(void) {
  WlRun r[4];
  const WidgetFontMetrics *leco60 = wl_metrics(15);
  assert(wl_split_runs(leco60, "87", r, 4) == 1 && !r[0].fallback && r[0].len == 2);
  assert(wl_split_runs(leco60, "87%", r, 4) == 2);
  assert(r[0].start == 0 && r[0].len == 2 && !r[0].fallback);
  assert(r[1].start == 2 && r[1].len == 1 && r[1].fallback);
  assert(wl_split_runs(leco60, "5% 7", r, 4) == 3);           // the space joins the % run
  assert(r[1].fallback && r[1].len == 2 && !r[2].fallback && r[2].start == 3);
  assert(wl_split_runs(leco60, "", r, 4) == 0);
  assert(wl_split_runs(leco60, "1%2%3%", r, 2) == 2);         // overflow merges into the last
  assert(r[1].start + r[1].len == 6);
  assert(wl_split_runs(wl_metrics(5), "-3\xc2\xb0", r, 4) == 1);   // all in Gothic
  // A plugin value "low/high" ("--/8", "12.5/-8.3") is plain text: every font covers or falls back
  // for '/', the runs tile the whole string, and only a UNIT label is split into a fraction.
  const char *two[] = { "12.5/-8.3", "--/8", "-3.04/10", "1/--" };
  for (int f = 0; f < WL_FONT_COUNT; f++) {
    for (int k = 0; k < 4; k++) {
      int n = wl_split_runs(wl_metrics(f), two[k], r, 4), end = 0;
      assert(n >= 1);
      for (int i = 0; i < n; i++) { assert(r[i].start == end); end += r[i].len; }
      assert(end == (int)strlen(two[k]));
    }
  }
}

static void test_vertical(void) {
  const WidgetFontMetrics *p = wl_metrics(15), *f = wl_metrics(p->fallback);
  assert(wl_box_top_for_ink(p, 20) + p->digit_top == 20);
  // a fallback run shares the primary's baseline
  int primary_top = 30;
  int run_top = wl_run_box_top(p, f, primary_top);
  assert(run_top + f->base == primary_top + p->base);
  assert(wl_center_offset(20, 10) == 5);
  assert(wl_center_offset(21, 10) == 5);
  assert(wl_center_offset(10, 21) == -6);                     // floor of -5.5
  assert(wl_center_offset(10, 10) == 0);
}

static void test_inline_unit_baseline(void) {
  const WidgetFontMetrics *u = wl_metrics(0);
  static const int fonts[] = { 0, 2, 5, 7, 11, 15 };
  for (unsigned i = 0; i < sizeof(fonts) / sizeof(fonts[0]); i++) {
    const WidgetFontMetrics *v = wl_metrics(fonts[i]);
    int ink_top = 37;
    int unit_ink_top = wl_inline_unit_ink_top(v, ink_top, u);
    int value_baseline = wl_box_top_for_ink(v, ink_top) + v->base;
    int unit_baseline = (unit_ink_top - u->digit_top) + u->base;   // unit draw-box top + base
    assert(unit_baseline == value_baseline);
    // the unit's ink stays inside the value's ink rows: it cannot poke out of the slot
    assert(unit_ink_top >= ink_top);
    assert(unit_ink_top + u->digit_h <= ink_top + v->digit_h + 1);
  }
  // same font: the unit simply coincides with the value's ink
  assert(wl_inline_unit_ink_top(u, 10, u) == 10);
  // Bitham 42: digit ink 30 high, unit's 9 rows end on the same row
  assert(wl_inline_unit_ink_top(wl_metrics(11), 0, u) + u->digit_h == 30);
}

static void test_icon_fit(void) {
  // a 25 px view whose ink spans raw 4..188 (1/8 px), 2 px stroke, to WL_ICON_H
  WlIconScale s = wl_icon_scale(184, 8, 2, WL_ICON_H);
  assert(s.num == (WL_ICON_H - 2) * 8 && s.den == 184);
  assert(wl_icon_coord(4, 4, 8, s) == 8);                              // min lands on the half stroke
  assert(wl_icon_coord(188, 4, 8, s) == 8 + (WL_ICON_H - 2) * 8);      // max lands on the far side
  assert((8 + (WL_ICON_H - 2) * 8 + 8 + 7) / 8 == WL_ICON_H);        // so the ink is WL_ICON_H high
  assert(wl_icon_width_px(184, 8, 2, s) == WL_ICON_H);                 // square extent -> square box
  WlIconScale half = wl_icon_scale(92, 8, 2, WL_ICON_H);
  assert(wl_icon_width_px(92, 8, 2, half) == WL_ICON_H);
  assert(wl_icon_scale(0, 8, 2, WL_ICON_H).num == 1);                  // degenerate: identity
  assert(wl_icon_coord(10, 10, 8, wl_icon_scale(0, 8, 2, WL_ICON_H)) == 8);
}

static void test_icon_alone_h(void) {
  // an icon alone: its own Height, 0 = the default 25 (the digit height of font 12), clamped to the native icon range 12..46
  assert(WL_ICON_DEFAULT_H == 25 && wl_icon_alone_h(0) == 25 && wl_icon_alone_h(-5) == 25);
  assert(wl_icon_alone_h(1) == 12 && wl_icon_alone_h(12) == 12 && wl_icon_alone_h(25) == 25 && wl_icon_alone_h(46) == 46 && wl_icon_alone_h(200) == 46);
  assert(wl_icon_alone_h(30) == 30);
}

static void test_native_icon_h(void) {
  // the digit ink height, 12 at least, 46 at most; every font of the table lands on its own digit height (>= 12)
  assert(wl_native_icon_h(0) == 12 && wl_native_icon_h(9) == 12 && wl_native_icon_h(11) == 12 && wl_native_icon_h(12) == 12);
  assert(wl_native_icon_h(14) == 14 && wl_native_icon_h(18) == 18 && wl_native_icon_h(30) == 30);
  assert(wl_native_icon_h(46) == 46 && wl_native_icon_h(60) == 46);
  for (int f = 0; f < 17; f++) {
    int d = wl_metrics(f)->digit_h;
    assert(wl_native_icon_h(d) == (d < 12 ? 12 : d));
  }
  // scaled design dimensions: identity at the designed height, proportional (rounded) elsewhere, never 0
  assert(wl_native_icon_w(14, WL_ICON_H) == 14 && wl_native_icon_w(12, WL_ICON_H) == 12 && wl_native_icon_w(3, WL_ICON_H) == 3);
  assert(wl_native_icon_w(14, 46) == 28 && wl_native_icon_w(14, 12) == 7 && wl_native_icon_w(3, 12) == 2);
  assert(wl_native_icon_w(1, 12) == 1 && wl_native_icon_w(0, 12) == 1);
}

static void test_columns(void) {
  int16_t h[4] = { 18, 18, 18, 18 }, ys[4];
  // space-between: first at top, last ends at bottom
  wl_column_layout(h, 4, 6, 222, ys);
  assert(ys[0] == 6 && ys[3] + 18 == 222);
  int gap0 = ys[1] - ys[0] - 18, gap2 = ys[3] - ys[2] - 18;
  assert(gap0 == gap2 && gap0 == (216 - 72) / 3);
  // uneven slack: the default edge column (icon, value, five Empty, icon+value).
  // 62 px of slack over 7 gaps: gaps of 8-9 px, none of the remainder left below.
  int16_t d[8] = { 23, 18, 18, 18, 18, 18, 18, 23 }, dys[8];
  wl_column_layout(d, 8, 6, 222, dys);
  assert(dys[0] == 6 && dys[7] + 23 == 222);
  for (int i = 0; i < 7; i++) {
    int g = dys[i + 1] - dys[i] - d[i];
    assert(g == 8 || g == 9);
  }
  // single widget is centred
  wl_column_layout(h, 1, 6, 222, ys);
  assert(ys[0] == 6 + (216 - 18) / 2);
  // no room: still space-between, the items overlap (negative gaps), none dropped
  int16_t big[3] = { 90, 90, 90 };
  wl_column_layout(big, 3, 6, 222, ys);                        // slack -54: gaps -27
  assert(ys[0] == 6 && ys[1] == 69 && ys[2] == 132 && ys[2] + 90 == 222);
  int16_t odd[4] = { 90, 91, 90, 90 };                          // slack 216 - 361 = -145 over 3 gaps (truncation)
  int16_t oys[4];
  wl_column_layout(odd, 4, 6, 222, oys);
  assert(oys[0] == 6 && oys[3] + odd[3] == 222);
  int gmin = 1000, gmax = -1000;
  for (int i = 0; i < 3; i++) {
    int g = oys[i + 1] - oys[i] - odd[i];
    assert(g < 0);
    if (g < gmin) { gmin = g; }
    if (g > gmax) { gmax = g; }
  }
  assert(gmax - gmin <= 1);
  int16_t tall[1] = { 300 };                                    // a single item taller than the column stays centred
  wl_column_layout(tall, 1, 6, 222, ys);
  assert(ys[0] == 6 + (216 - 300) / 2);
  wl_column_layout(h, 0, 6, 222, ys);                      // n == 0 is a no-op
}

static void test_horizontal(void) {
  WlHPlace p;
  int edge = STRIP + WL_EDGE_INSET;
  wl_place_h(WL_LEFT, W, STRIP, 30, 12, &p);
  assert(p.value_x == edge && p.icon_x == edge + 30 + WL_ICON_GAP);
  wl_place_h(WL_RIGHT, W, STRIP, 30, 12, &p);
  assert(p.value_x + 30 == W - edge);
  assert(p.icon_x + 12 + WL_ICON_GAP == p.value_x);          // icon towards the centre
  wl_place_h(WL_CENTER, W, STRIP, 40, 20, &p);
  int total = 40 + WL_ICON_GAP + 20;
  assert(p.value_x == (W - total) / 2 && p.icon_x == p.value_x + 40 + WL_ICON_GAP);
  wl_place_h(WL_CENTER, W, STRIP, 40, 0, &p);                 // no icon: no gap
  assert(p.value_x == (W - 40) / 2);
  wl_place_h(WL_LEFT, W, STRIP, 0, 12, &p);                   // icon only
  assert(p.icon_x == edge);
  wl_place_h(WL_RIGHT, W, STRIP, 0, 12, &p);
  assert(p.icon_x == W - edge - 12);
}

// A horizontal bar's row is only as tall as the bar (widgets.c measure: ink_h = its thickness): no extra gap above it.
// The font of a row: its own when stored, else the column's default, except a row whose font only sets a size (icon alone, bar, graph).
static void test_effective_font(void) {
  assert(wl_effective_font(5, 7, false) == 5 && wl_effective_font(5, 7, true) == 5);                         // a stored font wins
  assert(wl_effective_font(WL_FONT_UNSET, 7, false) == 7 && wl_effective_font(WL_FONT_UNSET, 5, false) == 5);   // the column default
  assert(wl_effective_font(WL_FONT_UNSET, 7, true) == WL_FONT_SIZE_DEFAULT);                                 // size only: the same in every column
  assert(wl_effective_font(WL_FONT_UNSET, 5, true) == WL_FONT_SIZE_DEFAULT && WL_FONT_SIZE_DEFAULT == 12);
  assert(wl_metrics(WL_FONT_SIZE_DEFAULT)->digit_h == 25);                                                  // 2XL Leco 36
  assert(wl_native_icon_h(wl_metrics(WL_FONT_SIZE_DEFAULT)->digit_h) == 25);                                // an icon alone is 25 px
}

static void test_horizontal_bar_height(void) {
  WlItemDims d;
  memset(&d, 0, sizeof(d));
  d.value_font = 5; d.value_w = 18; d.ink_h = 11;
  assert(wl_item_height(&d) == 11);
  WlVPlace vp;
  wl_place_v(&d, 11, &vp);
  assert(vp.ink_top == 0);
}

static void test_fraction(void) {
  char n[8], d[8];
  assert(wl_split_fraction("BTC/USD", n, d, 8) && !strcmp(n, "BTC") && !strcmp(d, "USD"));
  assert(wl_split_fraction("c/kWh", n, d, 8) && !strcmp(n, "c") && !strcmp(d, "kWh"));
  assert(!wl_split_fraction("BTC", n, d, 8) && !strcmp(n, "BTC") && !d[0]);
  assert(!wl_split_fraction("BTC/", n, d, 8) && !strcmp(n, "BTC/"));
  assert(!wl_split_fraction("/USD", n, d, 8) && !strcmp(n, "/USD"));
  assert(wl_split_fraction("ABCDEFGHIJ/KLMNOPQR", n, d, 4) && !strcmp(n, "ABC") && !strcmp(d, "KLM"));
  // the buffers widget_text.c uses (16) hold every whole part of a unit label: a data
  // slot label (7 chars), the cheap-electricity "-12.5c/kWh", nothing is cut
  { char n16[16], d16[16];
    assert(wl_split_fraction("BTC/USD", n16, d16, 16) && !strcmp(n16, "BTC") && !strcmp(d16, "USD"));
    assert(wl_split_fraction("-12.5c/kWh", n16, d16, 16) && !strcmp(n16, "-12.5c") && !strcmp(d16, "kWh"));
    assert(wl_split_fraction("ABCDE/FGHIJKL", n16, d16, 16) && !strcmp(n16, "ABCDE") && !strcmp(d16, "FGHIJKL")); }
  const WidgetFontMetrics *u = wl_metrics(0);
  WlFraction fr;
  wl_fraction_layout(u, "BTC", &fr);
  assert(fr.num_base == u->cap_h);
  assert(fr.rule_y == fr.num_base + WL_FRACTION_GAP);
  assert(fr.den_top == fr.rule_y + 1 + WL_FRACTION_GAP);
  assert(fr.h == fr.den_top + u->cap_h);
  // tall numerators keep the full stack
  const char *tall[] = { "kWh", "-12.5c", "Mm", "mmh", "i", "12" };
  for (unsigned i = 0; i < sizeof tall / sizeof *tall; i++) {
    WlFraction t;
    wl_fraction_layout(u, tall[i], &t);
    assert(t.h == fr.h && t.num_base == fr.num_base && t.rule_y == fr.rule_y && t.den_top == fr.den_top);
  }
  // x-height-only numerators lose the empty rows above them (x_top - cap_top)
  int trim = u->x_top - u->cap_top;
  assert(trim == 2);
  const char *shorts[] = { "c", "mm", "ypg", "" };
  for (unsigned i = 0; i < sizeof shorts / sizeof *shorts; i++) {
    WlFraction t;
    wl_fraction_layout(u, shorts[i], &t);
    assert(t.num_base == fr.num_base - trim && t.rule_y == fr.rule_y - trim);
    assert(t.den_top == fr.den_top - trim && t.h == fr.h - trim);
  }
  wl_fraction_layout(u, "c", &fr);
  assert(fr.h == 19 && fr.num_base == 7 && fr.rule_y == 8 && fr.den_top == 10);
}

static void test_unit_tokens(void) {
  WlUnitToken t[WL_UNIT_MAX_TOKENS];
  // no separator: one token, split at the first slash only (as before); spaces are ordinary characters
  assert(wl_unit_tokens("c/kWh", t, 4) == 1 && t[0].frac && !strcmp(t[0].top, "c") && !strcmp(t[0].bot, "kWh"));
  assert(wl_unit_tokens("kW h", t, 4) == 1 && !t[0].frac && !strcmp(t[0].top, "kW h"));
  assert(wl_unit_tokens("hi mm/12 h", t, 4) == 1 && t[0].frac && !strcmp(t[0].top, "hi mm") && !strcmp(t[0].bot, "12 h"));
  assert(wl_unit_tokens("", t, 4) == 0);
  // two fractions side by side
  assert(wl_unit_tokens("mm/h\x1ehi/12h", t, 4) == 2);
  assert(t[0].frac && !strcmp(t[0].top, "mm") && !strcmp(t[0].bot, "h"));
  assert(t[1].frac && !strcmp(t[1].top, "hi") && !strcmp(t[1].bot, "12h"));
  // a plain token beside a fraction, and two plain ones; empty tokens are skipped
  assert(wl_unit_tokens("\xc2\xb0" "C\x1e" "avg/3d", t, 4) == 2 && !t[0].frac && !strcmp(t[0].top, "\xc2\xb0" "C") && t[1].frac);
  assert(wl_unit_tokens("mm\x1e" "12h", t, 4) == 2 && !t[0].frac && !t[1].frac && !strcmp(t[1].top, "12h"));
  assert(wl_unit_tokens("\x1e" "hi/12h\x1e\x1e", t, 4) == 1 && t[0].frac);
  // a half-empty slash stays plain; more tokens than the cap are dropped
  assert(wl_unit_tokens("mm/\x1e/h", t, 4) == 2 && !t[0].frac && !t[1].frac && !strcmp(t[0].top, "mm/"));
  assert(wl_unit_tokens("a\x1e" "b\x1e" "c\x1e" "d\x1e" "e", t, 3) == 3);
  // the shared layout: the empty rows above the x-height go only when every numerator is short
  const WidgetFontMetrics *u = wl_metrics(0);
  WlFraction both, tallone, shortone, f;
  wl_unit_tokens("mm/h\x1ehi/12h", t, 4);
  wl_unit_fraction_layout(u, t, 2, &both);
  wl_fraction_layout(u, "hi", &tallone);
  assert(both.h == tallone.h && both.rule_y == tallone.rule_y && both.num_base == tallone.num_base);
  wl_unit_tokens("mm/h\x1e" "c/kWh", t, 4);
  wl_unit_fraction_layout(u, t, 2, &f);
  wl_fraction_layout(u, "mm", &shortone);
  assert(f.h == shortone.h && f.h == tallone.h - 2);
  wl_unit_tokens("kWh\x1e" "c/kWh", t, 4);                      // plain tokens do not count
  wl_unit_fraction_layout(u, t, 2, &f);
  assert(f.h == shortone.h);
}

// Heart rate in unit mode: Gothic medium value, inline "bpm" (descender on the p).
static WlItemDims bpm_dims(void) {
  WlItemDims d = { 5, 30, 18, 25, 9, true, false, true };
  return d;
}

#define INK_PARITY_SUM 1954876L   // the sum below; the TS port's, in tests/face_layout_parity.test.js, equals it
static void test_descender_extent(void) {
  assert(wl_text_has_descender("bpm") && wl_text_has_descender("Aug") && wl_text_has_descender("1,5"));
  assert(wl_text_has_descender("steps"));
  assert(!wl_text_has_descender("km") && !wl_text_has_descender("72") && !wl_text_has_descender(""));

  // the Latin-1 c-cedilla / o-slash descend; the accents of the characters a font lacks rise above its capitals (the fallback font's rows)
  assert(wl_text_has_descender("Fran\xc3\xa7ois") && wl_text_has_descender("\xc3\x98re") && !wl_text_has_descender("L\xc3\xa4\xc3\xa4k\xc3\xa4ri"));
  assert(wl_text_accent_top(0, "Thu") == WL_NO_INK && wl_text_accent_top(0, "21\xc2\xb0") == WL_NO_INK);   // ASCII and the degree sign have none
  assert(wl_text_accent_top(0, "\xc3\x84") == 2);                  // Gothic 3x-small: fallback Gothic 2x-small, same baseline, top row 2
  assert(wl_text_accent_top(6, "\xc3\x84") == 20 - 24 + 6);        // Leco medium: fallback Gothic small (base 24, accents' top row 6)
  assert(wl_text_rise(0, "Thu") == 0 && wl_text_rise(0, "\xc3\x84") == 3 && wl_text_rise(4, "4.3k") == 1);
  assert(wl_header_rise(0, "\xc3\x85land") == 0 && wl_header_rise(0, "Boxing Day") == 0 && wl_header_rise(7, "A") == 1 && wl_header_rise(11, "1") == 3);   // from the font alone; the accents are left out
  assert(wl_text_low(0, "Thu") == 0 && wl_text_low(0, "Gym") == 16 && wl_text_low(6, "q") == 23 && wl_text_low(6, "g") == 23);   // Leco's descender glyphs reach 23, not the flat g's 20
  assert(wl_text_low(7, "\xc3\xa7") == 30 - 28 + 35);              // Bitham 30: the cedilla comes from the Droid serif fallback
  {
    long sum = 0;   // the same sum in tests/face_layout_parity.test.js: the TS port gives the same rises / lows / accent tops / header sizes
    const char *texts[] = { "Thu", "9:30", "L\xc3\xa4\xc3\xa4k\xc3\xa4ri", "Gym yoga", "\xc3\x84\xc3\x96 Team", "\xc3\x87" "ay 1,5", "\xc3\x85land (1)", "21\xc2\xb0", "" };
    for (int f = 0; f < WL_FONT_COUNT; f++) {
      for (int i = 0; i < 9; i++) {
        int a = wl_text_accent_top(f, texts[i]);
        sum += (long)(f + 1) * (i + 3) * (wl_text_rise(f, texts[i]) + 2 * wl_text_low(f, texts[i]) + 3 * wl_header_rise(f, texts[i]) +
                                           5 * wl_header_height(f, texts[i]) + 7 * (a == WL_NO_INK ? 0 : a) + (wl_text_has_descender(texts[i]) ? 11 : 0));
      }
    }
    assert(sum == INK_PARITY_SUM);
  }
  // the font-metric spacing: tallest row, rise above the lower-case line, descender depth; the header's box is the same whatever its text
  {
    assert(wl_font_top(0) == 5 && wl_font_rise(0) == 2 && wl_font_depth(0) == 2);     // Gothic 3x-small: capitals 5, x-height row 7, descenders to row 16
    assert(wl_font_top(2) == 7 && wl_font_rise(2) == 3 && wl_font_depth(2) == 3);     // Gothic x-small
    assert(wl_font_top(7) == 8 && wl_font_rise(7) == 6 && wl_font_depth(7) == 5);     // Bitham 30: letters rise 1 above the capitals
    assert(wl_line_gap(0, 2, 0) == 5 && wl_line_gap(2, 0, WL_SHADOW_ROOM) == 7);      // a 3XS header over an XS value; an XS value over a 3XS header
    assert(wl_header_height(0, "Boxing Day") == 11 && wl_header_height(0, "Christmas Day") == 11 && wl_header_height(0, "") == 0);
    assert(wl_header_height(0, "\xc3\x85land") == 11);                               // accents do not widen it
    // a headed text value: the header's lowest row lies right above the font's tallest row (no WL_HEAD_GAP); a bar / icon keeps the gap
    WlItemDims m = { 2, 40, 11, 0, 0, false, false, false, 11, 30 };
    m.value_text = true;
    int t, b;
    wl_item_extent(&m, &t, &b);
    assert(t == -(11 + 0));
    m.value_font = 4;                                                                 // Roboto: letters rise 1 above the digits
    wl_item_extent(&m, &t, &b);
    assert(t == -(11 + 1));
    m.value_text = false;
    wl_item_extent(&m, &t, &b);
    assert(t == -(11 + WL_HEAD_GAP));
    // a Stacked member always reaches the font's tallest row and its descenders, whatever the text says
    WlItemDims s1 = { 4, 40, 15, 0, 0, false, false, false, 0, 0, false, false, 0, 0, true, true };
    wl_item_extent(&s1, &t, &b);
    assert(t == -1 && b == 26 - 6);
    s1.value_asc = true; s1.value_desc = true; s1.value_rise = 3; s1.value_drop = 25;
    int t2, b2;
    wl_item_extent(&s1, &t2, &b2);
    assert(t2 == t && b2 == b);
  }

  WlItemDims d = bpm_dims();
  int t, b;
  wl_item_extent(&d, &t, &b);
  const WidgetFontMetrics *u = wl_metrics(WL_UNIT_FONT);
  int unit_top = wl_inline_unit_ink_top(wl_metrics(5), 0, u);
  assert(t == 0);
  assert(b == unit_top - u->digit_top + u->desc_bottom);      // the descender of the unit
  assert(b > 18);                                              // taller than the digits alone
  assert(wl_item_height(&d) == b);

  // without the descender the old height (digit ink) stays
  d.unit_desc = false;
  assert(wl_item_height(&d) == 18);

  // a value with a descender ("Aug") reaches the font's desc_bottom
  WlItemDims v = { 7, 40, 21, 0, 0, false, true, false };
  wl_item_extent(&v, &t, &b);
  assert(t == 0 && b == wl_metrics(7)->desc_bottom - wl_metrics(7)->digit_top);

  // the last slot of a column ends at or above the bottom, ink included
  int top, bottom;
  wl_column_bounds(228, STRIP, &top, &bottom);
  assert(top >= WL_TICK_DEPTH + WL_TICK_SHADOW && 228 - bottom >= WL_TICK_DEPTH + WL_TICK_SHADOW);
  WlItemDims first = bpm_dims(), last = bpm_dims();
  int16_t h[2] = { (int16_t)wl_item_height(&first), (int16_t)wl_item_height(&last) }, ys[2];
  wl_column_layout(h, 2, top, bottom, ys);
  WlVPlace vp;
  wl_place_v(&last, h[1], &vp);
  int et, eb;
  wl_item_extent(&last, &et, &eb);
  assert(ys[1] + vp.ink_top + eb <= bottom);                    // the descender of "bpm"
  assert(ys[1] + vp.icon_top - u->digit_top + u->desc_bottom <= bottom);
  assert(ys[0] + vp.ink_top + et >= top);                        // the first slot's top
  assert(ys[0] >= top);
  // baseline sharing is kept: the unit's baseline equals the value's baseline
  assert(vp.icon_top - u->digit_top + u->base == vp.ink_top - wl_metrics(5)->digit_top + wl_metrics(5)->base);

  // a taller member in a group never leaves its slot: a short plain widget is centred, a
  // member with a descender in a slot of the same height is pushed up, not clipped
  WlItemDims plain = { 5, 30, 18, 0, 0, false, false, false };
  wl_place_v(&plain, 21, &vp);
  assert(vp.ink_top == 1);
  WlItemDims desc = { 5, 30, 18, 0, 0, false, true, false };
  wl_item_extent(&desc, &t, &b);
  wl_place_v(&desc, b, &vp);
  assert(vp.ink_top == 0 && vp.ink_top + b <= b);

  // icon centred on the ink of a non-inline widget (fraction / icon)
  WlItemDims ic = { 5, 30, 18, 23, 23, false, false, false };
  wl_place_v(&ic, wl_item_height(&ic), &vp);
  assert(wl_item_height(&ic) == 23);
  assert(vp.icon_top == 0 && vp.ink_top == 3);                  // 18 px ink centred on the 23 px icon
  // icon-only item: centred, no ink
  WlItemDims io = { 5, 0, 0, 23, 23, false, false, false };
  wl_place_v(&io, 30, &vp);
  assert(vp.icon_top == 3);
}

// Headers: the line above a value (wl_header_*, WlItemDims.head_h / head_w, a taller unit top-aligned, wl_header_x).
static void test_header(void) {
  const WidgetFontMetrics *m0 = wl_metrics(0);
  // the height: capital tops (the font's tallest row) down to the descender line, whatever the text (the line has room for the descenders); 0 = no text
  assert(wl_header_height(0, "") == 0 && wl_header_height(0, NULL) == 0);
  assert(wl_header_height(0, "Battery") == m0->desc_bottom - m0->cap_top);   // y descends
  assert(wl_header_height(0, "Heart") == m0->desc_bottom - m0->cap_top);     // no descender in the text: the same box
  assert(wl_header_height(0, "Heart") == 11 && wl_header_height(0, "Steps") == 11);
  assert(wl_header_baseline(0, "Heart") == m0->base - m0->cap_top);
  assert(wl_header_height(5, "Heart") == wl_metrics(5)->desc_bottom - wl_metrics(5)->cap_top);

  // an item with a header: the extent grows by head_h + gap above the ink; no header: untouched
  WlItemDims plain = { 5, 30, 18, 0, 0, false, false, false, 0, 0 };
  WlItemDims hd = plain;
  hd.head_h = 9; hd.head_w = 24;
  int t, b;
  wl_item_extent(&plain, &t, &b);
  assert(t == 0 && b == 18);
  wl_item_extent(&hd, &t, &b);
  assert(t == -(9 + WL_HEAD_GAP) && b == 18);
  assert(wl_item_height(&hd) == 18 + 9 + WL_HEAD_GAP);
  WlVPlace vp;
  wl_place_v(&hd, wl_item_height(&hd), &vp);
  assert(vp.head_top == 0 && vp.ink_top == 9 + WL_HEAD_GAP);            // header at the slot top, ink below it
  wl_place_v(&plain, 18, &vp);
  assert(vp.ink_top == 0 && vp.head_top == 0);                           // unchanged without a header
  // a taller slot (a rotating group's tallest member): the ink is centred below the header's room, the header stays on it
  wl_place_v(&hd, wl_item_height(&hd) + 6, &vp);
  assert(vp.ink_top == 9 + WL_HEAD_GAP + 3 && vp.head_top == 3);

  // an icon (23 px) beside the value: top-aligned with the ink top, not centred; the extent follows
  WlItemDims ic = { 5, 30, 18, 23, 23, false, false, false, 9, 24 };
  wl_item_extent(&ic, &t, &b);
  assert(t == -(9 + WL_HEAD_GAP) && b == 23);                            // icon from 0 to 23 under the header
  assert(wl_item_height(&ic) == 23 + 9 + WL_HEAD_GAP);
  wl_place_v(&ic, wl_item_height(&ic), &vp);
  assert(vp.head_top == 0 && vp.ink_top == 11 && vp.icon_top == vp.ink_top);
  // the same item without the header: the icon is centred on the ink (3 px above it)
  ic.head_h = 0; ic.head_w = 0;
  wl_place_v(&ic, wl_item_height(&ic), &vp);
  assert(vp.icon_top == 0 && vp.ink_top == 3);

  // an inline unit (bpm, 5 / Gothic 14) shorter than the value stays on the value's baseline, header or not
  WlItemDims bpm = { 5, 30, 18, 25, 9, true, false, true, 9, 24 };
  const WidgetFontMetrics *u = wl_metrics(WL_UNIT_FONT);
  wl_item_extent(&bpm, &t, &b);
  assert(t == -(9 + WL_HEAD_GAP));
  wl_place_v(&bpm, wl_item_height(&bpm), &vp);
  assert(vp.ink_top == 11 && vp.icon_top > vp.ink_top);
  assert(vp.icon_top - u->digit_top + u->base == vp.ink_top - wl_metrics(5)->digit_top + wl_metrics(5)->base);
  bpm.head_h = 0;
  wl_place_v(&bpm, wl_item_height(&bpm), &vp);
  assert(vp.icon_top - u->digit_top + u->base == vp.ink_top - wl_metrics(5)->digit_top + wl_metrics(5)->base);
  // a unit box taller than the value (a fraction, 24 px beside 18 px of ink): top-aligned under a header
  WlItemDims fr = { 5, 30, 18, 20, 24, false, false, false, 9, 24 };
  wl_place_v(&fr, wl_item_height(&fr), &vp);
  assert(vp.icon_top == vp.ink_top && vp.ink_top == 11);
  // a short non-inline box (12 px beside 18 px of ink) stays centred on the value under a header
  WlItemDims sh = { 5, 30, 18, 20, 12, false, false, false, 9, 24 };
  wl_place_v(&sh, wl_item_height(&sh), &vp);
  assert(vp.icon_top == vp.ink_top + 3);

  // a line graph's unit (unit_top): its baseline on the graph box's bottom like a unit on a number's baseline (the digit bottoms on
  // the box bottom), with or without a header
  WlItemDims gu = { 5, 30, 23, 14, 9, true, false, false, 0, 0, true };
  wl_place_v(&gu, wl_item_height(&gu), &vp);
  assert(vp.icon_top - vp.ink_top + u->digit_h == 23);
  gu.head_h = 9; gu.head_w = 24;
  wl_place_v(&gu, wl_item_height(&gu), &vp);
  assert(vp.icon_top - vp.ink_top + u->digit_h == 23 && vp.ink_top == 11);
  gu.unit_inline = false; gu.icon_h = 24;                                  // a fraction unit taller than the box: it hangs from the box top under a header
  wl_place_v(&gu, wl_item_height(&gu), &vp);
  assert(vp.icon_top == vp.ink_top);
  gu.icon_h = 14;                                                          // a shorter fraction: its bottom on the box bottom
  wl_place_v(&gu, wl_item_height(&gu), &vp);
  assert(vp.icon_top - vp.ink_top + 14 == 23);
  gu.unit_top = false; gu.icon_h = 9; gu.head_h = 0; gu.head_w = 0;       // without the flag a short unit is centred on the box
  wl_place_v(&gu, wl_item_height(&gu), &vp);
  assert(vp.icon_top == vp.ink_top + wl_center_offset(23, 9));
  gu.unit_inline = true; gu.unit_top = true;
  wl_item_extent(&gu, &t, &b);
  assert(t == 0 && b >= 23);                                               // the unit's own descender room still counts

  // unit_lift (time ticks under the plot): the baseline stays on the PLOT's bottom, the box's bottom less the lift
  {
    WlItemDims gl = { 5, 36, 26, 14, 9, true, false, false, 0, 0, true };
    gl.unit_lift = 3;
    wl_place_v(&gl, wl_item_height(&gl), &vp);
    assert(vp.icon_top - vp.ink_top + u->digit_h == 23);
    wl_item_extent(&gl, &t, &b);
    assert(t == 0 && b == 26);
    gl.unit_inline = false; gl.icon_h = 14;
    wl_place_v(&gl, wl_item_height(&gl), &vp);
    assert(vp.icon_top - vp.ink_top + 14 == 23);
  }

  // an icon-only item with a header: the icon sits head_h + gap below the header
  WlItemDims io = { 5, 0, 0, 23, 23, false, false, false, 9, 24 };
  wl_item_extent(&io, &t, &b);
  assert(t == -11 && b == 23);
  wl_place_v(&io, wl_item_height(&io), &vp);
  assert(vp.head_top == 0 && vp.icon_top == 11 && vp.ink_top == 11);

  // the header's x: left = the value's x, right = the value's right edge, centre = over the value + icon group
  const int SW = 228, ST = 7;
  WlHPlace hp;
  wl_place_h(WL_LEFT, SW, ST, 30, 12, &hp);
  assert(wl_header_x(WL_LEFT, SW, ST, 24, 30, 12, &hp) == hp.value_x);
  wl_place_h(WL_RIGHT, SW, ST, 30, 12, &hp);
  assert(wl_header_x(WL_RIGHT, SW, ST, 24, 30, 12, &hp) == hp.value_x + 30 - 24);
  assert(wl_header_x(WL_RIGHT, SW, ST, 24, 30, 12, &hp) + 24 == SW - ST - WL_EDGE_INSET);
  wl_place_h(WL_CENTER, SW, ST, 40, 20, &hp);                              // the group is 40 + 3 + 20 = 63 wide
  assert(wl_header_x(WL_CENTER, SW, ST, 33, 40, 20, &hp) == hp.value_x + 15);
  assert(wl_header_x(WL_CENTER, SW, ST, 63, 40, 20, &hp) == hp.value_x);
  wl_place_h(WL_CENTER, SW, ST, 40, 0, &hp);                               // no icon: over the value alone
  assert(wl_header_x(WL_CENTER, SW, ST, 30, 40, 0, &hp) == hp.value_x + 5);
  // a header wider than the group is centred symmetrically (floor on the left)
  wl_place_h(WL_CENTER, SW, ST, 40, 0, &hp);
  assert(wl_header_x(WL_CENTER, SW, ST, 47, 40, 0, &hp) == hp.value_x - 4);
  // clamped inside the face without the strip: a long header on the right edge cannot cross the left clamp,
  // and one at the left edge cannot cross the right clamp
  wl_place_h(WL_RIGHT, SW, ST, 10, 0, &hp);
  assert(wl_header_x(WL_RIGHT, SW, ST, 40, 10, 0, &hp) == hp.value_x + 10 - 40);   // fits: not moved
  wl_place_h(WL_LEFT, SW, ST, 10, 0, &hp);
  assert(wl_header_x(WL_LEFT, SW, ST, 300, 10, 0, &hp) == ST + WL_EDGE_INSET);     // too wide: the left end wins
  wl_place_h(WL_CENTER, 100, ST, 30, 0, &hp);
  assert(wl_header_x(WL_CENTER, 100, ST, 90, 30, 0, &hp) == ST + WL_EDGE_INSET);  // 90 > 100 - 2*9: left end
  wl_place_h(WL_LEFT, 100, ST, 60, 0, &hp);                                       // the face is 9..91: an 82 px header just fits
  assert(wl_header_x(WL_LEFT, 100, ST, 82, 60, 0, &hp) == 100 - ST - WL_EDGE_INSET - 82);
  wl_place_h(WL_CENTER, 100, ST, 20, 0, &hp);                                     // off-centre in the face: pushed back from the right
  assert(wl_header_x(WL_CENTER, 100, ST, 30, 20, 0, &hp) == hp.value_x - 5);
  hp.value_x = 80;                                                                // a hand-made placement near the right clamp
  assert(wl_header_x(WL_LEFT, 100, ST, 30, 20, 0, &hp) == 100 - ST - WL_EDGE_INSET - 30);
}

static void test_highlight_rect(void) {
  WlRect v = { 50, 100, 40, 20 }, hd = { 55, 85, 30, 12 }, none = { 0, 0, 0, 0 };
  WlRect r = wl_highlight_rect(v, false, none, 200, 228, 5, 3);
  assert(r.x == 47 && r.y == 97 && r.w == 46 && r.h == 26);                 // value + pad
  r = wl_highlight_rect(v, true, hd, 200, 228, 5, 3);
  assert(r.x == 47 && r.y == 82 && r.w == 46 && r.h == 41);                 // header above: union in y
  WlRect wide = { 20, 85, 100, 12 };
  r = wl_highlight_rect(v, true, wide, 200, 228, 5, 3);
  assert(r.x == 17 && r.w == 106);                                          // a wider header widens it
  WlRect e = { 0, 0, 300, 400 };
  r = wl_highlight_rect(e, true, hd, 200, 228, 5, 3);
  assert(r.x == 5 && r.y == 5 && r.w == 190 && r.h == 218);                 // clamped inside the strip
}

int main(void) {
  test_header();
  test_descender_extent();
  test_metrics_table();
  test_cp_and_coverage();
  test_runs();
  test_vertical();
  test_icon_fit();
  test_icon_alone_h();
  test_native_icon_h();
  test_columns();
  test_horizontal();
  test_horizontal_bar_height();
  test_effective_font();
  test_fraction();
  test_unit_tokens();
  test_inline_unit_baseline();
  test_highlight_rect();
  puts("widget_layout_calc tests passed");
  return 0;
}
