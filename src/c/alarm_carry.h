// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
#include <stdint.h>
#include "alarm_list.h"

/* Which old alarm state a fresh alarm record inherits when the lists arrive again (alarms.c Alarms_sanitize), pebble-free and
   host-tested by tests/test_alarm_carry.c.

   First the exact match: the same list + slot + member and the same parameters (op, threshold, both signal sets, both clear
   times). Moving a widget (to another slot or column) or removing one above it shifts the records of the moved AND the shifted rows,
   so a record with no exact match falls back to a UNIQUE match on the widget id + the parameters, ignoring list / slot /
   member: one old record (not exactly matched by another fresh one) and one fresh record (without an exact match) of that widget id
   and those parameters. With several candidates on either side nothing is carried (two identical alarms that both moved cannot be told apart). */

// out[i] = the index of the old record fresh[i] takes its state from, -1 = none. old_id[k] / fresh_id[i] = the widget id of the row
// of record k / i. Counts up to ALARM_MAX_RECORDS.
void AlarmCarry_map(const AlarmRec *old, const uint8_t *old_id, int n_old,
                    const AlarmRec *fresh, const uint8_t *fresh_id, int n_fresh, int *out);

/* The same for the clear states persisted over a restart: entries of `stride` bytes {list, slot | member << 4, check, flags, ...}
   (check = AlarmClear_check of op, threshold and that set's clear time; flags bit 1 = Signal 2). Per fresh record and signal set
   (a set without a clear time has none) out[i][set] = the entry index or -1. The exact match is the same list + slot + member +
   check + set; without one, a UNIQUE match on check + set among the entries no exact match took. (An entry has no widget id: the
   check, a one-byte digest of the condition and the clear time, is all there is, which is why it must be unique on both sides.) */
void AlarmCarry_persisted(const uint8_t *pers, int n_pers, int stride, const AlarmRec *fresh, int n_fresh, int out[][2]);
