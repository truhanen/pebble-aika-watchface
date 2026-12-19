#include "settings.h"
#include "languages.h"
#include "widget_list.h"
#include "widget_fonts.h"
#include "clock_face_calc.h"
#include "night_window_calc.h"
#include "reveal_calc.h"
#include <pebble.h>

Settings settings;
DynamicSettings dynamicSettings;

void Settings_init() {
  Settings_loadFromStorage();
}

void Settings_deinit() { Settings_saveToStorage(); }

static void set_defaults(void) {
  memset(&settings, 0, sizeof(settings));

  settings.timeBgColor = GColorWhite;
  settings.timeColor = GColorBlack;

  settings.languageId = LANGUAGE_EN;
  settings.hourlyVibe = NO_VIBE;
  settings.pollIntervalMin = 30;

  strncpy(settings.altclockName, "ALT", sizeof(settings.altclockName));
  settings.decimalSeparator = '.';

  settings.nightMode = NIGHT_WINDOW_OFF;
  settings.nightStartHour = 23;
  settings.nightEndHour = 7;
  settings.nightSlowRotation = true;
  settings.nightColors = false;
  settings.nightBgColor = GColorBlack;
  settings.nightFgColor = GColorWhite;

  settings.alarmBgColor = GColorRed;
  settings.alarmFgColor = GColorWhite;

  settings.fixedCentre = 0;   // moving clock centre ON
  settings.minuteFinite = 0;   // minute hand runs off the screen; 1 = finite with its head
  settings.hourWidthPct = CF_HAND_PCT_DEFAULT;
  settings.hourLengthPct = CF_HAND_PCT_DEFAULT;
  settings.minuteWidthPct = CF_HAND_PCT_DEFAULT;
  settings.minuteLengthPct = CF_HAND_PCT_DEFAULT;
  settings.revealOnShake = 0;
  settings.revealSeconds = RV_SECONDS_DEFAULT;

  // A fresh install, every widget in its position's default font (src/ts/plugin_defaults.ts lists them with the
  // plugin slots: they read "--" / blank until the phone sends data, and it sends their headers). Left: the Weather
  // plugin's condition icon + temperature (slots 0 / 1 = ids 144 / 145), Empty rows, the calendar event's start
  // (slot 2) with Bluetooth as the second member of its "first" group, shown instead of it while Bluetooth is off (the default alarm, alarms.c).
  // Right: battery icon + percent, the phone battery (slot 3), Empty rows and the notification app-icon stack (slot 4).
#define D WL_FONT_POS_DEFAULT
#define ICON_FONT 12   // 2XL Leco 36: the corner icons (weather condition, battery) look best at its scale
#define VALUE_ONLY (WL_FONT_POS_DEFAULT | WL_FLAG_NONE)
#define WITH_UNIT (WL_FONT_POS_DEFAULT | WL_FLAG_UNIT)
#define FOUR_EMPTY EMPTY, D, EMPTY, D, EMPTY, D, EMPTY, D
  static const uint8_t LEFT[] = { WL_PLUGIN_WID_BASE, ICON_FONT | WL_FLAG_ICONONLY, WL_PLUGIN_WID_BASE + 1, VALUE_ONLY,
                                  EMPTY, D, EMPTY, D, EMPTY, D, EMPTY, D, EMPTY, D,   // five: the Bluetooth row keeps a slot of its own
                                  // the last slot: a "first" group (1 min) of the calendar event's start (slot 2; member 0) and, value + icon
                                  // ("Off" and the rune), Bluetooth (member 1): the Bluetooth alarm shows it in the calendar row's place (alarms.c)
                                  WIDGET_ROTATING_MARKER, 2, 3 | (WL_GROUP_FIRST << 3),
                                  WL_PLUGIN_WID_BASE + 2, VALUE_ONLY, BLUETOOTH_ICON, D };
  static const uint8_t RIGHT[] = { BATTERY_METER, ICON_FONT | WL_FLAG_ICONONLY, BATTERY_METER, WITH_UNIT,
                                   WL_PLUGIN_WID_BASE + 3, WITH_UNIT, FOUR_EMPTY,
                                   WL_PLUGIN_WID_BASE + 4, D | WL_FLAG_ICONONLY };
#undef FOUR_EMPTY
#undef WITH_UNIT
#undef VALUE_ONLY
#undef ICON_FONT
#undef D
  static const uint8_t CENTER[] = { DATE_WKDAY_D, WL_FONT_POS_DEFAULT, EMPTY, WL_FONT_POS_DEFAULT };
  Settings_setWidgetList(WIDGET_POS_LEFT, LEFT, sizeof LEFT);
  Settings_setWidgetList(WIDGET_POS_RIGHT, RIGHT, sizeof RIGHT);
  Settings_setWidgetList(WIDGET_POS_CENTER, CENTER, sizeof CENTER);
}

