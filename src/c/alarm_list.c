// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "alarm_list.h"
#include <stddef.h>

int AlarmList_parse(const uint8_t *bytes, int len, AlarmRec *out, int max) {
  if (!bytes || !out || len < 0) { return 0; }
  if (max > ALARM_MAX_RECORDS) { max = ALARM_MAX_RECORDS; }
  int n = 0;
  for (int off = 0; off + ALARM_RECORD_BYTES <= len && n < max; off += ALARM_RECORD_BYTES) {
    const uint8_t *r = bytes + off;
    uint8_t op = (uint8_t)(r[2] >> 5), sig = (uint8_t)(r[2] & ALARM_SIG_MASK);
    uint8_t sig2 = (uint8_t)((r[8] & (ALARM_SIG_BORDER | ALARM_SIG_VIBE | ALARM_SIG_HIGHLIGHT)) | ((r[8] & 0x04) ? ALARM_SIG_SHOW : 0));
    if (r[8] & 0x10) { sig |= ALARM_SIG_SHOW; }
    if (r[0] >= ALARM_LIST_COUNT || op >= ALARM_OP_COUNT || (sig == 0 && sig2 == 0)) { continue; }
    if (!(sig & ALARM_SET_MASK) && !sig2) { sig |= ALARM_SIG_SHOW; }       // placement only: Signal 1 = Show
    uint32_t u = (uint32_t)r[3] | ((uint32_t)r[4] << 8) | ((uint32_t)r[5] << 16) | ((uint32_t)r[6] << 24);
    out[n].list = r[0];
    out[n].slot = (uint8_t)(r[1] & 0x0F);
    out[n].member = (uint8_t)(r[1] >> 4);
    out[n].op = op;
    out[n].signals = sig;
    out[n].threshold_milli = (int32_t)u;
    out[n].clear_min = (sig & ALARM_SET_MASK) ? (r[7] > 240 ? 240 : r[7]) : 0;
    out[n].signals2 = sig2;
    out[n].clear2_min = sig2 ? (r[9] > 240 ? 240 : r[9]) : 0;
    n++;
  }
  return n;
}

int AlarmList_encode(const AlarmRec *recs, int count, uint8_t *out) {
  int off = 0;
  for (int i = 0; i < count && i < ALARM_MAX_RECORDS; i++, off += ALARM_RECORD_BYTES) {
    uint32_t u = (uint32_t)recs[i].threshold_milli;
    out[off] = recs[i].list;
    out[off + 1] = (uint8_t)((recs[i].slot & 0x0F) | (recs[i].member << 4));
    out[off + 2] = (uint8_t)((recs[i].op << 5) | (recs[i].signals & ALARM_SIG_MASK));
    out[off + 3] = (uint8_t)u;
    out[off + 4] = (uint8_t)(u >> 8);
    out[off + 5] = (uint8_t)(u >> 16);
    out[off + 6] = (uint8_t)(u >> 24);
    out[off + 7] = recs[i].clear_min > 240 ? 240 : recs[i].clear_min;
    out[off + 8] = (uint8_t)((recs[i].signals2 & (ALARM_SIG_BORDER | ALARM_SIG_VIBE | ALARM_SIG_HIGHLIGHT))
                             | ((recs[i].signals2 & ALARM_SIG_SHOW) ? 0x04 : 0) | ((recs[i].signals & ALARM_SIG_SHOW) ? 0x10 : 0));
    out[off + 9] = recs[i].clear2_min > 240 ? 240 : recs[i].clear2_min;
  }
  return off;
}

int AlarmList_widen(const uint8_t *in, int len, int rec_bytes, uint8_t *out, int max_out) {
  if (!in || !out || len < 0 || rec_bytes < ALARM_RECORD_BYTES_V1 || rec_bytes > ALARM_RECORD_BYTES) { return 0; }
  int n = 0;
  for (int off = 0; off + rec_bytes <= len && n + ALARM_RECORD_BYTES <= max_out; off += rec_bytes, n += ALARM_RECORD_BYTES) {
    for (int k = 0; k < ALARM_RECORD_BYTES; k++) { out[n + k] = k < rec_bytes ? in[off + k] : 0; }
  }
  return n;
}

const AlarmRec *AlarmList_find(const AlarmRec *recs, int count, uint8_t list, uint8_t slot, uint8_t member) {
  for (int i = 0; i < count; i++) {
    if (recs[i].list == list && recs[i].slot == slot && recs[i].member == member) { return &recs[i]; }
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
    if (r->member >= s->count) { continue; }                           // past the group's members
    if (!is_alarmable || !is_alarmable(s->members[r->member])) { continue; }
    if (AlarmList_find(recs, n, r->list, r->slot, r->member)) { continue; }   // one alarm per widget
    recs[n] = *r;
    n++;
  }
  return n;
}
