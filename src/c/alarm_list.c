// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
#include "alarm_list.h"
#include <stddef.h>

int AlarmList_parse(const uint8_t *bytes, int len, AlarmRec *out, int max) {
  if (!bytes || !out || len < 0) { return 0; }
  if (max > ALARM_MAX_RECORDS) { max = ALARM_MAX_RECORDS; }
  int n = 0;
  for (int off = 0; off + ALARM_RECORD_BYTES <= len && n < max; off += ALARM_RECORD_BYTES) {
    const uint8_t *r = bytes + off;
    uint8_t op = (uint8_t)(r[2] >> 5), sig = (uint8_t)(r[2] & ALARM_SIG_MASK);
    if (r[0] >= ALARM_LIST_COUNT || op >= ALARM_OP_COUNT || sig == 0) { continue; }
    uint32_t u = (uint32_t)r[3] | ((uint32_t)r[4] << 8) | ((uint32_t)r[5] << 16) | ((uint32_t)r[6] << 24);
    out[n].list = r[0];
    out[n].slot = r[1];
    out[n].op = op;
    out[n].signals = sig;
    out[n].threshold_milli = (int32_t)u;
    n++;
  }
  return n;
}

int AlarmList_encode(const AlarmRec *recs, int count, uint8_t *out) {
  int off = 0;
  for (int i = 0; i < count && i < ALARM_MAX_RECORDS; i++, off += ALARM_RECORD_BYTES) {
    uint32_t u = (uint32_t)recs[i].threshold_milli;
    out[off] = recs[i].list;
    out[off + 1] = recs[i].slot;
    out[off + 2] = (uint8_t)((recs[i].op << 5) | (recs[i].signals & ALARM_SIG_MASK));
    out[off + 3] = (uint8_t)u;
    out[off + 4] = (uint8_t)(u >> 8);
    out[off + 5] = (uint8_t)(u >> 16);
    out[off + 6] = (uint8_t)(u >> 24);
  }
  return off;
}

const AlarmRec *AlarmList_find(const AlarmRec *recs, int count, uint8_t list, uint8_t slot) {
  for (int i = 0; i < count; i++) {
    if (recs[i].list == list && recs[i].slot == slot) { return &recs[i]; }
  }
  return NULL;
}

int AlarmList_sanitize(AlarmRec *recs, int count, const WidgetSlot *const lists[ALARM_LIST_COUNT],
                       const int counts[ALARM_LIST_COUNT], bool (*is_alarmable)(uint8_t id)) {
  int n = 0;
  for (int i = 0; i < count; i++) {
    const AlarmRec *r = &recs[i];
    if (r->list >= ALARM_LIST_COUNT || !lists[r->list] || r->slot >= counts[r->list]) { continue; }
    const WidgetSlot *s = &lists[r->list][r->slot];
    if (s->count != 1) { continue; }                                   // rotating groups get no alarm
    if (!is_alarmable || !is_alarmable(s->members[0])) { continue; }
    if (AlarmList_find(recs, n, r->list, r->slot)) { continue; }       // one alarm per widget
    recs[n] = *r;
    if (recs[n].signals & ALARM_SIG_REPLACE) {   // the retired "widget above" target: Show-on-alarm now
      recs[n].signals = (uint8_t)((recs[n].signals & ~ALARM_SIG_REPLACE) | ALARM_SIG_SHOW_ON_ALARM);
    }
    n++;
  }
  return n;
}
