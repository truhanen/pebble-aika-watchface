// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "alarms.h"
#include "alarm_clear.h"
#include "widgets.h"
#include "settings.h"
#include "test_hooks.h"
#include <string.h>

#define RAW_MAX (ALARM_MAX_RECORDS * ALARM_RECORD_BYTES)

static uint8_t s_raw[RAW_MAX];
static int s_raw_len;
static AlarmRec s_rec[ALARM_MAX_RECORDS];
static uint8_t s_id[ALARM_MAX_RECORDS];        // the row's widget id
static bool s_active[ALARM_MAX_RECORDS];       // the placement acts as "alarm on" (AlarmClear_eval place_active)
static uint8_t s_sig[ALARM_MAX_RECORDS];       // the signal bits of the active (not cleared) sets: what every signal reads
static AlarmClearState s_cs[ALARM_MAX_RECORDS][2];   // per signal set: since / cleared (alarm_clear.h)
static bool s_state_dirty;                     // s_cs changed: persist ALARM_STATE_PERSIST_KEY

/* The clear state persisted for the signal sets with a clear time (a watchface restart is every app switch):
   entries {list, slot, check, flags, since u32 LE} (ALARM_STATE_BYTES each, at most 32 so the blob stays
   within a persist item; sets beyond that lose their state over a restart). flags: bit 0 cleared, bit 1 the
   entry is of Signal 2 (an entry of the earlier one-set build has bit 1 clear = Signal 1). Loaded at start,
   matched against the first sanitize by list + slot + set + check (AlarmClear_check of op, threshold, that
   set's clear time), then dropped from RAM. */
#define ALARM_STATE_BYTES 8
#define ALARM_STATE_MAX   32
static uint8_t s_pers[ALARM_STATE_MAX * ALARM_STATE_BYTES];
static int s_pers_n;
static bool s_seeded[ALARM_MAX_RECORDS];       // evaluated once: a rising edge is real from here on
static int s_count;
static bool s_ready;                           // s_rec follows the current lists

// The alarms of the default lists (settings.c set_defaults), records in list order: the last left slot (slot 7) is
// a "first" group of the calendar event (member 0) and Bluetooth (member 1), "= Off" with Show + Highlight on alarm:
// while the phone is away the disconnect rune is drawn highlighted in the calendar row's place, like the old
// disconnect icon, and no other widget moves. The right edge's
// battery % (slot 1) is "< 10" and the phone battery % (slot 2) "< 20", both Highlight only, Always, never
// clearing. KEEP IN SYNC with defaultWidgetLists() in src/ts/plugin_defaults.ts (tests/alarm_defaults.test.js).
#define DEFAULT_ALARM_LEFT_SLOT 7
#define DEFAULT_ALARM_BT_MEMBER 1
#define DEFAULT_ALARM_COUNT 3
static const uint8_t DEFAULT_ALARMS[DEFAULT_ALARM_COUNT * ALARM_RECORD_BYTES] = {
  ALARM_LIST_LEFT, DEFAULT_ALARM_LEFT_SLOT | (DEFAULT_ALARM_BT_MEMBER << 4), (ALARM_OP_EQ << 5) | ALARM_SIG_HIGHLIGHT, 0, 0, 0, 0, 0, 0x10, 0,   // byte 8 bit 4: Signal 1 = Show (+ Highlight)
  ALARM_LIST_RIGHT, 1, (ALARM_OP_LT << 5) | ALARM_SIG_HIGHLIGHT, 0x10, 0x27, 0, 0, 0, 0, 0,   // battery % < 10 (10000 milli)
  ALARM_LIST_RIGHT, 2, (ALARM_OP_LT << 5) | ALARM_SIG_HIGHLIGHT, 0x20, 0x4E, 0, 0, 0, 0, 0    // phone battery % < 20 (20000 milli)
};

/* A persist item holds at most 256 bytes, and ALARM_MAX_RECORDS records are longer than that: the raw
   records are split over two keys, ALARM_PER_KEY records (250 bytes) in the first and the rest in the second. */
