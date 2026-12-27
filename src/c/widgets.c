// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
// Parts adapted from TimeStyle's sidebar_widgets.c (MIT, see LICENSE.MIT).
// Widgets, on the measure / draw_icon / draw_value API (see widgets.h).
//
// Every widget is a WidgetDesc: how to format its value, and what stands beside it (an
// icon, or a unit). The three Widget functions are generic and look the descriptor up by
// id. EMPTY has neither and just reserves the ink height of its font; a widget with an
// icon and no value (the icon-only ones) is as high as its icon. Value strings keep the
// data access (health, price tables, phone slots, the face's time) of the
// sidebar widgets they replace.
#include "widgets.h"
#include "settings.h"
#include "languages.h"
#include "theme.h"
#include "util.h"
#include "plugin.h"
#include "sleep_calc.h"
#include "clock_face.h"
#include "widget_text.h"
#include "widget_layout_calc.h"
#include "widget_graphic_calc.h"
#include "clock_face_calc.h"
#include "test_hooks.h"
#include "text_case.h"
#include "date_format.h"
#include <math.h>
#include <string.h>

typedef enum {
  ICON_NONE, ICON_BATTERY, ICON_BT_OFF, ICON_BT_STATE, ICON_STEPS, ICON_HEART,
  ICON_SLEEP, ICON_DEEP_SLEEP, ICON_SLEEP_BAR, ICON_PLUGIN
} IconKind;

typedef struct {
  bool (*value)(const WidgetCtx *c, char *buf, size_t n);   // false = no value text now;
                                                            // NULL = a widget without a value
  IconKind icon;                                            // ICON_NONE = the widget has no icon
  bool (*unit)(const WidgetCtx *c, char *buf, size_t n);    // unit label; NULL = no unit;
                                                            // false = none to show now
} WidgetDesc;


// The time the date / time widgets show: the face's own, test-hook override included.
static struct tm s_tm;

// UTC time of the most recent heart-rate reading; 0 = unknown.
static time_t s_last_hr_update_time = 0;
// BPM of that most recent reading; 0 = unknown. Used as a fallback when the
// live peek has no value yet (e.g. right after a cold start / install).
static int s_last_hr_bpm = 0;

// Seed s_last_hr_update_time/s_last_hr_bpm from the last hour of minute history
// so the fallback BPM is correct immediately at launch, not only after the first
// in-session update.
static void hr_seed_from_history() {
  time_t now = time(NULL);
  time_t start = now - 3600;
  time_t end = now;
  HealthMinuteData minute_data[60];
  uint32_t num = health_service_get_minute_history(minute_data, 60, &start, &end);
  // Records are oldest-first; `start` is updated to the first record's time.
  for (int i = (int)num - 1; i >= 0; i--) {
    if (!minute_data[i].is_invalid && minute_data[i].heart_rate_bpm > 0) {
      s_last_hr_update_time = start + (time_t)i * 60;
      s_last_hr_bpm = minute_data[i].heart_rate_bpm;
      break;
    }
  }
}

static void hr_health_handler(HealthEventType event, void *context) {
  if (event == HealthEventHeartRateUpdate) {
    int bpm = health_service_peek_current_value(HealthMetricHeartRateBPM);
    // HealthEventHeartRateUpdate also fires when HealthMetricHeartRateRawBPM changes,
    // a cycle before the filtered HealthMetricHeartRateBPM recomputes; only treat it
    // as a new reading when the displayed filtered value actually changes.
    if (bpm > 0 && bpm != s_last_hr_bpm) {
      s_last_hr_update_time = time(NULL);
      s_last_hr_bpm = bpm;
    }
    ClockFace_redraw();
  }
}

// The Bluetooth state the widgets and the Bluetooth alarm read. Set from the connection event
// (main.c bluetoothStateChanged) because the service's peek can still report the old state while
// that event is being handled, which left the alarm (and the rune) up to a minute late, until the
// next tick's redraw. -1 = not set yet: ask the service.
static int8_t s_bt_connected = -1;

void Widgets_setBluetooth(bool connected) { s_bt_connected = connected ? 1 : 0; }

static bool bt_connected(void) {
  return s_bt_connected >= 0 ? s_bt_connected != 0 : bluetooth_connection_service_peek();
}

static void icon_cache_clear(void);

void Widgets_init(void) {
  health_service_events_subscribe(hr_health_handler, NULL);
  hr_seed_from_history();
}

void Widgets_deinit(void) {
  icon_cache_clear();
  health_service_events_unsubscribe();
}

void Widgets_updateTime(const struct tm *t) { s_tm = *t; }

/********** values **********/

static uint8_t battery_percent(void) {
  BatteryChargeState st = battery_state_service_peek();
  return (st.charge_percent > 0) ? st.charge_percent : 5;
}

static const WidgetDesc *desc_for(uint8_t id);

// What stands beside the widget's value right now: the requested identifier mode, or
// the fallback when the widget has not got it (widget_list.h).
static WlIdent ident_of(const WidgetCtx *c) {
  if (c->unit_group && c->unit_text) { return WL_IDENT_UNIT; }
  const WidgetDesc *d = desc_for(c->id);
  if (d && d->icon == ICON_PLUGIN && !d->value) { return WL_IDENT_ICON; }   // icon-only slot: nothing to switch
  return d ? WidgetList_resolveIdent((WlIdent)c->ident, d->icon != ICON_NONE, d->unit != NULL)
           : WL_IDENT_NONE;
}

// Widget 2: the number. In UNIT mode the unit is "%".
static bool value_battery(const WidgetCtx *c, char *buf, size_t n) {
  snprintf(buf, n, "%d", battery_percent());
  return true;
}

static bool unit_battery(const WidgetCtx *c, char *buf, size_t n) {
  snprintf(buf, n, "%%");
  return true;
}

// Steps today (0 when health is not accessible: false, then, for the alarms).
static bool read_steps(int *steps) {
  *steps = 0;
  bool ok = is_health_metric_accessible(HealthMetricStepCount);
  if (ok) { *steps = (int)health_service_sum_today(HealthMetricStepCount); }
#ifdef SCREENSHOT_FIXTURES
  *steps = 1454;   // demo: renders "1.4k"
  ok = true;
#endif
  return ok;
}

static bool value_steps(const WidgetCtx *c, char *buf, size_t n) {
  int steps;
  read_steps(&steps);
  if (steps < 1000) {
    snprintf(buf, n, "%i", steps);
  } else if (steps < 10000) {
    snprintf(buf, n, "%i%c%ik", steps / 1000, settings.decimalSeparator, steps / 100 % 10);
  } else {
    snprintf(buf, n, "%ik", steps / 1000);
  }
  return true;
}

// Distance as a bare number in the display unit's own scale: one decimal below 10, a
// whole number from 10 (0.0 / 0.5 / 5.0 / 9.9 / 12).
// Metres walked today (0 when health is not accessible: false, then, for the alarms).
static bool read_distance_m(int *meters) {
  *meters = 0;
  bool ok = is_health_metric_accessible(HealthMetricWalkedDistanceMeters);
  if (ok) { *meters = (int)health_service_sum_today(HealthMetricWalkedDistanceMeters); }
  return ok;
}

static bool distance_is_metric(void) {
  return health_service_get_measurement_system_for_display(
             HealthMetricWalkedDistanceMeters) == MeasurementSystemMetric;
}

