// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* Pure TypeScript port of the watch's widget layout maths: src/c/widget_layout_calc.c (placement of values, icons,
   units, headers and edge columns), the column handling of src/c/widget_layer.c (place_column / place /
   apply_alarms) and AlarmPlace_resolve (src/c/alarm_place.c). Integer maths throughout (C truncating division,
   floor centring), so the result matches the watch pixel for pixel; only the widths (valueW, iconW, headW) come
   from the caller (the config page measures them in the browser).
   tests/face_layout_parity.test.js compiles tests/parity_widget_layout.c and compares this port with the C code
   on many fixtures; tests/face_layout_metrics.test.js checks FL_METRICS against src/c/widget_font_metrics.h.
   The code between BEGIN / END face_layout is inlined into the widgetFace Clay component by
   scripts/inline_widget_dialog.py (tests/face_inline_sync.test.js): plain functions, no spread / destructuring /
   classes; the functions only call each other and the constants below. */

// BEGIN face_layout
export const FL_SCREEN_W = 200;      // Pebble Time 2 (emery)
export const FL_SCREEN_H = 228;
export const FL_STRIP_W = 5;         // CF_STRIP_W (clock_face_calc.h)
export const FL_ICON_GAP = 3;        // WL_ICON_GAP
export const FL_EDGE_INSET = 2;
export const FL_FRACTION_GAP = 1;
export const FL_HEAD_GAP = 2;
export const FL_ICON_H = 23;        // WL_ICON_H: the designed height of the native icons
export const FL_NATIVE_ICON_MIN_H = 12;   // WL_NATIVE_ICON_MIN_H
export const FL_NATIVE_ICON_MAX_H = 46;   // WL_NATIVE_ICON_MAX_H
export const FL_TICK_DEPTH = 5;
export const FL_TICK_SHADOW = 2;
export const FL_UNIT_FONT = 0;       // GOTHIC_14, the font of every inline unit
export const FL_LEFT = 0;            // WlPosition
export const FL_RIGHT = 1;
export const FL_CENTER = 2;
// Alarm placements (alarm_calc.h ALARM_PLACE_*) and AlarmPlace kinds (alarm_place.h ApKind).
export const FL_PLACE_ALWAYS = 0x00;
export const FL_PLACE_BLANK = 0x04;
export const FL_PLACE_HIDDEN = 0x10;
export const FL_PLACE_REPLACE = 0x14;
export const FL_AP_NONE = 0;
export const FL_AP_BLANK = 1;
export const FL_AP_OWN = 2;

// Copy of WIDGET_FONT_METRICS in src/c/widget_font_metrics.h (without the glyph coverage strings; digitW = digit_w, the widest digit advance; asc = rows letters rise above the digits; accTop = top ink row of the accented letters); synced by
// tests/face_layout_metrics.test.js. Index = widget font number.
export const FL_METRICS = [
  { digitTop: 5, digitH: 9, capTop: 5, capH: 9, base: 14, xTop: 7, descBottom: 16, digitW: 6, asc: 0, fallback: 1, accTop: 2 },   // 0 Gothic 3x-small (GOTHIC_14)
  { digitTop: 5, digitH: 9, capTop: 5, capH: 9, base: 14, xTop: 7, descBottom: 16, digitW: 6, asc: 0, fallback: 0, accTop: 2 },   // 1 Gothic 2x-small (GOTHIC_14_BOLD)
  { digitTop: 7, digitH: 11, capTop: 7, capH: 11, base: 18, xTop: 10, descBottom: 21, digitW: 8, asc: 0, fallback: 0, accTop: 3 },   // 2 Gothic x-small (GOTHIC_18_BOLD)
  { digitTop: 10, digitH: 14, capTop: 10, capH: 14, base: 24, xTop: 13, descBottom: 28, digitW: 10, asc: 0, fallback: 4, accTop: 6 },   // 3 Gothic small (GOTHIC_24_BOLD)
  { digitTop: 6, digitH: 15, capTop: 6, capH: 15, base: 21, xTop: 10, descBottom: 26, digitW: 10, asc: 1, fallback: 3, accTop: 2 },   // 4 Roboto small (ROBOTO_CONDENSED_21)
  { digitTop: 10, digitH: 18, capTop: 10, capH: 18, base: 28, xTop: 14, descBottom: 32, digitW: 11, asc: 0, fallback: 8, accTop: 5 },   // 5 Gothic medium (GOTHIC_28_BOLD)
  { digitTop: 6, digitH: 14, capTop: 6, capH: 14, base: 20, xTop: 6, descBottom: 23, digitW: 13, asc: 0, fallback: 3, accTop: 8 },   // 6 Leco medium (LECO_20_BOLD_NUMBERS)
  { digitTop: 9, digitH: 21, capTop: 9, capH: 21, base: 30, xTop: 14, descBottom: 35, digitW: 22, asc: 1, fallback: 8, accTop: 2 },   // 7 Bitham large (BITHAM_30_BLACK)
  { digitTop: 8, digitH: 20, capTop: 8, capH: 20, base: 28, xTop: 13, descBottom: 35, digitW: 16, asc: 2, fallback: 7, accTop: 2 },   // 8 Droid serif large (DROID_SERIF_28_BOLD)
  { digitTop: 8, digitH: 18, capTop: 8, capH: 18, base: 26, xTop: 8, descBottom: 30, digitW: 16, asc: 0, fallback: 5, accTop: 14 },   // 9 Leco large (LECO_26_BOLD_NUMBERS_AM_PM)
  { digitTop: 10, digitH: 22, capTop: 9, capH: 23, base: 32, xTop: 9, descBottom: 37, digitW: 20, asc: 1, fallback: 7, accTop: 20 },   // 10 Leco x-large (LECO_32_BOLD_NUMBERS)
  { digitTop: 12, digitH: 30, capTop: 13, capH: 29, base: 42, xTop: 19, descBottom: 49, digitW: 29, asc: 2, fallback: 7, accTop: 3 },   // 11 Bitham 2x-large (BITHAM_42_BOLD)
  { digitTop: 11, digitH: 25, capTop: 11, capH: 25, base: 36, xTop: 11, descBottom: 41, digitW: 23, asc: 0, fallback: 7, accTop: 24 },   // 12 Leco 2x-large 36 (LECO_36_BOLD_NUMBERS)
  { digitTop: 11, digitH: 27, capTop: 11, capH: 27, base: 38, xTop: 11, descBottom: 43, digitW: 24, asc: 0, fallback: 11, accTop: 26 },   // 13 Leco 2x-large 38 (LECO_38_BOLD_NUMBERS)
  { digitTop: 13, digitH: 29, capTop: 13, capH: 29, base: 42, xTop: 13, descBottom: 48, digitW: 26, asc: 0, fallback: 11, accTop: 30 },   // 14 Leco 3x-large (LECO_42_NUMBERS)
  { digitTop: 18, digitH: 42, capTop: 18, capH: 42, base: 60, xTop: 18, descBottom: 68, digitW: 37, asc: 0, fallback: 11, accTop: 48 },   // 15 Leco 4x-large (LECO_60_NUMBERS_AM_PM)
  { digitTop: 18, digitH: 42, capTop: 18, capH: 42, base: 60, xTop: 18, descBottom: 75, digitW: 38, asc: 0, fallback: 11, accTop: 48 },   // 16 Leco 5x-large (LECO_60_BOLD_NUMBERS_AM_PM)
];

