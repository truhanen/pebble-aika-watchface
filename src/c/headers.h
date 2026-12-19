// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <pebble.h>
#include "header_list.h"

/* The watch's widget headers: the WidgetHeaders records (header_list.h) the phone sent, persisted raw
   under HEADERS_PERSIST_KEY and sanitized against the parsed widget lists. A header is the small text
   above a widget's value (docs/widget_contract.md); the layer lays it out and draws it. */

#define HEADERS_PERSIST_KEY 325        // chunk 0: the first 256 bytes of the raw records (a persist value holds at most 256) ...
#define HEADERS_PERSIST_KEY2 362       // ... chunk 1 (bytes 256..511)
#define HEADERS_PERSIST_KEY3 363       // ... chunk 2
#define HEADERS_PERSIST_KEY4 364       // ... chunk 3 (up to HEADER_RAW_MAX = 960 bytes in all)

// Load the persisted records (call once at start, before the first layout).
void Headers_init(void);
// A new WidgetHeaders payload (len 0 / NULL = no headers): remembered and persisted when it changed.
// It takes effect at the next Headers_sanitize (WidgetLayer_reload, which every list change ends in).
void Headers_set(const uint8_t *bytes, int len);
// Re-derive the records from the raw bytes against the parsed lists (centre / left / right as
// alarm_list.h numbers them).
void Headers_sanitize(const WidgetSlot *const lists[HEADER_LIST_COUNT], const int counts[HEADER_LIST_COUNT]);
// The header of a row (list as alarm_list.h numbers them, slot index in that list), or NULL.
const HeaderRec *Headers_get(uint8_t list, uint8_t slot, uint8_t member);
