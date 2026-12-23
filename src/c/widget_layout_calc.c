// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "widget_layout_calc.h"

const WidgetFontMetrics *wl_metrics(int font) {
  if (font < 0 || font >= WL_FONT_COUNT) { font = 0; }
  return &WIDGET_FONT_METRICS[font];
}

uint32_t wl_next_cp(const char *s, int *len) {
  const uint8_t *p = (const uint8_t *)s;
  if (p[0] == 0) { *len = 0; return 0; }
  if (p[0] < 0x80) { *len = 1; return p[0]; }
  if ((p[0] & 0xE0) == 0xC0 && (p[1] & 0xC0) == 0x80) {
    *len = 2;
    return ((uint32_t)(p[0] & 0x1F) << 6) | (p[1] & 0x3F);
  }
  if ((p[0] & 0xF0) == 0xE0 && (p[1] & 0xC0) == 0x80 && (p[2] & 0xC0) == 0x80) {
    *len = 3;
    return ((uint32_t)(p[0] & 0x0F) << 12) | ((uint32_t)(p[1] & 0x3F) << 6) | (p[2] & 0x3F);
  }
  *len = 1;
  return p[0];   // stray byte: treated as its own code point
}

bool wl_font_has(const WidgetFontMetrics *m, uint32_t cp) {
  if (cp <= 0x20) { return true; }
  const char *c = m->chars;
  int n;
  uint32_t have;
  while ((have = wl_next_cp(c, &n)) != 0) {
    if (have == cp) { return true; }
    c += n;
  }
  return false;
}

int wl_split_runs(const WidgetFontMetrics *m, const char *text, WlRun *runs, int max_runs) {
  int count = 0, pos = 0;
  while (text[pos]) {
    int n;
    uint32_t cp = wl_next_cp(text + pos, &n);
    bool fallback = !wl_font_has(m, cp);
    if (cp == ' ' && count > 0) { fallback = runs[count - 1].fallback; }
    if (count > 0 && runs[count - 1].fallback == fallback) {
      runs[count - 1].len += n;
    } else if (count < max_runs) {
      runs[count].start = (int16_t)pos;
      runs[count].len = (int16_t)n;
      runs[count].fallback = fallback;
      count++;
    } else if (count > 0) {
      runs[count - 1].len += n;
    }
    pos += n;
  }
  return count;
}

int wl_box_top_for_ink(const WidgetFontMetrics *m, int ink_top) {
  return ink_top - m->digit_top;
}

int wl_run_box_top(const WidgetFontMetrics *primary, const WidgetFontMetrics *run_font,
                   int primary_box_top) {
  return primary_box_top + primary->base - run_font->base;
}

int wl_inline_unit_ink_top(const WidgetFontMetrics *value, int value_ink_top,
                           const WidgetFontMetrics *unit) {
  int value_box_top = wl_box_top_for_ink(value, value_ink_top);
  int unit_box_top = value_box_top + value->base - unit->base;
  return unit_box_top + unit->digit_top;
}

void wl_column_bounds(int screen_h, int strip_w, int *top, int *bottom) {
  int t = strip_w + WL_EDGE_INSET;
  if (t < WL_TICK_DEPTH + WL_TICK_SHADOW) { t = WL_TICK_DEPTH + WL_TICK_SHADOW; }
  *top = t;
  *bottom = screen_h - t;
}

bool wl_text_has_descender(const char *text) {
  int n = 0;
  for (const char *p = text; *p; p += n) {
    uint32_t cp = wl_next_cp(p, &n);
    switch (cp) {
      case 'g': case 'j': case 'p': case 'q': case 'y': case ',': case ';': case '(': case ')':
      case 0xC7: case 0xE7: case 0xD8: case 0xF8:   // C-cedilla, c-cedilla, O-slash, o-slash
        return true;
      default: break;
    }
  }
  return false;
}

int wl_text_low(int font, const char *text) {
  const WidgetFontMetrics *m = wl_metrics(font), *f = wl_metrics(m->fallback);
  int low = 0, n = 0;
  for (const char *p = text; *p; p += n) {
    uint32_t cp = wl_next_cp(p, &n);
    int b = 0;
    switch (cp) {
      case 'g': case 'j': case 'p': case 'q': case 'y': case ',': case ';': case '(': case ')': b = m->desc_bottom; break;
      case 0xC7: case 0xE7: case 0xD8: case 0xF8: b = wl_font_has(m, cp) ? m->desc_bottom : m->base - f->base + f->desc_bottom; break;
      default: break;
    }
    if (b > low) { low = b; }
  }
  return low;
}

