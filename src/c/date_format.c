// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

#include "date_format.h"
#include "text_case.h"
#include <stdio.h>
#include <string.h>

int DateFormat_weekday(int year, int month, int mday) {
  static const int t[12] = { 0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4 };
  int y = year - (month < 3 ? 1 : 0);
  return (y + y / 4 - y / 100 + y / 400 + t[(month - 1) % 12] + mday) % 7;
}

static bool is_date_id(int id) {
  return (id >= 26 && id <= 34) || (id >= 45 && id <= 53);
}

bool PluginDate_parse(const char *value, int *id, int *year, int *month, int *mday) {
  if (!value || value[0] != 'D' || strlen(value) != 11) { return false; }
  for (int i = 1; i < 11; i++) { if (value[i] < '0' || value[i] > '9') { return false; } }
  int i2 = (value[1] - '0') * 10 + (value[2] - '0');
  int y = 0, m, d;
  for (int i = 3; i < 7; i++) { y = y * 10 + (value[i] - '0'); }
  m = (value[7] - '0') * 10 + (value[8] - '0');
  d = (value[9] - '0') * 10 + (value[10] - '0');
  if (!is_date_id(i2) || m < 1 || m > 12 || d < 1 || d > 31) { return false; }
  if (id) { *id = i2; }
  if (year) { *year = y; }
  if (month) { *month = m; }
  if (mday) { *mday = d; }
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
