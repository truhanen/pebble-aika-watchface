# Overview GIF: frame spec

This file describes the README overview GIF (`screenshots/readme/01-overview@2x.gif`) frame by frame.
Edit it, then ask Claude to regenerate the `GIFFRAMES` block of `scripts/screenshots.sh` (and, for new widget
kinds, `scripts/gif_lists.js` / `scripts/gif_fixtures.py`) from it and re-render.

How to read it:

- 2 fps by default. Every frame moves the watch clock on by 30 s, so one watch minute = one GIF second.
- A column is listed **top to bottom**. Write widgets by their name in the [widget catalogue](#widget-catalogue);
  plain words are fine for something new ("weather high temperature, S Gothic"), Claude will map them.
- A frame only lists what **changes**; everything else stays as in the previous frame.
- The number of rows in each column never changes (left 11, centre 3, right 8). A widget appears by replacing
  an Empty that already has the widget's font, so nothing else on the face moves.
- "Step" = two frames of 0.5 s (one watch minute): the change shows on the first frame, the second holds it.

## Setup (applies to every frame)

| | |
|---|---|
| Watch | emery (Pebble Time 2), 200 × 228, unframed |
| Date | Thu 2026-01-15 |
| Colours | black on white (Aika defaults) until the colour frames |
| Watch battery | 63 % |
| Steps / heart rate | 2 870 (shown as "2.8k") / 64 bpm, a typical morning |
| Sleep | 7 h 24 min total (shown as "7.4" h), 1 h 36 min restful |
| Phone battery | 87 % |
| Weather | Helsinki, partly cloudy, 18 °C, low 9 °C / high 17 °C; rain rate series dry (0 mm/h) |
| Calendar | "Design review" 10:30–11:30 (Work), "Lunch with Sam" 12:30–13:30 (Personal) |
| Notifications | Beeper ("Alex: Are we still on for 6?"), Gmail ("Build passed") with the real app icons |
| EUR/USD | 1.0432 (Currency Rates plugin, cache seeded) |
| Alarm colours | white on red |

### GIF-only alarms

Not defaults; Signal 1 only, never clearing.

| Widget | Condition | Signals | Placement |
|---|---|---|---|
| Watch battery % | < 10 % | Show + Highlight | Always |
| Phone battery | < 20 % | Show + Highlight | Always |
| Rain | > 0 mm/h | Show + Highlight + Border | Always |
| Bluetooth (default row) | = Off | Show + Highlight | Replaces the row above |

## Final layout

Every widget the GIF uses. The frames show subsets of it; only these widgets get plugin slots.

| Row | Left | Centre | Right |
|---|---|---|---|
| 1 | Weather condition icon (2XL Leco 36) | ISO date (M Gothic) | Watch battery icon (2XL Leco 36) |
| 2 | Temperature (unit shown) | Empty | Watch battery % (alarm) |
| 3 | Temperature lo/hi (S Gothic) | Digital time (XL Bitham) | Phone battery % ("Phone" header) |
| 4 | Rain hi/12 h (S Gothic, alarm) | | Empty |
| 5 | Empty | | Empty |
| 6 | Empty | | EUR/USD (S Gothic) |
| 7 | Heart rate (S Gothic) | | Calendar starts at (S Gothic, event-name header) |
| 8 | Total sleep (S Gothic) | | Notification icon stack |
| 9 | Steps (S Gothic) | | |
| 10 | Weekday ("Thu") | | |
| 11 | Bluetooth (value + icon, alarm) | | |

## Frames

Time is the watch time shown on the frame. Total: 17 s.

The face sketches are approximate (positions, not pixels). Every row is written out: `(Empty)` is an Empty in the
column's default font, `(Empty S)` / `(Empty M)` / `(Empty XL)` an Empty in S Gothic / M Gothic / XL Bitham, holding the
place of the widget that appears there later. The Bluetooth row is hidden while Bluetooth is connected.

### 1. Opening (4 s)

The four corner widgets are on the face from the first frame.

| Frame | Duration | Time | Content |
|---|---|---|---|
| still | 1 s | 08:00 | Corner widgets, default hands (Extra bold / Default, minute hand runs off the screen) |
| breath ×60 | 3 s (0.05 s each) | 08:00 → 08:59 | Same, one watch minute per frame: the moving clock centre "breathes" over the hour |

- Left: Weather condition icon, Empty, Empty S, Empty S, Empty, Empty, Empty S, Empty S, Empty S, Calendar starts at, Bluetooth
- Centre: Empty M, Empty, Empty XL
- Right: Watch battery icon, Empty ×4, Empty S, Empty S, Notification icon stack

```
┌────────────────────────────────────────────────────┐
│ [cloud]             (Empty M)               [batt] │
│ (Empty)                                    (Empty) │
│ (Empty S)                                  (Empty) │
│ (Empty S)                                          │
│ (Empty)                                    (Empty) │
│ (Empty)              (Empty)               (Empty) │
│ (Empty S)                                (Empty S) │
│ (Empty S)                                          │
│ (Empty S)                                (Empty S) │
│ Design review 10:30 (Empty XL)      [Beeper/Gmail] │
│ (Bluetooth, hidden)                                │
└────────────────────────────────────────────────────┘
```

### 2. Pause (1 s)

| Frame | Duration | Time | Content |
|---|---|---|---|
| pause1 | 0.5 s | 09:00 | Corner widgets, default hands (as the opening) |
| pause2 | 0.5 s | 09:00:30 | (hold) |

### 3. Widgets appear (2 s, 2 steps)

Each step fills Empties; the hands stay at the defaults (Extra bold / Default, minute hand runs off the screen).

**Step 1: step1a / step1b (09:01)**

- Appear: temperature, steps, weekday (in the calendar's old row), watch battery %, ISO date, digital time; the
  calendar moves from the bottom left to the right column, above the notification icon stack
- Left: Weather condition icon, Temperature, Empty S, Empty S, Empty, Empty, Empty S, Empty S, Steps, Weekday, Bluetooth
- Centre: ISO date, Empty, Digital time
- Right: Watch battery icon, Watch battery %, Empty ×3, Empty S, Calendar starts at, Notification icon stack

```
┌────────────────────────────────────────────────────┐
│ [cloud]             2026-01-15              [batt] │
│ 18°C                                          63 % │
│ (Empty S)                                  (Empty) │
│ (Empty S)                                          │
│ (Empty)                                    (Empty) │
│ (Empty)              (Empty)               (Empty) │
│ (Empty S)                                (Empty S) │
│ (Empty S)                            Design review │
│ [steps] 2.8k                                 10:30 │
│ Thu                   09:01         [Beeper/Gmail] │
│ (Bluetooth, hidden)                                │
└────────────────────────────────────────────────────┘
```

**Step 2: step2a / step2b (09:02)**

- Appear: temperature lo/hi, rain, total sleep and heart rate (the health widgets rise from the bottom: steps, then sleep, then heart rate), phone battery, EUR/USD
- Left / Centre / Right: the [final layout](#final-layout)

```
┌────────────────────────────────────────────────────┐
│ [cloud]             2026-01-15              [batt] │
│ 18°C                                          63 % │
│ 9/17°C                                       Phone │
│ 0 mm/h hi/12h                                 87 % │
│ (Empty)                                    (Empty) │
│ (Empty)              (Empty)               (Empty) │
│ [heart] 64                                    1.04 │
│ [sleep] 7.4                          Design review │
│ [steps] 2.8k                                 10:30 │
│ Thu                   09:02         [Beeper/Gmail] │
│ (Bluetooth, hidden)                                │
└────────────────────────────────────────────────────┘
```

### 4. Units and hand preset (2 s)

| Frame | Duration | Time | Content |
|---|---|---|---|
| no-units | 0.5 s | 09:03 | Units hidden (identifier None) on: temperature, temperature lo/hi, rain, heart rate, sleep, steps, watch battery %, phone battery, EUR/USD; hands change to Normal / Short (hour width 50 %, minute width 45 %, hour length 70 %, minute length 80 %), finite minute hand |
| no-units2 | 0.5 s | 09:03:30 | (hold) |
| units | 0.5 s | 09:04 | Units back (the hands stay Normal / Short for the rest of the GIF) |
| units2 | 0.5 s | 09:04:30 | (hold) |

### 5. Alarms (3 s, 3 steps)

| Frame | Duration | Time | Content |
|---|---|---|---|
| alarm1a | 0.5 s | 09:05 | Watch and phone battery alarms on; watch battery drops to 8 %, phone battery to 15 %; Bluetooth disconnects → both battery % widgets highlighted, Bluetooth "Off" + rune replaces the weekday, highlighted |
| alarm1b | 0.5 s | 09:05:30 | (hold) |
| alarm2a | 0.5 s | 09:06 | Rain rate 1.4 mm/h 3 h ahead → rain widget highlighted, red border around the screen |
| alarm2b | 0.5 s | 09:06:30 | (hold) |
| alarm3a | 0.5 s | 09:07 | Bluetooth reconnects, watch battery back to 63 %, phone battery to 87 %, rain 0 → everything clears |
| alarm3b | 0.5 s | 09:07:30 | (hold) |

### 6. Colours (5 s)

The clock moves on one minute in every colour frame.

| Frame | Duration | Time | Time colour / background |
|---|---|---|---|
| color1 | 1 s | 09:08 | navy `0x000055` on light yellow `0xFFFFAA` |
| color2 | 1 s | 09:09 | green `0x55FF55` on black |
| color3 | 1 s | 09:10 | orange `0xFFAA00` on navy `0x000055` |
| color4 | 2 s | 09:11 | white on dark red `0xAA0000` |

## Stills

Frames copied as the README / app store stills (`screenshots/readme/NN-<name>.png`, numbered from 02):

| Still | From frame |
|---|---|
| 02-little-widgets | step1b |
| 03-many-widgets | units |
| 04-alarms | alarm2b |
| 05-night | color3 |

## Widget catalogue

The widget names used above. In `scripts/gif_lists.js` tokens, for reference.

| Name | Token | What it is |
|---|---|---|
| Empty | `e`, `e/3` … | Empty slot; `/F` = the font of the widget that will replace it |
| Weather condition icon | `cond` | Weather plugin, condition, icon only, 2XL Leco 36 (the default) |
| Temperature | `temp` | Weather plugin, temperature, unit shown |
| Temperature lo/hi | `hilo` (new) | Weather plugin, Reading 1 low, Reading 2 high, S Gothic, unit shown |
| Rain hi/12 h | `rain` | Weather statistic: hi of the hourly precipitation rate over 12 h, S Gothic, unit shown |
| Steps | `steps/3` | Native steps, S Gothic, icon |
| Total sleep | `sleep/3` (new) | Native total sleep hours, S Gothic, icon |
| Heart rate | `hr/3` | Native heart rate, S Gothic, icon |
| Weekday | `wd` | DATE weekday alone ("Thu"), column default font |
| Bluetooth | `bt` | Bluetooth value + icon; default alarm (replaces the row above while off) |
| ISO date | `iso` | DATE yyyy-mm-dd, M Gothic |
| Digital time | `dig` | TIME digital, XL Bitham |
| Watch battery icon | `batic` | Battery, icon only, 2XL Leco 36 (the default) |
| Watch battery % | `bat` | Battery %, unit |
| Phone battery % | `phone` | Phone plugin battery level, unit, "Phone" category header (3XS Gothic) |
| EUR/USD | `eur` | Currency Rates plugin, rate, S Gothic, unit |
| Calendar starts at | `cal` | Calendar plugin, first event's start time, S Gothic, event-name header |
| Notification icon stack | `stack` | Notifications plugin, app-icon stack, icon only |

Suffixes in tokens: `:n` no unit / icon, `:u` unit, `:i` icon, `:o` icon only, `/F` font number, `+alarm` the GIF alarm.