int wl_text_accent_top(int font, const char *text) {
  const WidgetFontMetrics *m = wl_metrics(font), *f = wl_metrics(m->fallback);
  int best = WL_NO_INK, n = 0;
  for (const char *p = text; *p; p += n) {
    uint32_t cp = wl_next_cp(p, &n);
    if (cp < 0x80 || wl_font_has(m, cp)) { continue; }
    int t = m->base - f->base + f->acc_top;
    if (t < best) { best = t; }
  }
  return best;
}

int wl_text_rise(int font, const char *text) {
  const WidgetFontMetrics *m = wl_metrics(font);
  int r = wl_text_has_letter(text) ? m->asc : 0;
  int a = wl_text_accent_top(font, text);
  if (a != WL_NO_INK && m->digit_top - a > r) { r = m->digit_top - a; }
  return r;
}

bool wl_text_has_letter(const char *text) {
  for (const char *p = text; *p; p++) {
    if ((*p >= 'A' && *p <= 'Z') || (*p >= 'a' && *p <= 'z')) { return true; }
  }
  return false;
}

// True if no glyph of text rises above the x-height (a c e m n o r s u v w x z, the
// g p q y descenders, space, low punctuation). Anything else counts as tall.
static bool text_is_short(const char *text) {
  for (const char *p = text; *p; p++) {
    switch (*p) {
      case 'a': case 'c': case 'e': case 'm': case 'n': case 'o': case 'r': case 's':
      case 'u': case 'v': case 'w': case 'x': case 'z': case 'g': case 'p': case 'q':
      case 'y': case ' ': case '.': case ',': case '-': case '_': case '=': case '+':
      case ':': case ';': case '~':
        break;
      default: return false;
    }
  }
  return true;
}

int wl_font_top(int font) {
  const WidgetFontMetrics *m = wl_metrics(font);
  int t = m->digit_top - m->asc;   // the letters (ascenders, capitals) and digits: asc is measured from the digit top
  return m->cap_top < t ? m->cap_top : t;
}

int wl_font_rise(int font) {
  int r = wl_metrics(font)->x_top - wl_font_top(font);
  return r > 0 ? r : 0;
}

int wl_font_depth(int font) {
  const WidgetFontMetrics *m = wl_metrics(font);
  int d = m->desc_bottom - m->base;
  return d > 0 ? d : 0;
}

int wl_line_gap(int upper_font, int lower_font, int shadow) {
  return wl_font_depth(upper_font) + wl_font_rise(lower_font) + shadow;
}

// Rows the header's tallest letters / digits rise above the capital tops (Roboto, Bitham 30 / 42, Droid serif: the lower-case
// ascenders are taller than the capitals). From the font alone: the text only decides whether there is a header (NULL = none).
int wl_header_rise(int font, const char *text) {
  if (!text || !text[0]) { return 0; }
  int r = wl_metrics(font)->cap_top - wl_font_top(font);
  return r > 0 ? r : 0;
}

// The box runs from the tallest row of the font down to the lowest descender row, whatever the text (accents are not counted).
int wl_header_height(int font, const char *text) {
  if (!text || !text[0]) { return 0; }
  return wl_metrics(font)->base - wl_font_top(font) + wl_font_depth(font);
}

int wl_header_baseline(int font, const char *text) {
  const WidgetFontMetrics *m = wl_metrics(font);
  return m->base - m->cap_top + wl_header_rise(font, text);
}

// True when the item's value is text in its font: a header then ends where the font's tallest letters start.
static bool text_value(const WlItemDims *d) {
  return d->value_text && d->value_w > 0 && d->ink_h > 0;
}

