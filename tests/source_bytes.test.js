// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
'use strict';
/* The phone's JS engine takes the app's source as a C string: a literal NUL byte (e.g. typed inside a regex class instead
   of the \x00 escape) makes the whole bundle fail to load ("embedded null character"), so no control bytes in the sources. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

test('the TypeScript sources of the phone side hold no control characters but tab and newline', () => {
  const dir = path.join(__dirname, '..', 'src', 'ts');
  const bad = [];
  fs.readdirSync(dir).filter((f) => f.endsWith('.ts')).forEach((f) => {
    if (/[\x00-\x08\x0b-\x1f\x7f]/.test(fs.readFileSync(path.join(dir, f), 'utf8'))) { bad.push(f); }
  });
  assert.deepStrictEqual(bad, []);
});
