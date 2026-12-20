// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

const test = require('node:test');
const assert = require('node:assert');
const clayConfigCustom = require('../src/pkjs/config_clay_custom');
const configArr = require('../src/pkjs/config_clay');

// Flatten the real config exactly like Clay's _addItems: sections are unwrapped
// (their items spliced in, in order); top-level items (the submit button) kept.
function flattenConfig(cfg) {
  const out = [];
  cfg.forEach((entry) => {
    if (entry.type === 'section' && Array.isArray(entry.items)) {
      entry.items.forEach((it) => out.push(it));
    } else {
      out.push(entry);
    }
  });
  return out;
}

// Minified-element stub: records class ops, click handlers and innerHTML sets.
function makeElement() {
  return {
    classes: {},
    clickHandlers: [],
    innerHTML: '',
    on(ev, fn) { if (ev === 'click') { this.clickHandlers.push(fn); } },
    set(spec, value) {
      if (spec === 'innerHTML') { this.innerHTML = value; return; }
      if (typeof spec === 'string' && spec.charAt(0) === '+') { this.classes[spec.slice(1)] = true; }
      else if (typeof spec === 'string' && spec.charAt(0) === '-') { delete this.classes[spec.slice(1)]; }
    }
  };
}

// Custom Clay components (config_widget_list.ts etc.) declare a plain {get,set}
// manipulator — Clay attaches ONLY those methods, so these items have NO
// hide()/show(). Standard components' string manipulator resolves to
// manipulators.js, which DOES include hide/show. Model that faithfully so the mock
// reproduces the "it.hide() throws on a custom component" bug rather than masking
// it: give hide/show only to non-custom items, and derive `.shown` from the `hide`
// class on $element (the real visibility mechanism), not a separate flag.
const CUSTOM_TYPES = {
  widgetList: 1, widgetFace: 1,
  pluginCatalog: 1
};

function makeItem(cfg) {
  const el = makeElement();
  const item = {
    config: cfg,
    id: cfg.id || null,
    messageKey: cfg.messageKey || null,
    value: cfg.defaultValue,
    changeHandlers: [],
    $element: el,
    $manipulatorTarget: el,
    get() { return this.value; },
    // Production uses item.on only for 'change'; heading clicks go via $element.on.
    on(ev, fn) { if (ev === 'click') { this.$element.clickHandlers.push(fn); } else { this.changeHandlers.push(fn); } }
  };
  // `.shown` reflects the actual `hide` class (what Clay's CSS keys visibility on).
  Object.defineProperty(item, 'shown', {
    enumerable: true,
    get() { return !el.classes.hide; }
  });
  item.set = function(v) { this.value = v; this.changeHandlers.slice().forEach((fn) => fn()); };
  item.disabled = false;
  item.enable = function() { this.disabled = false; };
  item.disable = function() { this.disabled = true; };
  if (!CUSTOM_TYPES[cfg.type]) {
    item.show = function() { el.set('-hide'); };
    item.hide = function() { el.set('+hide'); };
  }
  return item;
}

function makeDocument() {
  const head = { children: [], appendChild(el) { this.children.push(el); } };
  return {
    head: head,
    getElementById(id) {
      for (let i = 0; i < head.children.length; i++) {
        if (head.children[i].id === id) { return head.children[i]; }
      }
      return null;
    },
    createElement(tag) { return { tagName: tag, id: '', textContent: '' }; }
  };
}

// widgetVals: left-list widget IDs. opts: {autoBatteryDisabled, rightVals,
// centerVals, rawLeft, nightMode, nightColors}
function makeClay(widgetVals, opts) {
  opts = opts || {};
  const items = flattenConfig(configArr).map(makeItem);
  const byKey = {};
  const byId = {};
  items.forEach((it) => {
    if (it.messageKey) { byKey[it.messageKey] = it; }
    if (it.id) { byId[it.id] = it; }
  });
  // List values are arrays of {id,hide,font} slot objects (what the widgetList
  // component produces); opts.raw* inject an arbitrary (e.g. legacy flat) value.
  const slotsOf = (vals) => (vals || []).map((v) => ({ id: parseInt(v, 10) || 0, hide: false, font: 31 }));
  byKey['WidgetList'].value = opts.rawLeft !== undefined ? opts.rawLeft : slotsOf(widgetVals);
  byKey['WidgetListRight'].value = slotsOf(opts.rightVals);
  byKey['WidgetListCenter'].value = slotsOf(opts.centerVals);
  byKey['SettingNightRotationMode'].value = String(opts.nightMode !== undefined ? opts.nightMode : 0);
  byKey['SettingNightColors'].value = opts.nightColors !== undefined ? opts.nightColors : false;
  return {
    // Mirror Clay 1.0.4's real event set. There is NO AFTER_RENDER — a missing
    // constant passes undefined to on(), which Clay's _transformEventNames
    // crashes on (undefined.split). The on() below reproduces that crash.
    EVENTS: { BEFORE_BUILD: 'BEFORE_BUILD', AFTER_BUILD: 'AFTER_BUILD',
              BEFORE_DESTROY: 'BEFORE_DESTROY', AFTER_DESTROY: 'AFTER_DESTROY' },
    _handlers: {},
    getItemByMessageKey(k) { return byKey[k]; },
    getItemById(i) { return byId[i]; },
    getAllItems() { return items; },
    serialize() {
      const o = {};
      items.forEach((it) => { if (it.messageKey) { o[it.messageKey] = { value: it.get() }; } });
      o.PluginCatalog = { value: '{"big":1}' };
      return o;
    },
    on(ev, fn) {
      if (typeof ev !== 'string') {
        throw new TypeError("Cannot read properties of undefined (reading 'split')");
      }
      this._handlers[ev] = fn;
    },
    byKey,
    byId,
    items
  };
}

