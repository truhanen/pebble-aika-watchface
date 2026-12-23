// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
// Pure widget layout maths: font run splitting and the placement of widget values,
// icons/units and edge columns. Pebble-free (stdint/stdbool only) so
// tests/test_widget_layout_calc.c can host-compile it.
#include <stdbool.h>
#include <stdint.h>
#include "widget_font_metrics.h"

#define WL_FONT_COUNT 17

// Distance between a widget's value and its icon/unit, whatever the font size.
#define WL_ICON_GAP 3
// Distance from the edge strip to the widgets drawn next to it.
#define WL_EDGE_INSET 2
// Gap between the parts of a stacked fraction unit and its rule.
#define WL_FRACTION_GAP 1
// Gap between a widget's header line (the text above its value) and the top of the value's ink.
#define WL_HEAD_GAP 2

// The DESIGNED height of every graphical icon (not the text units); the icons beside a value are scaled from it to
// wl_native_icon_h of the font. Every graphical icon was this high, ink included, so that the
// left and right columns line up whichever widgets they hold. It is the height of the
// vertical battery of the original Nyquist: a 20 px body plus its 3 px nub.
#define WL_ICON_H 23

typedef enum { WL_LEFT, WL_RIGHT, WL_CENTER } WlPosition;

const WidgetFontMetrics *wl_metrics(int font);

// Decode the UTF-8 code point at s (NUL-safe: returns 0 with *len = 0 at the end).
uint32_t wl_next_cp(const char *s, int *len);
// True if the font really has the glyph (space and control characters always count).
bool wl_font_has(const WidgetFontMetrics *m, uint32_t cp);

// A run of text drawn in one font: the primary one, or m->fallback.
typedef struct { int16_t start, len; bool fallback; } WlRun;
// Split text into runs by glyph coverage; returns the run count (<= max_runs, the
// rest is appended to the last run). Spaces join the preceding run.
int wl_split_runs(const WidgetFontMetrics *m, const char *text, WlRun *runs, int max_runs);

// Vertical placement of the draw box of a font so its digits' ink starts at ink_top.
int wl_box_top_for_ink(const WidgetFontMetrics *m, int ink_top);
// Draw-box top of a run so it shares the baseline of the primary font's box at
// primary_box_top.
int wl_run_box_top(const WidgetFontMetrics *primary, const WidgetFontMetrics *run_font,
                   int primary_box_top);

// Top of the ink (digit rows) of an inline, one-line unit in font `unit` so that the unit
// sits on the same baseline as a value in font `value` whose digit ink starts at
// value_ink_top: baseline = value draw-box top + base(value); unit draw-box top =
// baseline - base(unit); its ink top is that box top + digit_top(unit).
int wl_inline_unit_ink_top(const WidgetFontMetrics *value, int value_ink_top,
                           const WidgetFontMetrics *unit);

// --- vertical extent of a widget ---
// Ink may never reach the 5-minute tick strip (WL_TICK_DEPTH) or its shadow
// (WL_TICK_SHADOW), so every column lives between that clearance and the screen's far side.
#define WL_TICK_DEPTH 5
#define WL_TICK_SHADOW 2
#define WL_UNIT_FONT 0   // GOTHIC_14, the font of every inline unit (widget_fonts.h WIDGET_FONT_UNIT)

// Column bounds: first row top and one past the last row bottom. Never closer to a
// screen edge than max(strip_w + WL_EDGE_INSET, WL_TICK_DEPTH + WL_TICK_SHADOW).
void wl_column_bounds(int screen_h, int strip_w, int *top, int *bottom);

// True when the text has a glyph that hangs below the baseline (g j p q y , ; ( ) and the Latin-1 c-cedilla / o-slash).
bool wl_text_has_descender(const char *text);
// Top ink row, relative to the top of the draw box of `font`, of the non-ASCII characters of the text the font lacks (A-umlaut, A-ring,
// E-acute ...): they come from its fallback font on the same baseline, so the row is base - fallback.base + fallback.acc_top.
// WL_NO_INK when there is none. Their accents rise above the capitals (and the digits).
#define WL_NO_INK 1000
int wl_text_accent_top(int font, const char *text);
// The lowest ink row (relative to the draw box top of `font`) of the text's descenders: desc_bottom of the font for g j p q y , ; ( ),
// the fallback font's for the c-cedilla / o-slash (drawn by it on the same baseline); 0 when the text has no descender.
int wl_text_low(int font, const char *text);
// Rows the text's ink rises above the digit ink top of `font` (0 = not at all): the ASCII letters (metrics->asc) and the accents.
int wl_text_rise(int font, const char *text);
// True when the text has an ASCII letter: letters rise up to WidgetFontMetrics.asc rows above the digits' ink top (ascenders, dots, capitals in some fonts).
bool wl_text_has_letter(const char *text);

