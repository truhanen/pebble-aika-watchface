// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_reveal_list.c src/c/reveal_list.c src/c/widget_list.c
#include "reveal_list.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static int put(uint8_t *b, int off, uint8_t list, uint8_t slot_member, uint8_t mask) {
  b[off] = list; b[off + 1] = slot_member; b[off + 2] = mask;
  return off + REVEAL_RECORD_BYTES;
}

static WidgetSlot plain(uint8_t id) { WidgetSlot s; memset(&s, 0, sizeof s); s.members[0] = id; s.count = 1; return s; }

int main(void) {
  RevealRec out[REVEAL_MAX_RECORDS];
  uint8_t b[REVEAL_RAW_MAX + 64];
  assert(REVEAL_RECORD_BYTES == 3 && REVEAL_RAW_MAX == 192);

  // one record: every field
  int n = put(b, 0, 1, 3 | (2 << 4), REVEAL_UNIT | REVEAL_HEADER);
  assert(RevealList_parse(b, n, out, REVEAL_MAX_RECORDS) == 1);
  assert(out[0].list == 1 && out[0].slot == 3 && out[0].member == 2 && out[0].mask == 3);

  // rejects: list 3, mask 0 (and a mask with only unknown bits); unknown bits are masked off; valid neighbours survive
  n = put(b, 0, 3, 0, REVEAL_UNIT);
  n = put(b, n, 1, 0, 0);
  n = put(b, n, 1, 1, 0xFC);
  n = put(b, n, 2, 0, 0xFF);
  n = put(b, n, 0, 5, REVEAL_HEADER);
  assert(RevealList_parse(b, n, out, REVEAL_MAX_RECORDS) == 2);
  assert(out[0].list == 2 && out[0].mask == 3 && out[1].list == 0 && out[1].slot == 5 && out[1].mask == REVEAL_HEADER);

  // a truncated trailing record is dropped; empty / NULL / the one-byte "none" payload
  n = put(b, 0, 1, 0, REVEAL_UNIT);
  n = put(b, n, 1, 1, REVEAL_UNIT);
  assert(RevealList_parse(b, n - 1, out, REVEAL_MAX_RECORDS) == 1);
  assert(RevealList_parse(b, 0, out, REVEAL_MAX_RECORDS) == 0);
  assert(RevealList_parse(b, 1, out, REVEAL_MAX_RECORDS) == 0);
  assert(RevealList_parse(b, 2, out, REVEAL_MAX_RECORDS) == 0);
  assert(RevealList_parse(NULL, 7, out, REVEAL_MAX_RECORDS) == 0);
  assert(RevealList_parse(b, n, out, 1) == 1);

  // at most 64 records
  {
    uint8_t big[70 * REVEAL_RECORD_BYTES];
    int o = 0;
    for (int i = 0; i < 70; i++) { o = put(big, o, (uint8_t)(i % 3), (uint8_t)(i % 16), REVEAL_UNIT); }
    RevealRec many[70];
    assert(RevealList_parse(big, o, many, 70) == REVEAL_MAX_RECORDS);
  }

  // sanitize: past the list, past a group, Empty, duplicates drop; kept records stay in order
  WidgetSlot left[3] = { plain(10), plain(2), plain(0) };
  WidgetSlot right[2] = { plain(12), plain(2) };
  right[1].count = 2; right[1].members[1] = 10;                    // a group of 2
  WidgetSlot centre[1] = { plain(30) };
  const WidgetSlot *lists[3] = { centre, left, right };
  int counts[3] = { 1, 3, 2 };
  n = put(b, 0, 1, 0, REVEAL_UNIT);
  n = put(b, n, 1, 1, REVEAL_HEADER);
  n = put(b, n, 1, 2, REVEAL_UNIT);                                // Empty row
  n = put(b, n, 1, 3, REVEAL_UNIT);                                // past the list
  n = put(b, n, 2, 1 | (1 << 4), REVEAL_UNIT | REVEAL_HEADER);     // member 1 of the group
  n = put(b, n, 2, 1 | (2 << 4), REVEAL_UNIT);                     // past the group
  n = put(b, n, 0, 0, REVEAL_HEADER);
  n = put(b, n, 1, 0, REVEAL_HEADER);                              // a second one for (1, 0, 0)
  int c = RevealList_parse(b, n, out, REVEAL_MAX_RECORDS);
  assert(c == 8);
  c = RevealList_sanitize(out, c, lists, counts);
  assert(c == 4);
  assert(out[0].mask == REVEAL_UNIT && out[1].slot == 1 && out[2].member == 1 && out[2].mask == 3 && out[3].list == 0);
  assert(RevealList_find(out, c, 1, 0, 0) == &out[0] && RevealList_find(out, c, 2, 1, 1) == &out[2]);
  assert(!RevealList_find(out, c, 1, 2, 0) && !RevealList_find(out, c, 2, 1, 0) && !RevealList_find(out, c, 2, 1, 2));
  // a missing list (NULL) drops its records
  const WidgetSlot *none[3] = { NULL, left, right };
  c = RevealList_parse(b, n, out, REVEAL_MAX_RECORDS);
  assert(RevealList_sanitize(out, c, none, counts) == 3);

  printf("test_reveal_list: all passed\n");
  return 0;
}
