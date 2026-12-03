# Aika

A readable analog watchface for the Pebble Time 2.

<p><img src="screenshots/readme/01-overview@2x.gif" width="200" alt="Aika watchface: a tour of the layouts and themes"></p>

<table>
  <tr>
    <td align="center"><img src="screenshots/readme/02-little-widgets.png" width="150" alt="A few widgets"><br>A few widgets</td>
    <td align="center"><img src="screenshots/readme/03-many-widgets.png" width="150" alt="Many widgets"><br>Many widgets</td>
    <td align="center"><img src="screenshots/readme/04-leco.png" width="150" alt="Leco fonts"><br>Leco fonts</td>
    <td align="center"><img src="screenshots/readme/05-night.png" width="150" alt="Night colours"><br>Night colours</td>
  </tr>
</table>

## Features

- **Extremely bold analog hands**, the minute hand extending past the edges of the screen, for the highest visibility.
- **Widget values are drawn on top of the clock hands.** Values are what counts.
- **Units instead of ambiguous icons:** a widget can show its measurement unit (°C, %, mm/h, c/kWh, …), its icon, or nothing.
- **Aika is also a plugin:** the electricity spot price (Finnish porssisahko.net), crypto prices (CoinGecko) and currency rates (ExchangeRate-API) are served by *Aika's own phone plugin*, shipped inside the watchface (`plugin.js` in the `.pbw`). You pick them in the widget picker like any other plugin entry (*ELECTR Aika: spot price*, *FINANCE Aika: crypto*, *FINANCE Aika: currency*), and other watchfaces and apps can use the same sources. Widgets saved by version 1.x (electricity price, next cheap, cheapest hour, crypto, currency) are migrated automatically. Needs a Pebble app with plugin support, with plugins switched on.
- **Weather comes from the phone's Weather plugin:** Aika fetches no weather itself. Pick a *WEATHER Weather: location* entry in the widget picker (temperature, high, low, UV index, the condition icon, ...). A temperature can carry the condition icon beside it, and any numeric reading can show a second one beside it (*Second*, e.g. low/high shown as `3/8`). Weather widgets saved by version 1.x (current weather, forecast, UV index, the weather icon, max rain 12 h) are migrated to the plugin automatically; the other max-rain windows (1 to 9 h) are dropped.
- **Units and icons are drawn under the hands.** You see them most of the time; the hands come first.
- **A "breathing" clock centre** (on by default): the centre moves up and down with the minute hand's direction. This reduces the distortion from the minute hand's changing length and makes the face feel closer to a square than the rectangular screen really is.
- **Fully customizable widgets:** fonts, sizes, positions, icons and units, in three columns (left edge, right edge, centre).

Widget categories: time, date, health, sleep, battery, Bluetooth, and whatever the phone's plugins offer: weather, calendar, ... and Aika's own plugin (electricity spot price, crypto, currency).

Other settings: colors, night mode, per-widget alarms (battery, Bluetooth, steps, any plugin number, ...), rotating widget groups, languages and periodic vibrations.

## Install