// Item dims as the layout needs them (WlItemDims); headH / headW are 0 without a header.
export interface FlDims {
  valueFont: number; valueW: number; inkH: number; iconW: number; iconH: number;
  unitInline: boolean; valueDesc: boolean; unitDesc: boolean; headH: number; headW: number; valueAsc?: boolean; valueRise?: number; valueDrop?: number;
  valueText?: boolean;   // WlItemDims.value_text: the value is text in valueFont (a header sits at the font's tallest row above it)
  stack?: boolean;       // WlItemDims.stack: a Stacked member, its extent from the font metrics alone
  unitTop?: boolean;   // the icon / unit box is on the value box's bottom, its baseline the box's (a line graph's unit)
  unitLift?: number;   // unitTop: rows the unit's baseline stands above that bottom (the time ticks under a graph's plot)
}
export interface FlItemIn { dims: FlDims; slotH?: number; }
export interface FlPlacedItem {
  slotTop: number; slotH: number;
  valueX: number; valueY: number; valueW: number; valueH: number;
  iconX: number; iconY: number; iconW: number; iconH: number;
  hasHead: boolean; headX: number; headY: number; headW: number; headH: number;
}
export interface FlAlarmIn { place: number; active: boolean; highlight?: boolean; }
export interface FlAlarmOut { kind: number; }
export interface FlActive { dims: FlDims; slotH: number; hidden: boolean; highlight: boolean; src: number; from: number; }

// C integer division (truncates towards zero).
export function flDiv(a: number, b: number): number {
  return a < 0 ? -Math.floor(-a / b) : Math.floor(a / b);
}

export function flMetrics(font: number): any {
  if (font < 0 || font >= FL_METRICS.length) { font = 0; }
  return FL_METRICS[font];
}

// wl_center_offset: floor of (outer - inner) / 2, also negative when inner is the larger.
export function flCenterOffset(outerH: number, innerH: number): number {
  const d = outerH - innerH;
  return d >= 0 ? Math.floor(d / 2) : -Math.floor((-d + 1) / 2);
}

export function flBoxTopForInk(font: number, inkTop: number): number {
  return inkTop - flMetrics(font).digitTop;
}

export function flInlineUnitInkTop(valueFont: number, valueInkTop: number, unitFont: number): number {
  const v = flMetrics(valueFont), u = flMetrics(unitFont);
  const valueBoxTop = flBoxTopForInk(valueFont, valueInkTop);
  const unitBoxTop = valueBoxTop + v.base - u.base;
  return unitBoxTop + u.digitTop;
}

// wl_column_bounds -> { top, bottom }
export function flColumnBounds(screenH: number, stripW: number): { top: number; bottom: number } {
  let t = stripW + FL_EDGE_INSET;
  if (t < FL_TICK_DEPTH + FL_TICK_SHADOW) { t = FL_TICK_DEPTH + FL_TICK_SHADOW; }
  return { top: t, bottom: screenH - t };
}

// wl_text_has_letter: an ASCII letter (rises asc rows above the digit ink top).
export function flTextHasLetter(text: string): boolean {
  return /[A-Za-z]/.test(text);
}
export function flTextHasDescender(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (c === 'g' || c === 'j' || c === 'p' || c === 'q' || c === 'y' || c === ',' || c === ';' || c === '(' || c === ')' ||
        c === '\u00c7' || c === '\u00e7' || c === '\u00d8' || c === '\u00f8') {   // C-cedilla, c-cedilla, O-slash, o-slash
      return true;
    }
  }
  return false;
}

// wl_text_low: the lowest ink row (relative to the font's draw box) of the descenders; 0 = none. The c-cedilla / o-slash come from the fallback font.
export function flTextLow(font: number, text: string): number {
  const m = flMetrics(font), f = flMetrics(m.fallback);
  let low = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    let b = 0;
    if (c === 'g' || c === 'j' || c === 'p' || c === 'q' || c === 'y' || c === ',' || c === ';' || c === '(' || c === ')') {
      b = m.descBottom;
    } else if (c === '\u00c7' || c === '\u00e7' || c === '\u00d8' || c === '\u00f8') {
      b = m.base - f.base + f.descBottom;
    }
    if (b > low) { low = b; }
  }
  return low;
}

// wl_text_accent_top: the top ink row (relative to the font's draw box) of the non-ASCII characters the font lacks, which its fallback
// font draws on the same baseline (every font has only the degree sign of those); FL_NO_INK when there is none.
export const FL_NO_INK = 1000;
export function flTextAccentTop(font: number, text: string): number {
  const m = flMetrics(font), f = flMetrics(m.fallback);
  let best = FL_NO_INK;
  for (let i = 0; i < text.length; i++) {
    const cp = text.charCodeAt(i);
    if (cp < 0x80 || cp === 0xb0) { continue; }
    const t = m.base - f.base + f.accTop;
    if (t < best) { best = t; }
  }
  return best;
}

// wl_text_rise: rows the text's ink rises above the digit ink top (letters and accents).
export function flTextRise(font: number, text: string): number {
  const m = flMetrics(font);
  let r = flTextHasLetter(text) ? m.asc : 0;
  const a = flTextAccentTop(font, text);
  if (a !== FL_NO_INK && m.digitTop - a > r) { r = m.digitTop - a; }
  return r;
}

// True if no glyph of text rises above the x-height (text_is_short in the C).
export function flTextIsShort(text: string): boolean {
  const ok = 'acemnorsuvwxzgpqy .,-_=+:;~';
  for (let i = 0; i < text.length; i++) {
    if (ok.indexOf(text.charAt(i)) < 0) { return false; }
  }
  return true;
}

