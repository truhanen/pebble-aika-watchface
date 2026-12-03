// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// The text of the date widgets (ids 26..34 and 45..53, see widgets.h DATE_*), shared by the DATE widgets and
// by the all-day dates of plugin timestamps. Pebble-free: tests/test_date_format.c.

// The weekday (0 = Sunday) of a proleptic Gregorian date; month 1..12.
int DateFormat_weekday(int year, int month, int mday);

// A plugin all-day mark "D<week><later><date><days>" (exactly 8 bytes), the PluginData value the phone sends for an all-day
// timestamp. <week> '0'..'4' and <later> '0' / '2' / '3' are the tier modes of a timestamp (plugin_slots.h PLUGIN_TW_*),
// <date> 'a'..'r' the index of a date widget id (26..34, 45..53), <days> 4 base-36 digits (0-9, a-z): the UTC calendar
// date of the event as days since 1970-01-01. True and the parts (any may be NULL; *id is the date widget id, the date is
// the civil year / month 1..12 / mday) when it is one.
bool PluginDate_parse(const char *value, int *week, int *later, int *id, int *year, int *month, int *mday);

// Formats a date as the date widget `id` does (unknown id: ISO yyyy-mm-dd). wdUpper / monUpper are the language
// tables' weekday and month names (made initial-caps here). month 1..12.
void DateFormat_format(int id, int year, int month, int mday, int wday, const char *wdUpper, const char *monUpper,
                       char *buf, size_t n);
