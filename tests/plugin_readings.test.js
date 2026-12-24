// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// The Reading dropdown's values (plugin_readings.ts): envelope -> { instanceId: { property: text } } and the
// request handler that answers the config page over the live channel.
const test = require('node:test');
const assert = require('node:assert');
const R = require('../src/pkjs/plugin_readings');

const NOW = new Date(2026, 11, 10, 8, 0).getTime();
const at = (days, h, m) => new Date(2026, 11, 10 + days, h, m).getTime() / 1000;

test('readingText: numeric with unit, boolean On / Off, text, long text cut at 20, nothing for icons / series / absent', () => {
  assert.strictEqual(R.readingText({ numericValue: { value: 21.2999, unit: '°C' } }, false, NOW), '21.3 °C');
  assert.strictEqual(R.readingText({ numericValue: { value: 3 } }, false, NOW), '3');
  assert.strictEqual(R.readingText({ boolean: { value: true } }, false, NOW), 'On');
  assert.strictEqual(R.readingText({ boolean: { value: false } }, false, NOW), 'Off');
  assert.strictEqual(R.readingText({ shortText: { text: 'Cloudy' } }, false, NOW), 'Cloudy');
  assert.strictEqual(R.readingText({ longText: { text: 'line one\nline two' } }, false, NOW), 'line one line two');
  const long = R.readingText({ longText: { text: 'abcdefghijklmnopqrstuvwxyz' } }, false, NOW);
  assert.strictEqual(long, 'abcdefghijklmnopqrs…');
  assert.strictEqual(long.length, 20);
  assert.strictEqual(R.readingText({ icon: { width: 1 } }, false, NOW), '');
  assert.strictEqual(R.readingText({ series: {} }, false, NOW), '');
  assert.strictEqual(R.readingText(undefined, false, NOW), '');
  assert.strictEqual(R.readingText({ numericValue: { value: NaN } }, false, NOW), '');
});

test('timestampText: today H:MM, 1..6 days ahead weekday + time, otherwise the date; all-day without time', () => {
  assert.strictEqual(R.timestampText(at(0, 9, 5), false, NOW), '9:05');
  assert.strictEqual(R.timestampText(at(1, 9, 30), false, NOW), 'Fri 9:30');
  assert.strictEqual(R.timestampText(at(7, 9, 30), false, NOW), '17.12.');
  assert.strictEqual(R.timestampText(at(-2, 9, 30), false, NOW), '8.12.');
  assert.strictEqual(R.timestampText(Date.UTC(2026, 11, 10) / 1000, true, NOW), 'Today');
  assert.strictEqual(R.timestampText(Date.UTC(2026, 11, 12) / 1000, true, NOW), 'Sat');
  assert.strictEqual(R.timestampText(Date.UTC(2026, 11, 24) / 1000, true, NOW), '24.12.');
  assert.strictEqual(R.timestampText(-1, false, NOW), '');
});

test('readingTexts: every instance, the requested properties, unusable ones left out', () => {
  const env = { instances: [
    { instanceId: 'a', properties: { t: { numericValue: { value: 4, unit: '°C' } }, ok: { boolean: { value: true } }, i: { icon: {} } } },
    { instanceId: 7, properties: { t: { numericValue: { value: -1.5, unit: '°C' } }, when: { timestamp: { value: at(0, 17, 0) } } } },
    { properties: { t: { numericValue: { value: 9 } } } },
    null,
  ] };
  assert.deepStrictEqual(R.readingTexts(env, ['t', 'ok', 'i', 'when', 'nope'], NOW), {
    a: { t: '4 °C', ok: 'On' },
    7: { t: '-1.5 °C', when: '17:00' },
    3: { t: '9' },
  });
  assert.deepStrictEqual(R.readingTexts(null, ['t'], NOW), {});
});

test('parseReadingsRequest validates the page message', () => {
  const ok = { type: 'aikaReadings', plugin: 'p', category: 'c', item: 'i', properties: ['a', 'a', 'b', 3, ''] };
  assert.deepStrictEqual(R.parseReadingsRequest(ok), { plugin: 'p', category: 'c', item: 'i', properties: ['a', 'b'] });
  assert.strictEqual(R.parseReadingsRequest(Object.assign({}, ok, { type: 'aikaLiveSettings' })), null);
  assert.strictEqual(R.parseReadingsRequest(Object.assign({}, ok, { plugin: '' })), null);
  assert.strictEqual(R.parseReadingsRequest(Object.assign({}, ok, { properties: [] })), null);
  assert.strictEqual(R.parseReadingsRequest(null), null);
});