// The height of a native icon beside a value (or alone) in a widget whose font has digits digitH high: the digit ink
// height, 12..46 (= wl_native_icon_h); and a dimension designed for the 23 px icon scaled to height h (= wl_native_icon_w).
export function flNativeIconH(digitH: number): number {
  return digitH < FL_NATIVE_ICON_MIN_H ? FL_NATIVE_ICON_MIN_H : (digitH > FL_NATIVE_ICON_MAX_H ? FL_NATIVE_ICON_MAX_H : digitH);
}
// The font a row is drawn in (= wl_effective_font): a stored font (0..16) is its own; the position default (31) is the column's default
// font, except for a row whose font only sets a SIZE (an icon alone, a bar, a line graph), which takes FL_FONT_SIZE_DEFAULT everywhere.
export const FL_FONT_SIZE_DEFAULT = 12;   // WL_FONT_SIZE_DEFAULT: Leco 2XL 36, digits 25 px high
export function flEffectiveFont(stored: number, columnDefault: number, sizeOnly: boolean): number {
  return stored !== 31 ? stored : (sizeOnly ? FL_FONT_SIZE_DEFAULT : columnDefault);
}
// wl_icon_alone_h: an icon shown alone: the row's Height (0 = the default 25), clamped to the native icon range 12..46.
export function flIconAloneH(stored: number): number {
  return stored <= 0 ? FL_ICON_DEFAULT_H : flNativeIconH(stored);
}
export function flNativeIconW(base: number, h: number): number {
  const v = flDiv(base * h + flDiv(FL_ICON_H, 2), FL_ICON_H);
  return v < 1 ? 1 : v;
}

// wl_font_top / wl_font_rise / wl_font_depth: the font's tallest ink row (letters and digits, accents not counted), its rise above the
// lower-case line (xTop) and the descenders' depth below the baseline. Spacing comes from these alone, never from the text.
export function flFontTop(font: number): number {
  const m = flMetrics(font);
  const t = m.digitTop - m.asc;
  return m.capTop < t ? m.capTop : t;
}
export function flFontRise(font: number): number {
  const r = flMetrics(font).xTop - flFontTop(font);
  return r > 0 ? r : 0;
}
export function flFontDepth(font: number): number {
  const d = flMetrics(font).descBottom - flMetrics(font).base;
  return d > 0 ? d : 0;
}
export const FL_SHADOW_ROOM = 2;   // WL_SHADOW_ROOM
// wl_line_gap: from the upper line's baseline to the lower line's lower-case line.
export function flLineGap(upperFont: number, lowerFont: number, shadow: number): number {
  return flFontDepth(upperFont) + flFontRise(lowerFont) + shadow;
}

// wl_header_rise: rows the letters rise above the capital tops (lower-case ascenders taller than the capitals); from the font alone.
export function flHeaderRise(font: number, text: string): number {
  if (!text) { return 0; }
  const r = flMetrics(font).capTop - flFontTop(font);
  return r > 0 ? r : 0;
}

export function flHeaderHeight(font: number, text: string): number {
  if (!text) { return 0; }
  return flMetrics(font).base - flFontTop(font) + flFontDepth(font);
}

export function flHeaderBaseline(font: number, text: string): number {
  const m = flMetrics(font);
  return m.base - m.capTop + flHeaderRise(font, text);
}

function textValue(d: FlDims): boolean {
  return !!d.valueText && d.valueW > 0 && d.inkH > 0;
}

// The header's room: its box plus the rows the value font's tallest row lies above the digit ink top (FL_HEAD_GAP for a bar / graph / icon).
function headRoom(d: FlDims): number {
  if (d.headH <= 0) { return 0; }
  const gap = textValue(d) ? flMetrics(d.valueFont).digitTop - flFontTop(d.valueFont) : FL_HEAD_GAP;
  return d.headH + gap;
}

function iconTopOnInk(d: FlDims): number {
  if (d.unitTop && d.valueW > 0) {   // beside a line graph: the unit's baseline is the graph box's bottom
    const base = d.inkH - (d.unitLift || 0);   // the plot's bottom
    let gt = d.unitInline ? base - flMetrics(FL_UNIT_FONT).digitH : base - d.iconH;
    if (d.headH > 0 && gt < 0) { gt = 0; }
    return gt;
  }
  let top = (d.unitInline && d.valueW > 0)
    ? flInlineUnitInkTop(d.valueFont, 0, FL_UNIT_FONT)
    : flCenterOffset(d.inkH, d.iconH);
  if (d.headH > 0 && top < 0) { top = 0; }
  return top;
}

function iconBottom(d: FlDims, iconTop: number): number {
  let b = iconTop + d.iconH;
  if (d.unitInline && d.unitDesc) {
    const u = flMetrics(FL_UNIT_FONT);
    const db = iconTop - u.digitTop + u.descBottom;
    if (db > b) { b = db; }
  }
  return b;
}

// wl_item_extent -> { top, bottom } relative to the top of the value's ink (or the icon when there is none).
export function flItemExtent(d: FlDims): { top: number; bottom: number } {
  let t = 0, b = 0;
  if (d.inkH > 0) {
    b = d.inkH;
    const metric = !!d.stack && textValue(d);
    if (d.valueW > 0 && (metric || d.valueDesc || (d.valueDrop || 0) > 0)) {
      const m = flMetrics(d.valueFont);
      const db = ((d.valueDrop || 0) > 0 && !metric) ? (d.valueDrop || 0) : m.descBottom - m.digitTop;
      if (db > b) { b = db; }
    }
    if (d.iconW > 0 && d.iconH > 0) {
      const it = iconTopOnInk(d), ib = iconBottom(d, it);
      if (it < t) { t = it; }
      if (ib > b) { b = ib; }
    }
  } else if (d.iconH > 0) {
    b = iconBottom(d, 0);
  }
  if (d.stack && textValue(d)) {
    const asc = flMetrics(d.valueFont).digitTop - flFontTop(d.valueFont);
    if (-asc < t) { t = -asc; }
  } else if (d.inkH > 0 && d.valueW > 0 && (d.valueAsc || (d.valueRise || 0) > 0)) {
    let asc = d.valueAsc ? flMetrics(d.valueFont).asc : 0;
    if ((d.valueRise || 0) > asc) { asc = d.valueRise || 0; }
    if (-asc < t) { t = -asc; }
  }
  if (d.headH > 0 && -headRoom(d) < t) { t = -headRoom(d); }
  return { top: t, bottom: b };
}

export function flItemHeight(d: FlDims): number {
  const e = flItemExtent(d);
  return e.bottom - e.top;
}

