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
  // --- a vstack's spacing comes from the FONT metrics alone (docs/widget_contract.md, "Stacked spacing"): for every font pair, with and
  //     without headers, the TRUE ink rows of the texts below (descenders, capitals, lower-case ascenders, digits; accents are left out of
  //     the gaps) found from the measured metrics alone never overlap between members, the value's 2 px shadow ring never reaches a
  //     neighbouring member (it may cut into its OWN header's descender rows), the distance from a line's baseline to the next line's
  //     lower-case line is wl_line_gap (the shadow's 2 px only between members), and changing a text moves nothing ---
  {
    const char *vals[] = { "Thu", "9:30", "Gym yoga", "Fri 9:30", "Pay (q)", "1,5 kg", "12" };
    const char *heads[] = { "Christmas Day", "Boxing Day", "Pug quay", "123", "Team meeting", "Aj" };
    int nv = (int)(sizeof vals / sizeof vals[0]), nh = (int)(sizeof heads / sizeof heads[0]);
    for (int fa = 0; fa < WL_FONT_COUNT; fa++) {
      for (int hf = 0; hf < WL_FONT_COUNT; hf++) {
        int hfs[3] = { hf, (hf + 5) % WL_FONT_COUNT, (hf + 11) % WL_FONT_COUNT };
        int vf[3] = { fa, (fa + 3) % WL_FONT_COUNT, (fa + 7) % WL_FONT_COUNT };
        for (int hmask = 0; hmask < 8; hmask++) {
          GlVStack ref;
          WlVPlace refvp[3];
          for (int var = 0; var < nv * nh; var++) {
            WlItemDims m[3];
            const char *vt[3], *ht[3];
            for (int i = 0; i < 3; i++) {
              vt[i] = vals[(var + i * 3) % nv];
              ht[i] = heads[(var / nv + i) % nh];
              memset(&m[i], 0, sizeof m[i]);
              m[i].value_font = vf[i]; m[i].value_w = 40; m[i].ink_h = wl_metrics(vf[i])->digit_h;
              m[i].value_text = true; m[i].stack = true;
              m[i].value_asc = wl_text_has_letter(vt[i]);            // what the text would have said: ignored by a Stacked member
              m[i].value_desc = wl_text_has_descender(vt[i]);
              m[i].value_rise = wl_text_rise(vf[i], vt[i]);
              { int low = wl_text_low(vf[i], vt[i]); m[i].value_drop = low > 0 ? low - wl_metrics(vf[i])->digit_top : 0; }
              if ((hmask >> i) & 1) { m[i].head_h = wl_header_height(hfs[i], ht[i]); m[i].head_w = 30; }
            }
            GlVStack vs;
            gl_vstack_layout(m, 3, &vs);
            WlVPlace vps[3];
            for (int i = 0; i < 3; i++) { wl_place_v(&m[i], vs.height[i], &vps[i]); }
            if (var == 0) {
              ref = vs;
              for (int i = 0; i < 3; i++) { refvp[i] = vps[i]; }
            } else {   // another text: nothing moves
              for (int i = 0; i < 3; i++) {
                assert(vs.top[i] == ref.top[i] && vs.height[i] == ref.height[i]);
                assert(vps[i].ink_top == refvp[i].ink_top && vps[i].head_top == refvp[i].head_top);
              }
              assert(vs.total == ref.total);
            }
            int prev_bottom = -1000;
            int prev_base = 0, prev_font = 0;
            for (int i = 0; i < 3; i++) {
              const WidgetFontMetrics *P = wl_metrics(vf[i]);
              WlVPlace vp = vps[i];
              // the value's true ink rows (relative to the row top): digits from digit_top, letters up to asc above, descenders to desc_bottom
              int top = vp.ink_top, bottom = vp.ink_top + P->digit_h;
              for (const char *c = vt[i]; *c; c++) {
                unsigned char u = (unsigned char)*c;
                if ((u >= 'A' && u <= 'Z') || (u >= 'a' && u <= 'z')) { if (vp.ink_top - P->asc < top) { top = vp.ink_top - P->asc; } }
                if (strchr("gjpqy,;()", u) && vp.ink_top - P->digit_top + P->desc_bottom > bottom) { bottom = vp.ink_top - P->digit_top + P->desc_bottom; }
              }
              int val_top = top, val_baseline = vp.ink_top - P->digit_top + P->base;
              int row_top = top, lower_font = vf[i], lower_x = vp.ink_top - P->digit_top + P->x_top;
              if (m[i].head_h > 0) {   // the header's true ink rows: the box top = baseline - base; capitals / digits / letters, descenders
                const WidgetFontMetrics *H = wl_metrics(hfs[i]);
                int box_top = vp.head_top + wl_header_baseline(hfs[i], ht[i]) - H->base;
                int ht_top = box_top + H->cap_top, ht_bot = box_top + H->base;
                for (const char *c = ht[i]; *c; c++) {
                  unsigned char u = (unsigned char)*c;
                  if ((u >= 'A' && u <= 'Z') || (u >= 'a' && u <= 'z') || (u >= '0' && u <= '9')) {
                    int t = box_top + H->digit_top - ((u > '9') ? H->asc : 0);
                    if (t < ht_top) { ht_top = t; }
                  }
                  if (strchr("gjpqy,;()", u) && box_top + H->desc_bottom > ht_bot) { ht_bot = box_top + H->desc_bottom; }
                }
                assert(ht_top >= vp.head_top && ht_bot <= vp.head_top + m[i].head_h);        // the header ink stays in its box ...
                assert(ht_bot <= val_top);                                                    // ... above the value's ink, never overlapping it
                // header baseline -> its own value's lower-case line: the header's descender depth + the value's rise, no shadow room
                int hbase = box_top + H->base;
                assert(vp.ink_top - P->digit_top + P->x_top - hbase == wl_line_gap(hfs[i], vf[i], 0));
                assert(val_top - 2 >= vs.top[i] - vs.top[i]);                                 // the value's ring stays out of the row above (it may cut its own header)
                row_top = ht_top; lower_font = hfs[i];
                lower_x = hbase - H->base + H->x_top;
              }
              assert(row_top >= 0 && bottom <= vs.height[i]);                                 // inside its own row
              if (i > 0) {
                // value baseline -> the next line's lower-case line: the descender depth + the rise + the shadow's 2 px
                assert(vs.top[i] + lower_x - prev_base == wl_line_gap(prev_font, lower_font, 2));
                assert(vs.top[i] + row_top >= prev_bottom + 2);                                // the previous value's ring (2 rows below its ink) ends above this member
                if (m[i].head_h <= 0) { assert(vs.top[i] + val_top - 2 >= prev_bottom); }     // and this value's ring does not reach the previous member
              }
              prev_bottom = vs.top[i] + bottom;
              prev_base = vs.top[i] + val_baseline;
              prev_font = vf[i];
            }
          }
        }
      }
    }
  }
  printf("test_group_layout_calc: all passed\n");
  return 0;
}