static bool value_distance(const WidgetCtx *c, char *buf, size_t n) {
  int distance;
  read_distance_m(&distance);
  bool metric = distance_is_metric();
  int tenths = metric ? distance / 100 : distance * 10 / 1609;   // tenths of a km / mile
  if (tenths < 100) {
    snprintf(buf, n, "%i%c%i", tenths / 10, settings.decimalSeparator, tenths % 10);
  } else {
    snprintf(buf, n, "%i", tenths / 10);
  }
  return true;
}

static bool unit_steps(const WidgetCtx *c, char *buf, size_t n) { snprintf(buf, n, "steps"); return true; }

static bool unit_distance(const WidgetCtx *c, char *buf, size_t n) {
  snprintf(buf, n, distance_is_metric() ? "km" : "mi");
  return true;
}

static bool unit_heart(const WidgetCtx *c, char *buf, size_t n) { snprintf(buf, n, "bpm"); return true; }

// The live reading; right after a cold start the peek has none, so the last reading (0 = none).
static int heart_bpm(void) {
  int bpm = health_service_peek_current_value(HealthMetricHeartRateBPM);
  if (bpm <= 0) { bpm = s_last_hr_bpm; }
  return bpm;
}

static bool value_heart(const WidgetCtx *c, char *buf, size_t n) {
  snprintf(buf, n, "%i", heart_bpm());
  return true;
}

// Widget 38, a boolean reading (connected): "On" / "Off" (as the plugin booleans), the rune beside it.
static bool value_bluetooth(const WidgetCtx *c, char *buf, size_t n) {
  snprintf(buf, n, bt_connected() ? "On" : "Off");
  return true;
}

/***** time and date *****/

static bool value_digital_time(const WidgetCtx *c, char *buf, size_t n) {
  int h = s_tm.tm_hour;
  if (!clock_is_24h_style()) {
    h %= 12;
    if (h == 0) { h = 12; }
  }
  snprintf(buf, n, "%d:%02d", h, s_tm.tm_min);
  return true;
}

// AM / PM beside a 12 h time; a 24 h clock has no unit.
static bool unit_digital_time(const WidgetCtx *c, char *buf, size_t n) {
  if (clock_is_24h_style()) { return false; }
  snprintf(buf, n, s_tm.tm_hour < 12 ? "AM" : "PM");
  return true;
}

static int mod(int a, int b) {
  int r = a % b;
  return r < 0 ? r + b : r;
}

// Local time shifted to the configured alternate zone: "14:05", or "2:05p" on a 12 h
// clock. The configured offset is in whole hours.
static bool value_alt_time(const WidgetCtx *c, char *buf, size_t n) {
  int hour = s_tm.tm_hour - (int)(s_tm.tm_gmtoff / 3600) - s_tm.tm_isdst + settings.altclockOffset;
  char am_pm[2] = { 0, 0 };
  if (clock_is_24h_style()) {
    hour = mod(hour, 24);
  } else {
    am_pm[0] = (mod(hour, 24) < 12) ? 'a' : 'p';
    hour = mod(hour, 12);
    if (hour == 0) { hour = 12; }
  }
  snprintf(buf, n, "%d:%02d%s",
           hour, s_tm.tm_min, am_pm);
  return true;
}

static bool unit_alt_time(const WidgetCtx *c, char *buf, size_t n) {
  if (settings.altclockName[0] == '\0') { return false; }
  snprintf(buf, n, "%s", settings.altclockName);
  return true;
}

static bool value_seconds(const WidgetCtx *c, char *buf, size_t n) {
  snprintf(buf, n, ":%02d", s_tm.tm_sec);
  return true;
}

static bool value_week(const WidgetCtx *c, char *buf, size_t n) {
  strftime(buf, n, "%V", &s_tm);
  return true;
}

static bool unit_week(const WidgetCtx *c, char *buf, size_t n) {
  snprintf(buf, n, "%s", wordForWeek[settings.languageId]);
  return true;
}

static bool value_beats(const WidgetCtx *c, char *buf, size_t n) {
  snprintf(buf, n, "@%d", time_get_beats(&s_tm));
  return true;
}

// The date widgets 26..34 and 45..53. Weekday and month come from the language tables.
static bool value_date(const WidgetCtx *c, char *buf, size_t n) {
  DateFormat_format(c->id, s_tm.tm_year + 1900, s_tm.tm_mon + 1, s_tm.tm_mday, s_tm.tm_wday,
                    dayNames[settings.languageId][(unsigned)s_tm.tm_wday % 7],
                    monthNames[settings.languageId][(unsigned)s_tm.tm_mon % 12], buf, n);
  return true;
}

/***** sleep *****/

static int read_sleep_seconds(HealthMetric metric) {
  if (!is_health_metric_accessible(metric)) { return 0; }
  return (int)health_service_sum_today(metric);
}

// Total sleep and the restful part of it (what the sleep widgets show).
static void sleep_seconds(int *total, int *deep) {
  *total = read_sleep_seconds(HealthMetricSleepSeconds);
  *deep = read_sleep_seconds(HealthMetricSleepRestfulSeconds);
#ifdef SCREENSHOT_FIXTURES
  *total = 23400;   // demo: 6.5 h slept, 1.75 h of it restful
  *deep = 6300;
#endif
}

// Can the sleep data be read at all (false: the alarms have no value, not 0 h)?
static bool sleep_available(void) {
#ifdef SCREENSHOT_FIXTURES
  return true;
#else
  return is_health_metric_accessible(HealthMetricSleepSeconds);
#endif
}

static bool value_sleep(const WidgetCtx *c, char *buf, size_t n) {
  int total, deep;
  sleep_seconds(&total, &deep);
  sleep_format_decimal(c->id == DEEP_SLEEP_TIMER ? deep : total, settings.decimalSeparator, buf, n);
  return true;
}

// Total / restful on one line, "7.3/1.8".
static bool value_sleep_combined(const WidgetCtx *c, char *buf, size_t n) {
  int total, deep;
  sleep_seconds(&total, &deep);
  char a[12], b[12];
  sleep_format_decimal(total, settings.decimalSeparator, a, sizeof(a));
  sleep_format_decimal(deep, settings.decimalSeparator, b, sizeof(b));
  snprintf(buf, n, "%s/%s", a, b);
  return true;
}

static bool unit_hours(const WidgetCtx *c, char *buf, size_t n) { snprintf(buf, n, "h"); return true; }

/***** plugin slots (phone-side plugin properties, ids 144..175) *****/

// A timestamp slot ("T<week><later><date><minutes>", plugin_slots.h): H:MM in local time, 12 h without a suffix or 24 h
// by the watch's clock style; 1..6 local calendar days ahead the "week" format, 7 or more the "later" one.
static bool format_plugin_time(const PluginSlot *s, char *buf, size_t n) {
  int64_t epoch;
  PluginTimeFmt fmt;
  if (!PluginTime_parse(s->value, &epoch, &fmt)) { return false; }
  time_t t = (time_t)epoch;
  time_t nowT = time(NULL);
  struct tm tm = *localtime(&t);
  struct tm nowTm = *localtime(&nowT);
  int ahead = PluginTime_daysAhead(nowTm.tm_year + 1900, nowTm.tm_mon + 1, nowTm.tm_mday,
                                   tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday);
  PluginTime_format(&fmt, clock_is_24h_style(), tm.tm_hour, tm.tm_min, ahead,
                    tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday,
                    dayNames[settings.languageId][(unsigned)tm.tm_wday % 7],
                    monthNames[settings.languageId][(unsigned)tm.tm_mon % 12], buf, n);
  return true;
}

