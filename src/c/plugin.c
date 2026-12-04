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

static bool s_colour[PLUGIN_SLOT_COUNT];      // the slot's bitmap is a colour image (own palette), not a theme-coloured icon

static uint16_t s_stored[PLUGIN_SLOT_COUNT];   // persisted icon bytes per slot (0 = none)

#define ICON_ENC_CAP (PERSIST_DATA_MAX_LENGTH - 2)
_Static_assert(PLUGIN_ICON_PERSIST_BUDGET < 4096 - 1500, "icon budget leaves too little of the 4 KB store");

static void forget_stored(uint8_t i) {
  if (s_stored[i]) { persist_delete(PLUGIN_ICON_PERSIST_KEY_BASE + i); s_stored[i] = 0; }
}

static void free_icon(uint8_t i) {
  if (s_icons[i]) { gbitmap_destroy(s_icons[i]); s_icons[i] = NULL; }   // frees its palette too
  s_colour[i] = false;
}

bool Plugin_isWid(uint8_t wid) {
  return wid >= PLUGIN_WID_BASE && wid < PLUGIN_WID_BASE + PLUGIN_SLOT_COUNT;
}

static void save(void) {
  for (int b = 0; b < PLUGIN_PERSIST_BLOBS; b++) {
    persist_write_data(PLUGIN_PERSIST_KEY_BASE + b, &Plugin_slots[b * PLUGIN_SLOTS_PER_BLOB], BLOB_BYTES);
  }
}

void Plugin_parse(const char *data) {
  if (PluginSlots_parse(data, Plugin_slots) > 0) {
    for (uint8_t i = 0; i < PLUGIN_SLOT_COUNT; i++) {   // a slot that no longer has an icon drops its bitmap
      if (!Plugin_slots[i].hasIcon) { free_icon(i); forget_stored(i); }
    }
    save();
  }
}

bool Plugin_isIconWid(uint8_t wid) {
  return Plugin_isWid(wid) && Plugin_slots[wid - PLUGIN_WID_BASE].has
      && Plugin_slots[wid - PLUGIN_WID_BASE].kind == PLUGIN_KIND_ICON;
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
                       const uint8_t *pixels, bool colour) {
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
  s_colour[slot] = colour;
  return true;
}