#define ALARM_PER_KEY ((int)(256 / ALARM_RECORD_BYTES))

static void write_raw(void) {
  int first = s_raw_len < ALARM_PER_KEY * ALARM_RECORD_BYTES ? s_raw_len : ALARM_PER_KEY * ALARM_RECORD_BYTES;
  if (first > 0) { persist_write_data(ALARMS_PERSIST_KEY, s_raw, first); }
  else if (persist_exists(ALARMS_PERSIST_KEY)) { persist_delete(ALARMS_PERSIST_KEY); }
  if (s_raw_len > first) { persist_write_data(ALARMS_PERSIST_KEY2, s_raw + first, s_raw_len - first); }
  else if (persist_exists(ALARMS_PERSIST_KEY2)) { persist_delete(ALARMS_PERSIST_KEY2); }
}

// Widen the records of an earlier layout (rec_bytes each) stored under `key` into s_raw, move them to the new keys.
static bool migrate_old(uint32_t key, int rec_bytes) {
  if (!persist_exists(key)) { return false; }
  uint8_t old[256];
  int n = persist_get_size(key);
  if (n > (int)sizeof old) { n = sizeof old; }
  n = persist_read_data(key, old, n);
  s_raw_len = n > 0 ? AlarmList_widen(old, n, rec_bytes, s_raw, RAW_MAX) : 0;
  write_raw();
  persist_delete(key);
  return true;
}

void Alarms_init(void) {
  s_raw_len = 0;
  s_count = 0;
  s_ready = false;
  s_pers_n = 0;
  s_state_dirty = false;
  if (persist_exists(ALARMS_PERSIST_KEY)) {
    int n = persist_get_size(ALARMS_PERSIST_KEY);
    if (n > ALARM_PER_KEY * ALARM_RECORD_BYTES) { n = ALARM_PER_KEY * ALARM_RECORD_BYTES; }
    s_raw_len = persist_read_data(ALARMS_PERSIST_KEY, s_raw, n);
    if (s_raw_len < 0) { s_raw_len = 0; }
    s_raw_len -= s_raw_len % ALARM_RECORD_BYTES;
    if (s_raw_len == ALARM_PER_KEY * ALARM_RECORD_BYTES && persist_exists(ALARMS_PERSIST_KEY2)) {
      int m = persist_get_size(ALARMS_PERSIST_KEY2);
      if (m > RAW_MAX - s_raw_len) { m = RAW_MAX - s_raw_len; }
      m = persist_read_data(ALARMS_PERSIST_KEY2, s_raw + s_raw_len, m);
      if (m > 0) { s_raw_len += m - m % ALARM_RECORD_BYTES; }
    }
  } else if (migrate_old(ALARMS_V2_PERSIST_KEY, ALARM_RECORD_BYTES_V2)) {
    // 8-byte records of the earlier build (one signal set), widened with Signal 2 empty
    persist_delete(ALARMS_V1_PERSIST_KEY);
  } else if (migrate_old(ALARMS_V1_PERSIST_KEY, ALARM_RECORD_BYTES_V1)) {
    // 7-byte records of the first build (no clear after)
  } else if (!persist_exists(SETTINGS_PERSIST_KEY)) {
    // A fresh install: the default lists come with their default alarms, persisted now because the
    // settings blob (which ends this test at the next start) is saved at exit. Anything else with no
    // alarm key (a watch that was configured before alarms existed) has none until the phone sends them.
    memcpy(s_raw, DEFAULT_ALARMS, sizeof DEFAULT_ALARMS);
    s_raw_len = sizeof DEFAULT_ALARMS;
    write_raw();
  }
  if (persist_exists(ALARM_STATE_PERSIST_KEY)) {
    int n = persist_get_size(ALARM_STATE_PERSIST_KEY);
    if (n > (int)sizeof s_pers) { n = sizeof s_pers; }
    n = persist_read_data(ALARM_STATE_PERSIST_KEY, s_pers, n);
    s_pers_n = n > 0 ? n / ALARM_STATE_BYTES : 0;
  }
}

