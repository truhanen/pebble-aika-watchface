// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

// Per-widget refresh of the plugin widgets: the pure interval / due-group computation
// (plugin_refresh.ts) and updatePlugins fetching only the due groups (plugins.ts).
const test = require('node:test');
const assert = require('node:assert');
const R = require('../src/pkjs/plugin_refresh');
const { groupSelections, normalizeSelection, noData } = require('../src/pkjs/plugins_parse');

const ENUM = [
  { uuid: 'fast', name: 'Fast', sources: [
    { category: 'notifications', items: ['latest'], suggestedRefreshIntervalSec: 30, properties: { text: ['shortText'] } },
    { category: 'music', items: ['now'], suggestedRefreshIntervalSec: 5, properties: { title: ['shortText'] } } ] },
  { uuid: 'slow', name: 'Slow', sources: [
    { category: 'weather', items: ['location'], properties: { temperature: ['numericValue'] } },   // no field: the default 300 s
    { category: 'power', items: ['price'], suggestedRefreshIntervalSec: 7200, properties: { v: ['numericValue'] } },
    { category: 'huge', items: ['x'], suggestedRefreshIntervalSec: 86400, properties: { v: ['numericValue'] } } ] },
  { uuid: 'other', name: 'Other', sources: [
    { category: 'weather', items: ['location'], suggestedRefreshIntervalSec: 900, properties: { temperature: ['numericValue'] } } ] },
  null, { bogus: 1 },
];

test('sourceIntervals: per plugin + category + item, 300 s when undeclared, the shortest for an any-plugin lookup', () => {
  const m = R.sourceIntervals(ENUM);
  assert.strictEqual(m['fast|notifications|latest'], 30);
  assert.strictEqual(m['slow|weather|location'], 300);
  assert.strictEqual(m['other|weather|location'], 900);
  assert.strictEqual(m['|weather|location'], 300);
  assert.deepStrictEqual(R.sourceIntervals(undefined), {});
  assert.strictEqual(R.sourceSeconds('x'), 300);
  assert.strictEqual(R.sourceSeconds(-5), 300);
});

test('secToMin: rounded up, at least 1 min ("30 s" is 1 min), at most 240', () => {
  assert.deepStrictEqual([5, 30, 60, 61, 300, 7200, 86400].map(R.secToMin), [1, 1, 1, 2, 5, 120, 240]);
});

test('cleanRefresh: an integer 1..240, digits accepted, clamped; anything else is none', () => {
  assert.strictEqual(R.cleanRefresh(15), 15);
  assert.strictEqual(R.cleanRefresh('7'), 7);
  assert.strictEqual(R.cleanRefresh(999), 240);
  assert.strictEqual(R.cleanRefresh(0), undefined);
  assert.strictEqual(R.cleanRefresh('x'), undefined);
  assert.strictEqual(R.cleanRefresh(undefined), undefined);
  assert.strictEqual(R.cleanRefresh(2.9), 2);
});

const I = R.sourceIntervals(ENUM);
const S = (o) => normalizeSelection(Object.assign({ category: 'weather', item: 'location', property: 'temperature' }, o));

test('selectionRefreshMin: a slot shared with a default-interval widget takes the shorter of its custom refresh and the plugin\'s', () => {
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'slow', refresh: 2, refreshDef: true }), I), 2);
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'slow', refresh: 30, refreshDef: true }), I), 5);
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'slow', refresh: 30 }), I), 30);
});

