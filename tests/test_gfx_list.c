// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_gfx_list.c src/c/gfx_list.c src/c/widget_list.c
#include "gfx_list.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static void le32(uint8_t *p, int32_t v) {
  uint32_t u = (uint32_t)v;
  p[0] = (uint8_t)u; p[1] = (uint8_t)(u >> 8); p[2] = (uint8_t)(u >> 16); p[3] = (uint8_t)(u >> 24);
}

// Append one record at b + off; returns the new length.
static int put_len(uint8_t *b, int off, uint8_t list, uint8_t slot_member, uint8_t kind, uint8_t flags, uint8_t width,
                   uint8_t len, int32_t mn, int32_t mx) {
  b[off] = list; b[off + 1] = slot_member; b[off + 2] = kind; b[off + 3] = flags; b[off + 4] = width; b[off + 5] = len;
  le32(b + off + 6, mn);
  le32(b + off + 10, mx);
  return off + GFX_RECORD_BYTES;
}
static int put(uint8_t *b, int off, uint8_t list, uint8_t slot_member, uint8_t kind, uint8_t flags, uint8_t width,
               int32_t mn, int32_t mx) {
  return put_len(b, off, list, slot_member, kind, flags, width, 0, mn, mx);
}

static WidgetSlot plain(uint8_t id) { WidgetSlot s; memset(&s, 0, sizeof s); s.members[0] = id; s.count = 1; return s; }

