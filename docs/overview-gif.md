# Overview GIF: frame spec

This file describes the README overview GIF (`screenshots/readme/01-overview@2x.gif`) frame by frame.
Edit it, then ask Claude to regenerate the `GIFFRAMES` block of `scripts/screenshots.sh` (and, for new widget
kinds, `scripts/gif_lists.js` / `scripts/gif_fixtures.py`) from it and re-render.

How to read it:

- A step is one frame of 0.67 s that shows the next watch minute (13:01, 13:02, ...).
- A column is listed **top to bottom**. Write widgets by their name in the [widget catalogue](#widget-catalogue);
  plain words are fine for something new ("weather high temperature, S Gothic"), Claude will map them.
- A frame only lists what **changes**; everything else stays as in the previous frame.
- From step1 on the number of rows in each column is fixed (left 10, centre 3, right 7). A column spaces its rows
  evenly, so a widget that has not appeared yet is held by Empties whose heights add up to the same total: then nothing
  else on the face moves. An Empty's height is its font's digit height, so one tall widget can be held by a
  combination (e.g. the graph and the two Empties below it by a 2XL Bitham, an M Gothic and an ordinary Empty).

## Setup (applies to every frame)

| | |
|---|---|
| Watch | emery (Pebble Time 2), 200 × 228, unframed |
| Date | Thu 2026-01-15 |
| Colours | black on white (Aika defaults) until the colour frames |
| Watch battery | 63 % |
| Steps | 2 870 (shown as "2.8k"; 29 % of the bar's default range 0..10 000), a typical morning |
| Sleep | 7 h 24 min total (shown as "7.4" h), 1 h 36 min restful |
| Phone battery | 87 % |
| Weather | Helsinki, partly cloudy, 14 °C, low 9 °C / high 17 °C; rain rate series a light drizzle, 0.2–0.8 mm/h varying hour by hour |
| Calendar | "Lunch" 13:30–14:00 (Personal), "Meeting" 14:30–15:30 (Work) |
| Notifications | Gmail ("Build passed"), Beeper ("Alex: Are we still on for 6?") and Slack ("Sam: Lunch at 13:30?") with the real app icons; they arrive and are dismissed as listed in [Notifications](#notifications) |
| Alarm colours | white on red |

### GIF-only alarms

Not defaults; Signal 1 only, never clearing.

| Widget | Condition | Signals | Placement |
|---|---|---|---|
| Watch battery % | < 10 % | Show + Highlight | Always |
| Phone battery | < 20 % | Show + Highlight | Always |
| Rain graph | Highest of the 12 h > 2 mm/h | Show + Highlight + Border | Always |
| Bluetooth (in a First group with the weekday) | = Off | Show + Highlight | Takes the weekday's place while off |

### Notifications

The icon stack from each frame on, newest first (left). The last state is the first one again, so the loop has no jump.

| From frame | Time | Icons |
|---|---|---|
| still | 12:00 | Gmail |
| breath30 | 12:30 | Beeper, Gmail |
| step2 | 13:02 | Slack, Beeper, Gmail |
| alarm1 | 13:05 | Slack, Beeper |
| alarm3 | 13:07 | Slack |
| color2 | 13:09 | Gmail, Slack |
| color4 | 13:11 | Gmail |

## Final layout

Every widget the GIF uses. The frames show subsets of it; only these widgets get plugin slots.

| Row | Left | Centre | Right |
|---|---|---|---|
| 1 | Weather condition icon (2XL Leco 36) | ISO date (M Gothic) | Watch battery icon (2XL Leco 36) |
| 2 | Temperature (unit shown) | Empty | Watch battery % (alarm) |
| 3 | Temperature lo/hi (S Gothic) | Digital time (XL Bitham) | Phone battery % ("Phone" header) |
| 4 | Rain graph, next 12 h (alarm) | | Empty |
| 5 | Empty | | Empty |
| 6 | Empty | | Calendar stack: 1st and 2nd event's starts at (S Gothic, event-name headers) |
| 7 | Total sleep (S Gothic) | | Notification icon stack |
| 8 | Steps (S Gothic) | | |
| 9 | Steps bar (horizontal) | | |
| 10 | Weekday ("Thu") / Bluetooth (First group) | | |

## Frames

Time is the watch time shown on the frame. Total: 13.4 s.

The face sketches are approximate (positions, not pixels). Every row is written out: `(Empty)` is an Empty in the
column's default font, `(Empty S)` / `(Empty M)` / `(Empty XL)` an Empty in S Gothic / M Gothic / XL Bitham, holding the
place of the widget that appears there later. The last left row shows the weekday while Bluetooth is connected.

### 1. Opening (4 s)

The four corner widgets are on the face from the first frame.

| Frame | Duration | Time | Content |
|---|---|---|---|
| still | 1 s | 12:00 | Corner widgets, default hands (Extra bold / Default, minute hand runs off the screen) |
| breath ×60 | 3 s (0.05 s each) | 12:00 → 12:59 | Same, one watch minute per frame: the moving clock centre "breathes" over the hour |

- Left: Weather condition icon, Empty, Empty S, Empty 2XL Leco, Empty, Empty, Empty S, Empty S, Empty S, Calendar starts at
- Centre: Empty M, Empty, Empty XL
- Right: Watch battery icon, Empty ×5, Notification icon stack

```
┌────────────────────────────────────────────────────┐
│ [cloud]             (Empty M)               [batt] │
│ (Empty)                                    (Empty) │
│ (Empty S)                                  (Empty) │
│ (Empty 2XL)                                (Empty) │
│ (Empty)                                    (Empty) │
│ (Empty)              (Empty)               (Empty) │
│ (Empty S)                                          │
│ (Empty S)                                          │
│ (Empty S)                                          │
│ Lunch 13:30         (Empty XL)             [Gmail] │
└────────────────────────────────────────────────────┘
```

### 2. Pause (0.67 s)

| Frame | Duration | Time | Content |
|---|---|---|---|
| pause | 0.67 s | 13:00 | Corner widgets, default hands (as the opening) |

### 3. Widgets appear (1.33 s, 2 steps)

Each step fills Empties; the hands stay at the defaults (Extra bold / Default, minute hand runs off the screen).

**Step 1: step1 (13:01, 0.67 s)**

- Appear: temperature, steps and the steps bar, weekday (in the calendar's old row), watch battery %, ISO date,
  digital time; the calendar moves from the bottom left to the right column, above the notification icon stack
- Left: Weather condition icon, Temperature, Empty S, Empty 2XL Bitham, Empty M Gothic, Empty, Empty S, Steps, Steps bar, Weekday
- Centre: ISO date, Empty, Digital time
- Right: Watch battery icon, Watch battery %, Empty 4XL Leco, Empty 3XL Leco ×2, Calendar starts at, Notification icon stack

```
┌────────────────────────────────────────────────────┐
│ [cloud]             2026-01-15              [batt] │
│ 14°C                                          63 % │
│ (Empty S)                                          │
│ (Empty 2XL B)                        (tall Empties)│
│ (Empty M)                                          │
│ (Empty)              (Empty)                       │
│ (Empty S)                                    Lunch │
│ [steps] 2.8k                                 13:30 │
│ [▬▬▬▭▭▭▭]                                          │
│ Thu                   13:01         [Beeper/Gmail] │
└────────────────────────────────────────────────────┘
```

**Step 2: step2 (13:02, 0.67 s)**

- Appear: temperature lo/hi, rain graph, total sleep, phone battery, the second calendar event (the calendar row
  becomes a Stacked group: "Meeting" takes the old row, "Lunch" moves up above it)
- Left / Centre / Right: the [final layout](#final-layout)

```
┌────────────────────────────────────────────────────┐
│ [cloud]             2026-01-15              [batt] │
│ 14°C                                          63 % │
│ 9/17°C                                       Phone │
│ ┊▁▂▁▂▁┊ mm/h                                 87 % │
│ (Empty)                                      Lunch │
│ (Empty)              (Empty)                 13:30 │
│ [sleep] 7.4                                Meeting │
│ [steps] 2.8k                                 14:30 │
│ [▬▬▬▭▭▭▭]                                          │
│ Thu                 13:02     [Slack/Beeper/Gmail] │
└────────────────────────────────────────────────────┘
```

### 4. Units and hand preset (1.33 s)

| Frame | Duration | Time | Content |
|---|---|---|---|
| no-units | 0.67 s | 13:03 | Units hidden (identifier None) on: temperature, temperature lo/hi, rain graph, sleep, steps, watch battery %, phone battery; hands change to Normal / Short (hour width 50 %, minute width 45 %, hour length 70 %, minute length 80 %), finite minute hand |
| units | 0.67 s | 13:04 | Units back (the hands stay Normal / Short for the rest of the GIF) |

### 5. Alarms (2 s, 3 steps)

| Frame | Duration | Time | Content |
|---|---|---|---|
| alarm1 | 0.67 s | 13:05 | Watch and phone battery alarms on; watch battery drops to 8 %, phone battery to 15 %; Bluetooth disconnects → both battery % widgets highlighted, Bluetooth "Off" + rune takes the weekday's place, highlighted |
| alarm2 | 0.67 s | 13:06 | A shower comes into the rain series: 1.8, 4.2 (3 h ahead), 2.6 mm/h → the value axis grows to 4.2, the graph is highlighted (white curve and ticks with a red outline), red border around the screen |
| alarm3 | 0.67 s | 13:07 | Bluetooth reconnects, watch battery back to 63 %, phone battery to 87 %, drizzle again → everything clears |

### 6. Colours (4 s)

The clock moves on one minute in every colour frame.

| Frame | Duration | Time | Time colour / background |
|---|---|---|---|
| color1 | 0.67 s | 13:08 | navy `0x000055` on light yellow `0xFFFFAA` |
| color2 | 0.67 s | 13:09 | green `0x55FF55` on black |
| color3 | 0.67 s | 13:10 | orange `0xFFAA00` on navy `0x000055` |
| color4 | 2 s | 13:11 | white on dark red `0xAA0000` |

## Stills

Frames copied as the README / app store stills (`screenshots/readme/NN-<name>.png`, numbered from 02):

| Still | From frame |
|---|---|
| 02-little-widgets | pause (the corner widgets alone) |
| 03-many-widgets | units |
| 04-alarms | alarm2 |
| 05-night | color3 |

## Widget catalogue

The widget names used above. In `scripts/gif_lists.js` tokens, for reference.

| Name | Token | What it is |
|---|---|---|
| Empty | `e`, `e/3` … | Empty slot; `/F` = the font of the widget that will replace it |
| Weather condition icon | `cond` | Weather plugin, condition, icon only, 2XL Leco 36 (the default) |
| Temperature | `temp` | Weather plugin, temperature, unit shown |
| Temperature lo/hi | `hilo` (new) | Weather plugin, Reading 1 low, Reading 2 high, S Gothic, unit shown |
| Rain graph | `rain` | Weather hourly precipitation rate as a line graph: next 12 h, 29 px wide, size XL+ 22 (a 27 px high plot), value axis from 0 to at least 3 mm/h with ticks every 1 mm/h (left and right), time ticks every 2 h (bottom), unit beside; its alarm compares the highest of the window |
| Steps | `steps/3` | Native steps, S Gothic, icon |
| Total sleep | `sleep/3` (new) | Native total sleep hours, S Gothic, icon |
| Steps bar | `stepbar` | Native steps as a horizontal plain bar, default size (35 × 11 px) and range (0..10 000), no icon or unit |
| Weekday | `wd` | DATE weekday alone ("Thu"), column default font |
| Weekday / Bluetooth | `wdbt` | First group of the weekday and Bluetooth (value + icon, alarm): Bluetooth shows while it is off |
| ISO date | `iso` | DATE yyyy-mm-dd, M Gothic |
| Digital time | `dig` | TIME digital, XL Bitham |
| Watch battery icon | `batic` | Battery, icon only, 2XL Leco 36 (the default) |
| Watch battery % | `bat` | Battery %, unit |
| Phone battery % | `phone` | Phone plugin battery level, unit, "Phone" category header (3XS Gothic) |
| Calendar starts at | `cal` | Calendar plugin, first event's start time, S Gothic, event-name header |
| Calendar stack | `cals` | Stacked group of the first and second event's starts at (events by position), each with its event-name header |
| Notification icon stack | `stack` | Notifications plugin, app-icon stack, icon only |

Suffixes in tokens: `:n` no unit / icon, `:u` unit, `:i` icon, `:o` icon only, `/F` font number, `+alarm` the GIF alarm.
