// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* Phone side of the config-page preview values (face_values.ts): the last PluginData sent to the
   watch (localStorage `plugins_last_sent`, records `slot US value US unit US icon US raw`, see
   plugins_parse.ts packPluginData) mapped through the stored slot -> selection list
   (`plugin_selections`) to { selKey: { value, unit } }. The key is the one the config page
   computes for a row (config_widget_dialog.ts selKey of the placed selection, icon size included).
   Pure; never throws: bad or missing data gives null (no `v` in the catalogue). */

import { parseSelections, PluginIcon, PluginResult, PluginSelection } from './plugins_parse';
import { cleanSel, selKey } from './config_widget_dialog';

export interface LastValue { value: string; unit: string; }

const US = '\x1f';

export function bakeLastValues(lastSent: string | null, selectionsJson: string | null): { [key: string]: LastValue } | null {
  try {
    if (typeof lastSent !== 'string' || lastSent === '') { return null; }
    const sels = parseSelections(selectionsJson);
    if (sels.length === 0) { return null; }
    const f = lastSent.split(US);
    const out: { [key: string]: LastValue } = {};
    let n = 0;
    for (let i = 0; i + 2 < f.length; i += 5) {   // five fields per record: slot, value, unit, icon, raw
      const slot = parseInt(f[i], 10);
      if (isNaN(slot) || slot < 0 || slot >= sels.length || !sels[slot]) { continue; }
      const row = cleanSel(sels[slot]);
      if (!row) { continue; }
      out[selKey(row)] = { value: f[i + 1], unit: f[i + 2] };
      n++;
    }
    return n > 0 ? out : null;
  } catch (e) { return null; }
}

/* Last plugin icons for the config-page preview. The watch palette is always [ink, fill, clear]
   (decodeIcon remaps), so a stored icon is `{w, h, d}`: d = base64 of the pixels at 2 bits each (0 ink,
   1 fill, 2 clear), four to a byte, first pixel in the high bits, rows back to back (no row padding).
   Size: ceil(w*h/4) bytes -> at most 529 bytes (706 base64 chars) for a 46 x 46 icon, so at most
   32 readings x 706 = about 22 KB (plus keys: under 26 KB) in the worst case (typically 23 px icons: 180 chars each). Keyed by
   selKey like the values, kept in localStorage `plugins_last_icons`, pruned to the current selections.
   A colour image (the `image` shape, PluginIcon.colour) is stored with its own palette: `p` = the palette bytes as hex (2 chars
   each, 1..16 entries) and `d` = the indices at 4 bits each (high nibble first, rows back to back, no row padding): at most
   1058 bytes = 1412 base64 chars at 46 x 46. The whole store is kept under MAX_STORED_BYTES: when colour images push it
   past, the older ones (not in the latest fetch) are dropped first. An antialiased mono icon (PluginIcon.aa: levels 0 ink, 1 fill,
   2 clear, 3 = 1/3 ink, 4 = 2/3 ink) is stored like a colour image's indices (4 bits per pixel, no `p`) with `a: 1`; with the background class of an icon stack's halo (PluginIcon.bg) a mono one has `a: 2` (level 5 = the background) and a colour one `b: 1` (its last palette entry is the background). */

export interface StoredIcon { w: number; h: number; d: string; p?: string; a?: number; b?: number; }
export const MAX_STORED_BYTES = 32 * 1024;
export const LAST_ICONS_KEY = 'plugins_last_icons';
export const MAX_STORED_ICONS = 32;
// An icon stack (plugins_parse.ts composeStack) is wider or taller than a single icon: up to 92 px a side (= PLUGIN_ICON_MAX_DIM) and
// 1300 bitmap bytes (= PLUGIN_ICON_MAX_PIXELS: one AppMessage). The stored text is then at most 1736 base64 chars (4 bits per pixel; 868 at 2).
const MAX_STACK_DIM = 92;
const MAX_STACK_BYTES = 1300;
const STORED_D_4BPP = 1736;
const STORED_D_2BPP = 868;
const B64C = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function b64(bytes: number[]): string {
  let d = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const v = (a << 16) | (b << 8) | c;
    d += B64C.charAt((v >> 18) & 63) + B64C.charAt((v >> 12) & 63)
      + (i + 1 < bytes.length ? B64C.charAt((v >> 6) & 63) : '') + (i + 2 < bytes.length ? B64C.charAt(v & 63) : '');
  }
  return d;
}

function fromB64(str: string): number[] | null {
  const bytes: number[] = [];
  let acc = 0, bits = 0;
  for (let i = 0; i < str.length; i++) {
    const v = B64C.indexOf(str.charAt(i));
    if (v === -1) { return null; }
    acc = (acc << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); acc &= (1 << bits) - 1; }
  }
  return bytes;
}

