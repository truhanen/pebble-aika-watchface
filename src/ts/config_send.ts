// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* Sending a config dict (config_dict.ts) to the watch in messages that each fit its 1400-byte inbox
   (src/c/messaging.c). The settings, the three widget lists and WidgetAlarms (at most 480 bytes) go in
   message 1; WidgetHeaders (up to 960 bytes) follows in message 2, sent only after message 1 was delivered.
   Per-row tables added later get their own follow-up message the same way.

   The watch keeps its headers when lists arrive without the key (messaging.c), so there is no frame without
   headers between the two messages; the phone ALWAYS follows lists with a WidgetHeaders message: the records,
   or NO_HEADERS (one 0 byte, shorter than a record) when no row has a header ("absent" in the dict).
   Tests: tests/config_send.test.js. */

export const NO_HEADERS = [0];
export const WATCH_INBOX_BYTES = 1400;
const LIST_KEYS = ['SettingCenterWidgetList', 'SettingWidgetList', 'SettingRightWidgetList', 'WidgetAlarms'];

// The messages for `dict`, in send order. A dict without any list key (a settings-only live change) stays one
// message; a lone WidgetHeaders stays as it is.
export function splitConfigDict(dict: Record<string, any>): Record<string, any>[] {
  const first: Record<string, any> = {};
  Object.keys(dict).forEach((k) => { if (k !== 'WidgetHeaders') { first[k] = dict[k]; } });
  const hasLists = LIST_KEYS.some((k) => dict[k] !== undefined);
  const headers = dict.WidgetHeaders !== undefined ? dict.WidgetHeaders : (hasLists ? NO_HEADERS : undefined);
  const out: Record<string, any>[] = [];
  if (Object.keys(first).length > 0) { out.push(first); }
  if (headers !== undefined) { out.push({ WidgetHeaders: headers }); }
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
