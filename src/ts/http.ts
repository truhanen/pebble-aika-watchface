// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Minimal XMLHttpRequest wrapper shared by the electricity / crypto / currency sources.
// No error callback: a failed request simply never calls back (callers time out or retry
// on the next poll).
export function xhrRequest(url: string, type: string, callback: (responseText: string) => void): void {
  const xhr = new XMLHttpRequest();
  xhr.onload = function (this: XMLHttpRequest) {
    callback(this.responseText);
  };
  xhr.open(type, url);
  xhr.send();
}
