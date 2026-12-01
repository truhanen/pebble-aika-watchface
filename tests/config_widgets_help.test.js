// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// The long Widgets help is a native <details>: collapsed at first, opens on a tap of its summary.
const test = require('node:test');
const assert = require('node:assert');
const { JSDOM } = require('jsdom');
const cfg = require('../src/pkjs/config_clay');

test('Widgets help starts collapsed and expands on tap', () => {
  const sec = cfg.find((e) => e.type === 'section' && e.items.some((i) => i.id === 'widgets-help'));
  const item = sec.items.find((i) => i.id === 'widgets-help');
  const dom = new JSDOM('<div id="widgets-help">' + item.defaultValue + '</div>');
  const d = dom.window.document;
  const details = d.querySelector('#widgets-help details');
  assert.ok(details, 'has a details element');
  assert.strictEqual(details.open, false);
  const sum = details.querySelector('summary');
  assert.match(sum.textContent, /Show help/);
  assert.match(sum.textContent, /Hide help/);
  sum.click();
  assert.strictEqual(details.open, true);
  sum.click();
  assert.strictEqual(details.open, false);
});
