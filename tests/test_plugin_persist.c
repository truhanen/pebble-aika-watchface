// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// The graph slots of src/c/plugin.c (RAM series, the 0x84 persist record, Plugin_parse keeping it) on the host, against the
// in-memory persist store below and tests/stubs/pebble.h:
// gcc -std=c11 -Wall -I tests/stubs -I src/c -o /tmp/t tests/test_plugin_persist.c src/c/plugin.c src/c/plugin_slots.c src/c/date_format.c src/c/text_case.c src/c/widget_layout_calc.c
#include <pebble.h>
#include "plugin.h"
#include <assert.h>
#include <stdio.h>

#define US "\x1f"

/***** the host persist store and bitmaps *****/
#define KEYS 4096
static uint8_t *s_val[KEYS];
static int s_len[KEYS];
static int s_writes;

bool persist_exists(uint32_t k) { return k < KEYS && s_val[k] != NULL; }
int persist_get_size(uint32_t k) { return persist_exists(k) ? s_len[k] : -1; }
int persist_read_data(uint32_t k, void *b, size_t n) {
  if (!persist_exists(k)) { return -1; }
  size_t m = (size_t)s_len[k] < n ? (size_t)s_len[k] : n;
  memcpy(b, s_val[k], m);
  return (int)m;
}
int persist_write_data(uint32_t k, const void *d, size_t n) {
  free(s_val[k]);
  s_val[k] = malloc(n);
  memcpy(s_val[k], d, n);
  s_len[k] = (int)n;
  s_writes++;
  return (int)n;
}
void persist_delete(uint32_t k) { free(s_val[k]); s_val[k] = NULL; s_len[k] = 0; }

GBitmap *gbitmap_create_blank_with_palette(GSize size, GBitmapFormat f, GColor *pal, bool fr) {
  (void)f; (void)fr;
  GBitmap *b = calloc(1, sizeof(*b));
  b->size = size; b->pal = pal; b->stride = (size.w + 1) / 2;
  b->data = calloc((size_t)b->stride * (size_t)size.h, 1);
  return b;
}
void gbitmap_destroy(GBitmap *b) { if (b) { free(b->pal); free(b->data); free(b); } }
uint8_t *gbitmap_get_data(const GBitmap *b) { return b->data; }
uint16_t gbitmap_get_bytes_per_row(const GBitmap *b) { return (uint16_t)b->stride; }
GColor *gbitmap_get_palette(const GBitmap *b) { return b->pal; }
GRect gbitmap_get_bounds(const GBitmap *b) { return GRect(0, 0, b->size.w, b->size.h); }
void graphics_context_set_compositing_mode(GContext *g, GCompOp m) { (void)g; (void)m; }
void graphics_draw_bitmap_in_rect(GContext *g, const GBitmap *b, GRect r) { (void)g; (void)b; (void)r; }

#define KEY(slot) (PLUGIN_ICON_PERSIST_KEY_BASE + (slot))

static const PluginTicks TK = { 10, 512, 100, 3200 };

static void set_series(uint8_t slot, uint8_t n, uint8_t nowP, const uint8_t *pts) { Plugin_setSeries(slot, n, nowP, &TK, pts); }