export function packIcon(icon: PluginIcon): StoredIcon | null {
  if (!icon || icon.width < 1 || icon.height < 1 || icon.width > MAX_STACK_DIM || icon.height > MAX_STACK_DIM || icon.height * Math.ceil(icon.width / 2) > MAX_STACK_BYTES) { return null; }
  const w = icon.width, h = icon.height, stride = Math.ceil(w / 2);
  if (!icon.pixels || icon.pixels.length < h * stride) { return null; }
  const colour = !!icon.colour;
  if (colour && (!icon.palette || icon.palette.length < 1 || icon.palette.length > 16)) { return null; }
  const bytes: number[] = [];
  let acc = 0, n = 0;
  const bg = !!icon.bg;
  const aa = !colour && (!!icon.aa || bg);
  const per = (colour || aa) ? 2 : 4, bits = (colour || aa) ? 4 : 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const b = icon.pixels[y * stride + (x >> 1)];
      let c = (x & 1) ? (b & 15) : (b >> 4);
      if (!colour && c > (bg ? 5 : (aa ? 4 : 2))) { c = 2; }
      acc = (acc << bits) | c;
      if (++n === per) { bytes.push(acc); acc = 0; n = 0; }
    }
  }
  if (n > 0) { bytes.push(acc << (bits * (per - n))); }
  if (aa) { return bg ? { w: w, h: h, d: b64(bytes), a: 2 } : { w: w, h: h, d: b64(bytes), a: 1 }; }
  if (!colour) { return { w: w, h: h, d: b64(bytes) }; }
  const pal = icon.palette.map((c) => (c < 16 ? '0' : '') + c.toString(16)).join('');
  return bg ? { w: w, h: h, d: b64(bytes), p: pal, b: 1 } : { w: w, h: h, d: b64(bytes), p: pal };
}

// Back to one value per pixel (row-major: 0 ink / 1 fill / 2 clear, or a palette index for a colour image), or null when malformed.
export function unpackIcon(st: any): number[] | null {
  if (!st || typeof st.w !== 'number' || typeof st.h !== 'number' || typeof st.d !== 'string') { return null; }
  const colour = typeof st.p === 'string' || st.a === 1 || st.a === 2;
  const need = Math.ceil(st.w * st.h / (colour ? 2 : 4));
  const bytes = fromB64(st.d);
  if (!bytes || bytes.length < need) { return null; }
  const out: number[] = [];
  for (let i = 0; i < st.w * st.h; i++) {
    out.push(colour ? ((bytes[i >> 1] >> (4 - 4 * (i & 1))) & 15) : ((bytes[i >> 2] >> (6 - 2 * (i & 3))) & 3));
  }
  return out;
}

function validStored(v: any): boolean {
  return !!v && typeof v === 'object' && typeof v.w === 'number' && typeof v.h === 'number' && typeof v.d === 'string'
    && v.w >= 1 && v.h >= 1 && v.w <= MAX_STACK_DIM && v.h <= MAX_STACK_DIM
    && (v.p === undefined ? v.d.length <= (v.a === 1 || v.a === 2 ? STORED_D_4BPP : STORED_D_2BPP) : (typeof v.p === 'string' && /^([0-9a-f]{2}){1,16}$/.test(v.p) && v.d.length <= STORED_D_4BPP));
}

function currentKeys(selectionsJson: string | null): { [key: string]: boolean } {
  const keys: { [key: string]: boolean } = {};
  const sels = parseSelections(selectionsJson);
  for (let i = 0; i < sels.length; i++) {
    const row = sels[i] ? cleanSel(sels[i]) : null;
    if (row) { keys[selKey(row)] = true; }
  }
  return keys;
}

// The icon store after a fetch: the previous one plus the icons of `results` (slot -> selection of
// `selectionsJson`), pruned to the current selections' keys. Returns the JSON to store.
export function updateLastIcons(prevJson: string | null, results: PluginResult[], selectionsJson: string | null): string {
  const keys = currentKeys(selectionsJson);
  let prev: any = {};
  try { prev = JSON.parse(prevJson || '{}') || {}; } catch (e) { prev = {}; }
  const sels: (PluginSelection | null)[] = parseSelections(selectionsJson);
  const out: { [key: string]: StoredIcon } = {};
  Object.keys(prev).forEach((k) => { if (keys[k] && validStored(prev[k])) { out[k] = prev[k]; } });
  results.forEach((r) => {
    if (!r.icon || r.slot < 0 || r.slot >= sels.length || !sels[r.slot]) { return; }
    const row = cleanSel(sels[r.slot]);
    const st = row ? packIcon(r.icon) : null;
    if (row && st && keys[selKey(row)]) { out[selKey(row)] = st; }
  });
  // Keep the store under the cap: colour images are the big ones, so drop those not just refreshed first.
  let json = JSON.stringify(out);
  if (json.length > MAX_STORED_BYTES) {
    const fresh: { [key: string]: boolean } = {};
    results.forEach((r) => { if (r.icon && sels[r.slot]) { const row = cleanSel(sels[r.slot]); if (row) { fresh[selKey(row)] = true; } } });
    const keysOut = Object.keys(out);
    [false, true].forEach((freshToo) => {
      keysOut.forEach((k) => {
        if (json.length <= MAX_STORED_BYTES || out[k] === undefined || (out[k].p === undefined && out[k].a === undefined) || (fresh[k] && !freshToo)) { return; }
        delete out[k];
        json = JSON.stringify(out);
      });
    });
  }
  return json;
}

