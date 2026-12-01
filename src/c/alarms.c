// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen
#include "alarms.h"
#include "widgets.h"
#include "settings.h"
#include "test_hooks.h"
#include <string.h>

#define RAW_MAX (ALARM_MAX_RECORDS * ALARM_RECORD_BYTES)

static uint8_t s_raw[RAW_MAX];
static int s_raw_len;
static AlarmRec s_rec[ALARM_MAX_RECORDS];
static uint8_t s_id[ALARM_MAX_RECORDS];        // the row's widget id
static bool s_active[ALARM_MAX_RECORDS];
static bool s_seeded[ALARM_MAX_RECORDS];       // evaluated once: a rising edge is real from here on
static int s_count;
static bool s_ready;                           // s_rec follows the current lists

// The alarms of the default lists (settings.c set_defaults): the last left row (slot 8) is Bluetooth,
// "= Off" with Replace (Empty above): the disconnect rune is shown in the Empty slot above while the phone
// is away (or takes a slot of its own), like the old disconnect icon. KEEP IN SYNC with defaultWidgetLists() in src/ts/plugin_defaults.ts
// (tests/alarm_defaults.test.js). The right edge has a battery placed, so the old auto-battery had
// nothing to add there and there is no default battery alarm.
#define DEFAULT_ALARM_LEFT_SLOT 8
static const uint8_t DEFAULT_ALARMS[ALARM_RECORD_BYTES] = {
  ALARM_LIST_LEFT, DEFAULT_ALARM_LEFT_SLOT, (ALARM_OP_EQ << 5) | ALARM_SIG_REPLACE_EMPTY, 0, 0, 0, 0
};

void Alarms_init(void) {
  s_raw_len = 0;
  s_count = 0;
  s_ready = false;
  if (persist_exists(ALARMS_PERSIST_KEY)) {
    int n = persist_get_size(ALARMS_PERSIST_KEY);
    if (n > RAW_MAX) { n = RAW_MAX; }
    s_raw_len = persist_read_data(ALARMS_PERSIST_KEY, s_raw, n);
    if (s_raw_len < 0) { s_raw_len = 0; }
  } else if (!persist_exists(SETTINGS_PERSIST_KEY)) {
    // A fresh install: the default lists come with their default alarms, persisted now because the
    // settings blob (which ends this test at the next start) is saved at exit. Anything else with no
    // alarm key (a watch that was configured before alarms existed) has none until the phone sends them.
    memcpy(s_raw, DEFAULT_ALARMS, sizeof DEFAULT_ALARMS);
    s_raw_len = sizeof DEFAULT_ALARMS;
    persist_write_data(ALARMS_PERSIST_KEY, s_raw, s_raw_len);
  }
}

void Alarms_set(const uint8_t *bytes, int len) {
  if (!bytes || len < 0) { len = 0; }
  if (len > RAW_MAX) { len = RAW_MAX; }
  len -= len % ALARM_RECORD_BYTES;
  if (len == s_raw_len && memcmp(bytes ? bytes : s_raw, s_raw, len) == 0) { return; }
  if (len > 0) { memcpy(s_raw, bytes, len); }
  s_raw_len = len;
  s_ready = false;
  APP_LOG(APP_LOG_LEVEL_INFO, "alarms: received %d bytes (%d records)", len, len / ALARM_RECORD_BYTES);
  if (len > 0) { persist_write_data(ALARMS_PERSIST_KEY, s_raw, len); } else { persist_delete(ALARMS_PERSIST_KEY); }
}

void Alarms_sanitize(const WidgetSlot *const lists[ALARM_LIST_COUNT], const int counts[ALARM_LIST_COUNT]) {
  static AlarmRec fresh[ALARM_MAX_RECORDS];
  int n = AlarmList_parse(s_raw, s_raw_len, fresh, ALARM_MAX_RECORDS);
  n = AlarmList_sanitize(fresh, n, lists, counts, Widgets_isAlarmable);
  bool same = s_ready && n == s_count;
  bool active[ALARM_MAX_RECORDS], seeded[ALARM_MAX_RECORDS];
  for (int i = 0; i < n; i++) {
    active[i] = false;
    seeded[i] = false;
    // carry the state of a record that is the same alarm as before
    for (int k = 0; k < s_count; k++) {
      if (s_rec[k].list == fresh[i].list && s_rec[k].slot == fresh[i].slot && s_rec[k].op == fresh[i].op
          && s_rec[k].signals == fresh[i].signals && s_rec[k].threshold_milli == fresh[i].threshold_milli) {
        active[i] = s_active[k];
        seeded[i] = s_seeded[k];
        break;
      }
    }
  }
  if (same && memcmp(fresh, s_rec, (size_t)n * sizeof(AlarmRec)) == 0) { return; }   // nothing moved
  memcpy(s_rec, fresh, (size_t)n * sizeof(AlarmRec));
  memcpy(s_active, active, (size_t)n * sizeof(bool));
  memcpy(s_seeded, seeded, (size_t)n * sizeof(bool));
  for (int i = 0; i < n; i++) {
    const WidgetSlot *sl = &lists[s_rec[i].list][s_rec[i].slot];
    s_id[i] = sl->members[0];
  }
  s_count = n;
  s_ready = true;
  // One line per sanitize that changed something (config saves, list changes): what the watch will act on.
  APP_LOG(APP_LOG_LEVEL_INFO, "alarms: %d active record(s) of %d bytes", n, s_raw_len);
  for (int i = 0; i < n; i++) {
    APP_LOG(APP_LOG_LEVEL_INFO, "alarms: list %d slot %d id %d op %d signals 0x%02x threshold %ld",
            (int)s_rec[i].list, (int)s_rec[i].slot, (int)s_id[i], (int)s_rec[i].op, (unsigned)s_rec[i].signals,
            (long)s_rec[i].threshold_milli);
  }
}

void Alarms_evaluate(void) {
  if (!s_ready) { return; }
  bool rising = false;
  for (int i = 0; i < s_count; i++) {
    int32_t v = 0;
    bool has = Widgets_alarmValue(s_id[i], &v);
    bool a = AlarmCalc_active(s_rec[i].op, s_rec[i].threshold_milli, has, v);
    if (a && !s_active[i] && s_seeded[i] && (s_rec[i].signals & ALARM_SIG_VIBE)) { rising = true; }
    s_active[i] = a;
    s_seeded[i] = true;
  }
  if (rising && !quiet_time_is_active()) {
    static uint32_t const segments[] = { 200, 100, 100, 100, 500 };
    VibePattern pat = { .durations = segments, .num_segments = ARRAY_LENGTH(segments) };
    vibes_enqueue_custom_pattern(pat);
    light_enable_interaction();   // briefly light the backlight, per the user's watch light settings
  }
}

bool Alarms_info(uint8_t list, uint8_t slot, uint8_t *signals, bool *active) {
  if (!s_ready) { return false; }
  for (int i = 0; i < s_count; i++) {
    if (s_rec[i].list == list && s_rec[i].slot == slot) {
      *signals = s_rec[i].signals;
      *active = s_active[i];
      return true;
    }
  }
  return false;
}

bool Alarms_borderActive(void) {
  if (!s_ready) { return false; }
  for (int i = 0; i < s_count; i++) {
    if (s_active[i] && (s_rec[i].signals & ALARM_SIG_BORDER)) { return true; }
  }
  return false;
}
