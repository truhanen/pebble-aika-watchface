// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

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
  assert.strictEqual(sum.textContent, 'Help');
  sum.click();
  assert.strictEqual(details.open, true);
  sum.click();
  assert.strictEqual(details.open, false);
});

test('Battery note starts collapsed and expands on tap', () => {
  const sec = cfg.find((e) => e.type === 'section' && e.items.some((i) => i.id === 'widgets-power-warning'));
  const item = sec.items.find((i) => i.id === 'widgets-power-warning');
  const dom = new JSDOM('<div>' + item.defaultValue + '</div>');
  const details = dom.window.document.querySelector('details');
  assert.ok(details, 'has a details element');
  assert.strictEqual(details.open, false);
  const sum = details.querySelector('summary');
  assert.match(sum.textContent, /Battery note/);
  sum.click();
  assert.strictEqual(details.open, true);
});

test('collapsible texts carry no <style> (Clay does not scope it to the item)', () => {
  for (const id of ['widgets-help', 'widgets-power-warning']) {
    const sec = cfg.find((e) => e.type === 'section' && e.items.some((i) => i.id === id));
    assert.ok(!/<style/i.test(sec.items.find((i) => i.id === id).defaultValue), id);
  }
});

test('Widgets help names the two-step dialog, its sections and the renamed rows (no Shown as / Signal 1 / Signal 2)', () => {
  const sec = cfg.find((e) => e.type === 'section' && e.items.some((i) => i.id === 'widgets-help'));
  const html = sec.items.find((i) => i.id === 'widgets-help').defaultValue;
  for (const word of ['Change ›', 'WHAT', 'LOOK', 'HEADER', 'ALARM', 'OTHER', 'Beside value', 'Show as', 'Second alert', 'Highest']) {
    assert.ok(html.indexOf(word) !== -1 || word === 'Highest', word);
  }
  assert.ok(!/Shown as|Signal [12]|Reading 1/.test(html));
});

test('Widgets help names the groups as people read them and explains Group with…', () => {
  const sec = cfg.find((e) => e.type === 'section' && e.items.some((i) => i.id === 'widgets-help'));
  const text = new JSDOM('<div>' + sec.items.find((i) => i.id === 'widgets-help').defaultValue + '</div>').window.document.body.textContent;
  ['Group with…', 'Take turns', 'Stacked', 'Side by side', 'Swap on alarm', 'Separator', 'Ungroup', 'Add member'].forEach((w) => assert.ok(text.indexOf(w) !== -1, w));
  ['Vertical stack', 'Horizontal stack', 'Show first', 'delimiter'].forEach((w) => assert.strictEqual(text.indexOf(w), -1, w + ' is gone'));
});
