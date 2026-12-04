#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Tuukka Ruhanen
"""Replaces the emulator phone's localStorage for Aika (the pypkjs dbm.dumb store) with the keys of a JSON file.

  scripts/gif_phone_storage.py KEYS.json [APP-UUID]

The store is Aika's unless a plugin's uuid is given (the finance plugins' caches).

Run it while the emulator is stopped (`pebble kill`: pypkjs would not see the change, and two writers clobber the
index). The next `pebble install --emulator` starts the phone side with exactly these keys (scripts/screenshots.sh
seeds the final layout of the overview GIF this way, scripts/gif_lists.js seed).
"""
import dbm.dumb
import json
import os
import sys

PERSIST = os.path.expanduser('~/Library/Application Support/Pebble SDK')


def main(path, uuid=None):
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    uuid = uuid or json.load(open(os.path.join(root, 'package.json')))['pebble']['uuid']
    base = os.path.join(PERSIST, os.environ.get('PEBBLE_SDK_VERSION', '4.44'), 'emery', 'localstorage')
    os.makedirs(base, exist_ok=True)
    store = dbm.dumb.open(os.path.join(base, uuid), 'c')
    try:
        for k in list(store.keys()):
            del store[k]
        for k, v in json.load(open(path)).items():
            store[k] = v
    finally:
        store.close()


if __name__ == '__main__':
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    main(*sys.argv[1:])
