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
  // --- hstack: one baseline for values of different fonts, member 0's front icon and units ---
  {
    WlItemDims a = dims(0, 18), b = dims(0, 18);   // Gothic medium next to a small font
    b.value_font = 2; b.ink_h = wl_metrics(2)->digit_h;
    WlItemDims m[2] = { a, b };
    int slot = gl_group_height(WL_GROUP_HSTACK, m, 2);
    int16_t ink[2], base;
    gl_hstack_ink_tops(m, 2, slot, ink, &base);
    assert(ink[0] + m[0].ink_h == base && ink[1] + m[1].ink_h == base);      // the digit bottoms share one line
    assert(ink[1] > ink[0]);                                                  // the smaller font sits lower
    // the same fonts: nothing moves (the single-value placement)
    WlItemDims same[2] = { a, a };
    gl_hstack_ink_tops(same, 2, wl_item_height(&a), ink, &base);
    WlVPlace vp;
    wl_place_v(&a, wl_item_height(&a), &vp);
    assert(ink[0] == vp.ink_top && ink[1] == vp.ink_top);
    // member 0 with a tall icon in front, the other without: still one baseline, every extent inside the slot
    WlItemDims ic[2] = { a, b };
    ic[0].icon_w = 20; ic[0].icon_h = 30;
    slot = gl_group_height(WL_GROUP_HSTACK, ic, 2);
    gl_hstack_ink_tops(ic, 2, slot, ink, &base);
    assert(ink[0] + ic[0].ink_h == ink[1] + ic[1].ink_h);
    for (int i = 0; i < 2; i++) {
      int t, bt;
      wl_item_extent(&ic[i], &t, &bt);
      assert(ink[i] + t >= 0 && ink[i] + bt <= slot);
    }
    // a header on every member (member 0's room) and an inline unit with a descender
    WlItemDims hd[2] = { dims(9, 18), dims(9, wl_metrics(2)->digit_h) };
    hd[1].value_font = 2;
    hd[0].icon_w = 14; hd[0].icon_h = 9; hd[0].unit_inline = true; hd[0].unit_desc = true;
    slot = gl_group_height(WL_GROUP_HSTACK, hd, 2);
    gl_hstack_ink_tops(hd, 2, slot, ink, &base);
    assert(ink[0] + hd[0].ink_h == ink[1] + hd[1].ink_h);
    for (int i = 0; i < 2; i++) {
      int t, bt;
      wl_item_extent(&hd[i], &t, &bt);
      assert(ink[i] + t >= 0 && ink[i] + bt <= slot);
    }
    // a member without value ink keeps the single placement; no members is fine
    WlItemDims blank = dims(0, 0);
    blank.value_w = 0; blank.icon_w = 10; blank.icon_h = 10;
    WlItemDims mb[2] = { blank, a };
    gl_hstack_ink_tops(mb, 2, wl_item_height(&a), ink, &base);
    wl_place_v(&blank, wl_item_height(&a), &vp);
    assert(ink[0] == vp.ink_top);
    gl_hstack_ink_tops(mb, 0, 10, ink, &base);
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
  // --- a vstack's members never overlap: the rows touch, and what each draws (header, the letters' rise above the digits, the digits,
  //     descenders) stays inside its own row, for every pair of fonts, with and without a header, letters, descenders ---
  {
    for (int fa = 0; fa < WL_FONT_COUNT; fa++) {
      for (int fb = 0; fb < WL_FONT_COUNT; fb++) {
        for (int var = 0; var < 8; var++) {
          WlItemDims m[3];
          int font[3] = { fa, fb, (fa + fb) % WL_FONT_COUNT };
          int hfont[3];
          const char *htext[3];
          for (int i = 0; i < 3; i++) {
            memset(&m[i], 0, sizeof m[i]);
            m[i].value_font = font[i]; m[i].value_w = 40; m[i].ink_h = wl_metrics(font[i])->digit_h;
            m[i].value_asc = (var >> i) & 1;           // "4.3k"
            m[i].value_desc = ((var + i) & 3) == 0;    // "gy"
            hfont[i] = (i * 5 + var * 3 + fa) % WL_FONT_COUNT;                         // any header font: Roboto / Bitham / Droid letters rise above their capitals
            htext[i] = ((var + i) & 1) ? "Pulse gy" : "123";                           // with letters (rise, descenders) and without
            if (((var >> 1) + i) % 3 == 0) { m[i].head_h = wl_header_height(hfont[i], htext[i]); m[i].head_w = 30; }
          }
          GlVStack vs;
          gl_vstack_layout(m, 3, &vs);
          assert(vs.top[1] == vs.top[0] + vs.height[0] && vs.top[2] == vs.top[1] + vs.height[1]);   // consecutive rows touch
          int prev_bottom = 0;
          for (int i = 0; i < 3; i++) {
            const WidgetFontMetrics *fm = wl_metrics(font[i]);
            WlVPlace vp;
            wl_place_v(&m[i], vs.height[i], &vp);
            int top = vp.ink_top - (m[i].value_asc ? fm->asc : 0);                           // the drawn rows of the value ...
            if (m[i].head_h > 0) {                                                            // ... or of its header, above the ink: the TRUE ink rows of the header
              const WidgetFontMetrics *hm = wl_metrics(hfont[i]);                             // (the text box's top = baseline - base; letters rise above the capitals, descenders hang below base)
              int box_top = vp.head_top + wl_header_baseline(hfont[i], htext[i]) - hm->base;
              int rise_top = hm->digit_top - (wl_text_has_letter(htext[i]) ? hm->asc : 0);                 // the measured top of letters / digits
              int ink_top = box_top + (rise_top < hm->cap_top ? rise_top : hm->cap_top);
              int ink_bot = box_top + (wl_text_has_descender(htext[i]) ? hm->desc_bottom : hm->base);
              assert(ink_top >= vp.head_top && ink_bot <= vp.head_top + m[i].head_h);        // the ink stays in the header's box ...
              assert(vp.head_top + m[i].head_h + WL_HEAD_GAP <= vp.ink_top);                  // ... which ends above the value's room
              top = ink_top;
            }
            int bottom = vp.ink_top + (m[i].value_desc && fm->desc_bottom - fm->digit_top > m[i].ink_h ? fm->desc_bottom - fm->digit_top : m[i].ink_h);
            assert(top >= 0 && bottom <= vs.height[i]);                                       // inside its own row
            assert(vs.top[i] + top >= prev_bottom);                                           // so below the previous member's last drawn row
            prev_bottom = vs.top[i] + bottom;
          }
        }
      }
    }
  }
  printf("test_group_layout_calc: all passed\n");
  return 0;
}
