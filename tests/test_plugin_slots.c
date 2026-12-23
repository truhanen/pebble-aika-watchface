// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_plugin_slots.c src/c/plugin_slots.c src/c/date_format.c src/c/text_case.c
#include "plugin_slots.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define US "\x1f"

int main(void) {
  PluginSlot slots[PLUGIN_SLOT_COUNT];
  memset(slots, 0, sizeof(slots));

  // two records; the second has an empty unit
  assert(PluginSlots_parse("0" US "18.3" US "\xc2\xb0" "C" US "0" US "" US "2" US "--" US "" US "0" US "", slots) == 2);
  assert(PluginSlots_get(slots, 0) == &slots[0]);
  assert(strcmp(slots[0].value, "18.3") == 0);
  assert(strcmp(slots[0].unit, "\xc2\xb0" "C") == 0);
  assert(strcmp(slots[2].value, "--") == 0);
  assert(slots[2].unit[0] == '\0');
  assert(PluginSlots_get(slots, 1) == NULL);          // never received
  assert(PluginSlots_get(slots, 32) == NULL);         // out of range

  // an EMPTY value (the plugin had nothing) is a received slot: get() is non-NULL, so no cold poll
  assert(PluginSlots_parse("4" US "" US "" US "0" US "", slots) == 1);
  assert(PluginSlots_get(slots, 4) == &slots[4]);
  assert(slots[4].value[0] == '\0' && slots[4].unit[0] == '\0' && slots[4].kind == PLUGIN_KIND_NUMBER && !slots[4].has_raw);
  // ...also as the last record of a message (the phone ends it with the empty raw field)
  assert(PluginSlots_parse("0" US "1" US "" US "0" US "" US "31" US "" US "" US "0" US "", slots) == 2);
  assert(PluginSlots_get(slots, 31) == &slots[31] && slots[31].value[0] == '\0');
  assert(strcmp(slots[0].value, "1") == 0);

  // unused tail bytes are zero, so persisted blobs are deterministic
  {
    PluginSlot dirty[PLUGIN_SLOT_COUNT];
    memset(dirty, 0xAA, sizeof(dirty));
    assert(PluginSlots_parse("3" US "18.3" US "C" US "0", dirty) == 1);
    for (int i = 5; i < PLUGIN_VALUE_LEN; i++) { assert(dirty[3].value[i] == 0); }
    for (int i = 2; i < PLUGIN_UNIT_LEN; i++) { assert(dirty[3].unit[i] == 0); }
  }

  // a later message updates only the slots it mentions
  assert(PluginSlots_parse("0" US "-4" US "\xc2\xb0" "C" US "0", slots) == 1);
  assert(strcmp(slots[0].value, "-4") == 0);
  assert(strcmp(slots[2].value, "--") == 0);
  assert(PluginSlots_get(slots, 2) != NULL);

  // a full 32-record message, as the phone sends it
  {
    char msg[1024] = "";
    for (int i = 0; i < 32; i++) {
      char rec[48];
      snprintf(rec, sizeof(rec), "%s%d" US "%d" US "u%d" US "0" US "%d", i ? US : "", i, i * 10, i, i * 10);
      strcat(msg, rec);
    }
    assert(PluginSlots_parse(msg, slots) == 32);
    assert(strcmp(slots[31].value, "310") == 0);
    assert(strcmp(slots[31].unit, "u31") == 0);
    assert(strcmp(slots[15].value, "150") == 0);
    assert(strcmp(slots[7].value, "70") == 0);
  }

  // out-of-range slot index skipped; truncated trailing record dropped
  assert(PluginSlots_parse("32" US "1" US "x" US "0", slots) == 0);
  assert(PluginSlots_parse("3" US "9" US "m" US "0" US "" US "4" US "5" US "u", slots) == 1);   // slot 4 lacks its icon field
  assert(strcmp(slots[3].value, "9") == 0);
  assert(strcmp(slots[4].value, "40") == 0);          // untouched by the truncated record
  assert(PluginSlots_parse("5", slots) == 0);
  assert(PluginSlots_parse("", slots) == 0);
  assert(PluginSlots_parse(NULL, slots) == 0);

  // the raw field: plain decimal -> milli, a 4-field record (or an empty 5th) has none
  {
    PluginSlot r[PLUGIN_SLOT_COUNT];
    memset(r, 0, sizeof(r));
    assert(PluginSlots_parse("0" US "18.3" US "C" US "0" US "18.3" US "1" US "-4" US "C" US "1" US "-4" US "2" US "--" US "" US "0" US "", r) == 3);
    assert(r[0].has_raw && r[0].raw_milli == 18300);
    assert(r[1].has_raw && r[1].raw_milli == -4000 && r[1].hasIcon);
    assert(!r[2].has_raw && r[2].raw_milli == 0);
    assert(PluginSlots_parse("0" US "18.3" US "C" US "0", r) == 1);       // 4 fields: no raw (and cleared)
    assert(!r[0].has_raw && r[0].raw_milli == 0);
    assert(PluginSlots_parse("0" US "1" US "" US "0" US "1", r) == 1 && r[0].has_raw && r[0].raw_milli == 1000);   // boolean raw 1
    assert(PluginSlots_parse("0" US "1" US "" US "0" US "0", r) == 1 && r[0].has_raw && r[0].raw_milli == 0);
    assert(PluginSlots_parse("0" US "x" US "" US "0" US "abc", r) == 1 && !r[0].has_raw);   // not a number
    assert(PluginSlots_parse("0" US "x" US "" US "0" US "5" US "3" US "9" US "u" US "0" US "7.0005", r) == 2);
    assert(r[0].raw_milli == 5000 && r[3].raw_milli == 7001);
  }
  {
    int32_t m = 99;
    assert(PluginRaw_parse("0", &m) && m == 0);
    assert(PluginRaw_parse("-0", &m) && m == 0);
    assert(PluginRaw_parse("18.3", &m) && m == 18300);
    assert(PluginRaw_parse("-18.3", &m) && m == -18300);
    assert(PluginRaw_parse("+3", &m) && m == 3000);
    assert(PluginRaw_parse(".5", &m) && m == 500);
    assert(PluginRaw_parse("5.", &m) && m == 5000);
    assert(PluginRaw_parse("0.0004", &m) && m == 0);          // below half a milli: rounds to 0
    assert(PluginRaw_parse("0.0005", &m) && m == 1);          // half away from zero
    assert(PluginRaw_parse("-0.0005", &m) && m == -1);
    assert(PluginRaw_parse("1.2344", &m) && m == 1234);
    assert(PluginRaw_parse("1.2346", &m) && m == 1235);
    assert(PluginRaw_parse("0.9996", &m) && m == 1000);
    assert(PluginRaw_parse("2147483.647", &m) && m == INT32_MAX);
    assert(PluginRaw_parse("2147483.6474", &m) && m == INT32_MAX);
    assert(PluginRaw_parse("2147483.648", &m) && m == INT32_MAX);   // clamped
    assert(PluginRaw_parse("99999999999", &m) && m == INT32_MAX);
    assert(PluginRaw_parse("99999999999999999999", &m) && m == INT32_MAX);   // 20 digits: no overflow
    assert(PluginRaw_parse("-2147483.648", &m) && m == INT32_MIN);
    assert(PluginRaw_parse("-99999999999", &m) && m == INT32_MIN);
    m = 77;
    assert(!PluginRaw_parse("", &m) && m == 77);
    assert(!PluginRaw_parse("-", &m) && !PluginRaw_parse(".", &m) && !PluginRaw_parse("1e5", &m));
    assert(!PluginRaw_parse("1,5", &m) && !PluginRaw_parse("--", &m) && !PluginRaw_parse("12abc", &m));
    assert(!PluginRaw_parse("123456789012345678901", &m) && !PluginRaw_parse(NULL, &m) && m == 77);
  }
  assert(sizeof(PluginSlot) == 32);   // persisted: 8 per blob = 256 bytes; an older 27-byte-slot blob is size-dropped

  // over-long fields are cut to the buffers, never in the middle of a UTF-8 character
  PluginSlots_parse("6" US "123456789012345" US "\xc2\xb0\xc2\xb0\xc2\xb0\xc2\xb0\xc2\xb0\xc2\xb0" US "0", slots);
  assert(strlen(slots[6].value) == PLUGIN_VALUE_LEN - 1);
  assert(strcmp(slots[6].unit, "\xc2\xb0\xc2\xb0\xc2\xb0\xc2\xb0\xc2\xb0") == 0);   // 10 of 11 bytes: the 6th would split

  // the icon marker makes a slot an icon slot; a number makes it a number slot again
  PluginSlots_parse("7" US "@" US "" US "0", slots);
  assert(slots[7].has && slots[7].kind == PLUGIN_KIND_ICON && slots[7].hasIcon);   // an icon slot always has its bitmap
  assert(slots[3].kind == PLUGIN_KIND_NUMBER);
  PluginSlots_parse("7" US "18" US "C" US "0", slots);
  assert(slots[7].kind == PLUGIN_KIND_NUMBER && !slots[7].hasIcon);
  PluginSlots_parse("7" US "@x" US "" US "0", slots);
  assert(slots[7].kind == PLUGIN_KIND_NUMBER);

  // a value+icon slot: NUMBER kind with the icon flag; the flag follows the latest record
  PluginSlots_parse("20" US "21.5" US "\xc2\xb0" "C" US "1", slots);
  assert(slots[20].has && slots[20].kind == PLUGIN_KIND_NUMBER && slots[20].hasIcon);
  assert(strcmp(slots[20].value, "21.5") == 0 && strcmp(slots[20].unit, "\xc2\xb0" "C") == 0);
  PluginSlots_parse("20" US "22" US "\xc2\xb0" "C" US "0", slots);
  assert(!slots[20].hasIcon);
  PluginSlots_parse("31" US "1" US "" US "1", slots);   // the last slot, empty unit, flag ends the string
  assert(slots[31].hasIcon && slots[31].unit[0] == '\0');

  // persistence: 4 blobs of 8 slots, each below the 256-byte persist value limit
  _Static_assert(PLUGIN_SLOT_COUNT == 32, "32 plugin slots (ids 144..175)");
  _Static_assert(sizeof(PluginSlot) * 8 <= 256, "8 slots fit one persist value");
  _Static_assert(sizeof(PluginSlot) * 8 * 4 == sizeof(PluginSlot) * PLUGIN_SLOT_COUNT, "4 blobs cover all slots");

  // icon validation: 1..92 a side (a stack: a row up to 2 x 46 wide, a column 2 x 46 high), at most 1300 bitmap bytes,
  // palette 3 bytes, pixels h * ceil(w/2)
  assert(PLUGIN_ICON_MAX_PIXELS == 1300 && PLUGIN_ICON_MAX_DIM == 92);
  assert(PluginIcon_valid(46, 46, 3, 1058));
  assert(!PluginIcon_valid(46, 46, 3, 1057));
  assert(PluginIcon_valid(47, 46, 3, 1104));                 // a stack row 47 wide
  assert(PluginIcon_valid(56, 46, 3, 1288) && PluginIcon_valid(111 / 2 + 1, 23, 3, 28 * 23));
  assert(PluginIcon_valid(92, 28, 3, 46 * 28));              // 1288 bytes
  assert(!PluginIcon_valid(92, 29, 3, 46 * 29));             // 1334 bytes: over one AppMessage
  assert(!PluginIcon_valid(92, 46, 3, 46 * 46));             // 2116 bytes
  assert(PluginIcon_valid(28, 92, 3, 14 * 92));              // a column
  assert(!PluginIcon_valid(93, 10, 3, 47 * 10) && !PluginIcon_valid(10, 93, 3, 5 * 93));
  assert(PluginIcon_valid(23, 23, 3, 276));
  assert(PluginIcon_valid(24, 23, 3, 276));
  assert(PluginIcon_valid(5, 4, 3, 12));
  assert(!PluginIcon_valid(23, 23, 3, 275));
  assert(!PluginIcon_valid(23, 23, 2, 276));
  assert(!PluginIcon_valid(24, 23, 3, 275));
  assert(!PluginIcon_valid(0, 5, 3, 0));
  assert(!PluginIcon_valid(5, 24, 3, 289));

  // rows are copied into a (possibly wider) destination stride, padding zeroed
  {
    uint8_t src[2 * 3] = { 1, 2, 3, 4, 5, 6 };            // w=5 -> 3 bytes per row, h=2
    uint8_t dst[2 * 4];
    memset(dst, 0xee, sizeof(dst));
    PluginIcon_copyRows(dst, 4, src, 5, 2);
    uint8_t want[8] = { 1, 2, 3, 0, 4, 5, 6, 0 };
    assert(memcmp(dst, want, 8) == 0);
    uint8_t tight[6];
    PluginIcon_copyRows(tight, 3, src, 5, 2);
    assert(memcmp(tight, src, 6) == 0);
  }

  // palette: black -> stroke, white -> fill, clear stays clear
  assert(PluginIcon_colour(0, 0xc0, 0xff) == 0xc0);
  assert(PluginIcon_colour(1, 0xc0, 0xf0) == 0xf0);
  assert(PluginIcon_colour(2, 0xc0, 0xff) == 0x00);
  assert(PluginIcon_colour(9, 0xc0, 0xff) == 0x00);

  // timestamps: "T<week><later><date><minutes>" makes a TIME slot (kept verbatim, formatted at draw time)
  PluginSlots_parse("8" US "T00a0hohxp" US "" US "0", slots);
  assert(slots[8].has && slots[8].kind == PLUGIN_KIND_TIME && !slots[8].hasIcon);
  assert(strcmp(slots[8].value, "T00a0hohxp") == 0);
  PluginSlots_parse("8" US "T00a0hohxp" US "" US "1", slots);      // a timestamp with an icon property
  assert(slots[8].kind == PLUGIN_KIND_TIME && slots[8].hasIcon);
  PluginSlots_parse("8" US "T" US "" US "0", slots);                // not a timestamp
  assert(slots[8].kind == PLUGIN_KIND_NUMBER);
  PluginSlots_parse("8" US "T12x" US "" US "0", slots);
  assert(slots[8].kind == PLUGIN_KIND_NUMBER);
  PluginSlots_parse("8" US "18.3" US "" US "0", slots);
  assert(slots[8].kind == PLUGIN_KIND_NUMBER);
  {
    int64_t e = 0;
    PluginTimeFmt f;
    // parsing: "T<week><later><date><6 base-36 digits of epoch minutes>"
    assert(PluginTime_parse("T00a0hohxp", &e, &f) && e == 29696461LL * 60);
    assert(f.week == PLUGIN_TW_WEEKDAY_TIME && f.later == PLUGIN_TW_SAME && f.dateId == 26);
    assert(PluginTime_parse("T000000000", NULL, NULL) == false);                       // 9 bytes
    assert(PluginTime_parse("T00a000000", &e, NULL) && e == 0);
    assert(PluginTime_parse("T4" "3" "r" "zzzzzz", &e, &f) && e == 2176782335LL * 60);
    assert(f.week == PLUGIN_TW_PLUS && f.later == PLUGIN_TW_DATE && f.dateId == 53);
    assert(PluginTime_parse("T12" "j" "000001", &e, &f) && e == 60 && f.week == 1 && f.later == 2 && f.dateId == 45);
    assert(PluginTime_parse("T03" "i" "000001", &e, &f) && f.week == 0 && f.later == 3 && f.dateId == 34);
    assert(!PluginTime_parse("T50a0hohxp", &e, &f));     // week 5
    assert(!PluginTime_parse("T01a0hohxp", &e, &f));     // later 1 does not exist
    assert(!PluginTime_parse("T04a0hohxp", &e, &f));     // later 4 (time +) does not exist
    assert(!PluginTime_parse("T00s0hohxp", &e, &f));     // date index 18
    assert(!PluginTime_parse("T00A0hohxp", &e, &f));     // uppercase
    assert(!PluginTime_parse("T00a0hoHxp", &e, &f));     // uppercase digit
    assert(!PluginTime_parse("T00a0hoh-p", &e, &f));
    assert(!PluginTime_parse("T00a0hohxpp", &e, &f));    // 11 bytes
    assert(!PluginTime_parse("U00a0hohxp", &e, &f) && !PluginTime_parse("D00a0g1l", &e, &f));
    assert(!PluginTime_parse("", &e, &f) && !PluginTime_parse("T", &e, &f) && !PluginTime_parse("1781787680", &e, &f));
    assert(!PluginTime_parse("T1781787680", &e, &f) && !PluginTime_parse("@", &e, &f) && !PluginTime_parse(NULL, &e, &f));
    PluginSlots_parse("8" US "T01a0hohxp" US "" US "0", slots);
    assert(slots[8].kind == PLUGIN_KIND_NUMBER);
    PluginSlots_parse("8" US "T43r0hohxp" US "" US "0", slots);
    assert(slots[8].kind == PLUGIN_KIND_TIME && strcmp(slots[8].value, "T43r0hohxp") == 0);
    // every field value is accepted and round trips
    for (int w = 0; w <= 4; w++) {
      for (int l = 0; l <= 3; l++) {
        if (l == 1) { continue; }
        for (int d = 0; d < PLUGIN_TIME_DATE_COUNT; d++) {
          char v[11] = { 'T', (char)('0' + w), (char)('0' + l), (char)('a' + d), '0', '0', '0', '0', '0', '1', 0 };
          assert(PluginTime_parse(v, &e, &f) && e == 60 && f.week == w && f.later == l);
          static const uint8_t ids[18] = { 26, 27, 28, 29, 30, 31, 32, 33, 34, 45, 46, 47, 48, 49, 50, 51, 52, 53 };
          assert(f.dateId == ids[d]);
        }
      }
    }
  }

  // day arithmetic: local calendar days between two dates (year boundary, leap day, month ends)
  assert(PluginTime_daysAhead(2026, 12, 3, 2026, 12, 3) == 0);
  assert(PluginTime_daysAhead(2026, 12, 3, 2026, 12, 4) == 1);
  assert(PluginTime_daysAhead(2026, 12, 3, 2026, 12, 9) == 6);
  assert(PluginTime_daysAhead(2026, 12, 3, 2026, 12, 10) == 7);
  assert(PluginTime_daysAhead(2026, 12, 31, 2027, 1, 1) == 1);
  assert(PluginTime_daysAhead(2026, 12, 28, 2027, 1, 3) == 6);
  assert(PluginTime_daysAhead(2026, 12, 28, 2027, 1, 4) == 7);
  assert(PluginTime_daysAhead(2027, 1, 1, 2026, 12, 31) == -1);
  assert(PluginTime_daysAhead(2028, 2, 28, 2028, 3, 1) == 2);       // leap year
  assert(PluginTime_daysAhead(2027, 2, 28, 2027, 3, 1) == 1);
  assert(PluginTime_daysAhead(2026, 1, 1, 2027, 1, 1) == 365);
  assert(PluginTime_daysAhead(1999, 12, 31, 2000, 3, 1) == 61);

  {
    char b[32];
    static const char *WD = "MA", *MON = "JOU";
    PluginTimeFmt wk   = { PLUGIN_TW_WEEKDAY_TIME, PLUGIN_TW_SAME, 26 };
    // today and the past: always "H:MM", in every mode; 24 h / 12 h (no suffix)
    PluginTimeFmt all[] = { { 0, 0, 26 }, { 1, 2, 33 }, { 2, 3, 46 }, { 3, 3, 53 }, { 4, 2, 26 } };
    for (unsigned i = 0; i < sizeof(all) / sizeof(all[0]); i++) {
      for (int ahead = -3; ahead <= 0; ahead++) {
        PluginTime_format(&all[i], true, 0, 5, ahead, 2026, 12, 3, "KE", MON, b, sizeof(b));   assert(strcmp(b, "0:05") == 0);
        PluginTime_format(&all[i], true, 13, 40, ahead, 2026, 12, 3, "KE", MON, b, sizeof(b)); assert(strcmp(b, "13:40") == 0);
        PluginTime_format(&all[i], false, 0, 5, ahead, 2026, 12, 3, "KE", MON, b, sizeof(b));  assert(strcmp(b, "12:05") == 0);
        PluginTime_format(&all[i], false, 13, 40, ahead, 2026, 12, 3, "KE", MON, b, sizeof(b)); assert(strcmp(b, "1:40") == 0);
        PluginTime_format(&all[i], false, 12, 0, ahead, 2026, 12, 3, "KE", MON, b, sizeof(b)); assert(strcmp(b, "12:00") == 0);
      }
    }
    // no format: the time
    PluginTime_format(NULL, true, 9, 30, 3, 2026, 12, 7, WD, MON, b, sizeof(b)); assert(strcmp(b, "9:30") == 0);
    // this week (1..6 days ahead): weekday + time, 24 / 12 h
    PluginTime_format(&wk, true, 9, 30, 1, 2026, 12, 7, WD, MON, b, sizeof(b));    assert(strcmp(b, "Ma 9:30") == 0);
    PluginTime_format(&wk, false, 15, 5, 6, 2026, 12, 7, WD, MON, b, sizeof(b));   assert(strcmp(b, "Ma 3:05") == 0);
    // boundary: 7 days ahead with later = same still follows week; later date takes over exactly at 7
    {
      PluginTimeFmt f = { PLUGIN_TW_WEEKDAY, PLUGIN_TW_DATE_TIME, 26 };
      PluginTime_format(&f, true, 9, 30, 1, 2026, 12, 4, "PE", MON, b, sizeof(b)); assert(strcmp(b, "Pe") == 0);
      PluginTime_format(&f, true, 9, 30, 6, 2026, 12, 9, "TI", MON, b, sizeof(b)); assert(strcmp(b, "Ti") == 0);
      PluginTime_format(&f, true, 9, 30, 7, 2026, 12, 10, "TO", MON, b, sizeof(b)); assert(strcmp(b, "10.12. 9:30") == 0);
      PluginTime_format(&f, false, 21, 30, 30, 2027, 1, 2, "LA", MON, b, sizeof(b)); assert(strcmp(b, "2.1. 9:30") == 0);
      PluginTimeFmt g = { PLUGIN_TW_PLUS, PLUGIN_TW_DATE, 46 };
      PluginTime_format(&g, true, 3, 15, 2, 2026, 12, 5, WD, MON, b, sizeof(b));   assert(strcmp(b, "3:15+") == 0);
      PluginTime_format(&g, true, 3, 15, 6, 2026, 12, 9, WD, MON, b, sizeof(b));   assert(strcmp(b, "3:15+") == 0);
      PluginTime_format(&g, true, 3, 15, 7, 2026, 12, 10, WD, MON, b, sizeof(b));  assert(strcmp(b, "10 Jou") == 0);
      PluginTimeFmt h = { PLUGIN_TW_DATE_TIME, PLUGIN_TW_SAME, 49 };
      PluginTime_format(&h, true, 9, 30, 3, 2026, 12, 8, "TI", MON, b, sizeof(b));   assert(strcmp(b, "12/8 9:30") == 0);
      PluginTime_format(&h, true, 9, 30, 400, 2028, 1, 8, "TI", MON, b, sizeof(b));  assert(strcmp(b, "1/8 9:30") == 0);   // same as this week
      PluginTimeFmt i = { PLUGIN_TW_DATE, PLUGIN_TW_SAME, 53 };
      PluginTime_format(&i, true, 9, 30, 3, 2026, 12, 8, "TI", MON, b, sizeof(b));   assert(strcmp(b, "Ti 12/8") == 0);
      PluginTime_format(&i, true, 9, 30, 9, 2026, 12, 14, "MA", MON, b, sizeof(b));  assert(strcmp(b, "Ma 12/14") == 0);
      PluginTimeFmt j = { PLUGIN_TW_WEEKDAY_TIME, PLUGIN_TW_DATE, 51 };
      PluginTime_format(&j, true, 12, 40, 20, 2026, 12, 28, "MA", MON, b, sizeof(b)); assert(strcmp(b, "12/28/2026") == 0);
      PluginTimeFmt k = { PLUGIN_TW_DATE_TIME, PLUGIN_TW_DATE_TIME, 51 };
      PluginTime_format(&k, true, 12, 40, 20, 2026, 12, 28, "MA", MON, b, sizeof(b)); assert(strcmp(b, "12/28/2026 12:40") == 0 && strlen(b) == 16);
    }
    // each DATE format with date + time and date alone
    {
      static const struct { int id; const char *dt; const char *d; } T[] = {
        { 26, "8.12. 9:30", "8.12." }, { 27, "08.12. 9:30", "08.12." }, { 28, "08.12 9:30", "08.12" },
        { 33, "08 Jou 9:30", "08 Jou" }, { 34, "2026-12-08 9:30", "2026-12-08" }, { 46, "8 Jou 9:30", "8 Jou" },
        { 47, "8 Ti 9:30", "8 Ti" }, { 48, "08 Ti 9:30", "08 Ti" }, { 49, "12/8 9:30", "12/8" },
        { 50, "12/08 9:30", "12/08" }, { 51, "12/8/2026 9:30", "12/8/2026" }, { 52, "Jou 8 9:30", "Jou 8" },
        { 53, "Ti 12/8 9:30", "Ti 12/8" } };
      for (unsigned t = 0; t < sizeof(T) / sizeof(T[0]); t++) {
        PluginTimeFmt a = { PLUGIN_TW_DATE_TIME, PLUGIN_TW_SAME, (uint8_t)T[t].id };
        PluginTimeFmt c = { PLUGIN_TW_DATE, PLUGIN_TW_SAME, (uint8_t)T[t].id };
        PluginTime_format(&a, true, 9, 30, 5, 2026, 12, 8, "TI", MON, b, sizeof(b)); assert(strcmp(b, T[t].dt) == 0);
        PluginTime_format(&c, true, 9, 30, 5, 2026, 12, 8, "TI", MON, b, sizeof(b)); assert(strcmp(b, T[t].d) == 0);
      }
    }
  }

  // ---- icon RLE round trips ----
  {
    srand(12345);
    static const uint8_t dims[][2] = {{1,1},{2,1},{1,7},{15,12},{23,23},{30,24},{45,45},{46,46},{7,46},{46,3}};
    for (unsigned d = 0; d < sizeof(dims) / sizeof(dims[0]); d++) {
      uint8_t w = dims[d][0], h = dims[d][1];
      size_t stride = (w + 1) / 2, bytes = (size_t)h * stride;
      uint8_t src[PLUGIN_ICON_MAX_PIXELS], dec[PLUGIN_ICON_MAX_PIXELS], enc[2 * PLUGIN_ICON_MAX_PIXELS + 8];
      for (int mode = 0; mode < 4; mode++) {   // 0 random 0..2, 1 all clear, 2 all black, 3 mostly one value
        memset(src, 0, sizeof(src));
        for (uint8_t y = 0; y < h; y++) {
          for (uint8_t x = 0; x < w; x++) {
            uint8_t v = mode == 0 ? (uint8_t)(rand() % 3) : mode == 1 ? 2 : mode == 2 ? 0 : (rand() % 20 ? 2 : 1);
            src[y * stride + x / 2] |= (x & 1) ? v : (uint8_t)(v << 4);
          }
        }
        size_t n = PluginIcon_rleEncode(src, w, h, enc, sizeof(enc));
        assert(n > 0);
        if (mode == 1) { assert(n == ((size_t)w * h + 63) / 64); }   // runs cross rows, 64 per byte
        memset(dec, 0xAA, sizeof(dec));
        assert(PluginIcon_rleDecode(enc, n, w, h, dec));
        assert(memcmp(src, dec, bytes) == 0);
        if (n > 1) {   // too short / too long / wrong size are refused
          assert(!PluginIcon_rleDecode(enc, n - 1, w, h, dec));
        }
        enc[n] = 0x80;   // one more valid run (index 2, run 1)
        assert(!PluginIcon_rleDecode(enc, n + 1, w, h, dec));
        assert(!PluginIcon_rleDecode(enc, n, (uint8_t)(w == 46 ? 45 : w + 1), h, dec));   // wrong size
      }
    }
    // Worst case: 46 x 46 alternating (no runs) needs one byte per pixel: 2116 bytes.
    uint8_t src[PLUGIN_ICON_MAX_PIXELS], enc[2200], dec[PLUGIN_ICON_MAX_PIXELS];
    for (int i = 0; i < PLUGIN_ICON_MAX_PIXELS; i++) { src[i] = 0x01; }   // 0,1,0,1...
    assert(PluginIcon_rleEncode(src, 46, 46, enc, sizeof(enc)) == 46u * 46u);
    assert(PluginIcon_rleEncode(src, 46, 46, enc, 253) == 0);            // does not fit the cap
    assert(PluginIcon_rleDecode(enc, 46 * 46, 46, 46, dec) && memcmp(src, dec, 46 * 23) == 0);
    // An index above 2 cannot be coded, an index-3 byte cannot be decoded; bad sizes are refused.
    uint8_t bad[2] = { 0x30, 0x00 };
    assert(PluginIcon_rleEncode(bad, 2, 1, enc, sizeof(enc)) == 0);
    uint8_t three = 0xC1;   // index 3, run 2
    assert(!PluginIcon_rleDecode(&three, 1, 2, 1, dec));
    assert(PluginIcon_rleEncode(src, 0, 5, enc, sizeof(enc)) == 0 && PluginIcon_rleEncode(src, 93, 5, enc, sizeof(enc)) == 0);
    assert(!PluginIcon_rleDecode(enc, 1, 0, 5, dec));
    // Pad nibble of an odd width is ignored on encode and zero on decode.
    uint8_t odd[2] = { 0x21, 0x2F };   // 3 x 1: pixels 2, 1, 2 and a junk pad nibble
    size_t n = PluginIcon_rleEncode(odd, 3, 1, enc, sizeof(enc));
    assert(n == 3 && PluginIcon_rleDecode(enc, n, 3, 1, dec) && dec[0] == 0x21 && dec[1] == 0x20);
    // A cropped mono cloud-like glyph (mostly runs) stays far below the per-key limit.
    memset(src, 0x22, sizeof(src));
    assert(PluginIcon_rleEncode(src, 30, 24, enc, sizeof(enc)) == (30u * 24u + 63) / 64);
  }

  // ---- colour images: validity, record round trips, old records ----
  {
    assert(PluginIcon_validColour(46, 46, 16, 1058) && PluginIcon_validColour(46, 46, 1, 1058));
    assert(PluginIcon_validColour(5, 4, 3, 12) && PluginIcon_validColour(5, 4, 8, 12));
    assert(!PluginIcon_validColour(46, 46, 0, 1058) && !PluginIcon_validColour(46, 46, 17, 1058));
    assert(!PluginIcon_validColour(46, 46, 16, 1057) && !PluginIcon_validColour(93, 46, 16, 47 * 46) && PluginIcon_validColour(47, 46, 16, 1104) && !PluginIcon_validColour(92, 46, 16, 46 * 46) && !PluginIcon_validColour(0, 4, 3, 0));
    assert(!PluginIcon_valid(5, 4, 8, 12));   // a theme icon still takes exactly 3 palette bytes
    srand(777);
    static const uint8_t dims[][2] = {{1,1},{2,1},{1,7},{15,12},{23,23},{46,46},{7,46},{46,3},{31,17}};
    for (unsigned d = 0; d < sizeof(dims) / sizeof(dims[0]); d++) {
      uint8_t w = dims[d][0], h = dims[d][1];
      size_t stride = (w + 1) / 2, bytes = (size_t)h * stride;
      for (int pl = 1; pl <= 16; pl += (pl < 3 ? 1 : 6)) {
        for (int mode = 0; mode < 3; mode++) {   // 0 random, 1 flat, 2 mostly one index
          uint8_t src[PLUGIN_ICON_MAX_PIXELS], dec[PLUGIN_ICON_MAX_PIXELS], pal[16], pal2[16], enc[2200];
          memset(src, 0, sizeof(src));
          for (int i = 0; i < pl; i++) { pal[i] = (uint8_t)(rand() & 0xFF); }
          for (uint8_t y = 0; y < h; y++) {
            for (uint8_t x = 0; x < w; x++) {
              uint8_t v = mode == 0 ? (uint8_t)(rand() % pl) : mode == 1 ? (uint8_t)(pl - 1) : (rand() % 25 ? 0 : (uint8_t)(rand() % 16));
              src[y * stride + x / 2] |= (x & 1) ? v : (uint8_t)(v << 4);
            }
          }
          size_t n = PluginIcon_colourEncode(src, w, h, pal, (uint8_t)pl, enc, sizeof(enc));
          assert(n >= 4u + pl + 1);
          assert(enc[0] == PLUGIN_ICON_COLOUR_MARK && enc[1] == w && enc[2] == h && enc[3] == pl);
          if (mode == 1) { assert(n == 4u + pl + ((size_t)w * h + 15) / 16); }   // runs cross rows, 16 per byte
          uint8_t dw = 0, dh = 0, dpl = 0;
          memset(dec, 0xAA, sizeof(dec));
          assert(PluginIcon_colourDecode(enc, n, &dw, &dh, pal2, &dpl, dec));
          assert(dw == w && dh == h && dpl == pl && memcmp(pal, pal2, (size_t)pl) == 0);
          for (int i = pl; i < 16; i++) { assert(pal2[i] == 0); }
          assert(memcmp(src, dec, bytes) == 0);
          assert(!PluginIcon_colourDecode(enc, n - 1, &dw, &dh, pal2, &dpl, dec));     // short
          enc[n] = 0x00;
          assert(!PluginIcon_colourDecode(enc, n + 1, &dw, &dh, pal2, &dpl, dec));     // long
          assert(!PluginIcon_colourDecode(enc, 4u + pl, &dw, &dh, pal2, &dpl, dec));   // no runs
        }
      }
    }
    // A flat 46 x 46 colour image fits the 256-byte value; random noise does not.
    uint8_t src[PLUGIN_ICON_MAX_PIXELS], enc[2200], pal[16] = { 0xC0, 0xF0 };
    memset(src, 0x11, sizeof(src));
    size_t n = PluginIcon_colourEncode(src, 46, 46, pal, 2, enc, 256);
    assert(n == 4u + 2 + (46u * 46u + 15) / 16 && n <= 256);
    for (int i = 0; i < PLUGIN_ICON_MAX_PIXELS; i++) { src[i] = 0x01; }   // alternating 0,1
    assert(PluginIcon_colourEncode(src, 46, 46, pal, 2, enc, 256) == 0);   // does not fit: not persisted
    assert(PluginIcon_colourEncode(src, 46, 46, pal, 2, enc, sizeof(enc)) == 4u + 2 + 46u * 46u);
    // bad arguments
    assert(PluginIcon_colourEncode(src, 0, 5, pal, 2, enc, sizeof(enc)) == 0 && PluginIcon_colourEncode(src, 93, 5, pal, 2, enc, sizeof(enc)) == 0);
    assert(PluginIcon_colourEncode(src, 5, 5, pal, 0, enc, sizeof(enc)) == 0 && PluginIcon_colourEncode(src, 5, 5, pal, 17, enc, sizeof(enc)) == 0);
    // Old records stay unambiguous: a theme record starts with its width (>= 1), a colour record with 0, and neither
    // decoder accepts the other's bytes.
    uint8_t theme[2 * PLUGIN_ICON_MAX_PIXELS];
    uint8_t oneClear[4] = { 0x22, 0x22, 0x22, 0x22 }, tdec[8], dw = 0, dh = 0, dpl = 0, tp[16];
    size_t tn = PluginIcon_rleEncode(oneClear, 4, 2, theme + 2, sizeof(theme) - 2);
    theme[0] = 4; theme[1] = 2;
    assert(tn > 0 && theme[0] != PLUGIN_ICON_COLOUR_MARK);
    assert(PluginIcon_rleDecode(theme + 2, tn, 4, 2, tdec));
    assert(!PluginIcon_colourDecode(theme, tn + 2, &dw, &dh, tp, &dpl, tdec));
    uint8_t cp[2] = { 0xC0, 0xF0 }, crec[64];
    size_t cn = PluginIcon_colourEncode(oneClear, 4, 2, cp, 2, crec, sizeof(crec));
    assert(cn > 0 && crec[0] == 0);
    assert(!PluginIcon_rleDecode(crec + 2, cn - 2, crec[0], crec[1], tdec));   // w = 0 is no theme record
  }

  // ---- antialiased theme icons (PluginIconColor = 2): validity, blends, record round trip, old records ----
  {
    assert(PluginIcon_validAA(23, 23, 5, 276) && !PluginIcon_validAA(23, 23, 3, 276) && !PluginIcon_validAA(23, 23, 6, 276));
    assert(!PluginIcon_validAA(93, 4, 5, 188) && !PluginIcon_validAA(0, 4, 5, 0) && !PluginIcon_validAA(5, 4, 5, 11));
    assert(!PluginIcon_valid(23, 23, 5, 276));   // a 5-entry palette is no plain theme icon (the flag tells them apart)
    // blend: per 2-bit channel, rounded, always opaque. ink white (0xff) over black bg (0xc0): 1/3 -> channel 1, 2/3 -> 2
    assert(PluginIcon_blend(0xff, 0xc0, 0) == 0xc0 && PluginIcon_blend(0xff, 0xc0, 3) == 0xff);
    assert(PluginIcon_blend(0xff, 0xc0, 1) == 0xd5 && PluginIcon_blend(0xff, 0xc0, 2) == 0xea);
    // a mixed channel: ink r3 g0 b2 (0xf2) over bg r0 g3 b1 (0xcd): 1/3 -> r1 g2 b1; 2/3 -> r2 g1 b2
    assert(PluginIcon_blend(0xf2, 0xcd, 1) == (0xc0 | (1 << 4) | (2 << 2) | 1));
    assert(PluginIcon_blend(0xf2, 0xcd, 2) == (0xc0 | (2 << 4) | (1 << 2) | 2));
    assert(PluginIcon_blend(0xc0, 0xc0, 1) == 0xc0 && PluginIcon_blend(0xff, 0xff, 2) == 0xff);   // same colour: unchanged
    assert(PluginIcon_blend(0x00, 0xc0, 3) == 0xc0);   // a transparent ink argb is forced opaque
    // colourAA: 0..2 as PluginIcon_colour, 3 / 4 the blends toward bg (an alarm highlight / night colours just pass others)
    assert(PluginIcon_colourAA(0, 0xc0, 0xff, 0xf0) == 0xc0 && PluginIcon_colourAA(1, 0xc0, 0xff, 0xf0) == 0xff);
    assert(PluginIcon_colourAA(2, 0xc0, 0xff, 0xf0) == 0x00 && PluginIcon_colourAA(9, 0xc0, 0xff, 0xf0) == 0x00);
    assert(PluginIcon_colourAA(3, 0xc0, 0xff, 0xff) == PluginIcon_blend(0xc0, 0xff, 1));
    assert(PluginIcon_colourAA(4, 0xc0, 0xff, 0xff) == PluginIcon_blend(0xc0, 0xff, 2));
    assert(PluginIcon_colourAA(3, 0xc0, 0xff, 0xc0) != PluginIcon_colourAA(3, 0xc0, 0xff, 0xff));   // follows the background
    // record round trip over every odd / even size, with levels 0..4
    for (uint8_t w = 1; w <= 7; w++) {
      for (uint8_t h = 1; h <= 5; h++) {
        uint8_t src[7 * 4], dec[7 * 4], enc[64], dw = 0, dh = 0;
        memset(src, 0, sizeof(src));
        for (uint8_t y = 0; y < h; y++) {
          for (uint8_t x = 0; x < w; x++) {
            uint8_t v = (uint8_t)((x * 3 + y * 5) % 5);
            uint8_t *b = &src[y * ((w + 1) / 2) + x / 2];
            *b |= (x & 1) ? v : (uint8_t)(v << 4);
          }
        }
        size_t n = PluginIcon_aaEncode(src, w, h, enc, sizeof(enc));
        assert(n >= 4 && enc[0] == PLUGIN_ICON_AA_MARK && enc[1] == w && enc[2] == h);
        assert(PluginIcon_aaDecode(enc, n, &dw, &dh, dec) && dw == w && dh == h);
        assert(memcmp(src, dec, (size_t)h * ((w + 1) / 2)) == 0);
        assert(!PluginIcon_aaDecode(enc, n - 1, &dw, &dh, dec));   // short
        assert(!PluginIcon_aaDecode(enc, n + 1, &dw, &dh, dec) || n + 1 > sizeof(enc));   // long (an extra byte is never valid)
      }
    }
    // long runs continue in the next byte (32 per byte); a flat 46 x 46 fits the 256-byte value; an index 5+ is rejected
    uint8_t flat[46 * 23], enc2[256], bad[2] = { 0x50, 0x00 };
    memset(flat, 0x33, sizeof(flat));
    size_t fn = PluginIcon_aaEncode(flat, 46, 46, enc2, sizeof(enc2));
    assert(fn == 3 + (46 * 46 + 31) / 32 && (enc2[3] >> 5) == 3 && (enc2[3] & 31) == 31);
    assert(PluginIcon_aaEncode(bad, 2, 1, enc2, sizeof(enc2)) == 0);
    assert(PluginIcon_aaEncode(flat, 46, 46, enc2, 20) == 0);   // does not fit: displayed, not persisted
    assert(PluginIcon_aaEncode(flat, 0, 5, enc2, sizeof(enc2)) == 0 && PluginIcon_aaEncode(flat, 93, 5, enc2, sizeof(enc2)) == 0);
    // Old records stay unambiguous: a theme record starts with its width (1..46), a colour record with 0, an AA record with
    // 0x80; no decoder accepts another's bytes, and the old RLE decoder refuses an AA record's width.
    uint8_t aaRec[8], tdec[8], tp[16], dw = 0, dh = 0, dpl = 0;
    uint8_t two[4] = { 0x34, 0x34, 0x22, 0x22 };
    size_t an = PluginIcon_aaEncode(two, 4, 2, aaRec, sizeof(aaRec));
    assert(an > 0 && aaRec[0] == 0x80 && aaRec[0] > PLUGIN_ICON_MAX_DIM && aaRec[0] != PLUGIN_ICON_COLOUR_MARK);
    assert(!PluginIcon_colourDecode(aaRec, an, &dw, &dh, tp, &dpl, tdec));
    assert(!PluginIcon_rleDecode(aaRec + 3, an - 3, aaRec[0], aaRec[1], tdec));   // w = 0x80 is out of range
    uint8_t theme[16], oneClear[4] = { 0x22, 0x22, 0x22, 0x22 };
    size_t tn = PluginIcon_rleEncode(oneClear, 4, 2, theme + 2, sizeof(theme) - 2);
    theme[0] = 4; theme[1] = 2;
    assert(!PluginIcon_aaDecode(theme, tn + 2, &dw, &dh, tdec));   // a theme record is no AA record
  }

  {
    // An icon stack (a strip up to 92 x 46 / 46 x 92, at most 1300 bytes) takes the same record forms as any bitmap.
    static const uint8_t dims[][2] = {{58, 23}, {92, 28}, {23, 59}, {28, 92}, {47, 46}};
    for (unsigned d = 0; d < sizeof(dims) / sizeof(dims[0]); d++) {
      const uint8_t w = dims[d][0], h = dims[d][1];
      const size_t bytes = (size_t)h * ((w + 1) / 2);
      uint8_t src[PLUGIN_ICON_MAX_PIXELS], dec[PLUGIN_ICON_MAX_PIXELS], enc[2 * PLUGIN_ICON_MAX_PIXELS + 8], pal[16] = { 0xC0 }, pal2[16];
      uint8_t w2, h2, pl2;
      memset(src, 0, sizeof(src));
      for (uint8_t y = 0; y < h; y++) {
        for (uint8_t x = 0; x < w; x++) {
          const uint8_t v = ((x / 5 + y / 3) % 3);   // 0 ink, 1 fill, 2 clear: blocks
          uint8_t *b = &src[(size_t)y * ((w + 1) / 2) + x / 2];
          *b |= (x & 1) ? v : (uint8_t)(v << 4);
        }
        if (w & 1) { src[(size_t)y * ((w + 1) / 2) + w / 2] |= 0x00; }
      }
      size_t n = PluginIcon_rleEncode(src, w, h, enc, sizeof(enc));
      assert(n > 0);
      memset(dec, 0xAA, sizeof(dec));
      assert(PluginIcon_rleDecode(enc, n, w, h, dec) && memcmp(src, dec, bytes) == 0);
      n = PluginIcon_colourEncode(src, w, h, pal, 1, enc, sizeof(enc));
      assert(n > 0 && PluginIcon_colourDecode(enc, n, &w2, &h2, pal2, &pl2, dec) && w2 == w && h2 == h && memcmp(src, dec, bytes) == 0);
      n = PluginIcon_aaEncode(src, w, h, enc, sizeof(enc));
      assert(n > 0 && PluginIcon_aaDecode(enc, n, &w2, &h2, dec) && w2 == w && h2 == h && memcmp(src, dec, bytes) == 0);
    }
    uint8_t big[PLUGIN_ICON_MAX_PIXELS], enc[64];
    memset(big, 0, sizeof(big));
    assert(PluginIcon_rleEncode(big, 92, 29, enc, sizeof(enc)) == 0);   // over 1300 bytes: refused, whatever the cap
    assert(PluginIcon_rleEncode(big, 92, 28, enc, sizeof(enc)) > 0);    // a flat strip fits the persist value
  }

  {
    // The background class of an icon stack's halo: mode 3 (6-byte palette, index 5) and mode 4 (the last palette entry).
    assert(PLUGIN_ICON_BG_PALETTE_LEN == 6 && PLUGIN_ICON_BG_INDEX == 5);
    assert(PluginIcon_validBg(46, 23, 6, 23 * 23) && !PluginIcon_validBg(46, 23, 5, 23 * 23) && !PluginIcon_validBg(46, 23, 3, 23 * 23));
    assert(!PluginIcon_validAA(46, 23, 6, 23 * 23) && !PluginIcon_valid(46, 23, 6, 23 * 23));   // the older modes are unchanged
    assert(PluginIcon_validColourBg(46, 23, 16, 23 * 23) && PluginIcon_validColourBg(46, 23, 2, 23 * 23) && !PluginIcon_validColourBg(46, 23, 17, 23 * 23));
    // colours: indices 0..4 as the antialiased icon, 5 = the background colour of this draw, anything else clear
    const uint8_t stroke = 0xC0, fill = 0xFF, bg = 0xEA;
    for (uint8_t i = 0; i < 5; i++) { assert(PluginIcon_colourBg(i, stroke, fill, bg) == PluginIcon_colourAA(i, stroke, fill, bg)); }
    assert(PluginIcon_colourBg(5, stroke, fill, bg) == bg && PluginIcon_colourBg(5, 0xC0, 0xFF, 0xD5) == 0xD5);
    assert(PluginIcon_colourBg(6, stroke, fill, bg) == 0x00);
    // records: distinct first bytes; index 5 only in the background form
    uint8_t px[8] = { 0x05, 0x52, 0x34, 0x15, 0x50, 0x22, 0x01, 0x23 }, enc[64], dec[16], w = 0, h = 0, pal[16], pl;
    assert(PluginIcon_aaEncode(px, 4, 4, enc, sizeof(enc)) == 0);   // aa refuses index 5
    size_t n = PluginIcon_bgEncode(px, 4, 4, enc, sizeof(enc));
    assert(n > 0 && enc[0] == PLUGIN_ICON_BG_MARK && enc[0] != PLUGIN_ICON_AA_MARK && enc[0] != PLUGIN_ICON_COLOUR_BG_MARK);
    assert(PluginIcon_bgDecode(enc, n, &w, &h, dec) && w == 4 && h == 4 && memcmp(dec, px, 8) == 0);
    assert(!PluginIcon_aaDecode(enc, n, &w, &h, dec) && !PluginIcon_colourDecode(enc, n, &w, &h, pal, &pl, dec));
    enc[n - 1] = (uint8_t)((6 << 5) | 0);
    assert(!PluginIcon_bgDecode(enc, n, &w, &h, dec));   // index 6 is invalid
    uint8_t cpal[3] = { 0xF0, 0x00, 0xC0 };
    uint8_t cpx[8] = { 0x01, 0x20, 0x12, 0x00, 0x22, 0x11, 0x00, 0x21 };
    n = PluginIcon_colourBgEncode(cpx, 4, 4, cpal, 3, enc, sizeof(enc));
    assert(n > 0 && enc[0] == PLUGIN_ICON_COLOUR_BG_MARK && enc[0] != PLUGIN_ICON_COLOUR_MARK);
    assert(PluginIcon_colourBgDecode(enc, n, &w, &h, pal, &pl, dec) && w == 4 && pl == 3 && pal[2] == 0xC0 && memcmp(dec, cpx, 8) == 0);
    assert(!PluginIcon_colourDecode(enc, n, &w, &h, pal, &pl, dec));   // a background record is no plain colour record
    n = PluginIcon_colourEncode(cpx, 4, 4, cpal, 3, enc, sizeof(enc));
    assert(!PluginIcon_colourBgDecode(enc, n, &w, &h, pal, &pl, dec));
  }

  // which persist blobs differ (8 slots per blob, 4 blobs)
  {
    PluginSlot a[PLUGIN_SLOT_COUNT], b[PLUGIN_SLOT_COUNT];
    memset(a, 0, sizeof(a));
    memcpy(b, a, sizeof(a));
    assert(PluginSlots_changedBlobs(a, b, 4, 8) == 0);
    b[9].raw_milli = 5;                       // slot 9 is in blob 1
    assert(PluginSlots_changedBlobs(a, b, 4, 8) == 2);
    b[31].has = 1;                            // blob 3
    b[0].kind = PLUGIN_KIND_TIME;             // blob 0
    assert(PluginSlots_changedBlobs(a, b, 4, 8) == 0xB);
    for (int i = 0; i < PLUGIN_SLOT_COUNT; i++) { b[i].has = 1; b[i].has_raw = 1; }
    assert(PluginSlots_changedBlobs(a, b, 4, 8) == 0xF);
  }

  // a graph slot: value "~", no icon, the raw reading of the current point; any other text keeps its kind
  {
    PluginSlot g[PLUGIN_SLOT_COUNT];
    memset(g, 0, sizeof(g));
    assert(PluginSlots_parse("5" US "~" US "mm" US "0" US "4.5" US "6" US "~x" US "" US "0" US "", g) == 2);
    assert(g[5].has && g[5].kind == PLUGIN_KIND_GRAPH && !g[5].hasIcon && strcmp(g[5].unit, "mm") == 0);
    assert(g[5].has_raw && g[5].raw_milli == 4500);
    assert(g[6].kind == PLUGIN_KIND_NUMBER);
    assert(PluginSlots_parse("5" US "--" US "" US "0" US "", g) == 1 && g[5].kind == PLUGIN_KIND_NUMBER);
  }

  // PluginSeries records: [slot][n][nowP][x0][xPitch][y0][yPitch][points] (ticks little-endian), several per message; malformed ones end the walk
  {
    const uint8_t msg[] = { 3, 4, 2, 0, 1, 2, 3, 0xFF, 0xFF, 4, 0, 0, 125, 250, 255,   9, 1, 255, 0, 0, 0, 0, 0, 0, 0, 0, 77 };
    size_t pos = 0;
    uint8_t slot, n, nowP;
    PluginTicks tk;
    const uint8_t *pts;
    assert(PluginSeries_next(msg, sizeof(msg), &pos, &slot, &n, &nowP, &tk, &pts));
    assert(slot == 3 && n == 4 && nowP == 2 && pts[0] == 0 && pts[3] == 255 && pos == 15);
    assert(tk.x0 == 256 && tk.x_pitch == 770 && tk.y0 == 65535 && tk.y_pitch == 4);
    assert(PluginSeries_next(msg, sizeof(msg), &pos, &slot, &n, &nowP, &tk, &pts));
    assert(slot == 9 && n == 1 && nowP == PLUGIN_SERIES_NONE && pts[0] == 77 && pos == sizeof(msg) && tk.x_pitch == 0 && tk.y_pitch == 0);
    assert(!PluginSeries_next(msg, sizeof(msg), &pos, &slot, &n, &nowP, &tk, &pts));
    const uint8_t cut[] = { 1, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 6 };          // 3 points announced, 2 present
    pos = 0;
    assert(!PluginSeries_next(cut, sizeof(cut), &pos, &slot, &n, &nowP, &tk, &pts) && pos == sizeof(cut));
    const uint8_t zero[] = { 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 };              // no points
    pos = 0;
    assert(!PluginSeries_next(zero, sizeof(zero), &pos, &slot, &n, &nowP, &tk, &pts));
    uint8_t big[PLUGIN_SERIES_REC_MAX + 1] = { 1, PLUGIN_SERIES_MAX + 1, 0 };
    pos = 0;
    assert(!PluginSeries_next(big, sizeof(big), &pos, &slot, &n, &nowP, &tk, &pts));
    big[1] = PLUGIN_SERIES_MAX;
    pos = 0;
    assert(PluginSeries_next(big, PLUGIN_SERIES_REC_MAX, &pos, &slot, &n, &nowP, &tk, &pts) && n == PLUGIN_SERIES_MAX);
    assert(!PluginSeries_next(NULL, 5, &pos, &slot, &n, &nowP, &tk, &pts));
  }

  // the persisted series record: [0x84][n][nowP][ticks][points]; round trip and rejections (not an icon record: 0x84 is no width)
  {
    const uint8_t pts[5] = { 0, 10, 250, 255, 100 };
    const PluginTicks tk = { 1, 300, 40000, 65535 };
    PluginTicks got;
    uint8_t rec[PLUGIN_SERIES_REC_MAX], n, nowP, out[PLUGIN_SERIES_MAX];
    assert(PluginSeries_encode(5, 3, &tk, pts, rec, sizeof(rec)) == 16 && rec[0] == PLUGIN_SERIES_MARK && rec[1] == 5 && rec[2] == 3);
    assert(PluginSeries_decode(rec, 16, &n, &nowP, &got, out) && n == 5 && nowP == 3 && memcmp(out, pts, 5) == 0);
    assert(got.x0 == 1 && got.x_pitch == 300 && got.y0 == 40000 && got.y_pitch == 65535);
    assert(!PluginSeries_decode(rec, 15, &n, &nowP, &got, out) && !PluginSeries_decode(rec, 17, &n, &nowP, &got, out));
    rec[PLUGIN_SERIES_HEAD + 1] = 251;                 // a point above the top that is no gap
    assert(!PluginSeries_decode(rec, 16, &n, &nowP, &got, out));
    assert(PluginSeries_encode(0, 0, &tk, pts, rec, sizeof(rec)) == 0 && PluginSeries_encode(5, 0, &tk, pts, rec, 15) == 0);
    assert(PluginSeries_encode(PLUGIN_SERIES_MAX + 1, 0, &tk, pts, rec, sizeof(rec)) == 0);
    // the old record [0x83][n][nowP][points] is refused, whatever its length
    uint8_t old[3 + 20] = { 0x83, 20, 2 };
    assert(!PluginSeries_decode(old, sizeof(old), &n, &nowP, &got, out));
    assert(!PluginSeries_decode(old, 8, &n, &nowP, &got, out));
    assert(PLUGIN_SERIES_MARK != 0x83);
    assert(PLUGIN_SERIES_MARK > PLUGIN_ICON_MAX_DIM && PLUGIN_SERIES_MARK != PLUGIN_ICON_AA_MARK && PLUGIN_SERIES_MARK != PLUGIN_ICON_BG_MARK
           && PLUGIN_SERIES_MARK != PLUGIN_ICON_COLOUR_MARK && PLUGIN_SERIES_MARK != PLUGIN_ICON_COLOUR_BG_MARK);
  }

  printf("PASS\n");
  return 0;
}
