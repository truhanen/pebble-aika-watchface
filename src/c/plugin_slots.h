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
#define PLUGIN_KIND_DATE   3     // an all-day date: the value is "D<week><later><date><days>" (date_format.h PluginDate_parse), formatted at draw time
#define PLUGIN_KIND_GRAPH  4     // a line graph of a series: the value is "~"; the points arrive in a PluginSeries message (PluginSeries_next)
#define PLUGIN_ICON_MARK   "@"
#define PLUGIN_GRAPH_MARK  "~"   // a value of exactly "~" makes the slot a graph slot (kind PLUGIN_KIND_GRAPH, no icon); its unit is the series' unit,
                                  // its raw field the CURRENT point's reading (the alarms compare it like any number)
#define PLUGIN_TIME_MARK   'T'   // a timestamp value: "T<week><later><date><minutes>" = 10 bytes, see PluginTimeFmt
                                  //   <week>  '0'..'4': what a time 1..6 days ahead shows (PLUGIN_TW_*)
                                  //   <later> '0','2','3': what a time 7+ days ahead shows (PLUGIN_TW_*; '0' = same as <week>)
                                  //   <date>  'a'..'r': the index of the DATE widget id in 26..34, 45..53 (date_format.h)
                                  //   <minutes> 6 digits of base 36 (0-9, a-z): the epoch in whole minutes (UTC)
                                  // Today is always "H:MM". Keep in sync with src/ts/plugins_parse.ts timestampValue.
#define PLUGIN_TIME_DATE_COUNT 18
#define PLUGIN_TW_WEEKDAY_TIME 0  // weekday + time ("Mo 9:30"), the default of <week>
#define PLUGIN_TW_WEEKDAY      1  // the weekday alone
#define PLUGIN_TW_DATE_TIME    2  // date + time, in the DATE format
#define PLUGIN_TW_DATE         3  // the date alone
#define PLUGIN_TW_PLUS         4  // "H:MM+" (<week> only)
#define PLUGIN_TW_SAME         0  // (<later> only) the same as <week>

typedef struct {
  uint8_t week;     // PLUGIN_TW_* : 1..6 days ahead
  uint8_t later;    // PLUGIN_TW_SAME, PLUGIN_TW_DATE_TIME or PLUGIN_TW_DATE : 7 or more days ahead
  uint8_t dateId;   // the DATE widget id (26..34, 45..53)
} PluginTimeFmt;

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

// Which of `blobs` equal-sized groups of `slotsPerBlob` slots differ between `oldSlots` and `newSlots` (byte compare): bit b of the
// result is set when blob b differs. blobs <= 32.
uint32_t PluginSlots_changedBlobs(const PluginSlot *oldSlots, const PluginSlot *newSlots, uint8_t blobs, uint8_t slotsPerBlob);

// True iff `value` is a timestamp "T<week><later><date><6 base-36 digits>" (exactly 10 bytes, every field in range);
// sets *epoch (seconds, UTC; minute precision) and *fmt when non-NULL.
bool PluginTime_parse(const char *value, int64_t *epoch, PluginTimeFmt *fmt);

// Whole local calendar days from (ny, nm, nd) to (ty, tm, td), months 1..12 (negative: the target is earlier).
int PluginTime_daysAhead(int ny, int nm, int nd, int ty, int tm, int td);

// The text of a local time: today (`daysAhead` <= 0, also a past day) "H:MM" (24 h: "0:05", "13:40"; 12 h without a
// suffix: "12:05" at midnight); 1..6 days ahead by fmt->week, 7 or more by fmt->later (SAME = fmt->week): weekday +
// time "Mo 9:30", the weekday alone, "H:MM+", the DATE widget fmt->dateId's text of year / month (1..12) / mday
// + " H:MM" ("8.12. 9:30") or that date alone. wdUpper / monUpper are the language tables' names of that day (made
// initial-caps here). buf >= 24 bytes.
void PluginTime_format(const PluginTimeFmt *fmt, bool is24h, int hour, int minute, int daysAhead, int year, int month, int mday,
                       const char *wdUpper, const char *monUpper, char *buf, size_t n);

// The text of an all-day event's date (no clock time): today or already under way (`daysAhead` <= 0: a start date in the past)
// `today`, the language's word for it; 1..6 days ahead by fmt->week, 7 or more by fmt->later (SAME = fmt->week): the weekday alone
// ("Mo") for PLUGIN_TW_WEEKDAY_TIME / PLUGIN_TW_WEEKDAY, the date for every other mode (DATE_TIME, DATE, PLUS: there is no
// time to show). year / month (1..12) / mday is the event's date; wdUpper / monUpper its language-table names. buf >= 24 bytes.
void PluginDate_format(const PluginTimeFmt *fmt, int daysAhead, int year, int month, int mday,
                       const char *wdUpper, const char *monUpper, const char *today, char *buf, size_t n);