function render(widgetVals, opts) {
  const clay = makeClay(widgetVals, opts);
  clayConfigCustom.call(clay, {});  // minified arg unused by logic
  assert.ok(clay._handlers.AFTER_BUILD,
    'custom fn must register an AFTER_BUILD handler');
  clay._handlers.AFTER_BUILD();
  return clay;
}

// Open the accordion section that owns `keyOrId` by firing its heading's click
// handlers (as the webview would on a tap). Walks items tracking the last heading
// seen, stops at the target. No-op if the target/heading isn't found.
function openSectionFor(c, keyOrId) {
  const items = c.getAllItems();
  let head = null;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.config.type === 'heading') { head = it; }
    if (it.messageKey === keyOrId || it.id === keyOrId) { break; }
  }
  if (head) { head.$element.clickHandlers.forEach((fn) => fn()); }
  return head;
}

test('no widgets: alt clock hidden, the widget lists shown with their section', () => {
  const c = render([]);
  openSectionFor(c, 'WidgetList');
  assert.strictEqual(c.byKey['SettingAltClockName'].shown, false);
  assert.strictEqual(c.byKey['WidgetList'].shown, true);
});

test('legacy flat list values (0x20 hide flag, rotating marker) still gate settings', () => {
  const hidden = render([], { rawLeft: [3 | 0x20] });   // a hidden alt-time widget is still alt time
  openSectionFor(hidden, 'SettingAltClockName');
  assert.strictEqual(hidden.byKey['SettingAltClockName'].shown, true);
  // rotating group: 255, count, interval, members... (count/interval are NOT ids)
  const rot = render([], { rawLeft: [255, 2, 3, 3, 5] });
  openSectionFor(rot, 'SettingAltClockName');
  assert.strictEqual(rot.byKey['SettingAltClockName'].shown, true);
});

test('the centre column list gates settings too', () => {
  assert.strictEqual(render([], { centerVals: [3] }).byKey['SettingAltClockName'].shown, false, 'collapsed until opened');
  const c = render([], { centerVals: [30, 0, 3] });   // any slot of the column counts
  openSectionFor(c, 'SettingAltClockName');
  assert.strictEqual(c.byKey['SettingAltClockName'].shown, true);
  const none = render([]);
  openSectionFor(none, 'SettingAltClockName');
  assert.strictEqual(none.byKey['SettingAltClockName'].shown, false);
});

test('rotating-group members gate settings', () => {
  const c = render([], { rawLeft: [{ rotating: true, interval: 3, members: [
    { id: 10, hide: false, font: 31 }, { id: 3, hide: false, font: 31 }] }] });
  openSectionFor(c, 'SettingAltClockName');
  assert.strictEqual(c.byKey['SettingAltClockName'].shown, true);
});

test('alt time zone widget (3): alt clock name + offset shown', () => {
  const c = render([3]);
  openSectionFor(c, 'SettingAltClockName');
  assert.strictEqual(c.byKey['SettingAltClockName'].shown, true);
  assert.strictEqual(c.byKey['SettingAltClockOffset'].shown, true);
});