// Size of the blob before fixedCentre was appended (end of alarmFgColor, once btWarnColor).
#define LEGACY_SETTINGS_SIZE (offsetof(Settings, alarmFgColor) + sizeof(GColor))

void Settings_loadFromStorage() {
  set_defaults();

  if (persist_exists(SETTINGS_PERSIST_KEY) && persist_exists(SETTINGS_VERSION_PERSIST_KEY)
      && persist_read_int(SETTINGS_VERSION_PERSIST_KEY) == CURRENT_SETTINGS_VERSION
      && persist_get_size(SETTINGS_PERSIST_KEY) >= (int)LEGACY_SETTINGS_SIZE
      && persist_get_size(SETTINGS_PERSIST_KEY) <= (int)sizeof(settings)) {
    // Read what is stored; fields appended since keep their defaults from set_defaults().
    persist_read_data(SETTINGS_PERSIST_KEY, &settings, persist_get_size(SETTINGS_PERSIST_KEY));
  }

  // Sanitize loaded settings: anything used as an array index is clamped back to a
  // safe default so a garbled blob can never crash every draw.
  if (settings.languageId > LANGUAGE_IW) { settings.languageId = LANGUAGE_EN; }
  if (settings.hourlyVibe > VIBE_EVERY_HALF_HOUR) { settings.hourlyVibe = NO_VIBE; }
  Settings_sanitizeWidgetLists();
  if (settings.decimalSeparator != '.' && settings.decimalSeparator != ',') {
    settings.decimalSeparator = '.';
  }
  settings.altclockName[sizeof(settings.altclockName) - 1] = '\0';
  if (settings.pollIntervalMin < 1 || settings.pollIntervalMin > 240) { settings.pollIntervalMin = 30; }
  if (settings.nightMode > NIGHT_WINDOW_CUSTOM) { settings.nightMode = NIGHT_WINDOW_OFF; }
  if (settings.nightStartHour > 23) { settings.nightStartHour = 23; }
  if (settings.nightEndHour > 23) { settings.nightEndHour = 7; }
  if (settings.nightSlowRotation > 1) { settings.nightSlowRotation = 1; }
  if (settings.nightColors > 1) { settings.nightColors = 0; }
  if (settings.fixedCentre > 1) { settings.fixedCentre = 0; }
  if (settings.minuteFinite > 1) { settings.minuteFinite = 0; }
  if (settings.revealOnShake > 1) { settings.revealOnShake = 0; }
  settings.revealSeconds = (uint8_t)rv_clamp_seconds(settings.revealSeconds);
  if (settings.hourWidthPct < CF_HAND_WIDTH_PCT_MIN || settings.hourWidthPct > CF_HAND_WIDTH_PCT_MAX) {
    settings.hourWidthPct = CF_HAND_PCT_DEFAULT;
  }
  if (settings.hourLengthPct < CF_HAND_LENGTH_PCT_MIN || settings.hourLengthPct > CF_HAND_LENGTH_PCT_MAX) {
    settings.hourLengthPct = CF_HAND_PCT_DEFAULT;
  }
  if (settings.minuteWidthPct < CF_HAND_WIDTH_PCT_MIN || settings.minuteWidthPct > CF_HAND_WIDTH_PCT_MAX) {
    settings.minuteWidthPct = CF_HAND_PCT_DEFAULT;
  }
  if (settings.minuteLengthPct < CF_HAND_LENGTH_PCT_MIN || settings.minuteLengthPct > CF_HAND_LENGTH_PCT_MAX) {
    settings.minuteLengthPct = CF_HAND_PCT_DEFAULT;
  }

#ifdef SCREENSHOT_FIXTURES
  // Appstore screenshot scene config (no phone); not persisted.
  {
    static const uint8_t L[] = { WL_PLUGIN_WID_BASE + 2, 31, WL_PLUGIN_WID_BASE + 3, 31, WL_PLUGIN_WID_BASE + 4, 31, WL_PLUGIN_WID_BASE + 5, 31 };
    static const uint8_t R[] = { SLEEP_TIMER, 31, STEP_COUNTER, 31 };
    Settings_setWidgetList(WIDGET_POS_LEFT, L, sizeof L);
    Settings_setWidgetList(WIDGET_POS_RIGHT, R, sizeof R);
  }
#endif

  Settings_updateDynamicSettings();
}

