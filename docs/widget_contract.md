# Widget contract (Phase 4 / 5)

This is shared by the watch (C, `src/c`) and the phone and config page (TypeScript, `src/ts`). Both sides must change together.

## Message keys

The three widget lists, all byte arrays, all with the same caps (64 bytes, at most 16 slots):

| Key | Position | Max bytes |
|---|---|---|
| `SettingCenterWidgetList` | centre column | 64 |
| `SettingWidgetList` | left edge | 64 |
| `SettingRightWidgetList` | right edge | 64 |

The phone-only Clay keys are `WidgetListCenter`, `WidgetList` and `WidgetListRight` (the config page lists them in that order, the centre column first). The separate top and bottom centre lists no longer exist.

Default centre column: `[date "Wkday dd" (30), Empty (0)]`, so the date sits at the top and the Empty slot below keeps the space.

Default left edge: `[plugin 144 icon only, plugin 145 value only, 5 x Empty, steps (10)]`: plugin slot 0 is the Weather plugin's condition icon and slot 1 its temperature. Three places must agree and are checked by `tests/weather_migration.test.js`: the Clay default list (`config_clay.ts`, `weatherRow` in `plugin_defaults.ts`), the phone's default `plugin_selections` (seeded at the first `ready` when none are stored: `defaultPluginSelections()`, slot 0 = `weather/location/condition` icon, slot 1 = `weather/location/temperature`, plugin uuid `00000000-0000-0000-0001-000000000002`) and the watch default in `src/c/settings.c` (ids 144 / 145). The slots show `--` / stay blank until the phone's Weather plugin has answered. The right edge is unchanged.

`SettingShowBatteryPct` is removed. Use the battery widget (2) in unit mode (`63 %`) icon mode or icon-only mode (`I`, the old widget 36).

## Payload format (v2)

A list is a sequence of slots. Each slot is either:

- a **plain widget**: `id, flags` (2 bytes), or
- a **rotating group**: `0xFF, count (2..6), interval_code (0..5), (id, flags) × count`.

`flags` is laid out as follows:

| Bits | Meaning |
|---|---|
| 0–4 | Font index 0..16, see the table below. 31 means "position default": 5 for the edges, 7 (Bitham large) for the centre column. |
| 5 | Identifier NONE (hidden). |
| 6 | Identifier UNIT (the widget's unit label instead of its icon). |
| 7 | Identifier ICONONLY: draw only the widget's icon, in the standard icon box (for id 2 this is the old widget 36). Valid on the widgets that have an icon beside a value: ids 2, 9, 10, 12, 20, 21, 22, 24, 25 and every plugin slot 144..175 (`WidgetList_iconOnlyId`, `ICONLY_IDS`, `isPluginId`: a plugin value with an `iconProperty` shows value + icon, and `I` the icon alone; the watch decides by the bitmap's presence at draw time, so on a slot without a bitmap the bit has no effect). It dominates bits 5/6. Cleared by the sanitizers (watch and phone) on every other id. |

Identifier mode = bits 5/6: neither = ICON, bit 6 = UNIT, bit 5 = NONE. Both bits set is invalid and is read as NONE (the sanitizer rewrites it to NONE). Bit 7 on an id that supports it selects ICONONLY and overrides bits 5/6 (the sanitizer clears them).

Each widget declares which identifiers it has (an icon, a unit, or both). When the requested mode is unavailable the watch falls back: UNIT -> ICON -> NONE, or ICON -> UNIT -> NONE. The config page offers only the available modes, in the order ICON, UNIT, NONE, ICONONLY, labelled by what is shown (`V` = the value, `I` = the icon, `U` = the unit): `VI` (value + icon), `VU` (value + unit), `V` (value only), `I` (icon only). A plugin widget whose property is an icon shows an inactive `I` (nothing to switch); a widget with no identifier at all has an empty placeholder instead of a button. Older stored config entries `{id, hide, font}` load as hide -> `none`, else `icon`; the stored field is now `ident: 'icon'|'unit'|'none'|'iconly'`.

**ICONONLY.** Offered for every widget with an icon beside a value, derived from the icon kind of the WidgetDesc table in `src/c/widgets.c`: battery 2, sleep 9, steps 10, heart rate 12, deep sleep 20, distance 21, battery days 22, sleep + deep 24, sleep + deep bar 25 and Bluetooth 38. Excluded: the widget 1 and plugin icon properties (already icon-only: no value to drop), and every widget without an icon (unit-only or text widgets). The cycle is ICON, UNIT, NONE, ICONONLY, skipping the modes a widget does not have (e.g. `VI`, `VU`, `V`, `I` for steps). In this mode the watch neither measures nor draws the value: the icon is drawn alone in the standard icon box, above the hands with the background shadow, exactly as the icon-only widgets (38 before it became a boolean, and the retired 36) were, and the slot is as high as the icon. The icon is the live one (battery level / charging, sleep bar share), so it still updates, and widget 2 in this mode draws exactly what the old widget 36 drew (the legacy id 36 is migrated, see below). (The weather rows are plugin rows now: a temperature with the condition as its `iconProperty` offers the same four modes `VI`, `VU`, `V`, `I`.)

| Widget | Icon mode | Unit mode |
|---|---|---|
| 2 battery | battery icon, value `63` | `63` + `%` |
| 22 battery days | battery icon | `d` (none while charging) |
| 9, 20, 24, 25 sleep | sleep icon / deep icon / bar | `h` |
| 10 steps | steps icon | `steps` |
| 21 distance | steps icon | `km` / `mi` |
| 12 heart rate | heart icon | `bpm` |
| 6 week | (no icon; shows the unit) | week word (`Wk`, localised) |
| 3 alt time | (no icon; shows the unit) | the alt-zone name |
| 35 digital time | (no icon; shows the unit) | AM / PM (12 h only) |
| 144..175 plugin, numeric property | (no icon; shows the unit) | the plugin value's unit (`°C`); none = no identifier |
| 144..175 plugin, numeric property + `iconProperty` | the bitmap + value (VI); `I` = bitmap alone | the unit (VU) / none (V) |
| 144..175 plugin, timestamp property | (no icon; shows the unit) | (value `H:MM` formatted by the watch, no unit) |
| Aika plugin electricity / crypto / currency rows | numeric plugin rows: the unit is the plugin's (`c/kWh`; crypto `BTC/USD`, currency `EUR/USD`, drawn as a fraction) | |
| 144..175 plugin, icon property | the plugin's bitmap alone (always shown; no identifier switch) | (same) |
| 38 Bluetooth (boolean) | the rune (crossed out when disconnected) + `On` / `Off` (VI); `V` = `On` / `Off`; `I` = the rune alone | (no unit) |
| 26..34 and 45 dates, 5 seconds, 11 beats, 37 (legacy) | no identifier switch | |

- `id` uses the whole byte. The old 0x20 hide-flag-in-id encoding is gone.
- `id` 0 (Empty) is a valid slot.
- A rotating group counts as one slot (all three lists).
- Groups are packed whole or not at all. A group with one member degrades to a plain slot, and a group with no members is dropped.
- Interval codes 0..5 mean 5 s, 10 s, 30 s, 1 min, 2 min and 5 min.

## Layout (watch)

