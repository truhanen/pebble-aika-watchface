// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

#include "night_window_calc.h"

// True if `hour` (0-23) is in the window [start, end) (hours). The window wraps past midnight
// when start > end; start == end is an empty window.
static bool hour_in_window(int hour, int start, int end) {
  if (start == end) { return false; }
  if (start < end) { return hour >= start && hour < end; }
  return hour >= start || hour < end;  // wraps past midnight
}

bool night_window_active(int mode, int hour, int startHour, int endHour,
                          bool quietTimeActive) {
  switch (mode) {
    case NIGHT_WINDOW_QUIET_TIME:
      return quietTimeActive;
    case NIGHT_WINDOW_CUSTOM:
      // Half-open, midnight-wrapping window (the same convention as the quiet hours of
      // Aika's electricity plugin, electricity_calc.ts).
      return hour_in_window(hour, startHour, endHour);
    case NIGHT_WINDOW_OFF:
    default:
      return false;
  }
}

int night_window_rotation_interval(int configuredSec, bool nightActive) {
  return nightActive ? 0 : configuredSec;
}