// The room a header takes above the ink / icon: its box plus the rows the value's tallest letters rise above the digit ink top, so
// the header's lowest descender row lies right above the tallest row of the value's font: baseline to lower-case line
// is the header's descender depth plus the value's rise (wl_line_gap with no shadow). Any other value (a bar, a graph, an icon)
// keeps WL_HEAD_GAP. The text never changes it; accents may reach into it.
static int head_room(const WlItemDims *d) {
  if (d->head_h <= 0) { return 0; }
  int gap = text_value(d) ? wl_metrics(d->value_font)->digit_top - wl_font_top(d->value_font) : WL_HEAD_GAP;
  return d->head_h + gap;
}

// The icon / unit's top relative to the ink top (ink_h > 0): an inline unit on the value's baseline, anything
// else centred on the ink. Under a header a box that would rise above the ink (a fraction unit, an icon taller
// than the value) is top-aligned with the ink instead (a line graph's unit: see below), so it never reaches into the header's room.
static int icon_top_on_ink(const WlItemDims *d) {
  if (d->unit_top && d->value_w > 0) {   // beside a line graph: the unit sits like one beside a number, on the graph box's bottom (the baseline)
    const int base = d->ink_h - d->unit_lift;   // the plot's bottom
    int top = d->unit_inline ? base - wl_metrics(WL_UNIT_FONT)->digit_h : base - d->icon_h;   // a stacked (fraction) unit: its bottom
    if (d->head_h > 0 && top < 0) { top = 0; }
    return top;
  }
  int top = (d->unit_inline && d->value_w > 0)
              ? wl_inline_unit_ink_top(wl_metrics(d->value_font), 0, wl_metrics(WL_UNIT_FONT))
              : wl_center_offset(d->ink_h, d->icon_h);
  if (d->head_h > 0 && top < 0) { top = 0; }
  return top;
}

// One past the lowest row of the icon / unit box, given its top: an inline unit with a
// descender hangs below its digit rows.
static int icon_bottom(const WlItemDims *d, int icon_top) {
  int b = icon_top + d->icon_h;
  if (d->unit_inline && d->unit_desc) {
    const WidgetFontMetrics *u = wl_metrics(WL_UNIT_FONT);
    int db = icon_top - u->digit_top + u->desc_bottom;
    if (db > b) { b = db; }
  }
  return b;
}

void wl_item_extent(const WlItemDims *d, int *top, int *bottom) {
  int t = 0, b = 0;
  if (d->ink_h > 0) {
    b = d->ink_h;
    bool metric = d->stack && text_value(d);   // a Stacked member: the font's metrics, not the text
    if (d->value_w > 0 && (metric || d->value_desc || d->value_drop > 0)) {
      const WidgetFontMetrics *m = wl_metrics(d->value_font);
      int db = (d->value_drop > 0 && !metric) ? d->value_drop : m->desc_bottom - m->digit_top;
      if (db > b) { b = db; }
    }
    if (d->icon_w > 0 && d->icon_h > 0) {
      int it = icon_top_on_ink(d), ib = icon_bottom(d, it);
      if (it < t) { t = it; }
      if (ib > b) { b = ib; }
    }
  } else if (d->icon_h > 0) {
    b = icon_bottom(d, 0);
  }
  if (d->stack && text_value(d)) {
    int asc = wl_metrics(d->value_font)->digit_top - wl_font_top(d->value_font);   // the font's tallest row, whatever the text
    if (-asc < t) { t = -asc; }
  } else if (d->ink_h > 0 && d->value_w > 0 && (d->value_asc || d->value_rise > 0)) {
    int asc = d->value_asc ? wl_metrics(d->value_font)->asc : 0;
    if (d->value_rise > asc) { asc = d->value_rise; }
    if (-asc < t) { t = -asc; }
  }
  if (d->head_h > 0 && -head_room(d) < t) { t = -head_room(d); }
  *top = t;
  *bottom = b;
}

int wl_item_height(const WlItemDims *d) {
  int t, b;
  wl_item_extent(d, &t, &b);
  return b - t;
}

void wl_place_v(const WlItemDims *d, int slot_h, WlVPlace *out) {
  int t, b;
  wl_item_extent(d, &t, &b);
  int room = head_room(d);
  int origin = room + (d->ink_h > 0 ? wl_center_offset(slot_h - room, d->ink_h)
                                    : wl_center_offset(slot_h - room, d->icon_h));
  if (origin + b > slot_h) { origin = slot_h - b; }   // nothing below the slot...
  if (origin + t < 0) { origin = -t; }                // ...or above it
  if (d->ink_h > 0) {
    out->ink_top = (int16_t)origin;
    out->icon_top = (int16_t)(origin + icon_top_on_ink(d));
  } else {
    out->ink_top = (int16_t)origin;
    out->icon_top = (int16_t)origin;
  }
  out->head_top = (int16_t)(origin - room);
}

