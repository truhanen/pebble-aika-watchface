// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_alarm_list.c src/c/alarm_list.c src/c/alarm_calc.c src/c/widget_list.c
#include "alarm_list.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static void rec(uint8_t *b, uint8_t list, uint8_t slot, uint8_t op, uint8_t sig, int32_t th) {
  uint32_t u = (uint32_t)th;
  b[0] = list; b[1] = slot; b[2] = (uint8_t)((op << 5) | sig);
  b[3] = (uint8_t)u; b[4] = (uint8_t)(u >> 8); b[5] = (uint8_t)(u >> 16); b[6] = (uint8_t)(u >> 24); b[7] = 0;
}

static bool alarmable(uint8_t id) { return id == 2 || id == 10 || id == 38 || (id >= 144 && id <= 175); }

int main(void) {
  AlarmRec out[ALARM_MAX_RECORDS];
  uint8_t b[ALARM_RECORD_BYTES * 4];

  // one record: byte layout and little-endian signed threshold
  rec(b, 1, 3, ALARM_OP_LE, ALARM_SIG_BORDER | ALARM_SIG_VIBE, 10000);
  assert(b[2] == ((1 << 5) | 3) && b[3] == 0x10 && b[4] == 0x27);
  assert(AlarmList_parse(b, 8, out, ALARM_MAX_RECORDS) == 1);
  assert(out[0].list == 1 && out[0].slot == 3 && out[0].op == ALARM_OP_LE);
  assert(out[0].signals == 3 && out[0].threshold_milli == 10000);

  // negative and extreme thresholds
  rec(b, 0, 0, ALARM_OP_GT, ALARM_PLACE_BLANK, -12345);
  assert(AlarmList_parse(b, 8, out, 48) == 1 && out[0].threshold_milli == -12345);
  rec(b, 2, 15, ALARM_OP_GE, ALARM_PLACE_REPLACE, INT32_MIN);
  assert(AlarmList_parse(b, 8, out, 48) == 1 && out[0].threshold_milli == INT32_MIN && out[0].slot == 15);
  rec(b, 2, 15, ALARM_OP_EQ, ALARM_SIG_HIGHLIGHT, INT32_MAX);
  assert(AlarmList_parse(b, 8, out, 48) == 1 && out[0].threshold_milli == INT32_MAX && out[0].op == ALARM_OP_EQ);

  // rejects: bad list, bad op, zero signals; valid neighbours survive
  rec(b, 0, 0, 0, ALARM_SIG_BORDER, 1);
  rec(b + 8, 3, 0, 0, ALARM_SIG_BORDER, 2);          // list 3
  rec(b + 16, 1, 1, 5, ALARM_SIG_BORDER, 3);         // op 5
  rec(b + 24, 1, 2, 0, 0, 4);                        // no signals
  assert(AlarmList_parse(b, 32, out, 48) == 1 && out[0].threshold_milli == 1);
  rec(b + 8, 1, 1, 4, ALARM_SIG_BORDER, 9);
  assert(AlarmList_parse(b, 16, out, 48) == 2 && out[1].op == 4 && out[1].threshold_milli == 9);

  // a truncated trailing record is dropped; empty / NULL
  assert(AlarmList_parse(b, 15, out, 48) == 1);
  assert(AlarmList_parse(b, 7, out, 48) == 0);
  assert(AlarmList_parse(b, 0, out, 48) == 0);
  assert(AlarmList_parse(NULL, 8, out, 48) == 0);

  // at most 48 (and at most max) records
  {
    uint8_t big[ALARM_RECORD_BYTES * 60];
    for (int i = 0; i < 60; i++) { rec(big + i * 8, (uint8_t)(i % 3), (uint8_t)(i % 16), 0, ALARM_SIG_BORDER, i); }
    AlarmRec many[60];
    assert(AlarmList_parse(big, sizeof(big), many, 60) == 48);
    assert(many[47].threshold_milli == 47);
    assert(AlarmList_parse(big, sizeof(big), many, 5) == 5);
  }

  // encode round-trips
  {
    AlarmRec in[3] = { { 0, 1, ALARM_OP_LT, 1, -5, 0 }, { 1, 2, ALARM_OP_EQ, 0x1f, 0, 10 }, { 2, 0, ALARM_OP_GT, 4, 70000, 240 } };
    uint8_t enc[24];
    assert(AlarmList_encode(in, 3, enc) == 24);
    assert(enc[7] == 0 && enc[15] == 10 && enc[23] == 240);
    AlarmRec back[3];
    assert(AlarmList_parse(enc, 24, back, 3) == 3);
    for (int i = 0; i < 3; i++) {
      assert(back[i].list == in[i].list && back[i].slot == in[i].slot && back[i].op == in[i].op);
      assert(back[i].signals == in[i].signals && back[i].threshold_milli == in[i].threshold_milli);
      assert(back[i].clear_min == in[i].clear_min);
    }
    enc[23] = 255;                                   // out of range: clamped to 240
    assert(AlarmList_parse(enc, 24, back, 3) == 3 && back[2].clear_min == 240);
  }

  // find
  {
    AlarmRec r[2] = { { 1, 0, 0, 1, 5 }, { 2, 0, 0, 1, 6 } };
    assert(AlarmList_find(r, 2, 2, 0) == &r[1]);
    assert(AlarmList_find(r, 2, 0, 0) == NULL);
    assert(AlarmList_find(r, 2, 1, 1) == NULL);
    assert(AlarmList_find(r, 0, 1, 0) == NULL);
  }

  // sanitize: past the list, rotating groups, non-alarmable ids, duplicates
  {
    // left: [2 | 10 | rotating(2,10) | 5 (seconds) | 38], right: [144]; centre empty
    uint8_t left[] = { 2, 0, 10, 0, WIDGET_ROTATING_MARKER, 2, 1, 2, 0, 10, 0, 5, 0, 38, 0 };
    uint8_t right[] = { 144, 0 };
    WidgetSlot l[8], rr[4], c[1];
    int nl = WidgetList_parse(left, sizeof(left), l, 8);
    int nr = WidgetList_parse(right, sizeof(right), rr, 4);
    assert(nl == 5 && nr == 1);
    const WidgetSlot *lists[3] = { c, l, rr };
    int counts[3] = { 0, nl, nr };
    AlarmRec r[9] = {
      { 1, 0, 0, 1, 1 },   // battery: ok
      { 1, 1, 0, 1, 2 },   // steps: ok
      { 1, 2, 0, 1, 3 },   // rotating: dropped
      { 1, 4, 0, 1, 4 },   // 38: ok (slot 4, after the group and seconds)
      { 1, 5, 0, 1, 5 },   // past the list
      { 2, 0, 0, 1, 6 },   // plugin: ok
      { 2, 1, 0, 1, 7 },   // past the list
      { 0, 0, 0, 1, 8 },   // centre list empty
      { 1, 0, 1, 2, 9 },   // duplicate of the first: dropped
    };
    int n = AlarmList_sanitize(r, 9, lists, counts, alarmable);
    assert(n == 4);
    assert(r[0].threshold_milli == 1 && r[1].threshold_milli == 2 && r[2].threshold_milli == 4 && r[3].threshold_milli == 6);
    // slot 3 (seconds) is not alarmable
    uint8_t left2[] = { 5, 0 };
    nl = WidgetList_parse(left2, 2, l, 8);
    counts[1] = nl;
    AlarmRec s[1] = { { 1, 0, 0, 1, 1 } };   // slot 0 is now id 5
    assert(AlarmList_sanitize(s, 1, lists, counts, alarmable) == 0);
    assert(AlarmList_sanitize(s, 0, lists, counts, alarmable) == 0);
    AlarmRec t[1] = { { 1, 0, 0, 1, 1 } };
    assert(AlarmList_sanitize(t, 1, lists, counts, NULL) == 0);
  }
  // sanitize keeps every placement bit as sent (no mapping of 16 any more)
  {
    uint8_t left[] = { 2, 0 };
    WidgetSlot l[2], c[1], rr[1];
    int nl = WidgetList_parse(left, 2, l, 2);
    const WidgetSlot *lists[3] = { c, l, rr };
    int counts[3] = { 0, nl, 0 };
    const uint8_t sigs[] = { ALARM_PLACE_BLANK | ALARM_SIG_BORDER, ALARM_PLACE_HIDDEN, ALARM_PLACE_REPLACE | ALARM_SIG_VIBE };
    for (int i = 0; i < 3; i++) {
      AlarmRec r[1] = { { 1, 0, 0, sigs[i], 1 } };
      assert(AlarmList_sanitize(r, 1, lists, counts, alarmable) == 1 && r[0].signals == sigs[i]);
    }
  }
  printf("test_alarm_list: OK\n");
  return 0;
}