int main(void) {
  Plugin_init();
  uint8_t n, nowP;
  const uint8_t pts[6] = { 0, 50, 255, 250, 125, 10 };

  // a series for a slot that is no graph (yet) is ignored
  set_series(4, 6, 2, pts);
  assert(Plugin_series(PLUGIN_WID_BASE + 4, &n, &nowP, NULL) == NULL && !persist_exists(KEY(4)));

  // PluginData makes slot 4 a graph without points: missing until they arrive
  assert(Plugin_parse("4" US "~" US "mm" US "0" US "3.5" US ""));
  assert(Plugin_isGraphWid(PLUGIN_WID_BASE + 4) && Plugin_seriesMissing(PLUGIN_WID_BASE + 4));
  assert(Plugin_icon(PLUGIN_WID_BASE + 4) == NULL && !Plugin_iconMissing(PLUGIN_WID_BASE + 4));

  // a PluginSeries message with two records (the second is for a non-graph slot and is dropped)
  uint8_t msg[] = { 4, 6, 2, 10, 0, 0, 2, 100, 0, 0x80, 0x0C, 0, 50, 255, 250, 125, 10,   7, 2, 255, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2 };
  Plugin_setSeriesMessage(msg, sizeof(msg));
  const uint8_t *got = Plugin_series(PLUGIN_WID_BASE + 4, &n, &nowP, NULL);
  assert(got && n == 6 && nowP == 2 && memcmp(got, pts, 6) == 0);
  assert(!Plugin_seriesMissing(PLUGIN_WID_BASE + 4) && Plugin_series(PLUGIN_WID_BASE + 7, &n, &nowP, NULL) == NULL);
  assert(persist_get_size(KEY(4)) == 17 && s_val[KEY(4)][0] == PLUGIN_SERIES_MARK && s_val[KEY(4)][1] == 6 && s_val[KEY(4)][2] == 2);
  PluginTicks tk;
  assert(Plugin_series(PLUGIN_WID_BASE + 4, &n, &nowP, &tk) && tk.x0 == 10 && tk.x_pitch == 512 && tk.y0 == 100 && tk.y_pitch == 3200);

  // an invalid point (251) is refused whole; the old points stay
  const uint8_t bad[3] = { 1, 251, 3 };
  set_series(4, 3, 0, bad);
  got = Plugin_series(PLUGIN_WID_BASE + 4, &n, &nowP, NULL);
  assert(got && n == 6);

  // the same record again writes nothing
  int w = s_writes;
  set_series(4, 6, 2, pts);
  assert(s_writes == w);
  // another size replaces the buffer and the record
  const uint8_t two[2] = { 20, 30 };
  set_series(4, 2, 255, two);
  got = Plugin_series(PLUGIN_WID_BASE + 4, &n, &nowP, NULL);
  assert(got && n == 2 && nowP == PLUGIN_SERIES_NONE && got[1] == 30 && persist_get_size(KEY(4)) == 13);

  // Plugin_parse of the same graph slot with a new reading keeps the points and their record
  assert(Plugin_parse("4" US "~" US "mm" US "0" US "9" US ""));
  assert(Plugin_series(PLUGIN_WID_BASE + 4, &n, &nowP, NULL) != NULL && persist_get_size(KEY(4)) == 13);

  // a restart: the slot blob and the record come back
  Plugin_deinit();
  Plugin_init();
  got = Plugin_series(PLUGIN_WID_BASE + 4, &n, &nowP, NULL);
  assert(Plugin_isGraphWid(PLUGIN_WID_BASE + 4) && got && n == 2 && got[0] == 20 && nowP == PLUGIN_SERIES_NONE);

  // a corrupt record is dropped at start-up (the slot is then missing its points: the cold refresh refetches)
  s_val[KEY(4)][PLUGIN_SERIES_HEAD] = 251;
  Plugin_deinit();
  Plugin_init();
  assert(Plugin_seriesMissing(PLUGIN_WID_BASE + 4) && !persist_exists(KEY(4)));

  // a record of the version before the ticks (mark 0x83), long and short: dropped at start-up, never read as points or an icon
  for (int len = 7; len <= 40; len += 33) {
    uint8_t old[40] = { 0x83, (uint8_t)(len - 3), 1 };
    persist_write_data(KEY(4), old, (size_t)len);
    Plugin_deinit();
    Plugin_init();
    assert(Plugin_seriesMissing(PLUGIN_WID_BASE + 4) && !persist_exists(KEY(4)) && Plugin_icon(PLUGIN_WID_BASE + 4) == NULL);
  }

  // budget: 32 x 107 bytes does not fit PLUGIN_ICON_PERSIST_BUDGET; a graph that does not fit is shown, not stored
  uint8_t full[PLUGIN_SERIES_MAX];
  for (int i = 0; i < PLUGIN_SERIES_MAX; i++) { full[i] = (uint8_t)(i * 2); }
  char data[32 * 16 + 1];
  data[0] = '\0';
  for (int s = 0; s < 32; s++) { sprintf(data + strlen(data), "%d" US "~" US "" US "0" US "" US, s); }
  assert(Plugin_parse(data));
  int stored = 0;
  for (int s = 0; s < 32; s++) {
    set_series((uint8_t)s, PLUGIN_SERIES_MAX, (uint8_t)s, full);
    assert(Plugin_series(PLUGIN_WID_BASE + s, &n, &nowP, NULL) != NULL && n == PLUGIN_SERIES_MAX);   // always shown
    if (persist_exists(KEY(s))) { stored += persist_get_size(KEY(s)); }
  }
  assert(stored <= PLUGIN_ICON_PERSIST_BUDGET && stored >= PLUGIN_ICON_PERSIST_BUDGET - PLUGIN_SERIES_REC_MAX);
  assert(!persist_exists(KEY(31)));   // the last ones did not fit

  // the slot stops being a graph: points and record go; becoming a graph again starts without points
  assert(Plugin_parse("0" US "12" US "mm" US "0" US "12" US ""));
  assert(!Plugin_isGraphWid(PLUGIN_WID_BASE) && Plugin_series(PLUGIN_WID_BASE, &n, &nowP, NULL) == NULL && !persist_exists(KEY(0)));
  assert(Plugin_parse("0" US "~" US "mm" US "0" US "12" US ""));
  assert(Plugin_seriesMissing(PLUGIN_WID_BASE));

  // a graph slot turning into an icon slot drops the series record (the bitmap comes later)
  assert(persist_exists(KEY(1)));
  assert(Plugin_parse("1" US "@" US "" US "1" US ""));
  assert(Plugin_series(PLUGIN_WID_BASE + 1, &n, &nowP, NULL) == NULL && !persist_exists(KEY(1)) && Plugin_iconMissing(PLUGIN_WID_BASE + 1));

  Plugin_deinit();
  printf("PASS\n");
  return 0;
}