void wl_column_layout(const int16_t *heights, int n, int top, int bottom, int16_t *ys) {
  if (n <= 0) { return; }
  int inner = bottom - top, total = 0;
  for (int i = 0; i < n; i++) { total += heights[i]; }
  if (n == 1) {
    ys[0] = (int16_t)(top + (inner - heights[0]) / 2);
    return;
  }
  // Spread the slack so the gaps differ by at most 1 px and the last item ends
  // exactly at bottom (a single floored gap left the remainder below it). With
  // negative slack (the items are taller than the column) the gaps are negative:
  // the items overlap, none is dropped. C division truncates toward zero.
  int slack = inner - total, y = top;
  for (int i = 0; i < n; i++) {
    ys[i] = (int16_t)y;
    y += heights[i] + slack * (i + 1) / (n - 1) - slack * i / (n - 1);
  }
}

void wl_place_h(WlPosition pos, int screen_w, int strip_w, int value_w, int icon_w,
                WlHPlace *out) {
  int gap = (value_w > 0 && icon_w > 0) ? WL_ICON_GAP : 0;
  int edge = strip_w + WL_EDGE_INSET;
  switch (pos) {
    case WL_LEFT:
      out->value_x = (int16_t)edge;
      out->icon_x = (int16_t)(edge + value_w + gap);
      break;
    case WL_RIGHT:
      out->value_x = (int16_t)(screen_w - edge - value_w);
      out->icon_x = (int16_t)(out->value_x - gap - icon_w);
      break;
    default: {   // WL_CENTER
      int x0 = (screen_w - (value_w + gap + icon_w)) / 2;
      out->value_x = (int16_t)x0;
      out->icon_x = (int16_t)(x0 + value_w + gap);
      break;
    }
  }
}

int wl_header_x(WlPosition pos, int screen_w, int strip_w, int head_w, int value_w, int icon_w,
                const WlHPlace *hp) {
  int x;
  switch (pos) {
    case WL_LEFT: x = hp->value_x; break;
    case WL_RIGHT: x = hp->value_x + value_w - head_w; break;
    default: {   // WL_CENTER: the value + icon group, the value first
      int right = icon_w > 0 ? hp->icon_x + icon_w : hp->value_x + value_w;
      x = hp->value_x + wl_center_offset(right - hp->value_x, head_w);
      break;
    }
  }
  int lo = strip_w + WL_EDGE_INSET, hi = screen_w - strip_w - WL_EDGE_INSET;
  if (x + head_w > hi) { x = hi - head_w; }
  if (x < lo) { x = lo; }
  return x;
}

int wl_center_offset(int outer_h, int inner_h) {
  int d = outer_h - inner_h;
  return d >= 0 ? d / 2 : -((-d + 1) / 2);   // floor, also when inner is the larger
}

bool wl_split_fraction(const char *label, char *num, char *den, int cap) {
  const char *slash = label;
  while (*slash && *slash != '/') { slash++; }
  int n = 0;
  for (const char *p = label; p < slash && n < cap - 1; p++) { num[n++] = *p; }
  num[n] = '\0';
  den[0] = '\0';
  if (!*slash) { return false; }
  n = 0;
  for (const char *p = slash + 1; *p && n < cap - 1; p++) { den[n++] = *p; }
  den[n] = '\0';
  if (den[0] != '\0' && num[0] != '\0') { return true; }
  n = 0;
  for (const char *p = label; *p && n < cap - 1; p++) { num[n++] = *p; }
  num[n] = '\0';
  den[0] = '\0';
  return false;
}

void wl_fraction_layout(const WidgetFontMetrics *m, const char *num, WlFraction *out) {
  int cap = m->cap_h > 0 ? m->cap_h : m->digit_h;
  int trim = text_is_short(num) ? m->x_top - m->cap_top : 0;
  if (trim < 0) { trim = 0; }
  out->num_base = (int16_t)(cap - trim);
  out->rule_y = (int16_t)(cap - trim + WL_FRACTION_GAP);
  out->den_top = (int16_t)(out->rule_y + 1 + WL_FRACTION_GAP);
  out->h = (int16_t)(out->den_top + cap);
}