int main(void) {
  GfxRec out[GFX_MAX_RECORDS];
  uint8_t b[GFX_RAW_MAX + 64];
  assert(GFX_RECORD_BYTES == 14 && GFX_RAW_MAX == 224 && GFX_OLD_RECORD_BYTES == 13);

  // one record: every field, negative and large milli values (little-endian int32)
  int n = put_len(b, 0, 1, 3 | (2 << 4), GFX_KIND_BAR, GFX_FLAG_HORIZONTAL | GFX_FLAG_BATTERY, 40, 120, -5000, 2147483647);
  assert(GfxList_parse(b, n, out, GFX_MAX_RECORDS) == 1);
  assert(out[0].list == 1 && out[0].slot == 3 && out[0].member == 2 && out[0].kind == GFX_KIND_BAR);
  assert(out[0].flags == 3 && out[0].width == 40 && out[0].len == 120 && out[0].min_milli == -5000 && out[0].max_milli == 2147483647);
  // the byte layout on the wire (little-endian)
  n = put_len(b, 0, 0, 0, GFX_KIND_GRAPH, 0, 0, 7, 0x01020304, (int32_t)0x80000000);
  assert(b[5] == 7 && b[6] == 4 && b[7] == 3 && b[8] == 2 && b[9] == 1 && b[13] == 0x80);
  assert(GfxList_parse(b, n, out, GFX_MAX_RECORDS) == 1 && out[0].min_milli == 0x01020304 && out[0].max_milli == INT32_MIN);

  // the tick bits (2 value, 3 time) are a graph's alone
  n = put(b, 0, 0, 0, GFX_KIND_GRAPH, 0xFF, 0, 0, 0);
  n = put(b, n, 0, 1, GFX_KIND_BAR, GFX_FLAG_TICKS_V | GFX_FLAG_TICKS_T, 0, 0, 0);
  n = put(b, n, 0, 2, GFX_KIND_ICON, 0xFF, 0, 0, 0);
  assert(GfxList_parse(b, n, out, GFX_MAX_RECORDS) == 3);
  assert(out[0].flags == 15 && out[1].flags == 0 && out[2].flags == 3);
  // rejects: list 3, kind 0 and 4 (kind 3 is the icon); unknown flag bits are masked; valid neighbours survive
  n = put(b, 0, 3, 0, GFX_KIND_BAR, 0, 0, 0, 100000);
  n = put(b, n, 1, 0, GFX_KIND_NONE, 0, 0, 0, 100000);
  n = put(b, n, 1, 1, 4, 0, 0, 0, 100000);
  n = put(b, n, 2, 0, GFX_KIND_BAR, 0xFF, 0, 0, 100000);
  assert(GfxList_parse(b, n, out, GFX_MAX_RECORDS) == 1 && out[0].list == 2 && out[0].flags == 3);

  // an icon record: kind 3, the height in the width byte, no flags
  n = put(b, 0, 2, 5 | (1 << 4), GFX_KIND_ICON, 0xFF, 34, 0, 0);
  assert(GfxList_parse(b, n, out, GFX_MAX_RECORDS) == 1 && out[0].kind == GFX_KIND_ICON && out[0].width == 34 && out[0].member == 1 && out[0].slot == 5);

  // a truncated trailing record is dropped; empty / NULL / short "none" payload
  n = put(b, 0, 1, 0, GFX_KIND_BAR, 0, 0, 0, 100000);
  n = put(b, n, 1, 1, GFX_KIND_BAR, 0, 0, 0, 100000);
  assert(GfxList_parse(b, n - 1, out, GFX_MAX_RECORDS) == 1);
  assert(GfxList_parse(b, 0, out, GFX_MAX_RECORDS) == 0);
  assert(GfxList_parse(b, 1, out, GFX_MAX_RECORDS) == 0);
  assert(GfxList_parse(NULL, 7, out, GFX_MAX_RECORDS) == 0);
  assert(GfxList_parse(b, n, out, 1) == 1);

  // at most 16 records
  {
    uint8_t big[20 * GFX_RECORD_BYTES];
    int o = 0;
    for (int i = 0; i < 20; i++) { o = put(big, o, (uint8_t)(i % 3), (uint8_t)(i % 16), GFX_KIND_BAR, 0, 0, 0, 1000); }
    GfxRec many[20];
    assert(GfxList_parse(big, o, many, 20) == GFX_MAX_RECORDS);
  }

  // sanitize: past the list, past a group, Empty, duplicates drop; kept records stay in order
  WidgetSlot left[3] = { plain(10), plain(2), plain(0) };
  WidgetSlot right[2] = { plain(12), plain(2) };
  right[1].count = 2; right[1].members[1] = 10;                    // a group of 2
  WidgetSlot centre[1] = { plain(30) };
  const WidgetSlot *lists[3] = { centre, left, right };
  int counts[3] = { 1, 3, 2 };
  n = put(b, 0, 1, 0, GFX_KIND_BAR, 0, 10, 0, 1000);
  n = put(b, n, 1, 1, GFX_KIND_BAR, 0, 0, 0, 1000);
  n = put(b, n, 1, 2, GFX_KIND_BAR, 0, 0, 0, 1000);               // Empty row
  n = put(b, n, 1, 3, GFX_KIND_BAR, 0, 0, 0, 1000);               // past the list
  n = put(b, n, 2, 1 | (1 << 4), GFX_KIND_GRAPH, 0, 60, 0, 0);   // member 1 of the group
  n = put(b, n, 2, 1 | (2 << 4), GFX_KIND_BAR, 0, 0, 0, 1000);   // past the group
  n = put(b, n, 0, 0, GFX_KIND_GRAPH, 0, 0, 0, 0);
  n = put(b, n, 1, 0, GFX_KIND_GRAPH, 0, 0, 0, 0);               // a second one for (1, 0, 0)
  int c = GfxList_parse(b, n, out, GFX_MAX_RECORDS);
  assert(c == 8);
  c = GfxList_sanitize(out, c, lists, counts);
  assert(c == 4);
  assert(out[0].width == 10 && out[0].kind == GFX_KIND_BAR && out[1].slot == 1 && out[2].member == 1 && out[3].list == 0);
  assert(GfxList_find(out, c, 1, 0, 0) == &out[0] && GfxList_find(out, c, 2, 1, 1) == &out[2]);
  assert(!GfxList_find(out, c, 1, 2, 0) && !GfxList_find(out, c, 2, 1, 0) && !GfxList_find(out, c, 2, 1, 2));
  // a missing list (NULL) drops its records
  const WidgetSlot *none[3] = { NULL, left, right };
  c = GfxList_parse(b, n, out, GFX_MAX_RECORDS);
  assert(GfxList_sanitize(out, c, none, counts) == 3);

  // the old 13-byte format (no length byte) is upgraded: a zero length byte (the default) inserted after the width, the rest unchanged
  {
    uint8_t old[2 * GFX_OLD_RECORD_BYTES + 5], up[GFX_RAW_MAX];
    old[0] = 1; old[1] = 3 | (2 << 4); old[2] = GFX_KIND_BAR; old[3] = 3; old[4] = 40; le32(old + 5, -5000); le32(old + 9, 2147483647);
    old[13] = 2; old[14] = 1; old[15] = GFX_KIND_GRAPH; old[16] = 0; old[17] = 60; le32(old + 18, 0); le32(old + 22, 0);
    for (int i = 26; i < (int)sizeof old; i++) { old[i] = 0xEE; }   // a truncated third record
    int un = GfxList_upgrade(old, (int)sizeof old, up, GFX_RAW_MAX);
    assert(un == 2 * GFX_RECORD_BYTES);
    assert(GfxList_parse(up, un, out, GFX_MAX_RECORDS) == 2);
    assert(out[0].list == 1 && out[0].slot == 3 && out[0].member == 2 && out[0].kind == GFX_KIND_BAR && out[0].flags == 3);
    assert(out[0].width == 40 && out[0].len == 0 && out[0].min_milli == -5000 && out[0].max_milli == 2147483647);
    assert(out[1].list == 2 && out[1].kind == GFX_KIND_GRAPH && out[1].width == 60 && out[1].len == 0);
    assert(GfxList_upgrade(old, 12, up, GFX_RAW_MAX) == 0 && GfxList_upgrade(NULL, 13, up, GFX_RAW_MAX) == 0);
    assert(GfxList_upgrade(old, 26, up, GFX_RECORD_BYTES) == GFX_RECORD_BYTES);   // only what fits
  }

  printf("test_gfx_list: all passed\n");
  return 0;
}
