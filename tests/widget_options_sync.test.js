// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Sync guard for the duplicated widget option list. Two physical copies exist:
//   - src/ts/widget_options.ts STATIC_WIDGETS   (exported, used by tests + the
//     PKJS value mapping)
//   - src/ts/config_widget_list.ts STATIC_OPTIONS (inlined inside the Clay custom
//     component, which Clay serializes via toSource() and re-evals in the config
//     webview, so it cannot import a module-scope list — hence the duplicate)
// They MUST list the same {id,label} set. A drift here is exactly what dropped the
// Deep Sleep widget (id 20) from the config dropdown until it was re-synced. This
// guard fails on any divergence so the next addition can't silently desync them.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { STATIC_WIDGETS } = require('../src/pkjs/widget_options');
const DIALOG = 'src/ts/config_widget_dialog.ts';   // the canonical copy of the tables inlined into the component

// Extract a `[{ id: N, label: '...' }, ...]` literal block by const name from a TS
// source file. Handles single- and double-quoted labels (e.g. "Today's Date").
function parseOptions(relFile, constName) {
  const src = fs.readFileSync(path.join(__dirname, '..', relFile), 'utf8');
  const at = src.indexOf(constName);
  assert.ok(at !== -1, constName + ' not found in ' + relFile);
  const open = src.indexOf('[', at);
  const close = src.indexOf('];', open);
  assert.ok(open !== -1 && close !== -1, 'array literal for ' + constName + ' not found');
  const block = src.slice(open, close);
  const re = /\{\s*id:\s*(\d+),\s*label:\s*(['"])((?:\\.|(?!\2).)*)\2\s*\}/g;
  const out = [];
  let m;
  while ((m = re.exec(block)) !== null) {
    out.push({ id: parseInt(m[1], 10), label: m[3] });
  }
  return out;
}

function sortById(arr) {
  return arr
    .map((o) => ({ id: o.id, label: o.label }))
    .sort((a, b) => a.id - b.id);
}

test('config_widget_list STATIC_OPTIONS stays in sync with widget_options STATIC_WIDGETS', () => {
  const fromOptions = sortById(STATIC_WIDGETS);
  const fromConfig = sortById(parseOptions('src/ts/config_widget_list.ts', 'STATIC_OPTIONS'));
  assert.ok(fromConfig.length > 0, 'parsed STATIC_OPTIONS is non-empty (parser still works)');
  assert.deepStrictEqual(fromConfig, fromOptions);
});

// The font choice list is duplicated the same way (widget_options.ts FONT_OPTIONS vs
// the array inlined in the component) and must match, in order: the array index IS
// the font index sent to the watch.
function parseStrings(relFile, constName) {
  const src = fs.readFileSync(path.join(__dirname, '..', relFile), 'utf8');
  const at = src.indexOf('const ' + constName);
  assert.ok(at !== -1, constName + ' not found in ' + relFile);
  const open = src.indexOf('= [', at) + 2;
  const close = src.indexOf('];', open);
  return src.slice(open, close).split('\n')
    .map((l) => l.trim())
    .filter((l) => /^'.*',?$/.test(l))
    .map((l) => l.replace(/^'|',?$/g, ''));
}

test('config_widget_list FONT_OPTIONS stays in sync with widget_options FONT_OPTIONS', () => {
  const { FONT_OPTIONS } = require('../src/pkjs/widget_options');
  const inlined = parseStrings(DIALOG, 'FONT_OPTIONS');
  assert.strictEqual(inlined.length, 17, 'parsed 17 inlined font labels (parser still works)');
  assert.deepStrictEqual(inlined, FONT_OPTIONS);
});

// Clay serializes the component via toSource() and re-evals it in the webview, so the
// compiled initialize/manipulator must not reference module-scope helpers or tsc
// downlevel helpers.
test('widgetList component functions are self-contained (toSource-safe)', () => {
  const comp = require('../src/pkjs/config_widget_list');
  [comp.initialize, comp.manipulator.get, comp.manipulator.set].forEach((fn) => {
    const src = fn.toString();
    assert.ok(!/__spread|__read|__assign|_this|require\(/.test(src), 'no helper/module references');
  });
  assert.ok(/FONT_OPTIONS/.test(comp.initialize.toString()), 'font list is inlined');
  assert.ok(/openWidgetDialog/.test(comp.initialize.toString()), 'the dialog is inlined');
});

test('font picker order is a permutation of the font indices, same in both copies', () => {
  const { FONT_OPTIONS, FONT_PICKER_ORDER } = require('../src/pkjs/widget_options');
  const src = fs.readFileSync(path.join(__dirname, '..', DIALOG), 'utf8');
  const m = src.match(/const FONT_PICKER_ORDER: number\[\] = \[([^\]]*)\]/);
  assert.ok(m, 'FONT_PICKER_ORDER not found in the dialog module');
  const inlined = m[1].split(',').map((x) => parseInt(x, 10));
  assert.deepStrictEqual(inlined, FONT_PICKER_ORDER);
  assert.deepStrictEqual(FONT_PICKER_ORDER.slice().sort((a, b) => a - b),
    FONT_OPTIONS.map((_, i) => i));
});

// The icon-only mode set: the same ids in widget_options.ts, widget_list_payload.ts, the inlined
// copy in config_widget_list.ts and WidgetList_iconOnlyId() in src/c/widget_list.c; and exactly
// the widgets that have an icon beside a value (identModes offers 'icon') minus the LED row.
test('ICONLY_IDS is the same in every copy (TS, inline, C)', () => {
  const { ICONLY_IDS, identModes } = require('../src/pkjs/widget_options');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const list = (src) => {
    const m = /const ICONLY_IDS: number\[\] = \[([^\]]*)\]/.exec(src);
    assert.ok(m, 'ICONLY_IDS literal');
    return m[1].split(',').map((x) => parseInt(x, 10));
  };
  assert.deepStrictEqual(list(read(DIALOG)), ICONLY_IDS);
  assert.deepStrictEqual(list(read('src/ts/config_widget_list.ts')), ICONLY_IDS);   // the inlined copy of the block
  assert.deepStrictEqual(list(read('src/ts/widget_list_payload.ts')), ICONLY_IDS);
  const c = read('src/c/widget_list.c');
  const body = c.slice(c.indexOf('bool WidgetList_iconOnlyId'), c.indexOf('void WidgetList_canonical'));
  const cIds = [];
  body.replace(/case (\d+):/g, (_, n) => { cIds.push(parseInt(n, 10)); return ''; });
  assert.deepStrictEqual(cIds, ICONLY_IDS);
  const derived = [];
  for (let id = 0; id < 45; id++) { if (identModes(id).indexOf('icon') !== -1) { derived.push(id); } }
  assert.deepStrictEqual(derived, ICONLY_IDS);
});

// The identifier modes the dialog module (inlined into the component) offers for a native id
// are the ones widget_options.ts identModes() documents, for every id.
test('nativeIdentModes (dialog) equals identModes (widget_options) for every id', () => {
  const { identModes } = require('../src/pkjs/widget_options');
  const dlg = require('../src/pkjs/config_widget_dialog');
  for (let id = 0; id < 260; id++) {
    assert.deepStrictEqual(dlg.nativeIdentModes(id), identModes(id), 'id ' + id);
  }
  assert.deepStrictEqual(dlg.IDENT_GLYPH, require('../src/pkjs/widget_options').IDENT_GLYPH);
  assert.deepStrictEqual(dlg.IDENT_TITLE, require('../src/pkjs/widget_options').IDENT_TITLE);
});

// The inlined STATIC_OPTIONS plus the crypto / currency rows the component reads from the DOM
// are exactly buildOptions() (the full native list incl. the RATE labels).
test('the component native option list equals buildOptions for the same crypto / currency rows', () => {
  const { JSDOM } = require('jsdom');
  const { buildOptions } = require('../src/pkjs/widget_options');
  const component = require('../src/pkjs/config_widget_list');
  const dom = new JSDOM('<!doctype html><html><body>' +
    '<div class="cl-root"><div class="cl-row" data-wid="200"><select class="cl-coin"><option value="bitcoin" selected>BTC</option></select>' +
    '<select class="cl-vs"><option value="usd" selected>USD</option></select><input class="cl-label" value="BTC"></div>' +
    '<div class="cl-row" data-wid="201"><select class="cl-coin"><option value="dogecoin" selected>DOGE</option></select>' +
    '<select class="cl-vs"><option value="eur" selected>EUR</option></select><input class="cl-label" value=""></div></div>' +
    '<div class="cul-root"><div class="cul-row" data-wid="216"><select class="cul-base"><option value="EUR" selected>EUR</option></select>' +
    '<select class="cul-quote"><option value="USD" selected>USD</option></select><input class="cul-label" value=""></div></div>' +
    '<div id="root"></div></body></html>');
  global.window = dom.window;
  global.document = dom.window.document;
  const host = dom.window.document.getElementById('root');
  host.innerHTML = component.template;
  const self = { $element: [host.firstElementChild], trigger: () => {}, config: {} };
  component.initialize.call(self, null, { on: () => {}, EVENTS: {} });
  component.manipulator.set.call(self, [{ id: 0, ident: 'icon', font: 31 }]);
  host.querySelector('.wl-sum').click();
  const items = Array.from(dom.window.document.querySelectorAll('.wd-item'));
  const got = items.map((e) => e.querySelector('.wd-lbl').textContent);
  const want = buildOptions(
    [{ wid: 200, coin: 'bitcoin', vs: 'usd', label: 'BTC' }, { wid: 201, coin: 'dogecoin', vs: 'eur', label: '' }],
    [{ wid: 216, base: 'EUR', quote: 'USD', label: '' }]).map((o) => o.label);
  assert.deepStrictEqual(got, want);
});
