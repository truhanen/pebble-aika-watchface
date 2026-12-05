#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Tuukka Ruhanen
# Regenerates the README / appstore screenshots on the emery emulator: the animated overview
# GIF (screenshots/readme/01-overview.gif, 01-overview@2x.gif) and the stills, which are frames of it
# copied under descriptive names (STILLS below; native 200x228, unframed). The output is
# version-controlled; run it again after a visual change.
#
#   scripts/screenshots.sh            rebuild, render the GIF frames, assemble the GIF and stills
#   scripts/screenshots.sh scene...   only the named scenes (SCENES below; no GIF) to
#                                     screenshots/test/scenes/, e.g. "default"
#   scripts/screenshots.sh --keep scene...   same on an already running TEST_HOOKS emulator:
#                                     no build, no fresh start, nothing stopped (tuning)
# GIF frames are saved to screenshots/gif_frames/ (gitignored). --gif-only (make overview_gif) is
# the same as no arguments. GIF_FRAMES_ONLY=1 stops after the frames (no GIF, no stills).
#
# Needs: pebble-tool, ImageMagick (magick), python3.
# The screenshots come from a TEST_HOOKS build (fixed time/date/battery/health data over
# AppMessage) with ROTATION_FAKE_SECONDS=0 (rotating groups show their first member).
# The script rebuilds a plain `pebble build` at the end, so build/ is a release build.
#
# ---------------------------------------------------------------------------------
# Scene definitions
# ---------------------------------------------------------------------------------
# Every scene = the DEFAULTS lines, then the scene's own lines (later wins). Lines:
#   caption TEXT          one-line description (keep README.md's gallery captions in sync)
#   time HHMM             fixed clock time (TestTime); hands at 10:10 cover nothing
#   date YYYYMMDD         fixed calendar date (TestDate)
#   battery N             battery percent (1000+N = charging)
#   steps N | hr N        step count / heart rate
#   sleep TOTAL DEEP      minutes slept / minutes of it restful
#   int Key=V ...         any integer AppMessage key (emu.sh int), e.g. SettingLanguageID
#   alarms HEX            raw WidgetAlarms bytes (7-byte records); send AFTER the lists of the scene
#   left|right|center LIST   widget list of a column, space separated slots:
#                           ID[/FONT][:i|u|n|o]   i = icon, u = unit, n = no identifier,
#                           o = icon only (any widget with an icon beside a value:
#                           2, 7..10, 12, 20..22, 24, 25, 40..44; `weather_icon` = `weather:o`, bytes 7 + bit 7; `bat_icon` = `battery:o`, bytes 2 + bit 7);
#                           ID is a number or an alias (see ALIASES in the python helper)
#                           FONT 0..16 (docs/widget_contract.md), default = the position's font
#                           rG<code>=SLOT,SLOT,...  rotating group, <code> 0..5 =
#                           5/10/30/60/120/300 s (the first member is shown)
#                           `A B | C D` = group A B at the top, C D at the bottom, `empty`
#                           spacers added automatically (autopad in the python helper)
#   rain A B C D E        (no-op: the built-in rain widgets were removed; see the TODO in the python helper)
#   colors 0xFG 0xBG      time colour and background colour (SettingColorTime/BG)
#   delay CS              overview GIF frames only: frame delay in 1/100 s
#   clock HHMM            overview GIF frames only: this frame shows HH:MM:00 and the running
#                         fake clock restarts from there (see the GIF section below)
#   night                 night window active now (custom window around the real hour)
SCENES=$(cat <<'EOF'
defaults
time 1010
date 20260115
battery 63
steps 4321
hr 72
# no data poll during a run (it fires on real time and overwrites the pinned data)
int SettingPollIntervalMin=240
int SettingLanguageID=0 SettingDecimalSep=46
int SettingColorTime=0 SettingColorBG=16777215
int SettingNightRotationMode=0 SettingNightColors=0 SettingNightSlowRotation=0
left
right
center
rain 0 0 0 0 0

scene default
caption Default layout: weather and battery on the left, steps and heart rate on the right
left weather bat
right steps hr

scene three-columns
caption All three columns: widgets on both edges plus a centre column
left weather date_wkday_dd
right bat uv
center date_iso/2:n

scene mixed-fonts
caption Mixed fonts: small edge fonts with a large centre value
left weather/1 steps/1
right bat/1 hr/1
center steps/16:n

scene unit-vs-icon
caption Identifier modes: icon (top), unit (middle) and none (bottom) for the same widgets
left weather:i weather:u weather:n
right steps:i steps:u steps:n

scene weather
caption Weather: max rain in the next 3 h (mm/h) and forecast low/high
left rain3:i rain3:u forecast
right uv
rain 40 140 140 140 140

scene dark-theme
caption Dark theme with custom colours
int SettingColorTime=5570390 SettingColorBG=0
left weather steps
right bat hr

scene light-theme
caption Light theme with a navy clock on cream
int SettingColorTime=85 SettingColorBG=16777130
left weather steps
right bat hr

scene night
caption Night mode: the night palette applies in the configured night window
int SettingNightRotationMode=2 SettingNightColors=1 SettingNightBgColor=0 SettingNightFgColor=16733525
time 2310
left weather steps
right bat hr
night

scene battery-warning
caption Battery alarm: a coloured border when the charge drops to 20 % or below
battery 12
int SettingAlarmBgColor=16711680 SettingAlarmFgColor=16777215
left weather steps
right bat hr
# right list slot 0 (battery %), `<= 20`, border; sent after the lists (a list message without alarms clears them)
alarms 020021204e0000
EOF
)