int wl_unit_tokens(const char *label, WlUnitToken *toks, int max) {
  int n = 0;
  const char *p = label;
  while (*p && n < max) {
    char seg[WL_UNIT_TOKEN_LEN * 2];
    int k = 0;
    while (*p && *p != WL_UNIT_SEP) {
      if (k < (int)sizeof(seg) - 1) { seg[k++] = *p; }
      p++;
    }
    seg[k] = '\0';
    if (*p == WL_UNIT_SEP) { p++; }
    if (k == 0) { continue; }
    toks[n].frac = wl_split_fraction(seg, toks[n].top, toks[n].bot, WL_UNIT_TOKEN_LEN);
    n++;
  }
  return n;
}

void wl_unit_fraction_layout(const WidgetFontMetrics *m, const WlUnitToken *toks, int n, WlFraction *out) {
  char nums[WL_UNIT_MAX_TOKENS * WL_UNIT_TOKEN_LEN];
  int k = 0;
  for (int i = 0; i < n; i++) {
    if (!toks[i].frac) { continue; }
    for (const char *c = toks[i].top; *c && k < (int)sizeof(nums) - 1; c++) { nums[k++] = *c; }
  }
  nums[k] = '\0';
  wl_fraction_layout(m, nums, out);
}

WlIconScale wl_icon_scale(int raw_extent, int raw_per_px, int stroke, int target_px) {
  WlIconScale s = { 1, 1 };
  if (raw_extent <= 0 || target_px <= stroke) { return s; }
  s.num = (int32_t)(target_px - stroke) * raw_per_px;
  s.den = raw_extent;
  return s;
}

int wl_icon_coord(int v, int v_min, int origin, WlIconScale s) {
  int64_t d = (int64_t)(v - v_min) * s.num;
  return origin + (int)((d + (d >= 0 ? s.den / 2 : -s.den / 2)) / s.den);
}

int wl_icon_width_px(int raw_w, int raw_per_px, int stroke, WlIconScale s) {
  int64_t raw = (int64_t)raw_w * s.num / s.den;
  return (int)((raw + raw_per_px - 1) / raw_per_px) + stroke;
}

int wl_effective_font(int stored, int column_default, bool size_only) {
  if (stored != WL_FONT_UNSET) { return stored; }
  return size_only ? WL_FONT_SIZE_DEFAULT : column_default;
}

int wl_native_icon_h(int digit_h) {
  return digit_h < WL_NATIVE_ICON_MIN_H ? WL_NATIVE_ICON_MIN_H
       : (digit_h > WL_NATIVE_ICON_MAX_H ? WL_NATIVE_ICON_MAX_H : digit_h);
}

int wl_icon_alone_h(int stored) {
  return stored <= 0 ? WL_ICON_DEFAULT_H : wl_native_icon_h(stored);
}

int wl_native_icon_w(int base, int h) {
  int v = (base * h + WL_ICON_H / 2) / WL_ICON_H;
  return v < 1 ? 1 : v;
}

WlRect wl_highlight_rect(WlRect part, bool has_head, WlRect head, int screen_w, int screen_h, int strip_w, int pad) {
  int x0 = part.x, y0 = part.y, x1 = part.x + part.w, y1 = part.y + part.h;
  if (has_head) {
    if (head.x < x0) { x0 = head.x; }
    if (head.y < y0) { y0 = head.y; }
    if (head.x + head.w > x1) { x1 = head.x + head.w; }
    if (head.y + head.h > y1) { y1 = head.y + head.h; }
  }
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  if (x0 < strip_w) { x0 = strip_w; }
  if (y0 < strip_w) { y0 = strip_w; }
  if (x1 > screen_w - strip_w) { x1 = screen_w - strip_w; }
  if (y1 > screen_h - strip_w) { y1 = screen_h - strip_w; }
  WlRect r = { x0, y0, x1 > x0 ? x1 - x0 : 0, y1 > y0 ? y1 - y0 : 0 };
  return r;
}
