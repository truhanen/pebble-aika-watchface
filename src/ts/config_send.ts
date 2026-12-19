// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* Sending a config dict (config_dict.ts) to the watch in messages that each fit its 1400-byte inbox
   (src/c/messaging.c). The settings, the three widget lists and WidgetAlarms (at most 480 bytes) go in
   message 1; each per-row table after them (FOLLOW_UPS: WidgetHeaders, up to 960 bytes, then WidgetGfx, up to 208)
   follows in a message of its own, in that order, each sent only after the one before was delivered. A further
   per-row table is one more FOLLOW_UPS entry (and its key in messaging.c).

   The watch keeps a table when lists arrive without its key (messaging.c), so there is no frame without it between
   the messages; the phone ALWAYS follows lists with every table's message: the records, or the table's "none" payload
   (one 0 byte, shorter than a record: NO_HEADERS, NO_GFX) when no row has one ("absent" in the dict).
   Tests: tests/config_send.test.js. */

export const NO_HEADERS = [0];
export const NO_GFX = [0];
// The per-row tables sent after message 1, in send order: [dict key, its "none" payload].
const FOLLOW_UPS: [string, number[]][] = [['WidgetHeaders', NO_HEADERS], ['WidgetGfx', NO_GFX]];
export const WATCH_INBOX_BYTES = 1400;
const LIST_KEYS = ['SettingCenterWidgetList', 'SettingWidgetList', 'SettingRightWidgetList', 'WidgetAlarms'];

// The messages for `dict`, in send order. A dict without any list key (a settings-only live change) stays one
// message; a lone table key (WidgetHeaders, WidgetGfx) stays as it is.
export function splitConfigDict(dict: Record<string, any>): Record<string, any>[] {
  const first: Record<string, any> = {};
  Object.keys(dict).forEach((k) => { if (!FOLLOW_UPS.some((f) => f[0] === k)) { first[k] = dict[k]; } });
  const hasLists = LIST_KEYS.some((k) => dict[k] !== undefined);
  const out: Record<string, any>[] = [];
  if (Object.keys(first).length > 0) { out.push(first); }
  FOLLOW_UPS.forEach((f) => {
    const v = dict[f[0]] !== undefined ? dict[f[0]] : (hasLists ? f[1] : undefined);
    if (v !== undefined) { const m: Record<string, any> = {}; m[f[0]] = v; out.push(m); }
  });
  return out;
}

function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) { n += 1; }
    else if (c < 0x800) { n += 2; }
    else if (c >= 0xd800 && c < 0xdc00) { n += 4; i++; }   // a surrogate pair
    else { n += 3; }
  }
  return n;
}

// The size of an AppMessage dictionary: 1 byte count + per tuple 7 bytes (key 4, type 1, length 2) + the data
// (ints 4 bytes, strings with their NUL, byte arrays their length).
export function dictBytes(msg: Record<string, any>): number {
  let n = 1;
  Object.keys(msg).forEach((k) => {
    const v = msg[k];
    n += 7 + (Array.isArray(v) ? v.length : typeof v === 'string' ? utf8Length(v) + 1 : 4);
  });
  return n;
}

export const SEND_RETRIES = 2;       // a failed message is tried again this many times (busy / NACK are mostly transient)
export const SEND_RETRY_MS = 500;

// Send `dict` as split above, one message at a time; `ok` after the last was delivered, `fail` (once) when a message
// still failed after its retries (the rest are not sent). `later` is the timer (setTimeout; injected for the tests).
export function sendConfigDict(dict: Record<string, any>,
                               send: (msg: Record<string, any>, ok: () => void, fail: () => void) => void,
                               ok: () => void, fail: () => void,
                               later: (fn: () => void, ms: number) => void = (fn, ms) => { setTimeout(fn, ms); }): void {
  const msgs = splitConfigDict(dict);
  const attempt = (i: number, tries: number) => {
    if (i >= msgs.length) { ok(); return; }
    send(msgs[i], () => attempt(i + 1, 0), () => {
      if (tries < SEND_RETRIES) { later(() => attempt(i, tries + 1), SEND_RETRY_MS); } else { fail(); }
    });
  };
  attempt(0, 0);
}