// What a widget draws, as the layout needs it.
typedef struct {
  int value_font;       // font index of the value
  int value_w, ink_h;   // value advance width, digit ink height (0 = no value ink)
  int icon_w, icon_h;   // icon / unit box (0 = none)
  bool unit_inline;     // the icon box is a one-line unit on the value's baseline
  bool value_desc;      // the value text has a descender
  bool unit_desc;       // the unit text has a descender
  int head_h, head_w;   // header line above the value (wl_header_height; 0 = none) and its advance width
  bool unit_top;        // the icon / unit box is on the value box's BOTTOM like a unit on a number's baseline (a line graph's unit), not centred
  bool value_asc;       // the value text has a letter (wl_text_has_letter): it rises metrics->asc rows above the digit ink top ("4.3k", a text)
  int value_drop;       // rows from the digit ink top to the value's lowest ink row (wl_text_low - digit_top), the fallback font's cedilla included; 0 = unknown, value_desc then counts
  int value_rise;       // rows the value's ink rises above the digit ink top in all (wl_text_rise: letters and accents); 0 = unknown, value_asc then counts
  bool value_text;      // the value is text drawn in value_font (not a bar, a graph, an icon): a header above it sits at the font's tallest letter row (wl_font_rise), not WL_HEAD_GAP above the ink
  bool stack;           // a member of a Stacked group: the extent comes from the FONT metrics alone (the value always reaches wl_font_rise above and wl_font_depth below its baseline), never from the text (value_asc / value_desc / value_rise / value_drop are ignored)
  int unit_lift;        // unit_top: rows the unit's baseline stands above the value box's bottom (the time ticks under a graph's plot)
} WlItemDims;

// --- font-metric spacing (Stacked groups, headers) ---
// Every line of text has a baseline (base) and a lower-case line (x_top); the spacing between lines comes from the fonts alone, never
// from the text drawn. The tallest ink row of a font is wl_font_top = min(cap_top, digit_top - asc) (accents of A-umlaut / A-ring / E-acute
// are NOT counted: they may reach into the gap above); wl_font_rise = rows it lies above the lower-case line (x_top), wl_font_depth =
// rows the descenders (desc_bottom) hang below the baseline.
int wl_font_top(int font);
int wl_font_rise(int font);    // wl_metrics(font)->x_top - wl_font_top(font): ascender / capital rise above the lower-case line
int wl_font_depth(int font);   // desc_bottom - base
// The distance from the upper line's baseline to the lower line's lower-case line: the upper font's descender depth plus the lower
// font's rise, plus `shadow` px (WL_SHADOW_ROOM between two members of a Stacked group; 0 between a header and its own value).
#define WL_SHADOW_ROOM 2
int wl_line_gap(int upper_font, int lower_font, int shadow);

// The header line (docs/widget_contract.md): small text in header font `font` above the value. Its box runs from the
// capital tops (the font's cap_top, less wl_header_rise) down to the baseline (base), plus the descenders (desc_bottom) when the
// text has one (wl_text_has_descender) so they never reach the value; 0 for an empty text. The metrics are those of
// the primary font; a fallback glyph (a character the font lacks) is not measured.
int wl_header_height(int font, const char *text);
// Rows the text's letters rise above the capital tops (0 without a letter); the box starts that far above them, so the drawn ink
// never leaves it (a Stacked member's header never reaches into the value above).
int wl_header_rise(int font, const char *text);
// Row of the header's baseline relative to the top of its box (the capital tops, less the rise).
int wl_header_baseline(int font, const char *text);

// Vertical extent [top, bottom) of everything the item draws (value glyphs with
// descenders, inline unit with its descender, fraction, icon, and the header with its gap, which sits ABOVE
// the ink: top = -(head_h + WL_HEAD_GAP)), relative to the top of the value's digit ink (or of the icon, when
// the item has no value ink).
void wl_item_extent(const WlItemDims *d, int *top, int *bottom);   // a value with letters (value_asc) reaches metrics->asc rows above the ink top (a header's gap, WL_HEAD_GAP >= every asc, covers it; the accents' value_rise widens the gap)
// Height of the extent: the height a column reserves for the item.
int wl_item_height(const WlItemDims *d);

