// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// gcc -std=c11 -Wall -I src/c -o /tmp/t tests/test_alarm_carry.c src/c/alarm_carry.c src/c/alarm_clear.c
#include "alarm_carry.h"
#include "alarm_clear.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static AlarmRec mk(uint8_t list, uint8_t slot, uint8_t member, int32_t th, uint8_t clear) {
  AlarmRec r;
  memset(&r, 0, sizeof r);
  r.list = list; r.slot = slot; r.member = member; r.op = ALARM_OP_LE; r.signals = ALARM_SIG_VIBE; r.threshold_milli = th; r.clear_min = clear;
  return r;
}

int main(void) {
  int out[ALARM_MAX_RECORDS];

  // the exact match: same place and parameters; a changed threshold or clear time is another alarm
  {
    AlarmRec old[2] = { mk(1, 0, 0, 10000, 5), mk(1, 1, 0, 20000, 0) };
    uint8_t oid[2] = { 2, 10 };
    AlarmRec fresh[3] = { mk(1, 0, 0, 10000, 5), mk(1, 1, 0, 25000, 0), mk(1, 2, 0, 20000, 0) };
    uint8_t fid[3] = { 2, 10, 38 };
    AlarmCarry_map(old, oid, 2, fresh, fid, 3, out);
    assert(out[0] == 0);
    assert(out[1] == -1 && "the threshold changed");
    assert(out[2] == -1 && "another widget in the slot: no unique match of its id");
  }

  // a row moved to another column: no exact match, the unique match on widget id + parameters carries the state
  {
    AlarmRec old[2] = { mk(1, 0, 0, 10000, 5), mk(1, 1, 0, 20000, 0) };
    uint8_t oid[2] = { 2, 10 };
    AlarmRec fresh[2] = { mk(0, 1, 0, 20000, 0), mk(1, 0, 0, 10000, 5) };   // the second one moved to the centre; the first stays
    uint8_t fid[2] = { 10, 2 };
    AlarmCarry_map(old, oid, 2, fresh, fid, 2, out);
    assert(out[0] == 1 && out[1] == 0);
  }

  // the rows below a removed / moved one shift up by one slot: every one of them carries its state
  {
    AlarmRec old[3] = { mk(1, 1, 0, 10000, 5), mk(1, 2, 0, 20000, 5), mk(1, 3, 0, 30000, 5) };
    uint8_t oid[3] = { 2, 10, 12 };
    AlarmRec fresh[3] = { mk(1, 0, 0, 20000, 5), mk(1, 1, 0, 30000, 5), mk(2, 0, 0, 10000, 5) };   // slot 1 left for the right list
    uint8_t fid[3] = { 10, 12, 2 };
    AlarmCarry_map(old, oid, 3, fresh, fid, 3, out);
    assert(out[0] == 1 && out[1] == 2 && out[2] == 0);
  }

  // a member of a group that became a plain row (or the reverse) is the same widget at another member index
  {
    AlarmRec old[1] = { mk(1, 2, 1, 10000, 5) };
    uint8_t oid[1] = { 2 };
    AlarmRec fresh[1] = { mk(1, 2, 0, 10000, 5) };
    uint8_t fid[1] = { 2 };
    AlarmCarry_map(old, oid, 1, fresh, fid, 1, out);
    assert(out[0] == 0);
  }

  // several candidates: nothing is carried (two identical alarms of one widget id that both moved)
  {
    AlarmRec old[2] = { mk(1, 0, 0, 10000, 5), mk(1, 1, 0, 10000, 5) };
    uint8_t oid[2] = { 2, 2 };
    AlarmRec fresh[2] = { mk(2, 0, 0, 10000, 5), mk(2, 1, 0, 10000, 5) };
    uint8_t fid[2] = { 2, 2 };
    AlarmCarry_map(old, oid, 2, fresh, fid, 2, out);
    assert(out[0] == -1 && out[1] == -1);
    // one old, two fresh twins: also none
    AlarmCarry_map(old, oid, 1, fresh, fid, 2, out);
    assert(out[0] == -1 && out[1] == -1);
    // two old, one fresh: none
    AlarmCarry_map(old, oid, 2, fresh, fid, 1, out);
    assert(out[0] == -1);
  }

  // one twin stays where it was (exact), the other moved: the moved one takes the other old record
  {
    AlarmRec old[2] = { mk(1, 0, 0, 10000, 5), mk(1, 1, 0, 10000, 5) };
    uint8_t oid[2] = { 2, 2 };
    AlarmRec fresh[2] = { mk(1, 0, 0, 10000, 5), mk(2, 0, 0, 10000, 5) };
    uint8_t fid[2] = { 2, 2 };
    AlarmCarry_map(old, oid, 2, fresh, fid, 2, out);
    assert(out[0] == 0 && out[1] == 1);
  }

  // another widget id, or another signal set / clear time: no carry
  {
    AlarmRec old[1] = { mk(1, 0, 0, 10000, 5) };
    uint8_t oid[1] = { 2 };
    AlarmRec fresh[3] = { mk(2, 0, 0, 10000, 5), mk(2, 1, 0, 10000, 6), mk(2, 2, 0, 10000, 5) };
    uint8_t fid[3] = { 10, 2, 2 };
    fresh[2].signals2 = ALARM_SIG_BORDER;
    AlarmCarry_map(old, oid, 1, fresh, fid, 3, out);
    assert(out[0] == -1 && out[1] == -1 && out[2] == -1);
  }

  // nothing before: nothing carried
  {
    AlarmRec fresh[1] = { mk(1, 0, 0, 10000, 5) };
    uint8_t fid[1] = { 2 };
    AlarmCarry_map(NULL, NULL, 0, fresh, fid, 1, out);
    assert(out[0] == -1);
  }

  // persisted clear states: {list, slot | member << 4, check, flags, since u32}
  {
    enum { STRIDE = 8 };
    AlarmRec fresh[3] = { mk(1, 0, 0, 10000, 5), mk(2, 0, 0, 20000, 7), mk(2, 1, 0, 30000, 0) };
    fresh[1].signals2 = ALARM_SIG_BORDER; fresh[1].clear2_min = 9;
    int pout[3][2];
    uint8_t pers[3 * STRIDE];
    memset(pers, 0, sizeof pers);
    // entry 0: fresh[0] at its own place; entry 1: the Signal 1 state of an alarm of fresh[1] that was at list 1 slot 3; entry 2: Signal 2 of fresh[1] exactly
    pers[0] = 1; pers[1] = 0; pers[2] = AlarmClear_check(ALARM_OP_LE, 10000, 5); pers[3] = 1;
    pers[STRIDE + 0] = 1; pers[STRIDE + 1] = 3; pers[STRIDE + 2] = AlarmClear_check(ALARM_OP_LE, 20000, 7); pers[STRIDE + 3] = 1;
    pers[2 * STRIDE + 0] = 2; pers[2 * STRIDE + 1] = 0; pers[2 * STRIDE + 2] = AlarmClear_check(ALARM_OP_LE, 20000, 9); pers[2 * STRIDE + 3] = 3;
    AlarmCarry_persisted(pers, 3, STRIDE, fresh, 3, pout);
    assert(pout[0][0] == 0 && pout[0][1] == -1);
    assert(pout[1][0] == 1 && "Signal 1 moved from list 1 slot 3: the unique check matches");
    assert(pout[1][1] == 2 && "Signal 2 at its own place");
    assert(pout[2][0] == -1 && pout[2][1] == -1 && "no clear time, no state");
    // two fresh alarms of one check, one entry: ambiguous
    AlarmRec twin[2] = { mk(0, 0, 0, 10000, 5), mk(0, 1, 0, 10000, 5) };
    int tout[2][2];
    AlarmCarry_persisted(pers, 1, STRIDE, twin, 2, tout);
    assert(tout[0][0] == -1 && tout[1][0] == -1);
    // two entries of one check, one fresh alarm: ambiguous
    uint8_t dup[2 * STRIDE];
    memset(dup, 0, sizeof dup);
    dup[2] = AlarmClear_check(ALARM_OP_LE, 10000, 5); dup[3] = 1; dup[0] = 2; dup[1] = 4;
    dup[STRIDE + 2] = dup[2]; dup[STRIDE + 3] = 1; dup[STRIDE] = 2; dup[STRIDE + 1] = 5;
    AlarmRec one[1] = { mk(1, 0, 0, 10000, 5) };
    int oout[1][2];
    AlarmCarry_persisted(dup, 2, STRIDE, one, 1, oout);
    assert(oout[0][0] == -1);
  }

  printf("alarm_carry: ok\n");
  return 0;
}
