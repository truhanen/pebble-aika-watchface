// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Pure electricity price logic (quiet hours, cheap bar, next cheap / cheapest windows). It
   ran on the watch (src/c/electricity_calc.c) until 2.0; the Aika plugin computes it on the
   phone now. A faithful port: the same integer arithmetic (prices in 0.01 snt/kWh, C-style
   truncating division and round-half-away-from-zero averages), tested against the vectors of
   the old C test (tests/electricity_calc.test.js). No Pebble/browser globals. */

export const QUARTER_S = 900;
export const WIN_QUARTERS = 4;          // 1 hour = four 15-min quarters

export interface ElecWindow { found: boolean; startIdx: number; len: number; avgCenti: number; }

const NOT_FOUND: ElecWindow = { found: false, startIdx: 0, len: 0, avgCenti: 0 };

// Integer average of `sum` over `n` (> 0), rounded half away from zero (the C code's
// (sum + n/2) / n on the magnitude).
function roundedAvg(sum: number, n: number): number {
  const half = Math.floor(n / 2);
  return sum >= 0 ? Math.floor((sum + half) / n) : -Math.floor((-sum + half) / n);
}

// Index of the quarter containing `now` (epoch s) in a table starting at startEpoch, or -1.
export function currentIndex(startEpoch: number, count: number, now: number): number {
  if (count === 0 || now < startEpoch) { return -1; }
  const idx = Math.floor((now - startEpoch) / QUARTER_S);
  return idx >= count ? -1 : idx;
}

// Average of the quarters whose start lies in [dayStart, dayEnd) (epoch s), or null.
export function todayAverage(prices: number[], startEpoch: number, dayStart: number, dayEnd: number): number | null {
  let sum = 0, n = 0;
  for (let i = 0; i < prices.length; i++) {
    const start = startEpoch + i * QUARTER_S;
    if (start >= dayStart && start < dayEnd) { sum += prices[i]; n++; }
  }
  return n === 0 ? null : roundedAvg(sum, n);
}

// "x.x" with one decimal of snt (rounded half away from zero) for a value in 0.01 snt.
export function formatPrice(valueCenti: number, sep: string): string {
  const deci = valueCenti >= 0 ? Math.floor((valueCenti + 5) / 10) : -Math.floor((-valueCenti + 5) / 10);
  const neg = deci < 0;
  const a = neg ? -deci : deci;
  return (neg ? '-' : '') + Math.floor(a / 10) + sep + (a % 10);
}

// True if `hour` (0-23) is in the quiet window [quietStart, quietEnd), wrapping midnight;
// start == end is an empty window.
export function hourInQuiet(hour: number, quietStart: number, quietEnd: number): boolean {
  if (quietStart === quietEnd) { return false; }
  if (quietStart < quietEnd) { return hour >= quietStart && hour < quietEnd; }
  return hour >= quietStart || hour < quietEnd;
}

// clamp(trunc(mean * factorPct / 100), floor, ceiling), 0.01 snt.
export function cheapBar(meanCenti: number, factorPct: number, floorCenti: number, ceilingCenti: number): number {
  let bar = Math.trunc((meanCenti * factorPct) / 100);
  if (bar < floorCenti) { bar = floorCenti; }
  if (bar > ceilingCenti) { bar = ceilingCenti; }
  return bar;
}

// Mean of the eligible quarters from fromIdx on, or null when none.
export function eligibleMean(prices: number[], eligible: boolean[], fromIdx: number): number | null {
  let sum = 0, n = 0;
  for (let i = Math.max(fromIdx, 0); i < prices.length; i++) {
    if (eligible[i]) { sum += prices[i]; n++; }
  }
  return n === 0 ? null : roundedAvg(sum, n);
}

