// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

#pragma once
#include <stdbool.h>
#include <stddef.h>

// The text of the date widgets (ids 26..34 and 45..53, see widgets.h DATE_*), shared by the DATE widgets and
// by the all-day dates of plugin timestamps. Pebble-free: tests/test_date_format.c.

// The weekday (0 = Sunday) of a proleptic Gregorian date; month 1..12.
int DateFormat_weekday(int year, int month, int mday);

// A plugin all-day date mark "D<id><yyyymmdd>" (exactly 11 bytes, id = a date widget id, 2 digits), the PluginData
// value the phone sends for an all-day timestamp. True and the parts when it is one (a valid date, a date widget id).
bool PluginDate_parse(const char *value, int *id, int *year, int *month, int *mday);

// Formats a date as the date widget `id` does (unknown id: ISO yyyy-mm-dd). wdUpper / monUpper are the language
// tables' weekday and month names (made initial-caps here). month 1..12.
void DateFormat_format(int id, int year, int month, int mday, int wday, const char *wdUpper, const char *monUpper,
                       char *buf, size_t n);
