// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// Parts adapted from TimeStyle's sidebar_widgets.h (MIT, see LICENSE.MIT).
#pragma once
#include <pebble.h>
#include "widget_list.h"
#include "gfx_list.h"

/*
 * The different types of widgets:
 * we'll give them numbers so that we can index them in settings.
 * Retired and unused ids: 4 (the old DATE widget), 7 / 8 / 13 / 37 / 40..44 (the built-in weather
 * and rain widgets, replaced by plugin rows of the phone's Weather plugin), 23 (Tuya LEDs),
 * 14 / 15..19 / 200..222 (electricity, crypto, currency; the phone migrates them to Empty slots, separate
 * phone plugins provide the data),
 * 39 (Battery %). See widget_list.h.
 */
typedef enum {
  EMPTY                     = 0,
  BLUETOOTH_DISCONNECT      = 1,
  BATTERY_METER             = 2,
  ALT_TIME_ZONE             = 3,
  SECONDS                   = 5,
  WEEK_NUMBER               = 6,
  SLEEP_TIMER               = 9,
  STEP_COUNTER              = 10,
  BEATS                     = 11,
  HEARTRATE                 = 12,
  DEEP_SLEEP_TIMER          = 20,
  DISTANCE                  = 21,
  BATTERY_DAYS_RETIRED      = 22,   // retired (built-in days-left estimate removed): draws as Empty; id reserved
  SLEEP_COMBINED            = 24,
  SLEEP_DEEP_BAR            = 25,
  DATE_D_M_DOT              = 26,   // 4.7.
  DATE_DD_MM_DOT            = 27,   // 04.07.
  DATE_DD_MM                = 28,   // 04.07
  DATE_D_M_YYYY             = 29,   // 4.7.2026
  DATE_WKDAY_DD             = 30,   // Fr 04
  DATE_WKDAY_D_M            = 31,   // Fr 4.7.
  DATE_WKDAY                = 32,   // Fr
  DATE_DD_MON               = 33,   // 04 Jul
  DATE_ISO                  = 34,   // 2026-07-04
  DIGITAL_TIME              = 35,
  BATTERY_ICON              = 36,   // retired id: saved lists read it as BATTERY_METER + WL_FLAG_ICONONLY
  BLUETOOTH_ICON            = 38,   // boolean "MISC bluetooth": On / Off, rune (crossed out when disconnected)
  DATE_WKDAY_D              = 45,   // Fr 4 (39..44 stay retired: 39 Battery %, 40..44 max-rain weather)
  DATE_D_MON                = 46,   // 4 Jul
  DATE_D_WKDAY              = 47,   // 4 Fr
  DATE_DD_WKDAY             = 48,   // 04 Fr
  DATE_M_D                  = 49,   // 12/8
  DATE_MM_DD                = 50,   // 12/08
  DATE_M_D_YYYY             = 51,   // 12/8/2026
  DATE_MON_D                = 52,   // Dec 8
  DATE_WKDAY_M_D            = 53    // Mon 12/8
} WidgetType;

// Highest valid widget id; bump when appending a widget type. Used for the
// settings clamp and the config-message bounds checks.
#define MAX_WIDGET_TYPE DATE_WKDAY_M_D

// Byte budget of a left / right widget list (storage + protocol buffer). The layer
// shows as many slots as fit by height; this only bounds the buffer.
#define MAX_WIDGET_LIST 64

// What the widget layer hands every widget call.
typedef struct {
  uint8_t id;         // WidgetType, or a plugin wid
  uint8_t font;       // widget_fonts.h index of the value font
  uint8_t ident;      // WlIdent the user asked for (widget_list.h); the widget resolves it
  const GfxRec *gfx;  // the row's graphics record (gfx.h), NULL = the plain number; only a BAR record or a GRAPH record changes a widget
  uint8_t column;     // the column the widget is in: 0 centre, 1 left, 2 right (the default width of a graph depends on it)
  const char *unit_text;   // a custom unit text (units.h) shown instead of the widget's own unit, NULL = its own; with unit_group: the unit of a Side by side group
  bool unit_group;    // unit_text is a Side by side group's unit: the context draws just that text as the unit, whatever the widget is
} WidgetCtx;

