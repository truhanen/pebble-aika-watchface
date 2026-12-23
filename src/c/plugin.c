// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

#include <pebble.h>
#include <string.h>
#include <stdlib.h>
#include "plugin.h"
#include "widget_layout_calc.h"

#define BLOB_BYTES (sizeof(PluginSlot) * PLUGIN_SLOTS_PER_BLOB)

_Static_assert(BLOB_BYTES <= PERSIST_DATA_MAX_LENGTH, "plugin slot blob does not fit one persist value");
_Static_assert(sizeof(PluginSlot) == 32, "PluginSlot layout is persisted: a change must be deliberate (old blobs are dropped by size)");
_Static_assert(PLUGIN_SLOTS_PER_BLOB * PLUGIN_PERSIST_BLOBS == PLUGIN_SLOT_COUNT, "slots must fill whole blobs");

PluginSlot Plugin_slots[PLUGIN_SLOT_COUNT];
static GBitmap *s_icons[PLUGIN_SLOT_COUNT];   // one blank 4bpp-palette bitmap per received icon

static uint8_t s_mode[PLUGIN_SLOT_COUNT];     // PLUGIN_ICON_MODE_*: theme-coloured icon, colour image (own palette), antialiased theme icon, or either of the last two with a background class (an icon stack's halo)
static uint8_t s_pal_len[PLUGIN_SLOT_COUNT];  // palette entries of the bitmap (the last one of a mode 4 image is the background class)

static uint16_t s_stored[PLUGIN_SLOT_COUNT];   // persisted icon bytes per slot (0 = none): an icon record, or a graph slot's series record
// A graph slot's points: malloc'd (NULL = none (yet)). Persisted under the slot's icon key.
typedef struct {
  uint8_t n, nowP;
  PluginTicks ticks;
  uint8_t pts[];
} Series;
static Series *s_series[PLUGIN_SLOT_COUNT];

#define ICON_ENC_CAP (PERSIST_DATA_MAX_LENGTH - 2)
_Static_assert(PLUGIN_ICON_PERSIST_BUDGET < 4096 - 1500, "icon budget leaves too little of the 4 KB store");

static void forget_stored(uint8_t i) {
  if (s_stored[i]) { persist_delete(PLUGIN_ICON_PERSIST_KEY_BASE + i); s_stored[i] = 0; }
}

static void free_icon(uint8_t i) {
  if (s_icons[i]) { gbitmap_destroy(s_icons[i]); s_icons[i] = NULL; }   // frees its palette too
  s_mode[i] = PLUGIN_ICON_MODE_THEME;
}

static void free_series(uint8_t i) {
  if (s_series[i]) { free(s_series[i]); s_series[i] = NULL; }
}

bool Plugin_isWid(uint8_t wid) {
  return wid >= PLUGIN_WID_BASE && wid < PLUGIN_WID_BASE + PLUGIN_SLOT_COUNT;
}

// Persist only the blobs whose bytes differ from the RAM copy `old` (a flash write per blob costs more than a compare).
static void save_changed(uint32_t mask) {
  for (int b = 0; b < PLUGIN_PERSIST_BLOBS; b++) {
    if (mask & (1u << b)) {
      persist_write_data(PLUGIN_PERSIST_KEY_BASE + b, &Plugin_slots[b * PLUGIN_SLOTS_PER_BLOB], BLOB_BYTES);
    }
  }
}

bool Plugin_parse(const char *data) {
  static PluginSlot next[PLUGIN_SLOT_COUNT];   // static: 1 KB is too much for the app stack
  memcpy(next, Plugin_slots, sizeof(next));
  if (PluginSlots_parse(data, next) == 0) { return false; }
  const uint32_t mask = PluginSlots_changedBlobs(Plugin_slots, next, PLUGIN_PERSIST_BLOBS, PLUGIN_SLOTS_PER_BLOB);
  if (mask == 0) { return false; }
  memcpy(Plugin_slots, next, sizeof(next));
  for (uint8_t i = 0; i < PLUGIN_SLOT_COUNT; i++) {
    if (Plugin_slots[i].has && Plugin_slots[i].kind == PLUGIN_KIND_GRAPH) {   // a graph slot keeps its points (and their record), no bitmap
      free_icon(i);
      if (!s_series[i]) { forget_stored(i); }   // a stored record without points is an old icon's
    } else {
      if (s_series[i]) { free_series(i); forget_stored(i); }   // no longer a graph
      if (!Plugin_slots[i].hasIcon) { free_icon(i); forget_stored(i); }   // a slot that no longer has an icon drops its bitmap
    }
  }
  save_changed(mask);
  return true;
}

