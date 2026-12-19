// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_header_list.c src/c/header_list.c src/c/widget_list.c
#include "header_list.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

// Append one record (list, slot, font, text) at b; returns the new length.
static int put(uint8_t *b, int off, uint8_t list, uint8_t slot, uint8_t font, const char *text) {
  int n = (int)strlen(text);
  b[off] = list; b[off + 1] = slot; b[off + 2] = font; b[off + 3] = (uint8_t)n;
  memcpy(b + off + 4, text, (size_t)n);
  return off + 4 + n;
}

static WidgetSlot plain(uint8_t id) { WidgetSlot s; memset(&s, 0, sizeof s); s.members[0] = id; s.count = 1; return s; }

int main(void) {
  HeaderRec out[HEADER_MAX_RECORDS];
  uint8_t b[HEADER_RAW_MAX + 64];

  // one record, text NUL-terminated
  int n = put(b, 0, 1, 3, 5, "Steps");
  assert(HeaderList_parse(b, n, out, HEADER_MAX_RECORDS) == 1);
  assert(out[0].list == 1 && out[0].slot == 3 && out[0].font == 5 && strcmp(out[0].text, "Steps") == 0);

  // several records in sequence, UTF-8 kept
  n = put(b, 0, 1, 0, 0, "Battery");
  n = put(b, n, 2, 1, 16, "Jyv\xC3\xA4skyl\xC3\xA4");
  n = put(b, n, 0, 0, 3, "Sixteen bytes ok");
  assert(HeaderList_parse(b, n, out, HEADER_MAX_RECORDS) == 3);
  assert(out[1].list == 2 && out[1].font == 16 && strcmp(out[1].text, "Jyv\xC3\xA4skyl\xC3\xA4") == 0);
  assert(strlen(out[2].text) == 16 && strcmp(out[2].text, "Sixteen bytes ok") == 0);

  // rejects: bad list, bad font, bad UTF-8, control character -- valid neighbours survive
  n = put(b, 0, 3, 0, 0, "List3");
  n = put(b, n, 1, 0, 17, "Font17");
  n = put(b, n, 1, 1, 0, "Bad\xC3");                 // truncated sequence
  n = put(b, n, 1, 2, 0, "Bad\xFF");                 // invalid lead byte
  n = put(b, n, 1, 4, 0, "Bad\x01" "x");             // control character
  n = put(b, n, 1, 5, 0, "Bad\xC3" "x");            // lead without continuation
  n = put(b, n, 2, 0, 1, "Ok");
  assert(HeaderList_parse(b, n, out, HEADER_MAX_RECORDS) == 1 && strcmp(out[0].text, "Ok") == 0 && out[0].list == 2);

  // a bad length ends the parse (the next record cannot be located): 0 and 17
  n = put(b, 0, 1, 0, 0, "A");
  b[n] = 1; b[n + 1] = 1; b[n + 2] = 0; b[n + 3] = 0; n += 4;
  n = put(b, n, 1, 2, 0, "After");
  assert(HeaderList_parse(b, n, out, HEADER_MAX_RECORDS) == 1);
  n = put(b, 0, 1, 0, 0, "A");
  b[n] = 1; b[n + 1] = 1; b[n + 2] = 0; b[n + 3] = 17; memset(b + n + 4, 'x', 17); n += 21;
  assert(HeaderList_parse(b, n, out, HEADER_MAX_RECORDS) == 1);

  // truncated trailing record is dropped; empty / NULL
  n = put(b, 0, 1, 0, 0, "Steps");
  n = put(b, n, 1, 1, 0, "Battery");
  assert(HeaderList_parse(b, n - 1, out, HEADER_MAX_RECORDS) == 1);
  assert(HeaderList_parse(b, 3, out, HEADER_MAX_RECORDS) == 0);
  assert(HeaderList_parse(b, 0, out, HEADER_MAX_RECORDS) == 0);
  assert(HeaderList_parse(NULL, 7, out, HEADER_MAX_RECORDS) == 0);
  assert(HeaderList_parse(b, n, out, 1) == 1);

  // at most 48 records
  {
    uint8_t big[60 * 5];
    int o = 0;
    for (int i = 0; i < 60; i++) { o = put(big, o, (uint8_t)(i % 3), (uint8_t)(i % 16), 0, "x"); }
    HeaderRec many[60];
    assert(HeaderList_parse(big, o, many, 60) == HEADER_MAX_RECORDS);
  }

  // valid text
  assert(HeaderList_validText((const uint8_t *)"abc", 3));
  assert(HeaderList_validText((const uint8_t *)"\xE2\x82\xAC", 3));          // euro
  assert(HeaderList_validText((const uint8_t *)"\xF0\x9F\x98\x80", 4));      // 4-byte
  assert(!HeaderList_validText((const uint8_t *)"\xE2\x82", 2));
  assert(!HeaderList_validText((const uint8_t *)"\x80", 1));

  // sanitize: past the list, rotating group, Empty, duplicates drop; kept records stay in order
  WidgetSlot left[3] = { plain(10), plain(2), plain(0) };
  WidgetSlot right[2] = { plain(12), plain(2) };
  right[1].count = 2; right[1].members[1] = 10;                              // a group
  WidgetSlot centre[1] = { plain(30) };
  const WidgetSlot *lists[3] = { centre, left, right };
  int counts[3] = { 1, 3, 2 };
  n = put(b, 0, 1, 0, 0, "Steps");
  n = put(b, n, 1, 1, 0, "Battery");
  n = put(b, n, 1, 2, 0, "Empty");        // Empty row
  n = put(b, n, 1, 3, 0, "Past");         // past the list
  n = put(b, n, 2, 0, 2, "Heart rate");
  n = put(b, n, 2, 1, 0, "Group");        // a group's member 0: kept now
  n = put(b, n, 0, 0, 1, "Date");
  n = put(b, n, 1, 0, 4, "Again");        // a second one for (1, 0)
  int c = HeaderList_parse(b, n, out, HEADER_MAX_RECORDS);
  assert(c == 8);
  c = HeaderList_sanitize(out, c, lists, counts);
  assert(c == 5);
  assert(strcmp(out[0].text, "Steps") == 0 && strcmp(out[1].text, "Battery") == 0);
  assert(strcmp(out[2].text, "Heart rate") == 0 && strcmp(out[3].text, "Group") == 0 && strcmp(out[4].text, "Date") == 0);
  assert(HeaderList_find(out, c, 1, 0, 0) && HeaderList_find(out, c, 1, 0, 0)->font == 0);
  assert(!HeaderList_find(out, c, 1, 2, 0));
  // a missing list (NULL) drops its records
  const WidgetSlot *none[3] = { NULL, left, right };
  c = HeaderList_parse(b, n, out, HEADER_MAX_RECORDS);
  assert(HeaderList_sanitize(out, c, none, counts) == 4);

  // member nibble: byte 1 = slot | member << 4; old records are member 0; bounds against the group
  {
    uint8_t m[] = { 2, 0x21, 3, 2, 'A', 'b', 2, 0x01, 3, 1, 'C', 1, 4, 0, 1, 'x' };   // (2,1,member 2) (2,1,member 0) (1,4)
    HeaderRec r[4];
    int k = HeaderList_parse(m, sizeof m, r, 4);
    assert(k == 3 && r[0].slot == 1 && r[0].member == 2 && r[1].slot == 1 && r[1].member == 0 && r[2].slot == 4 && r[2].member == 0);
    // right = [plain 12, group(12, 10, 2)]: member 2 exists, member 3 does not; (1,4) is past the list
    WidgetSlot rg[2] = { plain(12), plain(12) };
    rg[1].count = 3; rg[1].members[1] = 10; rg[1].members[2] = 2;
    WidgetSlot lf[5] = { plain(10), plain(10), plain(10), plain(10), plain(10) };
    const WidgetSlot *ls[3] = { centre, lf, rg };
    int cn[3] = { 1, 5, 2 };
    r[0].list = 2; r[1].list = 2; r[2].list = 2;
    r[2].slot = 1; r[2].member = 3;
    assert(HeaderList_sanitize(r, 3, ls, cn) == 2);
    assert(HeaderList_find(r, 2, 2, 1, 2) == &r[0] && HeaderList_find(r, 2, 2, 1, 0) == &r[1] && !HeaderList_find(r, 2, 2, 1, 3));
  }

  printf("test_header_list: all passed\n");
  // persist chunking: chunks of 256, the last one the rest, none past the data
  {
    const int totals[] = {0, 1, 255, 256, 257, 512, 513, HEADER_RAW_MAX};
    assert(HEADER_CHUNK_COUNT == 4 && HEADER_RAW_MAX == 960);
    for (unsigned t = 0; t < sizeof totals / sizeof totals[0]; t++) {
      int sum = 0;
      for (int i = 0; i < HEADER_CHUNK_COUNT; i++) {
        int c = HeaderList_chunkLen(totals[t], i);
        assert(c >= 0 && c <= HEADER_CHUNK_BYTES);
        if (c < HEADER_CHUNK_BYTES) { for (int j = i + 1; j < HEADER_CHUNK_COUNT; j++) { assert(HeaderList_chunkLen(totals[t], j) == 0); } }
        sum += c;
      }
      assert(sum == totals[t]);
    }
    assert(HeaderList_chunkLen(0, 0) == 0);
    assert(HeaderList_chunkLen(200, 0) == 200 && HeaderList_chunkLen(200, 1) == 0);
    assert(HeaderList_chunkLen(256, 0) == 256 && HeaderList_chunkLen(256, 1) == 0);
    assert(HeaderList_chunkLen(257, 0) == 256 && HeaderList_chunkLen(257, 1) == 1 && HeaderList_chunkLen(257, 2) == 0);
    assert(HeaderList_chunkLen(960, 0) == 256 && HeaderList_chunkLen(960, 1) == 256 && HeaderList_chunkLen(960, 2) == 256
           && HeaderList_chunkLen(960, 3) == 192);
    assert(HeaderList_chunkLen(960, 4) == 0 && HeaderList_chunkLen(960, -1) == 0);
  }

  return 0;
}