// An all-day mark ("D<week><later><date><days>", the UTC calendar date of the event; date_format.h): no clock time, "today" word,
// weekday or the date by how many local calendar days ahead it is (plugin_slots.h PluginDate_format).
static bool format_plugin_date(const PluginSlot *s, char *buf, size_t n) {
  int week, later, id, y, m, d;
  if (!PluginDate_parse(s->value, &week, &later, &id, &y, &m, &d)) { return false; }
  PluginTimeFmt fmt = { (uint8_t)week, (uint8_t)later, (uint8_t)id };
  time_t nowT = time(NULL);
  struct tm nowTm = *localtime(&nowT);
  int ahead = PluginTime_daysAhead(nowTm.tm_year + 1900, nowTm.tm_mon + 1, nowTm.tm_mday, y, m, d);
  int wd = DateFormat_weekday(y, m, d);
  PluginDate_format(&fmt, ahead, y, m, d, dayNames[settings.languageId][(unsigned)wd % 7],
                    monthNames[settings.languageId][(unsigned)(m - 1) % 12], todayNames[settings.languageId], buf, n);
  return true;
}

static bool value_plugin(const WidgetCtx *c, char *buf, size_t n) {
  PluginSlot *s = Plugin_find(c->id);
  if (s && s->kind == PLUGIN_KIND_DATE && format_plugin_date(s, buf, n)) { return true; }
  if (s && s->kind == PLUGIN_KIND_TIME && format_plugin_time(s, buf, n)) { return true; }
  if (s && s->value[0] == '\0') { return false; }   // the plugin had nothing: draw nothing
  if (s && s->kind == PLUGIN_KIND_GRAPH) { snprintf(buf, n, "--"); return true; }   // a graph slot whose row has no graph record (the phone always sends one)
  snprintf(buf, n, "%s", s ? s->value : "--");
  return true;
}

static bool unit_plugin(const WidgetCtx *c, char *buf, size_t n) {
  PluginSlot *s = Plugin_find(c->id);
  if (!s || !s->unit[0]) { return false; }
  snprintf(buf, n, "%s", s->unit);
  return true;
}

/********** descriptors **********/

static const WidgetDesc DESC_EMPTY = { NULL, ICON_NONE, NULL };
static const WidgetDesc DESC_BT = { NULL, ICON_BT_OFF, NULL };
static const WidgetDesc DESC_BT_ICON = { value_bluetooth, ICON_BT_STATE, NULL };
static const WidgetDesc DESC_BATTERY = { value_battery, ICON_BATTERY, unit_battery };
static const WidgetDesc DESC_STEPS = { value_steps, ICON_STEPS, unit_steps };
static const WidgetDesc DESC_DISTANCE = { value_distance, ICON_STEPS, unit_distance };
static const WidgetDesc DESC_HEART = { value_heart, ICON_HEART, unit_heart };
static const WidgetDesc DESC_ALT_TIME = { value_alt_time, ICON_NONE, unit_alt_time };
static const WidgetDesc DESC_SECONDS = { value_seconds, ICON_NONE, NULL };
static const WidgetDesc DESC_WEEK = { value_week, ICON_NONE, unit_week };
static const WidgetDesc DESC_BEATS = { value_beats, ICON_NONE, NULL };
static const WidgetDesc DESC_DATE = { value_date, ICON_NONE, NULL };
static const WidgetDesc DESC_DIGITAL_TIME = { value_digital_time, ICON_NONE, unit_digital_time };
static const WidgetDesc DESC_SLEEP = { value_sleep, ICON_SLEEP, unit_hours };
static const WidgetDesc DESC_DEEP_SLEEP = { value_sleep, ICON_DEEP_SLEEP, unit_hours };
static const WidgetDesc DESC_SLEEP_COMBINED = { value_sleep_combined, ICON_SLEEP, unit_hours };
static const WidgetDesc DESC_SLEEP_BAR = { value_sleep, ICON_SLEEP_BAR, unit_hours };
static const WidgetDesc DESC_PLUGIN = { value_plugin, ICON_NONE, unit_plugin };
// A value slot whose bitmap has arrived: behaves like the built-in icon+value widgets (V◉ / VU / V / ◉).
static const WidgetDesc DESC_PLUGIN_VALUE_ICON = { value_plugin, ICON_PLUGIN, unit_plugin };
static const WidgetDesc DESC_PLUGIN_ICON = { NULL, ICON_PLUGIN, NULL };   // the slot's bitmap alone

static const WidgetDesc *desc_for(uint8_t id) {
  if (Plugin_isWid(id)) {   // icon-capability is decided by the bitmap's presence (the watch knows no selections)
    if (Plugin_isIconWid(id)) { return &DESC_PLUGIN_ICON; }
    return Plugin_icon(id) ? &DESC_PLUGIN_VALUE_ICON : &DESC_PLUGIN;
  }
  if ((id >= DATE_D_M_DOT && id <= DATE_ISO) || (id >= DATE_WKDAY_D && id <= DATE_WKDAY_M_D)) { return &DESC_DATE; }
  switch (id) {
    case EMPTY:                return &DESC_EMPTY;
    case BLUETOOTH_DISCONNECT: return &DESC_BT;
    case BATTERY_METER:        return &DESC_BATTERY;
    case ALT_TIME_ZONE:        return &DESC_ALT_TIME;
    case SECONDS:              return &DESC_SECONDS;
    case WEEK_NUMBER:          return &DESC_WEEK;
    case SLEEP_TIMER:          return &DESC_SLEEP;
    case STEP_COUNTER:         return &DESC_STEPS;
    case BEATS:                return &DESC_BEATS;
    case HEARTRATE:            return &DESC_HEART;
    case DEEP_SLEEP_TIMER:     return &DESC_DEEP_SLEEP;
    case DISTANCE:             return &DESC_DISTANCE;
    case BATTERY_DAYS_RETIRED: return &DESC_EMPTY;   // the retired days-left widget: a stored row is harmless
    case SLEEP_COMBINED:       return &DESC_SLEEP_COMBINED;
    case SLEEP_DEEP_BAR:       return &DESC_SLEEP_BAR;
    case DIGITAL_TIME:         return &DESC_DIGITAL_TIME;
    case BLUETOOTH_ICON:       return &DESC_BT_ICON;
    default:                   return NULL;   // unknown id: draws nothing
  }
}

/********** icons **********/

// The battery is the vertical one of the original Nyquist watchface (GPL-3.0, same
// geometry and drawing): a nub on top of a rounded body, the fill growing upwards by
// percent, red at 20 % or less on colour watches. While charging it is filled solid with a
// bg-coloured bolt over it (Nyquist fills solid alone, which looks like 100 %).
//
// Every native icon is scaled to wl_native_icon_h of its widget's font (the digit ink height, 12..46); the numbers
// below are the designed WL_ICON_H (23) size, scaled by wl_native_icon_w. The PDC icons are rescaled vectors, kept per
// (resource, height) in a small cache.
static bool icon_alone_desc(const WidgetCtx *c, const WidgetDesc *d);
static int native_h(const WidgetCtx *c) {
  const WidgetDesc *d = desc_for(c->id);
  if (d && icon_alone_desc(c, d)) { return wl_icon_alone_h(c->gfx && c->gfx->kind == GFX_KIND_ICON ? c->gfx->width : 0); }   // the row's own Height
  return wl_native_icon_h(WidgetText_inkHeight(c->font));
}

