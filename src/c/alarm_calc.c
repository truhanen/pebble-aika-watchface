// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
#include "alarm_calc.h"

bool AlarmCalc_active(uint8_t op, int32_t threshold_milli, bool has_value, int32_t value_milli) {
  if (!has_value) { return false; }
  switch (op) {
    case ALARM_OP_LT: return value_milli <  threshold_milli;
    case ALARM_OP_LE: return value_milli <= threshold_milli;
    case ALARM_OP_EQ: return value_milli == threshold_milli;
    case ALARM_OP_GE: return value_milli >= threshold_milli;
    case ALARM_OP_GT: return value_milli >  threshold_milli;
    default:          return false;
  }
}

bool AlarmCalc_hidden(uint8_t signals, bool active) {
  return (signals & ALARM_SIG_SHOW_ON_ALARM) != 0 && !active;
}