// wl_place_v -> { inkTop, iconTop, headTop } relative to the slot top.
export function flPlaceV(d: FlDims, slotH: number): { inkTop: number; iconTop: number; headTop: number } {
  const e = flItemExtent(d);
  const room = headRoom(d);
  let origin = room + (d.inkH > 0 ? flCenterOffset(slotH - room, d.inkH) : flCenterOffset(slotH - room, d.iconH));
  if (origin + e.bottom > slotH) { origin = slotH - e.bottom; }
  if (origin + e.top < 0) { origin = -e.top; }
  return {
    inkTop: origin,
    iconTop: d.inkH > 0 ? origin + iconTopOnInk(d) : origin,
    headTop: origin - room
  };
}

// wl_column_layout: top y of each item (space-between over [top, bottom)).
export function flColumnLayout(heights: number[], top: number, bottom: number): number[] {
  const n = heights.length;
  const ys: number[] = [];
  if (n <= 0) { return ys; }
  const inner = bottom - top;
  let total = 0;
  for (let i = 0; i < n; i++) { total += heights[i]; }
  if (n === 1) { return [top + flDiv(inner - heights[0], 2)]; }
  let y = top;
  const slack = inner - total;
  for (let i = 0; i < n; i++) {
    ys.push(y);
    y += heights[i] + flDiv(slack * (i + 1), n - 1) - flDiv(slack * i, n - 1);
  }
  return ys;
}

// wl_place_h -> { valueX, iconX }
export function flPlaceH(pos: number, screenW: number, stripW: number, valueW: number, iconW: number): { valueX: number; iconX: number } {
  const gap = (valueW > 0 && iconW > 0) ? FL_ICON_GAP : 0;
  const edge = stripW + FL_EDGE_INSET;
  if (pos === FL_LEFT) { return { valueX: edge, iconX: edge + valueW + gap }; }
  if (pos === FL_RIGHT) {
    const vx = screenW - edge - valueW;
    return { valueX: vx, iconX: vx - gap - iconW };
  }
  const x0 = flDiv(screenW - (valueW + gap + iconW), 2);
  return { valueX: x0, iconX: x0 + valueW + gap };
}

// wl_header_x
export function flHeaderX(pos: number, screenW: number, stripW: number, headW: number, valueW: number, iconW: number,
                          hp: { valueX: number; iconX: number }): number {
  let x: number;
  if (pos === FL_LEFT) {
    x = hp.valueX;
  } else if (pos === FL_RIGHT) {
    x = hp.valueX + valueW - headW;
  } else {
    const right = iconW > 0 ? hp.iconX + iconW : hp.valueX + valueW;
    x = hp.valueX + flCenterOffset(right - hp.valueX, headW);
  }
  const lo = stripW + FL_EDGE_INSET, hi = screenW - stripW - FL_EDGE_INSET;
  if (x + headW > hi) { x = hi - headW; }
  if (x < lo) { x = lo; }
  return x;
}

// wl_split_fraction -> { ok, num, den }
export function flSplitFraction(label: string): { ok: boolean; num: string; den: string } {
  const i = label.indexOf('/');
  if (i < 0) { return { ok: false, num: label, den: '' }; }
  const num = label.substring(0, i), den = label.substring(i + 1);
  if (den !== '' && num !== '') { return { ok: true, num: num, den: den }; }
  return { ok: false, num: label, den: '' };
}

// wl_fraction_layout in unit font `font` -> { h, numBase, ruleY, denTop }
export function flFractionLayout(font: number, num: string): { h: number; numBase: number; ruleY: number; denTop: number } {
  const m = flMetrics(font);
  const cap = m.capH > 0 ? m.capH : m.digitH;
  let trim = flTextIsShort(num) ? m.xTop - m.capTop : 0;
  if (trim < 0) { trim = 0; }
  const numBase = cap - trim;
  const ruleY = cap - trim + FL_FRACTION_GAP;
  const denTop = ruleY + 1 + FL_FRACTION_GAP;
  return { h: denTop + cap, numBase: numBase, ruleY: ruleY, denTop: denTop };
}

// A unit label of several tokens (WL_UNIT_SEP, 0x1e): each a stacked fraction or plain text, WL_UNIT_TOKEN_GAP apart.
// KEEP IN SYNC with wl_unit_tokens / wl_unit_fraction_layout in src/c/widget_layout_calc.c.
export const FL_UNIT_SEP = '\x1e';
export const FL_UNIT_MAX_TOKENS = 4;
export const FL_UNIT_TOKEN_GAP = 3;
export interface FlUnitToken { top: string; bot: string; frac: boolean; }
export function flUnitTokens(label: string, max?: number): FlUnitToken[] {
  const cap = max === undefined ? FL_UNIT_MAX_TOKENS : max;
  const segs = label.split(FL_UNIT_SEP), out: FlUnitToken[] = [];
  for (let i = 0; i < segs.length && out.length < cap; i++) {
    if (segs[i] === '') { continue; }
    const f = flSplitFraction(segs[i]);
    out.push({ top: f.num, bot: f.den, frac: f.ok });
  }
  return out;
}
// The layout shared by every fraction of the unit (the empty rows above the x-height go only when ALL numerators are short).
export function flUnitFractionLayout(font: number, toks: FlUnitToken[]): { h: number; numBase: number; ruleY: number; denTop: number } {
  let nums = '';
  toks.forEach((t) => { if (t.frac) { nums += t.top; } });
  return flFractionLayout(font, nums);
}

// The height a rotating slot reserves: the tallest of its members' dims (resolve_slot in widget_layer.c).
export function flSlotHeight(members: FlDims[]): number {
  let h = 0;
  for (let i = 0; i < members.length; i++) {
    const mh = flItemHeight(members[i]);
    if (mh > h) { h = mh; }
  }
  return h;
}

// place() + place_column() of widget_layer.c. items = the column's slots in order (after alarm compaction); each
// has the active member's dims and optionally slotH (default: the item's own height; for a rotating slot pass
// flSlotHeight of all members). Returns one entry per item (all are drawn; the ones that do not fit overlap). Boxes are in screen px; valueY is the ink top.
export function flLayoutColumn(items: FlItemIn[], pos: number, screenW?: number, screenH?: number, stripW?: number): FlPlacedItem[] {
  const sw = screenW === undefined ? FL_SCREEN_W : screenW;
  const sh = screenH === undefined ? FL_SCREEN_H : screenH;
  const st = stripW === undefined ? FL_STRIP_W : stripW;
  const n = items.length;
  const out: FlPlacedItem[] = [];
  if (n === 0) { return out; }
  const b = flColumnBounds(sh, st);
  const heights: number[] = [];
  for (let i = 0; i < n; i++) {
    const sl = items[i].slotH;
    heights.push(sl === undefined ? flItemHeight(items[i].dims) : sl);
  }
  const ys = flColumnLayout(heights, b.top, b.bottom);
  for (let i = 0; i < n; i++) {
    const d = items[i].dims, slotTop = ys[i], slotH = heights[i];
    const hp = flPlaceH(pos, sw, st, d.valueW, d.iconW);
    const vp = flPlaceV(d, slotH);
    const hasHead = d.headH > 0;
    out.push({
      slotTop: slotTop, slotH: slotH,
      valueX: hp.valueX, valueY: slotTop + vp.inkTop, valueW: d.valueW, valueH: d.inkH,
      iconX: hp.iconX, iconY: slotTop + vp.iconTop, iconW: d.iconW, iconH: d.iconH,
      hasHead: hasHead,
      headX: hasHead ? flHeaderX(pos, sw, st, d.headW, d.valueW, d.iconW, hp) : 0,
      headY: slotTop + vp.headTop, headW: d.headW, headH: d.headH
    });
  }
  return out;
}

