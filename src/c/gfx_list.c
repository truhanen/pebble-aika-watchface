// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "gfx_list.h"
#include <stddef.h>

static int32_t read_i32(const uint8_t *p) {
  return (int32_t)((uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24));
}

int GfxList_parse(const uint8_t *bytes, int len, GfxRec *out, int max) {
  if (!bytes || !out || len < 0) { return 0; }
  if (max > GFX_MAX_RECORDS) { max = GFX_MAX_RECORDS; }
  int n = 0;
  for (int off = 0; off + GFX_RECORD_BYTES <= len && n < max; off += GFX_RECORD_BYTES) {
    const uint8_t *r = bytes + off;
    if (r[0] >= GFX_LIST_COUNT || (r[2] != GFX_KIND_BAR && r[2] != GFX_KIND_GRAPH && r[2] != GFX_KIND_ICON)) { continue; }
    out[n].list = r[0];
    out[n].slot = (uint8_t)(r[1] & 0x0F);
    out[n].member = (uint8_t)(r[1] >> 4);
    out[n].kind = r[2];
    out[n].flags = (uint8_t)(r[3] & (GFX_FLAG_HORIZONTAL | GFX_FLAG_BATTERY
        | (r[2] == GFX_KIND_GRAPH ? (GFX_FLAG_TICKS_V | GFX_FLAG_TICKS_T) : 0)));
    out[n].width = r[4];
    out[n].len = r[5];
    out[n].min_milli = read_i32(r + 6);
    out[n].max_milli = read_i32(r + 10);
    n++;
  }
  return n;
}

int GfxList_upgrade(const uint8_t *old_bytes, int old_len, uint8_t *out, int outmax) {
  if (!old_bytes || !out || old_len < 0) { return 0; }
  int n = 0;
  for (int off = 0; off + GFX_OLD_RECORD_BYTES <= old_len && n + GFX_RECORD_BYTES <= outmax; off += GFX_OLD_RECORD_BYTES) {
    const uint8_t *r = old_bytes + off;
    for (int i = 0; i < 5; i++) { out[n + i] = r[i]; }
    out[n + 5] = 0;
    for (int i = 5; i < GFX_OLD_RECORD_BYTES; i++) { out[n + i + 1] = r[i]; }
    n += GFX_RECORD_BYTES;
  }
  return n;
}

const GfxRec *GfxList_find(const GfxRec *recs, int count, uint8_t list, uint8_t slot, uint8_t member) {
  for (int i = 0; i < count; i++) {
    if (recs[i].list == list && recs[i].slot == slot && recs[i].member == member) { return &recs[i]; }
  }
  return NULL;
}

int GfxList_sanitize(GfxRec *recs, int count, const WidgetSlot *const lists[GFX_LIST_COUNT],
                     const int counts[GFX_LIST_COUNT]) {
  int n = 0;
  for (int i = 0; i < count; i++) {
    const GfxRec *r = &recs[i];
    if (r->list >= GFX_LIST_COUNT || !lists[r->list] || r->slot >= counts[r->list]) { continue; }
    const WidgetSlot *s = &lists[r->list][r->slot];
    if (r->member >= s->count || s->members[r->member] == 0) { continue; }   // past the group, or an Empty member
    if (GfxList_find(recs, n, r->list, r->slot, r->member)) { continue; }    // one record per widget
    recs[n] = *r;
    n++;
  }
  return n;
}
