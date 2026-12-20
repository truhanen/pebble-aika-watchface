// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "gfx.h"
#include <string.h>

static uint8_t s_raw[GFX_RAW_MAX];
static int s_raw_len;
static GfxRec s_rec[GFX_MAX_RECORDS];
static int s_count;

void Gfx_init(void) {
  s_raw_len = 0;
  s_count = 0;
  if (!persist_exists(GFX_PERSIST_KEY)) {
    if (persist_exists(GFX_PERSIST_KEY_OLD)) {   // an older version's records: one more byte each (the phone sends the real table on its next push)
      uint8_t old[GFX_MAX_RECORDS * GFX_OLD_RECORD_BYTES];
      int on = persist_get_size(GFX_PERSIST_KEY_OLD);
      if (on > (int)sizeof(old)) { on = (int)sizeof(old); }
      int got = persist_read_data(GFX_PERSIST_KEY_OLD, old, on);
      persist_delete(GFX_PERSIST_KEY_OLD);
      if (got > 0) {
        s_raw_len = GfxList_upgrade(old, got, s_raw, GFX_RAW_MAX);
        if (s_raw_len > 0) { persist_write_data(GFX_PERSIST_KEY, s_raw, s_raw_len); }
      }
    }
    return;
  }
  int n = persist_get_size(GFX_PERSIST_KEY);
  if (n > GFX_RAW_MAX) { n = GFX_RAW_MAX; }
  int got = persist_read_data(GFX_PERSIST_KEY, s_raw, n);
  if (got > 0) { s_raw_len = got; }
}

void Gfx_set(const uint8_t *bytes, int len) {
  if (!bytes || len < 0) { len = 0; }
  if (len > GFX_RAW_MAX) { len = GFX_RAW_MAX; }
  if (len == s_raw_len && memcmp(bytes ? bytes : s_raw, s_raw, (size_t)len) == 0) { return; }
  if (len > 0) { memcpy(s_raw, bytes, (size_t)len); }
  s_raw_len = len;
  APP_LOG(APP_LOG_LEVEL_INFO, "gfx: received %d bytes", len);
  if (len > 0) { persist_write_data(GFX_PERSIST_KEY, s_raw, len); }
  else if (persist_exists(GFX_PERSIST_KEY)) { persist_delete(GFX_PERSIST_KEY); }
}

void Gfx_sanitize(const WidgetSlot *const lists[GFX_LIST_COUNT], const int counts[GFX_LIST_COUNT]) {
  int n = GfxList_parse(s_raw, s_raw_len, s_rec, GFX_MAX_RECORDS);
  s_count = GfxList_sanitize(s_rec, n, lists, counts);
}

const GfxRec *Gfx_get(uint8_t list, uint8_t slot, uint8_t member) {
  return GfxList_find(s_rec, s_count, list, slot, member);
}