bool Plugin_isIconWid(uint8_t wid) {
  return Plugin_isWid(wid) && Plugin_slots[wid - PLUGIN_WID_BASE].has
      && Plugin_slots[wid - PLUGIN_WID_BASE].kind == PLUGIN_KIND_ICON;
}

bool Plugin_isGraphWid(uint8_t wid) {
  return Plugin_isWid(wid) && Plugin_slots[wid - PLUGIN_WID_BASE].has && Plugin_slots[wid - PLUGIN_WID_BASE].kind == PLUGIN_KIND_GRAPH;
}

const uint8_t *Plugin_series(uint8_t wid, uint8_t *n, uint8_t *nowP, PluginTicks *ticks) {
  if (!Plugin_isGraphWid(wid)) { return NULL; }
  const Series *s = s_series[wid - PLUGIN_WID_BASE];
  if (!s) { return NULL; }
  *n = s->n;
  *nowP = s->nowP;
  if (ticks) { *ticks = s->ticks; }
  return s->pts;
}

bool Plugin_seriesMissing(uint8_t wid) {
  return Plugin_isGraphWid(wid) && s_series[wid - PLUGIN_WID_BASE] == NULL;
}

// Persist the series record under the slot's icon key (the icon budget) unless the identical one is stored.
static void persist_series(uint8_t slot, const Series *s) {
  const uint32_t key = PLUGIN_ICON_PERSIST_KEY_BASE + slot;
  uint8_t rec[PLUGIN_SERIES_REC_MAX], old[PLUGIN_SERIES_REC_MAX];
  const size_t len = PluginSeries_encode(s->n, s->nowP, &s->ticks, s->pts, rec, sizeof(rec));
  uint32_t total = 0;
  for (uint8_t i = 0; i < PLUGIN_SLOT_COUNT; i++) { if (i != slot) { total += s_stored[i]; } }
  if (len == 0 || total + len > PLUGIN_ICON_PERSIST_BUDGET) {
    forget_stored(slot);
  } else if (!(s_stored[slot] == len && persist_get_size(key) == (int)len
               && persist_read_data(key, old, len) == (int)len && memcmp(rec, old, len) == 0)) {
    s_stored[slot] = persist_write_data(key, rec, len) == (int)len ? (uint16_t)len : 0;
  }
}

// The slot's buffer for n points (a fresh one when the size changes), or NULL when there is no memory.
static Series *series_buffer(uint8_t slot, uint8_t n) {
  Series *buf = s_series[slot];
  if (!buf || buf->n != n) {
    buf = (Series *)malloc(sizeof(Series) + n);
    if (!buf) { return NULL; }
    free_series(slot);
    s_series[slot] = buf;
  }
  buf->n = n;
  return buf;
}

void Plugin_setSeries(uint8_t slot, uint8_t n, uint8_t nowP, const PluginTicks *ticks, const uint8_t *pts) {
  if (slot >= PLUGIN_SLOT_COUNT || !Plugin_isGraphWid(PLUGIN_WID_BASE + slot) || !ticks || !pts || n == 0 || n > PLUGIN_SERIES_MAX) { return; }
  for (uint8_t i = 0; i < n; i++) { if (!PluginSeries_pointOk(pts[i])) { return; } }
  Series *buf = series_buffer(slot, n);
  if (!buf) { return; }
  buf->nowP = nowP;
  buf->ticks = *ticks;
  memcpy(buf->pts, pts, n);
  persist_series(slot, buf);
}

