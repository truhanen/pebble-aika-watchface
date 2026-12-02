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

uint8_t AlarmCalc_place(uint8_t signals) { return (uint8_t)(signals & ALARM_PLACE_MASK); }
