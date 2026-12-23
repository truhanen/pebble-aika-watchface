// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

#include "plugin_slots.h"
#include "date_format.h"
#include "text_case.h"
#include <string.h>
#include <stdlib.h>
#include <stdio.h>

#define PLUGIN_DELIM '\x1f'

// Copy [start, end) into dst (size dstSize), NUL-terminated, cutting at a UTF-8
// character boundary when it does not fit.
static void copy_field(char *dst, uint8_t dstSize, const char *start, const char *end) {
  size_t n = (size_t)(end - start);
  if (n > (size_t)(dstSize - 1)) {
    n = (size_t)(dstSize - 1);
    while (n > 0 && ((uint8_t)start[n] & 0xC0) == 0x80) { n--; }   // start[n] is a continuation byte
  }
  memcpy(dst, start, n);
  dst[n] = '\0';
}

// The next field starting at *p: sets [*start, *end) and advances *p past the delimiter.
// Returns false when no field remains (only the first field of a record may be absent
// at end of string; callers check). `last` fields may end at the NUL.
static bool next_field(const char **p, const char **start, const char **end, bool last) {
  if (**p == '\0' && !last) { return false; }
  const char *e = strchr(*p, PLUGIN_DELIM);
  if (!e) {
    if (!last) { return false; }
    e = *p + strlen(*p);
    *start = *p; *end = e; *p = e;
    return true;
  }
  *start = *p; *end = e; *p = e + 1;
  return true;
}

bool PluginRaw_parse(const char *s, int32_t *milli) {
  if (!s || strlen(s) > 20) { return false; }
  bool neg = false, any = false;
  int64_t whole = 0;
  int frac = 0, fracDigits = 0, roundDigit = 0;
  const char *p = s;
  if (*p == '-' || *p == '+') { neg = (*p == '-'); p++; }
  for (; *p >= '0' && *p <= '9'; p++) { any = true; if (whole <= 3000000) { whole = whole * 10 + (*p - '0'); } }   // saturates: far beyond int32
  if (*p == '.') {
    for (p++; *p >= '0' && *p <= '9'; p++) {
      any = true;
      if (fracDigits < 3) { frac = frac * 10 + (*p - '0'); fracDigits++; }
      else if (fracDigits == 3) { roundDigit = *p - '0'; fracDigits++; }
    }
  }
  if (!any || *p != '\0') { return false; }
  while (fracDigits < 3) { frac *= 10; fracDigits++; }
  int64_t m = whole * 1000 + frac + (roundDigit >= 5 ? 1 : 0);
  if (neg) { m = -m; }
  if (m > INT32_MAX) { m = INT32_MAX; }
  if (m < INT32_MIN) { m = INT32_MIN; }
  *milli = (int32_t)m;
  return true;
}

static const uint8_t TIME_DATE_IDS[PLUGIN_TIME_DATE_COUNT] = { 26, 27, 28, 29, 30, 31, 32, 33, 34, 45, 46, 47, 48, 49, 50, 51, 52, 53 };

bool PluginTime_parse(const char *value, int64_t *epoch, PluginTimeFmt *fmt) {
  if (!value || value[0] != PLUGIN_TIME_MARK || strlen(value) != 10) { return false; }
  char w = value[1], l = value[2], d = value[3];
  if (w < '0' || w > '4' || (l != '0' && l != '2' && l != '3') || d < 'a' || d >= 'a' + PLUGIN_TIME_DATE_COUNT) { return false; }
  int64_t v = 0;
  for (int i = 4; i < 10; i++) {
    char c = value[i];
    int digit = (c >= '0' && c <= '9') ? c - '0' : (c >= 'a' && c <= 'z') ? c - 'a' + 10 : -1;
    if (digit < 0) { return false; }
    v = v * 36 + digit;
  }
  if (epoch) { *epoch = v * 60; }
  if (fmt) { fmt->week = (uint8_t)(w - '0'); fmt->later = (uint8_t)(l - '0'); fmt->dateId = TIME_DATE_IDS[d - 'a']; }
  return true;
}

