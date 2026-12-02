// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
#pragma once
#include <stdint.h>
#include <stdbool.h>

/* The placement of the alarmed widgets of one column (Always / Blank / Hidden / Replaces above), as a
   pure function of the slots' placement + alarm state and the minute of the day. Pebble-free
   (host-tested by tests/test_alarm_place.c); widget_layer.c turns the result into the layout.

   Rules, per slot i (top-down):
   - Always: drawn (AP_OWN).
   - Blank: active -> drawn, else AP_BLANK (keeps its space, draws nothing).
   - Hidden: active -> drawn in its own slot, else AP_NONE (no space; the column re-flows).
   - Replace: inactive -> AP_NONE. Active -> drawn in the slot of its TARGET: the nearest preceding slot
     whose placement is not Replace and that is not (Hidden and inactive) -- those take no space, so the
     search goes on upwards. A Blank-inactive target is valid (its blank slot is used). No target (first in
     the column) -> acts as Hidden: AP_OWN.
   - Several active replacers with the same target rotate: the one with index (minute_of_day % n) in
     top-down order is drawn (target slot = AP_REPLACER, from = that slot); the others are AP_NONE, and so
     is the replacer's own slot. The target's own widget is not drawn while a replacer is shown there. */

#define AP_MAX_SLOTS 16

typedef enum {
  AP_NONE = 0,      // takes no space
  AP_BLANK,         // keeps its space, draws nothing
  AP_OWN,           // draws its own widget in its own slot
  AP_REPLACER       // draws the widget of slot `from` here
} ApKind;

typedef struct { uint8_t place; bool active; } ApIn;      // place: an ALARM_PLACE_* value
typedef struct { uint8_t kind; int8_t from; } ApOut;      // from: the replacer's slot for AP_REPLACER, else -1

// `n` <= AP_MAX_SLOTS slots in column order.
void AlarmPlace_resolve(const ApIn *in, int n, int minute_of_day, ApOut *out);