function deps(subscribe) {
  const timers = [];
  return { timers, d: { subscribe, setTimer: (fn, ms) => { timers.push({ fn, ms, cleared: false }); return timers.length - 1; },
    clearTimer: (t) => { timers[t].cleared = true; }, now: () => NOW } };
}
const REQ = { type: 'aikaReadings', plugin: 'p', category: 'c', item: 'i', properties: ['t'] };

test('handleReadingsRequest: one subscription for all properties (no icon size), answers with the texts, unsubscribes, stops the timer', () => {
  let req, unsub = 0;
  const { d, timers } = deps((r) => { req = r; return { unsubscribe: () => { unsub++; } }; });
  const replies = [];
  R.handleReadingsRequest(REQ, d, (x) => replies.push(x));
  assert.deepStrictEqual([req.plugin, req.category, req.item, req.properties, req.iconPixelSize], ['p', 'c', 'i', ['t'], undefined]);
  assert.strictEqual(timers[0].ms, 5000);
  req.onData({ instances: [{ instanceId: 'a', properties: { t: { numericValue: { value: 5, unit: 'mm' } } } }] });
  req.onData({ instances: [] });
  assert.deepStrictEqual(replies, [{ ok: true, readings: { a: { t: '5 mm' } }, count: 1, series: {} }]);
  assert.strictEqual(unsub, 1);
  assert.ok(timers[0].cleared);
});

test('handleReadingsRequest: synchronous data, timeout after 5 s, source error, no API, bad request, a throwing subscribe: one reply each', () => {
  const sync = deps((r) => { r.onData({ instances: [{ instanceId: 'a', properties: { t: { boolean: { value: true } } } }] }); return { unsubscribe() {} }; });
  let out = [];
  R.handleReadingsRequest(REQ, sync.d, (x) => out.push(x));
  assert.deepStrictEqual(out, [{ ok: true, readings: { a: { t: 'On' } }, count: 1, series: {} }]);

  const slow = deps(() => ({ unsubscribe() {} }));
  out = [];
  R.handleReadingsRequest(REQ, slow.d, (x) => out.push(x));
  assert.strictEqual(out.length, 0);
  slow.timers[0].fn();
  slow.timers[0].fn();
  assert.deepStrictEqual(out, [{ ok: false, error: 'timeout' }]);

  let errReq;
  const err = deps((r) => { errReq = r; return { unsubscribe() {} }; });
  out = [];
  R.handleReadingsRequest(REQ, err.d, (x) => out.push(x));
  errReq.onError('x');
  assert.strictEqual(out[0].ok, false);

  out = [];
  R.handleReadingsRequest(REQ, deps(undefined).d, (x) => out.push(x));
  R.handleReadingsRequest({ type: 'aikaReadings' }, sync.d, (x) => out.push(x));
  R.handleReadingsRequest(REQ, deps(() => { throw new Error('x'); }).d, (x) => out.push(x));
  assert.deepStrictEqual(out.map((x) => x.ok), [false, false, false]);
});

test('seriesShapes: [stepSec, point count] of each series property, from the first instance that has it', () => {
  const env = { instances: [
    { instanceId: 'a', properties: { t: { numericValue: { value: 1 } } } },
    { instanceId: 'b', properties: { price: { series: { start: 0, stepSec: 900, numericValue: { values: [1, 2, 3], unit: 'c/kWh' } } } } },
  ] };
  assert.deepStrictEqual(R.seriesShapes(env, ['t', 'price', 'gone'], 0), { price: [900, 3, 0] });
  assert.deepStrictEqual(R.seriesShapes({ instances: [{ properties: { p: { series: { stepSec: 0, numericValue: { values: [1] } } } } }] }, ['p']), { p: [0, 1, 0] });
  assert.deepStrictEqual(R.seriesShapes(null, ['p']), {});
});

test('seriesShapes: a series without start and stepSec is [0, count]; an instance with a time axis wins; null values are no marker', () => {
  const inst = (series) => ({ properties: { p: { series } } });
  const bare = { numericValue: { values: [1, 2] } }, timed = { start: 0, stepSec: 3600, numericValue: { values: [null, null, 3] } };
  assert.deepStrictEqual(R.seriesShapes({ instances: [inst(bare)] }, ['p'], 0), { p: [0, 2, 0] });
  assert.deepStrictEqual(R.seriesShapes({ instances: [inst(bare), inst(timed)] }, ['p'], 0), { p: [3600, 3, 0] });
  assert.deepStrictEqual(R.seriesShapes({ instances: [inst({ stepSec: 60, numericValue: { values: [1] } })] }, ['p']), { p: [0, 1, 0] }, 'no start');
  assert.deepStrictEqual(R.seriesShapes({ instances: [inst({ start: 0, stepSec: 60, numericValue: { values: [] } })] }, ['p']), { p: [60, 0, 0] });
});