// The battery icon is a vertical battery-style gauge (gauge_geo), designed 14 x 23: 14 wide at the native height h.
static int battery_w(int h) { return wl_native_icon_w(14, h); }
static GaugeGeo battery_geo(int h) { return gauge_geo(h, battery_w(h), true, GAUGE_BATTERY); }

// The Bluetooth rune (2 px strokes; the Bluetooth widget 38 and the disconnect fallback),
// same box connected or not. Designed on 14 x 23.
static int bt_rune_w(int h) { return wl_native_icon_w(14, h); }

// Share bar of the sleep + deep widget: a vertical gauge like the battery body. Designed on 12 x 23.
static int sleep_bar_w(int h) { return wl_native_icon_w(12, h); }

typedef struct { uint32_t res; int h; GDrawCommandImage *img; } IconCacheEntry;
#define ICON_CACHE_N 10
static IconCacheEntry s_icon_cache[ICON_CACHE_N];

static void icon_cache_clear(void) {
  for (int i = 0; i < ICON_CACHE_N; i++) {
    if (s_icon_cache[i].img) { gdraw_command_image_destroy(s_icon_cache[i].img); }
    s_icon_cache[i].img = NULL;
  }
}

// The PDC icon of a kind scaled to h px high, loaded on first use. A full cache is emptied (no image pointer outlives
// the measure / draw call that asked for it).
static GDrawCommandImage *icon_image(IconKind kind, int h) {
  uint32_t res;
  switch (kind) {
    case ICON_STEPS:      res = RESOURCE_ID_HEALTH_STEPS; break;
    case ICON_HEART:      res = RESOURCE_ID_HEALTH_HEART; break;
    case ICON_SLEEP:      res = RESOURCE_ID_HEALTH_SLEEP; break;
    case ICON_DEEP_SLEEP: res = RESOURCE_ID_HEALTH_DEEP_SLEEP; break;
    default:              return NULL;
  }
  int free_i = -1;
  for (int i = 0; i < ICON_CACHE_N; i++) {
    if (s_icon_cache[i].img && s_icon_cache[i].res == res && s_icon_cache[i].h == h) { return s_icon_cache[i].img; }
    if (!s_icon_cache[i].img && free_i < 0) { free_i = i; }
  }
  if (free_i < 0) { icon_cache_clear(); free_i = 0; }
  s_icon_cache[free_i].res = res;
  s_icon_cache[free_i].h = h;
  s_icon_cache[free_i].img = icon_image_create_with_resource(res, h);
  return s_icon_cache[free_i].img;
}

// Nub and body in one colour (the icon's shape, for its shadow).
static void draw_battery_silhouette(GContext *g, GRect box, int h, GColor color) {
  GaugeGeo b = battery_geo(h);
  graphics_context_set_fill_color(g, color);
  graphics_fill_rect(g, GRect(box.origin.x + b.nub.x, box.origin.y + b.nub.y, b.nub.w, b.nub.h), 0, GCornerNone);
  graphics_fill_rect(g, GRect(box.origin.x + b.body.x, box.origin.y + b.body.y, b.body.w, b.body.h), 2, GCornersAll);
}

// While a highlighted alarm widget is drawn (Widgets_setAlarmColors) the colours are the alarm ones.
static bool s_alarm_colors;
static GColor text_fg(void) { return s_alarm_colors ? theme.alarmFgColor : theme.timeColor; }
static GColor text_bg(void) { return s_alarm_colors ? theme.alarmBgColor : theme.timeBgColor; }
static GColor icon_stroke(void) { return s_alarm_colors ? theme.alarmFgColor : theme.iconStrokeColor; }
static GColor icon_fill(void) { return s_alarm_colors ? theme.alarmBgColor : theme.iconFillColor; }

void Widgets_setAlarmColors(bool on) { s_alarm_colors = on; }

// A gauge (bar) in `box` (its size is the gauge's: the long side along the fill axis): GAUGE_BATTERY = nub, rounded outlined
// body, a gap, the fill; GAUGE_BAR = the same body without the nub (the Plain bar); GAUGE_OUTLINE = a 1 px outline (the sleep
// bar; drawn even when empty, so a dataless gauge reads as an empty bar) and the fill. The fill grows up from the bottom of a vertical gauge, right from the left of a horizontal one. `fill` is
// its colour (fg unless the caller has a reason, the battery's red); `charging` (battery style, vertical) fills the whole
// area and cuts a bolt in it in bg. Used by the battery icon and the sleep bar; the bars and graphs of the later widgets.
static void draw_gauge(GContext *g, GRect box, bool vertical, GaugeStyle style, int fill_px, bool charging,
                       GColor fg, GColor bg, GColor fill) {
  int len = vertical ? box.size.h : box.size.w, thick = vertical ? box.size.w : box.size.h;
  GaugeGeo b = gauge_geo(len, thick, vertical, style);
  int x = box.origin.x, y = box.origin.y;
  if (style != GAUGE_OUTLINE) {
    graphics_context_set_fill_color(g, fg);
    if (b.nub.w > 0 && b.nub.h > 0) { graphics_fill_rect(g, GRect(x + b.nub.x, y + b.nub.y, b.nub.w, b.nub.h), 0, GCornerNone); }
    graphics_fill_rect(g, GRect(x + b.body.x, y + b.body.y, b.body.w, b.body.h), 2, GCornersAll);
    graphics_context_set_fill_color(g, bg);
    graphics_fill_rect(g, GRect(x + b.body.x + b.border, y + b.body.y + b.border, b.body.w - 2 * b.border, b.body.h - 2 * b.border), 1, GCornersAll);
  } else {
    graphics_context_set_stroke_color(g, fg);
    graphics_context_set_stroke_width(g, 1);
    graphics_draw_rect(g, GRect(x, y, b.w, b.h));
  }
  graphics_context_set_fill_color(g, fill);
  if (charging) {
    GfxRect f = b.fill;
    graphics_fill_rect(g, GRect(x + f.x, y + f.y, f.w, f.h), 0, GCornerNone);
    // the bolt: a bg zig-zag across the solid fill (at the native height 23 on a 6 x 12 fill: 4,0 - 1,6 - 4,6 - 1,11)
    graphics_context_set_antialiased(g, false);
    graphics_context_set_stroke_color(g, bg);
    graphics_context_set_stroke_width(g, 1);
    int bx = x + f.x, by = y + f.y;
    int xr = f.w * 2 / 3, xl = f.w / 6, ym = f.h / 2;
    graphics_draw_line(g, GPoint(bx + xr, by), GPoint(bx + xl, by + ym));
    graphics_draw_line(g, GPoint(bx + xl, by + ym), GPoint(bx + xr, by + ym));
    graphics_draw_line(g, GPoint(bx + xr, by + ym), GPoint(bx + xl, by + f.h - 1));
    graphics_context_set_antialiased(g, true);
  } else if (fill_px > 0) {
    GfxRect f = gauge_fill_rect(&b, fill_px);
    graphics_fill_rect(g, GRect(x + f.x, y + f.y, f.w, f.h), 0, GCornerNone);
  }
}

// The battery widget's icon: the gauge filled to the percentage; red up to 20 % on colour unless the alarm colours are on
// (the widget is highlighted); the charging bolt.
static void draw_battery(GContext *g, GRect box, int h, GColor fg, GColor bg) {
  BatteryChargeState st = battery_state_service_peek();
  uint8_t pct = battery_percent();
  GaugeGeo b = battery_geo(h);
  int fill_px = b.fill.h * pct / 100;
#ifdef PBL_COLOR
  GColor fill = (pct <= 20 && !s_alarm_colors) ? GColorRed : fg;
#else
  GColor fill = fg;
#endif
  draw_gauge(g, GRect(box.origin.x, box.origin.y, b.w, b.h), true, GAUGE_BATTERY, fill_px, st.is_charging, fg, bg, fill);
}