void Plugin_setSeriesMessage(const uint8_t *data, size_t len) {
  size_t pos = 0;
  uint8_t slot, n, nowP;
  PluginTicks ticks;
  const uint8_t *pts;
  while (PluginSeries_next(data, len, &pos, &slot, &n, &nowP, &ticks, &pts)) { Plugin_setSeries(slot, n, nowP, &ticks, pts); }
}

GBitmap *Plugin_icon(uint8_t wid) {
  return (Plugin_isWid(wid) && Plugin_slots[wid - PLUGIN_WID_BASE].has && Plugin_slots[wid - PLUGIN_WID_BASE].hasIcon)
      ? s_icons[wid - PLUGIN_WID_BASE] : NULL;
}

bool Plugin_iconMissing(uint8_t wid) {
  return Plugin_isWid(wid) && Plugin_slots[wid - PLUGIN_WID_BASE].has && Plugin_slots[wid - PLUGIN_WID_BASE].hasIcon
      && Plugin_icon(wid) == NULL;
}

// Build the slot's bitmap from rows of ceil(w/2) bytes. A theme icon's 3-entry palette is tinted at draw time; a colour
// image keeps its own palette (a transparent entry stays clear, any other is made opaque; indices past the palette are clear).
static bool build_icon(uint8_t slot, uint8_t w, uint8_t h, const uint8_t *palette, uint8_t paletteLen,
                       const uint8_t *pixels, uint8_t mode) {
  const bool colour = mode == PLUGIN_ICON_MODE_COLOUR || mode == PLUGIN_ICON_MODE_BG_COLOUR;
  GColor *pal = (GColor *)malloc(16 * sizeof(GColor));   // 4bpp palette: 16 entries
  if (!pal) { return false; }
  memset(pal, 0, 16 * sizeof(GColor));
  GBitmap *bmp = gbitmap_create_blank_with_palette(GSize(w, h), GBitmapFormat4BitPalette, pal, true);
  if (!bmp) { free(pal); return false; }
  PluginIcon_copyRows(gbitmap_get_data(bmp), gbitmap_get_bytes_per_row(bmp), pixels, w, h);
  for (uint8_t i = 0; i < paletteLen; i++) {
    pal[i].argb = colour ? (uint8_t)(((palette[i] >> 6) == 0) ? 0x00 : (palette[i] | 0xC0)) : palette[i];
  }
  free_icon(slot);
  s_icons[slot] = bmp;
  s_mode[slot] = mode;
  s_pal_len[slot] = paletteLen;
  return true;
}

// Persist the icon unless the identical record is already stored. A theme icon is [w][h][RLE]; a colour image is
// [0][w][h][palLen][palette][4-bit runs] (PluginIcon_colourEncode). An image that does not encode into one value or
// would exceed the budget is not stored (and its old record is dropped).
static void persist_icon(uint8_t slot, uint8_t w, uint8_t h, const uint8_t *palette, uint8_t paletteLen,
                         const uint8_t *pixels, uint8_t mode) {
  const bool colour = mode == PLUGIN_ICON_MODE_COLOUR;
  const uint32_t key = PLUGIN_ICON_PERSIST_KEY_BASE + slot;
  uint8_t *rec = (uint8_t *)malloc(2 * PERSIST_DATA_MAX_LENGTH);   // heap, not the small app stack
  if (!rec) { return; }
  size_t len;
  if (colour) {
    len = PluginIcon_colourEncode(pixels, w, h, palette, paletteLen, rec, PERSIST_DATA_MAX_LENGTH);
  } else if (mode == PLUGIN_ICON_MODE_BG_COLOUR) {
    len = PluginIcon_colourBgEncode(pixels, w, h, palette, paletteLen, rec, PERSIST_DATA_MAX_LENGTH);
  } else if (mode == PLUGIN_ICON_MODE_BG) {
    len = PluginIcon_bgEncode(pixels, w, h, rec, PERSIST_DATA_MAX_LENGTH);
  } else if (mode == PLUGIN_ICON_MODE_AA) {
    len = PluginIcon_aaEncode(pixels, w, h, rec, PERSIST_DATA_MAX_LENGTH);
  } else {
    size_t n = PluginIcon_rleEncode(pixels, w, h, rec + 2, ICON_ENC_CAP);
    len = n == 0 ? 0 : n + 2;
    rec[0] = w; rec[1] = h;
  }
  uint32_t total = 0;
  for (uint8_t i = 0; i < PLUGIN_SLOT_COUNT; i++) { if (i != slot) { total += s_stored[i]; } }
  if (len == 0 || total + len > PLUGIN_ICON_PERSIST_BUDGET) {
    forget_stored(slot);
  } else if (!(s_stored[slot] == len && persist_get_size(key) == (int)len
               && persist_read_data(key, rec + PERSIST_DATA_MAX_LENGTH, len) == (int)len
               && memcmp(rec, rec + PERSIST_DATA_MAX_LENGTH, len) == 0)) {
    s_stored[slot] = persist_write_data(key, rec, len) == (int)len ? (uint16_t)len : 0;
  }
  free(rec);
}

