// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "alarm_carry.h"
#include "alarm_clear.h"

static bool same_params(const AlarmRec *a, const AlarmRec *b) {
  return a->op == b->op && a->signals == b->signals && a->threshold_milli == b->threshold_milli && a->clear_min == b->clear_min &&
         a->signals2 == b->signals2 && a->clear2_min == b->clear2_min;
}

void AlarmCarry_map(const AlarmRec *old, const uint8_t *old_id, int n_old,
                    const AlarmRec *fresh, const uint8_t *fresh_id, int n_fresh, int *out) {
  bool taken[ALARM_MAX_RECORDS] = { false };
  if (n_old > ALARM_MAX_RECORDS) { n_old = ALARM_MAX_RECORDS; }
  for (int i = 0; i < n_fresh; i++) {
    out[i] = -1;
    for (int k = 0; k < n_old; k++) {
      if (old[k].list == fresh[i].list && old[k].slot == fresh[i].slot && old[k].member == fresh[i].member && same_params(&old[k], &fresh[i])) {
        out[i] = k;
        taken[k] = true;
        break;
      }
    }
  }
  for (int i = 0; i < n_fresh; i++) {
    if (out[i] >= 0) { continue; }
    int found = -1, n = 0;
    for (int k = 0; k < n_old; k++) {
      if (!taken[k] && old_id[k] == fresh_id[i] && same_params(&old[k], &fresh[i])) { found = k; n++; }
    }
    if (n != 1) { continue; }
    int twins = 0;   // fresh records of the same widget and parameters that no exact match served
    for (int j = 0; j < n_fresh; j++) {
      if (out[j] < 0 && fresh_id[j] == fresh_id[i] && same_params(&fresh[j], &fresh[i])) { twins++; }
    }
    if (twins == 1) { out[i] = found; }
  }
}

static uint8_t set_check(const AlarmRec *r, int set) {
  return AlarmClear_check(r->op, r->threshold_milli, set ? r->clear2_min : r->clear_min);
}

void AlarmCarry_persisted(const uint8_t *pers, int n_pers, int stride, const AlarmRec *fresh, int n_fresh, int out[][2]) {
  bool taken[ALARM_MAX_RECORDS] = { false };   // (ALARM_STATE_MAX is 32 <= ALARM_MAX_RECORDS)
  if (n_pers > ALARM_MAX_RECORDS) { n_pers = ALARM_MAX_RECORDS; }
  for (int i = 0; i < n_fresh; i++) {
    for (int set = 0; set < 2; set++) {
      out[i][set] = -1;
      uint8_t clr = set ? fresh[i].clear2_min : fresh[i].clear_min;
      if (clr == 0) { continue; }
      uint8_t chk = set_check(&fresh[i], set);
      for (int k = 0; k < n_pers; k++) {
        const uint8_t *e = pers + k * stride;
        if (e[0] == fresh[i].list && e[1] == (uint8_t)(fresh[i].slot | (fresh[i].member << 4)) && e[2] == chk && ((e[3] >> 1) & 1) == set) {
          out[i][set] = k;
          taken[k] = true;
          break;
        }
      }
    }
  }
  for (int i = 0; i < n_fresh; i++) {
    for (int set = 0; set < 2; set++) {
      uint8_t clr = set ? fresh[i].clear2_min : fresh[i].clear_min;
      if (clr == 0 || out[i][set] >= 0) { continue; }
      uint8_t chk = set_check(&fresh[i], set);
      int found = -1, n = 0;
      for (int k = 0; k < n_pers; k++) {
        const uint8_t *e = pers + k * stride;
        if (!taken[k] && e[2] == chk && ((e[3] >> 1) & 1) == set) { found = k; n++; }
      }
      if (n != 1) { continue; }
      int twins = 0;
      for (int j = 0; j < n_fresh; j++) {
        uint8_t cj = set ? fresh[j].clear2_min : fresh[j].clear_min;
        if (cj != 0 && out[j][set] < 0 && set_check(&fresh[j], set) == chk) { twins++; }
      }
      if (twins == 1) { out[i][set] = found; }
    }
  }
}