// AlarmPlace_resolve: the kind of each slot of a column. The retired "Replaces above" (FL_PLACE_REPLACE, 0x14) reads as Hidden.
export function flAlarmPlaceResolve(ins: FlAlarmIn[]): FlAlarmOut[] {
  const n = ins.length > 16 ? 16 : ins.length;
  const out: FlAlarmOut[] = [];
  for (let i = 0; i < n; i++) {
    const p = ins[i].place, act = ins[i].active;
    let kind = FL_AP_OWN;
    if (p === FL_PLACE_BLANK) {
      kind = act ? FL_AP_OWN : FL_AP_BLANK;
    } else if (p === FL_PLACE_HIDDEN || p === FL_PLACE_REPLACE) {
      kind = act ? FL_AP_OWN : FL_AP_NONE;
    }
    out.push({ kind: kind });
  }
  return out;
}

// apply_alarms of widget_layer.c: resolve the placements and compact the column. col[i] = slot i's
// { dims, slotH } (its widget as measured in its own right); ins[i] = its placement + whether its alarm is
// active (+ highlight: the alarm has the highlight signal). Hidden-while-off slots are dropped; a Blank-while-off
// slot stays with hidden = true. Returns the compacted column; src = the original slot index, from = -1 (the
// field stays for the callers that read it: nothing replaces a slot any more, groups do that).
export function flApplyAlarms(col: FlItemIn[], ins: FlAlarmIn[]): FlActive[] {
  const res = flAlarmPlaceResolve(ins);
  const out: FlActive[] = [];
  for (let i = 0; i < res.length; i++) {
    const r = res[i];
    if (r.kind === FL_AP_NONE) { continue; }
    const dims = col[i].dims;
    const slotH = col[i].slotH === undefined ? flItemHeight(dims) : (col[i].slotH as number);
    out.push({ dims: dims, slotH: slotH, hidden: r.kind === FL_AP_BLANK, highlight: r.kind === FL_AP_OWN && !!ins[i].active && !!ins[i].highlight, src: i, from: -1 });
  }
  return out;
}
// ---- widget groups: mirror of src/c/group_layout_calc.c (tests/face_layout_parity.test.js compares the two) ----
export const FL_GROUP_ROTATE = 0;    // WL_GROUP_*
export const FL_GROUP_VSTACK = 1;
export const FL_GROUP_HSTACK = 2;
export const FL_GROUP_FIRST = 3;
export const FL_VSTACK_GAP = FL_SHADOW_ROOM;   // GL_VSTACK_GAP: the 2 px of the upper value's shadow; the members' font-metric extents carry the rest
export const FL_DELIM_PAD = 0;       // GL_DELIM_PAD
export const FL_MAX_MEMBERS = 6;
export const FL_DELIM_COUNT = 8;

// gl_group_height: the tallest member (rotate, hstack, first, unknown) or the sum plus the gaps (vstack). Each member's
// dims carry its OWN header (headH 0 = none: no header room).
export function flGroupHeight(type: number, members: FlDims[]): number {
  let h = 0;
  const n = members.length > FL_MAX_MEMBERS ? FL_MAX_MEMBERS : members.length;
  for (let i = 0; i < n; i++) {
    const mh = flItemHeight(members[i]);
    if (type === FL_GROUP_VSTACK) { h += mh + (i > 0 ? FL_VSTACK_GAP : 0); } else if (mh > h) { h = mh; }
  }
  return h;
}

// gl_vstack_layout: slot-relative top and height of each member's row.
export function flVStackLayout(members: FlDims[]): { top: number[]; height: number[]; total: number } {
  const top: number[] = [], height: number[] = [];
  const n = members.length > FL_MAX_MEMBERS ? FL_MAX_MEMBERS : members.length;
  let y = 0;
  for (let i = 0; i < n; i++) {
    const mh = flItemHeight(members[i]);
    if (i > 0) { y += FL_VSTACK_GAP; }
    top.push(y);
    height.push(mh);
    y += mh;
  }
  return { top: top, height: height, total: y };
}

// gl_hstack_ink_tops: one baseline for the row's values (the bottoms of the digit ink on one line); slotH = the tallest member.
// inkTop[i] = slot-relative top of member i's digit ink; the icon / unit / header of the member move with it.
export function flHStackInkTops(members: FlDims[], slotH: number): { inkTop: number[]; base: number } {
  const n = members.length > FL_MAX_MEMBERS ? FL_MAX_MEMBERS : members.length;
  let pref = 0, tallest = -1, tallH = -1, lo = 0, hi = slotH;
  for (let i = 0; i < n; i++) {
    if (members[i].inkH <= 0) { continue; }
    const e = flItemExtent(members[i]);
    const above = members[i].inkH - e.top, below = e.bottom - members[i].inkH;
    if (above > lo) { lo = above; }
    if (slotH - below < hi) { hi = slotH - below; }
    if (e.bottom - e.top > tallH) { tallH = e.bottom - e.top; tallest = i; }
  }
  if (tallest >= 0) {
    pref = flPlaceV(members[tallest], slotH).inkTop + members[tallest].inkH;
    if (lo <= hi) { if (pref < lo) { pref = lo; } if (pref > hi) { pref = hi; } }
  }
  const inkTop: number[] = [];
  for (let i = 0; i < n; i++) { inkTop.push(members[i].inkH > 0 ? pref - members[i].inkH : flPlaceV(members[i], slotH).inkTop); }
  return { inkTop: inkTop, base: pref };
}

// GlHMember: valueW, unitW (0 = no unit shown), unit text ('' = none), iconW (member 0 only).
export interface FlHMember { valueW: number; unitW: number; unit: string; iconW: number; }
export interface FlHStack { iconX: number; valueX: number[]; unitX: number[]; delimX: number[]; onceX: number; unitOnce: boolean; totalW: number; }

