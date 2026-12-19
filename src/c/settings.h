#pragma once
#include <pebble.h>
#include "widgets.h"

#define CURRENT_SETTINGS_VERSION 3

// persistent storage keys
#define SETTINGS_PERSIST_KEY 100
#define SETTINGS_VERSION_PERSIST_KEY 4

// Widget positions. The numbers equal WlPosition (widget_layout_calc.h).
#define WIDGET_POS_LEFT 0
#define WIDGET_POS_RIGHT 1
#define WIDGET_POS_CENTER 2
#define WIDGET_POS_COUNT 3

typedef enum {
  NO_VIBE = 0,
  VIBE_EVERY_HOUR = 1,
  VIBE_EVERY_HALF_HOUR = 2
} VibeIntervalType;

// Settings struct. Persisted as one raw blob (SETTINGS_PERSIST_KEY); a blob written
// with a different CURRENT_SETTINGS_VERSION is discarded and defaults are used. Fields may
// be appended at the END without a version bump: a shorter stored blob (down to the end of
// alarmFgColor, the last field of the original layout) is loaded over the defaults.
typedef struct {
  // Colors. A colour a user can configure must ALSO be mapped in Theme_update
  // (src/c/theme.c): drawing code reads theme.*, never settings.*Color, directly.
  GColor timeColor;
  GColor timeBgColor;

  // general
  uint8_t languageId;
  bool reserved_showLeadingZero; // unused since the leading-zero setting was removed; kept so the persisted layout is unchanged
  bool reserved_btVibe;          // unused since the alarms (alarm_list.h); kept so the persisted layout is unchanged
  VibeIntervalType hourlyVibe;
  uint8_t pollIntervalMin;   // watch->phone data request interval (min, 1..240): the shortest refresh of the placed plugin widgets, set by the phone

  // widget options
  bool reserved_activateDisconnectIcon;   // unused since the alarms; kept for the same reason
  bool reserved_useMetric;       // unused since the built-in weather was dropped; kept so the persisted layout is unchanged
  bool reserved_disableAutobattery;       // unused since the alarms; kept for the same reason
  uint8_t reserved_autoBatteryThreshold;  // unused since the alarms; kept for the same reason
  char altclockName[8];
  int altclockOffset;
  char decimalSeparator;
  uint8_t reserved_precipUnit;   // unused since the built-in rain widgets were dropped; kept for the same reason

  // The auto-battery / BT-disconnect fallback placement; unused since the alarms' Show-on-alarm signal.
  uint8_t reserved_fallbackColumn;
  uint8_t reserved_fallbackPosition;

  // Unused since the electricity logic left the watch (2.0); the fields stay (same
  // types, same order) so the persisted layout is unchanged (no CURRENT_SETTINGS_VERSION bump),
  // as reserved_useMetric.
  uint8_t reserved_elecQuietStart;
  uint8_t reserved_elecQuietEnd;
  uint8_t reserved_elecCheapFactorPct;
  int16_t reserved_elecCheapFloorCenti;
  int16_t reserved_elecCheapCeilingCenti;

  // widget lists (payload v2, see widget_list.h and docs/widget_contract.md; the
  // per-widget font and hide bits live in the list bytes themselves)
  uint8_t widgetList[MAX_WIDGET_LIST];
  uint8_t widgetCount;
  uint8_t rightWidgetList[MAX_WIDGET_LIST];
  uint8_t rightWidgetCount;
  // Centre column list, same format and caps as the edges.
  uint8_t centerWidgetList[MAX_WIDGET_LIST];
  uint8_t centerWidgetCount;

  // Night window (NightWindowMode; [start, end) hours, may wrap midnight) and its
  // two consumers: slowing sub-minute rotation and the night palette.
  uint8_t nightMode;
  uint8_t nightStartHour;
  uint8_t nightEndHour;
  uint8_t nightSlowRotation;   // bool
  uint8_t nightColors;         // bool
  GColor nightBgColor;
  GColor nightFgColor;

  // The old warning-frame triggers are unused since the alarms (alarm_list.h); their bytes stay.
  // The two colour bytes were the warning-frame colours and are now the alarm colours (the
  // border and the highlight): alarmBgColor (default red), alarmFgColor (default white). Not
  // night-mapped (Theme exposes them as they are).
  uint8_t reserved_batteryWarnPct;
  uint8_t reserved_batteryWarnDaysTenths;
  GColor alarmBgColor;
  uint8_t reserved_btWarnBorder;
  GColor alarmFgColor;

  // Clock centre. Stored INVERTED (0 = the centre moves, the default) so a blob written
  // before this field existed -- whose trailing bytes are zero -- reads as "moving".
  uint8_t fixedCentre;

  // Minute hand style, stored INVERTED: 0 = runs off the screen (the default), 1 = finite with
  // its head, touching the edge. Zero in a legacy blob, so it reads as the default.
  uint8_t minuteFinite;

  // Hand size in percent of the nominal size (CF_HAND_*_PCT_MIN..MAX in clock_face_calc.h), per
  // hand. A legacy blob lacks these (or holds padding zeros), so Settings_loadFromStorage
  // maps anything out of range, 0 included, to 100.
  uint8_t hourWidthPct;
  uint8_t hourLengthPct;
  uint8_t minuteWidthPct;
  uint8_t minuteLengthPct;

  // Show units and headers when you wake the watch: the global switch (0 = off, the default; it only enables the per-widget
  // "Only when awake" options, reveal.h; the field keeps its old name, "reveal on wake" now). revealSeconds is RESERVED, unused
  // (the duration setting is gone: a tap reveals for RV_TAP_MS); the struct is not reshuffled. Appended: a shorter stored blob
  // keeps these defaults.
  uint8_t revealOnShake;
  uint8_t revealSeconds;   // reserved
} Settings;

// Dynamic settings (calculated at runtime based on currently-selected widgets)
typedef struct {
  bool updateScreenEverySecond;
  bool enableBeats;
  bool enableAltTimeZone;
} DynamicSettings;

extern Settings settings;
extern DynamicSettings dynamicSettings;

void Settings_init();
void Settings_deinit();
void Settings_loadFromStorage();
void Settings_saveToStorage();
void Settings_updateDynamicSettings();

// The bytes and length of a position's widget list.
const uint8_t *Settings_widgetList(int pos, int *count);
// Every drawable widget id in all three lists (group members included).
void Settings_forEachWidgetId(void (*cb)(uint8_t id, void *ctx), void *ctx);
// Shortest sub-minute rotation interval over all three lists, or 0.
int Settings_minSubMinuteIntervalSec(void);
// Store a received payload as a position's list: sanitized, capped to the position's
// byte and slot budget.
void Settings_setWidgetList(int pos, const uint8_t *bytes, int len);
// Re-sanitize the lists after they changed.
void Settings_sanitizeWidgetLists(void);