void Plugin_setIcon(uint8_t slot, uint8_t w, uint8_t h, const uint8_t *palette, uint16_t paletteLen,
                    const uint8_t *pixels, uint16_t pixelLen, uint8_t mode) {
  if (mode > PLUGIN_ICON_MODE_BG_COLOUR) { mode = PLUGIN_ICON_MODE_THEME; }
  if (slot >= PLUGIN_SLOT_COUNT || !Plugin_slots[slot].has || !Plugin_slots[slot].hasIcon || !palette || !pixels
      || !(mode == PLUGIN_ICON_MODE_COLOUR ? PluginIcon_validColour(w, h, paletteLen, pixelLen)
         : (mode == PLUGIN_ICON_MODE_BG_COLOUR ? PluginIcon_validColourBg(w, h, paletteLen, pixelLen)
         : (mode == PLUGIN_ICON_MODE_BG ? PluginIcon_validBg(w, h, paletteLen, pixelLen)
         : (mode == PLUGIN_ICON_MODE_AA ? PluginIcon_validAA(w, h, paletteLen, pixelLen)
                                        : PluginIcon_valid(w, h, paletteLen, pixelLen)))))) { return; }
  if (build_icon(slot, w, h, palette, (uint8_t)paletteLen, pixels, mode)) {
    persist_icon(slot, w, h, palette, (uint8_t)paletteLen, pixels, mode);
  }
}

