// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// C side of the C/TS layout parity test (tests/face_layout_parity.test.js): reads commands from stdin, runs the
// real layout code and prints one JSON object per command, which the node test compares with src/ts/face_layout.ts.
//   gcc -std=c11 -Wall -I src/c -o /tmp/p tests/parity_widget_layout.c src/c/widget_layout_calc.c src/c/alarm_place.c src/c/alarm_calc.c src/c/group_layout_calc.c
// Commands (whitespace-separated tokens, one per line):
//   col pos screenW screenH stripW n
//     n lines: valueFont valueW inkH iconW iconH inline valueDesc unitDesc headFont headText headW slotExtra unitTop(1 + unit_lift) valueAsc valueText stack
//       headText "-" = no header; slotExtra = the slot is max(item height, slotExtra) high (a rotating group's tallest member)
//   frac label
//   hdr font text
//   nicon digitH baseW   (the native icon height of a font, and a 23 px design dimension scaled to it)
//   alarm n minute
//     n lines: place active
//   group type n
//     n lines: valueFont valueW inkH iconW iconH inline valueDesc unitDesc headFont headText headW unitTop valueAsc valueText stack   (headText "-" = none)
//   hstack n delimW
//     n lines: valueW unitW unit iconW   (unit "-" = none)
//   first n rotation
//     n lines: active
//   delim idx font
//   gscale value min max span
//   gwidth kind inkH column stored   (a graph's default and resolved width, graph height)
//   gbar horizontal column storedLen storedThick   (a bar's length and thickness)
//   efont stored columnDefault sizeOnly   (the resolved font)
//   ialone stored   (the height of an icon alone)
//   gauge len thick vertical battery fillPx
#include <stdio.h>
#include <string.h>
#include "widget_layout_calc.h"
#include "alarm_place.h"
#include "group_layout_calc.h"
#include "widget_graphic_calc.h"

#define MAXN 16