test('floating save: AFTER_BUILD injects a fixed-position style once (idempotent)', () => {
  const prev = global.document;
  global.document = makeDocument();
  try {
    const c = render([]);   // render() fires AFTER_BUILD once
    const styles = global.document.head.children;
    assert.strictEqual(styles.length, 2, 'two <style>s injected (save + accordion)');
    const save = styles.filter((s) => s.id === 'ts-floating-save')[0];
    const acc = styles.filter((s) => s.id === 'ts-accordion')[0];
    assert.ok(save, 'floating-save style present');
    assert.ok(acc, 'accordion style present');
    assert.match(save.textContent, /\.component-submit/);
    assert.match(save.textContent, /position\s*:\s*fixed/);
    // Clearance reserved on the scrolling form (#main-form), NOT body (Clay sets
    // html,body{height:100%}, which swallows a body padding-bottom — the 8.x bug).
    assert.match(save.textContent, /#main-form\s*\{[^}]*padding-bottom/);
    assert.doesNotMatch(save.textContent, /(^|[^-])\bbody\s*\{[^}]*padding-bottom/,
      'must NOT reserve clearance on body (height:100% swallows it)');
    assert.match(acc.textContent, /\.component-heading\s*\{[^}]*cursor\s*:\s*pointer/);
    // Firing AFTER_BUILD again must not add duplicates.
    c._handlers.AFTER_BUILD();
    assert.strictEqual(global.document.head.children.length, 2, 'no duplicate <style>');
  } finally {
    global.document = prev;
  }
});

// ---------------------------------------------------------------- Accordion
test('accordion: all section items collapsed on open; non-gated headings shown', () => {
  const c = render([]);
  // Non-gated headings visible (find the Clock heading = first heading).
  const items = c.getAllItems();
  const firstHeading = items.filter((it) => it.config.type === 'heading')[0];
  assert.strictEqual(firstHeading.shown, true, 'first heading (Clock) visible');
  // Every non-heading, non-submit item starts hidden (nothing open).
  items.forEach((it) => {
    if (it.config.type !== 'heading' && it.config.type !== 'submit') {
      assert.strictEqual(it.shown, false, 'item hidden while its section is collapsed: ' + (it.messageKey || it.id || it.config.type));
    }
  });
});

test('accordion: submit (Save) stays visible while collapsed', () => {
  const c = render([]);
  const submit = c.getAllItems().filter((it) => it.config.type === 'submit')[0];
  assert.ok(submit, 'submit item exists');
  assert.strictEqual(submit.shown, true);
});

test('accordion: clicking a heading opens only that section', () => {
  const c = render([]);
  openSectionFor(c, 'SettingLanguageID');   // opens Regional
  assert.strictEqual(c.byKey['SettingLanguageID'].shown, true, 'opened section item shown');
  assert.strictEqual(c.byKey['SettingHourlyVibe'].shown, false, 'other section stays collapsed');
});

test('accordion: opening a second section closes the first (one open at a time)', () => {
  const c = render([]);
  openSectionFor(c, 'SettingLanguageID');    // Regional open
  assert.strictEqual(c.byKey['SettingLanguageID'].shown, true);
  openSectionFor(c, 'SettingHourlyVibe');   // Clock open -> Regional closes
  assert.strictEqual(c.byKey['SettingHourlyVibe'].shown, true);
  assert.strictEqual(c.byKey['SettingLanguageID'].shown, false, 'previously-open section closed');
});

test('accordion: clicking an open heading again collapses it', () => {
  const c = render([]);
  openSectionFor(c, 'SettingLanguageID');   // open
  assert.strictEqual(c.byKey['SettingLanguageID'].shown, true);
  openSectionFor(c, 'SettingLanguageID');   // toggle closed
  assert.strictEqual(c.byKey['SettingLanguageID'].shown, false);
});

test('accordion: chevron flips ▸ -> ▾ when a section opens', () => {
  const c = render([]);
  const w = c.getAllItems().filter((it) => it.config.type === 'heading')[0];   // Clock
  openSectionFor(c, 'SettingLanguageID');  // Clock collapsed
  assert.match(w.$manipulatorTarget.innerHTML, /▸/, 'collapsed shows ▸');
  openSectionFor(c, 'SettingHourlyVibe');   // Clock open
  assert.match(w.$manipulatorTarget.innerHTML, /▾/, 'open shows ▾');
});

test('accordion: Widgets & alarms is a single group (5 sections, not split by sub-labels)', () => {
  const c = render([]);
  const headings = c.getAllItems().filter((it) => it.config.type === 'heading');
  assert.strictEqual(headings.length, 5, 'exactly 5 accordion heading rows (5 sections 1:1)');
  const head = openSectionFor(c, 'WidgetListCenter');
  assert.strictEqual(head.config.defaultValue, 'Widgets & alarms',
    'the lists open under the "Widgets & alarms" heading, not a sub-label');
  ['WidgetListCenter', 'WidgetList', 'WidgetListRight'].forEach((k) => {
    assert.strictEqual(c.byKey[k].shown, true, k + ' shown with the Widgets section');
  });
});

test('accordion: custom-component sections collapse (widgetList has no hide/show manipulator)', () => {
  const c = render([]);
  // Widgets contains widgetList — a custom component whose manipulator is a
  // bare {get,set} with no hide/show. The old code called it.hide() and threw here,
  // aborting applyVisibility so every section after Widgets stayed visible.
  openSectionFor(c, 'SettingHourlyVibe');   // open Clock -> all other sections collapsed
  assert.strictEqual(c.byKey['WidgetList'].shown, false, 'widgetList hidden when collapsed');
  assert.strictEqual(c.byKey['WidgetListRight'].shown, false);
  assert.strictEqual(c.byKey['WidgetListCenter'].shown, false);
  // Sections AFTER the first custom component must also collapse (the abort left
  // Regional..Night stuck visible).
  assert.strictEqual(c.byKey['SettingLanguageID'].shown, false, 'Regional collapses');
});

// ----------------------------------------------------------------- Night
test('night items are gated on the window and the colours toggle', () => {
  // Window off -> everything below the mode select is hidden.
  let c = render([], { nightMode: 0, nightColors: false });
  openSectionFor(c, 'SettingNightSlowRotation');
  assert.strictEqual(c.byKey['SettingNightSlowRotation'].shown, false);
  assert.strictEqual(c.byKey['SettingNightColors'].shown, false);
  assert.strictEqual(c.byKey['SettingNightBgColor'].shown, false);
  assert.strictEqual(c.byKey['SettingNightRotationStart'].shown, false);

  // Follow Quiet Time -> the consumers show, the hour fields do not.
  c = render([], { nightMode: 1, nightColors: false });
  openSectionFor(c, 'SettingNightSlowRotation');
  assert.strictEqual(c.byKey['SettingNightSlowRotation'].shown, true);
  assert.strictEqual(c.byKey['SettingNightColors'].shown, true);
  assert.strictEqual(c.byKey['SettingNightRotationStart'].shown, false);
  assert.strictEqual(c.byKey['SettingNightBgColor'].shown, false);

  // Custom hours + colours on -> everything shows.
  c = render([], { nightMode: 2, nightColors: true });
  openSectionFor(c, 'SettingNightSlowRotation');
  assert.strictEqual(c.byKey['SettingNightRotationStart'].shown, true);
  assert.strictEqual(c.byKey['SettingNightRotationEnd'].shown, true);
  assert.strictEqual(c.byKey['SettingNightBgColor'].shown, true);
  assert.strictEqual(c.byKey['SettingNightFgColor'].shown, true);
});

test('live change: turning on the night window reveals the consumers without reopening the page', () => {
  const c = render([], { nightMode: 0 });
  openSectionFor(c, 'SettingNightSlowRotation');
  assert.strictEqual(c.byKey['SettingNightSlowRotation'].shown, false);
  c.byKey['SettingNightRotationMode'].value = '1';
  c.byKey['SettingNightRotationMode'].changeHandlers.forEach((fn) => fn());
  assert.strictEqual(c.byKey['SettingNightSlowRotation'].shown, true);
  assert.strictEqual(c.byKey['SettingNightColors'].shown, true);
});

test('live change: turning on night colours reveals the palette pickers', () => {
  const c = render([], { nightMode: 1, nightColors: false });
  openSectionFor(c, 'SettingNightColors');
  assert.strictEqual(c.byKey['SettingNightBgColor'].shown, false);
  c.byKey['SettingNightColors'].value = true;
  c.byKey['SettingNightColors'].changeHandlers.forEach((fn) => fn());
  assert.strictEqual(c.byKey['SettingNightBgColor'].shown, true);
  assert.strictEqual(c.byKey['SettingNightFgColor'].shown, true);
});

// ------------------------------------------------------ Widgets section layout
test('Widgets section: three widgetLists in order (centre first), with the expected max/defaults', () => {
  const items = flattenConfig(configArr);
  const lists = items.filter((it) => it.type === 'widgetList');
  assert.deepStrictEqual(lists.map((l) => l.messageKey),
    ['WidgetListCenter', 'WidgetList', 'WidgetListRight']);
  lists.forEach((l) => assert.strictEqual(l.max, undefined));
  assert.strictEqual(lists[0].defaultFont, 7);
  assert.strictEqual(lists[1].defaultFont, 5);
  assert.strictEqual(lists[2].defaultFont, 5);
  const ids = (l) => l.defaultValue.map((e) => e.id);
  assert.deepStrictEqual(ids(lists[0]), [45, 0]);   // date at the top, Empty below it
  assert.deepStrictEqual(ids(lists[1]), ['p', 'p', 0, 0, 0, 0, 0, undefined]);   // the Weather plugin's condition icon + temperature, ... and the last slot is a "first" group of the calendar event and Bluetooth (whose alarm is the old disconnect icon)
  assert.deepStrictEqual(lists[1].defaultValue[7].members.map((e) => e.id), ['p', 38]);
  assert.strictEqual(lists[1].defaultValue[7].group, 'first');
  assert.deepStrictEqual(ids(lists[2]), [2, 2, 'p', 0, 0, 0, 0, 'p']);   // battery, phone battery, 4 Empty, notification stack
  lists.forEach((l) => l.defaultValue.forEach((e, i) => {
    if (e.group) { return; }
    const corner = (l === lists[1] || l === lists[2]) && i === 0;   // the weather condition / battery icon: 2XL Leco 36
    assert.strictEqual(e.font, corner ? 12 : 31, 'defaults use the position default font, the corner icons 2XL Leco 36');
  }));
  // the weather icon (the Weather plugin's condition, icon only) over the temperature, which shows its value only (no identifier); battery shows icon and the % unit
  assert.deepStrictEqual(lists[1].defaultValue.map((e) => e.ident),
    ['iconly', 'none', 'icon', 'icon', 'icon', 'icon', 'icon', undefined]);   // (the group has no identifier of its own: its members' are 'none' and 'icon')
  assert.deepStrictEqual(lists[2].defaultValue.map((e) => e.ident),
    ['iconly', 'unit', 'unit', 'icon', 'icon', 'icon', 'icon', 'iconly']);
  // the lists render no rows: the face preview before them edits them (face: true + pos)
  assert.deepStrictEqual(lists.map((l) => [l.face, l.pos]), [[true, 'center'], [true, 'left'], [true, 'right']]);
  const face = items.filter((it) => it.type === 'widgetFace');
  assert.strictEqual(face.length, 1);
  assert.strictEqual(face[0].messageKey, undefined, 'the face has no messageKey: nothing of it is saved');
  assert.ok(items.indexOf(face[0]) < items.indexOf(lists[0]), 'the face precedes the lists');
  const labels = items.filter((it) => it.type === 'text' && /^<b>(Center|Left|Right) /.test(it.defaultValue));
  assert.deepStrictEqual(labels, [], 'the three list captions are gone');
});

test('no removed settings or sidebar wording remain in the config', () => {
  const json = JSON.stringify(configArr);
  ['SettingShowBatteryPct', 'SettingUseLargeFonts', 'SettingColorSidebar', 'SettingSidebarTextColor',
   'SettingSidebarBgColor', 'SettingAnalogTicks'].forEach((k) => {
    assert.ok(json.indexOf(k) === -1, k + ' must not be in the config');
  });
  assert.ok(!/sidebar/i.test(json), 'no "sidebar" wording in user-facing config text');
});


// ----------------------------------------------------- the retired sections
test('the Bluetooth, Warning border and auto-battery / fallback items are gone from the page; the colours are renamed / added', () => {
  const items = flattenConfig(configArr);
  const keys = items.map((it) => it.messageKey).filter(Boolean);
  ['SettingDisconnectIcon', 'SettingBluetoothVibe', 'SettingDisableAutobattery', 'SettingAutoBatteryThreshold',
    'SettingFallbackColumn', 'SettingFallbackPosition', 'SettingBatteryWarnPct', 'SettingBatteryWarnDays',
    'SettingBtWarnBorder', 'SettingBatteryWarnColor', 'SettingBtWarnColor'].forEach((k) => {
    assert.strictEqual(keys.indexOf(k), -1, k + ' is retired');
  });
  assert.strictEqual(items.filter((it) => it.id === 'fallback-help' || it.id === 'warn-border-help').length, 0);
  const headings = items.filter((it) => it.type === 'heading').map((it) => it.defaultValue);
  assert.ok(headings.indexOf('Widgets & alarms') !== -1);
  ['Widgets', 'Bluetooth', 'Warning border'].forEach((h) => assert.strictEqual(headings.indexOf(h), -1, h));
  const col = (k) => items.filter((it) => it.messageKey === k)[0];
  assert.strictEqual(col('SettingColorTime').label, 'Foreground');
  assert.strictEqual(col('SettingColorBG').label, 'Background');
  assert.strictEqual(col('SettingAlarmBgColor').label, 'Alarm background');
  assert.strictEqual(col('SettingAlarmBgColor').defaultValue, '0xFF0000');
  assert.strictEqual(col('SettingAlarmFgColor').label, 'Alarm foreground');
  assert.strictEqual(col('SettingAlarmFgColor').defaultValue, '0xFFFFFF');
});

test('the Widgets help has an Alarms paragraph', () => {
  const help = flattenConfig(configArr).filter((it) => it.id === 'widgets-help')[0].defaultValue;
  assert.match(help, /<b>Alarms\.<\/b>/);
  assert.doesNotMatch(help, /Replaces above/);
  assert.match(help, /<b>Groups\.<\/b>/);
  assert.doesNotMatch(help, /have no alarms/);
  assert.doesNotMatch(help, /Empty above/);
  assert.match(help, /alarm colours/);
});

test('hand size sliders: one width and one length per hand, ranges, defaults, sent; no reset button', () => {
  const { STRAIGHT_THROUGH_KEYS } = require('../src/pkjs/config_send_keys');
  const c = render([]);
  for (const hand of ['Hour', 'Minute']) {
    const w = c.byKey['Setting' + hand + 'WidthPct'], l = c.byKey['Setting' + hand + 'LengthPct'];
    assert.strictEqual(w.config.type, 'slider');
    assert.strictEqual(l.config.type, 'slider');
    assert.deepStrictEqual([w.config.min, w.config.max, w.config.step, w.config.defaultValue], [20, 200, 5, 100]);
    assert.deepStrictEqual([l.config.min, l.config.max, l.config.step, l.config.defaultValue], [20, 150, 5, 100]);
    assert.ok(STRAIGHT_THROUGH_KEYS.indexOf('Setting' + hand + 'WidthPct') !== -1);
    assert.ok(STRAIGHT_THROUGH_KEYS.indexOf('Setting' + hand + 'LengthPct') !== -1);
  }
  assert.strictEqual(c.byKey['SettingHandWidthPct'], undefined);
  assert.strictEqual(c.byId['hand-reset'], undefined);
});

test('minute hand length slider is disabled while the minute hand runs off the screen (load and live)', () => {
  const c = render([]);
  const len = c.byKey['SettingMinuteLengthPct'], tog = c.byKey['SettingMinuteOffscreen'];
  assert.strictEqual(tog.value, true);
  assert.strictEqual(len.disabled, true);
  tog.value = false;
  tog.changeHandlers.forEach((fn) => fn());
  assert.strictEqual(len.disabled, false);
  tog.value = true;
  tog.changeHandlers.forEach((fn) => fn());
  assert.strictEqual(len.disabled, true);
  assert.strictEqual(c.byKey['SettingHourLengthPct'].disabled, false);
  // loaded with the toggle already off: enabled
  const clay = makeClay([]);
  clay.byKey['SettingMinuteOffscreen'].value = false;
  clayConfigCustom.call(clay, {});
  clay._handlers.AFTER_BUILD();
  assert.strictEqual(clay.byKey['SettingMinuteLengthPct'].disabled, false);
});

/***** live apply (Pebble.sendMessage on the config page) *****/

const { mock } = require('node:test');

function renderLive(P) {
  global.window = P ? { Pebble: P } : {};
  mock.timers.enable({ apis: ['setTimeout'] });
  return render([]);
}
function fire(c, key) { c.byKey[key].changeHandlers.forEach((fn) => fn()); }
const flush = () => new Promise((r) => setImmediate(r));

test('live: without window.Pebble.sendMessage nothing is wired and the help line is hidden', () => {
  [undefined, {}, { sendMessage: 5 }].forEach((P) => {
    const c = renderLive(P);
    try {
      assert.strictEqual(c.byId['live-help'].shown, false);
      // only the visibility handlers exist (the gate keys), no live listener on a plain item
      assert.strictEqual(c.byKey['SettingLanguageID'].changeHandlers.length, 0);
    } finally { mock.timers.reset(); }
  });
});

test('live: a change is sent after 500 ms of quiet, debounced, in the Save form without the plugin catalogue', async () => {
  const calls = [];
  const c = renderLive({ sendMessage: (t, m) => { calls.push([t, m]); return Promise.resolve({ ok: true }); } });
  try {
    assert.strictEqual(c.byId['live-help'].shown, true);
    c.byKey['SettingHourlyVibe'].value = true;
    fire(c, 'SettingHourlyVibe');
    mock.timers.tick(400);
    fire(c, 'WidgetList');   // a custom component's change (widgetList / face / dialog edits)
    mock.timers.tick(400);
    assert.strictEqual(calls.length, 0, 'still debouncing');
    mock.timers.tick(100);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0][0], 'pkjs');
    assert.strictEqual(calls[0][1].type, 'aikaLiveSettings');
    assert.deepStrictEqual(calls[0][1].settings.SettingHourlyVibe, { value: true });
    assert.ok(calls[0][1].settings.WidgetList, 'the lists are included');
    assert.ok(!('PluginCatalog' in calls[0][1].settings));
  } finally { mock.timers.reset(); }
});