static void persist_state(void) {
  uint8_t buf[ALARM_STATE_MAX * ALARM_STATE_BYTES];
  int n = 0;
  for (int i = 0; i < s_count; i++) {
    for (int k = 0; k < 2 && n < ALARM_STATE_MAX; k++) {
      uint8_t clr = k ? s_rec[i].clear2_min : s_rec[i].clear_min;
      if (clr == 0 || s_cs[i][k].since == 0) { continue; }
      uint8_t *e = buf + n * ALARM_STATE_BYTES;
      e[0] = s_rec[i].list;
      e[1] = (uint8_t)(s_rec[i].slot | (s_rec[i].member << 4));
      e[2] = AlarmClear_check(s_rec[i].op, s_rec[i].threshold_milli, clr);
      e[3] = (uint8_t)((s_cs[i][k].cleared ? 1 : 0) | (k ? 2 : 0));
      e[4] = (uint8_t)s_cs[i][k].since;
      e[5] = (uint8_t)(s_cs[i][k].since >> 8);
      e[6] = (uint8_t)(s_cs[i][k].since >> 16);
      e[7] = (uint8_t)(s_cs[i][k].since >> 24);
      n++;
    }
  }
  if (n > 0) { persist_write_data(ALARM_STATE_PERSIST_KEY, buf, n * ALARM_STATE_BYTES); }
  else if (persist_exists(ALARM_STATE_PERSIST_KEY)) { persist_delete(ALARM_STATE_PERSIST_KEY); }
}

void Alarms_set(const uint8_t *bytes, int len) {
  if (!bytes || len < 0) { len = 0; }
  if (len > RAW_MAX) { len = RAW_MAX; }
  len -= len % ALARM_RECORD_BYTES;
  if (len == s_raw_len && memcmp(bytes ? bytes : s_raw, s_raw, len) == 0) { return; }
  if (len > 0) { memcpy(s_raw, bytes, len); }
  s_raw_len = len;
  s_ready = false;
  write_raw();
}

void Alarms_sanitize(const WidgetSlot *const lists[ALARM_LIST_COUNT], const int counts[ALARM_LIST_COUNT]) {
  static AlarmRec fresh[ALARM_MAX_RECORDS];
  int n = AlarmList_parse(s_raw, s_raw_len, fresh, ALARM_MAX_RECORDS);
  n = AlarmList_sanitize(fresh, n, lists, counts, Widgets_isAlarmable);
  bool same = s_ready && n == s_count;
  bool active[ALARM_MAX_RECORDS], seeded[ALARM_MAX_RECORDS];
  uint8_t sig[ALARM_MAX_RECORDS];
  AlarmClearState cs[ALARM_MAX_RECORDS][2];
  for (int i = 0; i < n; i++) {
    active[i] = false;
    seeded[i] = false;
    sig[i] = 0;
    memset(cs[i], 0, sizeof cs[i]);
    bool carried = false;
    // carry the state of a record that is the same alarm as before
    for (int k = 0; k < s_count; k++) {
      if (s_rec[k].list == fresh[i].list && s_rec[k].slot == fresh[i].slot && s_rec[k].member == fresh[i].member && s_rec[k].op == fresh[i].op
          && s_rec[k].signals == fresh[i].signals && s_rec[k].threshold_milli == fresh[i].threshold_milli
          && s_rec[k].clear_min == fresh[i].clear_min && s_rec[k].signals2 == fresh[i].signals2
          && s_rec[k].clear2_min == fresh[i].clear2_min) {
        active[i] = s_active[k];
        sig[i] = s_sig[k];
        seeded[i] = s_seeded[k];
        memcpy(cs[i], s_cs[k], sizeof cs[i]);
        carried = true;
        break;
      }
    }
    for (int set = 0; !carried && set < 2; set++) {   // after a restart: the persisted clear state
      uint8_t clr = set ? fresh[i].clear2_min : fresh[i].clear_min;
      if (clr == 0) { continue; }
      uint8_t chk = AlarmClear_check(fresh[i].op, fresh[i].threshold_milli, clr);
      for (int k = 0; k < s_pers_n; k++) {
        const uint8_t *e = s_pers + k * ALARM_STATE_BYTES;
        if (e[0] == fresh[i].list && e[1] == (uint8_t)(fresh[i].slot | (fresh[i].member << 4)) && e[2] == chk && ((e[3] >> 1) & 1) == set) {
          cs[i][set].cleared = (e[3] & 1) != 0;
          cs[i][set].since = (uint32_t)e[4] | ((uint32_t)e[5] << 8) | ((uint32_t)e[6] << 16) | ((uint32_t)e[7] << 24);
          break;
        }
      }
    }
  }
  if (same && memcmp(fresh, s_rec, (size_t)n * sizeof(AlarmRec)) == 0) { return; }   // nothing moved
  memcpy(s_rec, fresh, (size_t)n * sizeof(AlarmRec));
  memcpy(s_active, active, (size_t)n * sizeof(bool));
  memcpy(s_sig, sig, (size_t)n);
  memcpy(s_seeded, seeded, (size_t)n * sizeof(bool));
  memcpy(s_cs, cs, (size_t)n * sizeof cs[0]);
  for (int i = 0; i < n; i++) {
    const WidgetSlot *sl = &lists[s_rec[i].list][s_rec[i].slot];
    s_id[i] = sl->members[s_rec[i].member];
  }
  s_count = n;
  s_ready = true;
  s_pers_n = 0;                  // consumed (a later change must not match a stale entry)
  s_state_dirty = true;          // the records changed: re-persist which states are kept
}