// Days since 1970-01-01 of a civil date (proleptic Gregorian).
static int days_from_civil(int y, int m, int d) {
  y -= m <= 2;
  int era = (y >= 0 ? y : y - 399) / 400;
  int yoe = y - era * 400;
  int doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  int doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + doe - 719468;
}

int PluginTime_daysAhead(int ny, int nm, int nd, int ty, int tm, int td) {
  return days_from_civil(ty, tm, td) - days_from_civil(ny, nm, nd);
}

void PluginTime_format(const PluginTimeFmt *fmt, bool is24h, int hour, int minute, int daysAhead, int year, int month, int mday,
                       const char *wdUpper, const char *monUpper, char *buf, size_t n) {
  int h = hour;
  if (!is24h) { h = h % 12; if (h == 0) { h = 12; } }
  int mode = PLUGIN_TW_WEEKDAY_TIME;
  if (daysAhead >= 1 && fmt) { mode = (daysAhead >= 7 && fmt->later != PLUGIN_TW_SAME) ? fmt->later : fmt->week; }
  if (daysAhead < 1 || !fmt) {
    snprintf(buf, n, "%d:%02d", h, minute);
  } else if (mode == PLUGIN_TW_PLUS) {
    snprintf(buf, n, "%d:%02d+", h, minute);
  } else if (mode == PLUGIN_TW_WEEKDAY_TIME || mode == PLUGIN_TW_WEEKDAY) {
    char wd[8];
    text_initial_caps(wdUpper, wd, sizeof(wd));
    if (mode == PLUGIN_TW_WEEKDAY) { snprintf(buf, n, "%s", wd); }
    else { snprintf(buf, n, "%s %d:%02d", wd, h, minute); }
  } else {
    char d[24];
    DateFormat_format(fmt->dateId, year, month, mday, DateFormat_weekday(year, month, mday), wdUpper, monUpper, d, sizeof(d));
    if (mode == PLUGIN_TW_DATE) { snprintf(buf, n, "%s", d); }
    else { snprintf(buf, n, "%s %d:%02d", d, h, minute); }
  }
}

void PluginDate_format(const PluginTimeFmt *fmt, int daysAhead, int year, int month, int mday,
                       const char *wdUpper, const char *monUpper, const char *today, char *buf, size_t n) {
  if (daysAhead <= 0) { snprintf(buf, n, "%s", today); return; }   // today, or a multi-day event already under way
  int mode = PLUGIN_TW_DATE;
  if (daysAhead >= 1 && fmt) { mode = (daysAhead >= 7 && fmt->later != PLUGIN_TW_SAME) ? fmt->later : fmt->week; }
  int wday = DateFormat_weekday(year, month, mday);
  int id = (mode == PLUGIN_TW_WEEKDAY_TIME || mode == PLUGIN_TW_WEEKDAY) ? 32 : (fmt ? fmt->dateId : 26);   // 32 = the weekday widget
  DateFormat_format(id, year, month, mday, wday, wdUpper, monUpper, buf, n);
}

