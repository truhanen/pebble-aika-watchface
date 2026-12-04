// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* The pure model of the config page's face preview (the widgetFace component): which slots of a column are drawn,
   where (face_layout.ts, the port of the watch's layout maths) and with what (face_values.ts). It builds the
   widget dims (WlItemDims) from what a row shows the way widgets.c measure() / widget_layer.c dims_of() do,
   with the text widths measured by the caller (the browser has no Pebble fonts: a stand-in font per family,
   sized so the digit ink height matches the real font's), runs the alarm placement (flApplyAlarms; with
   `simulate` off no alarm is active, so Blank slots stay as outlines and Hidden / Replace slots are not drawn)
   and returns, per column, the items to draw plus the state of every slot.

   The code between BEGIN / END face_render is inlined into the widgetFace component by
   scripts/inline_widget_dialog.py (tests/face_inline_sync.test.js), after the face_layout and face_values
   blocks: it may use their names and its own (prefix fr / FR) only. Plain functions, no spread / destructuring. */

import { FL_LEFT, FL_RIGHT, FL_METRICS, FL_PLACE_ALWAYS, FL_PLACE_BLANK, FL_PLACE_HIDDEN, FL_PLACE_REPLACE,
  FL_EDGE_INSET, FL_STRIP_W, FL_SCREEN_W, FL_SCREEN_H, FL_UNIT_FONT, FL_UNIT_TOKEN_GAP,
  FlDims, FlItemIn, FlPlacedItem, FlAlarmIn,
  flApplyAlarms, flFractionLayout, flNativeIconH, flNativeIconW, flUnitFractionLayout, flHeaderHeight, flLayoutColumn, flSlotHeight,
  flTextHasDescender } from './face_layout';
import { FaceValue, FaceUnitToken, faceValue } from './face_values';

// BEGIN face_render
export interface FrCtx {
  now: Date;
  opts: any;                                         // faceValue options (hour12, lang, ...)
  cat: any;                                          // the plugin catalogue (cat.lv = last values)
  defaultFont: number;                               // the list's default font (resolves font 31)
  measure: (text: string, font: number) => number;   // the width in watch px of text in a watch font
  headerText: (e: any) => string;                    // the header text of a plain row ('' = none)
}
export interface FrBox { x: number; y: number; w: number; h: number; }
export interface FrItem {
  src: number;          // the slot the item sits in (the target slot for a replacer)
  from: number;         // the slot of the row drawn there when it is a replacer, else -1
  hidden: boolean;      // a Blank slot while its alarm is off: an outline only
  highlight: boolean;   // the alarm highlight is on (simulation)
  rotating: boolean;    // a rotating group (its first member is drawn)
  empty: boolean;       // draws nothing: an outline only
  fv: FaceValue;
  font: number;         // the value font (31 resolved)
  headText: string;
  headFont: number;
  placed: FlPlacedItem;
  box: FrBox;           // the slot rectangle: the tap area (the outline of an empty / blank slot)
}
// kind: 'drawn' | 'off' (Hidden / Replace while the alarm is off) | 'covered' (its
// slot shows the replacer `by`).
export interface FrState { kind: string; by: number; }
export interface FrColumn { items: FrItem[]; state: FrState[]; }

const FR_DEFAULT_FONT = 5;
const FR_HL_PAD = 3;               // HIGHLIGHT_PAD / HIGHLIGHT_RADIUS (widget_layer.c)
export const FR_HL_RADIUS = 3;
export const FR_BAND_DEPTH = 6;    // WARN_BORDER_DEPTH (clock_face.c)
export const FR_CORNER_R = 10;     // CF_CORNER_R
const FR_MIN_OUTLINE_W = 36;       // the outline of an empty slot: wide enough to tap
const FR_SANS = '"Helvetica Neue",Helvetica,Arial,"Liberation Sans",sans-serif';
const FR_COND = '"Roboto Condensed","Arial Narrow","Helvetica Neue",Arial,sans-serif';
const FR_HEAVY = '"Arial Black","Helvetica Neue",Arial,sans-serif';
const FR_SERIF = '"Times New Roman",Times,"Liberation Serif",serif';
// Stand-in browser fonts per widget font number: [family, weight, digit height / font size].
const FR_FACES: any[] = [
  [FR_SANS, 400, 0.716], [FR_SANS, 700, 0.716], [FR_SANS, 700, 0.716], [FR_SANS, 700, 0.716],
  [FR_COND, 400, 0.711], [FR_SANS, 700, 0.716], [FR_SANS, 700, 0.716], [FR_HEAVY, 900, 0.716],
  [FR_SERIF, 700, 0.676], [FR_SANS, 700, 0.716], [FR_SANS, 700, 0.716], [FR_HEAVY, 900, 0.716],
  [FR_SANS, 700, 0.716], [FR_SANS, 700, 0.716], [FR_SANS, 400, 0.716], [FR_SANS, 400, 0.716],
  [FR_SANS, 700, 0.716]
];
// Icon boxes (w, h) of the native icons at their designed 23 px height (scaled with the font: flNativeIconH); the PDC
// icons' widths are approximate.
const FR_ICON_SIZES: any = {
  battery: [14, 23], bt: [14, 23], sleep_bar: [12, 23], steps: [17, 23], heart: [20, 23], sleep: [18, 23], deep_sleep: [18, 23]
};

// '#rrggbb' of a Pebble colour integer (0xRRGGBB, as the Clay colour item holds it).
export function frColor(n: number): string {
  const v = (n >= 0 && n <= 0xFFFFFF) ? n : 0;
  return '#' + ('000000' + v.toString(16)).slice(-6);
}

export function frFontNo(font: number): number {
  return (font >= 0 && font < FL_METRICS.length) ? font : 0;
}
// Stand-in font size (px) of a watch font: the digit ink height of the real font / the stand-in's digit ratio.
export function frFontPx(font: number): number {
  const f = frFontNo(font);
  return Math.round(FL_METRICS[f].digitH / FR_FACES[f][2] * 10) / 10;
}
export function frFontFamily(font: number): string { return FR_FACES[frFontNo(font)][0]; }
export function frFontWeight(font: number): number { return FR_FACES[frFontNo(font)][1]; }
// CSS font shorthand of the stand-in (for a canvas measureText).
export function frCssFont(font: number): string {
  return frFontWeight(font) + ' ' + frFontPx(font) + 'px ' + frFontFamily(font);
}

// The font a row is drawn in: its own, or the list's default for FONT_DEFAULT (31).
export function frEffectiveFont(e: any, ctx: FrCtx): number {
  const f = parseInt(e && e.font, 10);
  if (!isNaN(f) && f >= 0 && f <= 16) { return f; }
  return (ctx.defaultFont >= 0 && ctx.defaultFont <= 16) ? ctx.defaultFont : FR_DEFAULT_FONT;
}

// The extent of a multi-token unit (widget_text.c WidgetUnit_measure): every token as wide as its wider half, FL_UNIT_TOKEN_GAP
// apart, and the x offset of each token from the unit's left edge.
export function frUnitExtent(toks: FaceUnitToken[], ctx: { measure: (text: string, font: number) => number }): { w: number; h: number; xs: number[]; ws: number[] } {
  const xs: number[] = [], ws: number[] = [];
  let x = 0;
  for (let i = 0; i < toks.length; i++) {
    const a = ctx.measure(toks[i].top, FL_UNIT_FONT), b = toks[i].frac ? ctx.measure(toks[i].bot, FL_UNIT_FONT) : 0;
    const w = a > b ? a : b;
    xs.push(x); ws.push(w);
    x += w + FL_UNIT_TOKEN_GAP;
  }
  return { w: toks.length > 0 ? x - FL_UNIT_TOKEN_GAP : 0, h: flUnitFractionLayout(FL_UNIT_FONT, toks).h, xs: xs, ws: ws };
}

// One plain row measured as widgets.c measure() + dims_of() do. fontOverride >= 0 measures it in that font (a
// replacer in the slot of the widget above); withHeader false = no header (members of a rotating group).
export function frMeasureRow(e: any, ctx: FrCtx, fontOverride: number, withHeader: boolean):
    { dims: FlDims; fv: FaceValue; font: number; headText: string; headFont: number } {
  const font = fontOverride >= 0 ? fontOverride : frEffectiveFont(e, ctx);
  const o: any = {};
  for (const k in ctx.opts) { if (Object.prototype.hasOwnProperty.call(ctx.opts, k)) { o[k] = ctx.opts[k]; } }
  o.defaultFont = ctx.defaultFont;
  const fv = faceValue(e, ctx.now, o, ctx.cat);
  const d: FlDims = { valueFont: font, valueW: 0, inkH: 0, iconW: 0, iconH: 0, unitInline: false, valueDesc: false,
    unitDesc: false, headH: 0, headW: 0 };
  if (!fv.iconOnly) {
    if (fv.value !== '' || fv.empty || fv.blank) { d.inkH = FL_METRICS[frFontNo(font)].digitH; }   // EMPTY reserves the font's ink height
    if (fv.blank) { d.valueW = ctx.measure('--', font); }   // a plugin with nothing: the extent of "--", nothing drawn
    if (fv.value !== '') {
      d.valueW = ctx.measure(fv.value, font);
      d.valueDesc = flTextHasDescender(fv.value);
    }
  }
  if (fv.tokens) {
    const ue = frUnitExtent(fv.tokens, ctx);
    d.iconW = ue.w;
    d.iconH = ue.h;
  } else if (fv.fraction) {
    const nw = ctx.measure(fv.fraction.num, FL_UNIT_FONT), dw = ctx.measure(fv.fraction.den, FL_UNIT_FONT);
    d.iconW = nw > dw ? nw : dw;
    d.iconH = flFractionLayout(FL_UNIT_FONT, fv.fraction.num).h;
  } else if (fv.unit !== '') {
    d.iconW = ctx.measure(fv.unit, FL_UNIT_FONT);
    d.iconH = FL_METRICS[FL_UNIT_FONT].digitH;
    d.unitInline = true;
    d.unitDesc = flTextHasDescender(fv.unit);
  } else if (fv.icon) {
    if (fv.icon === 'plugin') {
      const px = fv.iconPx ? fv.iconPx : 23;
      d.iconW = fv.bmp ? fv.bmp.w : px; d.iconH = fv.bmp ? fv.bmp.h : px;   // the watch lays out the bitmap's own size
    } else {
      const sz = FR_ICON_SIZES[fv.icon] || [23, 23];
      d.iconH = flNativeIconH(FL_METRICS[frFontNo(font)].digitH);   // the icon follows the font (wl_native_icon_h)
      d.iconW = flNativeIconW(sz[0], d.iconH);
    }
  }
  let headText = '', headFont = 0;
  if (withHeader && !fv.empty && e && e.header && typeof e.header.font === 'number') {
    headText = ctx.headerText(e);
    headFont = e.header.font;
  }
  if (headText !== '') {
    d.headH = flHeaderHeight(headFont, headText);
    d.headW = d.headH > 0 ? ctx.measure(headText, headFont) : 0;
  }
  return { dims: d, fv: fv, font: font, headText: d.headH > 0 ? headText : '', headFont: headFont };
}

function frPlaceOf(e: any): number {
  const p = e && e.alarm ? e.alarm.place : '';
  return p === 'blank' ? FL_PLACE_BLANK : (p === 'hidden' ? FL_PLACE_HIDDEN : (p === 'replace' ? FL_PLACE_REPLACE : FL_PLACE_ALWAYS));
}

// The rectangle of a placed item: its slot's height, the x extent of everything it draws (an empty / blank slot:
// at least FR_MIN_OUTLINE_W wide, at the column's edge).
function frBoxOf(p: FlPlacedItem, pos: number, outline: boolean): FrBox {
  let x0 = 10000, x1 = -10000;
  if (p.valueW > 0) { x0 = p.valueX; x1 = p.valueX + p.valueW; }
  if (p.iconW > 0) {
    if (p.iconX < x0) { x0 = p.iconX; }
    if (p.iconX + p.iconW > x1) { x1 = p.iconX + p.iconW; }
  }
  if (p.hasHead) {
    if (p.headX < x0) { x0 = p.headX; }
    if (p.headX + p.headW > x1) { x1 = p.headX + p.headW; }
  }
  if (x1 < x0) { x0 = p.valueX; x1 = p.valueX; }
  let w = x1 - x0;
  if (outline && w < FR_MIN_OUTLINE_W) {
    const edge = FL_STRIP_W + FL_EDGE_INSET;
    if (pos === FL_RIGHT) { x0 = FL_SCREEN_W - edge - FR_MIN_OUTLINE_W; }
    else if (pos === FL_LEFT) { x0 = edge; }
    else { x0 = Math.floor((FL_SCREEN_W - FR_MIN_OUTLINE_W) / 2); }
    w = FR_MIN_OUTLINE_W;
  }
  return { x: x0, y: p.slotTop, w: w, h: p.slotH };
}

// Build one column. slots = the list's slots (api.slots()); pos = FL_LEFT / FL_RIGHT / FL_CENTER; simulate = every
// alarm counts as active; minute = the minute of the day (the rotation between several replacers).
export function frBuildColumn(slots: any[], pos: number, ctx: FrCtx, simulate: boolean, minute: number): FrColumn {
  const n = slots.length;
  const col: FlItemIn[] = [];
  const ins: FlAlarmIn[] = [];
  const meas: any[] = [];
  for (let i = 0; i < n; i++) {
    const s = slots[i];
    if (s && s.rotating && s.members && s.members.length) {
      const ms: any[] = [];
      const dims: FlDims[] = [];
      for (let m = 0; m < s.members.length; m++) {
        const r = frMeasureRow(s.members[m], ctx, -1, false);
        ms.push(r); dims.push(r.dims);
      }
      meas.push(ms[0]);
      col.push({ dims: ms[0].dims, slotH: flSlotHeight(dims) });
      ins.push({ place: FL_PLACE_ALWAYS, active: false });
    } else {
      const r = frMeasureRow(s, ctx, -1, true);
      meas.push(r);
      col.push({ dims: r.dims });
      const has = !!(s && s.alarm);
      ins.push({ place: has ? frPlaceOf(s) : FL_PLACE_ALWAYS, active: simulate && has, highlight: !!(has && (s.alarm.highlight || (s.alarm.sig2 && s.alarm.sig2.highlight))) });
    }
  }
  const act = flApplyAlarms(col, ins, minute, function(target: number, from: number): FlDims {
    let e = slots[from];
    if (e && e.rotating && e.members && e.members.length) { e = e.members[0]; }
    return frMeasureRow(e, ctx, meas[target].font, true).dims;
  });
  const placed = flLayoutColumn(act.map(function(a) { return { dims: a.dims, slotH: a.slotH }; }), pos);
  const items: FrItem[] = [];
  const state: FrState[] = [];
  for (let i = 0; i < n; i++) { state.push({ kind: 'off', by: -1 }); }
  for (let k = 0; k < act.length; k++) {
    const a = act[k];
    const slot = slots[a.src];
    let r = meas[a.src];
    if (a.from >= 0) {
      let e = slots[a.from];
      if (e && e.rotating && e.members && e.members.length) { e = e.members[0]; }
      r = frMeasureRow(e, ctx, meas[a.src].font, true);
    }
    const p = placed[k];
    const empty = !!r.fv.empty;
    items.push({ src: a.src, from: a.from, hidden: a.hidden, highlight: a.highlight,
      rotating: !!(slot && slot.rotating), empty: empty, fv: r.fv, font: r.font, headText: r.headText, headFont: r.headFont,
      placed: p, box: frBoxOf(p, pos, empty || a.hidden || !!r.fv.blank) });
    const kind = 'drawn';
    if (a.from >= 0) {
      state[a.from] = { kind: kind, by: -1 };
      state[a.src] = { kind: 'covered', by: a.from };
    } else {
      state[a.src] = { kind: kind, by: -1 };
    }
  }
  return { items: items, state: state };
}

// The highlight rectangle of an item (widget_layer.c highlight_rect): the value box, or the icon box of an icon-only
// widget, padded by FR_HL_PAD and kept inside the face without the tick strip. null when the item has no highlight
// on or draws nothing.
export function frHighlightBox(it: FrItem): FrBox | null {
  if (!it.highlight || it.empty || it.hidden || it.fv.blank) { return null; }
  const p = it.placed;
  let x = 0, y = 0, w = 0, h = 0;
  if (it.fv.value !== '' && p.valueW > 0) { x = p.valueX; y = p.valueY; w = p.valueW; h = p.valueH; }
  else if (p.iconW > 0) { x = p.iconX; y = p.iconY; w = p.iconW; h = p.iconH; }
  else { return null; }
  let x0 = x, y0 = y, x1 = x + w, y1 = y + h;
  if (p.hasHead && it.headText !== '') {   // the header is inside the box too (wl_highlight_rect)
    x0 = Math.min(x0, p.headX); y0 = Math.min(y0, p.headY);
    x1 = Math.max(x1, p.headX + p.headW); y1 = Math.max(y1, p.headY + p.headH);
  }
  x0 -= FR_HL_PAD; y0 -= FR_HL_PAD; x1 += FR_HL_PAD; y1 += FR_HL_PAD;
  if (x0 < FL_STRIP_W) { x0 = FL_STRIP_W; }
  if (y0 < FL_STRIP_W) { y0 = FL_STRIP_W; }
  if (x1 > FL_SCREEN_W - FL_STRIP_W) { x1 = FL_SCREEN_W - FL_STRIP_W; }
  if (y1 > FL_SCREEN_H - FL_STRIP_W) { y1 = FL_SCREEN_H - FL_STRIP_W; }
  return { x: x0, y: y0, w: x1 > x0 ? x1 - x0 : 0, h: y1 > y0 ? y1 - y0 : 0 };
}

// Whether the alarm border shows: simulating, and any (plain) row of the given lists has an alarm with the border
// signal in either signal set (the preview counts both sets as active). lists = the slot arrays of the three columns.
export function frBorderOn(lists: any[][], simulate: boolean): boolean {
  if (!simulate) { return false; }
  for (let l = 0; l < lists.length; l++) {
    for (let i = 0; i < lists[l].length; i++) {
      const s = lists[l][i];
      if (s && !s.rotating && s.alarm && (s.alarm.border || (s.alarm.sig2 && s.alarm.sig2.border))) { return true; }
    }
  }
  return false;
}

// Port of cf_in_band (clock_face_calc.c): is the pixel in the band of `depth` px along the edge of a w x h frame
// with corner radius r?
export function frInBand(w: number, h: number, r: number, x: number, y: number, depth: number): boolean {
  if (x < 0 || y < 0 || x >= w || y >= h) { return false; }
  let dx2 = 0, dy2 = 0;
  if (x < r) { dx2 = 2 * x + 1 - 2 * r; } else if (x >= w - r) { dx2 = 2 * x + 1 - 2 * (w - r); }
  if (y < r) { dy2 = 2 * y + 1 - 2 * r; } else if (y >= h - r) { dy2 = 2 * y + 1 - 2 * (h - r); }
  if (dx2 !== 0 && dy2 !== 0) {
    const d = dx2 * dx2 + dy2 * dy2, lo = 2 * r - 2 * depth;
    return d <= 4 * r * r && !(lo > 0 && d <= lo * lo);
  }
  let m = x;
  if (w - 1 - x < m) { m = w - 1 - x; }
  if (y < m) { m = y; }
  if (h - 1 - y < m) { m = h - 1 - y; }
  return m < depth;
}

// Port of cf_band_rects: the band as rectangles (runs of equal rows merged), the alarm border of clock_face.c.
export function frBandRects(w: number, h: number, r: number, depth: number): FrBox[] {
  const out: FrBox[] = [];
  let prev: number[] = [];
  let prevFirst = 0;
  for (let y = 0; y < h; y++) {
    const runs: number[] = [];
    for (let x = 0; x < w; x++) {
      if (frInBand(w, h, r, x, y, depth)) {
        if (runs.length > 0 && runs[runs.length - 1] === x) { runs[runs.length - 1] = x + 1; }
        else if (runs.length < 4) { runs.push(x); runs.push(x + 1); }
      }
    }
    let same = runs.length > 0 && runs.length === prev.length;
    for (let i = 0; same && i < runs.length; i++) { same = runs[i] === prev[i]; }
    if (same) {
      for (let i = 0; i < runs.length / 2; i++) { out[prevFirst + i].h++; }
      continue;
    }
    prevFirst = out.length;
    for (let i = 0; i < runs.length / 2; i++) { out.push({ x: runs[2 * i], y: y, w: runs[2 * i + 1] - runs[2 * i], h: 1 }); }
    prev = runs;
  }
  return out;
}

// Step through a list of n slots from idx by delta (-1 / +1), without wrapping; idx when it cannot move; -1 when
// the list is empty.
export function frStep(n: number, idx: number, delta: number): number {
  if (n <= 0) { return -1; }
  if (idx < 0 || idx >= n) { return delta < 0 ? n - 1 : 0; }
  const t = idx + delta;
  return (t < 0 || t >= n) ? idx : t;
}
// The slot to select after slot idx was removed from a list that now has n slots: the one that took its place,
// else the last; -1 when none are left.
export function frAfterRemove(n: number, idx: number): number {
  if (n <= 0) { return -1; }
  return idx < n ? idx : n - 1;
}
// END face_render