test('selectionRefreshMin: its own refresh, else the plugin\'s interval; old selections without it use the plugin\'s', () => {
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'slow' }), I), 5);
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'other' }), I), 15);
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'slow', refresh: 2 }), I), 2);
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'slow', refresh: 500 }), I), 240);
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'fast', category: 'notifications', item: 'latest', property: 'text' }), I), 5, 'a 30 s plugin: default floored at 5');
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'fast', category: 'notifications', item: 'latest', property: 'text', refresh: 1 }), I), 1, 'explicit 1 stays');
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'fast', category: 'notifications', item: 'latest', property: 'text', refresh: 3, refreshDef: true }), I), 3);
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'fast', category: 'notifications', item: 'latest', property: 'text', refresh: 30, refreshDef: true }), I), 5);
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'other' }), I), 15, 'slow plugin unchanged');
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'slow', category: 'power', item: 'price' }), I), 120);
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'slow', category: 'huge', item: 'x' }), I), 240);
  assert.strictEqual(R.selectionRefreshMin(S({ plugin: 'nobody' }), I), 5, 'unknown plugin: 300 s');
  assert.strictEqual(R.selectionRefreshMin(S({}), I), 5, 'any-plugin selection: the shortest offering plugin');
});

test('a stored selection keeps a valid refresh only', () => {
  assert.strictEqual(S({ refresh: 20 }).refresh, 20);
  assert.strictEqual(S({ refresh: 0 }).refresh, undefined);
  assert.strictEqual(S({ refresh: 'soon' }).refresh, undefined);
  assert.strictEqual(S({ refresh: 1000 }).refresh, 240);
});

test('groupIntervalMin is the shortest of the group\'s slots; watchPollMin the shortest of all groups, 30 with none', () => {
  const sels = [S({ plugin: 'slow' }), S({ plugin: 'slow', refresh: 2, property: 'feels' }), S({ plugin: 'other' }),
    S({ plugin: 'slow', category: 'power', item: 'price', property: 'v' })];
  const groups = groupSelections(sels);
  assert.strictEqual(groups.length, 3);
  assert.deepStrictEqual(groups.map((g) => R.groupIntervalMin(g, sels, I)), [2, 15, 120]);
  assert.strictEqual(R.watchPollMin(groups, sels, I), 2);
  const rest = [sels[2], sels[3]];
  assert.strictEqual(R.watchPollMin(groupSelections(rest), rest, I), 15);
  assert.strictEqual(R.watchPollMin([], [], I), 30);
  assert.strictEqual(R.watchPollMin(groupSelections([S({ plugin: 'slow', category: 'huge', item: 'x' })]), [S({ plugin: 'slow', category: 'huge', item: 'x' })], I), 240);
});

test('groupDue: never fetched / future stamp / forced = due; else when the interval less 30 s has passed', () => {
  assert.strictEqual(R.groupDue(undefined, 1000, 5, false), true);
  assert.strictEqual(R.groupDue(2000, 1000, 5, false), true);
  assert.strictEqual(R.groupDue(900, 1000, 5, true), true);
  assert.strictEqual(R.groupDue(1000, 1000 + 60 - 31, 1, false), false);
  assert.strictEqual(R.groupDue(1000, 1000 + 60 - 30, 1, false), true, 'a minute-aligned poll a few seconds early still fetches');
  assert.strictEqual(R.groupDue(1000, 1000 + 269, 5, false), false);
  assert.strictEqual(R.groupDue(1000, 1000 + 270, 5, false), true);
});

test('dueFlags: a group is also due when a slot has no kept result for its current selection', () => {
  const sels = [S({ plugin: 'slow' }), S({ plugin: 'other' })];
  const groups = groupSelections(sels);
  const stamps = { [R.groupKey(groups[0])]: 1000, [R.groupKey(groups[1])]: 1000 };
  const cache = {};
  assert.deepStrictEqual(R.dueFlags(groups, sels, I, stamps, cache, 1010, false), [true, true], 'no kept results yet');
  const full = R.updatedCache(groups, sels, {}, [{ slot: 0, value: '1', unit: '' }, { slot: 1, value: '2', unit: '' }]);
  assert.deepStrictEqual(R.dueFlags(groups, sels, I, stamps, full, 1010, false), [false, false]);
  assert.deepStrictEqual(R.dueFlags(groups, sels, I, stamps, full, 1010, true), [true, true], 'forced: all');
  assert.deepStrictEqual(R.dueFlags(groups, sels, I, stamps, full, 1000 + 290, false), [true, false], 'only the 5 min group');
  const changed = [S({ plugin: 'slow', category: 'x2' }), sels[1]];   // slot 0's selection changed: its kept result is stale
  assert.deepStrictEqual(R.dueFlags(groupSelections(changed), changed, I, stamps, full, 1010, false), [true, false]);
  const retimed = [S({ plugin: 'slow', refresh: 9 }), sels[1]];   // only a refresh changed: the kept result stays
  assert.deepStrictEqual(R.dueFlags(groupSelections(retimed), retimed, I, stamps, full, 1010, false), [false, false]);
});