// Y of the value's ink and of the icon / unit relative to slot_top, for an item in a
// slot slot_h high: the ink (or icon-only item) is centred, then moved only as far as
// needed to keep the whole extent inside the slot. The icon is centred on the ink; an
// inline unit shares the value's baseline. WITH a header (head_h > 0) the ink is centred in the slot below the
// header's room (head_h + WL_HEAD_GAP, so in a slot of exactly the item's height the header's box starts at the
// slot top and the ink at head_h + WL_HEAD_GAP), and an icon / unit that would rise above the ink top (a fraction
// unit, an icon taller than the value) is TOP-ALIGNED with it instead; a shorter one stays where it is without a header. head_top is the header box's top (ink_top - head_h - WL_HEAD_GAP; = ink_top
// without a header, where it is not drawn).
typedef struct { int16_t ink_top, icon_top, head_top; } WlVPlace;
void wl_place_v(const WlItemDims *d, int slot_h, WlVPlace *out);

// --- edge columns ---
// Top y of each of n items of the given heights, distributed "space-between" over
// [top, bottom): the first at top, the last ending at bottom, the gaps differing by at
// most 1 px; a single item is centred. Always: when the items are taller than the
// column the gaps are negative (they overlap) and none is dropped.
void wl_column_layout(const int16_t *heights, int n, int top, int bottom, int16_t *ys);

// --- horizontal placement ---
typedef struct { int16_t value_x, icon_x; } WlHPlace;
// x of a widget's value and icon/unit boxes. Left/right: the value sits against the
// edge (strip_w + WL_EDGE_INSET from it) and the icon is next to it towards the
// centre. Centre: value and icon are centred as one group, icon to the right.
// icon_w == 0 or value_w == 0 drops the gap.
void wl_place_h(WlPosition pos, int screen_w, int strip_w, int value_w, int icon_w,
                WlHPlace *out);
// x of a header of advance width head_w over a widget placed by wl_place_h (hp): left edge: left-aligned with the
// value; right edge: right-aligned with the value's right edge; centre: centred over the value + icon group. Then
// clamped inside [strip_w + WL_EDGE_INSET, screen_w - strip_w - WL_EDGE_INSET] (the left end wins when it does
// not fit).
int wl_header_x(WlPosition pos, int screen_w, int strip_w, int head_w, int value_w, int icon_w,
                const WlHPlace *hp);

// Offset of an item of height inner_h centred in outer_h (floor; negative when the
// item is the larger one).
int wl_center_offset(int outer_h, int inner_h);

// --- stacked fraction unit ("BTC/USD", "c/kWh") ---
typedef struct {
  int16_t h;          // total height of the stack
  int16_t num_base;   // baseline row of the numerator, relative to the stack top
  int16_t rule_y;     // row of the 1 px rule
  int16_t den_top;    // top of the denominator's capitals
} WlFraction;
// Split "BTC/USD" at the slash into num/den (buffers of cap bytes). Returns false when
// the label has no slash or an empty half; num then holds the whole label.
bool wl_split_fraction(const char *label, char *num, char *den, int cap);
// Layout of a fraction in the unit font m (Gothic 14). The stack top follows the
// numerator's tallest glyph: a numerator with nothing above the x-height ("c", "mm")
// loses the empty rows between cap top and x-height.
void wl_fraction_layout(const WidgetFontMetrics *m, const char *num, WlFraction *out);

// --- multi-token unit ("mm/h<SEP>hi/12h": two small fractions side by side) ---
// A unit label may hold several tokens separated by WL_UNIT_SEP (0x1e, which the phone strips from
// every plugin-supplied unit, so only it produces the separator). Each token is drawn on its own: a
// token with a slash and both halves non-empty as a stacked fraction (wl_split_fraction), any other
// as plain text; WL_UNIT_TOKEN_GAP px apart. A label WITHOUT the separator is one token and reads
// exactly as before (spaces in it are ordinary characters). Statistic plugin widgets use it
// ("mm/h hi/12h", "mm 12h": plugins_parse.ts seriesStat).
#define WL_UNIT_SEP '\x1e'
#define WL_UNIT_MAX_TOKENS 4
#define WL_UNIT_TOKEN_LEN 16
#define WL_UNIT_TOKEN_GAP 3
typedef struct {
  char top[WL_UNIT_TOKEN_LEN];   // the numerator, or the whole plain text
  char bot[WL_UNIT_TOKEN_LEN];   // the denominator ('' for plain text)
  bool frac;
} WlUnitToken;
// Split a label into tokens (empty ones skipped, at most `max`, a part cut to WL_UNIT_TOKEN_LEN - 1
// bytes); returns the count.
int wl_unit_tokens(const char *label, WlUnitToken *toks, int max);
// Layout shared by every fraction of the unit: one height, one rule row, so side-by-side fractions line
// up. The empty rows above the x-height are only dropped when ALL numerators are short ("mm", "c").
void wl_unit_fraction_layout(const WidgetFontMetrics *m, const WlUnitToken *toks, int n, WlFraction *out);