// gl_hstack_unit_once: every member has the same non-empty unit (at least two members).
export function flHStackUnitOnce(members: FlHMember[]): boolean {
  const n = members.length;
  if (n < 2 || n > FL_MAX_MEMBERS) { return false; }
  for (let i = 0; i < n; i++) {
    if (!members[i].unit) { return false; }
    if (i > 0 && members[i].unit !== members[0].unit) { return false; }
  }
  return true;
}

// gl_hstack_layout: [icon of member 0, gap] value0 [gap unit0] delim value1 [unit1] ... [gap shared unit]; x from the row's left.
export function flHStackLayout(members0: FlHMember[], delimW: number): FlHStack {
  const members = members0.length > FL_MAX_MEMBERS ? members0.slice(0, FL_MAX_MEMBERS) : members0;
  const n = members.length;
  const out: FlHStack = { iconX: 0, valueX: [], unitX: [], delimX: [], onceX: 0, unitOnce: flHStackUnitOnce(members), totalW: 0 };
  let x = 0;
  if (n > 0 && members[0].iconW > 0) { x = members[0].iconW + FL_ICON_GAP; }
  for (let i = 0; i < n; i++) {
    out.unitX.push(0);
    out.delimX.push(0);
    out.valueX.push(x);
    x += members[i].valueW;
    if (!out.unitOnce && members[i].unitW > 0) {
      x += members[i].valueW > 0 ? FL_ICON_GAP : 0;
      out.unitX[i] = x;
      x += members[i].unitW;
    }
    if (i < n - 1) {
      x += FL_DELIM_PAD;
      out.delimX[i] = x;
      x += delimW + FL_DELIM_PAD;
    }
  }
  if (out.unitOnce && members[0].unitW > 0) {
    x += members[n - 1].valueW > 0 ? FL_ICON_GAP : 0;
    out.onceX = x;
    x += members[0].unitW;
  }
  out.totalW = x;
  return out;
}

// gl_first_pick: member 0 while no other member's alarm is active; else the active members (0 among them when active)
// rotate by `rotation` (the group's tick counter).
export function flFirstPick(active: boolean[], rotation: number): number {
  const n = active.length > FL_MAX_MEMBERS ? FL_MAX_MEMBERS : active.length;
  let other = false, count = 0;
  for (let i = 0; i < n; i++) {
    if (active[i]) { count++; if (i > 0) { other = true; } }
  }
  if (!other) { return 0; }
  let pick = (rotation < 0 ? 0 : rotation) % count;
  for (let i = 0; i < n; i++) {
    if (active[i] && pick-- === 0) { return i; }
  }
  return 0;
}

// gl_delim_text: the delimiter presets "/", " ", "–", "|", "·", ":", ",", "…". The three non-ASCII ones are drawn only when the
// font has the glyph; no measured glyph set (widget_font_metrics.h) has them, so they fall back to "-", "." and "...".
export const FL_DELIM_UTF8 = ['/', ' ', '\u2013', '|', '\u00b7', ':', ',', '\u2026'];
export const FL_DELIM_ASCII = ['/', ' ', '-', '|', '.', ':', ',', '...'];
export function flDelimText(idx: number, font: number): string {
  if (idx < 0 || idx >= FL_DELIM_COUNT) { idx = 0; }
  if (FL_DELIM_UTF8[idx].charCodeAt(0) < 0x80) { return FL_DELIM_UTF8[idx]; }
  return FL_DELIM_ASCII[idx];   // font: no measured font has the glyph (see above)
}
// ---- bars and line graphs (src/c/widget_graphic_calc.c)

export const FL_GFX_BAR_LEN_MIN = 4;     // GFX_BAR_LEN_MIN
export const FL_GFX_BAR_THICK_MIN = 2;   // GFX_BAR_THICK_MIN
export const FL_GFX_BAR_THICK_MAX = 60;  // GFX_BAR_THICK_MAX
export const FL_GFX_GRAPH_W_MIN = 16;
export const FL_GFX_GRAPH_W_MAX = 120;
export const FL_GFX_GRAPH_W_EDGE = 30;
export const FL_GFX_GRAPH_W_CENTRE = 72;
export const FL_GFX_GRAPH_EXTRA_H = 5;
export const FL_GFX_BAR = 1;
export const FL_GFX_GRAPH = 2;

function flClamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : (v > hi ? hi : v);
}

// gfx_scale_px: the filled pixels of a bar span px long (milli-units; reversed range = the same fraction; min == max = 0).
export function flGfxScalePx(value: number, min: number, max: number, span: number): number {
  if (span <= 0 || min === max) { return 0; }
  let num = value - min;
  let den = max - min;
  if (den < 0) { num = -num; den = -den; }
  if (num <= 0) { return 0; }
  if (num >= den) { return span; }
  return Math.floor((num * span + Math.floor(den / 2)) / den);
}

export const FL_GFX_BAR_ROOM_CENTRE = 186; // GFX_BAR_ROOM_CENTRE
export const FL_GFX_BAR_ROOM_EDGE = 93;    // GFX_BAR_ROOM_EDGE
export const FL_GFX_BAR_H_LEN_CENTRE = 35; // GFX_BAR_H_LEN_CENTRE (= GFX_BAR_H_LEN, every column)
export const FL_GFX_BAR_H_LEN_EDGE = 35;   // GFX_BAR_H_LEN_EDGE (= GFX_BAR_H_LEN)
export const FL_GFX_BAR_H_THICK = 11;      // GFX_BAR_H_THICK
export const FL_ICON_DEFAULT_H = 25;       // WL_ICON_DEFAULT_H: the digit height of font 12; the default height of an icon alone

// gfx_bar_room / gfx_bar_default_length / gfx_bar_default_thickness: a bar's size is its own two numbers; 0 = the default of its orientation
// (vertical = the default icon-only battery, horizontal = a thin bar as long as 3 digits of the column's default font). Column 0 centre, 1 / 2 edge.
export function flGfxBarRoom(column: number): number { return column === 0 ? FL_GFX_BAR_ROOM_CENTRE : FL_GFX_BAR_ROOM_EDGE; }
export function flGfxBarDefaultLength(horizontal: boolean, column: number): number {
  if (!horizontal) { return flNativeIconH(FL_ICON_DEFAULT_H); }
  return column === 0 ? FL_GFX_BAR_H_LEN_CENTRE : FL_GFX_BAR_H_LEN_EDGE;
}
export function flGfxBarDefaultThickness(horizontal: boolean): number {
  return horizontal ? FL_GFX_BAR_H_THICK : flNativeIconW(14, flNativeIconH(FL_ICON_DEFAULT_H));
}
// gfx_bar_length: the stored px (0 = the default) clamped to 4..the column's room.
export function flGfxBarLength(horizontal: boolean, stored: number, column: number): number {
  const len = stored > 0 ? stored : flGfxBarDefaultLength(horizontal, column);
  return flClamp(len, FL_GFX_BAR_LEN_MIN, flGfxBarRoom(column));
}
// gfx_bar_thickness: the stored px (0 = the default) clamped to 2..min(60, length).
export function flGfxBarThickness(horizontal: boolean, stored: number, length: number): number {
  const t = stored > 0 ? stored : flGfxBarDefaultThickness(horizontal);
  let hi = length < FL_GFX_BAR_THICK_MAX ? length : FL_GFX_BAR_THICK_MAX;
  if (hi < FL_GFX_BAR_THICK_MIN) { hi = FL_GFX_BAR_THICK_MIN; }
  return flClamp(t, FL_GFX_BAR_THICK_MIN, hi);
}

