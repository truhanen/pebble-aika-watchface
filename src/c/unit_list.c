// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "unit_list.h"
#include "header_list.h"
#include <stddef.h>
#include <string.h>

int UnitList_parse(const uint8_t *bytes, int len, UnitRec *out, int max) {
  if (!bytes || !out || len < 0) { return 0; }
  if (max > UNIT_MAX_RECORDS) { max = UNIT_MAX_RECORDS; }
  int n = 0, off = 0;
  while (off + UNIT_HEAD_BYTES <= len && n < max) {
    const uint8_t *r = bytes + off;
    int tl = r[2];
    if (tl < 1 || tl > UNIT_MAX_TEXT) { break; }   // the next record cannot be located
    if (off + UNIT_HEAD_BYTES + tl > len) { break; }   // truncated trailing record
    off += UNIT_HEAD_BYTES + tl;
    if (r[0] >= UNIT_LIST_COUNT || !HeaderList_validText(r + UNIT_HEAD_BYTES, tl)) { continue; }
    out[n].list = r[0];
    out[n].slot = (uint8_t)(r[1] & 0x0F);
    out[n].member = (uint8_t)(r[1] >> 4);
    memcpy(out[n].text, r + UNIT_HEAD_BYTES, (size_t)tl);
    out[n].text[tl] = '\0';
    n++;
  }
  return n;
}

const UnitRec *UnitList_find(const UnitRec *recs, int count, uint8_t list, uint8_t slot, uint8_t member) {
  for (int i = 0; i < count; i++) {
    if (recs[i].list == list && recs[i].slot == slot && recs[i].member == member) { return &recs[i]; }
  }
  return NULL;
}

int UnitList_sanitize(UnitRec *recs, int count, const WidgetSlot *const lists[UNIT_LIST_COUNT],
                      const int counts[UNIT_LIST_COUNT]) {
  int n = 0;
  for (int i = 0; i < count; i++) {
    const UnitRec *r = &recs[i];
    if (r->list >= UNIT_LIST_COUNT || !lists[r->list] || r->slot >= counts[r->list]) { continue; }
    const WidgetSlot *s = &lists[r->list][r->slot];
    if (r->member == UNIT_GROUP_MEMBER) {
      if (s->count < 2 || s->type != WL_GROUP_HSTACK) { continue; }   // only a Side by side group has a unit of its own
    } else if (r->member >= s->count || s->members[r->member] == 0) { continue; }   // past the group, or an Empty member
    if (UnitList_find(recs, n, r->list, r->slot, r->member)) { continue; }   // one unit per widget
    recs[n] = *r;
    n++;
  }
  return n;
}

int UnitList_chunkLen(int total, int idx) {
  if (idx < 0 || idx >= UNIT_CHUNK_COUNT || total <= 0) { return 0; }
  int rest = total - idx * UNIT_CHUNK_BYTES;
  if (rest <= 0) { return 0; }
  return rest < UNIT_CHUNK_BYTES ? rest : UNIT_CHUNK_BYTES;
}
