// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

#pragma once
#include <pebble.h>
#include "plugin_slots.h"

// The slot table is persisted in PLUGIN_PERSIST_BLOBS blobs of PLUGIN_SLOTS_PER_BLOB slots
// (one persist value is capped at 256 bytes), keys PLUGIN_PERSIST_KEY_BASE + n.
// 310-318 were the electricity / crypto / currency blobs (deleted at start-up, never reused), 319 is the poll state, so 320..323 are ours.
#define PLUGIN_PERSIST_KEY_BASE 320
#define PLUGIN_SLOTS_PER_BLOB   8
#define PLUGIN_PERSIST_BLOBS    (PLUGIN_SLOT_COUNT / PLUGIN_SLOTS_PER_BLOB)

// Icons: one persist value per slot, key PLUGIN_ICON_PERSIST_KEY_BASE + slot (330..361): [w][h][RLE bytes]
// (PluginIcon_rleEncode; at most 2 + 254 bytes), or for a colour image [0][w][h][palLen][palette][4-bit runs]
// (PluginIcon_colourEncode, at most 256 bytes). The sum over all slots is capped at
// PLUGIN_ICON_PERSIST_BUDGET bytes. The 4 KB store holds settings (<= 256 + 4), poll state (12),
// slot blobs (864) = ~1.3 KB at most, leaving ~2.7 KB; 1.8 KB for icons
// keeps ~0.9 KB spare. An icon that does not encode into one value or does not fit the budget is
// shown but not persisted (it comes back with the phone's cold refresh).
#define PLUGIN_ICON_PERSIST_KEY_BASE 330
#define PLUGIN_ICON_PERSIST_BUDGET   1800

#define PLUGIN_WID_BASE 144       // widget ids [144, 144+PLUGIN_SLOT_COUNT) = 144-175

extern PluginSlot Plugin_slots[PLUGIN_SLOT_COUNT];

// True iff `wid` is a plugin widget id (144..175).
bool Plugin_isWid(uint8_t wid);

void        Plugin_init();                    // load the persisted slots
bool        Plugin_parse(const char *data);   // apply a PluginData string + persist the changed blobs; true iff any slot changed
PluginSlot *Plugin_find(uint8_t wid);         // slot with data for a wid, or NULL

// Icon slots (hasIcon: an icon-only slot, or a value slot whose item icon is shown beside the
// value): the bitmap arrives in its own message and is persisted RLE-coded (see above), so it
// shows at once after a restart. An icon that was not persisted (too big for the budget) is missing
// until the phone resends it: Plugin_find() still returns the slot (so the widget keeps its place)
// while Plugin_iconMissing() makes main.c ask for a cold refresh.
bool      Plugin_isIconWid(uint8_t wid);       // plugin widget whose slot is an icon-only slot (kind ICON)
GBitmap  *Plugin_icon(uint8_t wid);            // the slot's bitmap (either kind), or NULL when none (yet)
bool      Plugin_iconMissing(uint8_t wid);     // slot expecting a bitmap (hasIcon) without one
// Graph slots (kind PLUGIN_KIND_GRAPH, value "~"): the points arrive in a PluginSeries message (plugin_slots.h PluginSeries_next), after the
// PluginData that makes the slot a graph. RAM: n + 10 bytes per graph slot (malloc'd, freed when the slot stops being a graph);
// persisted as the record [0x84][n][nowP][ticks][points] (plugin_slots.h) under the slot's icon key and counted in PLUGIN_ICON_PERSIST_BUDGET (a series
// that does not fit is shown but not stored: after a restart Plugin_seriesMissing() makes main.c ask for a cold refresh).
bool           Plugin_isGraphWid(uint8_t wid);   // plugin widget whose slot is a graph slot
// The slot's points: *n of them (0..250 = low..high of the window, 255 = a gap), *nowP the index of the point that contains now
// (255 = outside the window), *ticks its axis ticks (NULL = not wanted). NULL when the slot is no graph or has no points yet.
const uint8_t *Plugin_series(uint8_t wid, uint8_t *n, uint8_t *nowP, PluginTicks *ticks);
bool           Plugin_seriesMissing(uint8_t wid);   // a graph slot without points
void           Plugin_setSeries(uint8_t slot, uint8_t n, uint8_t nowP, const PluginTicks *ticks,
                                const uint8_t *pts);   // ignored unless the slot is a graph slot
void           Plugin_setSeriesMessage(const uint8_t *data, size_t len);   // every record of a PluginSeries byte array
// Apply a PluginIcon* message: slot, size, palette, 4bpp pixels. `mode` = PluginIconColor (absent = 0): 1 = a colour image with
// its own palette of 1..16 bytes, drawn in those colours; 2 = an antialiased theme icon, palette exactly 5 bytes (indices 3 / 4
// are blends of the ink toward the background, computed at draw time); 0 (or anything else) = a theme icon with exactly 3
// palette bytes. Invalid -> ignored.
#define PLUGIN_ICON_MODE_THEME  0
#define PLUGIN_ICON_MODE_COLOUR 1
#define PLUGIN_ICON_MODE_AA     2
#define PLUGIN_ICON_MODE_BG        3   // an antialiased theme icon + the background class (6-byte palette, index 5): an icon stack's halo, plugin_slots.h
#define PLUGIN_ICON_MODE_BG_COLOUR 4   // a colour image whose last palette entry is the background class
void      Plugin_setIcon(uint8_t slot, uint8_t w, uint8_t h, const uint8_t *palette, uint16_t paletteLen,
                         const uint8_t *pixels, uint16_t pixelLen, uint8_t mode);
// Draw the slot's bitmap at `origin` with black -> stroke, white -> fill (clear stays clear); a colour image keeps its own colours;
// the two intermediate levels of an antialiased icon are the stroke mixed 1/3 and 2/3 toward `bg`, the colour behind the icon.
// The bitmap is drawn at its own size, never scaled (the phone resamples a plugin's raster at most once, to the size it asked for).
void      Plugin_drawIcon(GContext *g, uint8_t wid, GPoint origin, GColor stroke, GColor fill, GColor bg);
// The size Plugin_drawIcon draws at: the bitmap's own; until it has arrived a square box of placeholder_h (WL_ICON_H if 0).
void      Plugin_iconSize(uint8_t wid, int placeholder_h, int *w, int *h);
// The silhouette of the bitmap in one colour (every drawn pixel, a colour image's and a halo's too): what an icon-only widget's shadow draws at the
// shadow offsets under the hands (widgets.c draw_icon_shadow); an icon stack's whole outline takes part like any icon.
void      Plugin_drawSilhouette(GContext *g, uint8_t wid, GPoint origin, GColor color);
void      Plugin_deinit(void);
