// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* The text of a widget header (the optional line above a value, docs/widget_contract.md): the chosen parts in
   the order Category, Name, Which, Reading, joined by a space and cut to 16 UTF-8 bytes without splitting a
   character. Pure (tests/widget_headers.test.js).
     native widget  "BATTERY percentage" -> cat "Battery", name "Percentage" (the label's first word, then the rest)
     plugin row     cat = the plugin category capitalised ("Weather"), name = the item humanised ("Location"), which =
                    the instance name (the part of the sel.label snapshot after " · "), reading = the property
                    humanised ("Temperature"; with a second reading "Low/High"). */

import { STATIC_WIDGETS } from './widget_options';
import { capital, humanize } from './config_widget_dialog';

// BEGIN header_text
export const HEADER_MAX_BYTES = 16;

function cpBytes(cp: number): number {
  return cp < 0x80 ? 1 : (cp < 0x800 ? 2 : (cp < 0x10000 ? 3 : 4));
}

// The code points of a JS string (surrogate pairs joined).
function codePoints(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xD800 && c < 0xDC00 && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xDC00 && d < 0xE000) { out.push(0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00)); i++; continue; }
    }
    out.push(c);
  }
  return out;
}

// UTF-8 bytes of the code points (whole characters only), at most `max` bytes.
function encodeCut(cps: number[], max: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i];
    if (out.length + cpBytes(cp) > max) { break; }
    if (cp < 0x80) { out.push(cp); }
    else if (cp < 0x800) { out.push(0xC0 | (cp >> 6), 0x80 | (cp & 0x3F)); }
    else if (cp < 0x10000) { out.push(0xE0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F)); }
    else { out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F)); }
  }
  return out;
}

// The UTF-8 bytes of `text` cut to at most HEADER_MAX_BYTES without splitting a character; a trailing space
// left by the cut is dropped.
export function headerBytes(text: string): number[] {
  const out = encodeCut(codePoints(String(text)), HEADER_MAX_BYTES);
  while (out.length > 0 && out[out.length - 1] === 0x20) { out.pop(); }
  return out;
}

// The text joined from the parts (already in order; empty ones skipped), cut as headerBytes does.
export function composeHeader(texts: string[]): string {
  const cps = codePoints(texts.filter((t) => t !== '').join(' '));
  let bytes = 0, n = 0;
  while (n < cps.length && bytes + cpBytes(cps[n]) <= HEADER_MAX_BYTES) { bytes += cpBytes(cps[n]); n++; }
  let s = '';
  for (let i = 0; i < n; i++) {
    const cp = cps[i];
    s += cp < 0x10000 ? String.fromCharCode(cp) : String.fromCharCode(0xD800 + ((cp - 0x10000) >> 10), 0xDC00 + ((cp - 0x10000) & 0x3FF));
  }
  return s.replace(/ +$/, '');
}

// The label of a native widget id ("BATTERY percentage"), or ''.
function nativeLabel(id: number): string {
  for (let i = 0; i < STATIC_WIDGETS.length; i++) { if (STATIC_WIDGETS[i].id === id) { return STATIC_WIDGETS[i].label; } }
  return '';
}

// The header text of a native widget row, '' when the id has no label or the parts yield nothing (Which / Reading
// do not exist for natives).
export function nativeHeaderText(id: number, parts: string[]): string {
  const label = nativeLabel(id);
  const sp = label.indexOf(' ');
  const word = sp === -1 ? label : label.substring(0, sp);
  const rest = sp === -1 ? '' : label.substring(sp + 1);
  const texts: string[] = [];
  if (parts.indexOf('cat') !== -1 && sp !== -1) { texts.push(capital(word.toLowerCase())); }
  if (parts.indexOf('name') !== -1) { texts.push(capital(sp === -1 ? word.toLowerCase() : rest)); }
  return composeHeader(texts);
}

// The pieces of a plugin row's header around the live instance name: `pre` = the texts before Which (Category,
// Name), `post` = after it (Reading), `which` = the instance name from the sel.label snapshot ('' when none), or
// null when the parts do not include Which. composeHeader(pre + which + post) is the header text.
export function pluginHeaderPieces(sel: any, parts: string[]): { pre: string[]; which: string | null; post: string[] } {
  const pre: string[] = [], post: string[] = [];
  if (parts.indexOf('cat') !== -1) { pre.push(capital(String(sel.category))); }
  if (parts.indexOf('name') !== -1) { pre.push(capital(humanize(sel.item))); }
  let which: string | null = null;
  if (parts.indexOf('which') !== -1) {
    which = '';
    if (typeof sel.label === 'string') {
      const at = sel.label.indexOf(' \u00b7 ');
      if (at !== -1) { which = sel.label.substring(at + 3); }
    }
  }
  if (parts.indexOf('reading') !== -1) {
    post.push(capital(humanize(sel.property)) + (sel.property2 && sel.shape === 'n' ? '/' + capital(humanize(sel.property2)) : ''));
  }
  return { pre: pre, which: which, post: post };
}

// The header text of a plugin row's selection (the sel the allocation reads, with its label snapshot).
export function pluginHeaderText(sel: any, parts: string[]): string {
  const p = pluginHeaderPieces(sel, parts);
  return composeHeader(p.pre.concat(p.which === null ? [] : [p.which], p.post));
}
// END header_text
