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

#define ALARMS_PERSIST_KEY 326         // the 8-byte records (clear-after byte); the 7-byte ones lived under 324
#define ALARMS_V1_PERSIST_KEY 324      // read once and converted (clear after = Never), then deleted
#define ALARM_RECORD_BYTES_V1 7
#define ALARM_STATE_PERSIST_KEY 327    // the clear state (since / cleared) of alarms with a clear time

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
// The alarm of a row: its signals and whether it is active now. False when the row has none.
bool Alarms_info(uint8_t list, uint8_t slot, uint8_t *signals, bool *active);
// An active alarm carries the border signal.
bool Alarms_borderActive(void);
