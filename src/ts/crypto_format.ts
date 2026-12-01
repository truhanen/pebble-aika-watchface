// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Per-coin display formatting. `p` controls the rendered value: p >= 0 -> that
   many decimal places; p < 0 -> round to the nearest 10^(-p) and divide it out.
   `t` then cuts the first `t` DIGIT characters off the left (a separator/sign
   passed while still owing digits is dropped but doesn't count toward t), and any
   resulting leading separator is stripped (e.g. 1.160 -> t=1 "160", t=2 "60").
   Leading zeros are kept; if trimming consumes every digit the result is "--".
   Pure, no Pebble/browser globals, unit-tested in crypto_format.test.js. */

/* Cuts the first `t` DIGIT characters off the left of a rendered number (a separator or sign
   passed while still owing digits is dropped but does not count toward t) and strips an orphaned
   leading separator: "1.160", 1 -> "160"; 2 -> "60". Leading zeros are kept; nothing left -> "--".
   t <= 0 returns `s` unchanged. Shared with the per-widget "Drop digits" format
   (plugins_parse.ts formatValue). */
export function trimDigits(s: string, t: number): string {
  if (!t || t <= 0) {
    return s;
  }
  let i = 0;
  let dropped = 0;
  while (i < s.length && dropped < t) {
    const c = s.charAt(i);
    if (c >= '0' && c <= '9') { dropped++; }
    i++;
  }
  while (i < s.length && !(s.charAt(i) >= '0' && s.charAt(i) <= '9')) {
    i++;
  }
  const rest = s.substring(i);
  return rest === '' ? '--' : rest;
}

export function formatPrice(price: number, p: number, t: number): string {
  if (typeof price !== 'number' || !isFinite(price)) {
    return '--';
  }
  let s: string;
  if (p >= 0) {
    s = price.toFixed(p);
  } else {
    const scale = Math.pow(10, -p);
    s = String(Math.round(price / scale));
  }
  return trimDigits(s, t);
}

/* The value as a NUMBER for the plugin's numericValue: formatPrice's rendering (so the
   precision `p` and the digit trim `t` of the row apply) read back as a number, or null when
   there is nothing to show. Leading zeros / trailing decimal zeros of the rendering are lost
   (the watch formats numbers itself). */
export function priceValue(price: number, p: number, t: number): number | null {
  const s = formatPrice(price, p, t);
  if (s === '--') { return null; }
  const n = Number(s);
  return isFinite(n) ? n : null;
}