static void cmd_col(void) {
  int pos, sw, sh, st, n;
  if (scanf("%d %d %d %d %d", &pos, &sw, &sh, &st, &n) != 5 || n > MAXN) { return; }
  WlItemDims d[MAXN];
  int16_t h[MAXN], ys[MAXN];
  int slot_h[MAXN];
  for (int i = 0; i < n; i++) {
    int vf, vw, ih, iw, ich, inl, vd, ud, hf, hw, extra, ut, va, vt, sk;
    char ht[64];
    if (scanf("%d %d %d %d %d %d %d %d %d %63s %d %d %d %d %d %d", &vf, &vw, &ih, &iw, &ich, &inl, &vd, &ud, &hf, ht, &hw, &extra, &ut, &va, &vt, &sk) != 16) { return; }
    int hh = strcmp(ht, "-") ? wl_header_height(hf, ht) : 0;
    WlItemDims x = { vf, vw, ih, iw, ich, inl != 0, vd != 0, ud != 0, hh, hh > 0 ? hw : 0, ut != 0, va != 0, 0, 0, vt != 0, sk != 0, ut > 1 ? ut - 1 : 0 };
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
  printf("{\"cmd\":\"hdr\",\"h\":%d,\"baseline\":%d}\n", wl_header_height(font, text), wl_header_baseline(font, text));
}

static void cmd_nicon(void) {
  int digit_h, base;
  if (scanf("%d %d", &digit_h, &base) != 2) { return; }
  int h = wl_native_icon_h(digit_h);
  printf("{\"cmd\":\"nicon\",\"h\":%d,\"w\":%d}\n", h, wl_native_icon_w(base, h));
}

static void cmd_alarm(void) {
  int n, minute;   // minute: the old rotation input, still in the input format
  if (scanf("%d %d", &n, &minute) != 2 || n > AP_MAX_SLOTS) { return; }
  ApIn in[AP_MAX_SLOTS];
  ApOut out[AP_MAX_SLOTS];
  for (int i = 0; i < n; i++) {
    int p, a;
    if (scanf("%d %d", &p, &a) != 2) { return; }
    in[i].place = (uint8_t)p;
    in[i].active = a != 0;
  }
  AlarmPlace_resolve(in, n, out);
  printf("{\"cmd\":\"alarm\",\"out\":[");
  for (int i = 0; i < n; i++) { printf("%s{\"kind\":%d}", i ? "," : "", out[i].kind); }
  printf("]}\n");
}

static void cmd_group(void) {
  int type, n;
  if (scanf("%d %d", &type, &n) != 2 || n > GL_MAX_MEMBERS) { return; }
  WlItemDims d[GL_MAX_MEMBERS];
  for (int i = 0; i < n; i++) {
    int vf, vw, ih, iw, ich, inl, vd, ud, hf, hw, ut, va, vt, sk;
    char ht[64];
    if (scanf("%d %d %d %d %d %d %d %d %d %63s %d %d %d %d %d", &vf, &vw, &ih, &iw, &ich, &inl, &vd, &ud, &hf, ht, &hw, &ut, &va, &vt, &sk) != 15) { return; }
    int hh = strcmp(ht, "-") ? wl_header_height(hf, ht) : 0;
    WlItemDims x = { vf, vw, ih, iw, ich, inl != 0, vd != 0, ud != 0, hh, hh > 0 ? hw : 0, ut != 0, va != 0, 0, 0, vt != 0, sk != 0, ut > 1 ? ut - 1 : 0 };
    d[i] = x;
  }
  GlVStack v;
  gl_vstack_layout(d, n, &v);
  printf("{\"cmd\":\"group\",\"height\":%d,\"top\":[", gl_group_height(type, d, n));
  for (int i = 0; i < n; i++) { printf("%s%d", i ? "," : "", v.top[i]); }
  printf("],\"rows\":[");
  for (int i = 0; i < n; i++) { printf("%s%d", i ? "," : "", v.height[i]); }
  int16_t ink[GL_MAX_MEMBERS], base;
  gl_hstack_ink_tops(d, n, gl_group_height(WL_GROUP_HSTACK, d, n), ink, &base);
  printf("],\"total\":%d,\"base\":%d,\"inkTops\":[", v.total, base);
  for (int i = 0; i < n; i++) { printf("%s%d", i ? "," : "", ink[i]); }
  printf("]}\n");
}

static void cmd_hstack(void) {
  int n, delim_w;
  if (scanf("%d %d", &n, &delim_w) != 2 || n > GL_MAX_MEMBERS) { return; }
  GlHMember m[GL_MAX_MEMBERS];
  char unit[GL_MAX_MEMBERS][16];
  for (int i = 0; i < n; i++) {
    if (scanf("%d %d %15s %d", &m[i].value_w, &m[i].unit_w, unit[i], &m[i].icon_w) != 4) { return; }
    m[i].unit = strcmp(unit[i], "-") ? unit[i] : NULL;
  }
  GlHStack h;
  gl_hstack_layout(m, n, delim_w, &h);
  printf("{\"cmd\":\"hstack\",\"unitOnce\":%s,\"iconX\":%d,\"onceX\":%d,\"totalW\":%d,\"valueX\":[",
         h.unit_once ? "true" : "false", h.icon_x, h.once_x, h.total_w);
  for (int i = 0; i < n; i++) { printf("%s%d", i ? "," : "", h.value_x[i]); }
  printf("],\"unitX\":[");
  for (int i = 0; i < n; i++) { printf("%s%d", i ? "," : "", h.unit_x[i]); }
  printf("],\"delimX\":[");
  for (int i = 0; i < n; i++) { printf("%s%d", i ? "," : "", h.delim_x[i]); }
  printf("]}\n");
}

static void cmd_first(void) {
  int n, rot;
  if (scanf("%d %d", &n, &rot) != 2 || n > GL_MAX_MEMBERS) { return; }
  bool a[GL_MAX_MEMBERS];
  for (int i = 0; i < n; i++) {
    int x;
    if (scanf("%d", &x) != 1) { return; }
    a[i] = x != 0;
  }
  printf("{\"cmd\":\"first\",\"pick\":%d}\n", gl_first_pick(a, n, rot));
}

static void cmd_delim(void) {
  int idx, font;
  if (scanf("%d %d", &idx, &font) != 2) { return; }
  const char *t = gl_delim_text(idx, font);
  printf("{\"cmd\":\"delim\",\"text\":\"");
  for (; *t; t++) { printf("\\u%04x", (unsigned char)*t); }   // bytes, so the test compares UTF-8 byte-wise
  printf("\"}\n");
}

static void cmd_gscale(void) {
  int v, mn, mx, span;
  if (scanf("%d %d %d %d", &v, &mn, &mx, &span) != 4) { return; }
  printf("{\"cmd\":\"gscale\",\"px\":%d}\n", gfx_scale_px(v, mn, mx, span));
}

static void cmd_gwidth(void) {
  int kind, ink, col, stored;
  if (scanf("%d %d %d %d", &kind, &ink, &col, &stored) != 4) { return; }
  printf("{\"cmd\":\"gwidth\",\"def\":%d,\"res\":%d,\"graphH\":%d}\n", gfx_default_width(kind, col),
         gfx_resolve_width(kind, stored, col), gfx_graph_height(ink));
}

static void cmd_gbar(void) {
  int horiz, col, slen, sthick;
  if (scanf("%d %d %d %d", &horiz, &col, &slen, &sthick) != 4) { return; }
  int len = gfx_bar_length(horiz != 0, slen, col);
  printf("{\"cmd\":\"gbar\",\"len\":%d,\"thick\":%d,\"dlen\":%d,\"dthick\":%d}\n", len, gfx_bar_thickness(horiz != 0, sthick, len),
         gfx_bar_default_length(horiz != 0, col), gfx_bar_default_thickness(horiz != 0));
}

// "glevel n nowP w p0..p(n-1)": every column's level, the fill tops of a 28 px box, the tick
static void cmd_graph(void) {
  int n, now_p, w, box_h;
  uint8_t pts[96];
  if (scanf("%d %d %d %d", &n, &now_p, &w, &box_h) != 4) { return; }
  for (int i = 0; i < n; i++) { int v; if (scanf("%d", &v) != 1) { return; } pts[i] = (uint8_t)v; }
  printf("{\"cmd\":\"graph\",\"levels\":[");
  for (int x = 0; x < w; x++) { printf("%s%d", x ? "," : "", gfx_graph_level(pts, n, x, w)); }
  printf("],\"tops\":[");
  for (int x = 0; x < w; x++) { printf("%s%d", x ? "," : "", gfx_graph_top(gfx_graph_level(pts, n, x, w), box_h)); }
  int tx = gfx_graph_tick_x(now_p, n, w);
  GfxRect t = gfx_graph_tick_rect(tx, box_h);
  printf("],\"tickX\":%d,\"tick\":{\"x\":%d,\"y\":%d,\"w\":%d,\"h\":%d}}\n", tx, t.x, t.y, t.w, t.h);
}

static void print_rect(const char *name, GfxRect r) {
  printf("\"%s\":{\"x\":%d,\"y\":%d,\"w\":%d,\"h\":%d}", name, r.x, r.y, r.w, r.h);
}

// "gticks n sides w h x0 xPitch y0 yPitch": both tick runs, their first 300 rects and the room of the sides
static void cmd_gticks(void) {
  int n, sides, w, h, x0, xp, y0, yp;
  if (scanf("%d %d %d %d %d %d %d %d", &n, &sides, &w, &h, &x0, &xp, &y0, &yp) != 8) { return; }
  const GfxTickRun tx = gfx_time_ticks(x0, xp, n, w), ty = gfx_value_ticks(y0, yp, h);
  printf("{\"cmd\":\"gticks\",\"room\":[%d,%d],", gfx_graph_ticks_w((sides & 1) != 0, (sides & 2) != 0), gfx_graph_ticks_h((sides & 4) != 0, (sides & 8) != 0));
  printf("\"tx\":[%d,%d],\"ty\":[%d,%d],\"xr\":[", tx.count, tx.bar ? 1 : 0, ty.count, ty.bar ? 1 : 0);
  for (int i = 0; i < (tx.bar ? 1 : tx.count) && i < 300; i++) {
    const GfxRect r = gfx_time_tick_rect(&tx, i, n, w, h);
    printf("%s[%d,%d,%d,%d]", i ? "," : "", r.x, r.y, r.w, r.h);
  }
  printf("],\"yr\":[");
  for (int i = 0; i < (ty.bar ? 1 : ty.count) && i < 300; i++) {
    const GfxRect r = gfx_value_tick_rect(&ty, i, h);
    printf("%s[%d,%d,%d,%d]", i ? "," : "", r.x, r.y, r.w, r.h);
  }
  printf("]}\n");
}

static void cmd_gauge(void) {
  int len, thick, vert, batt, fill;
  if (scanf("%d %d %d %d %d", &len, &thick, &vert, &batt, &fill) != 5) { return; }
  GaugeGeo g = gauge_geo(len, thick, vert != 0, (GaugeStyle)batt);
  printf("{\"cmd\":\"gauge\",\"w\":%d,\"h\":%d,\"border\":%d,\"inset\":%d,", g.w, g.h, g.border, g.inset);
  print_rect("body", g.body); printf(","); print_rect("nub", g.nub); printf(","); print_rect("fill", g.fill); printf(",");
  print_rect("fillRect", gauge_fill_rect(&g, fill));
  printf("}\n");
}

static void cmd_efont(void) {
  int st, def, so;
  if (scanf("%d %d %d", &st, &def, &so) != 3) { return; }
  printf("{\"cmd\":\"efont\",\"font\":%d}\n", wl_effective_font(st, def, so != 0));
}

static void cmd_ialone(void) {
  int st;
  if (scanf("%d", &st) != 1) { return; }
  printf("{\"cmd\":\"ialone\",\"h\":%d}\n", wl_icon_alone_h(st));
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
    else if (!strcmp(cmd, "group")) { cmd_group(); }
    else if (!strcmp(cmd, "hstack")) { cmd_hstack(); }
    else if (!strcmp(cmd, "first")) { cmd_first(); }
    else if (!strcmp(cmd, "delim")) { cmd_delim(); }
    else if (!strcmp(cmd, "gscale")) { cmd_gscale(); }
    else if (!strcmp(cmd, "gwidth")) { cmd_gwidth(); }
    else if (!strcmp(cmd, "gbar")) { cmd_gbar(); }
    else if (!strcmp(cmd, "graph")) { cmd_graph(); }
    else if (!strcmp(cmd, "gticks")) { cmd_gticks(); }
    else if (!strcmp(cmd, "gauge")) { cmd_gauge(); }
    else if (!strcmp(cmd, "efont")) { cmd_efont(); }
    else if (!strcmp(cmd, "ialone")) { cmd_ialone(); }
  }
  return 0;
}
