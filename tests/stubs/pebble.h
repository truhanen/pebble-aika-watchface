// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#pragma once
// A host stand-in for <pebble.h>: just what src/c/plugin.c touches, with an in-memory persist store, so
// tests/test_plugin_persist.c can run the real Plugin_parse / series / persist code. Bitmaps are tracked, not drawn.
#include <stdbool.h>
#include <stdint.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>

#define PERSIST_DATA_MAX_LENGTH 256

typedef struct { uint8_t argb; } GColor;
typedef struct { int w, h; } GSize;
typedef struct { int x, y; } GPoint;
typedef struct { GPoint origin; GSize size; } GRect;
typedef struct GContext GContext;
typedef struct GBitmap { GSize size; GColor *pal; uint8_t *data; int stride; } GBitmap;
typedef enum { GBitmapFormat4BitPalette } GBitmapFormat;
typedef enum { GCompOpSet } GCompOp;
#define GSize(w, h) ((GSize){ (w), (h) })
#define GRect(x, y, w, h) ((GRect){ { (x), (y) }, { (w), (h) } })

GBitmap *gbitmap_create_blank_with_palette(GSize size, GBitmapFormat f, GColor *pal, bool free_on_destroy);
void gbitmap_destroy(GBitmap *b);
uint8_t *gbitmap_get_data(const GBitmap *b);
uint16_t gbitmap_get_bytes_per_row(const GBitmap *b);
GColor *gbitmap_get_palette(const GBitmap *b);
GRect gbitmap_get_bounds(const GBitmap *b);
void graphics_context_set_compositing_mode(GContext *g, GCompOp m);
void graphics_draw_bitmap_in_rect(GContext *g, const GBitmap *b, GRect r);

bool persist_exists(uint32_t key);
int persist_get_size(uint32_t key);
int persist_read_data(uint32_t key, void *buffer, size_t size);
int persist_write_data(uint32_t key, const void *data, size_t size);
void persist_delete(uint32_t key);