// Fitting a vector icon to a height (WL_ICON_H for the designed size; see wl_native_icon_h). The icon's points span [min, max] on an axis in
// raw units (1/8 px for precise paths); `stroke` px of line is drawn around them. The
// scale maps the raw extent onto (target_px - stroke) px, as the ratio num/den, and
// wl_icon_coord moves one raw coordinate through it to land `origin` raw units from
// the box edge (the stroke's half width, so the ink starts at the box edge).
typedef struct { int32_t num, den; } WlIconScale;
WlIconScale wl_icon_scale(int raw_extent, int raw_per_px, int stroke, int target_px);
int wl_icon_coord(int v, int v_min, int origin, WlIconScale s);
// Box width in px of an icon whose raw width is raw_w under the scale (rounded up).
int wl_icon_width_px(int raw_w, int raw_per_px, int stroke, WlIconScale s);

// The largest bitmap the phone sends for a plugin icon / image reading (and the tallest native icon): an icon alone is 12..46 px
// high (wl_icon_alone_h), a plugin's bitmap is drawn at the size it arrives in (the phone is asked for the row's Height, 23..46); the
// watch never scales it.
#define WL_PLUGIN_ICON_MAX_H 46

// The height of a NATIVE icon (battery, Bluetooth, steps, heart, sleep, sleep bar) beside a value, or alone (ICONONLY),
// in a widget of a font whose digits are digit_h high: the digit ink height, but at least WL_NATIVE_ICON_MIN_H (so a
// small font still has a readable icon) and at most WL_NATIVE_ICON_MAX_H (= WL_PLUGIN_ICON_MAX_H). The vector is scaled
// to it (wl_icon_scale); the drawn-in-code icons are laid out by wl_native_icon_w / wl_native_icon_px. The plugin
// A native icon ALONE (ICONONLY) has its own Height instead (wl_icon_alone_h).
#define WL_NATIVE_ICON_MIN_H 12
#define WL_NATIVE_ICON_MAX_H 46
int wl_native_icon_h(int digit_h);
// The default height of an icon shown alone (Icon only, an icon / image reading): the digit height of WL_FONT_SIZE_DEFAULT (font 12,
// Leco 2XL 36). A row can set its own (the Height slider; the WidgetGfx icon record), WL_NATIVE_ICON_MIN_H..WL_NATIVE_ICON_MAX_H px.
#define WL_ICON_DEFAULT_H 25
// The height of an icon shown alone: the stored px (the row's Height; 0 = the default) clamped to WL_NATIVE_ICON_MIN_H..WL_NATIVE_ICON_MAX_H.
int wl_icon_alone_h(int stored);

// The font a row is drawn in. A stored font (0..16) is its own; the position default (31) is the column's default font, except
// for a row whose font only sets a SIZE (a line graph: size_only), which takes WL_FONT_SIZE_DEFAULT in every column (Leco 2XL 36,
// digits 25 px high). A bar and an icon alone have no font of their own (Widgets_fontFixed): WL_FONT_SIZE_DEFAULT whatever is stored.
#define WL_FONT_SIZE_DEFAULT 12
#define WL_FONT_UNSET 31
int wl_effective_font(int stored, int column_default, bool size_only);
// A dimension designed for the WL_ICON_H-high icon (base) scaled to height h, rounded, at least 1.
int wl_native_icon_w(int base, int h);

// The alarm highlight rectangle: the highlighted part (value, or icon for an icon-only widget) united with the
// header box when the item has one, grown by pad, and clamped inside the face without the tick strip.
typedef struct { int x, y, w, h; } WlRect;
WlRect wl_highlight_rect(WlRect part, bool has_head, WlRect head, int screen_w, int screen_h, int strip_w, int pad);
