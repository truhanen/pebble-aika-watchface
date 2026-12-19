// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "reveal_list.h"
#include <stddef.h>

int RevealList_parse(const uint8_t *bytes, int len, RevealRec *out, int max) {
  if (!bytes || !out || len < 0) { return 0; }
  if (max > REVEAL_MAX_RECORDS) { max = REVEAL_MAX_RECORDS; }
  int n = 0;
  for (int off = 0; off + REVEAL_RECORD_BYTES <= len && n < max; off += REVEAL_RECORD_BYTES) {
    const uint8_t *r = bytes + off;
    uint8_t mask = (uint8_t)(r[2] & (REVEAL_UNIT | REVEAL_HEADER));
    if (r[0] >= REVEAL_LIST_COUNT || mask == 0) { continue; }
    out[n].list = r[0];
    out[n].slot = (uint8_t)(r[1] & 0x0F);
    out[n].member = (uint8_t)(r[1] >> 4);
    out[n].mask = mask;
    n++;
  }
  return n;
}

const RevealRec *RevealList_find(const RevealRec *recs, int count, uint8_t list, uint8_t slot, uint8_t member) {
  for (int i = 0; i < count; i++) {
    if (recs[i].list == list && recs[i].slot == slot && recs[i].member == member) { return &recs[i]; }
  }
  return NULL;
}

int RevealList_sanitize(RevealRec *recs, int count, const WidgetSlot *const lists[REVEAL_LIST_COUNT],
                        const int counts[REVEAL_LIST_COUNT]) {
  int n = 0;
  for (int i = 0; i < count; i++) {
    const RevealRec *r = &recs[i];
    if (r->list >= REVEAL_LIST_COUNT || !lists[r->list] || r->slot >= counts[r->list]) { continue; }
    const WidgetSlot *s = &lists[r->list][r->slot];
    if (r->member >= s->count || s->members[r->member] == 0) { continue; }   // past the group, or an Empty member
    if (RevealList_find(recs, n, r->list, r->slot, r->member)) { continue; }  // one record per widget
    recs[n] = *r;
    n++;
  }
  return n;
}
