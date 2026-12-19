// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <pebble.h>
#include "reveal_list.h"

/* Show units and headers when you wake the watch. The per-row table (WidgetReveal records, reveal_list.h) the phone sent,
   persisted raw under REVEAL_PERSIST_KEY and sanitized against the parsed widget lists, and the running reveal (reveal_calc.h):
   it runs while the backlight is on (Reveal_backlight) and ends when it turns fully off; a tap (a shake, the accelerometer tap)
   reveals for RV_TAP_MS for a light that stays off, another tap restarts that timer, a tap while lit changes nothing. The layer
   decides per unit / header what to draw (reveal_calc.h). */

// One persist value (REVEAL_RAW_MAX = 192 bytes, at most 256). Persist keys in use: 4, 100, 319, 320..324, 325 + 362..364
// (headers), 326..329 (alarms), 330..361 (plugin icons), 365 (gfx), 367..369 (units); 370 is the next free one.
#define REVEAL_PERSIST_KEY 366

// Load the persisted records (call once at start, before the first layout).
void Reveal_init(void);
// A new WidgetReveal payload (len 0 / NULL = none): remembered and persisted when it changed. It takes effect at the
// next Reveal_sanitize (WidgetLayer_reload).
void Reveal_set(const uint8_t *bytes, int len);
void Reveal_sanitize(const WidgetSlot *const lists[REVEAL_LIST_COUNT], const int counts[REVEAL_LIST_COUNT]);
// The REVEAL_* mask of a row (list as alarm_list.h numbers them, slot index in that list, member), 0 = none.
uint8_t Reveal_mask(uint8_t list, uint8_t slot, uint8_t member);

// A tap (shake): start the RV_TAP_MS reveal, or extend a running one (the timer restarts); nothing while the backlight is on.
void Reveal_trigger(void);
// The backlight turned on / fully off (backlight_service): the reveal follows; repaints the face.
void Reveal_backlight(bool on);
// The backlight state at subscribe time (light_is_on), without a repaint.
void Reveal_setLit(bool lit);
// Is a reveal running?
bool Reveal_active(void);
// Stop the timer (the app closes).
void Reveal_deinit(void);