// Restore the persisted icons of the slots that still expect one; anything else is deleted.
static void load_icons(void) {
  static const uint8_t theme_palette[PLUGIN_ICON_BG_PALETTE_LEN] = { 0xC0, 0xFF, 0x00, 0xC0, 0xC0, 0xC0 };   // black, white, clear (+ the two blend placeholders)
  uint8_t *buf = (uint8_t *)malloc(PERSIST_DATA_MAX_LENGTH + PLUGIN_ICON_MAX_PIXELS);
  for (uint8_t i = 0; i < PLUGIN_SLOT_COUNT; i++) {
    const uint32_t key = PLUGIN_ICON_PERSIST_KEY_BASE + i;
    if (!persist_exists(key)) { continue; }
    const int len = persist_get_size(key);
    if (buf && Plugin_slots[i].has && Plugin_slots[i].kind == PLUGIN_KIND_GRAPH) {   // a graph slot's series record
      uint8_t n, nowP, pts[PLUGIN_SERIES_MAX];
      PluginTicks ticks;
      if (len > 0 && len <= PLUGIN_SERIES_REC_MAX && persist_read_data(key, buf, len) == len
          && PluginSeries_decode(buf, (size_t)len, &n, &nowP, &ticks, pts)) {
        Series *s = series_buffer(i, n);
        if (s) {
          s->nowP = nowP; s->ticks = ticks; memcpy(s->pts, pts, n);
          s_stored[i] = (uint16_t)len;
          continue;
        }
      }
      persist_delete(key);   // a record of an older format (mark 0x83) or a corrupt one: the points are asked for again
      continue;
    }
    bool ok = buf && Plugin_slots[i].has && Plugin_slots[i].hasIcon && len > 3 && len <= PERSIST_DATA_MAX_LENGTH
        && persist_read_data(key, buf, len) == len;
    if (ok) {
      uint8_t *pix = buf + PERSIST_DATA_MAX_LENGTH;
      if (buf[0] == PLUGIN_ICON_COLOUR_MARK) {
        uint8_t w, h, pal[PLUGIN_ICON_MAX_PALETTE], pl;
        ok = PluginIcon_colourDecode(buf, (size_t)len, &w, &h, pal, &pl, pix) && build_icon(i, w, h, pal, pl, pix, PLUGIN_ICON_MODE_COLOUR);
      } else if (buf[0] == PLUGIN_ICON_COLOUR_BG_MARK) {
        uint8_t w, h, pal[PLUGIN_ICON_MAX_PALETTE], pl;
        ok = PluginIcon_colourBgDecode(buf, (size_t)len, &w, &h, pal, &pl, pix) && build_icon(i, w, h, pal, pl, pix, PLUGIN_ICON_MODE_BG_COLOUR);
      } else if (buf[0] == PLUGIN_ICON_BG_MARK) {
        uint8_t w, h;
        ok = PluginIcon_bgDecode(buf, (size_t)len, &w, &h, pix)
          && build_icon(i, w, h, theme_palette, PLUGIN_ICON_BG_PALETTE_LEN, pix, PLUGIN_ICON_MODE_BG);
      } else if (buf[0] == PLUGIN_ICON_AA_MARK) {
        uint8_t w, h;
        ok = PluginIcon_aaDecode(buf, (size_t)len, &w, &h, pix)
          && build_icon(i, w, h, theme_palette, PLUGIN_ICON_AA_PALETTE_LEN, pix, PLUGIN_ICON_MODE_AA);
      } else {
        const uint8_t w = buf[0], h = buf[1];
        ok = w >= 1 && w <= PLUGIN_ICON_MAX_DIM && h >= 1 && h <= PLUGIN_ICON_MAX_DIM
          && PluginIcon_rleDecode(buf + 2, (size_t)len - 2, w, h, pix)
          && build_icon(i, w, h, theme_palette, PLUGIN_ICON_PALETTE_LEN, pix, PLUGIN_ICON_MODE_THEME);
      }
    }
    if (ok) { s_stored[i] = (uint16_t)len; } else { persist_delete(key); }
  }
  free(buf);
}

void Plugin_iconSize(uint8_t wid, int placeholder_h, int *w, int *h) {
  GBitmap *bmp = Plugin_icon(wid);
  if (!bmp) {   // not arrived yet: a box of the requested size (WL_ICON_H without one)
    *w = *h = placeholder_h > 0 ? placeholder_h : WL_ICON_H;
    return;
  }
  GRect b = gbitmap_get_bounds(bmp);
  *w = b.size.w;
  *h = b.size.h;
}

// The palette of this draw: the theme colours of a theme icon, the blends of an antialiased one, the colour behind the widget for the
// background class (index 5 of a mode 3 icon, the last entry of a mode 4 image); a colour image keeps its own colours.
static void set_palette(GBitmap *bmp, uint8_t slot, GColor stroke, GColor fill, GColor bg) {
  GColor *pal = gbitmap_get_palette(bmp);
  const uint8_t mode = s_mode[slot];
  if (mode == PLUGIN_ICON_MODE_BG) {
    for (uint8_t i = 0; i < PLUGIN_ICON_BG_PALETTE_LEN; i++) { pal[i].argb = PluginIcon_colourBg(i, stroke.argb, fill.argb, bg.argb); }
  } else if (mode == PLUGIN_ICON_MODE_BG_COLOUR) {
    if (s_pal_len[slot] >= 1) { pal[s_pal_len[slot] - 1].argb = bg.argb; }
  } else if (mode == PLUGIN_ICON_MODE_AA) {   // the two edge levels follow the colours of this draw (theme, alarm highlight, night)
    for (uint8_t i = 0; i < PLUGIN_ICON_AA_PALETTE_LEN; i++) { pal[i].argb = PluginIcon_colourAA(i, stroke.argb, fill.argb, bg.argb); }
  } else if (mode != PLUGIN_ICON_MODE_COLOUR) {   // a colour image keeps its own colours
    for (uint8_t i = 0; i < PLUGIN_ICON_PALETTE_LEN; i++) { pal[i].argb = PluginIcon_colour(i, stroke.argb, fill.argb); }
  }
}

