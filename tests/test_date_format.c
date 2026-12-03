// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_date_format.c src/c/date_format.c src/c/plugin_slots.c src/c/text_case.c
#include "date_format.h"
#include "plugin_slots.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static int days_from_civil(int y, int m, int d) {
  y -= m <= 2;
  int era = (y >= 0 ? y : y - 399) / 400;
  int yoe = y - era * 400;
  int doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  return era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468;
}

// The all-day mark "D<week><later><date letter><4 base-36 digits: days since 1970-01-01>" of a date.
static const char *mk(char *out, char week, char later, char letter, int y, int m, int d) {
  int days = days_from_civil(y, m, d);
  out[0] = 'D'; out[1] = week; out[2] = later; out[3] = letter;
  for (int i = 7; i >= 4; i--) { int v = days % 36; out[i] = (char)(v < 10 ? '0' + v : 'a' + v - 10); days /= 36; }
  out[8] = '\0';
  return out;
}

static void fmt(char letter, int y, int m, int d, const char *want) {
  char mark[12];
  int id, yy, mm, dd;
  char buf[24];
  assert(PluginDate_parse(mk(mark, '0', '0', letter, y, m, d), NULL, NULL, &id, &yy, &mm, &dd));
  assert(yy == y && mm == m && dd == d);
  int wd = DateFormat_weekday(yy, mm, dd);
  static const char *days[7] = { "SU", "MA", "TI", "KE", "TO", "PE", "LA" };
  static const char *mons[12] = { "TAM", "HEL", "MAA", "HUH", "TOU", "KES", "HEI", "ELO", "SYY", "LOK", "MAR", "JOU" };
  DateFormat_format(id, yy, mm, dd, wd, days[wd], mons[mm - 1], buf, sizeof(buf));
  if (strcmp(buf, want) != 0) { printf("%c -> '%s', wanted '%s'\n", letter, buf, want); }
  assert(strcmp(buf, want) == 0);
}

