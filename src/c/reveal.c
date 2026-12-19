// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "reveal.h"
#include "reveal_calc.h"
#include "settings.h"
#include "clock_face.h"
#include <string.h>

static uint8_t s_raw[REVEAL_RAW_MAX];
static int s_raw_len;
static RevealRec s_rec[REVEAL_MAX_RECORDS];
static int s_count;
static AppTimer *s_timer;
static RvState s_state;

void Reveal_init(void) {
  s_raw_len = 0;
  s_count = 0;
  s_state.lit = false;
  s_state.tap_active = false;
  s_timer = NULL;
  if (!persist_exists(REVEAL_PERSIST_KEY)) { return; }
  int n = persist_get_size(REVEAL_PERSIST_KEY);
  if (n > REVEAL_RAW_MAX) { n = REVEAL_RAW_MAX; }
  int got = persist_read_data(REVEAL_PERSIST_KEY, s_raw, n);
  if (got > 0) { s_raw_len = got; }
}

void Reveal_set(const uint8_t *bytes, int len) {
  if (!bytes || len < 0) { len = 0; }
  if (len > REVEAL_RAW_MAX) { len = REVEAL_RAW_MAX; }
  if (len == s_raw_len && memcmp(bytes ? bytes : s_raw, s_raw, (size_t)len) == 0) { return; }
  if (len > 0) { memcpy(s_raw, bytes, (size_t)len); }
  s_raw_len = len;
  if (len > 0) { persist_write_data(REVEAL_PERSIST_KEY, s_raw, len); }
  else if (persist_exists(REVEAL_PERSIST_KEY)) { persist_delete(REVEAL_PERSIST_KEY); }
}

void Reveal_sanitize(const WidgetSlot *const lists[REVEAL_LIST_COUNT], const int counts[REVEAL_LIST_COUNT]) {
  int n = RevealList_parse(s_raw, s_raw_len, s_rec, REVEAL_MAX_RECORDS);
  s_count = RevealList_sanitize(s_rec, n, lists, counts);
}

uint8_t Reveal_mask(uint8_t list, uint8_t slot, uint8_t member) {
  const RevealRec *r = RevealList_find(s_rec, s_count, list, slot, member);
  return r ? r->mask : 0;
}

static void timer_cb(void *data) {
  (void)data;
  s_timer = NULL;
  rv_on_tap_timeout(&s_state);
  ClockFace_redraw();
}

void Reveal_trigger(void) {
  bool was = rv_revealed(&s_state);
  if (!rv_on_tap(&s_state)) { return; }   // lit: nothing to do
  // another tap extends the tap reveal: the timer starts over (it never toggles it off)
  if (!(s_timer && app_timer_reschedule(s_timer, RV_TAP_MS))) { s_timer = app_timer_register(RV_TAP_MS, timer_cb, NULL); }
  if (!was) { ClockFace_redraw(); }
}

void Reveal_backlight(bool on) {
  APP_LOG(APP_LOG_LEVEL_DEBUG, "reveal: backlight %s", on ? "on" : "off");
  bool was = rv_revealed(&s_state);
  if (rv_on_backlight(&s_state, on) && s_timer) { app_timer_cancel(s_timer); s_timer = NULL; }
  if (rv_revealed(&s_state) != was) { ClockFace_redraw(); }
}

void Reveal_setLit(bool lit) { s_state.lit = lit; }

bool Reveal_active(void) { return rv_revealed(&s_state); }

void Reveal_deinit(void) {
  if (s_timer) { app_timer_cancel(s_timer); s_timer = NULL; }
  s_state.lit = false;
  s_state.tap_active = false;
}
