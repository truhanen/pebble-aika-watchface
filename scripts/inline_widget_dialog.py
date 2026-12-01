#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# Copies the BEGIN/END dialog block of src/ts/config_widget_dialog.ts (the canonical copy)
# into widgetListInitialize() in src/ts/config_widget_list.ts: `export ` dropped, indented two
# spaces. Run after every edit of the block; tests/config_widget_dialog_sync.test.js fails
# when the copies differ (Clay's toSource() cannot import the module).
import os
import re

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
mod = open(os.path.join(root, 'src/ts/config_widget_dialog.ts')).read()
a = mod.index('// BEGIN dialog')
b = mod.index('// END dialog')
lines = []
for line in mod[a:b].split('\n'):
    line = re.sub(r'^export ', '', line)
    lines.append(('  ' + line) if line.strip() else '')
inline = '\n'.join(lines) + '  // END dialog\n'
path = os.path.join(root, 'src/ts/config_widget_list.ts')
comp = open(path).read()
ca = comp.index('  // BEGIN dialog')
cb = comp.index('  // END dialog') + len('  // END dialog\n')
open(path, 'w').write(comp[:ca] + inline + comp[cb:])
