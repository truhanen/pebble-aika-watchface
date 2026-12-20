// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuomas Airaksinen

/* Clay custom config function. Two client-side responsibilities inside the config
   webview:
     1. Gating — hide settings irrelevant to the current widget selection.
     2. Accordion — each section heading is a collapsible row; only the open
        section's items are shown (one open at a time, all collapsed on open).
   Runs INSIDE the config webview (Clay serializes it via toSource), so it MUST be
   fully self-contained — no require(), no closure over pkjs scope, and the EMITTED
   code must not reference TS downlevel helpers (__spreadArray / _this etc.), which
   live in module scope and would be undefined once re-evaluated in the webview.
   Keep to native array methods; NO spread / destructuring / for...of. Widget-id
   gating. */

interface ClayElement {
  on(event: string, cb: () => void): void;
  set(spec: string, value?: unknown): void;
}

interface ClayItem {
  id: string | null;
  messageKey: string | null;
  config: { type: string; defaultValue?: unknown };
  $element: ClayElement;
  $manipulatorTarget: ClayElement;
  get(): any;
  enable(): void;
  disable(): void;
  set(value: unknown): void;
  on(event: string, cb: () => void): void;
}

interface ClayGroup {
  heading: ClayItem;
  items: ClayItem[];
  label: string;
}

interface GateResult {
  gk: { [k: string]: boolean };
  gi: { [k: string]: boolean };
}

interface ClayConfigThis {
  getItemByMessageKey(key: string): ClayItem;
  getItemById(id: string): ClayItem | undefined;
  getAllItems(): ClayItem[];
  serialize(): { [k: string]: any };
  on(event: string, cb: () => void): void;
  EVENTS: { AFTER_BUILD: string };
}