# ---------------------------------------------------------------------------------
# Overview GIF (2.0): a 1 s still of the bare face, then one "breath" (a round of bare-face minute frames,
# see `breath` below, 3 s: with the 1 s still the opening is 4 s), then the hand width / length presets on the bare face, then one layout built up frame
# by frame (independent of the scenes above) with the phone's plugin widgets, its alarms and a colour cycle, at 2 fps
# (the last frame is held for 2 s). Every frame advances the fake clock (TestTime/TestSeconds) by GIF_TICK s, so one
# watch minute is one GIF second. The `clock HHMM` line of a frame sets the clock to HH:MM:00 and restarts the
# running clock from there; without it the clock runs on (it starts at 09:00:00). The first frame applies the defaults
# above and the gifdefaults; later frames send only what they list; gifeach lines are re-sent in every frame.
# `delay CS` is the frame delay in 1/100 s. `breath HHMM N CS` expands to N frames (the layout of the frame before), frame i showing
# HHMM + i minutes at :00 s with its own `clock`; together they last exactly CS centiseconds (whole-cs delays).
# The watch's moving clock centre makes the face "breathe" over the hour: 08:00 -> 09:00 is one full breath.
#
# The widgets are the phone's own: the emulator's phone runtime (pypkjs) serves the built-in plugins from a fixtures
# file (scripts/gif_fixtures.py; PYPKJS_PLUGIN_FIXTURES, reloaded within ~1 s of a change), and Aika's phone side
# (the real src/ts code, running in pypkjs) fetches them (the EUR/USD widget comes from the separately installed
# Currency Rates plugin, whose cache is seeded with a fixed rate) and sends the values and icons to the watch. The script seeds
# the phone's localStorage with the final layout (fullleft/fullright/fullcenter: gif_lists.js seed + gif_phone_storage.py)
# so the plugin slots are allocated once; the frames' layouts (pleft/pright/pcenter) are then sent to the watch as
# the same bytes the phone would send (gif_lists.js lists: lists, alarms, headers), allocated against that final layout.
# Extra GIF lines:
#   fullleft|fullright|fullcenter LIST   the final layout (gifdefaults only; tokens: see scripts/gif_lists.js)
#   pleft|pright|pcenter LIST            this frame's layout of a column (kept until changed; all three are re-sent
#                                        when any changes). Tokens top to bottom, e.g. `cond temp e e cal bt`
#   hands HW MW HL ML OFF                Hour / Minute hand width % and length %, minute hand runs off the screen 0/1
#   phonebattery N                       the Phone plugin's battery level (rewrites the fixtures file)
#   rainrate MM                          the weather fixture's rain rate (mm/h) 3 h ahead (the rain widget's hi over 12 h)
#   poll                                 the watch asks the phone for its plugin data now (TestPoll), after the layout
#   bt 0|1                               Bluetooth disconnected / connected (TestBt; `pebble emu-bt-connection` raises
#                                        no connection event in this emulator)
# README / appstore stills: "<GIF frame name> <still name>", copied to
# screenshots/readme/NN-<still name>.png, numbered from 02 in this order (01 is the GIF).
STILLS="step1b little-widgets
units many-widgets
alarm2b alarms
color3 night"