// The rune is drawn with 2 px strokes. graphics_context_set_stroke_width only honours odd
// widths, so each stroke is two 1 px lines one pixel apart: in x for a steep segment, in y
// for a shallow one, so the stroke stays 2 px across its direction.
static void draw_stroke2(GContext *g, int x0, int y0, int x1, int y1, GColor color) {
  int ox = 1, oy = 0;
  if (abs(x1 - x0) > abs(y1 - y0)) { ox = 0; oy = 1; }
  graphics_context_set_stroke_color(g, color);
  graphics_draw_line(g, GPoint(x0, y0), GPoint(x1, y1));
  graphics_draw_line(g, GPoint(x0 + ox, y0 + oy), GPoint(x1 + ox, y1 + oy));
}

// The slash across a disconnected rune, from the bottom left to the top right (start
// and end chosen so the halo leaves the fewest 1 px slivers of the rune's strokes).
static void draw_bt_slash(GContext *g, GRect box, int h, GColor color) {
  draw_stroke2(g, box.origin.x + 2, box.origin.y + h - 1, box.origin.x + bt_rune_w(h) - 2, box.origin.y, color);
}

// The rune's strokes (and, disconnected, the slash) in one colour. The 12 x 22 design (points below) is stretched to the
// box: x by (w - 2) / 12, y by (h - 1) / 22 (the 2 px stroke adds the rest).
static void draw_bt_strokes(GContext *g, GRect box, int h, bool connected, GColor color) {
  static const int8_t P[6][2] = { { 0, 6 }, { 12, 16 }, { 6, 22 }, { 6, 0 }, { 12, 6 }, { 0, 16 } };
  int x = box.origin.x, y = box.origin.y;
  int sx = bt_rune_w(h) - 2, sy = h - 1;
  graphics_context_set_antialiased(g, false);
  graphics_context_set_stroke_width(g, 1);
  for (int i = 0; i < 5; i++) {
    draw_stroke2(g, x + (P[i][0] * sx + 6) / 12, y + (P[i][1] * sy + 11) / 22,
                 x + (P[i + 1][0] * sx + 6) / 12, y + (P[i + 1][1] * sy + 11) / 22, color);
  }
  if (!connected) { draw_bt_slash(g, box, h, color); }
  graphics_context_set_antialiased(g, true);
}

// Disconnected, the slash carries a 1 px bg gap on each side so it reads over the rune.
static void draw_bt_rune(GContext *g, GRect box, int h, bool connected, GColor fg, GColor bg) {
  draw_bt_strokes(g, box, h, true, fg);
  if (!connected) {
    graphics_context_set_antialiased(g, false);
    graphics_context_set_stroke_width(g, 1);
    for (int dx = -1; dx <= 1; dx++) {
      GRect b = box;
      b.origin.x += dx;
      draw_bt_slash(g, b, h, bg);
    }
    draw_bt_slash(g, box, h, fg);
    graphics_context_set_antialiased(g, true);
  }
}

// Outlined bar filled to the restful share of the night; the outline is drawn even at
// 0 % so a dataless widget reads as an empty bar rather than a missing one.
static void draw_sleep_bar(GContext *g, GRect box, int h, GColor fg) {
  int total, deep;
  sleep_seconds(&total, &deep);
  int w = sleep_bar_w(h);
  int fill = sleep_bar_fill_px(total, deep, h - 2);
  draw_gauge(g, GRect(box.origin.x, box.origin.y, w, h), true, GAUGE_OUTLINE, fill, false, fg, fg, fg);
}

/********** the Widget functions **********/

// ICONONLY mode of a widget that has an icon: the icon alone, in the standard icon box, as
// if the widget had no value (the widget's value is neither measured nor drawn).
static bool icon_only(const WidgetCtx *c, const WidgetDesc *d) {
  return c->ident == WL_IDENT_ICONONLY && d->icon != ICON_NONE;
}

// An icon drawn on its own: ICONONLY, or a widget that is nothing but an icon (a bitmap reading, the legacy Bluetooth icon). Its height is
// the row's own (the WidgetGfx icon record's, else WL_ICON_DEFAULT_H), the row's font plays no part.
static bool icon_alone_desc(const WidgetCtx *c, const WidgetDesc *d) {
  return d->icon != ICON_NONE && (!d->value || icon_only(c, d));
}

// A plugin slot the plugin answered with nothing (no notification, ...): it draws nothing at all, no value, icon or
// unit (the phone sends no icon for it, so Plugin_parse has dropped any bitmap; this also covers a stale record).
static bool plugin_blank(const WidgetCtx *c) {
  PluginSlot *ps = Plugin_find(c->id);
  return ps && ps->has && ps->kind != PLUGIN_KIND_ICON && ps->value[0] == '\0';
}

// The placeholder box height of an icon / image reading (or an iconProperty icon alone) before its bitmap arrives: the row's Height
// (the record's, else 25). 0 for a bitmap beside a value. The bitmap itself is always drawn at its own size.
static int plugin_icon_target(const WidgetCtx *c) {
  return Plugin_isIconWid(c->id) || ident_of(c) == WL_IDENT_ICONONLY ? wl_icon_alone_h(c->gfx && c->gfx->kind == GFX_KIND_ICON ? c->gfx->width : 0) : 0;
}

// The bar record of a widget that shows its reading as a bar instead of the number, else NULL: a bar record, on a
// widget that has a numeric alarm reading (Bluetooth is a boolean: no bar) and a value to replace.
static const GfxRec *bar_of(const WidgetCtx *c, const WidgetDesc *d) {
  if (!c->gfx || c->gfx->kind != GFX_KIND_BAR || !d || !d->value || icon_only(c, d) || plugin_blank(c)) { return NULL; }
  if (c->id == BLUETOOTH_ICON || !Widgets_isAlarmable(c->id)) { return NULL; }
  return c->gfx;
}

// A bar's box: its own LENGTH (along the fill) and THICKNESS in px, whatever the row's font (gfx_bar_length / gfx_bar_thickness: the
// record's bytes, 0 = the default of its orientation, clamped; at most the column's room). Vertical: thickness x length; horizontal:
// length x thickness.
static void bar_size(const WidgetCtx *c, const GfxRec *r, int *w, int *h) {
  bool horiz = (r->flags & GFX_FLAG_HORIZONTAL) != 0;
  int len = gfx_bar_length(horiz, r->len, c->column);
  int thick = gfx_bar_thickness(horiz, r->width, len);
  *w = horiz ? len : thick;
  *h = horiz ? thick : len;
}

// The graph record of a widget that shows a series as a line graph, else NULL: a graph record on a graph slot (the phone made the
// slot one with the "~" value) that has a value to replace.
static const GfxRec *graph_of(const WidgetCtx *c, const WidgetDesc *d) {
  if (!c->gfx || c->gfx->kind != GFX_KIND_GRAPH || !d || !d->value || icon_only(c, d) || plugin_blank(c) || !Plugin_isGraphWid(c->id)) { return NULL; }
  return c->gfx;
}

// The room a graph record's tick sides take (flag bits), whatever the data.
static int ticks_w(const GfxRec *r) { return gfx_graph_ticks_w((r->flags & GFX_FLAG_TICKS_LEFT) != 0, (r->flags & GFX_FLAG_TICKS_RIGHT) != 0); }
static int ticks_h(const GfxRec *r) { return gfx_graph_ticks_h((r->flags & GFX_FLAG_TICKS_BOTTOM) != 0, (r->flags & GFX_FLAG_TICKS_TOP) != 0); }