uint8_t PluginSlots_parse(const char *data, PluginSlot *slots) {
  uint8_t applied = 0;
  if (!data) { return 0; }
  const char *p = data;
  while (*p) {
    const char *s, *e;
    char idBuf[6];
    if (!next_field(&p, &s, &e, false)) { break; }
    copy_field(idBuf, sizeof(idBuf), s, e);
    int idx = atoi(idBuf);
    char value[PLUGIN_VALUE_LEN], unit[PLUGIN_UNIT_LEN];
    memset(value, 0, sizeof(value));   // deterministic persisted blobs (no stack garbage)
    memset(unit, 0, sizeof(unit));
    if (!next_field(&p, &s, &e, false)) { break; }
    copy_field(value, PLUGIN_VALUE_LEN, s, e);
    if (!next_field(&p, &s, &e, false)) { break; }
    copy_field(unit, PLUGIN_UNIT_LEN, s, e);
    char iconBuf[3];
    if (!next_field(&p, &s, &e, true)) { break; }   // icon flag: may end the string (a 4-field record)
    copy_field(iconBuf, sizeof(iconBuf), s, e);
    char rawBuf[24];
    bool rawField = false;
    rawBuf[0] = '\0';
    if (*e == PLUGIN_DELIM) {                        // the 5th field: the raw reading (last, may end the string)
      if (!next_field(&p, &s, &e, true)) { break; }
      rawField = true;
      copy_field(rawBuf, sizeof(rawBuf), s, e);
    }
    if (idx >= 0 && idx < PLUGIN_SLOT_COUNT) {
      PluginSlot *slot = &slots[idx];
      memcpy(slot->value, value, PLUGIN_VALUE_LEN);
      memcpy(slot->unit, unit, PLUGIN_UNIT_LEN);
      slot->kind = (strcmp(value, PLUGIN_ICON_MARK) == 0) ? PLUGIN_KIND_ICON
                 : (strcmp(value, PLUGIN_GRAPH_MARK) == 0) ? PLUGIN_KIND_GRAPH
                 : (PluginTime_parse(value, NULL, NULL) ? PLUGIN_KIND_TIME
                 : (PluginDate_parse(value, NULL, NULL, NULL, NULL, NULL, NULL) ? PLUGIN_KIND_DATE : PLUGIN_KIND_NUMBER));
      slot->hasIcon = (slot->kind == PLUGIN_KIND_ICON || iconBuf[0] == '1') ? 1 : 0;
      int32_t raw = 0;
      slot->has_raw = (rawField && PluginRaw_parse(rawBuf, &raw)) ? 1 : 0;
      slot->raw_milli = slot->has_raw ? raw : 0;
      slot->has = 1;
      applied++;
    }
  }
  return applied;
}

bool PluginSeries_pointOk(uint8_t p) { return p <= PLUGIN_SERIES_TOP || p == PLUGIN_SERIES_GAP; }

static uint16_t read_u16(const uint8_t *p) { return (uint16_t)(p[0] | (p[1] << 8)); }
static void write_u16(uint8_t *p, uint16_t v) { p[0] = (uint8_t)(v & 0xFF); p[1] = (uint8_t)(v >> 8); }

void PluginTicks_read(const uint8_t *p, PluginTicks *t) {
  t->x0 = read_u16(p);
  t->x_pitch = read_u16(p + 2);
  t->y0 = read_u16(p + 4);
  t->y_pitch = read_u16(p + 6);
}

bool PluginSeries_next(const uint8_t *data, size_t len, size_t *pos, uint8_t *slot, uint8_t *n, uint8_t *nowP, PluginTicks *ticks,
                       const uint8_t **pts) {
  if (!data || !pos || *pos >= len) { return false; }
  size_t p = *pos;
  if (len - p < PLUGIN_SERIES_HEAD) { *pos = len; return false; }
  const uint8_t cnt = data[p + 1];
  if (cnt == 0 || cnt > PLUGIN_SERIES_MAX || len - p - PLUGIN_SERIES_HEAD < cnt) { *pos = len; return false; }
  *slot = data[p];
  *n = cnt;
  *nowP = data[p + 2];
  PluginTicks_read(data + p + 3, ticks);
  *pts = data + p + PLUGIN_SERIES_HEAD;
  *pos = p + PLUGIN_SERIES_HEAD + cnt;
  return true;
}

size_t PluginSeries_encode(uint8_t n, uint8_t nowP, const PluginTicks *ticks, const uint8_t *pts, uint8_t *out, size_t cap) {
  if (n == 0 || n > PLUGIN_SERIES_MAX || !ticks || !pts || !out || cap < (size_t)PLUGIN_SERIES_HEAD + n) { return 0; }
  out[0] = PLUGIN_SERIES_MARK;
  out[1] = n;
  out[2] = nowP;
  write_u16(out + 3, ticks->x0);
  write_u16(out + 5, ticks->x_pitch);
  write_u16(out + 7, ticks->y0);
  write_u16(out + 9, ticks->y_pitch);
  memcpy(out + PLUGIN_SERIES_HEAD, pts, n);
  return (size_t)PLUGIN_SERIES_HEAD + n;
}