# A pause on the bare face (default hands) before the steps; each appearance step is one watch minute (two frames) and
# the widgets appear on the minute boundaries too (the first frame of a step), a few per step.
#
# The alarms of the GIF (not defaults; Signal 1 only, never clearing; gif_lists.js `+alarm`): Phone battery < 20 % = Show +
# Highlight (the watch battery % likewise at < 10 %), rain > 0 = Show + Highlight + Border. Bluetooth is the default row (Replaces above, Show + Highlight). Steps:
# phone battery 15 % and Bluetooth off, then the rain rises (the border shows), then everything clears.
GIFFRAMES=$(cat <<'EOF'
gifdefaults
fullleft cond temp hilo rain+alarm e e hr/3 sleep/3 steps/3 wd bt
fullright batic bat+alarm phone e e eur cal stack
fullcenter iso e dig
steps 2870
hr 64
sleep 444 96
int SettingHourWidthPct=100 SettingMinuteWidthPct=100 SettingHourLengthPct=100 SettingMinuteLengthPct=100 SettingMinuteOffscreen=1
gifeach
rain 0 0 0 0 40
frame still
delay 100
clock 0800
pleft cond e e/3 e/3 e e e/3 e/3 e/3 cal bt
pright batic e e e e e/3 e/3 stack
pcenter e/5 e e/7
breath 0800 60 300

frame pause1
delay 50
clock 0900
frame pause2
delay 50

frame step1a
delay 50
pleft cond temp e/3 e/3 e e hr/3 e/3 steps/3 wd bt
pright batic bat+alarm e e e e/3 cal stack
pcenter iso e dig

frame step1b
delay 50

frame step2a
delay 50
pleft cond temp hilo rain+alarm e e hr/3 sleep/3 steps/3 wd bt
pright batic bat+alarm phone e e eur cal stack

frame step2b
delay 50

frame no-units
delay 50
hands 50 45 70 80 0
pleft cond temp:n hilo:n rain:n+alarm e e hr/3:n sleep/3:n steps/3:n wd bt
pright batic bat:n+alarm phone:n e e eur:n cal stack
frame no-units2
delay 50

frame units
delay 50
pleft cond temp hilo rain+alarm e e hr/3 sleep/3 steps/3 wd bt
pright batic bat+alarm phone e e eur cal stack
frame units2
delay 50

frame alarm1a
delay 50
pright batic bat+alarm phone+alarm e e eur cal stack
battery 8
phonebattery 15
bt 0
poll
frame alarm1b
delay 50

frame alarm2a
delay 50
rainrate 1.4
poll
frame alarm2b
delay 50

frame alarm3a
delay 50
bt 1
battery 63
phonebattery 87
rainrate 0
poll
frame alarm3b
delay 50

frame color1
clock 0908
delay 100
colors 0x000055 0xFFFFAA
frame color2
clock 0909
delay 100
colors 0x55FF55 0x000000
frame color3
clock 0910
delay 100
colors 0xFFAA00 0x000055
frame color4
clock 0911
delay 200
colors 0xFFFFFF 0xAA0000
EOF
)

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
OUT="$ROOT/screenshots/readme"
EMU="$ROOT/scripts/emu.sh"
SHOTS="$ROOT/screenshots/test"
GIF_TICK=30   # fake-clock seconds per overview frame (2 fps: one watch minute per GIF second)

want_gif=1
keep=0
only=()
for a in "$@"; do
  case "$a" in
    --gif-only) ;;
    --keep) keep=1 ;;
    -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
    *) only+=("$a"); want_gif=0 ;;
  esac
done

die() { echo "screenshots.sh: $*" >&2; exit 1; }
for tool in pebble magick python3; do
  command -v "$tool" >/dev/null || die "missing tool: $tool"
done

