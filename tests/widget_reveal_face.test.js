// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Show units & headers on a shake in the face preview (config_widget_face.ts, face_render.ts): units and headers set to "only on shake"
// are hidden while the global switch is on, a Preview shake toggle draws them, and the layout never moves.
const { test } = require('node:test');
const assert = require('node:assert');
const { SAMPLE_CATALOGUE } = require('./widget_list_harness');

const w = (id, extra) => Object.assign({ id, ident: 'unit', font: 31 }, extra || {});
const hdr = { parts: ['name'], font: 0 };

const fh = require('./face_harness');
const texts = (m) => Array.from(m.svg().querySelectorAll('text')).map((t) => t.textContent);
const hitBoxes = (m) => m.hits().map((h) => ['x', 'y', 'width', 'height'].map((a) => h.getAttribute(a)).join(','));
const SAMPLE = [w(10, { header: hdr, reveal: { unit: true, header: true } }), w(10, { header: hdr })];
const face = (settings, rows) => fh.mount({ catalogue: SAMPLE_CATALOGUE, settings, lists: { left: rows || SAMPLE, right: [], center: [] } });

test('face preview: the switch off draws every unit and header as always (the flags only matter once it is on)', () => {
  const off = face({ SettingRevealOnShake: false });
  const plain = face({ SettingRevealOnShake: false }, [w(10, { header: hdr }), w(10, { header: hdr })]);
  assert.deepStrictEqual(texts(off), texts(plain));
  assert.strictEqual(off.root.querySelector('.wf-shake').style.display, 'none', 'no Preview shake toggle');
  off.close(); plain.close();
});

test('face preview: switch on, the only-on-shake unit and header are not drawn; Preview shake draws them; the layout never moves', () => {
  const m = face({ SettingRevealOnShake: true });
  const plain = face({ SettingRevealOnShake: false });
  const all = texts(plain);
  const hidden = texts(m);
  assert.strictEqual(hidden.length, all.length - 2, 'a header and a unit fewer');
  assert.notStrictEqual(m.root.querySelector('.wf-shake').style.display, 'none');
  const boxes = hitBoxes(m);
  const cb = m.root.querySelector('.wf-shake input');
  cb.checked = true;
  cb.dispatchEvent(new m.win.Event('change', { bubbles: true }));
  assert.deepStrictEqual(texts(m), all, 'the shake shows everything');
  assert.deepStrictEqual(hitBoxes(m), boxes, 'the tap areas (the geometry) are the same');
  cb.checked = false;
  cb.dispatchEvent(new m.win.Event('change', { bubbles: true }));
  assert.strictEqual(texts(m).length, hidden.length);
  assert.deepStrictEqual(hitBoxes(m), hitBoxes(plain), 'hidden or shown, every widget keeps its place');
  m.close(); plain.close();
});

test('face preview: a row without the flags is drawn in both states; frRevealShows mirrors rv_decide', () => {
  const m = face({ SettingRevealOnShake: true }, [w(10, { header: hdr })]);
  const before = texts(m);
  const cb = m.root.querySelector('.wf-shake input');
  cb.checked = true;
  cb.dispatchEvent(new m.win.Event('change', { bubbles: true }));
  assert.deepStrictEqual(texts(m), before);
  const { frRevealShows } = require('../src/pkjs/face_render');
  for (const on of [false, true]) { for (const only of [false, true]) { for (const shake of [false, true]) {
    assert.strictEqual(frRevealShows(on, only, shake), !on || !only || shake);
  } } }
  m.close();
});
