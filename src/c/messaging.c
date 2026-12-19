#include <pebble.h>
#include <string.h>
#include "settings.h"
#include "messaging.h"
#include "plugin.h"
#include "languages.h"
#include "night_window_calc.h"
#include "widget_list.h"
#include "clock_face_calc.h"
#include "test_hooks.h"
#include "alarms.h"
#include "headers.h"
#include "gfx.h"
#include "reveal.h"
#include "units.h"
#include "reveal_calc.h"

void (*message_processed_callback)(void);

void messaging_requestData(bool cold) {
  // The request carries a single dummy key 0; its VALUE is the cold flag.
  DictionaryIterator *iter;
  app_message_outbox_begin(&iter);
  dict_write_uint32(iter, 0, cold ? 1 : 0);
  app_message_outbox_send();
}

void messaging_init(void (*processed_callback)(void)) {
  // register my custom callback
  message_processed_callback = processed_callback;

  // Register callbacks
  app_message_register_inbox_received(inbox_received_callback);
  app_message_register_inbox_dropped(inbox_dropped_callback);
  app_message_register_outbox_failed(outbox_failed_callback);
  app_message_register_outbox_sent(outbox_sent_callback);

  // Open AppMessage
  // inbox must hold the largest message: PluginData (32 slot records, up to ~1 KB) or a widget list + settings
  app_message_open(1400, 64);   // inbox: a 46x46 plugin icon message is ~1.1 kB

  // APP_LOG(APP_LOG_LEVEL_DEBUG, "Watch messaging is started!");
  app_message_register_inbox_received(inbox_received_callback);
}

// Store a widget list tuple (a byte array) as the list of a position.
static void apply_widget_list(const Tuple *t, int pos) {
  if (t == NULL || t->type != TUPLE_BYTE_ARRAY) { return; }
  Settings_setWidgetList(pos, t->value->data, t->length);
}

