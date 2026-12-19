#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
#
# Compiles and runs every host-side C test (tests/test_*.c) with plain gcc against
# the pure modules under test -- no Pebble SDK, no emulator. Run via `npm run test:c`
# (and so by `npm test`, which chains it after the node --test suite), so these
# actually re-run on every change instead of only being compiled by hand, which is
# how all 12 of them were run before this script existed.
#
# Must be invoked with the package root as the working directory (true for `npm run`);
# the cd below makes it work standalone too. The -I and source paths match the gcc
# invocations documented in each test file's header comment.
set -euo pipefail

cd "$(dirname "$0")/.."

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

run_one() {
  local name="$1"; shift
  echo "--- $name ---"
  gcc -std=c11 -Wall -I src/c -o "$tmp/$name" "$@"
  "$tmp/$name"
}

run_one t_widget_list        tests/test_widget_list.c        src/c/widget_list.c
run_one t_alarm_place        tests/test_alarm_place.c        src/c/alarm_place.c src/c/alarm_calc.c
run_one t_night_window       tests/test_night_window_calc.c  src/c/night_window_calc.c
run_one t_night_theme_calc   tests/test_night_theme_calc.c   src/c/night_theme_calc.c
run_one t_warn_border_calc   tests/test_warn_border_calc.c   src/c/warn_border_calc.c
run_one t_poll_state_calc    tests/test_poll_state_calc.c    src/c/poll_state_calc.c
run_one t_clock_face_calc   tests/test_clock_face_calc.c   src/c/clock_face_calc.c -lm
run_one t_widget_layout_calc tests/test_widget_layout_calc.c src/c/widget_layout_calc.c
run_one t_group_layout_calc  tests/test_group_layout_calc.c  src/c/group_layout_calc.c src/c/widget_layout_calc.c
run_one t_shadow_skip_calc  tests/test_shadow_skip_calc.c  src/c/shadow_skip_calc.c src/c/clock_face_calc.c -lm
run_one t_sleep_calc         tests/test_sleep_calc.c         src/c/sleep_calc.c
run_one t_plugin_slots       tests/test_plugin_slots.c       src/c/plugin_slots.c src/c/date_format.c src/c/text_case.c
run_one t_plugin_persist     tests/test_plugin_persist.c     src/c/plugin.c src/c/plugin_slots.c src/c/date_format.c src/c/text_case.c src/c/widget_layout_calc.c -I tests/stubs
run_one t_date_format        tests/test_date_format.c        src/c/date_format.c src/c/plugin_slots.c src/c/text_case.c
run_one t_alarm_calc         tests/test_alarm_calc.c         src/c/alarm_calc.c
run_one t_alarm_list         tests/test_alarm_list.c         src/c/alarm_list.c src/c/alarm_calc.c src/c/widget_list.c
run_one t_alarm_clear        tests/test_alarm_clear.c        src/c/alarm_clear.c
run_one t_alarm_carry        tests/test_alarm_carry.c        src/c/alarm_carry.c src/c/alarm_clear.c
run_one t_header_list        tests/test_header_list.c        src/c/header_list.c src/c/widget_list.c
run_one t_widget_graphic_calc tests/test_widget_graphic_calc.c src/c/widget_graphic_calc.c src/c/widget_layout_calc.c
run_one t_gfx_list            tests/test_gfx_list.c           src/c/gfx_list.c src/c/widget_list.c
run_one t_reveal_list          tests/test_reveal_list.c        src/c/reveal_list.c src/c/widget_list.c
run_one t_unit_list            tests/test_unit_list.c          src/c/unit_list.c src/c/header_list.c src/c/widget_list.c
run_one t_reveal_calc          tests/test_reveal_calc.c        src/c/reveal_calc.c
run_one t_text_case          tests/test_text_case.c          src/c/text_case.c

echo "--- all host C tests passed ---"