test('live: one message in flight; a change meanwhile is sent after the reply', async () => {
  const calls = [];
  let release;
  const c = renderLive({ sendMessage: (t, m) => { calls.push(m); return new Promise((r) => { release = r; }); } });
  try {
    fire(c, 'SettingHourlyVibe');
    mock.timers.tick(500);
    fire(c, 'SettingHourlyVibe');
    mock.timers.tick(500);
    assert.strictEqual(calls.length, 1, 'the first is still unanswered');
    release({ ok: true });
    await flush();
    mock.timers.tick(500);
    assert.strictEqual(calls.length, 2);
  } finally { mock.timers.reset(); }
});

test('live: an error reply, a rejection or a throw stops it quietly (Save still works)', async () => {
  const replies = [() => Promise.resolve({ error: 'no script called pkjs' }), () => Promise.reject(new Error('x')),
    () => { throw new Error('no bridge'); }, () => Promise.resolve(null)];
  for (const mk of replies) {
    let n = 0;
    const c = renderLive({ sendMessage: () => { n += 1; return mk(); } });
    try {
      fire(c, 'SettingHourlyVibe');
      mock.timers.tick(500);
      await flush();
      assert.strictEqual(n, 1);
      assert.strictEqual(c.byId['live-help'].shown, false, 'the live help line goes');
      fire(c, 'SettingHourlyVibe');
      mock.timers.tick(500);
      await flush();
      assert.strictEqual(n, 1, 'no further attempts');
    } finally { mock.timers.reset(); }
  }
});

