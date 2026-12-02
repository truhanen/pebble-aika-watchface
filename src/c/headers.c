// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
#include "headers.h"
#include <string.h>

static uint8_t s_raw[HEADER_RAW_MAX];
static int s_raw_len;
static HeaderRec s_rec[HEADER_MAX_RECORDS];
static int s_count;

void Headers_init(void) {
  s_raw_len = 0;
  s_count = 0;
  if (persist_exists(HEADERS_PERSIST_KEY)) {
    int n = persist_get_size(HEADERS_PERSIST_KEY);
    if (n > HEADER_RAW_MAX) { n = HEADER_RAW_MAX; }
    s_raw_len = persist_read_data(HEADERS_PERSIST_KEY, s_raw, n);
    if (s_raw_len < 0) { s_raw_len = 0; }
  }
}

void Headers_set(const uint8_t *bytes, int len) {
  if (!bytes || len < 0) { len = 0; }
  if (len > HEADER_RAW_MAX) { len = HEADER_RAW_MAX; }
  if (len == s_raw_len && memcmp(bytes ? bytes : s_raw, s_raw, (size_t)len) == 0) { return; }
  if (len > 0) { memcpy(s_raw, bytes, (size_t)len); }
  s_raw_len = len;
  APP_LOG(APP_LOG_LEVEL_INFO, "headers: received %d bytes", len);
  if (len > 0) { persist_write_data(HEADERS_PERSIST_KEY, s_raw, len); } else { persist_delete(HEADERS_PERSIST_KEY); }
}

void Headers_sanitize(const WidgetSlot *const lists[HEADER_LIST_COUNT], const int counts[HEADER_LIST_COUNT]) {
  int n = HeaderList_parse(s_raw, s_raw_len, s_rec, HEADER_MAX_RECORDS);
  s_count = HeaderList_sanitize(s_rec, n, lists, counts);
}

const HeaderRec *Headers_get(uint8_t list, uint8_t slot) {
  return HeaderList_find(s_rec, s_count, list, slot);
}
