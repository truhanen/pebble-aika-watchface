// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <pebble.h>
#include "unit_list.h"

/* The watch's custom unit texts: the WidgetUnits records (unit_list.h) the phone sent, persisted raw in chunks under
   UNITS_PERSIST_KEY.. and sanitized against the parsed widget lists. A record replaces a native widget's own unit
   (Beside value = Unit), or gives a Side by side group its one unit at the end; the layer reads it per row. */

// Persist values of at most 256 bytes, UNIT_CHUNK_COUNT (3) of them. Persist keys in use: 4, 100, 314/315, 319, 320..324,
// 325 + 362..364 (headers), 326..329 (alarms), 330..361 (plugin icons), 365 (gfx), 366 (reveal); 370 is the next free one.
#define UNITS_PERSIST_KEY  367   // chunk 0: the first 256 bytes of the raw records ...
#define UNITS_PERSIST_KEY2 368   // ... chunk 1 (bytes 256..511)
#define UNITS_PERSIST_KEY3 369   // ... chunk 2 (up to UNIT_RAW_MAX = 672 bytes in all)

// Load the persisted records (call once at start, before the first layout).
void Units_init(void);
// A new WidgetUnits payload (len 0 / NULL = none): remembered and persisted when it changed. It takes effect at the
// next Units_sanitize (WidgetLayer_reload, which every list change ends in).
void Units_set(const uint8_t *bytes, int len);
void Units_sanitize(const WidgetSlot *const lists[UNIT_LIST_COUNT], const int counts[UNIT_LIST_COUNT]);
// The custom unit text of a row (list as alarm_list.h numbers them, slot index in that list, member), or NULL = the
// widget's own. member UNIT_GROUP_MEMBER = the unit of a Side by side group.
const char *Units_get(uint8_t list, uint8_t slot, uint8_t member);