// Persist the icon unless the identical record is already stored. A theme icon is [w][h][RLE]; a colour image is
// [0][w][h][palLen][palette][4-bit runs] (PluginIcon_colourEncode). An image that does not encode into one value or
// would exceed the budget is not stored (and its old record is dropped).
static void persist_icon(uint8_t slot, uint8_t w, uint8_t h, const uint8_t *palette, uint8_t paletteLen,
                         const uint8_t *pixels, bool colour) {
  const uint32_t key = PLUGIN_ICON_PERSIST_KEY_BASE + slot;
  uint8_t *rec = (uint8_t *)malloc(2 * PERSIST_DATA_MAX_LENGTH);   // heap, not the small app stack
  if (!rec) { return; }
  size_t len;
  if (colour) {
    len = PluginIcon_colourEncode(pixels, w, h, palette, paletteLen, rec, PERSIST_DATA_MAX_LENGTH);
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
                    const uint8_t *pixels, uint16_t pixelLen, bool colour) {
  if (slot >= PLUGIN_SLOT_COUNT || !Plugin_slots[slot].has || !Plugin_slots[slot].hasIcon || !palette || !pixels
      || !(colour ? PluginIcon_validColour(w, h, paletteLen, pixelLen) : PluginIcon_valid(w, h, paletteLen, pixelLen))) { return; }
  if (build_icon(slot, w, h, palette, (uint8_t)paletteLen, pixels, colour)) {
    persist_icon(slot, w, h, palette, (uint8_t)paletteLen, pixels, colour);
  }
}

// Restore the persisted icons of the slots that still expect one; anything else is deleted.
static void load_icons(void) {
  static const uint8_t theme_palette[PLUGIN_ICON_PALETTE_LEN] = { 0xC0, 0xFF, 0x00 };   // black, white, clear
  uint8_t *buf = (uint8_t *)malloc(PERSIST_DATA_MAX_LENGTH + PLUGIN_ICON_MAX_PIXELS);
  for (uint8_t i = 0; i < PLUGIN_SLOT_COUNT; i++) {
    const uint32_t key = PLUGIN_ICON_PERSIST_KEY_BASE + i;
    if (!persist_exists(key)) { continue; }
    const int len = persist_get_size(key);
    bool ok = buf && Plugin_slots[i].has && Plugin_slots[i].hasIcon && len > 3 && len <= PERSIST_DATA_MAX_LENGTH
        && persist_read_data(key, buf, len) == len;
    if (ok) {
      uint8_t *pix = buf + PERSIST_DATA_MAX_LENGTH;
      if (buf[0] == PLUGIN_ICON_COLOUR_MARK) {
        uint8_t w, h, pal[PLUGIN_ICON_MAX_PALETTE], pl;
        ok = PluginIcon_colourDecode(buf, (size_t)len, &w, &h, pal, &pl, pix) && build_icon(i, w, h, pal, pl, pix, true);
      } else {
        const uint8_t w = buf[0], h = buf[1];
        ok = w >= 1 && w <= PLUGIN_ICON_MAX_DIM && h >= 1 && h <= PLUGIN_ICON_MAX_DIM
          && PluginIcon_rleDecode(buf + 2, (size_t)len - 2, w, h, pix)
          && build_icon(i, w, h, theme_palette, PLUGIN_ICON_PALETTE_LEN, pix, false);
      }
    }
    if (ok) { s_stored[i] = (uint16_t)len; } else { persist_delete(key); }
  }
  free(buf);
}

void Plugin_iconSize(uint8_t wid, int target_h, int *w, int *h) {
  GBitmap *bmp = Plugin_icon(wid);
  if (!bmp) {   // not arrived yet: the box of its size (WL_ICON_H without a target)
    *w = *h = target_h > 0 ? target_h : WL_ICON_H;
    return;
  }
  GRect b = gbitmap_get_bounds(bmp);
  if (target_h <= 0) { *w = b.size.w; *h = b.size.h; return; }
  wl_plugin_icon_fit(b.size.w, b.size.h, target_h, w, h);
}

// The bitmap scaled to the fitted size by nearest neighbour (wl_plugin_icon_src), one filled run per row segment of a
// colour. Not stored anywhere: the persisted bitmap stays as the phone sent it.
static void draw_icon_scaled(GContext *g, GBitmap *bmp, GPoint origin, const GColor *pal, int dw, int dh) {
  GRect b = gbitmap_get_bounds(bmp);
  const uint8_t *data = gbitmap_get_data(bmp);
  const int stride = gbitmap_get_bytes_per_row(bmp);
  if (!data) { return; }
  for (int y = 0; y < dh; y++) {
    const uint8_t *row = data + wl_plugin_icon_src(y, dh, b.size.h) * stride;
    int x = 0;
    while (x < dw) {
      int sx = wl_plugin_icon_src(x, dw, b.size.w);
      uint8_t idx = (sx & 1) ? (row[sx >> 1] & 0x0f) : (row[sx >> 1] >> 4);
      int e = x + 1;
      while (e < dw) {
        int ex = wl_plugin_icon_src(e, dw, b.size.w);
        uint8_t ei = (ex & 1) ? (row[ex >> 1] & 0x0f) : (row[ex >> 1] >> 4);
        if (ei != idx) { break; }
        e++;
      }
      GColor c = pal[idx];   // the palette has 16 entries, zero (clear) past the used ones
      if (((c.argb >> 6) & 3) != 0) {
        graphics_context_set_fill_color(g, c);
        graphics_fill_rect(g, GRect(origin.x + x, origin.y + y, e - x, 1), 0, GCornerNone);
      }
      x = e;
    }
  }
}

void Plugin_drawIcon(GContext *g, uint8_t wid, GPoint origin, GColor stroke, GColor fill, int target_h) {
  GBitmap *bmp = Plugin_icon(wid);
  if (!bmp) { return; }
  GColor *pal = gbitmap_get_palette(bmp);
  if (!s_colour[wid - PLUGIN_WID_BASE]) {   // a colour image keeps its own colours
    for (uint8_t i = 0; i < PLUGIN_ICON_PALETTE_LEN; i++) { pal[i].argb = PluginIcon_colour(i, stroke.argb, fill.argb); }
  }
  GRect b = gbitmap_get_bounds(bmp);
  int dw, dh;
  Plugin_iconSize(wid, target_h, &dw, &dh);
  if (dw == b.size.w && dh == b.size.h) {
    graphics_context_set_compositing_mode(g, GCompOpSet);
    graphics_draw_bitmap_in_rect(g, bmp, GRect(origin.x, origin.y, b.size.w, b.size.h));
  } else {
    draw_icon_scaled(g, bmp, origin, pal, dw, dh);
  }
}

void Plugin_deinit(void) {
  for (uint8_t i = 0; i < PLUGIN_SLOT_COUNT; i++) { free_icon(i); }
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
    if (Plugin_slots[i].kind > PLUGIN_KIND_DATE) { Plugin_slots[i].kind = PLUGIN_KIND_NUMBER; }   // a timestamp / date slot stays one across a restart
    if (Plugin_slots[i].hasIcon > 1) { Plugin_slots[i].hasIcon = 1; }
    if (Plugin_slots[i].has_raw > 1) { Plugin_slots[i].has_raw = 1; }
    Plugin_slots[i].value[PLUGIN_VALUE_LEN - 1] = '\0';
    Plugin_slots[i].unit[PLUGIN_UNIT_LEN - 1] = '\0';
  }
  load_icons();
}