// ---- Hand width / length presets
const W_KEYS = ['SettingHourWidthPct', 'SettingMinuteWidthPct'];
const L_KEYS = ['SettingHourLengthPct', 'SettingMinuteLengthPct'];
const vals = (c, keys) => keys.map((k) => c.byKey[k].value);
const fresh = (set) => {
  const c = makeClay([]);
  Object.keys(set).forEach((k) => { c.byKey[k].value = set[k]; });
  clayConfigCustom.call(c, {}); c._handlers.AFTER_BUILD();
  return c;
};

test('hand presets: each select derives on its own from the sliders (match, else Custom)', () => {
  const d = render([]);
  assert.strictEqual(d.byId['hand-width-preset'].value, 'xbold');
  assert.strictEqual(d.byId['hand-length-preset'].value, 'default');
  const w = fresh({ SettingHourWidthPct: 70, SettingMinuteWidthPct: 60, SettingHourLengthPct: 85 });
  assert.strictEqual(w.byId['hand-width-preset'].value, 'bold');
  assert.strictEqual(w.byId['hand-length-preset'].value, 'custom');
  const l = fresh({ SettingHourLengthPct: 130, SettingMinuteWidthPct: 55 });
  assert.strictEqual(l.byId['hand-length-preset'].value, 'longhour');
  assert.strictEqual(l.byId['hand-width-preset'].value, 'custom');
});