bool PluginSeries_decode(const uint8_t *rec, size_t len, uint8_t *n, uint8_t *nowP, PluginTicks *ticks, uint8_t *pts) {
  if (!rec || len <= PLUGIN_SERIES_HEAD || rec[0] != PLUGIN_SERIES_MARK) { return false; }
  const uint8_t cnt = rec[1];
  if (cnt == 0 || cnt > PLUGIN_SERIES_MAX || len != (size_t)PLUGIN_SERIES_HEAD + cnt) { return false; }
  for (uint8_t i = 0; i < cnt; i++) { if (!PluginSeries_pointOk(rec[PLUGIN_SERIES_HEAD + i])) { return false; } }
  *n = cnt;
  *nowP = rec[2];
  PluginTicks_read(rec + 3, ticks);
  memcpy(pts, rec + PLUGIN_SERIES_HEAD, cnt);
  return true;
}

PluginSlot *PluginSlots_get(PluginSlot *slots, uint8_t index) {
  if (index >= PLUGIN_SLOT_COUNT || !slots[index].has) { return NULL; }
  return &slots[index];
}

// A size the watch takes: 1..PLUGIN_ICON_MAX_DIM a side and at most PLUGIN_ICON_MAX_PIXELS bitmap bytes (the buffers of the
// decoders and the 1400-byte AppMessage inbox are sized by it).
static bool icon_dims_ok(uint8_t w, uint8_t h) {
  return w >= 1 && w <= PLUGIN_ICON_MAX_DIM && h >= 1 && h <= PLUGIN_ICON_MAX_DIM
      && (uint32_t)h * ((w + 1) / 2) <= PLUGIN_ICON_MAX_PIXELS;
}

bool PluginIcon_valid(uint8_t w, uint8_t h, uint16_t paletteLen, uint16_t pixelLen) {
  if (!icon_dims_ok(w, h)) { return false; }
  return paletteLen == PLUGIN_ICON_PALETTE_LEN && pixelLen == (uint16_t)h * ((w + 1) / 2);
}

bool PluginIcon_validColour(uint8_t w, uint8_t h, uint16_t paletteLen, uint16_t pixelLen) {
  if (!icon_dims_ok(w, h)) { return false; }
  return paletteLen >= 1 && paletteLen <= PLUGIN_ICON_MAX_PALETTE && pixelLen == (uint16_t)h * ((w + 1) / 2);
}

bool PluginIcon_validAA(uint8_t w, uint8_t h, uint16_t paletteLen, uint16_t pixelLen) {
  if (!icon_dims_ok(w, h)) { return false; }
  return paletteLen == PLUGIN_ICON_AA_PALETTE_LEN && pixelLen == (uint16_t)h * ((w + 1) / 2);
}

uint8_t PluginIcon_blend(uint8_t ink, uint8_t bg, uint8_t thirds) {
  if (thirds > 3) { thirds = 3; }
  uint8_t out = 0xC0;
  for (int shift = 4; shift >= 0; shift -= 2) {
    int a = (ink >> shift) & 3, b = (bg >> shift) & 3;
    int v = (b * (3 - thirds) + a * thirds + 1) / 3;
    out |= (uint8_t)(v << shift);
  }
  return out;
}

uint8_t PluginIcon_colourAA(uint8_t idx, uint8_t stroke, uint8_t fill, uint8_t bg) {
  if (idx == 3) { return PluginIcon_blend(stroke, bg, 1); }
  if (idx == 4) { return PluginIcon_blend(stroke, bg, 2); }
  return PluginIcon_colour(idx, stroke, fill);
}

