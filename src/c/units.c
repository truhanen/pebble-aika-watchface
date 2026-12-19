// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "units.h"
#include <string.h>

static uint8_t s_raw[UNIT_RAW_MAX];
static int s_raw_len;
static UnitRec s_rec[UNIT_MAX_RECORDS];
static int s_count;

static const uint32_t CHUNK_KEY[UNIT_CHUNK_COUNT] = { UNITS_PERSIST_KEY, UNITS_PERSIST_KEY2, UNITS_PERSIST_KEY3 };

// Chunks are concatenated on load (the headers' scheme).
void Units_init(void) {
  s_raw_len = 0;
  s_count = 0;
  for (int i = 0; i < UNIT_CHUNK_COUNT; i++) {
    if (!persist_exists(CHUNK_KEY[i])) { break; }
    int n = persist_get_size(CHUNK_KEY[i]);
    if (n > UNIT_CHUNK_BYTES) { n = UNIT_CHUNK_BYTES; }
    if (n > UNIT_RAW_MAX - s_raw_len) { n = UNIT_RAW_MAX - s_raw_len; }
    int got = persist_read_data(CHUNK_KEY[i], s_raw + s_raw_len, n);
    if (got <= 0) { break; }
    s_raw_len += got;
    if (got < UNIT_CHUNK_BYTES) { break; }
  }
}

static void write_raw(void) {
  for (int i = 0; i < UNIT_CHUNK_COUNT; i++) {
    int n = UnitList_chunkLen(s_raw_len, i);
    if (n > 0) { persist_write_data(CHUNK_KEY[i], s_raw + i * UNIT_CHUNK_BYTES, n); }
    else if (persist_exists(CHUNK_KEY[i])) { persist_delete(CHUNK_KEY[i]); }
  }
}

void Units_set(const uint8_t *bytes, int len) {
  if (!bytes || len < 0) { len = 0; }
  if (len > UNIT_RAW_MAX) { len = UNIT_RAW_MAX; }
  if (len == s_raw_len && memcmp(bytes ? bytes : s_raw, s_raw, (size_t)len) == 0) { return; }
  if (len > 0) { memcpy(s_raw, bytes, (size_t)len); }
  s_raw_len = len;
  APP_LOG(APP_LOG_LEVEL_INFO, "units: received %d bytes", len);
  write_raw();
}

void Units_sanitize(const WidgetSlot *const lists[UNIT_LIST_COUNT], const int counts[UNIT_LIST_COUNT]) {
  int n = UnitList_parse(s_raw, s_raw_len, s_rec, UNIT_MAX_RECORDS);
  s_count = UnitList_sanitize(s_rec, n, lists, counts);
}

const char *Units_get(uint8_t list, uint8_t slot, uint8_t member) {
  const UnitRec *r = UnitList_find(s_rec, s_count, list, slot, member);
  return r ? r->text : NULL;
}