void inbox_received_callback(DictionaryIterator *iterator, void *context) {
  // Snapshot settings so the save below is gated on an ACTUAL change: this callback
  // runs for every inbound message, including pure data replies.
  //
  // `static` because the Pebble app stack is only ~2 KB and Settings alone is ~172 B;
  // the event loop is single-threaded so a non-reentrant handler is safe. memcpy (not
  // struct assignment) so padding bytes are copied too and memcmp cannot see phantom
  // differences.
  static Settings prevSettings;
  memcpy(&prevSettings, &settings, sizeof(Settings));

  TestHooks_handleMessage(iterator);

  // Plugin widgets: slot/value/unit records for ids 144..175; Plugin_parse persists.
  Tuple *plugin_tuple = dict_find(iterator, MESSAGE_KEY_PluginData);
  if (plugin_tuple != NULL && plugin_tuple->type == TUPLE_CSTRING) {
    const bool changed = Plugin_parse(plugin_tuple->value->cstring);
    if (!changed) {   // nothing to redraw when this unchanged reading is the message's only key
      int keys = 0;
      for (Tuple *t = dict_read_first(iterator); t != NULL; t = dict_read_next(iterator)) { keys++; }
      if (keys == 1) { return; }
    }
  }
  // One plugin icon bitmap (its own message): slot, size, 3-byte palette, 4bpp pixels.
  Tuple *icon_slot_tuple = dict_find(iterator, MESSAGE_KEY_PluginIconSlot);
  Tuple *icon_w_tuple = dict_find(iterator, MESSAGE_KEY_PluginIconWidth);
  Tuple *icon_h_tuple = dict_find(iterator, MESSAGE_KEY_PluginIconHeight);
  Tuple *icon_pal_tuple = dict_find(iterator, MESSAGE_KEY_PluginIconPalette);
  Tuple *icon_pix_tuple = dict_find(iterator, MESSAGE_KEY_PluginIconPixels);
  Tuple *icon_colour_tuple = dict_find(iterator, MESSAGE_KEY_PluginIconColor);   // 1: a colour image (own palette); 2: an antialiased theme icon (5-entry palette); absent: a theme icon
  if (icon_slot_tuple && icon_w_tuple && icon_h_tuple && icon_pal_tuple && icon_pix_tuple) {
    Plugin_setIcon((uint8_t)icon_slot_tuple->value->int32, (uint8_t)icon_w_tuple->value->int32,
                   (uint8_t)icon_h_tuple->value->int32, icon_pal_tuple->value->data, icon_pal_tuple->length,
                   icon_pix_tuple->value->data, icon_pix_tuple->length,
                   icon_colour_tuple ? (uint8_t)icon_colour_tuple->value->int32 : 0);
  }

  // The points of the graph slots (PluginSeries: records [slot][n][nowP][points], plugin_slots.h); after the PluginData that made them graphs.
  Tuple *series_tuple = dict_find(iterator, MESSAGE_KEY_PluginSeries);
  if (series_tuple != NULL && series_tuple->type == TUPLE_BYTE_ARRAY) {
    Plugin_setSeriesMessage(series_tuple->value->data, series_tuple->length);
  }

  // does this message contain new config information?
  Tuple *timeColor_tuple = dict_find(iterator, MESSAGE_KEY_SettingColorTime);
  Tuple *bgColor_tuple = dict_find(iterator, MESSAGE_KEY_SettingColorBG);
  Tuple *pollInterval_tuple = dict_find(iterator, MESSAGE_KEY_SettingPollIntervalMin);
  Tuple *nightRotMode_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightRotationMode);
  Tuple *nightRotStart_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightRotationStart);
  Tuple *nightRotEnd_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightRotationEnd);
  Tuple *nightSlowRot_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightSlowRotation);
  Tuple *nightColors_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightColors);
  Tuple *nightBgColor_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightBgColor);
  Tuple *nightFgColor_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightFgColor);
  Tuple *alarmBgColor_tuple = dict_find(iterator, MESSAGE_KEY_SettingAlarmBgColor);
  Tuple *alarmFgColor_tuple = dict_find(iterator, MESSAGE_KEY_SettingAlarmFgColor);
  Tuple *movingCentre_tuple = dict_find(iterator, MESSAGE_KEY_SettingMovingCentre);
  Tuple *minuteOffscreen_tuple = dict_find(iterator, MESSAGE_KEY_SettingMinuteOffscreen);
  Tuple *hourWidth_tuple = dict_find(iterator, MESSAGE_KEY_SettingHourWidthPct);
  Tuple *hourLength_tuple = dict_find(iterator, MESSAGE_KEY_SettingHourLengthPct);
  Tuple *minuteWidth_tuple = dict_find(iterator, MESSAGE_KEY_SettingMinuteWidthPct);
  Tuple *minuteLength_tuple = dict_find(iterator, MESSAGE_KEY_SettingMinuteLengthPct);
  Tuple *language_tuple = dict_find(iterator, MESSAGE_KEY_SettingLanguageID);
  Tuple *hourlyVibe_tuple = dict_find(iterator, MESSAGE_KEY_SettingHourlyVibe);




  Tuple *widgetList_tuple = dict_find(iterator, MESSAGE_KEY_SettingWidgetList);
  Tuple *rightWidgetList_tuple = dict_find(iterator, MESSAGE_KEY_SettingRightWidgetList);
  Tuple *centerWidgetList_tuple = dict_find(iterator, MESSAGE_KEY_SettingCenterWidgetList);

  Tuple *altclockName_tuple = dict_find(iterator, MESSAGE_KEY_SettingAltClockName);
  Tuple *altclockOffset_tuple = dict_find(iterator, MESSAGE_KEY_SettingAltClockOffset);

  Tuple *decimalSeparator_tuple = dict_find(iterator, MESSAGE_KEY_SettingDecimalSep);

  Tuple *alarms_tuple = dict_find(iterator, MESSAGE_KEY_WidgetAlarms);
  Tuple *headers_tuple = dict_find(iterator, MESSAGE_KEY_WidgetHeaders);
  Tuple *gfx_tuple = dict_find(iterator, MESSAGE_KEY_WidgetGfx);
  Tuple *reveal_tuple = dict_find(iterator, MESSAGE_KEY_WidgetReveal);
  Tuple *units_tuple = dict_find(iterator, MESSAGE_KEY_WidgetUnits);
  Tuple *revealOn_tuple = dict_find(iterator, MESSAGE_KEY_SettingRevealOnShake);
  Tuple *revealSec_tuple = dict_find(iterator, MESSAGE_KEY_SettingRevealSeconds);

  if(timeColor_tuple != NULL) {
    settings.timeColor = GColorFromHEX(timeColor_tuple->value->int32);
  }

  if(bgColor_tuple != NULL) {
    settings.timeBgColor = GColorFromHEX(bgColor_tuple->value->int32);
  }

  // The alarm colours (24-bit RGB like the others; not night-mapped).
  if(alarmBgColor_tuple != NULL) {
    settings.alarmBgColor = GColorFromHEX(alarmBgColor_tuple->value->int32);
  }
  if(alarmFgColor_tuple != NULL) {
    settings.alarmFgColor = GColorFromHEX(alarmFgColor_tuple->value->int32);
  }
  if(movingCentre_tuple != NULL) {
    settings.fixedCentre = movingCentre_tuple->value->int32 ? 0 : 1;
  }
  if(minuteOffscreen_tuple != NULL) {
    settings.minuteFinite = minuteOffscreen_tuple->value->int32 ? 0 : 1;
  }
  // Out-of-range sizes are ignored, like the warning thresholds above.
  if(hourWidth_tuple != NULL) {
    int v = hourWidth_tuple->value->int32;
    if (v >= CF_HAND_WIDTH_PCT_MIN && v <= CF_HAND_WIDTH_PCT_MAX) { settings.hourWidthPct = (uint8_t)v; }
  }
  if(hourLength_tuple != NULL) {
    int v = hourLength_tuple->value->int32;
    if (v >= CF_HAND_LENGTH_PCT_MIN && v <= CF_HAND_LENGTH_PCT_MAX) { settings.hourLengthPct = (uint8_t)v; }
  }
  if(minuteWidth_tuple != NULL) {
    int v = minuteWidth_tuple->value->int32;
    if (v >= CF_HAND_WIDTH_PCT_MIN && v <= CF_HAND_WIDTH_PCT_MAX) { settings.minuteWidthPct = (uint8_t)v; }
  }
  if(minuteLength_tuple != NULL) {
    int v = minuteLength_tuple->value->int32;
    if (v >= CF_HAND_LENGTH_PCT_MIN && v <= CF_HAND_LENGTH_PCT_MAX) { settings.minuteLengthPct = (uint8_t)v; }
  }








  if(pollInterval_tuple != NULL) {
    int v = pollInterval_tuple->value->int32;
    if (v >= 1 && v <= 240) { settings.pollIntervalMin = (uint8_t)v; }   // the phone derives it from the plugin widgets' refresh intervals
  }

  // Night window: apply only in-range values. An
  // out-of-range mode is dropped rather than defaulted, so a garbled dict cannot silently
  // freeze the sidebar.
  if(nightRotMode_tuple != NULL) {
    int v = nightRotMode_tuple->value->int32;
    if (v >= NIGHT_WINDOW_OFF && v <= NIGHT_WINDOW_CUSTOM) {
      settings.nightMode = (uint8_t)v;
    }
  }
  if(nightRotStart_tuple != NULL) {
    int v = nightRotStart_tuple->value->int32;
    if (v >= 0 && v <= 23) { settings.nightStartHour = (uint8_t)v; }
  }
  if(nightRotEnd_tuple != NULL) {
    int v = nightRotEnd_tuple->value->int32;
    if (v >= 0 && v <= 23) { settings.nightEndHour = (uint8_t)v; }
  }
  if(nightSlowRot_tuple != NULL) {
    settings.nightSlowRotation = nightSlowRot_tuple->value->int32 ? 1 : 0;
  }
  if(nightColors_tuple != NULL) {
    settings.nightColors = nightColors_tuple->value->int32 ? 1 : 0;
  }
  if(nightBgColor_tuple != NULL) {
    settings.nightBgColor = GColorFromHEX(nightBgColor_tuple->value->int32);
  }
  if(nightFgColor_tuple != NULL) {
    settings.nightFgColor = GColorFromHEX(nightFgColor_tuple->value->int32);
  }






  if(hourlyVibe_tuple != NULL && hourlyVibe_tuple->value->int8 >= NO_VIBE
     && hourlyVibe_tuple->value->int8 <= VIBE_EVERY_HALF_HOUR) {
    settings.hourlyVibe = hourlyVibe_tuple->value->int8;
  }

  if(language_tuple != NULL && language_tuple->value->int8 >= LANGUAGE_EN
     && language_tuple->value->int8 <= LANGUAGE_IW) {
    settings.languageId = language_tuple->value->int8;
  }

  // Apply widget IDs, but reject out-of-range values. Defends against a stale /
  // mismatched config dict (e.g. from an app-message key-id change) writing
  // garbage widget types into settings.







  // The three widget lists (payload v2, see widget_list.h). Each is clamped to its
  // position's byte budget and sanitized.
  apply_widget_list(widgetList_tuple, WIDGET_POS_LEFT);
  apply_widget_list(rightWidgetList_tuple, WIDGET_POS_RIGHT);
  apply_widget_list(centerWidgetList_tuple, WIDGET_POS_CENTER);

  // The alarm records (WidgetAlarms) go with the lists: a message that carries lists but no
  // WidgetAlarms means no alarms (the phone leaves the key out then). They are sanitized against
  // the lists at the next layout (WidgetLayer_reload).
  if (alarms_tuple != NULL && alarms_tuple->type == TUPLE_BYTE_ARRAY) {
    Alarms_set(alarms_tuple->value->data, alarms_tuple->length);
  } else if (widgetList_tuple || rightWidgetList_tuple || centerWidgetList_tuple) {
    Alarms_set(NULL, 0);
  }
  // The header records (WidgetHeaders) travel with the lists or in a message after them (the phone packs the tables so no
  // message can outgrow the inbox): lists WITHOUT the key keep the headers (no blank frame in between; they are
  // re-sanitized against the new lists by the redraw callback below), and the phone always follows with the key:
  // the records, or a payload shorter than one record (a single 0 byte) = no headers. A message with ONLY
  // WidgetHeaders (the live-instance-name update) replaces just the headers.
  if (headers_tuple != NULL && headers_tuple->type == TUPLE_BYTE_ARRAY) {
    if (headers_tuple->length >= 4) { Headers_set(headers_tuple->value->data, headers_tuple->length); }
    else { Headers_set(NULL, 0); }
  }
  // The graphics records (WidgetGfx, the bar / graph per row) travel the same way (the phone packs the tables into as few
  // messages as fit): lists without the key keep them, the phone always follows the lists with it (the records, or a payload
  // shorter than one record, a single 0 byte = none).
  if (gfx_tuple != NULL && gfx_tuple->type == TUPLE_BYTE_ARRAY) {
    if (gfx_tuple->length >= GFX_RECORD_BYTES) { Gfx_set(gfx_tuple->value->data, gfx_tuple->length); }
    else { Gfx_set(NULL, 0); }
  }

  // The reveal records (WidgetReveal, the "only on shake" units and headers per row) likewise: lists without the key keep
  // them, the phone follows the lists with it (the records, or a payload shorter than one record = none).
  if (reveal_tuple != NULL && reveal_tuple->type == TUPLE_BYTE_ARRAY) {
    if (reveal_tuple->length >= REVEAL_RECORD_BYTES) { Reveal_set(reveal_tuple->value->data, reveal_tuple->length); }
    else { Reveal_set(NULL, 0); }
  }
  // The custom unit texts (WidgetUnits) likewise: lists without the key keep them, the phone follows the lists with it (the
  // records, or a payload shorter than one record = none).
  if (units_tuple != NULL && units_tuple->type == TUPLE_BYTE_ARRAY) {
    if (units_tuple->length >= UNIT_HEAD_BYTES + 1) { Units_set(units_tuple->value->data, units_tuple->length); }
    else { Units_set(NULL, 0); }
  }
  if (revealOn_tuple != NULL) { settings.revealOnShake = revealOn_tuple->value->int32 ? 1 : 0; }
  if (revealSec_tuple != NULL) { settings.revealSeconds = (uint8_t)rv_clamp_seconds(revealSec_tuple->value->int32); }

  if(altclockName_tuple != NULL) {
    strncpy(settings.altclockName, altclockName_tuple->value->cstring, sizeof(settings.altclockName));
  }

  if(altclockOffset_tuple != NULL) {
    settings.altclockOffset = altclockOffset_tuple->value->int8;
  }

  if(decimalSeparator_tuple != NULL) {
    settings.decimalSeparator = (char)decimalSeparator_tuple->value->int8;
  }


  // Save the new settings to persistent storage -- but only if a Setting* key actually
  // changed the struct. Settings_saveToStorage() also re-derives dynamicSettings, which
  // is a pure function of `settings` (settings.c Settings_updateDynamicSettings reads
  // only settings.*, writes only dynamicSettings.*, and nothing outside settings.c ever
  // writes dynamicSettings) -- so skipping the whole call on an unchanged struct cannot
  // stale the tick mode or the icon colours.
  if (memcmp(&prevSettings, &settings, sizeof(Settings)) != 0) {
    Settings_saveToStorage();
  }

  // does this message contain TrackWorkTime status?
  message_processed_callback();
}

void inbox_dropped_callback(AppMessageResult reason, void *context) {
  // APP_LOG(APP_LOG_LEVEL_ERROR, "Message dropped!");
}

void outbox_failed_callback(DictionaryIterator *iterator, AppMessageResult reason, void *context) {
  // APP_LOG(APP_LOG_LEVEL_ERROR, "Outbox send failed! %d %d %d", reason, APP_MSG_SEND_TIMEOUT, APP_MSG_SEND_REJECTED);

}

void outbox_sent_callback(DictionaryIterator *iterator, void *context) {
  // APP_LOG(APP_LOG_LEVEL_INFO, "Outbox send success!");
}
