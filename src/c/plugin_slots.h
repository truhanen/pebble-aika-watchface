// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

#pragma once
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>

// Value/unit slot table for the plugin-sourced widgets (ids 144..175). Pebble-free so
// it host-compiles for tests/test_plugin_slots.c; plugin.c adds persistence.
// Timestamps (the plugin `timestamp` shape) are NOT formatted by the phone: the value of such a
// slot is "T" + the epoch seconds (e.g. "T1781787680", at most 11 bytes) and the watch formats it
// at draw time in the local time zone with the watch's own 12 / 24 h style (PluginTime_format).
// Wire format (src/ts/plugins_parse.ts): "slot<US>value<US>unit<US>icon<US>slot..." (US =
// 0x1f), five fields per record; icon is "1" when a bitmap accompanies the slot, else "0"; the
// 5th field is the raw reading as a plain decimal ("18.3", "-4", "1" / "0" for a boolean), empty when
// the slot has none (a text / icon / timestamp / no-data slot), used by the alarms (alarm_calc.h).
// A record that ends after its 4th field (no 5th delimiter) simply has no raw.
// A value of exactly "@" (PLUGIN_ICON_MARK) makes the slot an icon slot (kind
// PLUGIN_KIND_ICON, always hasIcon); a NUMBER slot with icon "1" is a value+icon slot (the
// plugin value of an item plus the item's icon property). Bitmaps arrive in separate messages.
#define PLUGIN_SLOT_COUNT 32
#define PLUGIN_VALUE_LEN  12   // up to 11 bytes + NUL
#define PLUGIN_UNIT_LEN   12   // up to 11 bytes + NUL (UTF-8, e.g. "\xc2\xb0" "C")

#define PLUGIN_KIND_NUMBER 0
#define PLUGIN_KIND_ICON   1
#define PLUGIN_KIND_TIME   2     // a timestamp: the value is "T<epoch seconds>", formatted at draw time
#define PLUGIN_KIND_DATE   3     // an all-day date: the value is "D<id><yyyymmdd>" (date_format.h), formatted at draw time
#define PLUGIN_ICON_MARK   "@"
#define PLUGIN_TIME_MARK   'T'   // "T<epoch>": a later day shows weekday + time (the default)
#define PLUGIN_TIME_MARK_PLUS 'U' // "U<epoch>": a later day shows "H:MM+"
                                  // 'a'..'r' + <epoch>: a later day shows date + time; the marks of PLUGIN_TIME_DATE_ONLY_MARKS
                                  // + <epoch>: the date alone. The position is the index of the DATE widget id in
                                  // 26..34, 45..53 (date_format.h): a / A = 26 ... i / J = 34, j / K = 45 ... r / S = 53.
                                  // One byte, so a 10-digit epoch fits 11. Uppercase skips D (all-day "D<id><date>"), T and U.
#define PLUGIN_TIME_DATE_COUNT 18
#define PLUGIN_TIME_DATE_ONLY_MARKS "ABCEFGHIJKLMNOPQRS"   // 18 marks, in the order of the ids
#define PLUGIN_TIME_WEEKDAY 0
#define PLUGIN_TIME_PLUS    1     // (other modes: a DATE widget id 26..34, 45..53, | PLUGIN_TIME_DATE_ONLY for the date alone)
#define PLUGIN_TIME_DATE_ONLY 0x100

typedef struct {
  char    value[PLUGIN_VALUE_LEN];
  char    unit[PLUGIN_UNIT_LEN];
  uint8_t has;                 // 1 once the phone has sent this slot (even as "--")
  uint8_t kind;                // PLUGIN_KIND_*
  uint8_t hasIcon;             // 1: a bitmap belongs to this slot (always for kind ICON; also a
                               // value slot with an icon property). The bitmap is persisted separately
                               // (RLE, keys PLUGIN_ICON_PERSIST_KEY_BASE + slot; see plugin.c).
  uint8_t has_raw;             // 1: raw_milli holds the slot's reading
  int32_t raw_milli;           // the raw reading in milli-units (rounded, clamped to int32): the alarm value
} PluginSlot;                  // 32 bytes (no padding): 8 per persist blob = exactly 256 bytes

// A plain decimal ("-12.3456", "7", ".5", "+3") -> milli-units, rounded half away from zero and
// clamped to int32. False (and *milli untouched) for anything else: empty, no digit, a stray char
// (exponent included), more than 20 characters.
bool PluginRaw_parse(const char *s, int32_t *milli);

