// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>

/* Widget-list payload v2 (docs/widget_contract.md), shared by the watch (settings /
   messaging / widget layer) and host-compiled for tests/test_widget_list.c. Pebble-free
   (stdint/stdbool only).

   A "list" is a byte array; each slot is either ONE plain widget, 2 bytes
   `id, flags`, or a rotating group: WIDGET_ROTATING_MARKER, count, interval_code,
   then count x (id, flags). flags: bits 0-4 font index (31 = the position's default),
   bit 5 no identifier (NONE), bit 6 the unit as identifier (UNIT; neither bit = ICON,
   both bits = invalid, read as NONE), bit 7 ICONONLY (valid on the widgets with an icon beside a
   value, WidgetList_iconOnlyId: draws just that icon; it dominates bits 5/6; cleared on every other id). */

// Numeric mirrors -- keep in sync with src/c/widgets.h (MAX_WIDGET_TYPE), src/ts/widget_list_payload.ts.
#define WL_MAX_WIDGET_TYPE   45    // DATE_WKDAY_D; ids above it (46..143, 176..255) are unused; 39..44 inside the range are retired
#define WL_RETIRED_TUYA_LEDS_ID 23 // the old Tuya LEDs widget (Tuya support removed; 128..143 retired too)
#define WL_RETIRED_BATTERY_PCT_ID  39   // the short-lived separate Battery % widget (2 in unit mode replaces it)
#define WL_RETIRED_RAIN_FIRST_ID   40   // 40..44: the max-rain weather windows
#define WL_RETIRED_RAIN_LAST_ID    44
#define WL_RETIRED_DATE_ID   4     // the old DATE widget, replaced by 26..34
// Retired with the move of electricity, crypto and currency into Aika's own phone plugin (their
// successors are plugin rows with Aika's uuid; the phone migrates saved lists, the watch drops
// these ids): 14, 15, 16, 17, 18, 19 inside the range, 200..222 above it.
#define WL_RETIRED_ELEC_PRICE_ID  14
#define WL_RETIRED_CRYPTO_FIRST_ID 15   // 15, 16, 17 (legacy crypto ids)
#define WL_RETIRED_CRYPTO_LAST_ID  17
#define WL_RETIRED_ELEC_NEXT_ID   18
#define WL_RETIRED_ELEC_CHEAPEST_ID 19
#define WL_PLUGIN_WID_BASE   144   // src/c/plugin.h (PLUGIN_WID_BASE / PLUGIN_SLOT_COUNT)
#define WL_MAX_PLUGINS       32

#define WIDGET_ROTATING_MARKER 0xFF
#define MAX_GROUP_MEMBERS      6
#define MAX_WIDGET_SLOTS       16

#define WL_FLAG_FONT_MASK   0x1F
#define WL_FLAG_NONE        0x20   // identifier hidden
#define WL_FLAG_UNIT        0x40   // identifier is the unit
#define WL_FLAG_ICONONLY    0x80   // the icon alone
// Retired with the built-in weather (their successors are plugin rows of the phone's Weather plugin;
// the phone migrates saved lists, the watch just drops these ids): 7, 8, 13, 37 inside the range, 40..44 above it.
#define WL_RETIRED_WEATHER_CURRENT_ID  7
#define WL_RETIRED_WEATHER_FORECAST_ID 8
#define WL_RETIRED_WEATHER_UV_ID       13
#define WL_RETIRED_WEATHER_ICON_ID     37
#define WL_LEGACY_BATTERY_ICON_ID 36   // retired: read as BATTERY_METER (2) + WL_FLAG_ICONONLY
#define WL_BATTERY_METER_ID   2
#define WL_FONT_MAX         16     // highest font index (widget_fonts.h)
#define WL_FONT_POS_DEFAULT 31     // "use the position's default font"

// The font bits of a flags byte as the layer should use them: 0..WL_FONT_MAX, or
// WL_FONT_POS_DEFAULT for 31 and for anything out of range.
uint8_t WidgetList_flagFont(uint8_t flags);