- Every list is a column laid out top to bottom, "space-between": the first slot at the column top, the last ending at the column bottom, a single slot centred, the slack spread evenly (gaps differ by at most 1 px). When the slots are taller than the column the slack is negative: the same spreading applies, the first slot still at the top and the last still ending at the bottom, and the slots overlap (no slot is ever dropped; overlapping glyphs are the user's choice of too many or too big widgets). A single slot stays centred even when it is taller than the column.
- Left edge: value at the left edge, icon / unit to its right. Right edge: mirrored. Centre column: value and icon / unit are centred horizontally as one group, the icon / unit to the RIGHT of the value. A rotating group works in any column.
- A slot's height is the extent of everything the widget draws: value glyphs (descenders included when the text has any of `g j p q y , ; ( )`), an inline unit with its descender (Gothic 14 metrics, `desc_bottom`), a fraction unit (its top follows the numerator: a numerator with only x-height glyphs such as `c` is 2 px shorter), an icon. Nothing is drawn outside the column bounds.
- The column bounds keep at least 7 px (the 5 px 5-minute tick plus its 2 px shadow) from the top and bottom of the screen, so ink never enters the tick strip.
- An inline unit shares the value's baseline, an icon is centred on the value's ink.
- The default font of the centre column is 7 (Bitham large).
- The automatic battery / Bluetooth-disconnect substitution only works on the edge columns.

## Font indices

The label is shown on the config page. Size details are noted with the Pebble font key.

| # | Label | Pebble font |
|---|---|---|
| 0 | 3XS Gothic | GOTHIC_14 |
| 1 | 2XS Gothic | GOTHIC_14_BOLD |
| 2 | XS Gothic | GOTHIC_18_BOLD |
| 3 | S Gothic | GOTHIC_24_BOLD |
| 4 | S Roboto | ROBOTO_CONDENSED_21 |
| 5 | M Gothic | GOTHIC_28_BOLD |
| 6 | M Leco | LECO_20_BOLD_NUMBERS |
| 7 | XL Bitham | BITHAM_30_BLACK |
| 8 | L Droid serif | DROID_SERIF_28_BOLD |
| 9 | L Leco | LECO_26_BOLD_NUMBERS_AM_PM |
| 10 | XL Leco | LECO_32_BOLD_NUMBERS |
| 11 | 2XL Bitham | BITHAM_42_BOLD |
| 12 | 2XL Leco 36 | LECO_36_BOLD_NUMBERS |
| 13 | 2XL Leco 38 | LECO_38_BOLD_NUMBERS |
| 14 | 3XL Leco | LECO_42_NUMBERS |
| 15 | 5XL Leco | LECO_60_NUMBERS_AM_PM |
| 16 | 5XL Leco bold | LECO_60_BOLD_NUMBERS_AM_PM |

## Widget ids

### Existing ids

These ids are kept, ported to the new API, and listed on the config page:

| Id | Widget | Config label |
|---|---|---|
| 0 | Empty | EMPTY |
| 2 | Battery | BATTERY percentage |
| 3 | Alternate time zone | TIME alt time zone |
| 5 | Seconds | TIME seconds |
| 6 | Week number | DATE week number |
| 9 | Sleep | SLEEP hours |
| 10 | Steps | HEALTH steps |
| 11 | Swatch beats | TIME swatch beats |
| 12 | Heart rate | HEALTH heart rate |
| 20 | Deep sleep | SLEEP deep hours |
| 21 | Distance | HEALTH distance |
| 22 | Battery days left | BATTERY days left |
| 24 | Sleep + deep sleep | SLEEP + deep hours |
| 25 | Sleep + deep bar | SLEEP hours + deep bar |

These are dynamic ranges, unchanged:

| Ids | Source |
|---|---|
| 128..143 | Retired (Tuya sensors, support removed): not accepted by the phone, dropped by the watch |
| 144..175 | Plugin properties (32 slots; 176..199 are invalid): selection `n` (localStorage `plugin_selections`, index `n`) is id 144+n. The phone sends `PluginData`, a string of `slot<US>value<US>unit<US>icon<US>raw` records (US = 0x1f, five fields), `slot` = `id - 144`, `icon` = `1` when a bitmap accompanies the slot, else `0`, `raw` = the reading's raw number as a plain decimal (see **Raw field** below; empty = none). The watch shows `--` until a slot has arrived. A **timestamp** reading (the plugin `timestamp` shape, `selection.shape = 't'`) is sent as the value `T<epoch seconds>` (e.g. `T1781787680`, at most 11 bytes) and the watch formats it at draw time: local time (`localtime`), `H:MM`, 24 h or 12 h without a suffix by `clock_is_24h_style()`, with a `+` appended when the time is on a later local day than today (`PluginTime_parse` / `PluginTime_format` in `src/c/plugin_slots.c`, `widgets.c`; the slot kind is `PLUGIN_KIND_TIME`). The phone therefore needs no clock-style guess and the text stays correct as time passes. A timestamp with an `iconProperty` carries the icon flag like any value slot. The slots (value + unit + raw) are persisted (keys 320..323, 8 slots each; `PluginSlot` is 32 bytes without padding, so a blob is exactly 256 bytes; a blob of another size, e.g. the 216-byte blobs of the build before the raw field, is dropped and the values refill at the next poll), so they show at once after a restart. Layout note: a plugin widget in the top slot of the left edge sits beside the date, so its unit (and a long value) can be squeezed out -- the same rule as for every other widget there (e.g. the `37/43` forecast), not a plugin-specific bug. Icon properties (the plugin `icon` shape, `selection.shape = 'icon'`): the `PluginData` value of such a slot is the marker `@` (and `icon` is `1`) and the bitmap follows in its own AppMessage per slot, so it never competes with `PluginData`: `PluginIconSlot` (int 0..31), `PluginIconWidth`, `PluginIconHeight` (int, <= 46), `PluginIconPalette` (bytes, exactly 3: GColor8 black `c0`, white `ff`, clear `00`; the phone remaps a plugin's own 1..16-entry palette into this one: transparent entry or index past the palette -> clear, dark opaque -> black, light opaque -> white, and a glyph with only one opaque class is all black so it takes the theme stroke colour), `PluginIconPixels` (bytes: 4bpp palette indices, high nibble first, rows of `ceil(w/2)` bytes, `h` rows; 276 bytes at 23 x 23, 1058 bytes at 46 x 46; the inbox is 1400 bytes). **Size follows the widget's font**: a plugin icon (an icon reading, or the `iconProperty` of a value slot) is 23 px (= the icon box, `WL_ICON_H`) for small and medium fonts and 46 px for XL and bigger fonts (font indices 7, 10, 11..16: the fonts whose digit ink is at least 21 px high; font 31 resolves to the list's default font: XL Bitham in the centre column = large, M Gothic on the edges = small). The size is decided on the phone at save: the stored selection carries `px: 46` (absent = 23, so older saved selections need no migration) as part of its slot identity, so the same reading shown at both sizes takes two slots, while a value-only slot ignores the size. The phone then crops the bitmap to its drawn pixels (plugin glyphs carry transparent margins, e.g. a cloud in the middle half of its box), so the sent width/height can be smaller than requested and the watch lays out and spaces the icon by the ink alone, horizontally and vertically. The watch draws the bitmap at its own size. The phone requests `iconPixelSize` (23 x 23 or 46 x 46, per group of (plugin, category, item, size)) only for groups with an icon selection or a selection with `iconProperty`, and resends a bitmap only when it changed (or on a cold request). The watch draws it in the icon box with black -> the theme's icon stroke colour, white -> the icon fill colour, clear transparent. **Icon persistence.** Icons are persisted RLE-coded, one persist value per slot at key `330 + slot` (330..361; free of 100, 4, 314/315, 319, 320..323): `[w][h][RLE bytes]`. RLE (`PluginIcon_rleEncode` / `_rleDecode`, `src/c/plugin_slots.c`) runs over the row-by-row stream of 2-bit class values (0 black, 1 white, 2 clear; the pad nibble of an odd width is not part of it, runs cross rows): one byte = `(index << 6) | (run - 1)`, run 1..64, a longer run continues in the next byte; a stream that does not decode to exactly w x h valid pixels is rejected. A cropped mono glyph is 17..115 bytes at 23/46 px (a cloud 17 / 44 bytes), a full-box coloured disc glyph 53..91 / 111..169 bytes; a value must fit 256 bytes (2 + at most 254 RLE bytes). The sum over all slots is capped at 1800 bytes (`PLUGIN_ICON_PERSIST_BUDGET`; the 4 KB store holds at most ~1.3 KB of settings, poll state, battery days and the 1024-byte slot blobs, so ~0.9 KB stays spare). Policy: a received icon is persisted only when its record differs from the stored one (no flash write for an unchanged resend); an icon that does not fit one value or the remaining budget is displayed but not persisted (its old record is deleted; the phone's cold refresh brings it back after a restart); the record is deleted when the slot loses its icon. At start-up `Plugin_init` rebuilds the bitmaps of the slots with `icon` set from their records (a corrupt, mismatched or orphaned record is ignored and deleted), so the icon shows at once and counts as present (no cold refresh); the phone may still resend it, which replaces it. **Value + icon slots**: a numeric selection may carry `iconProperty` (an icon-shaped property of the same item and instance). The slot then has its normal value/unit in `PluginData` with `icon` = `1`, and the icon of `iconProperty` arrives in the `PluginIcon*` messages for that slot. The watch decides icon-capability from the bitmap's presence at draw time; without a bitmap yet the slot draws as a plain value slot (unit / none). A slot flagged `icon` but without a bitmap counts as missing data (cold refresh). **Raw field.** The phone formats values as text, so for the alarms (below) each record carries the unformatted reading as the 5th field: a plain decimal (`rawText` in `src/ts/plugins_parse.ts`: rounded to milli-units, clamped to +-2147483.647, no exponent, no trailing zeros: `18.3`, `-4`, `0`). Numeric reading: its value; statistic (`s`): the statistic's number (before the number format rounds it); boolean: `1` / `0`; a two-reading slot (`property2`): the FIRST reading's; icon, timestamp, `--` / no data: empty. The watch (`PluginRaw_parse` in `src/c/plugin_slots.c`) turns it into `int32 raw_milli` + `has_raw`: rounded half away from zero to milli-units, clamped to int32; anything that is not a plain decimal (exponent, text, more than 20 characters) and an empty field mean no raw. A record that ends after its 4th field (no 5th delimiter) is read as having no raw. **Boolean reading** (the plugin `boolean` shape = `BooleanShape { value }`; catalogue letter `b`, selection `shape = 'b'`, in the widget dialog `Reading` chip like the others): the value is `On` / `Off` (no unit, so no `VU` mode: `V`, with an `iconProperty` also `VI` and `I`), raw `1` / `0`; a missing or non-boolean property is `--`. The dialog offers no Decimals / Drop digits / Second for it. |

