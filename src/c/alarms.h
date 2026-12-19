// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <pebble.h>
#include "alarm_list.h"

/* The watch's alarm state: the WidgetAlarms records (alarm_list.h) the phone sent, persisted raw
   under ALARMS_PERSIST_KEY, sanitized against the parsed widget lists, and each record's active
   bit. Evaluated at every draw of the face (WidgetLayer_prepare), which every minute tick, phone
   data, battery, Bluetooth and health event ends in. The signals are applied by their consumers:
   the layer (placement, Highlight), the face (Border) and this module (Vibrate). */

#define ALARMS_PERSIST_KEY 328         // the first 25 of the 10-byte records (a persist item holds at most 256 bytes) ...
#define ALARMS_PERSIST_KEY2 329        // ... and the rest (up to 23 more)
#define ALARMS_V2_PERSIST_KEY 326      // the 8-byte records (one clear-after byte): read once, widened, then deleted
#define ALARMS_V1_PERSIST_KEY 324      // the 7-byte ones: likewise (clear after = Never)
#define ALARM_STATE_PERSIST_KEY 327    // the clear state (since / cleared) per signal set with a clear time

// Load the persisted records (call once at start, before the first layout).
void Alarms_init(void);
// A new WidgetAlarms payload (len 0 / NULL = no alarms): remembered and persisted when it changed.
// It takes effect at the next Alarms_sanitize (WidgetLayer_reload, which every list change ends in).
void Alarms_set(const uint8_t *bytes, int len);
// Re-derive the records from the raw bytes against the parsed lists (centre / left / right as
// alarm_list.h numbers them). An alarm already known with the same condition keeps its state; a
// new or changed one is seeded silently at its next evaluation (no vibration).
void Alarms_sanitize(const WidgetSlot *const lists[ALARM_LIST_COUNT], const int counts[ALARM_LIST_COUNT]);
// Evaluate every alarm; vibrate on the rising edge of one with the vibrate signal (not in quiet time).
void Alarms_evaluate(void);
// The alarm of a row (member 0 for a plain row, else the group member). *signals = its placement bits plus the signal bits (border / vibrate / highlight) of
// the signal sets that are active now (not cleared); *active = the placement's "alarm on" (the condition
// holds and a signal set with signals is not cleared; alarm_clear.h). False when the row has none.
bool Alarms_info(uint8_t list, uint8_t slot, uint8_t member, uint8_t *signals, bool *active);
// An active signal set carries the border signal.
bool Alarms_borderActive(void);
