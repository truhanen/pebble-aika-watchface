// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// Host test of the pure group layout maths (src/c/group_layout_calc.c):
//   gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_group_layout_calc.c src/c/group_layout_calc.c src/c/widget_layout_calc.c && /tmp/t
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "group_layout_calc.h"

// A Gothic-medium value with the given header height (0 = none).
static WlItemDims dims(int head_h, int ink_h) {
  WlItemDims d;
  memset(&d, 0, sizeof d);
  d.value_font = 5; d.value_w = 40; d.ink_h = ink_h; d.head_h = head_h; d.head_w = head_h ? 30 : 0;
  return d;
}

int main(void) {
  // --- heights: the tallest member for rotate / hstack / first, the sum for a vstack ---
  {
    WlItemDims m[3] = { dims(0, 18), dims(9, 18), dims(0, 12) };
    int h0 = wl_item_height(&m[0]), h1 = wl_item_height(&m[1]), h2 = wl_item_height(&m[2]);
    assert(h1 == h0 + 9 + WL_HEAD_GAP && h2 < h0);                     // a header adds its box and the gap
    assert(gl_group_height(WL_GROUP_ROTATE, m, 3) == h1);
    assert(gl_group_height(WL_GROUP_HSTACK, m, 3) == h1);
    assert(gl_group_height(WL_GROUP_FIRST, m, 3) == h1);
    assert(gl_group_height(99, m, 3) == h1);                           // unknown = rotate
    assert(gl_group_height(WL_GROUP_VSTACK, m, 3) == h0 + h1 + h2 + 2 * GL_VSTACK_GAP);
    assert(gl_group_height(WL_GROUP_VSTACK, m, 1) == h0);
    assert(gl_group_height(WL_GROUP_VSTACK, m, 0) == 0 && gl_group_height(WL_GROUP_ROTATE, m, 0) == 0);
  }
  // --- vstack rows: per-member headers, a member without one takes no header room ---
  {
    WlItemDims m[3] = { dims(9, 18), dims(0, 18), dims(7, 14) };
    GlVStack v;
    gl_vstack_layout(m, 3, &v);
    int h0 = wl_item_height(&m[0]), h1 = wl_item_height(&m[1]), h2 = wl_item_height(&m[2]);
    assert(v.top[0] == 0 && v.height[0] == h0);
    assert(v.top[1] == h0 + GL_VSTACK_GAP && v.height[1] == h1);
    assert(v.top[2] == h0 + h1 + 2 * GL_VSTACK_GAP && v.height[2] == h2);
    assert(v.total == gl_group_height(WL_GROUP_VSTACK, m, 3));
    assert(h0 > h1);                                                   // the headerless row is the shorter
    // rows never overlap
    for (int i = 1; i < 3; i++) { assert(v.top[i] >= v.top[i - 1] + v.height[i - 1]); }
  }
  // --- hstack: x offsets, the delimiter between values, icon in front ---
  {
    GlHMember m[3] = { { 30, 0, NULL, 0 }, { 20, 0, NULL, 0 }, { 25, 0, NULL, 0 } };
    GlHStack h;
    gl_hstack_layout(m, 3, 6, &h);
    assert(!h.unit_once);
    assert(h.value_x[0] == 0 && h.delim_x[0] == 30 + GL_DELIM_PAD);
    assert(h.value_x[1] == 30 + 6 + 2 * GL_DELIM_PAD && h.delim_x[1] == h.value_x[1] + 20 + GL_DELIM_PAD);
    assert(h.value_x[2] == h.value_x[1] + 20 + 6 + 2 * GL_DELIM_PAD);
    assert(h.total_w == h.value_x[2] + 25);
    // member 0's icon in front, other members' icons ignored
    GlHMember mi[2] = { { 30, 0, NULL, 23 }, { 20, 0, NULL, 99 } };
    gl_hstack_layout(mi, 2, 6, &h);
    assert(h.icon_x == 0 && h.value_x[0] == 23 + WL_ICON_GAP);
    assert(h.total_w == 23 + WL_ICON_GAP + 30 + 6 + 2 * GL_DELIM_PAD + 20);
    // a zero-width delimiter still separates nothing but costs nothing
    gl_hstack_layout(m, 2, 0, &h);
    assert(h.total_w == 30 + 2 * GL_DELIM_PAD + 20);
  }
  // --- hstack: the same unit is drawn once at the end, different units each stay ---
  {
    GlHMember same[3] = { { 20, 12, "km", 0 }, { 24, 12, "km", 0 }, { 18, 12, "km", 0 } };
    assert(gl_hstack_unit_once(same, 3));
    GlHStack h;
    gl_hstack_layout(same, 3, 5, &h);
    assert(h.unit_once);
    assert(h.once_x == h.value_x[2] + 18 + WL_ICON_GAP && h.total_w == h.once_x + 12);
    GlHMember diff[2] = { { 20, 12, "km", 0 }, { 24, 8, "m", 0 } };
    assert(!gl_hstack_unit_once(diff, 2));
    gl_hstack_layout(diff, 2, 5, &h);
    assert(!h.unit_once && h.unit_x[0] == 20 + WL_ICON_GAP);
    assert(h.delim_x[0] == h.unit_x[0] + 12 + GL_DELIM_PAD);
    assert(h.value_x[1] == h.delim_x[0] + 5 + GL_DELIM_PAD && h.unit_x[1] == h.value_x[1] + 24 + WL_ICON_GAP);
    assert(h.total_w == h.unit_x[1] + 8);
    GlHMember some[2] = { { 20, 12, "km", 0 }, { 24, 0, NULL, 0 } };          // one without a unit: no sharing
    assert(!gl_hstack_unit_once(some, 2));
    GlHMember empty[2] = { { 20, 0, "", 0 }, { 24, 0, "", 0 } };              // empty units are not "the same unit"
    assert(!gl_hstack_unit_once(empty, 2));
    assert(!gl_hstack_unit_once(same, 1));                                     // a lone member is not a stack
    GlHMember mixed[2] = { { 20, 12, "km", 0 }, { 24, 12, "KM", 0 } };         // case matters
    assert(!gl_hstack_unit_once(mixed, 2));
  }
  // --- first: member 0 until another member's alarm is active; then the active members rotate ---
  {
    bool none[3] = { false, false, false };
    bool only0[3] = { true, false, false };
    bool one[3] = { false, true, false };
    bool two[3] = { false, true, true };
    bool all[3] = { true, true, true };
    for (int r = 0; r < 5; r++) {
      assert(gl_first_pick(none, 3, r) == 0);
      assert(gl_first_pick(only0, 3, r) == 0);                         // its own alarm alone changes nothing
      assert(gl_first_pick(one, 3, r) == 1);
    }
    assert(gl_first_pick(two, 3, 0) == 1 && gl_first_pick(two, 3, 1) == 2 && gl_first_pick(two, 3, 2) == 1);
    assert(gl_first_pick(all, 3, 0) == 0 && gl_first_pick(all, 3, 1) == 1 && gl_first_pick(all, 3, 2) == 2 && gl_first_pick(all, 3, 3) == 0);
    assert(gl_first_pick(two, 3, -4) == 1);
    assert(gl_first_pick(none, 0, 0) == 0);
    bool six[6] = { false, false, false, false, false, true };
    assert(gl_first_pick(six, 6, 7) == 5);
  }
  // --- delimiter text: ASCII presets as they are; the three non-ASCII ones fall back unless the font has them ---
  {
    const char *ascii[8] = { "/", " ", "-", "|", ".", ":", ",", "..." };
    for (int f = 0; f < WL_FONT_COUNT; f++) {
      for (int i = 0; i < 8; i++) { assert(strcmp(gl_delim_text(i, f), ascii[i]) == 0); }
      assert(strcmp(gl_delim_text(-1, f), "/") == 0 && strcmp(gl_delim_text(8, f), "/") == 0);
    }
  }
  printf("test_group_layout_calc: all passed\n");
  return 0;
}
