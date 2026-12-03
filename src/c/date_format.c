// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

#include "date_format.h"
#include "text_case.h"
#include <stdint.h>
#include <stdio.h>
#include <string.h>

int DateFormat_weekday(int year, int month, int mday) {
  static const int t[12] = { 0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4 };
  int y = year - (month < 3 ? 1 : 0);
  return (y + y / 4 - y / 100 + y / 400 + t[(month - 1) % 12] + mday) % 7;
}

// Civil date of a day count since 1970-01-01 (proleptic Gregorian).
static void civil_from_days(int z, int *y, int *m, int *d) {
  z += 719468;
  int era = (z >= 0 ? z : z - 146096) / 146097;
  int doe = z - era * 146097;
  int yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  int doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  int mp = (5 * doy + 2) / 153;
  *d = doy - (153 * mp + 2) / 5 + 1;
  *m = mp < 10 ? mp + 3 : mp - 9;
  *y = yoe + era * 400 + (*m <= 2 ? 1 : 0);
}

bool PluginDate_parse(const char *value, int *week, int *later, int *id, int *year, int *month, int *mday) {
  if (!value || value[0] != 'D' || strlen(value) != 8) { return false; }
  char w = value[1], l = value[2], dl = value[3];
  if (w < '0' || w > '4' || (l != '0' && l != '2' && l != '3') || dl < 'a' || dl >= 'a' + 18) { return false; }
  int days = 0;
  for (int i = 4; i < 8; i++) {
    char c = value[i];
    int digit = (c >= '0' && c <= '9') ? c - '0' : (c >= 'a' && c <= 'z') ? c - 'a' + 10 : -1;
    if (digit < 0) { return false; }
    days = days * 36 + digit;
  }
  static const uint8_t ids[18] = { 26, 27, 28, 29, 30, 31, 32, 33, 34, 45, 46, 47, 48, 49, 50, 51, 52, 53 };
  if (week) { *week = w - '0'; }
  if (later) { *later = l - '0'; }
  if (id) { *id = ids[dl - 'a']; }
  if (year || month || mday) {
    int y, m, d;
    civil_from_days(days, &y, &m, &d);
    if (year) { *year = y; }
    if (month) { *month = m; }
    if (mday) { *mday = d; }
  }
  return true;
}

void DateFormat_format(int id, int y, int m, int d, int wday, const char *wdUpper, const char *monUpper,
                       char *buf, size_t n) {
  char wd[8], mon[8];
  text_initial_caps(wdUpper, wd, sizeof(wd));
  text_initial_caps(monUpper, mon, sizeof(mon));
  switch (id) {
    case 26: snprintf(buf, n, "%d.%d.", d, m); break;
    case 27: snprintf(buf, n, "%02d.%02d.", d, m); break;
    case 28: snprintf(buf, n, "%02d.%02d", d, m); break;
    case 29: snprintf(buf, n, "%d.%d.%d", d, m, y); break;
    case 30: snprintf(buf, n, "%s %02d", wd, d); break;
    case 45: snprintf(buf, n, "%s %d", wd, d); break;
    case 31: snprintf(buf, n, "%s %d.%d.", wd, d, m); break;
    case 32: snprintf(buf, n, "%s", wd); break;
    case 33: snprintf(buf, n, "%02d %s", d, mon); break;
    case 46: snprintf(buf, n, "%d %s", d, mon); break;
    case 47: snprintf(buf, n, "%d %s", d, wd); break;
    case 48: snprintf(buf, n, "%02d %s", d, wd); break;
    case 49: snprintf(buf, n, "%d/%d", m, d); break;
    case 50: snprintf(buf, n, "%02d/%02d", m, d); break;
    case 51: snprintf(buf, n, "%d/%d/%d", m, d, y); break;
    case 52: snprintf(buf, n, "%s %d", mon, d); break;
    case 53: snprintf(buf, n, "%s %d/%d", wd, m, d); break;
    default: snprintf(buf, n, "%04d-%02d-%02d", y, m, d); break;
  }
}