- **Pebble appstore:** search for *Aika*.
- **Sideload:** download the `.pbw` from the [releases page](https://github.com/truhanen/pebble-aika-watchface/releases) and open it with the Pebble app on your phone.

## Settings

Open the watchface's settings in the Pebble app.

- **Widgets & alarms:** three lists, the left edge, the right edge and the centre column. Each column is laid out top to bottom, spread between the top and bottom of the screen. Add *Empty* widgets to push the others into the corners.
- **Face preview:** the config page draws the three lists on a face-shaped preview, laid out as on the watch (the heights and positions use the watch's own layout maths; the fonts are stand-ins, so widths are approximate). It shows the phone's clock and date and the last values of the plugin widgets; steps, heart rate, sleep and battery show typical sample values (marked in the panel). **Tap a widget** to select it: the panel under the face shows its name (tap it to change the widget) with move up / down and remove on the same line, plus the interval and members of a rotating group. Widgets hidden until an alarm are selectable with *Show as if alarms are on*. The **+ Left / Center / Right** buttons add an empty widget to that column, selected, ready to be set from the panel. Colour changes show at once. **Show as if alarms are on** pretends every alarm is active: Blank and Hidden widgets appear, replacers take their slots, highlights are drawn in the alarm colours and a Border alarm draws the border band.
- In each widget row, **Aa** picks the font and **VI / VU / V / I** picks what stands with the value (V = the value, I = the icon, U = the unit): value and icon, value and unit, value only, or the icon alone.
- **Icon only:** every widget that has an icon (battery, steps, distance, heart rate, sleep) can show just that icon: the last step of the identifier switch (`I`). A plugin value with an icon (such as the weather temperature with the condition icon) cycles the same way. Plugin icons follow the widget's font: 23 px for small and medium fonts, 46 px for XL and bigger ones.
- **Rotating groups** let several widgets take turns in one slot.
- **Alarms:** a widget that shows a number (battery, battery days, steps, distance, heart rate, sleep, a plugin's number, statistic or On/Off reading, and Bluetooth, which is On/Off) can carry one alarm: in the widget dialog pick a condition (`<`, `≤`, `=`, `≥`, `>`) and a value (On / Off for an On/Off reading), then the signals: a **Border** around the clock face, a **Vibrate** pulse when the alarm starts (not in Quiet Time) and **Highlight** (the widget in the alarm colours, set under Colors: *Alarm background* / *Alarm foreground*). **Placement** chooses where it is shown: *Always*; *Blank until alarm* (keeps its own place, blank until the alarm is on, so nothing moves); *Hidden until alarm* (takes no space until the alarm is on, then the column re-flows); or *Replaces above on alarm* (drawn in the slot of the widget above while the alarm is on, in that widget's font; several replacers of the same widget take turns, one per minute). A row with an alarm shows `⚠` and its condition, e.g. `⚠≤10`. Rotating groups have no alarms. These replace the old Bluetooth, warning-border and auto-battery settings.
- **Headers:** a widget can carry a small line of text above its value (not rotating groups): in the widget dialog, tick *Category*, *Name* and, for plugin widgets, *Which* (the instance) and *Reading*, and choose the *Header font* (default 3XS Gothic). The parts are joined in that order and cut to 16 bytes ("Battery Percenta"); the icon or unit beside the value lines up with the top of the value, and a row with a header shows an `H`. *Which* follows the live instance name (e.g. the weather widget on your current location changes as you move).
- **Upgrading from 1.x / early 2.0:** the old settings are converted once into alarm rows, adding rows only (nothing of yours is removed or reordered). The old auto-battery meter (default on, 10 %) becomes a battery row `⚠≤10` and the Bluetooth disconnect icon (default on) a Bluetooth row `⚠=Off`, both shown in an Empty above or in a slot of their own while active; the Bluetooth vibration and border and the battery % / days warning borders become the Vibrate / Border signals of those rows (or of your own battery rows). The warning colour becomes the *Alarm background*, with a white or black *Alarm foreground*. The battery is no longer shown while charging, only while at or below the level.
- **Picking a widget:** tap a row to open the widget picker: one searchable list with one entry per built-in category (`TIME`, `DATE`, `HEALTH`, `SLEEP`, `BATTERY`; its variants, e.g. `wkday dd` or `week number` under `DATE`, are chosen in a *Reading* dropdown, and the search also finds a category by its readings) plus `MISC bluetooth`, and one entry per phone-plugin item (`CATEGORY Plugin: item`, marked ›, e.g. `WEATHER Weather: location`). A plugin entry then offers the instance (only for items with several: a location, a coin), the reading (a property by name, icon readings as `name icon`; a property that offers several value shapes gets a *Shape* row: numeric, short text, long text, On/Off or time, the texts shown as plain text cut to the width of a value), an optional icon to show beside a value, the number format (*Decimals*: auto or 0 to 4; *Drop digits*: leading digits to cut, `1.160` with 2 gives `60`), the font and what stands with the value. A reading labelled *series* is a series (for example *Hourly precipitation series*): choose a *Function* (hi, lo, avg, sum, or *Nth value*, the value of the Nth point ahead, 1 = now, 2 = the next) and a *Window* (any whole number up to the series length, in hours, or in days for a daily series) and the widget shows that statistic over the next hours or days, e.g. `hi mm / 12 h` or `sum mm / 3 d`; the last entry of the list, `STAT hi rain 12 h`, is a ready-made one that needs no particular plugin. Plugin values follow the identifier switch like other widgets (`VI / VU / V / I`; the unit comes from the plugin). A timestamp (e.g. the next cheap electricity hour) is shown as `H:MM`, formatted by the watch in your 12 / 24 h style. Plugin entries need a recent Pebble app with plugin support; without it only the built-in widgets are listed. A row whose plugin is no longer available keeps its label and is marked *plugin not available*, and its widget shows `--`. At most 32 different plugin readings fit at once.
- **Electricity plugin** and **Crypto & currency plugin:** these settings sections configure Aika's own phone plugin: the quiet hours and the cheap-hour factor / floor / ceiling, and the coin and currency-pair lists (coin or pair, label). The number format of a coin or pair (decimals, dropped digits) is set per widget in the widget picker. They apply to every watchface that uses the plugin. After saving, Aika asks the plugin for fresh data.
- **Clock:** the *Moving clock centre* and *Minute hand runs off the screen* toggles, leading zero and periodic vibration.
- **Battery:** the face redraws everything at once, so the *Seconds* widget (60 redraws a minute) and fast rotating groups cost battery. Intervals of a minute or longer are free.

## Origins and credits

This watchface is a rework of [Sykerö TimeStyle](https://github.com/Sykero-Software/TimeStylePebble), which is itself a fork of [freakified/TimeStylePebble](https://github.com/freakified/TimeStylePebble) ("TimeStyle").

The widget system, the data sources (electricity price, crypto, currency; now Aika's own plugin) and the configuration page come from those projects. The analog clock face comes from the [Nyquist watchface](https://github.com/truhanen/pebble-nyquist-watchface).

## Development

```bash
npm install
pebble build            # also compiles src/ts -> src/pkjs
npm test                # JS unit tests + host-compiled C tests
```

- Build with `TEST_HOOKS=1 pebble build` to enable the emulator test-hook AppMessages (see `src/c/test_hooks.c` and `scripts/emu.sh`).
- Regenerate the README images with `make screenshots` (`scripts/screenshots.sh`: the GIF frames are listed in GIFFRAMES, the stills chosen from them in STILLS).
- Pushing a `v*` tag that matches `package.json`'s version builds the `.pbw` and publishes a GitHub release (`.github/workflows/release.yml`).

### Design notes

- 60 separate edge ticks, one per minute boundary, each 5 px long on the outer edge, which follows the screen frame's rounded corners (tunable `CF_CORNER_R`, 10 px by default). 5-minute ticks are 5 px deep; 1-minute ticks are 1 px deep and set 1 px in from the screen edge. Their sides point at the clock centre, all in the time text colour, each with a 2 px background-colour shadow.
- The moving clock centre holds 14 px above the screen centre while the minute hand points at the top edge and 14 px below while it points at the bottom edge, gliding between them with a smoothstep ease. The ticks are recomputed from the moving centre so each hand still points exactly at its tick.
- The minute hand runs off the screen by default. Optionally it is finite, its head touching the screen edge when it points straight at one.

### Aika's own plugin

- `package.json` `pebble.plugin` declares one plugin (the SDK copies it to `appinfo.json`; its identity is the app's uuid and name): `electricity/spot_price` (single instance: `price`, `next_cheap`, `cheapest_hour`, `next_cheap_price`, `cheapest_hour_price`, `prices` = `series.numericValue`, 900 s steps, next 48 h; refresh 900 s), `finance/crypto` and `finance/currency` (one instance per configured coin / pair; `name` + `price` / `rate`; refresh 240 s / 3600 s).
- The script is `src/ts/plugin/index.ts` (the sources are in `source.ts`), bundled with esbuild into the root `plugin.js` (gitignored) from the ES5 output of `tsc`: `npm run build:plugin`; `pebble build` does it too (the `wscript` configure and build steps) so a clean checkout builds. The phone app cold-starts the script per request, so fetched data is cached in `localStorage` (shared with the app's own PKJS). The electricity logic (quiet hours, cheap bar, next cheap, cheapest hour) is `src/ts/electricity_calc.ts`, ported from the old watch code and tested with its vectors; crypto and currency reuse `crypto_parse.ts`, `currency_parse.ts`, `crypto_format.ts`.
- Settings: the PKJS writes the coin and pair lists and the electricity parameters under one `localStorage` key, `aika_plugin_config` (`plugin_config.ts`), on every config save and once at `ready` (so upgraded users work before saving); the plugin reads only that key. Instance ids of crypto and currency are the stable row ids (`200`, `216`, legacy `15`), so migrated widgets keep resolving.
- After a config save the PKJS resubscribes to Aika's own selections with `maxStalenessMs: 0` (fresh data; verify on a phone). The Internet permission lists `api.porssisahko.net`, `api.coingecko.com` and `open.er-api.com`.

### Plugins

- Phone side: `plugins.ts` reads the selections (localStorage `plugin_selections`, a JSON array, index `n` is widget id `144+n`, max 32, ids 144..175), makes one one-shot `Pebble.subscribeToSource` per (plugin, category, item) group and sends the result when it changed. `plugins_parse.ts` holds the pure, unit-tested logic (parsing, instance picking, formatting, wire strings); `plugins_catalog.ts` reduces `Pebble.enumeratePlugins()` (Aika's own plugin included) to numeric (`n`), boolean (`b`), icon (`i`), timestamp (`t`), series (`s`), short text (`x`) and long text (`l`) properties and gathers instance names. Series statistics (`hi` / `lo` / `avg` / `sum` over the next N hours of a series property) are computed on the phone at each poll (`seriesStat`), the number format (`sel.fmt`: decimals, dropped digits) is applied by `formatValue`; both are described in `docs/widget_contract.md`. Polling is enabled by `disable_plugins` = `no`, set when a plugin id is placed in a widget list. A timestamp reading is sent as `T<epoch seconds>` and formatted on the watch.
- Catalogue injection: `index.ts` bakes the catalogue (`PluginCatalog`, plus the saved slot selections as `l` for the migration of 1.x rows) into `clay-settings` before the config URL is generated, because the config page is a separate webview with no access to the phone's plugin API. `config_plugin_catalog.ts` (hidden) carries it; the `widgetList` component reads it for the picker dialog (`config_widget_dialog.ts`: one flat searchable list of native widgets and one `CATEGORY Plugin: item` entry per plugin item, then the options below under small group headings (Reading: Which chips, Reading dropdown, Second, Icon; Statistic: Function, Window; Number: Decimals, Drop digits; Style: Shown as chips, Font dropdown; Alarm), where the long Reading and Font choices are compact in-place dropdowns, and the fixed `STAT hi rain 12 h` preset as the last entry). Plugin rows are stored as `{id:'p', sel, ident, font}`; at save `plugin_slots_alloc.ts` gives every distinct selection a slot (stable, max 32), rewrites the rows to ids 144+slot for the watch and stores `plugin_selections` for `plugins.ts`. The components are serialised with `toSource()`, so they must be self-contained: the dialog block is copied into `config_widget_list.ts` by `scripts/inline_widget_dialog.py` (a test checks the copies match).
- Wire format: `PluginData` is a string of `slot<US>value<US>unit<US>icon` records (US = 0x1f). A timestamp slot's value is `T` + the epoch seconds (the watch formats `H:MM` in local time with `clock_is_24h_style()`, 12 h without a suffix, `+` on a later day). An icon slot's value is `@` and its bitmap follows in its own AppMessage (`PluginIconSlot`, `PluginIconWidth`, `PluginIconHeight`, `PluginIconPalette`, `PluginIconPixels`; 46 px max (23 px, or 46 px for XL and bigger fonts), 4 bpp, 3-colour palette). Slot values and units are persisted (keys 320..323) and so are icon bitmaps, RLE-coded (keys 330..361, 1800 bytes in total), so they show at once after a restart. See `docs/widget_contract.md`.
- Testing in the emulator without the config page: set `plugin_selections` and `disable_plugins` from the pkjs context, e.g. `localStorage.setItem('plugin_selections', JSON.stringify([{plugin:'00000000-0000-0000-0001-000000000002', category:'weather', item:'location', instanceId:'1', property:'temperature'}]))` and `localStorage.setItem('disable_plugins', 'no')`, then place widget id 144 (see `src/ts/plugins.ts`). The emulator cannot load the Clay page's `http` resources, so the config page cannot be used there.
- `usesPermissions` in `package.json` (Location, Internet with a domain list) must list every host used in `src/ts` (Aika's plugin hosts: porssisahko.net, coingecko.com, er-api.com); add new hosts there. Aika itself reads no location: `Location` is there because the phone app's built-in Weather plugin declares it as a caller permission, so Aika needs it to read weather through `Pebble.subscribeToSource` (the `location` capability and the weather domains were removed with the built-in weather).

## License

This is a combined work distributed under the **GNU General Public License v3.0 only** (GPL-3.0-only); see [`LICENSE`](LICENSE).

- The Nyquist clock face is GPL-3.0.
- The Sykerö TimeStyle additions are GPL-3.0-only, © 2026 Tuomas Airaksinen.
- The upstream TimeStyle code by Dan Tilden and the original TimeStyle contributors is under the **MIT License**. Its copyright and permission notice is kept in [`LICENSE.MIT`](LICENSE.MIT).