test('hand presets: a width preset sets only the width pair; Custom shows just that pair', () => {
  const c = render([]);
  openSectionFor(c, 'SettingHourWidthPct');
  const sel = c.byId['hand-width-preset'];
  [...W_KEYS, ...L_KEYS].forEach((k) => assert.strictEqual(c.byKey[k].shown, false, k));
  assert.strictEqual(c.byId['hand-width-note'].shown, false);
  assert.strictEqual(c.byId['hand-length-note'].shown, false);
  sel.set('xxbold');
  assert.deepStrictEqual(vals(c, W_KEYS), [150, 130]);
  assert.deepStrictEqual(vals(c, L_KEYS), [100, 100]);
  sel.set('slim'); assert.deepStrictEqual(vals(c, W_KEYS), [40, 30]);
  sel.set('normal'); assert.deepStrictEqual(vals(c, W_KEYS), [50, 45]);
  sel.set('bold'); assert.deepStrictEqual(vals(c, W_KEYS), [70, 60]);
  sel.set('xbold'); assert.deepStrictEqual(vals(c, W_KEYS), [100, 100]);
  sel.set('custom');
  W_KEYS.forEach((k) => assert.strictEqual(c.byKey[k].shown, true, k));
  L_KEYS.forEach((k) => assert.strictEqual(c.byKey[k].shown, false, k));
  assert.strictEqual(c.byId['hand-width-note'].shown, true);
  assert.strictEqual(c.byId['hand-length-note'].shown, false);
  assert.deepStrictEqual(vals(c, W_KEYS), [100, 100], 'Custom keeps the values');
  // moving a slider in Custom keeps it Custom, even onto a preset's values
  c.byKey['SettingHourWidthPct'].set(100); c.byKey['SettingMinuteWidthPct'].set(100);
  assert.strictEqual(sel.value, 'custom');
  assert.strictEqual(c.byKey['SettingHourWidthPct'].shown, true);
});