// A graph's box: the PLOT (the stored / default width for its column, the font's digit ink height plus the floor) plus 3 px for each
// tick side that is on.
static void graph_size(const WidgetCtx *c, const GfxRec *r, int *w, int *h) {
  int ink_h = WidgetText_inkHeight(c->font);
  *w = gfx_resolve_width(GFXC_GRAPH, r->width, c->column) + ticks_w(r);
  *h = gfx_graph_height(ink_h) + ticks_h(r);
}

// The unit text beside the value: the custom one (WidgetUnits, Beside value = Unit) instead of the widget's own.
static bool unit_label(const WidgetCtx *c, const WidgetDesc *d, char *buf, size_t n) {
  if (c->unit_text && c->unit_text[0]) { snprintf(buf, n, "%s", c->unit_text); return true; }
  return d && d->unit && d->unit(c, buf, n);
}

static void measure(const WidgetCtx *c, WidgetSize *out) {
  memset(out, 0, sizeof(*out));
  const WidgetDesc *d = desc_for(c->id);
  if (!d) { return; }
  if (plugin_blank(c)) {   // keep the font's ink height and the extent of "--" (nothing is drawn), like the preview
    out->ink_h = (int16_t)WidgetText_inkHeight(c->font);
    out->value_w = (int16_t)WidgetText_width("--", c->font);
    return;
  }
  char buf[24];
  bool only = icon_only(c, d);
  if (!only && (d->value || (d->icon == ICON_NONE && !d->unit))) {   // a value, or EMPTY: reserves the font's ink height
    out->ink_h = (int16_t)WidgetText_inkHeight(c->font);
  }
  const GfxRec *bar = bar_of(c, d);
  const GfxRec *graph = graph_of(c, d);
  if (graph) {   // the graph replaces the number in its own box; only a unit may stand beside it
    int gw, gh;
    graph_size(c, graph, &gw, &gh);
    out->value_w = (int16_t)gw;
    out->ink_h = (int16_t)gh;
    out->unit_lift = (int8_t)gfx_graph_ticks_h((graph->flags & GFX_FLAG_TICKS_BOTTOM) != 0, false);
    if (ident_of(c) != WL_IDENT_UNIT) { return; }   // a graph has no icon: just its series unit (or a custom one), beside it, its baseline on the PLOT's bottom
  } else if (bar) {   // the bar replaces the number in the same room; a unit is not drawn for it (the icon may stay)
    int bw, bh;
    bar_size(c, bar, &bw, &bh);
    out->value_w = (int16_t)bw;
    out->ink_h = (int16_t)bh;   // the bar's own height: a horizontal bar is only as tall as it is thick (no gap above it)
    if (ident_of(c) == WL_IDENT_UNIT) { return; }
  } else if (!only && d->value && d->value(c, buf, sizeof(buf))) {
    out->value_w = (int16_t)WidgetText_width(buf, c->font);
    out->value_desc = wl_text_has_descender(buf);
    out->value_text = true;
    out->value_asc = wl_text_has_letter(buf);
    out->value_rise = (int8_t)wl_text_rise(c->font, buf);
    { int low = wl_text_low(c->font, buf); out->value_drop = (int8_t)(low > 0 ? low - wl_metrics(c->font)->digit_top : 0); }
  }
  WlIdent mode = ident_of(c);
  if (mode == WL_IDENT_NONE) { return; }
  if (mode == WL_IDENT_UNIT) {
    if (unit_label(c, d, buf, sizeof(buf))) {
      int w, h;
      WidgetUnit_measure(buf, &w, &h);
      out->icon_w = (int16_t)w;
      out->icon_h = (int16_t)h;
      out->unit_inline = WidgetUnit_isInline(buf);
      out->unit_desc = out->unit_inline && wl_text_has_descender(buf);
      out->unit_top = graph != NULL;
    }
    return;
  }
  switch (d->icon) {
    case ICON_NONE:
      break;
    case ICON_BATTERY:
      out->icon_w = battery_w(native_h(c));
      out->icon_h = native_h(c);
      break;
    case ICON_BT_STATE:
    case ICON_BT_OFF:
      out->icon_w = bt_rune_w(native_h(c));
      out->icon_h = native_h(c);
      break;
    case ICON_STEPS: case ICON_HEART: case ICON_SLEEP: case ICON_DEEP_SLEEP: {
      GDrawCommandImage *img = icon_image(d->icon, native_h(c));
      if (img) {
        GSize s = gdraw_command_image_get_bounds_size(img);
        out->icon_w = s.w;
        out->icon_h = s.h;
      }
      break;
    }
    case ICON_PLUGIN: {   // the bitmap's own size; the placeholder box until it has arrived
      int w, h;
      Plugin_iconSize(c->id, plugin_icon_target(c), &w, &h);
      out->icon_w = w;
      out->icon_h = h;
      break;
    }
    case ICON_SLEEP_BAR:
      out->icon_w = sleep_bar_w(native_h(c));
      out->icon_h = native_h(c);
      break;
  }
}

// Icon-only widgets are drawn above the hands with a background shadow (the same
// diamond as the value shadow): their silhouette in bg at every shadow offset, then the
// icon itself. A widget with a value or a unit keeps its icon below the hands.
bool Widgets_iconOnTop(const WidgetCtx *c) {
  if (c->unit_group) { return false; }
  const WidgetDesc *d = desc_for(c->id);
  return d && d->icon != ICON_NONE && !plugin_blank(c) && (!d->value || icon_only(c, d));
}

bool Widgets_sizeOnly(const WidgetCtx *c) {
  const WidgetDesc *d = desc_for(c->id);
  return d && graph_of(c, d) != NULL;
}

bool Widgets_fontFixed(const WidgetCtx *c) {
  const WidgetDesc *d = desc_for(c->id);
  if (!d) { return false; }
  WidgetCtx t = *c;
  t.unit_group = false;
  return bar_of(c, d) != NULL || Widgets_iconOnTop(&t);
}

// The icon's shape in one colour (no per-frame allocation: the PDC images are recoloured
// in place and restored by the normal draw).
static void draw_icon_silhouette(GContext *g, const WidgetCtx *c, GRect box, GColor color) {
  const WidgetDesc *d = desc_for(c->id);
  switch (d->icon) {
    case ICON_BT_STATE: draw_bt_strokes(g, box, native_h(c), bt_connected(), color); break;
    case ICON_BT_OFF:   draw_bt_strokes(g, box, native_h(c), false, color); break;
    case ICON_BATTERY:  draw_battery_silhouette(g, box, native_h(c), color); break;
    case ICON_PLUGIN:   Plugin_drawSilhouette(g, c->id, box.origin, color); break;
    default: {
      GDrawCommandImage *img = icon_image(d->icon, native_h(c));
      if (img) {
        gdraw_command_image_recolor(img, color, color);
        gdraw_command_image_draw(g, img, box.origin);
      }
    }
  }
}

static void draw_icon_shadow(GContext *g, const WidgetCtx *c, GRect box, GColor bg) {
  if (!WidgetShadow_needed(box, CF_SHADOW_R, false)) { return; }
  for (int i = 0; i < CF_SHADOW_OFFSET_COUNT; i++) {
    GRect b = box;
    b.origin.x += CF_SHADOW_OFFSETS[i][0];
    b.origin.y += CF_SHADOW_OFFSETS[i][1];
    draw_icon_silhouette(g, c, b, bg);
  }
}

