// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// C side of the C/TS layout parity test (tests/face_layout_parity.test.js): reads commands from stdin, runs the
// real layout code and prints one JSON object per command, which the node test compares with src/ts/face_layout.ts.
//   gcc -std=c11 -Wall -I src/c -o /tmp/p tests/parity_widget_layout.c src/c/widget_layout_calc.c src/c/alarm_place.c src/c/alarm_calc.c
// Commands (whitespace-separated tokens, one per line):
//   col pos screenW screenH stripW n
//     n lines: valueFont valueW inkH iconW iconH inline valueDesc unitDesc headFont headText headW slotExtra
//       headText "-" = no header; slotExtra = the slot is max(item height, slotExtra) high (a rotating group's tallest member)
//   frac label
//   hdr font text
//   nicon digitH baseW   (the native icon height of a font, and a 23 px design dimension scaled to it)
//   alarm n minute
//     n lines: place active
#include <stdio.h>
#include <string.h>
#include "widget_layout_calc.h"
#include "alarm_place.h"

#define MAXN 16

static void cmd_col(void) {
  int pos, sw, sh, st, n;
  if (scanf("%d %d %d %d %d", &pos, &sw, &sh, &st, &n) != 5 || n > MAXN) { return; }
  WlItemDims d[MAXN];
  int16_t h[MAXN], ys[MAXN];
  int slot_h[MAXN];
  for (int i = 0; i < n; i++) {
    int vf, vw, ih, iw, ich, inl, vd, ud, hf, hw, extra;
    char ht[64];
    if (scanf("%d %d %d %d %d %d %d %d %d %63s %d %d", &vf, &vw, &ih, &iw, &ich, &inl, &vd, &ud, &hf, ht, &hw, &extra) != 12) { return; }
    int hh = strcmp(ht, "-") ? wl_header_height(hf, ht) : 0;
    WlItemDims x = { vf, vw, ih, iw, ich, inl != 0, vd != 0, ud != 0, hh, hh > 0 ? hw : 0 };
    d[i] = x;
    slot_h[i] = wl_item_height(&x);
    if (extra > slot_h[i]) { slot_h[i] = extra; }
    h[i] = (int16_t)slot_h[i];
  }
  int top, bottom;
  wl_column_bounds(sh, st, &top, &bottom);
  wl_column_layout(h, n, top, bottom, ys);
  printf("{\"cmd\":\"col\",\"items\":[");
  for (int i = 0; i < n; i++) {
    WlHPlace hp;
    WlVPlace vp;
    wl_place_h((WlPosition)pos, sw, st, d[i].value_w, d[i].icon_w, &hp);
    wl_place_v(&d[i], slot_h[i], &vp);
    int hx = d[i].head_h > 0 ? wl_header_x((WlPosition)pos, sw, st, d[i].head_w, d[i].value_w, d[i].icon_w, &hp) : 0;
    int et, eb;
    wl_item_extent(&d[i], &et, &eb);
    printf("%s{\"slotTop\":%d,\"slotH\":%d,\"valueX\":%d,\"valueY\":%d,\"iconX\":%d,\"iconY\":%d,"
           "\"headX\":%d,\"headY\":%d,\"headH\":%d,\"extTop\":%d,\"extBottom\":%d}",
           i ? "," : "", ys[i], slot_h[i], hp.value_x, ys[i] + vp.ink_top, hp.icon_x,
           ys[i] + vp.icon_top, hx, ys[i] + vp.head_top, d[i].head_h, et, eb);
  }
  printf("],\"top\":%d,\"bottom\":%d}\n", top, bottom);
}

static void cmd_frac(void) {
  char label[64], num[64], den[64];
  if (scanf("%63s", label) != 1) { return; }
  bool ok = wl_split_fraction(label, num, den, 64);
  WlFraction f;
  wl_fraction_layout(wl_metrics(WL_UNIT_FONT), num, &f);
  printf("{\"cmd\":\"frac\",\"ok\":%s,\"num\":\"%s\",\"den\":\"%s\",\"h\":%d,\"numBase\":%d,\"ruleY\":%d,\"denTop\":%d}\n",
         ok ? "true" : "false", num, den, f.h, f.num_base, f.rule_y, f.den_top);
}

static void cmd_unit(void) {
  char label[64];
  if (scanf("%63s", label) != 1) { return; }
  WlUnitToken t[WL_UNIT_MAX_TOKENS];
  int n = wl_unit_tokens(label, t, WL_UNIT_MAX_TOKENS);
  WlFraction f;
  wl_unit_fraction_layout(wl_metrics(WL_UNIT_FONT), t, n, &f);
  printf("{\"cmd\":\"unit\",\"toks\":[");
  for (int i = 0; i < n; i++) {
    printf("%s{\"top\":\"%s\",\"bot\":\"%s\",\"frac\":%s}", i ? "," : "", t[i].top, t[i].bot, t[i].frac ? "true" : "false");
  }
  printf("],\"h\":%d,\"numBase\":%d,\"ruleY\":%d,\"denTop\":%d}\n", f.h, f.num_base, f.rule_y, f.den_top);
}

static void cmd_hdr(void) {
  int font;
  char text[64];
  if (scanf("%d %63s", &font, text) != 2) { return; }
  printf("{\"cmd\":\"hdr\",\"h\":%d,\"baseline\":%d}\n", wl_header_height(font, text), wl_header_baseline(font));
}

static void cmd_nicon(void) {
  int digit_h, base;
  if (scanf("%d %d", &digit_h, &base) != 2) { return; }
  int h = wl_native_icon_h(digit_h);
  printf("{\"cmd\":\"nicon\",\"h\":%d,\"w\":%d}\n", h, wl_native_icon_w(base, h));
}

static void cmd_alarm(void) {
  int n, minute;
  if (scanf("%d %d", &n, &minute) != 2 || n > AP_MAX_SLOTS) { return; }
  ApIn in[AP_MAX_SLOTS];
  ApOut out[AP_MAX_SLOTS];
  for (int i = 0; i < n; i++) {
    int p, a;
    if (scanf("%d %d", &p, &a) != 2) { return; }
    in[i].place = (uint8_t)p;
    in[i].active = a != 0;
  }
  AlarmPlace_resolve(in, n, minute, out);
  printf("{\"cmd\":\"alarm\",\"out\":[");
  for (int i = 0; i < n; i++) { printf("%s{\"kind\":%d,\"from\":%d}", i ? "," : "", out[i].kind, out[i].from); }
  printf("]}\n");
}

int main(void) {
  char cmd[16];
  while (scanf("%15s", cmd) == 1) {
    if (!strcmp(cmd, "col")) { cmd_col(); }
    else if (!strcmp(cmd, "frac")) { cmd_frac(); }
    else if (!strcmp(cmd, "unit")) { cmd_unit(); }
    else if (!strcmp(cmd, "hdr")) { cmd_hdr(); }
    else if (!strcmp(cmd, "nicon")) { cmd_nicon(); }
    else if (!strcmp(cmd, "alarm")) { cmd_alarm(); }
  }
  return 0;
}
