// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "group_layout_calc.h"
#include <string.h>

int gl_group_height(int type, const WlItemDims *members, int n) {
  if (n > GL_MAX_MEMBERS) { n = GL_MAX_MEMBERS; }
  int h = 0;
  for (int i = 0; i < n; i++) {
    int mh = wl_item_height(&members[i]);
    if (type == WL_GROUP_VSTACK) { h += mh + (i > 0 ? GL_VSTACK_GAP : 0); }
    else if (mh > h) { h = mh; }
  }
  return h;
}

void gl_vstack_layout(const WlItemDims *members, int n, GlVStack *out) {
  if (n > GL_MAX_MEMBERS) { n = GL_MAX_MEMBERS; }
  int y = 0;
  for (int i = 0; i < n; i++) {
    int mh = wl_item_height(&members[i]);
    if (i > 0) { y += GL_VSTACK_GAP; }
    out->top[i] = (int16_t)y;
    out->height[i] = (int16_t)mh;
    y += mh;
  }
  out->total = (int16_t)y;
}

bool gl_hstack_unit_once(const GlHMember *members, int n) {
  if (n < 2 || n > GL_MAX_MEMBERS) { return false; }
  for (int i = 0; i < n; i++) {
    if (!members[i].unit || !members[i].unit[0]) { return false; }
    if (i > 0 && strcmp(members[i].unit, members[0].unit) != 0) { return false; }
  }
  return true;
}

void gl_hstack_layout(const GlHMember *members, int n, int delim_w, GlHStack *out) {
  if (n > GL_MAX_MEMBERS) { n = GL_MAX_MEMBERS; }
  out->unit_once = gl_hstack_unit_once(members, n);
  out->icon_x = 0;
  out->once_x = 0;
  int x = 0;
  if (n > 0 && members[0].icon_w > 0) {
    out->icon_x = 0;
    x = members[0].icon_w + WL_ICON_GAP;
  }
  for (int i = 0; i < n; i++) {
    out->unit_x[i] = 0;
    out->delim_x[i] = 0;
    out->value_x[i] = (int16_t)x;
    x += members[i].value_w;
    if (!out->unit_once && members[i].unit_w > 0) {
      x += members[i].value_w > 0 ? WL_ICON_GAP : 0;
      out->unit_x[i] = (int16_t)x;
      x += members[i].unit_w;
    }
    if (i < n - 1) {
      x += GL_DELIM_PAD;
      out->delim_x[i] = (int16_t)x;
      x += delim_w + GL_DELIM_PAD;
    }
  }
  if (out->unit_once && members[0].unit_w > 0) {
    x += members[n - 1].value_w > 0 ? WL_ICON_GAP : 0;
    out->once_x = (int16_t)x;
    x += members[0].unit_w;
  }
  out->total_w = (int16_t)x;
}

void gl_hstack_ink_tops(const WlItemDims *members, int n, int slot_h, int16_t *ink_top, int16_t *baseline) {
  if (n > GL_MAX_MEMBERS) { n = GL_MAX_MEMBERS; }
  int pref = 0, tallest = -1, tall_h = -1, lo = 0, hi = slot_h;
  for (int i = 0; i < n; i++) {
    if (members[i].ink_h <= 0) { continue; }
    int t, b;
    wl_item_extent(&members[i], &t, &b);
    int above = members[i].ink_h - t, below = b - members[i].ink_h;
    if (above > lo) { lo = above; }
    if (slot_h - below < hi) { hi = slot_h - below; }
    if (b - t > tall_h) { tall_h = b - t; tallest = i; }
  }
  if (tallest >= 0) {
    WlVPlace vp;
    wl_place_v(&members[tallest], slot_h, &vp);
    pref = vp.ink_top + members[tallest].ink_h;
    if (lo <= hi) { if (pref < lo) { pref = lo; } if (pref > hi) { pref = hi; } }
  }
  for (int i = 0; i < n; i++) {
    WlVPlace vp;
    wl_place_v(&members[i], slot_h, &vp);
    ink_top[i] = members[i].ink_h > 0 ? (int16_t)(pref - members[i].ink_h) : vp.ink_top;
  }
  if (baseline) { *baseline = (int16_t)pref; }
}

int gl_first_pick(const bool *active, int n, int rotation) {
  if (n > GL_MAX_MEMBERS) { n = GL_MAX_MEMBERS; }
  bool other = false;
  for (int i = 1; i < n; i++) { if (active[i]) { other = true; } }
  if (!other) { return 0; }
  int count = 0;
  for (int i = 0; i < n; i++) { if (active[i]) { count++; } }
  int pick = (rotation < 0 ? 0 : rotation) % count;
  for (int i = 0; i < n; i++) {
    if (active[i] && pick-- == 0) { return i; }
  }
  return 0;
}

static const char *const DELIM_UTF8[GL_DELIM_COUNT] = { "/", " ", "\xE2\x80\x93", "|", "\xC2\xB7", ":", ",", "\xE2\x80\xA6" };
static const char *const DELIM_ASCII[GL_DELIM_COUNT] = { "/", " ", "-", "|", ".", ":", ",", "..." };

const char *gl_delim_text(int idx, int font) {
  if (idx < 0 || idx >= GL_DELIM_COUNT) { idx = 0; }
  const char *u = DELIM_UTF8[idx];
  if ((uint8_t)u[0] < 0x80) { return u; }
  int n;
  uint32_t cp = wl_next_cp(u, &n);
  return wl_font_has(wl_metrics(font), cp) ? u : DELIM_ASCII[idx];
}
