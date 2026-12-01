// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

// Minimal XMLHttpRequest wrapper shared by the sources of the Aika plugin (plugin/source.ts).
// `onError` (optional) hears about a network error or a timeout; without it a failed request
// simply never calls back.
export function xhrRequest(url: string, type: string, callback: (responseText: string) => void,
                           onError?: (message: string) => void): void {
  const xhr = new XMLHttpRequest();
  xhr.onload = function (this: XMLHttpRequest) {
    callback(this.responseText);
  };
  if (onError) {
    xhr.onerror = function () { onError('network error'); };
    xhr.ontimeout = function () { onError('timeout'); };
  }
  xhr.open(type, url);
  xhr.send();
}