test('updatedCache: keeps the results of the slots still placed, fetched ones win, removed slots drop', () => {
  const sels = [S({ plugin: 'slow' }), S({ plugin: 'other' })];
  const groups = groupSelections(sels);
  const first = R.updatedCache(groups, sels, {}, [{ slot: 0, value: '1', unit: '' }, { slot: 1, value: '2', unit: '' }]);
  const next = R.updatedCache(groups, sels, first, [{ slot: 0, value: '9', unit: '' }]);
  assert.strictEqual(next['0'].r.value, '9');
  assert.strictEqual(next['1'].r.value, '2');
  const only0 = R.updatedCache(groupSelections([sels[0]]), [sels[0]], next, []);
  assert.deepStrictEqual(Object.keys(only0), ['0']);
  assert.strictEqual(R.cachedResult(next, 1, S({ plugin: 'other', property: 'zz' })), null, 'another selection: not reused');
  assert.deepStrictEqual(R.cachedResult(next, 1, S({ plugin: 'other', refresh: 3, refreshDef: true })), { slot: 1, value: '2', unit: '' }, 'a refresh change keeps it');
  assert.deepStrictEqual(R.cachedResult(next, 1, sels[1]), { slot: 1, value: '2', unit: '' });
  assert.deepStrictEqual(noData(3), { slot: 3, value: '--', unit: '' });
});

// ------------------------------------------------------------------ updatePlugins

function setup(selections) {
  const store = { disable_plugins: 'no', plugin_selections: JSON.stringify(selections) };
  const sent = [], requests = [];
  const behaviour = { fail: {}, value: {} };
  let nowMs = 1700000000000;
  Date.now = () => nowMs;
  global.window = { localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  } };
  global.Pebble = {
    enumeratePlugins: () => ENUM,
    subscribeToSource: (req) => {
      requests.push(req.plugin + '|' + req.category);
      if (behaviour.fail[req.plugin]) { req.onError('boom'); return { unsubscribe() {} }; }
      const v = behaviour.value[req.plugin] === undefined ? 10 : behaviour.value[req.plugin];
      req.onData({ instances: [{ instanceId: 'a', properties: { temperature: { numericValue: { value: v, unit: 'C' } },
        text: { shortText: { text: 'hi' + v } } } }] });
      return { unsubscribe() {} };
    },
    sendAppMessage: (m, ok) => { sent.push(m); ok(); },
  };
  delete require.cache[require.resolve('../src/pkjs/plugins')];
  const pl = require('../src/pkjs/plugins');
  return { sent, requests, store, behaviour, plugins: pl, update: pl.updatePlugins,
    advance: (s) => { nowMs += s * 1000; },
    data: () => sent.filter((m) => m.PluginData !== undefined).map((m) => m.PluginData.split('\x1f')) };
}

const FAST = { plugin: 'fast', category: 'notifications', item: 'latest', property: 'text', shape: 'x', refresh: 1 };   // explicit 1 min: the default would be 5
const SLOW = { plugin: 'slow', category: 'weather', item: 'location', property: 'temperature' };

