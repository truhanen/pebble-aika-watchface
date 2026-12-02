// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Phone side of the config-page preview values (face_values.ts): the last PluginData sent to the
   watch (localStorage `plugins_last_sent`, records `slot US value US unit US icon US raw`, see
   plugins_parse.ts packPluginData) mapped through the stored slot -> selection list
   (`plugin_selections`) to { selKey: { value, unit } }. The key is the one the config page
   computes for a row (config_widget_dialog.ts selKey of the placed selection, icon size included).
   Pure; never throws: bad or missing data gives null (no `v` in the catalogue). */

import { parseSelections } from './plugins_parse';
import { cleanSel, selKey } from './config_widget_dialog';

export interface LastValue { value: string; unit: string; }

const US = '\x1f';

export function bakeLastValues(lastSent: string | null, selectionsJson: string | null): { [key: string]: LastValue } | null {
  try {
    if (typeof lastSent !== 'string' || lastSent === '') { return null; }
    const sels = parseSelections(selectionsJson);
    if (sels.length === 0) { return null; }
    const f = lastSent.split(US);
    const out: { [key: string]: LastValue } = {};
    let n = 0;
    for (let i = 0; i + 2 < f.length; i += 5) {   // five fields per record: slot, value, unit, icon, raw
      const slot = parseInt(f[i], 10);
      if (isNaN(slot) || slot < 0 || slot >= sels.length || !sels[slot]) { continue; }
      const row = cleanSel(sels[slot]);
      if (!row) { continue; }
      out[selKey(row)] = { value: f[i + 1], unit: f[i + 2] };
      n++;
    }
    return n > 0 ? out : null;
  } catch (e) { return null; }
}
