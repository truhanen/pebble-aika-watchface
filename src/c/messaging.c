#include <pebble.h>
#include <string.h>
#include "settings.h"
#include "messaging.h"
#include "plugin.h"
#include "languages.h"
#include "night_window_calc.h"
#include "widget_list.h"
#include "test_hooks.h"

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
    Plugin_parse(plugin_tuple->value->cstring);
  }
  // One plugin icon bitmap (its own message): slot, size, 3-byte palette, 4bpp pixels.
  Tuple *icon_slot_tuple = dict_find(iterator, MESSAGE_KEY_PluginIconSlot);
  Tuple *icon_w_tuple = dict_find(iterator, MESSAGE_KEY_PluginIconWidth);
  Tuple *icon_h_tuple = dict_find(iterator, MESSAGE_KEY_PluginIconHeight);
  Tuple *icon_pal_tuple = dict_find(iterator, MESSAGE_KEY_PluginIconPalette);
  Tuple *icon_pix_tuple = dict_find(iterator, MESSAGE_KEY_PluginIconPixels);
  if (icon_slot_tuple && icon_w_tuple && icon_h_tuple && icon_pal_tuple && icon_pix_tuple) {
    Plugin_setIcon((uint8_t)icon_slot_tuple->value->int32, (uint8_t)icon_w_tuple->value->int32,
                   (uint8_t)icon_h_tuple->value->int32, icon_pal_tuple->value->data, icon_pal_tuple->length,
                   icon_pix_tuple->value->data, icon_pix_tuple->length);
  }

  // does this message contain new config information?
  Tuple *timeColor_tuple = dict_find(iterator, MESSAGE_KEY_SettingColorTime);
  Tuple *bgColor_tuple = dict_find(iterator, MESSAGE_KEY_SettingColorBG);
  Tuple *btVibe_tuple = dict_find(iterator, MESSAGE_KEY_SettingBluetoothVibe);
  Tuple *pollInterval_tuple = dict_find(iterator, MESSAGE_KEY_SettingPollIntervalMin);
  Tuple *nightRotMode_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightRotationMode);
  Tuple *nightRotStart_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightRotationStart);
  Tuple *nightRotEnd_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightRotationEnd);
  Tuple *nightSlowRot_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightSlowRotation);
  Tuple *nightColors_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightColors);
  Tuple *nightBgColor_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightBgColor);
  Tuple *nightFgColor_tuple = dict_find(iterator, MESSAGE_KEY_SettingNightFgColor);
  Tuple *batWarnPct_tuple = dict_find(iterator, MESSAGE_KEY_SettingBatteryWarnPct);
  Tuple *batWarnDays_tuple = dict_find(iterator, MESSAGE_KEY_SettingBatteryWarnDays);
  Tuple *batWarnColor_tuple = dict_find(iterator, MESSAGE_KEY_SettingBatteryWarnColor);
  Tuple *btWarnBorder_tuple = dict_find(iterator, MESSAGE_KEY_SettingBtWarnBorder);
  Tuple *movingCentre_tuple = dict_find(iterator, MESSAGE_KEY_SettingMovingCentre);
  Tuple *minuteOffscreen_tuple = dict_find(iterator, MESSAGE_KEY_SettingMinuteOffscreen);
  Tuple *btWarnColor_tuple = dict_find(iterator, MESSAGE_KEY_SettingBtWarnColor);
  Tuple *language_tuple = dict_find(iterator, MESSAGE_KEY_SettingLanguageID);
  Tuple *leadingZero_tuple = dict_find(iterator, MESSAGE_KEY_SettingShowLeadingZero);
  Tuple *hourlyVibe_tuple = dict_find(iterator, MESSAGE_KEY_SettingHourlyVibe);




  Tuple *widgetList_tuple = dict_find(iterator, MESSAGE_KEY_SettingWidgetList);
  Tuple *rightWidgetList_tuple = dict_find(iterator, MESSAGE_KEY_SettingRightWidgetList);
  Tuple *centerWidgetList_tuple = dict_find(iterator, MESSAGE_KEY_SettingCenterWidgetList);

  Tuple *altclockName_tuple = dict_find(iterator, MESSAGE_KEY_SettingAltClockName);
  Tuple *altclockOffset_tuple = dict_find(iterator, MESSAGE_KEY_SettingAltClockOffset);

  Tuple *decimalSeparator_tuple = dict_find(iterator, MESSAGE_KEY_SettingDecimalSep);

  Tuple *autobattery_tuple = dict_find(iterator, MESSAGE_KEY_SettingDisableAutobattery);

  Tuple *activateDisconnectIcon_tuple = dict_find(iterator, MESSAGE_KEY_SettingDisconnectIcon);

  Tuple *autoBatteryThreshold_tuple = dict_find(iterator, MESSAGE_KEY_SettingAutoBatteryThreshold);
  Tuple *fallbackColumn_tuple = dict_find(iterator, MESSAGE_KEY_SettingFallbackColumn);
  Tuple *fallbackPosition_tuple = dict_find(iterator, MESSAGE_KEY_SettingFallbackPosition);

  if(timeColor_tuple != NULL) {
    settings.timeColor = GColorFromHEX(timeColor_tuple->value->int32);
  }

  if(bgColor_tuple != NULL) {
    settings.timeBgColor = GColorFromHEX(bgColor_tuple->value->int32);
  }

  // Warning frame. Out-of-range values are ignored rather than clamped, matching the
  // night-window apply above: a garbled message must not rewrite a good setting.
  if(batWarnPct_tuple != NULL) {
    int v = batWarnPct_tuple->value->int32;
    if (v >= 0 && v <= 100) { settings.batteryWarnPct = (uint8_t)v; }
  }
  if(batWarnDays_tuple != NULL) {
    int v = batWarnDays_tuple->value->int32;
    if (v >= 0 && v <= 100) { settings.batteryWarnDaysTenths = (uint8_t)v; }
  }
  if(batWarnColor_tuple != NULL) {
    settings.batteryWarnColor = GColorFromHEX(batWarnColor_tuple->value->int32);
  }
  if(btWarnBorder_tuple != NULL) {
    settings.btWarnBorder = btWarnBorder_tuple->value->int32 ? 1 : 0;
  }
  if(movingCentre_tuple != NULL) {
    settings.fixedCentre = movingCentre_tuple->value->int32 ? 0 : 1;
  }
  if(minuteOffscreen_tuple != NULL) {
    settings.minuteFinite = minuteOffscreen_tuple->value->int32 ? 0 : 1;
  }
  if(btWarnColor_tuple != NULL) {
    settings.btWarnColor = GColorFromHEX(btWarnColor_tuple->value->int32);
  }


  if(btVibe_tuple != NULL) {
    settings.btVibe = (bool)btVibe_tuple->value->int8;
  }








  if(pollInterval_tuple != NULL) {
    int v = pollInterval_tuple->value->int32;
    if (v >= 5 && v <= 240) { settings.pollIntervalMin = (uint8_t)v; }
  }

  // Night window: apply only in-range values, like the electricity quiet hours. An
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


  if(leadingZero_tuple != NULL) {
    settings.showLeadingZero = (bool)leadingZero_tuple->value->int8;
  }

  if(autobattery_tuple != NULL) {
    settings.disableAutobattery = (bool)autobattery_tuple->value->int8;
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

  if(altclockName_tuple != NULL) {
    strncpy(settings.altclockName, altclockName_tuple->value->cstring, sizeof(settings.altclockName));
  }

  if(altclockOffset_tuple != NULL) {
    settings.altclockOffset = altclockOffset_tuple->value->int8;
  }

  if(decimalSeparator_tuple != NULL) {
    settings.decimalSeparator = (char)decimalSeparator_tuple->value->int8;
  }


  if(activateDisconnectIcon_tuple != NULL) {
    settings.activateDisconnectIcon = (bool)activateDisconnectIcon_tuple->value->int8;
  }

  if(autoBatteryThreshold_tuple != NULL) {
    int v = autoBatteryThreshold_tuple->value->int32;
    if (v >= 1 && v <= 100) { settings.autoBatteryThreshold = (uint8_t)v; }
  }
  if(fallbackColumn_tuple != NULL) {
    int v = fallbackColumn_tuple->value->int32;
    if (v >= 0 && v <= 2) { settings.fallbackColumn = (uint8_t)v; }
  }
  if(fallbackPosition_tuple != NULL) {
    int v = fallbackPosition_tuple->value->int32;
    if (v >= 1 && v <= MAX_WIDGET_SLOTS + 1) { settings.fallbackPosition = (uint8_t)v; }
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
