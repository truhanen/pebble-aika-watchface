// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_plugin_slots.c src/c/plugin_slots.c
#include "plugin_slots.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

#define US "\x1f"

int main(void) {
  PluginSlot slots[PLUGIN_SLOT_COUNT];
  memset(slots, 0, sizeof(slots));

  // two records; the second has an empty unit
  assert(PluginSlots_parse("0" US "18.3" US "\xc2\xb0" "C" US "0" US "2" US "--" US "" US "0", slots) == 2);
  assert(PluginSlots_get(slots, 0) == &slots[0]);
  assert(strcmp(slots[0].value, "18.3") == 0);
  assert(strcmp(slots[0].unit, "\xc2\xb0" "C") == 0);
  assert(strcmp(slots[2].value, "--") == 0);
  assert(slots[2].unit[0] == '\0');
  assert(PluginSlots_get(slots, 1) == NULL);          // never received
  assert(PluginSlots_get(slots, 32) == NULL);         // out of range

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
      snprintf(rec, sizeof(rec), "%s%d" US "%d" US "u%d" US "0", i ? US : "", i, i * 10, i);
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
  assert(PluginSlots_parse("3" US "9" US "m" US "0" US "4" US "5" US "u", slots) == 1);   // slot 4 lacks its icon field
  assert(strcmp(slots[3].value, "9") == 0);
  assert(strcmp(slots[4].value, "40") == 0);          // untouched by the truncated record
  assert(PluginSlots_parse("5", slots) == 0);
  assert(PluginSlots_parse("", slots) == 0);
  assert(PluginSlots_parse(NULL, slots) == 0);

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
    char b[12];
    PluginTime_format(0, 5, true, false, b, sizeof(b));    assert(strcmp(b, "0:05") == 0);
    PluginTime_format(13, 40, true, false, b, sizeof(b));  assert(strcmp(b, "13:40") == 0);
    PluginTime_format(0, 5, false, false, b, sizeof(b));   assert(strcmp(b, "12:05") == 0);   // 12 h: no suffix
    PluginTime_format(13, 40, false, false, b, sizeof(b)); assert(strcmp(b, "1:40") == 0);
    PluginTime_format(12, 0, false, false, b, sizeof(b));  assert(strcmp(b, "12:00") == 0);
    PluginTime_format(3, 15, true, true, b, sizeof(b));    assert(strcmp(b, "3:15+") == 0);   // a later day
  }

  printf("PASS\n");
  return 0;
}
