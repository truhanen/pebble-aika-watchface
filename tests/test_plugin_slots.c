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

  // icon validation: 1..46 square-ish, palette 3 bytes, pixels h * ceil(w/2)
  assert(PLUGIN_ICON_MAX_PIXELS == 1058);
  assert(PluginIcon_valid(46, 46, 3, 1058));
  assert(!PluginIcon_valid(46, 46, 3, 1057));
  assert(!PluginIcon_valid(47, 46, 3, 1081));
  assert(!PluginIcon_valid(46, 47, 3, 1081));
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

  // timestamps: "T<epoch>" makes a TIME slot (kept verbatim, formatted at draw time)
  PluginSlots_parse("8" US "T1781787680" US "" US "0", slots);
  assert(slots[8].has && slots[8].kind == PLUGIN_KIND_TIME && !slots[8].hasIcon);
  assert(strcmp(slots[8].value, "T1781787680") == 0);
  PluginSlots_parse("8" US "T1781787680" US "" US "1", slots);      // a timestamp with an icon property
  assert(slots[8].kind == PLUGIN_KIND_TIME && slots[8].hasIcon);
  PluginSlots_parse("8" US "T" US "" US "0", slots);                // no digits: not a timestamp
  assert(slots[8].kind == PLUGIN_KIND_NUMBER);
  PluginSlots_parse("8" US "T12x" US "" US "0", slots);
  assert(slots[8].kind == PLUGIN_KIND_NUMBER);
  PluginSlots_parse("8" US "18.3" US "" US "0", slots);
  assert(slots[8].kind == PLUGIN_KIND_NUMBER);
  {
    int64_t e = 0;
    assert(PluginTime_parse("T1781787680", &e) && e == 1781787680LL);
    assert(PluginTime_parse("T0", &e) && e == 0);
    assert(PluginTime_parse("T5", NULL));
    assert(!PluginTime_parse("", &e) && !PluginTime_parse("T", &e) && !PluginTime_parse("1781787680", &e));
    assert(!PluginTime_parse("T-5", &e) && !PluginTime_parse(NULL, &e));
    char b[24];
    // today: "H:MM" whatever the mode
    PluginTime_format(0, true, 0, 5, false, 2026, 12, 3, "KE", "JOU", b, sizeof(b));    assert(strcmp(b, "0:05") == 0);
    PluginTime_format(0, true, 13, 40, false, 2026, 12, 3, "KE", "JOU", b, sizeof(b));  assert(strcmp(b, "13:40") == 0);
    PluginTime_format(0, false, 0, 5, false, 2026, 12, 3, "KE", "JOU", b, sizeof(b));   assert(strcmp(b, "12:05") == 0);   // 12 h: no suffix
    PluginTime_format(0, false, 13, 40, false, 2026, 12, 3, "KE", "JOU", b, sizeof(b)); assert(strcmp(b, "1:40") == 0);
    PluginTime_format(0, false, 12, 0, false, 2026, 12, 3, "KE", "JOU", b, sizeof(b));  assert(strcmp(b, "12:00") == 0);
    PluginTime_format(26, true, 9, 30, false, 2026, 12, 3, "KE", "JOU", b, sizeof(b));  assert(strcmp(b, "9:30") == 0);
    PluginTime_format(1, true, 9, 30, false, 2026, 12, 3, "KE", "JOU", b, sizeof(b));   assert(strcmp(b, "9:30") == 0);
    // a later day: weekday + time (default), "H:MM+", date + time
    PluginTime_format(0, true, 9, 30, true, 2026, 12, 7, "MA", "JOU", b, sizeof(b));    assert(strcmp(b, "Ma 9:30") == 0);
    PluginTime_format(0, false, 15, 5, true, 2026, 12, 7, "MA", "JOU", b, sizeof(b));   assert(strcmp(b, "Ma 3:05") == 0);
    PluginTime_format(1, true, 3, 15, true, 2026, 12, 7, "MA", "JOU", b, sizeof(b));    assert(strcmp(b, "3:15+") == 0);
    PluginTime_format(26, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));   assert(strcmp(b, "8.12. 9:30") == 0);
    PluginTime_format(27, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));   assert(strcmp(b, "08.12. 9:30") == 0);
    PluginTime_format(28, false, 21, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b)); assert(strcmp(b, "08.12 9:30") == 0);
    PluginTime_format(33, true, 13, 40, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));  assert(strcmp(b, "08 Jou 13:40") == 0);
    // date alone (modes | PLUGIN_TIME_DATE_ONLY): the date on a later day, still the time today
    PluginTime_format(26 | PLUGIN_TIME_DATE_ONLY, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));   assert(strcmp(b, "8.12.") == 0);
    PluginTime_format(46 | PLUGIN_TIME_DATE_ONLY, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));   assert(strcmp(b, "8 Jou") == 0);
    PluginTime_format(33 | PLUGIN_TIME_DATE_ONLY, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));   assert(strcmp(b, "08 Jou") == 0);
    PluginTime_format(26 | PLUGIN_TIME_DATE_ONLY, true, 9, 30, false, 2026, 12, 3, "KE", "JOU", b, sizeof(b));  assert(strcmp(b, "9:30") == 0);
    PluginTime_format(26 | PLUGIN_TIME_DATE_ONLY, false, 15, 5, false, 2026, 12, 3, "KE", "JOU", b, sizeof(b)); assert(strcmp(b, "3:05") == 0);
    // date + time with the new ids, and the longest combination (fits the 24-byte buffer)
    PluginTime_format(46, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));   assert(strcmp(b, "8 Jou 9:30") == 0);
    PluginTime_format(47, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));   assert(strcmp(b, "8 Ti 9:30") == 0);
    PluginTime_format(48, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));   assert(strcmp(b, "08 Ti 9:30") == 0);
    PluginTime_format(34, true, 13, 40, true, 2026, 12, 18, "TI", "JOU", b, sizeof(b)); assert(strcmp(b, "2026-12-18 13:40") == 0);
    PluginTime_format(47 | PLUGIN_TIME_DATE_ONLY, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b)); assert(strcmp(b, "8 Ti") == 0);
    // the US formats, and the longest combination of all (24-byte buffer)
    PluginTime_format(49, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));   assert(strcmp(b, "12/8 9:30") == 0);
    PluginTime_format(50, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));   assert(strcmp(b, "12/08 9:30") == 0);
    PluginTime_format(51, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));   assert(strcmp(b, "12/8/2026 9:30") == 0);
    PluginTime_format(52, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));   assert(strcmp(b, "Jou 8 9:30") == 0);
    PluginTime_format(53, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b));   assert(strcmp(b, "Ti 12/8 9:30") == 0);
    PluginTime_format(51, true, 12, 40, true, 2026, 12, 28, "TI", "JOU", b, sizeof(b)); assert(strcmp(b, "12/28/2026 12:40") == 0 && strlen(b) == 16);
    PluginTime_format(51 | PLUGIN_TIME_DATE_ONLY, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b)); assert(strcmp(b, "12/8/2026") == 0);
    PluginTime_format(52 | PLUGIN_TIME_DATE_ONLY, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b)); assert(strcmp(b, "Jou 8") == 0);
    PluginTime_format(53 | PLUGIN_TIME_DATE_ONLY, true, 9, 30, true, 2026, 12, 8, "TI", "JOU", b, sizeof(b)); assert(strcmp(b, "Ti 12/8") == 0);
    PluginTime_format(53 | PLUGIN_TIME_DATE_ONLY, true, 9, 30, false, 2026, 12, 8, "TI", "JOU", b, sizeof(b)); assert(strcmp(b, "9:30") == 0);
    // marks: T weekday, U plus, a..r date + time, ABCEFGHIJKLMNOPQRS (no D, T, U) date alone
    assert(PluginTime_mode("T1") == PLUGIN_TIME_WEEKDAY && PluginTime_mode("U1") == PLUGIN_TIME_PLUS);
    assert(PluginTime_mode("a1") == 26 && PluginTime_mode("i1") == 34 && PluginTime_mode("j1") == 45);
    assert(PluginTime_mode("k1") == 46 && PluginTime_mode("l1") == 47 && PluginTime_mode("m1") == 48);
    assert(PluginTime_mode("n1") == 49 && PluginTime_mode("o1") == 50 && PluginTime_mode("p1") == 51);
    assert(PluginTime_mode("q1") == 52 && PluginTime_mode("r1") == 53 && PluginTime_mode("s1") == -1 && PluginTime_mode("z1") == -1);
    assert(PluginTime_mode("A1") == (26 | PLUGIN_TIME_DATE_ONLY) && PluginTime_mode("C1") == (28 | PLUGIN_TIME_DATE_ONLY));
    assert(PluginTime_mode("E1") == (29 | PLUGIN_TIME_DATE_ONLY) && PluginTime_mode("J1") == (34 | PLUGIN_TIME_DATE_ONLY));
    assert(PluginTime_mode("K1") == (45 | PLUGIN_TIME_DATE_ONLY) && PluginTime_mode("N1") == (48 | PLUGIN_TIME_DATE_ONLY));
    assert(PluginTime_mode("O1") == (49 | PLUGIN_TIME_DATE_ONLY) && PluginTime_mode("S1") == (53 | PLUGIN_TIME_DATE_ONLY));
    assert(PluginTime_mode("D1") == -1 && PluginTime_mode("V1") == -1 && PluginTime_mode("Z1") == -1 && PluginTime_mode("@") == -1);
    assert(PluginTime_mode("1") == -1 && PluginTime_mode("") == -1 && PluginTime_mode(NULL) == -1);
    // every mark is unique: 18 lowercase + 18 uppercase + T + U, all distinct modes
    {
      static const char all[] = "abcdefghijklmnopqrABCEFGHIJKLMNOPQRS";
      for (unsigned i = 0; i < sizeof(all) - 1; i++) {
        char v[3] = { all[i], '1', 0 };
        int mi = PluginTime_mode(v);
        assert(mi >= 26);
        for (unsigned j = 0; j < i; j++) { char w[3] = { all[j], '1', 0 }; assert(PluginTime_mode(w) != mi); }
      }
    }
    assert(PluginTime_parse("U1781787680", &e) && e == 1781787680LL);
    assert(PluginTime_parse("b1781787680", &e) && e == 1781787680LL);
    assert(!PluginTime_parse("b", &e) && !PluginTime_parse("U12x", &e) && !PluginTime_parse("V123", &e) && PluginTime_parse("A123", &e));
    assert(PluginTime_parse("S1781787680", &e) && e == 1781787680LL && PluginTime_parse("r1781787680", &e));
    assert(!PluginTime_parse("D1781787680", &e));   // D is the all-day mark
    assert(PluginTime_parse("a1781787680", &e) && e == 1781787680LL);
    PluginSlots_parse("8" US "U1781787680" US "" US "0", slots);
    assert(slots[8].kind == PLUGIN_KIND_TIME);
    PluginSlots_parse("8" US "a1781787680" US "" US "0", slots);
    assert(slots[8].kind == PLUGIN_KIND_TIME && strcmp(slots[8].value, "a1781787680") == 0);
    PluginSlots_parse("8" US "r1781787680" US "" US "0", slots);
    assert(slots[8].kind == PLUGIN_KIND_TIME && strcmp(slots[8].value, "r1781787680") == 0);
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
    assert(PluginIcon_rleDecode(enc, 46 * 46, 46, 46, dec) && memcmp(src, dec, sizeof(dec)) == 0);
    // An index above 2 cannot be coded, an index-3 byte cannot be decoded; bad sizes are refused.
    uint8_t bad[2] = { 0x30, 0x00 };
    assert(PluginIcon_rleEncode(bad, 2, 1, enc, sizeof(enc)) == 0);
    uint8_t three = 0xC1;   // index 3, run 2
    assert(!PluginIcon_rleDecode(&three, 1, 2, 1, dec));
    assert(PluginIcon_rleEncode(src, 0, 5, enc, sizeof(enc)) == 0 && PluginIcon_rleEncode(src, 47, 5, enc, sizeof(enc)) == 0);
    assert(!PluginIcon_rleDecode(enc, 1, 0, 5, dec));
    // Pad nibble of an odd width is ignored on encode and zero on decode.
    uint8_t odd[2] = { 0x21, 0x2F };   // 3 x 1: pixels 2, 1, 2 and a junk pad nibble
    size_t n = PluginIcon_rleEncode(odd, 3, 1, enc, sizeof(enc));
    assert(n == 3 && PluginIcon_rleDecode(enc, n, 3, 1, dec) && dec[0] == 0x21 && dec[1] == 0x20);
    // A cropped mono cloud-like glyph (mostly runs) stays far below the per-key limit.
    memset(src, 0x22, sizeof(src));
    assert(PluginIcon_rleEncode(src, 30, 24, enc, sizeof(enc)) == (30u * 24u + 63) / 64);
  }

  printf("PASS\n");
  return 0;
}
