// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <pebble.h>

// TEST_HOOKS only: TestScene = 1 + font + WIDGET_FONT_COUNT * page draws one page of
// the font specimen that scripts/measure_fonts.py scans. A page is a 5 x 3 grid of
// 40 x 76 px cells: 14 characters of SPECIMEN_CHARS (one per cell, drawn with the
// cell's top-left as the text box origin) plus a sentinel glyph in the last cell,
// which no font has, to recognise missing-glyph rendering.
#define SPECIMEN_CELL_W 40
#define SPECIMEN_CELL_H 76
#define SPECIMEN_COLS 5
#define SPECIMEN_PER_PAGE 14
// 98 characters = 7 pages (the last: Latin-1 accented capitals and letters, measured for the accent rise / descent). Parsed by scripts/measure_fonts.py: keep it one literal.
#define SPECIMEN_CHARS "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz°%.,:-/+@()'*#!?=&;_<>ÄÖÅÉÜÑäöåéüñçø"
// Pages after the 7 character pages: the digits 0-9, SPECIMEN_ADV_PER_PAGE rows of SPECIMEN_CELL_H per page, each drawn twice in a
// full-width box (left- and right-aligned) so the scan gets a digit's advance: box width - (right ink left - left ink left).
#define SPECIMEN_PAGES 7
#define SPECIMEN_ADV_PER_PAGE 3
#define SPECIMEN_SENTINEL "\xcd\xb8"

void FontSpecimen_draw(GContext *ctx, GRect bounds, int scene);