/***** series (the points of a graph slot) *****/
// The PluginSeries AppMessage key is a byte array of records [slot][n][nowP][x0][xPitch][y0][yPitch][p0..p(n-1)] (the four tick
// fields are little-endian uint16): n points (1..PLUGIN_SERIES_MAX) already
// scaled by the phone to 0..PLUGIN_SERIES_TOP (0 = the window's low end, the floor) or PLUGIN_SERIES_GAP (255: no value); nowP =
// the index of the point that contains now, PLUGIN_SERIES_NONE (255) when now is outside the window. Several records per message.
// The persisted record (the slot's icon key, plugin.h) is [PLUGIN_SERIES_MARK][n][nowP][ticks, 8][p0..]: 11 + n bytes. The mark was
// 0x83 before the tick fields: such a record is rejected, so the points count as missing and are fetched again.
#define PLUGIN_SERIES_MAX  96
#define PLUGIN_SERIES_TOP  250
#define PLUGIN_SERIES_GAP  255
#define PLUGIN_SERIES_NONE 255
#define PLUGIN_SERIES_MARK 0x84
#define PLUGIN_SERIES_TICK_BYTES 8
#define PLUGIN_SERIES_HEAD (3 + PLUGIN_SERIES_TICK_BYTES)          // bytes before the points (wire and persist record)
#define PLUGIN_SERIES_REC_MAX (PLUGIN_SERIES_HEAD + PLUGIN_SERIES_MAX)

// The axis ticks of a series (widget_graphic_calc.h gfx_time_ticks / gfx_value_ticks): the first tick and the step of each axis, x in
// 1/256 point units, y in 1/64 level units. Pitch 0 = no ticks on that axis.
typedef struct { uint16_t x0, x_pitch, y0, y_pitch; } PluginTicks;
// The 8 bytes of the wire / persist form.
void PluginTicks_read(const uint8_t *p, PluginTicks *t);

// The next record of `data` (len bytes) from *pos (start at 0): its slot, point count, nowP and a pointer to the points inside
// `data`. False at the end or at a malformed record (n == 0, n > PLUGIN_SERIES_MAX, truncated); *pos is then len (the rest is
// dropped). A record whose slot is >= PLUGIN_SLOT_COUNT is returned like any (the caller skips it).
bool PluginSeries_next(const uint8_t *data, size_t len, size_t *pos, uint8_t *slot, uint8_t *n, uint8_t *nowP, PluginTicks *ticks,
                       const uint8_t **pts);
// A point value that is acceptable: 0..PLUGIN_SERIES_TOP or PLUGIN_SERIES_GAP.
bool PluginSeries_pointOk(uint8_t p);
// The persist record of a series into out[cap]: its length (11 + n), 0 when n is 0 / too big or cap is too small.
size_t PluginSeries_encode(uint8_t n, uint8_t nowP, const PluginTicks *ticks, const uint8_t *pts, uint8_t *out, size_t cap);
// Decode a persist record (len bytes): true with *n, *nowP, *ticks and the points copied to pts[PLUGIN_SERIES_MAX]; false for any other
// record (wrong mark, wrong length, a bad point).
bool PluginSeries_decode(const uint8_t *rec, size_t len, uint8_t *n, uint8_t *nowP, PluginTicks *ticks, uint8_t *pts);

// The slot with data, or NULL (index out of range or never received).
PluginSlot *PluginSlots_get(PluginSlot *slots, uint8_t index);

/***** icons: 4bpp palette-indexed bitmaps (the plugin `icon` shape) *****/
// Largest bitmap the phone sends: an icon / image reading is 23..46 px high (iconPixelSize = the widget's font height; the phone
// resamples once, then crops; the watch draws the bitmap as it arrives), 23 or 46 square for an icon beside a value; an ICON
// STACK (several icons composed into one bitmap, plugins_parse.ts composeStack) is a row at most twice as wide as high or a column
// at most twice as high as wide, so a side may be up to 2 x 46 = 92 px. Whatever the shape, one bitmap is at most
// PLUGIN_ICON_MAX_PIXELS bytes (rows of ceil(w/2) bytes) so that its AppMessage (plus a palette of at most 16 bytes and the
// dictionary overhead) fits the 1400-byte inbox.
#define PLUGIN_ICON_MAX_DIM    92
#define PLUGIN_ICON_MAX_PIXELS 1300
#define PLUGIN_ICON_PALETTE_LEN 3     // GColor8: black, white, clear (palette index 0, 1, 2)
#define PLUGIN_ICON_MAX_PALETTE 16    // a colour image (the plugin `image` shape): its own palette, 1..16 GColor8 bytes