function clayConfigCustom(this: ClayConfigThis, minified: unknown): void {
  const clayConfig = this;
  let groups: ClayGroup[] = [];
  let openIndex = -1;

  // Plain widget ids placed in any of the three lists (centre column, left / right
  // edge). A list value is an array of slot objects ({id,hide,font} or
  // {group,interval,members:[...]}; a stored {rotating} marker also counts); an older flat int array (255, count,
  // interval, members...; hide flag 0x20 in the id) is still understood.
  function widgetIds(): number[] {
    const ids: number[] = [];
    function addEntry(raw: any): void {
      if (raw && typeof raw === 'object') {
        if (Array.isArray(raw.members)) { for (let q = 0; q < raw.members.length; q++) { addEntry(raw.members[q]); } return; }   // a fused hstack inside a group
        const id = parseInt(raw.id, 10) || 0;
        // A widget in icon-only mode is listed as id + 1000: it shows no value, so the settings
        // that only shape a value do not apply to it.
        ids.push(raw.ident === 'iconly' ? id + 1000 : id);
        return;
      }
      const v = parseInt(raw, 10) || 0;
      ids.push((v > 0x20 && v <= 0x39) ? v - 0x20 : v);
    }
    ['WidgetListCenter', 'WidgetList', 'WidgetListRight'].forEach((k) => {
      const v = clayConfig.getItemByMessageKey(k).get();
      if (!v || !v.length) { return; }
      let i = 0;
      while (i < v.length) {
        const el = v[i];
        if (el && typeof el === 'object') {
          if (el.rotating || typeof el.group === 'string') {
            const mems = Array.isArray(el.members) ? el.members : [];
            for (let m = 0; m < mems.length; m++) { addEntry(mems[m]); }
          } else {
            addEntry(el);
          }
          i += 1;
        } else if (parseInt(el, 10) === 255) {
          const count = parseInt(v[i + 1], 10) || 0;
          for (let m = 0; m < count; m++) { addEntry(v[i + 3 + m]); }
          i += 3 + count;
        } else {
          addEntry(el);
          i += 1;
        }
      }
    });
    return ids;
  }
  function has(ids: number[], set: number[]): boolean {
    return set.some((v) => ids.indexOf(v) !== -1);
  }
  function key(k: string): ClayItem { return clayConfig.getItemByMessageKey(k); }

  // ---- Hand width / length presets: [hour, minute] in percent. The selects have no messageKey;
  // the sliders stay the source of truth.
  const HAND_WIDTH_KEYS = ['SettingHourWidthPct', 'SettingMinuteWidthPct'];
  const HAND_LENGTH_KEYS = ['SettingHourLengthPct', 'SettingMinuteLengthPct'];
  const HAND_WIDTH_PRESETS: { [k: string]: number[] } = {
    slim: [40, 30],
    normal: [50, 45],
    bold: [70, 60],
    xbold: [100, 100],
    xxbold: [150, 130],
  };
  // A length preset whose minute length is not 100 only shows with a finite minute hand, so it also turns
  // "Minute hand runs off the screen" off (it must then be off to match on load).
  const HAND_LENGTH_PRESETS: { [k: string]: number[] } = {
    tiny: [45, 45],   // the clock spans about half the screen width (minute tip ~48 px of 100)
    short: [70, 80],
    default: [100, 100],
    longhour: [130, 100],
  };
  function selValue(id: string): string {
    const it = clayConfig.getItemById(id);
    return it ? String(it.get()) : 'custom';
  }
  function matchHand(keys: string[], presets: { [k: string]: number[] }, needOff: boolean): string {
    const cur = keys.map((k) => parseInt(key(k).get(), 10));
    const names = Object.keys(presets);
    for (let i = 0; i < names.length; i++) {
      const p = presets[names[i]];
      if (p.every((v, j) => v === cur[j]) && (!needOff || p[1] === 100 || !key('SettingMinuteOffscreen').get())) {
        return names[i];
      }
    }
    return 'custom';
  }
  function wireHandSelect(id: string, keys: string[], presets: { [k: string]: number[] }, needOff: boolean,
                          match: () => string): void {
    const sel = clayConfig.getItemById(id);
    if (!sel) { return; }
    sel.set(match());
    sel.on('change', () => {
      const p = presets[String(sel.get())];
      if (p) {
        keys.forEach((k, j) => { key(k).set(p[j]); });
        if (needOff && p[1] !== 100) { key('SettingMinuteOffscreen').set(false); }
      }
      applyVisibility();
    });
  }

  // ---- Gating: per-item visibility decisions (a key absent from gk/gi = visible)
  function computeGate(): GateResult {
    const ids = widgetIds();
    const altClock = has(ids, [3]);
    // 0 == NIGHT_WINDOW_OFF: with no window, nothing below the mode select applies.
    const nightMode = parseInt(key('SettingNightRotationMode').get(), 10);
    const nightOn = nightMode !== 0;
    const nightCustom = nightMode === 2;   // only Custom hours uses the two hour fields
    const nightColors = key('SettingNightColors').get() === true;
    const gk: { [k: string]: boolean } = {};
    const gi: { [k: string]: boolean } = {};
    gk.SettingAltClockName = altClock;
    gk.SettingAltClockOffset = altClock;
    gk.SettingNightRotationStart = nightCustom;
    gk.SettingNightRotationEnd = nightCustom;
    gk.SettingNightSlowRotation = nightOn;
    gk.SettingNightColors = nightOn;
    gk.SettingNightBgColor = nightOn && nightColors;
    gk.SettingNightFgColor = nightOn && nightColors;
    const widthCustom = selValue('hand-width-preset') === 'custom';
    const lengthCustom = selValue('hand-length-preset') === 'custom';
    gi['hand-width-note'] = widthCustom;
    gi['hand-length-note'] = lengthCustom;
    HAND_WIDTH_KEYS.forEach((k) => { gk[k] = widthCustom; });
    HAND_LENGTH_KEYS.forEach((k) => { gk[k] = lengthCustom; });
    gi['night-rotation-help'] = nightOn;
    gi['night-help'] = nightOn;
    return { gk: gk, gi: gi };
  }

  function gateVisible(it: ClayItem, g: GateResult): boolean {
    if (it.messageKey && g.gk.hasOwnProperty(it.messageKey)) { return g.gk[it.messageKey]; }
    if (it.id && g.gi.hasOwnProperty(it.id)) { return g.gi[it.id]; }
    return true;
  }
  // Toggle Clay's `hide` class on the item's root element directly, NOT the
  // manipulator's it.show()/it.hide(): those methods only exist on standard
  // components (whose string manipulator resolves to manipulators.js). Custom
  // components (widgetList) declare a
  // plain {get,set} manipulator with NO hide/show, so it.hide() would throw and
  // abort the whole applyVisibility pass at the first custom component (leaving
  // every later section stuck visible). $element + the `hide` class is exactly
  // what manipulators.js hide()/show() do, and every ClayItem has $element.
  function setShown(it: ClayItem, on: boolean): void {
    if (on) { it.$element.set('-hide'); } else { it.$element.set('+hide'); }
  }

  // ---- Accordion: group items by heading, wire clicks, render chevrons
  function buildGroups(): void {
    groups = [];
    const items = clayConfig.getAllItems();
    let cur: ClayGroup | null = null;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.config.type === 'heading') {
        cur = { heading: it, items: [], label: String(it.config.defaultValue || '') };
        groups.push(cur);
      } else if (cur) {
        cur.items.push(it);
      }
    }
  }

  function wireHeadings(): void {
    groups.forEach((grp, idx) => {
      grp.heading.$element.on('click', () => {
        openIndex = (openIndex === idx) ? -1 : idx;
        applyVisibility();
      });
    });
  }

  function setChevron(grp: ClayGroup, isOpen: boolean): void {
    const mark = isOpen ? '▾' : '▸';   // ▾ open, ▸ collapsed
    grp.heading.$manipulatorTarget.set('innerHTML', mark + ' ' + grp.label);
  }

  function applyVisibility(): void {
    const g = computeGate();
    // If the open section became gated-off (widget removed), treat it as closed.
    if (openIndex >= 0 && openIndex < groups.length &&
        !gateVisible(groups[openIndex].heading, g)) {
      openIndex = -1;
    }
    for (let gi = 0; gi < groups.length; gi++) {
      const grp = groups[gi];
      const headOk = gateVisible(grp.heading, g);
      setShown(grp.heading, headOk);
      if (headOk) { setChevron(grp, gi === openIndex); }
      const open = headOk && (gi === openIndex);
      for (let j = 0; j < grp.items.length; j++) {
        const it = grp.items[j];
        if (it.config.type === 'submit') { it.$element.set('-hide'); continue; }
        setShown(it, gateVisible(it, g) && open);
      }
    }
  }

  function injectFloatingSaveStyle(): void {
    if (typeof document === 'undefined') { return; }
    if (document.getElementById('ts-floating-save')) { return; }
    const style = document.createElement('style');
    style.id = 'ts-floating-save';
    // Reserve clearance on #main-form (the scrolling content), NOT body: Clay sets
    // html,body{height:100%}, so a body padding-bottom sits inside the fixed-height
    // body box and never clears the fixed Save bar (the 8.x last-setting bug).
    style.textContent =
      '.component-submit{position:fixed;bottom:0;left:0;right:0;margin:0;' +
      'z-index:100;background:#262626;padding:8px 0;' +
      'box-shadow:0 -2px 6px rgba(0,0,0,0.4);}' +
      '.component-submit button{min-width:0;width:42%;margin:0 2%;}' +
      '#main-form{padding-bottom:96px;}';
    document.head.appendChild(style);
  }

  function injectAccordionStyle(): void {
    if (typeof document === 'undefined') { return; }
    if (document.getElementById('ts-accordion')) { return; }
    const style = document.createElement('style');
    style.id = 'ts-accordion';
    style.textContent =
      '.component-heading{cursor:pointer;background:#2b2b2b;margin:0;' +
      'padding:8px;border-top:1px solid #000;}' +
      '.component-heading h1,.component-heading h2,.component-heading h3,' +
      '.component-heading h4,.component-heading h5{margin:0;}' +
      '.component-heading:active{background:#3a3a3a;}';
    document.head.appendChild(style);
  }

  // ---- Live apply: on a phone app with config messaging (window.Pebble.sendMessage) every change is
  // sent to the app's PKJS (index.ts 'configmessage' -> live_config.ts), debounced, one message in
  // flight at a time (the latest settings win). Any failure (no running watchapp, an older app) just
  // stops it: Save works as ever. The large plugin catalogue is left out of the message.
  // Returns the revert handle (Cancel), or null where there is no live channel.
  interface LiveHandle { revert(settings: any): Promise<void>; }
  function startLive(): LiveHandle | null {
    const P = (typeof window !== 'undefined') ? (window as any).Pebble : undefined;
    const help = clayConfig.getItemById('live-help');
    if (!P || typeof P.sendMessage !== 'function') {
      if (help) { help.$element.set('+hide'); }
      return null;
    }
    let timer: any = null;
    let stopped = false;
    let inFlight = false;
    let again = false;
    let sentAny = false;              // a live message went out: the watch may hold something other than what the page opened with
    let override: any = null;         // Cancel's settings: sent as they are, at once
    let waiters: Array<() => void> = [];
    function settle(): void { const w = waiters; waiters = []; w.forEach((f) => f()); }
    function stop(): void {
      stopped = true;
      if (help) { help.$element.set('+hide'); }
      settle();
    }
    function schedule(): void {
      if (stopped) { return; }
      if (timer !== null) { clearTimeout(timer); }
      timer = setTimeout(send, 500);
    }
    function send(): void {
      timer = null;
      if (stopped) { return; }
      if (inFlight) { again = true; return; }
      const reverting = override !== null;
      let pending: any;
      try {
        const settings = reverting ? override : clayConfig.serialize();
        override = null;
        delete settings.PluginCatalog;
        inFlight = true;
        sentAny = true;
        pending = P.sendMessage('pkjs', { type: 'aikaLiveSettings', settings: settings });
      } catch (e) { inFlight = false; stop(); return; }
      Promise.resolve(pending).then((reply: any) => {
        if (!reply || reply.error || reply.ok !== true) { stop(); }
      }, () => { stop(); }).then(() => {
        inFlight = false;
        if (reverting) { settle(); }
        if (again && !stopped) { again = false; if (override !== null) { send(); } else { schedule(); } }
      });
    }
    clayConfig.getAllItems().forEach((it) => {
      if (it.messageKey) { it.on('change', schedule); }
    });
    // A Clay slider reports its change only on release; follow it while it is dragged (debounced). The widget
    // dialog's sliders only apply on release (its own live preview, see the dialog's onLive): nothing is sent while dragging.
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('input', (ev: any) => {
        if (ev && ev.target && ev.target.type === 'range' && !(ev.target.classList && ev.target.classList.contains('wd-num-slider'))) { schedule(); }
      });
      // The widget dialog applied (or took back) a change: send it now instead of after the page's own debounce.
      document.addEventListener('aikaLiveFlush', () => {
        if (timer !== null) { clearTimeout(timer); send(); }
      });
    }
    return {
      // Cancel: whatever is pending is dropped; when the watch was sent anything, `settings` (the state the page opened with)
      // is sent after the message in flight, and the promise resolves when it was delivered (or live stopped).
      revert(settings: any): Promise<void> {
        if (timer !== null) { clearTimeout(timer); timer = null; }
        again = false;
        if (stopped || !sentAny) { return Promise.resolve(); }
        return new Promise<void>((resolve) => {
          override = settings;
          waiters.push(resolve);
          if (inFlight) { again = true; } else { send(); }
        });
      }
    };
  }

  // Cancel next to Save: the page's settings go back to what they were when it opened (sent live when anything was applied
  // live, so the watch returns to its previous look), then the page closes without a payload: the phone's `webviewclosed`
  // sees no response and changes nothing.
  function wireCancel(live: LiveHandle | null, snapshot: string): void {
    const submit = clayConfig.getAllItems().filter((it) => it.config.type === 'submit')[0];
    const node = submit && submit.$element ? (submit.$element as any)[0] : null;
    if (!node || typeof node.querySelector !== 'function' || typeof document === 'undefined' || !document.createElement) { return; }
    const save = node.querySelector('button');
    if (!save) { return; }
    const btn: any = document.createElement('button');
    btn.type = 'button';
    btn.id = 'ts-cancel';
    btn.className = 'ts-cancel';
    btn.textContent = 'Cancel';
    node.insertBefore(btn, save);
    btn.addEventListener('click', () => {
      if (btn.disabled) { return; }
      btn.disabled = true;
      let closed = false;
      const close = () => {
        if (closed) { return; }
        closed = true;
        const w: any = (typeof window !== 'undefined') ? window : null;
        if (w && w.location) { w.location.href = w.returnTo || 'pebblejs://close#'; }
      };
      let waiting: Promise<void> = Promise.resolve();
      if (live) {
        try { waiting = live.revert(JSON.parse(snapshot)); } catch (e) { waiting = Promise.resolve(); }
      }
      Promise.race([waiting, new Promise<void>((r) => { setTimeout(r, 4000); })]).then(close, close);
    });
  }

  // AFTER_BUILD fires once items are built with initial values (Clay 1.0.4 has no
  // AFTER_RENDER); getItem*/show/hide/$element are all valid by then.
  clayConfig.on(clayConfig.EVENTS.AFTER_BUILD, () => {
    injectFloatingSaveStyle();
    injectAccordionStyle();
    buildGroups();
    openIndex = -1;
    wireHeadings();
    applyVisibility();
    ['WidgetListCenter', 'WidgetList', 'WidgetListRight', 'SettingNightRotationMode', 'SettingNightColors', 'SettingRevealOnShake']
      .forEach((k) => { clayConfig.getItemByMessageKey(k).on('change', applyVisibility); });
    wireHandSelect('hand-width-preset', HAND_WIDTH_KEYS, HAND_WIDTH_PRESETS, false,
      () => matchHand(HAND_WIDTH_KEYS, HAND_WIDTH_PRESETS, false));
    wireHandSelect('hand-length-preset', HAND_LENGTH_KEYS, HAND_LENGTH_PRESETS, true,
      () => matchHand(HAND_LENGTH_KEYS, HAND_LENGTH_PRESETS, true));
    // The minute hand length does not apply while the minute hand runs off the screen.
    const syncMinuteLength = () => {
      const len = clayConfig.getItemByMessageKey('SettingMinuteLengthPct');
      if (clayConfig.getItemByMessageKey('SettingMinuteOffscreen').get()) { len.disable(); }
      else { len.enable(); }
    };
    syncMinuteLength();
    clayConfig.getItemByMessageKey('SettingMinuteOffscreen').on('change', syncMinuteLength);
    const live = startLive();
    wireCancel(live, JSON.stringify(clayConfig.serialize()));
  });
}

export = clayConfigCustom;