// gfx_default_width: a graph's default width; column 0 = centre, 1 / 2 = left / right edge. A bar has flGfxBarThickness.
export function flGfxDefaultWidth(kind: number, column: number): number {
  if (kind === FL_GFX_GRAPH) { return column === 0 ? FL_GFX_GRAPH_W_CENTRE : FL_GFX_GRAPH_W_EDGE; }
  return 0;
}

export function flGfxResolveWidth(kind: number, stored: number, column: number): number {
  if (kind !== FL_GFX_GRAPH) { return 0; }
  if (stored <= 0) { return flGfxDefaultWidth(kind, column); }
  return flClamp(stored, FL_GFX_GRAPH_W_MIN, FL_GFX_GRAPH_W_MAX);
}

export function flGfxGraphHeight(digitH: number): number {
  return (digitH < 0 ? 0 : digitH) + FL_GFX_GRAPH_EXTRA_H;
}

export const FL_GFX_GRAPH_TOP = 250;
export const FL_GFX_GRAPH_GAP = 255;
export const FL_GFX_GRAPH_FLOOR = 2;
export const FL_GFX_GRAPH_TICK_H = 2;   // = GFX_GRAPH_FLOOR: the tick cuts the whole floor band

// gfx_graph_level: the level (0..250) of column x of a graph w columns wide from its points (255 = a gap), -1 = an empty column.
// Linear between neighbouring points (point 0 at column 0, the last at w - 1); beside a gap the nearer neighbour decides.
export function flGfxGraphLevel(pts: number[], x: number, w: number): number {
  const n = pts ? pts.length : 0;
  if (n <= 0 || x < 0 || w <= 0 || x >= w) { return -1; }
  if (n === 1) { return pts[0] === FL_GFX_GRAPH_GAP ? -1 : pts[0]; }
  const pos = w === 1 ? 0 : Math.floor(x * (n - 1) * 256 / (w - 1));
  const i = pos >> 8, frac = pos & 255;
  if (i >= n - 1) { return pts[n - 1] === FL_GFX_GRAPH_GAP ? -1 : pts[n - 1]; }
  const a = pts[i], b = pts[i + 1];
  const ga = a === FL_GFX_GRAPH_GAP, gb = b === FL_GFX_GRAPH_GAP;
  if (ga && gb) { return -1; }
  if (ga) { return frac >= 128 ? b : -1; }
  if (gb) { return frac < 128 ? a : -1; }
  return a + flDiv((b - a) * frac + (b >= a ? 128 : -128), 256);
}

// gfx_graph_top: the row where the fill of a column of `level` starts in a boxH high box (the minimum sits FLOOR px above the bottom).
export function flGfxGraphTop(level: number, boxH: number): number {
  if (boxH < 0) { boxH = 0; }
  if (level < 0) { return boxH; }
  if (level > FL_GFX_GRAPH_TOP) { level = FL_GFX_GRAPH_TOP; }
  let span = boxH - FL_GFX_GRAPH_FLOOR;
  if (span < 0) { span = 0; }
  const top = boxH - FL_GFX_GRAPH_FLOOR - Math.floor((level * span + FL_GFX_GRAPH_TOP / 2) / FL_GFX_GRAPH_TOP);
  return top < 0 ? 0 : top;
}

// gfx_graph_tick_x: the column of the point nowP of n, -1 = no tick (nowP outside 1..n-1).
export function flGfxGraphTickX(nowP: number, n: number, w: number): number {
  if (n < 2 || w < 1 || nowP < 1 || nowP >= n) { return -1; }
  return Math.floor((nowP * (w - 1) * 2 + (n - 1)) / (2 * (n - 1)));
}

// gfx_graph_tick_rect: the now tick, 1 px wide, inside the floor band.
export function flGfxGraphTickRect(tickX: number, boxH: number): FlRect {
  return { x: tickX, y: boxH - FL_GFX_GRAPH_TICK_H, w: 1, h: FL_GFX_GRAPH_TICK_H };
}

export interface FlRect { x: number; y: number; w: number; h: number; }

// ---- the axis ticks of a line graph (widget_graphic_calc.c gfx_time_ticks / gfx_value_ticks and their rects)
export const FL_GFX_TICK_LEN = 4;
export const FL_GFX_TICK_THICK = 2;
export const FL_GFX_TICK_NOW_THICK = 3;
export const FL_GFX_TICK_Y_SCALE = 64;
export const FL_GFX_TICK_X_SLACK = 32;
export const FL_GFX_TICK_Y_SLACK = 16;
export interface FlTickRun { count: number; first: number; pitch: number; bar: boolean; }

export function flGfxGraphTicksW(valueTicks: boolean): number { return valueTicks ? 2 * FL_GFX_TICK_LEN : 0; }
export function flGfxGraphTicksH(timeTicks: boolean): number { return timeTicks ? FL_GFX_TICK_LEN : 0; }

