// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "headers.h"
#include <string.h>

static uint8_t s_raw[HEADER_RAW_MAX];
static int s_raw_len;
static HeaderRec s_rec[HEADER_MAX_RECORDS];
static int s_count;

static const uint32_t CHUNK_KEY[HEADER_CHUNK_COUNT] = {
  HEADERS_PERSIST_KEY, HEADERS_PERSIST_KEY2, HEADERS_PERSIST_KEY3, HEADERS_PERSIST_KEY4
};

// Chunks are concatenated on load. A device from before the split holds at most the 256 bytes of chunk 0
// (a larger write failed), which loads as it is.
void Headers_init(void) {
  s_raw_len = 0;
  s_count = 0;
  for (int i = 0; i < HEADER_CHUNK_COUNT; i++) {
    if (!persist_exists(CHUNK_KEY[i])) { break; }
    int n = persist_get_size(CHUNK_KEY[i]);
    if (n > HEADER_CHUNK_BYTES) { n = HEADER_CHUNK_BYTES; }
    if (n > HEADER_RAW_MAX - s_raw_len) { n = HEADER_RAW_MAX - s_raw_len; }
    int got = persist_read_data(CHUNK_KEY[i], s_raw + s_raw_len, n);
    if (got <= 0) { break; }
    s_raw_len += got;
    if (got < HEADER_CHUNK_BYTES) { break; }
  }
}

static void write_raw(void) {
  for (int i = 0; i < HEADER_CHUNK_COUNT; i++) {
    int n = HeaderList_chunkLen(s_raw_len, i);
    if (n > 0) { persist_write_data(CHUNK_KEY[i], s_raw + i * HEADER_CHUNK_BYTES, n); }
    else if (persist_exists(CHUNK_KEY[i])) { persist_delete(CHUNK_KEY[i]); }
  }
}

void Headers_set(const uint8_t *bytes, int len) {
  if (!bytes || len < 0) { len = 0; }
  if (len > HEADER_RAW_MAX) { len = HEADER_RAW_MAX; }
  if (len == s_raw_len && memcmp(bytes ? bytes : s_raw, s_raw, (size_t)len) == 0) { return; }
  if (len > 0) { memcpy(s_raw, bytes, (size_t)len); }
  s_raw_len = len;
  APP_LOG(APP_LOG_LEVEL_INFO, "headers: received %d bytes", len);
  write_raw();
}

void Headers_sanitize(const WidgetSlot *const lists[HEADER_LIST_COUNT], const int counts[HEADER_LIST_COUNT]) {
  int n = HeaderList_parse(s_raw, s_raw_len, s_rec, HEADER_MAX_RECORDS);
  s_count = HeaderList_sanitize(s_rec, n, lists, counts);
}

const HeaderRec *Headers_get(uint8_t list, uint8_t slot, uint8_t member) {
  return HeaderList_find(s_rec, s_count, list, slot, member);
}
