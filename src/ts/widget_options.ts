// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Pure widget-picker option model: the native (watch-local) widgets, fixed. Everything that
   comes from a phone plugin is a
   plugin entry built from the catalogue (config_widget_dialog.ts). The unit tests use these as
   the reference for what config_widget_list.ts (which cannot import: Clay serialises it with
   toSource()) inlines; the sync tests compare the two. */

export interface WidgetOption { id: number; label: string; }

// KEEP IN SYNC with docs/widget_contract.md, src/c/widgets.h (WidgetType) and the
// inlined STATIC_OPTIONS copy in config_widget_list.ts (tests/widget_options_sync).
// Id 1 (BT disconnect, internal), 4 (retired date), 36 (the old battery icon, merged into 2 as
// its icon-only mode, see ICONLY below) and the retired weather ids 7, 8, 13, 37, 40..44 (their
// successors are rows bound to the phone's Weather plugin) and the retired electricity, crypto and
// currency ids 14, 15..19, 200..222 (they migrate to Empty) are deliberately not listed.
export const STATIC_WIDGETS: WidgetOption[] = [
  { id: 0, label: 'EMPTY' },
  { id: 255, label: '🔁 Rotating' },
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
  { id: 22, label: 'BATTERY days left' },
  { id: 38, label: 'MISC bluetooth' },
];

// Value-font choices for a widget row. The array index IS the font index sent in the
// payload flags (bits 0-4); FONT_DEFAULT (31) means "the position's default font".
// KEEP IN SYNC with docs/widget_contract.md and FONT_KEYS in src/c/widget_fonts.c.
export const FONT_DEFAULT = 31;
export const FONT_OPTIONS: string[] = [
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

// Order of the font picker on the config page: font indices sorted by rendered width
// (mean digit advance, measured on emery). The indices themselves never change, they are
// stored. KEEP IN SYNC with the copy in config_widget_list.ts (tests/widget_options_sync).
export const FONT_PICKER_ORDER: number[] = [0, 1, 2, 3, 4, 5, 6, 9, 8, 7, 10, 12, 13, 11, 14, 15, 16];

export const ROTATING_ID = 255;

// The native options of the widget picker dialog (Empty and Rotating included). Plugin entries
// are not listed here (config_widget_dialog.ts builds them from the catalogue).
// KEEP IN SYNC with currentOptions() inlined in config_widget_list.ts (tests/widget_options_sync).
export function buildOptions(): WidgetOption[] {
  return STATIC_WIDGETS.slice();
}

// Options valid as a rotating-group MEMBER: every drawable widget except Empty (0)
// and Rotating (255) — no nesting, no empty members.
export function memberOptions(): WidgetOption[] {
  const out: WidgetOption[] = [];
  const all = buildOptions();
  for (let i = 0; i < all.length; i++) {
    const o = all[i];
    if (o.id !== 0 && o.id !== ROTATING_ID) { out.push(o); }
  }
  return out;
}

// Identifier modes: what can stand beside a widget's value. KEEP IN SYNC with the
// WidgetDesc table in src/c/widgets.c (icon / unit per widget) and the inlined copy in
// config_widget_list.ts. Widgets with neither (Empty, seconds, dates, beats) are not toggleable.
// 38 (Bluetooth, a boolean: On / Off + the rune) offers VI, V and I.
// 'iconly' = the icon alone (flags bit 7), offered by every widget that draws an icon next to a
// value (IDENT_ICON_IDS). KEEP IN SYNC with
// the WidgetDesc table in src/c/widgets.c (widgets with an icon and a value) and
// WidgetList_iconOnlyId() in src/c/widget_list.c. Battery's mode is the old widget 36.
export type WidgetIdent = 'icon' | 'unit' | 'none' | 'iconly';
export const ICONLY_IDS: number[] = [2, 9, 10, 12, 20, 21, 22, 24, 25, 38];
// Config button labels: V = the value is shown, I = the icon symbol, U = the unit.
export const IDENT_GLYPH: { [m: string]: string } = { icon: 'VI', unit: 'VU', none: 'V', iconly: 'I' };
export const IDENT_TITLE: { [m: string]: string } = {
  icon: 'Value + icon', unit: 'Value + unit', none: 'Value only', iconly: 'Icon only'
};
const IDENT_ICON_IDS: number[] = [2, 9, 10, 12, 20, 21, 22, 24, 25, 38];
const IDENT_UNIT_IDS: number[] = [2, 3, 6, 9, 10, 12, 20, 21, 22, 24, 25, 35];

// The modes the picker offers for a native widget id, in order; [] = the widget has no
// identifier. Plugin rows ({id:'p'}) get their modes from the selection (selIdentModes in
// config_widget_dialog.ts).
export function identModes(id: number): WidgetIdent[] {
  const icon = IDENT_ICON_IDS.indexOf(id) !== -1;
  const unit = IDENT_UNIT_IDS.indexOf(id) !== -1;
  const out: WidgetIdent[] = [];
  if (icon) { out.push('icon'); }
  if (unit) { out.push('unit'); }
  if (out.length) { out.push('none'); }
  if (ICONLY_IDS.indexOf(id) !== -1) { out.push('iconly'); }
  return out;
}

// The mode a stored ident shows as for this id: itself when offered, else the watch's
// fallback (unit -> icon -> none, icon -> unit -> none).
export function resolveIdent(id: number, ident: WidgetIdent): WidgetIdent {
  const modes = identModes(id);
  if (modes.length === 0 || ident === 'none' || modes.indexOf(ident) !== -1) { return ident; }
  return modes[0];
}