// Earliest maximal run of >= minQuarters eligible quarters all <= bar, from fromIdx on.
export function findNextCheap(prices: number[], eligible: boolean[], fromIdx: number,
                              bar: number, minQuarters: number): ElecWindow {
  let runStart = -1;
  for (let i = Math.max(fromIdx, 0); i <= prices.length; i++) {
    const cheap = i < prices.length && eligible[i] && prices[i] <= bar;
    if (cheap) {
      if (runStart < 0) { runStart = i; }
    } else if (runStart >= 0) {
      const len = i - runStart;
      if (len >= minQuarters) {
        let sum = 0;
        for (let j = runStart; j < i; j++) { sum += prices[j]; }
        return { found: true, startIdx: runStart, len: len, avgCenti: roundedAvg(sum, len) };
      }
      runStart = -1;
    }
  }
  return NOT_FOUND;
}

// Lowest-average run of exactly winQuarters eligible quarters from fromIdx on (earliest on ties).
export function findCheapest(prices: number[], eligible: boolean[], fromIdx: number, winQuarters: number): ElecWindow {
  if (winQuarters <= 0) { return NOT_FOUND; }
  let found = false, bestIdx = 0, bestSum = 0;
  for (let i = Math.max(fromIdx, 0); i + winQuarters <= prices.length; i++) {
    let ok = true, sum = 0;
    for (let j = i; j < i + winQuarters; j++) {
      if (!eligible[j]) { ok = false; break; }
      sum += prices[j];
    }
    if (!ok) { continue; }
    if (!found || sum < bestSum) { found = true; bestIdx = i; bestSum = sum; }
  }
  return found ? { found: true, startIdx: bestIdx, len: winQuarters, avgCenti: roundedAvg(bestSum, winQuarters) } : NOT_FOUND;
}

// The earliest run below the bar, else (nothing beats the threshold) the cheapest window.
export function findNextCheapOrCheapest(prices: number[], eligible: boolean[], fromIdx: number,
                                        bar: number, winQuarters: number): ElecWindow {
  const w = findNextCheap(prices, eligible, fromIdx, bar, winQuarters);
  return w.found ? w : findCheapest(prices, eligible, fromIdx, winQuarters);
}

export interface ElecParams {
  quietStart: number;      // hour 0-23
  quietEnd: number;
  factorPct: number;       // 1..100
  floorCenti: number;
  ceilingCenti: number;
}

export const DEFAULT_ELEC_PARAMS: ElecParams = {
  quietStart: 23, quietEnd: 7, factorPct: 70, floorCenti: 200, ceilingCenti: 800,
};

export interface ElecSnapshot {
  nowIdx: number;
  nowCenti: number;
  next: ElecWindow;        // "next cheap" (with the cheapest-window fallback)
  cheapest: ElecWindow;    // "cheapest hour"
  nextStartEpoch: number;  // epoch s of the window starts (0 = none)
  cheapestStartEpoch: number;
}

// Everything the plugin serves, for the table (`prices`, 0.01 snt; quarter i starts at
// startEpoch + i*900) at `now` (epoch s). Null when `now` is outside the table.
export function snapshot(prices: number[], startEpoch: number, now: number, p: ElecParams): ElecSnapshot | null {
  const idx = currentIndex(startEpoch, prices.length, now);
  if (idx < 0) { return null; }
  const eligible: boolean[] = [];
  for (let i = 0; i < prices.length; i++) {
    eligible.push(!hourInQuiet(new Date((startEpoch + i * QUARTER_S) * 1000).getHours(), p.quietStart, p.quietEnd));
  }
  let next = NOT_FOUND;
  const mean = eligibleMean(prices, eligible, idx);
  if (mean !== null) {
    next = findNextCheapOrCheapest(prices, eligible, idx, cheapBar(mean, p.factorPct, p.floorCenti, p.ceilingCenti), WIN_QUARTERS);
  }
  const cheapest = findCheapest(prices, eligible, idx, WIN_QUARTERS);
  return {
    nowIdx: idx, nowCenti: prices[idx], next: next, cheapest: cheapest,
    nextStartEpoch: next.found ? startEpoch + next.startIdx * QUARTER_S : 0,
    cheapestStartEpoch: cheapest.found ? startEpoch + cheapest.startIdx * QUARTER_S : 0,
  };
}
