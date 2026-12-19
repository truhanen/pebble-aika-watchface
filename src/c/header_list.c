// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "header_list.h"
#include <stddef.h>
#include <string.h>

bool HeaderList_validText(const uint8_t *s, int len) {
  int i = 0;
  while (i < len) {
    uint8_t c = s[i];
    int extra;
    if (c < 0x20 || c == 0x7F) { return false; }
    if (c < 0x80) { extra = 0; }
    else if (c >= 0xC2 && c <= 0xDF) { extra = 1; }
    else if (c >= 0xE0 && c <= 0xEF) { extra = 2; }
    else if (c >= 0xF0 && c <= 0xF4) { extra = 3; }
    else { return false; }
    if (extra > 0 && i + extra >= len) { return false; }   // truncated sequence
    for (int k = 1; k <= extra; k++) {
      if ((s[i + k] & 0xC0) != 0x80) { return false; }
    }
    i += 1 + extra;
  }
  return true;
}

int HeaderList_parse(const uint8_t *bytes, int len, HeaderRec *out, int max) {
  if (!bytes || !out || len < 0) { return 0; }
  if (max > HEADER_MAX_RECORDS) { max = HEADER_MAX_RECORDS; }
  int n = 0, off = 0;
  while (off + 4 <= len && n < max) {
    const uint8_t *r = bytes + off;
    int tl = r[3];
    if (tl < 1 || tl > HEADER_MAX_TEXT) { break; }   // the next record cannot be located
    if (off + 4 + tl > len) { break; }               // truncated trailing record
    off += 4 + tl;
    if (r[0] >= HEADER_LIST_COUNT || r[2] > HEADER_MAX_FONT || !HeaderList_validText(r + 4, tl)) { continue; }
    out[n].list = r[0];
    out[n].slot = (uint8_t)(r[1] & 0x0F);
    out[n].member = (uint8_t)(r[1] >> 4);
    out[n].font = r[2];
    memcpy(out[n].text, r + 4, (size_t)tl);
    out[n].text[tl] = '\0';
    n++;
  }
  return n;
}

const HeaderRec *HeaderList_find(const HeaderRec *recs, int count, uint8_t list, uint8_t slot, uint8_t member) {
  for (int i = 0; i < count; i++) {
    if (recs[i].list == list && recs[i].slot == slot && recs[i].member == member) { return &recs[i]; }
  }
  return NULL;
}

int HeaderList_sanitize(HeaderRec *recs, int count, const WidgetSlot *const lists[HEADER_LIST_COUNT],
                        const int counts[HEADER_LIST_COUNT]) {
  int n = 0;
  for (int i = 0; i < count; i++) {
    const HeaderRec *r = &recs[i];
    if (r->list >= HEADER_LIST_COUNT || !lists[r->list] || r->slot >= counts[r->list]) { continue; }
    const WidgetSlot *s = &lists[r->list][r->slot];
    if (r->member >= s->count || s->members[r->member] == 0) { continue; }   // past the group, or an Empty member
    if (HeaderList_find(recs, n, r->list, r->slot, r->member)) { continue; } // one header per widget
    recs[n] = *r;
    n++;
  }
  return n;
}

int HeaderList_chunkLen(int total, int idx) {
  if (idx < 0 || idx >= HEADER_CHUNK_COUNT || total <= 0) { return 0; }
  int rest = total - idx * HEADER_CHUNK_BYTES;
  if (rest <= 0) { return 0; }
  return rest < HEADER_CHUNK_BYTES ? rest : HEADER_CHUNK_BYTES;
}
