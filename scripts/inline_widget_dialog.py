#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (c) 2026 Tuukka Ruhanen
# Copies the BEGIN/END blocks of the canonical modules (src/ts/*.ts) into the Clay components that
# need them (Clay's toSource() cannot import): `export ` dropped, indented two spaces. Run after every
# edit of a block; tests/config_widget_dialog_sync.test.js and tests/face_inline_sync.test.js fail when
# the copies differ. Each destination carries a `  // BEGIN name` / `  // END name` pair to fill.
#   dialog       config_widget_dialog.ts -> widgetListInitialize() in config_widget_list.ts
#   header_text  header_text.ts          -> likewise (the header text a face preview shows)
#   face_values  face_values.ts          -> likewise (the dialog's Now line)
#   face_layout, face_values, face_render -> widgetFaceInitialize() in config_widget_face.ts
import os
import re

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')

JOBS = [
    ('config_widget_dialog.ts', 'dialog', 'config_widget_list.ts'),
    ('header_text.ts', 'header_text', 'config_widget_list.ts'),
    ('face_values.ts', 'face_values', 'config_widget_list.ts'),
    ('face_layout.ts', 'face_layout', 'config_widget_face.ts'),
    ('face_values.ts', 'face_values', 'config_widget_face.ts'),
    ('face_render.ts', 'face_render', 'config_widget_face.ts'),
]


def inline(module, name, dest):
    mod = open(os.path.join(root, 'src/ts', module)).read()
    a = mod.index('// BEGIN ' + name)
    b = mod.index('// END ' + name)
    lines = []
    for line in mod[a:b].split('\n'):
        line = re.sub(r'^export ', '', line)
        lines.append(('  ' + line) if line.strip() else '')
    text = '\n'.join(lines) + '  // END ' + name + '\n'
    path = os.path.join(root, 'src/ts', dest)
    comp = open(path).read()
    ca = comp.index('  // BEGIN ' + name)
    cb = comp.index('  // END ' + name) + len('  // END ' + name + '\n')
    open(path, 'w').write(comp[:ca] + text + comp[cb:])


for job in JOBS:
    if os.path.exists(os.path.join(root, 'src/ts', job[2])) and os.path.exists(os.path.join(root, 'src/ts', job[0])):
        inline(*job)
