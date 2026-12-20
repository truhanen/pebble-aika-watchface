// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <pebble.h>
#include "gfx_list.h"

/* The watch's per-row graphics table: the WidgetGfx records (gfx_list.h) the phone sent, persisted raw under
   GFX_PERSIST_KEY and sanitized against the parsed widget lists. A record turns a row's number into a bar (or a
   line graph); the layer lays it out and draws it. */

// One persist value (GFX_RAW_MAX = 224 bytes, at most 256). Persist keys in use: 4, 100, 314/315, 319, 320..324,
// 325 + 362..364 (headers), 326..329 (alarms), 330..361 (plugin icons); 365 (the old 13-byte table) and 370 (the table now) are the ones of this module.
#define GFX_PERSIST_KEY 370
// The table of the versions with 13-byte records (no bar length): read once at start (GfxList_upgrade), moved to GFX_PERSIST_KEY and deleted.
#define GFX_PERSIST_KEY_OLD 365

// Load the persisted records (call once at start, before the first layout).
void Gfx_init(void);
// A new WidgetGfx payload (len 0 / NULL = none): remembered and persisted when it changed. It takes effect at
// the next Gfx_sanitize (WidgetLayer_reload, which every list change ends in).
void Gfx_set(const uint8_t *bytes, int len);
// Re-derive the records from the raw bytes against the parsed lists (centre / left / right as alarm_list.h numbers
// them).
void Gfx_sanitize(const WidgetSlot *const lists[GFX_LIST_COUNT], const int counts[GFX_LIST_COUNT]);
// The graphics record of a row (list as alarm_list.h numbers them, slot index in that list, member), or NULL.
const GfxRec *Gfx_get(uint8_t list, uint8_t slot, uint8_t member);