// True iff a w x h icon with this palette / pixel byte count is acceptable: 1..92 each way, at most 1300 pixel bytes,
// palette exactly 3 bytes, pixels exactly h * ceil(w/2) bytes.
bool PluginIcon_valid(uint8_t w, uint8_t h, uint16_t paletteLen, uint16_t pixelLen);

// The same for a colour image (PluginIconColor = 1 in the message): palette 1..16 bytes.
bool PluginIcon_validColour(uint8_t w, uint8_t h, uint16_t paletteLen, uint16_t pixelLen);

// Copy `h` source rows of ceil(w/2) bytes into a destination with `dstStride` bytes per row
// (>= ceil(w/2)); the padding of each destination row is zeroed.
void PluginIcon_copyRows(uint8_t *dst, uint16_t dstStride, const uint8_t *src, uint8_t w, uint8_t h);

// The colour of palette index `idx` (0 black, 1 white, 2 clear, anything else clear) as a
// GColor8 byte given the widget's stroke / fill colour bytes: black -> `stroke`,
// white -> `fill`, clear -> 0x00 (transparent).
uint8_t PluginIcon_colour(uint8_t idx, uint8_t stroke, uint8_t fill);

/***** antialiased theme icons (PluginIconColor = 2) *****/
// A mono (theme) icon whose edges carry two intermediate levels: palette exactly 5 bytes, indices 0 black (ink), 1 white
// (fill), 2 clear, 3 = 1/3 ink, 4 = 2/3 ink. Bytes 3 and 4 of the message palette are placeholders: the watch computes
// those two colours at draw time as blends of the ink toward the background behind the icon (PluginIcon_colourAA).
#define PLUGIN_ICON_AA_PALETTE_LEN 5
#define PLUGIN_ICON_AA_MARK        0x80   // first byte of its persist record (a width is 1..92, a colour image's first byte is 0)
#define PLUGIN_ICON_AA_RUN         32

// True iff a w x h icon with this palette / pixel byte count is an acceptable antialiased icon (palette exactly 5 bytes).
bool PluginIcon_validAA(uint8_t w, uint8_t h, uint16_t paletteLen, uint16_t pixelLen);

// `ink` mixed with `bg` per 2-bit argb2222 channel: `thirds` (0..3) / 3 of ink, the rest bg, rounded to nearest; the result is
// opaque. thirds 0 = bg, 3 = ink.
uint8_t PluginIcon_blend(uint8_t ink, uint8_t bg, uint8_t thirds);

// The colour of palette index `idx` of an antialiased icon: 0 stroke, 1 fill, 2 clear (0x00), 3 = blend(stroke, bg, 1),
// 4 = blend(stroke, bg, 2), anything else clear.
uint8_t PluginIcon_colourAA(uint8_t idx, uint8_t stroke, uint8_t fill, uint8_t bg);

// Persist record of an antialiased icon: [0x80][w][h][runs], a run byte = (index << 5) | (run - 1), index 0..4, run 1..32;
// the pixel stream is as for icons. Encode returns the record length, or 0 on invalid arguments, an index > 4 or when it does
// not fit `cap`. Decode: true iff the record is well formed and decodes to exactly w * h valid pixels (pads zeroed).
size_t PluginIcon_aaEncode(const uint8_t *pixels, uint8_t w, uint8_t h, uint8_t *out, size_t cap);
bool PluginIcon_aaDecode(const uint8_t *rec, size_t len, uint8_t *w, uint8_t *h, uint8_t *pixels);

/***** icon persistence: run-length coding of the 2-bit class values *****/
// One byte = (index << 6) | (run - 1): index 0..2 (3 is invalid), run 1..64 (a longer run
// continues in the next byte). The pixel stream is the icon row by row (x = 0..w-1, the
// padding nibble of an odd width is not part of it), so a run may continue across rows.
#define PLUGIN_ICON_RLE_MAX_RUN 64

// Encode w x h source pixels (rows of ceil(w/2) bytes, high nibble first) into `out`
// (capacity `cap`). Returns the encoded length, or 0 when an index > 2 occurs, the arguments
// are invalid (w, h not 1..92, or over 1300 bitmap bytes) or the result does not fit `cap`.
size_t PluginIcon_rleEncode(const uint8_t *pixels, uint8_t w, uint8_t h, uint8_t *out, size_t cap);

