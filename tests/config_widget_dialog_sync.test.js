// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// config_widget_list.ts carries a verbatim copy of the BEGIN/END dialog block of
// config_widget_dialog.ts (Clay's toSource() cannot import). scripts/inline_widget_dialog.py
// makes the copy; this fails when someone edited only one side.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

function block(rel) {
  const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  const a = src.indexOf('// BEGIN dialog');
  const b = src.indexOf('// END dialog');
  assert.ok(a !== -1 && b > a, 'markers in ' + rel);
  return src.slice(a, b).split('\n')
    .map((l) => l.trim().replace(/^export /, ''))
    .filter((l) => l !== '');
}

test('the dialog block inlined in config_widget_list.ts is identical to config_widget_dialog.ts', () => {
  const canonical = block('src/ts/config_widget_dialog.ts');
  const inlined = block('src/ts/config_widget_list.ts');
  assert.ok(canonical.length > 200, 'parsed a real block');
  assert.deepStrictEqual(inlined, canonical);
});