static void draw_icon(GContext *g, const WidgetCtx *c, GRect box) {
  if (c->unit_group && c->unit_text) { WidgetUnit_draw(g, c->unit_text, box, text_fg()); return; }   // a Side by side group's unit
  const WidgetDesc *d = desc_for(c->id);
  if (!d || ident_of(c) == WL_IDENT_NONE || plugin_blank(c)) { return; }
  GColor fg = text_fg(), bg = text_bg();
  IconKind kind = d->icon;
  char buf[24];
  if (ident_of(c) == WL_IDENT_UNIT) {
    if (unit_label(c, d, buf, sizeof(buf))) { WidgetUnit_draw(g, buf, box, fg); }
    return;
  }
  if (Widgets_iconOnTop(c)) { draw_icon_shadow(g, c, box, bg); }
  switch (kind) {
    case ICON_NONE:      break;
    case ICON_BT_STATE:  draw_bt_rune(g, box, native_h(c), bt_connected(), fg, bg); break;
    case ICON_BT_OFF:    draw_bt_rune(g, box, native_h(c), false, fg, bg); break;
    case ICON_BATTERY:   draw_battery(g, box, native_h(c), fg, bg); break;
    case ICON_SLEEP_BAR: draw_sleep_bar(g, box, native_h(c), fg); break;
    case ICON_PLUGIN:    Plugin_drawIcon(g, c->id, box.origin, icon_stroke(), icon_fill(), bg); break;   // bg: the widget background (the alarm one when highlighted)
    default: {
      GDrawCommandImage *img = icon_image(kind, native_h(c));
      if (img) {
        gdraw_command_image_recolor(img, icon_fill(), icon_stroke());
        gdraw_command_image_draw(g, img, box.origin);
      }
    }
  }
}

// A bar's shape in one colour: the body (and nub) filled, the shadow of the bar.
static void draw_bar_silhouette(GContext *g, GRect box, bool vertical, GaugeStyle style, GColor color) {
  GaugeGeo b = gauge_geo(vertical ? box.size.h : box.size.w, vertical ? box.size.w : box.size.h, vertical, style);
  graphics_context_set_fill_color(g, color);
  if (b.nub.w > 0 && b.nub.h > 0) {
    graphics_fill_rect(g, GRect(box.origin.x + b.nub.x, box.origin.y + b.nub.y, b.nub.w, b.nub.h), 0, GCornerNone);
  }
  graphics_fill_rect(g, GRect(box.origin.x + b.body.x, box.origin.y + b.body.y, b.body.w, b.body.h), 2, GCornersAll);
}

// The bar of a row: the gauge filled to the reading's place in the record's range (no reading = the empty outline);
// the battery widget's bar shows the charging bolt (vertical, battery style). Shadowed like a value.
static void draw_bar(GContext *g, const WidgetCtx *c, const GfxRec *r, GRect box) {
  {   // the gauge's own box, on the bottom of the value box (the digit baseline); the box is as high as the bar
    int bw, bh;
    bar_size(c, r, &bw, &bh);
    box = GRect(box.origin.x, box.origin.y + box.size.h - bh, bw, bh);
  }
  bool vertical = !(r->flags & GFX_FLAG_HORIZONTAL), battery_style = (r->flags & GFX_FLAG_BATTERY) != 0;
  GaugeStyle style = battery_style ? GAUGE_BATTERY : GAUGE_BAR;
  GColor fg = text_fg(), bg = text_bg();
  if (WidgetShadow_needed(box, CF_SHADOW_R, false)) {
    for (int i = 0; i < CF_SHADOW_OFFSET_COUNT; i++) {
      GRect b = box;
      b.origin.x += CF_SHADOW_OFFSETS[i][0];
      b.origin.y += CF_SHADOW_OFFSETS[i][1];
      draw_bar_silhouette(g, b, vertical, style, bg);
    }
  }
  GaugeGeo geo = gauge_geo(vertical ? box.size.h : box.size.w, vertical ? box.size.w : box.size.h, vertical, style);
  int span = vertical ? geo.fill.h : geo.fill.w;
  int32_t v;
  int fill_px = Widgets_alarmValue(c->id, &v) ? gfx_scale_px(v, r->min_milli, r->max_milli, span) : 0;
  bool charging = c->id == BATTERY_METER && vertical && battery_style && battery_state_service_peek().is_charging;
  draw_gauge(g, box, vertical, style, fill_px, charging, fg, bg, fg);
}

// The fill of a graph, column by column in `color`: the area from the curve down to the bottom of the plot. tops[x] = the first row of
// the column's fill (plot height = nothing: a gap). Without points (none arrived yet) only the 1 px baseline.
static void graph_fill(GContext *g, GRect plot, const int *tops, GColor color) {
  graphics_context_set_fill_color(g, color);
  for (int x = 0; x < plot.size.w; x++) {
    if (tops[x] < plot.size.h) { graphics_fill_rect(g, GRect(plot.origin.x + x, plot.origin.y + tops[x], 1, plot.size.h - tops[x]), 0, GCornerNone); }
  }
}

// The thicker outline of a highlighted graph above its curve: every plot column filled from GRAPH_HL_UP px above the curve (as wide
// as the shadow, CF_SHADOW_R, beside steep slopes) down to the bottom; graph_fill then covers the part under the curve. It stays within the plot's columns.
#define GRAPH_HL_UP 5
static void graph_outline(GContext *g, GRect plot, const int *tops, GColor color) {
  graphics_context_set_fill_color(g, color);
  for (int x = 0; x < plot.size.w; x++) {
    int top = plot.size.h;
    for (int d = -CF_SHADOW_R; d <= CF_SHADOW_R; d++) {
      if (x + d < 0 || x + d >= plot.size.w || tops[x + d] >= plot.size.h) { continue; }
      const int t = tops[x + d] - GRAPH_HL_UP + (d < 0 ? -d : d);
      if (t < top) { top = t; }
    }
    if (top < plot.size.h) { graphics_fill_rect(g, GRect(plot.origin.x + x, plot.origin.y + top, 1, plot.size.h - top), 0, GCornerNone); }
  }
}

static void fill_at(GContext *g, GRect plot, GfxRect r) {
  graphics_fill_rect(g, GRect(plot.origin.x + r.x, plot.origin.y + r.y, r.w, r.h), 0, GCornerNone);
}

// The ticks of the sides that are on (`sides` = the record's flags), outside the plot, in `color`. A run with no ticks (no side of
// the axis on, no range) draws nothing.
static void graph_ticks(GContext *g, GRect plot, const GfxTickRun *tx, const GfxTickRun *ty, int n, uint8_t sides, GColor color) {
  graphics_context_set_fill_color(g, color);
  for (int i = 0; i < (ty->bar ? 1 : ty->count); i++) {
    GfxRect r = gfx_value_tick_rect(ty, i, plot.size.h);
    if (sides & GFX_FLAG_TICKS_LEFT) { fill_at(g, plot, r); }
    r.x = plot.size.w;
    if (sides & GFX_FLAG_TICKS_RIGHT) { fill_at(g, plot, r); }
  }
  for (int i = 0; i < (tx->bar ? 1 : tx->count); i++) {
    GfxRect r = gfx_time_tick_rect(tx, i, n, plot.size.w, plot.size.h);
    if (sides & GFX_FLAG_TICKS_BOTTOM) { fill_at(g, plot, r); }
    r.y = -GFX_TICK_LEN;
    if (sides & GFX_FLAG_TICKS_TOP) { fill_at(g, plot, r); }
  }
}

