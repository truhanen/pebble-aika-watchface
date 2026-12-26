// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* Clay custom component "widgetFace": a face-shaped preview (Aika's 200x228 screen) of the three widget
   lists, where the widgets are chosen, ordered, added and removed. The three `widgetList` components
   (config_widget_list.ts, option `face: true`) keep the lists and the picker dialog and register an api on
   window.__aikaWl[pos] ('left' | 'right' | 'center'); this component only draws and dispatches:
     - the stage: one SVG, 200x228 watch px (scaled to the page width, at most 1.25x), the widgets placed by the ported
       watch layout (face_layout.ts) with what they show (face_values.ts: the phone clock, the last plugin
       values, samples for the watch-only readings), text widths measured with stand-in browser fonts
       (face_render.ts holds the pure model: dims, alarm placement, which slots are drawn);
     - tapping a widget selects it; the panel below shows its summary row (the widgetList's own markup, via
       api.renderPanel; tapping it opens the dialog) with ▲ ▼ ✕ on the same line. Hidden / Replace widgets
       are drawn (so tappable) with "Show as if alarms are on"; the ones that do not fit overlap (as on the watch, which never drops a slot);
     - "+ Left / Center / Right" under the stage append an Empty slot and open the dialog.
   The foreground / background follow the Colors section (SettingColorTime / SettingColorBG). The component
   has no messageKey, so nothing of it reaches the save payload.
   render() takes everything it draws from one `state` object ({simulate}: every alarm counts as active).
   Like widgetList it is serialised by Clay with toSource(): EVERY function must be self-contained. The
   BEGIN / END blocks below are copies of face_layout.ts, face_values.ts and face_render.ts made by
   scripts/inline_widget_dialog.py (tests/face_inline_sync.test.js); edit those modules, not the copies. */

