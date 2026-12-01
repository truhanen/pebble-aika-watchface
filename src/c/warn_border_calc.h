// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

#pragma once
#include <stdbool.h>
#include <stdint.h>

// The colour of the alarm border (drawn while an active alarm carries the border signal): the
// contrast guard against the face background. Pebble-free so it host-compiles for
// tests/test_warn_border_calc.c: colours cross this boundary as raw GColor8 argb bytes
// (a<<6 | r<<4 | g<<2 | b), never as GColor.

// Opaque black / white, for the invisibility guard below.
#define WARN_BORDER_ARGB_BLACK 0xC0
#define WARN_BORDER_ARGB_WHITE 0xFF

// The argb actually stroked, or 0 when no border is wanted (`wanted` false).
//
// Guards against an invisible frame: when the alarm background colour has the same visible
// RGB as the background it would be drawn on, returns opaque black or white -- whichever
// contrasts with that background. This matters constantly rather than rarely: the 1-bit
// boards (diorite, flint) map every colour to black or white, and with night colours on
// the background is the night background regardless of what the user configured.
uint8_t warn_border_color(bool wanted, uint8_t alarmBgArgb, uint8_t effectiveBgArgb);