// Apply the records in `data` to slots[PLUGIN_SLOT_COUNT] IN PLACE (slots the message
// does not mention keep their data; a slot index >= PLUGIN_SLOT_COUNT is skipped; a
// truncated trailing record is dropped). Returns the number of records applied.
uint8_t PluginSlots_parse(const char *data, PluginSlot *slots);

// The later-day mode of a timestamp mark (first byte): PLUGIN_TIME_WEEKDAY, PLUGIN_TIME_PLUS, a DATE widget id
// (26..34, 45..53: date + time) or such an id | PLUGIN_TIME_DATE_ONLY (the date alone); -1 when `value` does not start with a timestamp mark.
int PluginTime_mode(const char *value);

// True iff `value` is a timestamp "<mark><digits>"; sets *epoch (seconds, UTC) when non-NULL.
bool PluginTime_parse(const char *value, int64_t *epoch);

// The text of a local time: today "H:MM" (24 h: "0:05", "13:40"; 12 h without a suffix: "12:05" at midnight);
// on a later day (`laterDay`) by `mode`: weekday + time "Mo 9:30", "H:MM+", the DATE widget `mode`'s text of
// year / month (1..12) / mday + " H:MM" ("8.12. 9:30"), or with PLUGIN_TIME_DATE_ONLY the date alone ("8.12.").
// Today is "H:MM" in every mode (a date alone would say nothing). wdUpper / monUpper are the language tables' names of that
// day (made initial-caps here). buf >= 24 bytes.
void PluginTime_format(int mode, bool is24h, int hour, int minute, bool laterDay, int year, int month, int mday,
                       const char *wdUpper, const char *monUpper, char *buf, size_t n);

// The slot with data, or NULL (index out of range or never received).
PluginSlot *PluginSlots_get(PluginSlot *slots, uint8_t index);

/***** icons: 4bpp palette-indexed bitmaps (the plugin `icon` shape) *****/
// Largest icon the phone sends: iconPixelSize is 23 (WL_ICON_H) square for the small / medium
// fonts and 46 for XL and bigger (the widget's font picks it), rows of ceil(w/2) bytes.
#define PLUGIN_ICON_MAX_DIM    46
#define PLUGIN_ICON_MAX_PIXELS (PLUGIN_ICON_MAX_DIM * ((PLUGIN_ICON_MAX_DIM + 1) / 2))   // 1058
#define PLUGIN_ICON_PALETTE_LEN 3     // GColor8: black, white, clear (palette index 0, 1, 2)

// True iff a w x h icon with this palette / pixel byte count is acceptable: 1..46 each way,
// palette exactly 3 bytes, pixels exactly h * ceil(w/2) bytes.
bool PluginIcon_valid(uint8_t w, uint8_t h, uint16_t paletteLen, uint16_t pixelLen);

// Copy `h` source rows of ceil(w/2) bytes into a destination with `dstStride` bytes per row
// (>= ceil(w/2)); the padding of each destination row is zeroed.
void PluginIcon_copyRows(uint8_t *dst, uint16_t dstStride, const uint8_t *src, uint8_t w, uint8_t h);

// The colour of palette index `idx` (0 black, 1 white, 2 clear, anything else clear) as a
// GColor8 byte given the widget's stroke / fill colour bytes: black -> `stroke`,
// white -> `fill`, clear -> 0x00 (transparent).
uint8_t PluginIcon_colour(uint8_t idx, uint8_t stroke, uint8_t fill);

/***** icon persistence: run-length coding of the 2-bit class values *****/
// One byte = (index << 6) | (run - 1): index 0..2 (3 is invalid), run 1..64 (a longer run
// continues in the next byte). The pixel stream is the icon row by row (x = 0..w-1, the
// padding nibble of an odd width is not part of it), so a run may continue across rows.
#define PLUGIN_ICON_RLE_MAX_RUN 64

// Encode w x h source pixels (rows of ceil(w/2) bytes, high nibble first) into `out`
// (capacity `cap`). Returns the encoded length, or 0 when an index > 2 occurs, the arguments
// are invalid (w, h not 1..46) or the result does not fit `cap`.
size_t PluginIcon_rleEncode(const uint8_t *pixels, uint8_t w, uint8_t h, uint8_t *out, size_t cap);

// Decode into `pixels` (h * ceil(w/2) bytes; the padding nibble of each row is zeroed). Returns
// true iff `enc` decodes to exactly w * h valid pixels (no short, long or index-3 data).
bool PluginIcon_rleDecode(const uint8_t *enc, size_t len, uint8_t w, uint8_t h, uint8_t *pixels);
