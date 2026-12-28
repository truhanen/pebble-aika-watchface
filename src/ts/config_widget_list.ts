// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Clay custom component "widgetList": a reorderable list of widget slots. Each row is a
   one-line summary (label, compact font, identifier, up / down / remove); tapping the label
   opens the widget picker dialog (config_widget_dialog.ts, inlined below) where the widget,
   its plugin reading, font and identifier are chosen. A group row (type: rotate, vstack, hstack, first) has its options (an interval, or the hstack's delimiter) and member rows (move, remove) that open the same dialog. The component value is an
   array of slot objects:
     { id, ident, font }                                  native widget
     { id: 'p', sel: {plugin, category, item, instanceId?, property, shape, iconProperty?,
                      label?}, ident, font }              plugin widget (src/ts/plugin_slots_alloc.ts
                                                          turns these into ids 144..175 at save)
     { group: 'rotate'|'vstack'|'hstack'|'first', interval?, delim?, members: [{...}, ...] }
                                                          (a stored { rotating: true, ... } without `group` reads as rotate; a member may be
                                                          a fused hstack, { group: 'hstack', members }, the only nesting)
   `ident` is 'icon' | 'unit' | 'none' | 'iconly' (the icon alone, for widgets with an icon): what stands beside the value (older entries: hide -> 'none').
   `font` is 0..16 (widget_options.ts FONT_OPTIONS) or 31 = the position's default
   font. Older stored values (a flat marker-encoded int array: 255, count, interval,
   members..., hide flag as 0x20 in the id, no font) are still parsed (valueToSlots), and 1.x
   plugin rows (id 144+n, selection in the old Plugins section) are migrated (migrateLegacyEntry).
   The optional `max` config option caps the number of top-level rows (no list uses it
   any more; "+ Add widget" is hidden when full). See also
   widget_list_payload.ts + src/c/widget_list.c and docs/widget_contract.md.
   Clay serializes this object via toSource() and re-evals it in
   the config webview, so EVERY function here MUST be self-contained: no module-scope
   helper, no import at runtime, no TS downlevel helper (__spreadArray/_this), no
   spread/destructuring. Native DOM + native array methods only. */

function widgetListInitialize(this: any, _minified: any, clayConfig: any): void {
  const self = this;
  const root: HTMLElement = self.$element[0];
  const cfgMax = parseInt(self.config && self.config.max, 10);
  const MAX = (cfgMax > 0 && cfgMax < 16) ? cfgMax : 16;   // max top-level rows
  const MAX_MEMBERS = 6;
  const MAX_LIST_BYTES = 64;      // the watch's list cap (widget_list_payload.ts MAX_LIST_BYTES): 2 bytes a plain slot, 3 + 2 n a group of n
  const DEFAULT_INTERVAL = 3;     // 1 min
  // Font the watch uses for FONT_DEFAULT in this list (5 side lists, 7 centre column).
  const cfgDefFont = parseInt(self.config && self.config.defaultFont, 10);
  const LEGACY_HIDE_FLAG = 0x20;  // old stored values: hide flag OR-ed into the id
  // Face mode (`face: true`): the list draws no rows; the widgetFace component edits it through the
  // registry api (window.__aikaWl[pos], see the end of initialize).
  const faceMode = !!(self.config && self.config.face);
  const facePos = (self.config && (self.config.pos === 'left' || self.config.pos === 'right')) ? self.config.pos : 'center';
  const changeListeners: (() => void)[] = [];

  // BEGIN dialog
  const ROTATING = 255;
  // Widget groups. A group slot is { group: 'rotate'|'vstack'|'hstack'|'first', interval?, delim?, members: [...] }; a stored
  // { rotating: true } (the older marker, no `group`) reads as a rotate group.
  const GROUP_TYPES: string[] = ['rotate', 'vstack', 'hstack', 'first'];
  const GROUP_MAX_MEMBERS = 6;
  // The type of a group slot ('rotate' | 'vstack' | 'hstack' | 'first'), '' for anything that is not a group.
  function groupTypeOf(e: any): string {
    if (!e || typeof e !== 'object') { return ''; }
    if (typeof e.group === 'string') { return GROUP_TYPES.indexOf(e.group) !== -1 ? e.group : 'rotate'; }
    return e.rotating === true ? 'rotate' : '';
  }
  function isGroupSlot(e: any): boolean { return groupTypeOf(e) !== ''; }
  const FONT_DEFAULT = 31;          // "position default" (the watch picks per list)
  const MAX_FONT = 16;
  const FONT_SIZE_DEFAULT = 12;    // the default (31) of a row whose font only sets a size (a line graph): 2XL Leco 36, digits 25 px (= WL_FONT_SIZE_DEFAULT)
  const PLUGIN_BASE = 144;          // legacy (1.x) plugin widget ids 144..175 = slot n
  const MAX_PLUGIN_SELECTIONS = 32; // = PLUGIN_SLOT_COUNT in src/c/plugin_slots.h

  // An iconProperty icon BESIDE a value follows the widget's font (23 px, 46 in XL and bigger fonts); an icon ALONE (Icon only, an icon / image
  // reading) has its own Height instead (`ih` on the row, see iconHeightRow). The phone asks the plugin for a bitmap of that many px
  // (23..46, the largest it sends = PLUGIN_ICON_MAX_DIM), resamples the trimmed glyph once (plugins_parse.ts fitHeight) and the watch draws it as it arrives.
  // FONT_DIGIT_H = digit_h of src/c/widget_font_metrics.h, tests/plugin_icon_size.test.js checks the table against the metrics header.
  const FONT_DIGIT_H: number[] = [9, 9, 11, 14, 15, 18, 14, 21, 20, 18, 22, 30, 25, 27, 29, 42, 42];
  // The widest digit advance of each font (digit_w of src/c/widget_font_metrics.h): a horizontal bar is 3 of them long. Checked by tests/plugin_icon_size.test.js.
  const FONT_DIGIT_W: number[] = [6, 6, 8, 10, 10, 11, 13, 22, 16, 16, 20, 29, 23, 24, 26, 37, 38];
  const ICON_PX_SMALL = 23;         // = WL_ICON_H: the smallest bitmap of a plugin
  const ICON_PX_LARGE = 46;         // = PLUGIN_ICON_MAX_DIM: the largest bitmap the phone sends
  // The icon-property icon (an icon beside a value) keeps the two sizes: 46 px in XL and bigger fonts (digit ink >= 21), else 23.
  const LARGE_ICON_FONTS: number[] = [7, 10, 11, 12, 13, 14, 15, 16];
  // The resolved font index of a row: FONT_DEFAULT (31) is the list's default font (centre column 7 = XL Bitham,
  // edges 5 = M Gothic); an unknown default is -1.
  function resolveFont(font: number, listDefault: number): number {
    return font === FONT_DEFAULT ? listDefault : font;
  }
  // The icon-property size (23 / 46) for a row font.
  function iconPxFor(font: number, listDefault: number): number {
    return LARGE_ICON_FONTS.indexOf(resolveFont(font, listDefault)) !== -1 ? ICON_PX_LARGE : ICON_PX_SMALL;
  }
  // The Height of an icon alone, in px: native icons 12..46 (wl_native_icon_h), a plugin's bitmap 23..46; the default is 25, what font 12 (2XL Leco
  // 36) used to give (WL_ICON_DEFAULT_H). Stored as `ih` on the row (absent = the default); the watch gets a WidgetGfx icon record for a Height other than 25.
  const ICON_H_DEFAULT = 25, ICON_H_NATIVE_MIN = 12, ICON_H_MAX = 46;
  // Does the row show an icon alone, whose size is its own Height (not its font): a native in Icon only, a plugin icon / image reading, a plugin value's
  // icon property in Icon only?
  function iconHeightRow(row: any): boolean {
    if (!row || typeof row !== 'object' || row.id === 0 || row.id === ROTATING) { return false; }
    if (row.id === 'p') {
      if (!row.sel) { return false; }
      if (isBitmapShape(row.sel.shape)) { return true; }
      return row.ident === 'iconly' && iconOnlyOffered(row);
    }
    return row.ident === 'iconly' && iconOnlyOffered(row);
  }
  // The smallest Height of the row's icon: a native icon is vector (12), a plugin's bitmap is never smaller than 23.
  function iconHeightMin(row: any): number { return row && row.id === 'p' ? ICON_PX_SMALL : ICON_H_NATIVE_MIN; }
  // The Height in px the row's icon alone is drawn at: the stored `ih` clamped to the row's range, else the default.
  function iconHeightOf(row: any): number {
    const n = row && typeof row.ih === 'number' && isFinite(row.ih) && row.ih > 0 ? Math.round(row.ih) : ICON_H_DEFAULT;
    return Math.max(iconHeightMin(row), Math.min(ICON_H_MAX, n));
  }
  // The `ih` to keep on a row (absent = the default 25, also when it does not apply to the row).
  function cleanIh(row: any): number | undefined {
    if (!iconHeightRow(row) || typeof row.ih !== 'number') { return undefined; }
    const h = iconHeightOf(row);
    return h === ICON_H_DEFAULT ? undefined : h;
  }
  // Is the shape a bitmap reading (the icon 'i' or the image 'm')?
  function isBitmapShape(shape: any): boolean {
    const n = normShape(shape);
    return n === 'i' || n === 'm';
  }
  // Does the selection carry a bitmap (an icon / image reading, or a value with an iconProperty)?
  function selHasIcon(sel: any): boolean {
    return !!sel && (isBitmapShape(sel.shape) || !!sel.iconProperty);
  }
  // The bitmap size a selection placed in `font` (list default `listDefault`) asks for: the reading's px for an
  // the font's 23 / 46 for an iconProperty beside a value, 23 for anything else (an icon alone has its Height: placedSel). sel.px stores it when it is not 23.
  function selPxFor(sel: any, font: number, listDefault: number): number {
    if (sel && sel.iconProperty) { return iconPxFor(font, listDefault); }   // beside a value: 23 / 46 by the font (an icon alone: iconHeightOf)
    return ICON_PX_SMALL;
  }
  // A raw stored px that is valid for the selection: 24..46 for an icon / image reading or an iconProperty icon.
  function cleanPx(sel: any, raw: any): number | undefined {
    if (typeof raw !== 'number' || Math.floor(raw) !== raw) { return undefined; }
    if (isBitmapShape(sel.shape) || sel.iconProperty) { return (raw > ICON_PX_SMALL && raw <= ICON_PX_LARGE) ? raw : undefined; }
    return undefined;
  }

  // Font choices; index == font index in the payload. KEEP IN SYNC with
  // src/ts/widget_options.ts FONT_OPTIONS and docs/widget_contract.md.
  const FONT_OPTIONS: string[] = [
    '3XS Gothic',
    '2XS Gothic',
    'XS Gothic',
    'S Gothic',
    'S Roboto',
    'M Gothic',
    'M Leco',
    'XL Bitham',
    'L Droid serif',
    'L Leco',
    'XL Leco',
    '2XL Bitham',
    '2XL Leco 36',
    '2XL Leco 38',
    '3XL Leco',
    '5XL Leco',
    '5XL Leco bold',
  ];
  // Picker order: font indices by rendered width. KEEP IN SYNC with widget_options.ts.
  const FONT_PICKER_ORDER: number[] = [0, 1, 2, 3, 4, 5, 6, 9, 8, 7, 10, 12, 13, 11, 14, 15, 16];

  // Identifier modes of the native widgets. KEEP IN SYNC with identModes() in widget_options.ts
  // (tests/config_widget_list.test.js compares them for every offered id).
  const IDENT_ICON_IDS: number[] = [2, 9, 10, 12, 20, 21, 24, 25, 38];
  const IDENT_UNIT_IDS: number[] = [2, 3, 6, 9, 10, 12, 20, 21, 24, 25, 35];
  const ICONLY_IDS: number[] = [2, 9, 10, 12, 20, 21, 24, 25, 38];
  // The built-in Weather plugin of the phone app (the 1.x weather widgets migrate to it).
  const WEATHER_PLUGIN = '00000000-0000-0000-0001-000000000002';
  // Aika's former own plugin (plugin.js in the pbw): its uuid is the app uuid, package.json `pebble.uuid`
  // (tests/config_apply.test.js keeps the two equal). Aika no longer ships a plugin: rows with this uuid
  // and the 1.x electricity / crypto / currency widgets migrate to Empty.
  const AIKA_PLUGIN = '55a7038e-c87b-432a-8816-50108f72670c';
  // Button labels: V = the value is shown, I = the icon symbol, U = the unit.
  const IDENT_GLYPH: any = { icon: 'VI', unit: 'VU', none: 'V', iconly: 'I' };
  // The dialog's "Beside value" chips use words (Icon / Unit / Nothing); "Icon only" is a choice of the Show as row. The row
  // summaries keep the compact glyphs above.
  const IDENT_WORD: any = { icon: 'Icon', unit: 'Unit', none: 'Nothing', iconly: 'Icon only' };
  // The Beside value choice that shows a text of the user's in the unit's place (stored as ident 'unit' + `unitText`).
  const IDENT_CUSTOM = 'custom';
  const IDENT_TITLE: any = { icon: 'Value + icon', unit: 'Value + unit', none: 'Value only', iconly: 'Icon only' };

  // ---- identifier modes

  // The modes a native widget offers, in order; [] = no identifier.
  function nativeIdentModes(id: number): string[] {
    const out: string[] = [];
    if (IDENT_ICON_IDS.indexOf(id) !== -1) { out.push('icon'); }
    if (IDENT_UNIT_IDS.indexOf(id) !== -1) { out.push('unit'); }
    if (out.length) { out.push('none'); }
    if (ICONLY_IDS.indexOf(id) !== -1) { out.push('iconly'); }   // the icon alone
    return out;
  }
  // The modes a plugin selection offers: an icon property is just the icon; a value with an
  // icon property VI/VU/V/I; a value without one (and a series statistic) VU/V. A boolean or a text has no
  // unit: V / VI / I with an icon property, just V without.
  function selIdentModes(sel: any): string[] {
    if (sel && isBitmapShape(sel.shape)) { return []; }
    if (sel && (sel.shape === 'b' || sel.shape === 'x' || sel.shape === 'l')) { return sel.iconProperty ? ['icon', 'none', 'iconly'] : ['none']; }
    if (sel && sel.iconProperty) { return ['icon', 'unit', 'none', 'iconly']; }
    return ['unit', 'none'];
  }
  function identModesOf(e: any): string[] {
    return e.id === 'p' ? selIdentModes(e.sel) : nativeIdentModes(e.id);
  }
  // The ident a freshly chosen widget starts with: the first offered mode.
  function defaultIdentOf(e: any): string {
    const modes = identModesOf(e);
    return modes.length ? modes[0] : 'icon';
  }
  // A stored ident as shown for this row: itself when offered, else the first mode.
  function resolveIdentOf(e: any, ident: string): string {
    const modes = identModesOf(e);
    if (modes.length === 0) { return 'icon'; }
    if (ident === 'none' || modes.indexOf(ident) !== -1) { return ident; }
    return modes[0];
  }
  // What the row's identifier label shows: a plugin icon property always reads I.
  function identShown(e: any): string {
    if (e.id === 'p' && e.sel && isBitmapShape(e.sel.shape)) { return 'iconly'; }
    return resolveIdentOf(e, e.ident);
  }
  // Has a font setting: every widget and Empty (the font sets the slot height), not a rotating
  // group's header (its members have their own).
  function hasFontRow(e: any): boolean {
    return e.id === 'p' || e.id !== ROTATING;
  }
  function normIdent(raw: any): string {
    if (raw && (raw.ident === 'icon' || raw.ident === 'unit' || raw.ident === 'none' || raw.ident === 'iconly')) { return raw.ident; }
    return (raw && raw.hide) ? 'none' : 'icon';
  }
  function normFont(raw: any): number {
    const f = parseInt(raw, 10);
    return (!isNaN(f) && ((f >= 0 && f <= MAX_FONT) || f === FONT_DEFAULT)) ? f : FONT_DEFAULT;
  }
  // A compact font label for the row: "M G" for M Gothic, "2XL L36" for 2XL Leco 36.
  function fontShort(f: number): string {
    const name = FONT_OPTIONS[f];
    if (!name) { return ''; }
    const parts = name.split(' ');
    let rest = '';
    for (let i = 1; i < parts.length; i++) {
      rest += /^[0-9]+$/.test(parts[i]) ? parts[i] : parts[i].charAt(0).toUpperCase();
    }
    return rest === '' ? parts[0] : parts[0] + ' ' + rest;
  }

  // ---- plugin selections

  // 'n' numeric value (default), 'i' icon, 'm' image, 't' timestamp, 's' series statistic (sel.stat), 'g' line graph of a series (sel.graph), 'b' boolean (On / Off),
  // 'x' short text, 'l' long text (both shown as plain text, cut to the watch's value width).
  // Stored selections of the phone side (plugin_selections) say 'icon' for 'i', 'image' for 'm' and leave 'n' out.
  function normShape(raw: any): string {
    if (raw === 'i' || raw === 'icon') { return 'i'; }
    if (raw === 'm' || raw === 'image') { return 'm'; }
    if (raw === 't') { return 't'; }
    if (raw === 'b') { return 'b'; }
    if (raw === 's') { return 's'; }
    if (raw === 'g') { return 'g'; }
    if (raw === 'x') { return 'x'; }
    if (raw === 'l') { return 'l'; }
    return 'n';
  }
  // The date formats of a timestamp reading (all-day dates and later-day dates): the native DATE widgets' ids and labels
  // (without "DATE "), the same list in the same order as the widget picker's (widget_options.ts STATIC_WIDGETS; a test
  // compares them). KEEP IN SYNC with it and with the date widgets in src/c/date_format.c.
  const DATE_FORMATS: any[] = [[30, 'wkday dd'], [45, 'wkday d'], [31, 'wkday d.m.'], [53, 'wkday m/d'], [32, 'wkday'], [48, 'dd wkday'],
    [47, 'd wkday'], [26, 'd.m.'], [27, 'dd.mm.'], [28, 'dd.mm'], [29, 'd.m.yyyy'], [49, 'm/d'], [50, 'mm/dd'], [51, 'm/d/yyyy'], [33, 'dd mon'], [46, 'd mon'], [52, 'mon d'], [34, 'yyyy-mm-dd']];
  const DATE_FORMAT_DEFAULT = 26;
  // What a timestamp reading shows (today's is always the time): "This week" = 1..6 local days ahead (sel.week), "Later" = 7 or
  // more days ahead (sel.far). The options as [value, label]; 'wd' / 'same' (the defaults) are stored as no field. KEEP IN SYNC
  // with plugins_parse.ts WEEK_MODES / FAR_MODES.
  const WEEK_FORMATS: any[] = [['wd', 'Weekday + time'], ['w', 'Weekday'], ['dt', 'Date + time'], ['d', 'Date'], ['plus', 'Time +']];
  const FAR_FORMATS: any[] = [['same', 'Same as this week'], ['dt', 'Date + time'], ['d', 'Date']];
  const WEEK_IDS: string[] = WEEK_FORMATS.map(function(f: any) { return f[0]; });
  const FAR_IDS: string[] = FAR_FORMATS.map(function(f: any) { return f[0]; });
  const DATE_FORMAT_IDS: number[] = DATE_FORMATS.map(function(f: any) { return f[0]; });
  const STAT_FNS: string[] = ['hi', 'lo', 'avg', 'sum', 'nth'];
  // The Function chips' words (the stored fn values stay hi / lo / avg / sum / nth).
  const STAT_FN_LABEL: any = { hi: 'Highest', lo: 'Lowest', avg: 'Average', sum: 'Total', nth: 'Value at' };
  const STAT_MAX_HOURS = 744;   // 31 days
  // A clean statistic {fn, hours, unit?} (hi/lo/avg/sum over the next 1/60..744 h; nth = the value
  // hours ahead), or null. `hours` is the window in hours whatever the unit, a decimal for a sub-hour series
  // (0.25 = one 15 min step; 4 decimals at most); unit 'd' (kept only then) says the window is counted in whole days
  // (hours is a multiple of 24), so labels can read "3 d". KEEP IN SYNC with plugins_parse.ts cleanStatHours.
  function cleanStat(raw: any): any {
    if (!raw || typeof raw !== 'object') { return null; }
    const h = parseNumber(raw.hours);
    if (STAT_FNS.indexOf(raw.fn) === -1 || isNaN(h) || h < 1 / 60 - 1e-9 || h > STAT_MAX_HOURS) { return null; }
    const hours = Math.round(h * 10000) / 10000;
    const out: any = { fn: raw.fn, hours: hours };
    if (raw.unit === 'd' && hours % 24 === 0) { out.unit = 'd'; }
    const back = parseNumber(raw.back);   // hours the window starts before now (absent = 0); KEEP IN SYNC with plugins_parse.ts cleanStatBack
    if (!isNaN(back) && back > 0) { out.back = Math.round(Math.min(back, STAT_MAX_HOURS) * 10000) / 10000; }
    return out;
  }
  const GRAPH_DEFAULT_HOURS = 24;
  const GRAPH_ALARM_FNS: string[] = ['hi', 'lo', 'avg', 'sum'];
  // One end of the value axis: a fixed value wins and drops the end's bounds, equal bounds are a fixed value, swapped ones are put
  // in order.
  function cleanEnd(out: any, r: any, end: string, draft?: boolean): void {
    const ok = function(v: number) { return !isNaN(v) && Math.abs(v) <= 1e9; };
    const fixed = parseNumber(r[end]);
    if (ok(fixed)) { out[end] = fixed; return; }
    let a = parseNumber(r[end + 'Lo']), b = parseNumber(r[end + 'Hi']);
    if (!draft && ok(a) && ok(b)) {
      if (a === b) { out[end] = a; return; }
      if (a > b) { const t = a; a = b; b = t; }
    }
    if (ok(a)) { out[end + 'Lo'] = a; }
    if (ok(b)) { out[end + 'Hi'] = b; }
  }
  // The window, the range and the axis ticks of a line graph (shape 'g'): {hours (1/60..744, default 24), back? (> 0), min?, max? (a
  // fixed end: any finite number in the reading's unit), minLo?, minHi?, maxLo?, maxHi? (the lowest / highest value an end that
  // follows the window may take), alarmFn? ('hi' | 'lo' | 'avg' | 'sum': what the row's alarm compares; absent = the point at now), tickT? (minutes between time ticks), tickV? (value between value
  // ticks); absent = the default}. Which sides show ticks is gfx.sides. KEEP IN SYNC with plugin_series_graph.ts cleanGraph.
  // `draft` (the dialog while it is edited): the ends and bounds stay as typed, one field at a time, so none is swapped or merged.
  function cleanGraph(raw: any, draft?: boolean): any {
    const r = (raw && typeof raw === 'object') ? raw : {};
    let h = parseNumber(r.hours);
    if (!(h >= 1 / 60 - 1e-9)) { h = GRAPH_DEFAULT_HOURS; }
    const out: any = { hours: Math.round(Math.min(h, STAT_MAX_HOURS) * 10000) / 10000 };
    const back = parseNumber(r.back);
    if (back > 0) { out.back = Math.round(Math.min(back, STAT_MAX_HOURS) * 10000) / 10000; }
    cleanEnd(out, r, 'min', draft);
    cleanEnd(out, r, 'max', draft);
    const tt = parseNumber(r.tickT), tv = parseNumber(r.tickV);
    if (tt > 0) { out.tickT = Math.max(1, Math.round(Math.min(tt, STAT_MAX_HOURS * 60))); }
    if (tv > 0 && tv <= 1e9) { out.tickV = tv; }
    if (GRAPH_ALARM_FNS.indexOf(r.alarmFn) !== -1) { out.alarmFn = r.alarmFn; }
    return out;
  }
  // The default time step of a graph window in minutes: the smallest giving at most 7 steps (the longest window, 31 days, has 5 d). KEEP IN SYNC with
  // plugin_series_graph.ts defaultTickMinutes.
  function graphTickDefault(hours: number): number {
    const steps = [1, 5, 10, 30, 60, 120, 360, 720, 1440, 7200, 14400];
    for (let i = 0; i < steps.length; i++) { if (hours * 60 / steps[i] <= 7 + 1e-9) { return steps[i]; } }
    return steps[steps.length - 1];
  }
  // The unit a plain number typed as a time step is read in, in minutes: the one the default is written in.
  function tickUnit(hours: number): number {
    const d = graphTickDefault(hours);
    return d >= 1440 ? 1440 : (d >= 60 ? 60 : 1);
  }
  const GRAPH_TICK_V_DEFAULT = 5;   // = plugin_series_graph.ts GRAPH_TICK_VALUE_DEFAULT
  // The sides of a line graph's plot that show ticks (gfx.sides): l / r = value ticks, b / t = time ticks; absent = the default.
  const GRAPH_SIDE_ORDER: string = 'lrbt';
  const GRAPH_SIDES_DEFAULT: string = 'lrb';
  function sidesText(on: string): string {
    return GRAPH_SIDE_ORDER.split('').filter(function(c: string) { return on.indexOf(c) !== -1; }).join('');
  }
  function graphSides(gfx: any): string { return gfx && typeof gfx.sides === 'string' ? sidesText(gfx.sides) : GRAPH_SIDES_DEFAULT; }
  // Stored as absent when they are the default ('' = no side).
  function setSides(gfx: any, on: string): void {
    const s = sidesText(on);
    if (s === GRAPH_SIDES_DEFAULT) { delete gfx.sides; } else { gfx.sides = s; }
  }
  // An earlier build stored "no ticks" of an axis as a step of 0: that is now its two sides off (and the default step).
  function migrateGraphSides(raw: any): any {
    const g = raw && raw.id === 'p' && raw.sel && raw.sel.graph;
    if (!g || (g.tickT !== 0 && g.tickV !== 0)) { return raw; }
    const out: any = JSON.parse(JSON.stringify(raw));
    let off = '';
    if (g.tickT === 0) { off += 'bt'; delete out.sel.graph.tickT; }
    if (g.tickV === 0) { off += 'lr'; delete out.sel.graph.tickV; }
    out.gfx = (out.gfx && out.gfx.kind === 'graph') ? out.gfx : { kind: 'graph' };
    setSides(out.gfx, graphSides(out.gfx).split('').filter(function(c: string) { return off.indexOf(c) === -1; }).join(''));
    return out;
  }
  // A time step as text: whole days in "d", whole hours in "h", else minutes.
  function tickTimeText(min: number): string { return min >= 1440 && min % 1440 === 0 ? (min / 1440) + ' d' : (min % 60 === 0 ? (min / 60) + ' h' : min + ' min'); }
  // A typed time step -> minutes, NaN = not one: "30 min", "30m", "2 h", "1.5h", "5 d"; a plain number is in `unitMin` (the
  // unit the default is written in: 1440 = days, 60 = hours, 1 = minutes).
  function parseTickTime(raw: any, unitMin: number): number {
    const s = String(raw).replace(/^\s+|\s+$/g, '').toLowerCase();
    const m = /^([0-9]*[.,]?[0-9]+)\s*(d|day|days|h|hr|hrs|hour|hours|m|min|mins|minute|minutes)?$/.exec(s);
    if (!m) { return NaN; }
    const v = parseFloat(m[1].replace(',', '.')) * (m[2] ? (m[2].charAt(0) === 'd' ? 1440 : (m[2].charAt(0) === 'h' ? 60 : 1)) : unitMin);
    return v > 0 ? Math.max(1, Math.round(Math.min(v, STAT_MAX_HOURS * 60))) : NaN;
  }
  // A plain decimal number (a number, or text of digits with a '.' or ',' point and an optional leading minus: the generic
  // numeric fields, e.g. a range, take negative numbers); NaN otherwise.
  function parseNumber(raw: any): number {
    if (typeof raw === 'number') { return isFinite(raw) ? raw : NaN; }
    if (typeof raw !== 'string' || !/^\s*-?[0-9]*[.,]?[0-9]+\s*$/.test(raw)) { return NaN; }
    return parseFloat(raw.replace(',', '.'));
  }
  // A window number as text: at most 2 decimals, no trailing zeros ("12", "2.25", "0.33").
  function windowNumberText(n: number): string { return String(Math.round(n * 100) / 100); }
  // The window of a statistic as written in labels: "12 h", "2.25 h", "3 d"; nth: "#2 d" (the 2nd point).
  // With a start in the past (`back`): "−6…+6 h" (from 6 h back to 6 h ahead), "−24 h…now" (a window ending now), nth "−2 h".
  function statWindowText(stat: any): string {
    const days = stat.unit === 'd' && stat.hours % 24 === 0;
    const n = days ? stat.hours / 24 : stat.hours;
    if (stat.back > 0) {
      const u = days ? ' d' : ' h';
      const b = days ? stat.back / 24 : stat.back;
      if (stat.fn === 'nth') { return '\u2212' + windowNumberText(b) + u; }
      const e = Math.round((n - b) * 10000) / 10000;
      if (e === 0) { return '\u2212' + windowNumberText(b) + u + '\u2026now'; }
      return '\u2212' + windowNumberText(b) + '\u2026' + (e > 0 ? '+' : '\u2212') + windowNumberText(Math.abs(e)) + u;
    }
    return (stat.fn === 'nth' ? '#' : '') + windowNumberText(n) + (days ? ' d' : ' h');
  }
  // A clean number format {dp?: 0..4, trim?: 1..3} (decimals; leading digits dropped), or null when
  // it is all defaults (auto decimals, nothing dropped).
  function cleanFmt(raw: any): any {
    if (!raw || typeof raw !== 'object') { return null; }
    const out: any = {};
    const dp = (raw.dp === undefined || raw.dp === null || raw.dp === '') ? NaN : parseInt(raw.dp, 10);
    if (!isNaN(dp) && dp >= 0 && dp <= 4) { out.dp = dp; }
    const trim = parseInt(raw.trim, 10);
    if (!isNaN(trim) && trim >= 1) { out.trim = trim > 3 ? 3 : trim; }
    return (out.dp === undefined && out.trim === undefined) ? null : out;
  }
  // A custom refresh interval in minutes (1..240): an integer or digits; undefined = none (the plugin's own).
  const REFRESH_MAX = 240;
  function cleanRefreshMin(raw: any): number | undefined {
    const n = (typeof raw === 'number') ? raw : (typeof raw === 'string' && /^\s*[0-9]+\s*$/.test(raw) ? parseInt(raw, 10) : NaN);
    if (!isFinite(n) || n < 1) { return undefined; }
    return n > REFRESH_MAX ? REFRESH_MAX : Math.floor(n);
  }
  // The default refresh of a catalogue item (`r`, seconds; absent = 300) in whole minutes, 5..240. The 5 minute floor
  // duplicates DEFAULT_MIN_REFRESH_MIN of plugin_refresh.ts (this block is inlined into Clay and cannot import).
  function itemRefreshMin(it: any): number {
    const sec = (it && typeof it.r === 'number' && it.r > 0) ? it.r : 300;
    const m = Math.ceil(sec / 60);
    return m < 5 ? 5 : (m > REFRESH_MAX ? REFRESH_MAX : m);
  }
  function nonEmpty(v: any): string {
    if (typeof v === 'number') { return String(v); }
    return (typeof v === 'string') ? v : '';
  }
  // A clean row selection {plugin?, category, item, instanceId?, property, shape, iconProperty?,
  // label?}, or null when category / item / property are missing.
  function cleanSel(raw: any): any {
    if (!raw || typeof raw !== 'object') { return null; }
    const category = nonEmpty(raw.category), item = nonEmpty(raw.item), property = nonEmpty(raw.property);
    if (category === '' || item === '' || property === '') { return null; }
    const sel: any = { category: category, item: item, property: property, shape: normShape(raw.shape) };
    if (sel.shape === 's' && stackBase(property) === '') {
      const stat = cleanStat(raw.stat);
      if (!stat) { return null; }
      sel.stat = stat;
    }
    if (sel.shape === 'g' && stackBase(property) === '' && property !== COUNT_PROPERTY) { sel.graph = cleanGraph(raw.graph); }
    else if (sel.shape === 'g') { sel.shape = 'n'; }
    const plugin = nonEmpty(raw.plugin);
    if (plugin !== '') { sel.plugin = plugin; }
    const isCount = property === COUNT_PROPERTY;
    const isStack = stackBase(property) !== '';
    if (isCount) { sel.shape = 'n'; }
    if (isStack) { sel.shape = 'i'; sel.stack = cleanStack(raw.stack); }   // an icon stack: no instance, value shape, second reading or format
    const inst = (isCount || isStack) ? '' : nonEmpty(raw.instanceId);
    if (inst !== '') {
      sel.instanceId = inst;
      const idx = (typeof raw.instanceIdx === 'number') ? raw.instanceIdx : parseInt(raw.instanceIdx, 10);
      if (idx >= 0 && idx <= 999 && Math.floor(idx) === idx) { sel.instanceIdx = idx; }   // the position it was chosen at (plugins_parse.ts pickInstance)
    } else if (!isCount && !isStack && raw.instanceIdx !== undefined && raw.instanceIdx !== null && raw.instanceIdx !== '') {
      // By position: no instance id, only the position (1st, 2nd, 3rd ... the plugin lists now): it follows the list as it changes
      const pidx = (typeof raw.instanceIdx === 'number') ? raw.instanceIdx : parseInt(raw.instanceIdx, 10);
      if (pidx >= 0 && pidx <= 999 && Math.floor(pidx) === pidx) { sel.instanceIdx = pidx; }
    }
    const ip = nonEmpty(raw.iconProperty);
    if (!isCount && !isStack && ip !== '' && (sel.shape === 'n' || sel.shape === 't' || sel.shape === 's' || sel.shape === 'b' || sel.shape === 'x' || sel.shape === 'l') && ip !== property) { sel.iconProperty = ip; }
    const p2 = nonEmpty(raw.property2);
    if (!isCount && !isStack && p2 !== '' && isValueShape(sel.shape) && p2 !== property) {   // second reading: "first/second", of any value shape
      sel.property2 = p2;
      if (typeof raw.shape2 === 'string' && isValueShape(raw.shape2)) { sel.shape2 = raw.shape2; }   // absent = the property's first value shape
    }
    // A fused hstack (plugin_slots_alloc.ts fuseHstacks): further readings of the same item joined into this one slot
    // after the delimiter preset `delim` (0..7); `units` = write each value's unit into the text. Not for the user's rows.
    if (!isCount && !isStack && Array.isArray(raw.more) && isValueShape(sel.shape)) {
      const more: any[] = [];
      for (let k = 0; k < raw.more.length && k < 5; k++) {
        const m = raw.more[k];
        const mp = m && typeof m === 'object' ? nonEmpty(m.property) : '';
        const ms = m && typeof m === 'object' && typeof m.shape === 'string' && isValueShape(m.shape) ? m.shape : 'n';
        if (mp === '') { continue; }
        const e: any = { property: mp, shape: ms };
        const mf = ms === 'n' ? cleanFmt(m.fmt) : null;
        if (mf) { e.fmt = mf; }
        more.push(e);
      }
      if (more.length > 0) {
        sel.more = more;
        const dl = parseInt(raw.delim, 10);
        if (dl >= 1 && dl <= 7) { sel.delim = dl; }
        if (raw.units === true) { sel.units = true; }
      }
    }
    if (!isCount && (sel.shape === 'n' || sel.shape === 's')) {
      const fmt = cleanFmt(raw.fmt);
      if (fmt) { sel.fmt = fmt; }
    }
    // A `later` of the earlier forms (sel.week / sel.far replaced it; 'plus' / 'dt' / 'd', or the first form: numbers 1 = 'plus',
    // 26 / 27 / 28 / 33 = date + time in that format) becomes sel.week; the number's date format becomes sel.dfmt.
    // KEEP IN SYNC with plugins_parse.ts migrateLater.
    const laterNum = parseInt(raw.later, 10);
    const laterOld = laterNum === 1 ? 'plus' : (laterNum === 26 || laterNum === 27 || laterNum === 28 || laterNum === 33) ? 'dt'
      : (raw.later === 'plus' || raw.later === 'dt' || raw.later === 'd') ? raw.later : '';
    const dfmt = (laterOld === 'dt' && laterNum === laterNum) ? laterNum : parseInt(raw.dfmt, 10);
    if (sel.shape === 't' && DATE_FORMAT_IDS.indexOf(dfmt) !== -1 && dfmt !== DATE_FORMAT_DEFAULT) { sel.dfmt = dfmt; }   // absent = d.m.
    const week = WEEK_IDS.indexOf(raw.week) !== -1 ? raw.week : laterOld;
    if (sel.shape === 't' && week !== '' && week !== 'wd') { sel.week = week; }   // absent = weekday + time
    if (sel.shape === 't' && raw.far !== 'same' && FAR_IDS.indexOf(raw.far) !== -1) { sel.far = raw.far; }   // absent = same as this week
    const px = cleanPx(sel, raw.px);
    if (px !== undefined) { sel.px = px; }   // the bitmap's height in px; absent = 23
    const refresh = cleanRefreshMin(raw.refresh);
    if (refresh !== undefined) { sel.refresh = refresh; }   // absent = the plugin's own interval
    const ut = cleanUnitText(raw.unitText);
    if (ut !== '' && !isBitmapShape(sel.shape)) { sel.unitText = ut; }   // a custom unit: the phone writes it into the slot's PluginData (placedSel merges a row's)
    const label = nonEmpty(raw.label);
    if (label !== '') { sel.label = label; }
    return sel;
  }
  // The identity text of a graph: hours, back, min, max, then only when set the tick steps and the bounds of the automatic ends
  // (plugin_series_graph.ts graphKey).
  function graphKeyText(graph: any): string {
    const g = cleanGraph(graph);
    return g.hours + ':' + (g.back || 0) + ':' + (g.min === undefined ? '' : g.min) + ':' + (g.max === undefined ? '' : g.max)
      + (g.tickT === undefined ? '' : ':t' + g.tickT) + (g.tickV === undefined ? '' : ':v' + g.tickV)
      + graphBoundsKey(':n', g.minLo, g.minHi) + graphBoundsKey(':x', g.maxLo, g.maxHi)
      + (g.alarmFn === undefined ? '' : ':a' + g.alarmFn);
  }
  function graphBoundsKey(tag: string, lo: any, hi: any): string {
    return lo === undefined && hi === undefined ? '' : tag + (lo === undefined ? '' : lo) + '~' + (hi === undefined ? '' : hi);
  }
  // Identity of a selection (the label is not part of it).
  function selKey(sel: any): string {
    return [sel.plugin || '', sel.category, sel.item, sel.instanceId || (typeof sel.instanceIdx === 'number' ? '#' + sel.instanceIdx : ''), sel.property, sel.property2 || '',
      normShape(sel.shape), sel.iconProperty || '',
      sel.stat ? sel.stat.fn + ':' + sel.stat.hours + (sel.stat.back > 0 ? ':' + sel.stat.back : '') : (normShape(sel.shape) === 'g' ? 'g:' + graphKeyText(sel.graph) : ''),
      sel.fmt ? (sel.fmt.dp === undefined ? '' : sel.fmt.dp) + ':' + (sel.fmt.trim || '') : '',
      sel.px ? String(sel.px) : '',
      sel.dfmt ? 'd' + sel.dfmt : '',
      (normShape(sel.shape) === 't' && sel.week) ? 'w' + sel.week : '',
      (normShape(sel.shape) === 't' && sel.far) ? 'f' + sel.far : ''].join('|') + ((sel.property2 && sel.shape2) ? '|2' + sel.shape2 : '')
      + (sel.more && sel.more.length ? '|m' + (sel.delim || 0) + (sel.units ? 'u' : '') + sel.more.map((m: any) => ':' + m.property + ':' + m.shape + ':' + (m.fmt ? (m.fmt.dp === undefined ? '' : m.fmt.dp) + ',' + (m.fmt.trim || '') : '')).join('') : '')
      + (stackBase(sel.property) !== '' ? '|k' + stackKeyText(sel.stack) : '')
      + (sel.unitText ? '|u' + sel.unitText : '');
  }
  // The selection of a plugin row as placed: cleaned, with the bitmap size (px, when not 23) its font gives
  // in a list whose default font is `def` (-1 = unknown; the row's Height for an icon alone). null for a non-plugin row / bad selection.
  function placedSel(e: any, def: number): any {
    if (!e || typeof e !== 'object' || e.id !== 'p') { return null; }
    const s = cleanSel(e.sel);
    if (!s) { return null; }
    delete s.px;
    const fnt = normFont(e.font);
    const alone = isBitmapShape(s.shape) || (!!s.iconProperty && e.ident === 'iconly');
    const px = alone ? iconHeightOf(e) : selPxFor(s, fnt, def);   // an icon alone: its own Height; beside a value its font gives 23 / 46
    if (px !== ICON_PX_SMALL) { s.px = px; }
    placeStack(s, def);
    const ut = rowUnitText(e);   // a custom unit is part of the slot's identity: the slot's PluginData carries it
    if (ut !== '' && !isBitmapShape(s.shape)) { s.unitText = ut; } else { delete s.unitText; }
    dropIdleAlarmFn(e, s);
    return s;
  }
  // Without an alarm what a graph's alarm compares has no effect: not part of the row then, so equal graphs share a slot.
  function dropIdleAlarmFn(row: any, sel: any): void {
    if (sel.graph && sel.graph.alarmFn && !cleanAlarm(row.alarm, alarmKind({ id: 'p', sel: sel }))) { delete sel.graph.alarmFn; }
  }
  // The distinct plugin selections placed in the given lists (rows and rotating members),
  // first occurrence order.
  // `defaults[i]` is the default font of lists[i] (it resolves font 31): an icon selection placed
  // in a large font gets px 46, so the same reading at two sizes takes two slots.
  function collectSels(lists: any[], defaults?: number[]): any[] {
    const out: any[] = [];
    const seen: any = {};
    let def = -1;
    function add(e: any): void {
      if (e && typeof e === 'object' && groupTypeOf(e) !== '') {   // a fused hstack inside a group: its readings
        const inner = Array.isArray(e.members) ? e.members : [];
        for (let m = 0; m < inner.length; m++) { add(inner[m]); }
        return;
      }
      if (!e || typeof e !== 'object' || e.id !== 'p') { return; }
      const s = placedSel(e, def);
      if (!s) { return; }
      const k = selKey(s);
      if (!seen[k]) {
        seen[k] = s; out.push(s);
        if (s.refresh === undefined) { s.refreshDef = true; }
        return;
      }
      // The same reading placed again shares the slot, whatever its refresh (not part of selKey): the slot
      // keeps the shortest custom refresh; `refreshDef` = some widget uses the plugin's own interval (resolved at fetch time).
      const first = seen[k];
      if (s.refresh === undefined) { first.refreshDef = true; }
      else if (first.refresh === undefined || s.refresh < first.refresh) { first.refresh = s.refresh; }
    }
    for (let a = 0; a < lists.length; a++) {
      const list = Array.isArray(lists[a]) ? lists[a] : [];
      def = (defaults && typeof defaults[a] === 'number') ? defaults[a] : -1;
      for (let i = 0; i < list.length; i++) {
        const slot = list[i];
        add(slot);
      }
    }
    return out;
  }
  // The plain plugin row an hstack group is fused into on the phone (plugin_slots_alloc.ts fuseHstacks documents what it takes from
  // member 0), or null when the hstack cannot be fused. Also what the config-page preview draws such an hstack as.
  function fuseHstackRow(slot: any): any {
    if (!isGroupSlot(slot) || slot.group !== 'hstack' || !Array.isArray(slot.members) || slot.members.length < 2) { return null; }
    const rows: any[] = migratedMembers(slot);   // (an older group unit is the last member's custom unit now)
    if (rows.length > GROUP_MAX_MEMBERS) { return null; }
    const sels: any[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const c = r && typeof r === 'object' && r.id === 'p' ? cleanSel(r.sel) : null;
      if (!c || ['n', 't', 'b', 'x', 'l'].indexOf(c.shape) === -1 || c.property2 || c.more || stackBase(c.property) !== '' || c.property === COUNT_PROPERTY) { return null; }
      if ((c.plugin || '') !== (sels.length ? (sels[0].plugin || '') : (c.plugin || '')) || (sels.length && (c.category !== sels[0].category || c.item !== sels[0].item || (c.instanceId || '') !== (sels[0].instanceId || '') || (c.instanceId ? 0 : (c.instanceIdx === undefined ? -1 : c.instanceIdx)) !== (sels[0].instanceId ? 0 : (sels[0].instanceIdx === undefined ? -1 : sels[0].instanceIdx))))) { return null; }
      if (i > 0 && r.alarm) { return null; }
      sels.push(c);
    }
    // The unit text of the fused row: the LAST member's custom text is the ONE unit at the end (the members' own units are not shown);
    // else the one text every member shows (each its own custom text, all equal: the unit-once rule); members that differ (or only some
    // with a text) cannot be fused: the watch lays them out.
    let fut = rowUnitText(rows[rows.length - 1]);
    if (fut === '') {
      const t0 = rowUnitText(rows[0]);
      for (let i = 1; i < rows.length; i++) { if (rowUnitText(rows[i]) !== t0) { return null; } }
      fut = t0;
    }
    const sel: any = sels[0];
    sel.more = [];
    let refresh: number | undefined;
    for (let i = 0; i < sels.length; i++) {
      if (i > 0) { const e: any = { property: sels[i].property, shape: sels[i].shape }; if (sels[i].fmt) { e.fmt = sels[i].fmt; } sel.more.push(e); }
      if (sels[i].refresh !== undefined && (refresh === undefined || sels[i].refresh < refresh)) { refresh = sels[i].refresh; }
    }
    if (refresh !== undefined) { sel.refresh = refresh; }
    const d = parseInt(slot.delim, 10);
    if (d >= 1 && d <= 7) { sel.delim = d; }
    if (rows.every((r: any) => r.ident === 'unit')) { sel.units = true; }
    const out: any = { id: 'p', sel: sel, ident: rows[0].ident, font: rows[0].font };
    if (fut !== '') { out.ident = 'unit'; out.unitText = fut; }   // the one unit at the end
    if (rows[0].alarm) { out.alarm = rows[0].alarm; }
    if (rows[0].header) { out.header = rows[0].header; }
    if (rows[0].reveal) { out.reveal = rows[0].reveal; }   // the unit / header of member 0 (cleaned against the fused row later)
    return out;
  }
  // A legacy (1.x) PluginList / plugin_selections entry -> a row selection.
  function selFromStored(p: any): any {
    return cleanSel(p);
  }
  // A 1.x built-in weather widget (ids 7, 8, 13, 37, 40..44) -> the row bound to the phone's
  // Weather plugin (weather / location, first instance), or null for an id that is not one.
  // The max-rain windows 40..43 have no successor and become EMPTY (font kept).
  //   7 -> temperature + the condition icon (ident kept)   7 iconly, 37 -> condition icon
  //   8 -> low + second reading high (low/high)   13 -> uv_index   44 -> the "hi rain 12 h" statistic preset (no plugin)
  // The reserved pseudo-property "Count": the number of instances a multi-instance item (`m`) has now (how many notifications).
  // The phone computes it from envelope.instances.length and never requests it from the plugin; the leading '#' cannot collide
  // with a real property name. It is a plain number reading (shape 'n', no unit, no instance: cleanSel drops instanceId,
  // instanceIdx, property2, iconProperty and fmt from it). KEEP IN SYNC with plugins_parse.ts (imports this constant).
  const COUNT_PROPERTY = '#count';
  // The reserved pseudo-reading "Stack": for a multi-instance item (`m`) and one of its icon / image properties P, the property name
  // '#stack:P' reads the icons of ALL the instances composed into ONE bitmap (the newest first, on top, each later icon overlapping
  // the one before: plugins_parse.ts composeStack). It is an icon reading (shape 'i'; no instance, second reading, icon property or
  // number format) with `sel.stack` = { by?: '<text property>', max?: 1..6, dir?: 'c', len?: 60..92 }: `by` = the icons are
  // unique by the text of that property (absent: by the bitmap itself), `max` = at most that many icons (absent = 4), `dir` 'c' =
  // a column (absent: a row), `len` = the longest the strip may be, in px, set when the row is placed (placeStack: it follows the
  // list the row is in). KEEP IN SYNC with plugins_parse.ts (imports these).
  const STACK_PREFIX = '#stack:';
  const STACK_MAX_DEFAULT = 4;
  const STACK_MAX_LIMIT = 6;
  const STACK_LEN_MAX = 92;    // = PLUGIN_ICON_MAX_DIM = 2 x 46: the longest strip the watch takes (a strip is at most twice its other side)
  const STACK_LEN_MIN = 60;
  const STACK_LEN_EDGE_ROW = 80;   // a row in an edge list shares the width with the opposite list; every other strip may use the most
  // The icon / image property a stack property reads ('' when `property` is not one).
  function stackBase(property: any): string {
    return (typeof property === 'string' && property.length > STACK_PREFIX.length && property.indexOf(STACK_PREFIX) === 0)
      ? property.substring(STACK_PREFIX.length) : '';
  }
  // A clean stack option set {by?, max?, dir?, len?}: defaults left out; {} for none / bad.
  function cleanStack(raw: any): any {
    const out: any = {};
    if (!raw || typeof raw !== 'object') { return out; }
    const by = nonEmpty(raw.by);
    if (by !== '' && by.indexOf('#') !== 0) { out.by = by; }
    const max = (typeof raw.max === 'number') ? raw.max : parseInt(raw.max, 10);
    if (max >= 1 && max <= STACK_MAX_LIMIT && Math.floor(max) === max && max !== STACK_MAX_DEFAULT) { out.max = max; }
    if (raw.dir === 'c') { out.dir = 'c'; }
    const len = (typeof raw.len === 'number') ? raw.len : parseInt(raw.len, 10);
    if (len >= STACK_LEN_MIN && len <= STACK_LEN_MAX && Math.floor(len) === len) { out.len = len; }
    return out;
  }
  // The longest strip (px) a stack may be in a list whose default font is `def` (7 = the centre list's XL Bitham; 5 = the edge lists;
  // -1 unknown counts as the centre): an edge row 80, anything else 92. The list's default font tells the position.
  function stackLenFor(dir: any, def: number): number {
    return (dir !== 'c' && def !== 7 && def !== -1) ? STACK_LEN_EDGE_ROW : STACK_LEN_MAX;
  }
  // Sets sel.stack.len of a stack selection for the list it is placed in.
  function placeStack(sel: any, def: number): void {
    if (sel && stackBase(sel.property) !== '') {
      if (!sel.stack) { sel.stack = {}; }
      sel.stack.len = stackLenFor(sel.stack.dir, def);
    }
  }
  // The identity text of the stack options (part of selKey): by : max : dir : len, defaults filled in.
  function stackKeyText(st: any): string {
    const c = cleanStack(st);
    return (c.by || '') + ':' + (c.max || STACK_MAX_DEFAULT) + ':' + (c.dir || 'r') + ':' + (c.len || STACK_LEN_MAX);
  }
  // A property's display name: "Temperature", "Instance count", "App icon stack".
  function propName(property: any): string {
    if (stackBase(property) !== '') { return capital(humanize(stackBase(property))) + ' stack'; }
    return property === COUNT_PROPERTY ? 'Instance count' : capital(humanize(property));
  }
  const RAIN_PROPERTY = 'hourly_precipitation_amount';
  const OLD_RAIN_PROPERTY = 'hourly_precipitation';
  function weatherSel(property: string, shape: string, extra: any): any {
    const sel: any = { plugin: WEATHER_PLUGIN, category: 'weather', item: 'location', property: property, shape: shape };
    if (extra) { for (const k in extra) { sel[k] = extra[k]; } }
    return sel;
  }
  function migrateWeatherEntry(raw: any): any {
    const id = parseInt(raw.id, 10);
    const font = normFont(raw.font);
    const ident = normIdent(raw);
    let sel: any = null, out: any;
    if (id === 7 && ident !== 'iconly') {
      sel = weatherSel('temperature', 'n', { iconProperty: 'condition' });
    } else if (id === 7 || id === 37) {
      sel = weatherSel('condition', 'i', null);
    } else if (id === 8) {
      sel = weatherSel('low', 'n', { property2: 'high' });
    } else if (id === 13) {
      sel = weatherSel('uv_index', 'n', null);
    } else if (id === 44) {
      sel = { category: 'weather', item: 'location', property: RAIN_PROPERTY, shape: 's',
        stat: { fn: 'hi', hours: 12 } };
    } else if (id >= 40 && id <= 43) {
      return { id: 0, font: font };
    } else {
      return null;
    }
    sel.label = selLabel(sel, null);
    out = { id: 'p', sel: sel, ident: ident, font: font };
    out.ident = id === 37 || sel.shape === 'i' ? 'iconly' : resolveIdentOf(out, ident);
    return out;
  }
  // A saved row of the old rain preset (no plugin, hourly_precipitation = the probability) -> the
  // same row reading hourly_precipitation_amount. Idempotent; any other row is returned as is.
  function migrateRainPreset(raw: any): any {
    const sel = raw.sel;
    if (!sel || sel.plugin || sel.category !== 'weather' || sel.item !== 'location' || sel.property !== OLD_RAIN_PROPERTY
        || sel.shape !== 's' || !sel.stat || sel.stat.fn !== 'hi' || parseInt(sel.stat.hours, 10) !== 12) { return raw; }
    const out: any = {};
    for (const k in raw) { if (Object.prototype.hasOwnProperty.call(raw, k)) { out[k] = raw[k]; } }
    out.sel = {};
    for (const k in sel) { if (Object.prototype.hasOwnProperty.call(sel, k)) { out.sel[k] = sel[k]; } }
    out.sel.property = RAIN_PROPERTY;
    return out;
  }
  // A row bound to Aika's own (removed) phone plugin (any category: it served electricity, crypto
  // and currency) -> an Empty slot of the same font, same position. Idempotent (an Empty slot is no
  // such row); any other row is returned as is.
  function migrateAikaRow(raw: any): any {
    const sel = raw.sel;
    if (!sel || sel.plugin !== AIKA_PLUGIN) { return raw; }
    return { id: 0, font: normFont(raw.font) };
  }
  // A 1.x entry -> its 2.0 form. Weather ids (see migrateWeatherEntry) become Weather plugin
  // rows; the retired battery days-left (22), electricity, crypto and currency ids (14, 15..19, 200..222) and the rows of
  // Aika's own (removed) plugin become EMPTY; id 144+n (slot n of the old Plugins section) -> the
  // plugin row of that selection, or EMPTY when no selection is known for n (or it is one of Aika's
  // own plugin's). Anything else is returned as is.
  function migrateLegacyEntry(raw: any, legacy: any): any {
    if (!raw || typeof raw !== 'object') { return raw; }
    if (raw.id === 'p') { return migrateGraphSides(migrateRainPreset(migrateAikaRow(raw))); }
    const id = parseInt(raw.id, 10);
    if (id === 22 || id === 14 || (id >= 15 && id <= 19) || (id >= 200 && id <= 222)) { return { id: 0, font: normFont(raw.font) }; }
    if (raw.id !== 'p' && (id === 7 || id === 8 || id === 13 || id === 37 || (id >= 40 && id <= 44))) {
      const w = migrateWeatherEntry(raw);
      if (w) { return w; }
    }
    if (raw.id === 'p' || isNaN(id) || id < PLUGIN_BASE || id >= PLUGIN_BASE + MAX_PLUGIN_SELECTIONS) { return raw; }
    const src = Array.isArray(legacy) ? legacy[id - PLUGIN_BASE] : null;
    const sel = src ? selFromStored(src) : null;
    const out: any = {};
    for (const k in raw) { if (Object.prototype.hasOwnProperty.call(raw, k)) { out[k] = raw[k]; } }
    if (!sel || sel.plugin === AIKA_PLUGIN) { out.id = 0; delete out.ident; return out; }
    out.id = 'p';
    out.sel = sel;
    return out;
  }
  // A whole list (rows and rotating members) migrated; `changed` says whether anything moved.
  function migrateLegacyList(list: any, legacy: any): { list: any[]; changed: boolean } {
    const arr: any[] = Array.isArray(list) ? list : [];
    const out: any[] = [];
    let changed = false;
    for (let i = 0; i < arr.length; i++) {
      const s = arr[i];
      if (s && typeof s === 'object' && groupTypeOf(s) !== '') {
        const mems: any[] = [];
        const src: any[] = Array.isArray(s.members) ? s.members : [];
        for (let m = 0; m < src.length; m++) {
          const n = migrateLegacyEntry(src[m], legacy);
          if (n !== src[m]) { changed = true; }
          mems.push(n);
        }
        const g: any = {};
        for (const k in s) { if (Object.prototype.hasOwnProperty.call(s, k)) { g[k] = s[k]; } }
        g.members = mems;
        out.push(g);
      } else {
        const n = migrateLegacyEntry(s, legacy);
        if (n !== s) { changed = true; }
        out.push(n);
      }
    }
    return { list: out, changed: changed };
  }

  // ---- catalogue lookups and labels

  // The upper-case category word of labels ("electricity" is abbreviated to ELECTR).
  function catWord(category: string): string {
    return category === 'electricity' ? 'ELECTR' : String(category).toUpperCase();
  }
  const ACRONYMS: string[] = ['uv', 'aqi', 'co', 'co2', 'no2', 'o3', 'so2', 'pm2.5', 'pm10', 'gps', 'id', 'ev', 'wifi'];
  function humanize(s: any): string {
    const words = String(s === undefined || s === null ? '' : s).replace(/[_\-]+/g, ' ').split(' ');
    for (let i = 0; i < words.length; i++) {
      if (ACRONYMS.indexOf(words[i].toLowerCase()) !== -1) { words[i] = words[i].toUpperCase(); }
    }
    return words.join(' ');
  }
  function capital(s: string): string {
    return s.charAt(0).toUpperCase() + s.substring(1);
  }
  function ordinal(n: number): string {
    const m100 = n % 100, m10 = n % 10;
    const suf = (m100 >= 11 && m100 <= 13) ? 'th' : (m10 === 1 ? 'st' : (m10 === 2 ? 'nd' : (m10 === 3 ? 'rd' : 'th')));
    return n + suf;
  }
  // The catalogue item of a (plugin, category, item); `plugin` empty = any plugin.
  function findItem(cat: any, plugin: any, category: string, item: string): any {
    const cs = (cat && Array.isArray(cat.c)) ? cat.c : [];
    for (let a = 0; a < cs.length; a++) {
      if (cs[a].c !== category) { continue; }
      for (let b = 0; b < cs[a].p.length; b++) {
        const p = cs[a].p[b];
        if (plugin && p.u !== plugin) { continue; }
        for (let k = 0; k < p.i.length; k++) { if (p.i[k].i === item) { return p.i[k]; } }
      }
    }
    return null;
  }
  // The recorded shape of a series property: [stepSec, point count, past points?] from the catalogue item's `sm`
  // (the phone saw it once), or null. `sm` [0, count] = received without a time axis (noTimeAxis): no time series, so null here.
  function seriesMeta(it: any, property: string): any {
    const m = (it && it.sm && typeof it.sm === 'object') ? it.sm[property] : null;
    return (Array.isArray(m) && m[0] > 0 && m[1] > 0) ? m : null;
  }
  // The phone has received this series property and it has no time axis: neither a statistic nor a graph can use it. Unknown = false.
  function noTimeAxis(it: any, property: string): boolean {
    const m = (it && it.sm && typeof it.sm === 'object') ? it.sm[property] : null;
    return Array.isArray(m) && m[0] === 0;
  }
  const NO_TIME_NOTE: string = 'This series has no time axis, so it can\u2019t be shown.';
  // The row reads such a series (a saved row from before the phone knew; its settings are kept).
  function deadSeriesRow(row: any, cat: any): boolean {
    if (!row || row.id !== 'p' || !row.sel || !row.sel.plugin) { return false; }
    const sh = normShape(row.sel.shape);
    return (sh === 's' || sh === 'g') && noTimeAxis(findItem(cat, row.sel.plugin, row.sel.category, row.sel.item), row.sel.property);
  }
  // The unit the Window of a series property counts in: 'd' for a daily series (steps of a day or more;
  // without a recording, a property named "daily..."), else 'h'.
  function windowUnit(it: any, property: string): string {
    const m = seriesMeta(it, property);
    if (m) { return m[0] >= 86400 ? 'd' : 'h'; }
    return String(property).toLowerCase().indexOf('daily') !== -1 ? 'd' : 'h';
  }
  // The hours one position of the Window slider spans: the series' own step (0.25 for 15 min points; a daily series: its
  // whole days); no recording: one display unit (1 h / 1 d).
  function windowStepHours(it: any, property: string): number {
    const m = seriesMeta(it, property);
    if (!m) { return windowUnit(it, property) === 'd' ? 24 : 1; }
    return m[0] >= 86400 ? Math.round(m[0] / 86400) * 24 : m[0] / 3600;
  }
  // The points of a series that lay before the current step when it was recorded (m[2], 0 = none known).
  function seriesPast(it: any, property: string): number {
    const m = seriesMeta(it, property);
    return (m && m[2] > 0 && m[2] < m[1]) ? Math.floor(m[2]) : 0;
  }
  // The number of Window slider positions, one per series step: the points ahead in the last recording (its current step on; not the past ones),
  // but at least 48 h (a daily series 14 d), as without a recording, and at most 31 days. What a plugin offers at one moment is no limit:
  // a day-ahead price series is 11 h long before tomorrow's prices come out and 35 h after.
  function windowSteps(it: any, property: string): number {
    const m = seriesMeta(it, property);
    const stepH = windowStepHours(it, property);
    const least = Math.ceil((windowUnit(it, property) === 'd' ? 14 * 24 : 48) / stepH - 1e-9);
    const cap = Math.max(1, Math.floor(STAT_MAX_HOURS / stepH + 1e-9));
    return Math.min(cap, Math.max(least, m ? m[1] - seriesPast(it, property) : 0));
  }
  // The largest Window in the display unit (hours or days; may be a decimal): windowSteps, at most 31 days / 744 h.
  function windowMax(it: any, property: string): number {
    const days = windowUnit(it, property) === 'd';
    return Math.round(windowSteps(it, property) * windowStepHours(it, property) / (days ? 24 : 1) * 10000) / 10000;
  }
  // The slider position (1..steps) of a window in hours: the closest step, clamped.
  function windowPosition(it: any, property: string, hours: number): number {
    const n = Math.round(hours / windowStepHours(it, property));
    const max = windowSteps(it, property);
    return n < 1 ? 1 : (n > max ? max : n);
  }
  // The window in hours of a slider position.
  function windowHoursOf(it: any, property: string, position: number): number {
    return Math.round(position * windowStepHours(it, property) * 10000) / 10000;
  }
  // The window in the display unit as text for the field next to the slider.
  function windowFieldText(it: any, property: string, hours: number): string {
    const days = windowUnit(it, property) === 'd';
    return windowNumberText(windowHoursOf(it, property, windowPosition(it, property, hours)) / (days ? 24 : 1));
  }
  // The signed offset in steps of a statistic's start from now: how many steps back the window starts (0 = now), clamped to
  // 0..the recorded past when `clamp`; for Value at (nth) the offset of its point (negative = past, 0 = now, positive = ahead).
  function statBackSteps(it: any, property: string, stat: any, clamp?: boolean): number {
    const n = Math.round((stat.back > 0 ? stat.back : 0) / windowStepHours(it, property));
    return clamp ? Math.min(n, seriesPast(it, property)) : n;
  }
  function nthOffsetSteps(it: any, property: string, stat: any): number {
    if (stat.back > 0) { return -statBackSteps(it, property, stat); }
    return Math.max(0, Math.round(stat.hours / windowStepHours(it, property)) - 1);
  }
  // A signed step count as text in the series' unit (hours or days; "-6", "0", "+3", "-1.75"); `plus` writes a "+" before a positive.
  function offsetText(it: any, property: string, steps: number, plus?: boolean): string {
    const days = windowUnit(it, property) === 'd';
    const n = Math.round(Math.abs(steps) * windowStepHours(it, property) / (days ? 24 : 1) * 10000) / 10000;
    return (steps < 0 ? '-' : (plus && steps > 0 ? '+' : '')) + windowNumberText(n);
  }
  // The caption under a start / point slider: "now", "-2 h", "+3 h".
  function offsetCaption(it: any, property: string, steps: number): string {
    return steps === 0 ? 'now' : offsetText(it, property, steps, true).replace('-', '\u2212') + (windowUnit(it, property) === 'd' ? ' d' : ' h');
  }
  // The one caption under the time rows (Time span, Starts): the window they give, from now, e.g. "−6 h … +18 h", "now … +24 h",
  // "−24 h … now" (days for a daily series). `win` is {hours, back?}; the shown values are the slider's own (whole series steps).
  function spanCaption(it: any, property: string, win: any): string {
    const days = windowUnit(it, property) === 'd';
    const div = days ? 24 : 1;
    const hours = windowHoursOf(it, property, windowPosition(it, property, win.hours));
    const back = statBackSteps(it, property, win, true) * windowStepHours(it, property);
    const at = function(h: number): string {
      const v = Math.round(h / div * 10000) / 10000;
      return v === 0 ? 'now' : (v < 0 ? '\u2212' : '+') + windowNumberText(Math.abs(v)) + (days ? ' d' : ' h');
    };
    return at(-back) + ' \u2026 ' + at(hours - back);
  }
  // A statistic for a series property: the given function (default hi) over 12 h, or 1 d for a daily series.
  function defaultStat(it: any, property: string, fn?: string): any {
    const st: any = { fn: fn || 'hi', hours: 12 };
    if (windowUnit(it, property) === 'd') { st.hours = 24; st.unit = 'd'; }
    return st;
  }
  // The value shapes a property can be read as, in the order a freshly picked reading chooses its default (the first
  // offered): n numeric, t timestamp, b boolean, x short text, l long text.
  const VALUE_SHAPES: string[] = ['n', 't', 'b', 'x', 'l'];
  // The shape chips: label and display order (numeric first, then the texts).
  const SHAPE_LABEL: any = { n: 'Numeric', x: 'Short text', l: 'Long text', b: 'On/Off', t: 'Time' };
  const SHAPE_CHIP_ORDER: string[] = ['n', 'x', 'l', 'b', 't'];
  // Does the item carry the boolean `all_day` property (calendar events)? A timestamp of such an item is the UTC midnight
  // of an all-day event, so the reading offers an "All-day date" format instead of a clock time.
  function hasAllDay(it: any): boolean {
    const s = (it && Array.isArray(it.s)) ? it.s : [];
    for (let a = 0; a < s.length; a++) { if (s[a][0] === 'all_day' && String(s[a][1]).indexOf('b') !== -1) { return true; } }
    return false;
  }
  // The readings of an item, one per property for its value shapes (`shape` = the default one, `shapes` = all it offers, see
  // VALUE_SHAPES; the Shape row switches between them) plus its icon (shape 'i', labelled "icon"), its image (shape 'm') and its series (shape 's',
  // labelled "series"): [{property, shape: 'n'|'t'|'b'|'x'|'l'|'i'|'m'|'s', shapes?: string[]}].
  function itemProps(it: any): any[] {
    const out: any[] = [];
    const s = (it && Array.isArray(it.s)) ? it.s : [];
    for (let a = 0; a < s.length; a++) {
      const letters = String(s[a][1]);
      const shapes: string[] = [];
      for (let k = 0; k < VALUE_SHAPES.length; k++) { if (letters.indexOf(VALUE_SHAPES[k]) !== -1) { shapes.push(VALUE_SHAPES[k]); } }
      if (shapes.length) { out.push({ property: s[a][0], shape: shapes[0], shapes: shapes }); }
      if (letters.indexOf('i') !== -1) { out.push({ property: s[a][0], shape: 'i' }); }
      if (letters.indexOf('m') !== -1) { out.push({ property: s[a][0], shape: 'm' }); }
      if (letters.indexOf('s') !== -1) { out.push({ property: s[a][0], shape: 's' }); }
    }
    return out;
  }
  // The readings the Reading and Header dropdowns offer: the item's properties and, for a multi-instance item, one
  // "<icon property>: Stack" per property that has an icon or an image and, last, "Count".
  function readingProps(it: any): any[] {
    const out = itemProps(it);
    if (it && it.m) {
      const s = Array.isArray(it.s) ? it.s : [];
      for (let a = 0; a < s.length; a++) {
        const letters = String(s[a][1]);
        if (letters.indexOf('i') !== -1 || letters.indexOf('m') !== -1) { out.push({ property: STACK_PREFIX + s[a][0], shape: 'i', stack: true }); }
      }
      out.push({ property: COUNT_PROPERTY, shape: 'n', shapes: ['n'], count: true });   // last
    }
    return out;
  }
  // The text readings of an item (short or long text), as the properties a stack can be unique by.
  function stackByProps(it: any): string[] {
    const out: string[] = [];
    const s = (it && Array.isArray(it.s)) ? it.s : [];
    for (let a = 0; a < s.length; a++) {
      const letters = String(s[a][1]);
      if (letters.indexOf('x') !== -1 || letters.indexOf('l') !== -1) { out.push(s[a][0]); }
    }
    return out;
  }
  // Is the shape one of a property's value shapes (not an icon or a series)?
  function isValueShape(shape: string): boolean {
    return VALUE_SHAPES.indexOf(shape) !== -1;
  }
  // The longest instance name a position chip shows before the ellipsis.
  const POSITION_NAME_MAX = 14;
  // A position chip's label (Instance by Position): "1st Standup", the ordinal and the name of the instance listed at that position now
  // (the catalogue's names; `order` = the instance ids in the phone's live listing order when the live readings have arrived), cut to POSITION_NAME_MAX characters with an ellipsis; just "3rd" for a position nothing is listed at.
  function positionLabel(it: any, idx: number, order?: string[]): string {
    const list = (it && Array.isArray(it.n)) ? it.n : [];
    let at: any = list[idx];
    if (order && order.length) {   // the live listing order (the keys of the live readings) says which instance is at each position now
      at = undefined;
      for (let k = 0; k < list.length; k++) { if (order[idx] !== undefined && list[k].i === order[idx]) { at = list[k]; } }
    }
    const nm = (at && typeof at.n === 'string') ? at.n : '';
    const t = nm.length > POSITION_NAME_MAX ? nm.substring(0, POSITION_NAME_MAX - 1).replace(/\s+$/, '') + '…' : nm;
    return t === '' ? ordinal(idx + 1) : ordinal(idx + 1) + ' ' + t;
  }
  // The instance chip label: its name, else 1st / 2nd / ...
  function instanceLabel(it: any, idx: number): string {
    const list = (it && Array.isArray(it.n)) ? it.n : [];
    return (list[idx] && list[idx].n) ? list[idx].n : ordinal(idx + 1);
  }
  function instanceIndex(it: any, instanceId: any): number {
    const list = (it && Array.isArray(it.n)) ? it.n : [];
    if (!instanceId) { return list.length ? 0 : -1; }
    for (let i = 0; i < list.length; i++) { if (list[i].i === String(instanceId)) { return i; } }
    return -1;
  }
  // By position: the selection has no instance id, only the position (instanceIdx) the plugin lists now.
  function byPosition(sel: any): boolean {
    return !!sel && !sel.instanceId && typeof sel.instanceIdx === 'number';
  }
  // The position a selection reads: its position when by position, else where its instance id stands in the catalogue's list (0 when unknown).
  function instancePos(it: any, sel: any): number {
    if (byPosition(sel)) { return sel.instanceIdx; }
    const i = instanceIndex(it, sel.instanceId);
    return i < 0 ? 0 : i;
  }
  // The fixed statistic preset "STAT hi rain 12 h": no plugin uuid, so the preferred source answers
  // (and 1.x widget 44 migrates to it).
  // Weather plugins send `hourly_precipitation` = probability (%) and `hourly_precipitation_amount`
  // = mm; the preset reads the amount (the first 2.0 betas read the probability: migrated below).
  const PRESET_SEL: any = { category: 'weather', item: 'location', property: RAIN_PROPERTY,
    shape: 's', stat: { fn: 'hi', hours: 12 } };
  // The row summary of a series statistic that no plugin is named for: "STAT hi rain 12 h".
  function statLabel(sel: any): string {
    const what = (sel.property === RAIN_PROPERTY || sel.property === OLD_RAIN_PROPERTY) ? 'rain' : humanize(sel.property).toLowerCase();
    return 'STAT ' + (sel.stat ? sel.stat.fn : 'hi') + ' ' + what + ' ' + (sel.stat ? statWindowText(sel.stat) : '12 h');
  }
  // The row summary of a selection: "WEATHER Temperature · Jyväskylä" (instance part only for
  // multi-instance items). Without the catalogue item the stored snapshot is used.
  function selLabel(sel: any, cat: any): string {
    if (sel.shape === 's' && !sel.plugin) { return statLabel(sel); }
    const base = catWord(sel.category) + ' ' +
      (sel.shape === 's' && sel.stat ? sel.stat.fn + ' ' + capital(humanize(sel.property)) + ' ' + statWindowText(sel.stat)
        : propName(sel.property) + (sel.property2 ? '/' + capital(humanize(sel.property2)) : '') +
          (sel.shape === 'x' ? ' text' : (sel.shape === 'l' ? ' long text' : (sel.shape === 'g' ? ' graph' : ''))));
    const it = cat ? findItem(cat, sel.plugin, sel.category, sel.item) : null;
    if (!it) { return sel.label ? sel.label : base; }
    if (!it.m || sel.property === COUNT_PROPERTY || stackBase(sel.property) !== '') { return base; }
    if (!(it.n && it.n.length)) { return sel.label ? sel.label : base; }
    if (byPosition(sel)) { return base + ' · ' + ordinal(sel.instanceIdx + 1) + ' next'; }
    const idx = instanceIndex(it, sel.instanceId);
    return idx === -1 ? base : base + ' · ' + instanceLabel(it, idx);
  }
  function pluginAvailable(sel: any, cat: any): boolean {
    if (sel.shape === 's' && !sel.plugin) { return true; }   // the fixed statistic preset: whichever plugin serves it
    return !!(cat && findItem(cat, sel.plugin, sel.category, sel.item));
  }

  // ---- dialog entries

  // Natives ([{id, label}], today's order incl. EMPTY / Rotating when allowed) with one plugin
  // entry per (plugin, category, item) that has a numeric, icon or timestamp property, each
  // inserted after the last entry of its category word; categories without natives go after
  // them, A-Z. Entries: {kind:'native', key, id, label} | {kind:'native', key:'g'+WORD, id (the first
  // member), label: WORD, members:[{id, label}]} (natives sharing a category word, 2 or more: one entry,
  // the variant picked in a Reading dropdown; sits where the first member was) | {kind:'plugin', key, label,
  // plugin, pluginName, category, item, it}.
  function buildEntries(natives: any[], cat: any, top: boolean): any[] {
    const out: any[] = [];
    const kept: any[] = [];
    const count: any = {};
    for (let i = 0; i < natives.length; i++) {
      const n = natives[i];
      if (!top && (n.id === 0 || n.id === ROTATING)) { continue; }
      kept.push(n);
      if (n.id !== 0 && n.id !== ROTATING) { const w = n.label.split(' ')[0]; count[w] = (count[w] || 0) + 1; }
    }
    for (let i = 0; i < kept.length; i++) {
      const n = kept[i];
      const w = n.label.split(' ')[0];
      if (n.id === 0 || n.id === ROTATING || count[w] < 2) {
        out.push({ kind: 'native', key: 'n' + n.id, id: n.id, label: n.label });
        continue;
      }
      let g: any = null;
      for (let j = 0; j < out.length; j++) { if (out[j].key === 'g' + w) { g = out[j]; } }
      if (!g) { g = { kind: 'native', key: 'g' + w, id: n.id, label: w, members: [] }; out.push(g); }
      g.members.push({ id: n.id, label: n.label.substring(w.length + 1) });
    }
    const extra: any[] = [];
    const cs = (cat && Array.isArray(cat.c)) ? cat.c : [];
    for (let a = 0; a < cs.length; a++) {
      if (cs[a].c === 'preferences') { continue; }
      for (let b = 0; b < cs[a].p.length; b++) {
        const p = cs[a].p[b];
        for (let k = 0; k < p.i.length; k++) {
          if (itemProps(p.i[k]).length === 0) { continue; }
          const word = catWord(cs[a].c);
          const e: any = { kind: 'plugin', key: 'p|' + p.u + '|' + cs[a].c + '|' + p.i[k].i,
            label: word + ' ' + (p.n || 'plugin') + ': ' + humanize(p.i[k].i),
            plugin: p.u, pluginName: p.n || '', category: cs[a].c, item: p.i[k].i, it: p.i[k] };
          let at = -1;
          for (let j = 0; j < out.length; j++) { if (out[j].label.split(' ')[0] === word) { at = j; } }
          if (at === -1) { extra.push(e); } else { out.splice(at + 1, 0, e); }
        }
      }
    }
    // stable A-Z by category word for the categories without native entries
    const words: string[] = [];
    for (let i = 0; i < extra.length; i++) { const w = catWord(extra[i].category); if (words.indexOf(w) === -1) { words.push(w); } }
    words.sort();
    for (let w = 0; w < words.length; w++) {
      for (let i = 0; i < extra.length; i++) { if (catWord(extra[i].category) === words[w]) { out.push(extra[i]); } }
    }
    // the fixed statistic preset, always last (needs no plugin)
    out.push({ kind: 'preset', key: 'preset|stat', label: statLabel(PRESET_SEL) });
    return out;
  }
  // Entries whose label (a native group: label and member readings) contains every word of the query, case-insensitive.
  function filterEntries(entries: any[], query: string): any[] {
    const words = String(query).toLowerCase().split(/\s+/).filter(function(x) { return x !== ''; });
    if (words.length === 0) { return entries; }
    return entries.filter(function(e) {
      let l = e.label.toLowerCase();
      if (e.members) { for (let m = 0; m < e.members.length; m++) { l += ' ' + e.members[m].label.toLowerCase(); } }
      for (let i = 0; i < words.length; i++) { if (l.indexOf(words[i]) === -1) { return false; } }
      return true;
    });
  }
  // Is the dialog entry the row's current choice?
  function entryMatches(entry: any, row: any): boolean {
    if (entry.kind === 'native') { return entry.members ? memberOf(entry, row.id) !== -1 : row.id === entry.id; }
    if (entry.kind === 'preset') { return row.id === 'p' && row.sel.shape === 's' && !row.sel.plugin; }
    return row.id === 'p' && !(row.sel.shape === 's' && !row.sel.plugin) && row.sel.category === entry.category && row.sel.item === entry.item &&
      (!row.sel.plugin || row.sel.plugin === entry.plugin);
  }
  // Index of native id `id` among the entry's members, -1 when none.
  function memberOf(entry: any, id: any): number {
    if (!entry.members) { return -1; }
    for (let i = 0; i < entry.members.length; i++) { if (entry.members[i].id === id) { return i; } }
    return -1;
  }
  function copyRow(row: any): any {
    const out: any = { id: row.id, ident: row.ident, font: row.font };
    if (row.id === 'p') { out.sel = JSON.parse(JSON.stringify(row.sel)); }
    if (row.alarm) { out.alarm = JSON.parse(JSON.stringify(row.alarm)); }
    if (row.header) { out.header = JSON.parse(JSON.stringify(row.header)); }
    if (row.gfx) { out.gfx = JSON.parse(JSON.stringify(row.gfx)); }
    if (typeof row.ih === 'number') { out.ih = row.ih; }
    if (row.reveal) { out.reveal = JSON.parse(JSON.stringify(row.reveal)); }
    if (typeof row.unitText === 'string') { out.unitText = row.unitText; }
    if (row.id === ROTATING) { out.group = GROUP_TYPES.indexOf(row.group) !== -1 ? row.group : 'rotate'; }   // the Group entry: the type to make
    return out;
  }
  // The row after picking an entry: a plugin entry starts By Position (1st instance) and first
  // reading; font is kept, the identifier resets to the widget's default.
  function rowForEntry(entry: any, prev: any, cat: any): any {
    if (entry.kind === 'native') {
      const r: any = { id: entry.id, ident: 'icon', font: normFont(prev.font) };
      if (entry.id === ROTATING) { r.group = GROUP_TYPES.indexOf(prev.group) !== -1 ? prev.group : 'rotate'; }
      r.ident = defaultIdentOf(r);
      carryHeader(r, prev, cat);
      if (typeof prev.ih === 'number') { r.ih = prev.ih; }   // an icon keeps its Height when another icon is picked (dropped when it is no icon alone)
      return r;
    }
    if (entry.kind === 'preset') {
      const ps: any = JSON.parse(JSON.stringify(PRESET_SEL));
      const pr: any = { id: 'p', sel: ps, ident: 'icon', font: normFont(prev.font) };
      pr.ident = defaultIdentOf(pr);
      ps.label = selLabel(ps, cat);
      carryHeader(pr, prev, cat);
      if (typeof prev.ih === 'number') { pr.ih = prev.ih; }
      return pr;
    }
    const all = itemProps(entry.it);
    const usable = all.filter(function(p: any) { return p.shape !== 's' || !noTimeAxis(entry.it, p.property); });
    const props = usable.length ? usable : all;   // only dead series: keep the entry, the settings page says why
    // a numeric reading first, else a plain one (text, timestamp, icon); a series only when it is all there is
    let first: any = props.length ? props[0] : null;
    for (let i = 0; i < props.length; i++) { if (props[i].shape !== 's') { first = props[i]; break; } }
    for (let i = 0; i < props.length; i++) { if (props[i].shape === 'n') { first = props[i]; break; } }
    const sel: any = { plugin: entry.plugin, category: entry.category, item: entry.item,
      property: first ? first.property : '', shape: first ? first.shape : 'n' };
    if (sel.shape === 's') { sel.stat = defaultStat(entry.it, sel.property); }
    if (entry.it.m && entry.it.n && entry.it.n.length) { sel.instanceIdx = 0; }   // By Position, 1st (no instanceId)
    const r: any = { id: 'p', sel: sel, ident: 'icon', font: normFont(prev.font) };
    r.ident = defaultIdentOf(r);
    sel.label = selLabel(sel, cat);
    carryHeader(r, prev, cat);
    if (typeof prev.ih === 'number') { r.ih = prev.ih; }
    return r;
  }

  // ---- detail rows (the settings page). Each: {key, label, group, kind?: 'chips' | 'dropdown' | 'text' | 'link', multi?, chips: [{value, label, on, off?}]}
  // (a dropdown row has the same list under `options`, `chips` empty; `multi` = the chips toggle several on). `group` is one of
  // GROUP_ORDER; the dialog sorts the rows by it and, inside a group, by ROW_RANK, and prints GROUP_LABEL as a small heading
  // before the first row of each group present:
  //   what (Instance, Reading, Show as, the statistic / time / icon-stack details), time and value (a line graph's two axes: the
  //   window, the range, the tick sides and steps), look (Font, Beside value, Icon, Decimals),
  //   header (Header, its text and font), alarm (When, Alert, Clear after, Second alert, Placement; only an alarmable reading
  //   on a plain row), other (Refresh, Drop leading digits, Header shape).

  const GROUP_ORDER: string[] = ['what', 'time', 'value', 'look', 'header', 'alarm', 'group', 'other'];
  const GROUP_LABEL: any = { what: 'What', time: 'Time axis', value: 'Value axis', look: 'Look', header: 'Header', alarm: 'Alarm', group: 'Group', other: 'Other' };
  const ROW_RANK: string[] = ['wmode', 'which', 'reading', 'notime', 'nreading', 'gtype', 'shape', 'grange', 'fn', 'window', 'start', 'wspan', 'gtsides', 'gtickt', 'gpmax', 'gpmin', 'gvsides', 'gtickv', 'week', 'far', 'dfmt', 'stackby', 'stackmax', 'stackdir',
    'font', 'ih', 'gorient', 'gstyle', 'glen', 'gthick', 'gpwidth', 'ident', 'utext', 'rvunit', 'icon', 'dp', 'header', 'htext', 'hfont', 'rvhead', 'aop', 'afn', 'abool', 'aval', 'asig', 'aclear', 'asig2', 'aclear2', 'asig2add', 'arep',
    'gwith', 'refresh', 'trim', 'hshape'];
  // The rows ordered by group, then by ROW_RANK (a key not in the list keeps its place after the ranked ones).
  function sortByGroup(rows: any[]): any[] {
    const out: any[] = [];
    for (let g = 0; g < GROUP_ORDER.length; g++) {
      const mine: any[] = [];
      for (let i = 0; i < rows.length; i++) { if (rows[i].group === GROUP_ORDER[g]) { mine.push(rows[i]); } }
      for (let k = 0; k < ROW_RANK.length; k++) {
        for (let i = 0; i < mine.length; i++) { if (mine[i].key === ROW_RANK[k]) { out.push(mine[i]); } }
      }
      for (let i = 0; i < mine.length; i++) { if (ROW_RANK.indexOf(mine[i].key) === -1) { out.push(mine[i]); } }
    }
    return out;
  }
  // A row of choices: chips, or (dropdown) a compact one-line field that opens a list.
  function chipRow(key: string, label: string, group: string, chips: any[]): any {
    return { key: key, label: label, group: group, kind: 'chips', chips: chips };
  }
  function dropdownRow(key: string, label: string, group: string, options: any[]): any {
    return { key: key, label: label, group: group, kind: 'dropdown', options: options, chips: [] };
  }

  function chip(value: string, label: string, on: boolean, off?: boolean): any {
    return { value: value, label: label, on: on, off: !!off };
  }
  // Decimals / Drop leading digits chips of a numeric or series reading (the per-widget number format).
  function fmtRows(sel: any, bar?: boolean): any[] {
    const out: any[] = [];
    if (bar) { return out; }   // a bar shows no digits
    const shape = normShape(sel.shape);
    if ((shape !== 'n' && shape !== 's') || sel.property === COUNT_PROPERTY) { return out; }
    const f = sel.fmt || {};
    const dc: any[] = [chip('auto', 'auto', f.dp === undefined)];
    for (let d = 0; d <= 4; d++) { dc.push(chip(String(d), String(d), f.dp === d)); }
    out.push(chipRow('dp', 'Decimals', 'look', dc));
    const tc: any[] = [];
    for (let d = 0; d <= 3; d++) { tc.push(chip(String(d), String(d), (f.trim || 0) === d)); }
    const tr = chipRow('trim', 'Drop leading digits', 'other', tc);
    out.push(tr);
    return out;
  }
  // The Refresh row of a plugin reading: the plugin's own interval (the default) or a custom number of minutes.
  function refreshRow(sel: any, it: any): any {
    const custom = sel.refresh !== undefined;
    const r: any = chipRow('refresh', 'Refresh', 'other', [
      chip('plugin', 'Default (' + itemRefreshMin(it) + ' min)', !custom), chip('custom', 'Custom', custom)]);
    if (custom) { r.number = true; r.unit = 'min'; r.min = 1; r.max = REFRESH_MAX; r.text = String(sel.refresh); r.hint = 'Under 5 min uses more battery.'; }
    return r;
  }
  // The longest value text a Reading option shows before the ellipsis.
  const READING_VALUE_MAX = 20;
  function clipReadingValue(t: any): string {
    const v = (typeof t === 'string') ? t : '';
    return v.length > READING_VALUE_MAX ? v.substring(0, READING_VALUE_MAX - 1) + '…' : v;
  }
  // A Reading option's label: "<name>: <current value>" (the value as the watch shows it, with its unit; `values` =
  // {property: text} of the shown instance, absent / without the property = just the name); an icon reading is
  // "<name>: Icon", an image "<name>: Image", a series "<name>: Series".
  function readingLabel(p: any, values: any): string {
    if (stackBase(p.property) !== '') { return capital(humanize(stackBase(p.property))) + ': Stack'; }
    const name = propName(p.property);
    if (p.shape === 'i') { return name + ': Icon'; }
    if (p.shape === 'm') { return name + ': Image'; }
    if (p.shape === 's') { return name + ': Series'; }
    const v = (values && typeof values === 'object') ? clipReadingValue(values[p.property]) : '';
    return v === '' ? name : name + ': ' + v;
  }
  // The Time span (and, with recorded past points, Starts) rows of a series window `win` ({hours, back?}: a statistic's or a graph's): a slider
  // (one position per series step) and a text field in the series' unit (days for a daily series, else hours, with decimals for a sub-hour
  // series); typing rounds to the closest step. Hours stay the stored form.
  function windowRows(it: any, property: string, win: any): any[] {
    const out: any[] = [];
    const unit = windowUnit(it, property);
    const steps = windowSteps(it, property);
    const past = seriesPast(it, property);
    out.push({ key: 'window', label: 'Time span', group: 'what', kind: 'chips', number: true, norange: true,
      unit: unit, min: windowHoursOf(it, property, 1) / (unit === 'd' ? 24 : 1), max: windowMax(it, property),
      text: windowFieldText(it, property, win.hours), chips: [],
      slider: { min: 1, max: steps, value: windowPosition(it, property, win.hours) } });
    if (past > 0) {   // Start: how far back the window begins (-past..0 steps; 0 = now); hidden without a recorded past
      const bs = statBackSteps(it, property, win, true);
      out.push({ key: 'start', label: 'Starts', group: 'what', kind: 'chips', number: true, norange: true, unit: unit,
        min: offsetText(it, property, -past), max: 'now', text: offsetText(it, property, -bs),
        chips: [], slider: { min: -past, max: 0, value: -bs } });
    }
    out.push({ key: 'wspan', label: '', group: 'what', kind: 'caption', text: spanCaption(it, property, win), chips: [] });   // one caption: the resulting window
    return out;
  }
  function pluginDetailRows(row: any, cat: any, values?: any, barOk?: boolean, order?: string[]): any[] {
    let out: any[] = [];
    if (!row || row.id !== 'p') { return out; }
    const sel = row.sel;
    if (sel.shape === 's' && !sel.plugin) {   // the preset: the refresh and the number format
      return [refreshRow(sel, findItem(cat, '', sel.category, sel.item))].concat(fmtRows(sel, !!row.gfx));
    }
    const it = findItem(cat, sel.plugin, sel.category, sel.item);
    if (!it) { return out; }
    const isStack = stackBase(sel.property) !== '';
    const isCount = sel.property === COUNT_PROPERTY || isStack;
    if (it.m && it.n && it.n.length && !isCount) {   // Count and Stack do not depend on one instance: no Which row
      const chips: any[] = [];
      const pos = byPosition(sel);
      out.push(chipRow('wmode', 'Instance by', 'what', [chip('name', 'Name', !pos), chip('pos', 'Position', pos)]));
      if (pos) {   // the 1st, 2nd, 3rd ... the plugin lists now (it follows the list as the instances come and go)
        const cnt = Math.max(it.n.length, 5);
        for (let i = 0; i < cnt; i++) { chips.push(chip('#' + i, positionLabel(it, i, order), i === sel.instanceIdx)); }
      } else {
        const cur = instanceIndex(it, sel.instanceId);
        for (let i = 0; i < it.n.length; i++) { chips.push(chip(it.n[i].i, instanceLabel(it, i), i === (cur === -1 ? 0 : cur))); }
      }
      out.push(chipRow('which', 'Instance', 'what', chips));
    }
    const cur0 = normShape(sel.shape);
    const props = readingProps(it).filter(function(p: any) {   // a series without a time axis is not offered (but stays the reading of a row that has it)
      return p.shape !== 's' || !noTimeAxis(it, p.property) || (p.property === sel.property && (cur0 === 's' || cur0 === 'g'));
    });
    const rc: any[] = [];
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      const cur = normShape(sel.shape);
      rc.push(chip(p.property + '|' + p.shape, readingLabel(p, values),
        p.property === sel.property && (p.shape === cur || (p.shapes && isValueShape(cur)) || (p.shape === 's' && cur === 'g'))));
    }
    out.push(dropdownRow('reading', 'Reading', 'what', rc));
    if (isStack) {   // the stack's own options: what makes an icon unique, how many, which way
      const st = cleanStack(sel.stack);
      const by: any[] = [chip('', 'Icon', st.by === undefined)];
      const bys = stackByProps(it);
      for (let i = 0; i < bys.length; i++) { by.push(chip(bys[i], propName(bys[i]), st.by === bys[i])); }
      out.push(dropdownRow('stackby', 'Unique by', 'what', by));
      const mx: any[] = [];
      for (let n = 1; n <= STACK_MAX_LIMIT; n++) { mx.push(chip(String(n), String(n), (st.max || STACK_MAX_DEFAULT) === n)); }
      out.push(chipRow('stackmax', 'Max icons', 'what', mx));
      out.push(chipRow('stackdir', 'Direction', 'what', [chip('r', 'Row', st.dir !== 'c'), chip('c', 'Column', st.dir === 'c')]));
    }
    // Show as: the value forms the chosen property offers (2 or more) and, where the widget has an icon, Icon only
    const sa = showAsRow(row, props, barOk);
    if (sa) { out.push(sa); }
    if (normShape(sel.shape) === 't') {
      const wopts: any[] = [], fopts: any[] = [];
      for (let i = 0; i < WEEK_FORMATS.length; i++) { wopts.push(chip(WEEK_FORMATS[i][0], WEEK_FORMATS[i][1], (sel.week || 'wd') === WEEK_FORMATS[i][0])); }
      for (let i = 0; i < FAR_FORMATS.length; i++) { fopts.push(chip(FAR_FORMATS[i][0], FAR_FORMATS[i][1], (sel.far || 'same') === FAR_FORMATS[i][0])); }
      out.push(dropdownRow('week', 'This week', 'what', wopts));
      out.push(dropdownRow('far', 'Later', 'what', fopts));
    }
    // The date format: for the dates of the tiers that show one ('dt' / 'd'), and of an all-day event (an item that has them).
    if (normShape(sel.shape) === 't' && (sel.week === 'dt' || sel.week === 'd' || sel.far === 'dt' || sel.far === 'd' || hasAllDay(it))) {
      const dopts: any[] = [];
      for (let i = 0; i < DATE_FORMATS.length; i++) { dopts.push(chip(String(DATE_FORMATS[i][0]), DATE_FORMATS[i][1], (sel.dfmt || DATE_FORMAT_DEFAULT) === DATE_FORMATS[i][0])); }
      out.push(dropdownRow('dfmt', 'Date format', 'what', dopts));
    }
    if (normShape(sel.shape) === 's' && sel.stat) {
      const fc: any[] = [];
      for (let i = 0; i < STAT_FNS.length; i++) { fc.push(chip(STAT_FNS[i], STAT_FN_LABEL[STAT_FNS[i]], sel.stat.fn === STAT_FNS[i])); }
      out.push(chipRow('fn', 'Function', 'what', fc));
      const unit = windowUnit(it, sel.property);
      const steps = windowSteps(it, sel.property);
      const past = seriesPast(it, sel.property);
      if (sel.stat.fn === 'nth') {
        // Value at: ONE signed Point slider, from the oldest recorded past point to the last future one (0 = now)
        const off = Math.max(-past, Math.min(steps - 1, nthOffsetSteps(it, sel.property, sel.stat)));
        out.push({ key: 'window', label: 'Point', group: 'what', kind: 'chips', number: true, unit: unit,
          min: offsetText(it, sel.property, -past), max: offsetText(it, sel.property, steps - 1, true),
          text: offsetText(it, sel.property, off), caption: offsetCaption(it, sel.property, off), chips: [],
          slider: { min: -past, max: steps - 1, value: off } });
      } else {
        out = out.concat(windowRows(it, sel.property, sel.stat));
      }
    } else if (normShape(sel.shape) === 'g' && sel.graph) {
      out = out.concat(windowRows(it, sel.property, sel.graph));   // the graph's window and start: the statistic's
    }
    const icons: any[] = [];
    for (let i = 0; i < props.length; i++) { if (props[i].shape === 'i' && !props[i].stack) { icons.push(props[i]); } }
    if (!isBitmapShape(sel.shape) && normShape(sel.shape) !== 'g' && icons.length && !isCount) {   // (a graph has no icon property)
      const ic: any[] = [chip('', 'None', !sel.iconProperty)];
      for (let i = 0; i < icons.length; i++) {
        ic.push(chip(icons[i].property, capital(humanize(icons[i].property)), sel.iconProperty === icons[i].property));
      }
      out.push(chipRow('icon', 'Icon', 'look', ic));
    }
    out.push(refreshRow(sel, it));
    return out.concat(fmtRows(sel, !!row.gfx));
  }
  // Is "Icon only" one of the row's forms (an icon beside the value exists and the modes keep the icon alone)?
  function iconOnlyOffered(row: any): boolean {
    return identModesOf(row).indexOf('iconly') !== -1;
  }
  // The Show as row (key 'shape'): the value forms of the reading (numeric / short text / long text / On-Off / time; a property with
  // one form shows no choice) and, when the widget has an icon, "Icon only" (a native: Value / Icon only). Hidden when it offers
  // only one chip. Choosing a form keeps the stored sel.shape; Icon only is the ident mode 'iconly'.
  function showAsRow(row: any, props: any[], barOk?: boolean): any {
    const sel = row.sel;
    const io = iconOnlyOffered(row);
    const bo = !!barOk && (gfxCapable(row) || graphCapable(row));   // Bar is offered (a numeric reading or a series outside a Side by side group)
    const go = !!barOk && graphCapable(row);   // Graph is offered: a plugin series reading outside a Side by side group
    const graph = go && normShape(sel.shape) === 'g';
    const bar = bo && !!row.gfx && row.gfx.kind === 'bar';
    const iconlyOn = io && !bar && !graph && resolveIdentOf(row, row.ident) === 'iconly';
    const cur = row.id === 'p' ? normShape(sel.shape) : '';
    const chips: any[] = [];
    if (row.id === 'p' && isValueShape(cur)) {
      for (let i = 0; i < props.length; i++) {
        if (props[i].property !== sel.property || !props[i].shapes || props[i].shapes.length < 2) { continue; }
        for (let k = 0; k < SHAPE_CHIP_ORDER.length; k++) {
          if (props[i].shapes.indexOf(SHAPE_CHIP_ORDER[k]) !== -1) { chips.push(chip(SHAPE_CHIP_ORDER[k], SHAPE_LABEL[SHAPE_CHIP_ORDER[k]], cur === SHAPE_CHIP_ORDER[k] && !iconlyOn && !bar)); }
        }
      }
    }
    if (io || bo || go) {
      if (chips.length === 0) { chips.push(chip('v', go ? 'Statistic' : (bo ? 'Number' : 'Value'), !iconlyOn && !bar && !graph)); }
      if (io) { chips.push(chip('iconly', IDENT_WORD.iconly, iconlyOn)); }
      if (bo) { chips.push(chip('bar', 'Bar', bar)); }
      if (go) { chips.push(chip('graph', 'Graph', graph)); }
    }
    return chips.length >= 2 ? chipRow('shape', 'Show as', 'what', chips) : null;
  }
  // ---- the bar's own rows (Show as Bar): Range (What), Orientation, Style, Thickness (Look)
  // The row's reading can be drawn as a bar: an alarmable numeric reading (a native with an alarm value but Bluetooth, a plugin
  // number or statistic; not a fused two-reading row).
  function gfxCapable(row: any): boolean {
    if (!row || row.id === 0 || row.id === ROTATING) { return false; }
    if (row.id === 'p') { return !!row.sel && alarmKind(row) === 'n' && !row.sel.property2 && !row.sel.more && normShape(row.sel.shape) !== 'g'; }
    return row.id !== 38 && ALARM_NATIVE_IDS.indexOf(row.id) !== -1;
  }
  // The row is a plugin series read as a line graph (sel.shape 'g'); its row `gfx` is {kind: 'graph', w?}.
  function isGraphRow(row: any): boolean {
    return !!row && row.id === 'p' && !!row.sel && normShape(row.sel.shape) === 'g';
  }
  // The row's reading is a plugin series (a statistic or already its graph) that can be drawn as a line graph: not a fused two-reading row.
  function graphCapable(row: any): boolean {
    if (!row || row.id !== 'p' || !row.sel || !row.sel.plugin) { return false; }
    const sh = normShape(row.sel.shape);
    return (sh === 's' || sh === 'g') && !row.sel.property2 && !row.sel.more && stackBase(row.sel.property) === '';
  }
  // The graph's own rows (Show as Graph). TIME AXIS (after Time span and Starts, which detailRows moves there): Ticks (the Bottom and
  // Top sides) and Tick step; VALUE AXIS: Max and Min (each the lowest and highest value that end may take, blank = follows the
  // window, the same number twice = fixed), Ticks (Left, Right) and Tick step; LOOK:
  // Width (Auto = the column's default: 72 px in the centre column, 30 at the edges). A Tick step row is there only while a side of
  // its axis is on (the stored step is kept). `unit` = the reading's unit shown after the value step ('' = not known).
  function graphRows(row: any, centre: boolean, unit?: string): any[] {
    const sel = row.sel, g = (row.gfx && row.gfx.kind === 'graph') ? row.gfx : {}, gr = cleanGraph(sel.graph, true);
    const w = typeof g.w === 'number' ? g.w : 0;
    const sides = graphSides(g);
    const side = function(c: string, label: string) { return chip(c, label, sides.indexOf(c) !== -1); };
    const tickSides = function(key: string, group: string, chips: any[]): any { const rr = chipRow(key, 'Ticks', group, chips); rr.multi = true; return rr; };
    const endRow = function(end: string, label: string): any {
      const field = function(bound: string, word: string): any {
        return { id: end + bound, label: word, aria: label + ', ' + word, text: graphEndText(gr, end + bound), placeholder: 'Auto' };
      };
      return { key: 'gp' + end, label: label, group: 'value', kind: 'chips', chips: [], unit: '', fields: [field('Lo', 'at least'), field('Hi', 'at most')] };
    };
    const minRow = endRow('min', 'Min');
    minRow.hint = 'Blank = follows the data. Same number twice = fixed.';
    const width: any = chipRow('gpwidth', 'Width', 'look', [chip('auto', 'Auto', w === 0)]);
    width.number = true; width.unit = 'px'; width.min = GFX_GRAPH_W_MIN; width.max = GFX_GRAPH_W_MAX; width.text = w ? String(w) : '';
    width.placeholder = String(centre ? GFX_GRAPH_W_CENTRE : GFX_GRAPH_W_EDGE);
    const out: any[] = [tickSides('gtsides', 'time', [side('b', 'Bottom'), side('t', 'Top')])];
    if (sides.indexOf('b') !== -1 || sides.indexOf('t') !== -1) {
      out.push({ key: 'gtickt', label: 'Tick step', group: 'time', kind: 'chips', unit: '', hint: 'Step, e.g. 30 min, 2 h or 1 d',
        fields: [{ id: 'step', label: '', aria: 'Time tick step', inputmode: 'text', text: gr.tickT > 0 ? tickTimeText(gr.tickT) : '',
          placeholder: tickTimeText(graphTickDefault(gr.hours)) + ' (default)' }],
        chips: [chip('auto', 'Default', gr.tickT === undefined)] });
    }
    out.push(endRow('max', 'Max'), minRow, tickSides('gvsides', 'value', [side('l', 'Left'), side('r', 'Right')]));
    // also with the value ticks off: the step is the narrowest automatic scale
    out.push({ key: 'gtickv', label: 'Tick step', group: 'value', kind: 'chips', unit: unit || '', hint: 'The scale is never narrower than one step, unless you limit it.',
        fields: [{ id: 'step', label: '', aria: 'Value tick step', text: gr.tickV > 0 ? gfxNumText(gr.tickV) : '',
          placeholder: GRAPH_TICK_V_DEFAULT + ' (default)' }],
        chips: [chip('auto', 'Default', gr.tickV === undefined)] });
    out.push(width);
    return out;
  }
  // What a Max / Min field (`f` = 'minLo' .. 'maxHi') shows: its bound, or the end's fixed value (in both of its fields).
  function graphEndText(graph: any, f: string): string {
    const v = graph[f.substring(0, 3)] !== undefined ? graph[f.substring(0, 3)] : graph[f];
    return v !== undefined ? gfxNumText(v) : '';
  }
  // The unit of a graph row's reading as the dialog knows it: the last value the phone baked into the catalogue (cat.lv), else what
  // follows the number in the live reading's text; '' = not known.
  function graphUnit(row: any, cat: any, def: number, values: any): string {
    if (!isGraphRow(row)) { return ''; }
    const psel = placedSel(row, def);
    const lv = psel && cat && cat.lv ? cat.lv : null;
    const usable = function(rec: any): boolean { return !!rec && typeof rec.unit === 'string' && rec.unit !== ''; };
    let found: any = lv ? lv[selKey(psel)] : null;
    if (lv && !usable(found)) {   // the window or range was just changed (another key): the unit of a graph of the same reading
      const head = selKey(psel).split('|').slice(0, 5).join('|') + '|';
      const keys = Object.keys(lv);
      for (let i = 0; i < keys.length; i++) { if (keys[i].indexOf(head) === 0 && keys[i].split('|')[6] === 'g' && usable(lv[keys[i]])) { found = lv[keys[i]]; break; } }
    }
    if (usable(found)) { return found.unit.split('\x1e').join(' '); }
    const text = values && typeof values[row.sel.property] === 'string' ? values[row.sel.property] : '';
    const m = /^\s*-?[0-9]+(?:[.,][0-9]+)?\s*([^0-9\s].{0,10})$/.exec(text);
    return m ? m[1] : '';
  }
  // How the unit of a bar's range reads: the widget's displayed unit ('' for a plugin reading: its own unit).
  function gfxUnitText(row: any): string { return alarmUnit(row); }
  function gfxNumText(v: number): string { return String(Math.round(v * 1000) / 1000); }
  // A number row with a slider and its field (the pattern of Time span): `key`, the value, its range. No unit: just the numbers.
  function sliderRow(key: string, label: string, group: string, min: number, max: number, value: number): any {
    return { key: key, label: label, group: group, kind: 'chips', number: true, norange: true, unit: '', min: min, max: max,
      text: String(value), chips: [], slider: { min: min, max: max, value: value } };
  }
  function gfxRows(row: any, centre?: boolean): any[] {
    const g = row && row.gfx;
    if (!g || g.kind !== 'bar') { return []; }
    const c = centre !== false;
    const def = gfxDefaultRange(row.id === 'p' ? 'p' : row.id);
    const range: any = { key: 'grange', label: 'Range', group: 'what', kind: 'chips', chips: [], unit: gfxUnitText(row),
      fields: [
        { id: 'min', label: 'Min', text: g.min !== undefined ? gfxNumText(g.min) : '', placeholder: gfxNumText(def[0]) + ' (default)' },
        { id: 'max', label: 'Max', text: g.max !== undefined ? gfxNumText(g.max) : '', placeholder: gfxNumText(def[1]) + ' (default)' }] };
    const len = barLen(g, c);
    return [range,
      chipRow('gorient', 'Orientation', 'look', [chip('v', 'Vertical', !g.horiz), chip('h', 'Horizontal', !!g.horiz)]),
      chipRow('gstyle', 'Style', 'look', [chip('plain', 'Plain', !g.battery), chip('battery', 'Battery', !!g.battery)]),
      sliderRow('glen', 'Length', 'look', GFX_BAR_LEN_MIN, barRoom(c), len),
      sliderRow('gthick', 'Thickness', 'look', GFX_BAR_THICK_MIN, Math.max(GFX_BAR_THICK_MIN, Math.min(GFX_BAR_THICK_MAX, len)), barThick(g, c))];
  }
  // The Reading dropdown of a native row whose id belongs to a group entry: one option per member.
  function nativeReadingRow(row: any, entries: any): any {
    if (!row || row.id === 'p' || !Array.isArray(entries)) { return null; }
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].kind === 'native' && memberOf(entries[i], row.id) !== -1) {
        const opts: any[] = [];
        for (let m = 0; m < entries[i].members.length; m++) {
          opts.push(chip(String(entries[i].members[m].id), entries[i].members[m].label, entries[i].members[m].id === row.id));
        }
        return dropdownRow('nreading', 'Reading', 'what', opts);
      }
    }
    return null;
  }
  // Does the row's font only set a SIZE: a line graph? Its Font row is then a Size row (the digit heights) and its default (31) is FONT_SIZE_DEFAULT, not the
  // column's (watch: wl_effective_font / Widgets_sizeOnly). A bar (Length, Thickness) and an icon alone (Height) have no font row: their size is their own.
  function sizeOnlyRow(row: any): boolean {
    return !!row && typeof row === 'object' && !!row.gfx && row.gfx.kind === 'graph';
  }
  // The font the Size row stores for each distinct digit height (FONT_DIGIT_H), ascending: the first font of that height.
  function sizeChoices(): number[] {
    const out: number[] = [];
    const seen: any = {};
    for (let i = 0; i < FONT_DIGIT_H.length; i++) {
      const h = FONT_DIGIT_H[i];
      if (!seen[h]) { seen[h] = true; out.push(i); }
    }
    out.sort(function (a: number, b: number): number { return FONT_DIGIT_H[a] - FONT_DIGIT_H[b]; });
    return out;
  }
  // The Size row's letter symbols, by digit height (px): the T-shirt size of the font that has that height, as the fonts are named
  // (3XS Gothic 9, XS Gothic 11, S Gothic 14, M Gothic 18, L Droid serif 20, XL Bitham 21, 2XL Leco 36 25, 3XL Leco 29, 5XL Leco 42);
  // a height no font name covers takes the next smaller size with a "+" (S Roboto 15 = S+, XL Leco 22 = XL+, 2XL Leco 38 27 = 2XL+),
  // and 30 (2XL Bitham, taller than 3XL Leco) is 4XL.
  const SIZE_SYMBOLS: any = { 9: '3XS', 11: 'XS', 14: 'S', 15: 'S+', 18: 'M', 20: 'L', 21: 'XL', 22: 'XL+', 25: '2XL', 27: '2XL+', 29: '3XL', 30: '4XL', 42: '5XL' };
  // The Size label of a font (a size-only row): the symbol and the digit height, "2XL 25"; no unit.
  function sizeLabel(f: number): string {
    const h = (f >= 0 && f < FONT_DIGIT_H.length) ? FONT_DIGIT_H[f] : 0;
    return (SIZE_SYMBOLS[h] || '') + ' ' + h;
  }
  function fontRow(row: any, defaultFont: number): any {
    if (!hasFontRow(row)) { return null; }
    if (gfxBarIdent(row) !== '' || iconHeightRow(row)) { return null; }   // a bar has its own Length and Thickness, an icon alone its Height: no font
    // No separate "default" item: the real font that is this column's default carries " (default)" and stands for font 31 (the row keeps
    // following the column default); a stored explicit font equal to it shows as the same item (the stored number is kept until the user picks).
    if (sizeOnlyRow(row)) {   // a Size row: the digit heights as letter symbol + number; the default is FONT_SIZE_DEFAULT's height whatever the column
      const chips: any[] = [];
      const cur = row.font === FONT_DEFAULT ? FONT_SIZE_DEFAULT : row.font;
      const ch = sizeChoices();
      for (let k = 0; k < ch.length; k++) {
        const h = FONT_DIGIT_H[ch[k]];
        if (h === FONT_DIGIT_H[FONT_SIZE_DEFAULT]) { chips.push(chip(String(FONT_DEFAULT), sizeLabel(ch[k]) + ' (default)', FONT_DIGIT_H[cur] === h)); }
        else { chips.push(chip(String(ch[k]), sizeLabel(ch[k]), FONT_DIGIT_H[cur] === h)); }
      }
      return dropdownRow('font', 'Size', 'look', chips);
    }
    const def = (!isNaN(defaultFont) && defaultFont >= 0 && defaultFont < FONT_OPTIONS.length) ? defaultFont : 5;
    const chips: any[] = [];
    for (let k = 0; k < FONT_PICKER_ORDER.length; k++) {
      const i = FONT_PICKER_ORDER[k];
      if (i === def) { chips.push(chip(String(FONT_DEFAULT), FONT_OPTIONS[i] + ' (default)', row.font === FONT_DEFAULT || row.font === i)); }
      else { chips.push(chip(String(i), FONT_OPTIONS[i], row.font === i)); }
    }
    return dropdownRow('font', 'Font', 'look', chips);
  }
  // The Beside value row (key 'ident'): what stands with the value, Icon / Unit / Custom text / Nothing (only the choices the widget
  // offers; Icon only is a choice of the Show as row and hides this one). Custom text is the unit position drawn with the user's own
  // text (stored as ident 'unit' + `unitText`; the text field is the row under it). Hidden when there is just one choice.
  function identRow(row: any): any {
    const all = identModesOf(row);
    const bar = !!row.gfx && (gfxCapable(row) || isGraphRow(row));
    const barOnly = !!row.gfx && row.gfx.kind !== 'graph' && gfxCapable(row);   // a bar has no unit, a line graph shows one
    const modes: string[] = [];
    for (let i = 0; i < all.length; i++) { if (all[i] !== 'iconly' && !(barOnly && all[i] === 'unit')) { modes.push(all[i]); } }
    if (modes.length < 2) { return null; }
    let cur = resolveIdentOf(row, row.ident);
    if (cur === 'iconly' && !bar) { return null; }
    if (bar && (cur === 'iconly' || (barOnly && cur === 'unit'))) { cur = 'none'; }
    const chips: any[] = [];
    const custom = cur === 'unit' && typeof row.unitText === 'string';
    for (let i = 0; i < modes.length; i++) {
      chips.push(chip(modes[i], IDENT_WORD[modes[i]], modes[i] === cur && !(modes[i] === 'unit' && custom)));
      if (modes[i] === 'unit' && unitAllowed(row)) { chips.push(chip(IDENT_CUSTOM, 'Custom text', custom)); }
    }
    return chipRow('ident', 'Beside value', 'look', chips);
  }
  // The identifier a row shows beside its bar: 'icon' / 'none' ('' = the row shows no bar). Unit and Icon only fall back to nothing.
  function gfxBarIdent(row: any): string {
    if (!row || !row.gfx || row.gfx.kind !== 'bar' || !gfxCapable(row)) { return ''; }
    const m = resolveIdentOf(row, row.ident);
    return m === 'iconly' ? '' : (m === 'icon' ? 'icon' : 'none');
  }
  // The identifier a row shows beside its line graph: 'unit' or 'none' ('' = the row shows no graph). A graph has no icon property.
  function gfxGraphIdent(row: any): string {
    if (!row || !row.gfx || row.gfx.kind !== 'graph' || !isGraphRow(row)) { return ''; }
    return resolveIdentOf(row, row.ident) === 'unit' ? 'unit' : 'none';
  }
  // Does the row take a WidgetGfx record: a bar, a line graph or an icon alone of another Height than 25 (they share the watch's 16 records)?
  function gfxShown(row: any): boolean {
    return gfxBarIdent(row) !== '' || (!!row && !!row.gfx && row.gfx.kind === 'graph' && isGraphRow(row)) || cleanIh(row) !== undefined;
  }
  // How many bars, graphs and icon Heights a list of slots has (a row with one, one in any member of a group; a Side by side member shows its number
  // but keeps an icon's Height): the watch holds 16.
  function countBars(slots: any[]): number {
    let n = 0;
    for (let i = 0; i < slots.length; i++) {
      const sl = slots[i];
      if (!sl) { continue; }
      if (Array.isArray(sl.members)) {
        for (let m = 0; m < sl.members.length; m++) {
          if (sl.group === 'hstack' ? cleanIh(sl.members[m]) !== undefined : gfxShown(sl.members[m])) { n++; }
        }
      } else if (gfxShown(sl)) { n++; }
    }
    return n;
  }
  // ---- headers (one optional line of text above a plain row's value; sent as WidgetHeaders, widget_list_payload.ts)

  // The parts of a header, in the order they are composed (header_text.ts): the category word, the widget name,
  // the instance ("Which") and the reading. Which and Reading exist for plugin rows only.
  const HEADER_PARTS: string[] = ['cat', 'name', 'which', 'reading'];
  const HEADER_LABEL: any = { cat: 'Category', name: 'Name', which: 'Instance', reading: 'Reading' };
  // ---- the custom header text (kind {text, font}): clean-up, byte count, glyph warning
  const HEADER_TEXT_MAX_BYTES = 16;   // = HEADER_MAX_BYTES (header_text.ts): what the watch accepts
  function textCpBytes(cp: number): number { return cp < 0x80 ? 1 : (cp < 0x800 ? 2 : (cp < 0x10000 ? 3 : 4)); }
  // The code points of a string; a surrogate pair is one.
  function textCodePoints(s: string): number[] {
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
  // Not shown: control characters, invisible format marks (zero-width, bidi, variation selectors, BOM), lone surrogates and
  // anything beyond the BMP (emoji).
  function textDropped(cp: number): boolean {
    return cp < 0x20 || (cp >= 0x7F && cp < 0xA0) || cp >= 0x10000 || (cp >= 0xD800 && cp < 0xE000) || (cp >= 0x200B && cp <= 0x200F) ||
      (cp >= 0x2028 && cp <= 0x202E) || (cp >= 0x2060 && cp <= 0x206F) || (cp >= 0xFE00 && cp <= 0xFE0F) || cp === 0xFEFF || cp === 0xAD;
  }
  // The text of a custom header as it is shown: newlines / tabs are spaces, control characters and emoji (anything outside the
  // BMP) are dropped, NFC-normalised when the runtime can, trimmed (unless `keepEnds`, while typing) and cut at whole characters
  // to at most 16 UTF-8 bytes (a trailing space left by the cut goes too). Shown exactly as typed otherwise (no case change).
  function cleanHeaderText(raw: any, keepEnds?: boolean): string { return cleanLabelText(raw, keepEnds, HEADER_TEXT_MAX_BYTES); }
  // The same clean-up for a text of at most `max` UTF-8 bytes (a custom header: 16; a custom unit: 11).
  function cleanLabelText(raw: any, keepEnds: boolean | undefined, max: number): string {
    let s = typeof raw === 'string' ? raw : (typeof raw === 'number' ? String(raw) : '');
    s = s.replace(/[\r\n\t\v\f\u2028\u2029]+/g, ' ');
    if (typeof (s as any).normalize === 'function') { try { s = (s as any).normalize('NFC'); } catch (e) { /* keep as is */ } }
    const cps = textCodePoints(s);
    let out = '', bytes = 0;
    for (let i = 0; i < cps.length; i++) {
      const cp = cps[i];
      if (textDropped(cp)) { continue; }
      if (!keepEnds && out === '' && cp === 0x20) { continue; }
      if (bytes + textCpBytes(cp) > max) { break; }
      bytes += textCpBytes(cp);
      out += String.fromCharCode(cp);
    }
    return keepEnds ? out : out.replace(/\s+$/, '');
  }
  // ---- the custom unit text (a unit shown beside the value instead of the widget's own; a Side by side group's one unit at the end)
  const UNIT_TEXT_MAX_BYTES = 11;   // = UNIT_MAX_TEXT (src/c/unit_list.h) = MAX_UNIT_BYTES (plugins_parse.ts)
  // The text of a custom unit as it is shown: cleaned like a custom header text (newlines / tabs are spaces, control and invisible characters
  // and emoji dropped, NFC, trimmed unless `keepEnds`), cut at whole characters to 11 UTF-8 bytes. '' = none.
  function cleanUnitText(raw: any, keepEnds?: boolean): string { return cleanLabelText(raw, keepEnds, UNIT_TEXT_MAX_BYTES); }
  // The custom unit of a row ('' = the widget's own): its `unitText`, only while a unit is shown beside the value (Beside value = Unit; a
  // bar has none, a line graph shows it) and the row is a real widget. A plugin row's text is merged into its selection by placedSel
  // (the phone writes it into the PluginData unit), a native row's travels in WidgetUnits.
  function rowUnitText(e: any): string {
    if (!e || typeof e !== 'object' || e.id === 0 || e.id === ROTATING || typeof e.unitText !== 'string') { return ''; }
    if (groupTypeOf(e) !== '') { return ''; }
    if (e.gfx && e.gfx.kind === 'bar') { return ''; }
    const fused = e.id === 'p' && e.sel && Array.isArray(e.sel.more) && e.sel.more.length > 0;   // a fused Side by side: its unit is the group's
    if (!fused && resolveIdentOf(e, e.ident) !== 'unit') { return ''; }
    return cleanUnitText(e.unitText);
  }
  // An older Side by side group held a unit of its own (`slot.unitText`: ONE unit at the end); that is now the LAST member's custom unit.
  // The members of `slot` as they are now: the group's text moved to the last member (as a Unit identifier with that text) unless that
  // member already has a custom unit of its own, or is a nested group; the slot's own `unitText` is not carried on by the caller.
  function migratedMembers(slot: any): any[] {
    const mems: any[] = (slot && Array.isArray(slot.members)) ? slot.members : [];
    const gut = (slot && typeof slot.unitText === 'string' && slot.group === 'hstack') ? cleanUnitText(slot.unitText) : '';
    if (gut === '' || mems.length === 0) { return mems; }
    const last = mems[mems.length - 1];
    if (!last || typeof last !== 'object' || last.id === 0 || last.id === ROTATING || groupTypeOf(last) !== '' || cleanUnitText(last.unitText) !== '') { return mems; }
    const out = mems.slice(0, mems.length - 1);
    const m = Object.assign({}, last);
    m.unitText = gut;
    if (m.id !== 'p' || !(m.sel && Array.isArray(m.sel.more) && m.sel.more.length > 0)) { m.ident = 'unit'; }
    out.push(m);
    return out;
  }
  // The UTF-8 byte count of a header text.
  function headerTextBytes(s: string): number {
    const cps = textCodePoints(String(s));
    let n = 0;
    for (let i = 0; i < cps.length; i++) { n += textCpBytes(cps[i]); }
    return n;
  }
  // Printable ASCII the watch font does not have (the `chars` of WIDGET_FONT_METRICS in src/c/widget_font_metrics.h, of the
  // characters measured there: A-Za-z0-9 and ° % . , : - / + @ ( ) ' * # ! ? = & ; _ < >); tests/widget_headers.test.js compares
  // this table with the C header. The 4x / 5x Leco fonts are 60 px digit fonts without these.
  const HEADER_FONT_MISSING: any = { 15: 'MWmw%@', 16: 'MWmw%@' };
  // The distinct characters of `text` the watch font number `font` may not draw (they would show as a gap or a fallback glyph): anything
  // outside printable ASCII, Latin-1 Supplement (U+00A0-00FF) and Latin Extended-A (U+0100-017F), and, per font, the ASCII
  // characters in HEADER_FONT_MISSING. A warning only, the text is kept.
  function unsupportedGlyphs(text: string, font: number): string[] {
    const out: string[] = [];
    const miss: string = HEADER_FONT_MISSING[font] || '';
    const cps = textCodePoints(String(text));
    for (let i = 0; i < cps.length; i++) {
      const cp = cps[i];
      if (cp === 0x20 || cp === 0xA0) { continue; }
      const ok = (cp > 0x20 && cp < 0x7F) || (cp >= 0xA1 && cp <= 0x17F);
      const ch = cp < 0x10000 ? String.fromCharCode(cp) : String.fromCharCode(0xD800 + ((cp - 0x10000) >> 10), 0xDC00 + ((cp - 0x10000) & 0x3FF));
      if ((!ok || (cp < 0x7F && miss.indexOf(ch) !== -1)) && out.indexOf(ch) === -1) { out.push(ch); }
    }
    return out;
  }
  // A clean header, or null for none. Three forms: a single part {parts: [k], font: 0..16} (k = cat, name, which or reading; which /
  // reading for plugin rows only) and, for plugin rows only, a reading {reading: '<property>', shape?, font} (the live short text
  // of that property of the widget's own instance, in the value shape `shape` (n, t, b, x, l) when given; '#count' = the instance
  // count). a custom text {text, font} (any row; '' = no header yet, a text being typed). Earlier saved headers combined several parts: they load as ONE, the most specific present (reading > which > name > cat).
  // The font defaults to 0 (3XS Gothic); 31 (position default) is not a header font.
  function cleanHeader(raw: any, plugin: boolean): any {
    if (!raw || typeof raw !== 'object') { return null; }
    const f = parseInt(raw.font, 10);
    const font = (!isNaN(f) && f >= 0 && f <= MAX_FONT) ? f : 0;
    if (typeof raw.reading === 'string') {
      if (!plugin || raw.reading === '') { return null; }
      const out: any = { reading: raw.reading };
      if (typeof raw.shape === 'string' && isValueShape(raw.shape)) { out.shape = raw.shape; }
      out.font = font;
      return out;
    }
    if (!Array.isArray(raw.parts)) {
      // {text, font}; (a header with parts that also carries its composed text, from the slot allocation, is a parts header)
      if (typeof raw.text === 'string') { return { text: cleanHeaderText(raw.text), font: font }; }
      return null;
    }
    for (let i = HEADER_PARTS.length - 1; i >= 0; i--) {
      const k = HEADER_PARTS[i];
      if (raw.parts.indexOf(k) !== -1 && (plugin || (k !== 'which' && k !== 'reading'))) { return { parts: [k], font: font }; }
    }
    return null;
  }
  // A row that keeps the header of the row it replaces (cleaned for the new kind of row; a reading header only when the new row
  // is a plugin row of an item that has that reading).
  function carryHeader(r: any, prev: any, cat?: any): void {
    const h = (r.id === 0 || r.id === ROTATING) ? null : cleanHeader(prev ? prev.header : null, r.id === 'p');
    if (!h) { return; }
    if (h.reading !== undefined) {
      const it = (r.id === 'p' && r.sel) ? findItem(cat, r.sel.plugin, r.sel.category, r.sel.item) : null;
      const props = it ? readingProps(it) : [];
      let found = false;
      for (let i = 0; i < props.length; i++) { if (props[i].property === h.reading && isValueShape(props[i].shape)) { found = true; } }
      if (!found) { return; }
    }
    r.header = h;
    if (prev && prev.reveal && prev.reveal.header) { r.reveal = { header: true }; }   // the header's "Only when awake" goes with it
  }
  // The compact marker of a row summary: "H" with a header ("h" when it shows only on a shake), else ''.
  function headerSummary(e: any): string {
    const h = (e && e.id !== 0 && e.id !== ROTATING) ? cleanHeader(e.header, e.id === 'p') : null;
    if (!h || (h.text !== undefined && h.text === '')) { return ''; }
    return (e.reveal && e.reveal.header) ? 'h' : 'H';
  }
  // The Header rows of the Style group: ONE dropdown (None, Category, Name, for a plugin row Which and Reading, then each text
  // reading of its item labelled like the Reading dropdown from `values` = {property: text}), a Header shape selector when the
  // chosen reading has several value shapes, and, unless None, the header font dropdown. Not for Empty / rotating rows.
  function headerRows(row: any, cat?: any, values?: any): any[] {
    const out: any[] = [];
    if (!row || row.id === 0 || row.id === ROTATING) { return out; }
    const plugin = row.id === 'p';
    const h = cleanHeader(row.header, plugin);
    const mode = !h ? 'none' : (h.reading !== undefined ? 'r:' + h.reading : (h.text !== undefined ? 'text' : 'part:' + h.parts[0]));
    const opts: any[] = [chip('none', 'None', mode === 'none')];
    for (let i = 0; i < HEADER_PARTS.length; i++) {
      const k = HEADER_PARTS[i];
      if (!plugin && (k === 'which' || k === 'reading')) { continue; }
      opts.push(chip('part:' + k, HEADER_LABEL[k], mode === 'part:' + k));
    }
    opts.push(chip('text', 'Custom text', mode === 'text'));
    let curProp: any = null;
    if (plugin) {
      const it = findItem(cat, row.sel.plugin, row.sel.category, row.sel.item);
      const props = it ? readingProps(it) : [];
      let have = false;
      for (let i = 0; i < props.length; i++) {
        if (!isValueShape(props[i].shape)) { continue; }   // a header is text: no icon / image / series
        if (mode === 'r:' + props[i].property) { have = true; curProp = props[i]; }
        opts.push(chip('r:' + props[i].property, readingLabel(props[i], values), mode === 'r:' + props[i].property));
      }
      if (h && h.reading !== undefined && !have) { opts.push(chip(mode, propName(h.reading), true)); }
    }
    out.push(dropdownRow('header', 'Header', 'header', opts));
    if (h && h.reading !== undefined && curProp && curProp.shapes && curProp.shapes.length > 1) {
      const cur = (h.shape && curProp.shapes.indexOf(h.shape) !== -1) ? h.shape : curProp.shapes[0];
      const shc: any[] = [];
      for (let k = 0; k < SHAPE_CHIP_ORDER.length; k++) {
        if (curProp.shapes.indexOf(SHAPE_CHIP_ORDER[k]) !== -1) { shc.push(chip(SHAPE_CHIP_ORDER[k], SHAPE_LABEL[SHAPE_CHIP_ORDER[k]], cur === SHAPE_CHIP_ORDER[k])); }
      }
      const hs = chipRow('hshape', 'Header shape', 'other', shc);
      out.push(hs);
    }
    if (h && h.text !== undefined) {
      // the text field (typed text kept as typed, up to 16 bytes) with its byte counter and the glyph warning
      const txt = row.header && typeof row.header.text === 'string' ? cleanHeaderText(row.header.text, true) : h.text;
      const r = dropdownRow('htext', 'Header text', 'header', []);
      r.kind = 'text';
      r.text = txt;
      r.max = HEADER_TEXT_MAX_BYTES;
      r.count = headerTextBytes(txt) + '/' + HEADER_TEXT_MAX_BYTES;
      r.warn = headerTextWarning(txt, h.font);
      out.push(r);
    }
    if (h) {
      const fopts: any[] = [];
      for (let k = 0; k < FONT_PICKER_ORDER.length; k++) {
        const i = FONT_PICKER_ORDER[k];
        fopts.push(chip(String(i), FONT_OPTIONS[i], h.font === i));
      }
      out.push(dropdownRow('hfont', 'Header font', 'header', fopts));
    }
    return out;
  }
  // The warning line under the custom text field: the characters the header font may not draw ('' = none).
  function headerTextWarning(text: string, font: number): string {
    const g = unsupportedGlyphs(text, font);
    return g.length === 0 ? '' : 'The watch font may not draw: ' + g.join(' ');
  }
  // The row after a choice in the Header dropdown ('none' / 'part:<k>' / 'text' / 'r:<property>'), the custom text, the Header shape chips or the Header
  // font dropdown.
  function applyHeader(r: any, key: string, value: string, cat?: any): void {
    const plugin = r.id === 'p';
    const cur = cleanHeader(r.header, plugin);
    if (key === 'hfont') {
      if (cur) { cur.font = cleanHeader({ parts: ['name'], font: value }, plugin).font; r.header = cur; }
      return;
    }
    if (key === 'htext') {
      if (cur && cur.text !== undefined) { r.header = { text: cleanHeaderText(value, true), font: cur.font }; }   // untrimmed while typing; a clean-up later trims
      return;
    }
    if (key === 'hshape') {
      if (cur && cur.reading !== undefined && isValueShape(value)) { cur.shape = value; r.header = cleanHeader(cur, plugin); }
      return;
    }
    const font = cur ? cur.font : 0;
    if (value === 'none') { delete r.header; }
    else if (value === 'text') { r.header = { text: cur && cur.text !== undefined ? cur.text : '', font: font }; }
    else if (value.indexOf('part:') === 0) {
      const h = cleanHeader({ parts: [value.substring(5)], font: font }, plugin);
      if (h) { r.header = h; } else { delete r.header; }
    } else if (plugin && value.indexOf('r:') === 0 && value.length > 2) {
      const prop = value.substring(2);
      const it = findItem(cat, r.sel.plugin, r.sel.category, r.sel.item);
      const props = it ? readingProps(it) : [];
      let shape = '';
      for (let i = 0; i < props.length; i++) { if (props[i].property === prop && isValueShape(props[i].shape)) { shape = props[i].shapes ? props[i].shapes[0] : props[i].shape; break; } }
      const h: any = { reading: prop, font: font };
      if (shape !== '') { h.shape = shape; }
      r.header = cleanHeader(h, plugin);
    }
  }

  // ---- the custom unit (per row, `unitText`; a native row's travels in WidgetUnits, a plugin row's is written into its PluginData unit)

  // May the row's unit be replaced by a text of the user's (a widget with a unit; not a bar, a line graph does show one)?
  function unitAllowed(row: any): boolean {
    if (!row || typeof row !== 'object' || row.id === 0 || row.id === ROTATING || groupTypeOf(row) !== '') { return false; }
    if (row.gfx && row.gfx.kind === 'bar' && gfxCapable(row)) { return false; }
    return identModesOf(row).indexOf('unit') !== -1;
  }
  // Does the row show the custom text beside its value (Beside value = Custom text)?
  function unitOffered(row: any): boolean {
    return unitAllowed(row) && resolveIdentOf(row, row.ident) === 'unit' && typeof row.unitText === 'string';
  }
  // The warning line under the custom unit field: the characters the unit font (3XS Gothic) may not draw ('' = none).
  function unitTextWarning(text: string): string {
    const g = unsupportedGlyphs(text, 0);
    return g.length === 0 ? '' : 'The watch font may not draw: ' + g.join(' ');
  }
  // The text field under Beside value = Custom text, in LOOK (the text as typed, up to 11 bytes, with a byte counter and the glyph
  // warning; a "/" is drawn as a small stacked fraction, as in the widgets' own units). Empty when no custom text is shown.
  function unitRows(row: any): any[] {
    if (!unitOffered(row)) { return []; }
    const txt = cleanUnitText(row.unitText, true);
    const t = dropdownRow('utext', 'Custom text', 'look', []);
    t.kind = 'text';
    t.text = txt;
    t.max = UNIT_TEXT_MAX_BYTES;
    t.count = headerTextBytes(txt) + '/' + UNIT_TEXT_MAX_BYTES;
    t.warn = unitTextWarning(txt);
    return [t];
  }
  // The row after typing in the Custom text field.
  function applyUnit(r: any, key: string, value: string): void {
    if (typeof r.unitText === 'string') {
      r.unitText = cleanUnitText(value, true);   // untrimmed while typing; the finished row is trimmed (dialog result)
    }
  }

  // ---- units and headers that show only on a shake (per row, `reveal`; sent as WidgetReveal, widget_list_payload.ts; src/c/reveal.c)

  // Is a unit shown beside this row's value (identifier Unit; a bar has none, a line graph does)? Only then "Unit only when awake" means anything.
  function revealUnitOffered(row: any): boolean {
    return !!row && row.id !== 0 && row.id !== ROTATING && (!row.gfx || row.gfx.kind === 'graph') && row.ident === 'unit';
  }
  // Has the row a header (a custom text that is still empty draws nothing)?
  function revealHeaderOffered(row: any): boolean {
    if (!row || row.id === 0 || row.id === ROTATING) { return false; }
    const h = cleanHeader(row.header, row.id === 'p');
    return !!h && !(h.text !== undefined && h.text === '');
  }
  // The stored `reveal` of a row, cleaned: {unit?: true, header?: true} for the parts that exist (a unit shown, a header set), or null.
  function cleanReveal(raw: any, row: any): any {
    if (!raw || typeof raw !== 'object') { return null; }
    const out: any = {};
    if (raw.unit === true && revealUnitOffered(row)) { out.unit = true; }
    if (raw.header === true && revealHeaderOffered(row)) { out.header = true; }
    return (out.unit || out.header) ? out : null;
  }
  // The "Only when awake" rows: key 'rvunit' (LOOK, under Beside value) and 'rvhead' (HEADER). Each is one checkbox chip; while the global
  // "Show units & headers when you wake the watch" setting is off (`on` false) the row stays editable and says so in its hint.
  const REVEAL_OFF_HINT = 'Needs "Show units & headers when you wake the watch" in the settings.';
  function revealRow(row: any, which: string, on: boolean): any {
    const unit = which === 'unit';
    if (!(unit ? revealUnitOffered(row) : revealHeaderOffered(row))) { return null; }
    const set = !!(row.reveal && row.reveal[unit ? 'unit' : 'header']);
    const r = chipRow(unit ? 'rvunit' : 'rvhead', unit ? 'Show unit' : 'Show header', unit ? 'look' : 'header', [chip('1', 'Only when awake', set)]);
    r.multi = true;
    r.hint = on ? '' : REVEAL_OFF_HINT;
    return r;
  }
  // The row after toggling its "Only when awake" choice (key 'rvunit' / 'rvhead').
  function applyReveal(r: any, key: string): void {
    const f = key === 'rvunit' ? 'unit' : 'header';
    const cur: any = r.reveal ? r.reveal : {};
    if (cur[f]) { delete cur[f]; } else { cur[f] = true; }
    if (cur.unit || cur.header) { r.reveal = cur; } else { delete r.reveal; }
  }

  // ---- bars and line graphs (per row, `gfx`; sent as WidgetGfx, widget_list_payload.ts; src/c/gfx_list.c)

  const GFX_MAX_BARS = 16;   // the watch's table (src/c/gfx_list.h GFX_MAX_RECORDS)
  // A bar's size is its own two numbers (src/c/widget_graphic_calc.c): LENGTH 4..the column's room, THICKNESS 2..60 and at most the length.
  // Absent = the default of the orientation: vertical 25 x 15 (the default icon-only battery), horizontal as long as 3 digits of the column's
  // default font (66 centre, 33 edge) and 5 thick. Rotating a bar sets the new orientation's defaults.
  const GFX_BAR_LEN_MIN = 4, GFX_BAR_THICK_MIN = 2, GFX_BAR_THICK_MAX = 60, GFX_BAR_ROOM_CENTRE = 186, GFX_BAR_ROOM_EDGE = 93;
  const GFX_BAR_V_LEN = 25, GFX_BAR_V_THICK = 15, GFX_BAR_H_LEN_CENTRE = 35, GFX_BAR_H_LEN_EDGE = 35, GFX_BAR_H_THICK = 11;
  const GFX_GRAPH_W_MIN = 16, GFX_GRAPH_W_MAX = 120, GFX_GRAPH_W_EDGE = 30, GFX_GRAPH_W_CENTRE = 72;   // px (src/c/widget_graphic_calc.c)
  const GFX_MILLI_MAX = 2147483.647;   // int32 milli-units
  // The bar's range when the row stores none, in the widget's displayed unit (as the alarm thresholds): battery % 0..100,
  // steps 0..10000, heart rate 40..180 bpm, sleep 0..8 h, distance 0..10 (km or mi as shown), any plugin 0..100.
  function gfxDefaultRange(id: any): [number, number] {
    if (id === 10) { return [0, 10000]; }
    if (id === 12) { return [40, 180]; }
    if (id === 9 || id === 20 || id === 24 || id === 25) { return [0, 8]; }
    if (id === 21) { return [0, 10]; }
    return [0, 100];
  }
  // The room of a column for a bar's length, and the default length / thickness of an orientation (gfx_bar_room / gfx_bar_default_*).
  function barRoom(centre: boolean): number { return centre ? GFX_BAR_ROOM_CENTRE : GFX_BAR_ROOM_EDGE; }
  function barDefaultLen(horiz: boolean, centre: boolean): number { return horiz ? (centre ? GFX_BAR_H_LEN_CENTRE : GFX_BAR_H_LEN_EDGE) : GFX_BAR_V_LEN; }
  function barDefaultThick(horiz: boolean): number { return horiz ? GFX_BAR_H_THICK : GFX_BAR_V_THICK; }
  // The length and thickness in px a bar row is drawn with (gfx_bar_length / gfx_bar_thickness): the stored numbers or the defaults, clamped.
  function barLen(g: any, centre: boolean): number {
    const horiz = !!(g && g.horiz);
    const n = (g && typeof g.len === 'number' && g.len > 0) ? g.len : barDefaultLen(horiz, centre);
    return Math.max(GFX_BAR_LEN_MIN, Math.min(barRoom(centre), n));
  }
  function barThick(g: any, centre: boolean): number {
    const horiz = !!(g && g.horiz);
    const n = (g && typeof g.t === 'number' && g.t > 0) ? g.t : barDefaultThick(horiz);
    return Math.max(GFX_BAR_THICK_MIN, Math.min(Math.min(GFX_BAR_THICK_MAX, barLen(g, centre)), n));
  }
  // The stored `gfx` of a row, cleaned (a graph also: sides?, the tick sides, see graphSides): {kind: 'bar' | 'graph', horiz?: true, battery?: true (bar only), len?: px (a bar's length 4..186; absent = the default of its
  // orientation), t?: px (a bar's thickness 2..60), w?: px (a graph's width 16..120; absent = the column's default), min?, max?: numbers in the widget's displayed unit}, or null.
  // `numeric` = the row is an alarmable numeric reading (not Bluetooth, not a boolean); a graph is for plugin rows only. (A bar of the versions that sized it by a font,
  // `tf`, is converted once at start: size_migrate.ts.)
  function cleanGfx(raw: any, numeric: boolean, plugin: boolean): any {
    if (!numeric || !raw || typeof raw !== 'object' || (raw.kind !== 'bar' && raw.kind !== 'graph')) { return null; }
    if (raw.kind === 'graph' && !plugin) { return null; }
    const bar = raw.kind === 'bar';
    const out: any = { kind: raw.kind };
    if (bar && raw.horiz === true) { out.horiz = true; }   // a graph is neither horizontal nor battery style and has no range here: its window and range are sel.graph
    if (bar && raw.battery === true) { out.battery = true; }
    if (bar) {
      if (typeof raw.len === 'number' && isFinite(raw.len) && raw.len > 0) { out.len = Math.max(GFX_BAR_LEN_MIN, Math.min(GFX_BAR_ROOM_CENTRE, Math.round(raw.len))); }
      if (typeof raw.t === 'number' && isFinite(raw.t) && raw.t > 0) { out.t = Math.max(GFX_BAR_THICK_MIN, Math.min(GFX_BAR_THICK_MAX, Math.round(raw.t))); }
    } else {
      if (typeof raw.w === 'number' && isFinite(raw.w) && raw.w > 0) { out.w = Math.max(GFX_GRAPH_W_MIN, Math.min(GFX_GRAPH_W_MAX, Math.round(raw.w))); }
      if (typeof raw.sides === 'string') { setSides(out, raw.sides); }
    }
    (bar ? ['min', 'max'] : []).forEach((k) => {
      const v = raw[k];
      if (typeof v === 'number' && isFinite(v) && Math.abs(v) <= GFX_MILLI_MAX) { out[k] = v; }
    });
    return out;
  }

  // ---- alarms (one per plain row, on an alarmable reading; sent as WidgetAlarms, widget_list_payload.ts)

  // Native widgets with an alarm. KEEP IN SYNC with Widgets_isAlarmable / Widgets_alarmValue in src/c/widgets.c.
  const ALARM_NATIVE_IDS: number[] = [2, 10, 21, 12, 9, 20, 24, 25, 38];
  const ALARM_OPS: string[] = ['lt', 'le', 'eq', 'ge', 'gt'];
  const ALARM_OP_GLYPH: any = { lt: '<', le: '≤', eq: '=', ge: '≥', gt: '>' };
  // The unit the threshold is in (the widget's displayed unit); the watch measures distance in km or mi by
  // its own setting, which the page cannot know.
  const ALARM_UNIT: any = { 2: '%', 10: 'steps', 21: 'km / mi (as shown)', 12: 'bpm',
    9: 'h', 20: 'h', 24: 'h', 25: 'h' };
  const ALARM_CLEAR_MAX = 240;   // minutes (watch: ALARM_CLEAR_MAX_MIN, alarm_clear.h)
  const ALARM_CLEAR_CHOICES: number[] = [1, 2, 5, 10, 15, 30, 60, 120, 240];
  const ALARM_MILLI_MAX = 2147483.647;   // int32 milli-units

  // 'n' numeric reading, 'b' boolean (On / Off), '' not alarmable (an icon, a timestamp, dates, time, Empty,
  // a rotating group). A plugin row counts by its (first) reading's shape.
  function alarmKind(e: any): string {
    if (!e) { return ''; }
    if (e.id === 'p') {
      const shape = e.sel ? normShape(e.sel.shape) : '';
      return shape === 'b' ? 'b' : ((shape === 'n' || shape === 's' || shape === 'g') ? 'n' : '');   // a graph's alarm reads the current point, or a statistic of its window (sel.graph.alarmFn)
    }
    if (e.id === 38) { return 'b'; }
    return ALARM_NATIVE_IDS.indexOf(e.id) !== -1 ? 'n' : '';
  }
  // The unit label next to the number field ('' = none: plugin catalogues carry no units).
  function alarmUnit(e: any): string {
    return (e && e.id !== 'p' && ALARM_UNIT[e.id]) ? ALARM_UNIT[e.id] : '';
  }
  // The number typed into the field (a decimal point or comma, optional minus), or null.
  function parseAlarmValue(text: any): number | null {
    const t = String(text === undefined || text === null ? '' : text).replace(/^\s+|\s+$/g, '').replace(',', '.');
    if (!/^-?([0-9]+(\.[0-9]*)?|\.[0-9]+)$/.test(t)) { return null; }
    const v = parseFloat(t);
    return (isNaN(v) || Math.abs(v) > ALARM_MILLI_MAX) ? null : v;
  }
  // The signal fields of one signal set: border / vibe / highlight true, and clear (minutes 1..240) only when the
  // set has a signal (a clear time of a set without signals does nothing). Returns {} when it has none.
  function cleanSignalSet(raw: any): any {
    const out: any = {};
    if (!raw || typeof raw !== 'object') { return out; }
    if (raw.show === true) { out.show = true; }
    if (raw.border === true) { out.border = true; }
    if (raw.vibe === true) { out.vibe = true; }
    if (raw.highlight === true) { out.highlight = true; }
    if ((out.show || out.border || out.vibe || out.highlight) && typeof raw.clear === 'number' && !isNaN(raw.clear) && raw.clear >= 1) {
      out.clear = Math.min(ALARM_CLEAR_MAX, Math.round(raw.clear));
    }
    return out;
  }
  function hasSignals(set: any): boolean { return !!(set && (set.show || set.border || set.vibe || set.highlight)); }
  // A clean alarm {op, value, show?, border?, vibe?, highlight?, clear?, place?, sig2?}, or null: no valid op / number (a
  // boolean: 0 or 1) or no signal at all. Signal 1 is the top-level border / vibe / highlight / clear (the shape of
  // every alarm saved before there were two signal sets, so those need no conversion); Signal 2 is
  // sig2: {show?, border?, vibe?, highlight?, clear?}, absent while it has no signal.
  // `show` (the Show signal: no effect of its own, but it counts as a signal, so the Placement stays on while its set is
  // not cleared) is the only signal a placement-only alarm migrates to. `kind` as alarmKind; '' (not
  // alarmable) gives null.
  function cleanAlarm(raw: any, kind: string): any {
    if (kind === '' || !raw || typeof raw !== 'object' || ALARM_OPS.indexOf(raw.op) === -1) { return null; }
    const v = raw.value;
    if (typeof v !== 'number' || isNaN(v) || Math.abs(v) > ALARM_MILLI_MAX) { return null; }
    if (kind === 'b' && v !== 0 && v !== 1) { return null; }
    const out: any = { op: raw.op, value: v };
    Object.assign(out, cleanSignalSet(raw));
    // place: 'blank' | 'hidden' (absent = Always; the retired 'replace' reads as 'hidden', as on the watch). Migration: the earlier show: 'alarm' and the retired
    // replace: 'empty' | 'widget' read as place 'blank' (the old fields are dropped); idempotent.
    if (raw.place === 'blank' || raw.place === 'hidden') { out.place = raw.place; }
    else if (raw.place === 'replace') { out.place = 'hidden'; }
    else if (raw.show === 'alarm' || raw.replace === 'widget' || raw.replace === 'empty') { out.place = 'blank'; }
    const s2 = cleanSignalSet(raw.sig2);
    if (hasSignals(s2)) { out.sig2 = s2; }
    // Migration: an alarm with a placement but no signal in either set (it used to follow the condition and never
    // clear) is Signal 1 = Show, Clear after Never. Idempotent.
    if (!hasSignals(out) && !out.sig2 && out.place) { out.show = true; }
    return (hasSignals(out) || out.sig2) ? out : null;
  }
  // "10m", "2h" (whole hours from 60 minutes) of a clear time.
  function clearLabel(min: number): string {
    return min >= 60 && min % 60 === 0 ? (min / 60) + 'h' : min + 'm';
  }
  // The compact marker of a row summary: "⚠≤10", a graph comparing a statistic "⚠Highest>2", a boolean "⚠=Off", with a clear time "⚠≤10 ⏱10m"; with a Signal 2
  // the clear times of both sets, "⚠≤10 ⏱10m/—" (— = Never); '' without a (complete) alarm.
  function alarmSummary(e: any): string {
    const a = e ? cleanAlarm(e.alarm, alarmKind(e)) : null;
    if (!a) { return ''; }
    const fn = isGraphRow(e) ? cleanGraph(e.sel.graph).alarmFn : undefined;
    return '⚠' + (fn ? STAT_FN_LABEL[fn] : '') + ALARM_OP_GLYPH[a.op] + (alarmKind(e) === 'b' ? (a.value === 1 ? 'On' : 'Off') : String(a.value)) +
      (a.sig2 ? ' ⏱' + (a.clear ? clearLabel(a.clear) : '—') + '/' + (a.sig2.clear ? clearLabel(a.sig2.clear) : '—')
        : (a.clear ? ' ⏱' + clearLabel(a.clear) : ''));
  }
  // Why the dialog's alarm is not complete yet ('' = fine or none): Done stays disabled.
  function alarmInvalid(row: any): string {
    if (!row || !row.alarm) { return ''; }
    if (typeof row.alarm.value !== 'number' || isNaN(row.alarm.value)) { return 'Alarm: enter a number.'; }
    if (!hasSignals(row.alarm) && !hasSignals(row.alarm.sig2)) { return 'Alarm: choose at least one alert (Show, Border, Vibrate or Highlight).'; }
    if (!cleanAlarm(row.alarm, alarmKind(row))) { return 'Alarm: choose at least one alert (Show, Border, Vibrate or Highlight).'; }
    return '';
  }
  const PLACE_HINTS: any = {
    blank: 'Keeps its place; blank until the alarm is on.',
    hidden: 'Takes no space until the alarm is on; the column re-flows.'
  };
  // One signal set of the Alarm block: its chips (Border, Vibrate, Highlight) and, once it has a signal, its Clear
  // after dropdown (Never, or the minutes after which the set, continuously active, clears; a stored value outside
  // the presets is listed too, so the dropdown always shows the current choice).
  function alarmSignalRows(out: any[], set: any, sigKey: string, clearKey: string, label: string): void {
    const sr = chipRow(sigKey, label, 'alarm', [chip('show', 'Show', !!set.show), chip('border', 'Border', !!set.border), chip('vibe', 'Vibrate', !!set.vibe),
      chip('highlight', 'Highlight', !!set.highlight)]);
    sr.multi = true;   // the alerts toggle several on
    out.push(sr);
    if (!hasSignals(set)) { return; }
    const cur = (typeof set.clear === 'number' && set.clear >= 1) ? set.clear : 0;
    const choices = ALARM_CLEAR_CHOICES.slice();
    if (cur && choices.indexOf(cur) === -1) { choices.push(cur); choices.sort(function (x, y) { return x - y; }); }
    const co: any[] = [chip('0', 'Never', !cur)];
    for (let i = 0; i < choices.length; i++) { co.push(chip(String(choices[i]), clearLabel(choices[i]).replace(/m$/, ' min').replace(/h$/, ' h'), cur === choices[i])); }
    out.push(dropdownRow(clearKey, 'Clear after', 'alarm', co));
  }
  // The Alarm block of the dialog (only for an alarmable reading on a plain row). `text` = the number field; `second` = the
  // Second alert is shown (it always is when one is stored, else the "+ Second alert" link is).
  function alarmRows(row: any, text: string, placement?: boolean, second?: boolean): any[] {
    const out: any[] = [];
    const kind = alarmKind(row);
    if (kind === '') { return out; }
    const a = row.alarm;
    const oc: any[] = [chip('', 'None', !a)];
    for (let i = 0; i < ALARM_OPS.length; i++) { oc.push(chip(ALARM_OPS[i], ALARM_OP_GLYPH[ALARM_OPS[i]], !!a && a.op === ALARM_OPS[i])); }
    out.push(chipRow('aop', 'When', 'alarm', oc));
    if (!a) { return out; }
    if (isGraphRow(row)) {
      const cur = cleanGraph(row.sel.graph, true).alarmFn || '';
      const fc: any[] = [chip('', 'Now', cur === '')];
      for (let i = 0; i < GRAPH_ALARM_FNS.length; i++) { fc.push(chip(GRAPH_ALARM_FNS[i], STAT_FN_LABEL[GRAPH_ALARM_FNS[i]], cur === GRAPH_ALARM_FNS[i])); }
      out.push(chipRow('afn', 'Compare', 'alarm', fc));
    }
    if (kind === 'b') {
      out.push(chipRow('abool', 'State', 'alarm', [chip('0', 'Off', a.value === 0), chip('1', 'On', a.value === 1)]));
    } else {
      out.push({ key: 'aval', label: 'Value', group: 'alarm', kind: 'chips', input: true, unit: alarmUnit(row), text: text, chips: [] });
    }
    alarmSignalRows(out, a, 'asig', 'aclear', 'Alert');
    if (a.sig2 || second) { alarmSignalRows(out, a.sig2 || {}, 'asig2', 'aclear2', 'Second alert'); }
    else { out.push({ key: 'asig2add', label: '', group: 'alarm', kind: 'link', text: '+ Second alert', chips: [] }); }
    if (placement !== false) {
      const placeChoices = [['', 'Always'], ['blank', 'Blank until alarm'], ['hidden', 'Hidden until alarm']];
      const pl: any[] = [];
      for (let i = 0; i < placeChoices.length; i++) { pl.push(chip(placeChoices[i][0], placeChoices[i][1], (a.place || '') === placeChoices[i][0])); }
      const rep = chipRow('arep', 'Placement', 'alarm', pl);
      rep.hint = PLACE_HINTS[a.place] || '';
      out.push(rep);
    }
    return out;
  }
  // The row after a change of its alarm: key 'aop' (condition; '' = none), 'afn' (a graph's compared value; '' = now), 'abool' ('0' / '1'), 'asig' / 'asig2'
  // (toggles show / border / vibe / highlight of Signal 1 / Signal 2), 'aclear' / 'aclear2' (that set's minutes as text; '0' =
  // Never), 'arep' (the placement: 'blank' | 'hidden'; '' = always shown). A set that loses its last signal
  // loses its clear time; an emptied Signal 2 disappears.
  function applyAlarm(r: any, key: string, value: string): void {
    const kind = alarmKind(r);
    if (kind === '') { delete r.alarm; return; }
    if (key === 'aop') {
      if (value === '') { delete r.alarm; return; }
      if (!r.alarm) { r.alarm = { op: value, value: kind === 'b' ? 0 : null, show: true }; } else { r.alarm.op = value; }
      return;
    }
    if (!r.alarm) { return; }
    if (key === 'afn') {
      if (!isGraphRow(r)) { return; }
      const g = cleanGraph(r.sel.graph, true);
      if (value === '') { delete g.alarmFn; } else { g.alarmFn = value; }
      r.sel.graph = g;
    }
    else if (key === 'abool') { r.alarm.value = parseInt(value, 10) === 1 ? 1 : 0; }
    else if (key === 'asig') {
      if (r.alarm[value]) { delete r.alarm[value]; } else { r.alarm[value] = true; }
      if (!hasSignals(r.alarm)) { delete r.alarm.clear; }
    }
    else if (key === 'asig2') {
      const s2 = r.alarm.sig2 || {};
      if (s2[value]) { delete s2[value]; } else { s2[value] = true; }
      if (!hasSignals(s2)) { delete r.alarm.sig2; } else { r.alarm.sig2 = s2; }
    }
    else if (key === 'aclear2') {
      const m = parseInt(value, 10);
      if (r.alarm.sig2) { if (m >= 1) { r.alarm.sig2.clear = Math.min(ALARM_CLEAR_MAX, m); } else { delete r.alarm.sig2.clear; } }
    }
    else if (key === 'arep') {
      if (r.alarm.show !== true) { delete r.alarm.show; }   // the legacy show: 'alarm' string (true is the Show signal)
      delete r.alarm.replace;
      if (value === 'blank' || value === 'hidden') { r.alarm.place = value; } else { delete r.alarm.place; }
    }
    else if (key === 'aclear') {
      const m = parseInt(value, 10);
      if (m >= 1) { r.alarm.clear = Math.min(ALARM_CLEAR_MAX, m); } else { delete r.alarm.clear; }
    }
  }
  // The row with the number field's text applied (the value is null while it is not a number).
  function applyAlarmText(row: any, text: string): any {
    const r = copyRow(row);
    if (r.alarm) { r.alarm.value = parseAlarmValue(text); }
    return r;
  }
  // The group types as people read them (the stored values stay rotate / vstack / hstack / first) and a line saying what each does.
  const GROUP_TYPE_LABEL: any = { rotate: 'Take turns', vstack: 'Stacked', hstack: 'Side by side', first: 'Swap on alarm' };
  const GROUP_TYPE_HINT: any = {
    rotate: 'The members alternate, one at a time, every interval.',
    vstack: 'The members on separate lines, each with its own header.',
    hstack: 'The values in one line with a separator between them.',
    first: 'The first member normally; another member while its alarm is on.'
  };
  // The Type row of the Group entry (no other detail rows: the members are edited from the list).
  function groupRows(row: any): any[] {
    const cur = GROUP_TYPES.indexOf(row.group) !== -1 ? row.group : 'rotate';
    const chips: any[] = [];
    for (let i = 0; i < GROUP_TYPES.length; i++) { chips.push(chip(GROUP_TYPES[i], GROUP_TYPE_LABEL[GROUP_TYPES[i]], cur === GROUP_TYPES[i])); }
    const r = chipRow('gtype', 'Type', 'what', chips);
    r.hint = GROUP_TYPE_HINT[cur];
    return [r];
  }
  // "Group with…": the four types as chips; tapping one turns this widget into member 1 of a group of that type (Swap on alarm needs
  // a widget that can carry an alarm: its second member is shown only by its own alarm, so the chip is left out for other widgets).
  function groupWithRow(row: any): any {
    const chips: any[] = [];
    for (let i = 0; i < GROUP_TYPES.length; i++) {
      if (GROUP_TYPES[i] === 'first' && alarmKind(row) === '') { continue; }   // hidden, not disabled
      chips.push(chip(GROUP_TYPES[i], GROUP_TYPE_LABEL[GROUP_TYPES[i]], false));
    }
    const r = chipRow('gwith', 'Group with…', 'group', chips);
    r.hint = 'Makes this widget the first member of a group and adds a second one: another reading, or a copy.';
    return r;
  }
  // The distinct readings of one item a plugin row can show, as the Reading dropdown's values ("property|shape"), value shapes only.
  function swapReadings(it: any): string[] {
    const out: string[] = [];
    const props = readingProps(it);
    for (let i = 0; i < props.length; i++) {
      if (props[i].stack || props[i].count || !isValueShape(props[i].shape)) { continue; }
      out.push(props[i].property + '|' + props[i].shape);
    }
    return out;
  }
  // A plugin row showing the next reading of its item that none of `siblings` (the other members of its group) shows, going on from
  // its own reading and wrapping round; the row itself (a copy) when every reading is taken or the item has only one.
  function nextUnusedReading(row: any, siblings: any[], cat: any): any {
    const r = copyRow(row);
    if (r.id !== 'p' || !r.sel) { return r; }
    const it = findItem(cat, r.sel.plugin, r.sel.category, r.sel.item);
    if (!it) { return r; }
    const all = swapReadings(it);
    let at = -1;
    for (let i = 0; i < all.length; i++) { if (all[i].substring(0, all[i].lastIndexOf('|')) === r.sel.property) { at = i; break; } }
    if (at === -1) { return r; }
    const taken: any = {};
    taken[r.sel.property] = true;
    for (let i = 0; i < siblings.length; i++) {
      const o = siblings[i];
      if (!o || o.id !== 'p' || !o.sel || o.sel.plugin !== r.sel.plugin || o.sel.category !== r.sel.category || o.sel.item !== r.sel.item) { continue; }
      if (o.sel.instanceId && r.sel.instanceId && o.sel.instanceId !== r.sel.instanceId) { continue; }
      taken[o.sel.property] = true;
    }
    for (let k = 1; k < all.length; k++) {
      const cand = all[(at + k) % all.length];
      if (!taken[cand.substring(0, cand.lastIndexOf('|'))]) { return applyDetail(r, 'reading', cand, cat); }
    }
    return r;
  }
  // A new member for a group of `type`, copied from `src` (the member before it): no alarm and no header of its own; for Side by side the
  // next reading of a plugin source that the group does not show yet.
  function memberCopy(src: any, type: string, siblings: any[], cat: any): any {
    const c = copyRow(src);
    delete c.alarm; delete c.header; delete c.reveal;
    if (type === 'vstack' && c.id === 'p' && c.sel) {   // Stacked readings of a multi-instance source: the 1st, 2nd, 3rd ... next, by position
      const it = findItem(cat, c.sel.plugin, c.sel.category, c.sel.item);
      if (it && it.m && it.n && it.n.length && c.sel.property !== COUNT_PROPERTY && stackBase(c.sel.property) === '') {
        let top = instancePos(it, c.sel);
        for (let i = 0; i < siblings.length; i++) {
          const o = siblings[i];
          if (!o || o.id !== 'p' || !o.sel || o.sel.plugin !== c.sel.plugin || o.sel.category !== c.sel.category || o.sel.item !== c.sel.item) { continue; }
          const op = instancePos(it, o.sel);
          delete o.sel.instanceId; o.sel.instanceIdx = op;   // the members it follows read by position too
          if (op > top) { top = op; }
        }
        delete c.sel.instanceId; c.sel.instanceIdx = Math.min(top + 1, 999);
        return c;
      }
    }
    return (type === 'hstack' && c.id === 'p') ? nextUnusedReading(c, siblings, cat) : c;
  }
  // What a dialog for a group member may show: `placement` = the Placement dropdown (a plain row, or member 0 of a vstack / hstack: the
  // placement of a group comes from that member; rotate / first members have none), `header` = the Header rows (every member but an
  // hstack's members 1.. : only member 0's header is drawn).
  interface DetailOpts { placement: boolean; header: boolean; second?: boolean; groupWith?: boolean; bar?: boolean; centre?: boolean; reveal?: boolean; order?: string[]; }
  function detailRows(row: any, cat: any, defaultFont: number, alarmText?: string, entries?: any[], values?: any, opts?: DetailOpts): any[] {
    if (row.id === ROTATING) { return groupRows(row); }
    const barOk = !!(opts && opts.bar);   // Bar is offered: a plain row or a member of any group but Side by side
    let out = pluginDetailRows(row, cat, values, barOk, opts && opts.order);
    const nr = nativeReadingRow(row, entries);
    if (nr) { out.push(nr); }
    if (row.id !== 'p') {   // a native widget with an icon: Value / Icon only
      const sa = showAsRow(row, [], barOk);
      if (sa) { out.push(sa); }
    }
    if (barOk && gfxCapable(row)) { out = out.concat(gfxRows(row, !!(opts && opts.centre))); }
    else if (barOk && isGraphRow(row)) {
      out.forEach(function(rr: any) { if (rr.key === 'window' || rr.key === 'start' || rr.key === 'wspan') { rr.group = 'time'; } });
      out = out.concat(graphRows(row, !!(opts && opts.centre), graphUnit(row, cat, defaultFont, values)));
    }
    const id = identRow(row);
    if (id) { out.push(id); }
    out = out.concat(unitRows(row));
    const rvOn = !!(opts && opts.reveal);
    if (typeof alarmText === 'string') {   // plain rows and group members (the units of the others are not offered either)
      const ru = revealRow(row, 'unit', rvOn);
      if (ru) { out.push(ru); }
    }
    const f = fontRow(row, defaultFont);
    if (f) { out.push(f); }
    if (iconHeightRow(row)) { out.push(sliderRow('ih', 'Height', 'look', iconHeightMin(row), ICON_H_MAX, iconHeightOf(row))); }
    if (typeof alarmText === 'string') {   // plain rows and group members
      if (!opts || opts.header) {
        out = out.concat(headerRows(row, cat, values));
        const rh = revealRow(row, 'header', rvOn);
        if (rh) { out.push(rh); }
      }
      out = out.concat(alarmRows(row, alarmText, !opts || opts.placement, !!(opts && opts.second)));
    }
    if (opts && opts.groupWith) { out.push(groupWithRow(row)); }
    if (deadSeriesRow(row, cat)) { out = deadSeriesRows(out); }
    return sortByGroup(out);
  }
  // The rows of a row whose series has no time axis: the note under Reading, and none of the rows that have no effect on it (the
  // stored settings stay); of Show as only Icon only and back.
  const DEAD_ROWS: string[] = ['fn', 'window', 'start', 'wspan', 'gtsides', 'gtickt', 'gpmax', 'gpmin', 'gvsides', 'gtickv', 'gpwidth', 'grange', 'gorient', 'gstyle', 'glen', 'gthick', 'dp', 'trim', 'afn'];
  function deadSeriesRows(rows: any[]): any[] {
    const out: any[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (DEAD_ROWS.indexOf(r.key) !== -1) { continue; }
      if (r.key === 'shape') {
        r.chips = r.chips.filter(function(c: any) { return c.value === 'v' || c.value === 'iconly'; });
        if (r.chips.length < 2) { continue; }
      }
      out.push(r);
    }
    out.push({ key: 'notime', label: '', group: 'what', kind: 'note', text: NO_TIME_NOTE, chips: [] });
    return out;
  }
  const GRAPH_END_KEYS: string[] = ['gminLo', 'gminHi', 'gmaxLo', 'gmaxHi'];
  // A custom value step is in the old reading's unit (the time step stays).
  function dropTickV(graph: any): void { if (graph) { delete graph.tickV; } }
  // Another reading: its range is in another unit (back to the default), and it may not be drawable as a bar at all.
  function retuneGfx(r: any): void {
    if (!r.gfx) { return; }
    delete r.gfx.min; delete r.gfx.max;
    if (r.sel) { dropTickV(r.sel.graph); }
    if (!(r.gfx.kind === 'graph' ? isGraphRow(r) : gfxCapable(r))) { delete r.gfx; }
  }
  // The bar settings after a change (min / max: blank = the unit default, not a number = unchanged; glen / gthick: a number, rounded and clamped to the
  // column's room / to the length, not a number = unchanged; gorient: the new orientation starts at its own default size). `centre` = the centre column
  // (the longest bar 186 px; an edge one 93).
  function applyGfx(r: any, key: string, value: string, centre: boolean): void {
    const g = r.gfx;
    if (!g || g.kind !== 'bar') { return; }
    if (key === 'gorient') {
      if ((value === 'h') !== !!g.horiz) { delete g.len; delete g.t; }   // rotating: the dimensions become the new orientation's defaults
      if (value === 'h') { g.horiz = true; } else { delete g.horiz; }
    }
    else if (key === 'gstyle') { if (value === 'battery') { g.battery = true; } else { delete g.battery; } }
    else if (key === 'glen' || key === 'gthick') {
      const n = parseNumber(value);
      if (isNaN(n)) { return; }
      if (key === 'glen') {
        g.len = Math.max(GFX_BAR_LEN_MIN, Math.min(barRoom(centre), Math.round(n)));
        if (typeof g.t === 'number' && g.t > g.len) { g.t = Math.max(GFX_BAR_THICK_MIN, g.len); }
      } else {
        g.t = Math.max(GFX_BAR_THICK_MIN, Math.min(Math.min(GFX_BAR_THICK_MAX, barLen(g, centre)), Math.round(n)));
      }
    } else {
      const f = key === 'gmin' ? 'min' : 'max';
      if (String(value).replace(/^\s+|\s+$/g, '') === '') { delete g[f]; }
      else { const n = parseAlarmValue(value); if (n !== null) { g[f] = n; } }
    }
  }
  // The row after tapping a chip of a detail row.
  // A row that changes between a FONT row (number, text) and a SIZE row (icon alone, bar, graph, icon / image reading) takes the default
  // of the new kind (31: 2XL Leco 36 for a size row, the column's font for a font row): the font of the old kind is not a size of the new.
  // Staying in one kind (Bar <-> Icon only, number <-> text) keeps it. Every change of a row goes through here (the dialog, Group with…).
  function applyDetail(row: any, key: string, value: string, cat: any, centre?: boolean): any {
    const r = applyDetailRaw(row, key, value, cat, centre !== false);
    if (key !== 'font' && sizeOnlyRow(row) !== sizeOnlyRow(r)) { r.font = FONT_DEFAULT; }
    return r;
  }
  function applyDetailRaw(row: any, key: string, value: string, cat: any, centre: boolean): any {
    const r = copyRow(row);
    if (key === 'font') { r.font = normFont(value); return r; }
    if (key === 'ih') {   // the Height of an icon alone: a number, rounded and clamped to the row's range; the default 25 is stored as none
      const n = parseNumber(value);
      if (!isNaN(n)) { r.ih = Math.max(iconHeightMin(r), Math.min(ICON_H_MAX, Math.round(n))); if (r.ih === ICON_H_DEFAULT) { delete r.ih; } }
      return r;
    }
    if (key === 'gtype') { if (GROUP_TYPES.indexOf(value) !== -1) { r.group = value; } return r; }
    if (key === 'ident') {   // Custom text = the unit position with the user's text (ident 'unit' + unitText); Unit = the widget's own (no text)
      if (value === IDENT_CUSTOM) { r.ident = 'unit'; if (typeof r.unitText !== 'string') { r.unitText = ''; } return r; }
      r.ident = value;
      if (value === 'unit') { delete r.unitText; }
      return r;
    }
    if (key === 'utext') { applyUnit(r, key, value); return r; }
    if (key === 'shape' && value === 'graph') {   // Show as Graph: the series reading becomes a line graph (the icon, if any, stays beside it)
      if (graphCapable(r)) {
        r.sel.shape = 'g';
        r.sel.graph = cleanGraph(r.sel.graph, true);
        delete r.sel.stat;
        delete r.sel.iconProperty;   // a graph has no icon property (cleanSel)
        r.gfx = { kind: 'graph' };
        const gid = resolveIdentOf(r, r.ident);
        if (gid === 'iconly' || gid === 'unit') { r.ident = (gid === 'iconly' && identModesOf(r).indexOf('icon') !== -1) ? 'icon' : 'none'; }   // a new graph starts without a unit (Beside value = Unit shows it)
      }
      return r;
    }
    if (key === 'shape' && r.id === 'p' && r.sel && normShape(r.sel.shape) === 'g') {   // any other form of a graph: back to the statistic
      const sit = findItem(cat, r.sel.plugin, r.sel.category, r.sel.item);
      r.sel.shape = 's';
      r.sel.stat = defaultStat(sit, r.sel.property);
      delete r.sel.graph;
      delete r.gfx;
    }
    if (key === 'shape' && value === 'bar') {   // Show as Bar: the reading becomes a bar (the icon, if any, stays beside it)
      if (gfxCapable(r)) {
        if (!r.gfx) { r.gfx = { kind: 'bar', horiz: true }; }   // a new bar starts horizontal: a thin one under the number
        const id = resolveIdentOf(r, r.ident);
        if (id === 'iconly' || id === 'unit') { r.ident = id === 'unit' ? 'none' : identModesOf(r)[0]; }
      }
      return r;
    }
    if (key === 'shape') { delete r.gfx; }   // any other form: back to a number (or the icon alone)
    if (key === 'gpwidth' && isGraphRow(r)) {   // the graph's Width (gfx.w)
      const n = value === 'auto' ? 0 : parseNumber(value);
      if (!isNaN(n) && r.gfx) { if (n >= 1) { r.gfx.w = Math.max(GFX_GRAPH_W_MIN, Math.min(GFX_GRAPH_W_MAX, Math.round(n))); } else { delete r.gfx.w; } }
      return r;
    }
    if (GRAPH_END_KEYS.indexOf(key) !== -1 && isGraphRow(r)) {   // one bound of the value axis (sel.graph), 'gminLo' .. 'gmaxHi'
      const f = key.substring(1), end = f.substring(0, 3);
      const gr = cleanGraph(r.sel.graph, true);
      if (gr[end] !== undefined) { gr[end + 'Lo'] = gr[end]; gr[end + 'Hi'] = gr[end]; delete gr[end]; }   // a fixed end is both bounds
      if (String(value).replace(/^\s+|\s+$/g, '') === '') { delete gr[f]; }
      else { const n = parseAlarmValue(value); if (n !== null) { gr[f] = n; } }
      r.sel.graph = gr;
      return r;
    }
    if ((key === 'gtsides' || key === 'gvsides') && isGraphRow(r)) {   // toggle one side; not part of the selection (no refetch)
      if (!r.gfx) { r.gfx = { kind: 'graph' }; }
      const on = graphSides(r.gfx);
      if (value.length === 1 && GRAPH_SIDE_ORDER.indexOf(value) !== -1) { setSides(r.gfx, on.indexOf(value) === -1 ? on + value : on.split(value).join('')); }
      return r;
    }
    if ((key === 'gtickt' || key === 'gtickv') && isGraphRow(r)) {   // a tick step: 'auto' / blank = the default; not a step: unchanged
      const gr = cleanGraph(r.sel.graph, true), f = key === 'gtickt' ? 'tickT' : 'tickV';
      const txt = String(value).replace(/^\s+|\s+$/g, '');
      if (txt === '' || txt === 'auto') { delete gr[f]; }
      else {
        const n = key === 'gtickt' ? parseTickTime(txt, tickUnit(gr.hours)) : parseNumber(txt);
        if (n > 0 && n <= 1e9) { gr[f] = n; }
      }
      r.sel.graph = gr;
      return r;
    }
    if (key === 'gmin' || key === 'gmax' || key === 'gorient' || key === 'gstyle' || key === 'glen' || key === 'gthick') { applyGfx(r, key, value, centre); return r; }
    if (key === 'shape' && (value === 'iconly' || value === 'v')) {   // Show as: Icon only / back to the value
      if (value === 'iconly') { if (iconOnlyOffered(r)) { r.ident = 'iconly'; } }
      else if (resolveIdentOf(r, r.ident) === 'iconly') { r.ident = identModesOf(r)[0]; }
      return r;
    }
    if (key === 'nreading') {   // another member of a native group: font and header stay, the rest follows the new id
      const id = parseInt(value, 10);
      if (r.id === 'p' || isNaN(id)) { return r; }
      r.id = id;
      r.ident = resolveIdentOf(r, r.ident);
      retuneGfx(r);
      if (r.alarm && (alarmKind(r) === '' || alarmKind(r) !== alarmKind(row))) { delete r.alarm; }   // not alarmable any more / another kind
      return r;
    }
    if (key === 'rvunit' || key === 'rvhead') { applyReveal(r, key); return r; }
    if (key === 'header' || key === 'hshape' || key === 'hfont' || key === 'htext') { applyHeader(r, key, value, cat); return r; }
    if (key === 'aop' || key === 'afn' || key === 'abool' || key === 'asig' || key === 'arep' || key === 'aclear' || key === 'asig2' || key === 'aclear2') { applyAlarm(r, key, value); return r; }
    const sel = r.sel;
    if (!sel) { return r; }
    if (key === 'wmode') {   // Instance by Name (pinned to the chosen instance) / Position (the Nth the plugin lists now)
      const mit = findItem(cat, sel.plugin, sel.category, sel.item);
      if (!mit || !mit.n || !mit.n.length) { return r; }
      const at = instancePos(mit, sel);
      if (value === 'pos') { delete sel.instanceId; sel.instanceIdx = at; }
      else if (mit.n[at] || mit.n[0]) { const li = mit.n[at] || mit.n[0]; sel.instanceId = li.i; sel.instanceIdx = mit.n[at] ? at : 0; }
    } else if (key === 'which' && value.charAt(0) === '#') {   // by position: the Nth instance
      const n = parseInt(value.substring(1), 10);
      if (n >= 0 && n <= 999) { delete sel.instanceId; sel.instanceIdx = n; }
    } else if (key === 'which') {
      sel.instanceId = value;
      const wit = findItem(cat, sel.plugin, sel.category, sel.item);
      const wi = wit ? instanceIndex(wit, value) : -1;
      if (wi >= 0) { sel.instanceIdx = wi; } else { delete sel.instanceIdx; }
    } else if (key === 'reading' || key === 'shape') {
      if (key === 'shape') {   // another value shape of the same property
        if (!isValueShape(value) || !isValueShape(normShape(sel.shape))) { return r; }
        sel.shape = value;
        if (resolveIdentOf(r, r.ident) === 'iconly') { r.ident = identModesOf(r)[0]; }   // a form chosen: the value is shown again
      } else {
        const k = value.lastIndexOf('|');
        sel.property = value.substring(0, k);
        sel.shape = value.substring(k + 1);
      }
      if (sel.shape === 's') {
        // another series may count in another unit: keep the function, restart the window when the unit differs
        const it = findItem(cat, sel.plugin, sel.category, sel.item);
        const prev = sel.stat;
        const dflt = defaultStat(it, sel.property, prev ? prev.fn : undefined);
        sel.stat = (prev && (prev.unit === 'd') === (dflt.unit === 'd')) ? prev : dflt;
        if (sel.stat.hours > windowMax(it, sel.property) * (dflt.unit === 'd' ? 24 : 1)) { sel.stat = dflt; }
      } else { delete sel.stat; }
      if (sel.shape !== 'g') { delete sel.graph; }
      if (sel.shape !== 't') { delete sel.dfmt; delete sel.week; delete sel.far; }
      if (isBitmapShape(sel.shape) || sel.iconProperty === sel.property) { delete sel.iconProperty; }
      if (!isValueShape(sel.shape) || sel.property2 === sel.property) { delete sel.property2; delete sel.shape2; }
      if (isBitmapShape(sel.shape) || sel.shape === 't' || sel.shape === 'b' || sel.shape === 'x' || sel.shape === 'l') { delete sel.fmt; }
      if (stackBase(sel.property) !== '') {   // a stack covers every instance
        sel.shape = 'i';
        sel.stack = cleanStack(sel.stack);
        delete sel.instanceId; delete sel.instanceIdx; delete sel.property2; delete sel.shape2; delete sel.iconProperty; delete sel.fmt;
      } else { delete sel.stack; }
      if (sel.property === COUNT_PROPERTY) {   // no instance, no second reading / icon / number format
        delete sel.instanceId; delete sel.instanceIdx; delete sel.property2; delete sel.shape2; delete sel.iconProperty; delete sel.fmt;
      } else if (stackBase(sel.property) !== '') {
        // nothing more
      } else if (!sel.instanceId && typeof sel.instanceIdx !== 'number') {   // back from Count: By Position 1st, as a new pick starts
        const cit = findItem(cat, sel.plugin, sel.category, sel.item);
        if (cit && cit.m && cit.n && cit.n.length) { sel.instanceIdx = 0; }
      }
      r.ident = resolveIdentOf(r, r.ident);
      retuneGfx(r);
      if (r.alarm && alarmKind(r) !== alarmKind(row)) { delete r.alarm; }   // a number and an On/Off reading do not share a threshold
    } else if (key === 'dfmt') {
      const id = parseInt(value, 10);
      if (normShape(sel.shape) === 't' && DATE_FORMAT_IDS.indexOf(id) !== -1 && id !== DATE_FORMAT_DEFAULT) { sel.dfmt = id; } else { delete sel.dfmt; }
    } else if (key === 'week') {
      if (normShape(sel.shape) === 't' && value !== 'wd' && WEEK_IDS.indexOf(value) !== -1) { sel.week = value; } else { delete sel.week; }
    } else if (key === 'far') {
      if (normShape(sel.shape) === 't' && value !== 'same' && FAR_IDS.indexOf(value) !== -1) { sel.far = value; } else { delete sel.far; }
    } else if (key === 'fn' && sel.stat) {
      if ((value === 'nth') !== (sel.stat.fn === 'nth')) { delete sel.stat.back; }   // a Value at point and a window start do not carry over
      sel.stat.fn = value;
    } else if ((key === 'window' || key === 'windowstep') && sel.stat && sel.stat.fn === 'nth') {
      // Value at: a signed offset from now, in steps (windowstep, an integer) or in the series' unit (window, "+3" / "-2" /
      // decimals), clamped to -past..last future step; a past point is back = k steps with a window of one step
      const it = findItem(cat, sel.plugin, sel.category, sel.item);
      const days = windowUnit(it, sel.property) === 'd', sh = windowStepHours(it, sel.property);
      const txt = String(value).replace(/^\s*\+/, '');
      const n = key === 'window' ? parseNumber(txt) : (/^\s*-?[0-9]+\s*$/.test(txt) ? parseInt(txt, 10) : NaN);
      if (!isNaN(n)) {
        const off0 = key === 'window' ? Math.round(n * (days ? 24 : 1) / sh) : n;
        const off = Math.max(-seriesPast(it, sel.property), Math.min(windowSteps(it, sel.property) - 1, off0));
        if (off < 0) { sel.stat.back = Math.round(-off * sh * 10000) / 10000; sel.stat.hours = sh; }
        else { delete sel.stat.back; sel.stat.hours = Math.round((off + 1) * sh * 10000) / 10000; }
        if (days) { sel.stat.unit = 'd'; } else { delete sel.stat.unit; }
      }
    } else if ((key === 'window' || key === 'windowstep') && (sel.stat || sel.graph)) {
      const win = sel.stat || sel.graph;
      // window: the window in the series' unit (hours or days, a decimal point allowed), rounded to the closest series step and
      // clamped to 1..series length; windowstep: a slider position (1..steps); not a number: unchanged
      const n = key === 'window' ? parseNumber(value) : (/^\s*[0-9]+\s*$/.test(String(value)) ? parseInt(value, 10) : NaN);
      if (!isNaN(n) && n >= 0) {   // a window is never negative
        const it = findItem(cat, sel.plugin, sel.category, sel.item);
        const days = windowUnit(it, sel.property) === 'd';
        const pos = key === 'window' ? windowPosition(it, sel.property, n * (days ? 24 : 1)) : windowPosition(it, sel.property, n * windowStepHours(it, sel.property));
        win.hours = windowHoursOf(it, sel.property, pos);
        if (sel.stat) { if (days) { sel.stat.unit = 'd'; } else { delete sel.stat.unit; } }
      }
    } else if ((key === 'start' || key === 'startstep') && ((sel.stat && sel.stat.fn !== 'nth') || (normShape(sel.shape) === 'g' && sel.graph))) {
      const win = sel.stat || sel.graph;
      // Start: how far back the window begins, as a slider position (startstep: -past..0 steps) or a number in the series'
      // unit ("6" and "-6" both mean 6 back); clamped to the recorded past; 0 = now removes `back`
      const it = findItem(cat, sel.plugin, sel.category, sel.item);
      const days = windowUnit(it, sel.property) === 'd', sh = windowStepHours(it, sel.property);
      const n = key === 'start' ? parseNumber(value) : (/^\s*-?[0-9]+\s*$/.test(String(value)) ? parseInt(value, 10) : NaN);
      if (!isNaN(n)) {
        const steps = Math.min(seriesPast(it, sel.property), Math.round(Math.abs(n) * (key === 'start' ? (days ? 24 : 1) / sh : 1)));
        if (steps > 0) { win.back = Math.round(steps * sh * 10000) / 10000; } else { delete win.back; }
      }
    } else if ((key === 'stackby' || key === 'stackmax' || key === 'stackdir') && stackBase(sel.property) !== '') {
      const st = cleanStack(sel.stack);
      if (key === 'stackby') { st.by = value; } else if (key === 'stackmax') { st.max = parseInt(value, 10); } else { st.dir = value; }
      sel.stack = cleanStack(st);
    } else if (key === 'refresh') {
      // 'plugin' = the plugin's own interval; 'custom' starts at that interval; digits = a custom number of minutes (clamped 1..240)
      if (value === 'plugin') { delete sel.refresh; }
      else if (value === 'custom') { if (sel.refresh === undefined) { sel.refresh = itemRefreshMin(findItem(cat, sel.plugin, sel.category, sel.item)); } }
      else if (sel.refresh !== undefined) {
        const n = cleanRefreshMin(value);
        if (n !== undefined) { sel.refresh = n; } else if (/^\s*0+\s*$/.test(String(value))) { sel.refresh = 1; }
      }
    } else if (key === 'dp' || key === 'trim') {
      const f: any = sel.fmt || {};
      if (key === 'dp') { if (value === 'auto') { delete f.dp; } else { f.dp = parseInt(value, 10); } }
      else if (value === '0') { delete f.trim; } else { f.trim = parseInt(value, 10); }
      if (f.dp === undefined && f.trim === undefined) { delete sel.fmt; } else { sel.fmt = f; }
    } else if (key === 'icon') {
      if (value === '') {
        delete sel.iconProperty;
        if (r.ident === 'icon' || r.ident === 'iconly') { r.ident = (sel.shape === 'b' || sel.shape === 'x' || sel.shape === 'l') ? 'none' : 'unit'; }
      } else {
        sel.iconProperty = value;
        r.ident = 'icon';
      }
    }
    sel.label = selLabel(sel, cat);
    return r;
  }
  // Would this row push the distinct plugin selections over the 32 slots? `others` are the
  // distinct selections used elsewhere (everything but this row).
  // The row's own key carries its icon size (from its font and `defaultFont`), like the allocation's.
  function overLimit(row: any, others: any[], defaultFont?: number): boolean {
    if (row.id !== 'p') { return false; }
    const mine = placedSel(row, (typeof defaultFont === 'number' && !isNaN(defaultFont)) ? defaultFont : -1);
    if (!mine) { return false; }
    const k = selKey(mine);
    for (let i = 0; i < others.length; i++) { if (selKey(others[i]) === k) { return false; } }
    return others.length >= MAX_PLUGIN_SELECTIONS;
  }

  // ---- the DOM dialog

  function esc(s: any): string {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  // Keeps the page behind the dialog still while it is open: the body is pinned (position: fixed
  // at the current offset, the technique that also holds in iOS / Android webviews) and the
  // scroll position is restored exactly on unlock (idempotent). A touch drag is only allowed
  // inside a scroller (.wd-list / .wd-detail / an open .wd-dd-list) that can still move in the drag's direction, so
  // the end of the dialog's own scrolling never chains to the page.
  function lockPageScroll(doc: any, overlay: any): () => void {
    const win = doc.defaultView;
    const body = doc.body, html = doc.documentElement;
    const x = (win && (win.pageXOffset || 0)) || 0, y = (win && (win.pageYOffset || 0)) || 0;
    const saved = { position: body.style.position, top: body.style.top, left: body.style.left,
      right: body.style.right, width: body.style.width, overflow: body.style.overflow, htmlOverflow: html.style.overflow };
    body.style.position = 'fixed';
    body.style.top = (-y) + 'px';
    body.style.left = (-x) + 'px';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    html.style.overflow = 'hidden';
    let startY = 0;
    function scroller(t: any): any {
      while (t && t !== overlay) {
        if (t.classList && (t.classList.contains('wd-list') || t.classList.contains('wd-detail'))) { return t; }
        // an open dropdown list scrolls itself when it has more options than fit; a short one passes the drag on
        if (t.classList && t.classList.contains('wd-dd-list') && t.scrollHeight > t.clientHeight) { return t; }
        t = t.parentNode;
      }
      return null;
    }
    function onStart(ev: any): void { startY = ev.touches && ev.touches[0] ? ev.touches[0].clientY : 0; }
    function onMove(ev: any): void {
      // A slider owns its drag (touch-action: none on it): cancelling the move here made the thumb stutter or lose the drag.
      if (ev.target && ev.target.classList && ev.target.classList.contains('wd-num-slider')) { return; }
      const sc = scroller(ev.target);
      const y1 = ev.touches && ev.touches[0] ? ev.touches[0].clientY : startY;
      const dy = y1 - startY;   // > 0: the finger moves down = the content wants to scroll up
      if (sc && sc.scrollHeight > sc.clientHeight) {
        if (dy > 0 && sc.scrollTop > 0) { return; }
        if (dy < 0 && sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1) { return; }
      }
      if (ev.cancelable) { ev.preventDefault(); }
    }
    overlay.addEventListener('touchstart', onStart, { passive: true });
    overlay.addEventListener('touchmove', onMove, { passive: false });
    let done = false;
    return function (): void {
      if (done) { return; }
      done = true;
      overlay.removeEventListener('touchstart', onStart);
      overlay.removeEventListener('touchmove', onMove);
      body.style.position = saved.position;
      body.style.top = saved.top;
      body.style.left = saved.left;
      body.style.right = saved.right;
      body.style.width = saved.width;
      body.style.overflow = saved.overflow;
      html.style.overflow = saved.htmlOverflow;
      try { if (win && win.scrollTo) { win.scrollTo(x, y); } } catch (e) { /* no scrolling here */ }
    };
  }
  // The latest value of a plugin row as the watch would show it ("12.3 °C", "Icon" for an icon reading), from the value the
  // phone baked into the catalogue (cat.lv, keyed by the row's selection key): the Reading dropdown's fallback when the live
  // request gets no answer. valueOf(row) = the face preview's value of a row (faceValue); the row is asked in the unit
  // identifier mode so the unit shows. '' for a non-plugin row, a reading never fetched, empty or without data.
  function lastValueText(row: any, cat: any, def: number, valueOf2: any): string {
    const sel = placedSel(row, def);
    if (!sel) { return ''; }
    const lv = (cat && cat.lv && typeof cat.lv === 'object') ? cat.lv : null;
    const rec = lv ? lv[selKey(sel)] : undefined;
    if (!rec || typeof rec !== 'object' || typeof rec.value !== 'string' || rec.value === '' || rec.value === '--') { return ''; }
    const r: any = {};
    for (const k in row) { if (Object.prototype.hasOwnProperty.call(row, k)) { r[k] = row[k]; } }
    r.ident = 'unit';
    const fv = typeof valueOf2 === 'function' ? valueOf2(r) : null;
    if (!fv) { return ''; }
    if (fv.iconOnly) { return 'Icon'; }
    const unit = fv.tokens ? fv.tokens.map(function(t: any) { return t.frac ? t.top + '/' + t.bot : t.top; }).join(' ')
      : (fv.fraction ? fv.fraction.num + '/' + fv.fraction.den : fv.unit);
    return fv.value + (unit ? ' ' + unit : '');
  }
  // Opens the sheet on `doc`. p = { title, natives, catalogue, top (EMPTY / Rotating offered),
  // current (a row), defaultFont, othersSels, faceValueOf(row) (optional: the face preview's value of a row, the fallback
  // of a Reading option's value), fetchReadings(plugin, category, item, done) (optional: asks the phone for the current
  // text of every reading of an item, done({instanceId: {property: text}}, instanceCount) -- at once or later, never when there is no
  // answer), onDone(row), onLive(row) (optional: the draft as Done would apply it, called ~300 ms after each committed change -- a
  // chip, a dropdown pick, a text field's change, a slider's release, never while dragging -- and only when it differs from the last
  // one; the page applies it and the watch follows), onCancel() (optional: called by Cancel / backdrop, after an onLive, so the page puts
  // the row back and the watch returns to its previous look) }. Cancel / backdrop close without
  // calling onDone. Returns { close, overlay }.
  // Two steps: 1 = the picker (search + list, full height), 2 = the settings of the picked widget ("source" line with Change ›, the
  // rows in sections). An Empty row (a new widget) opens on step 1, every other row on step 2; picking an entry (the only way
  // to replace the widget) goes on to step 2. Cancel / Done sit in a fixed footer that also carries the status note.
  function openWidgetDialog(doc: any, p: any): any {
    const cat = p.catalogue || null;
    const entries = buildEntries(p.natives, cat, !!p.top);
    const others: any[] = Array.isArray(p.othersSels) ? p.othersSels : [];
    let row: any = copyRow(p.current);
    if (row.id === 'p') { row.sel.label = row.sel.label || selLabel(row.sel, cat); }
    const gt: string = typeof p.groupType === 'string' ? p.groupType : '';   // the type of the group this row is a member of ('' = none)
    const mi: number = typeof p.memberIndex === 'number' ? p.memberIndex : -1;
    const plain = !!p.top || gt !== '';   // alarms and headers: plain rows and the members of a group
    const canGroup = !!p.top && typeof p.onGroupWith === 'function';   // Group with…: a top-level widget only (not Empty, not a group)
    const detailOpts: DetailOpts = {
      groupWith: false,
      placement: !!p.top || ((gt === 'vstack' || gt === 'hstack') && mi === 0),   // rotate / first members and an hstack's / vstack's members 1.. have none
      header: !!p.top || !(gt === 'hstack' && mi > 0),                             // only member 0's header is drawn in an hstack
      centre: p.column === 'center',                                              // the centre column's graphs default to 72 px, the edges' to 30
      bar: gt !== 'hstack',                                                        // a Side by side member always shows its number
      reveal: !!p.revealOn                                                         // the global "Show units & headers when you wake the watch" setting (the "Only when awake" rows hint when it is off)
    };
    if (!plain || alarmKind(row) === '') { delete row.alarm; }
    if (row.alarm && row.alarm.place && !hasSignals(row.alarm) && !hasSignals(row.alarm.sig2)) { row.alarm.show = true; }   // a placement-only alarm = Signal 1 Show
    // an hstack's members 1.. draw no header: the stored one is set aside while the dialog is open and handed back on Done
    const stashedHeader: any = (!detailOpts.header && row.header) ? row.header : undefined;
    if (!plain || row.id === 0 || !detailOpts.header) { delete row.header; }   // (a placement the type cannot show stays as stored: a migrated "first" member may carry one)
    // Drafts: what a switch of the reading / kind / source cannot keep stays here until Done (switching back restores it).
    const origRow: any = copyRow(row);     // the widget as the dialog opened
    let replaced = false;                  // another entry was picked in the picker over a widget that existed
    let pickedSig = '', pickedEntry: any = null, pickedPrev: any = null;   // the plugin entry just picked, as picked (live answers may move its default reading)
    const heldAlarms: any = {};            // alarm kind -> the alarm a switch to a reading of another kind set aside
    let heldHeader: any = null;            // a header the new reading cannot show
    let heldIdent = 'icon';                // ...and its Beside value
    let heldIcon = '';                     // the icon property of a statistic switched to Graph (a graph has none)
    let heldStat: any = null;              // the statistic of a series row switched to Graph: Statistic restores it
    let heldGraph: any = null;             // {graph, w, sides}: the graph settings of a row switched back to the statistic (or bar): Graph restores them
    const heldFonts: any = {};             // 'font' | 'size' -> the font the row had as that kind of row (number / text, or a size row) before it crossed to the other
    let heldGfx: any = null;               // the bar settings of a row switched back to a number (or to a reading with no bar): Bar restores them
    const heldDims: any = {};              // 'h' | 'v' -> the {len, t} the bar had in that orientation before it was rotated: rotating back before Done restores them
    let alarmText = row.alarm ? String(row.alarm.value) : '';
    let query = '';
    let openDd = '';   // key of the open dropdown row ('' = none); at most one
    let step = row.id === 0 ? 1 : 2;   // 1 = the picker, 2 = the settings
    let secondOpen = !!(row.alarm && row.alarm.sig2);   // the Second alert row
    let groupMsg = '';                 // why Group with… was refused ('' = nothing to say)
    const overlay = doc.createElement('div');
    overlay.className = 'wd-overlay';
    overlay.innerHTML =
      '<div class="wd-sheet wd-s' + step + '" role="dialog" aria-label="' + esc(p.title || 'Widget') + '">' +
      '<div class="wd-head"><span class="wd-title">' + esc(p.title || 'Widget') + '</span></div>' +
      '<input type="text" class="wd-search" placeholder="search…" aria-label="Search widgets" autocomplete="off">' +
      '<div class="wd-list" role="listbox"></div>' +
      '<div class="wd-src"><span class="wd-src-lbl"></span><button type="button" class="wd-change">Change ›</button></div>' +
      '<div class="wd-detail"><div class="wd-rows"></div></div>' +
      '<div class="wd-foot"><div class="wd-note"></div><div class="wd-btns"><button type="button" class="wd-cancel">Cancel</button>' +
      '<button type="button" class="wd-done">Done</button></div></div>' +
      '</div>';
    doc.body.appendChild(overlay);
    const unlock = lockPageScroll(doc, overlay);
    const listEl = overlay.querySelector('.wd-list');
    const noteEl = overlay.querySelector('.wd-note');
    const rowsEl = overlay.querySelector('.wd-rows');
    const doneEl = overlay.querySelector('.wd-done');
    const sheetEl = overlay.querySelector('.wd-sheet');
    const srcEl = overlay.querySelector('.wd-src-lbl');

    // ---- the Reading dropdown's values: one request per item shown (the phone answers for all its instances and readings)
    const readings: any = {};     // 'plugin|category|item' -> {instanceId: {property: text}}
    const counts: any = {};       // 'plugin|category|item' -> the number of instances now
    const asked: any = {};
    let ensuring = false;
    function readingsKey(sel: any): string { return (sel.plugin || '') + '|' + sel.category + '|' + sel.item; }
    function ensureReadings(): void {
      if (row.id !== 'p' || !row.sel.plugin || typeof p.fetchReadings !== 'function' || !findItem(cat, row.sel.plugin, row.sel.category, row.sel.item)) { return; }
      const key = readingsKey(row.sel);
      if (asked[key]) { return; }
      asked[key] = true;
      ensuring = true;
      try {
        p.fetchReadings(row.sel.plugin, row.sel.category, row.sel.item, function(map: any, count?: any): void {
          if (!map || typeof map !== 'object') { return; }
          readings[key] = map;
          if (typeof count === 'number' && count >= 0) { counts[key] = count; }
          if (pickedSig !== '' && JSON.stringify(row) === pickedSig && deadSeriesRow(row, cat)) {   // just picked, untouched: its default turned out unusable
            row = rowForEntry(pickedEntry, pickedPrev, cat);
            pickedSig = JSON.stringify(row);
          }
          if (!ensuring && overlay.parentNode) { renderLive(); }
        });
      } catch (e) { /* no live channel: names only */ }
      ensuring = false;
    }
    // A live answer redraws the settings under the user's hands: the focused field keeps its typed text, focus and cursor; while a
    // slider is dragged the redraw waits for its release.
    let dragging = false, stale = false;
    function renderLive(): void {
      if (step !== 2) { return; }
      if (dragging) { stale = true; return; }
      const a: any = doc.activeElement;
      let sel = '', value = '', from: any = null, to: any = null;
      if (a && a.tagName === 'INPUT' && rowsEl.contains(a)) {
        const cls = String(a.className).split(' ')[0];
        const key = a.getAttribute('data-row'), field = a.getAttribute('data-field');
        sel = '.' + cls + (key ? '[data-row="' + key + '"]' : '') + (field ? '[data-field="' + field + '"]' : '');
        value = a.value;
        try { from = a.selectionStart; to = a.selectionEnd; } catch (e) { /* a slider has none */ }
      }
      renderDetail();
      const b: any = sel !== '' ? rowsEl.querySelector(sel) : null;
      if (b) {
        b.value = value;
        b.focus();
        if (from !== null && b.setSelectionRange) { try { b.setSelectionRange(from, to); } catch (e) { /* not a text field */ } }
      }
    }
    // {property: text} for the shown instance (the chosen one, else the one at its position, else the first), the
    // catalogue's last value standing in for the current reading when the phone gave none.
    function readingValues(): any {
      if (row.id !== 'p') { return null; }
      const sel = row.sel;
      const map = readings[readingsKey(sel)];
      let vals: any = null;
      const cnt = counts[readingsKey(sel)];
      if (map) {
        const it = findItem(cat, sel.plugin, sel.category, sel.item);
        const list = (it && Array.isArray(it.n)) ? it.n : [];
        const keys = Object.keys(map);
        let id = '';
        if (sel.instanceId && map[sel.instanceId]) { id = sel.instanceId; }
        else if (list.length) {
          const at = (typeof sel.instanceIdx === 'number' && sel.instanceIdx > 0) ? sel.instanceIdx : 0;
          const li = list[Math.min(at, list.length - 1)];
          if (li && map[li.i]) { id = li.i; }
        }
        if (id === '' && keys.length) { id = keys[0]; }
        if (id !== '' && map[id] && typeof map[id] === 'object') { vals = map[id]; }
      }
      if (typeof cnt === 'number') {   // the instance count (Count reading): the same for every instance
        const withCount: any = {};
        if (vals) { for (const k in vals) { if (Object.prototype.hasOwnProperty.call(vals, k)) { withCount[k] = vals[k]; } } }
        withCount[COUNT_PROPERTY] = String(cnt);
        vals = withCount;
      }
      if (!vals || typeof vals[sel.property] !== 'string') {
        const last = lastValueText(row, cat, p.defaultFont, p.faceValueOf);
        if (last !== '') {
          const merged: any = {};
          if (vals) { for (const k in vals) { if (Object.prototype.hasOwnProperty.call(vals, k)) { merged[k] = vals[k]; } } }
          merged[sel.property] = last;
          vals = merged;
        }
      }
      return vals;
    }

    // A switch of the reading / kind (structural keys): what the row lost goes into the drafts, what it can show again comes back.
    function keepDrafts(prev: any): void {
      if (prev.alarm && !row.alarm) { heldAlarms[alarmKind(prev)] = prev.alarm; }
      if (!row.alarm) {
        const k = alarmKind(row);
        if (plain && k !== '' && heldAlarms[k]) {
          row.alarm = JSON.parse(JSON.stringify(heldAlarms[k]));
          delete heldAlarms[k];
          if (row.alarm.sig2) { secondOpen = true; }
        }
      }
      if (prev.header && !row.header) { heldHeader = prev.header; }
      if (!row.header && heldHeader && detailOpts.header) {
        carryHeader(row, { header: heldHeader }, cat);
        if (row.header) { heldHeader = null; }
      }
    }
    // The same widget and reading (a native id, or a plugin item's instance, reading and shape).
    function sameReading(a: any, b: any, anyInstance?: boolean): boolean {
      if (a.id !== b.id) { return false; }
      if (a.id !== 'p') { return true; }
      return (a.sel.plugin || '') === (b.sel.plugin || '') && a.sel.category === b.sel.category && a.sel.item === b.sel.item &&
        (anyInstance || (a.sel.instanceId || '') === (b.sel.instanceId || '')) && a.sel.property === b.sel.property && normShape(a.sel.shape) === normShape(b.sel.shape);
    }
    // A row that crossed between a font row and a size row has the default of its new kind (31), or the font it had as that kind
    // earlier in this dialog (switching back restores it).
    function noteFontKind(prev: any): void {
      const a = sizeOnlyRow(prev), b = sizeOnlyRow(row);
      if (a === b) { return; }
      heldFonts[a ? 'size' : 'font'] = prev.font;
      const back = heldFonts[b ? 'size' : 'font'];
      row.font = back !== undefined ? back : FONT_DEFAULT;
    }
    // A Height other than the default is a record of the watch's 16: refused (with the note) when the page is full and this row has none yet.
    function ihRefused(value: string): boolean {
      const n = parseNumber(value);
      if (isNaN(n) || cleanIh(row) !== undefined || Math.round(n) === ICON_H_DEFAULT) { return false; }
      if (typeof p.othersBars === 'number' && p.othersBars >= GFX_MAX_BARS) {
        groupMsg = 'At most ' + GFX_MAX_BARS + ' bars, graphs and icon heights fit; remove one first.';
        updateStatus();
        const sl = rowsEl.querySelector('.wd-num-slider[data-row="ih"]'), tf = rowsEl.querySelector('.wd-num-val[data-row="ih"]');
        if (sl) { sl.value = String(iconHeightOf(row)); }
        if (tf) { tf.value = String(iconHeightOf(row)); }
        return true;
      }
      return false;
    }
    function applyKey(key: string, value: string): void {
      const prev = row;
      if (key === 'shape' && (value === 'bar' || value === 'graph') && !row.gfx && (gfxCapable(row) || isGraphRow(row)) && typeof p.othersBars === 'number' && p.othersBars >= GFX_MAX_BARS) {
        groupMsg = 'At most ' + GFX_MAX_BARS + ' bars and graphs fit; remove one first.';
        return;
      }
      row = applyDetail(row, key, value, cat, !!detailOpts.centre);
      if (key !== 'font') { noteFontKind(prev); }
      if (key === 'gorient' && prev.gfx && row.gfx && prev.gfx.kind === 'bar' && !!prev.gfx.horiz !== !!row.gfx.horiz) {   // rotated: the old orientation's size is kept until Done, the new one starts at its own (or at what it had)
        heldDims[prev.gfx.horiz ? 'h' : 'v'] = { len: prev.gfx.len, t: prev.gfx.t };
        const back = heldDims[row.gfx.horiz ? 'h' : 'v'];
        if (back) { if (back.len !== undefined) { row.gfx.len = back.len; } if (back.t !== undefined) { row.gfx.t = back.t; } }
      }
      if (prev.gfx && prev.gfx.kind === 'bar' && (!row.gfx || row.gfx.kind !== 'bar')) { heldGfx = prev.gfx; }
      if (key === 'reading' || key === 'nreading') {
        if (heldGfx) { delete heldGfx.min; delete heldGfx.max; }
        heldStat = null;
        if (heldGraph) {
          ['min', 'max', 'minLo', 'minHi', 'maxLo', 'maxHi'].forEach(function(f: string) { delete heldGraph.graph[f]; });
          dropTickV(heldGraph.graph);
        }
      }
      if (key === 'shape' && value === 'bar' && row.gfx && heldGfx && (!prev.gfx || prev.gfx.kind === 'graph')) { row.gfx = heldGfx; heldGfx = null; }
      // Statistic <-> Graph: the settings of the mode left stay in the drafts until Done
      if (key === 'shape' && row.id === 'p' && prev.id === 'p') {
        const was = normShape(prev.sel.shape), now = normShape(row.sel.shape);
        if (was === 's' && now === 'g' && prev.sel.stat) { heldStat = prev.sel.stat; heldIcon = prev.sel.iconProperty || ''; heldIdent = prev.ident; }
        if (now === 'g' && was !== 'g' && heldGraph) {
          row.sel.graph = heldGraph.graph;
          if (heldGraph.w && row.gfx) { row.gfx.w = heldGraph.w; }
          if (heldGraph.sides !== undefined && row.gfx) { row.gfx.sides = heldGraph.sides; }
          heldGraph = null;
        }
        if (was === 'g' && now !== 'g') {
          heldGraph = { graph: prev.sel.graph, w: prev.gfx && prev.gfx.w, sides: prev.gfx && prev.gfx.sides };
          if (heldStat && now === 's') { row.sel.stat = heldStat; heldStat = null; if (heldIcon) { row.sel.iconProperty = heldIcon; row.ident = heldIdent; } heldIcon = ''; }
        }
      }
      if (key === 'reading' || key === 'shape' || key === 'nreading') { keepDrafts(prev); }
    }
    // The footer note about what Done will drop ('' = nothing).
    function lossNote(): string {
      let a: boolean, h: boolean;
      if (replaced) {
        a = !!origRow.alarm;
        h = !!origRow.header && !row.header;
        if (!a && !h) { return ''; }
        return 'Replacing the widget removes its ' + (a && h ? 'alarm and header' : (a ? 'alarm' : 'header'));
      }
      let any = false;
      for (const k in heldAlarms) { if (Object.prototype.hasOwnProperty.call(heldAlarms, k)) { any = true; } }
      a = any && !row.alarm;
      h = !!heldHeader && !row.header;
      if (!a && !h) { return ''; }
      return (a && h ? 'Alarm and header' : (a ? 'Alarm' : 'Header')) + ' will be removed';
    }

    // Live preview: each committed change goes to onLive after LIVE_MS of quiet (the row as Done would hand it over; nothing while the
    // draft is incomplete or no widget is picked), once per distinct row; Cancel hands the page onCancel when any was sent.
    const LIVE_MS = 300;
    const liveWin: any = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    let liveTimer: any = null;
    let liveSig = '';                     // the row last handed to onLive (at first: the row as it opened)
    let liveSent = false;
    function liveStop(): void {
      if (liveTimer !== null && liveWin) { liveWin.clearTimeout(liveTimer); }
      liveTimer = null;
    }
    function liveNow(): void {
      liveTimer = null;
      if (!overlay.parentNode || step !== 2 || doneEl.hasAttribute('disabled')) { return; }
      const r = result();
      const sig = JSON.stringify(r);
      if (sig === liveSig) { return; }
      liveSig = sig;
      liveSent = true;
      if (p.onLive) { p.onLive(r); }
    }
    function liveSoon(): void {
      if (typeof p.onLive !== 'function' || !liveWin) { return; }
      liveStop();
      liveTimer = liveWin.setTimeout(liveNow, LIVE_MS);
    }
    function close(): void {
      liveStop();
      if (overlay.parentNode) { overlay.parentNode.removeChild(overlay); }
      unlock();
    }
    // Cancel / backdrop: close; what the live preview applied is taken back.
    function cancel(): void {
      const undo = liveSent;
      close();
      if (undo && p.onCancel) { p.onCancel(); }
    }

    function renderList(): void {
      const shown = filterEntries(entries, query);
      let html = '';
      for (let i = 0; i < shown.length; i++) {
        const e = shown[i];
        const cur = entryMatches(e, row);
        html += '<div class="wd-item' + (cur ? ' wd-cur' : '') + '" role="option" data-key="' + esc(e.key) + '"' +
          (cur ? ' aria-selected="true"' : '') + '><span class="wd-mark">' + (cur ? '●' : '') + '</span>' +
          '<span class="wd-lbl">' + esc(e.label) + '</span>' +
          (e.kind === 'plugin' || e.members ? '<span class="wd-more">›</span>' : '') + '</div>';
      }
      if (shown.length === 0) { html = '<div class="wd-none">No match</div>'; }
      listEl.innerHTML = html;
    }
    function renderDetail(): void {
      if (!row.alarm) { alarmText = ''; }
      else if (row.alarm.value !== null && parseAlarmValue(alarmText) !== row.alarm.value) { alarmText = String(row.alarm.value); }
      ensureReadings();
      detailOpts.second = secondOpen;
      detailOpts.groupWith = canGroup && row.id !== 0 && row.id !== ROTATING;
      detailOpts.order = (row.id === 'p' && row.sel.plugin && readings[readingsKey(row.sel)]) ? Object.keys(readings[readingsKey(row.sel)]) : undefined;
      const rows = detailRows(row, cat, p.defaultFont, plain ? alarmText : undefined, entries, readingValues(), detailOpts);
      let html = '';
      let lastGroup = '';
      srcEl.textContent = sourceLabel();
      if (openDd !== '') {
        let still = false;
        for (let i = 0; i < rows.length; i++) { if (rows[i].key === openDd && rows[i].kind === 'dropdown') { still = true; } }
        if (!still) { openDd = ''; }
      }
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].group !== lastGroup) {
          lastGroup = rows[i].group;
          html += '<div class="wd-grp" data-group="' + lastGroup + '">' + esc(GROUP_LABEL[lastGroup] || lastGroup) + '</div>';
        }
        if (rows[i].kind === 'caption') {   // a line of text under the rows above (the time span's resulting window)
          html += '<div class="wd-drow wd-cap-row" data-row="' + rows[i].key + '"><div class="wd-hint wd-span-cap">' + esc(rows[i].text) + '</div></div>';
          continue;
        }
        if (rows[i].kind === 'note') {
          html += '<div class="wd-drow wd-cap-row" data-row="' + rows[i].key + '"><div class="wd-hint">' + esc(rows[i].text) + '</div></div>';
          continue;
        }
        if (rows[i].kind === 'link') {
          html += '<div class="wd-drow wd-link-row" data-row="' + rows[i].key + '"><button type="button" class="wd-link">' + esc(rows[i].text) + '</button></div>';
          continue;
        }
        html += '<div class="wd-drow" data-row="' + rows[i].key + '"><span class="wd-dlbl">' + esc(rows[i].label) +
          '</span><div class="wd-chips">';
        if (rows[i].kind === 'dropdown') {
          const opts = rows[i].options;
          const isOpen = rows[i].key === openDd;
          let curLabel = '';
          for (let c = 0; c < opts.length; c++) { if (opts[c].on) { curLabel = opts[c].label; break; } }
          html += '<button type="button" class="wd-dd' + (isOpen ? ' wd-open' : '') + '" aria-haspopup="listbox" aria-expanded="' +
            (isOpen ? 'true' : 'false') + '"><span class="wd-dd-cur">' + esc(curLabel) + '</span><span class="wd-dd-arrow">' +
            (isOpen ? '▴' : '▾') + '</span></button>';
          if (isOpen) {
            html += '<div class="wd-dd-list" role="listbox" aria-label="' + esc(rows[i].label) + '">';
            for (let c = 0; c < opts.length; c++) {
              html += '<div class="wd-opt' + (opts[c].on ? ' wd-sel' : '') + '" role="option" tabindex="0" data-val="' + esc(opts[c].value) + '"' +
                (opts[c].on ? ' aria-selected="true"' : '') + '><span class="wd-mark">' + (opts[c].on ? '●' : '') + '</span>' +
                '<span class="wd-lbl">' + esc(opts[c].label) + '</span></div>';
            }
            html += '</div>';
          }
        }
        if (rows[i].kind === 'text') {
          html += '<input type="text" class="wd-htext-val" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="' + esc(rows[i].label) +
            '" data-row="' + esc(rows[i].key) + '" value="' + esc(rows[i].text) + '"><span class="wd-unit wd-htext-count">' + esc(rows[i].count) + '</span>' +
            '<div class="wd-hint wd-htext-warn"' + (rows[i].warn === '' ? ' hidden' : '') + '>' + esc(rows[i].warn) + '</div>';
        }
        if (rows[i].input) {
          html += '<input type="text" class="wd-alarm-val" inputmode="decimal" autocomplete="off" aria-label="Alarm value" value="' +
            esc(rows[i].text) + '">' + (rows[i].unit !== '' ? '<span class="wd-unit">' + esc(rows[i].unit) + '</span>' : '');
        }
        if (rows[i].fields) {   // Range (or a graph's Max / Min): fields on one line, the unit after them
          for (let f = 0; f < rows[i].fields.length; f++) {
            const fd = rows[i].fields[f];
            html += (fd.label !== '' ? '<span class="wd-unit">' + esc(fd.label) + '</span>' : '') + '<input type="text" class="wd-gfx-val" inputmode="' + (fd.inputmode || 'decimal') + '" autocomplete="off" aria-label="' +
              esc(fd.aria || fd.label) + '" data-row="' + esc(rows[i].key) + '" data-field="' + esc(fd.id) + '" placeholder="' + esc(fd.placeholder) + '" value="' + esc(fd.text) + '">';
          }
          if (rows[i].unit !== '') { html += '<span class="wd-unit">' + esc(rows[i].unit) + '</span>'; }
        }
        if (rows[i].number) {
          if (rows[i].slider) {
            html += '<input type="range" class="wd-num-slider" aria-label="' + esc(rows[i].label) + ' (steps)" data-row="' + esc(rows[i].key) +
              '" min="' + rows[i].slider.min + '" max="' + rows[i].slider.max + '" step="1" value="' + rows[i].slider.value + '">';
          }
          html += '<input type="text" class="wd-num-val" inputmode="' + (rows[i].slider ? 'decimal' : 'numeric') + '" autocomplete="off" aria-label="' + esc(rows[i].label) +
            '" data-row="' + esc(rows[i].key) + '"' + (rows[i].placeholder !== undefined ? ' placeholder="' + esc(rows[i].placeholder) + '"' : '') + ' value="' + esc(rows[i].text) + '"><span class="wd-unit">' + esc(rows[i].unit) +
            (rows[i].caption !== undefined || rows[i].norange ? '' : ' (' + (rows[i].min !== undefined ? rows[i].min : 1) + '..' + rows[i].max + ')') + '</span>';
          // a signed row (Start / Point): the position in words ("now", "-2 h") with the range under the slider, not beside the field
          if (rows[i].caption !== undefined) {
            html += '<div class="wd-hint"><span class="wd-num-cap" data-row="' + esc(rows[i].key) + '">' + esc(rows[i].caption) + '</span> (' +
              esc(rows[i].min) + '..' + esc(rows[i].max) + ' ' + esc(rows[i].unit) + ')</div>';
          }
        }
        for (let c = 0; c < rows[i].chips.length; c++) {
          const ch = rows[i].chips[c];
          html += '<button type="button" class="wd-chip' + (rows[i].multi ? ' wd-multi' : '') + (ch.on ? ' wd-on' : '') + '" data-val="' + esc(ch.value) + '"' +
            (rows[i].multi ? ' role="checkbox" aria-checked="' + (ch.on ? 'true' : 'false') + '"' : '') + (ch.off ? ' disabled' : '') +
            '>' + esc(ch.label) + '</button>';
        }
        if ((rows[i].key === 'refresh' || rows[i].key === 'gtype' || rows[i].key === 'arep' || rows[i].key === 'gwith' || rows[i].key === 'rvunit' || rows[i].key === 'rvhead' || rows[i].key === 'gtickt' || rows[i].key === 'gtickv' || rows[i].key === 'gpmin') && rows[i].hint) { html += '<div class="wd-hint">' + esc(rows[i].hint) + '</div>'; }
        html += '</div></div>';
      }
      rowsEl.innerHTML = html;
      if (openDd !== '') {
        const dl = rowsEl.querySelector('.wd-dd-list');
        const cur = dl ? dl.querySelector('.wd-sel') : null;
        if (cur && dl) { dl.scrollTop = Math.max(0, cur.offsetTop + cur.offsetHeight / 2 - dl.clientHeight / 2); }   // the selected item in the middle of the list
        if (dl && dl.scrollIntoView) { dl.scrollIntoView({ block: 'nearest' }); }
      }
      updateStatus();
    }
    // The note line and the Done button: the plugin / slot-limit notes, an incomplete alarm.
    function updateStatus(): void {
      if (step === 1) {   // the picker: nothing to confirm until a widget is picked (which goes on to the settings)
        noteEl.textContent = 'Pick a widget' + (row.id === 0 ? '.' : ' (Cancel keeps the current one).');
        noteEl.className = 'wd-note wd-note-on';
        doneEl.setAttribute('disabled', 'disabled');
        return;
      }
      let note = groupMsg;
      if (row.id === 'p' && !pluginAvailable(row.sel, cat)) { note = (row.sel.label || selLabel(row.sel, cat)) + ': plugin not available'; }
      const over = overLimit(row, others, p.defaultFont);
      if (over) { note = 'At most ' + MAX_PLUGIN_SELECTIONS + ' different plugin readings fit in the lists; remove one first.'; }
      const incomplete = alarmInvalid(row);
      if (incomplete !== '' && !over) { note = incomplete; }
      if (note === '') { note = lossNote(); }
      noteEl.textContent = note;
      noteEl.className = 'wd-note' + (note !== '' ? ' wd-note-on' : '') + (over || incomplete !== '' || groupMsg !== '' ? ' wd-note-bad' : '');
      if (over || incomplete !== '') { doneEl.setAttribute('disabled', 'disabled'); } else { doneEl.removeAttribute('disabled'); }
    }
    // The source line of step 2: the picker entry of the widget ("WEATHER Weather: Location"; a native category: its word).
    function sourceLabel(): string {
      for (let i = 0; i < entries.length; i++) {
        if (entryMatches(entries[i], row)) { return entries[i].label; }
      }
      return row.id === 'p' ? (row.sel.label || selLabel(row.sel, cat)) : '';
    }
    function showStep(n: number): void {
      step = n;
      sheetEl.className = 'wd-sheet wd-s' + n;
      openDd = '';
      if (n === 1) {
        renderList();
        updateStatus();
        const ce = listEl.querySelector('.wd-cur');
        if (ce && ce.scrollIntoView) { ce.scrollIntoView({ block: 'center' }); }
      } else { renderDetail(); }
    }
    renderList();
    renderDetail();
    updateStatus();
    liveSig = JSON.stringify(result());
    const curEl = listEl.querySelector('.wd-cur');
    if (step === 1 && curEl && curEl.scrollIntoView) { curEl.scrollIntoView({ block: 'center' }); }

    // The finished row for onDone: a hidden header (an hstack's member 1..) is handed back as it was.
    function result(): any {
      const r = copyRow(row);
      if (r.id === 'p' && r.sel && r.sel.graph) {
        r.sel.graph = cleanGraph(r.sel.graph);   // the typed bounds put in order
        dropIdleAlarmFn(r, r.sel);
      }
      if (stashedHeader && !replaced) { r.header = JSON.parse(JSON.stringify(stashedHeader)); }
      const rv = cleanReveal(r.reveal, r);   // only what still exists (a unit shown, a header set)
      if (rv) { r.reveal = rv; } else { delete r.reveal; }
      if (typeof r.unitText === 'string') { const ut = cleanUnitText(r.unitText); if (ut !== '') { r.unitText = ut; } else { delete r.unitText; } }   // a custom unit left empty is Auto
      return r;
    }
    // Group with… <type>: this widget becomes member 1 of a new group in its slot (the list builds it; it may refuse, with a note).
    function groupWith(type: string): void {
      if (doneEl.hasAttribute('disabled')) { return; }   // an incomplete alarm / the plugin limit: the note says why
      const msg = typeof p.canGroupWith === 'function' ? p.canGroupWith(result(), type) : '';
      if (msg) { groupMsg = msg; updateStatus(); return; }
      const r = result();
      close();
      p.onGroupWith(r, type);
    }

    overlay.addEventListener('click', function(ev: any) {
      let t = ev.target;
      groupMsg = '';
      if (t === overlay) { cancel(); return; }
      while (t && t !== overlay && !(t.classList && (t.classList.contains('wd-item') || t.classList.contains('wd-opt') || t.tagName === 'BUTTON'))) { t = t.parentNode; }
      // any tap other than on a dropdown field / option collapses an open dropdown
      const wasOpen = openDd !== '';
      const onDd = !!t && t !== overlay && t.classList && (t.classList.contains('wd-dd') || t.classList.contains('wd-opt'));
      if (wasOpen && !onDd) { openDd = ''; }
      if (!t || t === overlay) { if (wasOpen) { renderDetail(); } return; }
      if (t.classList.contains('wd-dd')) {
        const key = t.parentNode.parentNode.getAttribute('data-row');
        openDd = (openDd === key) ? '' : key;
        renderDetail();
        return;
      }
      if (t.classList.contains('wd-opt')) {
        const key = t.parentNode.parentNode.parentNode.getAttribute('data-row');
        openDd = '';
        applyKey(key, t.getAttribute('data-val'));
        renderDetail();
        liveSoon();
        return;
      }
      if (t.classList.contains('wd-cancel')) { cancel(); return; }
      if (t.classList.contains('wd-change')) { showStep(1); return; }
      if (t.classList.contains('wd-link')) {
        if (t.parentNode.getAttribute('data-row') === 'asig2add') { secondOpen = true; renderDetail(); }
        return;
      }
      if (t.classList.contains('wd-done')) {
        if (t.hasAttribute('disabled')) { return; }
        const done = result();
        close();   // (also drops a pending live preview: Done hands the row over itself)
        if (p.onDone) { p.onDone(done); }
        return;
      }
      if (t.classList.contains('wd-item')) {
        if (step !== 1) { return; }   // only the picker replaces the widget: a stray tap on the settings page does nothing
        const key = t.getAttribute('data-key');
        for (let i = 0; i < entries.length; i++) {
          if (entries[i].key === key) {
            if (!entryMatches(entries[i], row)) {
              const prevRow = copyRow(row);
              if (replaced) { if (origRow.header) { prevRow.header = JSON.parse(JSON.stringify(origRow.header)); } else { delete prevRow.header; } }   // the header it had before any pick
              row = rowForEntry(entries[i], prevRow, cat);
              pickedEntry = entries[i];
              pickedPrev = prevRow;
              pickedSig = entries[i].kind === 'plugin' ? JSON.stringify(row) : '';
              noteFontKind(prevRow);
              replaced = origRow.id !== 0;
              if (replaced && sameReading(row, origRow, true)) {   // picked the widget it was: its alarm is not lost after all
                if (row.id === 'p') {   // and its instance (by name or by position) is the one it had
                  delete row.sel.instanceId; delete row.sel.instanceIdx;
                  if (origRow.sel.instanceId) { row.sel.instanceId = origRow.sel.instanceId; }
                  if (typeof origRow.sel.instanceIdx === 'number') { row.sel.instanceIdx = origRow.sel.instanceIdx; }
                }
                if (origRow.alarm) { row.alarm = JSON.parse(JSON.stringify(origRow.alarm)); }
                replaced = false;
              }
              for (const k in heldAlarms) { if (Object.prototype.hasOwnProperty.call(heldAlarms, k)) { delete heldAlarms[k]; } }
              heldHeader = null; heldGfx = null; delete heldDims.h; delete heldDims.v; heldStat = null; heldGraph = null; heldIcon = ''; heldIcon = '';
              secondOpen = !!(row.alarm && row.alarm.sig2);
            }
            break;
          }
        }
        renderList();
        showStep(2);
        liveSoon();
        return;
      }
      if (t.classList.contains('wd-chip') && !t.hasAttribute('disabled')) {
        if (step !== 2) { return; }
        const drow = t.parentNode.parentNode;
        if (drow.getAttribute('data-row') === 'gwith') { groupWith(t.getAttribute('data-val')); return; }
        applyKey(drow.getAttribute('data-row'), t.getAttribute('data-val'));
        renderDetail();
        liveSoon();
      }
    });
    overlay.addEventListener('keydown', function(ev: any) {
      if (openDd === '') { return; }
      if (ev.key === 'Escape') { openDd = ''; renderDetail(); ev.stopPropagation(); return; }
      const t = ev.target;
      if ((ev.key === 'Enter' || ev.key === ' ') && t && t.classList && t.classList.contains('wd-opt')) {
        ev.preventDefault();
        t.click();
      }
    });
    overlay.addEventListener('input', function(ev: any) {
      // The number rows (Window / Start / Point): each slider and field carries its row key (data-row), so the handlers act on
      // that row only; after a change every number row's field, caption and (but the one being dragged) slider follow.
      const numSync = function(skip: any) {
        const rr = detailRows(row, cat, p.defaultFont, plain ? alarmText : undefined, entries, undefined, detailOpts);
        for (let i = 0; i < rr.length; i++) {
          if (rr[i].kind === 'caption') {
            const sc = rowsEl.querySelector('.wd-span-cap');
            if (sc) { sc.textContent = rr[i].text; }
            continue;
          }
          if (rr[i].key === 'gtickt') {   // the default time step follows the span
            const ph = rowsEl.querySelector('.wd-gfx-val[data-row="gtickt"]');
            if (ph) { ph.setAttribute('placeholder', rr[i].fields[0].placeholder); }
          }
          if (!rr[i].number) { continue; }
          const k = esc(rr[i].key);
          const tf = rowsEl.querySelector('.wd-num-val[data-row="' + k + '"]');
          const sl = rowsEl.querySelector('.wd-num-slider[data-row="' + k + '"]');
          const cp = rowsEl.querySelector('.wd-num-cap[data-row="' + k + '"]');
          if (tf && tf !== skip) { tf.value = rr[i].text; }
          if (sl && rr[i].slider) {   // the range may follow another row (the thickness of a bar is at most its length)
            sl.min = String(rr[i].slider.min); sl.max = String(rr[i].slider.max);
            if (sl !== skip) { sl.value = String(rr[i].slider.value); }
          }
          if (cp && rr[i].caption !== undefined) { cp.textContent = rr[i].caption; }
        }
      };
      if (ev.target && ev.target.classList && ev.target.classList.contains('wd-num-slider')) {
        // a slider moves its row by whole series steps; the text field follows (not rebuilt while dragging)
        const k = ev.target.getAttribute('data-row');
        if (k === 'ih' && ihRefused(ev.target.value)) { return; }
        dragging = true;
        row = applyDetail(row, k === 'start' ? 'startstep' : (k === 'glen' || k === 'gthick' || k === 'ih') ? k : 'windowstep', ev.target.value, cat, !!detailOpts.centre);
        numSync(ev.target);   // only the field and the caption move while dragging; the status line is refreshed on release (change)
        return;
      }
      if (ev.target && ev.target.classList && ev.target.classList.contains('wd-num-val')) {
        if (ev.target.getAttribute('data-row') === 'ih' && ihRefused(ev.target.value)) { return; }
        row = applyDetail(row, ev.target.getAttribute('data-row'), ev.target.value, cat, !!detailOpts.centre);   // clamped; not rebuilt while typing
        numSync(ev.target);   // the slider follows the typed number
        updateStatus();
        return;
      }
      if (ev.target && ev.target.classList && ev.target.classList.contains('wd-gfx-val')) {
        const fid = ev.target.getAttribute('data-field');   // 'min' / 'max' of a bar's range, 'minLo' .. 'maxHi' of a graph's, 'step' of a tick row (its key is the data-row)
        row = applyDetail(row, fid === 'step' ? ev.target.getAttribute('data-row') : 'g' + fid, ev.target.value, cat);   // blank = the default; not rebuilt while typing
        updateStatus();
        return;
      }
      if (ev.target && ev.target.classList && ev.target.classList.contains('wd-htext-val')) {
        const tk = ev.target.getAttribute('data-row');   // 'htext' (header text, 16 bytes) or 'utext' (unit text, 11 bytes)
        row = applyDetail(row, tk, ev.target.value, cat);   // cut to its limit; not rebuilt while typing: the counter and the warning follow
        const hr = tk === 'utext' ? unitRows(row) : headerRows(row, cat);
        for (let i = 0; i < hr.length; i++) {
          if (hr[i].key !== tk) { continue; }
          const cn = ev.target.parentNode.querySelector('.wd-htext-count');
          const wn = ev.target.parentNode.querySelector('.wd-htext-warn');
          if (cn) { cn.textContent = hr[i].count; }
          if (wn) { wn.textContent = hr[i].warn; wn.hidden = hr[i].warn === ''; }
        }
        updateStatus();
        return;
      }
      if (ev.target && ev.target.classList && ev.target.classList.contains('wd-alarm-val')) {
        alarmText = ev.target.value;
        row = applyAlarmText(row, alarmText);
        updateStatus();   // not renderDetail: it would rebuild the field being typed in
        return;
      }
      if (ev.target && ev.target.classList && ev.target.classList.contains('wd-search')) {
        query = ev.target.value;
        renderList();
      }
    });
    overlay.addEventListener('change', function(ev: any) {
      if (ev.target && ev.target.classList && ev.target.classList.contains('wd-num-slider')) {   // released
        dragging = false;
        if (stale) { stale = false; renderLive(); } else { updateStatus(); }
      }
      if (ev.target && ev.target.classList && ev.target.classList.contains('wd-num-val')) { renderDetail(); }   // shows the clamped number
      if (ev.target && ev.target.classList && ev.target.classList.contains('wd-gfx-val')) {   // shows the number as stored
        const k = ev.target.getAttribute('data-row');
        // a graph's Max / Min: only this field, no rebuild, so the tap that left it still lands in the next one
        if (k === 'gpmax' || k === 'gpmin') { ev.target.value = graphEndText(cleanGraph(row.sel.graph, true), ev.target.getAttribute('data-field')); }
        else { renderDetail(); }
      }
      if (ev.target && ev.target.classList && ev.target.classList.contains('wd-htext-val')) { renderDetail(); }   // shows the cleaned, cut text
      if (ev.target && ev.target.classList && !ev.target.classList.contains('wd-search')) { liveSoon(); }   // a slider released, a field committed (never per input event)
    });
    return { close: close, overlay: overlay };
  }
  // END dialog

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
  // ticks over Min / Max, an end that is not fixed taken from an assumed 0..20 (at least one step wide) held within its bounds.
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
    const hi = typeof g.max === 'number' ? g.max : fvBounded(Math.max(20, tv), g.maxLo, g.maxHi);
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

  // BEGIN header_text
  const HEADER_MAX_BYTES = 16;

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
  function headerBytes(text: string): number[] {
    const out = encodeCut(codePoints(String(text)), HEADER_MAX_BYTES);
    while (out.length > 0 && out[out.length - 1] === 0x20) { out.pop(); }
    return out;
  }

  // The text joined from the parts (already in order; empty ones skipped), cut as headerBytes does.
  function composeHeader(texts: string[]): string {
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
  function nativeHeaderText(id: number, parts: string[]): string {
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
  function pluginHeaderPieces(sel: any, parts: string[]): { pre: string[]; which: string | null; post: string[] } {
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
      post.push(propName(sel.property) + (sel.property2 ? '/' + capital(humanize(sel.property2)) : ''));
    }
    return { pre: pre, which: which, post: post };
  }

  // The header text of a plugin row's selection (the sel the allocation reads, with its label snapshot).
  function pluginHeaderText(sel: any, parts: string[]): string {
    const p = pluginHeaderPieces(sel, parts);
    return composeHeader(p.pre.concat(p.which === null ? [] : [p.which], p.post));
  }
  // END header_text

  // Static widget options. KEEP IN SYNC with src/ts/widget_options.ts STATIC_WIDGETS
  // and src/c/widgets.h. Includes Empty(0) + Rotating(255) for the MAIN
  // select; member selects filter those two out (memberOptionsHtml).
  const STATIC_OPTIONS: { id: number; label: string }[] = [
    { id: 0, label: 'EMPTY' },
    { id: 255, label: '▦ Group' },
    { id: 35, label: 'TIME digital' },
    { id: 3, label: 'TIME alt time zone' },
    { id: 5, label: 'TIME seconds' },
    { id: 11, label: 'TIME swatch beats' },
    { id: 30, label: 'DATE wkday dd' },
    { id: 45, label: 'DATE wkday d' },
    { id: 31, label: 'DATE wkday d.m.' },
    { id: 53, label: 'DATE wkday m/d' },
    { id: 32, label: 'DATE wkday' },
    { id: 48, label: 'DATE dd wkday' },
    { id: 47, label: 'DATE d wkday' },
    { id: 26, label: 'DATE d.m.' },
    { id: 27, label: 'DATE dd.mm.' },
    { id: 28, label: 'DATE dd.mm' },
    { id: 29, label: 'DATE d.m.yyyy' },
    { id: 49, label: 'DATE m/d' },
    { id: 50, label: 'DATE mm/dd' },
    { id: 51, label: 'DATE m/d/yyyy' },
    { id: 33, label: 'DATE dd mon' },
    { id: 46, label: 'DATE d mon' },
    { id: 52, label: 'DATE mon d' },
    { id: 34, label: 'DATE yyyy-mm-dd' },
    { id: 6, label: 'DATE week number' },
    { id: 10, label: 'HEALTH steps' },
    { id: 21, label: 'HEALTH distance' },
    { id: 12, label: 'HEALTH heart rate' },
    { id: 9, label: 'SLEEP hours' },
    { id: 20, label: 'SLEEP deep hours' },
    { id: 24, label: 'SLEEP + deep hours' },
    { id: 25, label: 'SLEEP hours + deep bar' },
    { id: 2, label: 'BATTERY percentage' },
    { id: 38, label: 'MISC bluetooth' },
  ];

  // The list the inlined header_text block reads (same ids and labels as widget_options.ts STATIC_WIDGETS).
  const STATIC_WIDGETS = STATIC_OPTIONS;

  const INTERVAL_OPTIONS: { code: number; label: string }[] = [
    { code: 0, label: '5 s' },
    { code: 1, label: '10 s' },
    { code: 2, label: '30 s' },
    { code: 3, label: '1 min' },
    { code: 4, label: '2 min' },
    { code: 5, label: '5 min' },
  ];

  // The group types as the row summaries name them.
  const GROUP_LABELS: { [t: string]: string } = {
    rotate: '🔁 Take turns', vstack: '☰ Stacked', hstack: '⇄ Side by side', first: '⚠ Swap on alarm'
  };
  // The hstack delimiter presets (index = the payload's delimiter, widget_list_payload.ts DELIM_COUNT).
  const DELIM_OPTIONS: string[] = ['/  slash', '␣  space', '–  dash', '|  bar', '·  dot', ':  colon', ',  comma', '…  ellipsis'];
  const DELIM_CHARS: string[] = ['/', ' ', '–', '|', '·', ':', ',', '…'];
  // A sample of what the separator does to two values ("3/8").
  function delimSample(d: number): string { return '3' + (DELIM_CHARS[d] !== undefined ? DELIM_CHARS[d] : '/') + '8'; }

  // The native widget options as the picker lists them. KEEP IN SYNC with buildOptions() in
  // src/ts/widget_options.ts (tests/widget_options_sync.test.js compares them). The plugin
  // entries (Aika's electricity / crypto / currency sources included) come from the catalogue.
  function currentOptions(): { id: number; label: string }[] {
    return STATIC_OPTIONS.slice();
  }

  // Label for an id with no option: an id this page doesn't know.
  function missingLabel(id: number): string {
    return 'Unknown #' + id;
  }

  // The plugin catalogue (plugins_catalog.ts v2, JSON in the hidden PluginCatalog item), or
  // null when there is none (no plugin support / not built yet).
  let catRaw: any = null;
  let catParsed: any = null;
  function getCatalogue(): any {
    try {
      const store = (clayConfig && clayConfig.getItemByMessageKey) ? clayConfig.getItemByMessageKey('PluginCatalog') : null;
      const raw = store ? store.get() : '';
      if (raw !== catRaw) {
        catRaw = raw;
        let p: any = null;
        try { p = (typeof raw === 'string') ? JSON.parse(raw) : raw; } catch (e) { p = null; }
        catParsed = (p && Array.isArray(p.c)) ? p : null;
      }
    } catch (e) { /* not built yet */ }
    return catParsed;
  }
  // 1.x plugin selections (slot n = widget id 144+n) PKJS passes along for the migration.
  function legacySels(): any {
    const c = getCatalogue();
    return (c && Array.isArray(c.l)) ? c.l : null;
  }
  // The face preview's options (clock style, number format) for the dialog's Now line.
  function readFaceOpts(): any {
    function st(key: string, def: any): any {
      try {
        const it = clayConfig.getItemByMessageKey(key);
        const v = it ? it.get() : undefined;
        return (v === undefined || v === null || v === '') ? def : v;
      } catch (e) { return def; }
    }
    let h12 = false;
    try { h12 = !!new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12; } catch (e) { h12 = false; }
    return { hour12: h12, lang: parseInt(st('SettingLanguageID', 0), 10) || 0, decimalSeparator: st('SettingDecimalSep', '.'),
      altTzOffset: parseInt(st('SettingAltClockOffset', 0), 10) || 0, altName: String(st('SettingAltClockName', 'ALT')) };
  }
  // The global "Show units & headers when you wake the watch" setting: the dialog's "only on shake" rows hint while it is off.
  function revealSwitchOn(): boolean {
    try {
      const it = clayConfig.getItemByMessageKey('SettingRevealOnShake');
      return !!(it && it.get() === true);
    } catch (e) { return false; }
  }
  function firstMemberId(): number {
    const opts = currentOptions();
    for (let i = 0; i < opts.length; i++) {
      if (opts[i].id !== 0 && opts[i].id !== ROTATING) { return opts[i].id; }
    }
    return 2;   // Battery fallback
  }

  function intervalOptionsHtml(selected: number): string {
    let html = '';
    for (let i = 0; i < INTERVAL_OPTIONS.length; i++) {
      const o = INTERVAL_OPTIONS[i];
      html += '<option value="' + o.code + '"' + (o.code === selected ? ' selected' : '') + '>' + o.label + '</option>';
    }
    return html;
  }

  // ---- slot model: native {id,ident,font} | plugin {id:'p',sel,ident,font} |
  //      {rotating:true, interval, members:[entry]}

  // `e` with the stored alarm of `raw` when its reading is alarmable and the alarm is complete.
  function withAlarm(e: any, raw: any): any {
    const a = cleanAlarm(raw.alarm, alarmKind(e));
    if (a) { e.alarm = a; }
    const gr = e.id !== 0 && e.id !== ROTATING && isGraphRow(e);   // a graph row always carries its graph record (the watch needs it)
    const g = (e.id !== 0 && e.id !== ROTATING && (gfxCapable(e) || gr)) ? cleanGfx(raw.gfx, true, e.id === 'p') : null;   // the bar / graph
    if (g && (g.kind === 'graph') === gr) { e.gfx = g; } else if (gr) { e.gfx = { kind: 'graph' }; }
    if (typeof raw.ih === 'number') { e.ih = raw.ih; const ihc = cleanIh(e); if (ihc !== undefined) { e.ih = ihc; } else { delete e.ih; } }   // the Height of an icon alone (the default 25, or on a row that shows no icon alone: dropped)
    if (e.id !== 0 && e.id !== ROTATING) {   // the header (plain rows; the members of a group lose it below)
      const h = cleanHeader(raw.header, e.id === 'p');
      if (h) { e.header = h; }
      const rv = cleanReveal(raw.reveal, e);   // "only on shake": the unit shown / the header set
      if (rv) { e.reveal = rv; }
      const ut = cleanUnitText(raw.unitText);   // a custom unit (kept while Beside value is not Unit: it comes back with it; the payload ignores it then)
      if (ut !== '' && groupTypeOf(raw) === '') { e.unitText = ut; }
    }
    return e;
  }

  // Stored entry -> {id, ident, font} (older entries: hide -> 'none'). Accepts an entry
  // object or a legacy int (hide flag in 0x20; stored ids 33..57 can only be hidden ids
  // 1..25 there). 1.x plugin ids 144+n are migrated to plugin rows.
  function normEntry(raw: any): any {
    if (raw && typeof raw === 'object') {
      raw = migrateLegacyEntry(raw, legacySels());
      if (raw.id === 'p') {
        const sel = cleanSel(raw.sel);
        if (!sel) { return { id: 0, ident: 'icon', font: normFont(raw.font) }; }
        return withAlarm({ id: 'p', sel: sel, ident: normIdent(raw), font: normFont(raw.font) }, raw);
      }
      const id = parseInt(raw.id, 10) || 0;
      const ident = normIdent(raw);
      // The retired "BATTERY icon" (36) is now BATTERY percentage (2) in icon-only mode (the retired
      // weather ids were migrated to Weather plugin rows above).
      if (id === 36) { return { id: 2, ident: 'iconly', font: normFont(raw.font) }; }
      // The retired "Battery %" widget (39) is now battery (2) in unit mode.
      if (id === 39) { return { id: 2, ident: ident === 'none' ? 'none' : 'unit', font: normFont(raw.font) }; }
      return withAlarm({ id: id, ident: ident, font: normFont(raw.font) }, raw);
    }
    const v = parseInt(raw, 10) || 0;
    if (v > LEGACY_HIDE_FLAG && v <= (LEGACY_HIDE_FLAG | 25)) {
      return normEntry({ id: v - LEGACY_HIDE_FLAG, ident: 'none', font: FONT_DEFAULT });
    }
    if (v >= PLUGIN_BASE && v < PLUGIN_BASE + MAX_PLUGIN_SELECTIONS) {
      return normEntry({ id: v, ident: 'icon', font: FONT_DEFAULT });
    }
    return normEntry({ id: v, ident: 'icon', font: FONT_DEFAULT });
  }

  // One entry as stored: the identifier resolved, a plugin selection with a fresh label.
  function outEntry(e: any): any {
    if (e.id === 'p') {
      const sel = JSON.parse(JSON.stringify(e.sel));
      sel.label = selLabel(sel, getCatalogue());
      return withAlarm({ id: 'p', sel: sel, ident: resolveIdentOf(e, e.ident), font: e.font }, e);
    }
    return withAlarm({ id: e.id, ident: resolveIdentOf(e, e.ident), font: e.font }, e);
  }

  // A group member as stored: a plain row, or a fused hstack ({ group: 'hstack', delim?, members }, the only nesting; one that cannot be
  // fused is its first member). Alarm and header stay with the member; an hstack's members 1.. draw no header (only member 0's is drawn) but keep a stored one for the way back to another type.
  function normMember(raw: any, type: string, mi: number): any {
    if (raw && typeof raw === 'object' && groupTypeOf(raw) !== '') {
      const inner: any[] = [];
      const arr = migratedMembers(raw);
      for (let q = 0; q < arr.length && inner.length < MAX_MEMBERS; q++) {
        const e = normEntry(arr[q]);
        if (e.id !== 0 && e.id !== ROTATING) { inner.push(outEntry(e)); }
      }
      if (inner.length === 0) { return null; }
      const g: any = { group: 'hstack', members: inner };
      if (raw.delim) { g.delim = raw.delim; }
      if (inner.length === 1 || !fuseHstackRow(g)) { return normMember(inner[0], type, mi); }
      return g;
    }
    const e = normEntry(raw);
    if (e.id === 0 || e.id === ROTATING) { return null; }
    return outEntry(e);   // (an hstack's members 1.. keep a stored header, hidden: it is left out of the phone's payload, plugin_slots_alloc.ts)
  }
  // One stored slot object -> the slot (a plain row, or a group of at least 2 members), null when it holds nothing.
  function normSlot(raw: any): any {
    const type = groupTypeOf(raw);
    if (type === '') {
      const e = normEntry(raw);
      return e.id === ROTATING ? null : outEntry(e);
    }
    const mems: any[] = [];
    const arr = migratedMembers(raw);   // (an older group unit is the last member's custom unit now)
    for (let m = 0; m < arr.length && mems.length < MAX_MEMBERS; m++) {
      const e = normMember(arr[m], type, mems.length);
      if (e !== null) { mems.push(e); }
    }
    if (mems.length >= 2) {
      const iv = parseInt(raw.interval, 10);
      const g: any = { group: type, interval: (iv >= 0 && iv <= 5) ? iv : DEFAULT_INTERVAL, members: mems };
      const d = parseInt(raw.delim, 10);
      if (type === 'hstack' && d >= 1 && d <= 7) { g.delim = d; }
      return g;
    }
    return mems.length === 1 ? mems[0] : null;
  }

  // slot objects -> the component value (normalized slot objects).
  function slotsToValue(list: any[]): any[] {
    const out: any[] = [];
    for (let i = 0; i < list.length && out.length < MAX; i++) {
      const g = normSlot(list[i]);
      if (g !== null) { out.push(g); }
    }
    return out;
  }

  // stored value (slot objects, or an older flat marker-encoded int array) -> slot
  // objects (for rebuild). Retired/internal ids 1 and 4 are dropped.
  function valueToSlots(value: any[]): any[] {
    const result: any[] = [];
    let i = 0;
    while (i < value.length && result.length < MAX) {
      const el: any = value[i];
      if (el && typeof el === 'object') {
        i += 1;
        if (groupTypeOf(el) !== '') {
          const keep: any[] = [];
          const src = Array.isArray(el.members) ? el.members : [];
          for (let m = 0; m < src.length; m++) {
            const x = src[m];
            if (x && typeof x === 'object' && (x.id === 1 || x.id === 4)) { continue; }
            keep.push(x);
          }
          const g = normSlot({ group: groupTypeOf(el), interval: el.interval, delim: el.delim, unitText: el.unitText, members: keep });
          if (g !== null) { result.push(g); }
        } else {
          const e = normEntry(el);
          if (e.id !== 1 && e.id !== 4) { result.push(e); }
        }
        continue;
      }
      const head = parseInt(el, 10);
      if (head === ROTATING) {
        const count = parseInt(value[i + 1] as any, 10);
        const interval = parseInt(value[i + 2] as any, 10);
        if (isNaN(count) || isNaN(interval)) { break; }
        const members: any[] = [];
        for (let m = 0; m < count && m < MAX_MEMBERS; m++) {
          const raw = parseInt(value[i + 3 + m] as any, 10);
          if (!isNaN(raw)) {
            const e = normEntry(raw);
            if (e.id !== 1 && e.id !== 4) { members.push(e); }
          }
        }
        i = i + 3 + count;
        result.push({ group: 'rotate',
          interval: (interval >= 0 && interval <= 5) ? interval : DEFAULT_INTERVAL,
          members: members });
      } else {
        const e = normEntry(isNaN(head) ? 0 : head);
        if (e.id !== 1 && e.id !== 4) { result.push(e); }
        i += 1;
      }
    }
    return result;
  }

  // ---- rendering: the model (`slots`) is the source of truth; the DOM is redrawn from it.

  let slots: any[] = [];
  let lastHtml = '';

  function entryLabel(e: any, opts: { id: number; label: string }[], cat: any): string {
    if (e.id === 'p') { return selLabel(e.sel, cat); }
    for (let i = 0; i < opts.length; i++) { if (opts[i].id === e.id) { return opts[i].label; } }
    return missingLabel(e.id);
  }

  // The tappable summary: label, compact font, identifier label. `e` null = a rotating
  // group header (nothing but the label).
  function summaryHtml(label: string, e: any, hideAlarm?: boolean): string {
    let fnt = '<span class="wl-fnt wl-ph"></span>';
    let idt = '<span class="wl-idt wl-ph"></span>';
    if (e && hasFontRow(e)) {
      const sz = sizeOnlyRow(e);   // a size-only row (a graph) shows its Size ("2XL 25"), not a font name
      const shown = (e.font === FONT_DEFAULT) ? (sz ? FONT_SIZE_DEFAULT : cfgDefFont) : e.font;
      const ok = !isNaN(shown) && shown >= 0 && shown <= MAX_FONT;
      const txt = ok ? (sz ? sizeLabel(shown) : fontShort(shown)) : 'Aa';
      fnt = '<span class="wl-fnt' + (e.font === FONT_DEFAULT ? ' wl-def' : '') + '" title="' + (sz ? 'Size' : 'Font') +
        (ok ? ': ' + (sz ? sizeLabel(shown) : FONT_OPTIONS[shown]) : '') + '">' + esc(txt) + '</span>';
    }
    if (e && gfxBarIdent(e) !== '') {   // a bar has no font: its length x thickness stand there ("33×5")
      const ctr = facePos === 'center';
      const bl = barLen(e.gfx, ctr), bt = barThick(e.gfx, ctr);
      fnt = '<span class="wl-fnt" title="Length × thickness: ' + bl + ' × ' + bt + '">' + bl + '×' + bt + '</span>';
    }
    if (e && iconHeightRow(e)) {   // an icon alone has no font: its Height stands there ("25")
      const ih = iconHeightOf(e);
      fnt = '<span class="wl-fnt' + (cleanIh(e) === undefined ? ' wl-def' : '') + '" title="Height: ' + ih + '">' + ih + '</span>';
    }
    const bi = e ? gfxBarIdent(e) : '';
    const gi = e ? gfxGraphIdent(e) : '';
    if (gi !== '') {   // a line graph: the ∿ stands for the value
      idt = '<span class="wl-idt" data-ident="' + gi + '" title="' + (gi === 'unit' ? 'Graph + unit' : 'Graph') + '">' + (gi === 'unit' ? '∿U' : '∿') + '</span>';
    } else if (bi !== '') {   // a bar: the ▮ stands for the value
      idt = '<span class="wl-idt" data-ident="' + bi + '" title="' + (bi === 'icon' ? 'Bar + icon' : 'Bar') + '">' + (bi === 'icon' ? '▮I' : '▮') + '</span>';
    } else if (e && (identModesOf(e).length > 0 || (e.id === 'p' && e.sel.shape === 'i'))) {
      const m = identShown(e);
      const shk = m === 'unit' && revealUnitOffered(e) && !!(e.reveal && e.reveal.unit);   // the unit shows only on a shake: "Vu"
      idt = '<span class="wl-idt' + (m === 'none' ? ' wl-hidden' : '') + '" data-ident="' + m + '" title="' +
        IDENT_TITLE[m] + (shk ? ' (unit only when awake)' : '') + '">' + (shk ? 'Vu' : IDENT_GLYPH[m]) + '</span>';
    }
    const alm = (e && !hideAlarm) ? alarmSummary(e) : '';
    const hdr = e ? headerSummary(e) : '';
    fnt = '<span class="wl-hdr"' + (hdr !== '' ? ' title="Header' + (hdr === 'h' ? ' (only when awake)' : '') + '">' + hdr : '>') + '</span>' + fnt;
    return '<div class="wl-sum" role="button" tabindex="0" title="Change widget"><span class="wl-lbl">' +
      esc(label) + (alm !== '' ? ' <span class="wl-alm" title="Alarm">' + esc(alm) + '</span>' : '') + '</span>' + fnt + idt + '</div>';
  }

  // The label of a member: its row's, or for a fused hstack the readings it joins.
  function memberLabel(e: any, opts: any, cat: any): string {
    if (groupTypeOf(e) === '') { return entryLabel(e, opts, cat); }
    const names: string[] = [];
    for (let i = 0; i < e.members.length; i++) { names.push(entryLabel(e.members[i], opts, cat)); }
    return GROUP_LABELS.hstack + ': ' + names.join(' / ');
  }

  // What a member of a Swap on alarm group does: member 1 is the normal one, the others show while their alarm is on (a warning when
  // they have none: they would never show). {text, warn}; '' text = no role line.
  function memberRole(e: any, type: string, mi: number): any {
    if (type !== 'first' || groupTypeOf(e) !== '') { return { text: '', warn: false }; }
    if (mi === 0) { return { text: 'Normally shown', warn: false }; }
    const a = alarmSummary(e);
    if (a === '') { return { text: '⚠ No alarm — never shown', warn: true }; }
    return { text: 'On alarm ' + a, warn: false };
  }

  function memberHtml(e: any, opts: any, cat: any, mi: number, count: number, type: string): string {
    const nested = groupTypeOf(e) !== '';
    const role = memberRole(e, type, mi);
    return '<div class="wl-mem">' +
      (role.text !== '' ? '<div class="wl-mrole' + (role.warn ? ' wl-mwarn" role="button" tabindex="0" title="Set this member\'s alarm' : '') + '">' + esc(role.text) + '</div>' : '') +
      '<div class="wl-mmain">' + (nested ? '<div class="wl-nested" title="Two readings of one source in one member: remove it to change them">' +
        '<span class="wl-lbl">' + esc(memberLabel(e, opts, cat)) + '</span></div>' : summaryHtml(entryLabel(e, opts, cat), e, type === 'first' && mi > 0)) +
      '<button type="button" class="wl-mup" title="Move member up"' + (mi === 0 ? ' disabled' : '') + '>&#9650;</button>' +
      '<button type="button" class="wl-mdown" title="Move member down"' + (mi === count - 1 ? ' disabled' : '') + '>&#9660;</button>' +
      '<button type="button" class="wl-mdel" title="Remove member">&#10005;</button>' +
      '</div></div>';
  }

  // The options of a group (its type is changed from the summary button): what that type has (an interval for take turns / swap on alarm, the
  // separator for side by side), the members, "+ Add member (n/6)" and Ungroup.
  function groupHtml(slot: any, opts: any, cat: any): string {
    const type = groupTypeOf(slot);
    const members: any[] = Array.isArray(slot.members) ? slot.members : [];
    let mem = '';
    for (let i = 0; i < members.length; i++) { mem += memberHtml(members[i], opts, cat, i, members.length, type); }
    let html = '<div class="wl-group">';
    if (type === 'rotate' || type === 'first') {
      const iv = (typeof slot.interval === 'number') ? slot.interval : DEFAULT_INTERVAL;
      html += '<div class="wl-introw"><span class="wl-intlbl">' + (type === 'first' ? 'Rotate every' : 'Every') + '</span>' +
        '<select class="wl-int">' + intervalOptionsHtml(iv) + '</select><span class="wl-dph"></span></div>';
    } else if (type === 'hstack') {
      const d = (typeof slot.delim === 'number') ? slot.delim : 0;
      let dopts = '';
      for (let i = 0; i < DELIM_OPTIONS.length; i++) { dopts += '<option value="' + i + '"' + (i === d ? ' selected' : '') + '>' + esc(DELIM_OPTIONS[i]) + '</option>'; }
      html += '<div class="wl-introw"><span class="wl-intlbl">Separator</span><select class="wl-delim">' + dopts + '</select>' +
        '<span class="wl-dsample" title="Sample">' + esc(delimSample(d)) + '</span></div>';
    }
    return html + '<div class="wl-mems">' + mem + '</div>' +
      '<div class="wl-gbtns"><button type="button" class="wl-madd"' + (members.length >= MAX_MEMBERS ? ' disabled' : '') + '>+ Add member (' + members.length + '/' + MAX_MEMBERS + ')</button>' +
      '<button type="button" class="wl-ungroup" title="Keep the first member as a plain widget">Ungroup</button></div>' +
      '</div>';
  }

  function slotLabel(slot: any, opts: any, cat: any): string {
    const t = groupTypeOf(slot);
    return t !== '' ? GROUP_LABELS[t] : entryLabel(slot, opts, cat);
  }

  function rowHtml(slot: any, opts: any, cat: any): string {
    const isRot = groupTypeOf(slot) !== '';
    let html = '<div class="wl-row">' +
      '<div class="wl-main">' +
      (isRot ? summaryHtml(slotLabel(slot, opts, cat), null) : summaryHtml(entryLabel(slot, opts, cat), slot)) +
      '<button type="button" class="wl-up" title="Move up">&#9650;</button>' +
      '<button type="button" class="wl-down" title="Move down">&#9660;</button>' +
      '<button type="button" class="wl-del" title="Remove">&#10005;</button>' +
      '</div>';
    if (isRot) { html += groupHtml(slot, opts, cat); }
    return html + '</div>';
  }

  // Face mode: tell the face to redraw (every change, rebuild and catalogue arrival ends in draw()).
  function notifyFace(): void {
    for (let i = 0; i < changeListeners.length; i++) {
      try { changeListeners[i](); } catch (e) { /* a broken listener must not block the others */ }
    }
  }

  function draw(): void {
    dropStaleSnack();
    if (faceMode) { notifyFace(); return; }
    const list = root.querySelector('.wl-list') as HTMLElement;
    const opts = currentOptions();
    const cat = getCatalogue();
    let html = '';
    for (let i = 0; i < slots.length && i < MAX; i++) { html += rowHtml(slots[i], opts, cat); }
    if (html !== lastHtml) { list.innerHTML = html; lastHtml = html; }
    updateButtons();
  }

  function renderSlots(next: any[]): void {
    slots = next;
    draw();
  }

  function updateButtons(): void {
    const rows = root.querySelectorAll('.wl-row');
    for (let i = 0; i < rows.length; i++) {
      const up = rows[i].querySelector('.wl-up') as HTMLButtonElement;
      const down = rows[i].querySelector('.wl-down') as HTMLButtonElement;
      up.disabled = (i === 0);
      down.disabled = (i === rows.length - 1);
      // A single-slot list (a one-row list) has nothing to reorder.
      up.style.display = down.style.display = (MAX === 1) ? 'none' : '';
      // Member delete is never disabled: deleting the 2nd-to-last member collapses the
      // whole group to a plain widget (a rotating group with 1 member == a plain widget),
      // so a group in the DOM always has >= 2 members. See the wl-mdel handler.
    }
    const add = root.querySelector('.wl-add') as HTMLButtonElement;
    if (add) { add.style.display = (rows.length >= MAX) ? 'none' : ''; }
  }

  // expose for the manipulator (set runs after initialize)
  self._wlGetValue = function(): any[] { return slotsToValue(slots); };
  self._wlRebuild = function(value: any[]): void { renderSlots(valueToSlots(value)); };

  function rowIndexOf(node: Node | null): number {
    const rows = root.querySelectorAll('.wl-row');
    for (let i = 0; i < rows.length; i++) { if (rows[i] === node) { return i; } }
    return -1;
  }
  function topRowOf(el: HTMLElement): HTMLElement | null {
    let n: HTMLElement | null = el;
    while (n && n !== root) { if (n.classList && n.classList.contains('wl-row')) { return n; } n = n.parentNode as HTMLElement; }
    return null;
  }

  // ---- the picker dialog

  // The distinct plugin selections used outside the edited entry (this list with the entry
  // blanked, plus the other widgetList components), for the 32-selection limit.
  function otherSels(idx: number, mi: number): any[] {
    const own = JSON.parse(JSON.stringify(slots));
    if (mi >= 0) { own[idx].members[mi] = { id: 0 }; } else { own[idx] = { id: 0 }; }
    return selsOf(own);
  }
  // The bars drawn elsewhere on the page (this row excluded): the watch's table holds 16 in all.
  function otherBars(idx: number, mi: number): number {
    const own = JSON.parse(JSON.stringify(slots));
    if (mi >= 0) { own[idx].members[mi] = { id: 0 }; } else { own[idx] = { id: 0 }; }
    let n = countBars(own);
    try {
      const items = (clayConfig && clayConfig.getItemsByType) ? clayConfig.getItemsByType('widgetList') : [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].$element && items[i].$element[0] === root) { continue; }
        n += countBars(items[i].get());
      }
    } catch (e) { /* only this list */ }
    return n;
  }
  // The distinct plugin selections of this list (`own`, the slots to count) and the other lists of the page.
  function selsOf(own: any[]): any[] {
    const lists: any[] = [own];
    const defs: number[] = [cfgDefFont];   // each list's default font: it fixes the icon size (selection identity)
    try {
      const items = (clayConfig && clayConfig.getItemsByType) ? clayConfig.getItemsByType('widgetList') : [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].$element && items[i].$element[0] === root) { continue; }
        lists.push(items[i].get());
        defs.push(parseInt(items[i].config && items[i].config.defaultFont, 10));
      }
    } catch (e) { /* only this list */ }
    return collectSels(lists, defs);
  }

  function openFor(sumEl: HTMLElement): void {
    const rowEl = topRowOf(sumEl);
    const idx = rowEl ? rowIndexOf(rowEl) : -1;
    if (idx === -1 || !slots[idx]) { return; }
    openAt(idx, memberIndexOf(sumEl));
  }

  // The index of the member row a summary / button sits in (-1: not in a member row).
  function memberIndexOf(el: HTMLElement): number {
    const memEl = el.closest('.wl-mem') as HTMLElement;
    if (!memEl) { return -1; }
    const mems = (memEl.parentNode as HTMLElement).querySelectorAll('.wl-mem');
    for (let k = 0; k < mems.length; k++) { if (mems[k] === memEl) { return k; } }
    return -1;
  }

  // The current text of every reading of a plugin item, for the dialog's Reading dropdown: asked of the phone app over the live
  // channel (plugin_readings.ts answers { ok, readings: { instanceId: { property: text } }, count }), kept for the page session
  // (shared by the three lists). Without Pebble.sendMessage, or when the phone gives nothing, `done` is never called.
  // The series' step and length from a readings answer into the catalogue item (`sm`: step, length and the past points), for the Window and Start rows (until now known
  // only after a widget had read the series). Each list keeps its own parsed catalogue, so a cached answer applies it again.
  function applySeries(it: any, ser: any): void {
    if (!it || !ser || typeof ser !== 'object') { return; }
    Object.keys(ser).forEach(function(prop: string) {
      const m = ser[prop];
      if (!Array.isArray(m) || typeof m[0] !== 'number' || typeof m[1] !== 'number') { return; }
      if (m[0] === 0) {   // no time axis (plugin_readings.ts seriesShapes)
        if (!it.sm || typeof it.sm !== 'object') { it.sm = {}; }
        it.sm[prop] = [0, m[1]];
      } else if (it.sm && it.sm[prop] && it.sm[prop][0] === 0 && !(m[1] > 0)) {
        delete it.sm[prop];   // it has a time axis now, with no points to size a window by
      } else if (m[0] > 0 && m[1] > 0) {
        if (!it.sm || typeof it.sm !== 'object') { it.sm = {}; }
        // the third number: the points already past when the phone read it (the Start row's range)
        it.sm[prop] = (typeof m[2] === 'number' && m[2] > 0) ? [m[0], m[1], Math.floor(m[2])] : [m[0], m[1]];
      }
    });
  }
  function fetchReadings(plugin: string, category: string, item: string, done: (map: any, count?: any) => void): void {
    const w: any = (typeof window !== 'undefined') ? window : null;
    if (!w) { return; }
    const st: any = w.__aikaReadings || (w.__aikaReadings = { done: {}, wait: {}, series: {} });
    if (!st.series) { st.series = {}; }
    if (!st.count) { st.count = {}; }
    const key = plugin + '|' + category + '|' + item;
    if (st.done[key]) { applySeries(findItem(getCatalogue(), plugin, category, item), st.series[key]); done(st.done[key], st.count[key]); return; }
    if (st.wait[key]) { st.wait[key].push(done); return; }
    const P: any = w.Pebble;
    const it = findItem(getCatalogue(), plugin, category, item);
    if (!P || typeof P.sendMessage !== 'function' || !it || !Array.isArray(it.s)) { return; }
    const props: string[] = [];
    for (let i = 0; i < it.s.length; i++) { props.push(it.s[i][0]); }
    st.wait[key] = [done];
    let pending: any;
    try { pending = P.sendMessage('pkjs', { type: 'aikaReadings', plugin: plugin, category: category, item: item, properties: props }); }
    catch (e) { delete st.wait[key]; return; }
    Promise.resolve(pending).then(function(reply: any) {
      const cbs = st.wait[key] || [];
      delete st.wait[key];
      if (!reply || reply.ok !== true || !reply.readings || typeof reply.readings !== 'object') { return; }
      st.done[key] = reply.readings;
      st.series[key] = reply.series;
      st.count[key] = (typeof reply.count === 'number') ? reply.count : undefined;   // the instance count (the Count reading)
      applySeries(findItem(getCatalogue(), plugin, category, item), reply.series);
      for (let i = 0; i < cbs.length; i++) { try { cbs[i](reply.readings, st.count[key]); } catch (e) { /* the dialog is gone */ } }
    }, function() { delete st.wait[key]; });
  }

  // The bytes the slots take in the payload (widget_list_payload.ts packedSlots): 2 a plain slot, 3 + 2 n a group of n members.
  function listBytesOf(list: any[]): number {
    let n = 0;
    for (let i = 0; i < list.length; i++) { n += groupTypeOf(list[i]) !== '' ? 3 + 2 * list[i].members.length : 2; }
    return n;
  }
  // '' while `extra` more bytes fit the list and the row count, else the message to show.
  function fullMessage(extra: number, rowsToAdd: number): string {
    if (slots.length + rowsToAdd > MAX) { return 'This list holds at most ' + MAX + ' widgets.'; }
    const used = listBytesOf(slots);
    if (used + extra > MAX_LIST_BYTES) {
      return 'This list is full: the watch holds ' + MAX_LIST_BYTES + ' bytes a list (a widget takes 2, a group 3 + 2 for each member; now ' + used +
        ' used, this needs ' + extra + ' more). Remove a widget or a member first.';
    }
    return '';
  }

  // Open the picker dialog for slot idx (member mi of a group; -1 = the slot itself).
  function openAt(idx: number, mi: number): void {
    if (!slots[idx]) { return; }
    const gt = groupTypeOf(slots[idx]);
    if (mi >= 0 && !(gt !== '' && slots[idx].members[mi])) { return; }
    let current: any;
    if (mi >= 0) { current = slots[idx].members[mi]; }
    else if (gt !== '') { current = { id: ROTATING, ident: 'icon', font: FONT_DEFAULT, group: gt }; }
    else { current = slots[idx]; }
    if (!current || (mi >= 0 && groupTypeOf(current) !== '')) { return; }   // a fused hstack member is edited by removing it
    if (root.ownerDocument.querySelector('.wd-overlay')) { return; }
    const before = JSON.parse(JSON.stringify(slots));   // the list as the dialog opened: Cancel puts it back after a live preview
    openWidgetDialog(root.ownerDocument, {
      title: mi >= 0 ? GROUP_TYPE_LABEL[gt] + ' · member ' + (mi + 1) : (facePos === 'left' ? 'Left' : (facePos === 'right' ? 'Right' : 'Center')) + ' · ' + (idx + 1),
      natives: currentOptions(),
      catalogue: getCatalogue(),
      top: mi < 0,
      groupType: mi >= 0 ? gt : '',
      memberIndex: mi,
      current: (mi < 0 && gt !== '') ? current : normEntry(current),   // the group's row (id ROTATING, its stored type) is built above: normEntry would read it as an Empty widget and lose the type
      defaultFont: cfgDefFont,
      othersSels: otherSels(idx, mi),
      othersBars: otherBars(idx, mi),
      column: facePos,
      revealOn: revealSwitchOn(),
      faceValueOf: function(r: any) {
        const o = readFaceOpts();
        o.defaultFont = cfgDefFont;
        return faceValue(r, new Date(), o, getCatalogue());
      },
      fetchReadings: fetchReadings,
      onDone: function(r: any) { applyRow(idx, mi, r); },
      onLive: function(r: any) { applyRow(idx, mi, r); flushLive(); },   // the draft as Done would apply it: the page sends it to the watch at once
      onCancel: function() { setSlots(before); flushLive(); },           // ... and Cancel's restored list likewise
      onGroupWith: function(r: any, type: string) { groupWith(idx, r, type); },
      canGroupWith: function(r: any, type: string) { return canGroupWith(idx, r, type); },
    });
  }

  // Ask the page to send its settings to the watch now instead of after its own debounce (config_clay_custom.ts startLive).
  function flushLive(): void {
    const w = root.ownerDocument.defaultView;
    try { if (w && typeof w.Event === 'function') { root.ownerDocument.dispatchEvent(new w.Event('aikaLiveFlush')); } } catch (e) { /* no page to tell */ }
  }

  function newMember(): any {
    const m: any = { id: firstMemberId(), ident: 'icon', font: FONT_DEFAULT };
    m.ident = defaultIdentOf(m);
    return m;
  }

  // A group of `type` made of `cur` (a plain widget, or Empty: two default members) and a second member; a refusal message (string) when
  // the list or the plugin slots have no room for it. Nothing changes.
  function newGroupFrom(idx: number, cur: any, type: string): any {
    const plain = !!cur && cur.id !== 0 && cur.id !== ROTATING && groupTypeOf(cur) === '';
    const first = plain ? normEntry(cur) : newMember();
    const second = plain ? memberCopy(first, type, [first], getCatalogue()) : newMember();
    const slot: any = { group: type, interval: DEFAULT_INTERVAL, members: [first, normEntry(second)] };
    const was = groupTypeOf(slots[idx]) !== '' ? 3 + 2 * slots[idx].members.length : 2;
    const full = fullMessage(7 - was, 0);
    if (full !== '') { return full; }
    const own = JSON.parse(JSON.stringify(slots));
    own[idx] = slot;
    if (selsOf(own).length > MAX_PLUGIN_SELECTIONS) {
      return 'At most ' + MAX_PLUGIN_SELECTIONS + ' different plugin readings fit in the lists; remove one first.';
    }
    return slot;
  }
  // Group with…: why the widget (a copy of row `r` of slot idx) cannot become member 1 of a group of `type` ('' = it can).
  function canGroupWith(idx: number, r: any, type: string): string {
    if (!slots[idx] || groupTypeOf(slots[idx]) !== '' || GROUP_TYPES.indexOf(type) === -1) { return 'This widget cannot be grouped.'; }
    const g = newGroupFrom(idx, r, type);
    return typeof g === 'string' ? g : '';
  }
  // Group with…: slot idx becomes the group (the widget as member 1 with the dialog's settings, a second member after it); Swap on alarm
  // goes on to member 2's dialog to set its alarm.
  function groupWith(idx: number, r: any, type: string): void {
    if (canGroupWith(idx, r, type) !== '') { return; }
    const g = newGroupFrom(idx, r, type);
    slots[idx] = g;
    fullNote = '';
    draw(); self.trigger('change');
    if (type === 'first') { openAt(idx, 1); }
  }

  function applyRow(idx: number, mi: number, r: any): void {
    if (!slots[idx]) { return; }
    const gt = groupTypeOf(slots[idx]);
    if (mi >= 0) {
      if (gt !== '' && slots[idx].members[mi]) {
        const m = normEntry(r);
        slots[idx].members[mi] = m;
      }
    } else if (r.id === ROTATING) {
      const type = (GROUP_TYPES.indexOf(r.group) !== -1) ? r.group : 'rotate';
      if (gt !== '') {
        slots[idx].group = type;
        if (type !== 'hstack') { delete slots[idx].delim; }
      } else {
        // a plain widget becomes the group's first member (with a copy beside it); an Empty slot starts with two default members
        const cur = slots[idx];
        const g = newGroupFrom(idx, cur, type);
        if (typeof g === 'string') { noteFull(g); return; }
        slots[idx] = g;
      }
    } else {
      slots[idx] = normEntry(r);
    }
    draw();
    self.trigger('change');
  }

  // The message of the last refused add (the face shows it under the stage); '' = none.
  let fullNote = '';
  function noteFull(msg: string): void { fullNote = msg; notifyFace(); }

  // ---- the undo snackbar: one for the page (window.__aikaSnack), shared by the three lists and the face. An action that removes
  //      or moves rows snapshots the affected lists first and shows "message · Undo" for a few seconds; Undo hands the
  //      snapshots back through setSlots. A new action replaces it, and so does any other edit of an affected list (a stale undo would
  //      overwrite it).
  const SNACK_MS = 6000;
  const listKey = faceMode ? facePos : 'list' + String(Math.random());
  function snackWin(): any { return root.ownerDocument.defaultView; }
  function hideSnack(): void {
    const w = snackWin();
    const st = w ? w.__aikaSnack : null;
    if (!st) { return; }
    w.__aikaSnack = null;
    if (st.timer) { w.clearTimeout(st.timer); }
    if (st.el && st.el.parentNode) { st.el.parentNode.removeChild(st.el); }
  }
  // `poss` = the face positions the action changed (null / absent = this list only); `restore` puts everything back.
  function showSnack(msg: string, restore: () => void, poss?: string[] | null): void {
    const w = snackWin();
    if (!w) { return; }
    hideSnack();
    const after: any = {};
    if (poss && faceMode) {
      for (let i = 0; i < poss.length; i++) {
        const api = w.__aikaWl ? w.__aikaWl[poss[i]] : null;
        if (api) { after[poss[i]] = JSON.stringify(api.slots()); }
      }
    } else { after[listKey] = JSON.stringify(slots); }
    const el = root.ownerDocument.createElement('div');
    el.className = 'aika-snack';
    el.setAttribute('role', 'status');
    el.innerHTML = '<span class="aika-snack-msg">' + esc(msg) + '</span><button type="button" class="aika-snack-undo">Undo</button>';
    (el.querySelector('.aika-snack-undo') as HTMLElement).addEventListener('click', function() {
      hideSnack();
      restore();
    });
    root.ownerDocument.body.appendChild(el);
    w.__aikaSnack = { el: el, after: after, timer: w.setTimeout(hideSnack, SNACK_MS) };
  }
  // draw() calls this: the snackbar goes when this list no longer is as the action left it.
  function dropStaleSnack(): void {
    const w = snackWin();
    const st = w ? w.__aikaSnack : null;
    if (st && st.after[listKey] !== undefined && st.after[listKey] !== JSON.stringify(slots)) { hideSnack(); }
  }
  // Run `act` on this list and offer to undo it.
  function withUndo(msg: string, act: () => void): void {
    const before = JSON.parse(JSON.stringify(slots));
    act();
    if (JSON.stringify(before) === JSON.stringify(slots)) { return; }
    showSnack(msg, function() { setSlots(before); }, faceMode ? [facePos] : null);
  }
  // Replace the rows (an undo): one change for the list.
  function setSlots(arr: any[]): void {
    slots = JSON.parse(JSON.stringify(Array.isArray(arr) ? arr : [])).slice(0, MAX);
    fullNote = '';
    draw(); self.trigger('change');
  }

  // ---- list operations (the row buttons and the face registry both end here; each one redraws and
  //      triggers the Clay change exactly once)

  function addSlot(): number {
    const msg = fullMessage(2, 1);
    if (msg !== '') { noteFull(msg); return -1; }
    fullNote = '';
    slots.push({ id: 0, ident: 'icon', font: FONT_DEFAULT });
    draw(); self.trigger('change');
    return slots.length - 1;
  }
  function removeSlot(idx: number): void {
    if (!slots[idx]) { return; }
    fullNote = '';
    slots.splice(idx, 1); draw(); self.trigger('change');
  }
  // Swap slot idx with its neighbour (delta -1 / +1); returns the new index (idx when it cannot move).
  function moveSlot(idx: number, delta: number): number {
    const to = idx + delta;
    if (!slots[idx] || to < 0 || to >= slots.length || (delta !== -1 && delta !== 1)) { return idx; }
    const t = slots[idx]; slots[idx] = slots[to]; slots[to] = t;
    draw(); self.trigger('change');
    return to;
  }
  // Move between columns (the face's ◀ ▶): why this list cannot take `slot` (a copy of row fromIdx of the list at fromPos) now, '' = it can.
  // The rows, the 64 bytes and the 32 plugin selections are checked as the three lists would be after the move: an icon / image
  // selection depends on its column's default font (selKey carries the bitmap size), so the move can add a distinct selection.
  function acceptMessage(slot: any, fromPos: string, fromIdx: number): string {
    if (!slot || typeof slot !== 'object') { return 'Nothing to move.'; }
    const msg = fullMessage(groupTypeOf(slot) !== '' ? 3 + 2 * slot.members.length : 2, 1);
    if (msg !== '') { return msg; }
    const w = snackWin();
    const reg = (w && w.__aikaWl) ? w.__aikaWl : {};
    const lists: any[] = [];
    const defs: number[] = [];
    const order = ['left', 'right', 'center'];
    for (let i = 0; i < order.length; i++) {
      const pos = order[i];
      let arr: any[];
      let def: number;
      if (pos === facePos) { arr = JSON.parse(JSON.stringify(slots)); arr.push(JSON.parse(JSON.stringify(slot))); def = cfgDefFont; }
      else if (reg[pos]) {
        arr = reg[pos].slots();
        if (pos === fromPos && fromIdx >= 0 && fromIdx < arr.length) { arr.splice(fromIdx, 1); }
        def = reg[pos].defaultFont;
      } else { continue; }
      lists.push(arr); defs.push(def);
    }
    if (collectSels(lists, defs).length > MAX_PLUGIN_SELECTIONS) {
      return 'At most ' + MAX_PLUGIN_SELECTIONS + ' different plugin readings fit in the lists; remove one first.';
    }
    return '';
  }
  // Insert a copy of `slot` at index `at` (at most the length); the rows below move down. Returns the index, -1 when the list is full.
  function insertSlot(at: number, slot: any): number {
    if (!slot || typeof slot !== 'object' || slots.length >= MAX) { return -1; }
    const i = (at >= 0 && at < slots.length) ? at : slots.length;
    fullNote = '';
    slots.splice(i, 0, JSON.parse(JSON.stringify(slot)));
    draw(); self.trigger('change');
    return i;
  }
  function addMemberTo(idx: number): void {
    const s = slots[idx];
    if (!s || groupTypeOf(s) === '' || s.members.length >= MAX_MEMBERS) { return; }
    const msg = fullMessage(2, 0);
    if (msg !== '') { noteFull(msg); return; }
    fullNote = '';
    const prev = s.members[s.members.length - 1];
    const src = groupTypeOf(prev) !== '' ? prev.members[prev.members.length - 1] : prev;   // (a fused hstack: its last reading)
    const m = memberCopy(normEntry(src), s.group, s.members, getCatalogue());
    const own = JSON.parse(JSON.stringify(slots));
    own[idx].members.push(m);
    if (selsOf(own).length > MAX_PLUGIN_SELECTIONS) { noteFull('At most ' + MAX_PLUGIN_SELECTIONS + ' different plugin readings fit in the lists; remove one first.'); return; }
    s.members.push(normEntry(m)); draw(); self.trigger('change');
  }
  function removeMemberAt(idx: number, mi: number): void {
    const s = slots[idx];
    if (s && groupTypeOf(s) !== '' && s.members.length >= 2 && mi >= 0 && mi < s.members.length) {
      withUndo(s.members.length === 2 ? 'Member removed · the group is a plain widget again' : 'Member removed', function() { removeMemberNow(idx, mi); });
    }
  }
  function removeMemberNow(idx: number, mi: number): void {
    const s = slots[idx];
    s.members.splice(mi, 1);
    // A group with a single member is identical to a plain widget, so
    // collapse the row to a plain slot (mirrors slotsToValue / the C sanitizer)
    // rather than leaving a lone member with a disabled delete button.
    if (s.members.length === 1) {
      slots[idx] = groupTypeOf(s.members[0]) !== '' ? s.members[0].members[0] : normEntry(s.members[0]);
    }
    fullNote = '';
    draw(); self.trigger('change');
  }
  // Move member mi of group idx by delta (-1 / +1); returns whether it moved.
  function moveMemberAt(idx: number, mi: number, delta: number): boolean {
    const s = slots[idx];
    const to = mi + delta;
    if (!s || groupTypeOf(s) === '' || mi < 0 || to < 0 || to >= s.members.length || (delta !== -1 && delta !== 1)) { return false; }
    const t = s.members[mi]; s.members[mi] = s.members[to]; s.members[to] = t;
    draw(); self.trigger('change');
    return true;
  }
  function setIntervalOf(idx: number, code: any): void {
    if (slots[idx] && groupTypeOf(slots[idx]) !== '') {
      // NOTE: code 0 (5 s) is a VALID interval but falsy in JS: no `parseInt() || DEFAULT`.
      const ivCode = parseInt(code, 10);
      slots[idx].interval = (ivCode >= 0 && ivCode <= 5) ? ivCode : DEFAULT_INTERVAL;
    }
    self.trigger('change');
  }
  // Another type for the group at idx; its members stay (a header an hstack does not draw is kept, hidden, for the way back; the
  // separator is only an hstack's).
  function setGroupType(idx: number, type: any): void {
    const s = slots[idx];
    if (!s || groupTypeOf(s) === '' || GROUP_TYPES.indexOf(type) === -1) { return; }
    s.group = type;
    if (type !== 'hstack') { delete s.delim; }
    draw(); self.trigger('change');
  }
  // Ungroup: member 1 stays in the slot as a plain widget, the other members go (with an undo).
  function ungroup(idx: number): void {
    const s = slots[idx];
    if (!s || groupTypeOf(s) === '' || !s.members.length) { return; }
    withUndo('Ungrouped · member 1 stays', function() {
      const first = s.members[0];
      slots[idx] = groupTypeOf(first) !== '' ? normEntry(first.members[0]) : normEntry(first);
      fullNote = '';
      draw(); self.trigger('change');
    });
  }
  function setDelimOf(idx: number, value: any): void {
    const s = slots[idx];
    if (!s || groupTypeOf(s) !== 'hstack') { return; }
    const d = parseInt(value, 10);
    if (d >= 1 && d <= 7) { s.delim = d; } else { delete s.delim; }
    draw(); self.trigger('change');
  }
  root.addEventListener('click', function(ev: Event) {
    let target = ev.target as HTMLElement;
    if (!target) { return; }
    const sum = target.closest ? (target.closest('.wl-sum, .wl-mwarn') as HTMLElement) : null;
    if (sum) { openFor(sum); return; }
    if (target.tagName !== 'BUTTON') {
      target = target.closest ? (target.closest('button') as HTMLElement) : null as any;
    }
    if (!target) { return; }

    if (target.classList.contains('wl-add')) {
      if (addSlot() !== -1) {
        const sums = root.querySelectorAll('.wl-row .wl-main .wl-sum');
        if (sums.length) { openFor(sums[sums.length - 1] as HTMLElement); }
      }
      return;
    }

    const row = topRowOf(target);
    if (!row) { return; }
    const idx = rowIndexOf(row);
    if (idx === -1) { return; }

    if (target.classList.contains('wl-del')) {
      withUndo('Widget removed', function() { removeSlot(idx); });
    } else if (target.classList.contains('wl-up') && idx > 0) {
      moveSlot(idx, -1);
    } else if (target.classList.contains('wl-down') && idx < slots.length - 1) {
      moveSlot(idx, 1);
    } else if (target.classList.contains('wl-madd')) {
      addMemberTo(idx);
    } else if (target.classList.contains('wl-ungroup')) {
      ungroup(idx);
    } else if (target.classList.contains('wl-mdel')) {
      removeMemberAt(idx, memberIndexOf(target));
    } else if (target.classList.contains('wl-mup')) {
      moveMemberAt(idx, memberIndexOf(target), -1);
    } else if (target.classList.contains('wl-mdown')) {
      moveMemberAt(idx, memberIndexOf(target), 1);
    }
  });

  root.addEventListener('keydown', function(ev: Event) {
    const k = (ev as KeyboardEvent).key;
    const t = ev.target as HTMLElement;
    if ((k === 'Enter' || k === ' ') && t && t.classList && (t.classList.contains('wl-sum') || t.classList.contains('wl-mwarn'))) {
      ev.preventDefault();
      openFor(t);
    }
  });

  root.addEventListener('change', function(ev: Event) {
    const t = ev.target as HTMLSelectElement;
    if (!t || t.tagName !== 'SELECT') { return; }
    const row = topRowOf(t);
    const idx = row ? rowIndexOf(row) : -1;
    if (t.classList.contains('wl-delim')) { if (idx !== -1) { setDelimOf(idx, t.value); } return; }
    if (!t.classList.contains('wl-int')) { return; }
    if (idx !== -1) { setIntervalOf(idx, t.value); }
    else { self.trigger('change'); }
  });

  // ---- face registry (face mode): the widgetFace component draws the widgets and calls these.
  // `slots()` is a copy; every mutating call redraws, triggers the Clay change and notifies onChange().

  // The text of the header of a plain row as the watch shows it (live "Which" name from the catalogue), '' = none.
  function headerTextOf(e: any): string {
    if (!e || e.id === 0 || e.id === ROTATING) { return ''; }
    const h = cleanHeader(e.header, e.id === 'p');
    if (!h) { return ''; }
    if (h.text !== undefined) { return composeHeader([h.text]); }   // a custom text: as typed
    if (e.id !== 'p') { return nativeHeaderText(e.id, h.parts); }
    if (h.reading !== undefined) { return composeHeader([propName(h.reading)]); }   // the preview names the reading (the live value is the phone's)
    const sel = JSON.parse(JSON.stringify(e.sel));
    sel.label = selLabel(sel, getCatalogue());
    return pluginHeaderText(sel, h.parts);
  }

  // Render the one-slot panel (the tappable summary, and a rotating group's interval + members) into `el`
  // and wire it: the same markup and classes as a row of the normal list. `buttons` (the face's ▲ ▼ ✕, optional) is
  // put on the summary's line; their clicks bubble up to the caller.
  function renderPanel(idx: number, el: HTMLElement, buttons?: string): void {
    const slot = slots[idx];
    if (!slot) { el.innerHTML = ''; return; }
    const opts = currentOptions();
    const cat = getCatalogue();
    const isRot = groupTypeOf(slot) !== '';
    let html = '<div class="wl-row"><div class="wl-main">' +
      (isRot ? summaryHtml(slotLabel(slot, opts, cat), null) : summaryHtml(entryLabel(slot, opts, cat), slot)) + (typeof buttons === 'string' ? buttons : '') + '</div>';
    if (isRot) { html += groupHtml(slot, opts, cat); }
    el.innerHTML = html + '</div>';
    // the face shows the font by its full name (size + family): it shapes the layout most
    const fnts = el.querySelectorAll('.wl-fnt[title]');
    for (let i = 0; i < fnts.length; i++) {
      const t = fnts[i].getAttribute('title') || '';
      if (t.indexOf('Font: ') === 0) { fnts[i].textContent = t.substring(6); }   // as the Font selector writes it: "M Gothic"; a default font too
    }
    el.onclick = function(ev: Event) {
      let target = ev.target as HTMLElement;
      if (!target || !target.closest) { return; }
      const sum = target.closest('.wl-sum, .wl-mwarn') as HTMLElement;
      if (sum) { openAt(idx, memberIndexOf(sum)); return; }
      target = target.closest('button') as HTMLElement;
      if (!target) { return; }
      if (target.classList.contains('wl-madd')) { addMemberTo(idx); }
      else if (target.classList.contains('wl-ungroup')) { ungroup(idx); }
      else if (target.classList.contains('wl-mdel')) { removeMemberAt(idx, memberIndexOf(target)); }
      else if (target.classList.contains('wl-mup')) { moveMemberAt(idx, memberIndexOf(target), -1); }
      else if (target.classList.contains('wl-mdown')) { moveMemberAt(idx, memberIndexOf(target), 1); }
    };
    el.onkeydown = function(ev: Event) {
      const k = (ev as KeyboardEvent).key;
      const t = ev.target as HTMLElement;
      if ((k === 'Enter' || k === ' ') && t && t.classList && (t.classList.contains('wl-sum') || t.classList.contains('wl-mwarn'))) {
        ev.preventDefault();
        openAt(idx, memberIndexOf(t));
      }
    };
    el.onchange = function(ev: Event) {
      const t = ev.target as HTMLSelectElement;
      if (!t || t.tagName !== 'SELECT') { return; }
      if (t.classList.contains('wl-int')) { setIntervalOf(idx, t.value); }
      else if (t.classList.contains('wl-delim')) { setDelimOf(idx, t.value); }
    };
  }

  const faceApi: any = {
    pos: facePos,
    defaultFont: cfgDefFont,
    max: MAX,
    maxMembers: MAX_MEMBERS,
    slots: function(): any[] { return JSON.parse(JSON.stringify(slots)); },
    catalogue: getCatalogue,
    label: function(idx: number): string {
      const e = slots[idx];
      if (!e) { return ''; }
      return slotLabel(e, currentOptions(), getCatalogue());
    },
    headerText: headerTextOf,
    edit: function(idx: number, mi?: number): void { openAt(idx, mi === undefined ? -1 : mi); },
    move: function(idx: number, delta: number): number { return moveSlot(idx, delta); },
    remove: removeSlot,
    setSlots: setSlots,
    insert: insertSlot,
    acceptMessage: acceptMessage,
    setNote: noteFull,
    snack: showSnack,
    add: addSlot,
    addMember: addMemberTo,
    removeMember: removeMemberAt,
    moveMember: moveMemberAt,
    setInterval: setIntervalOf,
    setType: setGroupType,
    setDelim: setDelimOf,
    fuse: fuseHstackRow,
    bytes: function(): number { return listBytesOf(slots); },
    maxBytes: MAX_LIST_BYTES,
    full: function(): string { return fullMessage(2, 1); },
    note: function(): string { return fullNote; },
    renderPanel: renderPanel,
    onChange: function(cb: () => void): void { changeListeners.push(cb); },
  };
  if (faceMode) {
    root.style.display = 'none';
    root.classList.add('hide');   // Clay's own hidden mark: the section's separator lines skip it
    const win: any = root.ownerDocument.defaultView;
    if (win) {
      win.__aikaWl = win.__aikaWl || {};
      win.__aikaWl[facePos] = faceApi;
    }
  }

  // After ALL components build (the catalogue item now exists), redraw with the real labels.
  if (clayConfig && clayConfig.on && clayConfig.EVENTS) {
    clayConfig.on(clayConfig.EVENTS.AFTER_BUILD, draw);
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('change', function(ev: Event) {
      if (root.contains(ev.target as Node)) { return; }
      draw();
    });
  }
}