function flTickRun(first: number, pitch: number, max: number, slack: number, lead: boolean): FlTickRun {
  if (pitch <= 0 || max < 0) { return { count: 0, first: 0, pitch: 0, bar: false }; }
  if (lead && first - pitch >= -slack) { first -= pitch; }
  if (first > max + slack) { return { count: 0, first: 0, pitch: 0, bar: false }; }
  return { count: flDiv(max + slack - first, pitch) + 1, first: first, pitch: pitch, bar: false };
}
export function flGfxTimeTicks(x0: number, xPitch: number, n: number, w: number): FlTickRun {
  if (n < 2 || w < FL_GFX_TICK_NOW_THICK) { return flTickRun(0, 0, 0, 0, false); }
  const t = flTickRun(x0, xPitch, (n - 1) * 256, FL_GFX_TICK_X_SLACK, true);
  t.bar = t.count > 1 && t.pitch * (w - 1) <= FL_GFX_TICK_THICK * 256 * (n - 1);
  return t;
}
export function flGfxValueTicks(y0: number, yPitch: number, h: number): FlTickRun {
  if (h < FL_GFX_TICK_THICK) { return flTickRun(0, 0, 0, 0, false); }
  const t = flTickRun(y0, yPitch, FL_GFX_GRAPH_TOP * FL_GFX_TICK_Y_SCALE, FL_GFX_TICK_Y_SLACK, false);
  t.bar = t.count > 1 && t.pitch * (h - FL_GFX_GRAPH_FLOOR) <= FL_GFX_TICK_THICK * FL_GFX_GRAPH_TOP * FL_GFX_TICK_Y_SCALE;
  return t;
}
function flTimeRect(pos: number, nowP: number, n: number, w: number, h: number): FlRect {
  const max = (n - 1) * 256;
  const now = nowP < n && pos === nowP * 256;
  const thick = now ? FL_GFX_TICK_NOW_THICK : FL_GFX_TICK_THICK;
  const col = flDiv(flClamp(pos, 0, max) * (w - 1) * 2 + max, 2 * max);
  return { x: flClamp(col - (now ? 1 : 0), 0, w - thick), y: h, w: thick, h: FL_GFX_TICK_LEN };
}
export function flGfxTimeTickRect(t: FlTickRun, i: number, nowP: number, n: number, w: number, h: number): FlRect {
  if (i < 0 || i >= t.count || (t.bar && i > 0)) { return { x: 0, y: h, w: 0, h: 0 }; }
  if (!t.bar) { return flTimeRect(t.first + i * t.pitch, nowP, n, w, h); }
  const a = flTimeRect(t.first, nowP, n, w, h), b = flTimeRect(t.first + (t.count - 1) * t.pitch, nowP, n, w, h);
  return { x: a.x, y: h, w: b.x + b.w - a.x, h: FL_GFX_TICK_LEN };
}
function flValueRow(pos: number, h: number): number {
  const level = flDiv(flClamp(pos, 0, FL_GFX_GRAPH_TOP * FL_GFX_TICK_Y_SCALE) + FL_GFX_TICK_Y_SCALE / 2, FL_GFX_TICK_Y_SCALE);
  return flClamp(flGfxGraphTop(level, h), 0, h - FL_GFX_TICK_THICK);
}
// The LEFT tick (x = -FL_GFX_TICK_LEN); the right one is the same at x = the plot's width.
export function flGfxValueTickRect(t: FlTickRun, i: number, h: number): FlRect {
  if (i < 0 || i >= t.count || (t.bar && i > 0)) { return { x: -FL_GFX_TICK_LEN, y: 0, w: 0, h: 0 }; }
  if (!t.bar) { return { x: -FL_GFX_TICK_LEN, y: flValueRow(t.first + i * t.pitch, h), w: FL_GFX_TICK_LEN, h: FL_GFX_TICK_THICK }; }
  const lo = flValueRow(t.first, h), hi = flValueRow(t.first + (t.count - 1) * t.pitch, h);
  return { x: -FL_GFX_TICK_LEN, y: hi, w: FL_GFX_TICK_LEN, h: lo + FL_GFX_TICK_THICK - hi };
}
export interface FlGaugeGeo { w: number; h: number; body: FlRect; nub: FlRect; border: number; inset: number; fill: FlRect; vertical: boolean; }

export const FL_GAUGE_OUTLINE = 0;   // GaugeStyle (widget_graphic_calc.h): a 1 px outline, no gap (the sleep bar)
export const FL_GAUGE_BATTERY = 1;   // nub + rounded body + gap (the battery icon, a Battery-style bar)
export const FL_GAUGE_REF_MAX = 25;  // GAUGE_REF_MAX: the outline, gap and nub stop growing at the default size (25 px digits)
export const FL_GAUGE_BAR = 2;       // the battery's body without the nub: its border and gap (the Plain bar)
// gauge_geo: a bar of len px along the fill axis and thick across.
export function flGaugeGeo(len: number, thick: number, vertical: boolean, style: number): FlGaugeGeo {
  const w = vertical ? thick : len;
  const h = vertical ? len : thick;
  let nub: FlRect = { x: 0, y: 0, w: 0, h: 0 };
  let body: FlRect = { x: 0, y: 0, w: w, h: h };
  let border = 1;
  let inset = 1;
  if (style === FL_GAUGE_BAR) {
    const bref = Math.min(vertical ? len : flDiv(thick * FL_ICON_H + 7, 14), FL_GAUGE_REF_MAX);
    border = flDiv(bref + 6, 12);
    if (border < 1) { border = 1; }
    while (border > 1 && (w - 4 * border < 1 || h - 4 * border < 1)) { border--; }
    inset = 2 * border;
    if (w - 2 * inset < 1 || h - 2 * inset < 1) { inset = 1; }
  } else if (style === FL_GAUGE_BATTERY) {
    const ref = Math.min(vertical ? len : flDiv(thick * FL_ICON_H + 7, 14), FL_GAUGE_REF_MAX);
    let nubCross = flNativeIconW(6, ref);
    let nubLen = flNativeIconW(3, ref) < 2 ? 2 : flNativeIconW(3, ref);
    if ((thick - nubCross) & 1) { nubCross++; }
    if (nubCross > thick) { nubCross = thick; }
    if (nubLen > flDiv(len, 2)) { nubLen = flDiv(len, 2); }
    border = flDiv(ref + 6, 12);
    if (border < 1) { border = 1; }
    inset = 2 * border;
    if (vertical) {
      nub = { x: flDiv(thick - nubCross, 2), y: 0, w: nubCross, h: nubLen };
      body = { x: 0, y: nubLen, w: thick, h: len - nubLen };
    } else {
      nub = { x: len - nubLen, y: flDiv(thick - nubCross, 2), w: nubLen, h: nubCross };
      body = { x: 0, y: 0, w: len - nubLen, h: thick };
    }
  }
  const iw = body.w - 2 * inset, ih = body.h - 2 * inset;
  return { w: w, h: h, body: body, nub: nub, border: border, inset: inset, vertical: vertical,
    fill: { x: body.x + inset, y: body.y + inset, w: iw < 0 ? 0 : iw, h: ih < 0 ? 0 : ih } };
}

export function flGaugeFillRect(g: FlGaugeGeo, fillPx: number): FlRect {
  const f = g.fill;
  const span = g.vertical ? f.h : f.w;
  const px = flClamp(fillPx, 0, span);
  return g.vertical ? { x: f.x, y: f.y + f.h - px, w: f.w, h: px } : { x: f.x, y: f.y, w: px, h: f.h };
}

// END face_layout
