#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Tuukka Ruhanen
"""Writes the plugin fixtures file of the overview GIF (scripts/screenshots.sh): the readings the emulator's
phone runtime (pypkjs, PYPKJS_PLUGIN_FIXTURES) serves to Aika instead of a real phone's.

  scripts/gif_fixtures.py OUT.json [--phone-battery N] [--rain MM_PER_H]
  scripts/gif_fixtures.py --plugin-storage DIR     the Currency Rates plugin's cache file (currency.json)

Format: {"<category>/<item>": [instances in the phone app's wire format]} (pypkjs plugins/builtin.py). Bitmaps are
4 bits per pixel (high nibble first), a palette of at most 16 GColor8 bytes (0b11RRGGBB, 0x00 = transparent, last),
both base64. The icons are drawn at 46 x 46, the largest size Aika takes; its phone side trims and area-filters them
to the widget's size. The calendar events are on the GIF's fake date (TestDate 2026-01-15, local time).
"""
import base64
import datetime
import json
import os
import sys

from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ASSETS = os.path.join(ROOT, 'screenshots', 'assets')
SIZE = 46
BLACK, WHITE, CLEAR = 0xC0, 0xFF, 0x00


def encode(width, height, palette, index_at):
    stride = (width + 1) // 2
    pixels = bytearray(stride * height)
    for y in range(height):
        for x in range(width):
            pixels[y * stride + x // 2] |= (index_at(x, y) & 0x0f) << (4 if x % 2 == 0 else 0)
    return {'pixels': base64.b64encode(bytes(pixels)).decode('ascii'),
            'palette': base64.b64encode(bytes(palette)).decode('ascii'), 'width': width, 'height': height}


def gcolor8(r, g, b):
    return 0xC0 | (round(r / 85) << 4) | (round(g / 85) << 2) | round(b / 85)


def app_icon(path):
    """A colour app icon: square-fitted to 46 x 46, at most 15 colours snapped to GColor8 + transparent."""
    src = Image.open(path).convert('RGBA')
    side = max(src.size)
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.paste(src, ((side - src.width) // 2, (side - src.height) // 2))
    small = sq.resize((SIZE, SIZE), Image.LANCZOS)
    alpha = small.getchannel('A').point(lambda a: 255 if a >= 128 else 0)
    rgb = Image.new('RGB', small.size, (255, 255, 255))
    rgb.paste(small.convert('RGB'), mask=alpha)
    q = rgb.quantize(colors=15, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    pal = q.getpalette()
    snapped = []
    for i in range(15):
        c = gcolor8(*pal[3 * i:3 * i + 3])
        if c not in snapped:
            snapped.append(c)
    remap = {}
    for i in range(15):
        c = gcolor8(*pal[3 * i:3 * i + 3])
        remap[i] = snapped.index(c)
    clear = len(snapped)
    palette = snapped + [CLEAR]
    qpx, apx = q.load(), alpha.load()
    return encode(SIZE, SIZE, palette, lambda x, y: clear if apx[x, y] == 0 else remap[qpx[x, y]])


def partly_cloudy():
    """A two-colour weather glyph (black ink, white fill): a sun behind a cloud."""
    k = 8
    im = Image.new('RGBA', (SIZE * k, SIZE * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    ink, fill = (0, 0, 0, 255), (255, 255, 255, 255)

    def circle(cx, cy, r, f):
        d.ellipse([(cx - r) * k, (cy - r) * k, (cx + r) * k, (cy + r) * k], fill=f)
    sx, sy = 31, 15
    import math
    for a in range(0, 360, 45):   # rays
        x0, y0 = sx + 10 * math.cos(math.radians(a)), sy + 10 * math.sin(math.radians(a))
        x1, y1 = sx + 14 * math.cos(math.radians(a)), sy + 14 * math.sin(math.radians(a))
        d.line([x0 * k, y0 * k, x1 * k, y1 * k], fill=ink, width=3 * k)
    circle(sx, sy, 8, ink)
    circle(sx, sy, 5, fill)
    # the cloud: ink outline (r + 2), then white inside, so it hides the sun behind it
    parts = [(14, 30, 8), (24, 26, 10), (34, 31, 7)]
    for cx, cy, r in parts:
        circle(cx, cy, r + 2, ink)
    d.rectangle([(14) * k, (30 - 8 + 8) * k, 34 * k, (38 + 2) * k], fill=ink)
    for cx, cy, r in parts:
        circle(cx, cy, r, fill)
    d.rectangle([14 * k, 31 * k, 34 * k, 38 * k], fill=fill)
    small = im.resize((SIZE, SIZE), Image.LANCZOS)
    px = small.load()

    def index_at(x, y):
        r, g, b, a = px[x, y]
        if a < 128:
            return 2
        return 0 if r < 128 else 1
    return encode(SIZE, SIZE, [BLACK, WHITE, CLEAR], index_at)


def short(text):
    return {'shortText': {'text': text}}


def short_long(text):
    return {'shortText': {'text': text}, 'longText': {'text': text}}


def numeric(value, unit=None, low=None, high=None):
    shape = {'value': float(value)}
    if unit is not None:
        shape['unit'] = unit
    if low is not None:
        shape['min'] = float(low)
    if high is not None:
        shape['max'] = float(high)
    return shape


def event(index, name, starts, ends, calendar, all_day=False):
    def clock(when):
        return 'All day' if all_day else when.strftime('%H:%M')
    return {'instanceId': str(index), 'properties': {
        'name': short_long(name),
        'starts_at': {'shortText': {'text': clock(starts)}, 'longText': {'text': clock(starts)},
                      'timestamp': {'value': int(starts.timestamp())}},
        'ends_at': {'shortText': {'text': clock(ends)}, 'timestamp': {'value': int(ends.timestamp())}},
        'all_day': {'boolean': {'value': all_day}}, 'calendar': short(calendar)}}


def notification(instance_id, name, body, app, icon):
    return {'instanceId': instance_id, 'properties': {
        'name': short_long(name), 'body': short_long(body), 'app': short(app), 'app_icon': {'image': icon}}}


def fixtures(phone_battery, rain=0.0):
    day = datetime.datetime(2026, 1, 15).astimezone()
    at = lambda h, m: day.replace(hour=h, minute=m)
    one_h = datetime.timedelta(hours=1)
    glyph = partly_cloudy()
    condition = {'shortText': {'text': 'Partly cloudy'}, 'longText': {'text': 'Partly cloudy, high of 22°C.'},
                 'icon': glyph, 'image': {'placeholder': 'disc', 'color': '#FFAA00', 'glyph': 'cloud'}}
    # the hourly precipitation rate (mm/h) of the next hours, a series the "STAT hi rain 12 h" widget reads: dry, or a
    # shower 3 h ahead (the step containing now counts, so the series starts half an hour ago)
    values = [0.0] * 14
    values[3] = rain
    rain_series = {'series': {'start': int(datetime.datetime.now().timestamp()) - 1800, 'stepSec': 3600,
                              'numericValue': {'values': values, 'unit': 'mm/h'}}}
    temp = {'shortText': {'text': '18°C'}, 'longText': {'text': '18°C'}, 'numericValue': numeric(18, '°C')}
    return {
        'weather/location': [{'instanceId': 'home', 'properties': {
            'name': short('Helsinki'), 'temperature': temp, 'condition': condition,
            'high': {'shortText': {'text': '22\u00b0C'}, 'longText': {'text': '22\u00b0C'}, 'numericValue': numeric(22, '\u00b0C')},
            'hourly_precipitation_amount': rain_series,
            'low': {'shortText': {'text': '11\u00b0C'}, 'longText': {'text': '11\u00b0C'}, 'numericValue': numeric(11, '\u00b0C')},
            'condition_code': {'longText': {'text': 'partly_cloudy'}}}}],
        'phone/phone_state': [{'instanceId': 'phone', 'properties': {
            'battery_level': {'numericValue': numeric(phone_battery, '%', 0, 100),
                              'shortText': {'text': '%d%%' % phone_battery}}}}],
        'calendar/event': [
            event(0, 'Design review', at(10, 30), at(11, 30), 'Work'),
            event(1, 'Lunch with Sam', at(12, 30), at(13, 30), 'Personal')],
        'notifications/notification': [
            notification('0|com.beeper|1|null|10234', 'Alex', 'Are we still on for 6?', 'Beeper',
                         app_icon(os.path.join(ASSETS, 'beeper.png'))),
            notification('0|com.google.android.gm|7|null|10301', 'Build passed', 'main is green again.', 'Gmail',
                         app_icon(os.path.join(ASSETS, 'gmail.png')))],
    }


def plugin_storage(directory):
    """The localStorage of the separately installed Currency Rates plugin (it fetches from the internet; a cache dated
    a day ahead is always fresh to it, so the GIF shows this fixed rate). scripts/gif_phone_storage.py loads the file."""
    ahead = int((datetime.datetime.now().timestamp() + 86400) * 1000)
    with open(os.path.join(directory, 'currency.json'), 'w') as f:
        json.dump({'cur_rates_v1': json.dumps({'EUR': {'at': ahead, 'rates': {'USD': 1.0432, 'EUR': 1}}})}, f)


def main(argv):
    out, battery, rain = None, 87, 0.0
    i = 1
    while i < len(argv):
        if argv[i] == '--plugin-storage':
            plugin_storage(argv[i + 1]); i += 2; continue
        if argv[i] == '--phone-battery':
            battery = int(argv[i + 1]); i += 2
        elif argv[i] == '--rain':
            rain = float(argv[i + 1]); i += 2
        else:
            out = argv[i]; i += 1
    if out is None:
        return
    tmp = out + '.tmp'
    with open(tmp, 'w') as f:   # written whole, then moved: pypkjs reloads on any change of the file
        json.dump(fixtures(battery, rain), f)
    os.replace(tmp, out)


if __name__ == '__main__':
    main(sys.argv)