int main(void) {
  // 2026-12-06 (Independence Day) is a Sunday; 2026-07-04 a Saturday; 2000-02-29 a Tuesday
  assert(DateFormat_weekday(2026, 12, 6) == 0);
  assert(DateFormat_weekday(2026, 7, 4) == 6);
  assert(DateFormat_weekday(2000, 2, 29) == 2);
  assert(DateFormat_weekday(1999, 12, 31) == 5);

  fmt('a', 2026, 12, 6, "6.12.");
  fmt('b', 2026, 12, 6, "06.12.");
  fmt('c', 2026, 7, 4, "04.07");
  fmt('d', 2026, 7, 4, "4.7.2026");
  fmt('e', 2026, 7, 4, "La 04");
  fmt('j', 2026, 7, 4, "La 4");
  fmt('f', 2026, 7, 4, "La 4.7.");
  fmt('g', 2026, 7, 4, "La");
  fmt('h', 2026, 7, 4, "04 Hei");
  fmt('i', 2026, 7, 4, "2026-07-04");
  fmt('k', 2026, 7, 4, "4 Hei");
  fmt('k', 2026, 12, 12, "12 Jou");
  fmt('l', 2026, 7, 4, "4 La");
  fmt('m', 2026, 7, 4, "04 La");
  fmt('m', 2026, 12, 6, "06 Su");
  fmt('n', 2026, 7, 4, "7/4");
  fmt('n', 2026, 12, 12, "12/12");
  fmt('o', 2026, 7, 4, "07/04");
  fmt('p', 2026, 7, 4, "7/4/2026");
  fmt('p', 2026, 12, 28, "12/28/2026");
  fmt('q', 2026, 7, 4, "Hei 4");
  fmt('q', 2026, 12, 12, "Jou 12");
  fmt('r', 2026, 7, 4, "La 7/4");
  fmt('r', 2026, 12, 6, "Su 12/6");

  // parse: exactly 8 bytes, every field in range; nothing else
  int week, later, id, y, m, d;
  char mk1[12], v[12];
  assert(PluginDate_parse(mk(mk1, '1', '3', 'a', 2026, 12, 6), &week, &later, &id, &y, &m, &d) && week == 1 && later == 3 && id == 26 && y == 2026 && m == 12 && d == 6);
  assert(PluginDate_parse("D00a000000", NULL, NULL, NULL, NULL, NULL, NULL) == false);   // 10 bytes (old-style length)
  assert(PluginDate_parse("D00a0000", &week, &later, &id, &y, &m, &d) && y == 1970 && m == 1 && d == 1);
  assert(PluginDate_parse("D4" "2" "rzzzz", &week, &later, &id, &y, &m, &d) && week == 4 && later == 2 && id == 53);
  assert(PluginDate_parse(mk(mk1, '0', '0', 'm', 2026, 12, 6), NULL, NULL, &id, NULL, NULL, NULL) && id == 48);
  assert(PluginDate_parse(mk(mk1, '0', '0', 'j', 2026, 12, 6), NULL, NULL, &id, NULL, NULL, NULL) && id == 45);
  // dates around leap days and year ends round trip
  static const int dates[][3] = { { 2000, 2, 29 }, { 2000, 3, 1 }, { 2026, 12, 31 }, { 2027, 1, 1 }, { 2028, 2, 29 }, { 2100, 3, 1 }, { 1970, 1, 1 }, { 2099, 12, 31 } };
  for (unsigned i = 0; i < sizeof(dates) / sizeof(dates[0]); i++) {
    assert(PluginDate_parse(mk(mk1, '0', '0', 'a', dates[i][0], dates[i][1], dates[i][2]), NULL, NULL, NULL, &y, &m, &d) && y == dates[i][0] && m == dates[i][1] && d == dates[i][2]);
  }
  strcpy(v, mk(mk1, '0', '0', 'a', 2026, 12, 6));
  v[1] = '5'; assert(!PluginDate_parse(v, NULL, NULL, NULL, NULL, NULL, NULL));      // week 5
  v[1] = '0'; v[2] = '1'; assert(!PluginDate_parse(v, NULL, NULL, NULL, NULL, NULL, NULL));   // later 1
  v[2] = '4'; assert(!PluginDate_parse(v, NULL, NULL, NULL, NULL, NULL, NULL));      // later 4
  v[2] = '0'; v[3] = 's'; assert(!PluginDate_parse(v, NULL, NULL, NULL, NULL, NULL, NULL));   // date index 18
  v[3] = 'A'; assert(!PluginDate_parse(v, NULL, NULL, NULL, NULL, NULL, NULL));
  v[3] = 'a'; v[5] = 'A'; assert(!PluginDate_parse(v, NULL, NULL, NULL, NULL, NULL, NULL));   // uppercase digit
  v[5] = '-'; assert(!PluginDate_parse(v, NULL, NULL, NULL, NULL, NULL, NULL));
  assert(!PluginDate_parse("D2620261206", NULL, NULL, NULL, NULL, NULL, NULL));       // the old record
  assert(!PluginDate_parse("T00a0hohxp", NULL, NULL, NULL, NULL, NULL, NULL));
  assert(!PluginDate_parse("--", NULL, NULL, NULL, NULL, NULL, NULL));
  assert(!PluginDate_parse(NULL, NULL, NULL, NULL, NULL, NULL, NULL));

  // all-day events follow the tiers (PluginDate_format): no time; today and a start date in the past (under way) the word, 1..6 days the week mode,
  // 7+ the later mode (SAME = the week mode); weekday modes give the weekday, every other mode the date
  {
    char b[24];
    static const char *MON = "JOU";
    // event Thursday 2026-12-10, "today" Thursday 2026-12-03 (7 ahead), also 2026-12-04 (6), 2026-12-09 (1), 2026-12-10 (0), 2026-12-11 (-1)
    static const int NOW[][3] = { { 2026, 12, 3 }, { 2026, 12, 4 }, { 2026, 12, 9 }, { 2026, 12, 10 }, { 2026, 12, 11 } };
    static const int AHEAD[] = { 7, 6, 1, 0, -1 };
    for (int mode = 0; mode <= 4; mode++) {
      for (int lmode = 0; lmode <= 3; lmode++) {
        if (lmode == 1) { continue; }
        PluginTimeFmt f = { (uint8_t)mode, (uint8_t)lmode, 26 };
        for (int i = 0; i < 5; i++) {
          int ahead = PluginTime_daysAhead(NOW[i][0], NOW[i][1], NOW[i][2], 2026, 12, 10);
          assert(ahead == AHEAD[i]);
          PluginDate_format(&f, ahead, 2026, 12, 10, "TO", MON, "Tänään", b, sizeof(b));
          const char *want;
          if (ahead <= 0) { want = "Tänään"; }
                    else {
            int m2 = (ahead >= 7 && lmode != 0) ? lmode : mode;
            want = (m2 == 0 || m2 == 1) ? "To" : "10.12.";
          }
          if (strcmp(b, want) != 0) { printf("week %d later %d ahead %d -> '%s' wanted '%s'\n", mode, lmode, ahead, b, want); }
          assert(strcmp(b, want) == 0);
        }
      }
    }
    // the date uses the format's DATE widget; a weekday mode uses the weekday name's initial caps
    PluginTimeFmt w = { PLUGIN_TW_WEEKDAY, PLUGIN_TW_DATE, 49 };
    PluginDate_format(&w, 3, 2026, 12, 7, "MA", MON, "Tänään", b, sizeof(b));   assert(strcmp(b, "Ma") == 0);
    PluginDate_format(&w, 7, 2026, 12, 10, "TO", MON, "Tänään", b, sizeof(b));  assert(strcmp(b, "12/10") == 0);
    PluginDate_format(&w, 0, 2026, 12, 3, "TO", MON, "Tänään", b, sizeof(b));   assert(strcmp(b, "Tänään") == 0);   // today: the word, whatever the modes
    PluginDate_format(&w, -9, 2026, 11, 24, "TI", MON, "Tänään", b, sizeof(b)); assert(strcmp(b, "Tänään") == 0);   // started earlier, still going: Today
    PluginTimeFmt p = { PLUGIN_TW_PLUS, PLUGIN_TW_SAME, 46 };         // time + has no time to show: the date
    PluginDate_format(&p, 2, 2026, 12, 5, "LA", MON, "Tänään", b, sizeof(b));   assert(strcmp(b, "5 Jou") == 0);
    PluginTimeFmt dt = { PLUGIN_TW_DATE_TIME, PLUGIN_TW_SAME, 34 };
    PluginDate_format(&dt, 2, 2026, 12, 5, "LA", MON, "Tänään", b, sizeof(b));  assert(strcmp(b, "2026-12-05") == 0);
    PluginDate_format(NULL, 3, 2026, 12, 5, "LA", MON, "Tänään", b, sizeof(b)); assert(strcmp(b, "5.12.") == 0);
    // year boundary: the event 2027-01-02, now 2026-12-28 (5 ahead) / 2026-12-26 (7 ahead)
    PluginTimeFmt y = { PLUGIN_TW_WEEKDAY, PLUGIN_TW_DATE, 26 };
    PluginDate_format(&y, PluginTime_daysAhead(2026, 12, 28, 2027, 1, 2), 2027, 1, 2, "LA", MON, "Tänään", b, sizeof(b)); assert(strcmp(b, "La") == 0);
    PluginDate_format(&y, PluginTime_daysAhead(2026, 12, 26, 2027, 1, 2), 2027, 1, 2, "LA", MON, "Tänään", b, sizeof(b)); assert(strcmp(b, "2.1.") == 0);
    PluginDate_format(&y, PluginTime_daysAhead(2027, 1, 2, 2027, 1, 2), 2027, 1, 2, "LA", MON, "Tänään", b, sizeof(b));   assert(strcmp(b, "Tänään") == 0);
    PluginDate_format(&y, PluginTime_daysAhead(2027, 1, 3, 2027, 1, 2), 2027, 1, 2, "LA", MON, "Tänään", b, sizeof(b));   assert(strcmp(b, "Tänään") == 0);   // started earlier: Today
  }

  // a slot carrying the mark is a DATE slot (not TIME, not NUMBER); a timestamp stays TIME; plain text NUMBER
  PluginSlot slots[PLUGIN_SLOT_COUNT];
  memset(slots, 0, sizeof(slots));
  assert(PluginSlots_parse("0\x1f" "D00a0g1l\x1f\x1f" "0\x1f\x1f" "1\x1f" "T00a0hohxp\x1f\x1f" "0\x1f\x1f" "2\x1f" "Rain\x1f\x1f" "0\x1f", slots) == 3);
  assert(slots[0].kind == PLUGIN_KIND_DATE);
  assert(slots[1].kind == PLUGIN_KIND_TIME);
  assert(slots[2].kind == PLUGIN_KIND_NUMBER);

  printf("--- date format tests passed ---\n");
  return 0;
}