// The catalogue's `li`: the stored icons restricted to the current selections, or null when none.
export function bakeLastIcons(json: string | null, selectionsJson: string | null): { [key: string]: StoredIcon } | null {
  try {
    if (typeof json !== 'string' || json === '') { return null; }
    const keys = currentKeys(selectionsJson);
    const src = JSON.parse(json) || {};
    const out: { [key: string]: StoredIcon } = {};
    let n = 0;
    Object.keys(src).forEach((k) => { if (keys[k] && validStored(src[k]) && n < MAX_STORED_ICONS) { out[k] = src[k]; n++; } });
    return n > 0 ? out : null;
  } catch (e) { return null; }
}

/* Last graph points for the config-page preview: the points the phone scaled for a graph slot (plugin_series_graph.ts seriesPoints: 0..250,
   255 = a gap) and the index of now, and its tick fields, keyed by selKey (which holds the window, the range and the tick steps, so a changed graph finds nothing and the
   preview draws a sample wave). Kept in localStorage `plugins_last_graphs` as { selKey: { p: points, n: nowP, t: ticks } }, pruned to the current
   selections: at most MAX_STORED_GRAPHS (the watch's 16 bars and graphs) of at most 96 points (seriesPoints' buckets), about 6 KB. */
export const LAST_GRAPHS_KEY = 'plugins_last_graphs';
export const MAX_STORED_GRAPHS = 16;
const MAX_STORED_POINTS = 96;

export interface StoredGraph { p: number[]; n: number; t?: number[]; }   // t: the tick fields (absent in older entries)

function validGraph(v: any): boolean {
  if (!v || typeof v !== 'object' || !Array.isArray(v.p) || v.p.length < 1 || v.p.length > MAX_STORED_POINTS || typeof v.n !== 'number') { return false; }
  for (let i = 0; i < v.p.length; i++) { if (typeof v.p[i] !== 'number' || !(v.p[i] >= 0 && v.p[i] <= 255)) { return false; } }
  return true;
}

// The graph store after a fetch: the previous one plus the points of `results` that carry a series, pruned to the current selections. Returns the JSON.
export function updateLastGraphs(prevJson: string | null, results: PluginResult[], selectionsJson: string | null): string {
  const keys = currentKeys(selectionsJson);
  let prev: any = {};
  try { prev = JSON.parse(prevJson || '{}') || {}; } catch (e) { prev = {}; }
  const sels: (PluginSelection | null)[] = parseSelections(selectionsJson);
  const out: { [key: string]: StoredGraph } = {};
  Object.keys(prev).forEach((k) => { if (keys[k] && validGraph(prev[k])) { out[k] = prev[k]; } });
  results.forEach((r) => {
    if (!r.series || r.series.pts.length < 1 || r.series.pts.length > MAX_STORED_POINTS || r.slot < 0 || r.slot >= sels.length || !sels[r.slot]) { return; }
    const row = cleanSel(sels[r.slot]);
    if (row && keys[selKey(row)]) {
      const rec: StoredGraph = { p: r.series.pts.slice(), n: r.series.nowP };
      if (r.series.ticks) { rec.t = r.series.ticks.slice(); }
      out[selKey(row)] = rec;
    }
  });
  const ks = Object.keys(out);
  for (let i = MAX_STORED_GRAPHS; i < ks.length; i++) { delete out[ks[i]]; }
  return JSON.stringify(out);
}

// The catalogue's `lg`: the stored graphs restricted to the current selections, or null when none.
export function bakeLastGraphs(json: string | null, selectionsJson: string | null): { [key: string]: StoredGraph } | null {
  try {
    if (typeof json !== 'string' || json === '') { return null; }
    const keys = currentKeys(selectionsJson);
    const src = JSON.parse(json) || {};
    const out: { [key: string]: StoredGraph } = {};
    let n = 0;
    Object.keys(src).forEach((k) => { if (keys[k] && validGraph(src[k]) && n < MAX_STORED_GRAPHS) { out[k] = src[k]; n++; } });
    return n > 0 ? out : null;
  } catch (e) { return null; }
}
