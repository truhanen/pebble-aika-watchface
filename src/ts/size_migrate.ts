// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* The one-time migration of the sizes that used to follow a row's font to sizes of their own (docs/widget_contract.md, "Graphics").
   Pure: works on the clay-settings object, no Pebble globals; tests/size_migrate.test.js. The caller (index.ts migrateStoredConfig) guards
   each part with its flag (`bar_sizes_migrated`, `icon_heights_migrated`); each is idempotent anyway.

   Bars: a bar's Length used to be the row's font (the digit ink height when vertical, 2 digits wide when horizontal, at most the column's room)
   and its Thickness an option of the same list (`tf`, with `t` its px; absent = Auto, the battery icon's width at the font's digit height). The
   bar becomes { len, t } in px with exactly the size it had, the font and `tf` dropped (a bar has no font any more). */

import { FONT_DIGIT_H, FONT_DIGIT_W, FONT_DEFAULT, FONT_SIZE_DEFAULT, normFont, isGroupSlot, sizeChoices,
  GFX_BAR_LEN_MIN, GFX_BAR_THICK_MIN, GFX_BAR_THICK_MAX, GFX_BAR_ROOM_CENTRE, GFX_BAR_ROOM_EDGE } from './config_widget_dialog';

const LIST_KEYS = ['WidgetListCenter', 'WidgetList', 'WidgetListRight'];

// Every row of a list: the plain rows, the members of the groups and the readings a fused Side by side member joins.
function eachRow(list: any[], fn: (e: any) => void): void {
  list.forEach((e) => {
    if (!e || typeof e !== 'object') { return; }
    if (isGroupSlot(e) && Array.isArray(e.members)) { eachRow(e.members, fn); } else { fn(e); }
  });
}

// The width in px of the battery icon at the digit height of font `f` (the old Thickness options: gfxThickPx).
function oldThickPx(f: number): number {
  const dh = (f >= 0 && f < FONT_DIGIT_H.length) ? FONT_DIGIT_H[f] : 0;
  const ih = Math.max(12, Math.min(46, dh));
  return Math.max(4, Math.min(144, Math.max(1, Math.floor((14 * ih + 11) / 23))));
}

// The length and thickness in px a bar of the old kind was drawn with (the watch's gfx_bar_length / gfx_bar_thickness of that version).
export function legacyBarSize(g: any, font: number, column: number): { len: number; t: number } {
  const f = font === FONT_DEFAULT ? FONT_SIZE_DEFAULT : font;
  const dh = (f >= 0 && f < FONT_DIGIT_H.length) ? FONT_DIGIT_H[f] : 0, dw = (f >= 0 && f < FONT_DIGIT_W.length) ? FONT_DIGIT_W[f] : 0;
  const horiz = g.horiz === true;
  const room = column === 0 ? GFX_BAR_ROOM_CENTRE : GFX_BAR_ROOM_EDGE;
  const len = horiz ? Math.min(2 * dw, room) : dh;
  // the thickness: the option `tf` (its px), else an older stored px (the nearest option, or Auto when it is the font's own), else Auto
  let t = oldThickPx(f);
  const tf = typeof g.tf === 'number' && isFinite(g.tf) ? Math.round(g.tf) : -1;
  if (tf >= 0 && tf < FONT_DIGIT_H.length) { t = oldThickPx(tf); }
  else {
    const raw = typeof g.t === 'number' ? g.t : (horiz ? 0 : (typeof g.w === 'number' ? g.w : 0));
    if (isFinite(raw) && raw > 0) {
      const px = Math.max(4, Math.min(144, Math.round(raw)));
      if (px !== oldThickPx(f)) {
        const ch = sizeChoices();
        let best = ch[0];
        for (let k = 1; k < ch.length; k++) { if (Math.abs(oldThickPx(ch[k]) - px) < Math.abs(oldThickPx(best) - px)) { best = ch[k]; } }
        t = oldThickPx(best);
      }
    }
  }
  const hi = Math.max(4, Math.min(len, 144));
  return { len: len, t: Math.max(4, Math.min(hi, t)) };
}

// Convert every bar of `settings` (the clay-settings object) to its own length and thickness. Returns true when anything changed.
export function migrateBarSizes(settings: any): boolean {
  let changed = false;
  LIST_KEYS.forEach((k, column) => {
    if (!settings || !Array.isArray(settings[k])) { return; }
    eachRow(settings[k], (e) => {
      const g = e.gfx;
      if (!g || typeof g !== 'object' || g.kind !== 'bar') { return; }
      if (typeof g.len === 'number' && g.len > 0 && g.tf === undefined) { return; }   // already in px
      const sz = legacyBarSize(g, normFont(e.font), column);
      g.len = Math.max(GFX_BAR_LEN_MIN, sz.len);
      g.t = Math.max(GFX_BAR_THICK_MIN, Math.min(GFX_BAR_THICK_MAX, sz.t));
      delete g.tf; delete g.w;
      e.font = FONT_DEFAULT;
      changed = true;
    });
  });
  return changed;
}
