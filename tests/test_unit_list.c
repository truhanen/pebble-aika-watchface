// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_unit_list.c src/c/unit_list.c src/c/header_list.c src/c/widget_list.c
#include "unit_list.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static int put(uint8_t *b, int off, uint8_t list, uint8_t slot_member, const char *text) {
  int n = (int)strlen(text);
  b[off] = list; b[off + 1] = slot_member; b[off + 2] = (uint8_t)n;
  memcpy(b + off + 3, text, (size_t)n);
  return off + 3 + n;
}

static WidgetSlot plain(uint8_t id) { WidgetSlot s; memset(&s, 0, sizeof s); s.members[0] = id; s.count = 1; return s; }

int main(void) {
  UnitRec out[UNIT_MAX_RECORDS];
  uint8_t b[UNIT_RAW_MAX + 64];
  assert(UNIT_RAW_MAX == 672 && UNIT_CHUNK_COUNT == 3);

  // one record, every field; the group record (member 15); UTF-8 text
  int n = put(b, 0, 1, 3 | (2 << 4), "mph");
  n = put(b, n, 0, 5 | (UNIT_GROUP_MEMBER << 4), "\xC2\xB0""C");
  assert(UnitList_parse(b, n, out, UNIT_MAX_RECORDS) == 2);
  assert(out[0].list == 1 && out[0].slot == 3 && out[0].member == 2 && !strcmp(out[0].text, "mph"));
  assert(out[1].list == 0 && out[1].slot == 5 && out[1].member == UNIT_GROUP_MEMBER && !strcmp(out[1].text, "\xC2\xB0""C"));

  // the longest text (11 bytes); a bad list, a control character and a broken UTF-8 sequence skip that record only
  n = put(b, 0, 2, 0, "12345678901");
  n = put(b, n, 3, 0, "x");
  n = put(b, n, 1, 0, "a\x01");
  n = put(b, n, 1, 1, "\xC3");
  n = put(b, n, 1, 2, "ok");
  assert(UnitList_parse(b, n, out, UNIT_MAX_RECORDS) == 2);
  assert(strlen(out[0].text) == 11 && !strcmp(out[1].text, "ok") && out[1].slot == 2);

  // a len of 0 or above the maximum ends the parse; a truncated trailing record is dropped; the one-byte "none" payload
  n = put(b, 0, 1, 0, "km");
  int cut = n;
  b[n] = 1; b[n + 1] = 1; b[n + 2] = 12; memset(b + n + 3, 'a', 12);
  assert(UnitList_parse(b, n + 15, out, UNIT_MAX_RECORDS) == 1);
  b[cut + 2] = 0;
  assert(UnitList_parse(b, n + 15, out, UNIT_MAX_RECORDS) == 1);
  n = put(b, 0, 1, 0, "km"); n = put(b, n, 1, 1, "mi");
  assert(UnitList_parse(b, n - 1, out, UNIT_MAX_RECORDS) == 1);
  assert(UnitList_parse(b, 1, out, UNIT_MAX_RECORDS) == 0 && UnitList_parse(b, 0, out, UNIT_MAX_RECORDS) == 0);
  assert(UnitList_parse(NULL, 5, out, UNIT_MAX_RECORDS) == 0);
  assert(UnitList_parse(b, n, out, 1) == 1);

  // at most 48 records
  {
    uint8_t big[60 * 14];
    int o = 0;
    for (int i = 0; i < 60; i++) { o = put(big, o, (uint8_t)(i % 3), (uint8_t)(i % 16), "12345678901"); }
    UnitRec many[60];
    assert(UnitList_parse(big, o, many, 60) == UNIT_MAX_RECORDS);
  }

  // sanitize: past the list, past a group, an Empty member, a group record on a slot that is no Side by side, duplicates
  WidgetSlot left[3] = { plain(10), plain(2), plain(0) };
  WidgetSlot right[3] = { plain(12), plain(2), plain(2) };
  right[1].count = 2; right[1].members[1] = 10; right[1].type = WL_GROUP_HSTACK;     // a Side by side of 2
  right[2].count = 2; right[2].members[1] = 10; right[2].type = WL_GROUP_VSTACK;     // a stack: no unit of its own
  WidgetSlot centre[1] = { plain(30) };
  const WidgetSlot *lists[3] = { centre, left, right };
  int counts[3] = { 1, 3, 3 };
  n = put(b, 0, 1, 0, "a");
  n = put(b, n, 1, 1, "b");
  n = put(b, n, 1, 2, "c");                                                     // Empty row
  n = put(b, n, 1, 3, "d");                                                     // past the list
  n = put(b, n, 2, 1 | (1 << 4), "e");                                          // member 1 of the Side by side
  n = put(b, n, 2, 1 | (2 << 4), "f");                                          // past the group
  n = put(b, n, 2, 1 | (UNIT_GROUP_MEMBER << 4), "g");                          // the Side by side's own unit
  n = put(b, n, 2, 2 | (UNIT_GROUP_MEMBER << 4), "h");                          // a stack has none
  n = put(b, n, 1, 1 | (UNIT_GROUP_MEMBER << 4), "i");                          // a plain row has none
  n = put(b, n, 0, 0, "j");
  n = put(b, n, 1, 0, "k");                                                     // a second one for (1, 0, 0)
  int c = UnitList_parse(b, n, out, UNIT_MAX_RECORDS);
  assert(c == 11);
  c = UnitList_sanitize(out, c, lists, counts);
  assert(c == 5);
  assert(!strcmp(out[0].text, "a") && !strcmp(out[1].text, "b") && !strcmp(out[2].text, "e") && !strcmp(out[3].text, "g") && !strcmp(out[4].text, "j"));
  assert(UnitList_find(out, c, 2, 1, UNIT_GROUP_MEMBER) == &out[3] && !UnitList_find(out, c, 2, 2, UNIT_GROUP_MEMBER));
  assert(!UnitList_find(out, c, 1, 2, 0) && !UnitList_find(out, c, 2, 1, 0));
  const WidgetSlot *nolist[3] = { NULL, left, right };
  c = UnitList_parse(b, n, out, UNIT_MAX_RECORDS);
  assert(UnitList_sanitize(out, c, nolist, counts) == 4);

  // chunks of 256 bytes, the last one short, none past the data
  assert(UnitList_chunkLen(0, 0) == 0 && UnitList_chunkLen(100, 0) == 100 && UnitList_chunkLen(100, 1) == 0);
  assert(UnitList_chunkLen(256, 0) == 256 && UnitList_chunkLen(256, 1) == 0);
  assert(UnitList_chunkLen(600, 0) == 256 && UnitList_chunkLen(600, 1) == 256 && UnitList_chunkLen(600, 2) == 88);
  assert(UnitList_chunkLen(UNIT_RAW_MAX, 2) == UNIT_RAW_MAX - 512 && UnitList_chunkLen(600, 3) == 0 && UnitList_chunkLen(600, -1) == 0);

  printf("--- all unit_list tests passed ---\n");
  return 0;
}