void PluginIcon_copyRows(uint8_t *dst, uint16_t dstStride, const uint8_t *src, uint8_t w, uint8_t h) {
  uint16_t srcStride = (uint16_t)((w + 1) / 2);
  for (uint8_t y = 0; y < h; y++) {
    memcpy(dst + (size_t)y * dstStride, src + (size_t)y * srcStride, srcStride);
    if (dstStride > srcStride) { memset(dst + (size_t)y * dstStride + srcStride, 0, dstStride - srcStride); }
  }
}

uint8_t PluginIcon_colour(uint8_t idx, uint8_t stroke, uint8_t fill) {
  return idx == 0 ? stroke : (idx == 1 ? fill : 0x00);
}

static uint8_t pixel_at(const uint8_t *pixels, uint8_t w, uint8_t x, uint8_t y) {
  uint8_t b = pixels[(size_t)y * ((w + 1) / 2) + x / 2];
  return (x & 1) ? (b & 0x0F) : (b >> 4);
}

size_t PluginIcon_rleEncode(const uint8_t *pixels, uint8_t w, uint8_t h, uint8_t *out, size_t cap) {
  if (!pixels || !out || !icon_dims_ok(w, h)) { return 0; }
  size_t n = 0;
  int cur = -1, run = 0;
  for (uint8_t y = 0; y < h; y++) {
    for (uint8_t x = 0; x < w; x++) {
      uint8_t v = pixel_at(pixels, w, x, y);
      if (v > 2) { return 0; }
      if (v == cur && run < PLUGIN_ICON_RLE_MAX_RUN) { run++; continue; }
      if (run > 0) {
        if (n >= cap) { return 0; }
        out[n++] = (uint8_t)((cur << 6) | (run - 1));
      }
      cur = v; run = 1;
    }
  }
  if (n >= cap) { return 0; }
  out[n++] = (uint8_t)((cur << 6) | (run - 1));
  return n;
}

bool PluginIcon_rleDecode(const uint8_t *enc, size_t len, uint8_t w, uint8_t h, uint8_t *pixels) {
  if (!enc || !pixels || !icon_dims_ok(w, h)) { return false; }
  const size_t total = (size_t)w * h;
  size_t pos = 0;
  memset(pixels, 0, (size_t)h * ((w + 1) / 2));
  for (size_t i = 0; i < len; i++) {
    uint8_t v = enc[i] >> 6;
    size_t run = (size_t)(enc[i] & 0x3F) + 1;
    if (v > 2 || pos + run > total) { return false; }
    for (size_t k = 0; k < run; k++, pos++) {
      uint8_t x = (uint8_t)(pos % w), y = (uint8_t)(pos / w);
      uint8_t *b = &pixels[(size_t)y * ((w + 1) / 2) + x / 2];
      *b |= (x & 1) ? v : (uint8_t)(v << 4);
    }
  }
  return pos == total;
}

static size_t colour_encode(const uint8_t *pixels, uint8_t w, uint8_t h, const uint8_t *palette, uint8_t paletteLen,
                            uint8_t *out, size_t cap, uint8_t mark) {
  if (!pixels || !palette || !out || !icon_dims_ok(w, h)
      || paletteLen < 1 || paletteLen > PLUGIN_ICON_MAX_PALETTE || cap < (size_t)4 + paletteLen) { return 0; }
  size_t n = 0;
  out[n++] = mark; out[n++] = w; out[n++] = h; out[n++] = paletteLen;
  memcpy(out + n, palette, paletteLen);
  n += paletteLen;
  int cur = -1, run = 0;
  for (uint8_t y = 0; y < h; y++) {
    for (uint8_t x = 0; x < w; x++) {
      uint8_t v = pixel_at(pixels, w, x, y);
      if (v == cur && run < PLUGIN_ICON_COLOUR_RUN) { run++; continue; }
      if (run > 0) {
        if (n >= cap) { return 0; }
        out[n++] = (uint8_t)((cur << 4) | (run - 1));
      }
      cur = v; run = 1;
    }
  }
  if (n >= cap) { return 0; }
  out[n++] = (uint8_t)((cur << 4) | (run - 1));
  return n;
}