// The graph of a slot: the plot inside the box (graph_size), its area and the axis ticks around it in the text colour, both shadowed like
// a value (in bg at the shadow offsets). With no time side on, now is a 1 px wide cut of bg in the floor band at the point that contains
// it (only when the window has past points); with one on, the time grid (anchored at now) marks it.
// Highlighted, the area and the ticks are in the alarm foreground with an always drawn shadow in the alarm background, an outline that
// keeps them readable on any face colour, thicker above the curve (graph_outline); widget_layer.c fills no rectangle.
static void draw_graph(GContext *g, const WidgetCtx *c, const GfxRec *r, GRect box) {
  const GColor fg = text_fg(), bg = text_bg();
  const uint8_t sides = r->flags & GFX_FLAG_TICKS;
  const bool ticks_v = (sides & (GFX_FLAG_TICKS_LEFT | GFX_FLAG_TICKS_RIGHT)) != 0;
  const bool ticks_t = (sides & (GFX_FLAG_TICKS_BOTTOM | GFX_FLAG_TICKS_TOP)) != 0;
  GRect plot = GRect(box.origin.x + gfx_graph_ticks_w((sides & GFX_FLAG_TICKS_LEFT) != 0, false),
                     box.origin.y + gfx_graph_ticks_h(false, (sides & GFX_FLAG_TICKS_TOP) != 0),
                     box.size.w - ticks_w(r), box.size.h - ticks_h(r));
  if (plot.size.w > GFX_GRAPH_W_MAX) { plot.size.w = GFX_GRAPH_W_MAX; }
  const int w = plot.size.w, h = plot.size.h;
  if (w <= 0 || h <= 0) { return; }
  uint8_t n = 0, now_p = GFX_GRAPH_NOW_NONE;
  PluginTicks pt = { 0, 0, 0, 0 };
  const uint8_t *pts = Plugin_series(c->id, &n, &now_p, &pt);
  int tops[GFX_GRAPH_W_MAX];
  for (int x = 0; x < w; x++) {
    tops[x] = pts ? gfx_graph_top(gfx_graph_level(pts, n, x, w), h) : h - 1;
  }
  const GfxTickRun tx = gfx_time_ticks(pt.x0, pts && ticks_t ? pt.x_pitch : 0, n, w);
  const GfxTickRun ty = gfx_value_ticks(pt.y0, pts && ticks_v ? pt.y_pitch : 0, h);
  if (s_alarm_colors || WidgetShadow_needed(box, CF_SHADOW_R, false)) {
    for (int i = 0; i < CF_SHADOW_OFFSET_COUNT; i++) {
      GRect b = plot;
      b.origin.x += CF_SHADOW_OFFSETS[i][0];
      b.origin.y += CF_SHADOW_OFFSETS[i][1];
      graph_fill(g, b, tops, bg);
      graph_ticks(g, b, &tx, &ty, n, sides, bg);
    }
  }
  if (s_alarm_colors) { graph_outline(g, plot, tops, bg); }
  graph_fill(g, plot, tops, fg);
  graph_ticks(g, plot, &tx, &ty, n, sides, fg);
  if (pts && !ticks_t) {
    int cx = gfx_graph_tick_x(now_p, n, w);
    if (cx >= 0 && tops[cx] < h) {
      graphics_context_set_fill_color(g, bg);
      fill_at(g, plot, gfx_graph_tick_rect(cx, h));
    }
  }
}

static void draw_value(GContext *g, const WidgetCtx *c, GRect box, GTextAlignment align) {
  const WidgetDesc *d = desc_for(c->id);
  char buf[24];
  const GfxRec *graph = graph_of(c, d);
  if (graph) { draw_graph(g, c, graph, box); return; }
  const GfxRec *bar = bar_of(c, d);
  if (bar) { draw_bar(g, c, bar, box); return; }
  if (!d || !d->value || icon_only(c, d) || !d->value(c, buf, sizeof(buf))) { return; }
  WidgetText_drawValue(g, buf, c->font, box.origin.x, box.origin.y, text_fg(), text_bg());
}

static const Widget WIDGET = { measure, draw_icon, draw_value };

const Widget *Widgets_get(uint8_t id) {
  (void)id;
  return &WIDGET;
}

bool Widgets_unitText(const WidgetCtx *c, char *buf, size_t n) {
  if (c->unit_group && c->unit_text) { snprintf(buf, n, "%s", c->unit_text); return buf[0] != '\0'; }   // a Side by side group's unit
  const WidgetDesc *d = desc_for(c->id);
  if (!d || !d->unit || plugin_blank(c) || ident_of(c) != WL_IDENT_UNIT || bar_of(c, d)) { return false; }   // a bar has no unit; a line graph shows one
  buf[0] = '\0';
  return unit_label(c, d, buf, n) && buf[0] != '\0';
}

void Widgets_drawText(GContext *g, const char *text, int font, GRect box) {
  WidgetText_drawValue(g, text, font, box.origin.x, box.origin.y, text_fg(), text_bg());
}

/********** alarm values **********/

// The reading of a widget as an alarm compares it, in milli-units of its DISPLAYED unit; false =
// no value now (the alarm is inactive). Kept next to the value_* functions: the same data, the
// same displayed unit.
bool Widgets_alarmValue(uint8_t id, int32_t *milli) {
  if (Plugin_isWid(id)) {   // the raw reading the phone sent in the plugin's own unit
    PluginSlot *s = Plugin_find(id);
    if (!s || !s->has_raw) { return false; }
    *milli = s->raw_milli;
    return true;
  }
  switch (id) {
    case BATTERY_METER:   // %
      *milli = (int32_t)battery_percent() * 1000;
      return true;
    case STEP_COUNTER: {  // steps
      int steps;
      if (!read_steps(&steps)) { return false; }
      *milli = (int32_t)steps * 1000;
      return true;
    }
    case DISTANCE: {      // km or mi, as the widget shows them
      int meters;
      if (!read_distance_m(&meters)) { return false; }
      *milli = distance_is_metric() ? (int32_t)meters : (int32_t)((int64_t)meters * 1000 / 1609);
      return true;
    }
    case HEARTRATE: {     // bpm
      int bpm = heart_bpm();
      if (bpm <= 0) { return false; }
      *milli = (int32_t)bpm * 1000;
      return true;
    }
    case SLEEP_TIMER: case DEEP_SLEEP_TIMER: case SLEEP_COMBINED: case SLEEP_DEEP_BAR: {   // hours of the main value
      if (!sleep_available()) { return false; }
      int total, deep;
      sleep_seconds(&total, &deep);
      *milli = (int32_t)((int64_t)(id == DEEP_SLEEP_TIMER ? deep : total) * 1000 / 3600);
      return true;
    }
    case BLUETOOTH_ICON:  // connected 1000, disconnected 0
      *milli = bt_connected() ? 1000 : 0;
      return true;
    default:
      return false;
  }
}

bool Widgets_isAlarmable(uint8_t id) {
  if (Plugin_isWid(id)) { return true; }
  switch (id) {
    case BATTERY_METER: case STEP_COUNTER: case DISTANCE: case HEARTRATE:
    case SLEEP_TIMER: case DEEP_SLEEP_TIMER: case SLEEP_COMBINED: case SLEEP_DEEP_BAR:
    case BLUETOOTH_ICON:
      return true;
    default:
      return false;
  }
}
