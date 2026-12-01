// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Entry of Aika's own phone plugin: bundled by esbuild into the root plugin.js (npm run
   build:plugin), which the pbw carries (package.json `pebble.plugin.script`). The phone app's
   plugin host evaluates it cold per request; it only registers the source handler. */

import { handleSource } from './source';
import { xhrRequest } from '../http';

Pebble.registerSourceHandler!((request: any, respond: any) => {
  handleSource(request, {
    now: () => Date.now(),
    getItem: (k) => localStorage.getItem(k),
    setItem: (k, v) => { localStorage.setItem(k, v); },
    get: (url, done) => xhrRequest(url, 'GET', (text) => done(null, text), (msg) => done(msg, '')),
  }, respond);
});