Other existing ids:

- **1** (BT disconnect rune): internal only, never placed (the auto-battery / Bluetooth fallback is gone, replaced by the alarms' Show-on-alarm signal); its drawing, the Bluetooth rune crossed out, is the disconnected look of widget 38's icon.
- **23** (Tuya LEDs) and **128..143** (Tuya sensors): **retired** with Tuya support. The phone no longer accepts them and the watch drops them on sanitize (`WidgetList_isDrawableId`); the id numbers are not reused.
- **7, 8, 13, 37, 40..44** (the built-in weather: current weather, forecast low/high, UV index, the old weather icon, max rain 1..12 h): **retired** with the built-in weather (2.0). Weather is read from the phone's Weather plugin through plugin rows (uuid `00000000-0000-0000-0001-000000000002`, `weather/location`); Aika no longer fetches any weather and needs no weather domain. The phone no longer accepts these ids (`widgetListToPayload`), the watch drops them on sanitize (`WidgetList_isDrawableId`), the numbers are not reused, and `WL_MAX_WIDGET_TYPE` / `MAX_WIDGET_TYPE` is 45 (the retired 39..44 inside the range are dropped explicitly). Saved lists migrate on the phone (see "Migration of the 1.x weather widgets"). The persisted weather blob (key 223) is deleted at start-up; the `useMetric` / `precipUnit` fields of the settings blob stay as reserved bytes (`reserved_useMetric`, `reserved_precipUnit`) so the persisted layout is unchanged (no `CURRENT_SETTINGS_VERSION` bump).
- **4** (old date): **retired**. Drop it from the config page; it is replaced by 26..34.
- **14, 18, 19** (electricity price, next cheap, cheapest hour), **15, 16, 17** (legacy crypto), **200..215** (crypto) and **216..222** (currency): **retired** with the move of those sources into Aika's own phone plugin (2.0). The phone no longer accepts them (`widgetListToPayload`), the watch drops them on sanitize (`WidgetList_isDrawableId`), the numbers are not reused. Saved lists migrate on the phone (see "Migration of the 1.x electricity, crypto and currency widgets"). The persisted blobs (keys 310..312 the price table, 313 crypto, 316 currency) are deleted at start-up (`persist_delete`, a no-op when absent); the `elec*` fields of the settings blob stay as reserved bytes (`reserved_elec*`) so the layout is unchanged. The `ElecStartEpoch`, `ElecPrices`, `CryptoData`, `CurrencyData` and `SettingElec*` AppMessage keys are removed.

### New ids

| Id | Widget | Config label | Example / notes |
|---|---|---|---|
| 26 | Date `d.m.` | DATE d.m. | 4.7. |
| 27 | Date `dd.mm.` | DATE dd.mm. | 04.07. |
| 28 | Date `dd.mm` | DATE dd.mm | 04.07 |
| 29 | Date `d.m.yyyy` | DATE d.m.yyyy | 4.7.2026 |
| 30 | Date `Wkday dd` | DATE wkday dd | Fr 04 |
| 31 | Date `Wkday d.m.` | DATE wkday d.m. | Fr 4.7. |
| 32 | Date `Wkday` | DATE wkday | Fr |
| 33 | Date `dd Mon` | DATE dd mon | 04 Jul |
| 34 | Date `yyyy-mm-dd` | DATE yyyy-mm-dd | 2026-07-04 |
| 35 | Digital time | TIME digital | Follows `clock_is_24h_style()`. In 12 h mode AM/PM is drawn as a unit. The leading zero follows `SettingShowLeadingZero`. |
| 36 | **Retired**: battery icon only | (not offered) | Merged into id 2 (BATTERY percentage) as its ICONONLY mode (flags bit 7); see "Migration" below. |
| 37 | **Retired**: weather icon only | (not offered) | Was merged into id 7 (see 7 above); now migrated to the Weather plugin's condition icon. |
| 38 | Bluetooth (boolean) | MISC bluetooth | A boolean reading of the connection: `V` = `On` / `Off`, `I` = the Bluetooth rune, crossed out when disconnected (the drawing the retired internal id 1 has), `VI` = both. Offers `VI` (the default of a new row), `V`, `I` and a font. It was icon-only before (saved rows store the identifier `icon` and no font choice): the phone converts those rows once to `I` (`migrateBluetoothRune`, flag `bt_rune_migrated` in localStorage, run at `ready` with the automatic push) so they keep their look. |
| 45 | Date `Wkday d` | DATE wkday d | Mo 3 (day without a leading zero; first free id after 38, 39..44 stay retired) |

- Weekday and month names are localised (`languages.c`).

**Migration of the 1.x weather widgets (phone).** Done on the phone only, in the same pass as the 1.x plugin rows (`migrateLegacyEntry` in `config_widget_dialog.ts`: at `ready` / `showConfiguration` on the lists saved in `clay-settings` via `migrateClaySettings`, and when the config page loads the lists in `normEntry`; idempotent). Rows become plugin rows bound to the built-in Weather plugin (uuid `00000000-0000-0000-0001-000000000002`, category `weather`, item `location`, no `instanceId` = the first location); font is kept, the identifier where it has a meaning, and `sel.label` is set to a snapshot such as `WEATHER Temperature`:

| 1.x widget | New row |
|---|---|
| 7 (icon / unit / none) | `temperature` (shape `n`) with `iconProperty: 'condition'`, identifier kept |
| 7 icon only, and 37 | `condition` (shape `i`, the icon), identifier icon only |
| 8 | `low` with `property2: 'high'` (shape `n`, shown `low/high`); an icon / icon-only identifier becomes unit. (Rows saved earlier as plain `high` stay as they are.) |
| 13 | `uv_index` (shape `n`) |
| 44 | the statistic preset `{category:'weather', item:'location', property:'hourly_precipitation_amount', shape:'s', stat:{fn:'hi', hours:12}}` with no `plugin` (any plugin serving it), label `STAT hi rain 12 h`. It reads the series of `hourly_precipitation_amount` (mm); `hourly_precipitation` is the probability (%) in third-party weather plugins. Rows saved by the first betas with the old property are migrated on load / apply. It gets a slot like any selection and computes a real value from the series (see "Series statistics") |
| 40..43 | Empty (font kept) |

The flat int encoding of very old lists is migrated the same way (a hidden 7 is the temperature, value only). A watch that still holds a 1.x list of retired ids simply drops them until the next config save.

**Migration of the 1.x electricity, crypto and currency widgets (phone).** Same pass and same rules as the weather migration (`migrateAikaEntry` in `config_widget_dialog.ts`); the rows are bound to Aika's own plugin (uuid = the app uuid `55a7038e-c87b-432a-8816-50108f72670c`, `AIKA_PLUGIN`); font and identifier are kept, `sel.label` is a snapshot such as `ELECTR Price` or `FINANCE Price · BTC/USD`:

| 1.x widget | New row |
|---|---|
| 14 | `electricity` / `spot_price`, `price` (shape `n`) |
| 18 | `next_cheap` (shape `t`, a timestamp: its old unit, the window's average price, is the separate reading `next_cheap_price`) |
| 19 | `cheapest_hour` (shape `t`; `cheapest_hour_price` likewise) |
| 15, 16, 17, 200..215 | `finance` / `crypto`, `instanceId` = `String(id)`, `price` |
| 216..222 | `finance` / `currency`, `instanceId` = `String(id)`, `rate` |

The instance ids are the stable row ids of the crypto / currency lists, so no further mapping is needed. The rows' 1.x precision `p` and digit trim `t` become the widget's number format `sel.fmt` (see "Number format"): `p >= 0` -> `dp = min(p, 4)`, `p < 0` stays auto, `t > 0` -> `trim = min(t, 3)`. This runs for the 1.x ids and for already saved plugin rows of an Aika crypto / currency instance (`migrateClaySettings` with `legacyNames` in `plugin_slots_alloc.ts`), reads the fields from the saved `CryptoList` / `CurrencyList` and then drops `p` and `t` from those rows, so it is idempotent and a format cleared later is not resurrected. After the migration at `ready` the phone sends the migrated lists to the watch at once (`pushWidgetLists` in `index.ts`, the same path as a config save).

**Series statistics (phone).** A plugin selection of shape `s` (`sel.shape: 's'`, stored phone-side as `shape: 's'`) is `sel.stat = {fn: 'hi'|'lo'|'avg'|'sum', hours: 1..48}` over a series property (`series.numericValue`, catalogue flag `s`, labelled "series" in the picker; the dialog offers hours 1, 3, 6, 12, 24, 48, default `hi` / 12 h). It shares the group subscription of its (plugin, category, item) like any reading (no `plugin` uuid = the preferred source answers; first instance unless `instanceId`) and may carry an `iconProperty`. On every plugin poll `seriesStat` (`plugins_parse.ts`) reads the property `{series: {start, stepSec, numericValue: {values, unit}}}` and takes point `i` (covering `[start + i*stepSec, start + (i+1)*stepSec)`) when it overlaps `[now, now + hours*3600)`: the step containing `now` counts whole, a step starting exactly at the window end does not; `null` / non-finite points are skipped; no point (or no series, no `start` / `stepSec`, no plugin) gives `--`. `hi` = max, `lo` = min, `avg` = mean, `sum` = sum. The unit is the function, the series unit, `/`, the hours and ` h` (`hi mm/12 h`, as the 1.x rain widget; within 11 bytes, dropping the space before `h` first and then shortening the series unit; a unit that already contains `/`, like `c/kWh`, is kept as is), so the watch's fraction-unit drawing shows `hi mm` over `12 h`. The value goes through the number format below. The fixed preset entry `STAT hi rain 12 h` is always the last entry of the picker, needs no plugin and shows only Decimals / Drop digits, Shown as and Font.

**Second reading (phone).** A numeric selection (shape `n`, not an icon, timestamp or series) may carry `sel.property2`: a second numeric property of the same item and instance, shown as `first/second` in the one value (like the old 1.x forecast widget, `low/high`). It is part of the selection identity, is subscribed in the same group as `property`, and both readings are formatted with the same `sel.fmt` and joined with `/`; the unit is the first reading's. A missing part reads `--` (`--/8`), both missing gives `--`, and a joined value over 11 bytes gives `--`. The watch needs nothing new: the value is drawn as plain text (only a *unit* containing `/` is stacked as a fraction, `WidgetUnit_*`; the value fonts cover or fall back for `/`, tests/test_widget_layout_calc.c). Picker: a *Second* chip row (none + the item's other numeric readings), only while the Reading is numeric; the row summary reads e.g. `WEATHER Low/High · Jyväskylä`. The 1.x forecast widget 8 migrates to the Weather plugin `low` with `property2` `high`; rows already saved as plain `high` stay as they are.

**32-reading limit (picker).** The dialog counts the distinct plugin readings (at most 32) by the same identity as the slot allocation, icon size (23 / 46 px from the row's font or the list default) included, so Done is disabled before a save could drop a reading.

**Number format (phone).** Numeric and statistic readings (not icons, not timestamps) carry an optional `sel.fmt = {dp?: 0..4, trim?: 1..3}` (omitted when default; part of the selection identity, so two widgets of one reading with different formats take different slots). Auto (no `fmt`) is `formatNumber`: about 3 significant digits, no trailing zeros. `dp` = `toFixed(dp)` with trailing zeros kept; `trim` drops that many leading digit characters (a separator passed meanwhile is dropped too, an orphaned separator is stripped, leading zeros are kept: `1.160` with 1 -> `160`, 2 -> `60`; nothing left -> `--`), with or without `dp`. More than 11 bytes -> `--`. Chips in the picker: Decimals (auto, 0, 1, 2, 3, 4), Drop digits (0..3). `formatValue` in `plugins_parse.ts`, digits via `trimDigits` in `crypto_format.ts`.

**Aika's plugin manifest** (`package.json` `pebble.plugin`; the phone app reads it from the pbw, the script is the root `plugin.js` bundled by esbuild). Sources:

| Source | Properties (shapes) | Instances | Refresh |
|---|---|---|---|
| `electricity/spot_price` | `price` (numericValue, c/kWh), `next_cheap`, `cheapest_hour` (timestamp), `next_cheap_price`, `cheapest_hour_price` (numericValue, c/kWh), `prices` (series.numericValue, 900 s step from the current quarter, up to 48 h) | one (`default`) | 900 s |
| `finance/crypto` | `name` (shortText, the row label as shown in 1.x, `BTC/USD`), `price` (numericValue, unit = that label; the raw price: decimals and digit trim are the widget's number format) | one per coin, `instanceId` = row id | 240 s |
| `finance/currency` | `name` (shortText), `rate` (numericValue, unit `BASE/QUOTE`) | one per pair, `instanceId` = row id | 3600 s |

The plugin reads its settings from `localStorage` key `aika_plugin_config` (JSON `{v:1, crypto:[rows], currency:[rows], elec:{quietStart, quietEnd, factorPct, floorCenti, ceilingCenti}}`, written by the PKJS from the Clay settings on every save and at `ready`; `plugin_config.ts`). Internet domains: `api.porssisahko.net`, `api.coingecko.com`, `open.er-api.com`. The electricity table is cached in `aika_elec_cache`, crypto and currency responses in `aika_crypto_cache` / `aika_currency_cache`. The "now" electricity price lags by up to one poll interval (the watch no longer indexes a price table).

**Migration of id 36 (battery merge).** Id 36 is accepted as legacy input only and is rewritten to `2` with the ICONONLY bit (font bits kept, bits 5/6 dropped), alone or as a rotating-group member, on the watch (`WidgetList_canonical`, used by sanitize / parse / the settings-load rewrite) and on the phone (`widgetListToPayload`, `normEntry`; an object-encoded Clay value `{id: 36, ...}` loads as `{id: 2, ident: 'iconly', font}`). Id 36 is no longer offered in the picker. The legacy FLAT int encoding is unchanged: there the 0x20 hide flag window is `0x21..0x39`, so a bare `36` (= 0x20 | 4) has always meant the hidden retired date (4) and is dropped, exactly as before; flat lists predate ids 26+, so no real stored value ever meant 36. A list holding both 2 and 36 becomes two id-2 slots. No settings-version bump: the persisted layout does not change. The default right edge is `[2 ICONONLY, 2 UNIT, ...]`.

**Removed: the auto-battery / BT-disconnect fallback** (`apply_fallback`, `WidgetList_fallbackPlace`, `DynamicSettings.enableAutoBatteryWidget`) and the Bluetooth vibration / warning border settings. The alarms below replace them (Show-on-alarm signal, vibrate, border); the phone's migration turns the old settings into alarm rows.

**Permissions.** `package.json` keeps the porssisahko, coingecko and er-api Internet domains (Aika's plugin fetches them) and the `Location` permission (it dropped the `location` capability and the FMI / Open-Meteo domains): the phone app's built-in Weather plugin declares `callerPermissions: Location`, so a caller reading weather through `Pebble.subscribeToSource` must hold it. Aika itself reads no location.
- `MAX_WIDGET_TYPE` is 45 (`DATE_WKDAY_D`; the retired id 36 stays inside the range as accepted legacy input; 4, 7, 8, 13, 14, 15, 16, 17, 18, 19, 23, 37, 39..44 inside the range are retired and dropped). Id 39 (a separate Battery % widget) existed briefly and is gone: widget 2 in unit mode replaces it.

## Alarms (watch)

A plain row (not a rotating group or a member of one) can carry a threshold alarm: a condition on the widget's reading plus signals. Values are compared in **milli-units** (`int32`) of the widget's **displayed unit** (`src/c/alarm_calc.c`, `AlarmCalc_active(op, threshold, has_value, value)`): `<`, `<=`, `=`, `>=`, `>`; no value (`--`, no data) is never active; `=` is exact; a boolean is 1000 (On) / 0 (Off).

`Widgets_alarmValue(id, &milli)` (`src/c/widgets.c`) gives the reading; false = no value now:

| Widget | Value (displayed unit) | No value when |
|---|---|---|
| 2 battery | percent (`63` = 63000) | never (0 % reads as 5, as displayed) |
| 22 battery days | days (`3.4` = 3400) | charging, warm-up |
| 10 steps | steps (`1454` = 1454000) | health not accessible |
| 21 distance | km or mi as displayed (metres in metric; miles = m / 1609) | health not accessible |
| 12 heart rate | bpm | no reading yet |
| 9, 20, 24, 25 sleep | hours of the main value (total; deep for 20) | health not accessible |
| 38 Bluetooth | connected 1000, disconnected 0 | never |
| 144..175 plugin | the slot's raw reading in the plugin's own unit | no raw (text, icon, timestamp, `--`) |
| everything else | | always (`Widgets_isAlarmable(id)` is false) |

**`WidgetAlarms` bytes** (`src/c/alarm_list.c`, host-tested): 7-byte records, at most 48 (3 lists x 16 slots): `list` (0 centre, 1 left, 2 right), `slot` index in that list (as `WidgetList_parse` counts slots), `(op << 5) | signals`, `int32 threshold` in milli-units, little-endian. `op`: 0 `<`, 1 `<=`, 2 `=`, 3 `>=`, 4 `>`. `signals` (bits 0..4): 1 border, 2 vibrate, 8 highlight, and the PLACEMENT in bits 2 and 4 (`ALARM_PLACE_MASK` 0x14): none = Always, 4 = Blank (`ALARM_PLACE_BLANK`), 16 = Hidden (`ALARM_PLACE_HIDDEN`), 20 = Replace (`ALARM_PLACE_REPLACE`). Older builds used 4 for "Only on alarm" (= Blank today) and 16 for a retired Replace target; sanitize no longer maps 16, so the phone re-pushes the lists + alarms once after this update (localStorage flag `alarm_place_pushed`, in `migrateStoredConfig`, ready-time auto-push) to overwrite persisted old records. Parsing skips a record with a list above 2, an op above 4 or no signal bit and drops a truncated trailing record. `AlarmList_sanitize(recs, n, lists, counts, Widgets_isAlarmable)` then drops the records that point past their list, at a rotating group or at a non-alarmable id, and a second record for one slot.

**`WidgetAlarms` message key and persistence.** The phone sends the bytes as the byte-array key `WidgetAlarms` in the same AppMessage as the three widget lists (`messaging.c`). A message that carries a list key but no `WidgetAlarms` means no alarms; a message with neither leaves them alone. The raw bytes (clamped to 48 records) are persisted under persist key **324** (`ALARMS_PERSIST_KEY`, `src/c/alarms.c`; free of 100, 4, 314/315, 319, 320..323, 330..361) and loaded at start; a watch without the key has no alarms, except a fresh install, whose default lists come with the default alarm (see the migration section below). The records are re-derived from the raw bytes (`AlarmList_parse` + `AlarmList_sanitize` against the parsed lists, `Widgets_isAlarmable`) every time the layer re-parses the lists (`WidgetLayer_reload`, which every list change ends in), so a stale record never outlives its row. The old Settings fields `btVibe`, `activateDisconnectIcon`, `disableAutobattery`, `autoBatteryThreshold`, `fallbackColumn`, `fallbackPosition`, `batteryWarnPct`, `batteryWarnDaysTenths` and `btWarnBorder` are `reserved_*` (blob layout and `LEGACY_SETTINGS_SIZE` unchanged, no version bump) and their message keys (`SettingBluetoothVibe`, `SettingDisconnectIcon`, `SettingDisableAutobattery`, `SettingAutoBatteryThreshold`, `SettingFallbackColumn`, `SettingFallbackPosition`, `SettingBatteryWarnPct`, `SettingBatteryWarnDays`, `SettingBatteryWarnColor`, `SettingBtWarnBorder`, `SettingBtWarnColor`) are removed from `package.json` and ignored.

**Evaluation.** `Alarms_evaluate` (`src/c/alarms.c`) runs at the start of every layout (`WidgetLayer_prepare`), so every redraw does it: the minute (or second) tick, plugin data, battery, Bluetooth and heart-rate events and a settings message all end in a redraw. Each record keeps an active bit. A record that is the same alarm as before (list, slot, condition, signals) keeps its state across a re-sanitize; a new or changed one is first evaluated silently.

**Colours.** `alarmBgColor` (default red, the old `batteryWarnColor` byte) and `alarmFgColor` (default white, the old `btWarnColor` byte) are 24-bit RGB over `SettingAlarmBgColor` / `SettingAlarmFgColor` (`GColorFromHEX`). `theme.alarmBgColor` / `theme.alarmFgColor` expose them; they are not night-mapped. A watch updated from a build whose `btWarnColor` byte was the old yellow shows the alarm foreground in yellow until the phone sends the colours.

**Placements** (`AlarmPlace_resolve` in `src/c/alarm_place.c`, a pure function host-tested by `tests/test_alarm_place.c`; `AlarmCalc_place` extracts the bits; applied per column by `apply_alarms` in `widget_layer.c`, which recomputes on every draw, so the minute tick drives the rotation). Per slot, top-down: *Always* is drawn. *Blank* keeps its own slot, measured exactly as if drawn, and while inactive draws nothing (no icon, value, highlight or shadow; unused in the shadow-skip scene). *Hidden* is drawn in its own slot while active and takes no space while inactive (the column re-flows: the slots are compacted before `place_column`). *Replace* takes no space while inactive; while active it is drawn in the slot of its TARGET: the nearest preceding slot whose placement is not Replace, skipping slots that are Hidden and inactive (no space); a Blank-inactive slot is a valid target (its blank slot is used). A replacer with no target (first in the column) acts as Hidden (own slot while active). Several active replacers with the same target rotate: the one with index `minute_of_day % n_active` (top-down order) is drawn in the target slot, the others take no space; the replacer's own slot takes no space and the target's own widget is not drawn while a replacer is shown there. The replacer keeps the target's font (it is re-measured with the target's font and its own identifier); the slot height is the taller of the target and the replacer, so a shorter replacer never shrinks the slot, but a taller one can make the column re-flow. Highlight follows the widget shown. `minute_of_day` honours TestTime in a TEST_HOOKS build. Columns never interact. The three-column list order of the layout is left, right, centre; the alarm list numbers are centre 0, left 1, right 2.

**Highlight.** An active alarm with the highlight bit: in the values pass (above the hands, like the values) a filled rounded rectangle (radius 3, a 3 px pad, clamped inside the face without the tick strip) in `alarmBgColor` around the widget's VALUE only (an icon-only widget: around its icon), then the value in `alarmFgColor` with its shadow in `alarmBgColor` (`Widgets_setAlarmColors`). The icon / unit beside the value keep the normal colours and stay below the hands, so the hands remain visible around the value. The rectangles are drawn before any widget content so no neighbour paints over them.

**Border.** While any active alarm has the border bit the face draws a 6 px band in `alarmBgColor` from the screen edge inwards (`cf_band_rects`, `clock_face_calc.c`: the pixels of `cf_in_band` with depth 6, i.e. the tick ring's rounded rectangle, `CF_CORNER_R` 10, its inner edge concentric with the ticks'; the old frame was a 3 px stroke on rows 5..7, inner edge at 8, now 6). It is drawn right after the background, under the widget icons and the hands (the minute hand crosses it) and under the ticks, which while the border is on are drawn in `alarmFgColor` with a shadow in the band colour; `warn_border_color` (`warn_border_calc.c`) only guards it against the face background (the same visible colour -> black or white, whichever contrasts).

**Vibration.** On the rising edge (inactive -> active) of an alarm with the vibrate bit, unless Quiet Time: the pattern 200/100/100/100/500 ms plus `light_enable_interaction`. The first evaluation after launch (and the first of a new or changed alarm) only seeds the state, so an alarm that is already active at launch does not vibrate.

## Alarms (config page, phone)

**Row data.** A plain row (not a rotating group or a member of one) of the three Clay lists may carry `alarm: { op: 'lt'|'le'|'eq'|'ge'|'gt', value: number, border?: true, vibe?: true, highlight?: true, place?: 'blank'|'hidden'|'replace' }` (absent = Always; the earlier `show: 'alarm'` and the retired `replace: 'empty' | 'widget'` migrate to `place: 'blank'` in `cleanAlarm`, idempotently, and are dropped). `value` is in the widget's displayed unit (% battery, days, steps, km or mi as the watch shows distance, bpm, hours of sleep, a plugin's own unit; a boolean 1 = On, 0 = Off). An alarm without a signal (border, vibe, highlight or a placement other than Always) or without a valid number is dropped (`cleanAlarm`, `src/ts/config_widget_dialog.ts`). Only alarmable readings carry one (`alarmKind`; KEEP IN SYNC with `Widgets_isAlarmable` / `Widgets_alarmValue` in `src/c/widgets.c`): the native ids 2, 22, 10, 21, 12, 9, 20, 24, 25 (numbers) and 38 (boolean), and plugin rows of shape `n`, `s` (series statistic) and `b`; for a two-reading row (`property2`) the first reading counts. Icons, timestamps, dates, time, Empty and groups have none, and changing a row to such a widget (or a reading of another kind) drops its alarm.

**Widget dialog.** The built-in widgets are listed one entry per category word (TIME, DATE, HEALTH, SLEEP, BATTERY; a category with a single native, MISC bluetooth, EMPTY and Rotating stay plain entries); the entry's variants are the *Reading* dropdown (detail row key `nreading`, `buildEntries` / `nativeReadingRow`), and a row still stores the concrete native id. The detail options below the entry list are grouped under small headings (a thin rule, shown only for groups that apply, in this order): *Reading* (Which, Reading, Second, Icon), *Statistic* (Function, Window), *Number* (Decimals, Drop digits), *Style* (Shown as, Font) and *Alarm*. Rows are chips, except Reading and Font, which are compact dropdowns: a one-line field showing the current choice and a `▾`; tapping it expands, in place, a scrollable list (2 rem rows, at most 8 visible, `●` on the current choice) and tapping an option picks it and collapses the list. Only one dropdown is open at a time; any other tap collapses it (Escape too). In the code every row has `group` and `kind` (`'chips'` with `chips`, or `'dropdown'` with `options`; `config_widget_dialog.ts`). For an alarmable reading on a plain row (not a group member) the dialog ends with an Alarm block: condition chips `none < ≤ = ≥ >`; with a condition chosen the number field (decimal keyboard, `.` or `,`; the unit label beside it: `%`, `days`, `steps`, `km / mi (as shown)` because the page cannot know the watch's measurement system, `bpm`, `h`; none for a plugin: the catalogue carries no units) or, for a boolean, `Off` / `On` chips; the signal chips `Border`, `Vibrate`, `Highlight` (any combination) and a `Placement` choice: `Always` / `Blank until alarm` / `Hidden until alarm` / `Replaces above on alarm`, with a hint under it: "Keeps its place; blank until the alarm is on." / "Takes no space until the alarm is on; the column re-flows." / "Shown in the slot of the widget above while the alarm is on; several rotate each minute." (none for Always). Done stays disabled with a note while the number is missing or no signal or placement is chosen. A row summary on the main page shows `⚠≤10` (a boolean `⚠=Off`) after the widget label; the label wraps to as many lines as it needs (no ellipsis).

**`WidgetAlarms` payload.** `widgetAlarmsToPayload` (`src/ts/widget_list_payload.ts`, called by `applyWidgetLists` in `src/ts/config_apply.ts`) builds the bytes from the three lists AFTER the plugin slot allocation, in the order centre (0), left (1), right (2) = `SettingCenterWidgetList` / `SettingWidgetList` / `SettingRightWidgetList`. The slot index is the position among the slots that make it into the SANITIZED payload of that list (`packedSlots`: invalid ids and empty groups take no slot, a rotating group is one slot, Empty counts, rows past the 64-byte cap are gone), i.e. what `WidgetList_parse` counts. One record per alarmed plain row: signals `border` 1, `vibe` 2, `highlight` 8, and the placement `place: 'blank'` 4, `'hidden'` 16, `'replace'` 20 (a row saved with `show: 'alarm'` or the retired `replace` field reads as Blank); op `lt` 0, `le` 1, `eq` 2, `ge` 3, `gt` 4; threshold = `round(value * 1000)` as int32 (values beyond +-2147483.647 never survive `cleanAlarm`), little-endian; at most 48 records. The key is sent in the same AppMessage as the lists (config save in `index.ts` and the ready-time auto-push) and is LEFT OUT when no row has an alarm (the watch then clears its alarms).

**Page.** The section "Widgets" is "Widgets & alarms" (with an Alarms paragraph in its help); Colors has Foreground (`SettingColorTime`), Background (`SettingColorBG`), Alarm background (`SettingAlarmBgColor`, default `0xFF0000`) and Alarm foreground (`SettingAlarmFgColor`, default `0xFFFFFF`), all sent as colours. The Bluetooth section, the Warning border section and the auto-battery / fallback items of the Widgets section are gone from the page together with their gating; their keys (`RETIRED_WATCH_KEYS`, `src/ts/config_send_keys.ts`) stay readable in `clay-settings` for the migration: Clay rewrites the stored settings from the page on every save, so `index.ts` puts them back after `getSettings` (`restoreRetiredKeys`).

## Config page preview (phone)

The "Widgets & alarms" section shows a face-shaped preview instead of three row lists. Nothing stored or sent changes: the three `widgetList` components (`face: true`: no rows, hidden) still hold, edit and normalise the lists; the `widgetFace` component (`config_widget_face.ts`) only draws and dispatches.

- **Registry.** Each face-mode list registers `window.__aikaWl[pos]` (`'center'|'left'|'right'`): `slots()`, `defaultFont`, `catalogue()`, `edit`, `move`, `remove`, `add`, `addMember` / `removeMember` / `setInterval`, `renderPanel` (the existing row / group markup for one slot), `label`, `headerText`, `onChange(cb)`. The face starts when all three have registered and redraws on every change, on the colour / language / alt-clock settings and every 30 s.
- **Pure modules**, inlined into the self-contained component by `scripts/inline_widget_dialog.py` (BEGIN / END blocks; `tests/face_inline_sync.test.js`): `face_layout.ts` (port of `widget_layout_calc.c`, the font metrics and the alarm placement `AlarmPlace_resolve`), `face_values.ts` (what a row shows: phone clock and `Intl` names for time / date, fixed samples for the watch-only readings), `face_render.ts` (widget dims, the column build, highlight box, border band `frBandRects` = `cf_band_rects`). Heights and positions are exact; widths use a stand-in browser font per family, so they are approximate.
- **Plugin values.** `seedPluginCatalog` (`index.ts`) bakes the last sent values into the catalogue as `cat.lv = {selKey: {value, unit}}` from `plugins_last_sent` and `plugin_selections`; a missing value shows `--`. Plugin icons are placeholders (no bitmaps on the phone).
- **Alarm simulation.** The toggle sets `state.simulate`: every row with an alarm counts as active in `flApplyAlarms` (Blank / Hidden shown, replacers rotate by the current minute); a highlight is a rounded rectangle (pad 3, radius 3) around the value (the icon of an icon-only widget) in the alarm background with the value in the alarm foreground; any border signal draws the 6 px band in the alarm background. Off: Blank slots are dashed outlines, Hidden / Replace are not drawn.
- **Tests.** `tests/face_layout_parity.test.js` compares the TS layout with the C code on fixtures; `face_layout_metrics.test.js` the metrics table with `widget_font_metrics.h`; `face_layout_alarm`, `face_values`, `face_render` and `face_component` (jsdom, `tests/face_harness.js`) the rest.

## Headers (watch + config page)

A plain row (not a rotating group or one of its members; not Empty) may carry a header: a short line of text above its value.

**Row data (phone).** `header: { parts: ('cat'|'name'|'which'|'reading')[], font: 0..16 }`. `cleanHeader` (`src/ts/config_widget_dialog.ts`) keeps the parts unique, in the order cat, name, which, reading, and only those the row offers (`which` / `reading` for plugin rows only); no part left = no header (the field is dropped); `font` defaults to 0 (3XS Gothic) and is never 31. It survives `allocatePluginSlots` (`rewriteEntry`), which also composes the plugin text while the selection is still known (`header.text`).

**Text** (`src/ts/header_text.ts`, pure, `tests/widget_headers.test.js`): Category, Name, Which, Reading in that order, joined by a space, cut to 16 UTF-8 bytes without splitting a character (a trailing space is dropped). Native widget: Category = the first word of its picker label capitalised ("BATTERY percentage" -> "Battery"), Name = the rest capitalised ("Percentage", "Steps", "Heart rate"); Which / Reading do not exist. Plugin row: Category = the plugin category capitalised ("Weather"), Name = the item humanised ("Location"), Which = the instance name (the part of the `sel.label` snapshot after ` · `; empty for a single-instance item), Reading = the property humanised ("Temperature"; a second reading "Low/High"; a series statistic: its property name). A header whose text is empty is dropped.

**Dialog.** Style group: *Header* (multi-select chips Category / Name, and Which / Reading for plugin rows) and, once a part is chosen, *Header font* (dropdown, the same 17 fonts in the same width order as Font). Plain rows only. The row summary shows a small `H` before the font label.

**`WidgetHeaders` bytes** (`src/c/header_list.c`, host-tested): records `list` (0 centre, 1 left, 2 right), `slot` (the packed slot index, as for `WidgetAlarms`: `widgetHeadersToPayload` in `widget_list_payload.ts` uses the same `packedSlots`), `font` (0..16), `len` (1..16), `len` UTF-8 bytes. At most 48 records. Parsing skips a record with a list above 2, a font above 16 or text that is not well-formed UTF-8 without control characters, stops at a bad `len` and drops a truncated tail; `HeaderList_sanitize` drops records past their list, at a rotating group or an Empty row, and a second one for a slot. The byte-array key `WidgetHeaders` is sent in the same AppMessage as the lists and the alarms (config save and ready-time auto-push) and is left out when no row has a header; a message with lists but no `WidgetHeaders` clears them on the watch (`messaging.c`). The raw bytes are persisted under persist key **325** (`HEADERS_PERSIST_KEY`, `src/c/headers.c`; free of 100, 4, 314/315, 319, 320..324, 330..361), loaded at start and re-sanitized against the parsed lists in `WidgetLayer_reload`.

**Dynamic Which (phone).** The Which part is the live instance name, not the config-time snapshot (a weather widget on the phone's current location follows the user). At config save `applyWidgetLists` stores `header_specs` (localStorage JSON: per header `l`, `s`, `f`, text `t`, and for a header with Which `d: {slot, pre, post, w}` = the plugin slot, the texts before / after Which and its last known value) and the bytes it sends as `header_last_sent` (hex). `updatePlugins` (`plugins.ts`) adds the reserved `name` property to the subscription of every group that feeds such a slot, and after the poll `liveHeaderUpdate` (`src/ts/header_live.ts`) takes the name of the instance the widget reads (`instanceName`: `instanceId`, else the first, as for the value), recomposes the texts (same 16-byte cut), rebuilds the whole `WidgetHeaders` and, when it differs from `header_last_sent`, sends an AppMessage with ONLY `WidgetHeaders` (on success `header_last_sent` is updated). A missing or blank name keeps the last known text. On the watch a message with `WidgetHeaders` and no lists replaces just the headers (set + persist; the redraw re-sanitizes them against the current lists) and leaves the lists and alarms alone; lists without `WidgetHeaders` still clear them. The row summary on the config page keeps showing the saved snapshot name.

**Layout** (`widget_layout_calc.c`, host-tested). The header box runs from the capital tops (the header font's `cap_top`) down to its baseline (`base`), or to `desc_bottom` when the text has a descender (`wl_text_has_descender`), so descenders never reach the value: `wl_header_height`. `WlItemDims.head_h` / `head_w` carry it; the item's extent grows by `head_h + WL_HEAD_GAP` (2 px) above the value ink, so the slot is that much taller. `wl_place_v`: the ink is centred in the slot below that room (in a slot of exactly the item's height the header box starts at the slot top and the value ink at `head_h + 2`), the header sits `head_h + 2` above the ink, and an icon / unit that would rise above the value ink (a fraction unit, an icon taller than the value) is TOP-ALIGNED with the ink top instead of centred; a shorter one keeps its usual place (an inline unit on the value's baseline, an icon centred on the value). Without a header nothing changes. `wl_header_x`: left edge, left-aligned with the value; right edge, right-aligned with the value's right edge; centre, centred over the value + icon group; clamped inside [strip + 2, width - strip - 2] (left end wins). Fallback-font glyphs are not measured (the primary font's metrics are used).

**Drawing** (`widget_layer.c`). In the icons pass (`WidgetLayer_drawIcons`, below the hands, before the units) in `theme.timeColor`, no shadow, baseline at `head_box.y + wl_header_baseline`. Not drawn when the widget is not (a Blank placement while inactive; a replaced target shows its replacer). The header box counts in the slot rect of the shadow-skip scene. The Highlight rectangle covers only the value. A replacer shown in another slot uses its OWN header (measured again, like the font and the identifier), none if it has none; the target's header is not shown over it.

## Migration of the old battery / Bluetooth / warning-border settings (phone, once)

`migrateAlarmSettings` (`src/ts/alarm_migrate.ts`, called from `migrateStoredConfig` in `index.ts` at `ready` / `showConfiguration`; guarded by the localStorage flag `alarms_migrated`, so it never runs twice) turns the old keys of `clay-settings` into alarm rows and then deletes the keys (`RETIRED_WATCH_KEYS`; `restoreRetiredKeys` is only applied until the flag is set). An upgraded user who never touched a setting has no stored value: the OLD DEFAULTS apply (auto battery on at 10 %, disconnect icon on, no warnings). The migration only ever adds rows (inserted, never reordering; in a full list of 16 rows / 64 bytes the last Empty row is taken over, else the row is skipped and logged); every row is a plain row with `place: 'blank'` (Blank until alarm: it reserves its own slot permanently, blank until the alarm is on; no Empty row is inserted). The ready-time auto-push then sends lists, `WidgetAlarms` and both alarm colours.

| Old setting | New row |
|---|---|
| Auto battery on (`SettingDisableAutobattery` 0, default) and no battery widget (id 2, any identifier, also inside a rotating group) placed | `{id 2, iconly, font 31, alarm: <= SettingAutoBatteryThreshold (default 10), Blank until alarm}`. Column: `SettingFallbackColumn` Left / Right, Automatic = the left list when it has any row, else the right. Position: Automatic appends; manual position p (the old "replaces the p-th widget") inserts after the p-th row, a position past the end appends. The old "also shown while charging" is dropped. |
| `SettingBatteryWarnPct` > 0 | the same % as the auto-battery threshold: `border` on that row; otherwise the first plain battery row without an alarm gets `{<= pct, border}`; with none, a new Only-on-alarm battery row after the battery row. |
| `SettingBatteryWarnDays` > 0 (tenths of a day) | the first plain battery-days row (22) without an alarm gets `{<= days, border}`, else a new `{id 22, icon, alarm <= days, border, Blank until alarm}` row. |
| `SettingDisconnectIcon` on (default) OR `SettingBluetoothVibe` OR `SettingBtWarnBorder` | `{id 38, iconly, alarm = Off, Blank until alarm, vibe if SettingBluetoothVibe, border if SettingBtWarnBorder}`, after the rows above in the same column. A vibration / border without the old icon thus gains a visible rune: no signal without a readable cause. |
| `SettingBatteryWarnColor` / `SettingBtWarnColor` | `SettingAlarmBgColor` = the battery warn colour (red when never set), `SettingAlarmFgColor` = white or black by the luminance of that background, unless the user already has alarm colours. Both are sent in the auto-push (the watch keeps the old colour bytes otherwise). |

**Fresh install (and a 1.x user who never saved the page).** With no widget list stored, the migration stores the default lists (`defaultWidgetLists`, `src/ts/plugin_defaults.ts`, also the Clay defaults) and pushes them. The left default list ends with a Bluetooth row `{id 38, iconly, alarm = Off, Blank until alarm}` (the old disconnect icon); there is no default battery row because the default right edge already places a battery widget, which the old auto-battery respected too. The watch side agrees: `settings.c` `LEFT[]` ends with `BLUETOOTH_ICON, ICONONLY` and `alarms.c` `DEFAULT_ALARMS` is the record `{left, slot 7, = Off, PLACE_BLANK, 0}`; they apply when neither the alarms key (324) nor the settings blob (100) exists (a fresh install), and are persisted at once. `tests/alarm_defaults.test.js` checks Clay = phone defaults = watch records.