static bool colour_decode(const uint8_t *rec, size_t len, uint8_t *w, uint8_t *h, uint8_t *palette,
                          uint8_t *paletteLen, uint8_t *pixels, uint8_t mark) {
  if (!rec || !w || !h || !palette || !paletteLen || !pixels || len < 6 || rec[0] != mark) { return false; }
  const uint8_t cw = rec[1], ch = rec[2], pl = rec[3];
  if (!icon_dims_ok(cw, ch) || pl < 1 || pl > PLUGIN_ICON_MAX_PALETTE
      || len < (size_t)4 + pl + 1) { return false; }
  const size_t total = (size_t)cw * ch;
  size_t pos = 0;
  memset(pixels, 0, (size_t)ch * ((cw + 1) / 2));
  for (size_t i = 4 + pl; i < len; i++) {
    uint8_t v = rec[i] >> 4;
    size_t run = (size_t)(rec[i] & 0x0F) + 1;
    if (pos + run > total) { return false; }
    for (size_t k = 0; k < run; k++, pos++) {
      uint8_t x = (uint8_t)(pos % cw), y = (uint8_t)(pos / cw);
      uint8_t *b = &pixels[(size_t)y * ((cw + 1) / 2) + x / 2];
      *b |= (x & 1) ? v : (uint8_t)(v << 4);
    }
  }
  if (pos != total) { return false; }
  memset(palette, 0, PLUGIN_ICON_MAX_PALETTE);
  memcpy(palette, rec + 4, pl);
  *w = cw; *h = ch; *paletteLen = pl;
  return true;
}

static size_t aa_encode(const uint8_t *pixels, uint8_t w, uint8_t h, uint8_t *out, size_t cap, uint8_t mark, uint8_t maxIdx) {
  if (!pixels || !out || !icon_dims_ok(w, h) || cap < 4) { return 0; }
  size_t n = 0;
  out[n++] = mark; out[n++] = w; out[n++] = h;
  int cur = -1, run = 0;
  for (uint8_t y = 0; y < h; y++) {
    for (uint8_t x = 0; x < w; x++) {
      uint8_t v = pixel_at(pixels, w, x, y);
      if (v > maxIdx) { return 0; }
      if (v == cur && run < PLUGIN_ICON_AA_RUN) { run++; continue; }
      if (run > 0) {
        if (n >= cap) { return 0; }
        out[n++] = (uint8_t)((cur << 5) | (run - 1));
      }
      cur = v; run = 1;
    }
  }
  if (n >= cap) { return 0; }
  out[n++] = (uint8_t)((cur << 5) | (run - 1));
  return n;
}

static bool aa_decode(const uint8_t *rec, size_t len, uint8_t *w, uint8_t *h, uint8_t *pixels, uint8_t mark, uint8_t maxIdx) {
  if (!rec || !w || !h || !pixels || len < 4 || rec[0] != mark) { return false; }
  const uint8_t cw = rec[1], ch = rec[2];
  if (!icon_dims_ok(cw, ch)) { return false; }
  const size_t total = (size_t)cw * ch;
  size_t pos = 0;
  memset(pixels, 0, (size_t)ch * ((cw + 1) / 2));
  for (size_t i = 3; i < len; i++) {
    uint8_t v = rec[i] >> 5;
    size_t run = (size_t)(rec[i] & 0x1F) + 1;
    if (v > maxIdx || pos + run > total) { return false; }
    for (size_t k = 0; k < run; k++, pos++) {
      uint8_t x = (uint8_t)(pos % cw), y = (uint8_t)(pos / cw);
      uint8_t *b = &pixels[(size_t)y * ((cw + 1) / 2) + x / 2];
      *b |= (x & 1) ? v : (uint8_t)(v << 4);
    }
  }
  if (pos != total) { return false; }
  *w = cw; *h = ch;
  return true;
}