// Decode into `pixels` (h * ceil(w/2) bytes; the padding nibble of each row is zeroed). Returns
// true iff `enc` decodes to exactly w * h valid pixels (no short, long or index-3 data).
bool PluginIcon_rleDecode(const uint8_t *enc, size_t len, uint8_t w, uint8_t h, uint8_t *pixels);

/***** colour image persistence *****/
// A colour image is one persist value too, told apart from a 3-colour icon record ([w][h][RLE], w >= 1) by a zero
// first byte: [0][w][h][palLen 1..16][palLen palette bytes][runs]. A run byte = (index << 4) | (run - 1): index 0..15,
// run 1..16; the pixel stream is as for icons (row by row, no padding nibbles).
#define PLUGIN_ICON_COLOUR_RUN 16
#define PLUGIN_ICON_COLOUR_MARK 0

// Encode a colour image (pixels: rows of ceil(w/2) bytes, high nibble first; palette 1..16 bytes) into `out`
// (capacity `cap`). Returns the record length, or 0 on invalid arguments or when it does not fit `cap`.
size_t PluginIcon_colourEncode(const uint8_t *pixels, uint8_t w, uint8_t h, const uint8_t *palette, uint8_t paletteLen,
                               uint8_t *out, size_t cap);

// Decode a colour record: *w, *h, palette (>= 16 bytes, zero-filled past *paletteLen), pixels (>= h * ceil(w/2) bytes,
// pads zeroed). True iff the record is well formed and decodes to exactly w * h pixels.
bool PluginIcon_colourDecode(const uint8_t *rec, size_t len, uint8_t *w, uint8_t *h, uint8_t *palette,
                             uint8_t *paletteLen, uint8_t *pixels);

/***** icons with a background class: an icon stack's halo *****/
// A stack of overlapping icons carries a 1 px ring of the widget's BACKGROUND colour around each icon where it covers another one
// (plugins_parse.ts composeStack). The phone does not know that colour, so such a bitmap has an explicit background class that the
// watch fills at draw time with the colour behind the widget (the same `bg` as the antialiased blends):
//   PluginIconColor 3: a theme icon with the antialiased levels AND the class: palette exactly 6 bytes (indices 0 black, 1 white,
//     2 clear, 3 / 4 the blend placeholders, 5 = BACKGROUND; the byte of index 5 is a placeholder).
//   PluginIconColor 4: a colour image whose LAST palette entry (palette 1..16 bytes) is the BACKGROUND class (its byte is a placeholder).
// Icons without a halo keep the older modes (1, 2, none).
#define PLUGIN_ICON_BG_PALETTE_LEN 6
#define PLUGIN_ICON_BG_INDEX       5
#define PLUGIN_ICON_BG_MARK        0x81   // first byte of the persist record of mode 3: [0x81][w][h][runs] as the antialiased record, index 0..5
#define PLUGIN_ICON_COLOUR_BG_MARK 0x82   // of mode 4: [0x82][w][h][palLen][palette][runs] as the colour record

bool PluginIcon_validBg(uint8_t w, uint8_t h, uint16_t paletteLen, uint16_t pixelLen);         // mode 3
bool PluginIcon_validColourBg(uint8_t w, uint8_t h, uint16_t paletteLen, uint16_t pixelLen);   // mode 4: as PluginIcon_validColour
// The colour of palette index `idx` of a mode 3 icon: as PluginIcon_colourAA, and index 5 = `bg`.
uint8_t PluginIcon_colourBg(uint8_t idx, uint8_t stroke, uint8_t fill, uint8_t bg);
size_t PluginIcon_bgEncode(const uint8_t *pixels, uint8_t w, uint8_t h, uint8_t *out, size_t cap);   // as aaEncode, index 0..5
bool PluginIcon_bgDecode(const uint8_t *rec, size_t len, uint8_t *w, uint8_t *h, uint8_t *pixels);
size_t PluginIcon_colourBgEncode(const uint8_t *pixels, uint8_t w, uint8_t h, const uint8_t *palette, uint8_t paletteLen,
                                 uint8_t *out, size_t cap);   // as colourEncode with the first byte 0x82
bool PluginIcon_colourBgDecode(const uint8_t *rec, size_t len, uint8_t *w, uint8_t *h, uint8_t *palette,
                               uint8_t *paletteLen, uint8_t *pixels);