void Alarms_evaluate(void) {
  if (!s_ready) { return; }
  bool rising = false;
  uint32_t now = TestHooks_alarmNow((uint32_t)time(NULL));
  for (int i = 0; i < s_count; i++) {
    int32_t v = 0;
    bool has = Widgets_alarmValue(s_id[i], &v);
    bool cond = AlarmCalc_active(s_rec[i].op, s_rec[i].threshold_milli, has, v);
    AlarmEval ev;
    AlarmClear_eval(s_cs[i], cond, s_rec[i].signals, s_rec[i].clear_min, s_rec[i].signals2, s_rec[i].clear2_min, now, &ev);
    if ((ev.changed[0] && s_rec[i].clear_min > 0) || (ev.changed[1] && s_rec[i].clear2_min > 0)) { s_state_dirty = true; }
    if (ev.vibe_edge && s_seeded[i]) { rising = true; }
    s_active[i] = ev.place_active;
    s_sig[i] = ev.sig_active;
    s_seeded[i] = true;
  }
  if (s_state_dirty) {
    s_state_dirty = false;
    persist_state();
  }
  if (rising && !quiet_time_is_active()) {
    static uint32_t const segments[] = { 200, 100, 100, 100, 500 };
    VibePattern pat = { .durations = segments, .num_segments = ARRAY_LENGTH(segments) };
    vibes_enqueue_custom_pattern(pat);
    light_enable_interaction();   // briefly light the backlight, per the user's watch light settings
  }
}

bool Alarms_info(uint8_t list, uint8_t slot, uint8_t member, uint8_t *signals, bool *active) {
  if (!s_ready) { return false; }
  for (int i = 0; i < s_count; i++) {
    if (s_rec[i].list == list && s_rec[i].slot == slot && s_rec[i].member == member) {
      *signals = (uint8_t)((s_rec[i].signals & ALARM_PLACE_MASK) | s_sig[i]);
      *active = s_active[i];
      return true;
    }
  }
  return false;
}

bool Alarms_borderActive(void) {
  if (!s_ready) { return false; }
  for (int i = 0; i < s_count; i++) {
    if (s_sig[i] & ALARM_SIG_BORDER) { return true; }
  }
  return false;
}