cleanup() {
  [ $keep = 1 ] && return 0
  pebble kill >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'die "failed at line $LINENO (see output above)"' ERR

# Widget list text -> hex payload (docs/widget_contract.md, same bytes as
# src/ts/widget_list_payload.ts produces).
list_hex() {
  python3 -I - "$@" <<'PY'
import sys
ALIASES = {
  'empty': 0, 'battery': 2, 'bat': 2, 'altclock': 3, 'seconds': 5, 'week': 6,
  'weather': 7, 'forecast': 8, 'sleep': 9, 'steps': 10, 'beats': 11, 'hr': 12,
  'uv': 13, 'distance': 21,
  'date_d_m': 26, 'date_dd_mm': 27, 'date_wkday_dd': 30,
  'date_wkday_d_m': 31, 'date_wkday': 32, 'date_dd_mon': 33, 'date_iso': 34,
  'digital': 35, 'bat_icon': 2, 'weather_icon': 7, 'bt_icon': 38,
  'sleep_bar': 25, 'deep': 20, 'sleep_deep': 24,
  'rain1': 40, 'rain3': 41, 'rain6': 42, 'rain9': 43, 'rain12': 44,
}
ICONLY = (2, 7, 8, 9, 10, 12, 20, 21, 24, 25, 40, 41, 42, 43, 44)   # widget_list.c WidgetList_iconOnlyId
def member(tok):
  ident = 0
  if ':' in tok:
    tok, m = tok.split(':')
    ident = {'i': 0, 'u': 0x40, 'n': 0x20, 'o': 0x80}[m]
  font = 31
  if '/' in tok:
    tok, f = tok.split('/')
    font = int(f)
  wid = ALIASES[tok] if tok in ALIASES else int(tok)
  if tok in ('weather_icon', 'bat_icon'): ident = 0x80   # WEATHER condition / BATTERY percentage, icon only (the old widgets 37 / 36)
  if wid == 37: wid, ident = 7, 0x80       # legacy ids: the merged widgets in icon-only mode
  if wid == 36: wid, ident = 2, 0x80
  if ident == 0x80 and wid not in ICONLY: sys.exit('icon only (:o) needs a widget with an icon beside a value, not %s' % tok)
  return [wid, font | ident]
# --- autopad: "A B | C D" = group A B at the top, group C D at the bottom, `empty` spacers
# in between so the slack is ~0 (min gap 5 px). A Python port of the watch's slot heights
# (src/c/widget_layout_calc.c: wl_item_height); the table below knows the widgets used.
DIGIT_H = [9, 9, 11, 14, 15, 18, 14, 21, 20, 18, 22, 30, 25, 27, 29, 42, 42]   # widget_font_metrics.h
CAP_H = [9, 9, 11, 14, 15, 18, 14, 21, 20, 18, 23, 29, 25, 27, 29, 42, 42]
X_TOP = [7, 7, 10, 13, 10, 14, 6, 14, 13, 8, 9, 19, 11, 11, 13, 18, 18]
CAP_TOP = [5, 5, 7, 10, 6, 10, 6, 9, 8, 8, 9, 13, 11, 11, 13, 18, 18]
BASE = [14, 14, 18, 24, 21, 28, 20, 30, 28, 26, 32, 42, 36, 38, 42, 60, 60]
DIGIT_TOP = [5, 5, 7, 10, 6, 10, 6, 9, 8, 8, 10, 12, 11, 11, 13, 18, 18]
DESC_BOTTOM = [16, 16, 21, 28, 25, 32, 20, 35, 35, 26, 32, 49, 36, 38, 42, 60, 60]
# (a native widget's icon is as high as the font's digit ink height, clamped 12..46: wl_native_icon_h)
# id: (has value, graphical icon, unit label or None)
INFO = {0: (0, 0, None), 2: (1, 1, '%'), 3: (1, 0, None), 5: (1, 0, None), 6: (1, 0, 'Wk'),
        7: (1, 1, '\u00b0C'), 8: (1, 1, '\u00b0C'), 9: (1, 1, 'h'), 10: (1, 1, 'steps'),
        11: (1, 0, None), 12: (1, 1, 'bpm'), 13: (1, 0, 'UVI'), 14: (1, 0, 'c/kWh'),
        18: (1, 0, 'c/kWh'), 19: (1, 0, 'c/kWh'), 20: (1, 1, 'h'), 21: (1, 1, 'km'),
        22: (1, 1, 'd'), 24: (1, 1, 'h'), 25: (1, 1, 'h'),
        35: (1, 0, None), 38: (0, 1, None),
        40: (1, 1, 'mm/h'), 41: (1, 1, 'hi mm/3 h'), 42: (1, 1, 'hi mm/6 h'),
        43: (1, 1, 'hi mm/9 h'), 44: (1, 1, 'hi mm/12 h')}
for w in range(26, 35): INFO[w] = (1, 0, None)
def center_offset(outer, inner):
  d = outer - inner
  return d // 2 if d >= 0 else -((-d + 1) // 2)
def height(wid, font, ident):
  if wid not in INFO: sys.exit('autopad: no height model for widget %d' % wid)
  value, gfx, unit = (0, 1, None) if ident == 0x80 else INFO[wid]   # icon only: the icon alone, as high as the icon
  if font == 31: font = 5
  ink = DIGIT_H[font] if (value or wid == 0) else 0
  # identifier: unit -> icon -> none, or icon -> unit -> none (docs/widget_contract.md)
  order = {0: ['icon', 'unit'], 0x40: ['unit', 'icon'], 0x20: [], 0x80: ['icon']}[ident]
  mode = next((m for m in order if (m == 'icon' and gfx) or (m == 'unit' and unit)), None)
  if mode is None:
    return ink
  if mode == 'icon':
    ih, inline, udesc = min(46, max(12, DIGIT_H[font])), False, False
  elif '/' in unit and not unit.startswith('/') and not unit.endswith('/'):
    num = unit.split('/')[0]
    short = all(c in 'acemnorsuvwxzgpqy .,-_=+:;~' for c in num)
    trim = max(0, X_TOP[0] - CAP_TOP[0]) if short else 0
    ih, inline, udesc = (CAP_H[0] - trim + 1) + 1 + 1 + CAP_H[0], False, False   # wl_fraction_layout
  else:
    ih, inline, udesc = DIGIT_H[0], True, any(c in 'gjpqy,;()' for c in unit)
  if not ink:
    return ih
  if inline:
    it = (-DIGIT_TOP[font] + BASE[font] - BASE[0] + DIGIT_TOP[0])
  else:
    it = center_offset(ink, ih)
  top, bottom = min(0, it), max(ink, it + ih)
  if inline and udesc:
    bottom = max(bottom, it - DIGIT_TOP[0] + DESC_BOTTOM[0])
  return bottom - top
INNER, GAP = 214, 5
def autopad(top, bottom):
  heights = [height(m[0], m[1] & 31, m[1] & 0xE0 if m[1] & 0x80 else m[1] & 0x60) for m in top + bottom]
  m = len(heights)
  best = None
  from itertools import combinations_with_replacement as cwr
  for k in range(1, 7):
    for combo in cwr(range(15), k):   # fonts 0..14 and 16 (15 duplicates 16)
      combo = tuple(16 if f == 15 else f for f in combo)
      total = sum(heights) + sum(DIGIT_H[f] for f in combo) + GAP * (m + k - 1)
      slack = INNER - total
      if slack >= 0 and (best is None or (slack, k) < best[:2]):
        best = (slack, k, combo)
    if best is not None and best[0] == 0: break
  if best is None: sys.exit('autopad: the group does not fit')
  return [[0, f] for f in best[2]]
groups, cur = [[]], 0
out = []
def emit(mems):
  global out
  for mm in mems: out += mm
for slot in sys.argv[1:]:
  if slot == '|':
    groups.append([]); continue
  if slot.startswith('rG'):
    code, mems = slot[2:].split('=')
    ms = [member(t) for t in mems.split(',')]
    groups[-1].append([255, len(ms), int(code)] + [b for m in ms for b in m])
  else:
    groups[-1].append(member(slot))
if len(groups) == 1:
  for g in groups[0]: out += g
else:
  top, bottom = groups[0], groups[1]
  if any(len(x) != 2 for x in top + bottom): sys.exit('autopad: no rotating groups')
  for g in top: out += g
  if top or bottom: emit(autopad(top, bottom))
  for g in bottom: out += g
print(bytes(out).hex())
PY
}

send_int()   { "$EMU" int "$@"; }
send_bytes() { "$EMU" bytes "$@"; }

# Apply one scene line (see the syntax at the top).
apply_line() {
  local kw=${1%% *} rest=""
  [ "$1" = "$kw" ] || rest=${1#* }
  case "$kw" in
    ''|\#*) ;;   # blank line or comment
    caption) CAPTION=$rest ;;
    time)    send_int TestTime=$((10#$rest)) ;;
    date)    send_int TestDate=$((10#$rest)) ;;
    battery) send_int TestBattery="$rest" ;;
    steps)   send_int TestSteps="$rest" ;;
    hr)      send_int TestHeartRate="$rest" ;;
    alarms)  send_bytes "WidgetAlarms=$rest" ;;   # raw WidgetAlarms hex (docs/widget_contract.md); empty = none
    delay)   FRAME_DELAY=$rest ;;
    clock)   ;;   # handled by the GIF loop before the frame is applied
    colors)  send_int SettingColorTime=$((${rest% *})) SettingColorBG=$((${rest#* })) ;;
    sleep)   send_int TestSleepMin="${rest% *}" TestDeepSleepMin="${rest#* }" ;;
    int)     # shellcheck disable=SC2086
             send_int $rest ;;
    left|right|center)
      local key
      case "$kw" in
        left) key=SettingWidgetList ;; right) key=SettingRightWidgetList ;;
        center) key=SettingCenterWidgetList ;;
      esac
      # An empty list needs a real (empty) value; one Empty slot would reserve height.
      if [ -z "$rest" ]; then send_bytes "$key="; else
        # shellcheck disable=SC2086
        send_bytes "$key=$(list_hex $rest)"
      fi ;;
    rain)
      # The built-in weather and rain widgets are gone (2.0): weather comes from the phone's Weather
      # plugin, so there is no message to pin it with. TODO (phase 7): a PluginData / plugin icon
      # path for the weather scenes; until then the weather / forecast / uv / rain tokens draw nothing.
      : ;;
    fullleft)   FULL_LEFT=$rest ;;     # overview GIF lines (see the GIF section)
    fullright)  FULL_RIGHT=$rest ;;
    fullcenter) FULL_CENTER=$rest ;;
    pleft)      PL=$rest; PDIRTY=1 ;;
    pright)     PR=$rest; PDIRTY=1 ;;
    pcenter)    PC=$rest; PDIRTY=1 ;;
    hands)
      # shellcheck disable=SC2086
      set -- $rest
      send_int SettingHourWidthPct="$1" SettingMinuteWidthPct="$2" SettingHourLengthPct="$3" \
        SettingMinuteLengthPct="$4" SettingMinuteOffscreen="$5" ;;
    phonebattery) PHONE_BATTERY=$rest; write_fixtures ;;
    rainrate)     RAIN_RATE=$rest; write_fixtures ;;
    poll)       PPOLL=1 ;;
    bt)         send_int TestBt="$rest" ;;
    night)
      # The night window follows the watch's REAL hour (not TestTime): a custom window
      # of [hour, hour+2) is active right now whenever the screenshot is taken.
      local h; h=$(date +%-H)
      send_int SettingNightRotationStart="$h" SettingNightRotationEnd=$(((h + 2) % 24)) ;;
    *) die "unknown scene line: $1" ;;
  esac
}

