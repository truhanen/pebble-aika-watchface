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

import { flEffectiveFont, FL_FONT_SIZE_DEFAULT, FL_LEFT, FL_RIGHT, FL_CENTER, FL_METRICS, FL_PLACE_ALWAYS, FL_PLACE_BLANK, FL_PLACE_HIDDEN, FL_PLACE_REPLACE,
  FL_EDGE_INSET, FL_STRIP_W, FL_SCREEN_W, FL_SCREEN_H, FL_UNIT_FONT, FL_UNIT_TOKEN_GAP,
  FL_GROUP_VSTACK, FL_GROUP_HSTACK,
  FlDims, FlItemIn, FlPlacedItem, FlAlarmIn, FlHMember, FlHStack,
  flApplyAlarms, flFractionLayout, flNativeIconH, flNativeIconW, flIconAloneH, flUnitFractionLayout, flHeaderHeight, flLayoutColumn, flSlotHeight,
  flTextHasDescender, flTextHasLetter, flTextRise, flTextLow, flPlaceH, flPlaceV, flHeaderX, flFirstPick, flGroupHeight, flVStackLayout, flHStackLayout, flHStackInkTops, flDelimText,
  FL_GFX_BAR, FL_GFX_GRAPH, flGfxResolveWidth, flGfxBarLength, flGfxBarThickness, flGfxScalePx, flGaugeGeo, flGfxGraphHeight, flGfxGraphTicksW, flGfxGraphTicksH, FL_GAUGE_BATTERY, FL_GAUGE_BAR } from './face_layout';
import { FaceValue, FaceUnitToken, faceValue, faceUnitValue } from './face_values';