const widgetListComponent = {
  name: 'widgetList',
  template:
    '<div class="component component-widget-list wl-root">' +
    '<div class="wl-list"></div>' +
    '<button type="button" class="wl-add">+ Add widget</button>' +
    '</div>',
  // Clay's base theme styles `button { min-width: 12rem; margin: 0 auto }`. Row buttons
  // MUST override min-width (else forced to 12rem, squeezing the summary).
  style:
    '.wl-row{display:flex;flex-direction:column;margin:0 0 6px 0}' +
    '.wl-main,.wl-mmain{display:flex;align-items:stretch;flex-wrap:nowrap;min-width:0}' +
    '.wl-sum{flex:1 1 0;min-width:0;display:flex;align-items:center;min-height:2.4rem;padding:0.15rem 0.4rem;' +
      'box-sizing:border-box;background-color:#767676;color:#fff;border-radius:0.3rem;font-size:.8rem;' +
      'line-height:1.15;cursor:pointer}' +
    '.wl-nested{flex:1 1 0;min-width:0;display:flex;align-items:center;min-height:2.4rem;padding:0.15rem 0.4rem;box-sizing:border-box;background-color:#5a5a5a;color:#ddd;border-radius:0.3rem;font-size:.8rem}' +
    '.wl-lbl{flex:1 1 0;min-width:0;word-break:break-word}' +
    '.wl-alm{white-space:nowrap;color:#ffd24d;font-weight:bold}' +
    '.wl-hdr{flex:0 0 auto;margin-left:.3rem;width:.7rem;text-align:center;font-size:.68rem;font-weight:bold;color:#ffd24d}' +
    '.wl-fnt{flex:0 0 auto;margin-left:.3rem;min-width:1.6rem;text-align:right;font-size:.68rem;color:#fff;white-space:nowrap}' +
    '.wl-def{color:#c8c8c8}' +
    '.wl-idt{flex:0 0 auto;margin-left:.2rem;width:1.7rem;text-align:center;font-size:.74rem;white-space:nowrap}' +
    '.wl-hidden{opacity:.6}' +
    '.wl-ph{visibility:hidden}' +
    '.wl-row .wl-main button,.wl-mem .wl-mmain button{flex:0 0 auto;min-width:0;width:1.65rem;height:auto;min-height:2.4rem;' +
      'margin:0 0 0 2px;padding:0;font-size:.7rem;line-height:1;border-radius:.3rem}' +
    '.wl-row button[disabled]{opacity:.35}' +
    '.wl-placeholder{flex:0 0 auto;visibility:hidden;pointer-events:none}' +
    '.wl-btn-ph{width:1.65rem;min-height:2.4rem;margin:0 0 0 2px}' +
    '.wl-group{margin:6px 0 0 12px;padding:0;border-left:3px solid #767676}' +
    '.wl-introw{display:flex;align-items:center;margin:0 0 6px -12px;padding:6px 0 0 20px}' +
    '.wl-intlbl{flex:0 0 5.6rem;width:5.6rem;margin:0 8px 0 0;color:#fff;font-size:.85rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.wl-group .wl-int{flex:1 1 auto;min-width:0;height:2.6rem;background-color:#767676;color:#fff;' +
      'border:none;border-radius:0.3rem;padding:0 0.5rem;color-scheme:dark}' +
    '.wl-mems{margin:0 0 0 -12px;padding:0 0 0 20px}' +
    '.wl-mem{margin:0 0 6px 0}' +
    '.wl-delim{flex:1 1 auto;min-width:0;height:2.6rem;background-color:#767676;color:#fff;border:none;border-radius:0.3rem;padding:0 0.5rem;color-scheme:dark}' +
    '.wl-dsample{flex:0 0 3.2rem;box-sizing:border-box;margin-left:8px;text-align:center;padding:.2rem .4rem;background:#1f1f1f;color:#fff;border-radius:.3rem;font-size:.85rem}' +
    '.wl-dph{flex:0 0 3.2rem;margin-left:8px;visibility:hidden}' +
    '.wl-mrole{margin:0 0 2px 2px;font-size:.7rem;color:#c8c8c8}' +
    '.wl-mwarn{color:#ffd24d;font-weight:bold;cursor:pointer}' +
    '.wl-gbtns{display:flex;gap:6px;margin:2px 0 4px -12px;padding-left:20px;min-width:0}' +
    '.wl-gbtns button{flex:1 1 0;min-width:0;width:auto;margin:0;padding:0 .4rem;font-size:.8rem}' +
    '.wl-madd{min-width:0;margin:0}' +
    '.wl-add{margin:8px 0 10px 0}' +
    '.aika-snack{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:10001;display:flex;align-items:center;gap:.4rem;' +
      'box-sizing:border-box;width:max-content;max-width:calc(100% - 24px);padding:.3rem .3rem .3rem .8rem;background:#111;color:#fff;border:1px solid #777;border-radius:.4rem;font-size:.82rem;line-height:1.2;box-shadow:0 2px 10px rgba(0,0,0,.6)}' +
    '.aika-snack-msg{min-width:0;overflow-wrap:anywhere}' +
    '.aika-snack button{flex:0 0 auto;width:auto;min-width:0;height:2.2rem;margin:0;padding:0 .7rem;background:none;border:none;color:#ff8f5e;font-size:.82rem;font-weight:bold;text-transform:uppercase}' +
    // the picker dialog (plain DOM overlay on document.body, outside Clay's component styles)
    '.wd-overlay{position:fixed;left:0;top:0;right:0;bottom:0;width:100%;max-width:100%;overflow:hidden;overscroll-behavior:contain;z-index:10000;background:rgba(0,0,0,.6);' +
      'display:flex;flex-direction:column;justify-content:flex-end}' +
    '.wd-sheet{width:100%;min-width:0;max-width:100%;display:flex;flex-direction:column;height:calc(100% - 24px);background:#333;color:#fff;' +
      'border-radius:.6rem .6rem 0 0;overflow:hidden;font-size:.9rem}' +
    '.wd-head{display:flex;align-items:center;justify-content:center;flex:0 0 auto;padding:.4rem .75rem;background:#484848}' +
    '.wd-foot{display:flex;flex-direction:column;flex:0 0 auto;gap:.35rem;min-width:0;box-sizing:border-box;padding:.45rem .75rem calc(.45rem + env(safe-area-inset-bottom,0px));background:#484848;border-top:1px solid #666}' +
    '.wd-btns{display:flex;gap:.5rem;min-width:0}' +
    '.wd-foot button{flex:1 1 0;min-width:0;width:auto;height:2.4rem;margin:0;padding:0 .5rem;font-size:.9rem;line-height:1}' +
    '.wd-foot .wd-cancel{background:#767676}' +
    '.wd-foot .wd-done{background:#ff4700}' +
    '.wd-title{font-weight:bold;font-size:.8rem;flex:1 1 0;min-width:0;text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.wd-done[disabled]{opacity:.4}' +
    '.wd-search{box-sizing:border-box;flex:0 0 auto;display:block;width:calc(100% - 1.5rem);height:2.2rem;margin:.4rem .75rem;' +
      'padding:0 .6rem;background:#1f1f1f;color:#fff;border:none;border-radius:.3rem;font-size:16px}' +
    '.wd-list{flex:1 1 0;min-height:6rem;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}' +
    '.wd-item{display:flex;align-items:center;height:2rem;padding:0 .75rem;cursor:pointer;font-size:.85rem}' +
    '.wd-cur{background:#555}' +
    '.wd-mark{flex:0 0 1.1rem;color:#ff4700}' +
    '.wd-lbl{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.wd-more{flex:0 0 auto;padding-left:.5rem;color:#bbb;font-size:1.1rem}' +
    '.wd-none{padding:1rem .75rem;color:#bbb}' +
    '.wd-s1 .wd-src,.wd-s1 .wd-detail,.wd-s2 .wd-search,.wd-s2 .wd-list{display:none}' +
    '.wd-src{display:flex;align-items:center;flex:0 0 auto;gap:.5rem;min-width:0;padding:.35rem .75rem;background:#3d3d3d;border-bottom:1px solid #555;font-size:.85rem}' +
    '.wd-src-lbl{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:bold}' +
    '.wd-src .wd-change{flex:0 0 auto;width:auto;min-width:0;height:1.9rem;margin:0;padding:0 .6rem;background:#767676;color:#fff;border:none;border-radius:.3rem;font-size:.8rem;line-height:1.9rem}' +
    '.wd-detail{min-width:0;overflow-x:hidden;flex:1 1 0;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:.3rem .75rem .8rem;background:#3d3d3d}' +
    '.wd-note{display:none;margin:0;font-size:.78rem;line-height:1.25;color:#f0c674;overflow-wrap:anywhere}' +
    '.wd-note-on{display:block}' +
    '.wd-note-bad{color:#ff8a80}' +
    '.wd-drow{display:flex;align-items:flex-start;margin:.15rem 0}' +
    '.wd-dlbl{flex:0 0 5.6rem;padding:.4rem .3rem 0 0;box-sizing:border-box;color:#bbb;font-size:.78rem}' +
    '.wd-chips{display:flex;flex-wrap:wrap;flex:1 1 0;min-width:0;max-width:100%}' +
    '.wd-grp{margin:.55rem 0 .1rem;padding-top:.3rem;border-top:1px solid #5a5a5a;color:#999;font-size:.66rem;letter-spacing:.08em;text-transform:uppercase}' +
    '.wd-rows > .wd-grp:first-child{margin-top:.1rem;padding-top:0;border-top:none}' +
    '.wd-link-row,.wd-cap-row{margin:.1rem 0 .1rem 5.6rem}' +
    '.wd-link{width:auto;min-width:0;height:1.9rem;margin:0;padding:0;background:none;border:none;color:#ff8f5e;font-size:.8rem;text-align:left;text-transform:none;line-height:1.9rem}' +
    '.wd-chip.wd-multi::before{content:"\\2610\\00a0";opacity:.85}' +
    '.wd-chip.wd-multi.wd-on::before{content:"\\2611\\00a0";opacity:1}' +
    '.wd-dd{display:flex;align-items:center;justify-content:space-between;flex:1 1 100%;min-width:0;width:auto;margin:0 0 .25rem 0;padding:0 .55rem;height:1.9rem;' +
      'background:#767676;color:#fff;border:none;border-radius:.3rem;font-size:.78rem;text-align:left;text-transform:none;line-height:1.9rem}' +
    '.wd-dd-cur{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.wd-dd-arrow{flex:0 0 auto;padding-left:.5rem;color:#ddd}' +
    '.wd-dd.wd-open{background:#ff4700}' +
    '.wd-dd-list{position:relative;flex:1 1 100%;min-width:0;box-sizing:border-box;max-height:16rem;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;' +
      'margin:0 .25rem .25rem 0;background:#333;border-radius:.3rem}' +
    '.wd-opt{display:flex;align-items:center;height:2rem;padding:0 .5rem;cursor:pointer;font-size:.8rem}' +
    '.wd-opt.wd-sel{background:#555}' +
    '.wd-chip{min-width:0;width:auto;margin:0 .25rem .25rem 0;padding:0 .55rem;height:1.9rem;background:#767676;color:#fff;' +
      'border:none;border-radius:.3rem;font-size:.78rem;white-space:nowrap;text-transform:none;line-height:1.9rem}' +
    '.wd-num-val{box-sizing:border-box;flex:0 0 auto;width:4.5rem;height:1.9rem;margin:0 .4rem .25rem 0;padding:0 .5rem;background:#1f1f1f;' +
      'color:#fff;border:none;border-radius:.3rem;font-size:16px}' +
    '.wd-num-slider{-webkit-appearance:none;appearance:none;background:transparent;flex:1 1 7rem;min-width:6rem;max-width:14rem;height:2.9rem;margin:0 .6rem .1rem 0;padding:0;' +
      'cursor:pointer;touch-action:none;-webkit-tap-highlight-color:transparent;outline:none;accent-color:#ff4700}' +
    '.wd-num-slider::-webkit-slider-runnable-track{height:6px;border-radius:3px;background:#767676}' +
    '.wd-num-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:30px;height:30px;margin-top:-12px;border-radius:50%;background:#ff4700;border:0;box-shadow:none}' +
    '.wd-num-slider::-moz-range-track{height:6px;border-radius:3px;background:#767676}' +
    '.wd-num-slider::-moz-range-thumb{width:30px;height:30px;border-radius:50%;background:#ff4700;border:0;box-shadow:none}' +
    // keyboard focus: a soft accent halo around the thumb instead of a white ring
    '.wd-num-slider:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 5px rgba(255,71,0,.35)}' +
    '.wd-num-slider:focus-visible::-moz-range-thumb{box-shadow:0 0 0 5px rgba(255,71,0,.35)}' +
    '.wd-htext-val{box-sizing:border-box;flex:1 1 7rem;min-width:6rem;max-width:12rem;height:1.9rem;margin:0 .4rem .25rem 0;padding:0 .5rem;background:#1f1f1f;' +
      'color:#fff;border:none;border-radius:.3rem;font-size:16px}' +
    '.wd-alarm-val{box-sizing:border-box;flex:0 0 auto;width:6rem;height:1.9rem;margin:0 .4rem .25rem 0;padding:0 .5rem;background:#1f1f1f;' +
      'color:#fff;border:none;border-radius:.3rem;font-size:16px}' +
    '.wd-gfx-val{box-sizing:border-box;flex:1 1 5rem;min-width:5rem;max-width:7.5rem;height:1.9rem;margin:0 .4rem .25rem 0;padding:0 .5rem;background:#1f1f1f;' +
      'color:#fff;border:none;border-radius:.3rem;font-size:16px}' +
    '.wd-gfx-val::placeholder{font-size:.72rem;color:#8a8a8a}' +
    // a graph's Max / Min: two fields with their words on one line at phone width
    '.wd-drow[data-row="gpmax"] .wd-gfx-val,.wd-drow[data-row="gpmin"] .wd-gfx-val{flex:1 1 3.4rem;min-width:3.4rem;max-width:4.6rem}' +
    '.wd-unit{align-self:center;margin:0 .25rem .25rem 0;color:#bbb;font-size:.78rem}' +
    '.wd-hint{flex-basis:100%;margin:0 0 .25rem 0;color:#bbb;font-size:.72rem}' +
    '.wd-chip.wd-on{background:#ff4700}' +
    '.wd-chip[disabled]{opacity:.7}',
  manipulator: {
    get: function(this: any): any[] {
      return this._wlGetValue ? this._wlGetValue() : [];
    },
    set: function(this: any, value: any) {
      // Inlined normalization (toSource: no module-scope helper). Accepts a bare
      // array, a JSON string, or a {value:X} wrapper; anything else -> [].
      let ids: any[] = [];
      let v: any = value;
      if (v && typeof v === 'object' && !Array.isArray(v) && v.value !== undefined) { v = v.value; }
      if (Array.isArray(v)) {
        ids = v;
      } else if (typeof v === 'string' && v !== '') {
        try { const parsed = JSON.parse(v); if (Array.isArray(parsed)) { ids = parsed; } } catch (e) { ids = []; }
      }
      if (this._wlRebuild) { this._wlRebuild(ids); }
      return this;
    },
  },
  defaults: { label: '' },
  initialize: widgetListInitialize,
};

export = widgetListComponent;