void Settings_saveToStorage() {
  Settings_updateDynamicSettings();

  // We're limited to 256 bytes, so make sure that settings fits
  _Static_assert(sizeof(Settings) <= PERSIST_DATA_MAX_LENGTH,
                 "Warning: settings struct is too large!");
  // APP_LOG(APP_LOG_LEVEL_DEBUG, "Current settings size %d", sizeof(settings));

  // Write the data
  persist_write_data(SETTINGS_PERSIST_KEY, &settings, sizeof(settings));
  persist_write_int(SETTINGS_VERSION_PERSIST_KEY, CURRENT_SETTINGS_VERSION);
}

static void dyn_scan_cb(uint8_t w, void *ctx) {
  (void)ctx;
  if (w == SECONDS) { dynamicSettings.updateScreenEverySecond = true; }
  if (w == BEATS) { dynamicSettings.enableBeats = true; }
  if (w == ALT_TIME_ZONE) { dynamicSettings.enableAltTimeZone = true; }
}

void Settings_updateDynamicSettings() {
  dynamicSettings.updateScreenEverySecond = false;
  dynamicSettings.enableBeats = false;
  dynamicSettings.enableAltTimeZone = false;

  // Scan the full priority list: a widget anywhere in it (even one currently not
  // visible because it didn't fit) should keep its data source / tick enabled,
  // since it can become visible when the status strip toggles.
  Settings_forEachWidgetId(dyn_scan_cb, NULL);
}

const uint8_t *Settings_widgetList(int pos, int *count) {
  switch (pos) {
    case WIDGET_POS_LEFT:  *count = settings.widgetCount;       return settings.widgetList;
    case WIDGET_POS_RIGHT: *count = settings.rightWidgetCount;  return settings.rightWidgetList;
    default:               *count = settings.centerWidgetCount; return settings.centerWidgetList;
  }
}

void Settings_forEachWidgetId(void (*cb)(uint8_t id, void *ctx), void *ctx) {
  for (int pos = 0; pos < WIDGET_POS_COUNT; pos++) {
    int n;
    const uint8_t *list = Settings_widgetList(pos, &n);
    WidgetList_forEachId(list, n, cb, ctx);
  }
}

int Settings_minSubMinuteIntervalSec(void) {
  int best = 0;
  for (int pos = 0; pos < WIDGET_POS_COUNT; pos++) {
    int n;
    const uint8_t *list = Settings_widgetList(pos, &n);
    int s = WidgetList_minSubMinuteIntervalSec(list, n);
    if (s > 0 && (best == 0 || s < best)) { best = s; }
  }
  return best;
}

// A position's list storage: bytes, length, byte budget and slot budget.
typedef struct { uint8_t *bytes; uint8_t *count; int max_bytes, max_slots; } ListRef;

static ListRef list_ref(int pos) {
  switch (pos) {
    case WIDGET_POS_LEFT:
      return (ListRef){ settings.widgetList, &settings.widgetCount, MAX_WIDGET_LIST, MAX_WIDGET_SLOTS };
    case WIDGET_POS_RIGHT:
      return (ListRef){ settings.rightWidgetList, &settings.rightWidgetCount, MAX_WIDGET_LIST, MAX_WIDGET_SLOTS };
    default:
      return (ListRef){ settings.centerWidgetList, &settings.centerWidgetCount, MAX_WIDGET_LIST, MAX_WIDGET_SLOTS };
  }
}

void Settings_setWidgetList(int pos, const uint8_t *bytes, int len) {
  ListRef r = list_ref(pos);
  if (len > r.max_bytes) { len = r.max_bytes; }
  if (len < 0) { len = 0; }
  memcpy(r.bytes, bytes, len);
  *r.count = (uint8_t)WidgetList_sanitize(r.bytes, len, r.max_bytes, r.max_slots);
}

void Settings_sanitizeWidgetLists(void) {
  for (int pos = 0; pos < WIDGET_POS_COUNT; pos++) {
    ListRef r = list_ref(pos);
    if (*r.count > r.max_bytes) { *r.count = (uint8_t)r.max_bytes; }
    *r.count = (uint8_t)WidgetList_sanitize(r.bytes, *r.count, r.max_bytes, r.max_slots);
  }
}