PHONE_BATTERY=87; RAIN_RATE=0
write_fixtures() {
  python3 -I "$ROOT/scripts/gif_fixtures.py" "$FIXTURES" --phone-battery "$PHONE_BATTERY" --rain "$RAIN_RATE"
  sleep 2.5   # pypkjs polls the fixtures file once a second
}

# The GIF's layout (pleft / pright / pcenter) and the pending poll of the frame being applied.
PL=""; PR=""; PC=""; PDIRTY=0; PPOLL=0
FULL_LEFT=""; FULL_RIGHT=""; FULL_CENTER=""
FIXTURES="$SHOTS/gif_fixtures.json"

# Sends the changed layout (lists, alarms and headers as the phone would) and polls if the frame asked to.
flush_frame() {
  if [ $PDIRTY = 1 ]; then
    local out=() l
    while IFS= read -r l; do out+=("$l"); done < <(FULL_LEFT=$FULL_LEFT FULL_RIGHT=$FULL_RIGHT FULL_CENTER=$FULL_CENTER \
      node "$ROOT/scripts/gif_lists.js" lists "$PL" "$PR" "$PC")
    send_bytes "${out[@]}"
    PDIRTY=0
  fi
  if [ $PPOLL = 1 ]; then
    sleep 1; send_int TestPoll=1
    PPOLL=0
  fi
}

