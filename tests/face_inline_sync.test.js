// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Clay's toSource() cannot import, so the face preview's pure modules are copied into the components that need
// them (scripts/inline_widget_dialog.py: BEGIN/END blocks, `export ` dropped). This fails when someone edited
// only one side, and checks the widgetFace component survives toSource() (no module-scope references).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function block(rel, name) {
  const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  const a = src.indexOf('// BEGIN ' + name);
  const b = src.indexOf('// END ' + name);
  assert.ok(a !== -1 && b > a, 'markers ' + name + ' in ' + rel);
  return src.slice(a, b).split('\n')
    .map((l) => l.trim().replace(/^export /, ''))
    .filter((l) => l !== '');
}

[
  ['face_layout', 'src/ts/face_layout.ts', 'src/ts/config_widget_face.ts', 200],
  ['face_values', 'src/ts/face_values.ts', 'src/ts/config_widget_face.ts', 200],
  ['face_render', 'src/ts/face_render.ts', 'src/ts/config_widget_face.ts', 100],
  ['face_values', 'src/ts/face_values.ts', 'src/ts/config_widget_list.ts', 200],
  ['header_text', 'src/ts/header_text.ts', 'src/ts/config_widget_list.ts', 40],
].forEach(([name, canonical, inlined, minLines]) => {
  test('the ' + name + ' block inlined in ' + path.basename(inlined) + ' is identical to ' + path.basename(canonical), () => {
    const c = block(canonical, name);
    assert.ok(c.length > minLines, 'parsed a real block');
    assert.deepStrictEqual(block(inlined, name), c);
  });
});

test('widgetFace component functions are self-contained (toSource-safe)', () => {
  const comp = require('../src/pkjs/config_widget_face');
  [comp.initialize, comp.manipulator.get, comp.manipulator.set].forEach((fn) => {
    const src = fn.toString();
    assert.ok(!/__spread|__read|__assign|_this|require\(/.test(src), 'no helper/module references');
    // re-evaluated alone, as Clay does: no module scope to lean on
    const again = vm.runInNewContext('(' + src + ')', {});
    assert.strictEqual(typeof again, 'function');
  });
  const init = comp.initialize.toString();
  assert.ok(/flLayoutColumn/.test(init) && /faceValue/.test(init) && /frBuildColumn/.test(init), 'the modules are inlined');
});

test('the header text block of the list matches the module behaviour', () => {
  const { mount } = require('./widget_list_harness');
  const m = mount([{ id: 10, ident: 'icon', font: 31, header: { parts: ['cat', 'name'], font: 0 } }], { config: { face: true, pos: 'left' } });
  const api = m.dom.window.__aikaWl.left;
  assert.strictEqual(api.headerText(api.slots()[0]), 'Health Steps');
});
