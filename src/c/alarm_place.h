// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdint.h>
#include <stdbool.h>

/* The placement of the alarmed widgets of one column (Always / Blank / Hidden), as a pure function of the slots'
   placement + alarm state. Pebble-free (host-tested by tests/test_alarm_place.c); widget_layer.c turns the result
   into the layout.

   Rules, per slot i:
   - Always: drawn (AP_OWN).
   - Blank: active -> drawn, else AP_BLANK (keeps its space, draws nothing).
   - Hidden: active -> drawn in its own slot, else AP_NONE (no space; the column re-flows).
   - The retired "Replaces above" (0x14, ALARM_PLACE_REPLACE) reads as Hidden; the phone migrates such rows into a
     "first" group (docs/widget_contract.md), which is how a widget now takes the place of another. */

#define AP_MAX_SLOTS 16

typedef enum {
  AP_NONE = 0,      // takes no space
  AP_BLANK,         // keeps its space, draws nothing
  AP_OWN            // draws its own widget in its own slot
} ApKind;

typedef struct { uint8_t place; bool active; } ApIn;      // place: an ALARM_PLACE_* value
typedef struct { uint8_t kind; } ApOut;

// `n` <= AP_MAX_SLOTS slots in column order.
void AlarmPlace_resolve(const ApIn *in, int n, ApOut *out);
