// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* Pure "what does this widget row show on the face" model for the config-page preview
   (the widgetFace component). Mirrors src/c/widgets.c: the value / unit / icon of every
   native widget and the plugin-slot formatting, following the identifier mode (icon / unit /
   none / iconly) exactly as the watch resolves it (WidgetList_resolveIdent). Weekday / month names
   are the watch's own tables (src/c/languages.c, tests/face_values.test.js keeps them in sync)
   with the watch's case rule (text_case.c text_initial_caps).

   Restricted style, because the code between BEGIN / END face_values is meant to be inlined
   into a Clay component (Clay serialises components with toSource(), see the header of
   config_widget_list.ts): no imports, no spread / destructuring, no TS downlevel helpers,
   plain functions and consts, every name prefixed fv / FV. The region is copied by scripts/inline_widget_dialog.py with the `export` keywords dropped
   (tests/face_inline_sync.test.js).

   Row (as stored by the widgetList component): { id, ident, font, sel?, header?, alarm? };
   a group { group, members } shows its first member (face_render.ts draws the groups themselves; an hstack of one source is the one fused row with sel.more).
   opts: { hour12: boolean (the phone's clock style), lang: number (SettingLanguageID, 0..36),
           decimalSeparator: '.' | ',',
           altTzOffset: number (SettingAltClockOffset, whole hours from UTC), altName: string
           (SettingAltClockName), defaultFont: number (the row's list default font, resolves font 31;
           -1 = unknown; only needed for the plugin icon size), keyOf?: (row) => string (override of
           the catalogue key of a plugin row) }
   cat: the plugin catalogue, whose `lv` (last values; `v` is the catalogue's version number) is { selKey: { value, unit } } (baked by index.ts from the
   last PluginData sent to the watch, src/ts/plugin_last_values.ts). */

// BEGIN face_values
export interface FaceFraction { num: string; den: string; }
export interface FaceUnitToken { top: string; bot: string; frac: boolean; }
export interface FaceGauge { w: number; h: number; horiz: boolean; battery: boolean; fillPx: number; graph?: { pts: number[]; nowP: number; ticks?: number[]; sides?: string }; }   // graph: a line graph's box (w x h, the tick room included) and points instead of a bar
export interface FaceValue {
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
export function faceUnitValue(text: string): FaceValue { return fvBuild('', text, null, true, 'unit', false); }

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
export function fvIconPixels(bm: any): number[] | null {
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
export function fvHexChans(c: string): number[] {
  const m = /^#?([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(c || '');
  if (!m) { return [0, 0, 0]; }
  return [Math.round(parseInt(m[1], 16) / 85), Math.round(parseInt(m[2], 16) / 85), Math.round(parseInt(m[3], 16) / 85)];
}
// SVG path elements (user units = bitmap pixels) of a stored icon: the ink pixels in `ink`, the fill
// pixels in `fill` (the watch draws the theme's stroke / fill colours), the clear ones nothing.
// One horizontal run per path segment. A colour image (`p`) is drawn in its own palette colours instead (an entry with
// alpha 0 or an index past the palette is clear), one path per colour.
export function faceIconPaths(bm: any, ink: string, fill: string, bg?: string): string {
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

export function faceSelKey(row: any, opts: any): string { return fvPluginKey(row, opts); }

// What the row shows on the face; see the header comment. `now` is the phone's clock.
export function faceValue(row: any, now: Date, opts: any, cat: any): FaceValue {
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