test('hand presets: a length preset sets only the length pair; Custom shows just that pair', () => {
  const c = render([]);
  openSectionFor(c, 'SettingHourLengthPct');
  const sel = c.byId['hand-length-preset'];
  sel.set('longhour');
  assert.deepStrictEqual(vals(c, L_KEYS), [130, 100]);
  assert.deepStrictEqual(vals(c, W_KEYS), [100, 100]);
  sel.set('custom');
  L_KEYS.forEach((k) => assert.strictEqual(c.byKey[k].shown, true, k));
  W_KEYS.forEach((k) => assert.strictEqual(c.byKey[k].shown, false, k));
  assert.strictEqual(c.byId['hand-length-note'].shown, true);
  assert.strictEqual(c.byId['hand-width-note'].shown, false);
  c.byKey['SettingHourLengthPct'].set(100); c.byKey['SettingMinuteLengthPct'].set(100);
  assert.strictEqual(sel.value, 'custom');
});

test('hand presets: independent selects, collapsed section hides all, values reach the live message', () => {
  const c = render([]);
  c.byId['hand-width-preset'].set('custom');
  c.byId['hand-length-preset'].set('custom');
  assert.strictEqual(c.byKey['SettingHourWidthPct'].shown, false, 'section collapsed');
  openSectionFor(c, 'SettingHourWidthPct');
  W_KEYS.concat(L_KEYS).forEach((k) => assert.strictEqual(c.byKey[k].shown, true, k));
  c.byId['hand-width-preset'].set('slim');
  assert.strictEqual(c.byKey['SettingHourWidthPct'].shown, false);
  assert.strictEqual(c.byKey['SettingHourLengthPct'].shown, true, 'length select unaffected');
  assert.strictEqual(c.byId['hand-length-preset'].value, 'custom');
  assert.strictEqual(c.serialize().SettingMinuteWidthPct.value, 30);
});

test('hand presets: Tiny and Short turn the off-screen toggle off; Long hour does not; derive needs it off', () => {
  const c = render([]);
  assert.strictEqual(c.byKey['SettingMinuteOffscreen'].value, true);
  c.byId['hand-length-preset'].set('longhour');
  assert.strictEqual(c.byKey['SettingMinuteOffscreen'].value, true);
  c.byId['hand-width-preset'].set('xxbold');
  assert.strictEqual(c.byKey['SettingMinuteOffscreen'].value, true, 'width never touches it');
  c.byId['hand-length-preset'].set('short');
  assert.deepStrictEqual(vals(c, L_KEYS), [70, 80]);
  assert.strictEqual(c.byKey['SettingMinuteOffscreen'].value, false);
  assert.strictEqual(c.byKey['SettingMinuteLengthPct'].disabled, false);
  c.byKey['SettingMinuteOffscreen'].value = true;
  c.byId['hand-length-preset'].set('tiny');
  assert.deepStrictEqual(vals(c, L_KEYS), [45, 45]);
  assert.strictEqual(c.byKey['SettingMinuteOffscreen'].value, false);
  const on = fresh({ SettingHourLengthPct: 45, SettingMinuteLengthPct: 45 });
  assert.strictEqual(on.byId['hand-length-preset'].value, 'custom', 'toggle still on: length would be ignored');
  const off = fresh({ SettingHourLengthPct: 45, SettingMinuteLengthPct: 45, SettingMinuteOffscreen: false });
  assert.strictEqual(off.byId['hand-length-preset'].value, 'tiny');
});

test('live: dragging the widget dialog slider sends nothing (a draft until Done); a Clay slider still follows, debounced', () => {
  const listeners = [];
  const savedDoc = global.document;
  global.document = Object.assign(makeDocument(), { addEventListener: (t, fn) => { if (t === 'input') { listeners.push(fn); } } });
  const calls = [];
  const c = renderLive({ sendMessage: (t, m) => { calls.push(m); return Promise.resolve({ ok: true }); } });
  try {
    assert.strictEqual(listeners.length, 1);
    const dlgSlider = { type: 'range', classList: { contains: (n) => n === 'wd-num-slider' } };
    for (let i = 0; i < 5; i++) { listeners[0]({ target: dlgSlider }); mock.timers.tick(200); }
    mock.timers.tick(600);
    assert.strictEqual(calls.length, 0, 'no live apply while dragging the dialog slider');
    listeners[0]({ target: { type: 'range', classList: { contains: () => false } } });
    mock.timers.tick(500);
    assert.strictEqual(calls.length, 1, 'a Clay slider is applied after 500 ms of quiet');
  } finally { mock.timers.reset(); global.document = savedDoc; }
});

