# Overview GIF: frame spec

This file describes the README overview GIF (`screenshots/readme/01-overview@2x.gif`) frame by frame.
Edit it, then ask Claude to regenerate the `GIFFRAMES` block of `scripts/screenshots.sh` (and, for new widget
kinds, `scripts/gif_lists.js` / `scripts/gif_fixtures.py`) from it and re-render.

How to read it:

- 2 fps by default. Every frame moves the watch clock on by 30 s, so one watch minute = one GIF second.
- A column is listed **top to bottom**. Write widgets by their name in the [widget catalogue](#widget-catalogue);
  plain words are fine for something new ("weather high temperature, S Gothic"), Claude will map them.
- A frame only lists what **changes**; everything else stays as in the previous frame.
- "Step" = two frames of 0.5 s (one watch minute): the change shows on the first frame, the second holds it.

## Setup (applies to every frame)

| | |
|---|---|
| Watch | emery (Pebble Time 2), 200 × 228, unframed |
| Date | Thu 2026-01-15 |
| Colours | black on white (Aika defaults) until the colour frames |
| Watch battery | 63 % |
| Steps / heart rate | 4321 / 72 bpm |
| Phone battery | 87 % |
| Weather | Helsinki, partly cloudy, 18 °C; rain rate series dry (0 mm/h) |
| Calendar | "Design review" 10:30–11:30 (Work), "Lunch with Sam" 12:30–13:30 (Personal) |
| Notifications | Beeper ("Alex: Are we still on for 6?"), Gmail ("Build passed") with the real app icons |
| EUR/USD | 1.0432 (Currency Rates plugin, cache seeded) |
| Alarm colours | white on red |

### GIF-only alarms

Not defaults; Signal 1 only, never clearing.

| Widget | Condition | Signals | Placement |
|---|---|---|---|
| Phone battery | < 20 % | Show + Highlight | Always |
| Rain | > 0 mm/h | Show + Highlight + Border | Always |
| Bluetooth (default row) | = Off | Show + Highlight | Replaces the row above |

## Final layout

Every widget the GIF uses. The frames show subsets of it; only these widgets get plugin slots.

| Row | Left | Centre | Right |
|---|---|---|---|
| 1 | Weather condition icon | ISO date (M Gothic) | Watch battery icon |
| 2 | Temperature | Empty | Watch battery % |
| 3 | Rain hi/12 h (S Gothic, alarm) | Digital time (XL Bitham) | Phone battery % ("Phone" header) |
| 4 | Empty | | Empty |
| 5 | Empty | | EUR/USD (S Gothic) |
| 6 | Steps (S Gothic) | | Calendar starts at (S Gothic, event-name header) |
| 7 | Heart rate (S Gothic) | | Notification icon stack |
| 8 | Weekday ("Thu") | | |
| 9 | Bluetooth (value + icon, alarm) | | |

## Frames

Time is the watch time shown on the frame. Total: 17.5 s.

### 1. Opening (4 s)

| Frame | Duration | Time | Content |
|---|---|---|---|
| still | 1 s | 08:00 | Bare face, default hands (Extra bold / Default, minute hand runs off the screen) |
| breath ×60 | 3 s (0.05 s each) | 08:00 → 08:59 | Bare face, one watch minute per frame: the moving clock centre "breathes" over the hour |

### 2. Pause (1 s)

| Frame | Duration | Time | Content |
|---|---|---|---|
| pause1 | 0.5 s | 09:00 | Bare face, default hands |
| pause2 | 0.5 s | 09:00:30 | (hold) |

### 3. Hand presets + widgets appear (3 s, 3 steps)

Each step changes the hands and adds widgets at the same time.

**Step 1: hands1a / hands1b (09:01)**

- Hands: Slim / Tiny (hour width 40 %, minute width 30 %, both lengths 45 %), finite minute hand
- Left: Weather condition icon, Empty ×6, Weekday, Bluetooth
- Centre: (nothing)
- Right: Watch battery icon, Empty ×5, Notification icon stack

**Step 2: hands2a / hands2b (09:02)**

- Hands: Normal / Short (hour width 50 %, minute width 45 %, hour length 70 %, minute length 80 %), finite minute hand
- Left: Weather condition icon, Temperature, Empty ×4, Heart rate, Weekday, Bluetooth
- Centre: ISO date, Empty, Digital time
- Right: Watch battery icon, Watch battery %, Empty, Empty, Calendar starts at, Notification icon stack

**Step 3: hands3a / hands3b (09:03)**

- Hands: Extra bold / Default (all 100 %), minute hand runs off the screen
- Left / Centre / Right: the [final layout](#final-layout)

### 4. Units off and on (2 s)

| Frame | Duration | Time | Content |
|---|---|---|---|
| no-units | 0.5 s | 09:04 | Units hidden (identifier None) on: rain, steps, heart rate, watch battery %, phone battery, EUR/USD |
| no-units2 | 0.5 s | 09:04:30 | (hold) |
| units | 0.5 s | 09:05 | Units back |
| units2 | 0.5 s | 09:05:30 | (hold) |

### 5. Hold (1 s)

| Frame | Duration | Time | Content |
|---|---|---|---|
| alarm0 | 0.5 s | 09:06 | (hold, final layout) |
| alarm0b | 0.5 s | 09:06:30 | (hold) |

### 6. Alarms (3 s, 3 steps)

| Frame | Duration | Time | Content |
|---|---|---|---|
| alarm1a | 0.5 s | 09:07 | Phone battery alarm on; phone battery drops to 15 %; Bluetooth disconnects → phone battery highlighted, Bluetooth "Off" + rune replaces the weekday, highlighted |
| alarm1b | 0.5 s | 09:07:30 | (hold) |
| alarm2a | 0.5 s | 09:08 | Rain rate 1.4 mm/h 3 h ahead → rain widget highlighted, red border around the screen |
| alarm2b | 0.5 s | 09:08:30 | (hold) |
| alarm3a | 0.5 s | 09:09 | Bluetooth reconnects, phone battery back to 87 %, rain 0 → everything clears |
| alarm3b | 0.5 s | 09:09:30 | (hold) |

### 7. Colours (3.5 s)

| Frame | Duration | Time | Time colour / background |
|---|---|---|---|
| color1 | 0.5 s | 09:10 | navy `0x000055` on light yellow `0xFFFFAA` |
| color2 | 0.5 s | 09:10:30 | green `0x55FF55` on black |
| color3 | 0.5 s | 09:11 | orange `0xFFAA00` on navy `0x000055` |
| color4 | 2 s | 09:11:30 | white on dark red `0xAA0000` |

## Stills

Frames copied as the README / app store stills (`screenshots/readme/NN-<name>.png`, numbered from 02):

| Still | From frame |
|---|---|
| 02-little-widgets | hands2b |
| 03-many-widgets | units |
| 04-alarms | alarm2b |
| 05-night | color3 |

## Widget catalogue

The widget names used above. In `scripts/gif_lists.js` tokens, for reference.

| Name | Token | What it is |
|---|---|---|
| Empty | `e` | Empty slot |
| Weather condition icon | `cond` | Weather plugin, condition, icon only |
| Temperature | `temp` | Weather plugin, temperature, value only |
| Rain hi/12 h | `rain` | Weather statistic: hi of the hourly precipitation rate over 12 h, S Gothic, unit shown |
| Steps | `steps/3` | Native steps, S Gothic, icon |
| Heart rate | `hr/3` | Native heart rate, S Gothic, icon |
| Weekday | `wd` | DATE weekday alone ("Thu"), column default font |
| Bluetooth | `bt` | Bluetooth value + icon; default alarm (replaces the row above while off) |
| ISO date | `iso` | DATE yyyy-mm-dd, M Gothic |
| Digital time | `dig` | TIME digital, XL Bitham |
| Watch battery icon | `batic` | Battery, icon only |
| Watch battery % | `bat` | Battery %, unit |
| Phone battery % | `phone` | Phone plugin battery level, unit, "Phone" category header (3XS Gothic) |
| EUR/USD | `eur` | Currency Rates plugin, rate, S Gothic, unit |
| Calendar starts at | `cal` | Calendar plugin, first event's start time, S Gothic, event-name header |
| Notification icon stack | `stack` | Notifications plugin, app-icon stack, icon only |

Suffixes in tokens: `:n` no unit / icon, `:u` unit, `:i` icon, `:o` icon only, `/F` font number, `+alarm` the GIF alarm.
