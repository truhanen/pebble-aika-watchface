// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* The one-time migration of two older ways of putting several readings into one place into widget groups
   (docs/widget_contract.md, "Migration to widget groups"). Pure: works on the clay-settings object, no Pebble globals;
   tests/widget_groups_migrate.test.js. The caller (index.ts migrateStoredConfig) guards it with the `groups_migrated`
   flag, and it is idempotent anyway: a second run finds nothing to do.

   1. "Replaces above" (an alarm with place 'replace', the watch's 0x14) becomes a "first" group. The target T of a replacer
      is the nearest earlier slot of the same column that is not a replacer itself (whatever its placement: Always, Blank,
      or Hidden). T and its replacers R1..Rk become `{ group: 'first', interval: 3 (1 min, the old minute rotation),
      members: [T, R1..Rk] }`; each replacer takes T's font (the old look), loses its placement (the group shows the
      member whose alarm is on) and keeps its own alarm and header; T keeps its own. The alarm and header rows are fields of the
      row objects, so they follow their rows into the member positions (the payload keys them as slot | member << 4).
      - An Empty target cannot be a group member: the first replacer takes its slot as a Blank-until-alarm row in T's
        font (the Empty row's reserved space, shown while the alarm is on), the others join it in a "first" group.
      - A replacer with no target, or whose target is itself a group, becomes Hidden (the placement the old watch gave a
        replacer without a target).
      - A group holds at most 6 members and a column list at most 64 bytes: replacers beyond the 5th of one target, and
        every group of a list that would exceed the cap (last group first), fall back to Hidden in their own slot.
   2. A plain plugin row with a second reading (`sel.property2` / `shape2`) becomes an hstack of two members with the "/"
      delimiter: member 0 = the row without property2 (header, identifier, font, alarm stay on it), member 1 = the same
      selection with `property` = property2 and `shape` = shape2 (absent: the property's first value shape in the catalogue
      when the page has seen one, else numeric). plugin_slots_alloc.ts fuses it back into ONE plugin slot, so the watch sees
      what it saw before. A row with a second reading INSIDE a group (a rotating group, a former replacer) becomes a fused
      hstack as that member: `{ group: 'hstack', delim: 0, members: [first, second] }`, the only group nesting there is (it
      is one plugin slot on the watch); in an hstack group the second reading simply follows its first as a member of its
      own (when the group has room), and a second reading of a row that cannot be fused (not a plain value reading) is dropped.

   A stored `rotating: true` (the older marker of a rotate group, before the groups carried a `group` type) is read as rotate. */

import { findItem, itemProps, isGroupSlot } from './config_widget_dialog';

const MAX_LIST_BYTES = 64;
const MAX_GROUP_MEMBERS = 6;
const INTERVAL_1_MIN = 3;          // interval code 3 = 1 min (widget_list_payload.ts)
const LIST_KEYS = ['WidgetListCenter', 'WidgetList', 'WidgetListRight'];

function isObj(e: any): boolean { return !!e && typeof e === 'object'; }
function isGroup(e: any): boolean { return isObj(e) && isGroupSlot(e); }
function isReplacer(e: any): boolean { return isObj(e) && !isGroup(e) && !!e.alarm && e.alarm.place === 'replace'; }

function clone(o: any): any { return JSON.parse(JSON.stringify(o)); }

// The payload size of a list (widget_list_payload.ts packedSlots): 2 bytes a plain slot, 3 + 2 n a group of n >= 2 members.
function listBytes(list: any[]): number {
  let n = 0;
  list.forEach((e) => { n += (isGroup(e) && Array.isArray(e.members) && e.members.length >= 2) ? 3 + 2 * e.members.length : 2; });
  return n;
}

function firstGroup(members: any[]): any {
  return { group: 'first', interval: INTERVAL_1_MIN, members: members };
}

// A replacer that stays a plain slot: Hidden until its alarm is on, the placement the old watch gave a replacer without a target.
function toHidden(r: any): void { r.alarm.place = 'hidden'; }

interface Plan { target: number; reps: number[]; kept: number[]; }   // kept = the replacers that join the group (reps minus the ones beyond its size)

// "Replaces above" of one column list -> first groups. Returns whether anything changed.
function migrateReplaces(list: any[]): boolean {
  if (!list.some(isReplacer)) { return false; }
  // the target of each replacer, in the original order
  const plans: Plan[] = [];
  const planOf: Record<number, Plan> = {};
  for (let i = 0; i < list.length; i++) {
    if (!isReplacer(list[i])) { continue; }
    let t = i - 1;
    while (t >= 0 && isReplacer(list[t])) { t--; }
    if (t < 0 || isGroup(list[t])) { toHidden(list[i]); continue; }   // no target, or the target is a group
    let p = planOf[t];
    if (!p) { p = planOf[t] = { target: t, reps: [], kept: [] }; plans.push(p); }
    p.reps.push(i);
  }
  // Build the new list; `plans` can be undone one by one (last first) when the list would not fit
  const build = (): any[] => {
    const consumed: Record<number, boolean> = {};
    const out: any[] = [];
    for (let i = 0; i < list.length; i++) {
      if (consumed[i]) { continue; }
      const p = planOf[i];
      if (!p || p.reps.length === 0) { out.push(list[i]); continue; }
      const t = list[i];
      const reps = p.reps.map((r) => list[r]);
      p.reps.forEach((r) => { consumed[r] = true; });
      const members: any[] = [];
      reps.forEach((r) => { r.font = t.font; delete r.alarm.place; });
      if (t.id === 0) {
        // Empty target: the first replacer takes its slot, Blank until its alarm is on; every replacer in T's font
        reps[0].alarm.place = 'blank';
        reps.forEach((r) => { members.push(r); });
      } else {
        members.push(t);
        reps.forEach((r) => { members.push(r); });
      }
      out.push(members.length >= 2 ? firstGroup(members) : members[0]);
    }
    return out;
  };
  // replacers beyond what a group holds (5 beside a real target, 6 beside an Empty one) stay Hidden
  plans.forEach((p) => {
    const room = list[p.target].id === 0 ? MAX_GROUP_MEMBERS : MAX_GROUP_MEMBERS - 1;
    p.reps.splice(room).forEach((r) => { toHidden(list[r]); });
    p.kept = p.reps.slice();
  });
  // The caps are checked on clones: a failed build must not leave the rows half-edited
  const snapshot = clone(list);
  let result = build();
  let undone = plans.length;
  while (listBytes(result) > MAX_LIST_BYTES && undone > 0) {
    // restore the rows, then give up the last group: its replacers become Hidden in their own slots
    for (let i = 0; i < list.length; i++) { list[i] = clone(snapshot[i]); }
    undone--;
    for (let k = undone; k < plans.length; k++) {
      plans[k].kept.forEach((r) => { toHidden(list[r]); });
      plans[k].reps = [];
    }
    result = build();
  }
  list.splice(0, list.length, ...result);
  return true;
}

// The first value shape (n, t, b, x, l) the catalogue says a property has, or 'n'.
function firstShapeOf(catalog: any, sel: any, property: string): string {
  const it = catalog ? findItem(catalog, sel.plugin, sel.category, sel.item) : null;
  const props = it ? itemProps(it) : [];
  for (let i = 0; i < props.length; i++) {
    if (props[i].property === property && props[i].shapes) { return props[i].shapes[0]; }
  }
  return 'n';
}

// The two member rows a row with a second reading splits into (the first reading keeps header, identifier, font and alarm), or
// null when the row cannot be an hstack member pair (the reading is not a plain value reading).
function splitProperty2(e: any, catalog: any): any[] | null {
  const first = clone(e);
  delete first.sel.property2;
  delete first.sel.shape2;
  if (['n', 't', 'b', 'x', 'l'].indexOf(first.sel.shape || 'n') === -1) { return null; }
  const second: any = { id: 'p', sel: clone(e.sel), ident: e.ident, font: e.font };
  delete second.sel.property2;
  delete second.sel.shape2;
  delete second.sel.iconProperty;   // an hstack draws member 0's icon only
  delete second.sel.label;          // the label is of the first reading
  second.sel.property = e.sel.property2;
  second.sel.shape = e.sel.shape2 || firstShapeOf(catalog, e.sel, e.sel.property2);
  return [first, second];
}

function hasProperty2(e: any): boolean { return isObj(e) && !isGroup(e) && e.id === 'p' && isObj(e.sel) && !!e.sel.property2; }

// A plain plugin row with a second reading -> an hstack of two members ("/" delimiter); inside a group the same hstack is a
// member (an hstack group takes the second reading as a member of its own).
function migrateProperty2(list: any[], catalog: any): boolean {
  let changed = false;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (isGroup(e) && Array.isArray(e.members)) {
      const parent = e.group === 'hstack';
      const out: any[] = [];
      e.members.forEach((m: any) => {
        if (!hasProperty2(m)) { out.push(m); return; }
        changed = true;
        const pair = splitProperty2(m, catalog);
        if (!pair) { const f = clone(m); delete f.sel.property2; delete f.sel.shape2; out.push(f); return; }
        if (parent) { out.push(pair[0]); out.push(pair[1]); } else { out.push({ group: 'hstack', delim: 0, members: pair }); }
      });
      if (out.length > MAX_GROUP_MEMBERS) { out.length = MAX_GROUP_MEMBERS; }
      e.members = out;
      continue;
    }
    if (!hasProperty2(e)) { continue; }
    const pair = splitProperty2(e, catalog);
    if (!pair) { const f = clone(e); delete f.sel.property2; delete f.sel.shape2; list[i] = f; changed = true; continue; }
    // the first reading's own format and options belong to the first member; the second reading shares the number format
    list[i] = { group: 'hstack', delim: 0, interval: INTERVAL_1_MIN, members: pair };
    changed = true;
  }
  return changed;
}

// Migrates `stored` (the clay-settings object, with the three widget lists) in place. Returns true when it changed.
export function migrateWidgetGroups(stored: any): boolean {
  if (!stored || typeof stored !== 'object') { return false; }
  let catalog: any = null;
  try { catalog = typeof stored.PluginCatalog === 'string' && stored.PluginCatalog !== '' ? JSON.parse(stored.PluginCatalog) : (isObj(stored.PluginCatalog) ? stored.PluginCatalog : null); } catch (e) { catalog = null; }
  let changed = false;
  LIST_KEYS.forEach((k) => {
    const list = stored[k];
    if (!Array.isArray(list) || !list.every(isObj)) { return; }   // an older flat int list predates both features
    if (migrateReplaces(list)) { changed = true; }
    if (migrateProperty2(list, catalog)) { changed = true; }
  });
  return changed;
}