/***** Cancel next to Save, and the dialog's "send now" *****/

// A page with a Save node (the fake DOM Cancel is inserted into); `P` = window.Pebble. Returns the clay mock, the
// recorded document listeners, the Cancel button and the window.location.
function renderCancel(P, widgetVals) {
  const listeners = {};
  const savedDoc = global.document;
  global.document = Object.assign(makeDocument(), {
    addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); },
    createElement: (tag) => { const b = { tagName: tag, id: '', textContent: '', handlers: [], addEventListener(t, fn) { this.handlers.push(fn); } }; return b; }
  });
  global.window = { Pebble: P, location: { href: '' } };
  mock.timers.enable({ apis: ['setTimeout'] });
  const clay = makeClay(widgetVals || [], {});
  const save = { tagName: 'button' };
  const node = { children: [save], querySelector: () => save, insertBefore(el, ref) { this.children.splice(this.children.indexOf(ref), 0, el); } };
  clay.items.filter((it) => it.config.type === 'submit')[0].$element[0] = node;
  clayConfigCustom.call(clay, {});
  clay._handlers.AFTER_BUILD();
  return { clay, listeners, node, save, cancel: node.children[0], loc: global.window.location, restore: () => { mock.timers.reset(); global.document = savedDoc; } };
}

test('Cancel: a button before Save; nothing was applied live: it just closes the page without a payload', async () => {
  const calls = [];
  const c = renderCancel({ sendMessage: (t, m) => { calls.push(m); return Promise.resolve({ ok: true }); } });
  try {
    assert.strictEqual(c.node.children[0].textContent, 'Cancel');
    assert.strictEqual(c.node.children[1], c.save, 'Save stays last');
    c.clay.byKey['SettingLanguageID'].value = 3;   // changed on the page, nothing sent yet (inside the debounce)
    c.cancel.handlers[0]();
    await flush();
    assert.strictEqual(c.loc.href, 'pebblejs://close#');
    assert.strictEqual(calls.length, 0, 'the pending debounced send is dropped');
    mock.timers.tick(1000);
    assert.strictEqual(calls.length, 0);
  } finally { c.restore(); }
});

test('Cancel after a live apply: the settings the page opened with are sent, then the page closes', async () => {
  const calls = [];
  let release = null;
  const c = renderCancel({ sendMessage: (t, m) => { calls.push(m); return new Promise((r) => { if (calls.length === 1) { r({ ok: true }); } else { release = r; } }); } });
  try {
    const opened = c.clay.byKey['SettingLanguageID'].value;
    c.clay.byKey['SettingLanguageID'].value = 3;
    fire(c.clay, 'SettingLanguageID');
    mock.timers.tick(500);
    await flush();
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].settings.SettingLanguageID.value, 3);
    c.cancel.handlers[0]();
    await flush();
    assert.strictEqual(calls.length, 2, 'the restore goes out at once');
    assert.strictEqual(calls[1].settings.SettingLanguageID.value, opened);
    assert.strictEqual(calls[1].settings.PluginCatalog, undefined);
    assert.strictEqual(c.loc.href, '', 'the page waits for the delivery');
    release({ ok: true });
    await flush(); await flush();
    assert.strictEqual(c.loc.href, 'pebblejs://close#');
  } finally { c.restore(); }
});

test('Cancel while a live message is in flight: the restore follows it, a later one never overtakes', async () => {
  const calls = [];
  const rel = [];
  const c = renderCancel({ sendMessage: (t, m) => { calls.push(m); return new Promise((r) => { rel.push(r); }); } });
  try {
    const opened = c.clay.byKey['SettingLanguageID'].value;
    c.clay.byKey['SettingLanguageID'].value = 5;
    fire(c.clay, 'SettingLanguageID');
    mock.timers.tick(500);
    c.cancel.handlers[0]();
    assert.strictEqual(calls.length, 1, 'still the first one in flight');
    rel[0]({ ok: true });
    await flush(); await flush();
    assert.strictEqual(calls.length, 2);
    assert.strictEqual(calls[1].settings.SettingLanguageID.value, opened);
    rel[1]({ ok: true });
    await flush(); await flush();
    assert.strictEqual(c.loc.href, 'pebblejs://close#');
  } finally { c.restore(); }
});

test('Cancel without a live channel just closes', async () => {
  const c = renderCancel(undefined);
  try {
    c.cancel.handlers[0]();
    await flush();
    assert.strictEqual(c.loc.href, 'pebblejs://close#');
  } finally { c.restore(); }
});

test('the dialog\'s send-now event sends the pending change at once', async () => {
  const calls = [];
  const c = renderCancel({ sendMessage: (t, m) => { calls.push(m); return Promise.resolve({ ok: true }); } });
  try {
    c.clay.byKey['SettingLanguageID'].value = 4;
    fire(c.clay, 'SettingLanguageID');
    c.listeners.aikaLiveFlush.forEach((fn) => fn());
    assert.strictEqual(calls.length, 1, 'no 500 ms wait');
    mock.timers.tick(1000);
    await flush();
    assert.strictEqual(calls.length, 1, 'and not again');
  } finally { c.restore(); }
});