// What stands beside a widget's value: its icon, its unit, or nothing.
typedef enum { WL_IDENT_ICON = 0, WL_IDENT_UNIT = 1, WL_IDENT_NONE = 2, WL_IDENT_ICONONLY = 3 } WlIdent;
// The identifier mode of a flags byte; both bits set (invalid) reads as NONE.
WlIdent WidgetList_flagIdent(uint8_t flags);
// The mode a widget really shows: `requested` if the widget has it, else the fallback
// UNIT -> ICON -> NONE or ICON -> UNIT -> NONE (NONE is always available).
WlIdent WidgetList_resolveIdent(WlIdent requested, bool has_icon, bool has_unit);
// A flags byte in canonical form: out-of-range font -> 31, both identifier bits ->
// NONE; ICONONLY (bit 7) is kept and then the only identifier bit.
uint8_t WidgetList_cleanFlags(uint8_t flags);
// Canonical (id, flags) of a list entry: the legacy id 36 becomes id 2 + ICONONLY (font
// kept, NONE/UNIT dropped); ICONONLY on an id that does not support it is cleared.
void WidgetList_canonical(uint8_t *id, uint8_t *flags);
// True for the widgets that offer ICONONLY: every one with an icon beside a value
// (2, 9, 10, 12, 20..22, 24, 25) and every plugin slot (144..175: a value slot with an icon
// property shows V+icon, the watch decides by the bitmap's presence at draw time; an icon-only
// slot is icon-only already and ignores the bit). The icon-only widgets (1, 38) do not. Mirrored in ICONLY_IDS of
// src/ts/widget_options.ts and widget_list_payload.ts.
bool WidgetList_iconOnlyId(uint8_t id);

typedef struct {
  uint8_t members[MAX_GROUP_MEMBERS];   // widget ids
  uint8_t flags[MAX_GROUP_MEMBERS];     // canonical flags of each member
  uint8_t count;          // 1 = plain slot; 2..MAX_GROUP_MEMBERS = rotating
  uint8_t interval_code;  // 0..5, meaningful only when count > 1
} WidgetSlot;

// Drawable id: a normal type 0..WL_MAX_WIDGET_TYPE (not a retired one) or a plugin wid. EMPTY(0) draws nothing but is a real slot (it reserves the ink
// height of its font), so lists keep it.
bool WidgetList_isDrawableId(uint8_t id);

// interval_code 0..5 -> seconds {5,10,30,60,120,300}; any other code -> 60.
int WidgetList_intervalSeconds(uint8_t code);

// Clean a list IN PLACE to canonical form: drop non-drawable ids and members, clean
// flags, clamp interval_code, degrade a group with <2 valid members to a plain slot (or
// drop it), drop a truncated trailing slot, keep at most maxSlots slots (a group counts
// as one). Reads at most min(len, maxBytes) bytes. Returns the new byte length
// (<= maxBytes).
int WidgetList_sanitize(uint8_t *bytes, int len, int maxBytes, int maxSlots);

// Parse a list into WidgetSlot[] (same rules as sanitize, so a sanitized list parses
// to itself). Returns slot count (<= maxSlots).
int WidgetList_parse(const uint8_t *bytes, int len, WidgetSlot *out, int maxSlots);

// Invoke cb(id, ctx) for every underlying drawable widget id (group members + plain
// ids).
void WidgetList_forEachId(const uint8_t *bytes, int len,
                          void (*cb)(uint8_t id, void *ctx), void *ctx);

// Shortest sub-minute (5/10/30 s) rotation interval present, or 0 if none.
int WidgetList_minSubMinuteIntervalSec(const uint8_t *bytes, int len);

// Index of the member a slot shows at the given seconds-of-day. count<=1 -> 0.
int WidgetSlot_activeIndex(const WidgetSlot *slot, int secondsOfDay);

// Resolve where the auto-battery / disconnect-icon fallback goes in a column.
//   count        configured slots in the chosen column
//   visibleCount how many fully fit (0..count)
//   appendFits   true iff all `count` slots fit AND one more (the fallback) also
//                fits AND there is array room for it (caller computes)
//   position     raw 1-based setting; clamped to [1, count+1] internally
// On return: *outAppend==true  -> add a NEW slot at *outIndex (== count);
//            *outAppend==false -> overwrite existing slot *outIndex.
// Safety net: a non-fitting append, or a replace target below the fold, lands on
// the last VISIBLE slot so the warning is always drawn.
void WidgetList_fallbackPlace(int count, int visibleCount, bool appendFits,
                              int position, int *outIndex, bool *outAppend);