function widgetFaceInitialize(this: any, _minified: any, clayConfig: any): void {
  const self = this;
  const root: HTMLElement = self.$element[0];
  const doc: Document = root.ownerDocument;
  const win: any = doc.defaultView;

  // BEGIN face_layout
  const FL_SCREEN_W = 200;      // Pebble Time 2 (emery)
  const FL_SCREEN_H = 228;
  const FL_STRIP_W = 5;         // CF_STRIP_W (clock_face_calc.h)
  const FL_ICON_GAP = 3;        // WL_ICON_GAP
  const FL_EDGE_INSET = 2;
  const FL_FRACTION_GAP = 1;
  const FL_HEAD_GAP = 2;
  const FL_ICON_H = 23;        // WL_ICON_H: the designed height of the native icons
  const FL_NATIVE_ICON_MIN_H = 12;   // WL_NATIVE_ICON_MIN_H
  const FL_NATIVE_ICON_MAX_H = 46;   // WL_NATIVE_ICON_MAX_H
  const FL_TICK_DEPTH = 5;
  const FL_TICK_SHADOW = 2;
  const FL_UNIT_FONT = 0;       // GOTHIC_14, the font of every inline unit
  const FL_LEFT = 0;            // WlPosition
  const FL_RIGHT = 1;
  const FL_CENTER = 2;
  // Alarm placements (alarm_calc.h ALARM_PLACE_*) and AlarmPlace kinds (alarm_place.h ApKind).
  const FL_PLACE_ALWAYS = 0x00;
  const FL_PLACE_BLANK = 0x04;
  const FL_PLACE_HIDDEN = 0x10;
  const FL_PLACE_REPLACE = 0x14;
  const FL_AP_NONE = 0;
  const FL_AP_BLANK = 1;
  const FL_AP_OWN = 2;

  // Copy of WIDGET_FONT_METRICS in src/c/widget_font_metrics.h (without the glyph coverage strings; digitW = digit_w, the widest digit advance; asc = rows letters rise above the digits; accTop = top ink row of the accented letters); synced by
  // tests/face_layout_metrics.test.js. Index = widget font number.
  const FL_METRICS = [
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
  interface FlDims {
    valueFont: number; valueW: number; inkH: number; iconW: number; iconH: number;
    unitInline: boolean; valueDesc: boolean; unitDesc: boolean; headH: number; headW: number; valueAsc?: boolean; valueRise?: number; valueDrop?: number;
    valueText?: boolean;   // WlItemDims.value_text: the value is text in valueFont (a header sits at the font's tallest row above it)
    stack?: boolean;       // WlItemDims.stack: a Stacked member, its extent from the font metrics alone
    unitTop?: boolean;   // the icon / unit box is on the value box's bottom, its baseline the box's (a line graph's unit)
    unitLift?: number;   // unitTop: rows the unit's baseline stands above that bottom (the time ticks under a graph's plot)
  }
  interface FlItemIn { dims: FlDims; slotH?: number; }
  interface FlPlacedItem {
    slotTop: number; slotH: number;
    valueX: number; valueY: number; valueW: number; valueH: number;
    iconX: number; iconY: number; iconW: number; iconH: number;
    hasHead: boolean; headX: number; headY: number; headW: number; headH: number;
  }
  interface FlAlarmIn { place: number; active: boolean; highlight?: boolean; }
  interface FlAlarmOut { kind: number; }
  interface FlActive { dims: FlDims; slotH: number; hidden: boolean; highlight: boolean; src: number; from: number; }

  // C integer division (truncates towards zero).
  function flDiv(a: number, b: number): number {
    return a < 0 ? -Math.floor(-a / b) : Math.floor(a / b);
  }

  function flMetrics(font: number): any {
    if (font < 0 || font >= FL_METRICS.length) { font = 0; }
    return FL_METRICS[font];
  }

  // wl_center_offset: floor of (outer - inner) / 2, also negative when inner is the larger.
  function flCenterOffset(outerH: number, innerH: number): number {
    const d = outerH - innerH;
    return d >= 0 ? Math.floor(d / 2) : -Math.floor((-d + 1) / 2);
  }

  function flBoxTopForInk(font: number, inkTop: number): number {
    return inkTop - flMetrics(font).digitTop;
  }

  function flInlineUnitInkTop(valueFont: number, valueInkTop: number, unitFont: number): number {
    const v = flMetrics(valueFont), u = flMetrics(unitFont);
    const valueBoxTop = flBoxTopForInk(valueFont, valueInkTop);
    const unitBoxTop = valueBoxTop + v.base - u.base;
    return unitBoxTop + u.digitTop;
  }

  // wl_column_bounds -> { top, bottom }
  function flColumnBounds(screenH: number, stripW: number): { top: number; bottom: number } {
    let t = stripW + FL_EDGE_INSET;
    if (t < FL_TICK_DEPTH + FL_TICK_SHADOW) { t = FL_TICK_DEPTH + FL_TICK_SHADOW; }
    return { top: t, bottom: screenH - t };
  }

  // wl_text_has_letter: an ASCII letter (rises asc rows above the digit ink top).
  function flTextHasLetter(text: string): boolean {
    return /[A-Za-z]/.test(text);
  }
  function flTextHasDescender(text: string): boolean {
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
  function flTextLow(font: number, text: string): number {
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
  const FL_NO_INK = 1000;
  function flTextAccentTop(font: number, text: string): number {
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
  function flTextRise(font: number, text: string): number {
    const m = flMetrics(font);
    let r = flTextHasLetter(text) ? m.asc : 0;
    const a = flTextAccentTop(font, text);
    if (a !== FL_NO_INK && m.digitTop - a > r) { r = m.digitTop - a; }
    return r;
  }

  // True if no glyph of text rises above the x-height (text_is_short in the C).
  function flTextIsShort(text: string): boolean {
    const ok = 'acemnorsuvwxzgpqy .,-_=+:;~';
    for (let i = 0; i < text.length; i++) {
      if (ok.indexOf(text.charAt(i)) < 0) { return false; }
    }
    return true;
  }

  // The height of a native icon beside a value (or alone) in a widget whose font has digits digitH high: the digit ink
  // height, 12..46 (= wl_native_icon_h); and a dimension designed for the 23 px icon scaled to height h (= wl_native_icon_w).
  function flNativeIconH(digitH: number): number {
    return digitH < FL_NATIVE_ICON_MIN_H ? FL_NATIVE_ICON_MIN_H : (digitH > FL_NATIVE_ICON_MAX_H ? FL_NATIVE_ICON_MAX_H : digitH);
  }
  // The font a row is drawn in (= wl_effective_font): a stored font (0..16) is its own; the position default (31) is the column's default
  // font, except for a row whose font only sets a SIZE (an icon alone, a bar, a line graph), which takes FL_FONT_SIZE_DEFAULT everywhere.
  const FL_FONT_SIZE_DEFAULT = 12;   // WL_FONT_SIZE_DEFAULT: Leco 2XL 36, digits 25 px high
  function flEffectiveFont(stored: number, columnDefault: number, sizeOnly: boolean): number {
    return stored !== 31 ? stored : (sizeOnly ? FL_FONT_SIZE_DEFAULT : columnDefault);
  }
  // wl_icon_alone_h: an icon shown alone: the row's Height (0 = the default 25), clamped to the native icon range 12..46.
  function flIconAloneH(stored: number): number {
    return stored <= 0 ? FL_ICON_DEFAULT_H : flNativeIconH(stored);
  }
  function flNativeIconW(base: number, h: number): number {
    const v = flDiv(base * h + flDiv(FL_ICON_H, 2), FL_ICON_H);
    return v < 1 ? 1 : v;
  }

  // wl_font_top / wl_font_rise / wl_font_depth: the font's tallest ink row (letters and digits, accents not counted), its rise above the
  // lower-case line (xTop) and the descenders' depth below the baseline. Spacing comes from these alone, never from the text.
  function flFontTop(font: number): number {
    const m = flMetrics(font);
    const t = m.digitTop - m.asc;
    return m.capTop < t ? m.capTop : t;
  }
  function flFontRise(font: number): number {
    const r = flMetrics(font).xTop - flFontTop(font);
    return r > 0 ? r : 0;
  }
  function flFontDepth(font: number): number {
    const d = flMetrics(font).descBottom - flMetrics(font).base;
    return d > 0 ? d : 0;
  }
  const FL_SHADOW_ROOM = 2;   // WL_SHADOW_ROOM
  // wl_line_gap: from the upper line's baseline to the lower line's lower-case line.
  function flLineGap(upperFont: number, lowerFont: number, shadow: number): number {
    return flFontDepth(upperFont) + flFontRise(lowerFont) + shadow;
  }

  // wl_header_rise: rows the letters rise above the capital tops (lower-case ascenders taller than the capitals); from the font alone.
  function flHeaderRise(font: number, text: string): number {
    if (!text) { return 0; }
    const r = flMetrics(font).capTop - flFontTop(font);
    return r > 0 ? r : 0;
  }

  function flHeaderHeight(font: number, text: string): number {
    if (!text) { return 0; }
    return flMetrics(font).base - flFontTop(font) + flFontDepth(font);
  }

  function flHeaderBaseline(font: number, text: string): number {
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
  function flItemExtent(d: FlDims): { top: number; bottom: number } {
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

  function flItemHeight(d: FlDims): number {
    const e = flItemExtent(d);
    return e.bottom - e.top;
  }

  // wl_place_v -> { inkTop, iconTop, headTop } relative to the slot top.
  function flPlaceV(d: FlDims, slotH: number): { inkTop: number; iconTop: number; headTop: number } {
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
  function flColumnLayout(heights: number[], top: number, bottom: number): number[] {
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
  function flPlaceH(pos: number, screenW: number, stripW: number, valueW: number, iconW: number): { valueX: number; iconX: number } {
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
  function flHeaderX(pos: number, screenW: number, stripW: number, headW: number, valueW: number, iconW: number,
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
  function flSplitFraction(label: string): { ok: boolean; num: string; den: string } {
    const i = label.indexOf('/');
    if (i < 0) { return { ok: false, num: label, den: '' }; }
    const num = label.substring(0, i), den = label.substring(i + 1);
    if (den !== '' && num !== '') { return { ok: true, num: num, den: den }; }
    return { ok: false, num: label, den: '' };
  }

  // wl_fraction_layout in unit font `font` -> { h, numBase, ruleY, denTop }
  function flFractionLayout(font: number, num: string): { h: number; numBase: number; ruleY: number; denTop: number } {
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
  const FL_UNIT_SEP = '\x1e';
  const FL_UNIT_MAX_TOKENS = 4;
  const FL_UNIT_TOKEN_GAP = 3;
  interface FlUnitToken { top: string; bot: string; frac: boolean; }
  function flUnitTokens(label: string, max?: number): FlUnitToken[] {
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
  function flUnitFractionLayout(font: number, toks: FlUnitToken[]): { h: number; numBase: number; ruleY: number; denTop: number } {
    let nums = '';
    toks.forEach((t) => { if (t.frac) { nums += t.top; } });
    return flFractionLayout(font, nums);
  }

  // The height a rotating slot reserves: the tallest of its members' dims (resolve_slot in widget_layer.c).
  function flSlotHeight(members: FlDims[]): number {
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
  function flLayoutColumn(items: FlItemIn[], pos: number, screenW?: number, screenH?: number, stripW?: number): FlPlacedItem[] {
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
  function flAlarmPlaceResolve(ins: FlAlarmIn[]): FlAlarmOut[] {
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
  function flApplyAlarms(col: FlItemIn[], ins: FlAlarmIn[]): FlActive[] {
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
  const FL_GROUP_ROTATE = 0;    // WL_GROUP_*
  const FL_GROUP_VSTACK = 1;
  const FL_GROUP_HSTACK = 2;
  const FL_GROUP_FIRST = 3;
  const FL_VSTACK_GAP = FL_SHADOW_ROOM;   // GL_VSTACK_GAP: the 2 px of the upper value's shadow; the members' font-metric extents carry the rest
  const FL_DELIM_PAD = 0;       // GL_DELIM_PAD
  const FL_MAX_MEMBERS = 6;
  const FL_DELIM_COUNT = 8;

  // gl_group_height: the tallest member (rotate, hstack, first, unknown) or the sum plus the gaps (vstack). Each member's
  // dims carry its OWN header (headH 0 = none: no header room).
  function flGroupHeight(type: number, members: FlDims[]): number {
    let h = 0;
    const n = members.length > FL_MAX_MEMBERS ? FL_MAX_MEMBERS : members.length;
    for (let i = 0; i < n; i++) {
      const mh = flItemHeight(members[i]);
      if (type === FL_GROUP_VSTACK) { h += mh + (i > 0 ? FL_VSTACK_GAP : 0); } else if (mh > h) { h = mh; }
    }
    return h;
  }

  // gl_vstack_layout: slot-relative top and height of each member's row.
  function flVStackLayout(members: FlDims[]): { top: number[]; height: number[]; total: number } {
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
  function flHStackInkTops(members: FlDims[], slotH: number): { inkTop: number[]; base: number } {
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
  interface FlHMember { valueW: number; unitW: number; unit: string; iconW: number; }
  interface FlHStack { iconX: number; valueX: number[]; unitX: number[]; delimX: number[]; onceX: number; unitOnce: boolean; totalW: number; }

  // gl_hstack_unit_once: every member has the same non-empty unit (at least two members).
  function flHStackUnitOnce(members: FlHMember[]): boolean {
    const n = members.length;
    if (n < 2 || n > FL_MAX_MEMBERS) { return false; }
    for (let i = 0; i < n; i++) {
      if (!members[i].unit) { return false; }
      if (i > 0 && members[i].unit !== members[0].unit) { return false; }
    }
    return true;
  }

  // gl_hstack_layout: [icon of member 0, gap] value0 [gap unit0] delim value1 [unit1] ... [gap shared unit]; x from the row's left.
  function flHStackLayout(members0: FlHMember[], delimW: number): FlHStack {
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
  function flFirstPick(active: boolean[], rotation: number): number {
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
  const FL_DELIM_UTF8 = ['/', ' ', '\u2013', '|', '\u00b7', ':', ',', '\u2026'];
  const FL_DELIM_ASCII = ['/', ' ', '-', '|', '.', ':', ',', '...'];
  function flDelimText(idx: number, font: number): string {
    if (idx < 0 || idx >= FL_DELIM_COUNT) { idx = 0; }
    if (FL_DELIM_UTF8[idx].charCodeAt(0) < 0x80) { return FL_DELIM_UTF8[idx]; }
    return FL_DELIM_ASCII[idx];   // font: no measured font has the glyph (see above)
  }
  // ---- bars and line graphs (src/c/widget_graphic_calc.c)

  const FL_GFX_BAR_LEN_MIN = 4;     // GFX_BAR_LEN_MIN
  const FL_GFX_BAR_THICK_MIN = 2;   // GFX_BAR_THICK_MIN
  const FL_GFX_BAR_THICK_MAX = 60;  // GFX_BAR_THICK_MAX
  const FL_GFX_GRAPH_W_MIN = 16;
  const FL_GFX_GRAPH_W_MAX = 120;
  const FL_GFX_GRAPH_W_EDGE = 30;
  const FL_GFX_GRAPH_W_CENTRE = 72;
  const FL_GFX_GRAPH_EXTRA_H = 5;
  const FL_GFX_BAR = 1;
  const FL_GFX_GRAPH = 2;

  function flClamp(v: number, lo: number, hi: number): number {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  // gfx_scale_px: the filled pixels of a bar span px long (milli-units; reversed range = the same fraction; min == max = 0).
  function flGfxScalePx(value: number, min: number, max: number, span: number): number {
    if (span <= 0 || min === max) { return 0; }
    let num = value - min;
    let den = max - min;
    if (den < 0) { num = -num; den = -den; }
    if (num <= 0) { return 0; }
    if (num >= den) { return span; }
    return Math.floor((num * span + Math.floor(den / 2)) / den);
  }

  const FL_GFX_BAR_ROOM_CENTRE = 186; // GFX_BAR_ROOM_CENTRE
  const FL_GFX_BAR_ROOM_EDGE = 93;    // GFX_BAR_ROOM_EDGE
  const FL_GFX_BAR_H_LEN_CENTRE = 35; // GFX_BAR_H_LEN_CENTRE (= GFX_BAR_H_LEN, every column)
  const FL_GFX_BAR_H_LEN_EDGE = 35;   // GFX_BAR_H_LEN_EDGE (= GFX_BAR_H_LEN)
  const FL_GFX_BAR_H_THICK = 11;      // GFX_BAR_H_THICK
  const FL_ICON_DEFAULT_H = 25;       // WL_ICON_DEFAULT_H: the digit height of font 12; the default height of an icon alone

  // gfx_bar_room / gfx_bar_default_length / gfx_bar_default_thickness: a bar's size is its own two numbers; 0 = the default of its orientation
  // (vertical = the default icon-only battery, horizontal = a thin bar as long as 3 digits of the column's default font). Column 0 centre, 1 / 2 edge.
  function flGfxBarRoom(column: number): number { return column === 0 ? FL_GFX_BAR_ROOM_CENTRE : FL_GFX_BAR_ROOM_EDGE; }
  function flGfxBarDefaultLength(horizontal: boolean, column: number): number {
    if (!horizontal) { return flNativeIconH(FL_ICON_DEFAULT_H); }
    return column === 0 ? FL_GFX_BAR_H_LEN_CENTRE : FL_GFX_BAR_H_LEN_EDGE;
  }
  function flGfxBarDefaultThickness(horizontal: boolean): number {
    return horizontal ? FL_GFX_BAR_H_THICK : flNativeIconW(14, flNativeIconH(FL_ICON_DEFAULT_H));
  }
  // gfx_bar_length: the stored px (0 = the default) clamped to 4..the column's room.
  function flGfxBarLength(horizontal: boolean, stored: number, column: number): number {
    const len = stored > 0 ? stored : flGfxBarDefaultLength(horizontal, column);
    return flClamp(len, FL_GFX_BAR_LEN_MIN, flGfxBarRoom(column));
  }
  // gfx_bar_thickness: the stored px (0 = the default) clamped to 2..min(60, length).
  function flGfxBarThickness(horizontal: boolean, stored: number, length: number): number {
    const t = stored > 0 ? stored : flGfxBarDefaultThickness(horizontal);
    let hi = length < FL_GFX_BAR_THICK_MAX ? length : FL_GFX_BAR_THICK_MAX;
    if (hi < FL_GFX_BAR_THICK_MIN) { hi = FL_GFX_BAR_THICK_MIN; }
    return flClamp(t, FL_GFX_BAR_THICK_MIN, hi);
  }

  // gfx_default_width: a graph's default width; column 0 = centre, 1 / 2 = left / right edge. A bar has flGfxBarThickness.
  function flGfxDefaultWidth(kind: number, column: number): number {
    if (kind === FL_GFX_GRAPH) { return column === 0 ? FL_GFX_GRAPH_W_CENTRE : FL_GFX_GRAPH_W_EDGE; }
    return 0;
  }

  function flGfxResolveWidth(kind: number, stored: number, column: number): number {
    if (kind !== FL_GFX_GRAPH) { return 0; }
    if (stored <= 0) { return flGfxDefaultWidth(kind, column); }
    return flClamp(stored, FL_GFX_GRAPH_W_MIN, FL_GFX_GRAPH_W_MAX);
  }

  function flGfxGraphHeight(digitH: number): number {
    return (digitH < 0 ? 0 : digitH) + FL_GFX_GRAPH_EXTRA_H;
  }

  const FL_GFX_GRAPH_TOP = 250;
  const FL_GFX_GRAPH_GAP = 255;
  const FL_GFX_GRAPH_FLOOR = 2;
  const FL_GFX_GRAPH_TICK_H = 2;   // = GFX_GRAPH_FLOOR: the tick cuts the whole floor band

  // gfx_graph_level: the level (0..250) of column x of a graph w columns wide from its points (255 = a gap), -1 = an empty column.
  // Linear between neighbouring points (point 0 at column 0, the last at w - 1); beside a gap the nearer neighbour decides.
  function flGfxGraphLevel(pts: number[], x: number, w: number): number {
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
  function flGfxGraphTop(level: number, boxH: number): number {
    if (boxH < 0) { boxH = 0; }
    if (level < 0) { return boxH; }
    if (level > FL_GFX_GRAPH_TOP) { level = FL_GFX_GRAPH_TOP; }
    let span = boxH - FL_GFX_GRAPH_FLOOR;
    if (span < 0) { span = 0; }
    const top = boxH - FL_GFX_GRAPH_FLOOR - Math.floor((level * span + FL_GFX_GRAPH_TOP / 2) / FL_GFX_GRAPH_TOP);
    return top < 0 ? 0 : top;
  }

  // gfx_graph_tick_x: the column of the point nowP of n, -1 = no tick (nowP outside 1..n-1).
  function flGfxGraphTickX(nowP: number, n: number, w: number): number {
    if (n < 2 || w < 1 || nowP < 1 || nowP >= n) { return -1; }
    return Math.floor((nowP * (w - 1) * 2 + (n - 1)) / (2 * (n - 1)));
  }

  // gfx_graph_tick_rect: the now tick, 1 px wide, inside the floor band.
  function flGfxGraphTickRect(tickX: number, boxH: number): FlRect {
    return { x: tickX, y: boxH - FL_GFX_GRAPH_TICK_H, w: 1, h: FL_GFX_GRAPH_TICK_H };
  }

  interface FlRect { x: number; y: number; w: number; h: number; }

  // ---- the axis ticks of a line graph (widget_graphic_calc.c gfx_time_ticks / gfx_value_ticks and their rects)
  const FL_GFX_TICK_LEN = 3;
  const FL_GFX_TICK_THICK = 2;
  const FL_GFX_TICK_Y_SCALE = 64;
  const FL_GFX_TICK_X_SLACK = 32;
  const FL_GFX_TICK_Y_SLACK = 16;
  interface FlTickRun { count: number; first: number; pitch: number; bar: boolean; }

  function flGfxGraphTicksW(left: boolean, right: boolean): number { return (left ? FL_GFX_TICK_LEN : 0) + (right ? FL_GFX_TICK_LEN : 0); }
  function flGfxGraphTicksH(bottom: boolean, top: boolean): number { return (bottom ? FL_GFX_TICK_LEN : 0) + (top ? FL_GFX_TICK_LEN : 0); }

  function flTickRun(first: number, pitch: number, max: number, slack: number, lead: boolean): FlTickRun {
    if (pitch <= 0 || max < 0) { return { count: 0, first: 0, pitch: 0, bar: false }; }
    if (lead && first - pitch >= -slack) { first -= pitch; }
    if (first > max + slack) { return { count: 0, first: 0, pitch: 0, bar: false }; }
    return { count: flDiv(max + slack - first, pitch) + 1, first: first, pitch: pitch, bar: false };
  }
  function flGfxTimeTicks(x0: number, xPitch: number, n: number, w: number): FlTickRun {
    if (n < 2 || w < FL_GFX_TICK_THICK) { return flTickRun(0, 0, 0, 0, false); }
    const t = flTickRun(x0, xPitch, (n - 1) * 256, FL_GFX_TICK_X_SLACK, true);
    t.bar = t.count > 1 && t.pitch * (w - 1) <= FL_GFX_TICK_THICK * 256 * (n - 1);
    return t;
  }
  function flGfxValueTicks(y0: number, yPitch: number, h: number): FlTickRun {
    if (h < FL_GFX_TICK_THICK) { return flTickRun(0, 0, 0, 0, false); }
    const t = flTickRun(y0, yPitch, FL_GFX_GRAPH_TOP * FL_GFX_TICK_Y_SCALE, FL_GFX_TICK_Y_SLACK, false);
    t.bar = t.count > 1 && t.pitch * (h - FL_GFX_GRAPH_FLOOR) <= FL_GFX_TICK_THICK * FL_GFX_GRAPH_TOP * FL_GFX_TICK_Y_SCALE;
    return t;
  }
  function flTimeRect(pos: number, n: number, w: number, h: number): FlRect {
    const max = (n - 1) * 256;
    const col = flDiv(flClamp(pos, 0, max) * (w - 1) * 2 + max, 2 * max);
    return { x: flClamp(col, 0, w - FL_GFX_TICK_THICK), y: h, w: FL_GFX_TICK_THICK, h: FL_GFX_TICK_LEN };
  }
  // The BOTTOM tick (y = h); the top one is the same at y = -FL_GFX_TICK_LEN.
  function flGfxTimeTickRect(t: FlTickRun, i: number, n: number, w: number, h: number): FlRect {
    if (i < 0 || i >= t.count || (t.bar && i > 0)) { return { x: 0, y: h, w: 0, h: 0 }; }
    if (!t.bar) { return flTimeRect(t.first + i * t.pitch, n, w, h); }
    const a = flTimeRect(t.first, n, w, h), b = flTimeRect(t.first + (t.count - 1) * t.pitch, n, w, h);
    return { x: a.x, y: h, w: b.x + b.w - a.x, h: FL_GFX_TICK_LEN };
  }
  function flValueRow(pos: number, h: number): number {
    const level = flDiv(flClamp(pos, 0, FL_GFX_GRAPH_TOP * FL_GFX_TICK_Y_SCALE) + FL_GFX_TICK_Y_SCALE / 2, FL_GFX_TICK_Y_SCALE);
    return flClamp(flGfxGraphTop(level, h), 0, h - FL_GFX_TICK_THICK);
  }
  // The LEFT tick (x = -FL_GFX_TICK_LEN); the right one is the same at x = the plot's width.
  function flGfxValueTickRect(t: FlTickRun, i: number, h: number): FlRect {
    if (i < 0 || i >= t.count || (t.bar && i > 0)) { return { x: -FL_GFX_TICK_LEN, y: 0, w: 0, h: 0 }; }
    if (!t.bar) { return { x: -FL_GFX_TICK_LEN, y: flValueRow(t.first + i * t.pitch, h), w: FL_GFX_TICK_LEN, h: FL_GFX_TICK_THICK }; }
    const lo = flValueRow(t.first, h), hi = flValueRow(t.first + (t.count - 1) * t.pitch, h);
    return { x: -FL_GFX_TICK_LEN, y: hi, w: FL_GFX_TICK_LEN, h: lo + FL_GFX_TICK_THICK - hi };
  }
  interface FlGaugeGeo { w: number; h: number; body: FlRect; nub: FlRect; border: number; inset: number; fill: FlRect; vertical: boolean; }

  const FL_GAUGE_OUTLINE = 0;   // GaugeStyle (widget_graphic_calc.h): a 1 px outline, no gap (the sleep bar)
  const FL_GAUGE_BATTERY = 1;   // nub + rounded body + gap (the battery icon, a Battery-style bar)
  const FL_GAUGE_REF_MAX = 25;  // GAUGE_REF_MAX: the outline, gap and nub stop growing at the default size (25 px digits)
  const FL_GAUGE_BAR = 2;       // the battery's body without the nub: its border and gap (the Plain bar)
  // gauge_geo: a bar of len px along the fill axis and thick across.
  function flGaugeGeo(len: number, thick: number, vertical: boolean, style: number): FlGaugeGeo {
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

  function flGaugeFillRect(g: FlGaugeGeo, fillPx: number): FlRect {
    const f = g.fill;
    const span = g.vertical ? f.h : f.w;
    const px = flClamp(fillPx, 0, span);
    return g.vertical ? { x: f.x, y: f.y + f.h - px, w: f.w, h: px } : { x: f.x, y: f.y, w: px, h: f.h };
  }

  // END face_layout

  // BEGIN face_values
  interface FaceFraction { num: string; den: string; }
  interface FaceUnitToken { top: string; bot: string; frac: boolean; }
  interface FaceGauge { w: number; h: number; horiz: boolean; battery: boolean; fillPx: number; graph?: { pts: number[]; nowP: number; ticks?: number[]; sides?: string }; }   // graph: a line graph's box (w x h, the tick room included) and points instead of a bar
  interface FaceValue {
    value: string;               // the value text ('' when the watch draws no value: icon only, Empty)
    unit: string;                // inline unit text, '' when none / hidden / drawn as a fraction
    icon: string | null;         // 'battery' | 'steps' | 'heart' | 'sleep' | 'deep_sleep' | 'sleep_bar' | 'bt' | 'plugin' | null
    fraction?: FaceFraction;     // the unit drawn as a stacked fraction ("c/kWh")
    tokens?: FaceUnitToken[];    // a multi-token unit with at least one fraction ("mm/h\x1ehi/12h"): drawn side by side, each a fraction or plain text
    sample: boolean;             // a typical sample, not a real reading (watch-only data)
    iconOnly: boolean;           // the icon alone: no value, no unit
    mode: string;                // the resolved identifier: 'icon' | 'unit' | 'none'  (iconly resolves to 'icon' + iconOnly)
    iconPx?: number;             // plugin icon: 23 or 46 beside a value; the Height (23..46) of an icon / image reading or an icon alone
    bmp?: { w: number; h: number; d: string; p?: string; a?: number; b?: number };   // plugin icon: the stored last bitmap (cat.li), when there is one
    bar?: number;                // 'sleep_bar': the restful share of the night, 0..1
    numeric?: boolean;           // a numeric reading (a bar can show it): a native with an alarm value but Bluetooth, a plugin number / statistic
    reading?: number;            // its value in the widget's displayed unit (a sample for the native ones), absent = no value yet
    gauge?: FaceGauge;           // set by face_render.ts when the row shows a bar (or, with .graph, a line graph) instead of the number
    series?: { pts: number[]; nowP: number; ticks: number[]; sample: boolean };   // a graph row (shape 'g'): the last points the phone sent (cat.lg), else a sample wave
    blank?: boolean;             // a plugin answered with nothing: draws no value, icon or unit; keeps the size of "--"
    empty?: boolean;             // Empty / unknown widget: draws nothing (reserves its font's height)
  }

  // The word for "today" per language (src/c/languages.c todayNames; a test compares them).
  const TODAY_WORDS: string[] = [
    'Today', 'Auj.', 'Heute', 'Hoy', 'Oggi', 'Vandaag', 'Bugün', 'Dnes', 'Hoje', 'Σήμερα', 'Idag', 'Dziś', 'Dnes', 'Hôm nay', 'Azi', 'Avui', 'I dag', 'Сегодня', 'Täna', 'Gaur', 'Tänään', 'I dag', 'Šiandien', 'Danes', 'Ma', 'Danas', 'Inniu', 'Šodien', 'Danas', '今天', 'Hari ini', 'Сьогодні', 'Heddiw', 'Hoxe', '今日', '오늘', 'היום'
  ];

  const DAY_NAMES: string[][] = [
    ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
    ['DIM', 'LUN', 'MAR', 'MER', 'JEU', 'VEN', 'SAM'],
    ['SO', 'MO', 'DI', 'MI', 'DO', 'FR', 'SA'],
    ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'],
    ['DOM', 'LUN', 'MAR', 'MER', 'GIO', 'VEN', 'SAB'],
    ['ZO', 'MA', 'DI', 'WO', 'DO', 'VR', 'ZA'],
    ['PAZ', 'PTS', 'SAL', 'ÇAR', 'PER', 'CUM', 'CTS'],
    ['NE', 'PO', 'ÚT', 'ST', 'ČT', 'PÁ', 'SO'],
    ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'],
    ['ΚΥΡ', 'ΔΕΥ', 'ΤΡΙ', 'ΤΕΤ', 'ΠΕΜ', 'ΠΑΡ', 'ΣΑΒ'],
    ['SÖN', 'MÅN', 'TIS', 'ONS', 'TOR', 'FRE', 'LÖR'],
    ['NDZ', 'PON', 'WTO', 'ŚRO', 'CZW', 'PIĄ', 'SOB'],
    ['NE', 'PO', 'UT', 'ST', 'ŠT', 'PI', 'SO'],
    ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'],
    ['DUM', 'LUN', 'MAR', 'MIE', 'JOI', 'VIN', 'SÂM'],
    ['DG', 'DL', 'DT', 'DC', 'DJ', 'DV', 'DS'],
    ['SØN', 'MAN', 'TIR', 'ONS', 'TOR', 'FRE', 'LØR'],
    ['ВС', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ'],
    ['P', 'E', 'T', 'K', 'N', 'R', 'L'],
    ['IG', 'AL', 'AR', 'AZ', 'OG', 'OL', 'LR'],
    ['SU', 'MA', 'TI', 'KE', 'TO', 'PE', 'LA'],
    ['SØN', 'MAN', 'TIR', 'ONS', 'TOR', 'FRE', 'LØR'],
    ['SEK', 'PIR', 'ANT', 'TRE', 'KET', 'PEN', 'ŠEŠ'],
    ['NED', 'PON', 'TOR', 'SRE', 'ČET', 'PET', 'SOB'],
    ['VAS', 'HÉT', 'KED', 'SZE', 'CSÜ', 'PÉN', 'SZO'],
    ['NED', 'PON', 'UTO', 'SRE', 'ČET', 'PET', 'SUB'],
    ['DOM', 'LUA', 'MÁI', 'CÉA', 'DÉA', 'AOI', 'SAT'],
    ['SVĒ', 'PIR', 'OTR', 'TRE', 'CET', 'PIE', 'SES'],
    ['NE', 'PO', 'UT', 'SR', 'ČE', 'PE', 'SU'],
    ['日', '一', '二', '三', '四', '五', '六'],
    ['MIN', 'SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB'],
    ['НД', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ'],
    ['SUL', 'LLN', 'MAW', 'MER', 'IAU', 'GWE', 'SAD'],
    ['DOM', 'LUN', 'MAR', 'MER', 'XOV', 'VEN', 'SAB'],
    ['日', '月', '火', '水', '木', '金', '土'],
    ['일', '월', '화', '수', '목', '금', '토'],
    ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש']
  ];
  const MONTH_NAMES: string[][] = [
    ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'],
    ['JAN', 'FÉV', 'MAR', 'AVR', 'MAI', 'JUI', 'JUL', 'AOÛ', 'SEP', 'OCT', 'NOV', 'DÉC'],
    ['JAN', 'FEB', 'MÄR', 'APR', 'MAI', 'JUN', 'JUL', 'AUG', 'SEP', 'OKT', 'NOV', 'DEZ'],
    ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'],
    ['GEN', 'FEB', 'MAR', 'APR', 'MAG', 'GIU', 'LUG', 'AGO', 'SET', 'OTT', 'NOV', 'DIC'],
    ['JAN', 'FEB', 'MRT', 'APR', 'MEI', 'JUN', 'JUL', 'AUG', 'SEP', 'OKT', 'NOV', 'DEC'],
    ['OCA', 'ŞUB', 'MAR', 'NİS', 'MAY', 'HAZ', 'TEM', 'AĞU', 'EYL', 'EKİ', 'KAS', 'ARA'],
    ['LED', 'ÚNO', 'BŘE', 'DUB', 'KVĚ', 'ČRV', 'ČVC', 'SRP', 'ZÁŘ', 'ŘÍJ', 'LIS', 'PRO'],
    ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'],
    ['ΙΑΝ', 'ΦΕΒ', 'ΜΑΡ', 'ΑΠΡ', 'ΜΑΪ', 'ΙΟΝ', 'ΙΟΛ', 'ΑΥΓ', 'ΣΕΠ', 'ΟΚΤ', 'ΝΟΕ', 'ΔΕΚ'],
    ['JAN', 'FEB', 'MAR', 'APR', 'MAJ', 'JUN', 'JUL', 'AUG', 'SEP', 'OKT', 'NOV', 'DEC'],
    ['STY', 'LUT', 'MAR', 'KWI', 'MAJ', 'CZE', 'LIP', 'SIE', 'WRZ', 'PAŹ', 'LIS', 'GRU'],
    ['JAN', 'FEB', 'MAR', 'APR', 'MÁJ', 'JÚN', 'JÚL', 'AUG', 'SEP', 'OKT', 'NOV', 'DEC'],
    ['Th1', 'Th2', 'Th3', 'Th4', 'Th5', 'Th6', 'Th7', 'Th8', 'Th9', 'T10', 'T11', 'T12'],
    ['IAN', 'FEB', 'MAR', 'APR', 'MAI', 'IUN', 'IUL', 'AUG', 'SEP', 'OCT', 'NOI', 'DEC'],
    ['GEN', 'FEB', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OCT', 'NOV', 'DES'],
    ['JAN', 'FEB', 'MAR', 'APR', 'MAI', 'JUN', 'JUL', 'AUG', 'SEP', 'OKT', 'NOV', 'DES'],
    ['ЯНВ', 'ФЕВ', 'МАР', 'АПР', 'МАЙ', 'ИЮН', 'ИЮЛ', 'АВГ', 'СЕН', 'ОКТ', 'НОЯ', 'ДЕК'],
    ['JAN', 'VEB', 'MÄR', 'APR', 'MAI', 'JUN', 'JUL', 'AUG', 'SEP', 'OKT', 'NOV', 'DET'],
    ['URT', 'OTS', 'MAR', 'API', 'MAI', 'EKA', 'UZT', 'ABU', 'IRA', 'URR', 'AZA', 'ABE'],
    ['TAM', 'HEL', 'MAA', 'HUH', 'TOU', 'KES', 'HEI', 'ELO', 'SYY', 'LOK', 'MAR', 'JOU'],
    ['JAN', 'FEB', 'MAR', 'APR', 'MAJ', 'JUN', 'JUL', 'AUG', 'SEP', 'OKT', 'NOV', 'DEC'],
    ['SAU', 'VAS', 'KOV', 'BAL', 'GEG', 'BIR', 'LIE', 'RUG', 'RGS', 'SPA', 'LAP', 'GRU'],
    ['JAN', 'FEB', 'MAR', 'APR', 'MAJ', 'JUN', 'JUL', 'AVG', 'SEP', 'OKT', 'NOV', 'DEC'],
    ['JAN', 'FEB', 'MÁR', 'ÁPR', 'MÁJ', 'JÚN', 'JÚL', 'AUG', 'SZE', 'OKT', 'NOV', 'DEC'],
    ['SIJ', 'VEL', 'OŽU', 'TRA', 'SVI', 'LIP', 'SRP', 'KOL', 'RUJ', 'LIS', 'STU', 'PRO'],
    ['EAN', 'FEA', 'MÁR', 'AIB', 'BEA', 'MEI', 'IÚI', 'LÚN', 'MFÓ', 'DFÓ', 'SAM', 'NOL'],
    ['JAN', 'FEB', 'MAR', 'APR', 'MAI', 'JŪN', 'JŪL', 'AUG', 'SEP', 'OKT', 'NOV', 'DEC'],
    ['JAN', 'FEB', 'MAR', 'APR', 'MAJ', 'JUN', 'JUL', 'AVG', 'SEP', 'OKT', 'NOV', 'DEC'],
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
    ['JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN', 'JUL', 'AGU', 'SEP', 'OKT', 'NOV', 'DES'],
    ['СІЧ', 'ЛЮТ', 'БЕР', 'КВІ', 'ТРА', 'ЧЕР', 'ЛИП', 'СЕР', 'ВЕР', 'ЖОВ', 'ЛИС', 'ГРУ'],
    ['ION', 'CHW', 'MAW', 'EBR', 'MAI', 'MEH', 'GOR', 'AWS', 'MED', 'HYD', 'TCH', 'RHA'],
    ['XAN', 'FEB', 'MAR', 'ABR', 'MAI', 'XUÑ', 'XUL', 'AGO', 'SET', 'OUT', 'NOV', 'NAD'],
    ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
    ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'],
    ['ינו', 'פבר', 'מרץ', 'אפר', 'מאי', 'יונ', 'יול', 'אוג', 'ספט', 'אוק', 'נוב', 'דצמ']
  ];
  const WEEK_WORDS: string[] = ['Wk', 'Sem', 'W', 'Sem', 'Sett', 'Wk', 'Hf', 'Týd', 'Sem', 'εβδ', 'V', 'Tydz', 'Týž', 'Tuần', 'Săpt', 'Setm', 'Uke', 'нед', 'Näd', 'Ast', 'Vk', 'Uge', 'Sav', 'Ted', 'Hét', 'Tj', 'Scht', 'Ned', 'Ned', '周', 'Ming', 'Тиж', 'Wnos', 'Sem', '週', '주', 'שב'];

  const FV_FONT_DEFAULT = 31;
  const FV_LARGE_ICON_FONTS: number[] = [7, 10, 11, 12, 13, 14, 15, 16];   // = LARGE_ICON_FONTS (config_widget_dialog.ts)
  const FV_ICON_DEFAULT = 25;      // = WL_ICON_DEFAULT_H: the default Height of an icon alone
  const FV_ICON_MIN = 23;          // = the smallest plugin bitmap (ICON_PX_SMALL)
  const FV_ICON_MAX = 46;          // = PLUGIN_ICON_MAX_DIM

  // Native widget ids that have an icon / a unit string (= IDENT_ICON_IDS / IDENT_UNIT_IDS in widget_options.ts)
  // and the icon each one draws.
  const FV_ICON_OF: { [id: string]: string } = {
    '2': 'battery', '10': 'steps', '21': 'steps', '12': 'heart', '9': 'sleep', '24': 'sleep',
    '20': 'deep_sleep', '25': 'sleep_bar', '38': 'bt'
  };
  const FV_UNIT_IDS: number[] = [2, 3, 6, 9, 10, 12, 20, 21, 24, 25, 35];

  // Samples of the watch-only readings
  const FV_SAMPLE_STEPS = 6543;
  const FV_SAMPLE_DISTANCE_TENTHS = 48;          // 4.8 km
  const FV_SAMPLE_HEART = 72;
  const FV_SAMPLE_SLEEP_S = 25920;               // 7.2 h
  const FV_SAMPLE_DEEP_S = 5760;                 // 1.6 h
  const FV_SAMPLE_BATTERY = 80;

  function fvPad2(n: number): string { return n < 10 ? '0' + n : '' + n; }

  // text_case.c to_lower (the same ranges, quirks included)
  function fvToLower(cp: number): number {
    if (cp >= 0x41 && cp <= 0x5A) { return cp + 0x20; }
    if (cp >= 0xC0 && cp <= 0xDE && cp !== 0xD7) { return cp + 0x20; }
    if (cp >= 0x100 && cp <= 0x17F) {
      if ((cp & 1) === 0) {
        if (cp === 0x130) { return 0x69; }
        if (cp === 0x178) { return 0xFF; }
        return cp + 1;
      }
    }
    if (cp >= 0x391 && cp <= 0x3A9 && cp !== 0x3A2) { return cp + 0x20; }
    if (cp >= 0x410 && cp <= 0x42F) { return cp + 0x20; }
    if (cp >= 0x400 && cp <= 0x40F) { return cp + 0x50; }
    return cp;
  }

  // text_initial_caps: the first letter keeps its case, every following one is lowercased.
  function fvInitialCaps(s: string): string {
    let out = '';
    for (let i = 0; i < s.length; i++) {
      out += i === 0 ? s.charAt(0) : String.fromCharCode(fvToLower(s.charCodeAt(i)));
    }
    return out;
  }

  // ISO 8601 week number (strftime %V) of the date's local day.
  function fvIsoWeek(d: Date): number {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dow = t.getUTCDay() === 0 ? 7 : t.getUTCDay();
    t.setUTCDate(t.getUTCDate() + 4 - dow);                       // the Thursday of this week
    const y0 = Date.UTC(t.getUTCFullYear(), 0, 1);
    return Math.floor(((t.getTime() - y0) / 86400000 + 1 - 1) / 7) + 1;
  }

  // Swatch .beats (util.c time_get_beats): Biel mean time = UTC + 1 h.
  function fvBeats(d: Date): number {
    const s = d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
    const bmt = (s + 3600) % 86400;
    return Math.floor((bmt * 1000 + 43200) / 86400);
  }

  // widget_layout_calc.c wl_split_fraction: "num/den" with both parts non-empty.
  function fvSplitFraction(label: string): FaceFraction | null {
    const i = label.indexOf('/');
    if (i < 0) { return null; }
    const num = label.substring(0, i), den = label.substring(i + 1);
    return (num !== '' && den !== '') ? { num: num, den: den } : null;
  }

  // widget_layout_calc.c wl_unit_tokens: the unit label split at the token separator 0x1e (at most 4 tokens, empty ones
  // skipped), each token a fraction or plain text. A label without the separator is one token.
  function fvUnitTokens(label: string): FaceUnitToken[] {
    const segs = label.split('\x1e'), out: FaceUnitToken[] = [];
    for (let i = 0; i < segs.length && out.length < 4; i++) {
      if (segs[i] === '') { continue; }
      const f = fvSplitFraction(segs[i]);
      out.push(f ? { top: f.num, bot: f.den, frac: true } : { top: segs[i], bot: '', frac: false });
    }
    return out;
  }

  // widget_list.c WidgetList_resolveIdent: 'icon' | 'unit' | 'none' | 'iconly' -> what is drawn.
  function fvResolve(req: string, hasIcon: boolean, hasUnit: boolean): string {
    if (req === 'none') { return 'none'; }
    if (req === 'iconly') { return hasIcon ? 'iconly' : 'none'; }
    if (req === 'unit') { return hasUnit ? 'unit' : (hasIcon ? 'icon' : 'none'); }
    return hasIcon ? 'icon' : (hasUnit ? 'unit' : 'none');
  }

  function fvDecimal(tenths: number, sep: string): string {
    return Math.floor(tenths / 10) + sep + (tenths % 10);
  }
  function fvSleepTenths(seconds: number): number { return Math.floor(seconds * 10 / 3600); }

  // A 12 h / 24 h time "H:MM" (never a leading zero).
  function fvClock(h24: number, minute: number, hour12: boolean): { text: string; pm: boolean } {
    let h = h24;
    if (hour12) { h = h % 12; if (h === 0) { h = 12; } }
    return { text: h + ':' + fvPad2(minute), pm: h24 >= 12 };
  }

  function fvIsTrue(v: any): boolean { return v === true || v === 1 || v === '1' || v === 'true'; }

  // The result for a drawn row: units / icons chosen by the resolved identifier.
  function fvBuild(value: string, unitText: string, iconKey: string | null, hasUnit: boolean, ident: string, sample: boolean): FaceValue {
    const mode = fvResolve(ident, iconKey !== null, hasUnit);
    const out: FaceValue = { value: value, unit: '', icon: null, sample: sample, iconOnly: false, mode: 'none' };
    if (mode === 'iconly') {
      out.value = '';
      out.icon = iconKey;
      out.iconOnly = true;
      out.mode = 'icon';
    } else if (mode === 'icon') {
      out.icon = iconKey;
      out.mode = 'icon';
    } else if (mode === 'unit') {
      out.mode = 'unit';
      const toks = fvUnitTokens(unitText);
      if (toks.length === 1 && toks[0].frac) { out.fraction = { num: toks[0].top, den: toks[0].bot }; }
      else if (toks.some((t) => t.frac)) { out.tokens = toks; }
      else { out.unit = toks.map((t) => t.top).join(' '); }
    }
    return out;
  }

  // The date widget ids in the order of the timestamp marks' letters (plugins_parse.ts DATE_IDS).
  const FV_DATE_IDS: number[] = [26, 27, 28, 29, 30, 31, 32, 33, 34, 45, 46, 47, 48, 49, 50, 51, 52, 53];

  function fvDate(id: number, now: Date, lang: number): string {
    const d = now.getDate(), m = now.getMonth() + 1, y = now.getFullYear();
    const l = (lang >= 0 && lang < DAY_NAMES.length) ? lang : 0;
    const wd = fvInitialCaps(DAY_NAMES[l][now.getDay() % 7]);
    const mon = fvInitialCaps(MONTH_NAMES[l][now.getMonth() % 12]);
    switch (id) {
      case 26: return d + '.' + m + '.';
      case 27: return fvPad2(d) + '.' + fvPad2(m) + '.';
      case 28: return fvPad2(d) + '.' + fvPad2(m);
      case 29: return d + '.' + m + '.' + y;
      case 30: return wd + ' ' + fvPad2(d);
      case 45: return wd + ' ' + d;
      case 46: return d + ' ' + mon;
      case 47: return d + ' ' + wd;
      case 48: return fvPad2(d) + ' ' + wd;
      case 49: return m + '/' + d;
      case 50: return fvPad2(m) + '/' + fvPad2(d);
      case 51: return m + '/' + d + '/' + y;
      case 52: return mon + ' ' + d;
      case 53: return wd + ' ' + m + '/' + d;
      case 31: return wd + ' ' + d + '.' + m + '.';
      case 32: return wd;
      case 33: return fvPad2(d) + ' ' + mon;
      default: return y + '-' + fvPad2(m) + '-' + fvPad2(d);
    }
  }

  // The catalogue key of a plugin row: config_widget_dialog.ts selKey(placedSel(row, defaultFont)),
  // the key the phone bakes `cat.lv` under. The label is not part of it; the icon size is (46 only).
  function fvSelHasIcon(sel: any): boolean {
    return !!sel && (fvBitmapShape(sel) || !!sel.iconProperty);
  }
  // An icon or image reading: the value is the bitmap.
  function fvBitmapShape(sel: any): boolean {
    return !!sel && (sel.shape === 'i' || sel.shape === 'icon' || sel.shape === 'm' || sel.shape === 'image');
  }
  // The row's effective font index (the list's default for 'position default').
  function fvEffFont(row: any, opts: any): number {
    const def = (opts && typeof opts.defaultFont === 'number') ? opts.defaultFont : -1;
    const f = parseInt(row.font, 10);
    const font = (!isNaN(f) && ((f >= 0 && f <= 16) || f === FV_FONT_DEFAULT)) ? f : FV_FONT_DEFAULT;
    return font === FV_FONT_DEFAULT ? def : font;
  }
  // The height an icon / image reading (or an iconProperty icon alone) is requested at and drawn at (= config_widget_dialog.ts rowIconPx): the
  // row's Height (`ih`, absent = 25), 23..46; an iconProperty icon beside a value 23 / 46 by the font; everything else 23.
  function fvPluginPx(row: any, opts: any): number {
    if (fvBitmapShape(row.sel) || (fvSelHasIcon(row.sel) && row.ident === 'iconly')) {
      const h = typeof row.ih === 'number' && isFinite(row.ih) && row.ih > 0 ? Math.round(row.ih) : FV_ICON_DEFAULT;
      return h < FV_ICON_MIN ? FV_ICON_MIN : (h > FV_ICON_MAX ? FV_ICON_MAX : h);
    }
    return fvPluginBig(row, opts) ? 46 : 23;
  }
  // Is the row's plugin icon the large (46 px) one: an icon selection in an XL or bigger font.
  function fvPluginBig(row: any, opts: any): boolean {
    const def = (opts && typeof opts.defaultFont === 'number') ? opts.defaultFont : -1;
    const f = parseInt(row.font, 10);
    const font = (!isNaN(f) && ((f >= 0 && f <= 16) || f === FV_FONT_DEFAULT)) ? f : FV_FONT_DEFAULT;
    const eff = font === FV_FONT_DEFAULT ? def : font;
    return fvSelHasIcon(row.sel) && FV_LARGE_ICON_FONTS.indexOf(eff) !== -1;
  }
  function fvPluginKey(row: any, opts: any): string {
    const sel = row.sel;
    const px = fvPluginPx(row, opts);
    const sh = (sel.shape === 'i' || sel.shape === 'icon') ? 'i' : (sel.shape === 'm' || sel.shape === 'image') ? 'm' : (sel.shape === 't' || sel.shape === 'b' || sel.shape === 's' || sel.shape === 'g' || sel.shape === 'x' || sel.shape === 'l') ? sel.shape : 'n';
    return [sel.plugin || '', sel.category, sel.item, sel.instanceId || (typeof sel.instanceIdx === 'number' ? '#' + sel.instanceIdx : ''), sel.property, sel.property2 || '',
      sh, sel.iconProperty || '',
      sel.stat ? sel.stat.fn + ':' + sel.stat.hours + (sel.stat.back > 0 ? ':' + sel.stat.back : '') : (sh === 'g' ? 'g:' + (sel.graph ? [sel.graph.hours, sel.graph.back || 0, sel.graph.min === undefined ? '' : sel.graph.min, sel.graph.max === undefined ? '' : sel.graph.max].join(':') + fvGraphTail(sel.graph) : '') : ''),
      sel.fmt ? (sel.fmt.dp === undefined ? '' : sel.fmt.dp) + ':' + (sel.fmt.trim || '') : '',
      px > 23 ? String(px) : '', (sh === 't' && sel.dfmt) ? 'd' + sel.dfmt : '', (sh === 't' && sel.week) ? 'w' + sel.week : '', (sh === 't' && sel.far) ? 'f' + sel.far : ''].join('|') + ((sel.property2 && sel.shape2) ? '|2' + sel.shape2 : '')
      + fvMoreKey(sel) + fvStackKey(sel, opts);
  }
  // The tail of a graph's identity, only what is set (= the tail of config_widget_dialog.ts graphKeyText).
  function fvGraphTail(g: any): string {
    return (g.tickT > 0 ? ':t' + g.tickT : '') + (g.tickV > 0 ? ':v' + g.tickV : '')
      + fvBoundsKey(':n', g.minLo, g.minHi) + fvBoundsKey(':x', g.maxLo, g.maxHi)
      + (g.alarmFn ? ':a' + g.alarmFn : '');
  }
  function fvBoundsKey(tag: string, lo: any, hi: any): string {
    return lo === undefined && hi === undefined ? '' : tag + (lo === undefined ? '' : lo) + '~' + (hi === undefined ? '' : hi);
  }
  // The identity tail of a fused hstack selection (= the `more` part of config_widget_dialog.ts selKey): '|m' + delimiter + 'u' (units) + each further reading.
  function fvMoreKey(sel: any): string {
    if (!sel.more || !sel.more.length) { return ''; }
    let t = '|m' + (sel.delim || 0) + (sel.units ? 'u' : '');
    for (let i = 0; i < sel.more.length; i++) {
      const m = sel.more[i];
      t += ':' + m.property + ':' + m.shape + ':' + (m.fmt ? (m.fmt.dp === undefined ? '' : m.fmt.dp) + ',' + (m.fmt.trim || '') : '');
    }
    return t;
  }
  // The identity tail of an icon stack selection (= config_widget_dialog.ts stackKeyText of the placed selection, stackLenFor included):
  // '|k' + by : max : dir : len; '' for any other selection.
  function fvStackKey(sel: any, opts: any): string {
    if (typeof sel.property !== 'string' || sel.property.length <= 7 || sel.property.indexOf('#stack:') !== 0) { return ''; }
    const st = (sel.stack && typeof sel.stack === 'object') ? sel.stack : {};
    const def = (opts && typeof opts.defaultFont === 'number') ? opts.defaultFont : -1;
    const max = parseInt(st.max, 10);
    const dir = st.dir === 'c' ? 'c' : 'r';
    const by = (typeof st.by === 'string' && st.by.indexOf('#') !== 0) ? st.by : '';
    return '|k' + by + ':' + ((max >= 1 && max <= 6) ? max : 4) + ':' + dir + ':' + ((dir !== 'c' && def !== 7 && def !== -1) ? 80 : 92);
  }

  // c/widgets.c format_plugin_time: "T<week><far><date><minutes>" (plugins_parse.ts timestampValue) -> H:MM today (and for a past
  // day); 1..6 local calendar days ahead of `now` the `week` format, 7 or more the `far` one (same as `week` when '0'). Or null.
  function fvPluginTime(value: string, now: Date, hour12: boolean, lang: number): string | null {
    if (!/^T[0-4][023][a-r][0-9a-z]{6}$/.test(value)) { return null; }
    const t = new Date(parseInt(value.substring(4), 36) * 60000);
    const ahead = Math.round((Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())
      - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    let h = t.getHours();
    if (hour12) { h = h % 12; if (h === 0) { h = 12; } }
    const hm = h + ':' + fvPad2(t.getMinutes());
    if (ahead < 1) { return hm; }
    const w = value.charAt(1), f = value.charAt(2);
    const mode = (ahead >= 7 && f !== '0') ? f : w;
    if (mode === '4') { return hm + '+'; }
    if (mode === '0') { return fvDate(32, t, lang) + ' ' + hm; }
    if (mode === '1') { return fvDate(32, t, lang); }
    const id = FV_DATE_IDS[value.charCodeAt(3) - 97];
    return mode === '3' ? fvDate(id, t, lang) : fvDate(id, t, lang) + ' ' + hm;
  }

  // The phone's all-day mark "D<week><far><date><days>" (plugins_parse.ts allDayValue) as the watch writes it: no time, the date
  // "Today" (the language's word) for today and a start date in the past (an event under way), 1..6 local days ahead of `now` the `week` mode, 7 or more the `far` one
  // ('0' = same as `week`); the weekday modes show the weekday, every other mode the date. Or null.
  function fvPluginAllDay(value: string, now: Date, opts: any): string | null {
    if (!/^D[0-4][023][a-r][0-9a-z]{4}$/.test(value)) { return null; }
    const u = new Date(parseInt(value.substring(4), 36) * 86400000);
    const day = new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
    const lang = parseInt(opts && opts.lang, 10) || 0;
    const ahead = Math.round((Date.UTC(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate())
      - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    const w = value.charAt(1), f = value.charAt(2);
    if (ahead <= 0) { return TODAY_WORDS[(lang >= 0 && lang < TODAY_WORDS.length) ? lang : 0]; }
    const mode = (ahead >= 7 && f !== '0') ? f : w;
    if (mode === '0' || mode === '1') { return fvDate(32, day, lang); }
    return fvDate(FV_DATE_IDS[value.charCodeAt(3) - 97], day, lang);
  }

  // The points of a graph row for the preview: the last ones the phone sent for the row's selection (cat.lg[key] = {p: [0..250 or 255], n: nowP,
  // t?: the tick fields}, plugin_last_values.ts), else a plausible sample wave (48 points over the row's window, now at the 12th).
  function fvGraphSeries(cat: any, key: string, graph: any): { pts: number[]; nowP: number; ticks: number[]; sample: boolean } {
    const rec = (cat && cat.lg && typeof cat.lg === 'object') ? cat.lg[key] : undefined;
    if (rec && Array.isArray(rec.p) && rec.p.length > 0 && rec.p.length <= 250 && typeof rec.n === 'number') {
      const pts: number[] = [];
      for (let i = 0; i < rec.p.length; i++) { const v = rec.p[i]; pts.push(typeof v === 'number' && v >= 0 && v <= 255 ? Math.round(v) : 255); }
      const ticks = [0, 0, 0, 0];   // an entry of a version without ticks: none
      for (let i = 0; i < 4; i++) { if (Array.isArray(rec.t) && rec.t[i] >= 0 && rec.t[i] <= 65535) { ticks[i] = Math.round(rec.t[i]); } }
      return { pts: pts, nowP: rec.n, ticks: ticks, sample: false };
    }
    const sample: number[] = [];
    for (let i = 0; i < 48; i++) { sample.push(Math.round(125 + 95 * Math.sin(i / 48 * 2 * Math.PI * 1.3 - 1.2) * (1 - i / 160))); }
    return { pts: sample, nowP: 12, ticks: fvSampleTicks(graph), sample: true };
  }
  // An assumed value of a sample wave's end within the row's bounds.
  function fvBounded(v: number, lo: any, hi: any): number {
    return typeof lo === 'number' && v < lo ? lo : (typeof hi === 'number' && v > hi ? hi : v);
  }
  // The ticks of the sample wave: time ticks from the row's window (the default step as config_widget_dialog.ts graphTickDefault), value
  // ticks over Min / Max, an end that is not fixed taken from an assumed 0..20 held within its bounds.
  function fvSampleTicks(graph: any): number[] {
    const g = (graph && typeof graph === 'object') ? graph : {};
    const hours = g.hours > 0 ? g.hours : 24;
    let tt = g.tickT;
    if (!(tt > 0)) {
      const steps = [1, 5, 10, 30, 60, 120, 360, 720, 1440, 7200];
      tt = 14400;
      for (let i = 0; i < steps.length; i++) { if (hours * 60 / steps[i] <= 7 + 1e-9) { tt = steps[i]; break; } }
    }
    const out = [0, 0, 0, 0];
    if (tt > 0) {
      out[1] = Math.max(1, Math.min(65535, Math.round(tt / (hours * 60) * 48 * 256)));
      out[0] = (12 * 256) % out[1];
    }
    const tv = g.tickV > 0 ? g.tickV : 5;
    const lo = typeof g.min === 'number' ? g.min : fvBounded(0, g.minLo, g.minHi);
    const hi = typeof g.max === 'number' ? g.max : fvBounded(20, g.maxLo, g.maxHi);
    if (tv > 0 && hi > lo) {
      const first = Math.ceil(lo / tv - 1e-9) * tv;
      if (first <= hi) {
        out[2] = Math.round((first - lo) / (hi - lo) * 16000);
        out[3] = Math.max(1, Math.min(65535, Math.round(tv / (hi - lo) * 16000)));
      }
    }
    return out;
  }

  // The custom unit text of a row ('' = the widget's own): its `unitText` while Beside value is Unit and the row shows no bar
  // (config_widget_dialog.ts rowUnitText, whose rows are already cleaned by the list).
  function fvCustomUnit(row: any): string {
    if (!row || typeof row.unitText !== 'string' || row.unitText === '') { return ''; }
    if (row.ident !== 'unit' || (row.gfx && row.gfx.kind === 'bar')) { return ''; }
    return row.unitText;
  }
  // A Side by side group's unit text as the unit drawn at the end (the unit of a value-less row): fraction / tokens / plain text.
  function faceUnitValue(text: string): FaceValue { return fvBuild('', text, null, true, 'unit', false); }

  function fvPluginValue(row: any, now: Date, opts: any, cat: any): FaceValue {
    const sel = row.sel;
    const ident = row.ident || 'icon';
    if (!sel || typeof sel !== 'object') { return fvBuild('--', '', null, true, ident, false); }
    const hasIcon = fvSelHasIcon(sel);
    const px = fvPluginPx(row, opts);
    const cu = fvCustomUnit(row);
    const tail = cu !== '' ? '|u' + cu : '';   // the slot of a row with a custom unit ends in it (config_widget_dialog.ts selKey)
    const key = (opts && typeof opts.keyOf === 'function') ? opts.keyOf(row) : fvPluginKey(row, opts) + tail;
    const key0 = (tail !== '' && key.length >= tail.length && key.substring(key.length - tail.length) === tail) ? key.substring(0, key.length - tail.length) : key;
    const lv = (cat && cat.lv && typeof cat.lv === 'object') ? cat.lv : undefined;
    const rec = lv ? (lv[key] !== undefined ? lv[key] : lv[key0]) : undefined;   // not sent yet: the reading without the unit
    const iconSlot = fvBitmapShape(sel);
    let value = '--', unit = '';
    if (rec && typeof rec.value === 'string' && rec.value === '') {
      // the plugin answered without the selected reading: the watch draws nothing
      // no icon (a plugin icon property, an icon slot, any identifier mode) and no unit either
      return { value: '', unit: '', icon: null, sample: false, iconOnly: false, mode: 'none', blank: true };
    }
    if (rec && typeof rec.value === 'string' && rec.value !== '') {
      value = rec.value;
      unit = typeof rec.unit === 'string' ? rec.unit : '';
      const tm = fvPluginTime(value, now, !!(opts && opts.hour12), parseInt(opts && opts.lang, 10) || 0);
      const ad = fvPluginAllDay(value, now, opts);
      if (tm !== null) { value = tm; }
      else if (ad !== null) { value = ad; }
      else if (sel.shape === 'b') {
        if (value === '1' || value === 'true') { value = 'On'; } else if (value === '0' || value === 'false') { value = 'Off'; }
      }
    }
    if (value === '--') { unit = ''; } else if (cu !== '' && !(rec && typeof rec.value === 'string' && rec.value === '')) { unit = cu; }
    let out: FaceValue;
    if (iconSlot) {      // an icon reading: the bitmap alone, nothing to switch (the watch's ICON slot)
      out = { value: '', unit: '', icon: 'plugin', sample: false, iconOnly: true, mode: 'icon' };
    } else {
      out = fvBuild(value, unit, hasIcon ? 'plugin' : null, true, ident, false);
      if ((sel.shape === undefined || sel.shape === 'n' || sel.shape === 's') && !sel.property2 && !sel.more) {   // a number or statistic: a bar can show it
        out.numeric = true;
        const num = parseFloat(String(value).replace(',', '.'));
        if (value !== '--' && isFinite(num)) { out.reading = num; }
      }
    }
    if (sel.shape === 'g' && !iconSlot) { out.series = fvGraphSeries(cat, (cat && cat.lg && cat.lg[key] !== undefined) ? key : key0, sel.graph); }
    if (out.icon === 'plugin') {
      out.iconPx = px;
      const bm = (cat && cat.li && typeof cat.li === 'object') ? (cat.li[key] !== undefined ? cat.li[key] : cat.li[key0]) : undefined;
      if (bm && fvIconPixels(bm) !== null) { out.bmp = typeof bm.p === 'string' ? (bm.b === 1 ? { w: bm.w, h: bm.h, d: bm.d, p: bm.p, b: 1 } : { w: bm.w, h: bm.h, d: bm.d, p: bm.p }) : ((bm.a === 1 || bm.a === 2) ? { w: bm.w, h: bm.h, d: bm.d, a: bm.a } : { w: bm.w, h: bm.h, d: bm.d }); }
    }
    return out;
  }

  const FV_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  // A stored plugin icon { w, h, d } (plugin_last_values.ts packIcon: 2 bits per pixel, 0 ink / 1 fill /
  // 2 clear) as one class per pixel, row-major; null when malformed. A colour image ({ w, h, d, p }: `p` the palette as hex) has
  // 4 bits per pixel and gives its palette indices; so does an antialiased mono icon (`a: 1`: 0 ink, 1 fill, 2 clear, 3 / 4 = 1/3 / 2/3 ink).
  function fvIconPixels(bm: any): number[] | null {
    if (!bm || typeof bm.w !== 'number' || typeof bm.h !== 'number' || typeof bm.d !== 'string'
        || bm.w < 1 || bm.h < 1 || bm.w > 255 || bm.h > 255) { return null; }
    const bytes: number[] = [];
    let acc = 0, bits = 0;
    for (let i = 0; i < bm.d.length; i++) {
      const v = FV_B64.indexOf(bm.d.charAt(i));
      if (v === -1) { return null; }
      acc = (acc << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); acc &= (1 << bits) - 1; }
    }
    const n = bm.w * bm.h;
    const colour = typeof bm.p === 'string' || bm.a === 1 || bm.a === 2;
    if (bytes.length * (colour ? 2 : 4) < n) { return null; }
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      out.push(colour ? ((bytes[i >> 1] >> (4 - 4 * (i & 1))) & 15) : ((bytes[i >> 2] >> (6 - 2 * (i & 3))) & 3));
    }
    return out;
  }
  // The 2-bit channels (0..3) of a #rrggbb colour of the argb2222 palette (each 8-bit channel is nearest to a multiple of 85).
  function fvHexChans(c: string): number[] {
    const m = /^#?([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(c || '');
    if (!m) { return [0, 0, 0]; }
    return [Math.round(parseInt(m[1], 16) / 85), Math.round(parseInt(m[2], 16) / 85), Math.round(parseInt(m[3], 16) / 85)];
  }
  // SVG path elements (user units = bitmap pixels) of a stored icon: the ink pixels in `ink`, the fill
  // pixels in `fill` (the watch draws the theme's stroke / fill colours), the clear ones nothing.
  // One horizontal run per path segment. A colour image (`p`) is drawn in its own palette colours instead (an entry with
  // alpha 0 or an index past the palette is clear), one path per colour.
  function faceIconPaths(bm: any, ink: string, fill: string, bg?: string): string {
    const px = fvIconPixels(bm);
    if (px === null) { return ''; }
    if ((bm.a === 1 || bm.a === 2) && typeof bm.p !== 'string') {   // antialiased mono: levels 3 / 4 are the ink mixed 1/3 / 2/3 toward the background (the watch: PluginIcon_blend); a: 2 also has level 5 = the background itself (an icon stack's halo)
      const mix = (t: number) => {
        const a = fvHexChans(ink), b = fvHexChans(bg || fill);
        let out = '#';
        for (let i = 0; i < 3; i++) { const t2 = ((b[i] * (3 - t) + a[i] * t + 1) / 3 | 0) * 85; out += (t2 < 16 ? '0' : '') + t2.toString(16); }
        return out;
      };
      const cols = [ink, fill, '', mix(1), mix(2), bg || fill], dAa: string[] = ['', '', '', '', '', ''];
      for (let y = 0; y < bm.h; y++) {
        let x = 0;
        while (x < bm.w) {
          const c = px[y * bm.w + x];
          let e = x + 1;
          while (e < bm.w && px[y * bm.w + e] === c) { e++; }
          if (c < 6 && cols[c] !== '') { dAa[c] += 'M' + x + ' ' + y + 'h' + (e - x) + 'v1h-' + (e - x) + 'z'; }
          x = e;
        }
      }
      let svg = '';
      for (let k = 0; k < 6; k++) { if (dAa[k] !== '') { svg += '<path d="' + dAa[k] + '" fill="' + cols[k] + '"/>'; } }
      return svg;
    }
    if (typeof bm.p === 'string') {
      const css: string[] = [];
      for (let i = 0; i + 1 < bm.p.length && i < 32; i += 2) {
        const c = parseInt(bm.p.substr(i, 2), 16);
        const hex = (v: number) => { const t = ((v & 3) * 85).toString(16); return t.length < 2 ? '0' + t : t; };
        css.push(((c >> 6) & 3) === 0 ? '' : '#' + hex(c >> 4) + hex(c >> 2) + hex(c));
      }
      if (bm.b === 1 && css.length > 0) { css[css.length - 1] = bg || fill; }   // the last palette entry is the background class (an icon stack's halo)
      const dCol: string[] = css.map(() => '');
      for (let y = 0; y < bm.h; y++) {
        let x = 0;
        while (x < bm.w) {
          const c = px[y * bm.w + x];
          let e = x + 1;
          while (e < bm.w && px[y * bm.w + e] === c) { e++; }
          if (c < css.length && css[c] !== '') { dCol[c] += 'M' + x + ' ' + y + 'h' + (e - x) + 'v1h-' + (e - x) + 'z'; }
          x = e;
        }
      }
      let svg = '';
      for (let k = 0; k < css.length; k++) { if (dCol[k] !== '') { svg += '<path d="' + dCol[k] + '" fill="' + css[k] + '"/>'; } }
      return svg;
    }
    let dInk = '', dFill = '';
    for (let y = 0; y < bm.h; y++) {
      let x = 0;
      while (x < bm.w) {
        const c = px[y * bm.w + x];
        if (c > 1) { x++; continue; }
        let e = x + 1;
        while (e < bm.w && px[y * bm.w + e] === c) { e++; }
        const seg = 'M' + x + ' ' + y + 'h' + (e - x) + 'v1h-' + (e - x) + 'z';
        if (c === 0) { dInk += seg; } else { dFill += seg; }
        x = e;
      }
    }
    return (dFill !== '' ? '<path d="' + dFill + '" fill="' + fill + '"/>' : '') +
      (dInk !== '' ? '<path d="' + dInk + '" fill="' + ink + '"/>' : '');
  }

  function faceSelKey(row: any, opts: any): string { return fvPluginKey(row, opts); }

  // What the row shows on the face; see the header comment. `now` is the phone's clock.
  function faceValue(row: any, now: Date, opts: any, cat: any): FaceValue {
    const o = opts || {};
    if (row && Array.isArray(row.members)) {
      const m = (row.members && row.members.length) ? row.members[0] : null;
      if (!m) { return { value: '', unit: '', icon: null, sample: false, iconOnly: false, mode: 'none', empty: true }; }
      return faceValue(m, now, o, cat);
    }
    const empty: FaceValue = { value: '', unit: '', icon: null, sample: false, iconOnly: false, mode: 'none', empty: true };
    if (!row || typeof row !== 'object') { return empty; }
    if (row.id === 'p') { return fvPluginValue(row, now, o, cat); }
    const id = typeof row.id === 'number' ? row.id : parseInt(row.id, 10);
    const ident = row.ident === 'unit' || row.ident === 'none' || row.ident === 'iconly' ? row.ident : (row.hide ? 'none' : 'icon');
    const sep = o.decimalSeparator === ',' ? ',' : '.';
    const hour12 = !!o.hour12;
    const lang = parseInt(o.lang, 10) || 0;
    const iconKey = FV_ICON_OF['' + id] || null;
    const hasUnit = FV_UNIT_IDS.indexOf(id) !== -1;
    let value = '', unit = '', sample = false, bar: number | undefined;
    switch (id) {
      case 35: {
        const c = fvClock(now.getHours(), now.getMinutes(), hour12);
        value = c.text;
        unit = hour12 ? (c.pm ? 'PM' : 'AM') : '';
        break;
      }
      case 3: {
        let h = now.getUTCHours() + (parseInt(o.altTzOffset, 10) || 0);
        h = ((h % 24) + 24) % 24;
        const c = fvClock(h, now.getMinutes(), hour12);
        value = c.text + (hour12 ? (c.pm ? 'p' : 'a') : '');
        unit = typeof o.altName === 'string' ? o.altName : 'ALT';
        break;
      }
      case 5: value = ':' + fvPad2(now.getSeconds()); break;
      case 11: value = '@' + fvBeats(now); break;
      case 6: {
        value = fvPad2(fvIsoWeek(now));
        unit = WEEK_WORDS[(lang >= 0 && lang < WEEK_WORDS.length) ? lang : 0];
        break;
      }
      case 26: case 27: case 28: case 29: case 30: case 31: case 32: case 33: case 34: case 45: case 46: case 47: case 48: case 49: case 50: case 51: case 52: case 53:
        value = fvDate(id, now, lang);
        break;
      case 10: {
        const s = FV_SAMPLE_STEPS;
        value = s < 1000 ? '' + s : (s < 10000 ? Math.floor(s / 1000) + sep + (Math.floor(s / 100) % 10) + 'k' : Math.floor(s / 1000) + 'k');
        unit = 'steps'; sample = true;
        break;
      }
      case 21: {
        const t = FV_SAMPLE_DISTANCE_TENTHS;
        value = t < 100 ? fvDecimal(t, sep) : '' + Math.floor(t / 10);
        unit = 'km'; sample = true;
        break;
      }
      case 12: value = '' + FV_SAMPLE_HEART; unit = 'bpm'; sample = true; break;
      case 9: value = fvDecimal(fvSleepTenths(FV_SAMPLE_SLEEP_S), sep); unit = 'h'; sample = true; break;
      case 20: value = fvDecimal(fvSleepTenths(FV_SAMPLE_DEEP_S), sep); unit = 'h'; sample = true; break;
      case 24:
        value = fvDecimal(fvSleepTenths(FV_SAMPLE_SLEEP_S), sep) + '/' + fvDecimal(fvSleepTenths(FV_SAMPLE_DEEP_S), sep);
        unit = 'h'; sample = true;
        break;
      case 25:
        value = fvDecimal(fvSleepTenths(FV_SAMPLE_SLEEP_S), sep); unit = 'h'; sample = true;
        bar = FV_SAMPLE_DEEP_S / FV_SAMPLE_SLEEP_S;
        break;
      case 2: value = '' + FV_SAMPLE_BATTERY; unit = '%'; sample = true; break;
      case 38: value = 'On'; sample = true; break;
      default: return empty;
    }
    const cu = fvCustomUnit(row);
    const out = fvBuild(value, cu !== '' ? cu : unit, iconKey, hasUnit, ident, sample);
    if (id === 2) { out.reading = FV_SAMPLE_BATTERY; }
    else if (id === 10) { out.reading = FV_SAMPLE_STEPS; }
    else if (id === 21) { out.reading = FV_SAMPLE_DISTANCE_TENTHS / 10; }
    else if (id === 12) { out.reading = FV_SAMPLE_HEART; }
    else if (id === 9 || id === 24 || id === 25) { out.reading = FV_SAMPLE_SLEEP_S / 3600; }
    else if (id === 20) { out.reading = FV_SAMPLE_DEEP_S / 3600; }
    if (out.reading !== undefined) { out.numeric = true; }
    if (bar !== undefined && out.icon === 'sleep_bar') { out.bar = bar; }
    return out;
  }
  // END face_values

  // BEGIN face_render
  interface FrCtx {
    now: Date;
    opts: any;                                         // faceValue options (hour12, lang, ...)
    cat: any;                                          // the plugin catalogue (cat.lv = last values)
    defaultFont: number;                               // the list's default font (resolves font 31)
    measure: (text: string, font: number) => number;   // the width in watch px of text in a watch font
    headerText: (e: any) => string;                    // the header text of a plain row ('' = none)
    centre?: boolean;                                  // the list is the centre column (a graph defaults to 72 px wide there, 48 px at the edges)
    fuse?: (group: any) => any;                        // the plain plugin row an hstack of one source is fused into on the phone, or null (the widgetList's fuseHstackRow)
  }
  interface FrBox { x: number; y: number; w: number; h: number; }
  interface FrItem {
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
  interface FrState { kind: string; by: number; }
  interface FrWide { src: number; w: number; room: number; }   // an hstack wider than its column
  interface FrColumn { items: FrItem[]; state: FrState[]; wide: FrWide[]; }

  const FR_DEFAULT_FONT = 5;
  const FR_HL_PAD = 3;               // HIGHLIGHT_PAD / HIGHLIGHT_RADIUS (widget_layer.c)
  const FR_HL_RADIUS = 3;
  const FR_BAND_DEPTH = 6;    // WARN_BORDER_DEPTH (clock_face.c)
  const FR_CORNER_R = 10;     // CF_CORNER_R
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
  function frColor(n: number): string {
    const v = (n >= 0 && n <= 0xFFFFFF) ? n : 0;
    return '#' + ('000000' + v.toString(16)).slice(-6);
  }

  function frFontNo(font: number): number {
    return (font >= 0 && font < FL_METRICS.length) ? font : 0;
  }
  // Stand-in font size (px) of a watch font: the digit ink height of the real font / the stand-in's digit ratio.
  function frFontPx(font: number): number {
    const f = frFontNo(font);
    return Math.round(FL_METRICS[f].digitH / FR_FACES[f][2] * 10) / 10;
  }
  function frFontFamily(font: number): string { return FR_FACES[frFontNo(font)][0]; }
  function frFontWeight(font: number): number { return FR_FACES[frFontNo(font)][1]; }
  // CSS font shorthand of the stand-in (for a canvas measureText).
  function frCssFont(font: number): string {
    return frFontWeight(font) + ' ' + frFontPx(font) + 'px ' + frFontFamily(font);
  }

  // The font a row is drawn in: its own, or the list's default for FONT_DEFAULT (31).
  // sizeOnly: the font only sets a size (a graph): its default is FL_FONT_SIZE_DEFAULT, not the column's (flEffectiveFont).
  function frEffectiveFont(e: any, ctx: FrCtx, sizeOnly?: boolean): number {
    const f = parseInt(e && e.font, 10);
    const stored = (!isNaN(f) && f >= 0 && f <= 16) ? f : 31;
    return flEffectiveFont(stored, (ctx.defaultFont >= 0 && ctx.defaultFont <= 16) ? ctx.defaultFont : FR_DEFAULT_FONT, !!sizeOnly);
  }

  // The extent of a multi-token unit (widget_text.c WidgetUnit_measure): every token as wide as its wider half, FL_UNIT_TOKEN_GAP
  // apart, and the x offset of each token from the unit's left edge.
  function frUnitExtent(toks: FaceUnitToken[], ctx: { measure: (text: string, font: number) => number }): { w: number; h: number; xs: number[]; ws: number[] } {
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
  function frMeasureRow(e: any, ctx: FrCtx, fontOverride: number, withHeader: boolean, bars?: boolean):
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
  function frRevealShows(switchOn: boolean, onlyOnShake: boolean, shake: boolean): boolean {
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
  function frGroupType(s: any): string {
    if (!s || typeof s !== 'object') { return ''; }
    if (typeof s.group === 'string') { return (s.group === 'vstack' || s.group === 'hstack' || s.group === 'first') ? s.group : 'rotate'; }
    return s.rotating === true ? 'rotate' : '';
  }

  // The unit label of a drawn value ('' = no unit shown): a plain unit, a fraction or the multi-token label (gl_hstack_unit_once compares these).
  function frUnitLabel(fv: FaceValue): string {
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
  function frColumnRoom(pos: number): number {
    const edge = FL_STRIP_W + FL_EDGE_INSET;
    return pos === FL_CENTER ? FL_SCREEN_W - 2 * edge : Math.floor(FL_SCREEN_W / 2) - edge;
  }

  // Build one column. slots = the list's slots (api.slots()); pos = FL_LEFT / FL_RIGHT / FL_CENTER; simulate = every
  // alarm counts as active; minute = the minute of the day (unused). A group draws as on the watch: rotate its first member,
  // first its first member (while simulating, the first member with an alarm of the others), vstack the rows with their own
  // headers, hstack the row of values (an hstack of one source: the one fused plugin row the phone makes of it).
  function frBuildColumn(slots: any[], pos: number, ctx: FrCtx, simulate: boolean, minute: number): FrColumn {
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
  function frHighlightBox(it: FrItem): FrBox | null {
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
  function frBorderOn(lists: any[][], simulate: boolean): boolean {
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
  function frInBand(w: number, h: number, r: number, x: number, y: number, depth: number): boolean {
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
  function frBandRects(w: number, h: number, r: number, depth: number): FrBox[] {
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
  function frStep(n: number, idx: number, delta: number): number {
    if (n <= 0) { return -1; }
    if (idx < 0 || idx >= n) { return delta < 0 ? n - 1 : 0; }
    const t = idx + delta;
    return (t < 0 || t >= n) ? idx : t;
  }
  // The slot to select after slot idx was removed from a list that now has n slots: the one that took its place,
  // else the last; -1 when none are left.
  function frAfterRemove(n: number, idx: number): number {
    if (n <= 0) { return -1; }
    return idx < n ? idx : n - 1;
  }
  // Where a row moved from index idx of another column lands in a column of nTarget rows (◀ ▶): the same index, at most the end.
  // The rows of the target at or below it move down; nothing is swapped and no Empty is left behind in the source.
  function frMoveTarget(nTarget: number, idx: number): number {
    if (nTarget <= 0 || idx <= 0) { return 0; }
    return idx < nTarget ? idx : nTarget;
  }
  // END face_render

  const STAGE_H = FL_SCREEN_H + 28;    // the watch screen + a strip for the "+" buttons
  const ACCENT = '#ff4700';
  const MIN_TAP_PX = 32;               // the smallest tap target, in CSS px
  const POSITIONS: string[] = ['left', 'center', 'right'];
  const POS_NO: any = { left: FL_LEFT, center: FL_CENTER, right: FL_RIGHT };
  const POS_LABEL: any = { left: 'Left', center: 'Center', right: 'Right' };
  const COLOR_KEYS: string[] = ['SettingColorTime', 'SettingColorBG', 'SettingRevealOnShake', 'SettingDecimalSep',
    'SettingLanguageID', 'SettingAltClockOffset', 'SettingAltClockName', 'SettingAlarmFgColor', 'SettingAlarmBgColor'];

  let started = false;
  let selPos = '';
  let selIdx = -1;
  const state: any = { simulate: false, shake: false, revealOn: false };   // what the render reads besides the lists and the settings
  const MAX_SCALE = 1.25;   // about 250 css px wide: room around the face on a phone (it filled the width at 1.5+)
  let scale = MAX_SCALE;
  let canvasCtx: any = null;
  const widths: any = {};

  function esc(s: any): string {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function registry(pos: string): any { return (win && win.__aikaWl) ? win.__aikaWl[pos] : null; }
  function allRegistered(): boolean {
    for (let i = 0; i < POSITIONS.length; i++) { if (!registry(POSITIONS[i])) { return false; } }
    return true;
  }
  function clayItem(key: string): any {
    try { return clayConfig.getItemByMessageKey(key); } catch (e) { return null; }
  }
  function setting(key: string, def: any): any {
    const it = clayItem(key);
    if (!it || typeof it.get !== 'function') { return def; }
    try {
      const v = it.get();
      return (v === undefined || v === null || v === '') ? def : v;
    } catch (e) { return def; }
  }

  // Text width in watch px of `text` in the stand-in of watch font `font` (a canvas; window.__aikaFaceMeasure
  // replaces it, for tests and previews without a canvas).
  function measureText(text: string, font: number): number {
    const key = font + '|' + text;
    if (widths[key] !== undefined) { return widths[key]; }
    let w = -1;
    try {
      if (win && typeof win.__aikaFaceMeasure === 'function') {
        w = win.__aikaFaceMeasure(text, font);
      } else {
        if (!canvasCtx) { canvasCtx = doc.createElement('canvas').getContext('2d'); }
        if (canvasCtx) { canvasCtx.font = frCssFont(font); w = canvasCtx.measureText(text).width; }
      }
    } catch (e) { w = -1; }
    if (!(w >= 0)) { w = text.length * frFontPx(font) * 0.56; }
    w = Math.round(w);
    widths[key] = w;
    return w;
  }

  function readOpts(): any {
    let h12 = false;
    try { h12 = !!new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12; } catch (e) { h12 = false; }
    const name = setting('SettingAltClockName', 'ALT');
    return {
      hour12: h12,
      lang: parseInt(setting('SettingLanguageID', 0), 10) || 0,
      decimalSeparator: setting('SettingDecimalSep', '.'),
      altTzOffset: parseInt(setting('SettingAltClockOffset', 0), 10) || 0,
      altName: String(name),
    };
  }

  // ---- drawing

  function textSvg(text: string, x: number, baseline: number, font: number, fill: string): string {
    return '<text x="' + x + '" y="' + baseline + '" font-family=\'' + frFontFamily(font).replace(/"/g, '&quot;') + '\' font-weight="' + frFontWeight(font) +
      '" font-size="' + frFontPx(font) + '" fill="' + fill + '" style="font-variant-numeric:tabular-nums;white-space:pre">' + esc(text) + '</text>';
  }

  // The 23 px icons as simple shapes in the foreground colour, at (x, y) in a w x h box.
  // Designed widths of the native icons (face_render.ts FR_ICON_SIZES), the divisor of the horizontal icon scale.
  const FR_NATIVE_W: any = { battery: 14, bt: 14, sleep_bar: 12, steps: 17, heart: 20, sleep: 18, deep_sleep: 18 };

  function iconSvg(fv: any, x: number, y: number, w: number, h: number, fg: string, bgc: string): string {
    const k = fv.icon;
    let g = '';
    if (k === 'plugin' && fv.bmp) {   // the stored bitmap: ink = the stroke colour, fill = the fill colour (theme.c)
      g = '<g shape-rendering="crispEdges">' + faceIconPaths(fv.bmp, fg, bgc, bgc) + '</g>';
    } else if (k === 'battery') {
      g = '<rect x="4" y="0" width="6" height="3" fill="' + fg + '"/><rect x="1" y="4" width="12" height="18" rx="2" fill="none" stroke="' + fg +
        '" stroke-width="2"/><rect x="4" y="11" width="6" height="8" fill="' + fg + '"/>';
    } else if (k === 'bt') {
      g = '<polyline points="0,6 12,16 6,22 6,0 12,6 0,16" fill="none" stroke="' + fg + '" stroke-width="2"/>';
    } else if (k === 'sleep_bar') {
      const bar = (typeof fv.bar === 'number') ? fv.bar : 0.2;
      const fh = Math.round(21 * bar);
      g = '<rect x="0.5" y="0.5" width="11" height="22" fill="none" stroke="' + fg + '"/><rect x="1" y="' + (22 - fh) + '" width="10" height="' + fh + '" fill="' + fg + '"/>';
    } else if (k === 'steps') {
      g = '<ellipse cx="8" cy="15" rx="5" ry="7" fill="' + fg + '"/><circle cx="4" cy="4" r="1.8" fill="' + fg + '"/><circle cx="8" cy="2.5" r="1.8" fill="' + fg +
        '"/><circle cx="12" cy="4" r="1.8" fill="' + fg + '"/>';
    } else if (k === 'heart') {
      g = '<path d="M10 21 C-2 12 2 3 7 3 C9 3 10 4.5 10 6 C10 4.5 11 3 13 3 C18 3 22 12 10 21 Z" fill="' + fg + '"/>';
    } else if (k === 'sleep' || k === 'deep_sleep') {
      g = '<path d="M11 2 A9.5 9.5 0 1 0 17 19 A8 8 0 0 1 11 2 Z" fill="' + fg + '"/>' +
        (k === 'deep_sleep' ? '<text x="12" y="12" font-size="9" font-weight="700" fill="' + fg + '">z</text>' : '');
    } else {   // a plugin icon without a stored bitmap: a neutral placeholder
      g = '<rect x="1.5" y="1.5" width="' + (w - 3) + '" height="' + (h - 3) + '" rx="4" fill="none" stroke="' + fg + '" stroke-width="1.5" opacity=".6"/>' +
        '<path d="M' + (w / 2) + ' ' + (h / 2 - 5) + ' l5 5 l-5 5 l-5 -5 Z" fill="none" stroke="' + fg + '" stroke-width="1.5" opacity=".6"/>';
    }
    if (k !== 'plugin') {   // a native icon is drawn on its designed 14 x 23 / 23 px grid and scaled with the vector to the box
      return '<g transform="translate(' + x + ',' + y + ') scale(' + (w / FR_NATIVE_W[k]) + ',' + (h / FL_ICON_H) + ')">' + g + '</g>';
    }
    return '<g transform="translate(' + x + ',' + y + ')">' + g + '</g>';
  }

  // The plot of a line graph item (widgets.c graph_plot): its box without the tick sides; null = no line graph.
  function plotOf(it: any): any {
    const gq = it.fv.gauge, p = it.placed;
    if (!gq || !gq.graph) { return null; }
    const on = function(c: string): boolean { return String(gq.graph.sides).indexOf(c) !== -1; };
    return { x: p.valueX + flGfxGraphTicksW(on('l'), false), y: p.valueY + p.valueH - gq.h + flGfxGraphTicksH(false, on('t')),
      w: gq.w - flGfxGraphTicksW(on('l'), on('r')), h: gq.h - flGfxGraphTicksH(on('b'), on('t')) };
  }
  function roundRectPath(b: any, r: number): string {
    const a = 'a' + r + ' ' + r + ' 0 0 1 ';
    return 'M' + (b.x + r) + ' ' + b.y + 'h' + (b.w - 2 * r) + a + r + ' ' + r + 'v' + (b.h - 2 * r) + a + '-' + r + ' ' + r + 'h-' + (b.w - 2 * r) + a + '-' + r + ' -' + r + 'v-' + (b.h - 2 * r) + a + r + ' -' + r + 'z';
  }

  // A line graph at (x, y): widgets.c draw_graph (the plot inside the box: the area from the curve to the bottom column by column in fg; a
  // gap or no points = an empty column, no points at all = the 1 px baseline), the axis ticks outside the plot and, with time ticks off,
  // the now cut, a 1 x 2 px notch in the background colour inside the floor band.
  // tfg = the ticks' colour (the alarm foreground on a highlighted graph, whose plot keeps fg / bgc).
  function graphSvg(gq: any, x: number, y: number, fg: string, bgc: string, tfg: string): string {
    const q = gq.graph, pts = q.pts, n = pts.length, ticks = q.ticks || [0, 0, 0, 0];
    const sides = String(q.sides), on = function(c: string): boolean { return sides.indexOf(c) !== -1; };
    const left = flGfxGraphTicksW(on('l'), false), top = flGfxGraphTicksH(false, on('t'));
    const w = gq.w - flGfxGraphTicksW(on('l'), on('r')), h = gq.h - flGfxGraphTicksH(on('b'), on('t'));
    const timeSide = on('b') || on('t');
    const rect = function(r: any, fill?: string): string {
      return r.w > 0 && r.h > 0 ? '<rect x="' + r.x + '" y="' + r.y + '" width="' + r.w + '" height="' + r.h + '"' + (fill ? ' fill="' + fill + '"' : '') + '/>' : '';
    };
    const tops: number[] = [];
    for (let c = 0; c < w; c++) { tops.push(n > 0 ? flGfxGraphTop(flGfxGraphLevel(pts, c, w), h) : h - 1); }
    let s = '<g transform="translate(' + (x + left) + ',' + (y + top) + ')" shape-rendering="crispEdges" fill="' + fg + '">';
    for (let c = 0; c < w; ) {   // runs of columns with the same top are one rect
      let e = c + 1;
      while (e < w && tops[e] === tops[c]) { e++; }
      if (tops[c] < h) { s += rect({ x: c, y: tops[c], w: e - c, h: h - tops[c] }); }
      c = e;
    }
    const ty = flGfxValueTicks(ticks[2], n > 0 && (on('l') || on('r')) ? ticks[3] : 0, h);
    for (let i = 0; i < (ty.bar ? 1 : ty.count); i++) {
      const r = flGfxValueTickRect(ty, i, h);
      s += (on('l') ? rect(r, tfg) : '') + (on('r') ? rect({ x: w, y: r.y, w: r.w, h: r.h }, tfg) : '');
    }
    const tx = flGfxTimeTicks(ticks[0], timeSide ? ticks[1] : 0, n, w);
    for (let i = 0; i < (tx.bar ? 1 : tx.count); i++) {
      const r = flGfxTimeTickRect(tx, i, n, w, h);
      s += (on('b') ? rect(r, tfg) : '') + (on('t') ? rect({ x: r.x, y: -r.h, w: r.w, h: r.h }, tfg) : '');
    }
    const cx = n > 0 && !timeSide ? flGfxGraphTickX(q.nowP, n, w) : -1;
    if (cx >= 0 && tops[cx] < h) { s += rect(flGfxGraphTickRect(cx, h), bgc); }
    return s + '</g>';
  }

  // A bar at (x, y): the shapes widgets.c draw_gauge fills (rounded outlined body, gap, fill; the battery style adds the nub).
  function gaugeSvg(gq: any, x: number, y: number, fg: string, bgc: string): string {
    const geo = flGaugeGeo(gq.horiz ? gq.w : gq.h, gq.horiz ? gq.h : gq.w, !gq.horiz, gq.battery ? FL_GAUGE_BATTERY : FL_GAUGE_BAR);
    const f = flGaugeFillRect(geo, gq.fillPx);
    let s = '<g transform="translate(' + x + ',' + y + ')" shape-rendering="crispEdges">';
    s += (geo.nub.w > 0 ? '<rect x="' + geo.nub.x + '" y="' + geo.nub.y + '" width="' + geo.nub.w + '" height="' + geo.nub.h + '" fill="' + fg + '"/>' : '') +
        '<rect x="' + geo.body.x + '" y="' + geo.body.y + '" width="' + geo.body.w + '" height="' + geo.body.h + '" rx="2" fill="' + fg + '"/>' +
        '<rect x="' + (geo.body.x + geo.border) + '" y="' + (geo.body.y + geo.border) + '" width="' + (geo.body.w - 2 * geo.border) + '" height="' +
        (geo.body.h - 2 * geo.border) + '" rx="1" fill="' + bgc + '"/>';
    if (f.w > 0 && f.h > 0) { s += '<rect x="' + f.x + '" y="' + f.y + '" width="' + f.w + '" height="' + f.h + '" fill="' + fg + '"/>'; }
    return s + '</g>';
  }

  // afg = the alarm foreground: the value of a highlighted widget (its icon, for an icon-only one) is drawn in it.
  function itemSvg(it: any, fg: string, afg: string, bg: string, abg: string): string {
    const p = it.placed;
    const b = it.box;
    if (it.hitOnly && !it.hidden) { return groupBadge(it); }   // the slot's parts draw it; this is its frame
    if (it.empty || it.hidden || (it.fv && it.fv.blank)) {
      let hd = '';
      if (!it.empty && !it.hidden && p.hasHead && it.headText !== '' && frRevealShows(!!state.revealOn, !!it.rvHead, !!state.shake)) {   // a blank plugin value keeps its header
        hd = textSvg(it.headText, p.headX, p.headY + flHeaderBaseline(it.headFont, it.headText), it.headFont, fg);
      }
      return hd + '<rect x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h + '" rx="3" fill="none" stroke="' + fg +
        '" stroke-opacity=".4" stroke-dasharray="3 2"/>';
    }
    let g = '';
    const fv = it.fv;
    const hl = !!it.highlight;
    // "Only when awake": the room stays, the part is drawn only while the shake is previewed (the global switch on)
    const showUnit = frRevealShows(!!state.revealOn, !!it.rvUnit, !!state.shake);
    const showHead = frRevealShows(!!state.revealOn, !!it.rvHead, !!state.shake);
    if (p.hasHead && it.headText !== '' && showHead) {   // above the highlight boxes (drawn first), in the foreground colour
      g += textSvg(it.headText, p.headX, p.headY + flHeaderBaseline(it.headFont, it.headText), it.headFont, fg);
    }
    if (fv.gauge) {   // a bar instead of the number
      const gy = p.valueY + p.valueH - fv.gauge.h;
      g += fv.gauge.graph ? graphSvg(fv.gauge, p.valueX, gy, fg, bg, hl ? afg : fg) : gaugeSvg(fv.gauge, p.valueX, gy, hl ? afg : fg, hl ? abg : bg);   // on the digit baseline: a horizontal bar is thinner than the row
    } else if (fv.value !== '') {
      g += textSvg(fv.value, p.valueX, p.valueY + FL_METRICS[it.font].digitH, it.font, hl ? afg : fg);
    }
    if (p.iconW > 0 && (showUnit || !(fv.tokens || fv.fraction || fv.unit !== ''))) {   // (a unit only on a shake is hidden; an icon never is)
      if (fv.tokens) {
        const ue = frUnitExtent(fv.tokens, { measure: measureText });
        const fr = flUnitFractionLayout(FL_UNIT_FONT, fv.tokens);
        const x0 = p.iconX + Math.floor((p.iconW - ue.w) / 2);
        for (let k = 0; k < fv.tokens.length; k++) {
          const tk = fv.tokens[k], tx = x0 + ue.xs[k];
          if (tk.frac) {
            const nw = measureText(tk.top, FL_UNIT_FONT), dw = measureText(tk.bot, FL_UNIT_FONT);
            g += textSvg(tk.top, tx + Math.floor((ue.ws[k] - nw) / 2), p.iconY + fr.numBase, FL_UNIT_FONT, fg);
            g += textSvg(tk.bot, tx + Math.floor((ue.ws[k] - dw) / 2), p.iconY + fr.h, FL_UNIT_FONT, fg);
            g += '<rect x="' + tx + '" y="' + (p.iconY + fr.ruleY) + '" width="' + ue.ws[k] + '" height="1" fill="' + fg + '"/>';
          } else {
            const ink = FL_METRICS[FL_UNIT_FONT].digitH;
            g += textSvg(tk.top, tx, p.iconY + flCenterOffset(fr.h, ink) + ink, FL_UNIT_FONT, fg);
          }
        }
      } else if (fv.fraction) {
        const fr = flFractionLayout(FL_UNIT_FONT, fv.fraction.num);
        const nw = measureText(fv.fraction.num, FL_UNIT_FONT), dw = measureText(fv.fraction.den, FL_UNIT_FONT);
        g += textSvg(fv.fraction.num, p.iconX + Math.floor((p.iconW - nw) / 2), p.iconY + fr.numBase, FL_UNIT_FONT, fg);
        g += textSvg(fv.fraction.den, p.iconX + Math.floor((p.iconW - dw) / 2), p.iconY + fr.h, FL_UNIT_FONT, fg);
        g += '<rect x="' + p.iconX + '" y="' + (p.iconY + fr.ruleY) + '" width="' + p.iconW + '" height="1" fill="' + fg + '"/>';
      } else if (fv.unit !== '') {
        g += textSvg(fv.unit, p.iconX, p.iconY + FL_METRICS[FL_UNIT_FONT].digitH, FL_UNIT_FONT, fg);
      } else if (fv.icon) {
        g += iconSvg(fv, p.iconX, p.iconY, p.iconW, p.iconH, (hl && fv.value === '') ? afg : fg, (hl && fv.value === '') ? abg : bg);
      }
    }
    return '<g>' + g + groupBadge(it) + '</g>';
  }

  // The small glyph of a group's type beside its slot (what the list rows call it).
  function groupBadge(it: any): string {
    if (!it.group || it.part) { return ''; }
    const glyph = it.group === 'rotate' ? '&#128257;' : (it.group === 'vstack' ? '&#9776;' : (it.group === 'hstack' ? '&#8644;' : '&#9888;'));
    let cue = '';
    if (it.warn) {   // a member without an alarm is never shown (the list says "No alarm — never shown"): a small amber warning triangle under the badge
      const cx = it.box.x + it.box.w + 5, cy = it.box.y + 11;
      cue = '<path class="wf-warn" d="M' + (cx - 4) + ' ' + (cy + 8) + ' L' + cx + ' ' + cy + ' L' + (cx + 4) + ' ' + (cy + 8) + ' Z" fill="#ffb300" stroke="#222" stroke-width=".6" stroke-linejoin="round"/>' +
        '<rect x="' + (cx - .5) + '" y="' + (cy + 3) + '" width="1" height="2.6" fill="#222"/><rect x="' + (cx - .5) + '" y="' + (cy + 6.2) + '" width="1" height="1" fill="#222"/>';
    }
    return '<text x="' + (it.box.x + it.box.w + 1) + '" y="' + (it.box.y + 8) + '" font-size="8">' + glyph + '</text>' + cue;
  }

  // The tap area of an item: its box, grown to the smallest comfortable size around its centre.
  function hitBox(b: any): any {
    const minPx = Math.ceil(MIN_TAP_PX / scale);
    const w = b.w < minPx ? minPx : b.w, h = b.h < minPx ? minPx : b.h;
    return { x: b.x - Math.floor((w - b.w) / 2), y: b.y - Math.floor((h - b.h) / 2), w: w, h: h };
  }

  // Everything the render needs, per column: the api, its slots and the built column.
  function buildAll(): any {
    const opts = readOpts();
    const now = new Date();
    const minute = now.getHours() * 60 + now.getMinutes();
    const out: any = { cols: {}, afg: frColor(setting('SettingAlarmFgColor', 0xFFFFFF)), abg: frColor(setting('SettingAlarmBgColor', 0xFF0000)),
      fg: frColor(setting('SettingColorTime', 0x000000)), bg: frColor(setting('SettingColorBG', 0xFFFFFF)), opts: opts, now: now };
    for (let i = 0; i < POSITIONS.length; i++) {
      const pos = POSITIONS[i];
      const api = registry(pos);
      const ctx: any = { now: now, opts: opts, cat: api.catalogue(), defaultFont: api.defaultFont, measure: measureText,
        headerText: api.headerText, fuse: api.fuse, centre: pos === 'center' };
      const slots = api.slots();
      out.cols[pos] = { api: api, slots: slots, ctx: ctx, col: frBuildColumn(slots, POS_NO[pos], ctx, !!state.simulate, minute) };
    }
    return out;
  }

  // The stage (an SVG string) for the built columns and the current selection.
  function stageSvg(m: any): string {
    let s = '<svg class="wf-svg" viewBox="0 0 ' + FL_SCREEN_W + ' ' + STAGE_H + '" width="' + Math.round(FL_SCREEN_W * scale) + '" height="' +
      Math.round(STAGE_H * scale) + '" xmlns="http://www.w3.org/2000/svg">';
    s += '<rect x="0" y="0" width="' + FL_SCREEN_W + '" height="' + FL_SCREEN_H + '" rx="6" fill="' + m.bg + '" stroke="#888" stroke-width="1"/>';
    let hits = '';
    let selBox = '';
    const lists: any[] = [];
    for (let i = 0; i < POSITIONS.length; i++) { lists.push(m.cols[POSITIONS[i]].slots); }
    if (frBorderOn(lists, !!state.simulate)) {   // the alarm border: the band round the screen edge
      const rs = frBandRects(FL_SCREEN_W, FL_SCREEN_H, FR_CORNER_R, FR_BAND_DEPTH);
      let d = '';
      for (let r = 0; r < rs.length; r++) { d += 'M' + rs[r].x + ' ' + rs[r].y + 'h' + rs[r].w + 'v' + rs[r].h + 'h-' + rs[r].w + 'z'; }
      s += '<path d="' + d + '" fill="' + m.abg + '"/>';
    }
    for (let i = 0; i < POSITIONS.length; i++) {   // the highlight rectangles first, so no neighbour's ink is painted over
      const c = m.cols[POSITIONS[i]];
      for (let k = 0; k < c.col.items.length; k++) {
        const hb = frHighlightBox(c.col.items[k]);
        if (hb && hb.w > 0 && hb.h > 0) {
          const hole = plotOf(c.col.items[k]);
          if (hole) {   // a line graph: only the frame around its plot (the ticks' area) is highlighted
            s += '<path class="wf-hl" fill-rule="evenodd" d="' + roundRectPath(hb, FR_HL_RADIUS) + 'M' + hole.x + ' ' + hole.y + 'h' + hole.w + 'v' + hole.h + 'h-' + hole.w + 'z" fill="' + m.abg + '"/>';
            continue;
          }
          s += '<rect class="wf-hl" x="' + hb.x + '" y="' + hb.y + '" width="' + hb.w + '" height="' + hb.h + '" rx="' + FR_HL_RADIUS + '" fill="' + m.abg + '"/>';
        }
      }
    }
    for (let i = 0; i < POSITIONS.length; i++) {
      const pos = POSITIONS[i];
      const c = m.cols[pos];
      for (let k = 0; k < c.col.items.length; k++) {
        const it = c.col.items[k];
        s += itemSvg(it, m.fg, m.afg, m.bg, m.abg);
        if (it.part) { continue; }   // a piece of a stack: the slot's frame item has the tap area
        const hb = hitBox(it.box);
        hits += '<rect class="wf-hit" data-pos="' + pos + '" data-idx="' + it.src + '" x="' + hb.x + '" y="' + hb.y + '" width="' + hb.w +
          '" height="' + hb.h + '" fill="transparent"/>';
        if (pos === selPos && it.src === selIdx) {
          selBox += '<rect x="' + (it.box.x - 2) + '" y="' + (it.box.y - 1) + '" width="' + (it.box.w + 4) + '" height="' + (it.box.h + 2) +
            '" rx="3" fill="none" stroke="' + ACCENT + '" stroke-width="1.5"/>';
        }
      }
    }
    s += selBox + hits;
    // the "+" buttons under the screen
    for (let i = 0; i < POSITIONS.length; i++) {
      const pos = POSITIONS[i];
      const full = m.cols[pos].api.full() !== '';
      const cx = 34 + i * 66;
      s += '<g class="wf-add" data-pos="' + pos + '"' + (full ? ' opacity=".35"' : '') + ' style="cursor:pointer"><rect x="' + (cx - 30) + '" y="' + (FL_SCREEN_H + 4) +
        '" width="60" height="22" rx="5" fill="#767676"/><text x="' + cx + '" y="' + (FL_SCREEN_H + 19) + '" font-size="10" fill="#fff" text-anchor="middle" font-family="sans-serif">+ ' +
        POS_LABEL[pos] + '</text></g>';
    }
    return s + '</svg>';
  }

  // ---- selection and the panel

  function validSel(m: any): boolean {
    return selPos !== '' && !!m.cols[selPos] && selIdx >= 0 && selIdx < m.cols[selPos].slots.length;
  }

  function stateNote(c: any, idx: number): string {
    const st = c.col.state[idx];
    const e = c.slots[idx];
    let note = '';
    for (let w = 0; w < c.col.wide.length; w++) {
      if (c.col.wide[w].src === idx) { note = 'Wider than its column: ' + c.col.wide[w].w + ' px, about ' + c.col.wide[w].room + ' px fit. The values may overlap their neighbours.'; }
    }
    if (st.kind === 'covered') { note = 'Its place shows the widget that replaces it.'; }
    else if (st.kind === 'off') {
      const pl = e && e.alarm ? e.alarm.place : '';
      note = pl === 'replace' ? 'Replaces the widget above only while its alarm is on: not drawn now.' : 'Hidden until its alarm is on: not drawn now.';
    }
    return note;
  }

  function renderPanel(m: any): void {
    const panel = root.querySelector('.wf-panel') as HTMLElement;
    if (!validSel(m)) {
      let fullNotes = '';
      for (let q = 0; q < POSITIONS.length; q++) { const nt = m.cols[POSITIONS[q]].api.note(); if (nt !== '') { fullNotes += '<div class="wf-note">' + esc(nt) + '</div>'; } }
      panel.innerHTML = fullNotes + '<div class="wf-hint">Tap a widget on the face to change it, move it or remove it. ' +
        'Dashed outlines are empty slots. A group (take turns, stacked, side by side, swap on alarm) is made from a widget: open it and use Group with…</div>';
      return;
    }
    // A text field of the panel being typed in stays: rebuilding it (a resize as the phone's keyboard opens, a live redraw) would drop the
    // focus and close the keyboard. The field's own handlers keep the model; its `change` (the blur) redraws everything.
    const ae = root.ownerDocument.activeElement as HTMLElement | null;
    if (ae && ae.tagName === 'INPUT' && panel.contains(ae)) { return; }
    const c = m.cols[selPos];
    const n = c.slots.length;
    const e = c.slots[selIdx];
    const note = stateNote(c, selIdx);
    panel.innerHTML = '<div class="wf-title">' + POS_LABEL[selPos].toUpperCase() + ' &middot; ' + (selIdx + 1) + ' / ' + n + '</div>' +
      (note !== '' ? '<div class="wf-note">' + esc(note) + '</div>' : '') +
      (c.api.note() !== '' ? '<div class="wf-note">' + esc(c.api.note()) + '</div>' : '') +
      '<div class="wf-sumhost"></div>';
    const buttons =
      '<button type="button" class="wl-left" data-act="left" title="Move to the column on the left"' + (selPos === 'left' ? ' disabled' : '') + '>&#9664;</button>' +
      '<button type="button" class="wl-up" data-act="up" title="Move up"' + (selIdx === 0 ? ' disabled' : '') + '>&#9650;</button>' +
      '<button type="button" class="wl-down" data-act="down" title="Move down"' + (selIdx === n - 1 ? ' disabled' : '') + '>&#9660;</button>' +
      '<button type="button" class="wl-right" data-act="right" title="Move to the column on the right"' + (selPos === 'right' ? ' disabled' : '') + '>&#9654;</button>' +
      '<button type="button" class="wl-del" data-act="del" title="Remove">&#10005;</button>';
    c.api.renderPanel(selIdx, panel.querySelector('.wf-sumhost') as HTMLElement, buttons);
  }

  // Redraw the stage and the panel from the lists, the settings and `state`.
  function render(): void {
    if (!started || !allRegistered()) { return; }
    const w = root.clientWidth;
    if (w > 0) { scale = Math.max(1, Math.min(MAX_SCALE, Math.floor(w / FL_SCREEN_W * 100) / 100)); }
    state.revealOn = setting('SettingRevealOnShake', false) === true;   // the global switch: the "Only when awake" parts hide until the shake is previewed
    const m = buildAll();
    if (!validSel(m)) { selPos = ''; selIdx = -1; }
    (root.querySelector('.wf-shake') as HTMLElement).style.display = state.revealOn ? '' : 'none';
    (root.querySelector('.wf-shake input') as HTMLInputElement).checked = !!state.shake;
    (root.querySelector('.wf-sim input') as HTMLInputElement).checked = !!state.simulate;
    (root.querySelector('.wf-stage') as HTMLElement).innerHTML = stageSvg(m);
    renderPanel(m);
  }

  function select(pos: string, idx: number): void {
    for (let i = 0; i < POSITIONS.length; i++) { const a = registry(POSITIONS[i]); if (a && a.note() !== '') { a.setNote(''); } }   // (a refusal's note goes with the old selection)
    selPos = pos; selIdx = idx;
    render();
  }

  // Offer an undo for what `poss` (the positions) held before: setSlots on each, then the selection as it was.
  function offerUndo(msg: string, before: any, poss: string[], sel0: string, idx0: number): void {
    const api = registry(poss[0]);
    if (!api) { return; }
    api.snack(msg, function() {
      for (let i = 0; i < poss.length; i++) { const a = registry(poss[i]); if (a) { a.setSlots(before[poss[i]]); } }
      selPos = sel0; selIdx = idx0;
      render();
    }, poss);
  }

  // ◀ ▶: the selected row goes to the next column (dir -1 left, +1 right) at the same index (at most the end); refused, with a note, when the
  // column has no room for it (rows, bytes, plugin readings).
  function moveAcross(dir: number): void {
    const from = selPos, fromIdx = selIdx;
    const ti = POSITIONS.indexOf(from) + dir;
    if (ti < 0 || ti >= POSITIONS.length) { return; }
    const target = POSITIONS[ti];
    const src = registry(from), dst = registry(target);
    if (!src || !dst) { return; }
    const slot = src.slots()[fromIdx];
    if (!slot) { return; }
    const msg = dst.acceptMessage(slot, from, fromIdx);
    if (msg !== '') { src.setNote('Not moved to ' + POS_LABEL[target] + '. ' + msg); return; }
    const before: any = {};
    before[from] = src.slots();
    before[target] = dst.slots();
    const at = frMoveTarget(before[target].length, fromIdx);
    selPos = target; selIdx = at;   // first: the redraws the two changes trigger must find a valid selection
    dst.insert(at, slot);
    src.remove(fromIdx);
    render();
    offerUndo('Moved to ' + POS_LABEL[target], before, [from, target], from, fromIdx);
  }

  function act(name: string): void {
    const api = registry(selPos);
    if (!api || selIdx < 0) { return; }
    const n = api.slots().length;
    if (name === 'left' || name === 'right') { moveAcross(name === 'left' ? -1 : 1); }
    else if (name === 'up' || name === 'down') { selIdx = api.move(selIdx, name === 'up' ? -1 : 1); render(); }
    else if (name === 'del') {
      const gone = selIdx;
      const pos0 = selPos;
      const before: any = {};
      before[pos0] = api.slots();
      selIdx = frAfterRemove(n - 1, gone);   // set first: the redraw the removal triggers must find a valid selection
      if (selIdx < 0) { selPos = ''; }
      api.remove(gone);
      render();
      offerUndo('Widget removed', before, [pos0], pos0, gone);
    }
  }

  root.addEventListener('change', function(ev: Event) {
    const t = ev.target as HTMLInputElement;
    if (t && t.closest && t.closest('.wf-sim')) { state.simulate = !!t.checked; render(); }
    if (t && t.closest && t.closest('.wf-shake')) { state.shake = !!t.checked; render(); }
  });

  root.addEventListener('click', function(ev: Event) {
    const t = ev.target as HTMLElement;
    if (!t || !t.closest) { return; }
    const hit = t.closest('.wf-hit') as HTMLElement;
    if (hit) { select(hit.getAttribute('data-pos') as string, parseInt(hit.getAttribute('data-idx') as string, 10)); return; }
    const add = t.closest('.wf-add') as HTMLElement;
    if (add) {
      const pos = add.getAttribute('data-pos') as string;
      const api = registry(pos);
      if (!api) { return; }
      const ni = api.add();
      if (ni >= 0) { selPos = pos; selIdx = ni; render(); }   // an Empty slot, selected: edit it from the panel / tap
      return;
    }
    const btn = t.closest('button[data-act]') as HTMLElement;
    if (btn && !(btn as HTMLButtonElement).disabled) { act(btn.getAttribute('data-act') as string); }
  });

  // ---- start: all three lists must have registered (they initialise after this component)
  function start(): void {
    if (started || !allRegistered()) { return; }
    started = true;
    for (let i = 0; i < POSITIONS.length; i++) { registry(POSITIONS[i]).onChange(render); }
    for (let i = 0; i < COLOR_KEYS.length; i++) {
      const it = clayItem(COLOR_KEYS[i]);
      if (it && typeof it.on === 'function') { it.on('change', render); }
    }
    if (win && win.addEventListener) { win.addEventListener('resize', render); }
    if (win && win.setInterval) { win.setInterval(render, 30000); }   // the clock moves on
    if (win && win.ResizeObserver) {   // the section opens: the width appears (and changes with the window)
      let lastW = root.clientWidth;
      new win.ResizeObserver(function() {
        if (Math.abs(root.clientWidth - lastW) > 1) { lastW = root.clientWidth; render(); }
      }).observe(root);
    }
    render();
  }
  self._wfRender = render;
  self._wfState = state;
  if (clayConfig && clayConfig.on && clayConfig.EVENTS) { clayConfig.on(clayConfig.EVENTS.AFTER_BUILD, start); }
  start();
}

const widgetFaceComponent = {
  name: 'widgetFace',
  template: '<div class="component component-widget-face wf-root"><div class="wf-stage"></div>' +
    // the toggle is Clay's own toggle markup (component-toggle), so it looks like every other switch on the page
    '<div class="component component-toggle wf-sim"><label class="tap-highlight"><span class="label">Show as if alarms are on</span>' +
    '<span class="input"><input type="checkbox"><span class="graphic"><span class="slide"></span><span class="marker"></span></span></span>' +
    '</label></div>' +
    // Preview shake: draws the units and headers that show only on a shake (shown while "Show units & headers when you wake the watch" is on)
    '<div class="component component-toggle wf-shake" style="display:none"><label class="tap-highlight"><span class="label">Preview awake (show units &amp; headers)</span>' +
    '<span class="input"><input type="checkbox"><span class="graphic"><span class="slide"></span><span class="marker"></span></span></span>' +
    '</label></div><div class="wf-panel"></div></div>',
  // Clay's base theme styles `button { min-width: 12rem; margin: 0 auto }`: the panel buttons override it.
  style:
    '.wf-root{margin:0}' +
    '.wf-stage{text-align:center;line-height:0}' +
    '.wf-svg{max-width:100%;height:auto}' +
    '.wf-hit,.wf-add{cursor:pointer}' +
    '.wf-sim,.wf-shake{margin:6px 0 0 0}' +
    // Clay pads a toggle's label sideways (a section toggle has no padding of its own); inside this padded component it would be doubled
    '.wf-root .wf-sim,.wf-root .wf-shake{padding:0}.wf-root .wf-sim label,.wf-root .wf-shake label{padding-left:0;padding-right:0}' +
    '.wf-panel{margin:8px 0 0 0}' +
    '.wf-title{font-weight:bold;font-size:.8rem;margin:0 0 4px 0}' +
    '.wf-note{color:#ffd24d;font-size:.72rem;font-weight:normal}' +
    '.wf-hint{color:#bbb;font-size:.8rem}' +
    '.wf-sumhost{margin:4px 0 6px 0}' +
    // the summary shows the widget's name and its font (full name); no identifier / header letters
    '.wf-sumhost .wl-idt,.wf-sumhost .wl-hdr{display:none}' +
    '.wf-sumhost .wl-fnt{font-size:.75rem}' +
    '.wf-sumhost button[disabled]{opacity:.35}',
  manipulator: {
    // Nothing to store: no messageKey, so Clay never serialises it.
    get: function(this: any): any { return ''; },
    set: function(this: any, _value: any) { return this; },
  },
  defaults: {},
  initialize: widgetFaceInitialize,
};

export = widgetFaceComponent;
