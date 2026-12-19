// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
// Widget-list payload v2: (id, flags) slots, rotating groups, font and hide bits, caps.
//   gcc -std=c11 -Wall -I src/c tests/test_widget_list.c src/c/widget_list.c
#include "widget_list.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

#define D WL_FONT_POS_DEFAULT   // flags byte "default font, identifier shown"
#define H WL_FLAG_NONE

static uint8_t collected[64];
static int collectedN;
static void collect_cb(uint8_t id, void *ctx) { (void)ctx; collected[collectedN++] = id; }

// Sanitize a literal list in place; returns the new length.
#define SAN(arr, maxBytes, maxSlots) WidgetList_sanitize(arr, (int)sizeof(arr), maxBytes, maxSlots)

int main(void) {
  // --- isDrawableId ---
  assert(WidgetList_isDrawableId(0));       // EMPTY holds a slot
  assert(WidgetList_isDrawableId(1));       // BT disconnect (internal, but valid)
  assert(WidgetList_isDrawableId(2));
  assert(!WidgetList_isDrawableId(4));      // the retired DATE widget
  assert(WidgetList_isDrawableId(25));      // SLEEP_DEEP_BAR
  assert(WidgetList_isDrawableId(26));      // first new date widget
  assert(WidgetList_isDrawableId(35));      // digital time
  assert(WidgetList_isDrawableId(38));      // BLUETOOTH_ICON
  assert(!WidgetList_isDrawableId(39));     // the separate Battery % widget is gone
  for (int r = 39; r <= 44; r++) { assert(!WidgetList_isDrawableId((uint8_t)r)); }   // retired: Battery %, max-rain weather
  assert(WidgetList_isDrawableId(45));      // DATE_WKDAY_D
  assert(WidgetList_isDrawableId(46) && WidgetList_isDrawableId(47) && WidgetList_isDrawableId(48));   // d mon, d wkday, dd wkday
  for (int r = 49; r <= 53; r++) { assert(WidgetList_isDrawableId((uint8_t)r)); }   // m/d, mm/dd, m/d/yyyy, mon d, wkday m/d
  assert(!WidgetList_isDrawableId(54));
  assert(!WidgetList_isDrawableId(40) && !WidgetList_isDrawableId(44));   // rain max 1 h .. 12 h: retired with the built-in weather
  assert(!WidgetList_isDrawableId(7) && !WidgetList_isDrawableId(8) && !WidgetList_isDrawableId(13) && !WidgetList_isDrawableId(37));   // weather ids: retired too (now plugin rows)
  assert(WidgetList_isDrawableId(5) && WidgetList_isDrawableId(6) && WidgetList_isDrawableId(9) && WidgetList_isDrawableId(12) && WidgetList_isDrawableId(36));   // their neighbours stay
  assert(!WidgetList_isDrawableId(23));     // Tuya LEDs: retired with Tuya support
  for (int id = 128; id <= 143; id++) { assert(!WidgetList_isDrawableId((uint8_t)id)); }   // Tuya sensors: retired
  assert(WidgetList_isDrawableId(144) && WidgetList_isDrawableId(175) && !WidgetList_isDrawableId(176) && !WidgetList_isDrawableId(199));   // plugins: 32 slots
  // electricity (14, 18, 19), crypto (15..17, 200..215) and currency (216..222): retired (the phone migrates them to Empty)
  assert(!WidgetList_isDrawableId(14) && !WidgetList_isDrawableId(18) && !WidgetList_isDrawableId(19));
  assert(!WidgetList_isDrawableId(15) && !WidgetList_isDrawableId(16) && !WidgetList_isDrawableId(17));
  for (int id = 200; id <= 223; id++) { assert(!WidgetList_isDrawableId((uint8_t)id)); }
  assert(WidgetList_isDrawableId(13 + 7) && WidgetList_isDrawableId(20) && WidgetList_isDrawableId(12));   // their neighbours stay
  assert(!WidgetList_isDrawableId(255));    // the group marker is not an id
  // the old 0x20 hide-in-id encoding is gone; legacy format migration happens in TypeScript layer


  // --- flags ---
  {
    const uint8_t U = WL_FLAG_UNIT;
    assert(WidgetList_flagIdent(0) == WL_IDENT_ICON);
    assert(WidgetList_flagIdent(D | U) == WL_IDENT_UNIT);
    assert(WidgetList_flagIdent(D | H) == WL_IDENT_NONE);
    assert(WidgetList_flagIdent(D | U | H) == WL_IDENT_NONE);       // both bits: invalid -> NONE
    assert(WidgetList_cleanFlags(D | U) == (D | U));                // UNIT kept
    assert(WidgetList_cleanFlags(5 | U | H) == (5 | H));            // both -> canonical NONE
    assert(WidgetList_cleanFlags(5 | 0x80) == (5 | 0x80));          // ICONONLY kept
    assert(WidgetList_cleanFlags(5 | 0x80 | U | H) == (5 | 0x80));  // and dominates NONE/UNIT
    assert(WidgetList_flagIdent(D | 0x80) == WL_IDENT_ICONONLY);
    assert(WidgetList_cleanFlags(20 | U) == (D | U));               // bad font, unit kept
    // a list round-trips UNIT and rewrites both-bits to NONE
    uint8_t l[] = { 2, D | U, 9, D | U | H, 12, D | H };
    int n = WidgetList_sanitize(l, sizeof l, 64, 16);
    assert(n == 6 && l[1] == (D | U) && l[3] == (D | H) && l[5] == (D | H));
    // fallback: the requested mode, else UNIT -> ICON -> NONE / ICON -> UNIT -> NONE
    assert(WidgetList_resolveIdent(WL_IDENT_ICON, true, true) == WL_IDENT_ICON);
    assert(WidgetList_resolveIdent(WL_IDENT_UNIT, true, true) == WL_IDENT_UNIT);
    assert(WidgetList_resolveIdent(WL_IDENT_NONE, true, true) == WL_IDENT_NONE);
    assert(WidgetList_resolveIdent(WL_IDENT_UNIT, true, false) == WL_IDENT_ICON);
    assert(WidgetList_resolveIdent(WL_IDENT_ICON, false, true) == WL_IDENT_UNIT);
    assert(WidgetList_resolveIdent(WL_IDENT_UNIT, false, false) == WL_IDENT_NONE);
    assert(WidgetList_resolveIdent(WL_IDENT_ICON, false, false) == WL_IDENT_NONE);
    assert(WidgetList_resolveIdent(WL_IDENT_NONE, false, true) == WL_IDENT_NONE);
  }
  assert(WidgetList_flagFont(0) == 0 && WidgetList_flagFont(16) == 16);
  assert(WidgetList_flagFont(31) == WL_FONT_POS_DEFAULT);
  assert(WidgetList_flagFont(17) == WL_FONT_POS_DEFAULT && WidgetList_flagFont(30) == WL_FONT_POS_DEFAULT);
  assert(WidgetList_flagFont(5 | H) == 5 && WidgetList_flagIdent(5 | H) == WL_IDENT_NONE && WidgetList_flagIdent(5) == WL_IDENT_ICON);
  assert(WidgetList_cleanFlags(5 | H | 0x40) == (5 | H));       // both identifier bits -> NONE
  assert(WidgetList_cleanFlags(20 | H) == (D | H));              // bad font -> default, hide kept

  // --- intervalSeconds ---
  assert(WidgetList_intervalSeconds(0) == 5);
  assert(WidgetList_intervalSeconds(2) == 30);
  assert(WidgetList_intervalSeconds(3) == 60);
  assert(WidgetList_intervalSeconds(5) == 300);
  assert(WidgetList_intervalSeconds(9) == 60);   // unknown -> 1min

  // --- sanitize: a canonical plain list is unchanged ---
  { uint8_t b[] = {12, D, 26, 3, 28, D | H}; int n = SAN(b, 64, 16);
    assert(n == 6 && b[0] == 12 && b[1] == D && b[2] == 26 && b[3] == 3 && b[4] == 28 && b[5] == (D | H)); }

  // --- sanitize: EMPTY kept, invalid ids dropped with their flags (pairs stay aligned) ---
  { uint8_t b[] = {12, D, 0, D, 99, 5, 28, D}; int n = SAN(b, 64, 16);
    assert(n == 6 && b[0] == 12 && b[2] == 0 && b[4] == 28 && b[5] == D); }

  // --- sanitize: the retired DATE id and a stray marker-valued id are dropped ---
  { uint8_t b[] = {4, D, 9, D}; int n = SAN(b, 64, 16);
    assert(n == 2 && b[0] == 9); }

  // --- sanitize: font out of range falls back to the default, reserved bits cleared ---
  { uint8_t b[] = {9, 20, 3, 0xC0 | 4 | H}; int n = SAN(b, 64, 16);
    assert(n == 4 && b[1] == D && b[3] == (4 | H)); }

  // --- sanitize: a valid group is preserved with each member's flags ---
  { uint8_t b[] = {2, D, 0xFF, 2, 1, 26, 4, 27, D | H}; int n = SAN(b, 64, 16);
    assert(n == 9 && b[2] == 0xFF && b[3] == 2 && b[4] == 1);
    assert(b[5] == 26 && b[6] == 4 && b[7] == 27 && b[8] == (D | H)); }

  // --- sanitize: drop invalid members, fix the count ---
  { uint8_t b[] = {0xFF, 3, 0, 26, D, 99, D, 27, D}; int n = SAN(b, 64, 16);
    assert(n == 7 && b[0] == 0xFF && b[1] == 2 && b[2] == 0 && b[3] == 26 && b[5] == 27); }

  // --- sanitize: a single valid member degrades to a plain slot ---
  { uint8_t b[] = {0xFF, 2, 1, 26, 7, 99, D}; int n = SAN(b, 64, 16);
    assert(n == 2 && b[0] == 26 && b[1] == 7); }
  // ...and a one-member group as sent is a plain slot too
  { uint8_t b[] = {0xFF, 1, 4, 26, 9}; int n = SAN(b, 64, 16);
    assert(n == 2 && b[0] == 26 && b[1] == 9); }

  // --- sanitize: an empty group is dropped ---
  { uint8_t b[] = {12, D, 0xFF, 0, 3, 9, D}; int n = SAN(b, 64, 16);
    assert(n == 4 && b[0] == 12 && b[2] == 9); }

  // --- sanitize: bad interval code (6, 7) clamped to 3 ---
  { uint8_t b[] = {0xFF, 2, 6, 26, D, 27, D}; int n = SAN(b, 64, 16);
    assert(n == 7 && b[2] == 3); }
  { uint8_t b[] = {0xFF, 2, 7, 26, D, 27, D}; int n = SAN(b, 64, 16);
    assert(n == 7 && b[2] == 3); }

  // --- group type and delimiter in the third byte (bits 3-4 type, 5-7 delimiter) ---
  { assert(WidgetList_groupByte(2, WL_GROUP_HSTACK, 5) == (2 | (2 << 3) | (5 << 5)));
    assert(WidgetList_groupByte(9, 3, 9) == (3 | (3 << 3) | (1 << 5)));   // interval clamped to 3, delim & 7
    for (int t = 0; t < 4; t++) for (int d = 0; d < 8; d++) for (int iv = 0; iv < 6; iv++) {
      uint8_t b[] = {0xFF, 2, 0, 26, D, 27, D}; b[2] = WidgetList_groupByte(iv, t, d);
      uint8_t orig = b[2];
      int n = SAN(b, 64, 16);
      assert(n == 7 && b[2] == orig);           // a round trip keeps the byte
      WidgetSlot s[2];
      assert(WidgetList_parse(b, n, s, 2) == 1);
      assert(s[0].type == t && s[0].delim == d && s[0].interval_code == iv && s[0].count == 2);
    } }
  // an old list (third byte 0..5) is a rotating group, delimiter 0
  { uint8_t b[] = {0xFF, 2, 4, 26, D, 27, D}; WidgetSlot s[1];
    assert(WidgetList_parse(b, 7, s, 1) == 1 && s[0].type == WL_GROUP_ROTATE && s[0].delim == 0 && s[0].interval_code == 4); }
  // a plain slot is rotate / delimiter 0
  { uint8_t b[] = {26, D}; WidgetSlot s[1];
    assert(WidgetList_parse(b, 2, s, 1) == 1 && s[0].type == WL_GROUP_ROTATE && s[0].delim == 0); }
  // a group degraded to a plain slot loses its type; stacks never ask for sub-minute ticks, rotate / first do
  { uint8_t b[] = {0xFF, 2, 0, 26, D, 27, D, 0xFF, 2, 0, 28, D, 29, D}; b[2] = WidgetList_groupByte(0, WL_GROUP_VSTACK, 0);
    b[9] = WidgetList_groupByte(1, WL_GROUP_ROTATE, 0);
    assert(WidgetList_minSubMinuteIntervalSec(b, 14) == 10);   // the vstack does not count
    b[9] = WidgetList_groupByte(1, WL_GROUP_FIRST, 0);
    assert(WidgetList_minSubMinuteIntervalSec(b, 14) == 10); }
  { uint8_t b[] = {0xFF, 2, 0, 26, D, 27, D}; b[2] = WidgetList_groupByte(0, WL_GROUP_HSTACK, 3);
    assert(WidgetList_minSubMinuteIntervalSec(b, 7) == 0); }
  { uint8_t b[] = {0xFF, 2, 0, 26, D, 99, D}; b[2] = WidgetList_groupByte(0, WL_GROUP_HSTACK, 3);   // one member left
    WidgetSlot s[1]; int n = SAN(b, 64, 16);
    assert(n == 2 && b[0] == 26); assert(WidgetList_parse(b, n, s, 1) == 1 && s[0].count == 1 && s[0].type == WL_GROUP_ROTATE && s[0].delim == 0); }
  // 64-byte cap: 6 members = 15 bytes; four whole groups (60), the fifth does not fit
  { uint8_t b[75]; int w = 0;
    for (int g = 0; g < 5; g++) { b[w++] = 0xFF; b[w++] = 6; b[w++] = WidgetList_groupByte(3, g % 4, g); for (int m = 0; m < 6; m++) { b[w++] = 26 + m; b[w++] = D; } }
    int n = WidgetList_sanitize(b, 75, 64, 16); assert(n == 60); }

  // --- sanitize: truncated input ---
  { uint8_t b[] = {12, D, 0xFF, 3, 1, 26, D}; int n = SAN(b, 64, 16);   // group declares 3, has 1 pair
    assert(n == 4 && b[0] == 12 && b[2] == 26); }
  { uint8_t b[] = {12, D, 0xFF, 3, 1}; int n = SAN(b, 64, 16);          // group with no members
    assert(n == 2 && b[0] == 12); }
  { uint8_t b[] = {12, D, 0xFF, 3}; int n = SAN(b, 64, 16);             // group header cut off
    assert(n == 2); }
  { uint8_t b[] = {12, D, 26}; int n = SAN(b, 64, 16);                  // odd trailing byte
    assert(n == 2 && b[0] == 12); }
  { uint8_t b[] = {0xFF}; assert(SAN(b, 64, 16) == 0); }
  assert(WidgetList_sanitize((uint8_t[]){1}, 0, 64, 16) == 0);          // empty list
  assert(WidgetList_sanitize((uint8_t[]){1}, -5, 64, 16) == 0);         // negative length

  // --- sanitize: a group claiming more than 6 members keeps 6 and does not run on ---
  { uint8_t b[] = {0xFF, 8, 1, 2,D, 3,D, 5,D, 6,D, 11,D, 14,D, 9,D, 10,D, 12, D};
    int n = SAN(b, 64, 16);
    assert(n == 3 + 12 + 2 && b[1] == 6 && b[14] == D);                   // 6 members kept, 9 and 10 cut
    assert(b[15] == 12); }                                               // the pair after the group is its own slot

  // --- storage caps: bytes ---
  { uint8_t b[] = {2, D, 3, D, 5, D, 6, D}; int n = WidgetList_sanitize(b, 8, 4, 16);
    assert(n == 4 && b[2] == 3); }                                       // 4-byte budget -> 2 slots
  { uint8_t b[] = {2, D, 0xFF, 3, 1, 5, D, 6, D, 9, D}; int n = WidgetList_sanitize(b, 11, 6, 16);
    assert(n == 2); }                                                    // the group (9 bytes) does not fit: not cut
  // 64 bytes: a longer input is read only up to the cap
  { uint8_t b[80]; for (int i = 0; i < 80; i += 2) { b[i] = 9; b[i + 1] = D; }
    assert(WidgetList_sanitize(b, 80, 64, 100) == 64); }
  // ...and 16 slots at most for the edge lists (32 would fit the bytes)
  { uint8_t b[64]; for (int i = 0; i < 64; i += 2) { b[i] = 9; b[i + 1] = D; }
    assert(WidgetList_sanitize(b, 64, 64, MAX_WIDGET_SLOTS) == 2 * MAX_WIDGET_SLOTS); }

  // --- top / bottom hold a single slot; a group counts as one ---
  { uint8_t b[] = {30, D, 9, D}; int n = SAN(b, 16, 1);
    assert(n == 2 && b[0] == 30); }
  { uint8_t b[] = {0xFF, 3, 3, 30, D, 32, D, 33, D, 9, D}; int n = SAN(b, 16, 1);
    assert(n == 9 && b[0] == 0xFF && b[1] == 3 && b[9 - 1] == D); }      // whole group, nothing after it
  { uint8_t b[] = {99, D, 35, D, 9, D}; int n = SAN(b, 16, 1);
    assert(n == 2 && b[0] == 35); }                                      // the first VALID slot counts

  // --- parse: plain slots, fonts and hide ---
  { WidgetSlot s[MAX_WIDGET_SLOTS]; uint8_t b[] = {12, D, 0, 3, 9, 5 | H};
    int n = WidgetList_parse(b, 6, s, MAX_WIDGET_SLOTS);
    assert(n == 3 && s[0].count == 1 && s[0].members[0] == 12 && s[0].flags[0] == D);
    assert(s[1].members[0] == 0 && WidgetList_flagFont(s[1].flags[0]) == 3);
    assert(s[2].members[0] == 9 && WidgetList_flagFont(s[2].flags[0]) == 5 && WidgetList_flagIdent(s[2].flags[0]) == WL_IDENT_NONE); }

  // --- parse: group -> members, per-member flags, interval ---
  { WidgetSlot s[MAX_WIDGET_SLOTS]; uint8_t b[] = {2, D, 0xFF, 3, 1, 26, 4, 27, D | H, 28, 16};
    int n = WidgetList_parse(b, 11, s, MAX_WIDGET_SLOTS);
    assert(n == 2);
    assert(s[0].count == 1 && s[0].members[0] == 2);
    assert(s[1].count == 3 && s[1].interval_code == 1);
    assert(s[1].members[0] == 26 && s[1].flags[0] == 4);
    assert(s[1].members[1] == 27 && s[1].flags[1] == (D | H));
    assert(s[1].members[2] == 28 && s[1].flags[2] == 16);
    assert(WidgetSlot_activeIndex(&s[1], 0) == 0 && WidgetSlot_activeIndex(&s[1], 10) == 1);
    assert(WidgetSlot_activeIndex(&s[0], 99) == 0); }

  // --- parse: maxSlots, and agreement with sanitize on a messy list ---
  { WidgetSlot s[2]; uint8_t b[] = {1, D, 2, D, 3, D};
    assert(WidgetList_parse(b, 6, s, 2) == 2); }
  { uint8_t raw[] = {3, 0xE0 | 4, 99, 0, 0xFF, 3, 9, 26, D, 4, D, 27, 0x30};
    WidgetSlot s[MAX_WIDGET_SLOTS];
    int n = WidgetList_parse(raw, (int)sizeof(raw), s, MAX_WIDGET_SLOTS);
    uint8_t c[sizeof(raw)]; memcpy(c, raw, sizeof(raw));
    int m = WidgetList_sanitize(c, (int)sizeof(c), 64, MAX_WIDGET_SLOTS);
    WidgetSlot s2[MAX_WIDGET_SLOTS];
    assert(WidgetList_parse(c, m, s2, MAX_WIDGET_SLOTS) == n);
    assert(n == 2 && s[0].flags[0] == (4 | H) && s[1].count == 2 && s[1].flags[1] == (16 | H));
    (void)s2; }

  // --- forEachId: members + plain ids, hidden or not ---
  { collectedN = 0; uint8_t b[] = {2, D, 0xFF, 2, 1, 26, D | H, 27, 3, 3, 4};
    WidgetList_forEachId(b, (int)sizeof(b), collect_cb, NULL);
    assert(collectedN == 4 && collected[0] == 2 && collected[1] == 26
           && collected[2] == 27 && collected[3] == 3); }

  // --- minSubMinuteIntervalSec ---
  { uint8_t none[] = {12, D, 0xFF, 2, 3, 26, D, 27, D};   // group @ 1min -> no sub-minute
    assert(WidgetList_minSubMinuteIntervalSec(none, (int)sizeof(none)) == 0); }
  { uint8_t a[] = {0xFF, 2, 1, 26, D, 27, D};             // 10s
    assert(WidgetList_minSubMinuteIntervalSec(a, (int)sizeof(a)) == 10); }
  { uint8_t a[] = {0xFF, 2, 2, 26, D, 27, D, 0xFF, 2, 1, 28, D, 146, D}; // 30s + 10s -> min 10
    assert(WidgetList_minSubMinuteIntervalSec(a, (int)sizeof(a)) == 10); }
  { uint8_t a[] = {0xFF, 1, 0, 26, D};                    // a one-member "group" does not rotate
    assert(WidgetList_minSubMinuteIntervalSec(a, (int)sizeof(a)) == 0); }

  // --- activeIndex: rotation by seconds ---
  { WidgetSlot s; s.count = 3; s.interval_code = 1; // 10s
    assert(WidgetSlot_activeIndex(&s, 0)  == 0);
    assert(WidgetSlot_activeIndex(&s, 10) == 1);
    assert(WidgetSlot_activeIndex(&s, 25) == 2);    // 20..29
    assert(WidgetSlot_activeIndex(&s, 30) == 0); }  // wraps
  { WidgetSlot s; s.count = 1;
    assert(WidgetSlot_activeIndex(&s, 12345) == 0); }

  // --- the built-in weather ids are retired: the watch drops them (the phone migrates saved lists to plugin rows) ---
  { uint8_t b[] = {7, D, 8, D, 13, D, 37, D, 40, D, 44, D, 10, D}; int n = SAN(b, 64, 16);
    assert(n == 2 && b[0] == 10); }
  { uint8_t b[] = {0xFF, 3, 1, 10, D, 37, 9, 7, D, 12, D}; int n = SAN(b, 64, 16);   // inside a group: 2 of 3 members dropped -> a plain slot
    assert(n == 4 && b[0] == 10 && b[2] == 12); }
  { uint8_t b[] = {0xFF, 2, 1, 7, D, 13, D, 10, D}; int n = SAN(b, 64, 16);          // a group left with no member vanishes
    assert(n == 2 && b[0] == 10); }
  { uint8_t b[] = {7, D | 0x80, 3, D}; int n = SAN(b, 64, 16);
    assert(n == 2 && b[0] == 3); }
  { uint8_t b[] = {9, D | 0x80, 3, D | 0x80}; int n = SAN(b, 64, 16);  // ICONONLY only where there is an icon beside a value
    assert(n == 4 && b[1] == (D | 0x80) && b[3] == D); }
  { uint8_t b[] = {10, D | 0x80 | H, 3, D | 0x80, 38, D | 0x80, 1, 0x80 | 4, 25, D | 0x80 | 0x40};
    int n = SAN(b, 64, 16);                                         // steps keeps it (and it dominates NONE/UNIT)
    assert(n == 10 && b[1] == (D | 0x80) && b[3] == D && b[5] == (D | 0x80) && b[7] == 4 && b[9] == (D | 0x80)); }
  { uint8_t b[] = {0xFF, 2, 1, 2, D | 0x80, 3, D | 0x80}; int n = SAN(b, 64, 16);   // in a group, per member
    assert(n == 7 && b[4] == (D | 0x80) && b[6] == D); }
  { const uint8_t yes[] = {2, 9, 10, 12, 20, 21, 24, 25, 38};
    int count = 0;
    for (int id = 0; id < 256; id++) { if (WidgetList_iconOnlyId((uint8_t)id)) { count++; } }
    assert(count == (int)sizeof yes + 32);   // + the 32 plugin slots 144..175
    for (unsigned k = 0; k < sizeof yes; k++) { assert(WidgetList_iconOnlyId(yes[k])); }
    assert(WidgetList_iconOnlyId(144) && WidgetList_iconOnlyId(175));
    assert(!WidgetList_iconOnlyId(143) && !WidgetList_iconOnlyId(176)); }
  // ICONONLY survives on plugin ids (a value + icon slot), alone and in a group, and is still cleared on a plain id
  { uint8_t b[] = {144, D | 0x80, 175, D | 0x40, 26, D | 0x80}; int n = SAN(b, 64, 16);
    assert(n == 6 && b[0] == 144 && b[1] == (D | 0x80) && b[2] == 175 && b[3] == (D | 0x40) && b[4] == 26 && b[5] == D); }
  { uint8_t b[] = {0xFF, 2, 1, 150, D | 0x80, 151, 4 | 0x80}; int n = SAN(b, 64, 16);
    assert(n == 7 && b[4] == (D | 0x80) && b[6] == (4 | 0x80)); }
  { uint8_t b[] = {144, 5 | 0x80 | 0x20}; int n = SAN(b, 64, 16);   // ICONONLY dominates NONE on a plugin id too
    assert(n == 2 && b[1] == (5 | 0x80)); }
  { uint8_t b[] = {23, D, 9, D, 128, D, 143, D, 10, D}; int n = SAN(b, 64, 16);   // retired Tuya ids are dropped
    assert(n == 4 && b[0] == 9 && b[2] == 10); }
  // --- battery merge: legacy id 36 reads as id 2 + ICONONLY, font kept ---
  { uint8_t b[] = {36, 5}; int n = SAN(b, 64, 16);
    assert(n == 2 && b[0] == 2 && b[1] == (5 | 0x80)); }
  { uint8_t b[] = {36, D | H}; int n = SAN(b, 64, 16);              // NONE/UNIT dropped
    assert(n == 2 && b[0] == 2 && b[1] == (D | 0x80)); }
  { uint8_t b[] = {36, D | 0x40}; int n = SAN(b, 64, 16);
    assert(n == 2 && b[0] == 2 && b[1] == (D | 0x80)); }
  { uint8_t b[] = {0xFF, 3, 1, 10, D, 36, 9, 12, D}; int n = SAN(b, 64, 16);   // inside a group
    assert(n == 9 && b[5] == 2 && b[6] == (9 | 0x80) && b[7] == 12 && b[8] == D); }
  { uint8_t b[] = {2, D | H, 36, D}; int n = SAN(b, 64, 16);        // both present: two id-2 slots
    assert(n == 4 && b[0] == 2 && b[1] == (D | H) && b[2] == 2 && b[3] == (D | 0x80)); }
  { uint8_t b[] = {36, 4, 37, 6, 12, D}; int n = SAN(b, 64, 16);           // the battery merge stays, the retired weather icon is dropped
    assert(n == 4 && b[0] == 2 && b[1] == (4 | 0x80) && b[2] == 12 && b[3] == D); }
  { uint8_t b[] = {36, D, 2, D | 0x80}; WidgetSlot s[4];
    int n = WidgetList_parse(b, sizeof b, s, 4);
    assert(n == 2 && s[0].members[0] == 2 && s[1].members[0] == 2);
    assert(WidgetList_flagIdent(s[0].flags[0]) == WL_IDENT_ICONONLY);
    assert(s[0].flags[0] == s[1].flags[0]); }
  { uint8_t b[] = {36, D}; collectedN = 0;                          // the auto-battery scan sees id 2
    WidgetList_forEachId(b, sizeof b, collect_cb, NULL);
    assert(collectedN == 1 && collected[0] == 2); }
  { uint8_t b[] = {2, D | 0x80}; int n = SAN(b, 64, 16);            // idempotent (battery)
    assert(n == 2 && b[0] == 2 && b[1] == (D | 0x80)); }
  { uint8_t b[] = {9, D | 0x80}; int n = SAN(b, 64, 16);            // idempotent
    assert(n == 2 && b[0] == 9 && b[1] == (D | 0x80)); }

  printf("All widget_list tests passed\n");
  return 0;
}
