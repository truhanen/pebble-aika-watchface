// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// fetch-based GET for Aika's phone plugin (plugin/index.ts). The phone app's plugin host provides
// `fetch` (Promise-based; ok / status / text()) but no XMLHttpRequest, so the plugin must not touch
// ../http (the PKJS XHR wrapper). A non-2xx status and a network error both reach `done` as an
// error string; `done` is called exactly once.
export function fetchText(url: string, done: (err: string | null, text: string) => void): void {
  let settled = false;
  const finish = (err: string | null, text: string) => {
    if (settled) { return; }
    settled = true;
    done(err, text);
  };
  fetch(url).then((resp: any) => {
    if (!resp.ok) { finish('HTTP ' + resp.status, ''); return undefined; }
    return resp.text().then((text: string) => { finish(null, text); });
  }).then(undefined, (e: any) => { finish(String((e && e.message) || e || 'network error'), ''); });
}