// BEGIN face_render
export interface FrCtx {
  now: Date;
  opts: any;                                         // faceValue options (hour12, lang, ...)
  cat: any;                                          // the plugin catalogue (cat.lv = last values)
  defaultFont: number;                               // the list's default font (resolves font 31)
  measure: (text: string, font: number) => number;   // the width in watch px of text in a watch font
  headerText: (e: any) => string;                    // the header text of a plain row ('' = none)
  centre?: boolean;                                  // the list is the centre column (a graph defaults to 72 px wide there, 48 px at the edges)
  fuse?: (group: any) => any;                        // the plain plugin row an hstack of one source is fused into on the phone, or null (the widgetList's fuseHstackRow)
}
export interface FrBox { x: number; y: number; w: number; h: number; }
export interface FrItem {
  src: number;          // the slot the item sits in (the target slot for a replacer)
  from: number;         // the slot of the row drawn there when it is a replacer, else -1
  hidden: boolean;      // a Blank slot while its alarm is off: an outline only
  highlight: boolean;   // the alarm highlight is on (simulation)
  group: string;        // the group type of the slot ('' = a plain slot): rotate, vstack, hstack, first
  part: boolean;        // one drawn piece of a vstack / hstack slot: no tap area of its own (the slot's frame item has it)
  hitOnly: boolean;     // the frame of a vstack / hstack slot: it draws nothing itself (its parts do), it is the tap area and the group badge
  empty: boolean;       // draws nothing: an outline only
  warn?: boolean;       // a Swap on alarm (first) group with a member 2+ that has no alarm: it is never shown (the preview marks the slot)
  fv: FaceValue;
  font: number;         // the value font (31 resolved)
  headText: string;
  headFont: number;
  rvUnit?: boolean;     // its unit shows only on a shake (the preview hides it unless the shake is previewed)
  rvHead?: boolean;     // likewise its header
  placed: FlPlacedItem;
  box: FrBox;           // the slot rectangle: the tap area (the outline of an empty / blank slot)
}
// kind: 'drawn' | 'off' (Hidden / Replace while the alarm is off) | 'covered' (its
// slot shows the replacer `by`).
export interface FrState { kind: string; by: number; }
export interface FrWide { src: number; w: number; room: number; }   // an hstack wider than its column
export interface FrColumn { items: FrItem[]; state: FrState[]; wide: FrWide[]; }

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
// sizeOnly: the font only sets a size (a graph): its default is FL_FONT_SIZE_DEFAULT, not the column's (flEffectiveFont).
export function frEffectiveFont(e: any, ctx: FrCtx, sizeOnly?: boolean): number {
  const f = parseInt(e && e.font, 10);
  const stored = (!isNaN(f) && f >= 0 && f <= 16) ? f : 31;
  return flEffectiveFont(stored, (ctx.defaultFont >= 0 && ctx.defaultFont <= 16) ? ctx.defaultFont : FR_DEFAULT_FONT, !!sizeOnly);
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

// The box of a unit label (widgets.c WidgetUnit_measure): width, height, whether it is one inline line, whether that line has a descender.
function frUnitDims(fv: FaceValue, ctx: { measure: (text: string, font: number) => number }): { w: number; h: number; inline: boolean; desc: boolean } {
  if (fv.tokens) {
    const ue = frUnitExtent(fv.tokens, ctx);
    return { w: ue.w, h: ue.h, inline: false, desc: false };
  }
  if (fv.fraction) {
    const nw = ctx.measure(fv.fraction.num, FL_UNIT_FONT), dw = ctx.measure(fv.fraction.den, FL_UNIT_FONT);
    return { w: nw > dw ? nw : dw, h: flFractionLayout(FL_UNIT_FONT, fv.fraction.num).h, inline: false, desc: false };
  }
  return { w: ctx.measure(fv.unit, FL_UNIT_FONT), h: FL_METRICS[FL_UNIT_FONT].digitH, inline: true, desc: flTextHasDescender(fv.unit) };
}

// One plain row measured as widgets.c measure() + dims_of() do. fontOverride >= 0 measures it in that font (a
// replacer in the slot of the widget above); withHeader false = no header (members of a rotating group).
export function frMeasureRow(e: any, ctx: FrCtx, fontOverride: number, withHeader: boolean, bars?: boolean):
    { dims: FlDims; fv: FaceValue; font: number; headText: string; headFont: number; rvU: boolean; rvH: boolean } {
  if (e && Array.isArray(e.members)) { e = (ctx.fuse ? ctx.fuse(e) : null) || (e.members.length ? e.members[0] : null); }   // a fused hstack as a member: one plugin row
  const o: any = {};
  for (const k in ctx.opts) { if (Object.prototype.hasOwnProperty.call(ctx.opts, k)) { o[k] = ctx.opts[k]; } }
  o.defaultFont = ctx.defaultFont;
  let fv = faceValue(e, ctx.now, o, ctx.cat);
  const bar = bars !== false && frBarOf(e, fv);
  const font = fontOverride >= 0 ? fontOverride : ((bar || fv.iconOnly) ? FL_FONT_SIZE_DEFAULT : frEffectiveFont(e, ctx, bars !== false && frGraphOf(e, fv)));   // a graph's size-only font defaults to Leco 2XL 36; a bar and an icon alone have no font of their own (the icon beside a bar is Leco 2XL 36)
  if (bar) { fv = frBarValue(e, fv, font, ctx); }
  else if (bars !== false && frGraphOf(e, fv)) { fv = frGraphValue(fv, e, font, ctx); }   // the graph replaces the number; its unit stays
  const d: FlDims = { valueFont: font, valueW: 0, inkH: 0, iconW: 0, iconH: 0, unitInline: false, valueDesc: false,
    unitDesc: false, headH: 0, headW: 0 };
  if (!fv.iconOnly) {
    if (fv.value !== '' || fv.empty || fv.blank || fv.gauge) { d.inkH = fv.gauge ? fv.gauge.h : FL_METRICS[frFontNo(font)].digitH; }   // EMPTY reserves the font's ink height
    if (fv.blank) { d.valueW = ctx.measure('--', font); }   // a plugin with nothing: the extent of "--", nothing drawn
    if (fv.gauge) {
      d.valueW = fv.gauge.w;   // widgets.c bar_size; the row is the gauge's own height (a horizontal bar is only as tall as it is thick)
    } else if (fv.value !== '') {
      d.valueW = ctx.measure(fv.value, font);
      d.valueDesc = flTextHasDescender(fv.value);
      d.valueText = true;
      d.valueAsc = flTextHasLetter(fv.value);
      d.valueRise = flTextRise(font, fv.value);
      d.valueDrop = flTextLow(font, fv.value) > 0 ? flTextLow(font, fv.value) - FL_METRICS[frFontNo(font)].digitTop : 0;
    }
  }
  if (fv.tokens || fv.fraction || fv.unit !== '') {
    const ud = frUnitDims(fv, ctx);
    d.iconW = ud.w;
    d.iconH = ud.h;
    d.unitInline = ud.inline;
    d.unitDesc = ud.desc;
    if (fv.gauge && fv.gauge.graph) {   // beside a line graph the unit's baseline is its plot's bottom
      d.unitTop = true;
      d.unitLift = flGfxGraphTicksH(String(fv.gauge.graph.sides).indexOf('b') !== -1, false);
    }
  } else if (fv.icon) {
    if (fv.icon === 'plugin') {
      const px = fv.iconPx ? fv.iconPx : 23;
      d.iconW = fv.bmp ? fv.bmp.w : px; d.iconH = fv.bmp ? fv.bmp.h : px;   // the watch lays out the bitmap's own size
    } else {
      const sz = FR_ICON_SIZES[fv.icon] || [23, 23];
      d.iconH = fv.iconOnly ? flIconAloneH(e && typeof e.ih === 'number' ? e.ih : 0) : flNativeIconH(FL_METRICS[frFontNo(font)].digitH);   // alone: the row's Height (wl_icon_alone_h); else the icon follows the font (wl_native_icon_h)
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
  return { dims: d, fv: fv, font: font, headText: d.headH > 0 ? headText : '', headFont: headFont,
    rvU: !!(e && e.reveal && e.reveal.unit), rvH: !!(e && e.reveal && e.reveal.header) };
}

// Is a unit or header with the "Only when awake" option drawn in the preview? reveal_calc.c rv_decide: the global "Shake to show units &
// headers" switch off draws everything as always; on, an "Only when awake" part shows only while the shake is previewed. The layout
// reserves the room either way, so no widget moves.
export function frRevealShows(switchOn: boolean, onlyOnShake: boolean, shake: boolean): boolean {
  return !switchOn || !onlyOnShake || shake;
}

// Does the row show a line graph: a graph record on a plugin series read as a graph (shape 'g'), with points to draw (not an icon
// alone, not blank or empty).
function frGraphOf(e: any, fv: FaceValue): boolean {
  return !!(e && e.id === 'p' && e.gfx && e.gfx.kind === 'graph' && e.sel && e.sel.shape === 'g' && fv.series && !fv.iconOnly && !fv.blank && !fv.empty);
}
// The value of a graph row: the graph box (the plot: the stored or the column's default width x the digits' ink height + the floor band;
// plus the room of the tick sides that are on) and its points in place of the number (widgets.c graph_size); the unit stays (its baseline on the box's bottom).
function frGraphValue(fv: FaceValue, e: any, font: number, ctx: FrCtx): FaceValue {
  const o = frCopyFv(fv);
  const ink = FL_METRICS[frFontNo(font)].digitH;
  const w = flGfxResolveWidth(FL_GFX_GRAPH, typeof e.gfx.w === 'number' ? e.gfx.w : 0, ctx.centre === false ? 1 : 0);
  const s = fv.series as { pts: number[]; nowP: number; ticks: number[] };
  const sides: string = typeof e.gfx.sides === 'string' ? e.gfx.sides : 'lrb';   // the tick sides; KEEP IN SYNC with GRAPH_SIDES_DEFAULT (config_widget_dialog.ts)
  const on = (c: string): boolean => sides.indexOf(c) !== -1;
  o.gauge = { w: w + flGfxGraphTicksW(on('l'), on('r')), h: flGfxGraphHeight(ink) + flGfxGraphTicksH(on('b'), on('t')), horiz: true, battery: false, fillPx: 0,
    graph: { pts: s.pts, nowP: s.nowP, ticks: s.ticks, sides: sides } };
  o.value = '';
  return o;   // a line graph keeps its unit (the series' own, or a custom one), drawn beside it
}
// The range a bar of a row uses when it stores none (gfxDefaultRange in config_widget_dialog.ts), in the displayed unit.
function frGfxDefaultRange(e: any): number[] {
  const id = e && e.id;
  if (id === 10) { return [0, 10000]; }
  if (id === 12) { return [40, 180]; }
  if (id === 9 || id === 20 || id === 24 || id === 25) { return [0, 8]; }
  if (id === 21) { return [0, 10]; }
  return [0, 100];
}
// Does the row show a bar: it stores one and its reading is numeric (not an icon alone, not blank or empty).
function frBarOf(e: any, fv: FaceValue): boolean {
  return !!(e && e.gfx && e.gfx.kind === 'bar' && fv.numeric && !fv.iconOnly && !fv.blank && !fv.empty);
}
// The value of a bar row: the gauge (the box and the fill of the sample reading, scale + geometry as widgets.c draw_bar) in place
// of the number; a unit identifier shows nothing.
function frBarValue(e: any, fv: FaceValue, font: number, ctx: FrCtx): FaceValue {
  const o = frCopyFv(fv);
  const g = e.gfx;
  const horiz = g.horiz === true, battery = g.battery === true;
  // the bar's own length and thickness (`len`, `t`; 0 / absent = the default of its orientation), whatever the font (widgets.c bar_size)
  const len = flGfxBarLength(horiz, typeof g.len === 'number' ? g.len : 0, ctx.centre === false ? 1 : 0);
  const thick = flGfxBarThickness(horiz, typeof g.t === 'number' ? g.t : 0, len);
  const geo = flGaugeGeo(len, thick, !horiz, battery ? FL_GAUGE_BATTERY : FL_GAUGE_BAR);
  const def = frGfxDefaultRange(e);
  const mn = typeof g.min === 'number' ? g.min : def[0], mx = typeof g.max === 'number' ? g.max : def[1];
  const span = horiz ? geo.fill.w : geo.fill.h;
  const fillPx = typeof fv.reading === 'number' ? flGfxScalePx(Math.round(fv.reading * 1000), Math.round(mn * 1000), Math.round(mx * 1000), span) : 0;
  o.gauge = { w: horiz ? len : thick, h: horiz ? thick : len, horiz: horiz, battery: battery, fillPx: fillPx };   // the gauge's own box
  o.value = '';
  if (o.mode === 'unit') { o.unit = ''; o.fraction = undefined; o.tokens = undefined; o.mode = 'none'; }
  return o;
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

// The type of a group slot ('rotate' | 'vstack' | 'hstack' | 'first'), '' for a plain slot (a stored { rotating: true } is a rotate group).
export function frGroupType(s: any): string {
  if (!s || typeof s !== 'object') { return ''; }
  if (typeof s.group === 'string') { return (s.group === 'vstack' || s.group === 'hstack' || s.group === 'first') ? s.group : 'rotate'; }
  return s.rotating === true ? 'rotate' : '';
}

// The unit label of a drawn value ('' = no unit shown): a plain unit, a fraction or the multi-token label (gl_hstack_unit_once compares these).
export function frUnitLabel(fv: FaceValue): string {
  if (fv.mode !== 'unit') { return ''; }
  if (fv.tokens) { return fv.tokens.map(function(t) { return t.frac ? t.top + '/' + t.bot : t.top; }).join('\x1e'); }
  if (fv.fraction) { return fv.fraction.num + '/' + fv.fraction.den; }
  return fv.unit;
}

function frCopyFv(fv: FaceValue): FaceValue {
  const o: any = {};
  for (const k in fv) { if (Object.prototype.hasOwnProperty.call(fv, k)) { o[k] = (fv as any)[k]; } }
  return o;
}
// What a piece of a measured value draws: only its value text, or only its unit / icon.
function frValueOnly(fv: FaceValue): FaceValue {
  const o = frCopyFv(fv);
  o.unit = ''; o.icon = null; o.fraction = undefined; o.tokens = undefined; o.iconOnly = false; o.mode = 'none'; o.bmp = undefined;
  return o;
}
function frIconOnly(fv: FaceValue): FaceValue {
  const o = frCopyFv(fv);
  o.value = '';
  return o;
}
function frPlainFv(text: string): FaceValue {
  return { value: text, unit: '', icon: null, sample: false, iconOnly: false, mode: 'none' };
}

function frNoBox(): FlPlacedItem {
  return { slotTop: 0, slotH: 0, valueX: 0, valueY: 0, valueW: 0, valueH: 0, iconX: 0, iconY: 0, iconW: 0, iconH: 0,
    hasHead: false, headX: 0, headY: 0, headW: 0, headH: 0 };
}

// place_member of widget_layer.c: one measured row in the slot rectangle (slotTop, h) of a vstack.
function frPlaceMember(d: FlDims, pos: number, slotTop: number, h: number): FlPlacedItem {
  const hp = flPlaceH(pos, FL_SCREEN_W, FL_STRIP_W, d.valueW, d.iconW);
  const vp = flPlaceV(d, h);
  const hasHead = d.headH > 0;
  return { slotTop: slotTop, slotH: h, valueX: hp.valueX, valueY: slotTop + vp.inkTop, valueW: d.valueW, valueH: d.inkH,
    iconX: hp.iconX, iconY: slotTop + vp.iconTop, iconW: d.iconW, iconH: d.iconH,
    hasHead: hasHead, headX: hasHead ? flHeaderX(pos, FL_SCREEN_W, FL_STRIP_W, d.headW, d.valueW, d.iconW, hp) : 0,
    headY: slotTop + vp.headTop, headW: d.headW, headH: d.headH };
}

interface FrHStackB { rs: any[]; dims: FlDims[]; hl: FlHStack; delim: string; delimW: number; front: boolean; gfv: FaceValue | null; }
// resolve_hstack of widget_layer.c: member 0's icon in front (a graphical one), the units after their values or once at the end,
// every member in member 0's header room.
function frResolveHStack(s: any, mem: any[], ctx: FrCtx): FrHStackB {
  const rs: any[] = [];
  const gm: FlHMember[] = [];
  // A custom unit on the LAST member: ONE unit text at the end, the members' own units hidden; it takes member 0's icon box.
  const lastM = mem.length > 0 ? mem[mem.length - 1] : null;
  const gut = (lastM && typeof lastM.unitText === 'string' && lastM.unitText !== '' && lastM.ident === 'unit' && !(lastM.gfx && lastM.gfx.kind === 'bar')) ? lastM.unitText : '';
  const gfv = gut !== '' ? faceUnitValue(gut) : null;
  const gdim = gfv ? frUnitDims(gfv, ctx) : null;
  for (let k = 0; k < mem.length; k++) {
    const r = frMeasureRow(mem[k], ctx, -1, k === 0, false);   // a Side by side member always shows its number
    const d = r.dims;
    if (gdim) {
      gm.push({ valueW: d.valueW, unit: gut, unitW: gdim.w, iconW: 0 });
      d.iconW = k === 0 ? gdim.w : 0; d.iconH = k === 0 ? gdim.h : 0; d.unitInline = k === 0 && gdim.inline; d.unitDesc = k === 0 && gdim.desc;
      if (k > 0) { d.headH = rs[0].dims.headH; d.headW = 0; }
      rs.push(r);
      continue;
    }
    const label = d.iconW > 0 ? frUnitLabel(r.fv) : '';
    const isUnit = label !== '';
    gm.push({ valueW: d.valueW, unit: label, unitW: isUnit ? d.iconW : 0, iconW: (k === 0 && !isUnit) ? d.iconW : 0 });
    if (k > 0 && !isUnit) { d.iconW = 0; d.iconH = 0; d.unitInline = false; d.unitDesc = false; }   // only member 0 has an icon in the row
    if (k > 0) { d.headH = rs[0].dims.headH; d.headW = 0; }
    rs.push(r);
  }
  const f0 = rs[0].font;
  const delim = flDelimText(parseInt(s.delim, 10) || 0, f0);
  const delimW = delim === '' ? 0 : ctx.measure(delim, f0);
  const dims: FlDims[] = [];
  for (let k = 0; k < rs.length; k++) { dims.push(rs[k].dims); }
  return { rs: rs, dims: dims, hl: flHStackLayout(gm, delimW), delim: delim, delimW: delimW, front: gm[0].iconW > 0, gfv: gfv };
}

// The x extent of the pieces of a stack slot -> the slot's tap rectangle.
function frUnionBox(ps: FlPlacedItem[], slotTop: number, slotH: number): FrBox {
  let x0 = 10000, x1 = -10000;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.valueW > 0) { x0 = Math.min(x0, p.valueX); x1 = Math.max(x1, p.valueX + p.valueW); }
    if (p.iconW > 0) { x0 = Math.min(x0, p.iconX); x1 = Math.max(x1, p.iconX + p.iconW); }
    if (p.hasHead) { x0 = Math.min(x0, p.headX); x1 = Math.max(x1, p.headX + p.headW); }
  }
  if (x1 < x0) { x0 = FL_SCREEN_W / 2 - FR_MIN_OUTLINE_W / 2; x1 = x0 + FR_MIN_OUTLINE_W; }
  return { x: x0, y: slotTop, w: x1 - x0, h: slotH };
}

function frAlarmHl(m: any): boolean { return !!(m && m.alarm && (m.alarm.highlight || (m.alarm.sig2 && m.alarm.sig2.highlight))); }

// The room an hstack has in a column of the preview: the centre column the width between the strips, a side column up to the
// middle of the screen (what the hands and the neighbouring column leave).
export function frColumnRoom(pos: number): number {
  const edge = FL_STRIP_W + FL_EDGE_INSET;
  return pos === FL_CENTER ? FL_SCREEN_W - 2 * edge : Math.floor(FL_SCREEN_W / 2) - edge;
}

// Build one column. slots = the list's slots (api.slots()); pos = FL_LEFT / FL_RIGHT / FL_CENTER; simulate = every
// alarm counts as active; minute = the minute of the day (unused). A group draws as on the watch: rotate its first member,
// first its first member (while simulating, the first member with an alarm of the others), vstack the rows with their own
// headers, hstack the row of values (an hstack of one source: the one fused plugin row the phone makes of it).
export function frBuildColumn(slots: any[], pos: number, ctx: FrCtx, simulate: boolean, minute: number): FrColumn {
  const n = slots.length;
  const col: FlItemIn[] = [];
  const ins: FlAlarmIn[] = [];
  const bs: any[] = [];
  for (let i = 0; i < n; i++) {
    let s = slots[i];
    let type = frGroupType(s);
    if (type === 'hstack' && ctx.fuse) { const f = ctx.fuse(s); if (f) { s = f; type = ''; } }
    if (type !== '' && !(Array.isArray(s.members) && s.members.length)) { s = { id: 0, ident: 'icon', font: 31 }; type = ''; }
    let lead: any = s;
    if (type === '') {
      const r = frMeasureRow(s, ctx, -1, true);
      bs.push({ type: '', r: r });
      col.push({ dims: r.dims });
    } else if (type === 'rotate' || type === 'first') {
      const rs: any[] = [], dims: FlDims[] = [], act: boolean[] = [];
      for (let m = 0; m < s.members.length; m++) {
        const r = frMeasureRow(s.members[m], ctx, -1, true);
        rs.push(r); dims.push(r.dims);
        act.push(simulate && !!s.members[m].alarm);
      }
      const shown = type === 'first' ? flFirstPick(act, 0) : 0;
      lead = s.members[shown];
      let warn = false;
      if (type === 'first') { for (let m = 1; m < s.members.length; m++) { if (!s.members[m].alarm) { warn = true; } } }
      bs.push({ type: type, r: rs[shown], warn: warn });
      col.push({ dims: rs[shown].dims, slotH: flSlotHeight(dims) });
    } else if (type === 'vstack') {
      const rs: any[] = [], dims: FlDims[] = [];
      for (let m = 0; m < s.members.length; m++) { const r = frMeasureRow(s.members[m], ctx, -1, true); r.dims.stack = true; rs.push(r); dims.push(r.dims); }
      lead = s.members[0];
      bs.push({ type: type, rs: rs, mem: s.members, dims: dims });
      col.push({ dims: rs[0].dims, slotH: flGroupHeight(FL_GROUP_VSTACK, dims) });
    } else {
      const hb = frResolveHStack(s, s.members, ctx);
      lead = s.members[0];
      bs.push({ type: type, hb: hb, mem: s.members });
      col.push({ dims: hb.rs[0].dims, slotH: flGroupHeight(FL_GROUP_HSTACK, hb.dims) });
    }
    const has = !!(lead && lead.alarm);
    ins.push({ place: has ? frPlaceOf(lead) : FL_PLACE_ALWAYS, active: simulate && has, highlight: !!(has && frAlarmHl(lead)) });
  }
  const act = flApplyAlarms(col, ins);
  const placed = flLayoutColumn(act.map(function(a) { return { dims: a.dims, slotH: a.slotH }; }), pos);
  const items: FrItem[] = [];
  const state: FrState[] = [];
  const wide: FrWide[] = [];
  for (let i = 0; i < n; i++) { state.push({ kind: 'off', by: -1 }); }
  for (let k = 0; k < act.length; k++) {
    const a = act[k];
    const b = bs[a.src];
    const p = placed[k];
    state[a.src] = { kind: 'drawn', by: -1 };
    if (b.type === '' || b.type === 'rotate' || b.type === 'first') {
      const r = b.r;
      const empty = !!r.fv.empty;
      items.push({ src: a.src, from: a.from, hidden: a.hidden, highlight: a.highlight, group: b.type, part: false, hitOnly: false, empty: empty, warn: !!b.warn,
        fv: r.fv, font: r.font, headText: r.headText, headFont: r.headFont, rvUnit: r.rvU, rvHead: r.rvH, placed: p, box: frBoxOf(p, pos, empty || a.hidden || !!r.fv.blank) });
      continue;
    }
    const parts: FrItem[] = [];
    const boxes: FlPlacedItem[] = [];
    const piece = function(fv: FaceValue, font: number, pl: FlPlacedItem, hl: boolean, head: string, headFont: number, rvU?: boolean, rvH?: boolean): void {
      boxes.push(pl);
      parts.push({ src: a.src, from: -1, hidden: false, highlight: hl, group: b.type, part: true, hitOnly: false, empty: false, fv: fv, font: font,
        headText: head, headFont: headFont, rvUnit: !!rvU, rvHead: !!rvH, placed: pl, box: { x: 0, y: 0, w: 0, h: 0 } });
    };
    if (b.type === 'vstack') {
      const vs = flVStackLayout(b.dims);
      for (let m = 0; m < b.rs.length; m++) {
        const r = b.rs[m];
        const pl = frPlaceMember(r.dims, pos, p.slotTop + vs.top[m], vs.height[m]);
        piece(r.fv, r.font, pl, a.highlight || (simulate && frAlarmHl(b.mem[m])), r.headText, r.headFont, r.rvU, r.rvH);
      }
    } else {
      const hb: FrHStackB = b.hb;
      const hl = hb.hl;
      const x0 = flPlaceH(pos, FL_SCREEN_W, FL_STRIP_W, hl.totalW, 0).valueX;
      const hp = flPlaceH(pos, FL_SCREEN_W, FL_STRIP_W, hl.totalW, 0);
      const f0 = hb.rs[0].font;
      const bl = flHStackInkTops(hb.dims, p.slotH);   // every value on one baseline
      const delimH = FL_METRICS[frFontNo(f0)].digitH;
      const vpOf = function(m: number): { inkTop: number; iconTop: number; headTop: number } {
        const v = flPlaceV(hb.rs[m].dims, p.slotH), sh = bl.inkTop[m] - v.inkTop;
        return { inkTop: v.inkTop + sh, iconTop: v.iconTop + sh, headTop: v.headTop + sh };
      };
      for (let m = 0; m < hb.rs.length; m++) {
        const r = hb.rs[m];
        const vp = vpOf(m);
        const hlOn = simulate && frAlarmHl(b.mem[m]);
        const pl = frNoBox();
        pl.slotTop = p.slotTop; pl.slotH = p.slotH;
        pl.valueX = x0 + hl.valueX[m]; pl.valueY = p.slotTop + vp.inkTop; pl.valueW = r.dims.valueW; pl.valueH = r.dims.inkH;
        if (m === 0 && r.dims.headH > 0 && r.headText !== '') {
          pl.hasHead = true; pl.headW = r.dims.headW; pl.headH = r.dims.headH;
          pl.headX = flHeaderX(pos, FL_SCREEN_W, FL_STRIP_W, r.dims.headW, hl.totalW, 0, hp);
          pl.headY = p.slotTop + vp.headTop;
        }
        if (r.fv.value !== '' || pl.hasHead) { piece(frValueOnly(r.fv), r.font, pl, hlOn, m === 0 ? r.headText : '', r.headFont, false, m === 0 && r.rvH); }
        let ix = -1;
        if (m === 0 && hb.front) { ix = hl.iconX; } else if (!hl.unitOnce && r.dims.iconW > 0) { ix = hl.unitX[m]; }
        if (ix >= 0 && r.dims.iconW > 0) {
          const ic = frNoBox();
          ic.slotTop = p.slotTop; ic.slotH = p.slotH;
          ic.iconX = x0 + ix; ic.iconY = p.slotTop + vp.iconTop; ic.iconW = r.dims.iconW; ic.iconH = r.dims.iconH;
          piece(frIconOnly(r.fv), r.font, ic, hlOn, '', 0, r.rvU, false);
        }
        if (m < hb.rs.length - 1 && hb.delimW > 0) {   // the delimiter after it, on the same baseline
          const dp = frNoBox();
          dp.slotTop = p.slotTop; dp.slotH = p.slotH;
          dp.valueX = x0 + hl.delimX[m]; dp.valueY = p.slotTop + bl.base - delimH; dp.valueW = hb.delimW; dp.valueH = delimH;
          piece(frPlainFv(hb.delim), f0, dp, false, '', 0);
        }
      }
      if (hl.unitOnce && hb.rs[0].dims.iconW > 0) {   // the shared unit, drawn by member 0
        const r0 = hb.rs[0];
        const vp = vpOf(0);
        const ic = frNoBox();
        ic.slotTop = p.slotTop; ic.slotH = p.slotH;
        ic.iconX = x0 + hl.onceX; ic.iconY = p.slotTop + vp.iconTop; ic.iconW = r0.dims.iconW; ic.iconH = r0.dims.iconH;
        piece(frIconOnly(hb.gfv ? hb.gfv : r0.fv), r0.font, ic, false, '', 0, r0.rvU, false);
      }
      const room = frColumnRoom(pos);
      if (hl.totalW > room) { wide.push({ src: a.src, w: hl.totalW, room: room }); }
    }
    const box = a.hidden ? frBoxOf(frNoBox(), pos, true) : frUnionBox(boxes, p.slotTop, p.slotH);
    if (a.hidden) { box.y = p.slotTop; box.h = p.slotH; }
    items.push({ src: a.src, from: -1, hidden: a.hidden, highlight: false, group: b.type, part: false, hitOnly: true, empty: false, fv: frPlainFv(''), font: 0,
      headText: '', headFont: 0, placed: p, box: box });
    if (!a.hidden) { for (let q = 0; q < parts.length; q++) { items.push(parts[q]); } }
  }
  return { items: items, state: state, wide: wide };
}

// The highlight rectangle of an item (widget_layer.c highlight_rect): the value box, or the icon box of an icon-only
// widget, padded by FR_HL_PAD and kept inside the face without the tick strip. null when the item has no highlight
// on or draws nothing.
export function frHighlightBox(it: FrItem): FrBox | null {
  if (!it.highlight || it.empty || it.hidden || it.fv.blank) { return null; }
  const p = it.placed;
  let x = 0, y = 0, w = 0, h = 0;
  if ((it.fv.value !== '' || it.fv.gauge) && p.valueW > 0) { x = p.valueX; y = p.valueY; w = p.valueW; h = p.valueH; }
  else if (p.iconW > 0) { x = p.iconX; y = p.iconY; w = p.iconW; h = p.iconH; }
  else { return null; }
  let x0 = x - FR_HL_PAD, y0 = y - FR_HL_PAD, x1 = x + w + FR_HL_PAD, y1 = y + h + FR_HL_PAD;
  if (x0 < FL_STRIP_W) { x0 = FL_STRIP_W; }
  if (y0 < FL_STRIP_W) { y0 = FL_STRIP_W; }
  if (x1 > FL_SCREEN_W - FL_STRIP_W) { x1 = FL_SCREEN_W - FL_STRIP_W; }
  if (y1 > FL_SCREEN_H - FL_STRIP_W) { y1 = FL_SCREEN_H - FL_STRIP_W; }
  return { x: x0, y: y0, w: x1 > x0 ? x1 - x0 : 0, h: y1 > y0 ? y1 - y0 : 0 };
}

// Whether the alarm border shows: simulating, and any row (or group member) of the given lists has an alarm with the border
// signal in either signal set (the preview counts both sets as active). lists = the slot arrays of the three columns.
export function frBorderOn(lists: any[][], simulate: boolean): boolean {
  if (!simulate) { return false; }
  for (let l = 0; l < lists.length; l++) {
    for (let i = 0; i < lists[l].length; i++) {
      const s = lists[l][i];
      const rows: any[] = (s && Array.isArray(s.members)) ? s.members : [s];
      for (let m = 0; m < rows.length; m++) {
        const e = rows[m];
        if (e && e.alarm && (e.alarm.border || (e.alarm.sig2 && e.alarm.sig2.border))) { return true; }
      }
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
// Where a row moved from index idx of another column lands in a column of nTarget rows (◀ ▶): the same index, at most the end.
// The rows of the target at or below it move down; nothing is swapped and no Empty is left behind in the source.
export function frMoveTarget(nTarget: number, idx: number): number {
  if (nTarget <= 0 || idx <= 0) { return 0; }
  return idx < nTarget ? idx : nTarget;
}
// END face_render