void Plugin_drawSilhouette(GContext *g, uint8_t wid, GPoint origin, GColor color) {
  GBitmap *bmp = Plugin_icon(wid);
  if (!bmp) { return; }
  GColor *pal = gbitmap_get_palette(bmp);
  GColor saved[16];
  memcpy(saved, pal, sizeof(saved));   // a colour image's own colours are not rebuilt by the next draw: put them back
  set_palette(bmp, wid - PLUGIN_WID_BASE, color, color, color);
  for (uint8_t i = 0; i < 16; i++) { if ((pal[i].argb >> 6) != 0) { pal[i].argb = color.argb; } }   // every drawn colour, a colour image's too
  GRect b = gbitmap_get_bounds(bmp);
  graphics_context_set_compositing_mode(g, GCompOpSet);
  graphics_draw_bitmap_in_rect(g, bmp, GRect(origin.x, origin.y, b.size.w, b.size.h));
  memcpy(pal, saved, sizeof(saved));
}

void Plugin_drawIcon(GContext *g, uint8_t wid, GPoint origin, GColor stroke, GColor fill, GColor bg) {
  GBitmap *bmp = Plugin_icon(wid);
  if (!bmp) { return; }
  set_palette(bmp, wid - PLUGIN_WID_BASE, stroke, fill, bg);
  GRect b = gbitmap_get_bounds(bmp);
  graphics_context_set_compositing_mode(g, GCompOpSet);
  graphics_draw_bitmap_in_rect(g, bmp, GRect(origin.x, origin.y, b.size.w, b.size.h));
}

void Plugin_deinit(void) {
  for (uint8_t i = 0; i < PLUGIN_SLOT_COUNT; i++) { free_icon(i); free_series(i); }
}

PluginSlot *Plugin_find(uint8_t wid) {
  return Plugin_isWid(wid) ? PluginSlots_get(Plugin_slots, (uint8_t)(wid - PLUGIN_WID_BASE)) : NULL;
}

void Plugin_init() {
  memset(Plugin_slots, 0, sizeof(Plugin_slots));
  memset(s_stored, 0, sizeof(s_stored));
  // A blob of another size (an older build's slot layout) is dropped, not misread.
  for (int b = 0; b < PLUGIN_PERSIST_BLOBS; b++) {
    const uint32_t key = PLUGIN_PERSIST_KEY_BASE + b;
    PluginSlot *dst = &Plugin_slots[b * PLUGIN_SLOTS_PER_BLOB];
    if (persist_exists(key)
        && (persist_get_size(key) != (int)BLOB_BYTES || persist_read_data(key, dst, BLOB_BYTES) != (int)BLOB_BYTES)) {
      memset(dst, 0, BLOB_BYTES);
    }
  }
  for (int i = 0; i < PLUGIN_SLOT_COUNT; i++) {   // a corrupt blob must not leave unterminated text
    if (Plugin_slots[i].kind > PLUGIN_KIND_GRAPH) { Plugin_slots[i].kind = PLUGIN_KIND_NUMBER; }   // a timestamp / date slot stays one across a restart
    if (Plugin_slots[i].hasIcon > 1) { Plugin_slots[i].hasIcon = 1; }
    if (Plugin_slots[i].has_raw > 1) { Plugin_slots[i].has_raw = 1; }
    Plugin_slots[i].value[PLUGIN_VALUE_LEN - 1] = '\0';
    Plugin_slots[i].unit[PLUGIN_UNIT_LEN - 1] = '\0';
  }
  load_icons();
}