// What a widget reports about itself. Everything is 0 for a widget that draws nothing.
typedef struct {
  int16_t value_w;    // advance width of the value text
  int16_t ink_h;      // height of the value's ink = ink height of the font's digits
  int16_t icon_w;     // width of the icon or unit beside the value (0 = none / hidden)
  int16_t icon_h;     // its height; the icon is centred on the value's ink
  bool unit_inline;   // the icon is a one-line unit: it shares the value's baseline instead
  bool value_desc;    // the value text has a glyph below the baseline (g p y ...)
  bool unit_desc;     // so has the inline unit text
  bool unit_top;      // the unit's baseline is the value box's bottom (a line graph's unit)
  int8_t unit_lift;   // ... or this many rows above it (a line graph's time ticks hang below its plot)
  bool value_asc;     // the value text has a letter: it rises above the digits' ink (wl_text_has_letter)
  int8_t value_drop;  // rows from the digit ink top to the lowest ink row of the value (wl_text_low), 0 = none
  int8_t value_rise;  // rows the value's ink rises above the digits' ink in all, accents included (wl_text_rise)
  bool value_text;    // the value is a text / number drawn in the value font (not a bar, a graph or an icon): its font's metrics set a header's gap and a Stacked member's extent
} WidgetSize;

// A widget is drawn in two passes: draw_icon happens below the clock hands (above them
// for an icon-only widget, see Widgets_iconOnTop), draw_value above them. The boxes come from widget_layer.c; the widget draws into them as given.
typedef struct {
  void (*measure)(const WidgetCtx *ctx, WidgetSize *out);
  void (*draw_icon)(GContext *g, const WidgetCtx *ctx, GRect icon_box);
  void (*draw_value)(GContext *g, const WidgetCtx *ctx, GRect value_box, GTextAlignment align);
} Widget;

// The widget for an id; a widget not ported to this API yet measures to zero and
// draws nothing.
const Widget *Widgets_get(uint8_t id);

// True for an icon-only widget (an icon, no value or unit: a widget without a value, or any
// widget with an icon in WL_IDENT_ICONONLY mode): the layer draws it above the hands together
// with the values, and draw_icon gives it the background shadow.
bool Widgets_iconOnTop(const WidgetCtx *ctx);
// Does the font of this row only set a SIZE: a line graph? Such a row's default font (31) is WL_FONT_SIZE_DEFAULT, not the column's.
// Needs ctx->id / ident / gfx.
bool Widgets_sizeOnly(const WidgetCtx *ctx);
// Has the row no font of its own: a bar (its size is its record's length and thickness) or an icon alone (its height is the record's)?
// Its font is always WL_FONT_SIZE_DEFAULT, whatever was stored (an icon beside a bar follows it). Needs ctx->id / ident / gfx.
bool Widgets_fontFixed(const WidgetCtx *ctx);

// The unit label the widget shows beside its value right now (identifier mode UNIT and a non-empty label); false
// otherwise (an icon, no identifier, no unit). An hstack group compares these to draw a shared unit once.
bool Widgets_unitText(const WidgetCtx *ctx, char *buf, size_t n);
// Draw plain text (an hstack delimiter) like a widget value, with its shadow: box.origin.y = the digits' ink top.
void Widgets_drawText(GContext *g, const char *text, int font, GRect box);

// Draw the next widget(s) in the alarm colours (theme.alarmFgColor on theme.alarmBgColor) instead of
// the face colours: the highlight of an active alarm. Always switch back off afterwards.
void Widgets_setAlarmColors(bool on);
// Does the widget show a line graph: *plot = the plot inside its value box (the box without the tick sides), which a highlight leaves
// free. Needs ctx->id / ident / gfx.
bool Widgets_graphPlot(const WidgetCtx *ctx, GRect box, GRect *plot);

void Widgets_init(void);
// The phone connection as reported by the connection event (main.c); see widgets.c.
void Widgets_setBluetooth(bool connected);
void Widgets_deinit(void);
// The time the date / time widgets show; call whenever the face's time was set (the
// test-hook time override is already applied to it).
void Widgets_updateTime(const struct tm *t);

// Alarms (alarm_calc.h): the numeric reading of widget `id` in milli-units of the unit it DISPLAYS --
// battery % (2), steps (10), distance in km or mi as shown (21), heart rate bpm
// (12), the main sleep value in hours (9, 20, 24, 25), Bluetooth connected 1000 / disconnected 0
// (38), a plugin slot (144..175) the raw reading the phone sent in the plugin's own unit. Returns
// false when the widget has no value now (health not accessible,
// no heart rate, a plugin slot without raw), and for every other id: no value never alarms.
bool Widgets_alarmValue(uint8_t id, int32_t *milli);
// Does the widget id have an alarm value at all (the ids above; every plugin id, the phone only
// offers alarms for its numeric / boolean / statistic readings)? The is_alarmable callback of
// AlarmList_sanitize.
bool Widgets_isAlarmable(uint8_t id);
