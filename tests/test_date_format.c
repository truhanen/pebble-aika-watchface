// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_date_format.c src/c/date_format.c src/c/plugin_slots.c src/c/text_case.c
#include "date_format.h"
#include "plugin_slots.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static void fmt(const char *mark, const char *want) {
  int id, y, m, d;
  char buf[24];
  assert(PluginDate_parse(mark, &id, &y, &m, &d));
  int wd = DateFormat_weekday(y, m, d);
  static const char *days[7] = { "SU", "MA", "TI", "KE", "TO", "PE", "LA" };
  static const char *mons[12] = { "TAM", "HEL", "MAA", "HUH", "TOU", "KES", "HEI", "ELO", "SYY", "LOK", "MAR", "JOU" };
  DateFormat_format(id, y, m, d, wd, days[wd], mons[m - 1], buf, sizeof(buf));
  if (strcmp(buf, want) != 0) { printf("%s -> '%s', wanted '%s'\n", mark, buf, want); }
  assert(strcmp(buf, want) == 0);
}

int main(void) {
  // 2026-12-06 (Independence Day) is a Sunday; 2026-07-04 a Saturday; 2000-02-29 a Tuesday
  assert(DateFormat_weekday(2026, 12, 6) == 0);
  assert(DateFormat_weekday(2026, 7, 4) == 6);
  assert(DateFormat_weekday(2000, 2, 29) == 2);
  assert(DateFormat_weekday(1999, 12, 31) == 5);

  fmt("D2620261206", "6.12.");
  fmt("D2720261206", "06.12.");
  fmt("D2820260704", "04.07");
  fmt("D2920260704", "4.7.2026");
  fmt("D3020260704", "La 04");
  fmt("D4520260704", "La 4");
  fmt("D3120260704", "La 4.7.");
  fmt("D3220260704", "La");
  fmt("D3320260704", "04 Hei");
  fmt("D3420260704", "2026-07-04");
  fmt("D4620260704", "4 Hei");
  fmt("D4620261212", "12 Jou");
  fmt("D4720260704", "4 La");
  fmt("D4820260704", "04 La");
  fmt("D4820261206", "06 Su");
  fmt("D4920260704", "7/4");
  fmt("D4920261212", "12/12");
  fmt("D5020260704", "07/04");
  fmt("D5120260704", "7/4/2026");
  fmt("D5120261228", "12/28/2026");
  fmt("D5220260704", "Hei 4");
  fmt("D5220261212", "Jou 12");
  fmt("D5320260704", "La 7/4");
  fmt("D5320261206", "Su 12/6");

  // parse: exactly 11 bytes, a date widget id, a plausible date; nothing else
  int id, y, m, d;
  assert(PluginDate_parse("D2620261206", &id, &y, &m, &d) && id == 26 && y == 2026 && m == 12 && d == 6);
  assert(!PluginDate_parse("D262026120", NULL, NULL, NULL, NULL));      // too short
  assert(!PluginDate_parse("D26202612066", NULL, NULL, NULL, NULL));    // too long
  assert(PluginDate_parse("D4820261206", &id, NULL, NULL, NULL) && id == 48);
  assert(PluginDate_parse("D5320261206", &id, NULL, NULL, NULL) && id == 53);
  assert(!PluginDate_parse("D5420261206", NULL, NULL, NULL, NULL));     // beyond the last date id
  assert(!PluginDate_parse("D3520261206", NULL, NULL, NULL, NULL));     // not a date widget id
  assert(!PluginDate_parse("D2620261306", NULL, NULL, NULL, NULL));     // month 13
  assert(!PluginDate_parse("D2620261200", NULL, NULL, NULL, NULL));     // day 0
  assert(!PluginDate_parse("D26x0261206", NULL, NULL, NULL, NULL));
  assert(!PluginDate_parse("T1781787680", NULL, NULL, NULL, NULL));
  assert(!PluginDate_parse("--", NULL, NULL, NULL, NULL));
  assert(!PluginDate_parse(NULL, NULL, NULL, NULL, NULL));

  // a slot carrying the mark is a DATE slot (not TIME, not NUMBER); a timestamp stays TIME; plain text NUMBER
  PluginSlot slots[PLUGIN_SLOT_COUNT];
  memset(slots, 0, sizeof(slots));
  assert(PluginSlots_parse("0\x1f" "D2620261206\x1f\x1f" "0\x1f\x1f" "1\x1f" "T1781787680\x1f\x1f" "0\x1f\x1f" "2\x1f" "Rain\x1f\x1f" "0\x1f", slots) == 3);
  assert(slots[0].kind == PLUGIN_KIND_DATE);
  assert(slots[1].kind == PLUGIN_KIND_TIME);
  assert(slots[2].kind == PLUGIN_KIND_NUMBER);

  printf("--- date format tests passed ---\n");
  return 0;
}