# Screenshot once the frame has settled: wait for two identical consecutive captures.
# (AppMessage handling and the redraw are asynchronous; a fixed sleep alone is flaky.)
capture() {
  local dest=$1 i
  sleep 2
  "$EMU" shot _a >/dev/null
  for i in 1 2 3 4 5 6; do
    sleep 1
    "$EMU" shot _b >/dev/null
    if cmp -s "$SHOTS/_a.png" "$SHOTS/_b.png"; then
      cp "$SHOTS/_b.png" "$dest"
      return 0
    fi
    mv "$SHOTS/_b.png" "$SHOTS/_a.png"
  done
  die "screen never settled for $dest"
}

# --- parse the scene data into one command file per scene -------------------------
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"; cleanup' EXIT
names=()
cur=""
while IFS= read -r line; do
  [ -n "$line" ] || continue
  case "$line" in
    defaults) cur="$WORK/defaults" ;;
    scene\ *) names+=("${line#scene }"); cur="$WORK/scene.${line#scene }" ;;
    *) [ -n "$cur" ] || die "scene data: line before any scene"; printf '%s\n' "$line" >>"$cur" ;;
  esac
done <<<"$SCENES"

fnames=()
cur=""
while IFS= read -r line; do
  [ -n "$line" ] || continue
  case "$line" in
    gifdefaults) cur="$WORK/gifdefaults" ;;
    gifeach) cur="$WORK/gifeach" ;;
    frame\ *) fnames+=("${line#frame }"); cur="$WORK/frame.${line#frame }" ;;
    breath\ *)   # breath HHMM N CS: N bare minute frames over CS centiseconds in total
      read -r _ b_hhmm b_n b_cs <<<"$line"
      b_min=$((10#${b_hhmm:0:2} * 60 + 10#${b_hhmm:2:2}))
      for ((b = 0; b < b_n; b++)); do
        bn=$(printf 'breath%02d' $b); fnames+=("$bn")
        m=$(( (b_min + b) % 1440 ))
        printf 'delay %d\nclock %02d%02d\n' $((b_cs * (b + 1) / b_n - b_cs * b / b_n)) \
          $((m / 60)) $((m % 60)) >"$WORK/frame.$bn"
      done
      cur="" ;;
    *) [ -n "$cur" ] || die "frame data: line before any frame"; printf '%s\n' "$line" >>"$cur" ;;
  esac
done <<<"$GIFFRAMES"

selected=()
if [ ${#only[@]} -gt 0 ]; then
  for o in "${only[@]}"; do
    found=0
    for n in "${names[@]}"; do [ "$n" = "$o" ] && found=1; done
    [ $found = 1 ] || die "unknown scene: $o (have: ${names[*]})"
    selected+=("$o")
  done
fi

# --- build + emulator -----------------------------------------------------------------
if [ $keep = 0 ]; then
echo "Building TEST_HOOKS build (ROTATION_FAKE_SECONDS=0)..."
rm -rf build   # defines are not part of waf's change detection; also regenerates message keys
ROTATION_FAKE_SECONDS=0 "$EMU" build
[ -f build/emery/pebble-app.elf ] || die "TEST_HOOKS build failed"
echo "Fresh emulator..."
if [ $want_gif = 1 ]; then
  # The phone side serves the built-in plugins from a fixtures file (pypkjs reads $PYPKJS_PLUGIN_FIXTURES, which
  # pebble-tool passes on when it starts the emulator). The phone's localStorage is seeded with the GIF's final layout
  # between two starts: the first one only creates it (a wiped emulator), the second one's `ready` allocates the
  # plugin slots and sends the layout and the plugin data to the watch.
  export PYPKJS_PLUGIN_FIXTURES="$FIXTURES"
  python3 -I scripts/gif_fixtures.py "$FIXTURES"
  "$EMU" fresh
  sleep 6
  # the separately installed Currency Rates plugin (its repo next to this one; built if needed); it fetches from the
  # internet, so its cache is seeded with a fixed rate below
  for plug in pebble-currency-rates-plugin; do
    pbw="$ROOT/../$plug/build/$plug.pbw"
    [ -f "$pbw" ] || (cd "$ROOT/../$plug" && pebble build >/dev/null 2>&1)
    [ -f "$pbw" ] || die "plugin $plug is not built (../$plug)"
    pebble install --emulator emery --vnc "$pbw" 2>&1 | tail -1
  done
  pebble kill >/dev/null 2>&1 || true
  sleep 2
  python3 -I scripts/gif_fixtures.py --plugin-storage "$WORK"
  python3 -I scripts/gif_phone_storage.py "$WORK/currency.json" 95489308-d60d-4347-b002-c811006eac4b
  FL=$(sed -n 's/^fullleft //p' "$WORK/gifdefaults"); FR=$(sed -n 's/^fullright //p' "$WORK/gifdefaults")
  FC=$(sed -n 's/^fullcenter //p' "$WORK/gifdefaults")
  node scripts/gif_lists.js seed "$FL" "$FR" "$FC" >"$WORK/seed.json"
  python3 -I scripts/gif_phone_storage.py "$WORK/seed.json"
  "$EMU" install
  sleep 20   # the phone's ready, its first plugin fetch and the icon messages
else
  "$EMU" fresh
  sleep 4   # the emulator needs a moment after install before it takes AppMessages
fi
fi

SCENEDIR="$SHOTS/scenes"
mkdir -p "$OUT" "$SCENEDIR"

# Index = position in the full scene list, so a single-scene run keeps its number.
idx=0
for n in "${names[@]}"; do
  idx=$((idx + 1))
  want=0; for s in ${selected[@]+"${selected[@]}"}; do [ "$s" = "$n" ] && want=1; done
  [ $want = 1 ] || continue
  echo "Scene $(printf '%02d' $idx) $n"
  CAPTION=""
  while IFS= read -r l; do apply_line "$l"; done <"$WORK/defaults"
  while IFS= read -r l; do apply_line "$l"; done <"$WORK/scene.$n"
  capture "$SCENEDIR/$(printf '%02d' $idx)-$n.png"
done

# --- overview GIF -------------------------------------------------------------------------
# Frames: GIFFRAMES. The fake clock starts at 09:00:00 and runs GIF_TICK s per frame (frame i
# shows 09:00:00 + i x GIF_TICK s), unless a `clock` line restarts the clock at some frame
# (then: that time + GIF_TICK s per frame since that frame).
if [ $want_gif = 1 ]; then
  GIFDIR="$ROOT/screenshots/gif_frames"; rm -rf "$GIFDIR"; mkdir -p "$GIFDIR"   # gitignored
  [ ${#fnames[@]} -le 99 ] || die "more than 99 GIF frames (two-digit frame numbers)"
  elapsed=0; total=0; base=$((9 * 3600)); fi=0; gifargs=(); gifargs2=()
  for fn in "${fnames[@]}"; do
    # GIF_ONLY_FRAMES="still breath00 ...": render just these frames (a quick check; the others are skipped)
    # (a skipped frame still applies its state lines: layout, hands, battery, bt, colours, clock; sent with the next shown one)
    if [ -n "${GIF_ONLY_FRAMES:-}" ] && [[ " $GIF_ONLY_FRAMES " != *" $fn "* ]]; then
      clk=$(sed -n 's/^clock //p' "$WORK/frame.$fn" | tail -1)
      if [ -n "$clk" ]; then base=$((10#${clk:0:2} * 3600 + 10#${clk:2:2} * 60)); elapsed=0; fi
      while IFS= read -r l; do apply_line "$l"; done <"$WORK/frame.$fn"
      elapsed=$((elapsed + 1)); continue
    fi
    fi=$((fi + 1))
    echo "Frame $(printf '%02d' $fi) $fn"
    # the clock is read before the frame's lines are applied: a `clock` line restarts it here
    clk=$(sed -n 's/^clock //p' "$WORK/frame.$fn" | tail -1)
    if [ -n "$clk" ]; then base=$((10#${clk:0:2} * 3600 + 10#${clk:2:2} * 60)); elapsed=0; fi
    t=$(( (base + elapsed * GIF_TICK) % 86400 ))
    FRAME_DELAY=100
    if [ $fi = 1 ]; then
      while IFS= read -r l; do apply_line "$l"; done <"$WORK/defaults"
      while IFS= read -r l; do apply_line "$l"; done <"$WORK/gifdefaults"
    fi
    # (two test keys in one message make the pebble tool wait for an ack that never comes)
    send_int TestTime=$(( (t / 3600 % 24) * 100 + t / 60 % 60 ))
    send_int TestSeconds=$((t % 60))
    # the emulator's phone side refreshes the weather by itself: pin it in every frame
    while IFS= read -r l; do apply_line "$l"; done <"$WORK/gifeach"
    while IFS= read -r l; do apply_line "$l"; done <"$WORK/frame.$fn"
    flush_frame
    while IFS= read -r l; do apply_line "$l"; done <"$WORK/gifeach"   # again: the phone side may have refreshed meanwhile
    f="$GIFDIR/$(printf '%02d' $fi)-$fn.png"
    capture "$f"
    gifargs+=(-delay "$FRAME_DELAY" "$f")
    elapsed=$((elapsed + 1)); total=$((total + FRAME_DELAY))
  done
  [ -z "${GIF_FRAMES_ONLY:-}" ] || { echo "GIF_FRAMES_ONLY: frames in $GIFDIR"; exit 0; }
  echo "Assembling 01-overview.gif ($fi frames, $((total / 100)).$(printf '%02d' $((total % 100))) s)..."
  # One palette over all frames: the watch is 8-bit colour, so this is lossless.
  magick "$GIFDIR"/[0-9][0-9]-*.png +append -colors 256 -unique-colors "$WORK/palette.png"
  magick -loop 0 "${gifargs[@]}" -dither None -remap "$WORK/palette.png" \
    -layers OptimizePlus "$OUT/01-overview.gif"
  # 2x nearest-neighbour version: crisp when the README shows it larger than 200 px.
  magick -loop 0 "${gifargs[@]}" -filter point -resize 200% -dither None \
    -remap "$WORK/palette.png" -layers OptimizePlus "$OUT/01-overview@2x.gif"
  rm -f "$OUT"/hero*.gif "$OUT"/01-hero*.gif   # earlier names
  ls -l "$OUT"/01-overview*.gif | awk '{print $5, $9}'
  # The stills: chosen GIF frames under descriptive names, numbered in STILLS order.
  rm -f "$OUT"/[0-9][0-9]-*.png
  si=1   # 01 is the GIF
  while read -r frame still; do
    [ -n "$frame" ] || continue
    src=$(ls "$GIFDIR"/[0-9][0-9]-"$frame".png 2>/dev/null | head -1)
    [ -n "$src" ] || die "STILLS: no GIF frame named $frame"
    si=$((si + 1)); dst="$(printf '%02d' $si)-$still.png"
    cp "$src" "$OUT/$dst"
    echo "Still $dst <- $(basename "$src")"
  done <<<"$STILLS"
fi

# --- leave a plain release build ------------------------------------------------------
if [ $keep = 1 ]; then echo "Done (emulator and build left as they are)"; exit 0; fi
pebble kill >/dev/null 2>&1 || true
rm -rf build
pebble build 2>&1 | grep -E "error|finished" | grep -v -E "RWX|format-truncation" || true
echo "Done: $OUT (build/ is a plain release build; emulator stopped)"
