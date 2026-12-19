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
  b[3] = (uint8_t)u; b[4] = (uint8_t)(u >> 8); b[5] = (uint8_t)(u >> 16); b[6] = (uint8_t)(u >> 24); b[7] = 0; b[8] = 0; b[9] = 0;
}

static bool alarmable(uint8_t id) { return id == 2 || id == 10 || id == 38 || (id >= 144 && id <= 175); }

int main(void) {
  AlarmRec out[ALARM_MAX_RECORDS];
  uint8_t b[ALARM_RECORD_BYTES * 4 + 1];

  // one record: byte layout and little-endian signed threshold
  rec(b, 1, 3, ALARM_OP_LE, ALARM_SIG_BORDER | ALARM_SIG_VIBE, 10000);
  assert(b[2] == ((1 << 5) | 3) && b[3] == 0x10 && b[4] == 0x27);
  assert(AlarmList_parse(b, 10, out, ALARM_MAX_RECORDS) == 1);
  assert(out[0].list == 1 && out[0].slot == 3 && out[0].op == ALARM_OP_LE);
  assert(out[0].signals == 3 && out[0].threshold_milli == 10000);

  // negative and extreme thresholds
  rec(b, 0, 0, ALARM_OP_GT, ALARM_PLACE_BLANK, -12345);
  assert(AlarmList_parse(b, 10, out, 48) == 1 && out[0].threshold_milli == -12345);
  rec(b, 2, 15, ALARM_OP_GE, ALARM_PLACE_REPLACE, INT32_MIN);
  assert(AlarmList_parse(b, 10, out, 48) == 1 && out[0].threshold_milli == INT32_MIN && out[0].slot == 15);
  rec(b, 2, 15, ALARM_OP_EQ, ALARM_SIG_HIGHLIGHT, INT32_MAX);
  assert(AlarmList_parse(b, 10, out, 48) == 1 && out[0].threshold_milli == INT32_MAX && out[0].op == ALARM_OP_EQ);

  // rejects: bad list, bad op, zero signals; valid neighbours survive
  rec(b, 0, 0, 0, ALARM_SIG_BORDER, 1);
  rec(b + 10, 3, 0, 0, ALARM_SIG_BORDER, 2);          // list 3
  rec(b + 20, 1, 1, 5, ALARM_SIG_BORDER, 3);         // op 5
  rec(b + 30, 1, 2, 0, 0, 4);                        // no signals
  assert(AlarmList_parse(b, 40, out, 48) == 1 && out[0].threshold_milli == 1);
  rec(b + 10, 1, 1, 4, ALARM_SIG_BORDER, 9);
  assert(AlarmList_parse(b, 20, out, 48) == 2 && out[1].op == 4 && out[1].threshold_milli == 9);

  // a truncated trailing record is dropped; empty / NULL
  assert(AlarmList_parse(b, 19, out, 48) == 1);
  assert(AlarmList_parse(b, 9, out, 48) == 0);
  assert(AlarmList_parse(b, 0, out, 48) == 0);
  assert(AlarmList_parse(NULL, 10, out, 48) == 0);

  // at most 48 (and at most max) records
  {
    uint8_t big[ALARM_RECORD_BYTES * 60];
    for (int i = 0; i < 60; i++) { rec(big + i * ALARM_RECORD_BYTES, (uint8_t)(i % 3), (uint8_t)(i % 16), 0, ALARM_SIG_BORDER, i); }
    AlarmRec many[60];
    assert(AlarmList_parse(big, sizeof(big), many, 60) == 48);
    assert(many[47].threshold_milli == 47);
    assert(AlarmList_parse(big, sizeof(big), many, 5) == 5);
  }

  // encode round-trips
  {
    AlarmRec in[4] = { { 0, 1, ALARM_OP_LT, 1, -5, 0, 0, 0 }, { 1, 2, ALARM_OP_EQ, 0x1f, 0, 10, 0x0B, 5 },
                       { 2, 0, ALARM_OP_GT, 8, 70000, 240, 2, 240 }, { 0, 3, ALARM_OP_GE, 0, 7, 0, 1, 30 } };
    uint8_t enc[40];
    assert(AlarmList_encode(in, 4, enc) == 40);
    assert(enc[7] == 0 && enc[17] == 10 && enc[27] == 240 && enc[37] == 0);
    assert(enc[8] == 0 && enc[18] == 0x0B && enc[19] == 5 && enc[28] == 2 && enc[29] == 240 && enc[38] == 1 && enc[39] == 30);
    AlarmRec back[4];
    assert(AlarmList_parse(enc, 40, back, 4) == 4);   // record 3: no Signal 1 signals, only Signal 2: valid
    for (int i = 0; i < 4; i++) {
      assert(back[i].list == in[i].list && back[i].slot == in[i].slot && back[i].op == in[i].op);
      assert(back[i].signals == in[i].signals && back[i].threshold_milli == in[i].threshold_milli);
      assert(back[i].clear_min == in[i].clear_min && back[i].signals2 == in[i].signals2 && back[i].clear2_min == in[i].clear2_min);
    }
    enc[27] = 255;                                   // out of range: clamped to 240
    enc[29] = 255;
    assert(AlarmList_parse(enc, 40, back, 4) == 4 && back[2].clear_min == 240 && back[2].clear2_min == 240);
    // a clear time of a set without a signal is dropped; signals2 keeps only the three signal bits
    rec(b, 0, 0, 0, ALARM_PLACE_BLANK, 1);
    b[7] = 20; b[8] = 0x0F; b[9] = 7;
    assert(AlarmList_parse(b, 10, out, 48) == 1 && out[0].clear_min == 0 && out[0].signals2 == ALARM_SET_MASK && out[0].clear2_min == 7);
    b[8] = 0; b[9] = 7;
    assert(AlarmList_parse(b, 10, out, 48) == 1 && out[0].signals2 == 0 && out[0].clear2_min == 0);
    rec(b, 0, 0, 0, 0, 1);                           // neither set has a signal bit at all: skipped
    assert(AlarmList_parse(b, 10, out, 48) == 0);

    // Show: byte 8 bit 4 = Signal 1, bit 2 = Signal 2; no bit in byte 2
    rec(b, 0, 0, 0, ALARM_SIG_VIBE, 1);
    b[7] = 5; b[8] = 0x10 | 0x04 | 0x01; b[9] = 9;
    assert(AlarmList_parse(b, 10, out, 48) == 1);
    assert(out[0].signals == (ALARM_SIG_VIBE | ALARM_SIG_SHOW) && out[0].signals2 == (ALARM_SIG_SHOW | ALARM_SIG_BORDER));
    assert(out[0].clear_min == 5 && out[0].clear2_min == 9);
    uint8_t e2[10];
    assert(AlarmList_encode(out, 1, e2) == 10 && e2[2] == ((0 << 5) | ALARM_SIG_VIBE) && e2[8] == 0x15 && e2[7] == 5 && e2[9] == 9);
    // only Show of Signal 1 (no other bit): valid, a clear time is kept
    rec(b, 0, 0, 0, 0, 1);
    b[7] = 3; b[8] = 0x10;
    assert(AlarmList_parse(b, 10, out, 48) == 1 && out[0].signals == ALARM_SIG_SHOW && out[0].clear_min == 3 && out[0].signals2 == 0);
    // Show of Signal 2 only
    b[7] = 0; b[8] = 0x04; b[9] = 4;
    assert(AlarmList_parse(b, 10, out, 48) == 1 && out[0].signals == 0 && out[0].signals2 == ALARM_SIG_SHOW && out[0].clear2_min == 4);
    // a placement-only record is read as Signal 1 = Show (never clears)
    rec(b, 0, 0, 0, ALARM_PLACE_HIDDEN, 1);
    assert(AlarmList_parse(b, 10, out, 48) == 1 && out[0].signals == (ALARM_PLACE_HIDDEN | ALARM_SIG_SHOW) && out[0].clear_min == 0 && out[0].signals2 == 0);
  }

  // widen: the 7- and 8-byte records of the earlier builds gain an empty Signal 2
  {
    uint8_t v1[14] = { 1, 3, (1 << 5) | 3, 0x10, 0x27, 0, 0,   2, 4, (2 << 5) | 4, 5, 0, 0, 0 };
    uint8_t v2[16] = { 1, 3, (1 << 5) | 3, 0x10, 0x27, 0, 0, 15,   2, 4, (2 << 5) | 4, 5, 0, 0, 0, 240 };
    uint8_t w[ALARM_MAX_RECORDS * ALARM_RECORD_BYTES];
    AlarmRec r[4];
    assert(AlarmList_widen(v1, 14, ALARM_RECORD_BYTES_V1, w, sizeof w) == 20);
    assert(AlarmList_parse(w, 20, r, 4) == 2 && r[0].clear_min == 0 && r[0].signals == 3 && r[0].signals2 == 0 && r[0].threshold_milli == 10000);
    assert(r[1].list == 2 && r[1].signals == (4 | ALARM_SIG_SHOW) && r[1].clear2_min == 0);
    assert(AlarmList_widen(v2, 16, ALARM_RECORD_BYTES_V2, w, sizeof w) == 20);
    assert(AlarmList_parse(w, 20, r, 4) == 2 && r[0].clear_min == 15 && r[0].signals2 == 0 && r[1].clear_min == 240);   // slot 4: placement only = Show, keeps its clear time
    assert(r[1].slot == 4 && r[1].op == 2);
    assert(AlarmList_widen(v1, 13, ALARM_RECORD_BYTES_V1, w, sizeof w) == 10);   // truncated trailing record dropped
    assert(AlarmList_widen(v2, 16, ALARM_RECORD_BYTES_V2, w, 15) == 10);         // output cap: whole records only
    assert(AlarmList_widen(v2, 16, 6, w, sizeof w) == 0);
    assert(AlarmList_widen(NULL, 16, 8, w, sizeof w) == 0);
    assert(ALARM_MAX_RECORDS * ALARM_RECORD_BYTES > 256);    // why alarms.c splits the raw records over two persist keys
  }

  // find
  {
    AlarmRec r[2] = { { 1, 0, 0, 1, 5 }, { 2, 0, 0, 1, 6 } };
    assert(AlarmList_find(r, 2, 2, 0, 0) == &r[1]);
    assert(AlarmList_find(r, 2, 0, 0, 0) == NULL);
    assert(AlarmList_find(r, 2, 1, 1, 0) == NULL);
    assert(AlarmList_find(r, 0, 1, 0, 0) == NULL);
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
      { 1, 2, 0, 1, 3 },   // a group's member 0: now kept
      { 1, 4, 0, 1, 4 },   // 38: ok (slot 4, after the group and seconds)
      { 1, 5, 0, 1, 5 },   // past the list
      { 2, 0, 0, 1, 6 },   // plugin: ok
      { 2, 1, 0, 1, 7 },   // past the list
      { 0, 0, 0, 1, 8 },   // centre list empty
      { 1, 0, 1, 2, 9 },   // duplicate of the first: dropped
    };
    int n = AlarmList_sanitize(r, 9, lists, counts, alarmable);
    assert(n == 5);
    assert(r[0].threshold_milli == 1 && r[1].threshold_milli == 2 && r[2].threshold_milli == 3 && r[3].threshold_milli == 4 && r[4].threshold_milli == 6);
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
  // member nibble: byte 1 = slot | member << 4; old records read as member 0; round trip; member bounds
  {
    uint8_t b[10] = { 1, 0x53, 0x20 | 1, 5, 0, 0, 0, 0, 0, 0 };   // slot 3, member 5
    AlarmRec out[2];
    assert(AlarmList_parse(b, 10, out, 2) == 1 && out[0].slot == 3 && out[0].member == 5);
    uint8_t back[10];
    assert(AlarmList_encode(out, 1, back) == 10 && back[1] == 0x53);
    b[1] = 7;
    assert(AlarmList_parse(b, 10, out, 2) == 1 && out[0].slot == 7 && out[0].member == 0);
    AlarmList_encode(out, 1, back); assert(back[1] == 7);
    // group [2 (battery), 10, 38]: members 0..2 alarmable, 3 is past it; a plain row only has member 0
    uint8_t left[] = { WIDGET_ROTATING_MARKER, 3, 1, 2, 0, 10, 0, 38, 0, 2, 0 };
    WidgetSlot l[4], c[1], rr[1];
    int nl = WidgetList_parse(left, sizeof(left), l, 4);
    assert(nl == 2 && l[0].count == 3);
    const WidgetSlot *lists[3] = { c, l, rr };
    int counts[3] = { 0, nl, 0 };
    AlarmRec r[6] = { 0 };
    for (int i = 0; i < 6; i++) { r[i].list = 1; r[i].signals = 1; r[i].threshold_milli = i; }
    r[0].slot = 0; r[0].member = 0;
    r[1].slot = 0; r[1].member = 2;
    r[2].slot = 0; r[2].member = 3;   // past the group
    r[3].slot = 1; r[3].member = 1;   // a plain row has no member 1
    r[4].slot = 1; r[4].member = 0;
    r[5].slot = 0; r[5].member = 2;   // duplicate of r[1]
    int n = AlarmList_sanitize(r, 6, lists, counts, alarmable);
    assert(n == 3 && r[0].member == 0 && r[1].member == 2 && r[2].slot == 1);
    assert(AlarmList_find(r, n, 1, 0, 2) == &r[1] && AlarmList_find(r, n, 1, 0, 1) == NULL && AlarmList_find(r, n, 1, 0, 0) == &r[0]);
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