test('updatePlugins: only the due groups are fetched on a poll; the others come from the kept results (PluginData stays complete)', () => {
  const t = setup([FAST, SLOW]);
  t.update(true);                                   // a cold request / config save: everything
  assert.deepStrictEqual(t.requests.sort(), ['fast|notifications', 'slow|weather']);
  assert.deepStrictEqual(t.data()[0].slice(0, 4), ['0', 'hi10', '', '0']);
  assert.deepStrictEqual(t.data()[0].slice(5, 9), ['1', '10', 'C', '0']);
  t.requests.length = 0;
  t.advance(60);
  t.behaviour.value.fast = 11;
  t.update(false);                                  // 1 min later: the fast plugin (30 s -> 1 min) is due, the 5 min one is not
  assert.deepStrictEqual(t.requests, ['fast|notifications']);
  const last = t.data()[t.data().length - 1];
  assert.deepStrictEqual(last.slice(0, 4), ['0', 'hi11', '', '0']);
  assert.deepStrictEqual(last.slice(5, 9), ['1', '10', 'C', '0'], 'the slow slot is the kept value');
  t.requests.length = 0;
  t.advance(60);
  t.update(false);
  assert.deepStrictEqual(t.requests, ['fast|notifications']);
  t.advance(60 * 3 + 30);                           // the 5 min group is due (less the 30 s slack)
  t.requests.length = 0;
  t.behaviour.value.slow = 12;
  t.update(false);
  assert.deepStrictEqual(t.requests.sort(), ['fast|notifications', 'slow|weather']);
  const l2 = t.data()[t.data().length - 1];
  assert.deepStrictEqual(l2.slice(5, 9), ['1', '12', 'C', '0']);
});

test('updatePlugins: nothing due = no fetch and no message; a forced update fetches all again', () => {
  const t = setup([SLOW]);
  t.update(true);
  const n = t.sent.length;
  t.advance(120);
  t.update(false);
  assert.strictEqual(t.requests.length, 1);
  assert.strictEqual(t.sent.length, n);
  t.update(true);
  assert.strictEqual(t.requests.length, 2);
});

test('updatePlugins: a custom refresh on the widget beats the plugin\'s interval', () => {
  const t = setup([Object.assign({}, SLOW, { refresh: 2 })]);
  t.update(true);
  t.advance(60);
  t.update(false);
  assert.strictEqual(t.requests.length, 1, 'not yet: 2 min');
  t.advance(60);
  t.update(false);
  assert.strictEqual(t.requests.length, 2);
});

test('updatePlugins: a failed group is retried at the next poll, not after its interval; the other group is untouched', () => {
  const t = setup([FAST, SLOW]);
  t.behaviour.fail.slow = true;
  t.update(true);
  assert.deepStrictEqual(t.data()[0].slice(5, 9), ['1', '--', '', '0']);
  t.requests.length = 0;
  t.advance(60);
  t.behaviour.fail.slow = false;
  t.update(false);
  assert.deepStrictEqual(t.requests.sort(), ['fast|notifications', 'slow|weather'], 'the failed group is fetched again at once');
  assert.deepStrictEqual(t.data()[t.data().length - 1].slice(5, 9), ['1', '10', 'C', '0']);
});

test('updatePlugins: sends the watch poll interval (min over the groups) when it differs from the last one sent', () => {
  const t = setup([FAST, SLOW]);
  assert.strictEqual(t.plugins.pollIntervalMin(), 1);
  t.update(true);
  assert.deepStrictEqual(t.sent.filter((m) => m.SettingPollIntervalMin !== undefined), [{ SettingPollIntervalMin: 1 }]);
  t.advance(60);
  t.update(true);
  assert.strictEqual(t.sent.filter((m) => m.SettingPollIntervalMin !== undefined).length, 1, 'unchanged: not resent');
  const u = setup([SLOW]);
  assert.strictEqual(u.plugins.pollIntervalMin(), 5);
  assert.strictEqual(setup([]).plugins.pollIntervalMin(), 30, 'no plugin widget: the default 30 min');
});