size_t PluginIcon_colourEncode(const uint8_t *pixels, uint8_t w, uint8_t h, const uint8_t *palette, uint8_t paletteLen,
                               uint8_t *out, size_t cap) {
  return colour_encode(pixels, w, h, palette, paletteLen, out, cap, PLUGIN_ICON_COLOUR_MARK);
}
bool PluginIcon_colourDecode(const uint8_t *rec, size_t len, uint8_t *w, uint8_t *h, uint8_t *palette,
                             uint8_t *paletteLen, uint8_t *pixels) {
  return colour_decode(rec, len, w, h, palette, paletteLen, pixels, PLUGIN_ICON_COLOUR_MARK);
}
size_t PluginIcon_aaEncode(const uint8_t *pixels, uint8_t w, uint8_t h, uint8_t *out, size_t cap) {
  return aa_encode(pixels, w, h, out, cap, PLUGIN_ICON_AA_MARK, 4);
}
bool PluginIcon_aaDecode(const uint8_t *rec, size_t len, uint8_t *w, uint8_t *h, uint8_t *pixels) {
  return aa_decode(rec, len, w, h, pixels, PLUGIN_ICON_AA_MARK, 4);
}

/***** icons with a background class (an icon stack with a halo) *****/
bool PluginIcon_validBg(uint8_t w, uint8_t h, uint16_t paletteLen, uint16_t pixelLen) {
  if (!icon_dims_ok(w, h)) { return false; }
  return paletteLen == PLUGIN_ICON_BG_PALETTE_LEN && pixelLen == (uint16_t)h * ((w + 1) / 2);
}
bool PluginIcon_validColourBg(uint8_t w, uint8_t h, uint16_t paletteLen, uint16_t pixelLen) {
  return PluginIcon_validColour(w, h, paletteLen, pixelLen);
}
uint8_t PluginIcon_colourBg(uint8_t idx, uint8_t stroke, uint8_t fill, uint8_t bg) {
  if (idx == PLUGIN_ICON_BG_INDEX) { return bg; }
  return PluginIcon_colourAA(idx, stroke, fill, bg);
}
size_t PluginIcon_bgEncode(const uint8_t *pixels, uint8_t w, uint8_t h, uint8_t *out, size_t cap) {
  return aa_encode(pixels, w, h, out, cap, PLUGIN_ICON_BG_MARK, PLUGIN_ICON_BG_INDEX);
}
bool PluginIcon_bgDecode(const uint8_t *rec, size_t len, uint8_t *w, uint8_t *h, uint8_t *pixels) {
  return aa_decode(rec, len, w, h, pixels, PLUGIN_ICON_BG_MARK, PLUGIN_ICON_BG_INDEX);
}
size_t PluginIcon_colourBgEncode(const uint8_t *pixels, uint8_t w, uint8_t h, const uint8_t *palette, uint8_t paletteLen,
                                 uint8_t *out, size_t cap) {
  return colour_encode(pixels, w, h, palette, paletteLen, out, cap, PLUGIN_ICON_COLOUR_BG_MARK);
}
bool PluginIcon_colourBgDecode(const uint8_t *rec, size_t len, uint8_t *w, uint8_t *h, uint8_t *palette,
                               uint8_t *paletteLen, uint8_t *pixels) {
  return colour_decode(rec, len, w, h, palette, paletteLen, pixels, PLUGIN_ICON_COLOUR_BG_MARK);
}

uint32_t PluginSlots_changedBlobs(const PluginSlot *oldSlots, const PluginSlot *newSlots, uint8_t blobs, uint8_t slotsPerBlob) {
  uint32_t mask = 0;
  for (uint8_t b = 0; b < blobs && b < 32; b++) {
    size_t off = (size_t)b * slotsPerBlob;
    if (memcmp(&oldSlots[off], &newSlots[off], sizeof(PluginSlot) * slotsPerBlob) != 0) { mask |= 1u << b; }
  }
  return mask;
}