test('updatePlugins: a changed selection does not reuse its kept result', () => {
  const t = setup([SLOW]);
  t.update(true);
  t.advance(60);
  t.store.plugin_selections = JSON.stringify([Object.assign({}, SLOW, { property: 'text', shape: 'x' })]);
  t.update(false);                                  // not due by time, but the kept result belongs to another selection
  assert.strictEqual(t.requests.length, 2);
  assert.strictEqual(t.data()[t.data().length - 1][1], 'hi10');
});

test('stalenessFor: half the interval in ms for a poll, 0 when forced or the interval is unusable', () => {
  assert.strictEqual(R.stalenessFor(10, false), 300000);
  assert.strictEqual(R.stalenessFor(5, false), 150000);
  assert.strictEqual(R.stalenessFor(1, false), 30000);
  assert.strictEqual(R.stalenessFor(10, true), 0);
  assert.strictEqual(R.stalenessFor(0, false), 0);
  assert.strictEqual(R.stalenessFor(NaN, false), 0);
});

/***** failed fetches keep the last good value (failureOutcome) *****/

test('failureOutcome: success, 1st and 2nd failure reuse the kept value, the 3rd reads "--", a success resets', () => {
  const good = { slot: 0, value: '10', unit: 'C' };
  const kept = (slot) => (slot === 0 ? good : null);
  const fail = [noData(0)];
  assert.deepStrictEqual(R.failureOutcome([{ slot: 0, value: '11', unit: 'C' }], kept, 2), { results: [{ slot: 0, value: '11', unit: 'C' }], fails: 0 });
  assert.deepStrictEqual(R.failureOutcome(fail, kept, 0), { results: [good], fails: 1 });
  assert.deepStrictEqual(R.failureOutcome(fail, kept, 1), { results: [good], fails: 2 });
  assert.deepStrictEqual(R.failureOutcome(fail, kept, 2), { results: [noData(0)], fails: 3 });
  assert.deepStrictEqual(R.failureOutcome(fail, kept, 3), { results: [noData(0)], fails: 3 }, 'stays "--", count capped');
  assert.strictEqual(R.failureOutcome(fail, kept, undefined).fails, 1);
});

test('failureOutcome: no kept value yet = "--" at once; an EMPTY answer is no failure', () => {
  assert.deepStrictEqual(R.failureOutcome([noData(3)], () => null, 0).results, [noData(3)]);
  const empty = { slot: 0, value: '', unit: '' };
  assert.deepStrictEqual(R.failureOutcome([empty], () => ({ slot: 0, value: '10', unit: 'C' }), 1), { results: [empty], fails: 0 });
});

test('updatePlugins: a failing group keeps its last value for 2 polls, shows "--" on the 3rd, and a success resets the count', () => {
  const t = setup([SLOW]);
  const shown = () => t.store.plugins_last_sent.split('\x1f').slice(1, 3);
  t.update(true);
  assert.deepStrictEqual(shown(), ['10', 'C']);
  t.behaviour.fail.slow = true;
  t.advance(300); t.update(false);
  assert.deepStrictEqual(shown(), ['10', 'C'], '1st failure');
  t.advance(60); t.update(false);
  assert.deepStrictEqual(shown(), ['10', 'C'], '2nd failure');
  t.advance(60); t.update(false);
  assert.strictEqual(shown()[0], '--', '3rd failure');
  t.behaviour.fail.slow = false; t.behaviour.value.slow = 12;
  t.advance(60); t.update(false);
  assert.deepStrictEqual(shown(), ['12', 'C']);
  t.behaviour.fail.slow = true;
  t.advance(300); t.update(false);
  t.advance(60); t.update(false);
  assert.deepStrictEqual(shown(), ['12', 'C'], 'the count restarted after the success');
});
